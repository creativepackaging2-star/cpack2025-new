import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/utils/supabase/client';
import fs from 'fs';
import path from 'path';
import {
    ZOHO_ORGS,
    getZohoAccessToken,
    fetchAllZohoInvoicesForOrg,
    fetchZohoInvoiceDetail,
    listZohoSyncSnapshots,
    reconcileZohoInvoiceWithOrders,
    getLastInvoicesMutationAt,
    markInvoicesCacheDirty,
    invalidateLocalPublicDispatchPdf,
    ZohoInvoiceSummary,
} from '@/utils/zohoSync';

export const dynamic = 'force-dynamic';

function resolveCompany(invNum: string, dbCompany?: string): string {
    const s = (invNum || '').trim().toUpperCase();
    if (s.startsWith('S-')) return 'Creative Printers';
    if (s.startsWith('U-')) return 'Creative Packaging';
    if (s.startsWith('P-')) return 'Creative Enterprise';
    if (dbCompany) {
        const c = dbCompany.toLowerCase();
        if (c.includes('print')) return 'Creative Printers';
        if (c.includes('enter')) return 'Creative Enterprise';
        if (c.includes('pack')) return 'Creative Packaging';
    }
    return 'Creative Printers';
}

function parseDateToTimestamp(dateStr?: string | null): number {
    if (!dateStr) return 0;
    const s = dateStr.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
        return new Date(s).getTime() || 0;
    }
    const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
    if (dmy) {
        let year = parseInt(dmy[3], 10);
        if (year < 100) year += 2000;
        const month = parseInt(dmy[2], 10) - 1;
        const day = parseInt(dmy[1], 10);
        return new Date(year, month, day).getTime() || 0;
    }
    const parsed = new Date(s).getTime();
    return isNaN(parsed) ? 0 : parsed;
}

interface InvoiceOrderSummary {
    id: number;
    order_id?: string | null;
    product_name?: string | null;
    artwork_code?: string | null;
    quantity?: number | null;
    qty_delivered?: number | null;
    packing_detail?: string | null;
    rate?: number | null;
    amount: number;
    remarks?: string | null;
}

interface InvoiceEntry {
    invoice_number: string;
    zoho_id?: string;
    date: string;
    customer_name: string;
    delivery_address?: string;
    company: string;
    orders: InvoiceOrderSummary[];
    total_delivered_qty: number;
    total_amount: number;
    status: string;
    source: string;
    pdf_available: boolean;
    pdf_url: string;
    invoice_url: string;
}

interface InvoicesResponsePayload {
    success: boolean;
    invoices: InvoiceEntry[];
    count: number;
}

// In-memory response cache for lightning-fast loads (<5ms)
let invoicesCache: { data: InvoicesResponsePayload; timestamp: number } | null = null;
const CACHE_TTL_MS = 60 * 1000; // 60 seconds

