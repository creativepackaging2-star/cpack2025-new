import { PDFDocument, PDFFont, rgb, StandardFonts } from 'pdf-lib';
import type { SupabaseClient } from '@supabase/supabase-js';
import fs from 'fs';
import path from 'path';
import puppeteer, { type Browser } from 'puppeteer-core';

export interface CoaOrderData {
    id?: number;
    order_id?: string;
    product_name?: string;
    customer_name?: string;
    delivery_address?: string;
    delivery_date?: string;
    order_date?: string;
    quantity?: number;
    qty_delivered?: number;
    batch_no?: string;
    invoice_no?: string;
    artwork_code?: string;
    specification?: string;
    specs?: string;
    gsm_value?: string;
    construction?: string;
    construction_type?: string;
    dimension?: string;
    category_name?: string;
    folding?: string;
    folding_dim?: string;
    folding_dimension?: string;
    from_our_company?: string;
    pasting_type?: string;
    paper_type_name?: string;
    print_size?: string;
    ink?: string;
    plate_no?: string;
    coating?: string;
    special_effects?: string;
    artwork_pdf?: string;
    artwork_cdr?: string;
    products?: {
        id?: string;
        product_name?: string;
        artwork_code?: string;
        dimension?: string;
        folding?: string;
        folding_dim?: string;
        delivery_address_id?: number;
        ink?: string;
        plate_no?: string;
        coating?: string;
        special_effects?: string;
        specs?: string;
        artwork_pdf?: string;
        artwork_cdr?: string;
        specifications?: { name?: string } | null;
        pasting?: { name?: string } | null;
        constructions?: { name?: string } | null;
        gsm?: { name?: string } | null;
        paper_types?: { name?: string } | null;
        sizes?: { name?: string } | null;
    } | null;
}

export interface CoaCompanyConfig {
    name: string;
    address: string;
    email: string;
    mobile: string;
    gstn: string;
    logo_file: string;
    sign_file: string;
    proprietor_label: string;
    logo_width: string;
}

/** Shared Supabase select fragment matching /orders/[id]/coa and /orders/summary/coa. */
export const ORDER_COA_SELECT_QUERY = `
    *,
    products (
        id,
        product_name,
        artwork_code,
        dimension,
        folding,
        folding_dim,
        delivery_address_id,
        ink,
        plate_no,
        coating,
        special_effects,
        specs,
        artwork_pdf,
        artwork_cdr,
        specifications!fk_specification (name),
        pasting!fk_pasting (name),
        constructions!fk_construction (name),
        gsm!fk_gsm (name),
        paper_types!fk_paper_type (name),
        sizes!fk_size (name)
    )
`;

export function getCompanyBranding(companyOrInvoice?: string): CoaCompanyConfig {
    const s = (companyOrInvoice || '').toLowerCase();
    if (s.includes('printer') || s.startsWith('s-')) {
        return {
            name: 'CREATIVE PRINTERS',
            address: '14, Parshva Sadan, 228 Dr. Annie Besant Road, Worli, Mumbai 400030 INDIA',
            email: 'creativepackaging@outlook.com',
            mobile: '8097032001',
            gstn: '27CGTPS8217E1ZT',
            logo_file: 'public/logo_printers.png',
            sign_file: 'public/sign_printers.png',
            proprietor_label: 'Proprietor',
            logo_width: '200px',
        };
    }
    if (s.includes('enter') || s.startsWith('p-')) {
        return {
            name: 'CREATIVE ENTERPRISE',
            address: '14, Parshva Sadan, 228 Dr. Annie Besant Road, Worli, Mumbai 400030 INDIA',
            email: 'creativepackaging@outlook.com',
            mobile: '9146178720',
            gstn: '27AARHP2206E1Z8',
            logo_file: 'public/creative_logo.png',
            sign_file: 'public/pr_shah_sign_new.png',
            proprietor_label: 'Proprietor',
            logo_width: '240px',
        };
    }
    return {
        name: 'CREATIVE PACKAGING',
        address: '14, Parshva Sadan, 228 Dr. Annie Besant Road, Worli, Mumbai 400030 INDIA',
        email: 'creativepackaging@outlook.com',
        mobile: '8097032001',
        gstn: '27AAIPS3624G1ZL',
        logo_file: 'public/logo_packaging.png',
        sign_file: 'public/sign_packaging.png',
        proprietor_label: 'Authorised Signatory',
        logo_width: '160px',
    };
}

function getBase64DataUri(relativeFilePath: string): string {
    try {
        const absPath = path.resolve(process.cwd(), relativeFilePath);
        if (fs.existsSync(absPath)) {
            const ext = path.extname(absPath).slice(1) || 'png';
            const base64 = fs.readFileSync(absPath).toString('base64');
            return `data:image/${ext};base64,${base64}`;
        }
    } catch {}
    return '';
}

export function generateBatchNoFromDate(dateStr: string | null | undefined): string {
    if (!dateStr) return '';
    const date = new Date(dateStr);
    if (isNaN(date.getTime())) return '';
    const dd = String(date.getDate()).padStart(2, '0');
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const yy = String(date.getFullYear()).slice(-2);
    return `${dd}${mm}${yy}`;
}

export function calculateBatchNo(pName: string, cName: string, dDate: string): string {
    const datePart = generateBatchNoFromDate(dDate);
    if (!datePart) return '';
    const namePart = (pName || '').replace(/\s+/g, '').substring(0, 6).toUpperCase();
    const catPart = (cName || 'X').substring(0, 1).toUpperCase();
    return `${namePart}${datePart}${catPart}`;
}

/**
 * Applies the exact live Product Master & Delivery Address overrides used by
 * /orders/[id]/coa and /orders/summary/coa.
 */
