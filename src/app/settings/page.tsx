'use client';

import React, { useEffect, useState } from 'react';
import {
    Mail,
    KeyRound,
    ShieldCheck,
    Eye,
    EyeOff,
    CheckCircle2,
    AlertCircle,
    Loader2,
    Send,
    ExternalLink,
    User,
    Lock,
    Settings as SettingsIcon,
} from 'lucide-react';
import { supabase } from '@/utils/supabase/client';
import { useAuth } from '@/components/AuthProvider';

interface EmailSettingsState {
    gmailUser: string;
    hasPassword: boolean;
    maskedPassword: string;
    source: 'database' | 'env' | 'default';
    updatedAt: string | null;
    updatedBy: string | null;
}

export default function SettingsProfilePage() {
    const { user } = useAuth();

    // Gmail SMTP Settings state
    const [loadingSettings, setLoadingSettings] = useState(true);
    const [emailMeta, setEmailMeta] = useState<EmailSettingsState | null>(null);
    const [gmailUser, setGmailUser] = useState('creativepackaging2@gmail.com');
    const [gmailAppPassword, setGmailAppPassword] = useState('');
    const [showAppPass, setShowAppPass] = useState(false);
    const [savingSmtp, setSavingSmtp] = useState(false);
    const [smtpSuccess, setSmtpSuccess] = useState('');
    const [smtpError, setSmtpError] = useState('');

    // Test email state
    const [testRecipient, setTestRecipient] = useState('');
    const [sendingTest, setSendingTest] = useState(false);
    const [testFeedback, setTestFeedback] = useState<{ ok: boolean; text: string } | null>(null);

    // Portal login password state
    const [newLoginPass, setNewLoginPass] = useState('');
    const [confirmLoginPass, setConfirmLoginPass] = useState('');
    const [showLoginPass, setShowLoginPass] = useState(false);
    const [savingLoginPass, setSavingLoginPass] = useState(false);
    const [loginFeedback, setLoginFeedback] = useState<{ ok: boolean; text: string } | null>(null);

    useEffect(() => {
        if (user?.email && !testRecipient) {
            setTestRecipient(user.email);
        }
    }, [user, testRecipient]);

    const getAuthHeaders = async () => {
        const { data: { session } } = await supabase.auth.getSession();
        return {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session?.access_token || ''}`,
        };
    };

    const loadEmailSettings = async () => {
        setLoadingSettings(true);
        setSmtpError('');
        try {
            const headers = await getAuthHeaders();
            const res = await fetch('/api/settings/email', { headers });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Failed to load email settings.');
            setEmailMeta(data);
            if (data.gmailUser) setGmailUser(data.gmailUser);
        } catch (err: any) {
            setSmtpError(err.message || 'Could not load current email configuration.');
        } finally {
            setLoadingSettings(false);
        }
    };

    useEffect(() => {
        loadEmailSettings();
    }, []);

    const handleSaveSmtp = async (e: React.FormEvent) => {
        e.preventDefault();
        setSmtpError('');
        setSmtpSuccess('');
        setTestFeedback(null);

        const cleanPass = gmailAppPassword.replace(/\s+/g, '');
        if (!gmailUser.trim()) {
            setSmtpError('Please enter the sender Gmail address.');
            return;
        }
        if (!cleanPass) {
            setSmtpError('Please paste the new 16-character Google App Password.');
            return;
        }

        setSavingSmtp(true);
        try {
            const headers = await getAuthHeaders();
            const res = await fetch('/api/settings/email', {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    action: 'verify_and_save',
                    gmailUser: gmailUser.trim(),
                    gmailAppPassword: cleanPass,
                }),
            });

            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Failed to verify and save password.');

            setEmailMeta({
                gmailUser: data.gmailUser,
                hasPassword: true,
                maskedPassword: data.maskedPassword,
                source: data.source,
                updatedAt: data.updatedAt,
                updatedBy: data.updatedBy,
            });
            setGmailAppPassword('');
            setSmtpSuccess(data.message || 'Gmail App Password verified and updated!');
        } catch (err: any) {
            setSmtpError(err.message || 'Verification failed.');
        } finally {
            setSavingSmtp(false);
        }
    };

    const handleSendTestEmail = async () => {
        if (!testRecipient.trim()) return;
        setSendingTest(true);
        setTestFeedback(null);

        try {
            const headers = await getAuthHeaders();
            const res = await fetch('/api/settings/email', {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    action: 'test_email',
                    testRecipient: testRecipient.trim(),
                }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Failed to send test email.');
            setTestFeedback({ ok: true, text: data.message || `Test email sent to ${testRecipient}.` });
        } catch (err: any) {
            setTestFeedback({ ok: false, text: err.message || 'Test email failed.' });
        } finally {
            setSendingTest(false);
        }
    };

    const handleUpdateLoginPassword = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoginFeedback(null);

        if (newLoginPass.length < 6) {
            setLoginFeedback({ ok: false, text: 'Portal password must be at least 6 characters.' });
            return;
        }
        if (newLoginPass !== confirmLoginPass) {
            setLoginFeedback({ ok: false, text: 'Passwords do not match.' });
            return;
        }

        setSavingLoginPass(true);
        try {
            const { error } = await supabase.auth.updateUser({ password: newLoginPass });
            if (error) throw error;
            setNewLoginPass('');
            setConfirmLoginPass('');
            setLoginFeedback({ ok: true, text: 'Portal login password updated successfully.' });
        } catch (err: any) {
            setLoginFeedback({ ok: false, text: err.message || 'Could not update login password.' });
        } finally {
            setSavingLoginPass(false);
        }
    };

    return (
        <div className="max-w-5xl mx-auto px-4 md:px-8 py-6 space-y-6">
            {/* Page Header */}
            <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 md:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                    <div className="h-11 w-11 rounded-xl bg-gradient-to-br from-[#11395D] to-[#036989] flex items-center justify-center text-white shadow-sm shrink-0">
                        <SettingsIcon className="w-5 h-5" />
                    </div>
                    <div>
                        <h1 className="text-lg md:text-xl font-black text-[#11253E] tracking-tight uppercase">
                            Profile & Settings
                        </h1>
                        <p className="text-xs text-[#3B556E] font-medium mt-0.5">
                            Manage dispatch email credentials, Gmail App Password, and account access
                        </p>
                    </div>
                </div>

                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#E6F2F7] border border-[#036989]/20 text-[#024B62] text-xs font-bold self-start sm:self-auto">
                    <ShieldCheck className="w-4 h-4 text-[#036989]" />
                    <span>{user?.email || 'Authorized Session'}</span>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Left Column: Gmail / Dispatch Email App Password */}
                <div className="lg:col-span-7 bg-white rounded-2xl border border-[#E2E8F0] shadow-xs overflow-hidden">
                    <div className="px-6 py-4 bg-[#11395D] text-white flex items-center justify-between">
                        <div className="flex items-center gap-2.5">
                            <div className="p-2 rounded-lg bg-white/10">
                                <Mail className="w-4 h-4 text-white" />
                            </div>
                            <div>
                                <h2 className="text-sm font-bold uppercase tracking-wide">
                                    Dispatch & Invoice Email Password
                                </h2>
                                <p className="text-[11px] text-white/75">
                                    Used for Sales Invoices, Delivery Labels, and Artwork Emails
                                </p>
                            </div>
                        </div>

                        {emailMeta && (
                            <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-white/15 text-white border border-white/20">
                                {emailMeta.source === 'database' ? 'App Saved' : emailMeta.source === 'env' ? 'Env Config' : 'Default'}
                            </span>
                        )}
                    </div>

                    <div className="p-6 space-y-5">
                        {/* Current Status Summary */}
                        <div className="p-3.5 rounded-xl bg-[#F4F6F9] border border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
                            <div>
                                <p className="text-[10px] font-bold text-[#718A9E] uppercase tracking-wider">Active Sender & Secret</p>
                                {loadingSettings ? (
                                    <p className="text-xs font-semibold text-[#3B556E] mt-1 flex items-center gap-1.5">
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading config...
                                    </p>
                                ) : (
                                    <div className="mt-1 space-y-0.5">
                                        <p className="text-xs font-bold text-[#11253E]">{emailMeta?.gmailUser || gmailUser}</p>
                                        <p className="text-[11px] font-mono text-[#3B556E]">
                                            App Password: <span className="font-bold">{emailMeta?.maskedPassword || 'Configured'}</span>
                                        </p>
                                        {emailMeta?.updatedAt && (
                                            <p className="text-[10px] text-[#718A9E]">
                                                Last updated {new Date(emailMeta.updatedAt).toLocaleString('en-IN')} {emailMeta.updatedBy ? `by ${emailMeta.updatedBy}` : ''}
                                            </p>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Quick App Password Guide */}
                        <div className="p-3.5 rounded-xl bg-[#E6F2F7] border border-[#036989]/20 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-[#024B62]">
                                    Why Gmail needs an App Password
                                </span>
                                <a
                                    href="https://myaccount.google.com/apppasswords"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white text-[#036989] border border-[#036989]/30 hover:bg-[#036989] hover:text-white text-[11px] font-bold transition-colors"
                                >
                                    <span>Create Google App Password</span>
                                    <ExternalLink className="w-3 h-3" />
                                </a>
                            </div>
                            <p className="text-[11px] text-[#11395D] leading-relaxed">
                                Changing your regular Gmail password automatically revokes older App Passwords. Generate a new <strong>16-character App Password</strong> in Google Security (2-Step Verification must be enabled), paste it below, and click <strong>Verify & Save</strong>. Updates apply immediately with no redeploy needed.
                            </p>
                        </div>

                        {/* Form */}
                        <form onSubmit={handleSaveSmtp} className="space-y-4">
                            <div>
                                <label className="block text-[11px] font-bold text-[#3B556E] uppercase tracking-wider mb-1.5">
                                    Sender Gmail Address
                                </label>
                                <input
                                    type="email"
                                    required
                                    value={gmailUser}
                                    onChange={(e) => setGmailUser(e.target.value)}
                                    placeholder="creativepackaging2@gmail.com"
                                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#F4F6F9] border border-[#E2E8F0] text-sm font-semibold text-[#11253E] focus:bg-white focus:border-[#036989] focus:outline-none transition-colors"
                                />
                            </div>

                            <div>
                                <label className="block text-[11px] font-bold text-[#3B556E] uppercase tracking-wider mb-1.5">
                                    New 16-Character Google App Password
                                </label>
                                <div className="relative">
                                    <input
                                        type={showAppPass ? 'text' : 'password'}
                                        required
                                        value={gmailAppPassword}
                                        onChange={(e) => setGmailAppPassword(e.target.value)}
                                        placeholder="Paste 16-char app password (spaces ok)"
                                        autoComplete="new-password"
                                        className="w-full pl-3.5 pr-11 py-2.5 rounded-xl bg-[#F4F6F9] border border-[#E2E8F0] text-sm font-mono font-semibold text-[#11253E] focus:bg-white focus:border-[#036989] focus:outline-none transition-colors"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowAppPass((v) => !v)}
                                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#3B556E] hover:text-[#11253E] rounded-lg cursor-pointer"
                                        aria-label={showAppPass ? 'Hide password' : 'Show password'}
                                    >
                                        {showAppPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                    </button>
                                </div>
                            </div>

                            {smtpError && (
                                <div className="p-3 rounded-xl bg-[#FCEAE6] border border-[#8D2F18]/25 text-xs font-semibold text-[#8D2F18] flex items-start gap-2">
                                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                                    <span>{smtpError}</span>
                                </div>
                            )}

                            {smtpSuccess && (
                                <div className="p-3 rounded-xl bg-[#E3F5EB] border border-[#14804A]/25 text-xs font-bold text-[#14804A] flex items-center gap-2">
                                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                                    <span>{smtpSuccess}</span>
                                </div>
                            )}

                            <button
                                type="submit"
                                disabled={savingSmtp}
                                className="btn-primary w-full py-2.5 px-4 text-xs uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                            >
                                {savingSmtp ? (
                                    <>
                                        <Loader2 className="w-4 h-4 animate-spin" />
                                        <span>Verifying Gmail Login & Saving...</span>
                                    </>
                                ) : (
                                    <>
                                        <KeyRound className="w-4 h-4" />
                                        <span>Verify & Save Gmail App Password</span>
                                    </>
                                )}
                            </button>
                        </form>

                        {/* Quick Live Test Email */}
                        <div className="pt-4 border-t border-[#E2E8F0] space-y-2.5">
                            <label className="block text-[11px] font-bold text-[#3B556E] uppercase tracking-wider">
                                Send Quick Test Email
                            </label>
                            <div className="flex flex-col sm:flex-row gap-2">
                                <input
                                    type="email"
                                    value={testRecipient}
                                    onChange={(e) => setTestRecipient(e.target.value)}
                                    placeholder="you@example.com"
                                    className="flex-1 px-3.5 py-2 rounded-xl bg-[#F4F6F9] border border-[#E2E8F0] text-xs font-semibold text-[#11253E] focus:bg-white focus:border-[#036989] focus:outline-none"
                                />
                                <button
                                    type="button"
                                    onClick={handleSendTestEmail}
                                    disabled={sendingTest || !testRecipient.trim()}
                                    className="px-4 py-2 rounded-xl border border-[#036989]/30 bg-[#E6F2F7] text-[#024B62] hover:bg-[#036989] hover:text-white text-xs font-bold transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
                                >
                                    {sendingTest ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                                    <span>Test Email</span>
                                </button>
                            </div>
                            {testFeedback && (
                                <p className={`text-xs font-semibold ${testFeedback.ok ? 'text-[#14804A]' : 'text-[#8D2F18]'}`}>
                                    {testFeedback.text}
                                </p>
                            )}
                        </div>
                    </div>
                </div>

                {/* Right Column: Account Profile & Portal Login Password */}
                <div className="lg:col-span-5 bg-white rounded-2xl border border-[#E2E8F0] shadow-xs overflow-hidden">
                    <div className="px-6 py-4 bg-[#F4F6F9] border-b border-[#E2E8F0] flex items-center gap-2.5">
                        <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-[#11395D] via-[#036989] to-[#FD9B6C] flex items-center justify-center text-white shrink-0">
                            <User className="w-4 h-4" />
                        </div>
                        <div>
                            <h2 className="text-sm font-bold text-[#11253E] uppercase tracking-wide">
                                Portal Profile & Login Password
                            </h2>
                            <p className="text-[11px] text-[#3B556E]">
                                Update your CPack Manufacturing login password
                            </p>
                        </div>
                    </div>

                    <div className="p-6 space-y-5">
                        <div className="p-3.5 rounded-xl bg-[#F4F6F9] border border-[#E2E8F0] space-y-1">
                            <p className="text-[10px] font-bold text-[#718A9E] uppercase tracking-wider">Signed In Account</p>
                            <p className="text-sm font-bold text-[#11253E]">{user?.email || 'Admin'}</p>
                            <p className="text-[11px] font-semibold text-[#14804A]">Status: Authorized</p>
                        </div>

                        <form onSubmit={handleUpdateLoginPassword} className="space-y-4">
                            <div>
                                <label className="block text-[11px] font-bold text-[#3B556E] uppercase tracking-wider mb-1.5">
                                    New Portal Password
                                </label>
                                <div className="relative">
                                    <input
                                        type={showLoginPass ? 'text' : 'password'}
                                        required
                                        minLength={6}
                                        value={newLoginPass}
                                        onChange={(e) => setNewLoginPass(e.target.value)}
                                        placeholder="Minimum 6 characters"
                                        autoComplete="new-password"
                                        className="w-full pl-3.5 pr-11 py-2.5 rounded-xl bg-[#F4F6F9] border border-[#E2E8F0] text-sm font-semibold text-[#11253E] focus:bg-white focus:border-[#036989] focus:outline-none"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowLoginPass((v) => !v)}
                                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#3B556E] hover:text-[#11253E] rounded-lg cursor-pointer"
                                        aria-label={showLoginPass ? 'Hide password' : 'Show password'}
                                    >
                                        {showLoginPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                    </button>
                                </div>
                            </div>

                            <div>
                                <label className="block text-[11px] font-bold text-[#3B556E] uppercase tracking-wider mb-1.5">
                                    Confirm Portal Password
                                </label>
                                <input
                                    type={showLoginPass ? 'text' : 'password'}
                                    required
                                    minLength={6}
                                    value={confirmLoginPass}
                                    onChange={(e) => setConfirmLoginPass(e.target.value)}
                                    placeholder="Re-enter password"
                                    autoComplete="new-password"
                                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#F4F6F9] border border-[#E2E8F0] text-sm font-semibold text-[#11253E] focus:bg-white focus:border-[#036989] focus:outline-none"
                                />
                            </div>

                            {loginFeedback && (
                                <div
                                    className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                                        loginFeedback.ok
                                            ? 'bg-[#E3F5EB] border-[#14804A]/25 text-[#14804A]'
                                            : 'bg-[#FCEAE6] border-[#8D2F18]/25 text-[#8D2F18]'
                                    }`}
                                >
                                    {loginFeedback.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                                    <span>{loginFeedback.text}</span>
                                </div>
                            )}

                            <button
                                type="submit"
                                disabled={savingLoginPass}
                                className="w-full py-2.5 px-4 rounded-xl bg-[#11253E] hover:bg-[#11395D] text-white text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 transition-colors"
                            >
                                {savingLoginPass ? (
                                    <>
                                        <Loader2 className="w-4 h-4 animate-spin" />
                                        <span>Updating Password...</span>
                                    </>
                                ) : (
                                    <>
                                        <Lock className="w-4 h-4" />
                                        <span>Update Portal Password</span>
                                    </>
                                )}
                            </button>
                        </form>
                    </div>
                </div>
            </div>
        </div>
    );
}
