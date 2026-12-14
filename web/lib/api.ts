import { createClient, type SupabaseClient } from '@supabase/supabase-js';
let sbp: Promise<SupabaseClient> | null = null;
export const getConfig = () => fetch('/api/config').then((r) => r.json());
export const getSb = () => (sbp ??= fetch('/api/config').then((r) => r.json()).then((c) => { if (!c.supabaseUrl || !c.anonKey) throw new Error('Server is missing SUPABASE_URL / SUPABASE_ANON_KEY'); return createClient(c.supabaseUrl, c.anonKey); }));
export const qs = (o: Record<string, any>) => Object.entries(o).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
export async function api<T = any>(method: string, path: string, body?: any, raw?: ArrayBuffer): Promise<T> {
  const sb = await getSb(); const t = (await sb.auth.getSession()).data.session?.access_token; if (!t) throw new Error('Please sign in');
  const r = await fetch(path, { method, headers: { authorization: 'Bearer ' + t, ...(body ? { 'content-type': 'application/json' } : {}) }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
  if (r.status === 401) { await sb.auth.signOut(); throw new Error('Session expired. Please sign in again.'); }
  const d = await r.json().catch(() => null); if (!r.ok) throw new Error(d?.error || r.statusText); return d as T;
}
export async function download(path: string, filename: string) {
  const sb = await getSb(); const t = (await sb.auth.getSession()).data.session?.access_token; const r = await fetch(path, { headers: { authorization: 'Bearer ' + t } });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Download failed'); const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = filename; a.click();
}
export const t3 = (n: number) => (+n).toFixed(3);
export const CONSULTANT_ROLES = ['consultant', 'super_admin'], MANAGER_ROLES = ['super_admin', 'consultant', 'client_admin'], EDIT_ROLES = ['consultant', 'super_admin', 'client_admin', 'client_data_owner'];
export const FUEL: Record<string, [string, string, string][]> = { stationary: [['diesel', 'Diesel', 'L'], ['petrol', 'Petrol', 'L'], ['natural_gas', 'Natural gas', 'm3'], ['lpg', 'LPG', 'kg']], mobile: [['diesel', 'Diesel', 'L'], ['petrol', 'Petrol', 'L']], fugitive: [['R-410A', 'R-410A', 'kg'], ['R-32', 'R-32', 'kg'], ['R-134a', 'R-134a', 'kg']] };
export const UNITS = ['L', 'kL', 'm3', 'kg', 't', 'kWh', 'MWh', 'GJ'];