export async function enrichOrderForCoa<T extends CoaOrderData>(
    ord: T,
    supabaseClient?: SupabaseClient
): Promise<T> {
    const enriched: CoaOrderData = { ...ord };

    if (enriched.products) {
        const p = enriched.products;

        if (p.product_name) enriched.product_name = p.product_name;
        if (p.dimension) enriched.dimension = p.dimension;
        if (p.artwork_code) enriched.artwork_code = p.artwork_code;
        if (p.ink) enriched.ink = p.ink;
        if (p.plate_no) enriched.plate_no = p.plate_no;
        if (p.coating) enriched.coating = p.coating;
        if (p.special_effects) enriched.special_effects = p.special_effects;
        if (p.specs) enriched.specs = p.specs;
        if (p.artwork_pdf) enriched.artwork_pdf = p.artwork_pdf;
        if (p.artwork_cdr) enriched.artwork_cdr = p.artwork_cdr;

        if (p.specifications?.name) enriched.specification = p.specifications.name;
        if (p.pasting?.name) enriched.pasting_type = p.pasting.name;
        if (p.constructions?.name) enriched.construction_type = p.constructions.name;
        if (p.gsm?.name) enriched.gsm_value = p.gsm.name;
        if (p.paper_types?.name) enriched.paper_type_name = p.paper_types.name;
        if (p.sizes?.name) enriched.print_size = p.sizes.name;

        if (!enriched.folding) enriched.folding = p.folding;
        if (!enriched.folding_dim) enriched.folding_dim = p.folding_dim;

        if (!enriched.delivery_address && p.delivery_address_id && supabaseClient) {
            try {
                const { data: addressData } = await supabaseClient
                    .from('delivery_addresses')
                    .select('name')
                    .eq('id', p.delivery_address_id)
                    .single();
                if (addressData?.name) {
                    enriched.delivery_address = addressData.name;
                }
            } catch {}
        }
    }

    if (!enriched.delivery_date) {
        enriched.delivery_date = new Date().toISOString().slice(0, 10);
    }

    if (!enriched.batch_no && enriched.product_name && enriched.delivery_date) {
        enriched.batch_no = calculateBatchNo(
            enriched.product_name,
            enriched.category_name || '',
            enriched.delivery_date
        );
    }

    if (!enriched.customer_name || !String(enriched.customer_name).trim()) {
        enriched.customer_name = 'BDR Pharmaceuticals International Pvt. Ltd.';
    }

    return enriched as T;
}

