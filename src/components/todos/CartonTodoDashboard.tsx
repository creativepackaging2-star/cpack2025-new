'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    CartonStepRow,
    HydratedCartonOrder,
    computeOrderChecklistSummary,
    getStepStatus,
} from '@/utils/cartonTodoWorkflow';
import { CartonOrderCard } from './CartonOrderCard';
import { CartonLookups, StepPatchFn } from './CartonChecklistSections';
import {
    AlertCircle,
    Calendar,
    CheckCircle2,
    ChevronsDownUp,
    ChevronsUpDown,
    Clock,
    Layers,
    Loader2,
    RefreshCw,
    Search,
} from 'lucide-react';

type StatusFilter =
    | 'ALL'
    | 'PENDING'
    | 'IN PROGRESS'
    | 'WAITING FOR APPROVAL'
    | 'COMPLETED';

export function CartonTodoDashboard() {
    const [orders, setOrders] = useState<HydratedCartonOrder[]>([]);
    const [lookups, setLookups] = useState<CartonLookups>({
        printers: [],
        paperVendors: [],
        warehouses: [],
    });
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
    const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set());
    const [savingStepId, setSavingStepId] = useState<number | null>(null);

    const fetchCartonTodos = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await fetch('/api/todos/carton', { cache: 'no-store' });
            const payload = await res.json();
            if (!res.ok) {
                throw new Error(payload?.error || 'Failed to load Carton checklists');
            }
            const loadedOrders: HydratedCartonOrder[] = payload.orders || [];
            setOrders(loadedOrders);
            setLookups(
                payload.lookups || { printers: [], paperVendors: [], warehouses: [] }
            );
        } catch (err: unknown) {
            setError(
                err instanceof Error
                    ? err.message
                    : 'Error loading Carton To-Do checklist'
            );
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchCartonTodos();
    }, [fetchCartonTodos]);

    const handlePatchStep: StepPatchFn = useCallback(
        async (step: CartonStepRow, patchMeta, options) => {
            setSavingStepId(step.id);
            setError(null);
            try {
                const res = await fetch('/api/todos/carton', {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        todoId: step.id,
                        orderId: step.order_id,
                        taskKey: step.task_key,
                        patchMeta,
                        replaceMeta: options?.replaceMeta ? patchMeta : undefined,
                        done: options?.done,
                    }),
                });
                const payload = await res.json();
                if (!res.ok) {
                    throw new Error(payload?.error || 'Failed to save checklist step');
                }
                const updatedStep: CartonStepRow = payload.step;

                setOrders((prev) =>
                    prev.map((item) => {
                        if (item.order.id !== updatedStep.order_id) return item;
                        const nextSteps = item.steps.map((s) =>
                            s.id === updatedStep.id ? updatedStep : s
                        );
                        return {
                            ...item,
                            steps: nextSteps,
                            summary: computeOrderChecklistSummary(nextSteps),
                        };
                    })
                );
            } catch (err: unknown) {
                setError(
                    err instanceof Error ? err.message : 'Failed to save changes'
                );
            } finally {
                setSavingStepId(null);
            }
        },
        []
    );

    const kpis = useMemo(() => {
        let totalPending = 0;
        let totalCompleted = 0;
        let waitingApproval = 0;
        let scheduledCount = 0;

        orders.forEach((o) => {
            totalPending += o.summary.pendingCount;
            totalCompleted += o.summary.completedCount;
            if (o.summary.scheduledDate) scheduledCount++;
            if (
                o.steps.some((s) => getStepStatus(s) === 'WAITING FOR APPROVAL')
            ) {
                waitingApproval++;
            }
        });

        return {
            openOrderCount: orders.length,
            totalPending,
            totalCompleted,
            waitingApproval,
            scheduledCount,
        };
    }, [orders]);

    const filteredOrders = useMemo(() => {
        return orders.filter((item) => {
            if (statusFilter !== 'ALL') {
                if (statusFilter === 'WAITING FOR APPROVAL') {
                    const hasWait = item.steps.some(
                        (s) => getStepStatus(s) === 'WAITING FOR APPROVAL'
                    );
                    if (!hasWait) return false;
                } else if (item.summary.overallStatus !== statusFilter) {
                    return false;
                }
            }

            if (searchQuery.trim()) {
                const q = searchQuery.trim().toLowerCase();
                const hay = [
                    item.order.product_name,
                    item.order.order_id,
                    item.order.customer_name,
                    item.order.printer_name,
                    item.capabilities.resolvedInk,
                ]
                    .filter(Boolean)
                    .join(' ')
                    .toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [orders, statusFilter, searchQuery]);

    const toggleExpand = (orderId: number) => {
        setExpandedIds((prev) => {
            const next = new Set(prev);
            if (next.has(orderId)) next.delete(orderId);
            else next.add(orderId);
            return next;
        });
    };

    const allFilteredExpanded =
        filteredOrders.length > 0 &&
        filteredOrders.every((o) => expandedIds.has(o.order.id));

    const handleToggleAll = () => {
        if (allFilteredExpanded) {
            setExpandedIds(new Set());
        } else {
            setExpandedIds(new Set(filteredOrders.map((o) => o.order.id)));
        }
    };

    return (
        <div className="space-y-4">
            {/* KPI Dashboard Strip */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3 shadow-xs">
                    <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#718A9E]">
                        <span>Open Carton Orders</span>
                        <Layers className="w-4 h-4 text-[#036989]" />
                    </div>
                    <p className="mt-1 text-2xl font-extrabold tabular-nums text-[#11253E]">
                        {kpis.openOrderCount}
                    </p>
                </div>

                <div className="rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3 shadow-xs">
                    <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#718A9E]">
                        <span>Pending Tasks</span>
                        <Clock className="w-4 h-4 text-[#8D2F18]" />
                    </div>
                    <p className="mt-1 text-2xl font-extrabold tabular-nums text-[#8D2F18]">
                        {kpis.totalPending}
                    </p>
                </div>

                <div className="rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3 shadow-xs">
                    <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#718A9E]">
                        <span>Completed Tasks</span>
                        <CheckCircle2 className="w-4 h-4 text-[#14804A]" />
                    </div>
                    <p className="mt-1 text-2xl font-extrabold tabular-nums text-[#14804A]">
                        {kpis.totalCompleted}
                    </p>
                </div>

                <div className="rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3 shadow-xs">
                    <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#718A9E]">
                        <span>Printing Scheduled</span>
                        <Calendar className="w-4 h-4 text-[#036989]" />
                    </div>
                    <p className="mt-1 text-2xl font-extrabold tabular-nums text-[#036989]">
                        {kpis.scheduledCount}{' '}
                        <span className="text-xs font-bold text-[#718A9E]">
                            / {kpis.openOrderCount}
                        </span>
                    </p>
                </div>
            </div>

            {/* Filter & Search Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E2E8F0] bg-white p-3.5 shadow-xs">
                <div className="flex flex-wrap items-center gap-1 bg-[#F4F6F9] p-1 rounded-xl">
                    {(
                        [
                            'ALL',
                            'PENDING',
                            'IN PROGRESS',
                            'WAITING FOR APPROVAL',
                            'COMPLETED',
                        ] as StatusFilter[]
                    ).map((st) => (
                        <button
                            key={st}
                            type="button"
                            onClick={() => setStatusFilter(st)}
                            className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                                statusFilter === st
                                    ? 'bg-[#11253E] text-white shadow-xs'
                                    : 'text-[#3B556E] hover:text-[#11253E]'
                            }`}
                        >
                            {st}
                        </button>
                    ))}
                </div>

                <div className="flex flex-wrap items-center gap-2 flex-1 justify-end min-w-[240px]">
                    <div className="relative flex-1 max-w-xs">
                        <Search className="w-3.5 h-3.5 text-[#718A9E] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Search product, order, customer..."
                            className="w-full min-h-[38px] pl-8 pr-3 py-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#11253E] focus:bg-white focus:border-[#036989] focus:outline-none"
                        />
                    </div>

                    <button
                        type="button"
                        onClick={handleToggleAll}
                        disabled={filteredOrders.length === 0}
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E2E8F0] bg-white text-xs font-bold text-[#3B556E] hover:text-[#11253E] hover:bg-[#F4F6F9] cursor-pointer disabled:opacity-40"
                    >
                        {allFilteredExpanded ? (
                            <>
                                <ChevronsDownUp className="w-3.5 h-3.5" />
                                <span>Collapse All</span>
                            </>
                        ) : (
                            <>
                                <ChevronsUpDown className="w-3.5 h-3.5" />
                                <span>Expand All</span>
                            </>
                        )}
                    </button>

                    <button
                        type="button"
                        onClick={fetchCartonTodos}
                        disabled={loading}
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E2E8F0] bg-white text-xs font-bold text-[#036989] hover:bg-[#E4F3F7] cursor-pointer"
                        title="Sync & refresh open Carton checklists"
                    >
                        <RefreshCw
                            className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
                        />
                        <span>Sync</span>
                    </button>
                </div>
            </div>

            {error && (
                <div className="rounded-xl border border-[#F5C2B8] bg-[#FCEAE6] px-4 py-3 text-xs font-semibold text-[#8D2F18] flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{error}</span>
                </div>
            )}

            {loading ? (
                <div className="flex flex-col items-center justify-center py-20 gap-3 text-[#718A9E]">
                    <Loader2 className="w-7 h-7 animate-spin text-[#036989]" />
                    <p className="text-xs font-bold uppercase tracking-wider">
                        Loading Open Carton Production Checklists...
                    </p>
                </div>
            ) : filteredOrders.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#CBD5E1] bg-white p-12 text-center space-y-2">
                    <CheckCircle2 className="w-9 h-9 text-[#14804A] mx-auto" />
                    <p className="text-sm font-bold text-[#11253E]">
                        No matching open Carton orders
                    </p>
                    <p className="text-xs text-[#718A9E]">
                        {searchQuery || statusFilter !== 'ALL'
                            ? 'Try clearing your search or status filter.'
                            : 'All Carton orders are currently closed or delivered.'}
                    </p>
                </div>
            ) : (
                <div className="space-y-3">
                    {filteredOrders.map((hydrated) => (
                        <CartonOrderCard
                            key={hydrated.order.id}
                            hydrated={hydrated}
                            lookups={lookups}
                            expanded={expandedIds.has(hydrated.order.id)}
                            onToggleExpand={() => toggleExpand(hydrated.order.id)}
                            savingStepId={savingStepId}
                            onPatchStep={handlePatchStep}
                        />
                    ))}
                </div>
            )}
        </div>
    );
}
