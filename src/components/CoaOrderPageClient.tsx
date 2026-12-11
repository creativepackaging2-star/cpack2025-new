'use client';

import React, { useEffect, useState } from 'react';
import { supabase } from '@/utils/supabase/client';
import { Order } from '@/types';
import COATemplate from '@/components/COATemplate';
import {
    CoaOrderData,
    enrichOrderForCoa,
    ORDER_COA_SELECT_QUERY,
    resolveCoaCompanyType,
} from '@/utils/coaDataHelper';

interface CoaOrderPageClientProps {
    orderId: string;
    initialOrder?: Order | null;
    initialCompany?: 'Enterprise' | 'Printers' | 'Packaging';
}

const SAMPLE_ORDER = {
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
    created_at: '2025-12-20T00:00:00.000Z',
    updated_at: '2025-12-20T00:00:00.000Z',
} as unknown as Order;

export default function CoaOrderPageClient({
    orderId,
    initialOrder = null,
    initialCompany = 'Enterprise',
}: CoaOrderPageClientProps) {
    const [order, setOrder] = useState<Order | null>(initialOrder);
    const [selectedCompany, setSelectedCompany] = useState<'Enterprise' | 'Printers' | 'Packaging'>(initialCompany);
    const [loading, setLoading] = useState(!initialOrder);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (initialOrder || !orderId) return;

        let active = true;
        const fetchOrder = async () => {
            try {
                if (orderId === 'sample') {
                    if (active) setOrder(SAMPLE_ORDER);
                    return;
                }

                const { data: orderData, error: sbError } = await supabase
                    .from('orders')
                    .select(ORDER_COA_SELECT_QUERY)
                    .eq('id', orderId)
                    .single();

                if (sbError) throw sbError;

                const enriched = await enrichOrderForCoa(orderData as unknown as CoaOrderData, supabase);
                if (!active) return;

                setOrder(enriched as unknown as Order);
                setSelectedCompany(resolveCoaCompanyType(enriched));
            } catch (err: unknown) {
                const msg = err instanceof Error ? err.message : 'Failed to load COA';
                console.error('Fetch error:', err);
                if (active) setError(msg);
            } finally {
                if (active) setLoading(false);
            }
        };

        fetchOrder();
        return () => {
            active = false;
        };
    }, [orderId, initialOrder]);

    useEffect(() => {
        if (order && order.product_name) {
            const safeName = order.product_name.replace(/[^a-z0-9]/gi, '_').replace(/_+/g, '_');
            document.title = `${safeName}.COA`;
        }
    }, [order]);

    if (loading) return <div className="p-20 text-center font-bold">Loading Order #{orderId}...</div>;
    if (error) return <div className="p-20 text-center text-red-500 font-bold">Error: {error}</div>;
    if (!order) return <div className="p-20 text-center text-gray-500">Order not found.</div>;

    return (
        <div className="min-h-screen bg-slate-100 py-4 md:py-10 print:p-0 print:bg-white flex flex-col items-center print:block">
            {/* Action Bar */}
            <div className="mb-6 flex flex-wrap justify-center gap-3 md:gap-4 print:hidden items-center px-4 max-w-full">
                {/* Company Selector */}
                <select
                    value={selectedCompany}
                    onChange={(e) => setSelectedCompany(e.target.value as 'Enterprise' | 'Printers' | 'Packaging')}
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
