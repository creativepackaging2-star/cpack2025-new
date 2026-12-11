import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/utils/supabase/client';
import { EmailLogRecord, getEmailLogById, listEmailLogs } from '@/utils/emailLogStore';

export const dynamic = 'force-dynamic';

function extractInvoiceNumbers(log: EmailLogRecord): string[] {
    if (log.referenceId) {
        return log.referenceId
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
    }
    const found = `${log.itemTitle || ''} ${log.subject || ''}`.match(/[A-Z]-\d{4}-\d+/g);
    return found ? Array.from(new Set(found)) : [];
}

async function enrichInvoiceLogProducts(logs: EmailLogRecord[]): Promise<EmailLogRecord[]> {
    const missingInvNos = new Set<string>();
    const logInvMap = new Map<string, string[]>();

    for (const log of logs) {
        if (log.emailType === 'invoice') {
            const invNos = extractInvoiceNumbers(log);
            if (invNos.length > 0) {
                logInvMap.set(log.id, invNos);
                if (!log.productNames || log.productNames.length === 0) {
                    invNos.forEach((n) => missingInvNos.add(n));
                }
            }
        }
    }

    if (missingInvNos.size === 0) {
        return logs;
    }

    const productsByInv = new Map<string, string[]>();
    try {
        const { data: ordRows } = await supabase
            .from('orders')
            .select('invoice_no, product_name')
            .in('invoice_no', Array.from(missingInvNos));

        for (const r of ordRows || []) {
            const inv = String(r.invoice_no || '').trim();
            const prod = String(r.product_name || '').trim();
            if (!inv || !prod) continue;
            const arr = productsByInv.get(inv) || [];
            if (!arr.includes(prod)) arr.push(prod);
            productsByInv.set(inv, arr);
        }
    } catch (err) {
        console.warn('Could not enrich invoice log product names:', err);
        return logs;
    }

    return logs.map((log) => {
        if (log.emailType !== 'invoice') return log;
        if (log.productNames && log.productNames.length > 0) return log;

        const invNos = logInvMap.get(log.id) || [];
        const names = Array.from(
            new Set(invNos.flatMap((n) => productsByInv.get(n) || []))
        );
        if (names.length === 0) return log;

        return {
            ...log,
            productNames: names,
        };
    });
}

export async function GET(req: NextRequest) {
    try {
        const { searchParams } = new URL(req.url);
        const id = searchParams.get('id');

        if (id) {
            const log = await getEmailLogById(id);
            if (!log) {
                return NextResponse.json({ error: 'Email log not found.' }, { status: 404 });
            }
            const [enriched] = await enrichInvoiceLogProducts([log]);
            return NextResponse.json({ log: enriched || log });
        }

        const limitParam = Number(searchParams.get('limit') || '250');
        const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 500) : 250;
        const rawLogs = await listEmailLogs(limit);
        const logs = await enrichInvoiceLogProducts(rawLogs);

        return NextResponse.json({ logs });
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Failed to load email logs.';
        return NextResponse.json({ error: msg }, { status: 500 });
    }
}
