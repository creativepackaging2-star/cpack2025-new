'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    CARTON_SECTION_META,
    CartonChecklistCapabilities,
    CartonOrderRecord,
    CartonSectionKey,
    CartonStepRow,
    CompletedCartonTaskHistoryItem,
    HydratedCartonOrder,
    computeOrderChecklistSummary,
    evaluateCartonCapabilities,
    extractStepVendor,
    isTerminalCartonStep,
    resolveProcessDisplayStatus,
} from '@/utils/cartonTodoWorkflow';
import {
    CartonProcessTables,
    ProcessTaskRowItem,
} from './CartonProcessTables';
import { CartonProductCompactView } from './CartonProductCompactView';
import { CartonDoneHistoryTable } from './CartonDoneHistoryTable';
import {
    CartonLookups,
    CartonTaskActionModal,
    StepPatchFn,
} from './CartonTaskActionModal';
import {
    AlertCircle,
    CheckCircle2,
    LayoutGrid,
    ListChecks,
    Loader2,
    RefreshCw,
    Search,
} from 'lucide-react';

type ViewMode = 'PROCESS' | 'PRODUCT';
type TabMode = 'PENDING' | 'DONE';

export function CartonTodoDashboard() {
    const [orders, setOrders] = useState<HydratedCartonOrder[]>([]);
    const [completedHistory, setCompletedHistory] = useState<
        CompletedCartonTaskHistoryItem[]
    >([]);
    const [lookups, setLookups] = useState<CartonLookups>({
        printers: [],
        paperVendors: [],
        warehouses: [],
    });
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    // Default: PROCESS-WISE view + PENDING tab
    const [viewMode, setViewMode] = useState<ViewMode>('PROCESS');
    const [statusTab, setStatusTab] = useState<TabMode>('PENDING');
    const [processFilter, setProcessFilter] = useState<'ALL' | CartonSectionKey>('ALL');
    const [stageFilter, setStageFilter] = useState<string>('ALL');
    const [searchQuery, setSearchQuery] = useState('');

    const [savingStepId, setSavingStepId] = useState<number | null>(null);
    const [modalTarget, setModalTarget] = useState<{
        order: CartonOrderRecord;
        capabilities: CartonChecklistCapabilities;
        step: CartonStepRow;
    } | null>(null);

    const fetchCartonTodos = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await fetch('/api/todos/carton', { cache: 'no-store' });
            const payload = await res.json();
            if (!res.ok) {
                throw new Error(payload?.error || 'Failed to load Carton tasks');
            }
            setOrders(payload.orders || []);
            setCompletedHistory(payload.completedHistory || []);
            setLookups(
                payload.lookups || { printers: [], paperVendors: [], warehouses: [] }
            );
        } catch (err: unknown) {
            setError(
                err instanceof Error ? err.message : 'Error loading Carton To-Do tasks'
            );
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchCartonTodos();
    }, [fetchCartonTodos]);

    const handlePatchStep: StepPatchFn = useCallback(
        async (step, patchMeta, options) => {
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
                        done: options?.done,
                    }),
                });
                const payload = await res.json();
                if (!res.ok) {
                    throw new Error(payload?.error || 'Failed to update task');
                }
                const updatedStep: CartonStepRow = payload.step;

                // Update open orders list and sync modal if still open
                let matchedOrder: HydratedCartonOrder | undefined;
                setOrders((prev) =>
                    prev.map((item) => {
                        if (item.order.id !== updatedStep.order_id) return item;
                        const nextSteps = item.steps.map((s) =>
                            s.id === updatedStep.id ? updatedStep : s
                        );
                        const nextItem = {
                            ...item,
                            steps: nextSteps,
                            summary: computeOrderChecklistSummary(nextSteps),
                        };
                        matchedOrder = nextItem;
                        return nextItem;
                    })
                );

                setModalTarget((prev) =>
                    prev && prev.step.id === updatedStep.id
                        ? { ...prev, step: updatedStep }
                        : prev
                );

                // Update completedHistory in real-time so task moves immediately between PENDING <-> DONE
                setCompletedHistory((prev) => {
                    const isNowDone = isTerminalCartonStep(updatedStep);
                    const filtered = prev.filter((h) => h.step.id !== updatedStep.id);
                    if (!isNowDone) return filtered;

                    const orderRecord =
                        matchedOrder?.order ||
                        prev.find((h) => h.step.id === updatedStep.id)?.order ||
                        orders.find((o) => o.order.id === updatedStep.order_id)?.order;
                    if (!orderRecord) return filtered;

                    const def = CARTON_SECTION_META[updatedStep.task_key];
                    const m = updatedStep.meta || {};
                    const newHist: CompletedCartonTaskHistoryItem = {
                        step: updatedStep,
                        order: orderRecord,
                        processLabel: def?.title || updatedStep.label,
                        completionStatus: resolveProcessDisplayStatus(updatedStep),
                        vendor: extractStepVendor(updatedStep, orderRecord),
                        completionDate:
                            m.completedAt ||
                            m.receivedAt ||
                            m.transfer?.completedAt ||
                            m.savedAt ||
                            updatedStep.updated_at ||
                            new Date().toISOString(),
                    };
                    return [newHist, ...filtered];
                });

                return true;
            } catch (err: unknown) {
                setError(err instanceof Error ? err.message : 'Failed to save changes');
                return false;
            } finally {
                setSavingStepId(null);
            }
        },
        [orders]
    );

    // Flatten pending tasks across all open Carton orders for Process-Wise View
    const allPendingRows = useMemo<ProcessTaskRowItem[]>(() => {
        const list: ProcessTaskRowItem[] = [];
        orders.forEach((hydrated) => {
            hydrated.steps.forEach((step) => {
                if (!isTerminalCartonStep(step)) {
                    list.push({
                        order: hydrated.order,
                        capabilities: hydrated.capabilities,
                        step,
                        displayStatus: resolveProcessDisplayStatus(step),
                    });
                }
            });
        });
        return list;
    }, [orders]);

    const availableStages = useMemo(() => {
        const set = new Set<string>();
        allPendingRows.forEach((r) => set.add(r.displayStatus));
        return Array.from(set).sort();
    }, [allPendingRows]);

    const filteredPendingByProcess = useMemo(() => {
        const map = new Map<CartonSectionKey, ProcessTaskRowItem[]>();
        const q = searchQuery.trim().toLowerCase();

        allPendingRows.forEach((item) => {
            if (processFilter !== 'ALL' && item.step.task_key !== processFilter) return;
            if (stageFilter !== 'ALL' && item.displayStatus !== stageFilter) return;
            if (q) {
                const vendor = extractStepVendor(item.step, item.order);
                const hay = [
                    item.order.product_name,
                    item.order.order_id,
                    item.order.customer_name,
                    vendor,
                    item.displayStatus,
                    CARTON_SECTION_META[item.step.task_key]?.title,
                ]
                    .filter(Boolean)
                    .join(' ')
                    .toLowerCase();
                if (!hay.includes(q)) return;
            }
            const arr = map.get(item.step.task_key) || [];
            arr.push(item);
            map.set(item.step.task_key, arr);
        });

        return map;
    }, [allPendingRows, processFilter, stageFilter, searchQuery]);

    const filteredProductOrders = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return orders.filter((item) => {
            if (q) {
                const hay = [
                    item.order.product_name,
                    item.order.order_id,
                    item.order.customer_name,
                    item.order.printer_name,
                ]
                    .filter(Boolean)
                    .join(' ')
                    .toLowerCase();
                if (!hay.includes(q)) return false;
            }
            if (processFilter !== 'ALL') {
                const hasProc = item.steps.some((s) => s.task_key === processFilter);
                if (!hasProc) return false;
            }
            return true;
        });
    }, [orders, searchQuery, processFilter]);

    const filteredDoneHistory = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return completedHistory.filter((item) => {
            if (processFilter !== 'ALL' && item.step.task_key !== processFilter) return false;
            if (stageFilter !== 'ALL' && item.completionStatus !== stageFilter) return false;
            if (q) {
                const hay = [
                    item.order.product_name,
                    item.order.order_id,
                    item.order.customer_name,
                    item.processLabel,
                    item.completionStatus,
                    item.vendor,
                ]
                    .filter(Boolean)
                    .join(' ')
                    .toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [completedHistory, processFilter, stageFilter, searchQuery]);

    return (
        <div className="space-y-3">
            {/* Compact Top Control Bar: View Toggle + Pending/Done Tabs + Search + Process/Status Filters */}
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-2.5 shadow-xs flex flex-wrap items-center justify-between gap-2.5">
                {/* Left: View Options & Pending/Done Tabs */}
                <div className="flex flex-wrap items-center gap-2">
                    {/* A. Process-Wise (Default) | B. Product-Wise */}
                    <div className="inline-flex items-center gap-1 rounded-lg bg-[#F4F6F9] p-1 border border-[#E2E8F0]">
                        <button
                            type="button"
                            onClick={() => setViewMode('PROCESS')}
                            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-extrabold transition-colors cursor-pointer ${
                                viewMode === 'PROCESS'
                                    ? 'bg-[#036989] text-white shadow-xs'
                                    : 'text-[#3B556E] hover:text-[#11253E]'
                            }`}
                        >
                            <ListChecks className="w-3.5 h-3.5" />
                            <span>Process-Wise</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setViewMode('PRODUCT')}
                            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-extrabold transition-colors cursor-pointer ${
                                viewMode === 'PRODUCT'
                                    ? 'bg-[#036989] text-white shadow-xs'
                                    : 'text-[#3B556E] hover:text-[#11253E]'
                            }`}
                        >
                            <LayoutGrid className="w-3.5 h-3.5" />
                            <span>Product-Wise</span>
                        </button>
                    </div>

                    {/* Pending | Done Tabs */}
                    <div className="inline-flex items-center gap-1 rounded-lg bg-[#F4F6F9] p-1 border border-[#E2E8F0]">
                        <button
                            type="button"
                            onClick={() => {
                                setStatusTab('PENDING');
                                setStageFilter('ALL');
                            }}
                            className={`px-3 py-1 rounded-md text-xs font-extrabold transition-colors cursor-pointer ${
                                statusTab === 'PENDING'
                                    ? 'bg-[#11253E] text-white shadow-xs'
                                    : 'text-[#3B556E] hover:text-[#11253E]'
                            }`}
                        >
                            PENDING ({allPendingRows.length})
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setStatusTab('DONE');
                                setStageFilter('ALL');
                            }}
                            className={`inline-flex items-center gap-1 px-3 py-1 rounded-md text-xs font-extrabold transition-colors cursor-pointer ${
                                statusTab === 'DONE'
                                    ? 'bg-[#14804A] text-white shadow-xs'
                                    : 'text-[#3B556E] hover:text-[#11253E]'
                            }`}
                        >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>DONE ({completedHistory.length})</span>
                        </button>
                    </div>
                </div>

                {/* Right: Search, Process Filter, Stage Filter, Sync */}
                <div className="flex flex-wrap items-center gap-2 flex-1 justify-end min-w-[260px]">
                    <select
                        aria-label="Filter by process"
                        value={processFilter}
                        onChange={(e) =>
                            setProcessFilter(e.target.value as 'ALL' | CartonSectionKey)
                        }
                        className="h-[34px] rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 text-xs font-bold text-[#11253E] focus:border-[#036989] focus:outline-none"
                    >
                        <option value="ALL">All Processes</option>
                        {Object.entries(CARTON_SECTION_META).map(([key, def]) => (
                            <option key={key} value={key}>
                                {def.title}
                            </option>
                        ))}
                    </select>

                    {statusTab === 'PENDING' && viewMode === 'PROCESS' && (
                        <select
                            aria-label="Filter by stage"
                            value={stageFilter}
                            onChange={(e) => setStageFilter(e.target.value)}
                            className="h-[34px] rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 text-xs font-bold text-[#11253E] focus:border-[#036989] focus:outline-none"
                        >
                            <option value="ALL">All Statuses</option>
                            {availableStages.map((st) => (
                                <option key={st} value={st}>
                                    {st}
                                </option>
                            ))}
                        </select>
                    )}

                    <div className="relative flex-1 max-w-[230px]">
                        <Search className="w-3.5 h-3.5 text-[#718A9E] absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Search product, order, vendor..."
                            className="w-full h-[34px] pl-8 pr-2.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#11253E] focus:bg-white focus:border-[#036989] focus:outline-none"
                        />
                    </div>

                    <button
                        type="button"
                        onClick={fetchCartonTodos}
                        disabled={loading}
                        className="h-[34px] inline-flex items-center gap-1 px-2.5 rounded-lg border border-[#E2E8F0] bg-white text-xs font-bold text-[#036989] hover:bg-[#E4F3F7] cursor-pointer"
                        title="Sync open Carton orders"
                    >
                        <RefreshCw
                            className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
                        />
                        <span>Sync</span>
                    </button>
                </div>
            </div>

            {error && (
                <div className="rounded-xl border border-[#F5C2B8] bg-[#FCEAE6] px-3.5 py-2.5 text-xs font-semibold text-[#8D2F18] flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{error}</span>
                </div>
            )}

            {loading ? (
                <div className="flex items-center justify-center py-16 gap-2.5 text-[#718A9E]">
                    <Loader2 className="w-5 h-5 animate-spin text-[#036989]" />
                    <span className="text-xs font-bold uppercase tracking-wider">
                        Loading Carton Production Tasks...
                    </span>
                </div>
            ) : viewMode === 'PRODUCT' ? (
                <CartonProductCompactView
                    orders={filteredProductOrders}
                    statusTab={statusTab}
                    onOpenTaskModal={(item) =>
                        setModalTarget({
                            order: item.order,
                            capabilities: item.capabilities,
                            step: item.step,
                        })
                    }
                />
            ) : statusTab === 'DONE' ? (
                <CartonDoneHistoryTable
                    items={filteredDoneHistory}
                    onInspectItem={(item) => {
                        const caps =
                            orders.find((o) => o.order.id === item.order.id)?.capabilities ||
                            evaluateCartonCapabilities(item.order);
                        setModalTarget({
                            order: item.order,
                            capabilities: caps,
                            step: item.step,
                        });
                    }}
                />
            ) : (
                <CartonProcessTables
                    rowsByProcess={filteredPendingByProcess}
                    savingStepId={savingStepId}
                    onPatchStep={handlePatchStep}
                    onOpenModal={(item) =>
                        setModalTarget({
                            order: item.order,
                            capabilities: item.capabilities,
                            step: item.step,
                        })
                    }
                />
            )}

            <CartonTaskActionModal
                target={modalTarget}
                lookups={lookups}
                saving={Boolean(modalTarget && savingStepId === modalTarget.step.id)}
                onPatch={handlePatchStep}
                onClose={() => setModalTarget(null)}
            />
        </div>
    );
}
