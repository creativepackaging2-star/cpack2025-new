'use client';

import { useState } from 'react';
import {
    CARTON_SECTION_META,
    CartonChecklistCapabilities,
    CartonOrderRecord,
    CartonSectionKey,
    CartonStepRow,
    HydratedCartonOrder,
    formatDisplayDate,
    isTerminalCartonStep,
    resolveProcessDisplayStatus,
} from '@/utils/cartonTodoWorkflow';
import { CartonStatusBadge } from './CartonUiPrimitives';
import { ProcessTaskRowItem } from './CartonProcessTables';
import { Calendar, ChevronRight, X } from 'lucide-react';

export function CartonProductCompactView({
    orders,
    statusTab,
    onOpenTaskModal,
}: {
    orders: HydratedCartonOrder[];
    statusTab: 'PENDING' | 'DONE';
    onOpenTaskModal: (item: ProcessTaskRowItem) => void;
}) {
    const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);

    const visibleOrders = orders.filter((item) => {
        if (statusTab === 'PENDING') return item.summary.pendingCount > 0;
        return item.summary.completedCount > 0;
    });

    const activeOrderDrawer =
        visibleOrders.find((o) => o.order.id === selectedOrderId) || null;

    if (visibleOrders.length === 0) {
        return (
            <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-white p-10 text-center text-xs font-semibold text-[#718A9E]">
                No Carton orders in this tab match your filters.
            </div>
        );
    }

    return (
        <>
            <div className="rounded-xl border border-[#E2E8F0] bg-white shadow-xs overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                        <thead>
                            <tr className="border-b border-[#E2E8F0] bg-[#F0F4F8] text-[10px] font-bold uppercase tracking-wider text-[#3B556E]">
                                <th className="py-2 px-3">Product</th>
                                <th className="py-2 px-2.5">Order No.</th>
                                <th className="py-2 px-2.5">Customer</th>
                                <th className="py-2 px-2.5 text-right">Order Qty</th>
                                <th className="py-2 px-2.5 text-center">Pending</th>
                                <th className="py-2 px-2.5 text-center">Done</th>
                                <th className="py-2 px-2.5">Print Schedule</th>
                                <th className="py-2 px-2.5">Status</th>
                                <th className="py-2 px-2.5">Processes</th>
                                <th className="py-2 px-3 text-right">Tasks</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EDF2F7]">
                            {visibleOrders.map((hydrated) => {
                                const { order, steps, summary } = hydrated;
                                return (
                                    <tr
                                        key={order.id}
                                        onClick={() => setSelectedOrderId(order.id)}
                                        className="hover:bg-[#F4F6F9] transition-colors cursor-pointer"
                                    >
                                        <td
                                            className="py-2 px-3 font-bold text-[#11253E] max-w-[200px] truncate"
                                            title={order.product_name}
                                        >
                                            {order.product_name}
                                        </td>
                                        <td className="py-2 px-2.5 font-mono text-[11px] font-semibold text-[#3B556E] whitespace-nowrap">
                                            {order.order_id}
                                        </td>
                                        <td
                                            className="py-2 px-2.5 text-[#3B556E] max-w-[140px] truncate"
                                            title={order.customer_name || ''}
                                        >
                                            {order.customer_name?.trim() || '—'}
                                        </td>
                                        <td className="py-2 px-2.5 text-right font-bold tabular-nums text-[#11253E] whitespace-nowrap">
                                            {Number(order.quantity || 0).toLocaleString('en-IN')}
                                        </td>
                                        <td className="py-2 px-2.5 text-center font-extrabold tabular-nums text-[#8D2F18]">
                                            {summary.pendingCount}
                                        </td>
                                        <td className="py-2 px-2.5 text-center font-extrabold tabular-nums text-[#14804A]">
                                            {summary.completedCount}/{summary.totalCount}
                                        </td>
                                        <td className="py-2 px-2.5 whitespace-nowrap">
                                            {summary.scheduledDate ? (
                                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#024B62]">
                                                    <Calendar className="w-3 h-3" />
                                                    {formatDisplayDate(summary.scheduledDate)}
                                                </span>
                                            ) : (
                                                <span className="text-[11px] text-[#718A9E]">
                                                    Unscheduled
                                                </span>
                                            )}
                                        </td>
                                        <td className="py-2 px-2.5 whitespace-nowrap">
                                            <CartonStatusBadge status={summary.overallStatus} />
                                        </td>
                                        <td className="py-2 px-2.5">
                                            <div className="flex flex-wrap gap-1 max-w-[260px]">
                                                {steps.map((s) => {
                                                    const def =
                                                        CARTON_SECTION_META[
                                                            s.task_key as CartonSectionKey
                                                        ];
                                                    const isDone = isTerminalCartonStep(s);
                                                    return (
                                                        <span
                                                            key={s.id}
                                                            className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase border ${
                                                                isDone
                                                                    ? 'bg-[#E3F5EB] text-[#14804A] border-[#9AD8B6]'
                                                                    : 'bg-slate-50 text-[#3B556E] border-[#E2E8F0]'
                                                            }`}
                                                        >
                                                            {def?.shortTitle}
                                                        </span>
                                                    );
                                                })}
                                            </div>
                                        </td>
                                        <td className="py-2 px-3 text-right whitespace-nowrap">
                                            <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[#036989]">
                                                Open
                                                <ChevronRight className="w-3.5 h-3.5" />
                                            </span>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </div>

            {activeOrderDrawer && (
                <ProductProcessesPopup
                    hydrated={activeOrderDrawer}
                    onClose={() => setSelectedOrderId(null)}
                    onEditTask={(item) => onOpenTaskModal(item)}
                />
            )}
        </>
    );
}

function ProductProcessesPopup({
    hydrated,
    onClose,
    onEditTask,
}: {
    hydrated: HydratedCartonOrder;
    onClose: () => void;
    onEditTask: (item: {
        order: CartonOrderRecord;
        capabilities: CartonChecklistCapabilities;
        step: CartonStepRow;
        displayStatus: string;
    }) => void;
}) {
    const { order, capabilities, steps } = hydrated;

    return (
        <div
            className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-[#11253E]/50 backdrop-blur-xs"
            onClick={onClose}
        >
            <div
                className="bg-white w-full max-w-2xl rounded-2xl border border-[#E2E8F0] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="px-5 py-3.5 bg-[#11253E] text-white flex items-center justify-between">
                    <div>
                        <h3 className="text-sm font-extrabold tracking-tight">
                            {order.product_name}
                        </h3>
                        <p className="text-[11px] text-slate-300">
                            {order.order_id} • {order.customer_name?.trim() || '—'} • Qty:{' '}
                            {Number(order.quantity || 0).toLocaleString('en-IN')}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <div className="overflow-y-auto">
                    <table className="w-full text-left border-collapse text-xs">
                        <thead>
                            <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[10px] font-bold uppercase tracking-wider text-[#3B556E]">
                                <th className="py-2 px-4">Process</th>
                                <th className="py-2 px-3">Status</th>
                                <th className="py-2 px-4 text-right">Action</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EDF2F7]">
                            {steps.map((step) => {
                                const def =
                                    CARTON_SECTION_META[step.task_key as CartonSectionKey];
                                const displayStatus = resolveProcessDisplayStatus(step);
                                const isDone = isTerminalCartonStep(step);
                                return (
                                    <tr
                                        key={step.id}
                                        className="hover:bg-[#F4F6F9] transition-colors"
                                    >
                                        <td className="py-2.5 px-4 font-bold text-[#11253E]">
                                            {def?.title || step.label}
                                        </td>
                                        <td className="py-2.5 px-3">
                                            <CartonStatusBadge status={displayStatus} />
                                        </td>
                                        <td className="py-2.5 px-4 text-right">
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    onEditTask({
                                                        order,
                                                        capabilities,
                                                        step,
                                                        displayStatus,
                                                    })
                                                }
                                                className={`px-3 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                                                    isDone
                                                        ? 'border border-[#CBD5E1] bg-white text-[#3B556E] hover:text-[#11253E]'
                                                        : 'bg-[#036989] text-white hover:bg-[#024B62]'
                                                }`}
                                            >
                                                {isDone ? 'View / Reopen' : 'Update'}
                                            </button>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
}
