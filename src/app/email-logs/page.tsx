'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Mail,
    RefreshCw,
    Search,
    CheckCircle2,
    XCircle,
    Loader2,
    Paperclip,
    Download,
    Clock,
    AlertTriangle,
} from 'lucide-react';
import type { EmailLogRecord, EmailLogStatus, EmailLogType } from '@/utils/emailLogStore';

const STALE_SENDING_MS = 180_000;

function formatISTDate(iso?: string): { date: string; time: string } {
    if (!iso) return { date: '-', time: '' };
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return { date: '-', time: '' };

    const dateParts = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
    }).formatToParts(dt);
    const day = dateParts.find((p) => p.type === 'day')?.value || '01';
    const month = dateParts.find((p) => p.type === 'month')?.value || '01';
    const year = dateParts.find((p) => p.type === 'year')?.value || '2026';

    const time = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
    }).format(dt);

    return { date: `${day}-${month}-${year}`, time };
}

function getEffectiveStatus(log: EmailLogRecord): EmailLogStatus {
    if (log.status === 'sending') {
        const ageMs = Date.now() - new Date(log.createdAt).getTime();
        if (Number.isFinite(ageMs) && ageMs > STALE_SENDING_MS) {
            return 'failed';
        }
    }
    return log.status;
}

function formatRecipientName(raw: string): string {
    const cleaned = String(raw || '').trim();
    if (!cleaned) return '';
    const displayMatch = cleaned.match(/^([^<]+)<[^>]+>$/);
    if (displayMatch && displayMatch[1]?.trim()) {
        return displayMatch[1].trim();
    }
    const localPart = cleaned.split('@')[0] || cleaned;
    return localPart
        .split(/[._-]+/)
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
        .join(' ');
}

function formatAttachmentChip(log: EmailLogRecord): string {
    let name = String(log.attachmentName || '').trim();
    if (!name) return '';
    // Avoid repeating invoice numbers inside legacy multi-PDF labels like "2 PDFs (S-2627-1072, S-2627-1071)"
    if (log.emailType === 'invoice' && log.referenceId && /^\d+\s+PDFs\s*\(/i.test(name)) {
        name = name.replace(/\s*\([^)]*\)\s*$/, '').trim();
    }
    return log.fileSizeLabel ? `${name} (${log.fileSizeLabel})` : name;
}

function getLogInvoiceRef(log: EmailLogRecord): string {
    if (log.emailType !== 'invoice') return '';
    if (log.referenceId) return log.referenceId;
    const matches = `${log.itemTitle || ''} ${log.subject || ''}`.match(/[A-Z]-\d{4}-\d+/g);
    return matches ? Array.from(new Set(matches)).join(', ') : '';
}

function typeBadge(emailType: EmailLogType) {
    if (emailType === 'artwork') {
        return {
            label: 'Artwork',
            cls: 'bg-indigo-50 text-indigo-700 border-indigo-200',
        };
    }
    if (emailType === 'invoice') {
        return {
            label: 'Invoice & COAs',
            cls: 'bg-amber-50 text-amber-800 border-amber-200',
        };
    }
    return {
        label: 'Delivery Label',
        cls: 'bg-cyan-50 text-cyan-800 border-cyan-200',
    };
}

