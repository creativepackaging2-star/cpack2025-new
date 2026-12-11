'use client';

import {
    CARTON_SECTION_META,
    CartonChecklistCapabilities,
    CartonOrderRecord,
    CartonSectionKey,
    CartonStepRow,
    calculatePaperShortage,
    extractStepVendor,
    formatDisplayDate,
} from '@/utils/cartonTodoWorkflow';
import { CartonStatusBadge } from './CartonUiPrimitives';
import { StepPatchFn } from './CartonTaskActionModal';
import {
    Calendar,
    Edit3,
    ExternalLink,
    Layers,
    Palette,
    Printer,
    Sparkles,
    Stamp,
    Wrench,
} from 'lucide-react';

export interface ProcessTaskRowItem {
    order: CartonOrderRecord;
    capabilities: CartonChecklistCapabilities;
    step: CartonStepRow;
    displayStatus: string;
}

const PROCESS_ORDER: CartonSectionKey[] = [
    'carton_paper',
    'carton_plate',
    'carton_special_ink',
    'carton_printing',
    'carton_varnish',
    'carton_foiling',
    'carton_embossing',
    'carton_punch',
];

function ProcessIcon({ sectionKey }: { sectionKey: CartonSectionKey }) {
    const cls = 'w-4 h-4 text-[#036989]';
    switch (sectionKey) {
        case 'carton_paper':
            return <Layers className={cls} />;
        case 'carton_special_ink':
            return <Palette className={cls} />;
        case 'carton_printing':
            return <Printer className={cls} />;
        case 'carton_varnish':
            return <Stamp className={cls} />;
        case 'carton_foiling':
            return <Sparkles className={cls} />;
        case 'carton_punch':
            return <Wrench className={cls} />;
        default:
            return <Layers className={cls} />;
    }
}

