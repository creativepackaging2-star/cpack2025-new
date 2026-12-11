'use client';

import {
    CARTON_SECTION_META,
    CartonSectionKey,
    HydratedCartonOrder,
    formatDisplayDate,
    getStepStatus,
} from '@/utils/cartonTodoWorkflow';
import {
    CartonChecklistSections,
    CartonLookups,
    StepPatchFn,
} from './CartonChecklistSections';
import { CartonStatusBadge } from './CartonUiPrimitives';
import {
    Calendar,
    ChevronDown,
    ChevronRight,
    ExternalLink,
    Hash,
    Package,
    User,
} from 'lucide-react';
import Link from 'next/link';

export function CartonOrderCard({
    hydrated,
    lookups,
    expanded,
    onToggleExpand,
    savingStepId,
    onPatchStep,
}: {
    hydrated: HydratedCartonOrder;
    lookups: CartonLookups;
    expanded: boolean;
    onToggleExpand: () => void;
    savingStepId: number | null;
    onPatchStep: StepPatchFn;
}) {
    const { order, capabilities, steps, summary } = hydrated;
    const progressPct =
        summary.totalCount > 0
            ? Math.round((summary.completedCount / summary.totalCount) * 100)
            : 0;

    return (
        <article
            data-testid={`carton-order-card-${order.id}`}
            className="rounded-2xl border border-[#E2E8F0] bg-white shadow-xs overflow-hidden transition-shadow hover:shadow-sm"
        >
            {/* Expandable Header */}
            <button
                type="button"
                aria-expanded={expanded}
                onClick={onToggleExpand}
                className="w-full text-left px-4 py-4 sm:px-5 hover:bg-[#F8FAFC] transition-colors cursor-pointer"
            >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    {/* Left: Product Name, Order No, Customer, Qty, Conditional Tags */}
                    <div className="flex items-start gap-3 min-w-0">
                        <span className="mt-0.5 p-1.5 rounded-lg bg-[#E4F3F7] text-[#036989] shrink-0">
                            {expanded ? (
                                <ChevronDown className="w-4 h-4" />
                            ) : (
                                <ChevronRight className="w-4 h-4" />
                            )}
                        </span>

                        <div className="min-w-0 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                                <h3 className="text-sm sm:text-base font-extrabold text-[#11253E] tracking-tight">
                                    {order.product_name}
                                </h3>
                                <span className="inline-flex items-center gap-1 rounded-md bg-[#E4F3F7] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#024B62]">
                                    <Package className="w-3 h-3" />
                                    Carton
                                </span>
                                {capabilities.hasSpecialInk && (
                                    <span className="rounded-md bg-rose-50 border border-rose-200 px-2 py-0.5 text-[10px] font-bold text-[#8D2F18]">
                                        Special Ink: {capabilities.resolvedInk}
                                    </span>
                                )}
                                {capabilities.hasFoiling && (
                                    <span className="rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                        Foiling
                                    </span>
                                )}
                                {capabilities.hasEmbossing && (
                                    <span className="rounded-md bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                                        Embossing
                                    </span>
                                )}
                                {capabilities.hasPunch && (
                                    <span className="rounded-md bg-slate-100 border border-slate-300 px-2 py-0.5 text-[10px] font-bold text-slate-800">
                                        Punch / Die
                                    </span>
                                )}
                            </div>

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-[#3B556E]">
                                <span className="inline-flex items-center gap-1 font-mono font-bold text-[#11253E]">
                                    <Hash className="w-3.5 h-3.5 text-[#718A9E]" />
                                    {order.order_id}
                                </span>
                                <span className="inline-flex items-center gap-1">
                                    <User className="w-3.5 h-3.5 text-[#718A9E]" />
                                    {order.customer_name?.trim() || '—'}
                                </span>
                                <span className="tabular-nums font-bold text-[#11253E]">
                                    Order Qty:{' '}
                                    {Number(order.quantity || 0).toLocaleString('en-IN')}
                                </span>
                                {order.printer_name && (
                                    <span>Printer: {order.printer_name}</span>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Right: Printing Schedule + Task Counters + Overall Status */}
                    <div className="flex flex-wrap items-center gap-2.5 lg:justify-end pl-9 lg:pl-0 shrink-0">
                        {summary.scheduledDate ? (
                            <div className="inline-flex items-center gap-1.5 rounded-xl bg-[#E4F3F7] border border-[#9AD0E0] px-3 py-1.5 text-xs font-bold text-[#024B62]">
                                <Calendar className="w-3.5 h-3.5" />
                                <span>
                                    Print: {formatDisplayDate(summary.scheduledDate)}
                                    {summary.scheduledPrinter
                                        ? ` (${summary.scheduledPrinter})`
                                        : ''}
                                </span>
                            </div>
                        ) : (
                            <div className="inline-flex items-center gap-1.5 rounded-xl bg-slate-50 border border-[#E2E8F0] px-3 py-1.5 text-[11px] font-semibold text-[#718A9E]">
                                <Calendar className="w-3.5 h-3.5" />
                                <span>Print Unscheduled</span>
                            </div>
                        )}

                        <div className="flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-bold tabular-nums">
                            <span className="text-[#8D2F18]">
                                {summary.pendingCount} Pending
                            </span>
                            <span className="text-slate-300">|</span>
                            <span className="text-[#14804A]">
                                {summary.completedCount}/{summary.totalCount} Done
                            </span>
                        </div>

                        <CartonStatusBadge status={summary.overallStatus} />
                    </div>
                </div>

                {/* Progress Strip + Quick Section Pills */}
                <div className="mt-3 pl-9 space-y-2">
                    <div className="h-1.5 w-full rounded-full bg-[#EDF2F7] overflow-hidden">
                        <div
                            className="h-full bg-[#14804A] transition-all duration-300"
                            style={{ width: `${progressPct}%` }}
                        />
                    </div>
                    {!expanded && (
                        <div className="flex flex-wrap gap-1.5">
                            {steps.map((s) => {
                                const def = CARTON_SECTION_META[s.task_key as CartonSectionKey];
                                const st = getStepStatus(s);
                                const chipCls =
                                    st === 'COMPLETED'
                                        ? 'bg-[#E3F5EB] text-[#14804A] border-[#B2E2C7]'
                                        : st === 'WAITING FOR APPROVAL'
                                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                                        : st === 'PENDING'
                                        ? 'bg-slate-50 text-slate-600 border-slate-200'
                                        : 'bg-[#E4F3F7] text-[#024B62] border-[#9AD0E0]';

                                return (
                                    <span
                                        key={s.id}
                                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold ${chipCls}`}
                                    >
                                        <span>
                                            {def?.code}. {def?.title}
                                        </span>
                                        <span className="opacity-75">&bull; {st}</span>
                                    </span>
                                );
                            })}
                        </div>
                    )}
                </div>
            </button>

            {/* Expanded Checklist Content */}
            {expanded && (
                <div className="border-t border-[#E2E8F0] bg-[#F8FAFC] p-4 sm:p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#3B556E] bg-white border border-[#E2E8F0] rounded-xl px-3.5 py-2.5">
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                            <span>
                                <strong className="text-[#11253E]">Print Size:</strong>{' '}
                                {order.print_size || order.paper_order_size || '—'}
                            </span>
                            <span>
                                <strong className="text-[#11253E]">Paper Req:</strong>{' '}
                                {order.paper_required
                                    ? `${order.paper_required} sheets`
                                    : '—'}
                            </span>
                            <span>
                                <strong className="text-[#11253E]">Ink:</strong>{' '}
                                {capabilities.resolvedInk || 'CMYK'}
                            </span>
                            {capabilities.specSummary && (
                                <span className="line-clamp-1">
                                    <strong className="text-[#11253E]">Specs:</strong>{' '}
                                    {capabilities.specSummary}
                                </span>
                            )}
                        </div>
                        <Link
                            href={`/orders?search=${encodeURIComponent(order.order_id)}`}
                            className="inline-flex items-center gap-1 font-bold text-[#036989] hover:underline shrink-0"
                        >
                            <span>View Order</span>
                            <ExternalLink className="w-3 h-3" />
                        </Link>
                    </div>

                    <CartonChecklistSections
                        order={order}
                        capabilities={capabilities}
                        steps={steps}
                        lookups={lookups}
                        savingStepId={savingStepId}
                        onPatchStep={onPatchStep}
                    />
                </div>
            )}
        </article>
    );
}
