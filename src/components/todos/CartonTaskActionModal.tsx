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
    calculatePaperShortage,
    formatDisplayDate,
    resolveProcessDisplayStatus,
} from '@/utils/cartonTodoWorkflow';
import {
    AttachmentUploader,
    CartonStatusBadge,
    ComboInput,
} from './CartonUiPrimitives';
import {
    CheckCircle2,
    ExternalLink,
    PackageCheck,
    RotateCcw,
    Send,
    ShieldCheck,
    ShoppingCart,
    Truck,
    X,
} from 'lucide-react';

export interface CartonLookups {
    printers: string[];
    paperVendors: string[];
    warehouses: string[];
}

export type StepPatchFn = (
    step: CartonStepRow,
    patchMeta: CartonStepMeta,
    options?: { done?: boolean }
) => Promise<boolean>;

interface ModalTarget {
    order: CartonOrderRecord;
    capabilities: CartonChecklistCapabilities;
    step: CartonStepRow;
}

function ModalShell({
    title,
    subtitle,
    statusLabel,
    onClose,
    children,
}: {
    title: string;
    subtitle: string;
    statusLabel: string;
    onClose: () => void;
    children: React.ReactNode;
}) {
    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#11253E]/55 backdrop-blur-xs"
            onClick={onClose}
        >
            <div
                className="bg-white w-full max-w-xl rounded-2xl border border-[#E2E8F0] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="px-5 py-3.5 bg-[#11253E] text-white flex items-center justify-between gap-3">
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-extrabold tracking-tight truncate">
                                {title}
                            </h3>
                            <CartonStatusBadge status={statusLabel} />
                        </div>
                        <p className="text-[11px] text-slate-300 mt-0.5 truncate">
                            {subtitle}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <div className="p-5 overflow-y-auto space-y-4 text-xs">
                    {children}
                </div>
            </div>
        </div>
    );
}

// ─── 1. Paper Task Editor ────────────────────────────────────────────────────

