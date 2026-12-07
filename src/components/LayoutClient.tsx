'use client';

import { usePathname } from 'next/navigation';
import AppLayout from './AppLayout';
import { useAuth } from './AuthProvider';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Loader2, ShieldCheck } from 'lucide-react';

import { LayoutProvider } from './LayoutContext';
import { BackgroundEmailProvider } from './BackgroundEmailContext';

export default function LayoutClient({ children }: { children: React.ReactNode }) {
    const { user, loading } = useAuth();
    const pathname = usePathname();
    const router = useRouter();

    const isCoaPage = pathname?.includes('/coa');
    const isDeliveryLabelsPage = pathname?.includes('/delivery-label');
    const isLoginPage = pathname === '/login';

    useEffect(() => {
        if (!loading && !user && !isLoginPage && !isCoaPage && !isDeliveryLabelsPage) {
            router.push('/login');
        }
    }, [user, loading, isLoginPage, isCoaPage, isDeliveryLabelsPage, router]);

    if (isLoginPage || isCoaPage || isDeliveryLabelsPage) {
        return <BackgroundEmailProvider>{children}</BackgroundEmailProvider>;
    }

    if (loading) {
        return (
            <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-6">
                <div className="relative">
                    <div className="absolute inset-0 bg-indigo-600 rounded-2xl blur-xl opacity-20 animate-pulse"></div>
                    <div className="relative bg-slate-900 border border-slate-800 p-8 rounded-3xl flex flex-col items-center gap-4 shadow-2xl">
                        <Loader2 className="h-8 w-8 text-indigo-500 animate-spin" />
                        <div className="space-y-1 text-center font-montserrat">
                            <p className="text-white font-black uppercase tracking-widest text-xs">Authenticating</p>
                            <p className="text-slate-500 font-bold text-[10px] uppercase">Verifying Secured Session...</p>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    if (!user) {
        return (
            <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-6">
                <div className="relative bg-slate-900 border border-slate-800 p-8 rounded-3xl flex flex-col items-center gap-4 shadow-2xl">
                    <Loader2 className="h-8 w-8 text-indigo-500 animate-spin" />
                    <p className="text-white font-black uppercase tracking-widest text-xs">Redirecting to Login...</p>
                </div>
            </div>
        );
    }

    return (
        <BackgroundEmailProvider>
            <LayoutProvider>
                <AppLayout>{children}</AppLayout>
            </LayoutProvider>
        </BackgroundEmailProvider>
    );
}
