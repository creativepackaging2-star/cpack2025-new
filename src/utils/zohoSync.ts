import fs from 'fs';
import path from 'path';
import { supabase } from '@/utils/supabase/client';
import { parseOrderPoInfo } from '@/utils/orderUtils';

export const ZOHO_ORGS = [
    { id: '651108650', company: 'Creative Printers' },
    { id: '649079892', company: 'Creative Packaging' },
] as const;

const SYNC_META_TX_TYPE = 'META';
const SYNC_META_REFERENCE = 'ZOHO_INV_SYNC';

export interface ZohoSyncedLineMap {
    orderId: number;
    zohoLineItemId?: string;
    productName: string;
    materialCode?: string;
    qty: number;
    rate: number;
}

export interface ZohoInvoiceSyncSnapshot {
    rowId?: string;
    invoiceNumber: string;
    zohoId: string;
    orgId: string;
    lastModifiedTime: string;
    updatedAt: string;
    items: ZohoSyncedLineMap[];
}

export interface ZohoLineItem {
    line_item_id?: string;
    item_id?: string;
    name?: string;
    description?: string;
    quantity?: number;
    rate?: number;
    item_total?: number;
}

export interface ZohoInvoiceSummary {
    invoice_id: string;
    invoice_number: string;
    status?: string;
    date?: string;
    total?: number;
    customer_name?: string;
    invoice_url?: string;
    last_modified_time?: string;
    _orgCompany?: string;
    _orgId?: string;
}

export interface ZohoInvoiceDetail extends ZohoInvoiceSummary {
    line_items?: ZohoLineItem[];
}

interface OrderRowForSync {
    id: number;
    order_id?: string;
    product_name?: string;
    artwork_code?: string;
    qty_delivered?: number;
    quantity?: number;
    rate?: number;
    remarks?: string;
    status?: string;
    billed?: string;
    invoice_no?: string;
}

let cachedZohoToken: { token: string; expiresAt: number } | null = null;
let lastInvoicesMutationAt = 0;

export function markInvoicesCacheDirty(): void {
    lastInvoicesMutationAt = Date.now();
}

export function getLastInvoicesMutationAt(): number {
    return lastInvoicesMutationAt;
}

export function getZohoCredentials() {
    return {
        clientId: process.env.ZOHO_CLIENT_ID || '1000.KQGYJ0LFL0T9WADU4SCLRN3EW2QQIK',
        clientSecret: process.env.ZOHO_CLIENT_SECRET || '4830f463f279d0aa784dcede69553d81307437d76d',
        refreshToken:
            process.env.ZOHO_REFRESH_TOKEN ||
            '1000.a1389a71ee7491506a5800d9ddcb7c44.fcdb49d63bcba81f27489c06e92d1d7c',
    };
}

/** Refreshes and caches the Zoho Books OAuth access token for ~50 minutes. */
export async function getZohoAccessToken(): Promise<string | null> {
    const now = Date.now();
    if (cachedZohoToken && cachedZohoToken.expiresAt > now) {
        return cachedZohoToken.token;
    }
    const { clientId, clientSecret, refreshToken } = getZohoCredentials();
    try {
        const res = await fetch(
            `https://accounts.zoho.com/oauth/v2/token?refresh_token=${refreshToken}&client_id=${clientId}&client_secret=${clientSecret}&grant_type=refresh_token`,
            { method: 'POST', signal: AbortSignal.timeout(6000) }
        );
        const data = await res.json();
        if (data.access_token) {
            const ttlMs = (data.expires_in ? Number(data.expires_in) - 300 : 3000) * 1000;
            cachedZohoToken = { token: data.access_token, expiresAt: now + ttlMs };
            return data.access_token;
        }
    } catch (err) {
        console.warn('Failed to refresh Zoho token:', err);
    }
    return null;
}

