// Loads the client's own Carbon Emission Tracker data (converted by scripts/company/convert_tracker.py into data/company/)
// as a SECOND organisation, through the real API so every validation, RLS and workflow rule applies. Runs on its own (preview) or after scripts/demo-data.ts.
// Factors come only from the client's file (client-specific factor set, migration 0010); nothing is invented or substituted.
// Activity rows are imported as DRAFTS: there is no evidence attached, so nothing is submitted or approved here.
import fs from 'node:fs'; import path from 'node:path'; import { SignJWT } from 'jose';
for (const k of ['SUPABASE_JWT_SECRET', 'SUPABASE_URL']) if (!process.env[k]) throw new Error(`${k} must be set (see scripts/demo.sh)`);
process.env.STORAGE_DRIVER ??= 'fs';
const DIR = path.resolve(import.meta.dirname, '../../data/company'); if (!fs.existsSync(path.join(DIR, 'factors.csv'))) { console.log('No data/company folder: company data not loaded.'); process.exit(0); }
const report = JSON.parse(fs.readFileSync(path.join(DIR, 'conversion_report.json'), 'utf8'));
const { createServer, closePool } = await import('../../server.ts'); const srv = createServer({ authAdmin: { invite: async () => { throw new Error('no invitations in company data loading'); } } }); await new Promise<void>((r) => srv.listen(0, r)); const base = `http://127.0.0.1:${(srv.address() as any).port}`;
const U = { SUPER: '00000000-0000-0000-0000-000000000001', CONS: '00000000-0000-0000-0000-000000000002', OWNER: '00000000-0000-0000-0000-000000000004' };
const key = new TextEncoder().encode(process.env.SUPABASE_JWT_SECRET!); const tok: Record<string, string> = {};
const go = async (u: string, m: string, p: string, body?: any, raw?: Buffer) => { tok[u] ??= await new SignJWT({ role: 'authenticated' }).setProtectedHeader({ alg: 'HS256' }).setSubject(u).setAudience('authenticated').setIssuer(`${process.env.SUPABASE_URL}/auth/v1`).setIssuedAt().setExpirationTime('30m').sign(key);
  const r = await fetch(base + p, { method: m, headers: { authorization: 'Bearer ' + tok[u], ...(body ? { 'content-type': 'application/json' } : {}) }, body: raw ?? (body ? JSON.stringify(body) : undefined) }); const d = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${m} ${p}: ${d?.error ?? r.status}`); if (d && d.committed === false) throw new Error(`${m} ${p}: ${JSON.stringify(d.errors?.slice(0, 5))}`); return d; };
const NAME = 'Company data (Carbon Emission Tracker)';
const { id: ORG } = await go(U.SUPER, 'POST', '/api/orgs', { name: NAME, country: 'MY', reporting_currency: 'MYR', reporting_year: 2026, boundary_approach: 'operational_control', operational_boundary: 'Kuala Lumpur office (as recorded in the Carbon Emission Tracker)', business_activities: 'Imported from the client Carbon Emission Tracker workbook' });
await go(U.SUPER, 'POST', '/api/members', { org_id: ORG, email: 'demo2@example.invalid', role: 'consultant' });
// The client-side sign-ins (client admin, data owner, management) work on this organisation too, so every role can see the real data.
for (const [n, role] of [[3, 'client_admin'], [4, 'client_data_owner'], [5, 'client_management']] as const) await go(U.SUPER, 'POST', '/api/members', { org_id: ORG, email: `demo${n}@example.invalid`, role });
await go(U.CONS, 'POST', `/api/orgs/${ORG}/facilities`, { name: 'Kuala Lumpur office', country: 'MY', grid_region: 'MY-PEN' });
const periods: Record<string, string> = {};
for (const y of ['2025', '2026']) periods[y] = (await go(U.CONS, 'POST', `/api/orgs/${ORG}/periods`, { label: `FY${y}`, start_date: `${y}-01-01`, end_date: `${y}-12-31` })).id;
for (const c of ['cat1', 'cat5', 'cat6', 'cat7']) await go(U.CONS, 'PUT', `/api/orgs/${ORG}/scope3/${c}`, { status: 'active' });
const fr = await go(U.SUPER, 'POST', `/api/factors/import?name=factors.csv&org=${ORG}`, undefined, fs.readFileSync(path.join(DIR, 'factors.csv')));
console.log(`Company factors: ${fr.results.length} factor versions saved for ${NAME} only.`);
if (fs.existsSync(path.join(DIR, 'factors_desnz2026_co2e.csv'))) { const f2 = await go(U.SUPER, 'POST', `/api/factors/import?name=factors_desnz2026_co2e.csv&org=${ORG}`, undefined, fs.readFileSync(path.join(DIR, 'factors_desnz2026_co2e.csv'))); console.log(`DESNZ 2026 full CO2e: ${f2.results.length} new factor versions (2026 travel and commuting; the tracker values stay in the history).`); }
const want: Record<string, Record<string, number>> = report.expected_totals_kg ?? report.tracker_totals_kg ?? {}; let bad = 0; // tracker totals, with 2026 travel and commuting recalculated at full CO2e
for (const y of ['2025', '2026']) {
  // Imported as the client's data owner (demo4), as in real use: the data owner enters and submits, and the consultant (demo2) can then approve
  // (a consultant cannot approve records they entered: segregation of duties).
  const ir = await go(U.OWNER, 'POST', `/api/import?org=${ORG}&period=${periods[y]}&name=activity_FY${y}.csv`, undefined, fs.readFileSync(path.join(DIR, `activity_FY${y}.csv`)));
  const rows: any[] = await go(U.CONS, 'GET', `/api/records?org=${ORG}&period=${periods[y]}`); const got: Record<string, number> = {};
  for (const r of rows) { if (!r.emissions) throw new Error(`Record ${r.asset_ref} has no calculation`); if (r.emissions.factorSet !== 'client' || !String(r.emissions.factorId).startsWith('ETT-')) throw new Error(`Record ${r.asset_ref} did not use the company factor`); const k = r.scope === 2 ? 'electricity' : r.category; got[k] = (got[k] ?? 0) + r.emissions.kgCO2e; }
  const exp = want[y] ?? {}; const line = Object.keys({ ...exp, ...got }).sort().map((k) => { const ok = Math.abs((got[k] ?? 0) - (exp[k] ?? 0)) <= 0.01 + 1e-6 * rows.length; if (!ok) bad++; return `${k} ${(got[k] ?? 0).toFixed(3)} vs expected ${(exp[k] ?? 0).toFixed(3)} (tracker ${(report.tracker_totals_kg?.[y]?.[k] ?? 0).toFixed(3)})${ok ? '' : ' MISMATCH'}`; });
  console.log(`FY${y}: ${ir.saved} draft records. kgCO2e by area: ${line.join('; ')}`);
}
if (bad) throw new Error(`Company data check failed: ${bad} totals differ from the tracker`); console.log('Company data verified against the tracker totals (2026 travel and commuting at full CO2e; records are drafts until evidence is added and a consultant approves).');
srv.close(); await closePool();
