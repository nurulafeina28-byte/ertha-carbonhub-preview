'use client';
import { useEffect } from 'react'; import { useRouter } from 'next/navigation'; import { useApp } from '@/components/Auth'; import { Spinner } from '@/components/ui';
export default function Home() { const { ready, session, isConsultant, ctx } = useApp(); const r = useRouter(); useEffect(() => { if (!ready) return; if (!session) r.replace('/login'); else if (ctx) r.replace(isConsultant ? '/overview' : '/dashboard'); }, [ready, session, ctx, isConsultant, r]); return <Spinner />; }
