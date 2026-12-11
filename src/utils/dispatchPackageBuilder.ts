import fs from 'fs';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import { supabase } from '@/utils/supabase/client';
import {
    appendCoasToMergedDoc,
    getCompanyBranding,
    ORDER_COA_SELECT_QUERY,
} from '@/utils/generateCoaPdf';
import {
    getZohoAccessToken,
    findZohoInvoiceSummaryByNumber,
    fetchZohoInvoiceDetail,
    getZohoSyncSnapshotByInvoiceNumber,
    reconcileZohoInvoiceWithOrders,
} from '@/utils/zohoSync';

export interface CompilePackageOptions {
    baseUrl?: string;
    cookieHeader?: string;
    useDiskCache?: boolean;
    zohoId?: string;
    orgId?: string;
    lastModifiedTime?: string;
}

const globalForPdfCache = globalThis as unknown as {
    __cpackDispatchPdfCache?: Map<string, { buffer: Buffer; fileName: string; key: string }>;
};

function getWarmPdfCache(): Map<string, { buffer: Buffer; fileName: string; key: string }> {
    if (!globalForPdfCache.__cpackDispatchPdfCache) {
        globalForPdfCache.__cpackDispatchPdfCache = new Map();
    }
    return globalForPdfCache.__cpackDispatchPdfCache;
}

/**
 * Resolves an existing Dispatch Documents PDF for an invoice number:
 * 1. Returns cached PDF from warm memory, public/downloads, or C:\Users\Admin\Downloads if present.
 * 2. Otherwise fetches the official Tax Invoice from Zoho Books (3 copies) and
 *    renders each linked order's exact COA from /orders/[id]/coa via Chromium in parallel.
 */