export function CartonProcessTables({
    rowsByProcess,
    savingStepId,
    onPatchStep,
    onOpenModal,
}: {
    rowsByProcess: Map<CartonSectionKey, ProcessTaskRowItem[]>;
    savingStepId: number | null;
    onPatchStep: StepPatchFn;
    onOpenModal: (item: ProcessTaskRowItem) => void;
}) {
    const visibleProcesses = PROCESS_ORDER.filter(
        (key) => (rowsByProcess.get(key) || []).length > 0
    );

    if (visibleProcesses.length === 0) {
        return (
            <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-white p-10 text-center text-xs font-semibold text-[#718A9E]">
                No pending tasks match your current filters.
            </div>
        );
    }

    return (
        <div className="space-y-4">
            {visibleProcesses.map((processKey) => {
                const items = rowsByProcess.get(processKey) || [];
                const def = CARTON_SECTION_META[processKey];

                return (
                    <section
                        key={processKey}
                        className="rounded-xl border border-[#E2E8F0] bg-white shadow-xs overflow-hidden"
                    >
                        <div className="flex items-center justify-between px-3.5 py-2 bg-[#F0F4F8] border-b border-[#E2E8F0]">
                            <div className="flex items-center gap-2">
                                <ProcessIcon sectionKey={processKey} />
                                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#11253E]">
                                    {def.title}
                                </h3>
                                <span className="px-2 py-0.5 rounded-full bg-white border border-[#CBD5E1] text-[10px] font-extrabold tabular-nums text-[#036989]">
                                    {items.length}
                                </span>
                            </div>
                        </div>

                        <div className="overflow-x-auto">
                            {processKey === 'carton_paper' && (
                                <PaperProcessTable
                                    items={items}
                                    savingStepId={savingStepId}
                                    onPatchStep={onPatchStep}
                                    onOpenModal={onOpenModal}
                                />
                            )}

                            {(processKey === 'carton_plate' ||
                                processKey === 'carton_foiling' ||
                                processKey === 'carton_embossing' ||
                                processKey === 'carton_punch') && (
                                <ApprovalProcessTable
                                    processKey={processKey}
                                    items={items}
                                    savingStepId={savingStepId}
                                    onPatchStep={onPatchStep}
                                    onOpenModal={onOpenModal}
                                />
                            )}

                            {processKey === 'carton_special_ink' && (
                                <SpecialInkProcessTable
                                    items={items}
                                    savingStepId={savingStepId}
                                    onPatchStep={onPatchStep}
                                    onOpenModal={onOpenModal}
                                />
                            )}

                            {processKey === 'carton_printing' && (
                                <PrintingScheduleTable
                                    items={items}
                                    onOpenModal={onOpenModal}
                                />
                            )}

                            {processKey === 'carton_varnish' && (
                                <VarnishProcessTable
                                    items={items}
                                    savingStepId={savingStepId}
                                    onPatchStep={onPatchStep}
                                    onOpenModal={onOpenModal}
                                />
                            )}
                        </div>
                    </section>
                );
            })}
        </div>
    );
}

// ─── 1. PAPER TABLE ──────────────────────────────────────────────────────────

function PaperProcessTable({
    items,
    savingStepId,
    onPatchStep,
    onOpenModal,
}: {
    items: ProcessTaskRowItem[];
    savingStepId: number | null;
    onPatchStep: StepPatchFn;
    onOpenModal: (item: ProcessTaskRowItem) => void;
}) {
    return (
        <table className="w-full text-left border-collapse text-xs">
            <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[10px] font-bold uppercase tracking-wider text-[#3B556E]">
                    <th className="py-2 px-3">Product</th>
                    <th className="py-2 px-2.5">Order No.</th>
                    <th className="py-2 px-2.5">Customer</th>
                    <th className="py-2 px-2.5">Paper Qty (Req / Avail / Short)</th>
                    <th className="py-2 px-2.5">Status</th>
                    <th className="py-2 px-2.5">Vendor / Source</th>
                    <th className="py-2 px-2.5">Rate &amp; Dest</th>
                    <th className="py-2 px-3 text-right">Action</th>
                </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF2F7]">
                {items.map((item) => {
                    const { order, step, displayStatus } = item;
                    const m = step.meta || {};
                    const req = Number(m.orderForm?.requiredQuantity ?? order.paper_required ?? 0);
                    const avail = m.orderForm?.availableQuantity ? Number(m.orderForm.availableQuantity) : null;
                    const shortage =
                        avail !== null ? calculatePaperShortage(req, avail) : null;
                    const vendorOrSource = extractStepVendor(step, order);
                    const dest =
                        m.transfer?.toWarehouse ||
                        m.orderForm?.destinationWarehouse ||
                        order.printer_name ||
                        '—';
                    const rate = m.orderForm?.vendorPaperRate
                        ? `₹${m.orderForm.vendorPaperRate}`
                        : '';
                    const isSaving = savingStepId === step.id;

                    return (
                        <tr
                            key={step.id}
                            onClick={() => onOpenModal(item)}
                            className="hover:bg-[#F4F6F9] transition-colors cursor-pointer"
                        >
                            <td className="py-2 px-3 font-bold text-[#11253E] max-w-[200px] truncate" title={order.product_name}>
                                {order.product_name}
                            </td>
                            <td className="py-2 px-2.5 font-mono text-[11px] font-semibold text-[#3B556E] whitespace-nowrap">
                                {order.order_id}
                            </td>
                            <td className="py-2 px-2.5 text-[#3B556E] max-w-[140px] truncate" title={order.customer_name || ''}>
                                {order.customer_name?.trim() || '—'}
                            </td>
                            <td className="py-2 px-2.5 tabular-nums whitespace-nowrap font-semibold text-[#11253E]">
                                {req > 0 ? `${req.toLocaleString('en-IN')} sh` : '—'}
                                {avail !== null && (
                                    <span className="text-[11px] text-[#8D2F18] ml-1.5">
                                        (Av: {avail} / Sh: {shortage})
                                    </span>
                                )}
                            </td>
                            <td className="py-2 px-2.5 whitespace-nowrap">
                                <CartonStatusBadge status={displayStatus} />
                            </td>
                            <td className="py-2 px-2.5 text-[#3B556E] max-w-[160px] truncate" title={vendorOrSource}>
                                {vendorOrSource}
                            </td>
                            <td className="py-2 px-2.5 text-[#3B556E] whitespace-nowrap">
                                {[rate, dest].filter(Boolean).join(' • ') || '—'}
                            </td>
                            <td
                                className="py-2 px-3 text-right whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                            >
                                <div className="inline-flex items-center gap-1.5">
                                    {displayStatus === 'ORDERED' ? (
                                        <button
                                            type="button"
                                            disabled={isSaving}
                                            onClick={() =>
                                                onPatchStep(
                                                    step,
                                                    {
                                                        status: 'RECEIVED',
                                                        receivedAt: new Date().toISOString(),
                                                        completedAt: new Date().toISOString(),
                                                    },
                                                    { done: true }
                                                )
                                            }
                                            className="px-2.5 py-1 rounded-lg bg-[#14804A] hover:bg-[#0F693C] text-white text-[11px] font-bold cursor-pointer"
                                        >
                                            Mark Received
                                        </button>
                                    ) : displayStatus === 'TRANSFER REQUIRED' ? (
                                        <button
                                            type="button"
                                            disabled={isSaving}
                                            onClick={() =>
                                                onPatchStep(
                                                    step,
                                                    {
                                                        status: 'TRANSFERRED',
                                                        transfer: {
                                                            ...(m.transfer || {}),
                                                            completed: true,
                                                            completedAt: new Date().toISOString(),
                                                        },
                                                        completedAt: new Date().toISOString(),
                                                    },
                                                    { done: true }
                                                )
                                            }
                                            className="px-2.5 py-1 rounded-lg bg-[#14804A] hover:bg-[#0F693C] text-white text-[11px] font-bold cursor-pointer"
                                        >
                                            Mark Transferred
                                        </button>
                                    ) : (
                                        <button
                                            type="button"
                                            disabled={isSaving}
                                            onClick={() => onOpenModal(item)}
                                            className="px-2.5 py-1 rounded-lg bg-[#036989] hover:bg-[#024B62] text-white text-[11px] font-bold cursor-pointer"
                                        >
                                            {displayStatus === 'PARTIALLY AVAILABLE'
                                                ? 'Order Shortage'
                                                : displayStatus === 'IN STOCK'
                                                ? 'Transfer / Verify'
                                                : 'Order Paper'}
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => onOpenModal(item)}
                                        className="p-1 rounded-lg border border-[#E2E8F0] text-[#718A9E] hover:text-[#11253E] cursor-pointer"
                                        title="Edit details"
                                    >
                                        <Edit3 className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            </td>
                        </tr>
                    );
                })}
            </tbody>
        </table>
    );
}

// ─── 2. PLATE / FOILING / EMBOSSING / PUNCH-DIE TABLE ────────────────────────

function ApprovalProcessTable({
    processKey,
    items,
    savingStepId,
    onPatchStep,
    onOpenModal,
}: {
    processKey: CartonSectionKey;
    items: ProcessTaskRowItem[];
    savingStepId: number | null;
    onPatchStep: StepPatchFn;
    onOpenModal: (item: ProcessTaskRowItem) => void;
}) {
    const noun =
        processKey === 'carton_plate'
            ? 'Plate'
            : processKey === 'carton_punch'
            ? 'Die'
            : 'Block';
    const upperNoun = noun.toUpperCase();

    return (
        <table className="w-full text-left border-collapse text-xs">
            <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[10px] font-bold uppercase tracking-wider text-[#3B556E]">
                    <th className="py-2 px-3">Product</th>
                    <th className="py-2 px-2.5">Order No.</th>
                    {processKey === 'carton_plate' && <th className="py-2 px-2.5">Plate No.</th>}
                    <th className="py-2 px-2.5">{noun} Status</th>
                    <th className="py-2 px-2.5">Approval File</th>
                    <th className="py-2 px-2.5">Vendor</th>
                    <th className="py-2 px-3 text-right">Action</th>
                </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF2F7]">
                {items.map((item) => {
                    const { order, step, displayStatus } = item;
                    const m = step.meta || {};
                    const file = m.approvalFile || m.attachment;
                    const isSaving = savingStepId === step.id;

                    return (
                        <tr
                            key={step.id}
                            onClick={() => onOpenModal(item)}
                            className="hover:bg-[#F4F6F9] transition-colors cursor-pointer"
                        >
                            <td className="py-2 px-3 font-bold text-[#11253E] max-w-[210px] truncate" title={order.product_name}>
                                {order.product_name}
                            </td>
                            <td className="py-2 px-2.5 font-mono text-[11px] font-semibold text-[#3B556E] whitespace-nowrap">
                                {order.order_id}
                            </td>
                            {processKey === 'carton_plate' && (
                                <td className="py-2 px-2.5 text-[#3B556E] font-medium whitespace-nowrap">
                                    {order.plate_no || order.products?.plate_no || '—'}
                                </td>
                            )}
                            <td className="py-2 px-2.5 whitespace-nowrap">
                                <CartonStatusBadge status={displayStatus} />
                            </td>
                            <td
                                className="py-2 px-2.5 whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                            >
                                {file ? (
                                    <a
                                        href={file.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 font-bold text-[#036989] hover:underline text-[11px]"
                                    >
                                        <span>View File</span>
                                        <ExternalLink className="w-3 h-3" />
                                    </a>
                                ) : displayStatus === `SENT FOR ${upperNoun}` ? (
                                    <span className="text-[11px] text-amber-700 font-semibold">
                                        Awaiting File
                                    </span>
                                ) : (
                                    <span className="text-[11px] text-[#718A9E]">Pending</span>
                                )}
                            </td>
                            <td className="py-2 px-2.5 text-[#3B556E] max-w-[140px] truncate">
                                {m.vendorName || '—'}
                            </td>
                            <td
                                className="py-2 px-3 text-right whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                            >
                                <div className="inline-flex items-center gap-1.5">
                                    {displayStatus === `${upperNoun} NOT AVAILABLE` && (
                                        <>
                                            <button
                                                type="button"
                                                disabled={isSaving}
                                                onClick={() =>
                                                    onPatchStep(
                                                        step,
                                                        {
                                                            status: 'AVAILABLE',
                                                            answer: 'YES',
                                                            completedAt: new Date().toISOString(),
                                                        },
                                                        { done: true }
                                                    )
                                                }
                                                className="px-2.5 py-1 rounded-lg border border-[#9AD8B6] bg-[#E3F5EB] text-[#14804A] hover:bg-[#d2efe0] text-[11px] font-bold cursor-pointer"
                                            >
                                                Available
                                            </button>
                                            <button
                                                type="button"
                                                disabled={isSaving}
                                                onClick={() => onOpenModal(item)}
                                                className="px-2.5 py-1 rounded-lg bg-[#036989] hover:bg-[#024B62] text-white text-[11px] font-bold cursor-pointer"
                                            >
                                                Send {noun}
                                            </button>
                                        </>
                                    )}

                                    {displayStatus === `SENT FOR ${upperNoun}` && (
                                        <button
                                            type="button"
                                            disabled={isSaving}
                                            onClick={() => onOpenModal(item)}
                                            className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer"
                                        >
                                            Upload Approval
                                        </button>
                                    )}

                                    {displayStatus === 'RECD APPROVAL FILE' && (
                                        <button
                                            type="button"
                                            disabled={isSaving}
                                            onClick={() =>
                                                onPatchStep(
                                                    step,
                                                    {
                                                        status: 'APPROVAL GIVEN',
                                                        approved: true,
                                                        approvedAt: new Date().toISOString(),
                                                    },
                                                    { done: false }
                                                )
                                            }
                                            className="px-2.5 py-1 rounded-lg bg-[#036989] hover:bg-[#024B62] text-white text-[11px] font-bold cursor-pointer"
                                        >
                                            Give Approval
                                        </button>
                                    )}

                                    {(displayStatus === 'APPROVAL GIVEN' ||
                                        displayStatus === `RECEIVE ${upperNoun}`) && (
                                        <button
                                            type="button"
                                            disabled={isSaving}
                                            onClick={() =>
                                                onPatchStep(
                                                    step,
                                                    {
                                                        status: `${upperNoun} RECEIVED`,
                                                        received: true,
                                                        receivedAt: new Date().toISOString(),
                                                        completedAt: new Date().toISOString(),
                                                    },
                                                    { done: true }
                                                )
                                            }
                                            className="px-2.5 py-1 rounded-lg bg-[#14804A] hover:bg-[#0F693C] text-white text-[11px] font-bold cursor-pointer"
                                        >
                                            Receive {noun}
                                        </button>
                                    )}

                                    <button
                                        type="button"
                                        onClick={() => onOpenModal(item)}
                                        className="p-1 rounded-lg border border-[#E2E8F0] text-[#718A9E] hover:text-[#11253E] cursor-pointer"
                                        title="Open details"
                                    >
                                        <Edit3 className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            </td>
                        </tr>
                    );
                })}
            </tbody>
        </table>
    );
}

// ─── 3. SPECIAL INK TABLE ────────────────────────────────────────────────────

function SpecialInkProcessTable({
    items,
    savingStepId,
    onPatchStep,
    onOpenModal,
}: {
    items: ProcessTaskRowItem[];
    savingStepId: number | null;
    onPatchStep: StepPatchFn;
    onOpenModal: (item: ProcessTaskRowItem) => void;
}) {
    return (
        <table className="w-full text-left border-collapse text-xs">
            <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[10px] font-bold uppercase tracking-wider text-[#3B556E]">
                    <th className="py-2 px-3">Product</th>
                    <th className="py-2 px-2.5">Order No.</th>
                    <th className="py-2 px-2.5">Required Ink</th>
                    <th className="py-2 px-2.5">Available Qty</th>
                    <th className="py-2 px-2.5">Status</th>
                    <th className="py-2 px-2.5">Vendor</th>
                    <th className="py-2 px-3 text-right">Action</th>
                </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF2F7]">
                {items.map((item) => {
                    const { order, capabilities, step, displayStatus } = item;
                    const m = step.meta || {};
                    const isSaving = savingStepId === step.id;

                    return (
                        <tr
                            key={step.id}
                            onClick={() => onOpenModal(item)}
                            className="hover:bg-[#F4F6F9] transition-colors cursor-pointer"
                        >
                            <td className="py-2 px-3 font-bold text-[#11253E] max-w-[200px] truncate" title={order.product_name}>
                                {order.product_name}
                            </td>
                            <td className="py-2 px-2.5 font-mono text-[11px] font-semibold text-[#3B556E] whitespace-nowrap">
                                {order.order_id}
                            </td>
                            <td className="py-2 px-2.5 font-bold text-[#8D2F18] max-w-[190px] truncate" title={capabilities.resolvedInk}>
                                {capabilities.resolvedInk}
                            </td>
                            <td className="py-2 px-2.5 text-[#3B556E] whitespace-nowrap">
                                {m.availableQty || '—'}
                            </td>
                            <td className="py-2 px-2.5 whitespace-nowrap">
                                <CartonStatusBadge status={displayStatus} />
                            </td>
                            <td className="py-2 px-2.5 text-[#3B556E] max-w-[140px] truncate">
                                {m.vendorName || '—'}
                            </td>
                            <td
                                className="py-2 px-3 text-right whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                            >
                                <div className="inline-flex items-center gap-1.5">
                                    {displayStatus === 'ORDERED' ? (
                                        <button
                                            type="button"
                                            disabled={isSaving}
                                            onClick={() =>
                                                onPatchStep(
                                                    step,
                                                    {
                                                        status: 'RECEIVED',
                                                        receivedAt: new Date().toISOString(),
                                                        completedAt: new Date().toISOString(),
                                                    },
                                                    { done: true }
                                                )
                                            }
                                            className="px-2.5 py-1 rounded-lg bg-[#14804A] hover:bg-[#0F693C] text-white text-[11px] font-bold cursor-pointer"
                                        >
                                            Mark Received
                                        </button>
                                    ) : (
                                        <>
                                            <button
                                                type="button"
                                                disabled={isSaving}
                                                onClick={() =>
                                                    onPatchStep(
                                                        step,
                                                        {
                                                            status: 'IN STOCK',
                                                            answer: 'YES',
                                                            inkDetails: capabilities.resolvedInk,
                                                            completedAt: new Date().toISOString(),
                                                        },
                                                        { done: true }
                                                    )
                                                }
                                                className="px-2.5 py-1 rounded-lg border border-[#9AD8B6] bg-[#E3F5EB] text-[#14804A] hover:bg-[#d2efe0] text-[11px] font-bold cursor-pointer"
                                            >
                                                In Stock
                                            </button>
                                            <button
                                                type="button"
                                                disabled={isSaving}
                                                onClick={() => onOpenModal(item)}
                                                className="px-2.5 py-1 rounded-lg bg-[#036989] hover:bg-[#024B62] text-white text-[11px] font-bold cursor-pointer"
                                            >
                                                Order Ink
                                            </button>
                                        </>
                                    )}
                                </div>
                            </td>
                        </tr>
                    );
                })}
            </tbody>
        </table>
    );
}

// ─── 4. PRINTING SCHEDULE TABLE ──────────────────────────────────────────────

function PrintingScheduleTable({
    items,
    onOpenModal,
}: {
    items: ProcessTaskRowItem[];
    onOpenModal: (item: ProcessTaskRowItem) => void;
}) {
    return (
        <table className="w-full text-left border-collapse text-xs">
            <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[10px] font-bold uppercase tracking-wider text-[#3B556E]">
                    <th className="py-2 px-3">Product</th>
                    <th className="py-2 px-2.5">Order No.</th>
                    <th className="py-2 px-2.5">Printer</th>
                    <th className="py-2 px-2.5">Scheduled Date</th>
                    <th className="py-2 px-2.5">Status</th>
                    <th className="py-2 px-3 text-right">Action</th>
                </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF2F7]">
                {items.map((item) => {
                    const { order, step, displayStatus } = item;
                    const m = step.meta || {};

                    return (
                        <tr
                            key={step.id}
                            onClick={() => onOpenModal(item)}
                            className="hover:bg-[#F4F6F9] transition-colors cursor-pointer"
                        >
                            <td className="py-2 px-3 font-bold text-[#11253E] max-w-[220px] truncate" title={order.product_name}>
                                {order.product_name}
                            </td>
                            <td className="py-2 px-2.5 font-mono text-[11px] font-semibold text-[#3B556E] whitespace-nowrap">
                                {order.order_id}
                            </td>
                            <td className="py-2 px-2.5 text-[#3B556E] max-w-[160px] truncate">
                                {m.scheduledPrinter || order.printer_name || 'Not assigned'}
                            </td>
                            <td className="py-2 px-2.5 font-semibold text-[#11253E] whitespace-nowrap">
                                {m.scheduledDate ? formatDisplayDate(m.scheduledDate) : 'Unscheduled'}
                            </td>
                            <td className="py-2 px-2.5 whitespace-nowrap">
                                <CartonStatusBadge status={displayStatus} />
                            </td>
                            <td
                                className="py-2 px-3 text-right whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                            >
                                <button
                                    type="button"
                                    onClick={() => onOpenModal(item)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#036989] hover:bg-[#024B62] text-white text-[11px] font-bold cursor-pointer"
                                >
                                    <Calendar className="w-3 h-3" />
                                    <span>Schedule Printing</span>
                                </button>
                            </td>
                        </tr>
                    );
                })}
            </tbody>
        </table>
    );
}

// ─── 5. VARNISH BLANKET TABLE ────────────────────────────────────────────────

function VarnishProcessTable({
    items,
    savingStepId,
    onPatchStep,
    onOpenModal,
}: {
    items: ProcessTaskRowItem[];
    savingStepId: number | null;
    onPatchStep: StepPatchFn;
    onOpenModal: (item: ProcessTaskRowItem) => void;
}) {
    return (
        <table className="w-full text-left border-collapse text-xs">
            <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[10px] font-bold uppercase tracking-wider text-[#3B556E]">
                    <th className="py-2 px-3">Product</th>
                    <th className="py-2 px-2.5">Order No.</th>
                    <th className="py-2 px-2.5">OLD / NEW</th>
                    <th className="py-2 px-2.5">Blanket Image</th>
                    <th className="py-2 px-2.5">Vendor</th>
                    <th className="py-2 px-2.5">Status</th>
                    <th className="py-2 px-3 text-right">Action</th>
                </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF2F7]">
                {items.map((item) => {
                    const { order, step, displayStatus } = item;
                    const m = step.meta || {};
                    const isSaving = savingStepId === step.id;

                    return (
                        <tr
                            key={step.id}
                            onClick={() => onOpenModal(item)}
                            className="hover:bg-[#F4F6F9] transition-colors cursor-pointer"
                        >
                            <td className="py-2 px-3 font-bold text-[#11253E] max-w-[200px] truncate" title={order.product_name}>
                                {order.product_name}
                            </td>
                            <td className="py-2 px-2.5 font-mono text-[11px] font-semibold text-[#3B556E] whitespace-nowrap">
                                {order.order_id}
                            </td>
                            <td className="py-2 px-2.5 font-bold text-[#11253E] whitespace-nowrap">
                                {m.answer || '—'}
                            </td>
                            <td
                                className="py-2 px-2.5 whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                            >
                                {m.attachment ? (
                                    <a
                                        href={m.attachment.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 font-bold text-[#036989] hover:underline text-[11px]"
                                    >
                                        <span>View Image</span>
                                        <ExternalLink className="w-3 h-3" />
                                    </a>
                                ) : (
                                    <span className="text-[11px] text-[#718A9E]">—</span>
                                )}
                            </td>
                            <td className="py-2 px-2.5 text-[#3B556E] max-w-[140px] truncate">
                                {m.vendorName || '—'}
                            </td>
                            <td className="py-2 px-2.5 whitespace-nowrap">
                                <CartonStatusBadge status={displayStatus} />
                            </td>
                            <td
                                className="py-2 px-3 text-right whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                            >
                                <div className="inline-flex items-center gap-1.5">
                                    {displayStatus === 'SENT TO VENDOR' ? (
                                        <button
                                            type="button"
                                            disabled={isSaving}
                                            onClick={() =>
                                                onPatchStep(
                                                    step,
                                                    {
                                                        status: 'RECEIVED',
                                                        received: true,
                                                        receivedAt: new Date().toISOString(),
                                                        completedAt: new Date().toISOString(),
                                                    },
                                                    { done: true }
                                                )
                                            }
                                            className="px-2.5 py-1 rounded-lg bg-[#14804A] hover:bg-[#0F693C] text-white text-[11px] font-bold cursor-pointer"
                                        >
                                            Mark Received
                                        </button>
                                    ) : (
                                        <>
                                            <button
                                                type="button"
                                                disabled={isSaving}
                                                onClick={() =>
                                                    onPatchStep(
                                                        step,
                                                        {
                                                            status: 'OLD',
                                                            answer: 'OLD',
                                                            completedAt: new Date().toISOString(),
                                                        },
                                                        { done: true }
                                                    )
                                                }
                                                className="px-2.5 py-1 rounded-lg border border-[#9AD8B6] bg-[#E3F5EB] text-[#14804A] hover:bg-[#d2efe0] text-[11px] font-bold cursor-pointer"
                                            >
                                                OLD (Done)
                                            </button>
                                            <button
                                                type="button"
                                                disabled={isSaving}
                                                onClick={() => onOpenModal(item)}
                                                className="px-2.5 py-1 rounded-lg bg-[#036989] hover:bg-[#024B62] text-white text-[11px] font-bold cursor-pointer"
                                            >
                                                NEW → Vendor
                                            </button>
                                        </>
                                    )}
                                </div>
                            </td>
                        </tr>
                    );
                })}
            </tbody>
        </table>
    );
}
