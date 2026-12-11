'use client';

import { useState, useId } from 'react';
import { supabase } from '@/utils/supabase/client';
import {
    CartonAttachment,
    CartonSectionKey,
    CartonTaskStatus,
} from '@/utils/cartonTodoWorkflow';
import {
    CheckCircle2,
    Clock,
    ExternalLink,
    FileText,
    Image as ImageIcon,
    Loader2,
    PackageCheck,
    Send,
    ShoppingCart,
    Trash2,
    Upload,
} from 'lucide-react';

const STATUS_STYLE_MAP: Record<CartonTaskStatus, { cls: string; label: string }> = {
    'PENDING': {
        cls: 'bg-slate-100 text-slate-700 border-slate-300',
        label: 'PENDING',
    },
    'IN PROGRESS': {
        cls: 'bg-[#E4F3F7] text-[#024B62] border-[#9AD0E0]',
        label: 'IN PROGRESS',
    },
    'WAITING FOR APPROVAL': {
        cls: 'bg-amber-50 text-amber-800 border-amber-300',
        label: 'WAITING FOR APPROVAL',
    },
    'ORDERED': {
        cls: 'bg-indigo-50 text-indigo-800 border-indigo-300',
        label: 'ORDERED',
    },
    'SENT TO VENDOR': {
        cls: 'bg-orange-50 text-orange-800 border-orange-300',
        label: 'SENT TO VENDOR',
    },
    'RECEIVED': {
        cls: 'bg-cyan-50 text-cyan-800 border-cyan-300',
        label: 'RECEIVED',
    },
    'COMPLETED': {
        cls: 'bg-[#E3F5EB] text-[#14804A] border-[#9AD8B6]',
        label: 'COMPLETED',
    },
};

export function CartonStatusBadge({
    status,
    compact = false,
}: {
    status: CartonTaskStatus;
    compact?: boolean;
}) {
    const cfg = STATUS_STYLE_MAP[status] || STATUS_STYLE_MAP.PENDING;
    const renderIcon = () => {
        const iconCls = compact ? 'w-3 h-3 shrink-0' : 'w-3.5 h-3.5 shrink-0';
        switch (status) {
            case 'COMPLETED':
                return <CheckCircle2 className={iconCls} />;
            case 'WAITING FOR APPROVAL':
                return <Clock className={iconCls} />;
            case 'ORDERED':
                return <ShoppingCart className={iconCls} />;
            case 'SENT TO VENDOR':
                return <Send className={iconCls} />;
            case 'RECEIVED':
                return <PackageCheck className={iconCls} />;
            default:
                return <Clock className={iconCls} />;
        }
    };

    return (
        <span
            className={`inline-flex items-center gap-1.5 rounded-full border font-bold tracking-wider uppercase whitespace-nowrap ${
                compact ? 'px-2.5 py-0.5 text-[10px]' : 'px-3 py-1 text-[11px]'
            } ${cfg.cls}`}
        >
            {renderIcon()}
            <span>{cfg.label}</span>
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
                className="w-full min-h-[40px] rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-medium text-[#11253E] placeholder:text-[#718A9E] focus:border-[#036989] focus:outline-none focus:ring-2 focus:ring-[#036989]/15"
            />
            <datalist id={listId}>
                {options.map((opt) => (
                    <option key={opt} value={opt} />
                ))}
            </datalist>
        </div>
    );
}

function isImageAttachment(att: CartonAttachment | null | undefined): boolean {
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

            {uploadErr && (
                <p className="text-xs font-semibold text-[#8D2F18]">{uploadErr}</p>
            )}

            {attachment && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] bg-white p-2.5">
                    <div className="flex items-center gap-3 min-w-0">
                        {isImageAttachment(attachment) ? (
                            <a
                                href={attachment.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="block w-16 h-16 rounded-lg overflow-hidden border border-[#E2E8F0] shrink-0 bg-slate-50"
                            >
                                <img
                                    src={attachment.url}
                                    alt={attachment.fileName}
                                    className="w-full h-full object-cover"
                                />
                            </a>
                        ) : (
                            <div className="w-10 h-10 rounded-lg bg-[#E4F3F7] text-[#036989] flex items-center justify-center shrink-0">
                                <FileText className="w-5 h-5" />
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
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#036989] hover:underline mt-0.5"
                            >
                                <span>Open / Download File</span>
                                <ExternalLink className="w-3 h-3" />
                            </a>
                        </div>
                    </div>

                    {onClear && (
                        <button
                            type="button"
                            onClick={() => onClear()}
                            className="p-2 rounded-lg text-slate-400 hover:text-[#8D2F18] hover:bg-[#FCEAE6] transition-colors cursor-pointer"
                            title="Remove attachment"
                        >
                            <Trash2 className="w-4 h-4" />
                        </button>
                    )}
                </div>
            )}

            {!attachment && fallbackPdfUrl && (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-white border border-[#E2E8F0] px-2.5 py-1.5 text-[11px]">
                    <span className="text-[#3B556E] font-medium">
                        Product Master Artwork available:
                    </span>
                    <a
                        href={fallbackPdfUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-bold text-[#036989] hover:underline"
                    >
                        <span>View Product Artwork PDF</span>
                        <ExternalLink className="w-3 h-3" />
                    </a>
                </div>
            )}
        </div>
    );
}
