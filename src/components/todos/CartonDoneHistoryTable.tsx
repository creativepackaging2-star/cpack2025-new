'use client';

import {
    CompletedCartonTaskHistoryItem,
    formatDisplayDate,
} from '@/utils/cartonTodoWorkflow';
import { CartonStatusBadge } from './CartonUiPrimitives';
import { ExternalLink, Eye } from 'lucide-react';

export function CartonDoneHistoryTable({
    items,
    onInspectItem,
}: {
    items: CompletedCartonTaskHistoryItem[];
    onInspectItem: (item: CompletedCartonTaskHistoryItem) => void;
}) {
    if (items.length === 0) {
        return (
            <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-white p-10 text-center text-xs font-semibold text-[#718A9E]">
                No completed Carton tasks recorded yet.
            </div>
        );
    }

    return (
        <div className="rounded-xl border border-[#E2E8F0] bg-white shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                    <thead>
                        <tr className="border-b border-[#E2E8F0] bg-[#F0F4F8] text-[10px] font-bold uppercase tracking-wider text-[#3B556E]">
                            <th className="py-2 px-3">Product</th>
                            <th className="py-2 px-2.5">Order Number</th>
                            <th className="py-2 px-2.5">Process</th>
                            <th className="py-2 px-2.5">Completion Status</th>
                            <th className="py-2 px-2.5">Vendor / Source</th>
                            <th className="py-2 px-2.5">File</th>
                            <th className="py-2 px-2.5">Completion Date</th>
                            <th className="py-2 px-3 text-right">Details</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EDF2F7]">
                        {items.map((item) => {
                            const m = item.step.meta || {};
                            const file = m.approvalFile || m.attachment;
                            return (
                                <tr
                                    key={item.step.id}
                                    className="hover:bg-[#F4F6F9] transition-colors"
                                >
                                    <td
                                        className="py-2 px-3 font-bold text-[#11253E] max-w-[210px] truncate"
                                        title={item.order.product_name}
                                    >
                                        {item.order.product_name}
                                    </td>
                                    <td className="py-2 px-2.5 font-mono text-[11px] font-semibold text-[#3B556E] whitespace-nowrap">
                                        {item.order.order_id}
                                    </td>
                                    <td className="py-2 px-2.5 font-bold text-[#024B62] whitespace-nowrap">
                                        {item.processLabel}
                                    </td>
                                    <td className="py-2 px-2.5 whitespace-nowrap">
                                        <CartonStatusBadge status={item.completionStatus} />
                                    </td>
                                    <td className="py-2 px-2.5 text-[#3B556E] max-w-[160px] truncate">
                                        {item.vendor || '—'}
                                    </td>
                                    <td className="py-2 px-2.5 whitespace-nowrap">
                                        {file ? (
                                            <a
                                                href={file.url}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="inline-flex items-center gap-1 font-bold text-[#036989] hover:underline text-[11px]"
                                            >
                                                <span>Open</span>
                                                <ExternalLink className="w-3 h-3" />
                                            </a>
                                        ) : (
                                            <span className="text-[#718A9E]">—</span>
                                        )}
                                    </td>
                                    <td className="py-2 px-2.5 text-[#3B556E] whitespace-nowrap font-medium">
                                        {formatDisplayDate(item.completionDate)}
                                    </td>
                                    <td className="py-2 px-3 text-right whitespace-nowrap">
                                        <button
                                            type="button"
                                            onClick={() => onInspectItem(item)}
                                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#CBD5E1] bg-white text-[11px] font-bold text-[#3B556E] hover:text-[#11253E] cursor-pointer"
                                        >
                                            <Eye className="w-3 h-3" />
                                            <span>View</span>
                                        </button>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        </div>
    );
}