/** Fetches all invoice pages for one Zoho Books organization using parallel lookahead batches. */
export async function fetchAllZohoInvoicesForOrg(
    orgId: string,
    company: string,
    accessToken: string
): Promise<ZohoInvoiceSummary[]> {
    const fetchPage = async (page: number) => {
        const url = `https://www.zohoapis.com/books/v3/invoices?organization_id=${orgId}&sort_column=created_time&sort_order=D&per_page=200&page=${page}`;
        const res = await fetch(url, {
            headers: { Authorization: `Zoho-oauthtoken ${accessToken}` },
            signal: AbortSignal.timeout(8000),
        });
        const data = await res.json();
        const invoices: ZohoInvoiceSummary[] = Array.isArray(data.invoices)
            ? data.invoices.map((inv: ZohoInvoiceSummary) => ({
                  ...inv,
                  _orgCompany: company,
                  _orgId: orgId,
              }))
            : [];
        const hasMore = Boolean(data.page_context?.has_more_page);
        return { invoices, hasMore };
    };

    try {
        const page1 = await fetchPage(1);
        const all = [...page1.invoices];
        if (!page1.hasMore) return all;

        // Fetch remaining pages in waves of 4 parallel calls (handles 800-2000+ invoices quickly)
        let nextPage = 2;
        while (nextPage <= 12) {
            const batchPages = [nextPage, nextPage + 1, nextPage + 2, nextPage + 3].filter((p) => p <= 12);
            const batchResults = await Promise.all(
                batchPages.map((p) => fetchPage(p).catch(() => ({ invoices: [], hasMore: false })))
            );
            let keepGoing = true;
            for (const r of batchResults) {
                if (r.invoices.length > 0) all.push(...r.invoices);
                if (!r.hasMore || r.invoices.length === 0) keepGoing = false;
            }
            if (!keepGoing) break;
            nextPage += batchPages.length;
        }
        return all;
    } catch (err) {
        console.warn(`Zoho paginated fetch error for ${company}:`, err);
        return [];
    }
}

export async function fetchZohoInvoiceDetail(
    orgId: string,
    zohoInvoiceId: string,
    accessToken: string
): Promise<ZohoInvoiceDetail | null> {
    try {
        const res = await fetch(
            `https://www.zohoapis.com/books/v3/invoices/${zohoInvoiceId}?organization_id=${orgId}`,
            {
                headers: { Authorization: `Zoho-oauthtoken ${accessToken}` },
                signal: AbortSignal.timeout(7000),
            }
        );
        const data = await res.json();
        if (res.ok && data.invoice) return data.invoice as ZohoInvoiceDetail;
    } catch (err) {
        console.warn(`Failed to fetch Zoho invoice detail (${zohoInvoiceId}):`, err);
    }
    return null;
}

export async function findZohoInvoiceSummaryByNumber(
    invoiceNumber: string,
    accessToken: string
): Promise<{ orgId: string; summary: ZohoInvoiceSummary } | null> {
    const trimmed = (invoiceNumber || '').trim();
    if (!trimmed || trimmed.toUpperCase().startsWith('P-')) return null;

    const orderedOrgs = trimmed.toUpperCase().startsWith('S-')
        ? [...ZOHO_ORGS]
        : [...ZOHO_ORGS].reverse();

    for (const org of orderedOrgs) {
        try {
            const searchRes = await fetch(
                `https://www.zohoapis.com/books/v3/invoices?organization_id=${org.id}&invoice_number=${encodeURIComponent(trimmed)}`,
                {
                    headers: { Authorization: `Zoho-oauthtoken ${accessToken}` },
                    signal: AbortSignal.timeout(6000),
                }
            );
            const searchData = await searchRes.json();
            const match = searchData.invoices?.[0] as ZohoInvoiceSummary | undefined;
            if (match?.invoice_id) {
                return { orgId: org.id, summary: match };
            }
        } catch (err) {
            console.warn(`Failed looking up ${trimmed} in org ${org.company}:`, err);
        }
    }
    return null;
}

export async function findZohoInvoiceByNumber(
    invoiceNumber: string,
    accessToken: string
): Promise<{ orgId: string; summary: ZohoInvoiceSummary; detail: ZohoInvoiceDetail } | null> {
    const found = await findZohoInvoiceSummaryByNumber(invoiceNumber, accessToken);
    if (!found) return null;

    const detail = await fetchZohoInvoiceDetail(found.orgId, found.summary.invoice_id, accessToken);
    if (!detail) return null;

    return { orgId: found.orgId, summary: found.summary, detail };
}

