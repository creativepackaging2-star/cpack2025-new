import { after } from 'next/server';
import { supabase } from '@/utils/supabase/client';

const EMAIL_LOG_TX_TYPE = 'META';
const EMAIL_LOG_REFERENCE = 'EMAIL_LOG';

export type EmailLogType = 'artwork' | 'invoice' | 'delivery_label';
export type EmailLogStatus = 'sending' | 'sent' | 'failed';
export type EmailDeliveryMethod = 'attachment' | 'download-link' | 'none';

export interface EmailLogRecord {
    id: string;
    createdAt: string;
    sentAt?: string;
    emailType: EmailLogType;
    referenceId?: string;
    itemTitle: string;
    productNames?: string[];
    subject: string;
    recipients: string[];
    senderEmail?: string;
    attachmentName?: string;
    fileSizeBytes?: number;
    fileSizeLabel?: string;
    deliveryMethod?: EmailDeliveryMethod;
    downloadUrl?: string;
    status: EmailLogStatus;
    messageId?: string;
    errorMessage?: string;
}

export type CreateEmailLogInput = Omit<EmailLogRecord, 'id' | 'createdAt'>;
export type UpdateEmailLogPatch = Partial<Omit<EmailLogRecord, 'id' | 'createdAt' | 'emailType'>>;

function parseEmailLogRow(row: {
    id: string;
    created_at: string;
    notes: string | null;
}): EmailLogRecord | null {
    if (!row?.notes) return null;
    try {
        const parsed = JSON.parse(row.notes) as Partial<EmailLogRecord>;
        return {
            id: String(row.id),
            createdAt: parsed.createdAt || row.created_at,
            sentAt: parsed.sentAt,
            emailType: parsed.emailType || 'artwork',
            referenceId: parsed.referenceId,
            itemTitle: parsed.itemTitle || 'Untitled Email',
            productNames: Array.isArray(parsed.productNames) ? parsed.productNames : undefined,
            subject: parsed.subject || '',
            recipients: Array.isArray(parsed.recipients) ? parsed.recipients : [],
            senderEmail: parsed.senderEmail,
            attachmentName: parsed.attachmentName,
            fileSizeBytes: parsed.fileSizeBytes,
            fileSizeLabel: parsed.fileSizeLabel,
            deliveryMethod: parsed.deliveryMethod,
            downloadUrl: parsed.downloadUrl,
            status: parsed.status || 'sending',
            messageId: parsed.messageId,
            errorMessage: parsed.errorMessage,
        };
    } catch {
        return null;
    }
}

/** Inserts an initial email log row (typically status='sending') and returns its ID. */
export async function createEmailLog(input: CreateEmailLogInput): Promise<string | null> {
    try {
        const payload: Omit<EmailLogRecord, 'id'> = {
            ...input,
            createdAt: new Date().toISOString(),
        };

        const { data, error } = await supabase
            .from('paper_transactions')
            .insert([
                {
                    tx_type: EMAIL_LOG_TX_TYPE,
                    qty: 0,
                    reference: EMAIL_LOG_REFERENCE,
                    notes: JSON.stringify(payload),
                },
            ])
            .select('id')
            .single();

        if (error) {
            console.warn('Could not insert email log row:', error.message);
            return null;
        }
        return data?.id ? String(data.id) : null;
    } catch (err) {
        console.warn('Email log creation error:', err);
        return null;
    }
}

/** Merges status/delivery updates into an existing email log row. */
export async function updateEmailLog(logId: string | null | undefined, patch: UpdateEmailLogPatch): Promise<void> {
    if (!logId) return;
    try {
        const { data: existing, error: fetchErr } = await supabase
            .from('paper_transactions')
            .select('id, created_at, notes')
            .eq('id', logId)
            .maybeSingle();

        if (fetchErr || !existing) {
            console.warn('Email log lookup failed during update:', fetchErr?.message);
            return;
        }

        const prev = parseEmailLogRow(existing as { id: string; created_at: string; notes: string | null });
        const merged = {
            ...(prev || {}),
            ...patch,
        };

        const { error: updErr } = await supabase
            .from('paper_transactions')
            .update({ notes: JSON.stringify(merged) })
            .eq('id', logId);

        if (updErr) {
            console.warn('Could not update email log row:', updErr.message);
        }
    } catch (err) {
        console.warn('Email log update error:', err);
    }
}

export async function getEmailLogById(logId: string): Promise<EmailLogRecord | null> {
    const { data, error } = await supabase
        .from('paper_transactions')
        .select('id, created_at, notes')
        .eq('id', logId)
        .eq('tx_type', EMAIL_LOG_TX_TYPE)
        .eq('reference', EMAIL_LOG_REFERENCE)
        .maybeSingle();

    if (error || !data) return null;
    return parseEmailLogRow(data as { id: string; created_at: string; notes: string | null });
}

export async function listEmailLogs(limit = 250): Promise<EmailLogRecord[]> {
    const { data, error } = await supabase
        .from('paper_transactions')
        .select('id, created_at, notes')
        .eq('tx_type', EMAIL_LOG_TX_TYPE)
        .eq('reference', EMAIL_LOG_REFERENCE)
        .order('created_at', { ascending: false })
        .limit(limit);

    if (error) {
        throw new Error(`Failed to fetch email logs: ${error.message}`);
    }

    const records: EmailLogRecord[] = [];
    for (const row of data || []) {
        const parsed = parseEmailLogRow(row as { id: string; created_at: string; notes: string | null });
        if (parsed) records.push(parsed);
    }
    return records;
}

export function formatEmailFileSize(bytes: number): string {
    if (bytes >= 1024 * 1024) {
        return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    }
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export interface EmailJobOutcome<T> {
    result: T;
    logPatch: UpdateEmailLogPatch;
}

export interface DispatchEmailJobResult<T> {
    queued: boolean;
    logId: string | null;
    result?: T;
}

/**
 * Records an email dispatch in `email_logs` (`sending` -> `sent` / `failed`).
 * When `background` is true, runs `execute` inside Next.js `after()` so the HTTP
 * response returns immediately while the server finishes processing and updating the log.
 */
export async function dispatchEmailJob<T>(params: {
    logInput: Omit<CreateEmailLogInput, 'status'>;
    background?: boolean;
    execute: () => Promise<EmailJobOutcome<T>>;
}): Promise<DispatchEmailJobResult<T>> {
    const { logInput, background, execute } = params;
    const logId = await createEmailLog({
        ...logInput,
        status: 'sending',
    });

    const runWithLogging = async (): Promise<T> => {
        try {
            const { result, logPatch } = await execute();
            await updateEmailLog(logId, {
                ...logPatch,
                status: 'sent',
                sentAt: new Date().toISOString(),
                errorMessage: undefined,
            });
            return result;
        } catch (err: unknown) {
            const errorMessage = err instanceof Error ? err.message : 'Email sending failed.';
            await updateEmailLog(logId, {
                status: 'failed',
                errorMessage,
            });
            throw err;
        }
    };

    if (background) {
        after(async () => {
            try {
                await runWithLogging();
            } catch (bgErr) {
                console.error(`Background email job failed (logId=${logId}):`, bgErr);
            }
        });
        return { queued: true, logId };
    }

    const result = await runWithLogging();
    return { queued: false, logId, result };
}