/** Extracts the request origin so headless Chrome can open the live /orders/[id]/coa route. */
export function getRequestOrigin(req: Request): string {
    const forwardedHost = req.headers.get('x-forwarded-host');
    const host = forwardedHost || req.headers.get('host');
    if (host) {
        const forwardedProto = req.headers.get('x-forwarded-proto');
        const proto = forwardedProto || (host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https');
        return `${proto}://${host}`;
    }
    try {
        return new URL(req.url).origin;
    } catch {
        return '';
    }
}

function escapeCoaHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

const COA_GOOGLE_FONTS_LINK =
    'https://fonts.googleapis.com/css2?family=Great+Vibes&family=Herr+Von+Muellerhoff&family=Montserrat:ital,wght@0,100..900;1,100..900&display=swap';

const COA_SHARED_CSS = `
@page {
    size: A4 portrait;
    margin: 0;
}
* {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
}
body {
    font-family: 'Montserrat', system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif;
    color: #000;
    background: #fff;
    line-height: 1.25;
    -webkit-font-smoothing: antialiased;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
}
.coa-container {
    width: 210mm;
    min-height: 296mm;
    max-height: 296.5mm;
    overflow: hidden;
    margin: 0 auto;
    padding: 15mm;
    background: white;
    display: flex;
    flex-direction: column;
    page-break-after: always;
    break-after: page;
}
.coa-container:last-child {
    page-break-after: auto;
    break-after: auto;
}
.font-signature-alt {
    font-family: 'Herr Von Muellerhoff', cursive;
}
`;

function renderCoaContainerHtml(ord: CoaOrderData, brand: CoaCompanyConfig): string {
    const logoUri = getBase64DataUri(brand.logo_file);
    const signUri = getBase64DataUri(brand.sign_file);

    const todayDate = new Date().toLocaleDateString('en-GB');
    const deliveryDateStr = ord.delivery_date ? new Date(ord.delivery_date).toLocaleDateString('en-GB') : todayDate;
    const mfgDateStr = ord.delivery_date
        ? new Date(ord.delivery_date).toLocaleDateString('en-GB')
        : (ord.order_date ? new Date(ord.order_date).toLocaleDateString('en-GB') : todayDate);

    let batchNo = ord.batch_no || '';
    if (!batchNo && ord.product_name) {
        batchNo = calculateBatchNo(ord.product_name, ord.category_name || '', ord.delivery_date || new Date().toISOString());
    }

    const qty = (ord.qty_delivered || ord.quantity || 0).toLocaleString();
    const isSplit = Boolean(ord.order_id?.includes('-P') || ord.order_id?.includes('SPLIT-'));
    const isInsert = (ord.category_name || '').toLowerCase().includes('insert') || (ord.product_name || '').toLowerCase().includes('leaflet');
    const folding = ord.folding_dim || ord.folding_dimension || '';

    const specValue = escapeCoaHtml(ord.specification || ord.specs || '<<[Specification]>>');
    const constValue = escapeCoaHtml(ord.construction || ord.construction_type || 'As per approved specimen');
    const dimValue = escapeCoaHtml(ord.dimension || '');
    const custName = escapeCoaHtml(ord.customer_name || 'BDR Pharmaceuticals International Pvt. Ltd.');
    const delivAddr = escapeCoaHtml(ord.delivery_address || '<<[Delivery Address]>>');
    const prodName = escapeCoaHtml(ord.product_name || '<<[Product Name]>>');
    const gsmVal = escapeCoaHtml(ord.gsm_value || '');
    const foldingEsc = escapeCoaHtml(folding);

    return `<div class="coa-container">
    <!-- Header -->
    <div style="margin-bottom: 2rem; border-bottom: 2px solid #1e293b; padding-bottom: 1rem;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.5rem;">
            <div style="width: ${brand.logo_width};">
                ${logoUri ? `<img src="${logoUri}" alt="${escapeCoaHtml(brand.name)}" style="max-width: 100%; height: auto; object-fit: contain;" />` : `<h2 style="font-weight: bold; color: #1e293b;">${escapeCoaHtml(brand.name)}</h2>`}
            </div>
        </div>
        <div style="font-size: 11px; font-weight: 500; color: #475569; margin-top: 0.5rem; line-height: 1.4;">
            <p>${escapeCoaHtml(brand.address)}</p>
            <p style="margin-top: 0.25rem;">Email: ${escapeCoaHtml(brand.email)} | M: ${escapeCoaHtml(brand.mobile)} | GSTN: ${escapeCoaHtml(brand.gstn)}</p>
        </div>
    </div>

    <!-- Title -->
    <div style="text-align: center; margin-bottom: 2rem;">
        <h1 style="font-size: 1.5rem; font-weight: bold; text-transform: uppercase; letter-spacing: 0.025em; border-bottom: 1px solid black; display: inline-block; padding-bottom: 0.25rem;">Certificate of Analysis</h1>
    </div>

    <!-- Customer Section -->
    <div style="margin-bottom: 1.5rem; font-size: 13px; display: flex; flex-direction: column; gap: 0.25rem;">
        <div style="display: flex;">
            <span style="width: 9rem; font-weight: bold; color: #1e293b; flex-shrink: 0;">Customer Name:</span>
            <span style="font-weight: 600;">${custName}</span>
        </div>
        <div style="display: flex; align-items: flex-start;">
            <span style="width: 9rem; font-weight: bold; color: #1e293b; flex-shrink: 0;">Address:</span>
            <span style="flex: 1; white-space: pre-wrap;">${delivAddr}</span>
        </div>
    </div>

    <!-- Order Details List -->
    <div style="border: 1px solid #cbd5e1; border-radius: 0.5rem; padding: 1rem; margin-bottom: 1.5rem; font-size: 13px; background-color: rgba(248, 250, 252, 0.5);">
        <div style="display: grid; grid-template-columns: 1fr 1fr; column-gap: 2rem; row-gap: 0.5rem;">
            <div style="display: flex; border-bottom: 1px solid #e2e8f0; padding-bottom: 0.25rem;">
                <span style="width: 8rem; font-weight: bold; color: #334155; flex-shrink: 0;">Date :</span>
                <span>${escapeCoaHtml(deliveryDateStr)}</span>
            </div>
            <div style="display: flex; border-bottom: 1px solid #e2e8f0; padding-bottom: 0.25rem;">
                <span style="width: 8rem; font-weight: bold; color: #334155; flex-shrink: 0;">Date of Mfg.:</span>
                <span>${escapeCoaHtml(mfgDateStr)}</span>
            </div>

            <div style="grid-column: span 2 / span 2; display: flex; border-bottom: 1px solid #e2e8f0; padding-bottom: 0.25rem;">
                <span style="width: 8rem; font-weight: bold; color: #334155; flex-shrink: 0;">Product Name :</span>
                <span style="font-weight: bold;">${prodName}</span>
            </div>

            <div style="display: flex; border-bottom: 1px solid #e2e8f0; padding-bottom: 0.25rem;">
                <span style="width: 8rem; font-weight: bold; color: #334155; flex-shrink: 0;">Quantity:</span>
                <span style="display: flex; align-items: center; gap: 0.5rem;">
                    ${qty}
                    ${isSplit ? `<span style="font-size: 9px; font-weight: 900; color: #b45309; background-color: #fffbeb; padding: 0.125rem 0.375rem; border-radius: 0.25rem; border: 1px solid #fef3c7; text-transform: uppercase;">Split Lot</span>` : ''}
                </span>
            </div>
            <div style="display: flex; border-bottom: 1px solid #e2e8f0; padding-bottom: 0.25rem;">
                <span style="width: 8rem; font-weight: bold; color: #334155; flex-shrink: 0;">Batch No:</span>
                <span>${escapeCoaHtml(batchNo || '<<[Batch No]>>')}</span>
            </div>

            <div style="display: flex; border-bottom: 1px solid #e2e8f0; padding-bottom: 0.25rem;">
                <span style="width: 8rem; font-weight: bold; color: #334155; flex-shrink: 0;">Invoice No:</span>
                <span>${escapeCoaHtml(ord.invoice_no || '<<[Inv no]>>')}</span>
            </div>
            <div style="display: flex; border-bottom: 1px solid #e2e8f0; padding-bottom: 0.25rem;">
                <span style="width: 8rem; font-weight: bold; color: #334155; flex-shrink: 0;">Artwork Code:</span>
                <span>${escapeCoaHtml(ord.artwork_code || '<<[artwork code]>>')}</span>
            </div>
        </div>
    </div>

    <!-- Analysis Table -->
    <div style="margin-bottom: 2rem;">
        <table style="width: 100%; border-collapse: collapse; border: 1px solid #1e293b; font-size: 13px;">
            <thead>
                <tr style="background-color: #f1f5f9;">
                    <th style="border: 1px solid #1e293b; padding: 0.5rem; width: 3.5rem; text-align: center; font-weight: bold;">Sr No</th>
                    <th style="border: 1px solid #1e293b; padding: 0.5rem; width: 8rem; text-align: left; font-weight: bold;">Test</th>
                    <th style="border: 1px solid #1e293b; padding: 0.5rem; text-align: left; font-weight: bold;">Specification</th>
                    <th style="border: 1px solid #1e293b; padding: 0.5rem; width: 8rem; text-align: center; font-weight: bold;">Observation</th>
                </tr>
            </thead>
            <tbody>
                <tr>
                    <td style="border: 1px solid #1e293b; padding: 0.5rem; text-align: center;">1</td>
                    <td style="border: 1px solid #1e293b; padding: 0.5rem; font-weight: 500;">Description</td>
                    <td style="border: 1px solid #1e293b; padding: 0.5rem;">${specValue}</td>
                    <td style="border: 1px solid #1e293b; padding: 0.5rem; text-align: center; font-weight: bold; color: #047857;">OK</td>
                </tr>
                <tr>
                    <td style="border: 1px solid #1e293b; padding: 0.5rem; text-align: center;">2</td>
                    <td style="border: 1px solid #1e293b; padding: 0.5rem; font-weight: 500;">GSM</td>
                    <td style="border: 1px solid #1e293b; padding: 0.5rem;">${gsmVal ? `${gsmVal} +/- 5%` : '&lt;&lt;[gsm]&gt;&gt; +/- 5%'}</td>
                    <td style="border: 1px solid #1e293b; padding: 0.5rem; text-align: center;">
                        <span style="font-weight: bold; color: #047857;">OK</span>
                        ${gsmVal ? `<div style="font-size: 10px; color: #64748b;">${gsmVal}</div>` : ''}
                    </td>
                </tr>
                <tr>
                    <td style="border: 1px solid #1e293b; padding: 0.5rem; text-align: center;">3</td>
                    <td style="border: 1px solid #1e293b; padding: 0.5rem; font-weight: 500;">Construction</td>
                    <td style="border: 1px solid #1e293b; padding: 0.5rem;">
                        ${constValue}
                        ${isInsert && foldingEsc ? `<span> (${foldingEsc})</span>` : ''}
                    </td>
                    <td style="border: 1px solid #1e293b; padding: 0.5rem; text-align: center;">
                        <span style="font-weight: bold; color: #047857;">OK</span>
                        ${isInsert && foldingEsc ? `<div style="font-size: 10px; color: #64748b;">(${foldingEsc})</div>` : ''}
                    </td>
                </tr>
                <tr>
                    <td style="border: 1px solid #1e293b; padding: 0.5rem; text-align: center;">4</td>
                    <td style="border: 1px solid #1e293b; padding: 0.5rem; font-weight: 500;">Dimensions</td>
                    <td style="border: 1px solid #1e293b; padding: 0.5rem;">${dimValue ? `${dimValue} mm +/-2mm` : '&lt;&lt;[Dimension]&gt;&gt;mm +/-2mm'}</td>
                    <td style="border: 1px solid #1e293b; padding: 0.5rem; text-align: center;">
                        <span style="font-weight: bold; color: #047857;">OK</span>
                        ${dimValue ? `<div style="font-size: 10px; color: #64748b;">${dimValue}</div>` : ''}
                    </td>
                </tr>
                <tr>
                    <td style="border: 1px solid #1e293b; padding: 0.5rem; text-align: center;">5</td>
                    <td style="border: 1px solid #1e293b; padding: 0.5rem; font-weight: 500;">Shade</td>
                    <td style="border: 1px solid #1e293b; padding: 0.5rem;">Will comply with shade</td>
                    <td style="border: 1px solid #1e293b; padding: 0.5rem; text-align: center; font-weight: bold; color: #047857;">OK</td>
                </tr>
            </tbody>
        </table>
    </div>

    <!-- Signature Section -->
    <div style="margin-top: 2rem; margin-bottom: 1rem;">
        <div style="display: flex; justify-content: space-between; align-items: flex-end; margin-bottom: 1rem;">
            <div style="font-size: 13px;">
                <p style="font-weight: bold; color: #334155;">Checked By : Laxman</p>
                <div class="font-signature-alt" style="margin-top: 0.25rem; font-size: 2.25rem; color: #1e3a8a; transform: rotate(-3deg); margin-left: 0.5rem; line-height: 1;">LS</div>
            </div>
            <div style="text-align: right; font-size: 13px;">
                <p style="font-weight: bold; color: #334155;">Approved By : Saahil</p>
                <div class="font-signature-alt" style="margin-top: 0.25rem; font-size: 2.25rem; color: #1e3a8a; transform: rotate(-2deg); margin-left: auto; margin-right: 1rem; line-height: 1;">Sps</div>
            </div>
        </div>

        <div style="text-align: right; font-size: 13px;">
            <p style="color: #1e40af; font-weight: bold; text-transform: uppercase; letter-spacing: 0.05em; font-size: 0.875rem;">For ${escapeCoaHtml(brand.name)}</p>
            <div style="margin-top: 0.5rem; display: flex; justify-content: flex-end;">
                <div style="text-align: center; position: relative;">
                    <div style="height: 1.75rem; display: flex; align-items: center; justify-content: center; margin-bottom: 0.25rem;">
                        ${signUri ? `<img src="${signUri}" alt="${escapeCoaHtml(brand.proprietor_label)}" style="height: 100%; width: auto; object-fit: contain;" />` : ''}
                    </div>
                    <p style="color: #1e40af; font-weight: bold; font-size: 11px; text-transform: uppercase; border-top: 1px solid #cbd5e1; padding-top: 0.25rem; display: inline-block; padding-left: 1rem; padding-right: 1rem;">${escapeCoaHtml(brand.proprietor_label)}</p>
                </div>
            </div>
        </div>
    </div>
</div>`;
}

/**
 * Generates HTML matching COATemplate.tsx + globals.css (Montserrat + Herr Von Muellerhoff).
 */
export function generateCoaHtml(ord: CoaOrderData, companyOrConfig?: string | CoaCompanyConfig): string {
    const brand = typeof companyOrConfig === 'object' && companyOrConfig !== null
        ? companyOrConfig
        : getCompanyBranding(companyOrConfig || ord.from_our_company || ord.invoice_no);

    return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>${(ord.product_name || 'Order').replace(/[^a-zA-Z0-9]/g, '_')}_COA</title>
<link rel="stylesheet" href="${COA_GOOGLE_FONTS_LINK}" />
<style>${COA_SHARED_CSS}</style>
</head>
<body>
${renderCoaContainerHtml(ord, brand)}
</body>
</html>`;
}

function generateMultiCoaHtml(entries: Array<{ ord: CoaOrderData; brand: CoaCompanyConfig }>): string {
    return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>Certificates_Of_Analysis</title>
<link rel="stylesheet" href="${COA_GOOGLE_FONTS_LINK}" />
<style>${COA_SHARED_CSS}</style>
</head>
<body>
${entries.map(({ ord, brand }) => renderCoaContainerHtml(ord, brand)).join('\n')}
</body>
</html>`;
}

async function launchCoaBrowser(): Promise<Browser> {
    const localChromeCandidates = [
        process.env.CHROME_PATH,
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        '/usr/bin/google-chrome',
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
    ].filter(Boolean) as string[];

    const localChromePath = localChromeCandidates.find((p) => fs.existsSync(p));
    if (localChromePath) {
        return puppeteer.launch({
            executablePath: localChromePath,
            headless: true,
            defaultViewport: { width: 1200, height: 1600 },
            args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
        });
    }

    // Serverless Linux (Vercel): use bundled @sparticuz/chromium
    const chromium = (await import('@sparticuz/chromium')).default;
    chromium.setGraphicsMode = false;
    const binDir = path.join(process.cwd(), 'node_modules', '@sparticuz', 'chromium', 'bin');
    const executablePath = await chromium.executablePath(fs.existsSync(binDir) ? binDir : undefined);

    return puppeteer.launch({
        executablePath,
        headless: true,
        defaultViewport: { width: 1200, height: 1600 },
        args: [...chromium.args, '--disable-dev-shm-usage'],
    });
}

async function renderOrderPageToPdfWithBrowser(
    browser: Browser,
    ord: CoaOrderData,
    brand: CoaCompanyConfig,
    baseUrl?: string,
    cookieHeader?: string
): Promise<Buffer> {
    const page = await browser.newPage();
    try {
        await page.setViewport({ width: 1200, height: 1600 });

        let printedFromLiveRoute = false;

        // Primary path: load the exact live /orders/[id]/coa page from the app
        if (baseUrl && ord.id) {
            try {
                if (cookieHeader) {
                    await page.setExtraHTTPHeaders({ cookie: cookieHeader });
                }

                const coaUrl = `${baseUrl.replace(/\/+$/, '')}/orders/${ord.id}/coa`;
                await page.goto(coaUrl, { waitUntil: 'networkidle2', timeout: 14000 });

                // Guard against redirects (e.g. Vercel preview auth or unexpected error page)
                await page.waitForSelector('.coa-container', { timeout: 10000 });
                await page.evaluate(async () => {
                    await document.fonts.ready;
                    await Promise.all(
                        Array.from(document.images).map((img) =>
                            img.complete
                                ? Promise.resolve()
                                : new Promise<void>((res) => {
                                    img.onload = () => res();
                                    img.onerror = () => res();
                                })
                        )
                    );
                });

                printedFromLiveRoute = true;
            } catch (routeErr) {
                console.warn(`Live /orders/${ord.id}/coa navigation fell back to Chromium HTML render:`, routeErr);
            }
        }

        // Secondary Chromium path: exact COATemplate HTML rendered via the same Chromium engine
        if (!printedFromLiveRoute) {
            const html = generateCoaHtml(ord, brand);
            await page.setContent(html, { waitUntil: 'networkidle0', timeout: 14000 });
            await page.evaluate(async () => {
                await document.fonts.ready;
                await Promise.all(
                    Array.from(document.images).map((img) =>
                        img.complete
                            ? Promise.resolve()
                            : new Promise<void>((res) => {
                                img.onload = () => res();
                                img.onerror = () => res();
                            })
                    )
                );
            });
        }

        await page.emulateMediaType('print');
        const pdfBytes = await page.pdf({
            format: 'A4',
            printBackground: true,
            margin: { top: '0mm', right: '0mm', bottom: '0mm', left: '0mm' },
            pageRanges: '1',
        });

        return Buffer.from(pdfBytes);
    } finally {
        await page.close().catch(() => {});
    }
}

/**
 * Compiles COATemplate HTML into an A4 PDF Buffer via Puppeteer + Chromium.
 */
export async function renderCoaHtmlToPdf(html: string): Promise<Buffer> {
    let browser: Browser | null = null;
    try {
        browser = await launchCoaBrowser();
        const page = await browser.newPage();
        await page.setViewport({ width: 1200, height: 1600 });
        await page.setContent(html, { waitUntil: 'networkidle0', timeout: 15000 });
        await page.evaluate(async () => {
            await document.fonts.ready;
        });
        await page.emulateMediaType('print');
        const pdfBytes = await page.pdf({
            format: 'A4',
            printBackground: true,
            margin: { top: '0mm', right: '0mm', bottom: '0mm', left: '0mm' },
            pageRanges: '1',
        });
        return Buffer.from(pdfBytes);
    } finally {
        if (browser) await browser.close().catch(() => {});
    }
}

export interface AppendCoasOptions {
    companyOrConfig?: string | CoaCompanyConfig;
    baseUrl?: string;
    cookieHeader?: string;
    supabaseClient?: SupabaseClient;
}

/**
 * Appends COA pages for multiple orders onto mergedDoc using ONE shared Chromium instance,
 * capturing directly from /orders/[id]/coa (with identical Chromium HTML fallback).
 */
export async function appendCoasToMergedDoc(
    mergedDoc: PDFDocument,
    orders: CoaOrderData[],
    options: AppendCoasOptions = {}
) {
    if (!orders || orders.length === 0) return;

    const enrichedOrders = await Promise.all(
        orders.map((o) => enrichOrderForCoa(o, options.supabaseClient))
    );

    let browser: Browser | null = null;
    try {
        browser = await launchCoaBrowser();
    } catch (launchErr) {
        console.warn('Headless Chromium launch failed, falling back to emergency pdf-lib drawer:', launchErr);
    }

    try {
        // Fast single-pass Chromium batch render: avoids N network round-trips & shares embedded fonts
        if (browser) {
            try {
                const entries = enrichedOrders.map((ord) => ({
                    ord,
                    brand:
                        typeof options.companyOrConfig === 'object' && options.companyOrConfig !== null
                            ? options.companyOrConfig
                            : getCompanyBranding(options.companyOrConfig || ord.from_our_company || ord.invoice_no),
                }));
                const batchPage = await browser.newPage();
                try {
                    await batchPage.setViewport({ width: 1200, height: 1600 });
                    await batchPage.setContent(generateMultiCoaHtml(entries), {
                        waitUntil: 'networkidle0',
                        timeout: 15000,
                    });
                    await batchPage.evaluate(async () => {
                        await Promise.allSettled([
                            document.fonts.load('400 36px "Herr Von Muellerhoff"'),
                            document.fonts.load('400 13px "Montserrat"'),
                            document.fonts.load('600 13px "Montserrat"'),
                            document.fonts.load('700 13px "Montserrat"'),
                        ]);
                        await document.fonts.ready;
                    });
                    await batchPage.emulateMediaType('print');
                    const batchPdf = Buffer.from(
                        await batchPage.pdf({
                            format: 'A4',
                            printBackground: true,
                            margin: { top: '0mm', right: '0mm', bottom: '0mm', left: '0mm' },
                        })
                    );
                    const coaDoc = await PDFDocument.load(batchPdf);
                    if (coaDoc.getPageCount() === enrichedOrders.length) {
                        const copied = await mergedDoc.copyPages(coaDoc, coaDoc.getPageIndices());
                        copied.forEach((p) => mergedDoc.addPage(p));
                        return;
                    }
                    console.warn(
                        `Batch COA page count (${coaDoc.getPageCount()}) differed from orders (${enrichedOrders.length}), falling back to per-order render.`
                    );
                } finally {
                    await batchPage.close().catch(() => {});
                }
            } catch (batchErr) {
                console.warn('Batch COA Chromium render failed, falling back to per-order render:', batchErr);
            }
        }

        for (const ord of enrichedOrders) {
            const brand =
                typeof options.companyOrConfig === 'object' && options.companyOrConfig !== null
                    ? options.companyOrConfig
                    : getCompanyBranding(options.companyOrConfig || ord.from_our_company || ord.invoice_no);

            if (browser) {
                try {
                    const pdfBuffer = await renderOrderPageToPdfWithBrowser(
                        browser,
                        ord,
                        brand,
                        options.baseUrl,
                        options.cookieHeader
                    );
                    const coaDoc = await PDFDocument.load(pdfBuffer);
                    const pageCount = coaDoc.getPageCount();
                    const indices = Array.from({ length: Math.min(pageCount, 1) }, (_, idx) => idx);
                    const copied = await mergedDoc.copyPages(coaDoc, indices);
                    copied.forEach((p) => mergedDoc.addPage(p));
                    continue;
                } catch (renderErr) {
                    console.warn(`Puppeteer COA render failed for order ${ord.id}, using emergency fallback:`, renderErr);
                }
            }

            await fallbackDrawCoa(mergedDoc, ord, brand);
        }
    } finally {
        if (browser) await browser.close().catch(() => {});
    }
}

/**
 * Single-order wrapper preserved for backwards compatibility.
 */
export async function appendCoaPageToMergedDoc(
    mergedDoc: PDFDocument,
    ord: CoaOrderData,
    companyOrConfig?: string | CoaCompanyConfig,
    options?: Omit<AppendCoasOptions, 'companyOrConfig'>
) {
    await appendCoasToMergedDoc(mergedDoc, [ord], {
        ...options,
        companyOrConfig,
    });
}

function wrapLines(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
    const clean = (text || '').replace(/\r?\n/g, ' ').trim();
    if (!clean) return [''];
    const words = clean.split(/\s+/);
    const lines: string[] = [];
    let current = '';

    for (const word of words) {
        const candidate = current ? `${current} ${word}` : word;
        if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
            current = candidate;
        } else {
            if (current) lines.push(current);
            current = word;
        }
    }
    if (current) lines.push(current);
    return lines;
}