export async function compileDispatchPackageForInvoice(
    invoiceNumber: string,
    options: CompilePackageOptions = {}
): Promise<{ buffer: Buffer; fileName: string } | null> {
    const trimmed = (invoiceNumber || '').trim();
    if (!trimmed) return null;

    const fileName = `Dispatch_Documents_${trimmed}.pdf`;
    const candidates = [
        path.join(process.cwd(), 'public', 'downloads', fileName),
        path.join(process.cwd(), 'public', 'downloads', `Dispatch_Package_${trimmed}.pdf`),
        path.join('C:', 'Users', 'Admin', 'Downloads', fileName),
    ];

    const findCachedPdfOnDisk = (minMtimeMs = 0): { buffer: Buffer; fileName: string } | null => {
        for (const p of candidates) {
            if (fs.existsSync(p)) {
                try {
                    const stat = fs.statSync(p);
                    if (!minMtimeMs || isNaN(minMtimeMs) || stat.mtimeMs >= minMtimeMs) {
                        return { buffer: fs.readFileSync(p), fileName };
                    }
                } catch {
                    // Ignore read/stat errors and regenerate
                }
            }
        }
        return null;
    };

    // Creative Enterprise (P-) invoices exist only in Supabase, not in Zoho Books
    if (trimmed.toUpperCase().startsWith('P-')) {
        if (options.useDiskCache !== false) {
            const cached = findCachedPdfOnDisk();
            if (cached) return cached;
        }
        return null;
    }

    let zohoInvoiceId = options.zohoId || '';
    let matchedOrgId = options.orgId || '';
    let zModStr = options.lastModifiedTime || '';
    let accessToken: string | null = null;
    let reconciledChanged = false;

    const hasFastHints = Boolean(zohoInvoiceId && matchedOrgId);

    if (hasFastHints) {
        accessToken = await getZohoAccessToken();
        if (!accessToken) {
            throw new Error('Failed to obtain Zoho access token');
        }
    } else {
        const [token, existingSnap] = await Promise.all([
            getZohoAccessToken(),
            getZohoSyncSnapshotByInvoiceNumber(trimmed),
        ]);
        accessToken = token;
        if (!accessToken) {
            if (options.useDiskCache !== false) {
                const cached = findCachedPdfOnDisk();
                if (cached) return cached;
            }
            throw new Error('Failed to obtain Zoho access token');
        }

        const found = await findZohoInvoiceSummaryByNumber(trimmed, accessToken);
        if (!found) {
            return null;
        }

        matchedOrgId = found.orgId;
        zohoInvoiceId = found.summary.invoice_id;
        zModStr = found.summary.last_modified_time || '';

        if (
            !existingSnap ||
            (zModStr && existingSnap.lastModifiedTime !== zModStr) ||
            (found.summary.status || '').toLowerCase() === 'void'
        ) {
            const detail = await fetchZohoInvoiceDetail(matchedOrgId, zohoInvoiceId, accessToken);
            if (detail) {
                const rec = await reconcileZohoInvoiceWithOrders({
                    zohoDetail: detail,
                    orgId: matchedOrgId,
                    existingSnap,
                });
                reconciledChanged = rec.changed;
            }
        }
    }

    const cacheKey = `${trimmed}:${zModStr || zohoInvoiceId}`;
    const warmCache = getWarmPdfCache();
    if (options.useDiskCache !== false && !reconciledChanged) {
        const memHit = warmCache.get(trimmed);
        if (memHit && memHit.key === cacheKey) {
            return { buffer: memHit.buffer, fileName: memHit.fileName };
        }
        const zModMs = zModStr ? Date.parse(zModStr) : 0;
        const freshCached = findCachedPdfOnDisk(zModMs);
        if (freshCached) {
            return freshCached;
        }
    }

    // Run Zoho Tax Invoice PDF download AND live /orders/[id]/coa COA rendering in parallel!
    const zohoPdfPromise = (async () => {
        const pdfFetchRes = await fetch(
            `https://www.zohoapis.com/books/v3/invoices/${zohoInvoiceId}?organization_id=${matchedOrgId}&accept=pdf`,
            { headers: { Authorization: `Zoho-oauthtoken ${accessToken}` } }
        );
        if (!pdfFetchRes.ok) {
            throw new Error(`Failed to download invoice PDF from Zoho: HTTP ${pdfFetchRes.status}`);
        }
        const officialPdfBuffer = Buffer.from(await pdfFetchRes.arrayBuffer());
        return PDFDocument.load(officialPdfBuffer);
    })();

    const coasDocPromise = (async () => {
        const { data: orders } = await supabase
            .from('orders')
            .select(ORDER_COA_SELECT_QUERY)
            .eq('invoice_no', trimmed);

        const coaDoc = await PDFDocument.create();
        await appendCoasToMergedDoc(coaDoc, orders || [], {
            companyOrConfig: getCompanyBranding(trimmed),
            baseUrl: options.baseUrl,
            cookieHeader: options.cookieHeader,
            supabaseClient: supabase,
        });
        return coaDoc;
    })();

    const [zohoDoc, coaDoc] = await Promise.all([zohoPdfPromise, coasDocPromise]);

    const mergedDoc = await PDFDocument.create();
    const zohoIndices = zohoDoc.getPageIndices();
    for (let copy = 1; copy <= 3; copy++) {
        const copiedPages = await mergedDoc.copyPages(zohoDoc, zohoIndices);
        copiedPages.forEach((p) => mergedDoc.addPage(p));
    }

    const coaCount = coaDoc.getPageCount();
    if (coaCount > 0) {
        const copiedCoaPages = await mergedDoc.copyPages(coaDoc, coaDoc.getPageIndices());
        copiedCoaPages.forEach((p) => mergedDoc.addPage(p));
    }

    const finalBuffer = Buffer.from(await mergedDoc.save());

    // Store in bounded warm RAM cache (max 12 PDFs)
    warmCache.delete(trimmed);
    warmCache.set(trimmed, { buffer: finalBuffer, fileName, key: cacheKey });
    if (warmCache.size > 12) {
        const oldestKey = warmCache.keys().next().value;
        if (oldestKey) warmCache.delete(oldestKey);
    }

    try {
        const publicDownloadsDir = path.resolve(process.cwd(), 'public', 'downloads');
        if (!fs.existsSync(publicDownloadsDir)) fs.mkdirSync(publicDownloadsDir, { recursive: true });
        fs.writeFileSync(path.join(publicDownloadsDir, fileName), finalBuffer);
    } catch {}

    try {
        const winDownloadsPath = path.join('C:', 'Users', 'Admin', 'Downloads', fileName);
        fs.writeFileSync(winDownloadsPath, finalBuffer);
    } catch {}

    return { buffer: finalBuffer, fileName };
}
