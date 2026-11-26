import fs from 'fs';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import { supabase } from '@/utils/supabase/client';
import {
    appendCoasToMergedDoc,
    getCompanyBranding,
    ORDER_COA_SELECT_QUERY,
} from '@/utils/generateCoaPdf';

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

    if (options.useDiskCache !== false) {
        const candidates = [
            path.join(process.cwd(), 'public', 'downloads', fileName),
            path.join(process.cwd(), 'public', 'downloads', `Dispatch_Package_${trimmed}.pdf`),
            path.join('C:', 'Users', 'Admin', 'Downloads', fileName),
        ];

        for (const p of candidates) {
            if (fs.existsSync(p)) {
                return { buffer: fs.readFileSync(p), fileName };
            }
        }
    }

    const zohoClientId = process.env.ZOHO_CLIENT_ID || '1000.KQGYJ0LFL0T9WADU4SCLRN3EW2QQIK';
    const zohoClientSecret = process.env.ZOHO_CLIENT_SECRET || '4830f463f279d0aa784dcede69553d81307437d76d';
    const zohoRefreshToken = process.env.ZOHO_REFRESH_TOKEN || '1000.a1389a71ee7491506a5800d9ddcb7c44.fcdb49d63bcba81f27489c06e92d1d7c';

    const tokenRes = await fetch(
        `https://accounts.zoho.com/oauth/v2/token?refresh_token=${zohoRefreshToken}&client_id=${zohoClientId}&client_secret=${zohoClientSecret}&grant_type=refresh_token`,
        { method: 'POST' }
    );
    const tokenData = await tokenRes.json();
    const accessToken = tokenData.access_token;
    if (!accessToken) throw new Error('Failed to obtain Zoho access token');

    const orgIds = ['649079892', '651108650'];
    if (trimmed.startsWith('S-')) {
        orgIds.reverse();
    }

    let zohoInvoiceId: string | null = null;
    let matchedOrgId = orgIds[0];

    for (const orgId of orgIds) {
        const searchRes = await fetch(
            `https://www.zohoapis.com/books/v3/invoices?organization_id=${orgId}&invoice_number=${encodeURIComponent(trimmed)}`,
            { headers: { Authorization: `Zoho-oauthtoken ${accessToken}` } }
        );
        const searchData = await searchRes.json();
        if (searchData.invoices && searchData.invoices.length > 0) {
            zohoInvoiceId = searchData.invoices[0].invoice_id;
            matchedOrgId = orgId;
            break;
        }
    }

    if (!zohoInvoiceId) {
        return null;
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
    for (let copy = 1; copy <= 3; copy++) {
        const [copiedPage] = await mergedDoc.copyPages(zohoDoc, [0]);
        mergedDoc.addPage(copiedPage);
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
