import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/utils/supabase/client';
import { PDFDocument } from 'pdf-lib';
import fs from 'fs';
import path from 'path';
import { normalizeCompany, parseOrderPoInfo, CompanyName } from '@/utils/orderUtils';
import {
    appendCoasToMergedDoc,
    calculateBatchNo,
    getCompanyBranding,
    getRequestOrigin,
    ORDER_COA_SELECT_QUERY,
} from '@/utils/generateCoaPdf';
import { resolveZohoAddress, findActiveZohoCustomerFallback } from '@/utils/zohoAddressHelper';
import {
    getZohoAccessToken,
    saveZohoSyncSnapshot,
    markInvoicesCacheDirty,
    ZohoSyncedLineMap,
} from '@/utils/zohoSync';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function formatDateForZoho(dateStr: string): string {
    if (!dateStr) {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
    const parts = dateStr.split(/[-/]/);
    if (parts.length === 3) {
        if (parts[2].length === 4) {
            return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
        } else if (parts[0].length === 4) {
            return `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
        }
    }
    return dateStr;
}

function detectDefaultHsnAndGst(productName: string, artworkCode?: string) {
    const p = (productName || '').toLowerCase();
    const ac = (artworkCode || '').toLowerCase();

    if (p.includes('insert') || p.includes('leaflet') || p.includes('outsert') || p.includes('pil') || ac.includes('/i')) {
        return { hsn: '49011020', gstRate: 5 };
    }
    if (p.includes('label') || p.includes('sticker') || ac.includes('/l')) {
        return { hsn: '48211020', gstRate: 18 };
    }
    return { hsn: '48192010', gstRate: 5 }; // Carton
}

export async function POST(req: NextRequest) {
    try {
        const body = await req.json();
        const {
            orderIds = [],
            noOfBoxes = 0,
            hasProcessing = false,
            procQty = 1,
            procAmount = 0,
            procName = 'Label Processing Charges',
            createOnly = false,
        } = body;

        if (!orderIds || orderIds.length === 0) {
            return NextResponse.json({ error: 'No orders selected.' }, { status: 400 });
        }

        // 1. Fetch full order details and Zoho OAuth token in parallel
        const [ordRes, cachedAccessToken] = await Promise.all([
            supabase
                .from('orders')
                .select(ORDER_COA_SELECT_QUERY)
                .in('id', orderIds),
            getZohoAccessToken(),
        ]);
        const { data: orders, error: ordErr } = ordRes;

        if (ordErr || !orders || orders.length === 0) {
            return NextResponse.json({ error: ordErr?.message || 'Failed to fetch orders.' }, { status: 400 });
        }

        const billingCompany = normalizeCompany(orders[0].from_our_company);
        const isPackaging = billingCompany.toLowerCase().includes('pack');
        const isEnterprise = billingCompany.toLowerCase().includes('enter');

        // Customer & Delivery info
        const customerName = orders[0].customer_name?.trim() || 'BDR Pharmaceuticals International Pvt. Ltd.';
        const deliveryAddress = orders[0].delivery_address?.trim() || '';

        // Extract PO info
        let poNumber = '';
        let poDate = '';
        for (const o of orders) {
            const poInfo = parseOrderPoInfo(o.remarks);
            if (poInfo.isTagged) {
                if (poInfo.poNumber && !poNumber) poNumber = poInfo.poNumber;
                if (poInfo.poDate && !poDate) poDate = poInfo.poDate;
            }
        }

        const zohoOrgId = isPackaging ? '649079892' : '651108650';

        let finalInvoiceNumber = '';
        let zohoInvoiceId = '';
        let zohoLastModifiedTime = '';
        let zohoCreatedLineItems: { line_item_id?: string }[] = [];
        let invoiceViewUrl = '';
        let officialInvoicePdfBuffer: Buffer | null = null;

        if (isEnterprise) {
            // Enterprise: handle locally
            finalInvoiceNumber = `P-2627-${Date.now().toString().slice(-4)}`;
        } else {
            const accessToken = cachedAccessToken;
            if (!accessToken) throw new Error('Failed to obtain Zoho access token');

            // Find next safe invoice number
            const latestRes = await fetch(`https://www.zohoapis.com/books/v3/invoices?organization_id=${zohoOrgId}&sort_column=created_time&sort_order=D&per_page=50`, {
                headers: { 'Authorization': `Zoho-oauthtoken ${accessToken}` }
            });
            const latestData = await latestRes.json();
            let maxNum = 0;
            let prefix = isPackaging ? 'U-2627-' : 'S-2627-';
            for (const inv of (latestData.invoices || [])) {
                const m = (inv.invoice_number || '').match(/^(.*?)(\d+)$/);
                if (m) {
                    const num = parseInt(m[2], 10);
                    if (num > maxNum) {
                        maxNum = num;
                        prefix = m[1];
                    }
                }
            }
            finalInvoiceNumber = `${prefix}${maxNum + 1}`;

            // Resolve exact customer ID, shipping address ID, and place of supply
            const zohoAddr = resolveZohoAddress(isPackaging, customerName, deliveryAddress);
            let customerId = zohoAddr.customerId;
            let shippingAddressId = zohoAddr.shippingAddressId;
            let billingAddressId = zohoAddr.billingAddressId;
            let contactPlaceOfSupply = zohoAddr.placeOfSupply;
            let isInterState = zohoAddr.isInterState;

            // Line items
            const lineItems: any[] = [];
            for (const o of orders) {
                const poInfo = parseOrderPoInfo(o.remarks, o.rate);
                const exactName = poInfo.isTagged && poInfo.poItemName ? poInfo.poItemName : o.product_name;
                const rate = poInfo.isTagged && poInfo.rate ? poInfo.rate : (o.rate || 0);
                const qty = o.qty_delivered || o.quantity || 0;
                const hsnGst = detectDefaultHsnAndGst(o.product_name, o.artwork_code);

                let desc = '';
                if (poInfo.materialCode) desc += `Material Code : ${poInfo.materialCode}\n`;
                desc += `${exactName}\n`;
                if (o.packing_detail) desc += o.packing_detail;

                const isInsert = exactName.toLowerCase().includes('insert') || exactName.toLowerCase().includes('leaflet') || o.product_name.toLowerCase().includes('insert');
                const isLabel = hsnGst.gstRate === 18 || exactName.toLowerCase().includes('label') || o.product_name.toLowerCase().includes('label');

                // Catalog Item ID & Tax ID
                let catalogItemId: string | undefined;
                let taxId: string | undefined;

                if (isPackaging) {
                    if (isLabel) {
                        catalogItemId = '687997000000078025'; // LABELS
                        taxId = isInterState ? '687997000000059078' : '687997000000059084'; // IGST 18% vs Standard Rate(18)
                    } else if (isInsert) {
                        catalogItemId = '687997000000069007'; // LEAFLET
                        taxId = isInterState ? '687997000000059054' : '687997000000059068'; // IGST 5% vs Reduced Rate(5)
                    } else {
                        catalogItemId = '687997000000061011'; // CARTON
                        taxId = isInterState ? '687997000000059054' : '687997000000059068'; // IGST 5% vs Reduced Rate(5)
                    }
                } else {
                    // Creative Printers
                    if (isLabel) {
                        catalogItemId = '874645000002219014'; // Label
                        taxId = isInterState ? '874645000000060433' : '874645000000060439'; // IGST 18% vs GST 18%
                    } else if (isInsert) {
                        catalogItemId = '874645000002219025'; // LEAFLET
                        taxId = isInterState ? '874645000000060417' : '874645000000060423'; // IGST 5% vs GST 5%
                    } else {
                        catalogItemId = '874645000002219003'; // Cartons
                        taxId = isInterState ? '874645000000060417' : '874645000000060423'; // IGST 5% vs GST 5%
                    }
                }

                lineItems.push({
                    ...(catalogItemId ? { item_id: catalogItemId } : {}),
                    name: isLabel ? 'LABELS' : (isInsert ? 'LEAFLET' : 'CARTON'),
                    description: desc.trim(),
                    rate,
                    quantity: qty,
                    hsn_or_sac: hsnGst.hsn,
                    ...(taxId ? { tax_id: taxId } : {}),
                });
            }

            // Optional processing charge
            if (hasProcessing && Number(procAmount) > 0) {
                const procTaxId = isPackaging
                    ? (isInterState ? '687997000000059078' : '687997000000059084')
                    : (isInterState ? '874645000000060433' : '874645000000060439');
                const procItemId = isPackaging ? '687997000000078025' : '874645000002219014';
                lineItems.push({
                    item_id: procItemId,
                    name: 'LABELS',
                    description: procName || 'Label Processing Charges',
                    rate: Number(procAmount),
                    quantity: Number(procQty) || 1,
                    hsn_or_sac: '48211020',
                    tax_id: procTaxId,
                });
            }

            // Custom fields
            const customFields: Array<{ customfield_id: string; value: string | number }> = [];
            const poNoFieldId = isPackaging ? '687997000000081881' : '874645000000060055';
            const poDateFieldId = isPackaging ? '687997000000081885' : '874645000000060057';
            const boxesFieldId = isPackaging ? '687997000000093035' : '874645000000066053';

            if (poNumber) customFields.push({ customfield_id: poNoFieldId, value: poNumber });
            if (poDate) customFields.push({ customfield_id: poDateFieldId, value: formatDateForZoho(poDate) });
            if (noOfBoxes && Number(noOfBoxes) > 0) customFields.push({ customfield_id: boxesFieldId, value: Number(noOfBoxes) });

            const todayZoho = formatDateForZoho('');

            const postInvoiceToZoho = async (
                targetCustomerId: string,
                targetShippingId?: string,
                targetBillingId?: string
            ) => {
                const res = await fetch(`https://www.zohoapis.com/books/v3/invoices?organization_id=${zohoOrgId}&ignore_auto_number_generation=true`, {
                    method: 'POST',
                    headers: {
                        'Authorization': `Zoho-oauthtoken ${accessToken}`,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        customer_id: targetCustomerId,
                        ...(targetShippingId ? { shipping_address_id: targetShippingId } : {}),
                        ...(targetBillingId ? { billing_address_id: targetBillingId } : {}),
                        place_of_supply: contactPlaceOfSupply,
                        invoice_number: finalInvoiceNumber,
                        date: todayZoho,
                        line_items: lineItems,
                        custom_fields: customFields,
                        reference_number: '',
                        notes: 'This is a computer generated invoice, does not require signature.',
                        terms: 'Due on Receipt',
                    })
                });
                const json = await res.json();
                return { res, json };
            };

            // Create Invoice in Zoho Books (with automatic active-customer retry if Zoho archived the mapped ID)
            let { res: createRes, json: createData } = await postInvoiceToZoho(customerId, shippingAddressId, billingAddressId);
            if ((!createRes.ok || createData.code !== 0) && /inactive/i.test(createData.message || '')) {
                const fallbackCustomerId = await findActiveZohoCustomerFallback(
                    zohoOrgId,
                    accessToken,
                    customerName,
                    deliveryAddress
                );
                if (fallbackCustomerId && fallbackCustomerId !== customerId) {
                    const retry = await postInvoiceToZoho(fallbackCustomerId);
                    createRes = retry.res;
                    createData = retry.json;
                }
            }
            if (!createRes.ok || createData.code !== 0) {
                throw new Error(createData.message || 'Zoho Books returned an error while creating invoice.');
            }

            zohoInvoiceId = createData.invoice.invoice_id;
            zohoLastModifiedTime = createData.invoice.last_modified_time || new Date().toISOString();
            zohoCreatedLineItems = Array.isArray(createData.invoice.line_items) ? createData.invoice.line_items : [];
            invoiceViewUrl = createData.invoice.invoice_url;
            finalInvoiceNumber = createData.invoice.invoice_number || finalInvoiceNumber;

            // Fetch the official PDF only when compiling inline in a single pass
            if (!createOnly) {
                const pdfFetchRes = await fetch(`https://www.zohoapis.com/books/v3/invoices/${zohoInvoiceId}?organization_id=${zohoOrgId}&accept=pdf`, {
                    headers: { 'Authorization': `Zoho-oauthtoken ${accessToken}` }
                });
                if (pdfFetchRes.ok) {
                    officialInvoicePdfBuffer = Buffer.from(await pdfFetchRes.arrayBuffer());
                }
            }
        }

        // 2. Update all selected orders and save sync snapshot in Supabase concurrently
        const invoiceDateIso = formatDateForZoho('');
        const orderUpdatePromises = orders.map((ord) => {
            const finalDelivDate = ord.delivery_date || invoiceDateIso;
            const finalBatchNo = ord.batch_no || calculateBatchNo(ord.product_name, ord.category_name || '', finalDelivDate);
            ord.invoice_no = finalInvoiceNumber;
            ord.delivery_date = finalDelivDate;
            ord.batch_no = finalBatchNo;

            return supabase
                .from('orders')
                .update({
                    invoice_no: finalInvoiceNumber,
                    delivery_date: finalDelivDate,
                    batch_no: finalBatchNo,
                    status: 'Complete'
                })
                .eq('id', ord.id);
        });

        const snapshotPromise =
            !isEnterprise && zohoInvoiceId
                ? (() => {
                      const mappedItems: ZohoSyncedLineMap[] = orders.map((ord, idx) => {
                          const poInfo = parseOrderPoInfo(ord.remarks, ord.rate);
                          return {
                              orderId: Number(ord.id),
                              zohoLineItemId: zohoCreatedLineItems[idx]?.line_item_id
                                  ? String(zohoCreatedLineItems[idx].line_item_id)
                                  : undefined,
                              productName: ord.product_name || '',
                              materialCode: poInfo.materialCode,
                              qty: Number(ord.qty_delivered || ord.quantity || 0),
                              rate: Number(poInfo.isTagged && poInfo.rate ? poInfo.rate : ord.rate || 0),
                          };
                      });
                      markInvoicesCacheDirty();
                      return saveZohoSyncSnapshot(
                          {
                              invoiceNumber: finalInvoiceNumber,
                              zohoId: String(zohoInvoiceId),
                              orgId: zohoOrgId,
                              lastModifiedTime: zohoLastModifiedTime,
                              updatedAt: new Date().toISOString(),
                              items: mappedItems,
                          },
                          undefined,
                          { skipLookup: true }
                      );
                  })()
                : Promise.resolve();

        await Promise.all([...orderUpdatePromises, snapshotPromise]);

        const downloadParams = new URLSearchParams({
            invoiceNumber: finalInvoiceNumber.trim(),
        });
        if (!isEnterprise && zohoInvoiceId) {
            downloadParams.set('zohoId', String(zohoInvoiceId));
            downloadParams.set('orgId', zohoOrgId);
            if (zohoLastModifiedTime) {
                downloadParams.set('lastMod', zohoLastModifiedTime);
            }
        }
        const apiDownloadUrl = `/api/invoices/download?${downloadParams.toString()}`;
        const invoicePayload = {
            invoice_number: finalInvoiceNumber,
            date: new Date().toISOString().slice(0, 10),
            customer_name: orders[0]?.customer_name || 'BDR Pharmaceuticals International Pvt. Ltd.',
            delivery_address: orders[0]?.delivery_address || '',
            company: isPackaging ? 'Creative Packaging' : 'Creative Printers',
            orders: orders.map((o: any) => ({
                id: o.id,
                product_name: o.product_name,
                qty_delivered: o.qty_delivered || o.quantity,
                packing_detail: o.packing_detail,
            })),
            pdf_available: !createOnly || isEnterprise,
            pdf_url: apiDownloadUrl,
            po_number: poNumber,
            total_boxes: noOfBoxes,
        };

        // Phase 1 fast return for Zoho invoices so PDF compilation runs in its own timeout budget
        if (createOnly && !isEnterprise) {
            return NextResponse.json({
                success: true,
                orderIds,
                invoiceNumber: finalInvoiceNumber,
                invoiceId: zohoInvoiceId,
                invoiceUrl: invoiceViewUrl,
                downloadUrl: apiDownloadUrl,
                invoice: invoicePayload,
                message: `Invoice ${finalInvoiceNumber} created in Zoho Books and orders updated.`,
            });
        }

        // 3. Build Unified 3-Copy Invoices + Client COAs Package
        const mergedDoc = await PDFDocument.create();

        // Add 3 identical copies of the official Zoho invoice (supporting multi-page invoices)
        if (officialInvoicePdfBuffer) {
            const zohoDoc = await PDFDocument.load(officialInvoicePdfBuffer);
            const zohoPageIndices = zohoDoc.getPageIndices();
            for (let copy = 1; copy <= 3; copy++) {
                const copiedPages = await mergedDoc.copyPages(zohoDoc, zohoPageIndices);
                copiedPages.forEach((p) => mergedDoc.addPage(p));
            }
        }

        // Add exact client COAs from live /orders/[id]/coa route (or identical Chromium HTML fallback)
        const brand = getCompanyBranding(finalInvoiceNumber);
        for (const ord of orders) {
            ord.invoice_no = finalInvoiceNumber;
        }
        await appendCoasToMergedDoc(mergedDoc, orders, {
            companyOrConfig: brand,
            baseUrl: getRequestOrigin(req),
            cookieHeader: req.headers.get('cookie') || undefined,
            supabaseClient: supabase,
        });

        // Save unified PDF completely in memory (stay well below Vercel's 4.5 MB JSON payload limit)
        const finalPdfBytes = await mergedDoc.save();
        const encodedBase64 = `data:application/pdf;base64,${Buffer.from(finalPdfBytes).toString('base64')}`;
        const finalPdfBase64 = encodedBase64.length <= 3_800_000 ? encodedBase64 : undefined;
        const publicFileName = `Dispatch_Documents_${finalInvoiceNumber.trim()}.pdf`;

        // Safe file writing (optional local cache, ignored if filesystem is read-only)
        try {
            const publicDownloadsDir = path.resolve(process.cwd(), 'public', 'downloads');
            if (!fs.existsSync(publicDownloadsDir)) {
                fs.mkdirSync(publicDownloadsDir, { recursive: true });
            }
            const publicFilePath = path.join(publicDownloadsDir, publicFileName);
            fs.writeFileSync(publicFilePath, Buffer.from(finalPdfBytes));
        } catch {
            console.warn('public/downloads is read-only in this environment, serving PDF via base64 data URI.');
        }

        // Copy to Windows User Downloads folder if available
        try {
            const winDownloadsPath = path.join('C:', 'Users', 'Admin', 'Downloads', publicFileName);
            fs.writeFileSync(winDownloadsPath, Buffer.from(finalPdfBytes));
        } catch {}

        return NextResponse.json({
            success: true,
            orderIds,
            invoiceNumber: finalInvoiceNumber,
            invoiceId: zohoInvoiceId,
            invoiceUrl: invoiceViewUrl,
            downloadUrl: apiDownloadUrl,
            ...(finalPdfBase64 ? { pdfBase64: finalPdfBase64 } : {}),
            invoice: invoicePayload,
            message: `Invoice ${finalInvoiceNumber} created in Zoho Books and unified 3-copy + COA package compiled!`,
        });

    } catch (err: any) {
        console.error('Error in create-dispatch-package:', err);
        return NextResponse.json({ error: err.message || 'Failed to create dispatch package.' }, { status: 500 });
    }
}