function PaperModalBody({
    order,
    step,
    lookups,
    saving,
    onPatch,
    onClose,
}: {
    order: CartonOrderRecord;
    step: CartonStepRow;
    lookups: CartonLookups;
    saving: boolean;
    onPatch: StepPatchFn;
    onClose: () => void;
}) {
    const m = step.meta || {};
    const status = resolveProcessDisplayStatus(step);
    const todayIso = new Date().toISOString().slice(0, 10);

    const initialMode: 'STOCK' | 'PARTIAL' | 'ORDER' =
        status === 'IN STOCK' || status === 'TRANSFER REQUIRED' || status === 'TRANSFERRED'
            ? 'STOCK'
            : status === 'PARTIALLY AVAILABLE'
            ? 'PARTIAL'
            : 'ORDER';

    const [mode, setMode] = useState<'STOCK' | 'PARTIAL' | 'ORDER'>(initialMode);

    const [currentWarehouse, setCurrentWarehouse] = useState<string>(
        m.transfer?.fromWarehouse || m.currentWarehouse || 'Stock'
    );
    const [targetPrinter, setTargetPrinter] = useState<string>(
        m.transfer?.toWarehouse || m.orderForm?.destinationWarehouse || order.printer_name || ''
    );
    const [reqQty, setReqQty] = useState<string>(
        String(m.orderForm?.requiredQuantity ?? order.paper_required ?? order.total_print_qty ?? '')
    );
    const [availQty, setAvailQty] = useState<string>(
        String(m.orderForm?.availableQuantity ?? '')
    );
    const [orderQty, setOrderQty] = useState<string>(
        String(m.orderForm?.printQuantity ?? order.paper_required ?? order.total_print_qty ?? '')
    );
    const [vendorName, setVendorName] = useState<string>(
        String(m.orderForm?.vendorName ?? order.paperwala_name ?? '')
    );
    const [vendorRate, setVendorRate] = useState<string>(
        String(m.orderForm?.vendorPaperRate ?? '')
    );
    const [orderDate, setOrderDate] = useState<string>(
        String(m.orderForm?.orderDate ?? m.orderForm?.orderedAt?.slice(0, 10) ?? todayIso)
    );

    const shortage = calculatePaperShortage(reqQty, availQty);
    const warehouseOptions = Array.from(
        new Set([...lookups.warehouses, ...lookups.printers])
    ).sort();
    const sameWarehouse =
        currentWarehouse.trim().toLowerCase() !== '' &&
        currentWarehouse.trim().toLowerCase() === targetPrinter.trim().toLowerCase();

    const saveAndClose = async (patchMeta: CartonStepMeta, done: boolean) => {
        const ok = await onPatch(step, patchMeta, { done });
        if (ok) onClose();
    };

    return (
        <div className="space-y-4">
            <div className="flex gap-1.5 rounded-xl bg-[#F4F6F9] p-1 border border-[#E2E8F0]">
                {[
                    { id: 'ORDER' as const, label: 'Not Available / Order' },
                    { id: 'STOCK' as const, label: 'In Stock / Transfer' },
                    { id: 'PARTIAL' as const, label: 'Partially Available' },
                ].map((tab) => (
                    <button
                        key={tab.id}
                        type="button"
                        onClick={() => setMode(tab.id)}
                        className={`flex-1 py-2 px-2 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                            mode === tab.id
                                ? 'bg-[#036989] text-white shadow-xs'
                                : 'text-[#3B556E] hover:text-[#11253E]'
                        }`}
                    >
                        {tab.label}
                    </button>
                ))}
            </div>

            {mode === 'STOCK' && (
                <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <ComboInput
                            label="Current Warehouse"
                            value={currentWarehouse}
                            onChange={setCurrentWarehouse}
                            options={warehouseOptions}
                            placeholder="Source warehouse"
                            required
                        />
                        <ComboInput
                            label="Printing Location"
                            value={targetPrinter}
                            onChange={setTargetPrinter}
                            options={warehouseOptions}
                            placeholder="Target printer"
                            required
                        />
                        <div className="space-y-1">
                            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#3B556E]">
                                Qty (Sheets)
                            </label>
                            <input
                                type="number"
                                value={reqQty}
                                onChange={(e) => setReqQty(e.target.value)}
                                className="w-full min-h-[38px] rounded-xl border border-[#CBD5E1] px-3 py-1.5 text-xs font-bold tabular-nums"
                            />
                        </div>
                    </div>

                    <div
                        className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                            sameWarehouse
                                ? 'bg-[#E3F5EB] border-[#9AD8B6] text-[#14804A]'
                                : 'bg-orange-50 border-orange-200 text-orange-900'
                        }`}
                    >
                        {sameWarehouse
                            ? 'Paper is already at the printing location. Ready to mark complete.'
                            : 'Warehouse differs from printing printer — Send Hamal transfer task is required.'}
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1">
                        {sameWarehouse ? (
                            <button
                                type="button"
                                disabled={saving}
                                onClick={() =>
                                    saveAndClose(
                                        {
                                            status: 'IN STOCK',
                                            answer: 'YES',
                                            atTargetWarehouse: 'YES',
                                            currentWarehouse: currentWarehouse.trim(),
                                            targetPrinter: targetPrinter.trim(),
                                            orderForm: {
                                                ...(m.orderForm || {}),
                                                requiredQuantity: reqQty.trim(),
                                                destinationWarehouse: targetPrinter.trim(),
                                            },
                                            completedAt: new Date().toISOString(),
                                        },
                                        true
                                    )
                                }
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#14804A] text-white font-bold hover:bg-[#0F693C] cursor-pointer"
                            >
                                <CheckCircle2 className="w-4 h-4" />
                                Mark In Stock (Move to Done)
                            </button>
                        ) : (
                            <>
                                <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() =>
                                        saveAndClose(
                                            {
                                                status: 'TRANSFER REQUIRED',
                                                answer: 'YES',
                                                atTargetWarehouse: 'NO',
                                                currentWarehouse: currentWarehouse.trim(),
                                                targetPrinter: targetPrinter.trim(),
                                                transfer: {
                                                    fromWarehouse: currentWarehouse.trim(),
                                                    toWarehouse: targetPrinter.trim(),
                                                    quantity: reqQty.trim(),
                                                    completed: false,
                                                },
                                            },
                                            false
                                        )
                                    }
                                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 text-white font-bold hover:bg-amber-700 cursor-pointer"
                                >
                                    <Truck className="w-4 h-4" />
                                    Save Transfer Required Task
                                </button>
                                <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() =>
                                        saveAndClose(
                                            {
                                                status: 'TRANSFERRED',
                                                answer: 'YES',
                                                atTargetWarehouse: 'NO',
                                                currentWarehouse: currentWarehouse.trim(),
                                                targetPrinter: targetPrinter.trim(),
                                                transfer: {
                                                    fromWarehouse: currentWarehouse.trim(),
                                                    toWarehouse: targetPrinter.trim(),
                                                    quantity: reqQty.trim(),
                                                    completed: true,
                                                    completedAt: new Date().toISOString(),
                                                },
                                                completedAt: new Date().toISOString(),
                                            },
                                            true
                                        )
                                    }
                                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#14804A] text-white font-bold hover:bg-[#0F693C] cursor-pointer"
                                >
                                    <CheckCircle2 className="w-4 h-4" />
                                    Mark Transferred (Move to Done)
                                </button>
                            </>
                        )}
                    </div>
                </div>
            )}

            {mode === 'PARTIAL' && (
                <div className="space-y-3">
                    <div className="grid grid-cols-3 gap-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] p-3">
                        <div className="space-y-1">
                            <label className="block text-[10px] font-bold uppercase text-[#3B556E]">
                                Required Qty
                            </label>
                            <input
                                type="number"
                                value={reqQty}
                                onChange={(e) => setReqQty(e.target.value)}
                                className="w-full min-h-[36px] rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1 font-bold tabular-nums"
                            />
                        </div>
                        <div className="space-y-1">
                            <label className="block text-[10px] font-bold uppercase text-[#3B556E]">
                                Available Qty
                            </label>
                            <input
                                type="number"
                                value={availQty}
                                onChange={(e) => setAvailQty(e.target.value)}
                                placeholder="0"
                                className="w-full min-h-[36px] rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1 font-bold tabular-nums"
                            />
                        </div>
                        <div className="rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 flex flex-col justify-center">
                            <span className="text-[10px] font-bold uppercase text-amber-800">
                                Shortage Qty
                            </span>
                            <span className="text-sm font-extrabold tabular-nums text-[#8D2F18]">
                                {shortage.toLocaleString('en-IN')} sheets
                            </span>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <ComboInput
                            label="Paper Vendor"
                            value={vendorName}
                            onChange={setVendorName}
                            options={lookups.paperVendors}
                            placeholder="Select vendor"
                        />
                        <div className="space-y-1">
                            <label className="block text-[11px] font-bold uppercase text-[#3B556E]">
                                Vendor Rate (₹)
                            </label>
                            <input
                                type="text"
                                value={vendorRate}
                                onChange={(e) => setVendorRate(e.target.value)}
                                placeholder="Rate"
                                className="w-full min-h-[38px] rounded-xl border border-[#CBD5E1] px-3 py-1.5 font-semibold tabular-nums"
                            />
                        </div>
                        <ComboInput
                            label="Destination Printer / Warehouse"
                            value={targetPrinter}
                            onChange={setTargetPrinter}
                            options={warehouseOptions}
                            placeholder="Destination"
                        />
                        <div className="space-y-1">
                            <label className="block text-[11px] font-bold uppercase text-[#3B556E]">
                                Order Date
                            </label>
                            <input
                                type="date"
                                value={orderDate}
                                onChange={(e) => setOrderDate(e.target.value)}
                                className="w-full min-h-[38px] rounded-xl border border-[#CBD5E1] px-3 py-1.5 font-semibold"
                            />
                        </div>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1">
                        <button
                            type="button"
                            disabled={saving}
                            onClick={() =>
                                saveAndClose(
                                    {
                                        status: 'PARTIALLY AVAILABLE',
                                        answer: 'PARTIAL',
                                        orderForm: {
                                            productName: order.product_name,
                                            printSize: String(order.print_size || order.paper_order_size || ''),
                                            requiredQuantity: reqQty.trim(),
                                            availableQuantity: availQty.trim(),
                                            shortageQuantity: String(shortage),
                                            printQuantity: String(shortage),
                                            vendorName: vendorName.trim(),
                                            vendorPaperRate: vendorRate.trim(),
                                            destinationWarehouse: targetPrinter.trim(),
                                        },
                                    },
                                    false
                                )
                            }
                            className="px-4 py-2 rounded-xl border border-[#CBD5E1] bg-white font-bold text-[#11253E] hover:bg-[#F4F6F9] cursor-pointer"
                        >
                            Save Partial Qty
                        </button>
                        <button
                            type="button"
                            disabled={saving || shortage <= 0}
                            onClick={() =>
                                saveAndClose(
                                    {
                                        status: 'ORDERED',
                                        answer: 'PARTIAL',
                                        orderForm: {
                                            productName: order.product_name,
                                            printSize: String(order.print_size || order.paper_order_size || ''),
                                            requiredQuantity: reqQty.trim(),
                                            availableQuantity: availQty.trim(),
                                            shortageQuantity: String(shortage),
                                            printQuantity: String(shortage),
                                            vendorName: vendorName.trim(),
                                            vendorPaperRate: vendorRate.trim(),
                                            destinationWarehouse: targetPrinter.trim(),
                                            orderDate,
                                            orderedAt: new Date().toISOString(),
                                        },
                                    },
                                    false
                                )
                            }
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#036989] text-white font-bold hover:bg-[#024B62] disabled:opacity-50 cursor-pointer"
                        >
                            <ShoppingCart className="w-4 h-4" />
                            Order Shortage ({shortage} sheets)
                        </button>
                    </div>
                </div>
            )}

            {mode === 'ORDER' && (
                <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <ComboInput
                            label="Vendor Name"
                            value={vendorName}
                            onChange={setVendorName}
                            options={lookups.paperVendors}
                            placeholder="Select or type vendor"
                            required
                        />
                        <div className="space-y-1">
                            <label className="block text-[11px] font-bold uppercase text-[#3B556E]">
                                Vendor Rate (₹)
                            </label>
                            <input
                                type="text"
                                value={vendorRate}
                                onChange={(e) => setVendorRate(e.target.value)}
                                placeholder="Rate"
                                className="w-full min-h-[38px] rounded-xl border border-[#CBD5E1] px-3 py-1.5 font-semibold tabular-nums"
                            />
                        </div>
                        <div className="space-y-1">
                            <label className="block text-[11px] font-bold uppercase text-[#3B556E]">
                                Order Quantity (Sheets) <span className="text-[#8D2F18]">*</span>
                            </label>
                            <input
                                type="number"
                                value={orderQty}
                                onChange={(e) => setOrderQty(e.target.value)}
                                className="w-full min-h-[38px] rounded-xl border border-[#CBD5E1] px-3 py-1.5 font-bold tabular-nums"
                            />
                        </div>
                        <ComboInput
                            label="Destination Warehouse / Printer"
                            value={targetPrinter}
                            onChange={setTargetPrinter}
                            options={warehouseOptions}
                            placeholder="Destination"
                            required
                        />
                        <div className="space-y-1">
                            <label className="block text-[11px] font-bold uppercase text-[#3B556E]">
                                Order Date
                            </label>
                            <input
                                type="date"
                                value={orderDate}
                                onChange={(e) => setOrderDate(e.target.value)}
                                className="w-full min-h-[38px] rounded-xl border border-[#CBD5E1] px-3 py-1.5 font-semibold"
                            />
                        </div>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1">
                        <button
                            type="button"
                            disabled={saving}
                            onClick={() => {
                                if (!orderQty.trim() || !targetPrinter.trim()) {
                                    alert('Enter Quantity and Destination Warehouse / Printer.');
                                    return;
                                }
                                saveAndClose(
                                    {
                                        status: 'ORDERED',
                                        answer: 'NO',
                                        orderForm: {
                                            productName: order.product_name,
                                            printSize: String(order.print_size || order.paper_order_size || ''),
                                            requiredQuantity: reqQty.trim() || orderQty.trim(),
                                            printQuantity: orderQty.trim(),
                                            vendorName: vendorName.trim(),
                                            vendorPaperRate: vendorRate.trim(),
                                            destinationWarehouse: targetPrinter.trim(),
                                            orderDate,
                                            orderedAt: new Date().toISOString(),
                                        },
                                    },
                                    false
                                );
                            }}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#036989] text-white font-bold hover:bg-[#024B62] cursor-pointer"
                        >
                            <ShoppingCart className="w-4 h-4" />
                            Save as ORDERED
                        </button>

                        {status === 'ORDERED' && (
                            <button
                                type="button"
                                disabled={saving}
                                onClick={() =>
                                    saveAndClose(
                                        {
                                            status: 'RECEIVED',
                                            orderForm: {
                                                ...(m.orderForm || {}),
                                                receivedAt: new Date().toISOString(),
                                            },
                                            receivedAt: new Date().toISOString(),
                                            completedAt: new Date().toISOString(),
                                        },
                                        true
                                    )
                                }
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#14804A] text-white font-bold hover:bg-[#0F693C] cursor-pointer"
                            >
                                <PackageCheck className="w-4 h-4" />
                                Mark Paper Received (Done)
                            </button>
                        )}
                    </div>
                </div>
            )}

            {step.done && (
                <div className="pt-2 border-t border-[#E2E8F0] flex justify-end">
                    <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                            saveAndClose({ status: 'TO BE ORDERED', completedAt: undefined }, false)
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#CBD5E1] text-[#3B556E] font-bold hover:text-[#11253E] cursor-pointer"
                    >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reopen to Pending
                    </button>
                </div>
            )}
        </div>
    );
}

// ─── 2. Plate / Foiling / Embossing / Punch-Die Modal ────────────────────────

function ApprovalWorkflowModalBody({
    order,
    step,
    lookups,
    saving,
    onPatch,
    onClose,
}: {
    order: CartonOrderRecord;
    step: CartonStepRow;
    lookups: CartonLookups;
    saving: boolean;
    onPatch: StepPatchFn;
    onClose: () => void;
}) {
    const noun =
        step.task_key === 'carton_plate'
            ? 'PLATE'
            : step.task_key === 'carton_punch'
            ? 'DIE'
            : 'BLOCK';
    const m = step.meta || {};
    const status = resolveProcessDisplayStatus(step);
    const [vendorName, setVendorName] = useState<string>(m.vendorName || '');
    const [details, setDetails] = useState<string>(m.details || '');

    const approvalFile = m.approvalFile || m.attachment || null;

    const saveAndClose = async (patchMeta: CartonStepMeta, done: boolean) => {
        const ok = await onPatch(step, patchMeta, { done });
        if (ok) onClose();
    };

    return (
        <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <ComboInput
                    label="Vendor / Maker"
                    value={vendorName}
                    onChange={setVendorName}
                    options={lookups.printers}
                    placeholder={`Select ${noun.toLowerCase()} vendor`}
                />
                <div className="space-y-1">
                    <label className="block text-[11px] font-bold uppercase text-[#3B556E]">
                        Details / Remarks
                    </label>
                    <input
                        type="text"
                        value={details}
                        onChange={(e) => setDetails(e.target.value)}
                        placeholder={`Enter ${noun.toLowerCase()} details or size`}
                        className="w-full min-h-[38px] rounded-xl border border-[#CBD5E1] px-3 py-1.5 font-medium"
                    />
                </div>
            </div>

            <AttachmentUploader
                orderId={order.id}
                sectionKey={step.task_key as CartonSectionKey}
                label="Upload / Update Approval File or Artwork"
                attachment={approvalFile}
                fallbackPdfUrl={order.artwork_pdf || order.products?.artwork_pdf}
                onUploaded={async (att: CartonAttachment) => {
                    const nextSt =
                        status === `SENT FOR ${noun}` || status === `${noun} NOT AVAILABLE`
                            ? 'RECD APPROVAL FILE'
                            : status;
                    await onPatch(
                        step,
                        {
                            attachment: att,
                            approvalFile: att,
                            status: nextSt,
                            approvalFileRecdAt: new Date().toISOString(),
                        },
                        { done: false }
                    );
                }}
                onClear={async () => {
                    await onPatch(step, { attachment: null, approvalFile: null }, { done: false });
                }}
            />

            {approvalFile && (
                <div className="rounded-xl bg-[#E4F3F7] border border-[#9AD0E0] px-3 py-2 flex items-center justify-between gap-2">
                    <span className="font-bold text-[#024B62] truncate">
                        File: {approvalFile.fileName}
                    </span>
                    <a
                        href={approvalFile.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-extrabold text-[#036989] hover:underline shrink-0"
                    >
                        <span>View / Download</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                </div>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
                {!step.done && (
                    <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                            saveAndClose(
                                {
                                    status: 'AVAILABLE',
                                    answer: 'YES',
                                    completedAt: new Date().toISOString(),
                                },
                                true
                            )
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#9AD8B6] bg-[#E3F5EB] text-[#14804A] font-bold hover:bg-[#d2efe0] cursor-pointer"
                    >
                        <CheckCircle2 className="w-4 h-4" />
                        Mark Available (Done)
                    </button>
                )}

                {(status === `${noun} NOT AVAILABLE` || status === `SEND FOR ${noun}`) && (
                    <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                            saveAndClose(
                                {
                                    status: `SENT FOR ${noun}`,
                                    answer: 'NO',
                                    vendorName: vendorName.trim(),
                                    details: details.trim(),
                                    sentAt: new Date().toISOString(),
                                },
                                false
                            )
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#036989] text-white font-bold hover:bg-[#024B62] cursor-pointer"
                    >
                        <Send className="w-4 h-4" />
                        Send for {noun}
                    </button>
                )}

                {status === `SENT FOR ${noun}` && (
                    <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                            saveAndClose(
                                {
                                    status: 'RECD APPROVAL FILE',
                                    vendorName: vendorName.trim(),
                                    details: details.trim(),
                                    approvalFileRecdAt: new Date().toISOString(),
                                },
                                false
                            )
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 text-white font-bold hover:bg-amber-700 cursor-pointer"
                    >
                        Mark Recd Approval File
                    </button>
                )}

                {status === 'RECD APPROVAL FILE' && (
                    <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                            saveAndClose(
                                {
                                    status: 'APPROVAL GIVEN',
                                    approved: true,
                                    approvedAt: new Date().toISOString(),
                                },
                                false
                            )
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#036989] text-white font-bold hover:bg-[#024B62] cursor-pointer"
                    >
                        <ShieldCheck className="w-4 h-4" />
                        Give Approval
                    </button>
                )}

                {(status === 'APPROVAL GIVEN' || status === `RECEIVE ${noun}`) && (
                    <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                            saveAndClose(
                                {
                                    status: `${noun} RECEIVED`,
                                    received: true,
                                    receivedAt: new Date().toISOString(),
                                    completedAt: new Date().toISOString(),
                                },
                                true
                            )
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#14804A] text-white font-bold hover:bg-[#0F693C] cursor-pointer"
                    >
                        <PackageCheck className="w-4 h-4" />
                        Receive {noun} (Move to Done)
                    </button>
                )}
            </div>

            {step.done && (
                <div className="pt-2 border-t border-[#E2E8F0] flex justify-end">
                    <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                            saveAndClose({ status: `${noun} NOT AVAILABLE`, received: false, approved: false }, false)
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#CBD5E1] text-[#3B556E] font-bold hover:text-[#11253E] cursor-pointer"
                    >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reopen to Pending
                    </button>
                </div>
            )}
        </div>
    );
}

// ─── 3. Special Ink Modal ────────────────────────────────────────────────────

function SpecialInkModalBody({
    capabilities,
    step,
    lookups,
    saving,
    onPatch,
    onClose,
}: {
    capabilities: CartonChecklistCapabilities;
    step: CartonStepRow;
    lookups: CartonLookups;
    saving: boolean;
    onPatch: StepPatchFn;
    onClose: () => void;
}) {
    const m = step.meta || {};
    const status = resolveProcessDisplayStatus(step);
    const [availQty, setAvailQty] = useState<string>(m.availableQty || '');
    const [orderQty, setOrderQty] = useState<string>(m.quantity || '');
    const [vendorName, setVendorName] = useState<string>(m.vendorName || '');
    const [notes, setNotes] = useState<string>(m.notes || '');

    const saveAndClose = async (patchMeta: CartonStepMeta, done: boolean) => {
        const ok = await onPatch(step, patchMeta, { done });
        if (ok) onClose();
    };

    return (
        <div className="space-y-4">
            <div className="rounded-xl bg-[#FCEAE6] border border-[#F5C2B8] px-3 py-2 text-xs font-bold text-[#8D2F18]">
                Required Special Ink: {capabilities.resolvedInk}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                    <label className="block text-[11px] font-bold uppercase text-[#3B556E]">
                        Available Qty
                    </label>
                    <input
                        type="text"
                        value={availQty}
                        onChange={(e) => setAvailQty(e.target.value)}
                        placeholder="e.g. 0.5 kg / None"
                        className="w-full min-h-[38px] rounded-xl border border-[#CBD5E1] px-3 py-1.5 font-semibold"
                    />
                </div>
                <div className="space-y-1">
                    <label className="block text-[11px] font-bold uppercase text-[#3B556E]">
                        Order Qty
                    </label>
                    <input
                        type="text"
                        value={orderQty}
                        onChange={(e) => setOrderQty(e.target.value)}
                        placeholder="e.g. 2 kg"
                        className="w-full min-h-[38px] rounded-xl border border-[#CBD5E1] px-3 py-1.5 font-semibold"
                    />
                </div>
                <ComboInput
                    label="Ink Vendor / Printer"
                    value={vendorName}
                    onChange={setVendorName}
                    options={lookups.printers}
                    placeholder="Select vendor"
                />
                <div className="space-y-1">
                    <label className="block text-[11px] font-bold uppercase text-[#3B556E]">
                        Notes
                    </label>
                    <input
                        type="text"
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Shade / Pantone note"
                        className="w-full min-h-[38px] rounded-xl border border-[#CBD5E1] px-3 py-1.5 font-medium"
                    />
                </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
                {!step.done && (
                    <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                            saveAndClose(
                                {
                                    status: 'IN STOCK',
                                    answer: 'YES',
                                    inkDetails: capabilities.resolvedInk,
                                    availableQty: availQty.trim(),
                                    vendorName: vendorName.trim(),
                                    notes: notes.trim(),
                                    completedAt: new Date().toISOString(),
                                },
                                true
                            )
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#9AD8B6] bg-[#E3F5EB] text-[#14804A] font-bold hover:bg-[#d2efe0] cursor-pointer"
                    >
                        <CheckCircle2 className="w-4 h-4" />
                        In Stock (Done)
                    </button>
                )}

                {status !== 'ORDERED' && !step.done && (
                    <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                            saveAndClose(
                                {
                                    status: 'ORDERED',
                                    answer: 'NO',
                                    inkDetails: capabilities.resolvedInk,
                                    availableQty: availQty.trim(),
                                    quantity: orderQty.trim(),
                                    vendorName: vendorName.trim(),
                                    notes: notes.trim(),
                                    orderedAt: new Date().toISOString(),
                                },
                                false
                            )
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#036989] text-white font-bold hover:bg-[#024B62] cursor-pointer"
                    >
                        <ShoppingCart className="w-4 h-4" />
                        Order Special Ink
                    </button>
                )}

                {status === 'ORDERED' && (
                    <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                            saveAndClose(
                                {
                                    status: 'RECEIVED',
                                    receivedAt: new Date().toISOString(),
                                    completedAt: new Date().toISOString(),
                                },
                                true
                            )
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#14804A] text-white font-bold hover:bg-[#0F693C] cursor-pointer"
                    >
                        <PackageCheck className="w-4 h-4" />
                        Mark Ink Received (Done)
                    </button>
                )}

                {step.done && (
                    <button
                        type="button"
                        disabled={saving}
                        onClick={() => saveAndClose({ status: 'TO BE ORDERED' }, false)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#CBD5E1] text-[#3B556E] font-bold cursor-pointer"
                    >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reopen to Pending
                    </button>
                )}
            </div>
        </div>
    );
}

// ─── 4. Printing Schedule Modal ──────────────────────────────────────────────

function PrintingScheduleModalBody({
    order,
    step,
    lookups,
    saving,
    onPatch,
    onClose,
}: {
    order: CartonOrderRecord;
    step: CartonStepRow;
    lookups: CartonLookups;
    saving: boolean;
    onPatch: StepPatchFn;
    onClose: () => void;
}) {
    const m = step.meta || {};
    const [scheduledDate, setScheduledDate] = useState<string>(m.scheduledDate || '');
    const [scheduledPrinter, setScheduledPrinter] = useState<string>(
        m.scheduledPrinter || order.printer_name || ''
    );

    const printerOpts = Array.from(
        new Set([...lookups.printers, ...lookups.warehouses])
    ).sort();

    const saveAndClose = async (patchMeta: CartonStepMeta, done: boolean) => {
        const ok = await onPatch(step, patchMeta, { done });
        if (ok) onClose();
    };

    return (
        <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <ComboInput
                    label="Printer"
                    value={scheduledPrinter}
                    onChange={setScheduledPrinter}
                    options={printerOpts}
                    placeholder="Select printer"
                    required
                />
                <div className="space-y-1">
                    <label className="block text-[11px] font-bold uppercase text-[#3B556E]">
                        Scheduled Printing Date <span className="text-[#8D2F18]">*</span>
                    </label>
                    <input
                        type="date"
                        value={scheduledDate}
                        onChange={(e) => setScheduledDate(e.target.value)}
                        className="w-full min-h-[38px] rounded-xl border border-[#CBD5E1] px-3 py-1.5 font-bold"
                    />
                </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
                <button
                    type="button"
                    disabled={saving}
                    onClick={() => {
                        if (!scheduledDate || !scheduledPrinter.trim()) {
                            alert('Please select both Printer and Scheduled Date.');
                            return;
                        }
                        saveAndClose(
                            {
                                status: 'SCHEDULED',
                                answer: 'YES',
                                scheduledDate,
                                scheduledPrinter: scheduledPrinter.trim(),
                                savedAt: new Date().toISOString(),
                                completedAt: new Date().toISOString(),
                            },
                            true
                        );
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#14804A] text-white font-bold hover:bg-[#0F693C] cursor-pointer"
                >
                    <CheckCircle2 className="w-4 h-4" />
                    Mark Scheduled (Move to Done)
                </button>

                {step.done && (
                    <button
                        type="button"
                        disabled={saving}
                        onClick={() => saveAndClose({ status: 'PENDING', answer: 'NO' }, false)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#CBD5E1] text-[#3B556E] font-bold cursor-pointer"
                    >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Unschedule
                    </button>
                )}
            </div>
        </div>
    );
}

// ─── 5. Varnish Blanket Modal ────────────────────────────────────────────────

function VarnishModalBody({
    order,
    step,
    lookups,
    saving,
    onPatch,
    onClose,
}: {
    order: CartonOrderRecord;
    step: CartonStepRow;
    lookups: CartonLookups;
    saving: boolean;
    onPatch: StepPatchFn;
    onClose: () => void;
}) {
    const m = step.meta || {};
    const status = resolveProcessDisplayStatus(step);
    const [vendorName, setVendorName] = useState<string>(m.vendorName || '');
    const [notes, setNotes] = useState<string>(m.notes || '');

    const saveAndClose = async (patchMeta: CartonStepMeta, done: boolean) => {
        const ok = await onPatch(step, patchMeta, { done });
        if (ok) onClose();
    };

    return (
        <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <ComboInput
                    label="Varnish Vendor"
                    value={vendorName}
                    onChange={setVendorName}
                    options={lookups.printers}
                    placeholder="Select varnish vendor"
                />
                <div className="space-y-1">
                    <label className="block text-[11px] font-bold uppercase text-[#3B556E]">
                        Blanket Notes
                    </label>
                    <input
                        type="text"
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Window size / coating specs"
                        className="w-full min-h-[38px] rounded-xl border border-[#CBD5E1] px-3 py-1.5 font-medium"
                    />
                </div>
            </div>

            <AttachmentUploader
                orderId={order.id}
                sectionKey="carton_varnish"
                label="Attach Blanket Image (Accessible to Vendor & Team)"
                accept="image/*,application/pdf"
                attachment={m.attachment}
                requireImageHint
                onUploaded={async (att) => {
                    await onPatch(step, { attachment: att, answer: 'NEW' }, { done: false });
                }}
                onClear={async () => {
                    await onPatch(step, { attachment: null }, { done: false });
                }}
            />

            <div className="flex flex-wrap gap-2 pt-1">
                {!step.done && status !== 'SENT TO VENDOR' && (
                    <>
                        <button
                            type="button"
                            disabled={saving}
                            onClick={() =>
                                saveAndClose(
                                    {
                                        status: 'OLD',
                                        answer: 'OLD',
                                        completedAt: new Date().toISOString(),
                                    },
                                    true
                                )
                            }
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#9AD8B6] bg-[#E3F5EB] text-[#14804A] font-bold hover:bg-[#d2efe0] cursor-pointer"
                        >
                            <CheckCircle2 className="w-4 h-4" />
                            OLD Blanket (Mark Complete)
                        </button>

                        <button
                            type="button"
                            disabled={saving}
                            onClick={() =>
                                saveAndClose(
                                    {
                                        status: 'SENT TO VENDOR',
                                        answer: 'NEW',
                                        vendorName: vendorName.trim(),
                                        notes: notes.trim(),
                                        dispatchedAt: new Date().toISOString(),
                                        received: false,
                                    },
                                    false
                                )
                            }
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#036989] text-white font-bold hover:bg-[#024B62] cursor-pointer"
                        >
                            <Send className="w-4 h-4" />
                            NEW — Send to Varnish Vendor
                        </button>
                    </>
                )}

                {status === 'SENT TO VENDOR' && (
                    <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                            saveAndClose(
                                {
                                    status: 'RECEIVED',
                                    received: true,
                                    receivedAt: new Date().toISOString(),
                                    completedAt: new Date().toISOString(),
                                },
                                true
                            )
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#14804A] text-white font-bold hover:bg-[#0F693C] cursor-pointer"
                    >
                        <PackageCheck className="w-4 h-4" />
                        Mark Blanket Received (Move to Done)
                    </button>
                )}

                {step.done && (
                    <button
                        type="button"
                        disabled={saving}
                        onClick={() => saveAndClose({ status: 'PENDING', received: false }, false)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#CBD5E1] text-[#3B556E] font-bold cursor-pointer"
                    >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reopen to Pending
                    </button>
                )}
            </div>

            {m.dispatchedAt && (
                <p className="text-[11px] text-[#718A9E]">
                    Dispatched: {formatDisplayDate(m.dispatchedAt)}
                </p>
            )}
        </div>
    );
}

// ─── Exported Modal Dispatcher ───────────────────────────────────────────────

export function CartonTaskActionModal({
    target,
    lookups,
    saving,
    onPatch,
    onClose,
}: {
    target: ModalTarget | null;
    lookups: CartonLookups;
    saving: boolean;
    onPatch: StepPatchFn;
    onClose: () => void;
}) {
    if (!target) return null;
    const { order, capabilities, step } = target;
    const def = CARTON_SECTION_META[step.task_key as CartonSectionKey];
    const displayStatus = resolveProcessDisplayStatus(step);

    return (
        <ModalShell
            title={`${def?.title || step.label} — ${order.product_name}`}
            subtitle={`Order: ${order.order_id} • Customer: ${
                order.customer_name?.trim() || '—'
            } • Qty: ${Number(order.quantity || 0).toLocaleString('en-IN')}`}
            statusLabel={displayStatus}
            onClose={onClose}
        >
            {step.task_key === 'carton_paper' && (
                <PaperModalBody
                    key={`${step.id}-${step.updated_at || '0'}`}
                    order={order}
                    step={step}
                    lookups={lookups}
                    saving={saving}
                    onPatch={onPatch}
                    onClose={onClose}
                />
            )}

            {(step.task_key === 'carton_plate' ||
                step.task_key === 'carton_foiling' ||
                step.task_key === 'carton_embossing' ||
                step.task_key === 'carton_punch') && (
                <ApprovalWorkflowModalBody
                    key={`${step.id}-${step.updated_at || '0'}`}
                    order={order}
                    step={step}
                    lookups={lookups}
                    saving={saving}
                    onPatch={onPatch}
                    onClose={onClose}
                />
            )}

            {step.task_key === 'carton_special_ink' && (
                <SpecialInkModalBody
                    key={`${step.id}-${step.updated_at || '0'}`}
                    capabilities={capabilities}
                    step={step}
                    lookups={lookups}
                    saving={saving}
                    onPatch={onPatch}
                    onClose={onClose}
                />
            )}

            {step.task_key === 'carton_printing' && (
                <PrintingScheduleModalBody
                    key={`${step.id}-${step.updated_at || '0'}`}
                    order={order}
                    step={step}
                    lookups={lookups}
                    saving={saving}
                    onPatch={onPatch}
                    onClose={onClose}
                />
            )}

            {step.task_key === 'carton_varnish' && (
                <VarnishModalBody
                    key={`${step.id}-${step.updated_at || '0'}`}
                    order={order}
                    step={step}
                    lookups={lookups}
                    saving={saving}
                    onPatch={onPatch}
                    onClose={onClose}
                />
            )}
        </ModalShell>
    );
}
