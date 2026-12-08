import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/utils/supabase/client';
import {
    ZOHO_ORGS,
    getZohoAccessToken,
    fetchZohoInvoiceDetail,
    findZohoInvoiceByNumber,
    listZohoSyncSnapshots,
    reconcileZohoInvoiceWithOrders,
    invalidateLocalPublicDispatchPdf,
    markInvoicesCacheDirty,
} from '@/utils/zohoSync';

export const dynamic = 'force-dynamic';

async function parseWebhookPayload(req: NextRequest): Promise<Record<string, unknown>> {
    const contentType = req.headers.get('content-type') || '';
    const rawText = await req.text();
    if (!rawText) return {};

    if (contentType.includes('application/json')) {
        try {
            return JSON.parse(rawText);
        } catch {
            return {};
        }
    }

    if (contentType.includes('application/x-www-form-urlencoded')) {
        const params = new URLSearchParams(rawText);
        const jsonString = params.get('JSONString');
        if (jsonString) {
            try {
                return JSON.parse(jsonString);
            } catch {
                // Fall through to flat param map
            }
        }
        const obj: Record<string, string> = {};
        params.forEach((v, k) => {
            obj[k] = v;
        });
        return obj;
    }

    try {
        return JSON.parse(rawText);
    } catch {
        return {};
    }
}

async function confirmInvoiceDeletedInZoho(invoiceNumber: string, accessToken: string): Promise<boolean> {
    if (!invoiceNumber || invoiceNumber.toUpperCase().startsWith('P-')) return false;

    for (const org of ZOHO_ORGS) {
        try {
            const res = await fetch(
                `https://www.zohoapis.com/books/v3/invoices?organization_id=${org.id}&invoice_number=${encodeURIComponent(invoiceNumber)}`,
                {
                    headers: { Authorization: `Zoho-oauthtoken ${accessToken}` },
                    signal: AbortSignal.timeout(6000),
                }
            );
            if (!res.ok) return false;
            const data = await res.json();
            if (Array.isArray(data.invoices) && data.invoices.length > 0) {
                return false;
            }
        } catch {
            return false;
        }
    }
    return true;
}

export async function GET() {
    return NextResponse.json({
        ok: true,
        endpoint: '/api/zoho/webhook',
        description:
            'Zoho Books real-time webhook receiver for Invoice Created / Edited / Deleted / Voided workflows.',
        expectedEvents: ['invoice.created', 'invoice.edited', 'invoice.deleted', 'invoice.voided'],
    });
}

export async function POST(req: NextRequest) {
    try {
        const configuredSecret = process.env.ZOHO_WEBHOOK_SECRET;
        if (configuredSecret) {
            const providedSecret =
                req.nextUrl.searchParams.get('secret') ||
                req.headers.get('x-zoho-webhook-secret') ||
                '';
            if (providedSecret !== configuredSecret) {
                return NextResponse.json({ error: 'Unauthorized webhook secret' }, { status: 401 });
            }
        }

        const payload = await parseWebhookPayload(req);
        const rawInv = payload.invoice;
        const invPayload: Record<string, unknown> =
            rawInv && typeof rawInv === 'object' ? (rawInv as Record<string, unknown>) : payload;

        const invoiceId = String(invPayload.invoice_id || payload.invoice_id || '').trim();
        const invoiceNumber = String(invPayload.invoice_number || payload.invoice_number || '').trim();
        const orgIdHint = String(
            invPayload.organization_id || payload.organization_id || req.nextUrl.searchParams.get('organization_id') || ''
        ).trim();

        if (!invoiceId && !invoiceNumber) {
            return NextResponse.json({ error: 'Missing invoice_id or invoice_number in webhook payload' }, { status: 400 });
        }

        const accessToken = await getZohoAccessToken();
        if (!accessToken) {
            return NextResponse.json({ error: 'Failed to obtain Zoho access token for verification' }, { status: 500 });
        }

        let verifiedOrgId = orgIdHint;
        let zohoDetail = null;

        if (invoiceId && verifiedOrgId) {
            zohoDetail = await fetchZohoInvoiceDetail(verifiedOrgId, invoiceId, accessToken);
        }

        if (!zohoDetail && invoiceNumber) {
            const found = await findZohoInvoiceByNumber(invoiceNumber, accessToken);
            if (found) {
                verifiedOrgId = found.orgId;
                zohoDetail = found.detail;
            }
        }

        if (!zohoDetail && invoiceId && !orgIdHint) {
            for (const org of ZOHO_ORGS) {
                const attempt = await fetchZohoInvoiceDetail(org.id, invoiceId, accessToken);
                if (attempt) {
                    verifiedOrgId = org.id;
                    zohoDetail = attempt;
                    break;
                }
            }
        }

        if (zohoDetail && verifiedOrgId) {
            const invNum = (zohoDetail.invoice_number || invoiceNumber).trim();
            const snapshots = await listZohoSyncSnapshots();
            const existingSnap = snapshots.get(invNum);

            const rec = await reconcileZohoInvoiceWithOrders({
                zohoDetail,
                orgId: verifiedOrgId,
                existingSnap,
            });

            invalidateLocalPublicDispatchPdf(invNum);
            markInvoicesCacheDirty();

            return NextResponse.json({
                success: true,
                action: 'reconciled',
                invoiceNumber: invNum,
                changed: rec.changed,
                unlinkedOrderIds: rec.unlinkedOrderIds,
                updatedQtyOrderIds: rec.updatedQtyOrderIds,
            });
        }

        // Invoice could not be fetched from Zoho — confirm deletion authoritatively before unlinking
        if (invoiceNumber) {
            const confirmedDeleted = await confirmInvoiceDeletedInZoho(invoiceNumber, accessToken);
            if (confirmedDeleted) {
                await supabase
                    .from('orders')
                    .update({ status: 'In Production' })
                    .eq('invoice_no', invoiceNumber)
                    .in('status', ['Complete', 'complete', 'Invoiced']);

                const { data: unlinkedRows } = await supabase
                    .from('orders')
                    .update({ invoice_no: null, billed: 'false' })
                    .eq('invoice_no', invoiceNumber)
                    .select('id');

                invalidateLocalPublicDispatchPdf(invoiceNumber);
                markInvoicesCacheDirty();

                return NextResponse.json({
                    success: true,
                    action: 'deleted_in_zoho_unlinked',
                    invoiceNumber,
                    unlinkedOrderIds: (unlinkedRows || []).map((r: { id: number }) => r.id),
                });
            }
        }

        markInvoicesCacheDirty();
        return NextResponse.json({
            success: true,
            action: 'cache_invalidated_only',
            invoiceNumber: invoiceNumber || null,
        });
    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Webhook processing failed';
        console.error('Zoho webhook error:', err);
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
