'use client';

import { useState } from 'react';
import {
    CARTON_SECTION_META,
    CartonAttachment,
    CartonChecklistCapabilities,
    CartonOrderRecord,
    CartonSectionKey,
    CartonStepMeta,
    CartonStepRow,
    CartonTaskStatus,
    calculatePaperShortage,
    formatDisplayDate,
    getStepStatus,
} from '@/utils/cartonTodoWorkflow';
import {
    AttachmentUploader,
    CartonStatusBadge,
    ComboInput,
} from './CartonUiPrimitives';
import {
    AlertTriangle,
    Calendar,
    Check,
    CheckCircle2,
    Layers,
    PackageCheck,
    Palette,
    Printer,
    RotateCcw,
    Send,
    ShieldCheck,
    ShoppingCart,
    Sparkles,
    Stamp,
    Truck,
    Wrench,
} from 'lucide-react';

export interface CartonLookups {
    printers: string[];
    paperVendors: string[];
    warehouses: string[];
}

export type StepPatchFn = (
    step: CartonStepRow,
    patchMeta: CartonStepMeta,
    options?: { replaceMeta?: boolean; done?: boolean }
) => Promise<void>;

function ChoiceButton({
    active,
    tone = 'brand',
    onClick,
    children,
    disabled,
}: {
    active: boolean;
    tone?: 'ok' | 'warn' | 'bad' | 'brand';
    onClick: () => void;
    children: React.ReactNode;
    disabled?: boolean;
}) {
    const activeCls =
        tone === 'ok'
            ? 'bg-[#14804A] text-white border-[#14804A] shadow-xs'
            : tone === 'warn'
            ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
            : tone === 'bad'
            ? 'bg-[#8D2F18] text-white border-[#8D2F18] shadow-xs'
            : 'bg-[#036989] text-white border-[#036989] shadow-xs';

    return (
        <button
            type="button"
            disabled={disabled}
            onClick={onClick}
            className={`min-h-[38px] px-4 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer disabled:opacity-50 ${
                active
                    ? activeCls
                    : 'bg-white text-[#11253E] border-[#CBD5E1] hover:border-[#036989] hover:bg-[#F4F6F9]'
            }`}
        >
            {children}
        </button>
    );
}

