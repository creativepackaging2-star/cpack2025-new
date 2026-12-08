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
    findZohoInvoiceByNumber,
    listZohoSyncSnapshots,
    reconcileZohoInvoiceWithOrders,
} from '@/utils/zohoSync';

export interface CompilePackageOptions {
    baseUrl?: string;
    cookieHeader?: string;
    useDiskCache?: boolean;
}

/**
 * Resolves an existing Dispatch Documents PDF for an invoice number:
 * 1. Returns cached PDF from public/downloads or C:\Users\Admin\Downloads if present.
 * 2. Otherwise fetches the official Tax Invoice from Zoho Books (3 copies) and
 *    renders each linked order's exact COA from /orders/[id]/coa via headless Chromium.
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

    const accessToken = await getZohoAccessToken();
    if (!accessToken) {
        if (options.useDiskCache !== false) {
            const cached = findCachedPdfOnDisk();
            if (cached) return cached;
        }
        throw new Error('Failed to obtain Zoho access token');
    }

    const found = await findZohoInvoiceByNumber(trimmed, accessToken);
    if (!found) {
        return null;
    }

    const matchedOrgId = found.orgId;
    const zohoInvoiceId = found.detail.invoice_id;
    const zModStr = found.detail.last_modified_time || found.summary.last_modified_time || '';
    const zModMs = zModStr ? Date.parse(zModStr) : 0;

    // Ensure Supabase orders match Zoho's live line items before trusting any cached PDF or rendering COAs
    const snapshots = await listZohoSyncSnapshots();
    const existingSnap = snapshots.get(trimmed);
    let reconciledChanged = false;
    if (
        !existingSnap ||
        (zModStr && existingSnap.lastModifiedTime !== zModStr) ||
        (found.detail.status || '').toLowerCase() === 'void'
    ) {
        const rec = await reconcileZohoInvoiceWithOrders({
            zohoDetail: found.detail,
            orgId: matchedOrgId,
            existingSnap,
        });
        reconciledChanged = rec.changed;
    }

    if (options.useDiskCache !== false && !reconciledChanged) {
        const freshCached = findCachedPdfOnDisk(zModMs);
        if (freshCached) {
            return freshCached;
        }
    }

    const pdfFetchRes = await fetch(
        `https://www.zohoapis.com/books/v3/invoices/${zohoInvoiceId}?organization_id=${matchedOrgId}&accept=pdf`,
        { headers: { Authorization: `Zoho-oauthtoken ${accessToken}` } }
    );
    if (!pdfFetchRes.ok) {
        throw new Error(`Failed to download invoice PDF from Zoho: HTTP ${pdfFetchRes.status}`);
    }

    const officialPdfBuffer = Buffer.from(await pdfFetchRes.arrayBuffer());
    const zohoDoc = await PDFDocument.load(officialPdfBuffer);

    const mergedDoc = await PDFDocument.create();
    const zohoIndices = zohoDoc.getPageIndices();
    for (let copy = 1; copy <= 3; copy++) {
        const copiedPages = await mergedDoc.copyPages(zohoDoc, zohoIndices);
        copiedPages.forEach((p) => mergedDoc.addPage(p));
    }

    const { data: orders } = await supabase
        .from('orders')
        .select(ORDER_COA_SELECT_QUERY)
        .eq('invoice_no', trimmed);

    const brand = getCompanyBranding(trimmed);

    await appendCoasToMergedDoc(mergedDoc, orders || [], {
        companyOrConfig: brand,
        baseUrl: options.baseUrl,
        cookieHeader: options.cookieHeader,
        supabaseClient: supabase,
    });

    const finalBuffer = Buffer.from(await mergedDoc.save());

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
