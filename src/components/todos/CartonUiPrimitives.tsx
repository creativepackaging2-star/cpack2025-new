'use client';

import { useState, useId } from 'react';
import { supabase } from '@/utils/supabase/client';
import { CartonAttachment, CartonSectionKey } from '@/utils/cartonTodoWorkflow';
import {
    ExternalLink,
    FileText,
    Image as ImageIcon,
    Loader2,
    Trash2,
    Upload,
} from 'lucide-react';

export function getBadgeStyle(status: string): string {
    const s = String(status || '').toUpperCase().trim();
    if (
        s === 'COMPLETED' ||
        s === 'AVAILABLE' ||
        s === 'OLD' ||
        s === 'RECEIVED' ||
        s === 'TRANSFERRED' ||
        s === 'SCHEDULED' ||
        s.endsWith('RECEIVED')
    ) {
        return 'bg-[#E3F5EB] text-[#14804A] border-[#9AD8B6]';
    }
    if (s === 'RECD APPROVAL FILE') {
        return 'bg-amber-50 text-amber-800 border-amber-300';
    }
    if (s === 'APPROVAL GIVEN' || s === 'APPROVED') {
        return 'bg-[#E4F3F7] text-[#024B62] border-[#9AD0E0]';
    }
    if (s === 'ORDERED') {
        return 'bg-indigo-50 text-indigo-800 border-indigo-300';
    }
    if (s.startsWith('SENT') || s === 'IN STOCK') {
        return 'bg-sky-50 text-sky-800 border-sky-300';
    }
    if (s === 'TRANSFER REQUIRED' || s === 'PARTIALLY AVAILABLE') {
        return 'bg-orange-50 text-orange-800 border-orange-300';
    }
    if (s.includes('NOT AVAILABLE') || s === 'TO BE ORDERED') {
        return 'bg-[#FCEAE6] text-[#8D2F18] border-[#F5C2B8]';
    }
    return 'bg-slate-100 text-slate-700 border-slate-300';
}