function SectionFrame({
    sectionKey,
    step,
    saving,
    icon,
    subtitle,
    onReopen,
    children,
}: {
    sectionKey: CartonSectionKey;
    step: CartonStepRow;
    saving: boolean;
    icon: React.ReactNode;
    subtitle?: string;
    onReopen?: () => void;
    children: React.ReactNode;
}) {
    const metaDef = CARTON_SECTION_META[sectionKey];
    const status = getStepStatus(step);
    const isCompleted = status === 'COMPLETED';

    return (
        <section
            className={`rounded-2xl border transition-colors ${
                isCompleted
                    ? 'border-[#B2E2C7] bg-[#F6FCF8]'
                    : 'border-[#E2E8F0] bg-white'
            }`}
        >
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-[#EDF2F7]">
                <div className="flex items-center gap-2.5 min-w-0">
                    <span
                        className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-extrabold shrink-0 ${
                            isCompleted
                                ? 'bg-[#14804A] text-white'
                                : 'bg-[#036989] text-white'
                        }`}
                    >
                        {metaDef.code}
                    </span>
                    <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[#3B556E] shrink-0">{icon}</span>
                        <div>
                            <h4 className="text-xs sm:text-sm font-bold text-[#11253E] tracking-tight">
                                {metaDef.title}
                            </h4>
                            {subtitle && (
                                <p className="text-[11px] font-medium text-[#718A9E]">
                                    {subtitle}
                                </p>
                            )}
                        </div>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    {saving && (
                        <span className="text-[11px] font-semibold text-[#036989]">
                            Saving...
                        </span>
                    )}
                    <CartonStatusBadge status={status} compact />
                    {isCompleted && onReopen && (
                        <button
                            type="button"
                            disabled={saving}
                            onClick={onReopen}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1 text-[11px] font-bold text-[#3B556E] hover:text-[#11253E] hover:bg-[#F4F6F9] cursor-pointer"
                            title="Reopen / edit this section"
                        >
                            <RotateCcw className="w-3 h-3" />
                            <span>Edit</span>
                        </button>
                    )}
                </div>
            </div>

            <div className="p-4 space-y-3">{children}</div>
        </section>
    );
}

// ─── A. PAPER AVAILABILITY ───────────────────────────────────────────────────

function PaperAvailabilityBody({
    order,
    step,
    lookups,
    saving,
    onPatch,
}: {
    order: CartonOrderRecord;
    step: CartonStepRow;
    lookups: CartonLookups;
    saving: boolean;
    onPatch: StepPatchFn;
}) {
    const m = step.meta || {};
    const status = getStepStatus(step);
    const answer =
        m.answer === 'YES' || m.answer === 'NO' || m.answer === 'PARTIAL'
            ? m.answer
            : undefined;
    const atTargetWarehouse = m.atTargetWarehouse;

    const defaultPrinter = String(order.printer_name || '');

    const [fromWarehouse, setFromWarehouse] = useState<string>(
        m.transfer?.fromWarehouse || ''
    );
    const [toWarehouse, setToWarehouse] = useState<string>(
        m.transfer?.toWarehouse || defaultPrinter
    );
    const [transferQty, setTransferQty] = useState<string>(
        String(m.transfer?.quantity ?? order.paper_required ?? '')
    );

    const [printSize, setPrintSize] = useState<string>(
        String(
            m.orderForm?.printSize ?? order.print_size ?? order.paper_order_size ?? ''
        )
    );
    const [requiredQty, setRequiredQty] = useState<string>(
        String(
            m.orderForm?.requiredQuantity ??
                order.paper_required ??
                order.total_print_qty ??
                ''
        )
    );
    const [availableQty, setAvailableQty] = useState<string>(
        String(m.orderForm?.availableQuantity ?? '')
    );
    const [printQty, setPrintQty] = useState<string>(
        String(
            m.orderForm?.printQuantity ??
                order.paper_required ??
                order.total_print_qty ??
                ''
        )
    );
    const [vendorPaperRate, setVendorPaperRate] = useState<string>(
        String(m.orderForm?.vendorPaperRate ?? '')
    );
    const [vendorName, setVendorName] = useState<string>(
        String(m.orderForm?.vendorName ?? order.paperwala_name ?? '')
    );
    const [destWarehouse, setDestWarehouse] = useState<string>(
        String(m.orderForm?.destinationWarehouse ?? defaultPrinter)
    );

    const computedShortage = calculatePaperShortage(requiredQty, availableQty);
    const printerWarehouseOptions = Array.from(
        new Set([...lookups.warehouses, ...lookups.printers])
    ).sort();

    const handleSelectAvailability = async (choice: 'YES' | 'NO' | 'PARTIAL') => {
        await onPatch(
            step,
            {
                status: 'IN PROGRESS',
                answer: choice,
                atTargetWarehouse: undefined,
                transfer: m.transfer || null,
                orderForm: m.orderForm || null,
            },
            { done: false }
        );
    };

    const handleWarehouseChoice = async (choice: 'YES' | 'NO') => {
        if (choice === 'YES') {
            await onPatch(
                step,
                {
                    status: 'COMPLETED',
                    answer: 'YES',
                    atTargetWarehouse: 'YES',
                    completedAt: new Date().toISOString(),
                },
                { done: true }
            );
        } else {
            await onPatch(
                step,
                {
                    status: 'IN PROGRESS',
                    answer: 'YES',
                    atTargetWarehouse: 'NO',
                    transfer: {
                        fromWarehouse,
                        toWarehouse,
                        quantity: transferQty,
                        completed: false,
                    },
                },
                { done: false }
            );
        }
    };

    const handleCompleteTransfer = async () => {
        if (!fromWarehouse.trim() || !toWarehouse.trim() || !transferQty.trim()) {
            alert('Please fill From Warehouse, To Printer/Warehouse, and Quantity.');
            return;
        }
        await onPatch(
            step,
            {
                status: 'COMPLETED',
                answer: 'YES',
                atTargetWarehouse: 'NO',
                transfer: {
                    fromWarehouse: fromWarehouse.trim(),
                    toWarehouse: toWarehouse.trim(),
                    quantity: transferQty.trim(),
                    completed: true,
                    completedAt: new Date().toISOString(),
                },
            },
            { done: true }
        );
    };

    const handleSaveTransferDraft = async () => {
        await onPatch(
            step,
            {
                status: 'IN PROGRESS',
                answer: 'YES',
                atTargetWarehouse: 'NO',
                transfer: {
                    fromWarehouse: fromWarehouse.trim(),
                    toWarehouse: toWarehouse.trim(),
                    quantity: transferQty.trim(),
                    completed: false,
                },
            },
            { done: false }
        );
    };

    const handleOrderPaper = async (isPartial: boolean) => {
        const orderQty = isPartial ? String(computedShortage) : printQty.trim();
        if (!orderQty || Number(orderQty) <= 0) {
            alert(
                isPartial
                    ? 'Shortage quantity must be greater than 0 to place a paper order.'
                    : 'Please enter a valid Print / Order Quantity.'
            );
            return;
        }
        if (!destWarehouse.trim()) {
            alert('Please enter Destination Warehouse / Printer.');
            return;
        }

        await onPatch(
            step,
            {
                status: 'ORDERED',
                answer: isPartial ? 'PARTIAL' : 'NO',
                orderForm: {
                    productName: order.product_name,
                    printSize: printSize.trim(),
                    printQuantity: isPartial ? String(computedShortage) : printQty.trim(),
                    requiredQuantity: requiredQty.trim(),
                    availableQuantity: availableQty.trim(),
                    shortageQuantity: String(computedShortage),
                    vendorPaperRate: vendorPaperRate.trim(),
                    vendorName: vendorName.trim(),
                    destinationWarehouse: destWarehouse.trim(),
                    orderedAt: new Date().toISOString(),
                },
            },
            { done: false }
        );
    };

    const handleMarkPaperReceived = async () => {
        await onPatch(
            step,
            {
                status: 'RECEIVED',
                orderForm: {
                    ...(m.orderForm || {}),
                    receivedAt: new Date().toISOString(),
                },
            },
            { done: false }
        );
    };

    const handleCompletePaper = async () => {
        await onPatch(
            step,
            {
                status: 'COMPLETED',
                completedAt: new Date().toISOString(),
            },
            { done: true }
        );
    };

    return (
        <>
            <div className="rounded-xl bg-[#F4F6F9] border border-[#E2E8F0] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#11253E]">
                    Product Name:{' '}
                    <span className="text-[#036989]">{order.product_name}</span>
                </p>
                {order.paperwala_name && (
                    <span className="text-[11px] font-semibold text-[#3B556E]">
                        Paper Vendor: {order.paperwala_name}
                    </span>
                )}
            </div>

            {status === 'COMPLETED' ? (
                <div className="text-xs text-[#11253E] space-y-1">
                    {answer === 'YES' && atTargetWarehouse === 'YES' && (
                        <p className="font-semibold text-[#14804A] flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4" />
                            Paper available directly at printing warehouse/printer.
                        </p>
                    )}
                    {answer === 'YES' && atTargetWarehouse === 'NO' && (
                        <p className="font-semibold text-[#14804A]">
                            Hamal Transfer Completed: {m.transfer?.quantity} sheets from{' '}
                            <strong>{m.transfer?.fromWarehouse}</strong> to{' '}
                            <strong>{m.transfer?.toWarehouse}</strong>.
                        </p>
                    )}
                    {(answer === 'NO' || answer === 'PARTIAL') && (
                        <p className="font-semibold text-[#14804A]">
                            Paper Ordered ({m.orderForm?.printQuantity} sheets @ ₹
                            {m.orderForm?.vendorPaperRate || '—'}) &rarr;{' '}
                            {m.orderForm?.destinationWarehouse} — Received &amp; Completed.
                        </p>
                    )}
                </div>
            ) : (
                <>
                    <div className="space-y-2">
                        <p className="text-xs font-bold text-[#11253E]">
                            Question 1: Is paper available?
                        </p>
                        <div className="flex flex-wrap gap-2">
                            <ChoiceButton
                                active={answer === 'YES'}
                                tone="ok"
                                disabled={saving}
                                onClick={() => handleSelectAvailability('YES')}
                            >
                                YES
                            </ChoiceButton>
                            <ChoiceButton
                                active={answer === 'NO'}
                                tone="bad"
                                disabled={saving}
                                onClick={() => handleSelectAvailability('NO')}
                            >
                                NO
                            </ChoiceButton>
                            <ChoiceButton
                                active={answer === 'PARTIAL'}
                                tone="warn"
                                disabled={saving}
                                onClick={() => handleSelectAvailability('PARTIAL')}
                            >
                                PARTIAL
                            </ChoiceButton>
                        </div>
                    </div>

                    {/* YES Branch */}
                    {answer === 'YES' && (
                        <div className="rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-3.5 space-y-3">
                            <p className="text-xs font-bold text-[#11253E]">
                                Is the paper available at the warehouse/printer where you want the
                                job to be printed?
                            </p>
                            <div className="flex flex-wrap gap-2">
                                <ChoiceButton
                                    active={atTargetWarehouse === 'YES'}
                                    tone="ok"
                                    disabled={saving}
                                    onClick={() => handleWarehouseChoice('YES')}
                                >
                                    YES — Mark Paper Complete
                                </ChoiceButton>
                                <ChoiceButton
                                    active={atTargetWarehouse === 'NO'}
                                    tone="warn"
                                    disabled={saving}
                                    onClick={() => handleWarehouseChoice('NO')}
                                >
                                    NO — Send Hamal to Transfer Paper
                                </ChoiceButton>
                            </div>

                            {atTargetWarehouse === 'NO' && (
                                <div className="pt-2 border-t border-[#E2E8F0] space-y-3">
                                    <div className="flex items-center gap-2 text-xs font-bold text-[#8D2F18]">
                                        <Truck className="w-4 h-4" />
                                        <span>Task: SEND HAMAL TO TRANSFER PAPER</span>
                                    </div>
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                        <ComboInput
                                            label="From Warehouse"
                                            value={fromWarehouse}
                                            onChange={setFromWarehouse}
                                            options={printerWarehouseOptions}
                                            placeholder="Select or type source warehouse"
                                            required
                                        />
                                        <ComboInput
                                            label="To Printer / Warehouse"
                                            value={toWarehouse}
                                            onChange={setToWarehouse}
                                            options={printerWarehouseOptions}
                                            placeholder="Destination printer"
                                            required
                                        />
                                        <div className="space-y-1">
                                            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#3B556E]">
                                                Quantity to Transfer{' '}
                                                <span className="text-[#8D2F18]">*</span>
                                            </label>
                                            <input
                                                type="text"
                                                value={transferQty}
                                                onChange={(e) => setTransferQty(e.target.value)}
                                                placeholder="Sheets / Qty"
                                                className="w-full min-h-[40px] rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold tabular-nums text-[#11253E] focus:border-[#036989] focus:outline-none"
                                            />
                                        </div>
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                        <button
                                            type="button"
                                            disabled={saving}
                                            onClick={handleSaveTransferDraft}
                                            className="min-h-[38px] px-4 py-1.5 rounded-xl border border-[#CBD5E1] bg-white text-xs font-bold text-[#11253E] hover:bg-[#F4F6F9] cursor-pointer"
                                        >
                                            Save Transfer Info
                                        </button>
                                        <button
                                            type="button"
                                            disabled={saving}
                                            onClick={handleCompleteTransfer}
                                            className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#14804A] text-white text-xs font-bold hover:bg-[#0F693C] cursor-pointer"
                                        >
                                            <Check className="w-3.5 h-3.5" />
                                            Mark Transfer Completed
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* NO or PARTIAL Branch */}
                    {(answer === 'NO' || answer === 'PARTIAL') && (
                        <div className="rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-3.5 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-bold text-[#11253E] flex items-center gap-1.5">
                                    <ShoppingCart className="w-4 h-4 text-[#036989]" />
                                    {answer === 'PARTIAL'
                                        ? 'Shortage Paper Ordering Form'
                                        : 'Paper Ordering Form'}
                                </span>
                                <span className="text-[11px] font-semibold text-[#3B556E]">
                                    Product: {order.product_name}
                                </span>
                            </div>

                            {answer === 'PARTIAL' && (
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl bg-white border border-[#E2E8F0] p-3">
                                    <div className="space-y-1">
                                        <label className="block text-[11px] font-bold uppercase tracking-wider text-[#3B556E]">
                                            Required Paper Qty
                                        </label>
                                        <input
                                            type="number"
                                            value={requiredQty}
                                            onChange={(e) => setRequiredQty(e.target.value)}
                                            className="w-full min-h-[38px] rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-xs font-bold tabular-nums text-[#11253E]"
                                        />
                                    </div>
                                    <div className="space-y-1">
                                        <label className="block text-[11px] font-bold uppercase tracking-wider text-[#3B556E]">
                                            Available Paper Qty
                                        </label>
                                        <input
                                            type="number"
                                            value={availableQty}
                                            onChange={(e) => setAvailableQty(e.target.value)}
                                            placeholder="Enter available sheets"
                                            className="w-full min-h-[38px] rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-xs font-bold tabular-nums text-[#11253E]"
                                        />
                                    </div>
                                    <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 flex flex-col justify-center">
                                        <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800">
                                            Auto-Calculated Shortage
                                        </span>
                                        <span className="text-base font-extrabold tabular-nums text-[#8D2F18]">
                                            {computedShortage.toLocaleString('en-IN')} sheets
                                        </span>
                                    </div>
                                </div>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                <div className="space-y-1">
                                    <label className="block text-[11px] font-bold uppercase tracking-wider text-[#3B556E]">
                                        Product Name
                                    </label>
                                    <input
                                        type="text"
                                        readOnly
                                        value={order.product_name}
                                        className="w-full min-h-[40px] rounded-xl border border-[#E2E8F0] bg-slate-100 px-3 py-2 text-xs font-semibold text-[#3B556E]"
                                    />
                                </div>

                                <div className="space-y-1">
                                    <label className="block text-[11px] font-bold uppercase tracking-wider text-[#3B556E]">
                                        Print Size
                                    </label>
                                    <input
                                        type="text"
                                        value={printSize}
                                        onChange={(e) => setPrintSize(e.target.value)}
                                        placeholder="e.g. 14 x 20.75"
                                        className="w-full min-h-[40px] rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#11253E]"
                                    />
                                </div>

                                <div className="space-y-1">
                                    <label className="block text-[11px] font-bold uppercase tracking-wider text-[#3B556E]">
                                        {answer === 'PARTIAL'
                                            ? 'Order Quantity (Shortage)'
                                            : 'Print Quantity'}
                                    </label>
                                    <input
                                        type="number"
                                        readOnly={answer === 'PARTIAL'}
                                        value={
                                            answer === 'PARTIAL'
                                                ? String(computedShortage)
                                                : printQty
                                        }
                                        onChange={(e) => setPrintQty(e.target.value)}
                                        placeholder="Quantity"
                                        className={`w-full min-h-[40px] rounded-xl border border-[#E2E8F0] px-3 py-2 text-xs font-bold tabular-nums text-[#11253E] ${
                                            answer === 'PARTIAL' ? 'bg-slate-100' : 'bg-white'
                                        }`}
                                    />
                                </div>

                                <div className="space-y-1">
                                    <label className="block text-[11px] font-bold uppercase tracking-wider text-[#3B556E]">
                                        Vendor Paper Rate (₹)
                                    </label>
                                    <input
                                        type="text"
                                        value={vendorPaperRate}
                                        onChange={(e) => setVendorPaperRate(e.target.value)}
                                        placeholder="Rate per kg / sheet"
                                        className="w-full min-h-[40px] rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold tabular-nums text-[#11253E]"
                                    />
                                </div>

                                <ComboInput
                                    label="Destination Warehouse / Printer"
                                    value={destWarehouse}
                                    onChange={setDestWarehouse}
                                    options={printerWarehouseOptions}
                                    placeholder="Select destination"
                                    required
                                />

                                <ComboInput
                                    label="Paper Vendor (Optional)"
                                    value={vendorName}
                                    onChange={setVendorName}
                                    options={lookups.paperVendors}
                                    placeholder="Select vendor"
                                />
                            </div>

                            <div className="flex flex-wrap items-center gap-2 pt-1">
                                {status !== 'ORDERED' && status !== 'RECEIVED' && (
                                    <button
                                        type="button"
                                        disabled={saving}
                                        onClick={() => handleOrderPaper(answer === 'PARTIAL')}
                                        className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#036989] text-white text-xs font-bold hover:bg-[#024B62] cursor-pointer"
                                    >
                                        <ShoppingCart className="w-3.5 h-3.5" />
                                        {answer === 'PARTIAL'
                                            ? 'ORDER SHORTAGE PAPER'
                                            : 'ORDER PAPER'}
                                    </button>
                                )}

                                {status === 'ORDERED' && (
                                    <>
                                        <span className="text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg px-2.5 py-1">
                                            Ordered{' '}
                                            {m.orderForm?.orderedAt
                                                ? formatDisplayDate(m.orderForm.orderedAt)
                                                : ''}
                                        </span>
                                        <button
                                            type="button"
                                            disabled={saving}
                                            onClick={handleMarkPaperReceived}
                                            className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#036989] text-white text-xs font-bold hover:bg-[#024B62] cursor-pointer"
                                        >
                                            <PackageCheck className="w-3.5 h-3.5" />
                                            Mark Paper Received
                                        </button>
                                    </>
                                )}

                                {status === 'RECEIVED' && (
                                    <>
                                        <span className="text-xs font-semibold text-cyan-800 bg-cyan-50 border border-cyan-200 rounded-lg px-2.5 py-1">
                                            Received{' '}
                                            {m.orderForm?.receivedAt
                                                ? formatDisplayDate(m.orderForm.receivedAt)
                                                : ''}
                                        </span>
                                        <button
                                            type="button"
                                            disabled={saving}
                                            onClick={handleCompletePaper}
                                            className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#14804A] text-white text-xs font-bold hover:bg-[#0F693C] cursor-pointer"
                                        >
                                            <CheckCircle2 className="w-3.5 h-3.5" />
                                            Complete Paper Section
                                        </button>
                                    </>
                                )}
                            </div>
                        </div>
                    )}
                </>
            )}
        </>
    );
}

function PaperAvailabilitySection(props: {
    order: CartonOrderRecord;
    step: CartonStepRow;
    lookups: CartonLookups;
    saving: boolean;
    onPatch: StepPatchFn;
}) {
    const { order, step, saving, onPatch } = props;
    return (
        <SectionFrame
            sectionKey="carton_paper"
            step={step}
            saving={saving}
            icon={<Layers className="w-4 h-4" />}
            subtitle={`Required: ${
                order.paper_required ? `${order.paper_required} sheets` : 'Not specified'
            } • Print Size: ${order.print_size || order.paper_order_size || '—'}`}
            onReopen={() =>
                onPatch(step, { status: 'IN PROGRESS' }, { done: false })
            }
        >
            <PaperAvailabilityBody
                key={`${step.id}-${step.updated_at || 'init'}`}
                {...props}
            />
        </SectionFrame>
    );
}

// ─── B, F, G, H: PARAMETERIZED VENDOR BLOCK / PLATE / DIE WORKFLOW ──────────

interface VendorBlockConfig {
    sectionKey: CartonSectionKey;
    question: string;
    sendTaskTitle: string;
    receiveTaskTitle: string;
    detailsLabel: string;
    attachmentLabel: string;
    requiresApprovalAlways?: boolean;
    showApprovalToggle?: boolean;
    icon: React.ReactNode;
    subtitleFn?: (order: CartonOrderRecord) => string;
}

function VendorBlockChecklistBody({
    order,
    step,
    lookups,
    saving,
    onPatch,
    config,
}: {
    order: CartonOrderRecord;
    step: CartonStepRow;
    lookups: CartonLookups;
    saving: boolean;
    onPatch: StepPatchFn;
    config: VendorBlockConfig;
}) {
    const m = step.meta || {};
    const status = getStepStatus(step);
    const answer = m.answer === 'YES' || m.answer === 'NO' ? m.answer : undefined;
    const attachment: CartonAttachment | null = m.attachment || null;

    const [details, setDetails] = useState<string>(String(m.details ?? ''));
    const [vendorName, setVendorName] = useState<string>(String(m.vendorName ?? ''));
    const [requiresApproval, setRequiresApproval] = useState<boolean>(
        config.requiresApprovalAlways
            ? true
            : m.requiresApproval !== undefined
            ? Boolean(m.requiresApproval)
            : true
    );

    const handleYesComplete = async () => {
        await onPatch(
            step,
            {
                status: 'COMPLETED',
                answer: 'YES',
                completedAt: new Date().toISOString(),
            },
            { done: true }
        );
    };

    const handleSelectNo = async () => {
        await onPatch(
            step,
            {
                status: 'IN PROGRESS',
                answer: 'NO',
                details,
                vendorName,
                requiresApproval: config.requiresApprovalAlways ? true : requiresApproval,
                approved: false,
                received: false,
            },
            { done: false }
        );
    };

    const handleSend = async () => {
        const needsApproval = config.requiresApprovalAlways ? true : requiresApproval;
        const nextStatus: CartonTaskStatus = needsApproval
            ? 'WAITING FOR APPROVAL'
            : 'SENT TO VENDOR';

        await onPatch(
            step,
            {
                status: nextStatus,
                answer: 'NO',
                details: details.trim(),
                vendorName: vendorName.trim(),
                requiresApproval: needsApproval,
                sentAt: new Date().toISOString(),
                approved: !needsApproval,
                received: false,
            },
            { done: false }
        );
    };

    const handleApprove = async () => {
        await onPatch(
            step,
            {
                status: 'SENT TO VENDOR',
                approved: true,
                approvedAt: new Date().toISOString(),
            },
            { done: false }
        );
    };

    const handleReceive = async () => {
        await onPatch(
            step,
            {
                status: 'RECEIVED',
                received: true,
                receivedAt: new Date().toISOString(),
            },
            { done: false }
        );
    };

    const handleCloseCompleted = async () => {
        if (!m.received) return;
        await onPatch(
            step,
            {
                status: 'COMPLETED',
                completedAt: new Date().toISOString(),
            },
            { done: true }
        );
    };

    return (
        <>
            {status === 'COMPLETED' ? (
                <div className="space-y-1.5 text-xs text-[#11253E]">
                    <p className="font-semibold text-[#14804A] flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4" />
                        {answer === 'YES'
                            ? `${config.question} YES — Available & Verified.`
                            : `${config.receiveTaskTitle} Completed (${
                                  m.vendorName ? `Vendor: ${m.vendorName}` : 'Received'
                              }).`}
                    </p>
                    {attachment && (
                        <a
                            href={attachment.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-block text-[11px] font-bold text-[#036989] hover:underline"
                        >
                            Attachment: {attachment.fileName}
                        </a>
                    )}
                </div>
            ) : (
                <>
                    <div className="space-y-2">
                        <p className="text-xs font-bold text-[#11253E]">
                            {config.question}
                        </p>
                        <div className="flex flex-wrap gap-2">
                            <ChoiceButton
                                active={answer === 'YES'}
                                tone="ok"
                                disabled={saving}
                                onClick={handleYesComplete}
                            >
                                YES — Available (Complete)
                            </ChoiceButton>
                            <ChoiceButton
                                active={answer === 'NO'}
                                tone="bad"
                                disabled={saving}
                                onClick={handleSelectNo}
                            >
                                NO — Initiate Workflow
                            </ChoiceButton>
                        </div>
                    </div>

                    {answer === 'NO' && (
                        <div className="rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-3.5 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-bold text-[#11253E] flex items-center gap-1.5">
                                    <Send className="w-4 h-4 text-[#036989]" />
                                    {status === 'SENT TO VENDOR'
                                        ? config.receiveTaskTitle
                                        : config.sendTaskTitle}
                                </span>
                                {m.sentAt && (
                                    <span className="text-[11px] font-medium text-[#718A9E]">
                                        Sent: {formatDisplayDate(m.sentAt)}
                                    </span>
                                )}
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                <div className="space-y-1">
                                    <label className="block text-[11px] font-bold uppercase tracking-wider text-[#3B556E]">
                                        {config.detailsLabel}
                                    </label>
                                    <textarea
                                        rows={2}
                                        value={details}
                                        onChange={(e) => setDetails(e.target.value)}
                                        placeholder="Enter size, remarks, or technical details..."
                                        className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs text-[#11253E] focus:border-[#036989] focus:outline-none"
                                    />
                                </div>
                                <ComboInput
                                    label="Vendor / Plate Maker"
                                    value={vendorName}
                                    onChange={setVendorName}
                                    options={lookups.printers}
                                    placeholder="Select or type vendor"
                                />
                            </div>

                            <AttachmentUploader
                                orderId={order.id}
                                sectionKey={config.sectionKey}
                                label={config.attachmentLabel}
                                attachment={attachment}
                                fallbackPdfUrl={
                                    order.artwork_pdf || order.products?.artwork_pdf
                                }
                                onUploaded={async (att) => {
                                    await onPatch(step, { attachment: att }, { done: false });
                                }}
                                onClear={async () => {
                                    await onPatch(step, { attachment: null }, { done: false });
                                }}
                            />

                            {config.showApprovalToggle &&
                                status !== 'WAITING FOR APPROVAL' &&
                                status !== 'SENT TO VENDOR' &&
                                status !== 'RECEIVED' && (
                                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#3B556E] cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={requiresApproval}
                                            onChange={(e) =>
                                                setRequiresApproval(e.target.checked)
                                            }
                                            className="rounded border-[#CBD5E1] text-[#036989] focus:ring-[#036989]"
                                        />
                                        <span>Track approval step before receiving</span>
                                    </label>
                                )}

                            {/* Action Progression */}
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                                {(status === 'IN PROGRESS' || status === 'PENDING') && (
                                    <button
                                        type="button"
                                        disabled={saving}
                                        onClick={handleSend}
                                        className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#036989] text-white text-xs font-bold hover:bg-[#024B62] cursor-pointer"
                                    >
                                        <Send className="w-3.5 h-3.5" />
                                        {config.sendTaskTitle}
                                    </button>
                                )}

                                {status === 'WAITING FOR APPROVAL' && (
                                    <>
                                        <span className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1">
                                            Approval pending before{' '}
                                            {config.receiveTaskTitle}
                                        </span>
                                        <button
                                            type="button"
                                            disabled={saving}
                                            onClick={handleApprove}
                                            className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-amber-600 text-white text-xs font-bold hover:bg-amber-700 cursor-pointer"
                                        >
                                            <ShieldCheck className="w-3.5 h-3.5" />
                                            Approve &amp; Generate {config.receiveTaskTitle}
                                        </button>
                                    </>
                                )}

                                {status === 'SENT TO VENDOR' && (
                                    <div className="w-full rounded-lg bg-[#E4F3F7] border border-[#9AD0E0] px-3 py-2 text-xs font-bold text-[#024B62] flex flex-wrap items-center justify-between gap-2">
                                        <span>Active Task: {config.receiveTaskTitle}</span>
                                        <button
                                            type="button"
                                            disabled={saving}
                                            onClick={handleReceive}
                                            className="min-h-[34px] inline-flex items-center gap-1.5 px-3.5 py-1 rounded-lg bg-[#036989] text-white text-xs font-bold hover:bg-[#024B62] cursor-pointer"
                                        >
                                            <PackageCheck className="w-3.5 h-3.5" />
                                            Mark as Received
                                        </button>
                                    </div>
                                )}

                                {status === 'RECEIVED' && (
                                    <div className="w-full rounded-lg bg-cyan-50 border border-cyan-200 px-3 py-2 text-xs font-bold text-cyan-900 flex flex-wrap items-center justify-between gap-2">
                                        <span>
                                            Received{' '}
                                            {m.receivedAt
                                                ? `on ${formatDisplayDate(m.receivedAt)}`
                                                : ''}
                                            . Ready to close task.
                                        </span>
                                        <button
                                            type="button"
                                            disabled={saving}
                                            onClick={handleCloseCompleted}
                                            className="min-h-[34px] inline-flex items-center gap-1.5 px-3.5 py-1 rounded-lg bg-[#14804A] text-white text-xs font-bold hover:bg-[#0F693C] cursor-pointer"
                                        >
                                            <CheckCircle2 className="w-3.5 h-3.5" />
                                            Complete &amp; Close
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </>
            )}
        </>
    );
}

function VendorBlockChecklistSection(props: {
    order: CartonOrderRecord;
    step: CartonStepRow;
    lookups: CartonLookups;
    saving: boolean;
    onPatch: StepPatchFn;
    config: VendorBlockConfig;
}) {
    const { order, step, saving, onPatch, config } = props;
    return (
        <SectionFrame
            sectionKey={config.sectionKey}
            step={step}
            saving={saving}
            icon={config.icon}
            subtitle={config.subtitleFn ? config.subtitleFn(order) : undefined}
            onReopen={() =>
                onPatch(step, { status: 'IN PROGRESS' }, { done: false })
            }
        >
            <VendorBlockChecklistBody
                key={`${step.id}-${step.updated_at || 'init'}`}
                {...props}
            />
        </SectionFrame>
    );
}

// ─── C. SPECIAL INK AVAILABILITY (CONDITIONAL) ────────────────────────────────

function SpecialInkBody({
    capabilities,
    step,
    lookups,
    saving,
    onPatch,
}: {
    capabilities: CartonChecklistCapabilities;
    step: CartonStepRow;
    lookups: CartonLookups;
    saving: boolean;
    onPatch: StepPatchFn;
}) {
    const m = step.meta || {};
    const status = getStepStatus(step);
    const answer = m.answer === 'YES' || m.answer === 'NO' ? m.answer : undefined;

    const [vendorName, setVendorName] = useState<string>(m.vendorName || '');
    const [quantity, setQuantity] = useState<string>(m.quantity || '');
    const [notes, setNotes] = useState<string>(m.notes || '');

    return (
        <>
            <div className="rounded-xl bg-[#FDECE9]/40 border border-[#F5C2B8] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#8D2F18]">
                    Special Ink Spec: {capabilities.resolvedInk}
                </span>
            </div>

            {status === 'COMPLETED' ? (
                <p className="text-xs font-semibold text-[#14804A] flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    {answer === 'YES'
                        ? `Special ink (${capabilities.resolvedInk}) available in stock.`
                        : `Special ink ordered${
                              m.vendorName ? ` from ${m.vendorName}` : ''
                          } & received.`}
                </p>
            ) : (
                <>
                    <div className="space-y-2">
                        <p className="text-xs font-bold text-[#11253E]">
                            Is the required special ink available?
                        </p>
                        <div className="flex flex-wrap gap-2">
                            <ChoiceButton
                                active={answer === 'YES'}
                                tone="ok"
                                disabled={saving}
                                onClick={() =>
                                    onPatch(
                                        step,
                                        {
                                            status: 'COMPLETED',
                                            answer: 'YES',
                                            inkDetails: capabilities.resolvedInk,
                                            completedAt: new Date().toISOString(),
                                        },
                                        { done: true }
                                    )
                                }
                            >
                                YES — Mark Complete
                            </ChoiceButton>
                            <ChoiceButton
                                active={answer === 'NO'}
                                tone="bad"
                                disabled={saving}
                                onClick={() =>
                                    onPatch(
                                        step,
                                        {
                                            status: 'IN PROGRESS',
                                            answer: 'NO',
                                            inkDetails: capabilities.resolvedInk,
                                        },
                                        { done: false }
                                    )
                                }
                            >
                                NO — Order Special Ink
                            </ChoiceButton>
                        </div>
                    </div>

                    {answer === 'NO' && (
                        <div className="rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-3.5 space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <ComboInput
                                    label="Ink Supplier / Printer"
                                    value={vendorName}
                                    onChange={setVendorName}
                                    options={lookups.printers}
                                    placeholder="Select ink vendor"
                                />
                                <div className="space-y-1">
                                    <label className="block text-[11px] font-bold uppercase tracking-wider text-[#3B556E]">
                                        Quantity (Kg)
                                    </label>
                                    <input
                                        type="text"
                                        value={quantity}
                                        onChange={(e) => setQuantity(e.target.value)}
                                        placeholder="e.g. 2 kg"
                                        className="w-full min-h-[40px] rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#11253E]"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <label className="block text-[11px] font-bold uppercase tracking-wider text-[#3B556E]">
                                        Notes
                                    </label>
                                    <input
                                        type="text"
                                        value={notes}
                                        onChange={(e) => setNotes(e.target.value)}
                                        placeholder="Shade / Pantone note"
                                        className="w-full min-h-[40px] rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#11253E]"
                                    />
                                </div>
                            </div>

                            <div className="flex flex-wrap gap-2">
                                {status !== 'ORDERED' && status !== 'RECEIVED' && (
                                    <button
                                        type="button"
                                        disabled={saving}
                                        onClick={() =>
                                            onPatch(
                                                step,
                                                {
                                                    status: 'ORDERED',
                                                    answer: 'NO',
                                                    inkDetails: capabilities.resolvedInk,
                                                    vendorName: vendorName.trim(),
                                                    quantity: quantity.trim(),
                                                    notes: notes.trim(),
                                                    orderedAt: new Date().toISOString(),
                                                },
                                                { done: false }
                                            )
                                        }
                                        className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#036989] text-white text-xs font-bold hover:bg-[#024B62] cursor-pointer"
                                    >
                                        <ShoppingCart className="w-3.5 h-3.5" />
                                        Order Ink
                                    </button>
                                )}

                                {status === 'ORDERED' && (
                                    <button
                                        type="button"
                                        disabled={saving}
                                        onClick={() =>
                                            onPatch(
                                                step,
                                                {
                                                    status: 'RECEIVED',
                                                    receivedAt: new Date().toISOString(),
                                                },
                                                { done: false }
                                            )
                                        }
                                        className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#036989] text-white text-xs font-bold hover:bg-[#024B62] cursor-pointer"
                                    >
                                        <PackageCheck className="w-3.5 h-3.5" />
                                        Mark Ink Received
                                    </button>
                                )}

                                {status === 'RECEIVED' && (
                                    <button
                                        type="button"
                                        disabled={saving}
                                        onClick={() =>
                                            onPatch(
                                                step,
                                                {
                                                    status: 'COMPLETED',
                                                    completedAt: new Date().toISOString(),
                                                },
                                                { done: true }
                                            )
                                        }
                                        className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#14804A] text-white text-xs font-bold hover:bg-[#0F693C] cursor-pointer"
                                    >
                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                        Complete Special Ink
                                    </button>
                                )}
                            </div>
                        </div>
                    )}
                </>
            )}
        </>
    );
}

function SpecialInkSection(props: {
    capabilities: CartonChecklistCapabilities;
    step: CartonStepRow;
    lookups: CartonLookups;
    saving: boolean;
    onPatch: StepPatchFn;
}) {
    const { capabilities, step, saving, onPatch } = props;
    return (
        <SectionFrame
            sectionKey="carton_special_ink"
            step={step}
            saving={saving}
            icon={<Palette className="w-4 h-4" />}
            subtitle={`Required Special Ink: ${capabilities.resolvedInk}`}
            onReopen={() =>
                onPatch(step, { status: 'IN PROGRESS' }, { done: false })
            }
        >
            <SpecialInkBody
                key={`${step.id}-${step.updated_at || 'init'}`}
                {...props}
            />
        </SectionFrame>
    );
}

// ─── D. PRINTING SCHEDULE ────────────────────────────────────────────────────

function PrintingScheduleBody({
    order,
    step,
    lookups,
    saving,
    onPatch,
}: {
    order: CartonOrderRecord;
    step: CartonStepRow;
    lookups: CartonLookups;
    saving: boolean;
    onPatch: StepPatchFn;
}) {
    const m = step.meta || {};
    const status = getStepStatus(step);
    const answer = m.answer === 'YES' || m.answer === 'NO' ? m.answer : undefined;

    const [scheduledDate, setScheduledDate] = useState<string>(m.scheduledDate || '');
    const [scheduledPrinter, setScheduledPrinter] = useState<string>(
        m.scheduledPrinter || order.printer_name || ''
    );

    const printerOptions = Array.from(
        new Set([...lookups.printers, ...lookups.warehouses])
    ).sort();

    const handleSaveSchedule = async () => {
        if (!scheduledDate.trim()) {
            alert('Please pick a scheduled printing date.');
            return;
        }
        if (!scheduledPrinter.trim()) {
            alert('Please enter the scheduled printer/warehouse.');
            return;
        }
        await onPatch(
            step,
            {
                status: 'COMPLETED',
                answer: 'YES',
                scheduledDate: scheduledDate.trim(),
                scheduledPrinter: scheduledPrinter.trim(),
                savedAt: new Date().toISOString(),
            },
            { done: true }
        );
    };

    return (
        <>
            {status === 'COMPLETED' && m.scheduledDate ? (
                <div className="rounded-xl bg-[#E4F3F7] border border-[#9AD0E0] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#024B62]">
                        <Calendar className="w-4 h-4" />
                        <span>
                            Scheduled Printing Date:{' '}
                            {formatDisplayDate(m.scheduledDate)}
                        </span>
                    </div>
                    <span className="text-xs font-bold text-[#11253E]">
                        Printer / Warehouse: {m.scheduledPrinter}
                    </span>
                </div>
            ) : (
                <>
                    <div className="space-y-2">
                        <p className="text-xs font-bold text-[#11253E]">
                            Has printing been scheduled?
                        </p>
                        <div className="flex flex-wrap gap-2">
                            <ChoiceButton
                                active={answer === 'YES'}
                                tone="ok"
                                disabled={saving}
                                onClick={() =>
                                    onPatch(
                                        step,
                                        {
                                            status: 'IN PROGRESS',
                                            answer: 'YES',
                                            scheduledDate,
                                            scheduledPrinter,
                                        },
                                        { done: false }
                                    )
                                }
                            >
                                YES
                            </ChoiceButton>
                            <ChoiceButton
                                active={answer === 'NO'}
                                tone="warn"
                                disabled={saving}
                                onClick={() =>
                                    onPatch(
                                        step,
                                        {
                                            status: 'PENDING',
                                            answer: 'NO',
                                        },
                                        { done: false }
                                    )
                                }
                            >
                                NO — Keep Pending
                            </ChoiceButton>
                        </div>
                    </div>

                    {answer === 'YES' && (
                        <div className="rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-3.5 space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div className="space-y-1">
                                    <label className="block text-[11px] font-bold uppercase tracking-wider text-[#3B556E]">
                                        Scheduled Printing Date{' '}
                                        <span className="text-[#8D2F18]">*</span>
                                    </label>
                                    <input
                                        type="date"
                                        value={scheduledDate}
                                        onChange={(e) => setScheduledDate(e.target.value)}
                                        className="w-full min-h-[40px] rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-bold text-[#11253E]"
                                    />
                                </div>
                                <ComboInput
                                    label="Scheduled Printer / Warehouse"
                                    value={scheduledPrinter}
                                    onChange={setScheduledPrinter}
                                    options={printerOptions}
                                    placeholder="Select printer or warehouse"
                                    required
                                />
                            </div>
                            <button
                                type="button"
                                disabled={saving}
                                onClick={handleSaveSchedule}
                                className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#036989] text-white text-xs font-bold hover:bg-[#024B62] cursor-pointer"
                            >
                                <Calendar className="w-3.5 h-3.5" />
                                Save Printing Schedule
                            </button>
                        </div>
                    )}
                </>
            )}
        </>
    );
}

function PrintingScheduleSection(props: {
    order: CartonOrderRecord;
    step: CartonStepRow;
    lookups: CartonLookups;
    saving: boolean;
    onPatch: StepPatchFn;
}) {
    const { step, saving, onPatch } = props;
    const m = step.meta || {};
    return (
        <SectionFrame
            sectionKey="carton_printing"
            step={step}
            saving={saving}
            icon={<Printer className="w-4 h-4" />}
            subtitle={
                m.answer === 'YES' && m.scheduledDate
                    ? `Scheduled: ${formatDisplayDate(m.scheduledDate)} @ ${
                          m.scheduledPrinter || '—'
                      }`
                    : 'Not scheduled yet'
            }
            onReopen={() =>
                onPatch(step, { status: 'IN PROGRESS' }, { done: false })
            }
        >
            <PrintingScheduleBody
                key={`${step.id}-${step.updated_at || 'init'}`}
                {...props}
            />
        </SectionFrame>
    );
}

// ─── E. VARNISH BLANKET ──────────────────────────────────────────────────────

function VarnishBlanketBody({
    order,
    step,
    lookups,
    saving,
    onPatch,
}: {
    order: CartonOrderRecord;
    step: CartonStepRow;
    lookups: CartonLookups;
    saving: boolean;
    onPatch: StepPatchFn;
}) {
    const m = step.meta || {};
    const status = getStepStatus(step);
    const answer = m.answer === 'OLD' || m.answer === 'NEW' ? m.answer : undefined;
    const attachment: CartonAttachment | null = m.attachment || null;

    const [vendorName, setVendorName] = useState<string>(m.vendorName || '');
    const [notes, setNotes] = useState<string>(m.notes || '');

    const handleSendBlanket = async () => {
        await onPatch(
            step,
            {
                status: 'SENT TO VENDOR',
                answer: 'NEW',
                vendorName: vendorName.trim(),
                notes: notes.trim(),
                dispatchedAt: new Date().toISOString(),
                received: false,
            },
            { done: false }
        );
    };

    const handleReceiveBlanket = async () => {
        await onPatch(
            step,
            {
                status: 'RECEIVED',
                received: true,
                receivedAt: new Date().toISOString(),
            },
            { done: false }
        );
    };

    const handleCompleteBlanket = async () => {
        if (!m.received) return;
        await onPatch(
            step,
            {
                status: 'COMPLETED',
                completedAt: new Date().toISOString(),
            },
            { done: true }
        );
    };

    return (
        <>
            {status === 'COMPLETED' ? (
                <div className="space-y-1.5 text-xs">
                    <p className="font-semibold text-[#14804A] flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4" />
                        {answer === 'OLD'
                            ? 'Using existing OLD varnish blanket — Marked Complete.'
                            : `New varnish blanket sent to vendor${
                                  m.vendorName ? ` (${m.vendorName})` : ''
                              } & received.`}
                    </p>
                    {attachment && (
                        <a
                            href={attachment.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-block text-[11px] font-bold text-[#036989] hover:underline"
                        >
                            Blanket Image: {attachment.fileName}
                        </a>
                    )}
                </div>
            ) : (
                <>
                    <div className="space-y-2">
                        <p className="text-xs font-bold text-[#11253E]">
                            Is the varnish blanket OLD or NEW?
                        </p>
                        <div className="flex flex-wrap gap-2">
                            <ChoiceButton
                                active={answer === 'OLD'}
                                tone="ok"
                                disabled={saving}
                                onClick={() =>
                                    onPatch(
                                        step,
                                        {
                                            status: 'COMPLETED',
                                            answer: 'OLD',
                                            completedAt: new Date().toISOString(),
                                        },
                                        { done: true }
                                    )
                                }
                            >
                                OLD — Mark Complete
                            </ChoiceButton>
                            <ChoiceButton
                                active={answer === 'NEW'}
                                tone="bad"
                                disabled={saving}
                                onClick={() =>
                                    onPatch(
                                        step,
                                        {
                                            status: 'IN PROGRESS',
                                            answer: 'NEW',
                                            received: false,
                                        },
                                        { done: false }
                                    )
                                }
                            >
                                NEW — Send to Varnish Vendor
                            </ChoiceButton>
                        </div>
                    </div>

                    {answer === 'NEW' && (
                        <div className="rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-3.5 space-y-3">
                            <div className="flex items-center gap-2 text-xs font-bold text-[#8D2F18]">
                                <Send className="w-4 h-4" />
                                <span>Task: SEND TO VARNISH VENDOR</span>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                <ComboInput
                                    label="Varnish Vendor / Printer"
                                    value={vendorName}
                                    onChange={setVendorName}
                                    options={lookups.printers}
                                    placeholder="Select varnish vendor"
                                />
                                <div className="space-y-1">
                                    <label className="block text-[11px] font-bold uppercase tracking-wider text-[#3B556E]">
                                        Blanket Cut / Notes
                                    </label>
                                    <input
                                        type="text"
                                        value={notes}
                                        onChange={(e) => setNotes(e.target.value)}
                                        placeholder="Window cut dimensions / notes"
                                        className="w-full min-h-[40px] rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#11253E]"
                                    />
                                </div>
                            </div>

                            <AttachmentUploader
                                orderId={order.id}
                                sectionKey="carton_varnish"
                                label="Upload Blanket Image (Accessible to Vendor & Team)"
                                accept="image/*,application/pdf"
                                attachment={attachment}
                                requireImageHint
                                onUploaded={async (att) => {
                                    await onPatch(step, { attachment: att }, { done: false });
                                }}
                                onClear={async () => {
                                    await onPatch(step, { attachment: null }, { done: false });
                                }}
                            />

                            <div className="flex flex-wrap items-center gap-2 pt-1">
                                {(status === 'IN PROGRESS' || status === 'PENDING') && (
                                    <button
                                        type="button"
                                        disabled={saving}
                                        onClick={handleSendBlanket}
                                        className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#036989] text-white text-xs font-bold hover:bg-[#024B62] cursor-pointer"
                                    >
                                        <Send className="w-3.5 h-3.5" />
                                        Dispatch to Varnish Vendor
                                    </button>
                                )}

                                {status === 'SENT TO VENDOR' && (
                                    <div className="w-full rounded-lg bg-[#E4F3F7] border border-[#9AD0E0] px-3 py-2 text-xs font-bold text-[#024B62] flex flex-wrap items-center justify-between gap-2">
                                        <span>
                                            Dispatched{' '}
                                            {m.dispatchedAt
                                                ? formatDisplayDate(m.dispatchedAt)
                                                : ''}
                                            . Waiting for vendor processing &amp; receipt.
                                        </span>
                                        <button
                                            type="button"
                                            disabled={saving}
                                            onClick={handleReceiveBlanket}
                                            className="min-h-[34px] inline-flex items-center gap-1.5 px-3.5 py-1 rounded-lg bg-[#036989] text-white text-xs font-bold hover:bg-[#024B62] cursor-pointer"
                                        >
                                            <PackageCheck className="w-3.5 h-3.5" />
                                            Mark Blanket Received
                                        </button>
                                    </div>
                                )}

                                {status === 'RECEIVED' && (
                                    <div className="w-full rounded-lg bg-cyan-50 border border-cyan-200 px-3 py-2 text-xs font-bold text-cyan-900 flex flex-wrap items-center justify-between gap-2">
                                        <span>Blanket marked as received.</span>
                                        <button
                                            type="button"
                                            disabled={saving}
                                            onClick={handleCompleteBlanket}
                                            className="min-h-[34px] inline-flex items-center gap-1.5 px-3.5 py-1 rounded-lg bg-[#14804A] text-white text-xs font-bold hover:bg-[#0F693C] cursor-pointer"
                                        >
                                            <CheckCircle2 className="w-3.5 h-3.5" />
                                            Complete &amp; Close
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </>
            )}
        </>
    );
}

function VarnishBlanketSection(props: {
    order: CartonOrderRecord;
    step: CartonStepRow;
    lookups: CartonLookups;
    saving: boolean;
    onPatch: StepPatchFn;
}) {
    const { order, step, saving, onPatch } = props;
    return (
        <SectionFrame
            sectionKey="carton_varnish"
            step={step}
            saving={saving}
            icon={<Stamp className="w-4 h-4" />}
            subtitle={`Coating: ${order.coating || '—'}`}
            onReopen={() =>
                onPatch(step, { status: 'IN PROGRESS' }, { done: false })
            }
        >
            <VarnishBlanketBody
                key={`${step.id}-${step.updated_at || 'init'}`}
                {...props}
            />
        </SectionFrame>
    );
}

// ─── Section Renderer Switch ─────────────────────────────────────────────────

export function CartonChecklistSections({
    order,
    capabilities,
    steps,
    lookups,
    savingStepId,
    onPatchStep,
}: {
    order: CartonOrderRecord;
    capabilities: CartonChecklistCapabilities;
    steps: CartonStepRow[];
    lookups: CartonLookups;
    savingStepId: number | null;
    onPatchStep: StepPatchFn;
}) {
    const plateConfig: VendorBlockConfig = {
        sectionKey: 'carton_plate',
        question: 'Is the plate available?',
        sendTaskTitle: 'SEND FOR PLATE',
        receiveTaskTitle: 'RECEIVE PLATE',
        detailsLabel: 'Plate Details / Remarks',
        attachmentLabel: 'Attach Plate Artwork / File (If Applicable)',
        requiresApprovalAlways: true,
        icon: <AlertTriangle className="w-4 h-4" />,
        subtitleFn: (o) =>
            `Plate No: ${o.plate_no || o.products?.plate_no || 'Not assigned'}`,
    };

    const foilingConfig: VendorBlockConfig = {
        sectionKey: 'carton_foiling',
        question: 'Is the foiling block available?',
        sendTaskTitle: 'SEND FOR FOILING BLOCK',
        receiveTaskTitle: 'RECEIVE FOILING BLOCK',
        detailsLabel: 'Foiling Block Details / Foil Color',
        attachmentLabel: 'Attach Foiling Artwork / Details',
        showApprovalToggle: true,
        icon: <Sparkles className="w-4 h-4" />,
        subtitleFn: () => 'Selected in product specifications',
    };

    const embossingConfig: VendorBlockConfig = {
        sectionKey: 'carton_embossing',
        question: 'Is the embossing block available?',
        sendTaskTitle: 'SEND FOR EMBOSSING BLOCK',
        receiveTaskTitle: 'RECEIVE EMBOSSING BLOCK',
        detailsLabel: 'Embossing Block Details',
        attachmentLabel: 'Attach Embossing Artwork / Details',
        showApprovalToggle: true,
        icon: <Stamp className="w-4 h-4" />,
        subtitleFn: () => 'Selected in product specifications',
    };

    const punchConfig: VendorBlockConfig = {
        sectionKey: 'carton_punch',
        question: 'Is the punch/die available?',
        sendTaskTitle: 'SEND FOR PUNCH/DIE',
        receiveTaskTitle: 'RECEIVE PUNCH/DIE',
        detailsLabel: 'Punch / Die Specifications',
        attachmentLabel: 'Attach Punch / Die Artwork & Specs',
        showApprovalToggle: true,
        icon: <Wrench className="w-4 h-4" />,
        subtitleFn: () => 'Selected in product specifications',
    };

    return (
        <div className="space-y-3">
            {steps.map((step) => {
                const saving = savingStepId === step.id;
                switch (step.task_key) {
                    case 'carton_paper':
                        return (
                            <PaperAvailabilitySection
                                key={step.id}
                                order={order}
                                step={step}
                                lookups={lookups}
                                saving={saving}
                                onPatch={onPatchStep}
                            />
                        );
                    case 'carton_plate':
                        return (
                            <VendorBlockChecklistSection
                                key={step.id}
                                order={order}
                                step={step}
                                lookups={lookups}
                                saving={saving}
                                onPatch={onPatchStep}
                                config={plateConfig}
                            />
                        );
                    case 'carton_special_ink':
                        return (
                            <SpecialInkSection
                                key={step.id}
                                capabilities={capabilities}
                                step={step}
                                lookups={lookups}
                                saving={saving}
                                onPatch={onPatchStep}
                            />
                        );
                    case 'carton_printing':
                        return (
                            <PrintingScheduleSection
                                key={step.id}
                                order={order}
                                step={step}
                                lookups={lookups}
                                saving={saving}
                                onPatch={onPatchStep}
                            />
                        );
                    case 'carton_varnish':
                        return (
                            <VarnishBlanketSection
                                key={step.id}
                                order={order}
                                step={step}
                                lookups={lookups}
                                saving={saving}
                                onPatch={onPatchStep}
                            />
                        );
                    case 'carton_foiling':
                        return (
                            <VendorBlockChecklistSection
                                key={step.id}
                                order={order}
                                step={step}
                                lookups={lookups}
                                saving={saving}
                                onPatch={onPatchStep}
                                config={foilingConfig}
                            />
                        );
                    case 'carton_embossing':
                        return (
                            <VendorBlockChecklistSection
                                key={step.id}
                                order={order}
                                step={step}
                                lookups={lookups}
                                saving={saving}
                                onPatch={onPatchStep}
                                config={embossingConfig}
                            />
                        );
                    case 'carton_punch':
                        return (
                            <VendorBlockChecklistSection
                                key={step.id}
                                order={order}
                                step={step}
                                lookups={lookups}
                                saving={saving}
                                onPatch={onPatchStep}
                                config={punchConfig}
                            />
                        );
                    default:
                        return null;
                }
            })}
        </div>
    );
}
