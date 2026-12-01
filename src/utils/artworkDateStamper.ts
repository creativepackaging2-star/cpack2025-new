import {
    PDFDocument,
    PDFDict,
    PDFName,
    PDFArray,
    PDFStream,
    PDFRawStream,
    PDFFont,
    PDFPage,
    StandardFonts,
    rgb,
    beginMarkedContent,
    endMarkedContent,
} from 'pdf-lib';
import zlib from 'zlib';

export interface PdfRect {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
}

interface VSegment {
    x: number;
    y0: number;
    y1: number;
}

interface TextSpan {
    text: string;
    x0: number;
    x1: number;
    baselineY: number;
    fontSize: number;
}

interface FontDecoder {
    codeHexLen: number;
    toUnicode: Map<string, string>;
}

export interface DateStampTarget {
    wipeRect: PdfRect;
    textX: number;
    baselineY: number;
    fontSize: number;
    source: 'table-vline' | 'table-split' | 'table-text' | 'text-fallback';
}

type Matrix = [number, number, number, number, number, number];

const IDENTITY_MATRIX: Matrix = [1, 0, 0, 1, 0, 0];

/** Standard WinAnsi differences (0x80..0x9F) for single-byte fallback decoding. */
const WIN_ANSI_EXT: Record<number, string> = {
    0x80: '\u20AC', 0x82: '\u201A', 0x83: '\u0192', 0x84: '\u201E', 0x85: '\u2026',
    0x86: '\u2020', 0x87: '\u2021', 0x88: '\u02C6', 0x89: '\u2030', 0x8a: '\u0160',
    0x8b: '\u2039', 0x8c: '\u0152', 0x8e: '\u017D', 0x91: '\u2018', 0x92: '\u2019',
    0x93: '\u201C', 0x94: '\u201D', 0x95: '\u2022', 0x96: '\u2013', 0x97: '\u2014',
    0x98: '\u02DC', 0x99: '\u2122', 0x9a: '\u0161', 0x9b: '\u203A', 0x9c: '\u0153',
    0x9e: '\u017E', 0x9f: '\u0178',
};

function decompressStream(streamObj: unknown): string {
    const raw = (streamObj as { contents?: Uint8Array } | null)?.contents;
    if (!raw) return '';
    const buf = Buffer.from(raw);
    try {
        return zlib.inflateSync(buf).toString('latin1');
    } catch {
        return buf.toString('latin1');
    }
}

function mulMatrix(m1: Matrix, m2: Matrix): Matrix {
    return [
        m1[0] * m2[0] + m1[1] * m2[2],
        m1[0] * m2[1] + m1[1] * m2[3],
        m1[2] * m2[0] + m1[3] * m2[2],
        m1[2] * m2[1] + m1[3] * m2[3],
        m1[4] * m2[0] + m1[5] * m2[2] + m2[4],
        m1[4] * m2[1] + m1[5] * m2[3] + m2[5],
    ];
}

function transformPt(x: number, y: number, m: Matrix): [number, number] {
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function hexToUtf16String(hex: string): string {
    if (!hex) return '';
    const clean = hex.replace(/\s+/g, '');
    if (clean.length === 2) {
        const code = parseInt(clean, 16);
        return WIN_ANSI_EXT[code] || String.fromCharCode(code);
    }
    let out = '';
    for (let i = 0; i + 4 <= clean.length; i += 4) {
        const cp = parseInt(clean.slice(i, i + 4), 16);
        if (cp > 0) out += String.fromCharCode(cp);
    }
    return out;
}

function parseToUnicodeCMap(cmapStr: string): FontDecoder {
    const toUnicode = new Map<string, string>();
    let codeHexLen = 4;

    const bfcharBlocks = cmapStr.matchAll(/beginbfchar([\s\S]*?)endbfchar/g);
    for (const block of bfcharBlocks) {
        const pairs = block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g);
        for (const p of pairs) {
            const src = p[1].toUpperCase();
            if (src.length === 2 || src.length === 4) codeHexLen = src.length;
            const ch = hexToUtf16String(p[2]);
            if (ch) toUnicode.set(src, ch);
        }
    }

    const bfrangeBlocks = cmapStr.matchAll(/beginbfrange([\s\S]*?)endbfrange/g);
    for (const block of bfrangeBlocks) {
        const lines = block[1].matchAll(
            /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:<([0-9a-fA-F]+)>|\[([^\]]+)\])/g
        );
        for (const m of lines) {
            const startHex = m[1].toUpperCase();
            const hexLen = startHex.length;
            if (hexLen === 2 || hexLen === 4) codeHexLen = hexLen;
            const start = parseInt(startHex, 16);
            const end = parseInt(m[2], 16);
            if (end < start || end - start > 1024) continue;

            if (m[3]) {
                let dstCp = parseInt(m[3], 16);
                for (let code = start; code <= end; code++) {
                    const key = code.toString(16).toUpperCase().padStart(hexLen, '0');
                    if (dstCp > 0) toUnicode.set(key, String.fromCodePoint(dstCp));
                    dstCp++;
                }
            } else if (m[4]) {
                const dstHexes = [...m[4].matchAll(/<([0-9a-fA-F]+)>/g)].map((x) => x[1]);
                for (let idx = 0; idx < dstHexes.length && start + idx <= end; idx++) {
                    const key = (start + idx).toString(16).toUpperCase().padStart(hexLen, '0');
                    const ch = hexToUtf16String(dstHexes[idx]);
                    if (ch) toUnicode.set(key, ch);
                }
            }
        }
    }

    return { codeHexLen, toUnicode };
}