export function CartonStatusBadge({ status }: { status: string }) {
    return (
        <span
            className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-extrabold uppercase tracking-wider whitespace-nowrap ${getBadgeStyle(
                status
            )}`}
        >
            {status}
        </span>
    );
}

export function ComboInput({
    label,
    value,
    onChange,
    options,
    placeholder,
    required = false,
}: {
    label: string;
    value: string;
    onChange: (val: string) => void;
    options: string[];
    placeholder?: string;
    required?: boolean;
}) {
    const listId = useId();
    return (
        <div className="space-y-1">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#3B556E]">
                {label}
                {required && <span className="text-[#8D2F18] ml-0.5">*</span>}
            </label>
            <input
                type="text"
                list={listId}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                placeholder={placeholder}
                className="w-full min-h-[38px] rounded-xl border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#11253E] placeholder:text-[#718A9E] focus:border-[#036989] focus:outline-none focus:ring-2 focus:ring-[#036989]/15"
            />
            <datalist id={listId}>
                {options.map((opt) => (
                    <option key={opt} value={opt} />
                ))}
            </datalist>
        </div>
    );
}

export function isImageAttachment(att: CartonAttachment | null | undefined): boolean {
    if (!att) return false;
    return /\.(png|jpe?g|webp|gif|bmp|svg)(\?|$)/i.test(att.fileName || att.url);
}

export function AttachmentUploader({
    orderId,
    sectionKey,
    label,
    accept = 'image/*,application/pdf,.cdr',
    attachment,
    fallbackPdfUrl,
    onUploaded,
    onClear,
    requireImageHint = false,
}: {
    orderId: number;
    sectionKey: CartonSectionKey;
    label: string;
    accept?: string;
    attachment?: CartonAttachment | null;
    fallbackPdfUrl?: string | null;
    onUploaded: (att: CartonAttachment) => Promise<void> | void;
    onClear?: () => Promise<void> | void;
    requireImageHint?: boolean;
}) {
    const [uploading, setUploading] = useState(false);
    const [uploadErr, setUploadErr] = useState<string | null>(null);
    const inputId = useId();

    const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setUploading(true);
        setUploadErr(null);

        try {
            const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
            const storagePath = `carton-todos/${orderId}/${sectionKey}/${Date.now()}-${safeName}`;

            const { error: directErr } = await supabase.storage
                .from('product-files')
                .upload(storagePath, file, {
                    contentType: file.type || 'application/octet-stream',
                    cacheControl: '3600',
                    upsert: true,
                });

            let uploadedAtt: CartonAttachment | null = null;
            if (!directErr) {
                const { data: pub } = supabase.storage
                    .from('product-files')
                    .getPublicUrl(storagePath);
                uploadedAtt = {
                    url: `${pub.publicUrl}?v=${Date.now()}`,
                    fileName: file.name,
                    uploadedAt: new Date().toISOString(),
                };
            } else {
                const fd = new FormData();
                fd.append('file', file);
                fd.append('orderId', String(orderId));
                fd.append('sectionKey', sectionKey);
                const res = await fetch('/api/todos/carton', { method: 'POST', body: fd });
                const payload = await res.json();
                if (!res.ok) throw new Error(payload?.error || directErr.message);
                uploadedAtt = payload.attachment;
            }

            if (uploadedAtt) {
                await onUploaded(uploadedAtt);
            }
        } catch (err: unknown) {
            setUploadErr(err instanceof Error ? err.message : 'Upload failed');
        } finally {
            setUploading(false);
            e.target.value = '';
        }
    };

    return (
        <div className="space-y-2 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#3B556E] flex items-center gap-1.5">
                    {requireImageHint ? (
                        <ImageIcon className="w-3.5 h-3.5 text-[#036989]" />
                    ) : (
                        <FileText className="w-3.5 h-3.5 text-[#036989]" />
                    )}
                    {label}
                </span>

                <label
                    htmlFor={inputId}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold border transition-colors cursor-pointer ${
                        uploading
                            ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-wait'
                            : 'bg-white text-[#036989] border-[#B6DCE8] hover:bg-[#E4F3F7]'
                    }`}
                >
                    {uploading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                        <Upload className="w-3.5 h-3.5" />
                    )}
                    <span>{uploading ? 'Uploading...' : attachment ? 'Replace File' : 'Upload File'}</span>
                    <input
                        id={inputId}
                        type="file"
                        accept={accept}
                        disabled={uploading}
                        onChange={handleFileSelect}
                        className="sr-only"
                    />
                </label>
            </div>

            {uploadErr && <p className="text-xs font-semibold text-[#8D2F18]">{uploadErr}</p>}

            {attachment && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] bg-white p-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                        {isImageAttachment(attachment) ? (
                            <a
                                href={attachment.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="block w-12 h-12 rounded-md overflow-hidden border border-[#E2E8F0] shrink-0 bg-slate-50"
                            >
                                <img
                                    src={attachment.url}
                                    alt={attachment.fileName}
                                    className="w-full h-full object-cover"
                                />
                            </a>
                        ) : (
                            <div className="w-8 h-8 rounded-md bg-[#E4F3F7] text-[#036989] flex items-center justify-center shrink-0">
                                <FileText className="w-4 h-4" />
                            </div>
                        )}
                        <div className="min-w-0">
                            <p className="text-xs font-bold text-[#11253E] truncate">
                                {attachment.fileName}
                            </p>
                            <a
                                href={attachment.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#036989] hover:underline"
                            >
                                <span>View / Download</span>
                                <ExternalLink className="w-3 h-3" />
                            </a>
                        </div>
                    </div>

                    {onClear && (
                        <button
                            type="button"
                            onClick={() => onClear()}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-[#8D2F18] hover:bg-[#FCEAE6] cursor-pointer"
                            title="Remove file"
                        >
                            <Trash2 className="w-3.5 h-3.5" />
                        </button>
                    )}
                </div>
            )}

            {!attachment && fallbackPdfUrl && (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-white border border-[#E2E8F0] px-2.5 py-1.5 text-[11px]">
                    <span className="text-[#3B556E] font-medium">Master Artwork PDF:</span>
                    <a
                        href={fallbackPdfUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-bold text-[#036989] hover:underline"
                    >
                        <span>View PDF</span>
                        <ExternalLink className="w-3 h-3" />
                    </a>
                </div>
            )}
        </div>
    );
}
