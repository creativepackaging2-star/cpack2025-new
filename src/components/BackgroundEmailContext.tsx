'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, AlertCircle, Loader2, X, Mail, ExternalLink } from 'lucide-react';
import type { EmailLogType, EmailLogStatus } from '@/utils/emailLogStore';

export interface TrackedEmailJob {
    logId: string | null;
    title: string;
    emailType: EmailLogType;
    recipientsCount: number;
    status: EmailLogStatus;
    fileSizeLabel?: string;
    deliveryMethod?: string;
    errorMessage?: string;
    startedAt: number;
}

interface BackgroundEmailContextValue {
    jobs: TrackedEmailJob[];
    trackEmailJob: (job: {
        logId: string | null;
        title: string;
        emailType: EmailLogType;
        recipientsCount: number;
    }) => void;
    dismissJob: (key: string) => void;
}

const BackgroundEmailContext = createContext<BackgroundEmailContextValue>({
    jobs: [],
    trackEmailJob: () => {},
    dismissJob: () => {},
});

export function useBackgroundEmail() {
    return useContext(BackgroundEmailContext);
}

const MAX_POLL_MS = 90_000;

export function BackgroundEmailProvider({ children }: { children: React.ReactNode }) {
    const [jobs, setJobs] = useState<(TrackedEmailJob & { localKey: string })[]>([]);

    const trackEmailJob = useCallback(
        (input: { logId: string | null; title: string; emailType: EmailLogType; recipientsCount: number }) => {
            const localKey = input.logId || `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
            setJobs((prev) => [
                {
                    localKey,
                    logId: input.logId,
                    title: input.title,
                    emailType: input.emailType,
                    recipientsCount: input.recipientsCount,
                    status: 'sending',
                    startedAt: Date.now(),
                },
                ...prev.slice(0, 4),
            ]);
        },
        []
    );

    const dismissJob = useCallback((localKey: string) => {
        setJobs((prev) => prev.filter((j) => j.localKey !== localKey));
    }, []);

    // Poll only while at least one tracked job is in 'sending' state
    const hasPending = jobs.some((j) => j.status === 'sending' && j.logId);

    useEffect(() => {
        if (!hasPending) return;

        const poll = async () => {
            const pendingJobs = jobs.filter((j) => j.status === 'sending' && j.logId);
            if (pendingJobs.length === 0) return;

            const updates = await Promise.all(
                pendingJobs.map(async (job) => {
                    if (Date.now() - job.startedAt > MAX_POLL_MS) {
                        return {
                            localKey: job.localKey,
                            status: 'failed' as EmailLogStatus,
                            errorMessage: 'Timed out waiting for status. Check Emails Log.',
                        };
                    }
                    try {
                        const res = await fetch(`/api/email-logs?id=${encodeURIComponent(job.logId!)}`);
                        if (!res.ok) return null;
                        const data = await res.json();
                        const log = data?.log;
                        if (!log || log.status === 'sending') return null;
                        return {
                            localKey: job.localKey,
                            status: log.status as EmailLogStatus,
                            fileSizeLabel: log.fileSizeLabel as string | undefined,
                            deliveryMethod: log.deliveryMethod as string | undefined,
                            errorMessage: log.errorMessage as string | undefined,
                        };
                    } catch {
                        return null;
                    }
                })
            );

            const patchMap = new Map(
                updates.filter((u): u is NonNullable<typeof u> => u !== null).map((u) => [u.localKey, u])
            );
            if (patchMap.size === 0) return;

            setJobs((prev) =>
                prev.map((j) => {
                    const patch = patchMap.get(j.localKey);
                    return patch ? { ...j, ...patch } : j;
                })
            );
        };

        const interval = setInterval(poll, 2000);
        return () => clearInterval(interval);
    }, [hasPending, jobs]);

    // Auto-dismiss completed 'sent' toasts after 5 seconds
    useEffect(() => {
        const sentJobs = jobs.filter((j) => j.status === 'sent');
        if (sentJobs.length === 0) return;
        const timers = sentJobs.map((j) =>
            setTimeout(() => {
                dismissJob(j.localKey);
            }, 5000)
        );
        return () => timers.forEach(clearTimeout);
    }, [jobs, dismissJob]);

    const typeLabel = (t: EmailLogType) =>
        t === 'artwork' ? 'Artwork' : t === 'invoice' ? 'Invoice' : 'Label';

    return (
        <BackgroundEmailContext.Provider value={{ jobs, trackEmailJob, dismissJob }}>
            {children}

            {jobs.length > 0 && (
                <div className="fixed bottom-4 right-4 z-[120] flex flex-col gap-2 w-[330px] max-w-[calc(100vw-2rem)]">
                    {jobs.map((job) => {
                        const isAuthErr = Boolean(
                            job.errorMessage &&
                                (job.errorMessage.includes('535') ||
                                    /invalid login|badcredentials|username and password/i.test(job.errorMessage))
                        );

                        return (
                            <div
                                key={job.localKey}
                                className={`rounded-2xl border shadow-xl px-4 py-3 text-xs transition-all animate-in slide-in-from-bottom-2 bg-white ${
                                    job.status === 'sent'
                                        ? 'border-emerald-200'
                                        : job.status === 'failed'
                                        ? 'border-rose-200'
                                        : 'border-indigo-200'
                                }`}
                            >
                                <div className="flex items-start gap-2.5">
                                    <div className="mt-0.5 shrink-0">
                                        {job.status === 'sending' && (
                                            <Loader2 className="w-4 h-4 text-indigo-600 animate-spin" />
                                        )}
                                        {job.status === 'sent' && (
                                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                                        )}
                                        {job.status === 'failed' && (
                                            <AlertCircle className="w-4 h-4 text-rose-600" />
                                        )}
                                    </div>

                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="font-bold text-slate-900 truncate">
                                                {typeLabel(job.emailType)} • {job.title}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => dismissJob(job.localKey)}
                                                className="text-slate-400 hover:text-slate-700 p-0.5 shrink-0"
                                                aria-label="Dismiss notification"
                                            >
                                                <X className="w-3.5 h-3.5" />
                                            </button>
                                        </div>

                                        <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                                            {job.status === 'sending' &&
                                                `Sending in background to ${job.recipientsCount} recipient${job.recipientsCount === 1 ? '' : 's'}...`}
                                            {job.status === 'sent' &&
                                                `Sent to ${job.recipientsCount} recipient${job.recipientsCount === 1 ? '' : 's'}${
                                                    job.deliveryMethod === 'download-link' && job.fileSizeLabel
                                                        ? ` via download link (${job.fileSizeLabel})`
                                                        : ''
                                                }`}
                                            {job.status === 'failed' &&
                                                (job.errorMessage || 'Failed to send email.')}
                                        </p>

                                        <div className="flex items-center gap-3 mt-1.5">
                                            <Link
                                                href="/email-logs"
                                                className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 hover:text-indigo-800"
                                            >
                                                <Mail className="w-3 h-3" />
                                                Emails Log
                                                <ExternalLink className="w-2.5 h-2.5" />
                                            </Link>
                                            {isAuthErr && (
                                                <Link
                                                    href="/settings"
                                                    className="text-[11px] font-bold text-rose-700 hover:underline"
                                                >
                                                    Fix Password →
                                                </Link>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </BackgroundEmailContext.Provider>
    );
}
