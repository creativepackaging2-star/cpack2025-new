export type CartonTaskStatus =
    | 'PENDING'
    | 'IN PROGRESS'
    | 'WAITING FOR APPROVAL'
    | 'ORDERED'
    | 'SENT TO VENDOR'
    | 'RECEIVED'
    | 'COMPLETED';

export type CartonSectionKey =
    | 'carton_paper'
    | 'carton_plate'
    | 'carton_special_ink'
    | 'carton_printing'
    | 'carton_varnish'
    | 'carton_foiling'
    | 'carton_embossing'
    | 'carton_punch';

export interface CartonAttachment {
    url: string;
    fileName: string;
    uploadedAt: string;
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
    orderedAt?: string;
    receivedAt?: string;
}

export interface CartonStepMeta {
    status?: CartonTaskStatus;
    section?: CartonSectionKey;
    answer?: 'YES' | 'NO' | 'PARTIAL' | 'OLD' | 'NEW';
    atTargetWarehouse?: 'YES' | 'NO';
    transfer?: CartonPaperTransferMeta | null;
    orderForm?: CartonPaperOrderFormMeta | null;
    details?: string;
    vendorName?: string;
    attachment?: CartonAttachment | null;
    requiresApproval?: boolean;
    sentAt?: string;
    approved?: boolean;
    approvedAt?: string;
    received?: boolean;
    receivedAt?: string;
    inkDetails?: string;
    quantity?: string;
    notes?: string;
    orderedAt?: string;
    scheduledDate?: string;
    scheduledPrinter?: string;
    savedAt?: string;
    dispatchedAt?: string;
    completedAt?: string;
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
        overallStatus: CartonTaskStatus;
        scheduledDate: string | null;
        scheduledPrinter: string | null;
    };
}

export const CARTON_SECTION_META: Record<
    CartonSectionKey,
    { code: string; title: string; sortOrder: number; conditional?: boolean }
> = {
    carton_paper: { code: 'A', title: 'Paper Availability', sortOrder: 1 },
    carton_plate: { code: 'B', title: 'Plate Availability', sortOrder: 2 },
    carton_special_ink: { code: 'C', title: 'Special Ink Availability', sortOrder: 3, conditional: true },
    carton_printing: { code: 'D', title: 'Printing Schedule', sortOrder: 4 },
    carton_varnish: { code: 'E', title: 'Varnish Blanket', sortOrder: 5 },
    carton_foiling: { code: 'F', title: 'Foiling Block / Foil', sortOrder: 6, conditional: true },
    carton_embossing: { code: 'G', title: 'Embossing Block', sortOrder: 7, conditional: true },
    carton_punch: { code: 'H', title: 'Punch / Die', sortOrder: 8, conditional: true },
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
 * Unlike naive digit-only checks, non-CMYK color names such as "Reflex blue" or "White UV" return true.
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

const VALID_STATUSES = new Set<CartonTaskStatus>([
    'PENDING',
    'IN PROGRESS',
    'WAITING FOR APPROVAL',
    'ORDERED',
    'SENT TO VENDOR',
    'RECEIVED',
    'COMPLETED',
]);

export function getStepStatus(step: Pick<CartonStepRow, 'done' | 'meta'>): CartonTaskStatus {
    const explicit = step.meta?.status;
    if (explicit && VALID_STATUSES.has(explicit)) {
        return explicit;
    }
    return step.done ? 'COMPLETED' : 'PENDING';
}

export function computeOrderChecklistSummary(steps: CartonStepRow[]): HydratedCartonOrder['summary'] {
    const activeSteps = steps.filter((s) => !s.skipped);
    const totalCount = activeSteps.length;
    const completedCount = activeSteps.filter((s) => getStepStatus(s) === 'COMPLETED').length;
    const pendingCount = Math.max(0, totalCount - completedCount);

    const statuses = activeSteps.map((s) => getStepStatus(s));
    let overallStatus: CartonTaskStatus = 'PENDING';
    if (totalCount > 0 && completedCount === totalCount) {
        overallStatus = 'COMPLETED';
    } else if (statuses.includes('WAITING FOR APPROVAL')) {
        overallStatus = 'WAITING FOR APPROVAL';
    } else if (statuses.some((st) => st !== 'PENDING')) {
        overallStatus = 'IN PROGRESS';
    }

    const printingStep = activeSteps.find((s) => s.task_key === 'carton_printing');
    const scheduledDate =
        printingStep?.meta?.answer === 'YES' && printingStep?.meta?.scheduledDate
            ? String(printingStep.meta.scheduledDate)
            : null;
    const scheduledPrinter =
        printingStep?.meta?.answer === 'YES' && printingStep?.meta?.scheduledPrinter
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
    if (!dateStr) return '';
    const parsed = new Date(dateStr);
    if (Number.isNaN(parsed.getTime())) return String(dateStr);
    return parsed.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
    });
}
