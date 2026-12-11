import { supabase } from '@/utils/supabase/client';
import { Order } from '@/types';
import CoaOrderPageClient from '@/components/CoaOrderPageClient';
import {
    CoaOrderData,
    enrichOrderForCoa,
    ORDER_COA_SELECT_QUERY,
    resolveCoaCompanyType,
} from '@/utils/coaDataHelper';

export const dynamic = 'force-dynamic';

export default async function COAPage({
    params,
}: {
    params: Promise<{ id: string }>;
}) {
    const { id } = await params;
    let initialOrder: Order | null = null;
    let initialCompany: 'Enterprise' | 'Printers' | 'Packaging' = 'Enterprise';

    if (id && id !== 'sample') {
        try {
            const { data: orderData } = await supabase
                .from('orders')
                .select(ORDER_COA_SELECT_QUERY)
                .eq('id', id)
                .single();

            if (orderData) {
                const enriched = await enrichOrderForCoa(orderData as unknown as CoaOrderData, supabase);
                initialOrder = enriched as unknown as Order;
                initialCompany = resolveCoaCompanyType(enriched);
            }
        } catch (err) {
            console.warn(`SSR prefetch for COA #${id} deferred to client:`, err);
        }
    }

    return (
        <CoaOrderPageClient
            orderId={id}
            initialOrder={initialOrder}
            initialCompany={initialCompany}
        />
    );
}
