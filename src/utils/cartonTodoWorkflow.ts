export type CartonSectionKey =
    | 'carton_paper'
    | 'carton_plate'
    | 'carton_special_ink'
    | 'carton_printing'
    | 'carton_varnish'
    | 'carton_foiling'
    | 'carton_embossing'
    | 'carton_punch';

export type CartonTaskStatus =
    | 'PENDING'
    | 'IN STOCK'
    | 'PARTIALLY AVAILABLE'
    | 'TO BE ORDERED'
    | 'ORDERED'
    | 'RECEIVED'
    | 'TRANSFER REQUIRED'
    | 'TRANSFERRED'
    | 'AVAILABLE'
    | 'PLATE NOT AVAILABLE'
    | 'SEND FOR PLATE'
    | 'SENT FOR PLATE'
    | 'BLOCK NOT AVAILABLE'
    | 'SEND FOR BLOCK'
    | 'SENT FOR BLOCK'
    | 'DIE NOT AVAILABLE'
    | 'SEND FOR DIE'
    | 'SENT FOR DIE'
    | 'RECD APPROVAL FILE'
    | 'APPROVAL GIVEN'
    | 'RECEIVE PLATE'
    | 'PLATE RECEIVED'
    | 'RECEIVE BLOCK'
    | 'BLOCK RECEIVED'
    | 'RECEIVE DIE'
    | 'DIE RECEIVED'
    | 'SCHEDULED'
    | 'OLD'
    | 'NEW'
    | 'SENT TO VENDOR'
    | 'COMPLETED'
    // Legacy transitional statuses preserved for backward compatibility
    | 'IN PROGRESS'
    | 'WAITING FOR APPROVAL';

export interface CartonAttachment {
    url: string;
    fileName: string;
    uploadedAt: string;
}

export interface CartonPaperTransferMeta {
    fromWarehouse?: string;
    toWarehouse?: string;
    quantity?: string;
    completed?: boolean;
    completedAt?: string;
}

export interface CartonPaperOrderFormMeta {
    productName?: string;
    printSize?: string;
    printQuantity?: string;
    requiredQuantity?: string;
    availableQuantity?: string;
    shortageQuantity?: string;
    vendorPaperRate?: string;
    vendorName?: string;
    destinationWarehouse?: string;
    orderDate?: string;
    orderedAt?: string;
    receivedAt?: string;
}

export interface CartonStepMeta {
    status?: string;
    section?: CartonSectionKey;
    answer?: 'YES' | 'NO' | 'PARTIAL' | 'OLD' | 'NEW' | string;
    atTargetWarehouse?: 'YES' | 'NO';
    currentWarehouse?: string;
    targetPrinter?: string;
    transfer?: CartonPaperTransferMeta | null;
    orderForm?: CartonPaperOrderFormMeta | null;
    details?: string;
    vendorName?: string;
    attachment?: CartonAttachment | null;
    approvalFile?: CartonAttachment | null;
    requiresApproval?: boolean;
    sentAt?: string;
    approvalFileRecdAt?: string;
    approved?: boolean;
    approvedAt?: string;
    received?: boolean;
    receivedAt?: string;
    inkDetails?: string;
    availableQty?: string;
    quantity?: string;
    notes?: string;
    orderDate?: string;
    orderedAt?: string;
    scheduledDate?: string;
    scheduledPrinter?: string;
    savedAt?: string;
    dispatchedAt?: string;
    completedAt?: string;
}

export interface CartonOrderProductRelation {
    id: string;
    product_name?: string | null;
    category_id?: number | null;
    specification_id?: number | null;
    construction_id?: number | null;
    pasting_id?: number | null;
    special_effects?: string | null;
    coating?: string | null;
    ink?: string | null;
    plate_no?: string | null;
    dimension?: string | null;
    artwork_pdf?: string | null;
    specs?: string | null;
}

