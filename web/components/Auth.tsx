'use client';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation'; import type { SupabaseClient, Session } from '@supabase/supabase-js'; import { api, getSb } from '@/lib/api';
const Ctx = createContext<any>(null); export const useApp = () => useContext(Ctx);
export function AppProvider({ children }: { children: ReactNode }) {
  const router = useRouter(), path = usePathname(); const [sb, setSb] = useState<SupabaseClient | null>(null); const [session, setSession] = useState<Session | null>(null); const [ready, setReady] = useState(false);
  const [ctx, setCtx] = useState<any>(null); const [org, setOrgState] = useState<string>(''); const [err, setErr] = useState('');
  const [flow, setFlow] = useState<'invite' | 'recovery' | null>(() => (typeof location === 'undefined' ? null : /type=invite/.test(location.hash) ? 'invite' : /type=recovery/.test(location.hash) ? 'recovery' : null));
  useEffect(() => { let off = () => {}; getSb().then(async (c) => { setSb(c); setSession((await c.auth.getSession()).data.session); setReady(true);
    const { data } = c.auth.onAuthStateChange((ev, s) => { if (ev === 'PASSWORD_RECOVERY') setFlow('recovery'); setSession(s); if (!s) { setCtx(null); } }); off = () => data.subscription.unsubscribe(); }).catch((e) => { setErr(e.message); setReady(true); }); return () => off(); }, []);
  const reload = useCallback(async () => { const c = await api('GET', '/api/context'); setCtx(c); const saved = localStorage.getItem('ch_org'); setOrgState(c.orgs.find((o: any) => o.id === saved) ? saved! : c.orgs[0]?.id ?? ''); }, []);
  useEffect(() => { if (session && !flow) reload().catch((e) => setErr(e.message)); }, [session, flow, reload]);
  useEffect(() => { if (session && flow && !/accept-invite|reset-password/.test(path)) router.replace(flow === 'invite' ? '/accept-invite' : '/reset-password'); }, [session, flow, path, router]);
  const setOrg = (id: string) => { localStorage.setItem('ch_org', id); setOrgState(id); };
  const role = ctx?.orgs.find((o: any) => o.id === org)?.role ?? null; const isConsultant = ctx?.orgs.some((o: any) => ['consultant', 'super_admin'].includes(o.role)) ?? false;
  return <Ctx.Provider value={{ sb, session, ready, ctx, org, setOrg, role, isConsultant, reload, flow, clearFlow: () => setFlow(null), err, signOut: async () => { await sb?.auth.signOut(); router.replace('/login'); } }}>{children}</Ctx.Provider>;
}
