import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/utils/supabase/client';
import { createGmailTransporter } from '@/utils/emailConfig';
import { stampTodayDateOnAllPages } from '@/utils/artworkDateStamper';
import { dispatchEmailJob, formatEmailFileSize } from '@/utils/emailLogStore';

export const maxDuration = 60;

/**
 * Gmail enforces a 25 MB total MIME message limit. With ~37% Base64 overhead + headers,
 * binary attachments above 17 MiB risk 552-5.3.4 MaxSizeError and are delivered via direct link.
 */
const GMAIL_MAX_SAFE_BINARY_BYTES = 17 * 1024 * 1024;

function escapeHtml(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function resolveStoragePath(pdfUrl: string, fallbackFileName: string): string {
    try {
        const parsed = new URL(pdfUrl);
        const marker = '/product-files/';
        const idx = parsed.pathname.indexOf(marker);
        if (idx >= 0) {
            const raw = decodeURIComponent(parsed.pathname.slice(idx + marker.length)).replace(/^\/+/, '');
            if (raw.toLowerCase().endsWith('.pdf')) return raw;
        }
        const last = decodeURIComponent(parsed.pathname.split('/').pop() || '');
        if (last.toLowerCase().endsWith('.pdf')) return last;
    } catch {
        // Fallback below for non-standard URLs
    }
    return `artwork-approvals/${fallbackFileName}`;
}


function getIndianFormattedDate(date = new Date()): string {
    const parts = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
    }).formatToParts(date);

    const day = parts.find(p => p.type === 'day')?.value || String(date.getDate()).padStart(2, '0');
    const month = parts.find(p => p.type === 'month')?.value || String(date.getMonth() + 1).padStart(2, '0');
    const year = parts.find(p => p.type === 'year')?.value || String(date.getFullYear());
    return `${day}-${month}-${year}`;
}