export interface CartonOrderRecord {
    id: number;
    order_id: string;
    product_id?: string | null;
    product_name: string;
    customer_name?: string | null;
    category_name?: string | null;
    status?: string | null;
    progress?: string | null;
    quantity?: number | null;
    paper_required?: number | null;
    paper_order_qty?: number | null;
    paper_order_size?: string | null;
    total_print_qty?: number | null;
    print_size?: string | null;
    ups?: number | null;
    paper_ups?: number | null;
    printer_name?: string | null;
    paperwala_name?: string | null;
    plate_no?: string | null;
    ink?: string | null;
    coating?: string | null;
    special_effects?: string | null;
    pasting_type?: string | null;
    construction_type?: string | null;
    specification?: string | null;
    specs?: string | null;
    remarks?: string | null;
    artwork_pdf?: string | null;
    order_date?: string | null;
    delivery_date?: string | null;
    products?: CartonOrderProductRelation | null;
}

export interface CartonStepRow {
    id: number;
    order_id: number;
    task_key: CartonSectionKey;
    label: string;
    done: boolean;
    skipped: boolean;
    parent_key: string | null;
    sort_order: number;
    meta: CartonStepMeta;
    updated_at?: string;
}

export interface CartonChecklistCapabilities {
    hasSpecialInk: boolean;
    hasFoiling: boolean;
    hasEmbossing: boolean;
    hasPunch: boolean;
    resolvedInk: string;
    resolvedEffects: string[];
    specSummary: string;
}

export interface HydratedCartonOrder {
    order: CartonOrderRecord;
    capabilities: CartonChecklistCapabilities;
    steps: CartonStepRow[];
    summary: {
        pendingCount: number;
        completedCount: number;
        totalCount: number;
        overallStatus: 'PENDING' | 'IN PROGRESS' | 'COMPLETED';
        scheduledDate: string | null;
        scheduledPrinter: string | null;
    };
}

export interface CompletedCartonTaskHistoryItem {
    step: CartonStepRow;
    order: CartonOrderRecord;
    processLabel: string;
    completionStatus: string;
    vendor: string;
    completionDate: string;
}

export const CARTON_SECTION_META: Record<
    CartonSectionKey,
    { code: string; title: string; shortTitle: string; sortOrder: number; conditional?: boolean }
> = {
    carton_paper: { code: 'A', title: 'Paper', shortTitle: 'Paper', sortOrder: 1 },
    carton_plate: { code: 'B', title: 'Plate', shortTitle: 'Plate', sortOrder: 2 },
    carton_special_ink: { code: 'C', title: 'Special Ink', shortTitle: 'Special Ink', sortOrder: 3, conditional: true },
    carton_printing: { code: 'D', title: 'Printing Schedule', shortTitle: 'Printing', sortOrder: 4 },
    carton_varnish: { code: 'E', title: 'Varnish Blanket', shortTitle: 'Varnish', sortOrder: 5 },
    carton_foiling: { code: 'F', title: 'Foiling Block', shortTitle: 'Foiling', sortOrder: 6, conditional: true },
    carton_embossing: { code: 'G', title: 'Embossing Block', shortTitle: 'Embossing', sortOrder: 7, conditional: true },
    carton_punch: { code: 'H', title: 'Punch / Die', shortTitle: 'Punch / Die', sortOrder: 8, conditional: true },
};

export const ALL_CARTON_TASK_KEYS = Object.keys(CARTON_SECTION_META) as CartonSectionKey[];

const CLOSED_ORDER_STATUSES = new Set([
    'complete',
    'completed',
    'delivered',
    'cancelled',
    'canceled',
]);

export function isOpenOrderStatus(status: string | null | undefined): boolean {
    const clean = String(status || '').trim().toLowerCase();
    return !CLOSED_ORDER_STATUSES.has(clean);
}

export function isCartonOrder(order: Pick<CartonOrderRecord, 'category_name' | 'products'>): boolean {
    const catName = String(order.category_name || '').trim().toLowerCase();
    if (catName.includes('carton')) return true;
    if (Number(order.products?.category_id) === 2) return true;
    return false;
}

