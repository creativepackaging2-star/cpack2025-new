import { NextRequest, NextResponse } from 'next/server';
import { getEmailLogById, listEmailLogs } from '@/utils/emailLogStore';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
    try {
        const { searchParams } = new URL(req.url);
        const id = searchParams.get('id');

        if (id) {
            const log = await getEmailLogById(id);
            if (!log) {
                return NextResponse.json({ error: 'Email log not found.' }, { status: 404 });
            }
            return NextResponse.json({ log });
        }

        const limitParam = Number(searchParams.get('limit') || '250');
        const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 500) : 250;
        const logs = await listEmailLogs(limit);

        return NextResponse.json({ logs });
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Failed to load email logs.';
        return NextResponse.json({ error: msg }, { status: 500 });
    }
}
