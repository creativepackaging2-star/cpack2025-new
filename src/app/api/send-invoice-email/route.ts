import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { supabase } from '@/utils/supabase/client';
import { getRequestOrigin } from '@/utils/generateCoaPdf';
import { compileDispatchPackageForInvoice } from '@/utils/dispatchPackageBuilder';
import { createGmailTransporter } from '@/utils/emailConfig';
import { dispatchEmailJob, formatEmailFileSize } from '@/utils/emailLogStore';

export const maxDuration = 60;

const GMAIL_MAX_SAFE_BINARY_BYTES = 17 * 1024 * 1024;

interface ProductLineInput {
    name?: string;
    product_name?: string;
    quantity?: number;
    qty_delivered?: number;
    packing?: string;
    packing_detail?: string;
}

interface InvoicePayloadInput {
    invoiceNo?: string;
    invoice_number?: string;
    invoiceDate?: string;
    date?: string;
    plant?: string;
    poNumber?: string;
    po_number?: string;
    customerName?: string;
    customer_name?: string;
    company?: string;
    totalBoxes?: number;
    total_boxes?: number;
    products?: ProductLineInput[];
}

interface ResolvedInvoiceItem {
    invoiceNo: string;
    invoiceDate: string;
    plant: string;
    poNumber: string;
    customerName: string;
    company: string;
    totalBoxes: number;
    products: ProductLineInput[];
}

