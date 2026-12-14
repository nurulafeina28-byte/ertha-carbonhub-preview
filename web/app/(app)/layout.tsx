'use client';
import { useEffect } from 'react'; import { useRouter } from 'next/navigation'; import { useApp } from '@/components/Auth'; import { Shell } from '@/components/Shell'; import { Spinner, ErrorBox } from '@/components/ui';
export default function AppLayout({ children }: { children: React.ReactNode }) { const { ready, session, ctx, err } = useApp(); const r = useRouter(); useEffect(() => { if (ready && !session) r.replace('/login'); }, [ready, session, r]);
  if (err) return <div className="p-6"><ErrorBox>{err}</ErrorBox></div>; if (!ready || !session || !ctx) return <Spinner />; return <Shell>{ctx.orgs.length ? children : <p className="p-6">No organisations are assigned to your account. Ask your administrator.</p>}</Shell>; }
