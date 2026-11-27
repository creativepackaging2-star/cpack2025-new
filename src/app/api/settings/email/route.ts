import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/utils/supabase/client';
import {
    createGmailTransporter,
    getGmailCredentials,
    maskSecretPreview,
    saveGmailCredentials,
    verifyGmailCredentials,
} from '@/utils/emailConfig';

export const dynamic = 'force-dynamic';

async function authenticateRequest(req: NextRequest) {
    const authHeader = req.headers.get('authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) return null;

    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data?.user) return null;
    return data.user;
}

export async function GET(req: NextRequest) {
    try {
        const user = await authenticateRequest(req);
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized. Please sign in again.' }, { status: 401 });
        }

        const creds = await getGmailCredentials();
        return NextResponse.json({
            gmailUser: creds.gmailUser,
            hasPassword: Boolean(creds.gmailPass),
            maskedPassword: maskSecretPreview(creds.gmailPass),
            source: creds.source,
            updatedAt: creds.updatedAt || null,
            updatedBy: creds.updatedBy || null,
        });
    } catch (err: any) {
        return NextResponse.json({ error: err.message || 'Failed to read email settings.' }, { status: 500 });
    }
}

export async function POST(req: NextRequest) {
    try {
        const user = await authenticateRequest(req);
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized. Please sign in again.' }, { status: 401 });
        }

        const body = await req.json();
        const { action = 'verify_and_save', gmailUser, gmailAppPassword, testRecipient } = body;

        if (action === 'test_email') {
            const target = (testRecipient || user.email || '').trim();
            if (!target) {
                return NextResponse.json({ error: 'Test recipient email is required.' }, { status: 400 });
            }

            const { transporter, gmailUser: sender, source } = await createGmailTransporter();
            const info = await transporter.sendMail({
                from: `"CPack Operations" <${sender}>`,
                to: target,
                subject: 'CPack Email SMTP Test — Connected',
                text: `Your CPack dispatch email connection (${sender}) is verified and working cleanly.\n\nSource: ${source}\nTested by: ${user.email}\nTime: ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`,
            });

            return NextResponse.json({
                success: true,
                message: `Test email delivered to ${target}.`,
                messageId: info.messageId,
                source,
            });
        }

        const currentCreds = await getGmailCredentials();
        const targetUser = (gmailUser || currentCreds.gmailUser || '').trim();
        const rawPass = (gmailAppPassword || '').replace(/\s+/g, '');

        if (!targetUser) {
            return NextResponse.json({ error: 'Gmail address is required.' }, { status: 400 });
        }

        if (!rawPass) {
            return NextResponse.json({ error: 'Please enter the new 16-character Google App Password.' }, { status: 400 });
        }

        // Verify live SMTP credentials with Gmail before overwriting saved settings
        try {
            await verifyGmailCredentials(targetUser, rawPass);
        } catch (smtpErr: any) {
            const msg = smtpErr?.message || 'Gmail rejected these credentials.';
            const isBadCreds = msg.includes('535') || msg.toLowerCase().includes('badcredentials') || msg.toLowerCase().includes('username and password not accepted');
            return NextResponse.json(
                {
                    error: isBadCreds
                        ? 'Google rejected this password (535 BadCredentials). Note: Gmail SMTP requires a 16-character Google App Password from Google Account -> Security -> App passwords, NOT your normal Gmail login password.'
                        : `SMTP verification failed: ${msg}`,
                },
                { status: 400 }
            );
        }

        const saved = await saveGmailCredentials({
            gmailUser: targetUser,
            gmailPass: rawPass,
            updatedBy: user.email || 'Authorized User',
        });

        return NextResponse.json({
            success: true,
            gmailUser: targetUser,
            maskedPassword: maskSecretPreview(rawPass),
            source: 'database',
            updatedAt: saved.updatedAt,
            updatedBy: user.email,
            message: 'Gmail App Password verified and saved across the app!',
        });
    } catch (err: any) {
        console.error('Error updating email settings:', err);
        return NextResponse.json({ error: err.message || 'Failed to update email settings.' }, { status: 500 });
    }
}
