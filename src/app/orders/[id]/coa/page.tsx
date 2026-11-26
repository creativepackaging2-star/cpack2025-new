'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { supabase } from '@/utils/supabase/client';
import { Order } from '@/types';
import COATemplate from '@/components/COATemplate';

export default function COAPage() {
    const params = useParams();
    // Safely get ID from params
    const id = params ? (params.id as string) : null;

    const [order, setOrder] = useState<Order | null>(null);
    const [selectedCompany, setSelectedCompany] = useState<'Enterprise' | 'Printers' | 'Packaging'>('Enterprise');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    // Helper to generate batch no if missing
    const generateBatchNoFromDate = (dateStr: string | null | undefined) => {
        if (!dateStr) return '';
        const date = new Date(dateStr);
        if (isNaN(date.getTime())) return '';
        const dd = String(date.getDate()).padStart(2, '0');
        const mm = String(date.getMonth() + 1).padStart(2, '0');
        const yy = String(date.getFullYear()).slice(-2);
        return `${dd}${mm}${yy}`;
    };

    const calculateBatchNo = (pName: string, cName: string, dDate: string) => {
        const datePart = generateBatchNoFromDate(dDate);
        if (!datePart) return '';
        const namePart = (pName || '').replace(/\s+/g, '').substring(0, 6).toUpperCase();
        const catPart = (cName || 'X').substring(0, 1).toUpperCase();
        return `${namePart}${datePart}${catPart}`;
    };

    useEffect(() => {
        const fetchOrder = async () => {
            if (!id) {
                setLoading(false);
                return;
            }

            try {
                if (id === 'sample') {
                    const sampleOrder: Order = {
                        id: 0,
                        order_id: 'ORD/25-26/1024',
                        product_name: 'AZITHROMYCIN TABLETS 500MG (FOIL CARTON)',
                        customer_name: 'MEDICARE PHARMACEUTICALS PVT. LTD.',
                        delivery_address: 'Plot No. 12-B, Pharma City, Selaqui, Dehradun, Uttarakhand - 248011',
                        quantity: 25000,
                        order_date: '2025-12-20',
                        batch_no: 'AZ-FL-9921',
                        invoice_no: 'CP/2245/25',
                        artwork_code: 'ART-AZI-500-V4',
                        specs: '300 GSM SBS BOARD, 4 COLOR OFFSET + MATTE VARNISH + DIE-CUTTING + LINE EMBOSSING',
                        specification: '300 GSM SBS BOARD, 4 COLOR OFFSET + MATTE VARNISH + DIE-CUTTING + LINE EMBOSSING',
                        construction: 'Pasting / Side Seams',
                        gsm_value: '300',
                        dimension: '105 x 45 x 125',
                        from_our_company: 'Packaging',
                        status: 'Complete',
                        progress: 'Ready',
                        category_name: 'Inserts',
                        folding_dimension: '(100 x 50)',
                        created_at: new Date().toISOString(),
                        updated_at: new Date().toISOString()
                    } as any;
                    setOrder(sampleOrder);
                } else {
                    let { data: orderData, error: sbError } = await supabase
                        .from('orders')
                        .select(`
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
                        `)
                        .eq('id', id)
                        .single();

                    if (sbError) throw sbError;

                    // Fallback logic for missing data & Live Specs Override
                    if (orderData.products) {
                        const p = orderData.products;

                        // LIVE OVERRIDES from Product Master
                        if (p.product_name) orderData.product_name = p.product_name;
                        if (p.dimension) orderData.dimension = p.dimension;
                        if (p.artwork_code) orderData.artwork_code = p.artwork_code;
                        if (p.ink) orderData.ink = p.ink;
                        if (p.plate_no) orderData.plate_no = p.plate_no;
                        if (p.coating) orderData.coating = p.coating;
                        if (p.special_effects) orderData.special_effects = p.special_effects;
                        if (p.specs) orderData.specs = p.specs;
                        if (p.artwork_pdf) orderData.artwork_pdf = p.artwork_pdf;
                        if (p.artwork_cdr) orderData.artwork_cdr = p.artwork_cdr;

                        // Linked Tables Overrides
                        if (p.specifications?.name) orderData.specification = p.specifications.name;
                        if (p.pasting?.name) orderData.pasting_type = p.pasting.name;
                        if (p.constructions?.name) orderData.construction_type = p.constructions.name;
                        if (p.gsm?.name) orderData.gsm_value = p.gsm.name;
                        if (p.paper_types?.name) orderData.paper_type_name = p.paper_types.name;
                        if (p.sizes?.name) orderData.print_size = p.sizes.name;

                        // Fill missing folding info
                        if (!orderData.folding) orderData.folding = p.folding;
                        if (!orderData.folding_dim) orderData.folding_dim = p.folding_dim;

                        // Fill missing delivery address
                        if (!orderData.delivery_address && p.delivery_address_id) {
                            const { data: addressData } = await supabase
                                .from('delivery_addresses')
                                .select('name')
                                .eq('id', p.delivery_address_id)
                                .single();

                            if (addressData) {
                                orderData.delivery_address = addressData.name;
                            }
                        }
                    }

                    // Delivery date has to be same as invoice date unless filled otherwise
                    if (!orderData.delivery_date) {
                        orderData.delivery_date = new Date().toISOString().slice(0, 10);
                    }

                    // Force batch no calculation as per system formula
                    if (!orderData.batch_no && orderData.product_name && orderData.delivery_date) {
                        orderData.batch_no = calculateBatchNo(orderData.product_name, orderData.category_name || '', orderData.delivery_date);
                    }

                    // Customer name fallback
                    if (!orderData.customer_name || !orderData.customer_name.trim()) {
                        orderData.customer_name = 'BDR Pharmaceuticals International Pvt. Ltd.';
                    }

                    setOrder(orderData);

                    // Auto-select company based on 'from_our_company' or invoice prefix
                    const companySource = (orderData.from_our_company || orderData.invoice_no || '').toLowerCase();
                    if (companySource.includes('printer') || companySource.startsWith('s-')) setSelectedCompany('Printers');
                    else if (companySource.includes('pack') || companySource.startsWith('u-')) setSelectedCompany('Packaging');
                    else setSelectedCompany('Enterprise');
                }
            } catch (err: any) {
                console.error('Fetch error:', err);
                setError(err.message);
            } finally {
                setLoading(false);
            }
        };

        fetchOrder();
    }, [id]);

    useEffect(() => {
        if (order && order.product_name) {
            // Sanitize filename to be safe
            const safeName = order.product_name.replace(/[^a-z0-9]/gi, '_').replace(/_+/g, '_');
            document.title = `${safeName}.COA`;
        }
    }, [order]);

    if (loading) return <div className="p-20 text-center font-bold">Loading Order #{id}...</div>;
    if (error) return <div className="p-20 text-center text-red-500 font-bold">Error: {error}</div>;
    if (!order) return <div className="p-20 text-center text-gray-500">Order not found.</div>;

    return (
        <div className="min-h-screen bg-slate-100 py-4 md:py-10 print:p-0 print:bg-white flex flex-col items-center print:block">
            {/* Action Bar */}
            <div className="mb-6 flex flex-wrap justify-center gap-3 md:gap-4 print:hidden items-center px-4 max-w-full">
                {/* Company Selector */}
                <select
                    value={selectedCompany}
                    onChange={(e) => setSelectedCompany(e.target.value as any)}
                    className="w-full sm:w-auto px-4 py-2 rounded-full border border-slate-300 bg-white font-bold text-sm text-slate-700 shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                    <option value="Enterprise">Creative Enterprise</option>
                    <option value="Printers">Creative Printers</option>
                    <option value="Packaging">Creative Packaging</option>
                </select>

                <div className="flex flex-wrap justify-center gap-2">
                    <button
                        onClick={() => window.print()}
                        className="flex-1 sm:flex-none px-6 py-2 bg-blue-600 text-white rounded-full font-bold text-sm hover:bg-blue-700 shadow-lg active:scale-95 transition-all"
                    >
                        Print
                    </button>
                    <button
                        onClick={() => window.print()}
                        className="flex-1 sm:flex-none px-6 py-2 bg-emerald-600 text-white rounded-full font-bold text-sm hover:bg-emerald-700 shadow-lg active:scale-95 transition-all"
                    >
                        PDF
                    </button>
                    <button
                        onClick={() => window.close()}
                        className="px-6 py-2 bg-white text-slate-600 rounded-full font-bold text-sm border border-slate-200 hover:bg-slate-50 transition-colors"
                    >
                        Close
                    </button>
                </div>
            </div>

            <div className="bg-white shadow-2xl print:shadow-none mx-2 md:mx-0 overflow-x-auto max-w-full">
                <COATemplate order={order} companyType={selectedCompany} />
            </div>
        </div>
    );
}