function escapeHtml(text: string): string {
    return String(text || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function normalizeCompanyName(company?: string): string {
    const low = String(company || '').toLowerCase();
    if (low.includes('print')) return 'Creative Printers';
    if (low.includes('enter')) return 'Creative Enterprise';
    return 'Creative Packaging';
}

function resolvePlantName(plant?: string, customerName?: string, invoiceNo?: string): string {
    if (plant && plant.trim()) return plant.trim();
    const low = `${customerName || ''} ${invoiceNo || ''}`.toLowerCase();
    if (low.includes('halol')) return 'BDR Halol';
    if (low.includes('padra')) return 'BDR Padra';
    if (low.includes('samrudh') || low.includes('boisar') || low.includes('tarapur')) return 'Samrudh Boisar';
    if (low.includes('bhiwandi')) return 'BDR Bhiwandi';
    return (customerName || '').trim() || 'BDR Pharmaceuticals';
}

async function resolvePdfBufferForInvoice(
    invNo: string,
    requestOrigin: string,
    cookieHeader?: string
): Promise<Buffer | null> {
    if (!invNo) return null;

    const publicPath = path.join(process.cwd(), 'public', 'downloads', `Dispatch_Documents_${invNo}.pdf`);
    const altPublicPath = path.join(process.cwd(), 'public', 'downloads', `Dispatch_Package_${invNo}.pdf`);
    const windowsUserPath = path.join('C:', 'Users', 'Admin', 'Downloads', `Dispatch_Documents_${invNo}.pdf`);
    const windowsUserAltPath = path.join('C:', 'Users', 'Admin', 'Downloads', `Dispatch_Package_${invNo}.pdf`);

    if (fs.existsSync(publicPath)) return fs.readFileSync(publicPath);
    if (fs.existsSync(altPublicPath)) return fs.readFileSync(altPublicPath);
    if (fs.existsSync(windowsUserPath)) return fs.readFileSync(windowsUserPath);
    if (fs.existsSync(windowsUserAltPath)) return fs.readFileSync(windowsUserAltPath);

    try {
        const compiled = await compileDispatchPackageForInvoice(invNo, {
            baseUrl: requestOrigin,
            cookieHeader,
        });
        if (compiled) return compiled.buffer;
    } catch (compileErr) {
        console.warn(`Could not compile attachment for ${invNo}:`, compileErr);
    }

    return null;
}

export async function POST(req: NextRequest) {
    try {
        const body = (await req.json()) as {
            recipients?: unknown[];
            subject?: string;
            message?: string;
            invoiceNo?: string;
            invoiceDate?: string;
            plant?: string;
            poNumber?: string;
            customerName?: string;
            company?: string;
            totalBoxes?: number;
            products?: ProductLineInput[];
            invoices?: InvoicePayloadInput[];
            background?: boolean;
        };

        const {
            recipients,
            subject,
            message,
            invoiceNo,
            invoiceDate,
            plant,
            poNumber,
            customerName,
            company,
            totalBoxes,
            products = [],
            invoices,
            background,
        } = body;

        const cleanRecipients = (Array.isArray(recipients) ? recipients : [])
            .map((r: unknown) => String(r || '').trim())
            .filter((r: string) => r.length > 0 && r.includes('@'));

        if (cleanRecipients.length === 0) {
            return NextResponse.json(
                { error: 'At least one recipient email address is required.' },
                { status: 400 }
            );
        }

        const todayFallback = new Date().toLocaleDateString('en-GB').replace(/\//g, '-');
        const resolvedInvoices: ResolvedInvoiceItem[] =
            Array.isArray(invoices) && invoices.length > 0
                ? invoices.map((inv) => {
                      const invNo = String(inv.invoiceNo || inv.invoice_number || '').trim();
                      const cust = String(inv.customerName || inv.customer_name || customerName || '').trim();
                      return {
                          invoiceNo: invNo,
                          invoiceDate: String(inv.invoiceDate || inv.date || todayFallback).trim(),
                          plant: resolvePlantName(inv.plant, cust, invNo),
                          poNumber: String(inv.poNumber || inv.po_number || '').trim(),
                          customerName: cust,
                          company: normalizeCompanyName(inv.company || company),
                          totalBoxes: Number(inv.totalBoxes ?? inv.total_boxes ?? 0) || 0,
                          products: Array.isArray(inv.products) ? inv.products : [],
                      };
                  })
                : [
                      {
                          invoiceNo: String(invoiceNo || '').trim(),
                          invoiceDate: String(invoiceDate || todayFallback).trim(),
                          plant: resolvePlantName(plant, customerName, invoiceNo),
                          poNumber: String(poNumber || '').trim(),
                          customerName: String(customerName || '').trim(),
                          company: normalizeCompanyName(company),
                          totalBoxes: Number(totalBoxes || 0) || 0,
                          products: Array.isArray(products) ? products : [],
                      },
                  ];

        const isMulti = resolvedInvoices.length > 1;
        const primaryInvoice = resolvedInvoices[0];
        const allInvoiceNos = resolvedInvoices.map((i) => i.invoiceNo).filter(Boolean);
        const uniqueCompanies = Array.from(new Set(resolvedInvoices.map((i) => i.company)));
        const effectiveCompany = uniqueCompanies.join(' / ') || 'Creative Packaging';
        const uniquePlants = Array.from(new Set(resolvedInvoices.map((i) => i.plant).filter(Boolean)));
        const effectivePlant = uniquePlants.join(', ') || 'BDR Pharmaceuticals';

        const { transporter, gmailUser } = await createGmailTransporter();

        const attachmentSummaryLabel = isMulti
            ? `${resolvedInvoices.length} PDFs`
            : `Dispatch_Documents_${primaryInvoice.invoiceNo}.pdf`;

        const allProductNames = Array.from(
            new Set(
                resolvedInvoices.flatMap((inv) =>
                    inv.products
                        .map((p) => String(p.name || p.product_name || '').trim())
                        .filter(Boolean)
                )
            )
        );

        const defaultSubject = isMulti
            ? `Dispatch Documents & Tax Invoices (${
                  allInvoiceNos.length <= 5
                      ? allInvoiceNos.join(', ')
                      : `${allInvoiceNos.length} Invoices`
              }) - ${effectivePlant}`
            : `Dispatch Documents & Invoice ${primaryInvoice.invoiceNo} - ${primaryInvoice.customerName || effectivePlant}`;

        const finalSubject = (subject || '').trim() || defaultSubject;
        const requestOrigin = getRequestOrigin(req);
        const cookieHeader = req.headers.get('cookie') || undefined;

        const dispatch = await dispatchEmailJob({
            background: Boolean(background),
            logInput: {
                emailType: 'invoice',
                referenceId: allInvoiceNos.join(', ') || undefined,
                itemTitle: allProductNames.length > 0
                    ? allProductNames.join(', ')
                    : isMulti
                    ? `${resolvedInvoices.length} Invoices`
                    : primaryInvoice.invoiceNo || primaryInvoice.customerName || 'Sales Invoice',
                productNames: allProductNames.length > 0 ? allProductNames : undefined,
                subject: finalSubject,
                recipients: cleanRecipients,
                senderEmail: gmailUser,
                attachmentName: attachmentSummaryLabel,
            },
            execute: async () => {
                // 1. Resolve attachment PDFs for all invoices
                const pdfEntries = await Promise.all(
                    resolvedInvoices.map(async (inv) => ({
                        invoiceNo: inv.invoiceNo,
                        filename: `Dispatch_Documents_${inv.invoiceNo}.pdf`,
                        buffer: await resolvePdfBufferForInvoice(
                            inv.invoiceNo,
                            requestOrigin,
                            cookieHeader
                        ),
                    }))
                );

                const availablePdfs = pdfEntries.filter(
                    (e): e is { invoiceNo: string; filename: string; buffer: Buffer } =>
                        Boolean(e.buffer)
                );

                const totalRawBytes = availablePdfs.reduce(
                    (sum, item) => sum + item.buffer.length,
                    0
                );

                const useHostedDownloadLinks = totalRawBytes > GMAIL_MAX_SAFE_BINARY_BYTES;
                const hostedDownloadLinks: {
                    invoiceNo: string;
                    filename: string;
                    sizeLabel: string;
                    downloadUrl: string;
                }[] = [];

                if (useHostedDownloadLinks) {
                    for (const item of availablePdfs) {
                        const safeFile = item.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
                        const storagePath = `dispatch-packages/${Date.now()}-${safeFile}`;
                        const { error: uploadErr } = await supabase.storage
                            .from('product-files')
                            .upload(storagePath, item.buffer, {
                                contentType: 'application/pdf',
                                cacheControl: '3600',
                                upsert: true,
                            });
                        if (uploadErr) {
                            throw new Error(
                                `Combined PDFs (${formatEmailFileSize(totalRawBytes)}) exceed Gmail's attachment limit, and hosting ${item.filename} failed: ${uploadErr.message}`
                            );
                        }
                        const { data: pub } = supabase.storage
                            .from('product-files')
                            .getPublicUrl(storagePath);
                        const downloadUrl = `${pub.publicUrl}?v=${Date.now()}&download=${encodeURIComponent(
                            item.filename
                        )}`;
                        hostedDownloadLinks.push({
                            invoiceNo: item.invoiceNo,
                            filename: item.filename,
                            sizeLabel: formatEmailFileSize(item.buffer.length),
                            downloadUrl,
                        });
                    }
                }

                // 2. Build Meta Rows & Product Summary Table (exact existing single-card design)
                const uniqueDates = Array.from(
                    new Set(resolvedInvoices.map((i) => i.invoiceDate).filter(Boolean))
                );
                const dateRangeText =
                    uniqueDates.length <= 1
                        ? uniqueDates[0] || todayFallback
                        : `${uniqueDates[uniqueDates.length - 1]} to ${uniqueDates[0]}`;

                const uniquePos = Array.from(
                    new Set(resolvedInvoices.map((i) => i.poNumber).filter(Boolean))
                );
                const sumBoxes = resolvedInvoices.reduce((acc, i) => acc + (i.totalBoxes || 0), 0);

                const productsHtmlRows = isMulti
                    ? resolvedInvoices
                          .flatMap((inv) => {
                              const lines = inv.products.length > 0 ? inv.products : [null];
                              return lines.map((p) => {
                                  if (!p) {
                                      return `
            <tr style="border-bottom: 1px solid #e2e8f0;">
                <td nowrap style="padding: 10px 12px; font-weight: 700; color: #4f46e5; font-size: 12px; white-space: nowrap;">${escapeHtml(inv.invoiceNo)}<br><span style="color: #64748b; font-weight: 500; font-size: 11px;">${escapeHtml(inv.invoiceDate)}</span></td>
                <td style="padding: 10px 12px; color: #64748b; font-size: 12px; font-style: italic;">Zoho line items (see attached PDF)</td>
                <td nowrap style="padding: 10px 12px; text-align: right; font-weight: 700; color: #1e293b; font-size: 13px; white-space: nowrap;">—</td>
                <td style="padding: 10px 12px; color: #64748b; font-size: 12px;">-</td>
            </tr>`;
                                  }
                                  const qty = Number(p.quantity || p.qty_delivered || 0);
                                  return `
            <tr style="border-bottom: 1px solid #e2e8f0;">
                <td nowrap style="padding: 10px 12px; font-weight: 700; color: #4f46e5; font-size: 12px; white-space: nowrap;">${escapeHtml(inv.invoiceNo)}<br><span style="color: #64748b; font-weight: 500; font-size: 11px;">${escapeHtml(inv.invoiceDate)}</span></td>
                <td style="padding: 10px 12px; font-weight: 600; color: #0f172a; font-size: 13px;">${escapeHtml(p.name || p.product_name || '')}</td>
                <td nowrap style="padding: 10px 12px; text-align: right; font-weight: 700; color: #1e293b; font-size: 13px; white-space: nowrap;">${qty.toLocaleString()}&nbsp;pcs</td>
                <td style="padding: 10px 12px; color: #64748b; font-size: 12px;">${escapeHtml(p.packing || p.packing_detail || '-')}</td>
            </tr>`;
                              });
                          })
                          .join('')
                    : primaryInvoice.products
                          .map((p) => {
                              const qty = Number(p.quantity || p.qty_delivered || 0);
                              return `
            <tr style="border-bottom: 1px solid #e2e8f0;">
                <td style="padding: 10px 12px; font-weight: 600; color: #0f172a; font-size: 13px;">${escapeHtml(p.name || p.product_name || '')}</td>
                <td style="padding: 10px 12px; text-align: right; font-weight: 700; color: #1e293b; font-size: 13px;">${qty.toLocaleString()} pcs</td>
                <td style="padding: 10px 12px; color: #64748b; font-size: 12px;">${escapeHtml(p.packing || p.packing_detail || '-')}</td>
            </tr>`;
                          })
                          .join('');

                const hostedLinksHtml = useHostedDownloadLinks
                    ? `
      <div style="margin: 20px 0; padding: 16px; border-radius: 12px; background: #eff6ff; border: 1px solid #bfdbfe;">
        <div style="font-size: 12px; font-weight: 800; color: #1e3a8a; text-transform: uppercase; margin-bottom: 8px;">
          Download Dispatch Document PDFs (${formatEmailFileSize(totalRawBytes)} total)
        </div>
        ${hostedDownloadLinks
            .map(
                (l) => `
        <div style="margin-top: 8px;">
          <a href="${l.downloadUrl}" style="display: inline-block; background: #1d4ed8; color: #ffffff; text-decoration: none; padding: 9px 14px; border-radius: 8px; font-size: 12px; font-weight: 700;">
            Download ${escapeHtml(l.filename)} (${l.sizeLabel})
          </a>
        </div>`
            )
            .join('')}
      </div>`
                    : '';

                const metaRowsHtml = isMulti
                    ? `
        <div class="meta-row">
          <span class="meta-label">Invoices Included (${resolvedInvoices.length}):</span>
          <span class="meta-val" style="color: #4f46e5; font-size: 14px;">${escapeHtml(allInvoiceNos.join(', '))}</span>
        </div>
        <div class="meta-row">
          <span class="meta-label">Invoice Dates:</span>
          <span class="meta-val">${escapeHtml(dateRangeText)}</span>
        </div>
        <div class="meta-row">
          <span class="meta-label">Plant:</span>
          <span class="meta-val" style="color: #0f172a; font-weight: 700;">${escapeHtml(effectivePlant)}</span>
        </div>
        ${
            uniquePos.length > 0
                ? `<div class="meta-row"><span class="meta-label">PO Number(s):</span><span class="meta-val">${escapeHtml(uniquePos.join(', '))}</span></div>`
                : ''
        }
        ${
            sumBoxes > 0
                ? `<div class="meta-row"><span class="meta-label">Total No. of Boxes:</span><span class="meta-val" style="color: #059669;">${sumBoxes} Boxes</span></div>`
                : ''
        }`
                    : `
        <div class="meta-row">
          <span class="meta-label">Invoice No:</span>
          <span class="meta-val" style="color: #4f46e5; font-size: 14px;">${escapeHtml(primaryInvoice.invoiceNo)}</span>
        </div>
        <div class="meta-row">
          <span class="meta-label">Invoice Date:</span>
          <span class="meta-val">${escapeHtml(primaryInvoice.invoiceDate)}</span>
        </div>
        <div class="meta-row">
          <span class="meta-label">Plant:</span>
          <span class="meta-val" style="color: #0f172a; font-weight: 700;">${escapeHtml(primaryInvoice.plant)}</span>
        </div>
        ${
            primaryInvoice.poNumber
                ? `<div class="meta-row"><span class="meta-label">PO Number:</span><span class="meta-val">${escapeHtml(primaryInvoice.poNumber)}</span></div>`
                : ''
        }
        ${
            primaryInvoice.totalBoxes > 0
                ? `<div class="meta-row"><span class="meta-label">Total No. of Boxes:</span><span class="meta-val" style="color: #059669;">${primaryInvoice.totalBoxes} Boxes</span></div>`
                : ''
        }`;

                const tableBlockHtml = isMulti
                    ? `
      <h3 style="font-size: 14px; font-weight: 700; color: #0f172a; margin: 20px 0 8px 0; text-transform: uppercase;">
        Dispatched Products Summary &amp; Invoices
      </h3>
      <div class="table-container">
        <table>
          <thead>
            <tr>
              <th style="white-space: nowrap;">Invoice No.</th>
              <th>Product Name</th>
              <th style="text-align: right; white-space: nowrap;">Quantity</th>
              <th>Packing Detail</th>
            </tr>
          </thead>
          <tbody>
            ${productsHtmlRows}
          </tbody>
        </table>
      </div>`
                    : primaryInvoice.products.length > 0
                    ? `
      <h3 style="font-size: 14px; font-weight: 700; color: #0f172a; margin: 20px 0 8px 0; text-transform: uppercase;">
        Dispatched Products Summary
      </h3>
      <div class="table-container">
        <table>
          <thead>
            <tr>
              <th>Product Name</th>
              <th style="text-align: right;">Quantity</th>
              <th>Packing Detail</th>
            </tr>
          </thead>
          <tbody>
            ${productsHtmlRows}
          </tbody>
        </table>
      </div>`
                    : '';

                const defaultBodyText = isMulti
                    ? 'Dear Team,\n\nPlease find attached the Tax Invoices, Certificates of Analysis & E-way Bills.'
                    : 'Dear Team,\n\nPlease find attached the Tax Invoice, Certificates of Analysis & E-way Bill.';

                const rawMsgTrimmed = String(message || '').trim();
                const signOffMatch = rawMsgTrimmed.match(/\r?\n\s*(?:Kindly\s+acknowledge\b|Regards\s*,)/i);
                const topMessage = !rawMsgTrimmed
                    ? defaultBodyText
                    : signOffMatch && typeof signOffMatch.index === 'number'
                    ? rawMsgTrimmed.slice(0, signOffMatch.index).trim()
                    : rawMsgTrimmed;
                const bottomMessage = !rawMsgTrimmed
                    ? `Kindly acknowledge receipt.\n\nRegards,\nAccounts Department\n${effectiveCompany}`
                    : signOffMatch && typeof signOffMatch.index === 'number'
                    ? rawMsgTrimmed.slice(signOffMatch.index).trim()
                    : '';

                const htmlContent = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; color: #1e293b; margin: 0; padding: 20px; }
    .card { max-width: 650px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05); }
    .header { background: #0f172a; padding: 24px; color: #ffffff; }
    .header h1 { margin: 0; font-size: 20px; font-weight: 800; letter-spacing: -0.02em; }
    .header p { margin: 4px 0 0; font-size: 13px; color: #94a3b8; font-weight: 600; }
    .content { padding: 28px 24px; }
    .meta-box { background: #f8fafc; border-radius: 12px; padding: 16px; margin: 16px 0 20px; border: 1px solid #e2e8f0; }
    .meta-row { display: flex; justify-content: space-between; margin-bottom: 8px; font-size: 13px; gap: 12px; }
    .meta-row:last-child { margin-bottom: 0; }
    .meta-label { color: #64748b; font-weight: 600; }
    .meta-val { color: #0f172a; font-weight: 700; text-align: right; }
    .message-box { font-size: 14px; line-height: 1.6; color: #334155; margin-bottom: 18px; white-space: pre-wrap; }
    .closing-box { font-size: 14px; line-height: 1.6; color: #334155; margin-top: 20px; margin-bottom: 0; white-space: pre-wrap; }
    .table-container { margin: 20px 0; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; }
    table { width: 100%; border-collapse: collapse; text-align: left; }
    th { background: #f1f5f9; padding: 10px 12px; font-size: 12px; font-weight: 700; color: #475569; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; }
    .footer { padding: 20px 24px; background: #f8fafc; border-top: 1px solid #e2e8f0; text-align: center; font-size: 12px; color: #94a3b8; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <h1>Tax Invoice, Certificates of Analysis &amp; E-way Bill</h1>
      <p>${escapeHtml(effectiveCompany)}</p>
    </div>
    <div class="content">
      <div class="meta-box">
        ${metaRowsHtml}
      </div>

      ${topMessage ? `<div class="message-box">${escapeHtml(topMessage)}</div>` : ''}

      ${hostedLinksHtml}
      ${tableBlockHtml}

      ${bottomMessage ? `<div class="closing-box">${escapeHtml(bottomMessage)}</div>` : ''}
    </div>
    <div class="footer">
      Sent via ${escapeHtml(effectiveCompany)} • Accounts Department
    </div>
  </div>
</body>
</html>
        `;

                // 3. Construct plain text fallback
                const plainText =
                    message ||
                    (isMulti
                        ? `Dear Team,\n\nPlease find attached the Tax Invoices, Certificates of Analysis & E-way Bills.\n\nInvoices Included (${resolvedInvoices.length}): ${allInvoiceNos.join(', ')}\nInvoice Dates: ${dateRangeText}\nPlant: ${effectivePlant}\n\nKindly acknowledge receipt.\n\nRegards,\nAccounts Department\n${effectiveCompany}`
                        : `Please find attached the Tax Invoice, Certificates of Analysis & E-way Bill.\n\nInvoice Details:\nInvoice No: ${primaryInvoice.invoiceNo}\nInvoice Date: ${primaryInvoice.invoiceDate}\nPlant: ${primaryInvoice.plant}\n${
                              primaryInvoice.poNumber ? `PO Number: ${primaryInvoice.poNumber}\n` : ''
                          }${
                              primaryInvoice.totalBoxes ? `Total Boxes: ${primaryInvoice.totalBoxes} Boxes\n` : ''
                          }\nKindly acknowledge receipt.\n\nRegards,\nAccounts Department\n${effectiveCompany}`);

                const mailAttachments =
                    !useHostedDownloadLinks && availablePdfs.length > 0
                        ? availablePdfs.map((item) => ({
                              filename: item.filename,
                              content: item.buffer,
                              contentType: 'application/pdf',
                          }))
                        : [];

                const info = await transporter.sendMail({
                    from: `"${effectiveCompany}" <${gmailUser}>`,
                    to: cleanRecipients,
                    subject: finalSubject,
                    text: plainText,
                    html: htmlContent,
                    attachments: mailAttachments,
                });

                const fileSizeBytes = totalRawBytes > 0 ? totalRawBytes : undefined;
                const fileSizeLabel =
                    totalRawBytes > 0 ? formatEmailFileSize(totalRawBytes) : undefined;

                return {
                    result: {
                        success: true,
                        messageId: info.messageId,
                        recipients: cleanRecipients,
                        attachment:
                            availablePdfs.length > 0
                                ? availablePdfs.map((a) => a.filename).join(', ')
                                : null,
                    },
                    logPatch: {
                        messageId: info.messageId,
                        attachmentName:
                            availablePdfs.length > 0 ? attachmentSummaryLabel : undefined,
                        fileSizeBytes,
                        fileSizeLabel,
                        deliveryMethod:
                            availablePdfs.length === 0
                                ? 'none'
                                : useHostedDownloadLinks
                                ? 'download-link'
                                : 'attachment',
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
                    attachment: attachmentSummaryLabel,
                },
                { status: 202 }
            );
        }

        return NextResponse.json({
            ...dispatch.result,
            logId: dispatch.logId,
        });
    } catch (err: unknown) {
        console.error('Send Invoice Email Error:', err);
        const msg = err instanceof Error ? err.message : 'Failed to send invoice email.';
        return NextResponse.json({ error: msg }, { status: 500 });
    }
}