export default function EmailLogsPage() {
    const [logs, setLogs] = useState<EmailLogRecord[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [statusFilter, setStatusFilter] = useState<'all' | EmailLogStatus>('all');
    const [typeFilter, setTypeFilter] = useState<'all' | EmailLogType>('all');

    const fetchLogs = useCallback(async (isManual = false) => {
        if (isManual) setRefreshing(true);
        try {
            const res = await fetch('/api/email-logs?limit=300', { cache: 'no-store' });
            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.error || 'Failed to load email logs.');
            }
            setLogs(Array.isArray(data.logs) ? data.logs : []);
            setError(null);
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : 'Failed to load email logs.';
            setError(msg);
        } finally {
            setLoading(false);
            if (isManual) setRefreshing(false);
        }
    }, []);

    useEffect(() => {
        fetchLogs();
    }, [fetchLogs]);

    // Auto-poll while any email is actively sending in background
    const hasActiveSending = useMemo(
        () => logs.some((l) => getEffectiveStatus(l) === 'sending'),
        [logs]
    );

    useEffect(() => {
        if (!hasActiveSending) return;
        const timer = setInterval(() => {
            fetchLogs(false);
        }, 2500);
        return () => clearInterval(timer);
    }, [hasActiveSending, fetchLogs]);

    const counts = useMemo(() => {
        let sent = 0;
        let sending = 0;
        let failed = 0;
        for (const l of logs) {
            const st = getEffectiveStatus(l);
            if (st === 'sent') sent++;
            else if (st === 'sending') sending++;
            else failed++;
        }
        return { total: logs.length, sent, sending, failed };
    }, [logs]);

    const filteredLogs = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return logs.filter((log) => {
            const st = getEffectiveStatus(log);
            if (statusFilter !== 'all' && st !== statusFilter) return false;
            if (typeFilter !== 'all' && log.emailType !== typeFilter) return false;
            if (!q) return true;

            const haystack = [
                log.itemTitle,
                ...(log.productNames || []),
                log.referenceId || '',
                log.subject,
                log.attachmentName || '',
                log.senderEmail || '',
                log.errorMessage || '',
                ...(log.recipients || []),
                ...(log.recipients || []).map(formatRecipientName),
            ]
                .join(' ')
                .toLowerCase();
            return haystack.includes(q);
        });
    }, [logs, searchQuery, statusFilter, typeFilter]);

    return (
        <div className="space-y-5">
            {/* Page Header Card */}
            <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 sm:p-5 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <div className="h-10 w-10 rounded-xl bg-[#4F46E5] flex items-center justify-center shadow-xs text-white">
                            <Mail className="w-5 h-5" />
                        </div>
                        <div>
                            <div className="flex items-center gap-2.5 flex-wrap">
                                <h1 className="text-lg font-black text-[#11253E] tracking-tight">Emails Log</h1>
                                <span className="text-xs font-bold text-[#3B556E] bg-[#F4F6F9] border border-[#E2E8F0] px-2.5 py-0.5 rounded-full tabular-nums">
                                    {counts.total} Total
                                </span>
                                {counts.sending > 0 && (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 rounded-full">
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                        {counts.sending} Sending Live
                                    </span>
                                )}
                            </div>
                            <p className="text-xs text-[#64748B] mt-0.5">
                                Track all Artwork, Invoice &amp; COA, and Delivery Label emails dispatched from the portal
                            </p>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={() => fetchLogs(true)}
                        disabled={refreshing}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E2E8F0] bg-white hover:bg-[#F4F6F9] text-xs font-bold text-[#11253E] transition cursor-pointer disabled:opacity-60"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                        Refresh
                    </button>
                </div>

                {/* Filters Row */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                        {/* Status Filter Tabs */}
                        <div className="inline-flex items-center gap-1 bg-[#F4F6F9] p-1 rounded-xl border border-[#E2E8F0]">
                            {(
                                [
                                    { key: 'all', label: `All (${counts.total})` },
                                    { key: 'sent', label: `Sent (${counts.sent})` },
                                    { key: 'sending', label: `Sending (${counts.sending})` },
                                    { key: 'failed', label: `Failed (${counts.failed})` },
                                ] as const
                            ).map((tab) => (
                                <button
                                    key={tab.key}
                                    type="button"
                                    onClick={() => setStatusFilter(tab.key)}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer tabular-nums ${
                                        statusFilter === tab.key
                                            ? 'bg-white text-[#11253E] shadow-xs border border-[#E2E8F0]'
                                            : 'text-[#475569] hover:text-[#11253E]'
                                    }`}
                                >
                                    {tab.label}
                                </button>
                            ))}
                        </div>

                        {/* Type Filter */}
                        <div className="inline-flex items-center gap-1 bg-[#F4F6F9] p-1 rounded-xl border border-[#E2E8F0]">
                            {(
                                [
                                    { key: 'all', label: 'All Types' },
                                    { key: 'artwork', label: 'Artwork' },
                                    { key: 'invoice', label: 'Invoices' },
                                    { key: 'delivery_label', label: 'Labels' },
                                ] as const
                            ).map((tab) => (
                                <button
                                    key={tab.key}
                                    type="button"
                                    onClick={() => setTypeFilter(tab.key)}
                                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                                        typeFilter === tab.key
                                            ? 'bg-white text-[#036989] shadow-xs border border-[#E2E8F0]'
                                            : 'text-[#475569] hover:text-[#11253E]'
                                    }`}
                                >
                                    {tab.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Search */}
                    <div className="relative w-full sm:w-72">
                        <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Search recipient, item, subject..."
                            className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-[#E2E8F0] rounded-xl text-[#11253E] placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#036989]/20 focus:border-[#036989]"
                        />
                    </div>
                </div>
            </div>

            {/* Error State */}
            {error && (
                <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-center gap-2.5 text-xs font-semibold text-rose-800">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>{error}</span>
                </div>
            )}

            {/* Table Card */}
            <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-xs overflow-hidden">
                {loading ? (
                    <div className="p-12 flex flex-col items-center justify-center gap-2 text-xs font-semibold text-[#475569]">
                        <Loader2 className="w-6 h-6 animate-spin text-[#4F46E5]" />
                        <span>Loading email logs...</span>
                    </div>
                ) : filteredLogs.length === 0 ? (
                    <div className="p-12 text-center space-y-2">
                        <Mail className="w-8 h-8 text-[#94A3B8] mx-auto" />
                        <p className="text-sm font-bold text-[#11253E]">No matching emails found</p>
                        <p className="text-xs text-[#64748B]">
                            {logs.length === 0
                                ? 'Emails sent from Artwork Approval, Sales Invoices, or Delivery Labels will appear here automatically.'
                                : 'Try clearing your search or status filter.'}
                        </p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                            <thead>
                                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-extrabold uppercase tracking-wider text-[#475569]">
                                    <th className="py-2.5 px-3.5 whitespace-nowrap">Date &amp; Time</th>
                                    <th className="py-2.5 px-3 whitespace-nowrap">Type</th>
                                    <th className="py-2.5 px-3.5">Product / Details</th>
                                    <th className="py-2.5 px-3.5">Sent To</th>
                                    <th className="py-2.5 px-3.5 whitespace-nowrap">Status</th>
                                    <th className="py-2.5 px-3.5 whitespace-nowrap">Sent From</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[#E2E8F0] text-xs">
                                {filteredLogs.map((log) => {
                                    const effStatus = getEffectiveStatus(log);
                                    const queuedDt = formatISTDate(log.createdAt);
                                    const completedDt = log.sentAt ? formatISTDate(log.sentAt) : null;
                                    const badge = typeBadge(log.emailType);
                                    const isTimedOutSending = log.status === 'sending' && effStatus === 'failed';
                                    const invoiceRef = getLogInvoiceRef(log);
                                    const rawHeadline =
                                        log.productNames && log.productNames.length > 0
                                            ? log.productNames.join(', ')
                                            : log.itemTitle;
                                    const productHeadline =
                                        log.emailType === 'invoice' &&
                                        invoiceRef &&
                                        (!log.productNames || log.productNames.length === 0)
                                            ? rawHeadline
                                                  .replace(
                                                      new RegExp(
                                                          `^${invoiceRef.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[-–•]\\s*`,
                                                          'i'
                                                      ),
                                                      ''
                                                  )
                                                  .trim() || rawHeadline
                                            : rawHeadline;
                                    const attachmentLabel = formatAttachmentChip(log);
                                    const visibleRecipients = log.recipients.slice(0, 4);
                                    const extraRecipientCount = Math.max(0, log.recipients.length - 4);

                                    return (
                                        <tr key={log.id} className="hover:bg-[#F8FAFC]/80 transition-colors align-middle">
                                            {/* Date & Time (Max 2 lines) */}
                                            <td
                                                className="py-2.5 px-3.5 whitespace-nowrap tabular-nums"
                                                title={
                                                    completedDt && effStatus === 'sent'
                                                        ? `Sent at ${queuedDt.time}, delivered ${completedDt.time}`
                                                        : queuedDt.time
                                                }
                                            >
                                                <div className="font-bold text-[#11253E] leading-tight">{queuedDt.date}</div>
                                                <div className="text-[11px] text-[#475569] mt-0.5 flex items-center gap-1 leading-tight">
                                                    <Clock className="w-3 h-3 text-[#64748B]" />
                                                    <span>{queuedDt.time}</span>
                                                </div>
                                            </td>

                                            {/* Type */}
                                            <td className="py-2.5 px-3 whitespace-nowrap">
                                                <span
                                                    className={`inline-flex items-center px-2.5 py-0.5 rounded-lg border text-[11px] font-bold ${badge.cls}`}
                                                >
                                                    {badge.label}
                                                </span>
                                            </td>

                                            {/* Product / Reference (Strictly 2 lines max) */}
                                            <td className="py-2.5 px-3.5 max-w-md" title={log.subject || productHeadline}>
                                                <div className="font-bold text-[#11253E] truncate leading-tight">
                                                    {productHeadline}
                                                </div>
                                                <div className="mt-1 flex items-center gap-1.5 min-w-0 leading-tight">
                                                    {invoiceRef && (
                                                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-300 text-xs font-extrabold tracking-tight text-indigo-800 tabular-nums truncate max-w-[340px]" title={invoiceRef}>
                                                            {invoiceRef}
                                                        </span>
                                                    )}
                                                    {log.emailType !== 'invoice' && attachmentLabel && (
                                                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#F1F5F9] border border-[#E2E8F0] text-[10px] font-semibold text-[#334155] truncate max-w-[240px]" title={attachmentLabel}>
                                                            <Paperclip className="w-2.5 h-2.5 text-[#64748B] shrink-0" />
                                                            <span className="truncate">{attachmentLabel}</span>
                                                        </span>
                                                    )}
                                                    {log.deliveryMethod === 'download-link' && log.downloadUrl && (
                                                        <a
                                                            href={log.downloadUrl}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-blue-50 border border-blue-200 text-[10px] font-bold text-blue-700 hover:bg-blue-100 shrink-0"
                                                        >
                                                            <Download className="w-2.5 h-2.5" />
                                                            Link
                                                        </a>
                                                    )}
                                                </div>
                                            </td>

                                            {/* Recipients — Names only, max 2 lines */}
                                            <td
                                                className="py-2.5 px-3.5 max-w-[270px]"
                                                title={log.recipients.join(', ')}
                                            >
                                                {log.recipients.length > 0 ? (
                                                    <div className="flex flex-wrap items-center gap-1 max-h-[44px] overflow-hidden">
                                                        {visibleRecipients.map((email, i) => (
                                                            <span
                                                                key={`${log.id}-${email}-${i}`}
                                                                title={email}
                                                                className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#F8FAFC] border border-[#E2E8F0] text-[11px] font-semibold text-[#1E293B] whitespace-nowrap"
                                                            >
                                                                {formatRecipientName(email)}
                                                            </span>
                                                        ))}
                                                        {extraRecipientCount > 0 && (
                                                            <span
                                                                title={log.recipients.slice(4).join(', ')}
                                                                className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[10px] font-bold text-[#475569] whitespace-nowrap"
                                                            >
                                                                +{extraRecipientCount}
                                                            </span>
                                                        )}
                                                    </div>
                                                ) : (
                                                    <span className="text-[11px] text-[#64748B]">-</span>
                                                )}
                                            </td>

                                            {/* Status */}
                                            <td className="py-2.5 px-3.5 whitespace-nowrap">
                                                {effStatus === 'sent' && (
                                                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-extrabold">
                                                        <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                                        Sent
                                                    </span>
                                                )}
                                                {effStatus === 'sending' && (
                                                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-800 text-[11px] font-extrabold">
                                                        <Loader2 className="w-3 h-3 text-indigo-600 animate-spin" />
                                                        Sending...
                                                    </span>
                                                )}
                                                {effStatus === 'failed' && (
                                                    <div className="max-w-[180px]" title={log.errorMessage || 'Background send timed out'}>
                                                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-extrabold">
                                                            <XCircle className="w-3 h-3 text-rose-600" />
                                                            {isTimedOutSending ? 'Timed Out' : 'Failed'}
                                                        </span>
                                                        {log.errorMessage && (
                                                            <p className="text-[10px] text-rose-700 font-medium truncate mt-0.5">
                                                                {log.errorMessage}
                                                            </p>
                                                        )}
                                                    </div>
                                                )}
                                            </td>

                                            {/* From */}
                                            <td className="py-2.5 px-3.5 whitespace-nowrap">
                                                <div className="text-[11px] font-semibold text-[#334155]">
                                                    {log.senderEmail || '-'}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    );
}
