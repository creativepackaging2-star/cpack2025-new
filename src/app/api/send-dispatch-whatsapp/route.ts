import { NextRequest, NextResponse } from 'next/server';
import { getRequestOrigin } from '@/utils/generateCoaPdf';
import { compileDispatchPackageForInvoice } from '@/utils/dispatchPackageBuilder';
import { getWhatsAppConfig, saveWhatsAppConfig, sendWhatsAppDocument, formatWhatsAppTarget } from '@/utils/whatsappService';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET() {
    const config = getWhatsAppConfig();
    return NextResponse.json({
        configured: config.configured,
        provider: config.provider,
        ultraInstance: config.ultraInstance || '',
        defaultTarget: config.defaultTarget || '',
    });
}

export async function POST(req: NextRequest) {
    try {
        const body = await req.json();

        // 1. Config save action
        if (body.action === 'save_config') {
            const { ultraInstance, ultraToken, defaultTarget } = body;
            const saved = saveWhatsAppConfig({ ultraInstance, ultraToken, defaultTarget });
            if (!saved) {
                return NextResponse.json({ error: 'Failed to write configuration to .env.local' }, { status: 500 });
            }
            const updated = getWhatsAppConfig();
            return NextResponse.json({
                success: true,
                message: 'UltraMsg configuration saved successfully.',
                configured: updated.configured,
                provider: updated.provider,
            });
        }

        const {
            invoiceNo,
            targets = [],
            target,
            caption = '', // Default empty: No write up, just the PDF
        } = body;

        if (!invoiceNo) {
            return NextResponse.json({ error: 'Invoice number is required.' }, { status: 400 });
        }

        const trimmedInv = invoiceNo.trim();
        const config = getWhatsAppConfig();

        if (!config.configured) {
            return NextResponse.json({
                error: 'WhatsApp gateway is not configured. Please enter your UltraMsg Instance ID & Token.'
            }, { status: 500 });
        }

        // Collect all target numbers
        let recipientList: string[] = [];
        if (Array.isArray(targets) && targets.length > 0) {
            recipientList = targets.map((t: any) => String(t || '').trim()).filter(Boolean);
        } else if (target && String(target).trim()) {
            recipientList = [String(target).trim()];
        } else if (config.defaultTarget) {
            recipientList = [config.defaultTarget];
        }

        if (recipientList.length === 0) {
            return NextResponse.json({ error: 'At least one recipient phone number or Group ID is required.' }, { status: 400 });
        }

        // 2. Locate or compile exact Dispatch Package PDF (3 Invoices + /orders/[id]/coa PDFs)
        const compiled = await compileDispatchPackageForInvoice(trimmedInv, {
            baseUrl: getRequestOrigin(req),
            cookieHeader: req.headers.get('cookie') || undefined,
        });
        const fileName = compiled?.fileName || `Dispatch_Documents_${trimmedInv}.pdf`;
        const pdfBuffer = compiled?.buffer || null;

        if (!pdfBuffer) {
            return NextResponse.json({
                error: `PDF document for invoice ${trimmedInv} is not available on disk yet. Please generate or view the document first.`
            }, { status: 404 });
        }

        // 3. Dispatch to all recipient targets (No write up, just the PDF)
        const results = [];
        let successCount = 0;

        for (const t of recipientList) {
            const sendRes = await sendWhatsAppDocument({
                target: t,
                filename: fileName,
                fileBuffer: pdfBuffer,
                caption: caption, // Empty string = pure PDF document only
            });

            results.push({
                target: t,
                formatted: formatWhatsAppTarget(t),
                success: sendRes.success,
                messageId: sendRes.messageId,
                error: sendRes.error,
            });

            if (sendRes.success) successCount++;
        }

        if (successCount === 0) {
            return NextResponse.json({
                error: results[0]?.error || 'Failed to deliver document via WhatsApp.',
                results,
            }, { status: 502 });
        }

        return NextResponse.json({
            success: true,
            provider: config.provider,
            filename: fileName,
            successCount,
            totalCount: recipientList.length,
            results,
            message: `PDF document sent to ${successCount} of ${recipientList.length} WhatsApp recipient(s).`
        });

    } catch (err: any) {
        console.error('Error sending WhatsApp document:', err);
        return NextResponse.json({ error: err.message || 'Internal error dispatching WhatsApp message' }, { status: 500 });
    }
}