/**
 * Checks whether an ink specification requires special ink (anything beyond standard CMYK/Black/Varnish).
 */
export function hasSpecialInk(ink: string | null | undefined): boolean {
    const clean = String(ink || '').trim();
    if (!clean) return false;
    const lower = clean.toLowerCase();
    if (lower === '-' || lower === 'null' || lower === 'none' || lower === 'n/a') return false;

    const upper = clean.toUpperCase();
    const withoutProcessTokens = upper
        .replace(/\b(?:CMYK|CYAN|MAGENTA|YELLOW|BLACK|K|PROCESS|4\s*COLOU?RS?|4C|1C|ALL|UV|AQUA|VARNISH|INK|ONLY|STANDARD|STD)\b/g, ' ')
        .replace(/[\s,+&/()|\-.]+/g, '');

    return withoutProcessTokens.length > 0;
}

export function resolveSpecialEffectNames(
    rawEffects: string | null | undefined,
    specialEffectsMap: Record<number | string, string>
): string[] {
    if (!rawEffects) return [];
    return String(rawEffects)
        .split(/[|,]+/)
        .map((part) => part.trim())
        .filter(Boolean)
        .map((token) => specialEffectsMap[token] || specialEffectsMap[Number(token)] || token);
}

export function evaluateCartonCapabilities(
    order: CartonOrderRecord,
    specialEffectsMap: Record<number | string, string> = {},
    specNameLookup: Record<number | string, string> = {},
    constructionNameLookup: Record<number | string, string> = {}
): CartonChecklistCapabilities {
    const prod = order.products;
    const rawFx = [order.special_effects, prod?.special_effects].filter(Boolean).join('|');
    const resolvedEffects = Array.from(new Set(resolveSpecialEffectNames(rawFx, specialEffectsMap)));

    const resolvedInk = String(order.ink || prod?.ink || '').trim();
    const prodSpecName = prod?.specification_id ? specNameLookup[prod.specification_id] || '' : '';
    const prodConsName = prod?.construction_id ? constructionNameLookup[prod.construction_id] || '' : '';

    const combinedText = [
        order.specification,
        prodSpecName,
        order.construction_type,
        prodConsName,
        order.specs,
        prod?.specs,
        order.pasting_type,
        order.remarks,
        ...resolvedEffects,
    ]
        .filter(Boolean)
        .join(' | ');

    const lowerEffects = resolvedEffects.join(' ').toLowerCase();
    const hasFoiling =
        lowerEffects.includes('foil') || /\bfoil(?:ing)?\b/i.test(combinedText);
    const hasEmbossing =
        lowerEffects.includes('emboss') || /\bemboss(?:ing|ed)?\b/i.test(combinedText);
    const hasPunch =
        lowerEffects.includes('punch') ||
        lowerEffects.includes('die') ||
        /\b(?:punch(?:ing)?|die(?:\s*cut(?:ting)?)?)\b/i.test(combinedText);

    return {
        hasSpecialInk: hasSpecialInk(resolvedInk),
        hasFoiling,
        hasEmbossing,
        hasPunch,
        resolvedInk,
        resolvedEffects,
        specSummary: [order.specification || prodSpecName, order.construction_type || prodConsName]
            .filter(Boolean)
            .join(' • '),
    };
}

export function getApplicableCartonSectionKeys(
    capabilities: CartonChecklistCapabilities
): CartonSectionKey[] {
    const keys: CartonSectionKey[] = ['carton_paper', 'carton_plate'];
    if (capabilities.hasSpecialInk) keys.push('carton_special_ink');
    keys.push('carton_printing', 'carton_varnish');
    if (capabilities.hasFoiling) keys.push('carton_foiling');
    if (capabilities.hasEmbossing) keys.push('carton_embossing');
    if (capabilities.hasPunch) keys.push('carton_punch');
    return keys;
}