export async function GET(req: NextRequest) {
    try {
        const { searchParams } = new URL(req.url);
        const forceRefresh = searchParams.get('refresh') === 'true';

        // 1. Serve immediately from in-memory cache if fresh and not dirtied by a mutation/webhook
        const now = Date.now();
        if (
            !forceRefresh &&
            invoicesCache &&
            invoicesCache.timestamp > getLastInvoicesMutationAt() &&
            now - invoicesCache.timestamp < CACHE_TTL_MS
        ) {
            return NextResponse.json({
                ...invoicesCache.data,
                cached: true,
                cacheAgeMs: now - invoicesCache.timestamp,
            });
        }

        // 2. Fetch Supabase orders, Zoho access token, and sync snapshots concurrently
        const [ordersRes, accessToken, syncSnapshots] = await Promise.all([
            supabase
                .from('orders')
                .select(`
                    id,
                    order_id,
                    product_name,
                    artwork_code,
                    quantity,
                    qty_delivered,
                    rate,
                    packing_detail,
                    from_our_company,
                    customer_name,
                    remarks,
                    status,
                    billed,
                    delivery_date,
                    delivery_address,
                    created_at,
                    invoice_no
                `)
                .not('invoice_no', 'is', null)
                .neq('invoice_no', '')
                .order('id', { ascending: false }),
            getZohoAccessToken(),
            listZohoSyncSnapshots(),
        ]);

        const dbOrders = ordersRes.data || [];
        if (ordersRes.error) {
            console.error('Database fetch error:', ordersRes.error);
        }

        // Group Supabase orders by invoice_no
        const invoiceMap: Record<string, InvoiceEntry> = {};
        const localOrdersByInv: Record<string, (typeof dbOrders)[number][]> = {};
        const localAmountByInv: Record<string, number> = {};

        dbOrders.forEach(ord => {
            const rawInv = (ord.invoice_no || '').trim();
            if (!rawInv || rawInv === '-' || rawInv.toLowerCase() === 'null') return;

            if (!invoiceMap[rawInv]) {
                invoiceMap[rawInv] = {
                    invoice_number: rawInv,
                    date: ord.delivery_date || ord.created_at?.split('T')[0] || '',
                    customer_name: ord.customer_name?.trim() || 'BDR Pharmaceuticals International Pvt. Ltd.',
                    delivery_address: ord.delivery_address || '',
                    company: resolveCompany(rawInv, ord.from_our_company),
                    orders: [],
                    total_delivered_qty: 0,
                    total_amount: 0,
                    status: 'active',
                    source: 'supabase',
                    pdf_available: false,
                    pdf_url: '',
                    invoice_url: '',
                };
                localOrdersByInv[rawInv] = [];
                localAmountByInv[rawInv] = 0;
            } else if (!invoiceMap[rawInv].delivery_address && ord.delivery_address) {
                invoiceMap[rawInv].delivery_address = ord.delivery_address;
            }

            localOrdersByInv[rawInv].push(ord);

            const delQty = ord.qty_delivered || ord.quantity || 0;
            const amt = Math.round(delQty * (ord.rate || 0) * 100) / 100;
            invoiceMap[rawInv].orders.push({
                id: ord.id,
                order_id: ord.order_id,
                product_name: ord.product_name,
                artwork_code: ord.artwork_code,
                quantity: ord.quantity,
                qty_delivered: delQty,
                packing_detail: ord.packing_detail,
                rate: ord.rate,
                amount: amt,
                remarks: ord.remarks,
            });

            invoiceMap[rawInv].total_delivered_qty += delQty;
            invoiceMap[rawInv].total_amount += amt;
            localAmountByInv[rawInv] += amt;
        });

        // 3. Fetch ALL live invoice pages from Zoho Books in PARALLEL for both orgs
        const zohoInvoices: ZohoInvoiceSummary[] = [];
        const orgFetchSuccess: Record<string, boolean> = {};

        if (accessToken) {
            const results = await Promise.all(
                ZOHO_ORGS.map((org) => fetchAllZohoInvoicesForOrg(org.id, org.company, accessToken))
            );
            results.forEach((arr, idx) => {
                const company = ZOHO_ORGS[idx].company;
                orgFetchSuccess[company] = Boolean(arr && arr.length > 0);
                if (arr && arr.length > 0) {
                    zohoInvoices.push(...arr);
                }
            });
        }

        // Merge Zoho Books data into invoiceMap or add new Zoho invoices
        const reconcileQueue: { invNum: string; zInv: ZohoInvoiceSummary; priority: number }[] = [];
        const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
        const openStatuses = new Set(['draft', 'sent', 'overdue', 'viewed', 'partially_paid']);

        for (const zInv of zohoInvoices) {
            const invNum = zInv.invoice_number;
            if (!invNum) continue;

            const existing = invoiceMap[invNum];
            if (existing) {
                existing.zoho_id = zInv.invoice_id;
                existing.status = zInv.status || existing.status;
                existing.date = zInv.date || existing.date;
                existing.total_amount = zInv.total ?? existing.total_amount;
                existing.customer_name = zInv.customer_name || existing.customer_name;
                if (zInv._orgCompany) {
                    existing.company = zInv._orgCompany;
                } else {
                    existing.company = resolveCompany(invNum, existing.company);
                }

                // Queue automatic line-item reconciliation when Zoho was edited or invoice lacks a baseline snapshot
                if (accessToken && zInv.invoice_id && zInv._orgId && existing.orders.length > 0) {
                    const snap = syncSnapshots.get(invNum);
                    const zStatus = (zInv.status || '').toLowerCase();
                    if (snap) {
                        const modChanged = Boolean(zInv.last_modified_time && snap.lastModifiedTime !== zInv.last_modified_time);
                        if (modChanged || zStatus === 'void') {
                            reconcileQueue.push({ invNum, zInv, priority: 1 });
                        }
                    } else {
                        const localTotal = localAmountByInv[invNum] || 0;
                        const zTotal = Number(zInv.total ?? 0);
                        const hasDrop = zTotal > 0 && zTotal < localTotal - 1;
                        const modTs = parseDateToTimestamp(zInv.last_modified_time) || parseDateToTimestamp(zInv.date);
                        const isRecentOrOpen = modTs >= thirtyDaysAgo || openStatuses.has(zStatus) || zStatus === 'void';

                        // Never touch old pre-snapshot 'paid' invoices on Refresh unless voided
                        if (zStatus === 'void' || (zStatus !== 'paid' && hasDrop)) {
                            reconcileQueue.push({ invNum, zInv, priority: 2 });
                        } else if (zStatus !== 'paid' && isRecentOrOpen) {
                            reconcileQueue.push({ invNum, zInv, priority: 3 });
                        }
                    }
                }
            } else {
                invoiceMap[invNum] = {
                    invoice_number: invNum,
                    zoho_id: zInv.invoice_id,
                    date: zInv.date || '',
                    customer_name: zInv.customer_name || 'Customer',
                    company: zInv._orgCompany || resolveCompany(invNum),
                    orders: [],
                    total_delivered_qty: 0,
                    total_amount: zInv.total || 0,
                    status: zInv.status || 'draft',
                    source: 'zoho',
                    pdf_available: false,
                    pdf_url: '',
                    invoice_url: '',
                };
            }
        }

        // Reconcile changed/mismatched/recent Zoho invoices against Supabase orders (capped to keep Refresh responsive)
        if (accessToken && reconcileQueue.length > 0) {
            reconcileQueue.sort((a, b) => {
                if (a.priority !== b.priority) return a.priority - b.priority;
                const tsA = parseDateToTimestamp(a.zInv.last_modified_time || a.zInv.date);
                const tsB = parseDateToTimestamp(b.zInv.last_modified_time || b.zInv.date);
                return tsB - tsA;
            });
            const batchToReconcile = reconcileQueue.slice(0, 15);
            const CHUNK_SIZE = 5;

            for (let i = 0; i < batchToReconcile.length; i += CHUNK_SIZE) {
                const chunk = batchToReconcile.slice(i, i + CHUNK_SIZE);
                await Promise.all(
                    chunk.map(async ({ invNum, zInv }) => {
                        if (!zInv._orgId || !zInv.invoice_id) return;
                        const detail = await fetchZohoInvoiceDetail(zInv._orgId, zInv.invoice_id, accessToken);
                        if (!detail) return;

                        const res = await reconcileZohoInvoiceWithOrders({
                            zohoDetail: detail,
                            orgId: zInv._orgId,
                            existingSnap: syncSnapshots.get(invNum),
                            localOrders: localOrdersByInv[invNum],
                        });

                        if (res.changed && invoiceMap[invNum]) {
                            const invEntry = invoiceMap[invNum];
                            const unlinkedSet = new Set(res.unlinkedOrderIds);
                            const snapQtyByOrderId = new Map<number, number>(
                                res.snapshot.items.map((item) => [item.orderId, item.qty])
                            );

                            invEntry.orders = invEntry.orders
                                .filter((o) => !unlinkedSet.has(o.id))
                                .map((o) => {
                                    const updatedQty = snapQtyByOrderId.get(o.id);
                                    if (updatedQty !== undefined && updatedQty !== o.qty_delivered) {
                                        return {
                                            ...o,
                                            qty_delivered: updatedQty,
                                            amount: Math.round(updatedQty * (o.rate || 0) * 100) / 100,
                                        };
                                    }
                                    return o;
                                });

                            invEntry.total_delivered_qty = invEntry.orders.reduce(
                                (sum, o) => sum + (o.qty_delivered || o.quantity || 0),
                                0
                            );
                            if (invEntry.orders.length === 0) {
                                invEntry.source = 'zoho';
                            }
                        }
                    })
                );
            }
        }

        // Detect any invoice from Supabase that genuinely no longer exists in Zoho
        Object.values(invoiceMap).forEach((inv) => {
            // Creative Enterprise invoices are local records and not synced to Zoho Books
            const isEnterprise =
                inv.company === 'Creative Enterprise' || (inv.invoice_number || '').toUpperCase().startsWith('P-');
            if (isEnterprise) {
                inv.status = 'active';
                return;
            }

            if (!inv.zoho_id && inv.source === 'supabase') {
                const companyOk =
                    inv.company === 'Creative Printers'
                        ? orgFetchSuccess['Creative Printers']
                        : inv.company === 'Creative Packaging'
                          ? orgFetchSuccess['Creative Packaging']
                          : orgFetchSuccess['Creative Printers'] && orgFetchSuccess['Creative Packaging'];
                if (companyOk) {
                    inv.status = 'deleted_in_zoho';
                }
            }
        });

        // 4. Fast O(1) in-memory check for generated PDF files in public/downloads
        const publicDownloadsDir = path.join(process.cwd(), 'public', 'downloads');
        let downloadedFiles = new Set<string>();
        try {
            if (fs.existsSync(publicDownloadsDir)) {
                downloadedFiles = new Set(fs.readdirSync(publicDownloadsDir));
            }
        } catch {}

        const invoicesList = Object.values(invoiceMap);

        for (const inv of invoicesList) {
            const sanitizedNum = inv.invoice_number.trim();
            const fileName = `Dispatch_Documents_${sanitizedNum}.pdf`;
            const altFileName = `Dispatch_Package_${sanitizedNum}.pdf`;

            if (downloadedFiles.has(fileName)) {
                inv.pdf_available = true;
                inv.pdf_url = `/downloads/${fileName}`;
            } else if (downloadedFiles.has(altFileName)) {
                inv.pdf_available = true;
                inv.pdf_url = `/downloads/${altFileName}`;
            }

            if (!inv.status) {
                inv.status = 'generated';
            }
        }

        // Sort by date descending (latest dispatch date at top); tie-break by invoice number
        invoicesList.sort((a, b) => {
            const timeA = parseDateToTimestamp(a.date);
            const timeB = parseDateToTimestamp(b.date);
            if (timeB !== timeA) {
                return timeB - timeA;
            }
            const numA = parseInt(a.invoice_number.replace(/\D/g, '') || '0', 10);
            const numB = parseInt(b.invoice_number.replace(/\D/g, '') || '0', 10);
            return numB - numA;
        });

        const responsePayload = {
            success: true,
            invoices: invoicesList,
            count: invoicesList.length
        };

        // Save to in-memory cache
        invoicesCache = {
            data: responsePayload,
            timestamp: Date.now()
        };

        return NextResponse.json(responsePayload);

    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Failed to list sales invoices';
        console.error('Error in /api/invoices:', err);
        return NextResponse.json({ error: message }, { status: 500 });
    }
}

export async function DELETE(req: NextRequest) {
    try {
        const { searchParams } = new URL(req.url);
        const invoiceNumber = searchParams.get('invoiceNumber');

        if (!invoiceNumber) {
            return NextResponse.json({ error: 'Invoice number is required.' }, { status: 400 });
        }

        const trimmed = invoiceNumber.trim();

        // Invalidate cache immediately
        invoicesCache = null;
        markInvoicesCacheDirty();

        // 1. Restore Complete/Invoiced status to In Production, then unlink in Supabase orders
        await supabase
            .from('orders')
            .update({ status: 'In Production' })
            .eq('invoice_no', trimmed)
            .in('status', ['Complete', 'complete', 'Invoiced']);

        const { error: dbError } = await supabase
            .from('orders')
            .update({ invoice_no: null, billed: 'false' })
            .eq('invoice_no', trimmed);

        if (dbError) throw dbError;

        // 2. Remove local generated dispatch PDF if exists
        invalidateLocalPublicDispatchPdf(trimmed);

        return NextResponse.json({
            success: true,
            message: `Invoice ${trimmed} successfully unlinked from orders.`
        });
    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Failed to unlink invoice.';
        console.error('Error unlinking invoice:', err);
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
