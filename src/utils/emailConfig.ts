import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import nodemailer from 'nodemailer';
import { supabase } from '@/utils/supabase/client';

const META_TX_TYPE = 'META';
const META_REFERENCE = 'GMAIL_SMTP_CONFIG';
const DEFAULT_GMAIL_USER = 'creativepackaging2@gmail.com';
const FALLBACK_GMAIL_PASS = 'gtyhprebnhdbjghm';

export interface GmailCredentialsResult {
    gmailUser: string;
    gmailPass: string;
    source: 'database' | 'env' | 'default';
    updatedAt?: string;
    updatedBy?: string;
}

function deriveKeyFromSeed(seed: string): Buffer {
    return crypto.createHash('sha256').update(seed).digest();
}

function deriveEncryptionKey(): Buffer {
    const seed =
        process.env.SETTINGS_ENCRYPTION_KEY ||
        process.env.ZOHO_CLIENT_SECRET ||
        'cpack2025-internal-smtp-key';
    return deriveKeyFromSeed(seed);
}

function encryptSecret(plaintext: string): string {
    const key = deriveEncryptionKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

function decryptSecret(payload: string): string | null {
    if (!payload || !payload.startsWith('v1:')) return null;
    const [, ivB64, tagB64, dataB64] = payload.split(':');
    if (!ivB64 || !tagB64 || !dataB64) return null;

    const candidateSeeds = [
        process.env.SETTINGS_ENCRYPTION_KEY,
        process.env.ZOHO_CLIENT_SECRET,
        'cpack2025-internal-smtp-key',
    ].filter((v): v is string => Boolean(v));

    for (const seed of candidateSeeds) {
        try {
            const key = deriveKeyFromSeed(seed);
            const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
            decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
            const decrypted = Buffer.concat([
                decipher.update(Buffer.from(dataB64, 'base64')),
                decipher.final(),
            ]);
            return decrypted.toString('utf8');
        } catch {
            // Try next fallback seed in case secret was encrypted under another env configuration
        }
    }
    return null;
}

export function maskSecretPreview(secret: string): string {
    const clean = (secret || '').replace(/\s+/g, '');
    if (!clean) return 'Not configured';
    const tail = clean.length >= 4 ? clean.slice(-4) : '••••';
    return `•••• •••• •••• ${tail}`;
}

/**
 * Resolves active Gmail SMTP credentials:
 * 1. Encrypted app-configured override in Supabase (persists across Vercel deploys)
 * 2. Environment variables (GMAIL_USER / GMAIL_APP_PASSWORD)
 * 3. Legacy defaults
 */
export async function getGmailCredentials(): Promise<GmailCredentialsResult> {
    const envUser = (process.env.GMAIL_USER || '').trim();
    const envPass = (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');

    try {
        const { data } = await supabase
            .from('paper_transactions')
            .select('notes, created_at')
            .eq('tx_type', META_TX_TYPE)
            .eq('reference', META_REFERENCE)
            .order('created_at', { ascending: false })
            .limit(1);

        const row = data?.[0];
        if (row?.notes) {
            const parsed = JSON.parse(row.notes);
            const decryptedPass = parsed.encPass ? decryptSecret(parsed.encPass) : null;
            if (decryptedPass) {
                return {
                    gmailUser: (parsed.gmailUser || envUser || DEFAULT_GMAIL_USER).trim(),
                    gmailPass: decryptedPass.replace(/\s+/g, ''),
                    source: 'database',
                    updatedAt: parsed.updatedAt || row.created_at,
                    updatedBy: parsed.updatedBy,
                };
            }
        }
    } catch (err) {
        console.warn('Could not read dynamic Gmail config from Supabase, using env fallback:', err);
    }

    if (envUser || envPass) {
        return {
            gmailUser: envUser || DEFAULT_GMAIL_USER,
            gmailPass: envPass || FALLBACK_GMAIL_PASS,
            source: envPass ? 'env' : 'default',
        };
    }

    return {
        gmailUser: DEFAULT_GMAIL_USER,
        gmailPass: FALLBACK_GMAIL_PASS,
        source: 'default',
    };
}

/** Creates an authenticated Nodemailer Gmail transporter using active settings. */
export async function createGmailTransporter() {
    const creds = await getGmailCredentials();
    const transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: {
            user: creds.gmailUser,
            pass: creds.gmailPass,
        },
    });
    return {
        transporter,
        ...creds,
    };
}

/** Verifies candidate Gmail SMTP credentials before saving. */
export async function verifyGmailCredentials(gmailUser: string, gmailPass: string): Promise<void> {
    const cleanUser = gmailUser.trim();
    const cleanPass = gmailPass.replace(/\s+/g, '');
    const transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: {
            user: cleanUser,
            pass: cleanPass,
        },
    });
    await transporter.verify();
}

/**
 * Persists updated Gmail credentials encrypted in Supabase (works on Vercel and local)
 * and updates .env.local when running locally on a writable filesystem.
 */
export async function saveGmailCredentials(params: {
    gmailUser: string;
    gmailPass: string;
    updatedBy?: string;
}): Promise<{ updatedAt: string }> {
    const cleanUser = params.gmailUser.trim();
    const cleanPass = params.gmailPass.replace(/\s+/g, '');
    const updatedAt = new Date().toISOString();

    const payload = JSON.stringify({
        gmailUser: cleanUser,
        encPass: encryptSecret(cleanPass),
        updatedAt,
        updatedBy: params.updatedBy || 'Authorized User',
    });

    const { data: existingRows, error: fetchErr } = await supabase
        .from('paper_transactions')
        .select('id')
        .eq('tx_type', META_TX_TYPE)
        .eq('reference', META_REFERENCE)
        .order('created_at', { ascending: false })
        .limit(1);

    if (fetchErr) {
        throw new Error(`Failed to access settings storage: ${fetchErr.message}`);
    }

    if (existingRows && existingRows.length > 0) {
        const { error: updErr } = await supabase
            .from('paper_transactions')
            .update({ notes: payload })
            .eq('id', existingRows[0].id);

        if (updErr) {
            throw new Error(`Failed to update settings in Supabase: ${updErr.message}`);
        }
    } else {
        const { error: insErr } = await supabase
            .from('paper_transactions')
            .insert([{
                tx_type: META_TX_TYPE,
                qty: 0,
                reference: META_REFERENCE,
                notes: payload,
            }]);

        if (insErr) {
            throw new Error(`Failed to store settings in Supabase: ${insErr.message}`);
        }
    }

    // Best-effort sync to .env.local when filesystem is writable (local dev)
    try {
        const envPath = path.join(process.cwd(), '.env.local');
        if (fs.existsSync(envPath)) {
            let content = fs.readFileSync(envPath, 'utf8');
            const updates: Record<string, string> = {
                GMAIL_USER: cleanUser,
                GMAIL_APP_PASSWORD: cleanPass,
            };
            for (const [k, v] of Object.entries(updates)) {
                process.env[k] = v;
                const regex = new RegExp(`^${k}=.*$`, 'm');
                content = regex.test(content)
                    ? content.replace(regex, `${k}=${v}`)
                    : `${content.trim()}\n${k}=${v}`;
            }
            fs.writeFileSync(envPath, `${content.trim()}\n`, 'utf8');
        }
    } catch {}

    return { updatedAt };
}