export function invalidateLocalPublicDispatchPdf(invoiceNumber: string): void {
    const trimmed = (invoiceNumber || '').trim();
    if (!trimmed) return;
    try {
        const publicDir = path.join(process.cwd(), 'public', 'downloads');
        for (const name of [`Dispatch_Documents_${trimmed}.pdf`, `Dispatch_Package_${trimmed}.pdf`]) {
            const fullPath = path.join(publicDir, name);
            if (fs.existsSync(fullPath)) {
                fs.unlinkSync(fullPath);
            }
        }
    } catch {
        // Ignore on read-only serverless filesystems
    }
}

export async function getZohoSyncSnapshotByInvoiceNumber(
    invoiceNumber: string
): Promise<ZohoInvoiceSyncSnapshot | undefined> {
    const trimmed = (invoiceNumber || '').trim();
    if (!trimmed) return undefined;
    try {
        const safeInv = trimmed.replace(/[%_\\"]/g, '');
        const { data } = await supabase
            .from('paper_transactions')
            .select('id, notes')
            .eq('tx_type', SYNC_META_TX_TYPE)
            .eq('reference', SYNC_META_REFERENCE)
            .ilike('notes', `%"invoiceNumber":"${safeInv}"%`)
            .order('created_at', { ascending: false })
            .limit(5);

        for (const row of data || []) {
            if (!row.notes) continue;
            try {
                const parsed = JSON.parse(row.notes) as ZohoInvoiceSyncSnapshot;
                if (parsed?.invoiceNumber === trimmed) {
                    return { ...parsed, rowId: String(row.id) };
                }
            } catch {
                // Skip invalid entries
            }
        }
    } catch (err) {
        console.warn(`Could not read Zoho sync snapshot for ${trimmed}:`, err);
    }
    return undefined;
}

export async function listZohoSyncSnapshots(): Promise<Map<string, ZohoInvoiceSyncSnapshot>> {
    const map = new Map<string, ZohoInvoiceSyncSnapshot>();
    try {
        const { data } = await supabase
            .from('paper_transactions')
            .select('id, notes, created_at')
            .eq('tx_type', SYNC_META_TX_TYPE)
            .eq('reference', SYNC_META_REFERENCE)
            .order('created_at', { ascending: false })
            .limit(1000);

        for (const row of data || []) {
            if (!row.notes) continue;
            try {
                const parsed = JSON.parse(row.notes) as ZohoInvoiceSyncSnapshot;
                if (parsed?.invoiceNumber && !map.has(parsed.invoiceNumber)) {
                    map.set(parsed.invoiceNumber, { ...parsed, rowId: String(row.id) });
                }
            } catch {
                // Skip invalid entries
            }
        }
    } catch (err) {
        console.warn('Could not read Zoho sync snapshots:', err);
    }
    return map;
}

export async function saveZohoSyncSnapshot(
    snap: ZohoInvoiceSyncSnapshot,
    existingRowId?: string,
    options: { skipLookup?: boolean } = {}
): Promise<void> {
    try {
        let targetRowId = existingRowId || snap.rowId;
        if (!targetRowId && !options.skipLookup) {
            const safeInv = snap.invoiceNumber.replace(/[%_\\"]/g, '');
            const { data: matchRows } = await supabase
                .from('paper_transactions')
                .select('id, notes')
                .eq('tx_type', SYNC_META_TX_TYPE)
                .eq('reference', SYNC_META_REFERENCE)
                .ilike('notes', `%"invoiceNumber":"${safeInv}"%`)
                .order('created_at', { ascending: false })
                .limit(3);
            for (const row of matchRows || []) {
                try {
                    const parsed = JSON.parse(row.notes) as ZohoInvoiceSyncSnapshot;
                    if (parsed?.invoiceNumber === snap.invoiceNumber) {
                        targetRowId = String(row.id);
                        break;
                    }
                } catch {
                    // Skip malformed row
                }
            }
        }

        const payload: ZohoInvoiceSyncSnapshot = {
            invoiceNumber: snap.invoiceNumber,
            zohoId: snap.zohoId,
            orgId: snap.orgId,
            lastModifiedTime: snap.lastModifiedTime,
            updatedAt: new Date().toISOString(),
            items: snap.items,
        };

        if (targetRowId) {
            await supabase
                .from('paper_transactions')
                .update({ notes: JSON.stringify(payload) })
                .eq('id', targetRowId);
        } else {
            await supabase.from('paper_transactions').insert([
                {
                    tx_type: SYNC_META_TX_TYPE,
                    qty: 0,
                    reference: SYNC_META_REFERENCE,
                    notes: JSON.stringify(payload),
                },
            ]);
        }
    } catch (err) {
        console.warn('Failed to persist Zoho sync snapshot:', err);
    }
}

type ItemCategory = 'carton' | 'label' | 'insert';

function detectOrderCategory(productName?: string, artworkCode?: string): ItemCategory {
    const p = (productName || '').toLowerCase();
    const ac = (artworkCode || '').toLowerCase();
    // Explicit product-name keywords always take precedence over artwork-code slashes
    if (p.includes('label') || p.includes('sticker')) {
        return 'label';
    }
    if (p.includes('insert') || p.includes('leaflet') || p.includes('outsert') || p.includes('pil')) {
        return 'insert';
    }
    if (p.includes('carton') || p.includes('box')) {
        return 'carton';
    }
    if (ac.includes('/i')) return 'insert';
    if (ac.includes('/l')) return 'label';
    return 'carton';
}

function detectZohoLineCategory(line: ZohoLineItem): ItemCategory {
    const nm = (line.name || '').toLowerCase();
    const desc = (line.description || '').toLowerCase();
    if (desc.includes('label') || desc.includes('sticker')) return 'label';
    if (desc.includes('insert') || desc.includes('leaflet') || desc.includes('outsert')) return 'insert';
    if (desc.includes('carton')) return 'carton';
    if (nm.includes('label')) return 'label';
    if (nm.includes('leaflet') || nm.includes('insert')) return 'insert';
    if (nm.includes('carton')) return 'carton';
    return 'carton';
}

function tokenizeProduct(text: string): string[] {
    return (text || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 0 && !['for', 'the', 'and', 'with', 'in', 'ip', 'tab', 'tabs', 'mg', 'carton', 'cartons', 'label', 'labels', 'insert', 'inserts', 'leaflet', 'leaflets'].includes(w));
}

function computeTokenCoverage(tokens: string[], descTokens: Set<string>, descNoSpace: string): number {
    const unique = Array.from(new Set(tokens));
    if (unique.length === 0) return 0;
    let hits = 0;
    for (const t of unique) {
        if (descTokens.has(t)) hits++;
    }
    let coverage = hits / unique.length;
    // Also detect space-collapsed brand names like "BD Foie" vs "BDFOIE"
    if (coverage < 0.75) {
        const joinedBrand = unique.slice(0, 2).join('');
        if (joinedBrand.length >= 4 && descNoSpace.includes(joinedBrand)) {
            coverage = Math.max(coverage, 0.75);
        }
    }
    return coverage;
}

function scoreOrderToZohoLine(ord: OrderRowForSync, zLine: ZohoLineItem): number {
    const desc = (zLine.description || '').toLowerCase();
    if (desc.includes('processing charge')) return -1000;

    const ordCat = detectOrderCategory(ord.product_name, ord.artwork_code);
    const zCat = detectZohoLineCategory(zLine);
    if (ordCat !== zCat) return -1000;

    let score = 15; // Same category baseline
    const poInfo = parseOrderPoInfo(ord.remarks, ord.rate);

    if (poInfo.materialCode) {
        const mc = poInfo.materialCode.trim().toLowerCase();
        if (mc && desc.includes(mc)) {
            score += 140;
        }
    }

    const descTokens = new Set(tokenizeProduct(zLine.description || ''));
    const descNoSpace = (zLine.description || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    const prodCoverage = computeTokenCoverage(tokenizeProduct(ord.product_name || ''), descTokens, descNoSpace);
    const poCoverage = poInfo.poItemName
        ? computeTokenCoverage(tokenizeProduct(poInfo.poItemName), descTokens, descNoSpace)
        : 0;
    const coverage = Math.max(prodCoverage, poCoverage);

    if (coverage >= 0.75) score += 80;
    else if (coverage >= 0.45) score += 45;
    else if (coverage > 0) score += 20;

    const ordRate = Number(poInfo.isTagged && poInfo.rate ? poInfo.rate : ord.rate || 0);
    const zRate = Number(zLine.rate || 0);
    if (ordRate > 0 && Math.abs(ordRate - zRate) < 0.05) {
        score += 35;
    }

    const ordQty = Number(ord.qty_delivered || ord.quantity || 0);
    const zQty = Number(zLine.quantity || 0);
    if (ordQty > 0 && Math.abs(ordQty - zQty) <= 0.5) {
        score += 30;
    }

    return score;
}

export interface ReconcileResult {
    invoiceNumber: string;
    changed: boolean;
    unlinkedOrderIds: number[];
    updatedQtyOrderIds: number[];
    snapshot: ZohoInvoiceSyncSnapshot;
}

/**
 * Reconciles a live Zoho Books invoice's `line_items` against Supabase `orders`
 * linked via `invoice_no`. Unlinks orders whose lines were deleted (or if voided)
 * and syncs updated delivered quantities without ever touching unmatched historical orders.
 */
export async function reconcileZohoInvoiceWithOrders(params: {
    zohoDetail: ZohoInvoiceDetail;
    orgId: string;
    existingSnap?: ZohoInvoiceSyncSnapshot;
    localOrders?: OrderRowForSync[];
}): Promise<ReconcileResult> {
    const { zohoDetail, orgId, existingSnap } = params;
    const invNum = (zohoDetail.invoice_number || '').trim();
    const lastMod = zohoDetail.last_modified_time || new Date().toISOString();

    let localOrders = params.localOrders;
    if (!localOrders) {
        const { data } = await supabase
            .from('orders')
            .select('id, order_id, product_name, artwork_code, qty_delivered, quantity, rate, remarks, status, billed, invoice_no')
            .eq('invoice_no', invNum);
        localOrders = (data || []) as OrderRowForSync[];
    }

    const zLines = (zohoDetail.line_items || []).filter(
        (li) => !(li.description || '').toLowerCase().includes('processing charge')
    );

    const buildSnapshot = (items: ZohoSyncedLineMap[]): ZohoInvoiceSyncSnapshot => ({
        rowId: existingSnap?.rowId,
        invoiceNumber: invNum,
        zohoId: String(zohoDetail.invoice_id),
        orgId,
        lastModifiedTime: lastMod,
        updatedAt: new Date().toISOString(),
        items,
    });

    if (localOrders.length === 0) {
        const snap = buildSnapshot([]);
        await saveZohoSyncSnapshot(snap, existingSnap?.rowId);
        return { invoiceNumber: invNum, changed: false, unlinkedOrderIds: [], updatedQtyOrderIds: [], snapshot: snap };
    }

    const unlinkedOrderIds: number[] = [];
    const updatedQtyOrderIds: number[] = [];

    // Voided in Zoho -> unlink all linked orders cleanly
    if ((zohoDetail.status || '').toLowerCase() === 'void') {
        for (const ord of localOrders) {
            const restoreStatus =
                ord.status === 'Complete' || ord.status === 'complete' || ord.status === 'Invoiced'
                    ? 'In Production'
                    : ord.status;
            await supabase
                .from('orders')
                .update({
                    invoice_no: null,
                    billed: 'false',
                    ...(restoreStatus ? { status: restoreStatus } : {}),
                })
                .eq('id', ord.id);
            unlinkedOrderIds.push(ord.id);
        }
        invalidateLocalPublicDispatchPdf(invNum);
        const snap = buildSnapshot([]);
        await saveZohoSyncSnapshot(snap, existingSnap?.rowId);
        return { invoiceNumber: invNum, changed: unlinkedOrderIds.length > 0, unlinkedOrderIds, updatedQtyOrderIds, snapshot: snap };
    }

    const availableLineIdx = new Set<number>(zLines.map((_, idx) => idx));
    const matchedPairs: { ord: OrderRowForSync; zLine: ZohoLineItem }[] = [];
    const unmatchedOrders: OrderRowForSync[] = [];

    // Pass 1: exact zohoLineItemId lookup when a snapshot exists
    const snapMapByOrderId = new Map<number, ZohoSyncedLineMap>();
    for (const sItem of existingSnap?.items || []) {
        snapMapByOrderId.set(sItem.orderId, sItem);
    }

    for (const ord of localOrders) {
        const mapped = snapMapByOrderId.get(ord.id);
        if (mapped?.zohoLineItemId) {
            const foundIdx = zLines.findIndex(
                (zl, idx) => availableLineIdx.has(idx) && String(zl.line_item_id || '') === mapped.zohoLineItemId
            );
            if (foundIdx >= 0) {
                availableLineIdx.delete(foundIdx);
                matchedPairs.push({ ord, zLine: zLines[foundIdx] });
                continue;
            }
            // If snapshot explicitly tracked its zohoLineItemId and that ID is gone from Zoho, it was deleted!
            unmatchedOrders.push(ord);
            continue;
        }
        unmatchedOrders.push(ord);
    }

    // Pass 2: deterministic Material Code / Name / Category / Rate / Qty matching for unmapped orders
    // Orders whose old zohoLineItemId disappeared (e.g. deleted & re-added in Zoho) must clear a strict score (>= 110)
    // so genuine deletions stay unlinked while re-added identical lines self-heal.
    const hadExplicitLineId = new Set<number>();
    for (const ord of unmatchedOrders) {
        if (snapMapByOrderId.get(ord.id)?.zohoLineItemId) {
            hadExplicitLineId.add(ord.id);
        }
    }

    const scoredCandidates: { ord: OrderRowForSync; idx: number; score: number }[] = [];
    for (const ord of unmatchedOrders) {
        const minScore = hadExplicitLineId.has(ord.id) ? 110 : 45;
        for (const idx of availableLineIdx) {
            const sc = scoreOrderToZohoLine(ord, zLines[idx]);
            if (sc >= minScore) {
                scoredCandidates.push({ ord, idx, score: sc });
            }
        }
    }
    scoredCandidates.sort((a, b) => b.score - a.score);

    const matchedOrderSet = new Set<number>(matchedPairs.map((m) => m.ord.id));
    const strongMatchedOrderSet = new Set<number>(matchedPairs.map((m) => m.ord.id));
    for (const cand of scoredCandidates) {
        if (matchedOrderSet.has(cand.ord.id) || !availableLineIdx.has(cand.idx)) continue;
        matchedOrderSet.add(cand.ord.id);
        strongMatchedOrderSet.add(cand.ord.id);
        availableLineIdx.delete(cand.idx);
        matchedPairs.push({ ord: cand.ord, zLine: zLines[cand.idx] });
    }

    // Pass 3: unique-category + residual pairing only for orders without a stale explicit ID when an un-snapshotted invoice has spare lines
    if (availableLineIdx.size > 0) {
        const stillUnmatched = unmatchedOrders.filter((ord) => !matchedOrderSet.has(ord.id) && !hadExplicitLineId.has(ord.id));
        if (stillUnmatched.length > 0 && availableLineIdx.size >= stillUnmatched.length) {
            // Pair same-category orders first
            for (const ord of stillUnmatched) {
                const ordCat = detectOrderCategory(ord.product_name, ord.artwork_code);
                const sameCatIdx = Array.from(availableLineIdx).find(
                    (idx) => detectZohoLineCategory(zLines[idx]) === ordCat
                );
                if (sameCatIdx !== undefined) {
                    matchedOrderSet.add(ord.id);
                    availableLineIdx.delete(sameCatIdx);
                    matchedPairs.push({ ord, zLine: zLines[sameCatIdx] });
                }
            }
            // If exact line counts match and still 1+ leftover (e.g. category mismatch), pair best residual
            if (!existingSnap && zLines.length >= localOrders.length) {
                for (const ord of unmatchedOrders.filter((o) => !matchedOrderSet.has(o.id) && !hadExplicitLineId.has(o.id))) {
                    const anyIdx = Array.from(availableLineIdx)[0];
                    if (anyIdx !== undefined) {
                        matchedOrderSet.add(ord.id);
                        availableLineIdx.delete(anyIdx);
                        matchedPairs.push({ ord, zLine: zLines[anyIdx] });
                    }
                }
            }
        }
    }

    const toUnlinkRaw = unmatchedOrders.filter((ord) => !matchedOrderSet.has(ord.id));
    const unlinkedOldLineIds = toUnlinkRaw.some((ord) => hadExplicitLineId.has(ord.id));

    // CRITICAL GUARD:
    // - With a saved snapshot: unlink only explicit missing zohoLineItemIds (unmatched by strict Pass 2) or confirmed unmatched orders when safe.
    // - Without a saved snapshot: NEVER unlink unless Zoho genuinely has fewer line items than localOrders (or empty).
    let toUnlink = toUnlinkRaw;
    if (!existingSnap && zLines.length > 0) {
        if (zLines.length >= localOrders.length) {
            toUnlink = [];
        } else {
            const maxToUnlink = localOrders.length - zLines.length;
            toUnlink = toUnlinkRaw.slice(0, maxToUnlink);
        }
    }

    const safeToUnlink =
        toUnlink.length > 0 &&
        (matchedPairs.length > 0 || zLines.length === 0 || unlinkedOldLineIds);

    if (safeToUnlink) {
        for (const ord of toUnlink) {
            const restoreStatus =
                ord.status === 'Complete' || ord.status === 'complete' || ord.status === 'Invoiced'
                    ? 'In Production'
                    : ord.status;
            const { error } = await supabase
                .from('orders')
                .update({
                    invoice_no: null,
                    billed: 'false',
                    ...(restoreStatus ? { status: restoreStatus } : {}),
                })
                .eq('id', ord.id);
            if (!error) {
                unlinkedOrderIds.push(ord.id);
            }
        }
    }

    // Sync delivered quantities when user edited qty directly in Zoho Books
    // (Skip un-snapshotted historical paid invoices unless strong ID/confident match)
    const isPaid = (zohoDetail.status || '').toLowerCase() === 'paid';
    for (const { ord, zLine } of matchedPairs) {
        if (!existingSnap && isPaid && !strongMatchedOrderSet.has(ord.id)) continue;
        if (!existingSnap && isPaid) continue; // Do not alter historical pre-snapshot paid order qtys automatically
        const zQty = Number(zLine.quantity || 0);
        const curQty = Number(ord.qty_delivered || ord.quantity || 0);
        if (zQty > 0 && Math.abs(zQty - curQty) > 0.001) {
            const { error } = await supabase
                .from('orders')
                .update({ qty_delivered: zQty })
                .eq('id', ord.id);
            if (!error) {
                ord.qty_delivered = zQty;
                updatedQtyOrderIds.push(ord.id);
            }
        }
    }

    const changed = unlinkedOrderIds.length > 0 || updatedQtyOrderIds.length > 0;
    if (changed) {
        invalidateLocalPublicDispatchPdf(invNum);
    }

    const nextItems: ZohoSyncedLineMap[] = matchedPairs.map(({ ord, zLine }) => {
        const poInfo = parseOrderPoInfo(ord.remarks, ord.rate);
        return {
            orderId: ord.id,
            zohoLineItemId: zLine.line_item_id ? String(zLine.line_item_id) : undefined,
            productName: ord.product_name || '',
            materialCode: poInfo.materialCode,
            qty: Number(zLine.quantity || ord.qty_delivered || ord.quantity || 0),
            rate: Number(zLine.rate || ord.rate || 0),
        };
    });

    const snap = buildSnapshot(nextItems);
    if (safeToUnlink || matchedPairs.length > 0 || localOrders.length === 0) {
        await saveZohoSyncSnapshot(snap, existingSnap?.rowId);
    }
    if (changed) {
        markInvoicesCacheDirty();
    }

    return {
        invoiceNumber: invNum,
        changed,
        unlinkedOrderIds,
        updatedQtyOrderIds,
        snapshot: snap,
    };
}
