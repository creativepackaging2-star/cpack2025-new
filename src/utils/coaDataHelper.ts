import type { SupabaseClient } from '@supabase/supabase-js';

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
    status?: string;
    progress?: string;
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

export function resolveCoaCompanyType(ord?: Pick<CoaOrderData, 'from_our_company' | 'invoice_no'> | null): 'Enterprise' | 'Printers' | 'Packaging' {
    const companySource = (ord?.from_our_company || ord?.invoice_no || '').toLowerCase();
    if (companySource.includes('printer') || companySource.startsWith('s-')) return 'Printers';
    if (companySource.includes('pack') || companySource.startsWith('u-')) return 'Packaging';
    return 'Enterprise';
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