function buildFontDecoders(resources: PDFDict | undefined, doc: PDFDocument): Map<string, FontDecoder> {
    const map = new Map<string, FontDecoder>();
    if (!resources) return map;

    const fontDict = doc.context.lookupMaybe(resources.get(PDFName.of('Font')), PDFDict);
    if (!fontDict) return map;

    for (const [keyName, fontRef] of fontDict.entries()) {
        const name = keyName.asString(); // keeps leading '/'
        const fDict = doc.context.lookupMaybe(fontRef, PDFDict);
        if (!fDict) continue;

        const toUniRef = fDict.get(PDFName.of('ToUnicode'));
        if (toUniRef) {
            const cmapStream = doc.context.lookup(toUniRef);
            const cmapStr = decompressStream(cmapStream);
            if (cmapStr) {
                map.set(name, parseToUnicodeCMap(cmapStr));
                continue;
            }
        }
        map.set(name, { codeHexLen: 2, toUnicode: new Map() });
    }

    return map;
}

function decodeLiteralString(raw: string): string {
    let out = '';
    for (let i = 0; i < raw.length; i++) {
        const ch = raw[i];
        if (ch !== '\\') {
            const code = ch.charCodeAt(0);
            out += WIN_ANSI_EXT[code] || ch;
            continue;
        }
        i++;
        if (i >= raw.length) break;
        const esc = raw[i];
        if (esc === 'n') out += '\n';
        else if (esc === 'r') out += '\r';
        else if (esc === 't') out += '\t';
        else if (esc === 'b') out += '\b';
        else if (esc === 'f') out += '\f';
        else if (esc === '(' || esc === ')' || esc === '\\') out += esc;
        else if (esc >= '0' && esc <= '7') {
            let oct = esc;
            if (i + 1 < raw.length && raw[i + 1] >= '0' && raw[i + 1] <= '7') oct += raw[++i];
            if (i + 1 < raw.length && raw[i + 1] >= '0' && raw[i + 1] <= '7') oct += raw[++i];
            const val = parseInt(oct, 8);
            out += WIN_ANSI_EXT[val] || String.fromCharCode(val);
        } else if (esc === '\r' || esc === '\n') {
            if (esc === '\r' && raw[i + 1] === '\n') i++;
        } else {
            out += esc;
        }
    }
    return out;
}

function decodeHexString(hex: string, decoder: FontDecoder | undefined): string {
    const clean = hex.replace(/\s+/g, '').toUpperCase();
    if (!clean) return '';
    if (decoder && decoder.toUnicode.size > 0) {
        const step = decoder.codeHexLen;
        let out = '';
        for (let i = 0; i + step <= clean.length; i += step) {
            const codeHex = clean.slice(i, i + step);
            const mapped = decoder.toUnicode.get(codeHex);
            if (mapped !== undefined) {
                out += mapped;
            } else if (step === 2) {
                const v = parseInt(codeHex, 16);
                out += WIN_ANSI_EXT[v] || (v >= 32 && v < 127 ? String.fromCharCode(v) : '');
            }
        }
        return out;
    }

    // Fallback when no ToUnicode table is present (e.g. pdf-lib <33302D...> WinAnsi hex)
    let out = '';
    for (let i = 0; i + 2 <= clean.length; i += 2) {
        const v = parseInt(clean.slice(i, i + 2), 16);
        if (v >= 32) out += WIN_ANSI_EXT[v] || String.fromCharCode(v);
    }
    return out;
}

interface ScanResult {
    rects: PdfRect[];
    vSegments: VSegment[];
    textSpans: TextSpan[];
}

function isPriorStampStream(str: string): boolean {
    if (str.length > 900) return false;
    if (/\/CpackDateStamp\s+BMC[\s\S]*?EMC/.test(str)) return true;
    // Matches historical fallback/stamp pattern emitted by prior send-artwork-email runs
    return /1\s+1\s+1\s+rg[\s\S]{0,120}?0\s+0\s+m\s+0\s+18\s+l\s+86\s+18\s+l\s+86\s+0\s+l[\s\S]{0,200}?\/Helvetica-\d+\s+8\.5\s+Tf[\s\S]{0,120}?Tm\s*<[0-9A-Fa-f]{12,28}>\s*Tj/.test(str);
}

/** Removes any previously appended stamp streams from page Contents to prevent stacked artifacts. */
function stripPriorStampStreams(page: PDFPage, doc: PDFDocument): void {
    const contents = page.node.Contents();
    if (!contents) return;

    const arr = contents instanceof PDFArray ? contents : null;
    if (arr) {
        for (let idx = arr.size() - 1; idx >= 0; idx--) {
            const ref = arr.get(idx);
            const streamObj = doc.context.lookup(ref);
            const str = decompressStream(streamObj);
            if (!str) continue;

            if (/\/CpackDateStamp\s+BMC[\s\S]*?EMC/.test(str)) {
                const stripped = str.replace(/\/CpackDateStamp\s+BMC[\s\S]*?EMC\s*/g, '').trim();
                if (!stripped || /^(q\s*Q\s*)+$/i.test(stripped)) {
                    if (arr.size() > 1) arr.remove(idx);
                } else if (streamObj instanceof PDFRawStream) {
                    arr.set(idx, doc.context.register(doc.context.flateStream(Buffer.from(stripped + '\n', 'latin1'))));
                }
            } else if (isPriorStampStream(str) && arr.size() > 1) {
                arr.remove(idx);
            }
        }
        return;
    }

    // Single content stream case containing inline marked stamp
    const streamObj = doc.context.lookup(contents);
    const str = decompressStream(streamObj);
    if (str && /\/CpackDateStamp\s+BMC[\s\S]*?EMC/.test(str)) {
        const stripped = str.replace(/\/CpackDateStamp\s+BMC[\s\S]*?EMC\s*/g, '');
        if (contents instanceof PDFStream || streamObj instanceof PDFRawStream) {
            const ref = doc.context.register(doc.context.flateStream(Buffer.from(stripped, 'latin1')));
            page.node.set(PDFName.of('Contents'), ref);
        }
    }
}