const FINAL_STATUSES = new Set([
    'RECEIVED',
    'TRANSFERRED',
    'AVAILABLE',
    'PLATE RECEIVED',
    'BLOCK RECEIVED',
    'DIE RECEIVED',
    'SCHEDULED',
    'OLD',
    'COMPLETED',
]);

/**
 * Determines whether a step status represents terminal completion (moves task from PENDING -> DONE).
 */
export function isTerminalCartonStep(step: Pick<CartonStepRow, 'done' | 'task_key' | 'meta'>): boolean {
    const raw = String(step.meta?.status || '').toUpperCase().trim();
    if (FINAL_STATUSES.has(raw)) return true;
    if (raw === 'IN STOCK' && Boolean(step.done)) return true;
    if (!raw && step.done) return true;
    return false;
}

/**
 * Resolves a human-readable normalized status label per process, preserving backward compatibility
 * with previously saved rows (such as PENDING, IN PROGRESS, WAITING FOR APPROVAL, SENT TO VENDOR).
 */
export function resolveProcessDisplayStatus(
    step: Pick<CartonStepRow, 'task_key' | 'done' | 'meta'>
): string {
    const m = step.meta || {};
    const raw = String(m.status || '').toUpperCase().trim();
    const key = step.task_key;

    if (key === 'carton_paper') {
        if (raw === 'COMPLETED') {
            if (m.atTargetWarehouse === 'NO' || m.transfer?.completed) return 'TRANSFERRED';
            if (m.answer === 'YES') return 'IN STOCK';
            return 'RECEIVED';
        }
        if (raw === 'RECEIVED' || raw === 'TRANSFERRED' || raw === 'ORDERED' || raw === 'TRANSFER REQUIRED' || raw === 'PARTIALLY AVAILABLE' || raw === 'IN STOCK' || raw === 'TO BE ORDERED') {
            return raw;
        }
        if (m.answer === 'PARTIAL') return 'PARTIALLY AVAILABLE';
        if (m.answer === 'YES') return m.atTargetWarehouse === 'NO' ? 'TRANSFER REQUIRED' : 'IN STOCK';
        return 'TO BE ORDERED';
    }

    if (key === 'carton_plate' || key === 'carton_foiling' || key === 'carton_embossing' || key === 'carton_punch') {
        const noun = key === 'carton_plate' ? 'PLATE' : key === 'carton_punch' ? 'DIE' : 'BLOCK';
        if (raw === 'COMPLETED' || step.done) {
            if (m.answer === 'YES') return 'AVAILABLE';
            return `${noun} RECEIVED`;
        }
        if (
            raw === `${noun} NOT AVAILABLE` ||
            raw === `SEND FOR ${noun}` ||
            raw === `SENT FOR ${noun}` ||
            raw === 'RECD APPROVAL FILE' ||
            raw === 'APPROVAL GIVEN' ||
            raw === `RECEIVE ${noun}` ||
            raw === `${noun} RECEIVED` ||
            raw === 'AVAILABLE'
        ) {
            return raw;
        }
        if (raw === 'RECEIVED') return `${noun} RECEIVED`;
        if (raw === 'SENT TO VENDOR' || m.approved) return 'APPROVAL GIVEN';
        if (raw === 'WAITING FOR APPROVAL') {
            return m.approvalFile ? 'RECD APPROVAL FILE' : `SENT FOR ${noun}`;
        }
        if (raw === 'IN PROGRESS' && m.answer === 'NO') return `SEND FOR ${noun}`;
        return `${noun} NOT AVAILABLE`;
    }

    if (key === 'carton_special_ink') {
        if (raw === 'COMPLETED' || step.done) {
            return m.answer === 'YES' ? 'IN STOCK' : 'RECEIVED';
        }
        if (raw === 'IN STOCK' || raw === 'TO BE ORDERED' || raw === 'ORDERED' || raw === 'RECEIVED') {
            return raw;
        }
        if (m.answer === 'NO') return 'TO BE ORDERED';
        return 'TO BE ORDERED';
    }

    if (key === 'carton_printing') {
        if (raw === 'COMPLETED' || raw === 'SCHEDULED' || (step.done && m.scheduledDate)) {
            return 'SCHEDULED';
        }
        return 'PENDING';
    }

    if (key === 'carton_varnish') {
        if (raw === 'COMPLETED' || step.done) {
            return m.answer === 'OLD' ? 'OLD' : 'RECEIVED';
        }
        if (raw === 'OLD' || raw === 'RECEIVED' || raw === 'SENT TO VENDOR' || raw === 'NEW') {
            return raw;
        }
        if (m.answer === 'NEW') return 'NEW';
        return 'PENDING';
    }

    return raw || (step.done ? 'COMPLETED' : 'PENDING');
}

