import { NextRequest, NextResponse } from 'next/server';
import { getRequestOrigin } from '@/utils/generateCoaPdf';
import { compileDispatchPackageForInvoice } from '@/utils/dispatchPackageBuilder';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req: NextRequest) {
    try {
        const { searchParams } = new URL(req.url);
        const invoiceNumber = searchParams.get('invoiceNumber');
        const refresh = searchParams.get('refresh') === 'true';
        const zohoId = searchParams.get('zohoId') || undefined;
        const orgId = searchParams.get('orgId') || undefined;
        const lastMod = searchParams.get('lastMod') || undefined;

        if (!invoiceNumber) {
            return NextResponse.json({ error: 'Invoice number is required' }, { status: 400 });
        }

        const result = await compileDispatchPackageForInvoice(invoiceNumber, {
            baseUrl: getRequestOrigin(req),
            cookieHeader: req.headers.get('cookie') || undefined,
            useDiskCache: !refresh,
            zohoId,
            orgId,
            lastModifiedTime: lastMod,
        });

        if (!result) {
            return NextResponse.json({ error: `Invoice ${invoiceNumber.trim()} not found in Zoho Books.` }, { status: 404 });
        }

        return new NextResponse(new Uint8Array(result.buffer), {
            headers: {
                'Content-Type': 'application/pdf',
                'Content-Disposition': `attachment; filename="${result.fileName}"`,
            },
        });
    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Failed to download dispatch package';
        console.error('Error generating download package:', err);
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