/**
 * Zero-copy sequential PDF content stream scanner.
 * Tracks CTM (`q`/`Q`/`cm`), Form XObjects (`Do`), closed rectangles (`re` & 4-vertex `m`/`l`),
 * vertical divider segments (`m`/`l`), and decoded text positions (`BT`/`Tm`/`Td`/`TD`/`Tj`/`TJ`).
 */
function scanContentStream(
    str: string,
    resources: PDFDict | undefined,
    doc: PDFDocument,
    initCtm: Matrix,
    out: ScanResult,
    depth = 0
): void {
    if (!str || depth > 5) return;

    const fontDecoders = buildFontDecoders(resources, doc);
    const xobjects = resources ? doc.context.lookupMaybe(resources.get(PDFName.of('XObject')), PDFDict) : undefined;

    const ctmStack: Matrix[] = [];
    let ctm: Matrix = [...initCtm] as Matrix;

    // Numeric and text operand ring buffer (avoids allocating per operator on 10+ MB streams)
    const numOps: number[] = [];
    let strOps: { type: 'lit' | 'hex' | 'arr'; val: string }[] = [];
    let lastName = '';

    // Path tracking (capped vertex buffer so complex Bezier artwork doesn't allocate)
    let subPtsX: number[] = [];
    let subPtsY: number[] = [];
    let pathHasCurves = false;
    let pathOverflow = false;
    let curX = 0;
    let curY = 0;
    let startX = 0;
    let startY = 0;
    let pendingRects: PdfRect[] = [];
    let pendingVSegs: VSegment[] = [];

    // Text state tracking
    let inText = false;
    let tlm: Matrix = [...IDENTITY_MATRIX];
    let tm: Matrix = [...IDENTITY_MATRIX];
    let textLeading = 0;
    let curFontName = '';
    let curFontSize = 10;

    const resetPath = () => {
        subPtsX = [];
        subPtsY = [];
        pathHasCurves = false;
        pathOverflow = false;
        pendingRects = [];
        pendingVSegs = [];
    };

    const finalizeSubpathAsRect = () => {
        if (pathHasCurves || pathOverflow) return;
        let count = subPtsX.length;
        if (count === 5) {
            if (Math.abs(subPtsX[4] - subPtsX[0]) < 0.8 && Math.abs(subPtsY[4] - subPtsY[0]) < 0.8) {
                count = 4;
            }
        }
        if (count !== 4) return;

        // Check axis alignment in transformed page space
        const tx: number[] = [];
        const ty: number[] = [];
        for (let k = 0; k < 4; k++) {
            const [px, py] = transformPt(subPtsX[k], subPtsY[k], ctm);
            tx.push(px);
            ty.push(py);
        }
        for (let k = 0; k < 4; k++) {
            const n = (k + 1) % 4;
            const dx = Math.abs(tx[n] - tx[k]);
            const dy = Math.abs(ty[n] - ty[k]);
            if (dx > 1.0 && dy > 1.0) return;
        }
        const x0 = Math.min(...tx);
        const x1 = Math.max(...tx);
        const y0 = Math.min(...ty);
        const y1 = Math.max(...ty);
        if (x1 - x0 >= 12 && y1 - y0 >= 8) {
            pendingRects.push({ x0, y0, x1, y1 });
        }
    };

    const flushPaintedPath = () => {
        finalizeSubpathAsRect();
        for (const r of pendingRects) out.rects.push(r);
        for (const v of pendingVSegs) out.vSegments.push(v);
        resetPath();
    };

    const emitText = (text: string) => {
        const clean = text.replace(/[\u0000-\u001F\u007F]/g, '').trim();
        if (!clean) return;
        const trm = mulMatrix(tm, ctm);
        const scale = Math.hypot(trm[0], trm[1]) || 1;
        const effSize = curFontSize * scale;
        const estWidth = Math.max(4, clean.length * effSize * 0.42);
        out.textSpans.push({
            text: clean,
            x0: trm[4],
            x1: trm[4] + estWidth,
            baselineY: trm[5],
            fontSize: effSize,
        });
    };

    const len = str.length;
    let i = 0;

    while (i < len) {
        const ch = str.charCodeAt(i);

        // Whitespace
        if (ch <= 32) {
            i++;
            continue;
        }

        // Comment
        if (ch === 37 /* % */) {
            while (i < len && str.charCodeAt(i) !== 10 && str.charCodeAt(i) !== 13) i++;
            continue;
        }

        // Literal string (...)
        if (ch === 40 /* ( */) {
            i++;
            const start = i;
            let depthParen = 1;
            while (i < len && depthParen > 0) {
                const c = str.charCodeAt(i);
                if (c === 92 /* \ */) {
                    i += 2;
                    continue;
                }
                if (c === 40) depthParen++;
                else if (c === 41) depthParen--;
                i++;
            }
            const inner = str.slice(start, depthParen === 0 ? i - 1 : i);
            if (inText) strOps.push({ type: 'lit', val: inner });
            continue;
        }

        // Dict << ... >> vs Hex string < ... >
        if (ch === 60 /* < */) {
            if (str.charCodeAt(i + 1) === 60) {
                // Skip balanced << ... >> inline dictionary (e.g. /Corel_OTF <<...>>)
                i += 2;
                let dDepth = 1;
                while (i < len && dDepth > 0) {
                    const c = str.charCodeAt(i);
                    if (c === 40) {
                        i++;
                        let pd = 1;
                        while (i < len && pd > 0) {
                            if (str.charCodeAt(i) === 92) { i += 2; continue; }
                            if (str.charCodeAt(i) === 40) pd++;
                            else if (str.charCodeAt(i) === 41) pd--;
                            i++;
                        }
                        continue;
                    }
                    if (c === 60 && str.charCodeAt(i + 1) === 60) { dDepth++; i += 2; continue; }
                    if (c === 62 && str.charCodeAt(i + 1) === 62) { dDepth--; i += 2; continue; }
                    i++;
                }
                continue;
            }
            i++;
            const start = i;
            while (i < len && str.charCodeAt(i) !== 62 /* > */) i++;
            if (inText) strOps.push({ type: 'hex', val: str.slice(start, i) });
            if (i < len) i++;
            continue;
        }

        if (ch === 62 /* > */) {
            i++;
            continue;
        }

        // Array [...] (capture only during BT..ET for TJ arrays; skip fast outside BT)
        if (ch === 91 /* [ */) {
            i++;
            const start = i;
            let aDepth = 1;
            while (i < len && aDepth > 0) {
                const c = str.charCodeAt(i);
                if (c === 40) {
                    i++;
                    let pd = 1;
                    while (i < len && pd > 0) {
                        if (str.charCodeAt(i) === 92) { i += 2; continue; }
                        if (str.charCodeAt(i) === 40) pd++;
                        else if (str.charCodeAt(i) === 41) pd--;
                        i++;
                    }
                    continue;
                }
                if (c === 91) aDepth++;
                else if (c === 93) aDepth--;
                i++;
            }
            if (inText) {
                strOps.push({ type: 'arr', val: str.slice(start, aDepth === 0 ? i - 1 : i) });
            }
            continue;
        }

        // Name /...
        if (ch === 47 /* / */) {
            const start = i;
            i++;
            while (i < len) {
                const c = str.charCodeAt(i);
                if (c <= 32 || c === 47 || c === 60 || c === 62 || c === 91 || c === 93 || c === 40 || c === 41 || c === 123 || c === 125) break;
                i++;
            }
            lastName = str.slice(start, i);
            continue;
        }

        // Number (+, -, ., 0-9)
        if ((ch >= 48 && ch <= 57) || ch === 45 || ch === 43 || ch === 46) {
            const start = i;
            i++;
            while (i < len) {
                const c = str.charCodeAt(i);
                if ((c >= 48 && c <= 57) || c === 46 || c === 45 || c === 43) i++;
                else break;
            }
            const val = parseFloat(str.slice(start, i));
            if (!Number.isNaN(val)) {
                numOps.push(val);
                if (numOps.length > 16) numOps.shift();
            }
            continue;
        }

        // Operator keyword
        const start = i;
        while (i < len) {
            const c = str.charCodeAt(i);
            if (c <= 32 || c === 47 || c === 60 || c === 62 || c === 91 || c === 93 || c === 40 || c === 41 || c === 37) break;
            i++;
        }
        const op = str.slice(start, i);

        switch (op) {
            case 'q':
                ctmStack.push([...ctm] as Matrix);
                numOps.length = 0;
                break;
            case 'Q':
                ctm = ctmStack.pop() || [...initCtm] as Matrix;
                numOps.length = 0;
                break;
            case 'cm':
                if (numOps.length >= 6) {
                    const m = numOps.slice(-6) as Matrix;
                    ctm = mulMatrix(m, ctm);
                }
                numOps.length = 0;
                break;
            case 'm':
                if (numOps.length >= 2) {
                    finalizeSubpathAsRect();
                    subPtsX = [numOps[numOps.length - 2]];
                    subPtsY = [numOps[numOps.length - 1]];
                    curX = subPtsX[0];
                    curY = subPtsY[0];
                    startX = curX;
                    startY = curY;
                    pathHasCurves = false;
                    pathOverflow = false;
                }
                numOps.length = 0;
                break;
            case 'l':
                if (numOps.length >= 2) {
                    const nx = numOps[numOps.length - 2];
                    const ny = numOps[numOps.length - 1];
                    const [px0, py0] = transformPt(curX, curY, ctm);
                    const [px1, py1] = transformPt(nx, ny, ctm);
                    if (Math.abs(px1 - px0) <= 1.5) {
                        const segH = Math.abs(py1 - py0);
                        if (segH >= 12 && segH <= 140) {
                            pendingVSegs.push({
                                x: (px0 + px1) / 2,
                                y0: Math.min(py0, py1),
                                y1: Math.max(py0, py1),
                            });
                        }
                    }
                    curX = nx;
                    curY = ny;
                    if (!pathOverflow) {
                        if (subPtsX.length < 8) {
                            subPtsX.push(nx);
                            subPtsY.push(ny);
                        } else {
                            pathOverflow = true;
                        }
                    }
                }
                numOps.length = 0;
                break;
            case 'c':
                pathHasCurves = true;
                if (numOps.length >= 6) {
                    curX = numOps[numOps.length - 2];
                    curY = numOps[numOps.length - 1];
                }
                numOps.length = 0;
                break;
            case 'v':
            case 'y':
                pathHasCurves = true;
                if (numOps.length >= 4) {
                    curX = numOps[numOps.length - 2];
                    curY = numOps[numOps.length - 1];
                }
                numOps.length = 0;
                break;
            case 're':
                if (numOps.length >= 4) {
                    const rx = numOps[numOps.length - 4];
                    const ry = numOps[numOps.length - 3];
                    const rw = numOps[numOps.length - 2];
                    const rh = numOps[numOps.length - 1];
                    const [p1x, p1y] = transformPt(rx, ry, ctm);
                    const [p2x, p2y] = transformPt(rx + rw, ry + rh, ctm);
                    const x0 = Math.min(p1x, p2x);
                    const x1 = Math.max(p1x, p2x);
                    const y0 = Math.min(p1y, p2y);
                    const y1 = Math.max(p1y, p2y);
                    if (x1 - x0 >= 12 && y1 - y0 >= 8) {
                        pendingRects.push({ x0, y0, x1, y1 });
                    }
                }
                numOps.length = 0;
                break;
            case 'h': {
                const [px0, py0] = transformPt(curX, curY, ctm);
                const [px1, py1] = transformPt(startX, startY, ctm);
                if (Math.abs(px1 - px0) <= 1.5) {
                    const segH = Math.abs(py1 - py0);
                    if (segH >= 12 && segH <= 140) {
                        pendingVSegs.push({
                            x: (px0 + px1) / 2,
                            y0: Math.min(py0, py1),
                            y1: Math.max(py0, py1),
                        });
                    }
                }
                finalizeSubpathAsRect();
                subPtsX = [];
                subPtsY = [];
                numOps.length = 0;
                break;
            }
            case 'S':
            case 's':
            case 'f':
            case 'F':
            case 'f*':
            case 'B':
            case 'B*':
            case 'b':
            case 'b*':
                flushPaintedPath();
                numOps.length = 0;
                break;
            case 'n':
                resetPath();
                numOps.length = 0;
                break;
            case 'BT':
                inText = true;
                tm = [...IDENTITY_MATRIX];
                tlm = [...IDENTITY_MATRIX];
                strOps = [];
                numOps.length = 0;
                break;
            case 'ET':
                inText = false;
                strOps = [];
                numOps.length = 0;
                break;
            case 'Tf':
                if (inText && lastName) {
                    curFontName = lastName;
                    if (numOps.length >= 1) curFontSize = Math.abs(numOps[numOps.length - 1]) || 10;
                }
                numOps.length = 0;
                break;
            case 'TL':
                if (numOps.length >= 1) textLeading = numOps[numOps.length - 1];
                numOps.length = 0;
                break;
            case 'Tm':
                if (inText && numOps.length >= 6) {
                    tm = numOps.slice(-6) as Matrix;
                    tlm = [...tm] as Matrix;
                }
                numOps.length = 0;
                break;
            case 'Td':
                if (inText && numOps.length >= 2) {
                    const tx = numOps[numOps.length - 2];
                    const ty = numOps[numOps.length - 1];
                    tlm = mulMatrix([1, 0, 0, 1, tx, ty], tlm);
                    tm = [...tlm] as Matrix;
                }
                numOps.length = 0;
                break;
            case 'TD':
                if (inText && numOps.length >= 2) {
                    const tx = numOps[numOps.length - 2];
                    const ty = numOps[numOps.length - 1];
                    textLeading = -ty;
                    tlm = mulMatrix([1, 0, 0, 1, tx, ty], tlm);
                    tm = [...tlm] as Matrix;
                }
                numOps.length = 0;
                break;
            case 'T*':
                if (inText) {
                    tlm = mulMatrix([1, 0, 0, 1, 0, -textLeading], tlm);
                    tm = [...tlm] as Matrix;
                }
                numOps.length = 0;
                break;
            case 'Tj':
            case "'":
            case '"': {
                if (op === "'" || op === '"') {
                    tlm = mulMatrix([1, 0, 0, 1, 0, -textLeading], tlm);
                    tm = [...tlm] as Matrix;
                }
                const s = strOps.pop();
                if (inText && s) {
                    const dec = fontDecoders.get(curFontName);
                    const decoded =
                        s.type === 'hex' ? decodeHexString(s.val, dec) : decodeLiteralString(s.val);
                    emitText(decoded);
                }
                strOps.length = 0;
                numOps.length = 0;
                break;
            }
            case 'TJ': {
                const s = strOps.pop();
                if (inText && s && s.type === 'arr') {
                    const dec = fontDecoders.get(curFontName);
                    let joined = '';
                    const inner = s.val;
                    let k = 0;
                    while (k < inner.length) {
                        const kc = inner.charCodeAt(k);
                        if (kc === 40) {
                            k++;
                            const st = k;
                            let pd = 1;
                            while (k < inner.length && pd > 0) {
                                if (inner.charCodeAt(k) === 92) { k += 2; continue; }
                                if (inner.charCodeAt(k) === 40) pd++;
                                else if (inner.charCodeAt(k) === 41) pd--;
                                k++;
                            }
                            joined += decodeLiteralString(inner.slice(st, pd === 0 ? k - 1 : k));
                            continue;
                        }
                        if (kc === 60) {
                            k++;
                            const st = k;
                            while (k < inner.length && inner.charCodeAt(k) !== 62) k++;
                            joined += decodeHexString(inner.slice(st, k), dec);
                            if (k < inner.length) k++;
                            continue;
                        }
                        // Large negative kerning indicates space between tokens
                        if (kc === 45 || (kc >= 48 && kc <= 57)) {
                            const st = k;
                            k++;
                            while (k < inner.length && ((inner.charCodeAt(k) >= 48 && inner.charCodeAt(k) <= 57) || inner.charCodeAt(k) === 46)) k++;
                            const kern = parseFloat(inner.slice(st, k));
                            if (kern < -180 && joined && !joined.endsWith(' ')) joined += ' ';
                            continue;
                        }
                        k++;
                    }
                    emitText(joined);
                }
                strOps.length = 0;
                numOps.length = 0;
                break;
            }
            case 'Do': {
                if (xobjects && lastName) {
                    const xKey = PDFName.of(lastName.replace(/^\//, ''));
                    const xRef = xobjects.get(xKey);
                    const xStream = xRef ? doc.context.lookup(xRef) : null;
                    const xDict =
                        xStream instanceof PDFRawStream
                            ? xStream.dict
                            : (xStream as unknown as { dict?: PDFDict } | null)?.dict;
                    if (xStream && xDict) {
                        const subtype = xDict.get(PDFName.of('Subtype'));
                        if (subtype && subtype.toString() === '/Form') {
                            const subStr = decompressStream(xStream);
                            const matArr = doc.context.lookupMaybe(xDict.get(PDFName.of('Matrix')), PDFArray);
                            let formMat: Matrix = [...IDENTITY_MATRIX];
                            if (matArr && matArr.size() === 6) {
                                formMat = [
                                    Number(matArr.get(0).toString()) || 0,
                                    Number(matArr.get(1).toString()) || 0,
                                    Number(matArr.get(2).toString()) || 0,
                                    Number(matArr.get(3).toString()) || 0,
                                    Number(matArr.get(4).toString()) || 0,
                                    Number(matArr.get(5).toString()) || 0,
                                ];
                            }
                            const formRes =
                                doc.context.lookupMaybe(xDict.get(PDFName.of('Resources')), PDFDict) || resources;
                            scanContentStream(subStr, formRes, doc, mulMatrix(formMat, ctm), out, depth + 1);
                        }
                    }
                }
                numOps.length = 0;
                break;
            }
            default:
                numOps.length = 0;
                strOps.length = 0;
                break;
        }
    }
}

function scanPage(page: PDFPage, doc: PDFDocument): ScanResult {
    const out: ScanResult = { rects: [], vSegments: [], textSpans: [] };
    const contents = page.node.Contents();
    if (!contents) return out;

    const resources = page.node.Resources();
    const arr = contents instanceof PDFArray ? contents.asArray() : [contents];

    for (const ref of arr) {
        const streamObj = doc.context.lookup(ref);
        const str = decompressStream(streamObj);
        if (str) {
            scanContentStream(str, resources, doc, IDENTITY_MATRIX, out, 0);
        }
    }
    return out;
}

function rectWidth(r: PdfRect): number {
    return r.x1 - r.x0;
}

function rectHeight(r: PdfRect): number {
    return r.y1 - r.y0;
}

function pointInsideRect(x: number, y: number, r: PdfRect, pad = 4): boolean {
    return x >= r.x0 - pad && x <= r.x1 + pad && y >= r.y0 - pad && y <= r.y1 + pad;
}

function fitTextInCell(
    cell: PdfRect,
    leftWipeFlush: boolean,
    todayStr: string,
    font: PDFFont,
    source: DateStampTarget['source']
): DateStampTarget {
    const w = rectWidth(cell);
    const h = rectHeight(cell);
    const insetX = Math.min(2.0, Math.max(1.2, w * 0.02));
    const insetY = Math.min(1.8, Math.max(1.2, h * 0.07));

    const wipeRect: PdfRect = {
        x0: leftWipeFlush ? cell.x0 : cell.x0 + insetX,
        y0: cell.y0 + insetY,
        x1: cell.x1 - insetX,
        y1: cell.y1 - insetY,
    };

    let fontSize = Math.min(11.5, Math.max(7.5, h * 0.45));
    const maxTextW = Math.max(20, rectWidth(wipeRect) - 6);
    let textW = font.widthOfTextAtSize(todayStr, fontSize);
    if (textW > maxTextW) {
        fontSize = Math.max(6.5, fontSize * (maxTextW / textW));
        textW = font.widthOfTextAtSize(todayStr, fontSize);
    }

    const textX = wipeRect.x0 + (rectWidth(wipeRect) - textW) / 2;
    const baselineY = cell.y0 + (h - 0.718 * fontSize) / 2;

    return { wipeRect, textX, baselineY, fontSize, source };
}

/**
 * Resolves the exact Date stamp placement box on a single PDF page using:
 * 1) Proportional 2-column approval details table geometry + internal divider / split cell
 * 2) Contextual decoded `Date:` text label + enclosing rectangle or date baseline fallback
 * Returns null if the page has no approval details box (artwork-only pages are left untouched).
 */
export function resolveDateStampTargetForPage(
    scan: ScanResult,
    todayStr: string,
    font: PDFFont
): DateStampTarget | null {
    const { rects, vSegments, textSpans } = scan;

    // Tier 1: Locate CorelDRAW-style Approval Details Table Row 1 (Left ~252.3 x 24.1, Right ~195.1 x 24.1 or 99.6+95.6)
    interface TableCandidate {
        left: PdfRect;
        rowH: number;
        rightX0: number;
        rightX1: number;
        singleR?: PdfRect;
        splitS2?: PdfRect;
        score: number;
    }

    const candidates: TableCandidate[] = [];

    for (const L of rects) {
        const wL = rectWidth(L);
        const h = rectHeight(L);
        if (h < 12 || h > 60 || wL < 140 || wL > 480) continue;
        const leftAspect = wL / h;
        if (leftAspect < 7.2 || leftAspect > 14.0) continue;

        // Deduplicate multiple rects covering the exact same cell
        let singleR: PdfRect | undefined;
        let splitS1: PdfRect | undefined;
        let splitS2: PdfRect | undefined;

        for (const r of rects) {
            if (r === L) continue;
            if (Math.abs(r.y0 - L.y0) > 3.5 || Math.abs(r.y1 - L.y1) > 3.5) continue;
            const wr = rectWidth(r);

            // Single Right Cell (~195.1) touching L.x1
            if (Math.abs(r.x0 - L.x1) <= 4.0) {
                const ratio = wL / wr;
                if (ratio >= 1.12 && ratio <= 1.50) {
                    singleR = r;
                    break;
                }
                // Split S1 (~99.6) touching L.x1
                if (wr >= wL * 0.30 && wr <= wL * 0.50) {
                    splitS1 = r;
                }
            }
        }

        if (!singleR && splitS1) {
            for (const r of rects) {
                if (r === L || r === splitS1) continue;
                if (Math.abs(r.y0 - L.y0) > 3.5 || Math.abs(r.y1 - L.y1) > 3.5) continue;
                if (Math.abs(r.x0 - splitS1.x1) <= 4.0) {
                    const combinedW = r.x1 - splitS1.x0;
                    const ratio = wL / combinedW;
                    if (ratio >= 1.12 && ratio <= 1.50) {
                        splitS2 = r;
                        break;
                    }
                }
            }
        }

        if (!singleR && !splitS2) continue;

        const rightX0 = L.x1;
        const rightX1 = singleR ? singleR.x1 : splitS2!.x1;
        const totalRightW = rightX1 - rightX0;

        // Verify stacked rows beneath Row 1 (in PDF bottom-up coords, Row 2 sits below L.y0)
        let stackedRows = 0;
        let curBottom = L.y0;
        for (let row = 0; row < 4; row++) {
            const hasRowBelow = rects.some(
                (r) =>
                    Math.abs(r.y1 - curBottom) <= 4.0 &&
                    Math.abs(rectHeight(r) - h) <= 4.0 &&
                    (Math.abs(r.x0 - L.x0) <= 4.0 || Math.abs(r.x1 - rightX1) <= 4.0)
            );
            if (!hasRowBelow) break;
            stackedRows++;
            curBottom -= h;
        }

        const isExactTemplateSize =
            Math.abs(wL - 252.34) <= 6 && Math.abs(totalRightW - 195.13) <= 6 && Math.abs(h - 24.1) <= 3;

        if (stackedRows === 0 && !isExactTemplateSize) continue;

        let score = stackedRows * 10;
        if (isExactTemplateSize) score += 25;
        score -= Math.abs(wL / totalRightW - 1.293) * 10;

        // Boost if approval table labels/dates appear near or inside this table
        const tableBox: PdfRect = {
            x0: L.x0 - 5,
            y0: L.y0 - h * 3.5,
            x1: rightX1 + 5,
            y1: L.y1 + 5,
        };
        const hasApprovalWords = textSpans.some(
            (s) =>
                pointInsideRect(s.x0, s.baselineY, tableBox, 8) &&
                /(date\s*:|item\s*:|product|actual\s*size|varnish|artwork|\b\d{1,2}[-./]\d{1,2}[-./]\d{2,4}\b)/i.test(
                    s.text
                )
        );
        if (hasApprovalWords) score += 20;
        if (splitS2) score += 5; // split Row 1 strongly identifies top row

        candidates.push({ left: L, rowH: h, rightX0, rightX1, singleR, splitS2, score });
    }

    if (candidates.length > 0) {
        candidates.sort((a, b) => b.score - a.score);
        const best = candidates[0];
        const wR = best.rightX1 - best.rightX0;
        const row1Y0 = best.left.y0;
        const row1Y1 = best.left.y1;

        if (best.splitS2) {
            const s2 = best.splitS2;
            const dateLbl = textSpans.find(
                (s) =>
                    /\bdate\s*:?/i.test(s.text) &&
                    pointInsideRect(s.x0, s.baselineY, { x0: s2.x0, y0: row1Y0, x1: s2.x0 + rectWidth(s2) * 0.5, y1: row1Y1 }, 4)
            );
            const dateVal = textSpans.find(
                (s) =>
                    /\b\d{1,2}[-./]\d{1,2}[-./]\d{2,4}\b/.test(s.text) &&
                    pointInsideRect(s.x0, s.baselineY, s2, 4)
            );
            const minSafeSplitX = s2.x0 + rectWidth(s2) * 0.268;
            let subX0 = minSafeSplitX;
            if (dateLbl && dateVal) {
                subX0 = Math.max(dateLbl.x0 + 16, Math.min(dateLbl.x1 + 1.0, dateVal.x0 - 1.5));
            } else if (dateLbl) {
                subX0 = Math.max(s2.x0 + rectWidth(s2) * 0.22, dateLbl.x1 + 1.5);
            } else if (dateVal && dateVal.x0 > s2.x0 + rectWidth(s2) * 0.22) {
                subX0 = Math.max(minSafeSplitX, dateVal.x0 - 1.5);
            }
            return fitTextInCell(
                { x0: subX0, y0: row1Y0, x1: s2.x1, y1: row1Y1 },
                true,
                todayStr,
                font,
                'table-split'
            );
        }

        // Single right cell (195.1pt): look for Row-1 vertical divider at ~36%..65% width (87.65..96.15pt)
        const vDividers = vSegments
            .filter(
                (v) =>
                    v.x >= best.rightX0 + wR * 0.36 &&
                    v.x <= best.rightX0 + wR * 0.65 &&
                    v.y0 <= row1Y0 + 3.5 &&
                    v.y1 >= row1Y1 - 3.5
            )
            .sort((a, b) => {
                // Prefer exact Row-1 height divider, then rightmost within [0.36..0.65]
                const diffA = Math.abs((a.y1 - a.y0) - best.rowH);
                const diffB = Math.abs((b.y1 - b.y0) - best.rowH);
                if (Math.abs(diffA - diffB) > 4) return diffA - diffB;
                return b.x - a.x;
            });

        if (vDividers.length > 0) {
            const divX = vDividers[0].x;
            return fitTextInCell(
                { x0: divX, y0: row1Y0, x1: best.rightX1, y1: row1Y1 },
                false,
                todayStr,
                font,
                'table-vline'
            );
        }

        // No explicit vertical line found inside SingleRight cell -> use Date: text or proportional +47.8%
        const dateLbl = textSpans.find(
            (s) =>
                /\bdate\s*:?/i.test(s.text) &&
                pointInsideRect(s.x0, s.baselineY, { x0: best.rightX0, y0: row1Y0, x1: best.rightX1, y1: row1Y1 }, 4)
        );
        if (dateLbl) {
            return fitTextInCell(
                { x0: Math.max(best.rightX0 + wR * 0.38, dateLbl.x1 + 2), y0: row1Y0, x1: best.rightX1, y1: row1Y1 },
                true,
                todayStr,
                font,
                'table-text'
            );
        }

        return fitTextInCell(
            { x0: best.rightX0 + wR * 0.478, y0: row1Y0, x1: best.rightX1, y1: row1Y1 },
            false,
            todayStr,
            font,
            'table-vline'
        );
    }

    // Tier 2: Text-only contextual Date: detector (for non-standard artwork approval templates)
    const dateLabels = textSpans.filter((s) => {
        if (!/^(?:date|dated?)\s*:?$/i.test(s.text) && !/^date\s*:/i.test(s.text)) return false;
        if (/^(?:mfg|exp|expiry|rev|revision|version)/i.test(s.text)) return false;
        // Must sit near approval table metadata (avoid leaflet clinical "Date of revision" text)
        const nearMeta = textSpans.some(
            (o) =>
                o !== s &&
                Math.abs(o.x0 - s.x0) < 350 &&
                Math.abs(o.baselineY - s.baselineY) < 160 &&
                /^(?:product\s*name|item|actual\s*size|varnish|artwork\s*code|colours?|material)\s*:?/i.test(o.text)
        );
        return nearMeta;
    });

    if (dateLabels.length > 0) {
        const lbl = dateLabels[0];
        // Check if enclosed in a rect
        const enclosingRects = rects
            .filter(
                (r) =>
                    rectWidth(r) >= 40 &&
                    rectHeight(r) >= 12 &&
                    rectHeight(r) <= 60 &&
                    pointInsideRect(lbl.x0, lbl.baselineY, r, 2)
            )
            .sort((a, b) => rectWidth(a) * rectHeight(a) - rectWidth(b) * rectHeight(b));

        if (enclosingRects.length > 0) {
            const box = enclosingRects[0];
            return fitTextInCell(
                { x0: Math.max(box.x0 + 2, lbl.x1 + 2), y0: box.y0, x1: box.x1, y1: box.y1 },
                true,
                todayStr,
                font,
                'text-fallback'
            );
        }

        const rightVal = textSpans.find(
            (s) =>
                s !== lbl &&
                Math.abs(s.baselineY - lbl.baselineY) <= 10 &&
                s.x0 > lbl.x1 - 2 &&
                s.x0 < lbl.x1 + 140 &&
                /\b\d{1,2}[-./]\d{1,2}[-./]\d{2,4}\b/.test(s.text)
        );

        const targetSize = rightVal ? Math.max(7.5, Math.min(12, rightVal.fontSize)) : Math.max(8, Math.min(11, lbl.fontSize));
        const textW = font.widthOfTextAtSize(todayStr, targetSize);
        const targetX = rightVal ? rightVal.x0 : lbl.x1 + 8;
        const targetY = rightVal ? rightVal.baselineY : lbl.baselineY;
        const boxW = Math.max(textW + 6, rightVal ? rightVal.x1 - rightVal.x0 + 6 : 64);

        return {
            wipeRect: {
                x0: targetX - 2,
                y0: targetY - targetSize * 0.32,
                x1: targetX + boxW,
                y1: targetY + targetSize * 1.05,
            },
            textX: targetX,
            baselineY: targetY,
            fontSize: targetSize,
            source: 'text-fallback',
        };
    }

    return null;
}

export interface StampSummary {
    buffer: Buffer;
    totalPages: number;
    stampedPages: { pageNumber: number; source: string; target: DateStampTarget }[];
}

/**
 * Stamps today's formatted date accurately into each artwork page's Approval Details Date box.
 * Leaves artwork-only pages (which have no approval box) untouched, and strips any prior stamp overlays first.
 */
export async function stampTodayDateOnAllPagesWithReport(
    inputBuffer: Uint8Array | Buffer,
    todayStr: string
): Promise<StampSummary> {
    const pdfDoc = await PDFDocument.load(inputBuffer);
    const pages = pdfDoc.getPages();
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

    const stampedPages: StampSummary['stampedPages'] = [];

    for (let idx = 0; idx < pages.length; idx++) {
        const page = pages[idx];
        stripPriorStampStreams(page, pdfDoc);

        const scan = scanPage(page, pdfDoc);
        const target = resolveDateStampTargetForPage(scan, todayStr, font);
        if (!target) continue;

        const { wipeRect, textX, baselineY, fontSize, source } = target;
        page.pushOperators(beginMarkedContent('CpackDateStamp'));
        page.drawRectangle({
            x: wipeRect.x0,
            y: wipeRect.y0,
            width: Math.max(10, wipeRect.x1 - wipeRect.x0),
            height: Math.max(6, wipeRect.y1 - wipeRect.y0),
            color: rgb(1, 1, 1),
        });
        page.drawText(todayStr, {
            x: textX,
            y: baselineY,
            size: fontSize,
            font,
            color: rgb(0, 0, 0),
        });
        page.pushOperators(endMarkedContent());

        stampedPages.push({ pageNumber: idx + 1, source, target });
    }

    const modifiedBytes = await pdfDoc.save();
    return {
        buffer: Buffer.from(modifiedBytes),
        totalPages: pages.length,
        stampedPages,
    };
}

export async function stampTodayDateOnAllPages(
    inputBuffer: Uint8Array | Buffer,
    todayStr: string
): Promise<Buffer> {
    const { buffer } = await stampTodayDateOnAllPagesWithReport(inputBuffer, todayStr);
    return buffer;
}