function getCleanBrandName(rawName?: string | null): string {
    if (!rawName) return 'Product';
    const cleaned = rawName
        .replace(/\b(cartons?|labels?|leaflets?|inserts?|boxes?|box|foil|blister)\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
    return cleaned || rawName;
}

const DEFAULT_APPROVAL_MESSAGE = `Dear Team,

PFA Artwork for approval.
Request you to check the artwork, text matter & specifications (GSM, size, board, special effects) mentioned in attached file thoroughly.

This will be the final file & specifications (GSM, size, board, special effects) used for all further processes. If any error, kindly point out before approval. Else it will be printed as per this file.
also please check order & artwork both & confirm  

Regards,
Creative Packaging - Artwork Dept`;



export async function POST(req: NextRequest) {
    try {
        const body = await req.json();
        const {
            productId,
            recipients,
            subject,
            message,
            pdfUrl,
            productName,
            background,
        } = body;

        const cleanRecipients = (Array.isArray(recipients) ? recipients : [])
            .map((r: unknown) => String(r || '').trim())
            .filter((r: string) => r.length > 0 && r.includes('@'));

        if (cleanRecipients.length === 0) {
            return NextResponse.json({ error: 'At least one valid recipient email is required.' }, { status: 400 });
        }

        if (!pdfUrl) {
            return NextResponse.json({ error: 'Artwork PDF file URL is required.' }, { status: 400 });
        }

        const { transporter, gmailUser, gmailPass } = await createGmailTransporter();

        if (!gmailUser || !gmailPass) {
            return NextResponse.json(
                { error: 'Gmail credentials not configured on the server. Please update your App Password in Settings.' },
                { status: 500 }
            );
        }

        const cleanName = (productName || 'Artwork').replace(/[/\\?%*:|"<>]/g, '').trim();
        const attachmentFilename = `${cleanName}.pdf`;
        const cleanBrand = getCleanBrandName(productName);
        const finalSubject = subject || `Artwork for Approval - ${cleanBrand}`;
        const finalBody = message || DEFAULT_APPROVAL_MESSAGE;
        const todayStr = getIndianFormattedDate();

        const dispatch = await dispatchEmailJob({
            background: Boolean(background),
            logInput: {
                emailType: 'artwork',
                referenceId: productId ? String(productId) : undefined,
                itemTitle: productName || cleanName,
                subject: finalSubject,
                recipients: cleanRecipients,
                senderEmail: gmailUser,
                attachmentName: attachmentFilename,
            },
            execute: async () => {
                // 1. Download PDF file into server memory buffer
                const pdfRes = await fetch(pdfUrl);
                if (!pdfRes.ok) {
                    throw new Error(`Failed to download PDF artwork from storage (${pdfRes.status} ${pdfRes.statusText})`);
                }

                const arrayBuffer = await pdfRes.arrayBuffer();
                let pdfBuffer: Buffer = Buffer.from(arrayBuffer);

                // 2. Automatically stamp today's date on ALL pages in the Date field (lossless, no file size reduction)
                try {
                    pdfBuffer = await stampTodayDateOnAllPages(pdfBuffer, todayStr);
                } catch (stampErr) {
                    console.error('Error stamping date on PDF:', stampErr);
                }

                const fileSizeBytes = pdfBuffer.length;
                const fileSizeLabel = formatEmailFileSize(fileSizeBytes);
                const sendAsDownloadLink = fileSizeBytes > GMAIL_MAX_SAFE_BINARY_BYTES;

                // 3. Sync stamped full-resolution PDF back to Supabase Storage (required when delivering via link)
                let hostedDownloadUrl = '';
                if (productId || sendAsDownloadLink) {
                    const storagePath = resolveStoragePath(pdfUrl, attachmentFilename);
                    const { error: uploadErr } = await supabase.storage
                        .from('product-files')
                        .upload(storagePath, pdfBuffer, {
                            contentType: 'application/pdf',
                            cacheControl: '60',
                            upsert: true,
                        });

                    if (uploadErr) {
                        console.error('Failed to upload dated PDF to Supabase storage:', uploadErr);
                        if (sendAsDownloadLink) {
                            throw new Error(
                                `Artwork PDF is ${fileSizeLabel} (too large for direct Gmail attachment), and hosting the download link failed: ${uploadErr.message}`
                            );
                        }
                    } else {
                        const { data: pub } = supabase.storage.from('product-files').getPublicUrl(storagePath);
                        const versionedUrl = `${pub.publicUrl}?v=${Date.now()}`;
                        hostedDownloadUrl = `${versionedUrl}&download=${encodeURIComponent(attachmentFilename)}`;

                        if (productId) {
                            await supabase
                                .from('products')
                                .update({ artwork_pdf: versionedUrl })
                                .eq('id', productId);
                        }
                    }
                }

                // 4. Format professional HTML email
                const deliveryBlockHtml = sendAsDownloadLink
                    ? `
      <div>
        <a href="${escapeHtml(hostedDownloadUrl)}" style="display: inline-block; background-color: #2563eb; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 13px; padding: 11px 18px; border-radius: 8px;">
          Download ${escapeHtml(attachmentFilename)} (${escapeHtml(fileSizeLabel)})
        </a>
      </div>`
                    : `
      <div>
        <span class="attach-badge">📎 Attached: ${escapeHtml(attachmentFilename)} (${escapeHtml(fileSizeLabel)})</span>
      </div>`;

                const htmlContent = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; color: #1e293b; margin: 0; padding: 20px; }
    .card { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05); }
    .header { background: #0f172a; padding: 24px; color: #ffffff; }
    .header h1 { margin: 0; font-size: 20px; font-weight: 800; letter-spacing: -0.02em; }
    .header p { margin: 4px 0 0; font-size: 13px; color: #94a3b8; }
    .content { padding: 28px 24px; }
    .meta-box { background: #f1f5f9; border-radius: 12px; padding: 16px; margin: 16px 0 24px; border: 1px solid #e2e8f0; }
    .meta-row { display: flex; justify-content: space-between; margin-bottom: 8px; font-size: 13px; }
    .meta-row:last-child { margin-bottom: 0; }
    .meta-label { color: #64748b; font-weight: 600; }
    .meta-val { color: #0f172a; font-weight: 700; }
    .message-box { font-size: 14px; line-height: 1.6; color: #334155; margin-bottom: 24px; white-space: pre-wrap; }
    .attach-badge { display: inline-flex; align-items: center; background: #eff6ff; color: #1d4ed8; padding: 8px 14px; border-radius: 8px; font-weight: 700; font-size: 13px; border: 1px solid #bfdbfe; }
    .footer { padding: 20px 24px; background: #f8fafc; border-top: 1px solid #e2e8f0; text-align: center; font-size: 12px; color: #94a3b8; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <h1>Artwork for Approval</h1>
      <p>Creative Packaging</p>
    </div>
    <div class="content">
      <div class="meta-box">
        <div class="meta-row">
          <span class="meta-label">Product:</span>
          <span class="meta-val">${escapeHtml(cleanBrand)}</span>
        </div>
        <div class="meta-row">
          <span class="meta-label">Date:</span>
          <span class="meta-val">${escapeHtml(todayStr)}</span>
        </div>
      </div>

      <div class="message-box">${escapeHtml(finalBody)}</div>

      ${deliveryBlockHtml}
    </div>
    <div class="footer">
      Sent via Creative Packaging Manufacturing Portal • from ${escapeHtml(gmailUser)}
    </div>
  </div>
</body>
</html>
`;

                // 5. Send Email (attach directly when <= 17 MiB, otherwise send full-quality direct download button)
                const textSummary = sendAsDownloadLink
                    ? `${finalBody}\n\nDownload ${attachmentFilename} (${fileSizeLabel}): ${hostedDownloadUrl}`
                    : `${finalBody}\n\nAttached: ${attachmentFilename} (Dated: ${todayStr})`;

                const info = await transporter.sendMail({
                    from: `"Creative Packaging" <${gmailUser}>`,
                    to: cleanRecipients,
                    subject: finalSubject,
                    text: textSummary,
                    html: htmlContent,
                    attachments: sendAsDownloadLink
                        ? []
                        : [
                              {
                                  filename: attachmentFilename,
                                  content: pdfBuffer,
                                  contentType: 'application/pdf',
                              },
                          ],
                });

                const deliveryMethod = sendAsDownloadLink ? 'download-link' : 'attachment';
                return {
                    result: {
                        success: true,
                        messageId: info.messageId,
                        recipients: cleanRecipients,
                        attachment: attachmentFilename,
                        stampedDate: todayStr,
                        deliveryMethod,
                        fileSizeBytes,
                        fileSizeLabel,
                        downloadUrl: sendAsDownloadLink ? hostedDownloadUrl : undefined,
                    },
                    logPatch: {
                        messageId: info.messageId,
                        fileSizeBytes,
                        fileSizeLabel,
                        deliveryMethod,
                        downloadUrl: sendAsDownloadLink ? hostedDownloadUrl : undefined,
                    },
                };
            },
        });

        if (dispatch.queued) {
            return NextResponse.json(
                {
                    success: true,
                    queued: true,
                    logId: dispatch.logId,
                    status: 'sending',
                    recipients: cleanRecipients,
                    attachment: attachmentFilename,
                    stampedDate: todayStr,
                },
                { status: 202 }
            );
        }

        return NextResponse.json({
            ...dispatch.result,
            logId: dispatch.logId,
        });

    } catch (err: unknown) {
        const errorMessage = err instanceof Error ? err.message : 'Failed to send artwork approval email.';
        console.error('Send Artwork Email Error:', err);
        return NextResponse.json({ error: errorMessage }, { status: 500 });
    }
}