export function extractStepVendor(
    step: Pick<CartonStepRow, 'task_key' | 'meta'>,
    order?: Pick<CartonOrderRecord, 'printer_name' | 'paperwala_name'>
): string {
    const m = step.meta || {};
    if (step.task_key === 'carton_paper') {
        if (m.transfer?.fromWarehouse || m.transfer?.toWarehouse) {
            return `${m.transfer.fromWarehouse || '—'} → ${m.transfer.toWarehouse || '—'}`;
        }
        if (m.orderForm?.vendorName) return m.orderForm.vendorName;
        if (m.currentWarehouse) return m.currentWarehouse;
        return order?.paperwala_name?.trim() || 'Not assigned';
    }
    if (step.task_key === 'carton_printing') {
        return m.scheduledPrinter || order?.printer_name?.trim() || 'Not assigned';
    }
    return m.vendorName || order?.printer_name?.trim() || '—';
}

export function computeOrderChecklistSummary(steps: CartonStepRow[]): HydratedCartonOrder['summary'] {
    const activeSteps = steps.filter((s) => !s.skipped);
    const totalCount = activeSteps.length;
    const completedCount = activeSteps.filter((s) => isTerminalCartonStep(s)).length;
    const pendingCount = Math.max(0, totalCount - completedCount);

    let overallStatus: 'PENDING' | 'IN PROGRESS' | 'COMPLETED' = 'PENDING';
    if (totalCount > 0 && completedCount === totalCount) {
        overallStatus = 'COMPLETED';
    } else if (
        completedCount > 0 ||
        activeSteps.some((s) => {
            const st = resolveProcessDisplayStatus(s);
            return st !== 'PENDING' && st !== 'TO BE ORDERED' && !st.endsWith('NOT AVAILABLE');
        })
    ) {
        overallStatus = 'IN PROGRESS';
    }

    const printingStep = activeSteps.find((s) => s.task_key === 'carton_printing');
    const scheduledDate =
        (printingStep?.meta?.answer === 'YES' || isTerminalCartonStep(printingStep || { done: false, task_key: 'carton_printing', meta: {} })) &&
        printingStep?.meta?.scheduledDate
            ? String(printingStep.meta.scheduledDate)
            : null;
    const scheduledPrinter =
        printingStep?.meta?.scheduledPrinter
            ? String(printingStep.meta.scheduledPrinter)
            : null;

    return {
        pendingCount,
        completedCount,
        totalCount,
        overallStatus,
        scheduledDate,
        scheduledPrinter,
    };
}

export function calculatePaperShortage(requiredQty: number | string, availableQty: number | string): number {
    const req = Number(requiredQty) || 0;
    const avail = Number(availableQty) || 0;
    return Math.max(0, req - avail);
}

export function formatDisplayDate(dateStr: string | null | undefined): string {
    if (!dateStr) return '—';
    const parsed = new Date(dateStr);
    if (Number.isNaN(parsed.getTime())) return String(dateStr);
    return parsed.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
    });
}