/**
 * Hardened emergency fallback drawer (never truncates address/specification or overlaps logo).
 */
async function fallbackDrawCoa(mergedDoc: PDFDocument, ord: CoaOrderData, brand: CoaCompanyConfig) {
    const A4_WIDTH = 595.28;
    const A4_HEIGHT = 841.89;
    const page = mergedDoc.addPage([A4_WIDTH, A4_HEIGHT]);

    const fontRegular = await mergedDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await mergedDoc.embedFont(StandardFonts.HelveticaBold);
    const fontItalicBold = await mergedDoc.embedFont(StandardFonts.TimesRomanBoldItalic);

    const pad = 42;
    const width = A4_WIDTH - pad * 2;
    let y = A4_HEIGHT - pad;

    // Header Logo scaled cleanly to exact CSS box width (200px->150pt, 240px->180pt, 160px->120pt)
    try {
        const logoPath = path.resolve(process.cwd(), brand.logo_file);
        if (fs.existsSync(logoPath)) {
            const logoBytes = fs.readFileSync(logoPath);
            const logoImg = await mergedDoc.embedPng(logoBytes);
            const targetW = brand.name.includes('PRINTERS') ? 150 : (brand.name.includes('ENTERPRISE') ? 180 : 120);
            const scaleFactor = targetW / logoImg.width;
            const logoDims = logoImg.scale(scaleFactor);
            page.drawImage(logoImg, {
                x: pad,
                y: y - logoDims.height,
                width: logoDims.width,
                height: logoDims.height
            });
            y -= (logoDims.height + 12);
        }
    } catch {
        page.drawText(brand.name, { x: pad, y: y - 16, size: 16, font: fontBold, color: rgb(0.1, 0.15, 0.25) });
        y -= 26;
    }

    page.drawText(brand.address, { x: pad, y, size: 8.5, font: fontRegular, color: rgb(0.28, 0.33, 0.41) });
    y -= 13;
    page.drawText(`Email: ${brand.email} | M: ${brand.mobile} | GSTN: ${brand.gstn}`, { x: pad, y, size: 8.5, font: fontRegular, color: rgb(0.28, 0.33, 0.41) });
    y -= 12;
    page.drawLine({ start: { x: pad, y }, end: { x: pad + width, y }, thickness: 1.5, color: rgb(0.12, 0.16, 0.23) });
    y -= 28;

    // Title
    const title = 'CERTIFICATE OF ANALYSIS';
    const titleSize = 17;
    const titleW = fontBold.widthOfTextAtSize(title, titleSize);
    const titleX = pad + (width - titleW) / 2;
    page.drawText(title, { x: titleX, y, size: titleSize, font: fontBold, color: rgb(0, 0, 0) });
    y -= 4;
    page.drawLine({ start: { x: titleX, y }, end: { x: titleX + titleW, y }, thickness: 1, color: rgb(0, 0, 0) });
    y -= 24;

    // Customer & wrapped Address (never truncated)
    page.drawText('Customer Name:', { x: pad, y, size: 9.5, font: fontBold, color: rgb(0.12, 0.16, 0.23) });
    page.drawText(ord.customer_name || 'BDR Pharmaceuticals International Pvt. Ltd.', { x: pad + 108, y, size: 9.5, font: fontBold, color: rgb(0, 0, 0) });
    y -= 15;

    page.drawText('Address:', { x: pad, y, size: 9.5, font: fontBold, color: rgb(0.12, 0.16, 0.23) });
    const addrLines = wrapLines(ord.delivery_address || '<<[Delivery Address]>>', fontRegular, 9.5, width - 110);
    for (const line of addrLines) {
        page.drawText(line, { x: pad + 108, y, size: 9.5, font: fontRegular, color: rgb(0.05, 0.05, 0.05) });
        y -= 13;
    }
    y -= 10;

    // Details box
    const today = new Date().toLocaleDateString('en-GB');
    const delivStr = ord.delivery_date ? new Date(ord.delivery_date).toLocaleDateString('en-GB') : today;
    const mfgStr = ord.delivery_date ? delivStr : (ord.order_date ? new Date(ord.order_date).toLocaleDateString('en-GB') : today);
    const artLines = wrapLines(ord.artwork_code || '-', fontRegular, 9, width / 2 - 100);
    const boxH = 82 + Math.max(1, artLines.length) * 12;

    page.drawRectangle({
        x: pad,
        y: y - boxH,
        width,
        height: boxH,
        color: rgb(0.97, 0.98, 0.99),
        borderColor: rgb(0.8, 0.83, 0.88),
        borderWidth: 1,
    });

    const colW = width / 2;
    let rowY = y - 18;
    page.drawText('Date :', { x: pad + 12, y: rowY, size: 9, font: fontBold, color: rgb(0.2, 0.25, 0.35) });
    page.drawText(delivStr, { x: pad + 98, y: rowY, size: 9, font: fontRegular, color: rgb(0, 0, 0) });
    page.drawText('Date of Mfg.:', { x: pad + colW + 10, y: rowY, size: 9, font: fontBold, color: rgb(0.2, 0.25, 0.35) });
    page.drawText(mfgStr, { x: pad + colW + 96, y: rowY, size: 9, font: fontRegular, color: rgb(0, 0, 0) });
    rowY -= 20;

    page.drawText('Product Name :', { x: pad + 12, y: rowY, size: 9, font: fontBold, color: rgb(0.2, 0.25, 0.35) });
    page.drawText(ord.product_name || '<<[Product Name]>>', { x: pad + 98, y: rowY, size: 9, font: fontBold, color: rgb(0, 0, 0) });
    rowY -= 20;

    page.drawText('Quantity:', { x: pad + 12, y: rowY, size: 9, font: fontBold, color: rgb(0.2, 0.25, 0.35) });
    page.drawText((ord.qty_delivered || ord.quantity || 0).toLocaleString(), { x: pad + 98, y: rowY, size: 9, font: fontRegular, color: rgb(0, 0, 0) });
    page.drawText('Batch No:', { x: pad + colW + 10, y: rowY, size: 9, font: fontBold, color: rgb(0.2, 0.25, 0.35) });
    page.drawText(ord.batch_no || '-', { x: pad + colW + 96, y: rowY, size: 9, font: fontRegular, color: rgb(0, 0, 0) });
    rowY -= 20;

    page.drawText('Invoice No:', { x: pad + 12, y: rowY, size: 9, font: fontBold, color: rgb(0.2, 0.25, 0.35) });
    page.drawText(ord.invoice_no || '-', { x: pad + 98, y: rowY, size: 9, font: fontRegular, color: rgb(0, 0, 0) });
    page.drawText('Artwork Code:', { x: pad + colW + 10, y: rowY, size: 9, font: fontBold, color: rgb(0.2, 0.25, 0.35) });
    artLines.forEach((l, idx) => {
        page.drawText(l, { x: pad + colW + 96, y: rowY - idx * 12, size: 9, font: fontRegular, color: rgb(0, 0, 0) });
    });

    y -= (boxH + 22);

    // Analysis table with wrapped multi-line specification rows
    const colSrW = 44, colTestW = 104, colObsW = 96;
    const colSpecW = width - colSrW - colTestW - colObsW;

    page.drawRectangle({ x: pad, y: y - 24, width, height: 24, color: rgb(0.94, 0.96, 0.98), borderColor: rgb(0.12, 0.16, 0.23), borderWidth: 0.9 });
    page.drawText('Sr No', { x: pad + 9, y: y - 16, size: 9, font: fontBold, color: rgb(0, 0, 0) });
    page.drawText('Test', { x: pad + colSrW + 8, y: y - 16, size: 9, font: fontBold, color: rgb(0, 0, 0) });
    page.drawText('Specification', { x: pad + colSrW + colTestW + 8, y: y - 16, size: 9, font: fontBold, color: rgb(0, 0, 0) });
    page.drawText('Observation', { x: pad + colSrW + colTestW + colSpecW + 18, y: y - 16, size: 9, font: fontBold, color: rgb(0, 0, 0) });
    y -= 24;

    const isInsert = (ord.category_name || '').toLowerCase().includes('insert') || (ord.product_name || '').toLowerCase().includes('leaflet');
    const folding = ord.folding_dim || ord.folding_dimension || '';
    const constBase = ord.construction || ord.construction_type || 'As per approved specimen';

    const testRows = [
        { sr: '1', name: 'Description', spec: ord.specification || ord.specs || '<<[Specification]>>', sub: '' },
        { sr: '2', name: 'GSM', spec: ord.gsm_value ? `${ord.gsm_value} +/- 5%` : '<<[gsm]>> +/- 5%', sub: ord.gsm_value || '' },
        { sr: '3', name: 'Construction', spec: isInsert && folding ? `${constBase} (${folding})` : constBase, sub: isInsert && folding ? `(${folding})` : '' },
        { sr: '4', name: 'Dimensions', spec: ord.dimension ? `${ord.dimension} mm +/-2mm` : '<<[Dimension]>>mm +/-2mm', sub: ord.dimension || '' },
        { sr: '5', name: 'Shade', spec: 'Will comply with shade', sub: '' },
    ];

    for (const r of testRows) {
        const specLines = wrapLines(r.spec, fontRegular, 9, colSpecW - 16);
        const rowH = Math.max(28, specLines.length * 13 + 14);

        page.drawRectangle({ x: pad, y: y - rowH, width, height: rowH, borderColor: rgb(0.12, 0.16, 0.23), borderWidth: 0.75 });
        page.drawLine({ start: { x: pad + colSrW, y }, end: { x: pad + colSrW, y: y - rowH }, thickness: 0.75, color: rgb(0.12, 0.16, 0.23) });
        page.drawLine({ start: { x: pad + colSrW + colTestW, y }, end: { x: pad + colSrW + colTestW, y: y - rowH }, thickness: 0.75, color: rgb(0.12, 0.16, 0.23) });
        page.drawLine({ start: { x: pad + colSrW + colTestW + colSpecW, y }, end: { x: pad + colSrW + colTestW + colSpecW, y: y - rowH }, thickness: 0.75, color: rgb(0.12, 0.16, 0.23) });

        const midY = y - rowH / 2 - 3;
        page.drawText(r.sr, { x: pad + 19, y: midY, size: 9, font: fontRegular, color: rgb(0, 0, 0) });
        page.drawText(r.name, { x: pad + colSrW + 8, y: midY, size: 9, font: fontRegular, color: rgb(0.05, 0.1, 0.15) });

        let specY = y - 15;
        for (const sl of specLines) {
            page.drawText(sl, { x: pad + colSrW + colTestW + 8, y: specY, size: 9, font: fontRegular, color: rgb(0.05, 0.05, 0.05) });
            specY -= 13;
        }

        const okX = pad + colSrW + colTestW + colSpecW + (colObsW - fontBold.widthOfTextAtSize('OK', 9.5)) / 2;
        page.drawText('OK', { x: okX, y: r.sub ? midY + 4 : midY, size: 9.5, font: fontBold, color: rgb(0.02, 0.48, 0.34) });
        if (r.sub) {
            const subW = fontRegular.widthOfTextAtSize(r.sub, 7.5);
            page.drawText(r.sub, { x: pad + colSrW + colTestW + colSpecW + (colObsW - subW) / 2, y: midY - 7, size: 7.5, font: fontRegular, color: rgb(0.39, 0.45, 0.55) });
        }

        y -= rowH;
    }

    y -= 36;
    page.drawText('Checked By : Laxman', { x: pad + 4, y, size: 9.5, font: fontBold, color: rgb(0.2, 0.25, 0.35) });
    page.drawText('Approved By : Saahil', { x: pad + width - 140, y, size: 9.5, font: fontBold, color: rgb(0.2, 0.25, 0.35) });
    y -= 20;
    page.drawText('LS', { x: pad + 18, y, size: 18, font: fontItalicBold, color: rgb(0.08, 0.18, 0.48) });
    page.drawText('Sps', { x: pad + width - 100, y, size: 18, font: fontItalicBold, color: rgb(0.08, 0.18, 0.48) });
    y -= 28;

    const forCompany = `For ${brand.name}`;
    const forCompanyW = fontBold.widthOfTextAtSize(forCompany, 10.5);
    page.drawText(forCompany, { x: pad + width - forCompanyW - 5, y, size: 10.5, font: fontBold, color: rgb(0.08, 0.2, 0.55) });
    y -= 6;

    try {
        const signPath = path.resolve(process.cwd(), brand.sign_file);
        if (fs.existsSync(signPath)) {
            const signBytes = fs.readFileSync(signPath);
            const signImg = await mergedDoc.embedPng(signBytes);
            const signDims = signImg.scale(0.25);
            page.drawImage(signImg, { x: pad + width - 125, y: y - signDims.height, width: signDims.width, height: signDims.height });
            y -= (signDims.height + 4);
        } else { y -= 24; }
    } catch { y -= 24; }

    const propLabel = brand.proprietor_label.toUpperCase();
    const propLabelW = fontBold.widthOfTextAtSize(propLabel, 8.5);
    page.drawLine({ start: { x: pad + width - 130, y }, end: { x: pad + width - 10, y }, thickness: 0.75, color: rgb(0.7, 0.75, 0.8) });
    y -= 11;
    page.drawText(propLabel, { x: pad + width - 120 + (100 - propLabelW) / 2, y, size: 8.5, font: fontBold, color: rgb(0.08, 0.2, 0.55) });
}
