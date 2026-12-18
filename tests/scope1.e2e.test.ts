// End-to-end Scope 1 workflow over HTTP against the real dev database (RLS enforced). Run scripts/dev-db.sh first (the test resets DB state itself via the script).
import { test, after } from 'node:test'; import assert from 'node:assert/strict'; import pg from 'pg';
import { SignJWT } from 'jose'; import { execFileSync } from 'node:child_process'; import fs from 'node:fs';
process.env.SUPABASE_JWT_SECRET = 'e2e-test-secret-e2e-test-secret-1234567'; process.env.SUPABASE_URL = 'https://e2e.invalid'; process.env.STORAGE_DRIVER = 'fs'; process.env.EVIDENCE_DIR = '/tmp/ertha-e2e-evidence';
const { createServer, closePool } = await import('../server.ts');
const KEY = new TextEncoder().encode(process.env.SUPABASE_JWT_SECRET);
const tokens: Record<string, string> = {}; const tokenFor = async (uid: string, exp = '1h') => tokens[uid + exp] ??= await new SignJWT({ role: 'authenticated' }).setProtectedHeader({ alg: 'HS256' }).setSubject(uid).setAudience('authenticated').setIssuer('https://e2e.invalid/auth/v1').setIssuedAt().setExpirationTime(exp).sign(KEY);
const invited: string[] = []; let nextId = 100; const fakeAdmin = { async invite(email: string) { invited.push(email); const id = `00000000-0000-0000-0000-${String(++nextId).padStart(12, '0')}`; await admin.query('insert into auth.users(id,email) values ($1,$2)', [id, email]); return { id }; } };
const SUPER = '00000000-0000-0000-0000-000000000001', CONS = '00000000-0000-0000-0000-000000000002', ADM = '00000000-0000-0000-0000-000000000003',
  OWNER = '00000000-0000-0000-0000-000000000004', MGMT = '00000000-0000-0000-0000-000000000005', OTHER = '00000000-0000-0000-0000-000000000006';
const ORG = 'aaaaaaaa-0000-0000-0000-000000000000', PERIOD = 'a1a1a1a1-0000-0000-0000-000000000000', PLANT1 = 'fac1fac1-0000-0000-0000-000000000000', PLANT2 = 'fac2fac2-0000-0000-0000-000000000000';
const srv = createServer({ authAdmin: fakeAdmin }); await new Promise<void>((r) => srv.listen(0, r)); const base = `http://127.0.0.1:${(srv.address() as any).port}`;
const admin = new pg.Pool({ connectionString: 'postgres://postgres:dev@127.0.0.1/carbonhub_dev' });
after(async () => { srv.close(); await closePool(); await admin.end(); });
const call = async (uid: string, method: string, path: string, body?: any, raw?: Buffer) => { const r = await fetch(base + path, { method, headers: { authorization: 'Bearer ' + await tokenFor(uid), ...(body ? { 'content-type': 'application/json' } : {}) }, body: raw ?? (body ? JSON.stringify(body) : undefined) }); return { status: r.status, data: await r.json().catch(() => null) as any }; };
const rec = (o: any = {}) => ({ org_id: ORG, period_id: PERIOD, facility_id: PLANT1, category: 'stationary', fuel_type: 'diesel', quantity: 1000, unit: 'L', reporting_month: '2025-03', description: 'Boiler diesel (ILLUSTRATIVE)', ...o });
let r1: string, r2: string;

test('calc preview uses the stored factor and is labelled illustrative', async () => {
  const p = await call(OWNER, 'POST', '/api/preview', rec()); assert.equal(p.status, 200); assert.equal(p.data.kgCO2e, 2700); assert.equal(p.data.tCO2e, 2.7); assert.equal(p.data.illustrative, true); assert.equal(p.data.factorVersion, 1);
  const kl = await call(OWNER, 'POST', '/api/preview', rec({ quantity: 1, unit: 'kL' })); assert.equal(kl.data.kgCO2e, 2700);
});
test('invalid calculations are blocked, never substituted', async () => {
  assert.equal((await call(OWNER, 'POST', '/api/records', rec({ unit: 'kWh' }))).status, 400);
  const nf = await call(OWNER, 'POST', '/api/records', rec({ fuel_type: 'coal' })); assert.equal(nf.status, 400); assert.match(nf.data.error, /No emission factor/);
  assert.equal((await call(OWNER, 'POST', '/api/records', rec({ quantity: -5 }))).status, 400);
  assert.equal((await call(OWNER, 'POST', '/api/records', rec({ reporting_month: '2026-01' }))).status, 400);
});
test('fugitive refrigerant: kg x GWP', async () => { const p = await call(OWNER, 'POST', '/api/preview', rec({ category: 'fugitive', fuel_type: 'R-410A', quantity: 2, unit: 'kg' })); assert.equal(p.data.kgCO2e, 3848); });
test('roles: management and other-org users cannot create records', async () => {
  assert.notEqual((await call(MGMT, 'POST', '/api/records', rec())).status, 201);
  assert.notEqual((await call(OTHER, 'POST', '/api/records', rec())).status, 201);
});
test('data owner creates two drafts; duplicates rejected', async () => {
  const a = await call(OWNER, 'POST', '/api/records', rec()); assert.equal(a.status, 201); r1 = a.data.id;
  const b = await call(OWNER, 'POST', '/api/records', rec({ fuel_type: 'petrol', facility_id: PLANT2, quantity: 400, reporting_month: '2025-03' })); assert.equal(b.status, 201); r2 = b.data.id;
  assert.equal((await call(OWNER, 'POST', '/api/records', rec())).status, 409);
});
test('dashboard: drafts are provisional, approved total is zero', async () => {
  const d = await call(ADM, 'GET', `/api/dashboard?org=${ORG}`); assert.equal(d.data.approvedTotal_tCO2e, 0); assert.ok(Math.abs(d.data.provisionalTotal_tCO2e - (2.7 + 0.92)) < 1e-9);
});
test('evidence: bad type rejected, required before submit, isolated by org', async () => {
  assert.equal((await call(OWNER, 'POST', `/api/records/${r1}/submit`)).status, 400);
  assert.equal((await call(OWNER, 'POST', `/api/records/${r1}/evidence?name=virus.exe`, undefined, Buffer.from('x'))).status, 400);
  const up = await call(OWNER, 'POST', `/api/records/${r1}/evidence?name=invoice.pdf`, undefined, Buffer.from('%PDF-1.4 demo')); assert.equal(up.status, 201);
  assert.equal((await call(OTHER, 'GET', `/api/evidence/${up.data.id}`)).status, 404);
  assert.equal((await call(OTHER, 'POST', `/api/records/${r1}/evidence?name=x.pdf`, undefined, Buffer.from('x'))).status !== 201, true);
  assert.equal((await fetch(`${base}/api/evidence/${up.data.id}`, { headers: { authorization: 'Bearer ' + await tokenFor(ADM) } })).status, 200);
  await call(OWNER, 'POST', `/api/records/${r2}/evidence?name=fuel.csv`, undefined, Buffer.from('a,b\n1,2'));
});
test('org isolation over the API', async () => {
  assert.equal((await call(OTHER, 'GET', `/api/records?org=${ORG}`)).data.length, 0);
  assert.equal((await call(OTHER, 'GET', `/api/records/${r1}`)).status, 404);
  assert.equal((await call(OTHER, 'GET', `/api/dashboard?org=${ORG}`)).data.approvedTotal_tCO2e, 0);
  assert.equal((await call(OTHER, 'POST', `/api/records/${r1}/review`, { action: 'start' })).status !== 200, true);
});
test('submit, then client can no longer edit or approve', async () => {
  assert.equal((await call(OWNER, 'POST', `/api/records/${r1}/submit`)).status, 200); await call(OWNER, 'POST', `/api/records/${r2}/submit`);
  assert.equal((await call(OWNER, 'PUT', `/api/records/${r1}`, rec({ quantity: 1 }))).status, 403);
  assert.notEqual((await call(OWNER, 'POST', `/api/records/${r1}/review`, { action: 'approve' })).status, 200);
  assert.notEqual((await call(MGMT, 'POST', `/api/records/${r1}/submit`)).status, 200);
});
test('review: approve needs review first; reject and clarify need reasons', async () => {
  assert.notEqual((await call(CONS, 'POST', `/api/records/${r1}/review`, { action: 'approve' })).status, 200);
  assert.equal((await call(CONS, 'POST', `/api/records/${r1}/review`, { action: 'start' })).status, 200);
  await call(CONS, 'POST', `/api/records/${r2}/review`, { action: 'start' });
  assert.notEqual((await call(CONS, 'POST', `/api/records/${r2}/review`, { action: 'reject', note: '' })).status, 200);
  assert.equal((await call(CONS, 'POST', `/api/records/${r2}/review`, { action: 'clarify', note: 'Confirm litres vs the March invoice' })).status, 200);
  assert.equal((await call(OWNER, 'POST', `/api/records/${r2}/respond`, { body: 'Corrected, invoice attached' })).status, 200);
  assert.equal((await call(CONS, 'GET', `/api/records/${r2}`)).data.status, 'submitted');
});
test('approval flows into the approved dashboard only', async () => {
  assert.equal((await call(CONS, 'POST', `/api/records/${r1}/review`, { action: 'approve' })).status, 200);
  const d = (await call(ADM, 'GET', `/api/dashboard?org=${ORG}`)).data;
  assert.equal(d.approvedTotal_tCO2e, 2.7); assert.equal(d.byCategory.stationary, 2.7); assert.equal(d.byFuel.diesel, 2.7); assert.equal(d.byFacility['Plant 1'], 2.7);
  assert.ok(Math.abs(d.provisionalTotal_tCO2e - 0.92) < 1e-9); assert.equal(d.statusCounts.approved, 1);
  assert.equal((await call(OWNER, 'PUT', `/api/records/${r1}`, rec({ quantity: 1 }))).status, 403);
});
test('a new factor version does not change an approved result; new drafts use it', async () => {
  await admin.query(`insert into emission_factor_versions(factor_id, version, value, effective_year) select id, 2, 3.0, 2025 from emission_factors where code='ILL-S-DIESEL'`);
  const a = (await call(ADM, 'GET', `/api/records/${r1}`)).data; assert.equal(a.emissions.tCO2e, 2.7); assert.equal(a.emissions.factorVersion, 1);
  assert.equal((await call(ADM, 'GET', `/api/dashboard?org=${ORG}`)).data.approvedTotal_tCO2e, 2.7);
  assert.equal((await call(OWNER, 'POST', '/api/preview', rec())).data.kgCO2e, 3000);
});
test('reopen needs a reason, removes from approved totals, is audited', async () => {
  assert.notEqual((await call(CONS, 'POST', `/api/records/${r1}/reopen`, { reason: '' })).status, 200);
  assert.notEqual((await call(OWNER, 'POST', `/api/records/${r1}/reopen`, { reason: 'x' })).status, 200);
  assert.equal((await call(CONS, 'POST', `/api/records/${r1}/reopen`, { reason: 'Client supplied corrected meter data' })).status, 200);
  assert.equal((await call(ADM, 'GET', `/api/dashboard?org=${ORG}`)).data.approvedTotal_tCO2e, 0);
});
test('audit trail: who, what, when, old and new status', async () => {
  const h = (await call(CONS, 'GET', `/api/records/${r1}`)).data; const acts = h.audit.map((a: any) => `${a.action}:${a.old_status ?? ''}>${a.new_status ?? ''}`);
  for (const s of ['INSERT:>draft', 'UPDATE:draft>submitted', 'UPDATE:submitted>under_review', 'UPDATE:under_review>approved', 'UPDATE:approved>under_review']) assert.ok(acts.includes(s), `missing ${s} in ${acts}`);
  assert.ok(h.audit.some((a: any) => a.action === 'REOPEN') && h.audit.every((a: any) => a.at && a.actor !== undefined)); assert.equal(h.reviewer, 'Ertha Consultant (assigned: ABC)');
  assert.equal((await call(OWNER, 'GET', `/api/records/${r1}`)).data.audit.length, 0, 'clients do not read the raw audit log');
});
test('API root is a JSON status page: no UI, no dev endpoints', async () => { const r = await fetch(base + '/'); assert.equal(r.status, 200); const h = await r.text(); assert.match(h, /ertha-carbonhub-api/); assert.doesNotMatch(h, /dev-users|x-user-id|DEV MODE/i); assert.equal((await fetch(base + '/api/dev-users')).status, 401); });

// ---------------- Phase 2 ----------------
const raw = (uid: string, path: string, method = 'GET', body?: Buffer) => tokenFor(uid).then((t) => fetch(base + path, { method, headers: { authorization: 'Bearer ' + t }, body }));
test('auth: missing, forged, expired, legacy X-User-Id and query-uid identities are all rejected', async () => {
  assert.equal((await fetch(base + '/api/context')).status, 401);
  assert.equal((await fetch(base + '/api/context', { headers: { 'x-user-id': OWNER } })).status, 401);
  assert.equal((await fetch(base + `/api/context?uid=${OWNER}`)).status, 401);
  assert.equal((await fetch(base + '/api/context', { headers: { authorization: 'Bearer garbage' } })).status, 401);
  const forged = await new SignJWT({ role: 'authenticated' }).setProtectedHeader({ alg: 'HS256' }).setSubject(OWNER).setAudience('authenticated').setIssuer('https://e2e.invalid/auth/v1').setExpirationTime('1h').sign(new TextEncoder().encode('wrong-secret-wrong-secret-wrong-12345'));
  assert.equal((await fetch(base + '/api/context', { headers: { authorization: 'Bearer ' + forged } })).status, 401);
  assert.equal((await fetch(base + '/api/context', { headers: { authorization: 'Bearer ' + await tokenFor(OWNER, '-1m') } })).status, 401);
  const c = await call(OWNER, 'GET', '/api/context'); assert.equal(c.status, 200); assert.equal(c.data.me.id, OWNER); assert.equal(c.data.orgs[0].role, 'client_data_owner');
  assert.equal((await call('00000000-0000-0000-0000-0000000000aa', 'GET', '/api/context')).data.orgs.length, 0);
});
test('filters: period, facility, category, status, month range; dashboard follows filters', async () => {
  const mk = async (o: any) => (await call(OWNER, 'POST', '/api/records', rec(o))).data.id;
  const a = await mk({ reporting_month: '2025-06', quantity: 100, facility_id: PLANT1, asset_ref: 'F1' }); await mk({ reporting_month: '2025-07', fuel_type: 'petrol', facility_id: PLANT2, quantity: 50 });
  await mk({ reporting_month: '2025-07', category: 'fugitive', fuel_type: 'R-32', unit: 'kg', quantity: 1, facility_id: PLANT2 });
  const n = async (q: string) => (await call(ADM, 'GET', `/api/records?org=${ORG}&${q}`)).data.length;
  assert.equal(await n(`facility=${PLANT2}`), 3); assert.equal(await n('category=fugitive'), 1); assert.equal(await n('fuel=petrol'), 2); assert.equal(await n('from=2025-07&to=2025-07'), 2); assert.equal(await n('from=2025-06&to=2025-06'), 1); assert.equal(await n('status=draft'), 3);
  assert.equal(await n(`period=${PERIOD}`) >= 3, true); assert.equal(await n('period=b1b1b1b1-0000-0000-0000-000000000000'), 0); assert.equal((await call(ADM, 'GET', `/api/records?org=${ORG}&facility=nope`)).status, 400);
  const d = (await call(ADM, 'GET', `/api/dashboard?org=${ORG}&category=fugitive`)).data; assert.ok(Math.abs(d.provisionalTotal_tCO2e - 0.677) < 1e-9);
});
const CSV = 'reporting_month,facility,department,category,fuel_type,quantity,unit,asset_ref,description,remarks,distance_km\n';
const imp = (uid: string, q: string, body: string | Buffer, name = 'f.csv') => raw(uid, `/api/import?org=${ORG}&period=${PERIOD}&name=${name}&${q}`, 'POST', Buffer.from(body)).then(async (r) => ({ status: r.status, data: await r.json() as any }));
const count = async () => (await call(ADM, 'GET', `/api/records?org=${ORG}`)).data.length;
test('import: dry run saves nothing; errors are row-specific; all-or-nothing', async () => {
  const before = await count(); const good = '2025-08,Plant 1,Production,stationary,diesel,200,L,IMP-1,Imported,,\n';
  const dry = await imp(OWNER, 'dry_run=1', CSV + good); assert.equal(dry.data.valid, 1); assert.equal(dry.data.dry_run, true); assert.equal(await count(), before);
  const bad = await imp(OWNER, '', CSV + good + '2025-08,Nowhere,,stationary,diesel,5,L,,,,\n2025-08,Plant 1,,stationary,coal,5,L,,,,\n2025-08,Plant 1,,stationary,diesel,5,kWh,,,,\n2026-01,Plant 1,,stationary,diesel,5,L,,,,\n2025-09,Plant 1,,stationary,diesel,-5,L,,,,\n');
  assert.equal(bad.data.errors.length, 5); assert.match(bad.data.errors[0].message, /Unknown facility/); assert.match(bad.data.errors[1].message, /No emission factor/); assert.match(bad.data.errors[2].message, /Incompatible/); assert.equal(bad.data.committed, false); assert.equal(await count(), before);
  assert.equal((await imp(OWNER, '', CSV + good + good)).data.errors[0].message.includes('Duplicate'), true); assert.equal(await count(), before);
});
test('import: commit creates DRAFTS only, duplicates against existing data blocked, roles enforced', async () => {
  const before = await count(); const r = await imp(OWNER, '', CSV + '2025-08,Plant 1,Production,stationary,diesel,200,L,IMP-1,Imported,,\n2025-08,Plant 2,Logistics,mobile,diesel,80,L,TRK-9,Truck,,120\n'); assert.equal(r.status, 201); assert.equal(r.data.saved, 2); assert.equal(await count(), before + 2);
  const rows = (await call(ADM, 'GET', `/api/records?org=${ORG}&from=2025-08&to=2025-08`)).data; assert.ok(rows.length >= 2 && rows.every((x: any) => x.status === 'draft'));
  assert.equal((await imp(OWNER, '', CSV + '2025-08,Plant 1,Production,stationary,diesel,200,L,IMP-1,Again,,\n')).data.errors.length, 1);
  assert.equal((await imp(MGMT, '', CSV + '2025-10,Plant 1,,stationary,diesel,1,L,,,,\n')).data.committed, false); assert.equal((await imp(OTHER, '', CSV + '2025-10,Plant 1,,stationary,diesel,1,L,,,,\n')).data.committed ?? false, false);
  assert.equal((await imp(OWNER, '', 'a', 'x.exe')).status, 400); assert.equal((await imp(OWNER, '', 'facility,quantity\nx,1\n')).status, 400);
});
test('import: xlsx accepted', async () => { const { toXlsx } = await import('../lib/io.ts'); const b = await toXlsx(['reporting_month', 'facility', 'category', 'fuel_type', 'quantity', 'unit'], [['2025-11', 'Plant 1', 'stationary', 'diesel', 30, 'L']]);
  const r = await imp(OWNER, 'dry_run=1', b, 'f.xlsx'); assert.equal(r.status, 200); assert.equal(r.data.valid, 1); assert.equal(r.data.errors.length, 0); });
test('export: csv/xlsx with approved vs provisional basis, factor traceability, formula-injection guard', async () => {
  await call(OWNER, 'POST', '/api/records', rec({ reporting_month: '2025-12', description: '=HYPERLINK("http://evil")', asset_ref: 'EXP-1' }));
  const csv = await (await raw(ADM, `/api/export?org=${ORG}`)).text(); assert.match(csv.split('\r\n')[0], /factor_version.*illustrative_factor/); assert.ok(csv.includes('provisional')); assert.ok(csv.includes("'=HYPERLINK")); assert.ok(!/(^|,)=HYPERLINK/m.test(csv));
  const ap = await (await raw(ADM, `/api/export?org=${ORG}&approved_only=1`)).text(); assert.equal(ap.trim().split('\r\n').length, 1, 'no approved records at this point (r1 was reopened)');
  const x = await raw(ADM, `/api/export?org=${ORG}&format=xlsx&facility=${PLANT1}`); assert.equal(x.status, 200); assert.equal((Buffer.from(await x.arrayBuffer())).subarray(0, 2).toString(), 'PK');
  assert.equal((await raw(OTHER, `/api/export?org=${ORG}`).then((r) => r.text())).trim().split('\r\n').length, 1, 'other org gets an empty export');
});
test('evidence: removal needs reason, is audited, keeps the file, and is reflected in review checks', async () => {
  const a = (await call(OWNER, 'POST', '/api/records', rec({ reporting_month: '2025-05', asset_ref: 'EV-1' }))).data.id;
  const up = (await call(OWNER, 'POST', `/api/records/${a}/evidence?name=bill.pdf`, undefined, Buffer.from('%PDF-1.4 a'))).data.id;
  assert.equal((await call(OWNER, 'POST', `/api/records/${a}/evidence?name=fake.pdf`, undefined, Buffer.from('not a pdf'))).status, 400);
  assert.notEqual((await call(OWNER, 'DELETE', `/api/evidence/${up}`, { reason: '' })).status, 200); assert.notEqual((await call(OTHER, 'DELETE', `/api/evidence/${up}`, { reason: 'x' })).status, 200);
  assert.equal((await call(OWNER, 'DELETE', `/api/evidence/${up}`, { reason: 'Wrong month' })).status, 200);
  const d = (await call(CONS, 'GET', `/api/records/${a}`)).data; assert.equal(d.documents[0].removal_reason, 'Wrong month'); assert.equal(d.docs, 0); assert.ok(d.quality.flags.some((f: any) => f.code === 'NO_EVIDENCE'));
  assert.ok(d.audit.some((x: any) => x.removal_reason === 'Wrong month' && x.table_name === 'supporting_documents')); assert.equal((await raw(ADM, `/api/evidence/${up}`)).status, 200, 'retained for audit');
  assert.equal((await call(OWNER, 'POST', `/api/records/${a}/submit`)).status, 400, 'cannot submit without active evidence');
});
test('review checks: reused evidence is flagged; approval blocked when evidence missing', async () => {
  const mk = async (m: string, asset: string) => (await call(OWNER, 'POST', '/api/records', rec({ reporting_month: m, asset_ref: asset, description: 'x', department_id: undefined }))).data.id;
  const a = await mk('2025-04', 'RE-A'), b = await mk('2025-04', 'RE-B'); for (const r of [a, b]) await call(OWNER, 'POST', `/api/records/${r}/evidence?name=same.pdf`, undefined, Buffer.from('%PDF-1.4 SAME'));
  assert.ok((await call(CONS, 'GET', `/api/records/${a}`)).data.quality.flags.some((f: any) => f.code === 'EVIDENCE_REUSED'));
  await call(OWNER, 'POST', `/api/records/${a}/submit`); await call(CONS, 'POST', `/api/records/${a}/review`, { action: 'start' });
  const doc = (await call(CONS, 'GET', `/api/records/${a}`)).data.documents[0].id; assert.equal((await call(CONS, 'DELETE', `/api/evidence/${doc}`, { reason: 'illegible' })).status, 200);
  const ap = await call(CONS, 'POST', `/api/records/${a}/review`, { action: 'approve' }); assert.equal(ap.status, 400); assert.match(ap.data.error, /evidence/i);
  const dq = (await call(ADM, 'GET', `/api/dashboard?org=${ORG}`)).data.dataQuality; assert.ok(dq.recordsWithErrors >= 1 && dq.averageScore !== null);
});
test('members: invitation permissions, no escalation, existing users, removal', async () => {
  const NEW = '00000000-0000-0000-0000-0000000000b1'; await admin.query(`insert into auth.users(id,email) values ($1,'existing@example.invalid') on conflict do nothing`, [NEW]);
  assert.equal((await call(ADM, 'POST', '/api/members', { org_id: ORG, email: 'fresh.owner@example.invalid', role: 'client_data_owner' })).data.invited, true); assert.deepEqual(invited, ['fresh.owner@example.invalid']);
  assert.equal((await call(ADM, 'POST', '/api/members', { org_id: ORG, email: 'x@example.invalid', role: 'consultant' })).status, 403); assert.equal(invited.length, 1, 'no invite is sent when the permission check fails');
  assert.equal((await call(OWNER, 'POST', '/api/members', { org_id: ORG, email: 'y@example.invalid', role: 'client_management' })).status, 403);
  assert.equal((await call(ADM, 'POST', '/api/members', { org_id: 'bbbbbbbb-0000-0000-0000-000000000000', email: 'z@example.invalid', role: 'client_data_owner' })).status, 403);
  assert.equal((await call(ADM, 'POST', '/api/members', { org_id: ORG, email: 'bad', role: 'client_admin' })).status, 400);
  const ex = await call(CONS, 'POST', '/api/members', { org_id: ORG, email: 'EXISTING@example.invalid', role: 'client_management' }); assert.equal(ex.data.invited, false); assert.equal(invited.length, 1);
  const list = (await call(ADM, 'GET', `/api/members?org=${ORG}`)).data; assert.ok(list.some((m: any) => m.email === 'existing@example.invalid' && m.role === 'client_management'));
  assert.equal((await call(OWNER, 'GET', `/api/members?org=${ORG}`)).data.length, 1, 'a data owner sees only their own membership');
  assert.equal((await call(ADM, 'PATCH', '/api/members', { org_id: ORG, user_id: NEW, role: 'consultant' })).status, 403); assert.equal((await call(ADM, 'PATCH', '/api/members', { org_id: ORG, user_id: NEW, role: 'client_data_owner' })).status, 200);
  assert.equal((await call(ADM, 'DELETE', `/api/members?org=${ORG}&user=${ADM}`)).status, 403, 'cannot remove yourself'); assert.equal((await call(ADM, 'DELETE', `/api/members?org=${ORG}&user=${NEW}`)).status, 200);
});
test('factors: only super admin edits; verified needs a source; versions append; illustrative flag survives', async () => {
  const f = { code: 'TEST-V', category: 'scope1_stationary', activity_type: 'coal', unit: 'kg', value: 2.4, effective_year: 2025, source_org: 'Test Org', source_publication: 'Test Publication 2025', is_illustrative: false };
  assert.equal((await call(CONS, 'POST', '/api/factors', f)).status, 403); assert.equal((await call(OWNER, 'POST', '/api/factors', f)).status, 403);
  assert.equal((await call(SUPER, 'POST', '/api/factors', { ...f, source_publication: '' })).status, 400); assert.equal((await call(SUPER, 'POST', '/api/factors', { ...f, source_org: 'ILLUSTRATIVE' })).status, 400);
  const ok = await call(SUPER, 'POST', '/api/factors', f); assert.equal(ok.status, 201); assert.equal((await call(SUPER, 'POST', `/api/factors/${ok.data.id}/versions`, { value: 2.5, effective_year: 2026 })).data.version, 2);
  assert.equal((await call(CONS, 'POST', `/api/factors/${ok.data.id}/versions`, { value: 9, effective_year: 2026 })).status, 403);
  const list = (await call(CONS, 'GET', '/api/factors')).data; assert.equal(list.find((x: any) => x.code === 'TEST-V').versions, 2); assert.equal(list.find((x: any) => x.code === 'ILL-S-DIESEL').is_illustrative, true);
  const p = await call(OWNER, 'POST', '/api/preview', rec({ fuel_type: 'coal', unit: 'kg', quantity: 10 })); assert.equal(p.data.kgCO2e, 24); assert.equal(p.data.illustrative, false);
  const p26 = await call(OWNER, 'POST', '/api/preview', rec({ fuel_type: 'coal', unit: 'kg', quantity: 10, reporting_month: '2026-02' })); assert.equal(p26.data.factorVersion, 2); assert.equal(p26.data.kgCO2e, 25); assert.equal((await call(OWNER, 'POST', '/api/preview', rec({ fuel_type: 'coal', unit: 'kg', quantity: 10, reporting_month: '2024-02' }))).status, 400, 'no factor effective before 2025');
});

// ---------------- Phase 3 ----------------
const pdfText = (buf: Buffer) => { fs.writeFileSync('/tmp/_t.pdf', buf); return execFileSync('python3', ['-c', "import pypdf;print('\\n'.join(p.extract_text() for p in pypdf.PdfReader('/tmp/_t.pdf').pages))"]).toString(); };
let newOrg: string;
test('org management: only super admin creates; consultant edits assigned org only; client roles cannot edit', async () => {
  const body = { name: 'Phase3 Client Sdn. Bhd.', registration_no: '202601000001', industry: 'Retail', business_activities: 'Shops', country: 'MY', head_office_address: 'Kuala Lumpur', employee_count: 85, reporting_year: 2025, base_year: 2024, boundary_approach: 'operational_control', operational_boundary: 'All leased and owned stores', reporting_currency: 'MYR', period: { label: 'FY2025', start_date: '2025-01-01', end_date: '2025-12-31' } };
  assert.equal((await call(CONS, 'POST', '/api/orgs', body)).status, 403); assert.equal((await call(OWNER, 'POST', '/api/orgs', body)).status, 403); assert.equal((await call(SUPER, 'POST', '/api/orgs', { ...body, boundary_approach: 'whatever' })).status, 400); assert.equal((await call(SUPER, 'POST', '/api/orgs', { name: ' ' })).status, 400);
  const ok = await call(SUPER, 'POST', '/api/orgs', body); assert.equal(ok.status, 201); newOrg = ok.data.id; const g = (await call(SUPER, 'GET', `/api/orgs/${newOrg}`)).data; assert.equal(g.employee_count, 85); assert.equal(g.boundary_approach, 'operational_control'); assert.equal(g.periods.length, 1);
  assert.equal((await call(CONS, 'PUT', `/api/orgs/${newOrg}`, { industry: 'x' })).status, 403, 'consultant not assigned yet');
  assert.equal((await call(SUPER, 'POST', '/api/members', { org_id: newOrg, email: 'demo2@example.invalid', role: 'consultant' })).status, 201);
  assert.equal((await call(CONS, 'PUT', `/api/orgs/${newOrg}`, { industry: 'Retail & Services', employee_count: 90 })).status, 200); assert.equal((await call(SUPER, 'GET', `/api/orgs/${newOrg}`)).data.industry, 'Retail & Services');
  const de = await call(CONS, 'PUT', `/api/orgs/${newOrg}`, { active: false }); assert.ok(de.status >= 400); assert.match(de.data.error, /super administrator/, 'consultant cannot deactivate'); assert.equal((await call(ADM, 'PUT', `/api/orgs/${ORG}`, { industry: 'x' })).status, 403);
  assert.equal((await call(OTHER, 'GET', `/api/orgs/${newOrg}`)).status, 404); assert.equal((await call(OTHER, 'PUT', `/api/orgs/${ORG}`, { industry: 'x' })).status, 403);
  assert.equal((await call(OTHER, 'GET', '/api/overview')).status, 403);
});
test('facilities, departments, subsidiaries, periods: saved to DB with permissions and validation', async () => {
  const e = (uid: string, ent: string, b: any, org = ORG) => call(uid, 'POST', `/api/orgs/${org}/${ent}`, b);
  const sub = await e(CONS, 'subsidiaries', { name: 'ABC Logistics', ownership_pct: 100, country: 'MY' }); assert.equal(sub.status, 201); assert.equal((await e(CONS, 'subsidiaries', { name: 'Bad', ownership_pct: 150 })).status, 400); assert.equal((await e(OWNER, 'subsidiaries', { name: 'Hack' })).status, 403);
  const f = await e(CONS, 'facilities', { name: 'Plant 3', subsidiary_id: sub.data.id, address: 'Klang' }); assert.equal(f.status, 201); assert.equal((await e(CONS, 'facilities', { name: 'plant 3' })).status, 409); assert.equal((await e(CONS, 'facilities', { name: '' })).status, 400); assert.equal((await e(ADM, 'facilities', { name: 'X' })).status, 403);
  assert.equal((await e(CONS, 'departments', { name: 'Finance' })).status, 201); assert.equal((await e(OWNER, 'departments', { name: 'Hack' })).status, 403);
  assert.ok((await call(OWNER, 'GET', `/api/lookups?org=${ORG}`)).data.facilities.some((x: any) => x.name === 'Plant 3'));
  assert.equal((await call(CONS, 'PUT', `/api/orgs/${ORG}/facilities/${f.data.id}`, { active: false })).status, 200); assert.ok(!(await call(OWNER, 'GET', `/api/lookups?org=${ORG}`)).data.facilities.some((x: any) => x.name === 'Plant 3'), 'inactive facilities leave the entry forms');
  assert.equal((await call(OTHER, 'POST', `/api/orgs/${ORG}/facilities`, { name: 'Z' })).status, 403); assert.equal((await e(CONS, 'periods', { label: 'Bad', start_date: '2026-06-01', end_date: '2026-01-01' })).status, 400);
  const per = await e(CONS, 'periods', { label: 'FY2026', start_date: '2026-01-01', end_date: '2026-12-31', status: 'closed' }); assert.equal(per.status, 201);
  const mk = (uid: string) => call(uid, 'POST', '/api/records', rec({ period_id: per.data.id, reporting_month: '2026-03', asset_ref: 'CLOSED-' + uid.slice(-1) })); const cl = await mk(OWNER); assert.equal(cl.status, 400); assert.match(cl.data.error, /closed/i); assert.equal((await mk(CONS)).status, 400, 'Phase 1 (S4): a closed period is locked for reviewers too');
  assert.equal((await call(CONS, 'PUT', `/api/orgs/${ORG}/periods/${per.data.id}`, { status: 'open' })).status, 200);
  assert.equal((await mk(CONS)).status, 201, 'after the period is reopened (audited), data can be entered again');
  const ov = (await call(CONS, 'GET', '/api/overview')).data.orgs.find((o: any) => o.id === ORG); assert.ok(ov.periods.some((q: any) => q.label === 'FY2026') && ov.periods.every((q: any) => 'records' in q && 'pending' in q));
});
test('overview and pending approvals are tenant-scoped', async () => {
  const ov = (await call(CONS, 'GET', '/api/overview')).data.orgs; assert.ok(ov.find((o: any) => o.id === ORG).statusCounts.draft >= 1); assert.ok(ov.some((o: any) => o.id === newOrg));
  const ap = (await call(CONS, 'GET', '/api/approvals')).data; assert.ok(ap.length >= 1 && ap.every((a: any) => ['submitted', 'under_review', 'clarification_required'].includes(a.status))); assert.equal((await call(OTHER, 'GET', '/api/approvals')).status, 403);
});
test('factor library: edit metadata, deactivate, historical versions, frozen definition', async () => {
  const list = (await call(CONS, 'GET', '/api/factors')).data; const tv = list.find((x: any) => x.code === 'TEST-V'), dsl = list.find((x: any) => x.code === 'ILL-S-DIESEL'); assert.equal(tv.active, true);
  assert.equal((await call(CONS, 'PUT', `/api/factors/${tv.id}`, { active: false })).status, 403); assert.equal((await call(SUPER, 'PUT', `/api/factors/${tv.id}`, { active: false })).status, 200);
  const nf = await call(OWNER, 'POST', '/api/preview', rec({ fuel_type: 'coal', unit: 'kg', quantity: 10 })); assert.equal(nf.status, 400); assert.match(nf.data.error, /No emission factor/);
  assert.equal((await call(SUPER, 'PUT', `/api/factors/${tv.id}`, { active: true, source_publication: 'Test Publication 2025 (corrected)' })).status, 200); assert.equal((await call(OWNER, 'POST', '/api/preview', rec({ fuel_type: 'coal', unit: 'kg', quantity: 10 }))).status, 200);
  assert.equal((await call(SUPER, 'PUT', `/api/factors/${dsl.id}`, { unit: 'kg' })).status, 400, 'a factor used in calculations keeps its unit'); assert.equal((await call(SUPER, 'PUT', `/api/factors/${tv.id}`, { source_org: '' , is_illustrative: false })).status, 400);
  const vs = (await call(CONS, 'GET', '/api/factor-versions')).data.filter((v: any) => v.code === 'ILL-S-DIESEL'); assert.equal(vs.length, 2); assert.equal(vs.find((v: any) => v.version === 2).is_latest, true); const v1 = vs.find((v: any) => v.version === 1); assert.equal(v1.is_latest, false); assert.ok(v1.used_in_calculations >= 1);
});
let approvedId: string;
test('quality summary, flag explanations and flag filters', async () => {
  const a = (await call(OWNER, 'POST', '/api/records', rec({ reporting_month: '2025-09', asset_ref: 'RPT-1', description: 'Report test', department_id: undefined }))).data.id; approvedId = a;
  await call(OWNER, 'POST', `/api/records/${a}/evidence?name=rpt.pdf`, undefined, Buffer.from('%PDF-1.4 rpt')); await call(OWNER, 'POST', `/api/records/${a}/submit`); await call(CONS, 'POST', `/api/records/${a}/review`, { action: 'start' }); assert.equal((await call(CONS, 'POST', `/api/records/${a}/review`, { action: 'approve' })).status, 200);
  const q = (await call(CONS, 'GET', `/api/quality?org=${ORG}`)).data; for (const k of ['total', 'approved', 'pending', 'draft', 'rejected', 'clarification', 'missingEvidence', 'illustrativeFactors', 'outliers', 'averageScore']) assert.ok(k in q, k);
  assert.ok(q.approved >= 1 && q.missingEvidence >= 1 && q.illustrativeFactors >= 1); for (const code of Object.keys(q.flagInfo)) assert.ok(q.flagInfo[code].explanation.length > 20 && q.flagInfo[code].action, code); assert.match(q.note, /No record is changed or deleted/);
  const ne = (await call(CONS, 'GET', `/api/records?org=${ORG}&flag=NO_EVIDENCE`)).data; assert.ok(ne.length >= 1 && ne.every((r: any) => r.quality.flags.some((f: any) => f.code === 'NO_EVIDENCE'))); assert.equal((await call(CONS, 'GET', `/api/records?org=${ORG}&flag=NO_EVIDENCE`)).data.length, ne.length);
  const before = (await call(CONS, 'GET', `/api/records?org=${ORG}`)).data.length; await call(CONS, 'GET', `/api/quality?org=${ORG}`); assert.equal((await call(CONS, 'GET', `/api/records?org=${ORG}`)).data.length, before, 'quality never deletes data');
  assert.equal((await call(OTHER, 'GET', `/api/quality?org=${ORG}`)).data.total, 0);
});
test('reports: all 8 types as PDF/XLSX/CSV; approved vs provisional separated; tenant isolation', async () => {
  const types = ['inventory', 'scope1', 'by_category', 'by_facility', 'factor_register', 'activity_register', 'quality', 'monthly'];
  for (const t of types) { const r = await raw(CONS, `/api/reports/${t}?org=${ORG}&period=${PERIOD}&format=pdf`); assert.equal(r.status, 200, t); const buf = Buffer.from(await r.arrayBuffer()); assert.equal(buf.subarray(0, 4).toString(), '%PDF', t); const txt = pdfText(buf); assert.match(txt, /ERTHA ENERGY/); assert.match(txt, /ABC Manufacturing/); assert.match(txt, /FY2025/, t + ' shows the reporting period'); }
  const inv = pdfText(Buffer.from(await (await raw(CONS, `/api/reports/inventory?org=${ORG}&period=${PERIOD}&format=pdf`)).arrayBuffer()));
  for (const m of [/APPROVED Scope 1/, /PROVISIONAL/, /Calculation methodology/, /Reporting boundary/, /Assumptions, exclusions/, /Emission factor references/, /ILLUSTRATIVE/, /DRAFT:/, /3\.000/]) assert.match(inv, m);
  assert.match(inv, /Scope 2 has no records in this report/); assert.match(inv, /Scope 3 has no records in this report/);
  const csv = await (await raw(CONS, `/api/reports/activity_register?org=${ORG}&format=csv`)).text(); assert.ok(csv.includes('provisional') && csv.includes('approved')); assert.ok(csv.startsWith('Report,') || csv.includes('Activity data register'));
  const x = await raw(CONS, `/api/reports/factor_register?org=${ORG}&format=xlsx`); assert.equal(Buffer.from(await x.arrayBuffer()).subarray(0, 2).toString(), 'PK');
  assert.equal((await raw(MGMT, `/api/reports/scope1?org=${ORG}&format=pdf`)).status, 200, 'management can download reports'); assert.equal((await raw(OTHER, `/api/reports/scope1?org=${ORG}&format=pdf`)).status, 404, 'other tenants cannot'); assert.equal((await raw(CONS, `/api/reports/nope?org=${ORG}`)).status, 404); assert.equal((await raw(CONS, `/api/reports/scope1?org=${ORG}&format=doc`)).status, 400);
  const fr = pdfText(Buffer.from(await (await raw(CONS, `/api/reports/factor_register?org=${ORG}&format=pdf`)).arrayBuffer())); assert.match(fr.replace(/\s+/g, ''), /ILL-S-DIESEL/); assert.match(fr, /ILLUSTRATIVE/); assert.match(fr, /Historical factor versions are retained/);
  const qr = pdfText(Buffer.from(await (await raw(CONS, `/api/reports/quality?org=${ORG}&format=pdf`)).arrayBuffer())); assert.match(qr, /Quality flags and what they mean/); assert.match(qr, /No supporting evidence/);
});

// ---------------- Phase 4 (local) ----------------
test('consultant workspace endpoints are Ertha-staff only, enforced server-side', async () => {
  for (const u of [OWNER, ADM, MGMT, OTHER]) { assert.equal((await call(u, 'GET', '/api/overview')).status, 403); assert.equal((await call(u, 'GET', '/api/approvals')).status, 403); }
  for (const u of [CONS, SUPER]) { assert.equal((await call(u, 'GET', '/api/overview')).status, 200); assert.equal((await call(u, 'GET', '/api/approvals')).status, 200); }
});
test('session check: sign-out (session row removed) invalidates the token immediately when SESSION_CHECK=on', async () => {
  const sid = '5e5e5e5e-0000-0000-0000-000000000001', tok = (extra: any = {}) => new SignJWT({ role: 'authenticated', ...extra }).setProtectedHeader({ alg: 'HS256' }).setSubject(OWNER).setAudience('authenticated').setIssuer('https://e2e.invalid/auth/v1').setIssuedAt().setExpirationTime('1h').sign(KEY);
  const hit = async (t: string) => (await fetch(base + '/api/context', { headers: { authorization: 'Bearer ' + t } })).status; const withSid = await tok({ session_id: sid }), noSid = await tok();
  await admin.query('insert into auth.sessions(id,user_id) values ($1,$2) on conflict do nothing', [sid, OWNER]);
  try { process.env.SESSION_CHECK = 'off'; assert.equal(await hit(noSid), 200, 'off: stateless tokens work until expiry'); process.env.SESSION_CHECK = 'on';
    assert.equal(await hit(withSid), 200); assert.equal(await hit(noSid), 401, 'token without session_id refused'); assert.equal((await fetch(base + '/api/context', { headers: { authorization: 'Bearer ' + await new SignJWT({ role: 'authenticated', session_id: sid }).setProtectedHeader({ alg: 'HS256' }).setSubject(CONS).setAudience('authenticated').setIssuer('https://e2e.invalid/auth/v1').setIssuedAt().setExpirationTime('1h').sign(KEY) } })).status, 401, 'session belongs to another user');
    await admin.query('delete from auth.sessions where id = $1', [sid]); assert.equal(await hit(withSid), 401, 'revoked immediately, token not yet expired'); }
  finally { process.env.SESSION_CHECK = 'off'; }
});

// ---------------- Scope 2, Scope 3 and the consolidated inventory ----------------
import ExcelJS from 'exceljs';
const rec2 = (o: any = {}) => ({ org_id: ORG, period_id: PERIOD, facility_id: PLANT1, scope: 2, category: 'electricity', quantity: 10000, unit: 'kWh', reporting_month: '2025-10', asset_ref: 'MTR-1', description: 'Grid electricity (SAMPLE DATA)', ...o });
const rec3 = (o: any = {}) => ({ org_id: ORG, period_id: PERIOD, facility_id: '', scope: 3, category: 'cat6', fuel_type: 'air_short_haul', quantity: 12000, unit: 'pkm', calc_method: 'activity', reporting_month: '2025-10', asset_ref: 'TRIP-1', description: 'Business flights (SAMPLE DATA)', ...o });
let nev = 0; const approveRec = async (id: string) => { await call(OWNER, 'POST', `/api/records/${id}/evidence?name=e${++nev}.pdf`, undefined, Buffer.from(`%PDF-1.4 evidence ${nev} ${id}`)); await call(OWNER, 'POST', `/api/records/${id}/submit`); await call(CONS, 'POST', `/api/records/${id}/review`, { action: 'start' }); return call(CONS, 'POST', `/api/records/${id}/review`, { action: 'approve' }); };
const inv = async (uid = CONS, q = '') => (await call(uid, 'GET', `/api/inventory?org=${ORG}${q}`)).data;
let before: any; const near = (a: number, b: number, m = '') => assert.ok(Math.abs(a - b) < 1e-9, `${m} ${a} != ${b}`);
test('catalogue: 15 Scope 3 categories, Scope 2 energy types, instruments, Malaysian grid regions', async () => {
  const c = (await call(OWNER, 'GET', '/api/catalogue')).data; assert.equal(c.scope3.length, 15); assert.deepEqual(c.scope2.map((x: any) => x.id), ['electricity', 'steam', 'heating', 'cooling']); assert.deepEqual(c.gridRegions.map((x: any) => x.id), ['MY-PEN', 'MY-SAB', 'MY-SAR']); assert.ok(c.instruments.includes('REC'));
  const o = (await call(OWNER, 'GET', '/api/factor-options?category=scope3_cat6')).data; assert.ok(o.some((x: any) => x.activity_type === 'air_short_haul' && x.unit === 'pkm' && x.is_illustrative === true));
});
test('scope 3 categories must be activated by Ertha; exclusions need a reason; clients cannot change settings', async () => {
  before = await inv(); const blocked = await call(OWNER, 'POST', '/api/records', rec3()); assert.equal(blocked.status, 400); assert.match(blocked.data.error, /not activated/);
  assert.equal((await call(OWNER, 'PUT', `/api/orgs/${ORG}/scope3/cat6`, { status: 'active' })).status, 403); assert.equal((await call(ADM, 'PUT', `/api/orgs/${ORG}/scope3/cat6`, { status: 'active' })).status, 403); assert.equal((await call(OTHER, 'PUT', `/api/orgs/${ORG}/scope3/cat6`, { status: 'active' })).status, 403);
  for (const c of ['cat1', 'cat3', 'cat4', 'cat5', 'cat6', 'cat7']) assert.equal((await call(CONS, 'PUT', `/api/orgs/${ORG}/scope3/${c}`, { status: 'active' })).status, 200, c);
  assert.equal((await call(CONS, 'PUT', `/api/orgs/${ORG}/scope3/cat15`, { status: 'excluded' })).status, 400); assert.equal((await call(CONS, 'PUT', `/api/orgs/${ORG}/scope3/cat15`, { status: 'excluded', reason: 'No investments held' })).status, 200); assert.equal((await call(CONS, 'PUT', `/api/orgs/${ORG}/scope3/cat99`, { status: 'active' })).status, 404);
  const g = (await call(OWNER, 'GET', `/api/orgs/${ORG}/scope3`)).data; assert.equal(g.length, 15); assert.equal(g.find((x: any) => x.n === 6).status, 'active'); assert.equal(g.find((x: any) => x.n === 15).reason, 'No investments held'); assert.equal(g.find((x: any) => x.n === 2).status, 'not_assessed'); assert.equal((await call(OTHER, 'GET', `/api/orgs/${ORG}/scope3`)).data.every((x: any) => x.status === 'not_assessed'), true, 'other tenants see nothing of this org');
});
test('scope 2 preview: location-based, market-based with instruments, residual mix, fallback and grid-region selection', async () => {
  const pv = (o: any) => call(OWNER, 'POST', '/api/preview', rec2(o));
  const a = await pv({ details: { renewable: { quantity: 4000, instrument_type: 'REC', reference: 'REC-2025-0042' } } }); assert.equal(a.status, 200); near(a.data.kgCO2e, 5000, 'location'); near(a.data.market.kgCO2e, 3600, 'market'); assert.match(a.data.market.basis, /REC.*residual mix/); assert.equal(a.data.illustrative, true); assert.equal(a.data.factorGeography, 'MY-PEN'); assert.equal(a.data.market.lines.length, 2);
  const b = await pv({ facility_id: PLANT2 }); near(b.data.kgCO2e, 6000, 'Sabah grid'); near(b.data.market.kgCO2e, 6000); assert.match(b.data.market.notes.join(' '), /grid-average factor was used/);
  const c = await pv({ details: { grid_region: 'MY-SAR' } }); near(c.data.kgCO2e, 4000, 'Sarawak override'); const d = await pv({ details: { renewable: { quantity: 10000, instrument_type: 'PPA', reference: 'PPA-7' } } }); near(d.data.market.kgCO2e, 0); near(d.data.kgCO2e, 5000);
  const s = await pv({ details: { supplier_factor: { value: 0.3, unit: 'kWh', source: 'Supplier statement 2025' } } }); near(s.data.market.kgCO2e, 3000); assert.equal(s.data.market.factors.at(-1).userSupplied, true);
  for (const [o, re] of [[{ unit: 'L' }, /not valid for method|Incompatible/], [{ details: { renewable: { quantity: 20000, instrument_type: 'REC', reference: 'R' } } }, /cannot exceed/], [{ details: { renewable: { quantity: 100, instrument_type: 'REC' } } }, /reference is required/], [{ details: { supplier_factor: { value: 0.3, unit: 'kWh' } } }, /source/], [{ quantity: 0 }, /greater than zero/], [{ category: 'cat1' }, /Scope 2 energy type/]] as any) { const x = await pv(o); assert.equal(x.status, 400); assert.match(x.data.error, re); }
  const st = await pv({ category: 'steam', unit: 'GJ', quantity: 10 }); near(st.data.kgCO2e, 700); const cl = await pv({ category: 'cooling', unit: 'MWh', quantity: 2 }); near(cl.data.kgCO2e, 600);
});
let s2id: string;
test('scope 2 workflow: save, evidence, review, approval; market-based result is stored with the calculation', async () => {
  const c = await call(OWNER, 'POST', '/api/records', rec2({ details: { renewable: { quantity: 4000, instrument_type: 'REC', reference: 'REC-2025-0042' } } })); assert.equal(c.status, 201); s2id = c.data.id; assert.equal((await call(OWNER, 'POST', '/api/records', rec2({ details: { renewable: { quantity: 4000, instrument_type: 'REC', reference: 'REC-2025-0042' } } }))).status, 409, 'duplicate meter entry rejected');
  assert.equal((await call(OWNER, 'POST', `/api/records/${s2id}/submit`)).status, 400, 'evidence required for scope 2 too'); assert.equal((await approveRec(s2id)).status, 200);
  const d = (await call(CONS, 'GET', `/api/records/${s2id}`)).data; assert.equal(d.status, 'approved'); near(d.emissions.tCO2e, 5); near(d.emissions.market.tCO2e, 3.6); assert.equal(d.emissions.basis, 'approved'); assert.equal(d.details.renewable.reference, 'REC-2025-0042');
  const regs = (await call(CONS, 'GET', `/api/records?org=${ORG}&scope=2`)).data; assert.ok(regs.length >= 1 && regs.every((x: any) => x.scope === 2)); assert.ok((await call(CONS, 'GET', `/api/records?org=${ORG}&scope=1`)).data.every((x: any) => x.scope === 1));
});
test('scope 3: activity, spend, mass x distance and supplier-specific methods calculate and block invalid input', async () => {
  const pv = (o: any) => call(OWNER, 'POST', '/api/preview', rec3(o));
  near((await pv({})).data.kgCO2e, 1800); near((await pv({ category: 'cat1', fuel_type: 'goods_general_spend', quantity: 50000, unit: 'MYR', calc_method: 'spend' })).data.kgCO2e, 20000);
  const md = await pv({ category: 'cat4', fuel_type: 'road_freight', quantity: 20, unit: 't', distance_km: 150, calc_method: 'mass_distance' }); near(md.data.kgCO2e, 300); assert.match(md.data.derivation, /3000 tkm/);
  const sp = await pv({ category: 'cat6', fuel_type: 'hotel_night', quantity: 3, unit: 'night', calc_method: 'supplier', details: { supplier_factor: { value: 25, unit: 'night', source: 'Hotel statement 2025-10' } } }); near(sp.data.kgCO2e, 75); assert.equal(sp.data.factorKind, 'supplier');
  for (const [o, re] of [[{ category: 'cat1', fuel_type: 'goods_general_spend', quantity: 1000, unit: 'USD', calc_method: 'spend' }, /Incompatible/], [{ category: 'cat4', fuel_type: 'road_freight', quantity: 20, unit: 't', calc_method: 'mass_distance' }, /Distance/], [{ category: 'cat7', fuel_type: 'car_petrol', quantity: 10, unit: 'MYR', calc_method: 'spend' }, /supports/], [{ fuel_type: 'teleportation' }, /No emission factor/], [{ calc_method: 'supplier' }, /Supplier-specific/], [{ category: 'cat16' }, /Invalid Scope 3/]] as any) { const x = await pv(o); assert.equal(x.status, 400, JSON.stringify(o)); assert.match(x.data.error, re); }
  const na = await call(OWNER, 'POST', '/api/records', rec3({ category: 'cat2', fuel_type: 'capital_goods_spend', quantity: 1, unit: 'MYR', calc_method: 'spend' })); assert.equal(na.status, 400); assert.match(na.data.error, /not activated/);
});
let s3ids: string[] = [];
test('scope 3 workflow: approve activity, spend, mass x distance and supplier-specific records', async () => {
  const defs = [rec3({ asset_ref: 'TRIP-1' }), rec3({ category: 'cat1', fuel_type: 'goods_general_spend', quantity: 50000, unit: 'MYR', calc_method: 'spend', asset_ref: 'PO-1' }), rec3({ category: 'cat4', fuel_type: 'road_freight', quantity: 20, unit: 't', distance_km: 150, calc_method: 'mass_distance', asset_ref: 'FRT-1' }),
    rec3({ category: 'cat6', fuel_type: 'hotel_night', quantity: 3, unit: 'night', calc_method: 'supplier', asset_ref: 'HOTEL-1', details: { supplier_factor: { value: 25, unit: 'night', source: 'Hotel statement 2025-10' } } })];
  for (const d of defs) { const c = await call(OWNER, 'POST', '/api/records', d); assert.equal(c.status, 201, JSON.stringify(c.data)); s3ids.push(c.data.id); assert.equal((await approveRec(c.data.id)).status, 200); }
  const sup = (await call(CONS, 'GET', `/api/records/${s3ids[3]}`)).data; assert.equal(sup.status, 'approved'); near(sup.emissions.tCO2e, 0.075); assert.equal(sup.factor_version_id, null); assert.equal((await call(OWNER, 'PUT', `/api/records/${s3ids[0]}`, rec3({ quantity: 1 }))).status, 403, 'approved scope 3 is locked');
});
test('consolidated inventory: scopes, both Scope 2 methods, categories, facilities, months, periods, completeness', async () => {
  const now = await inv(); const dlt = (k: string, g: (x: any) => number) => g(now) - g(before); near(dlt('s2', (x) => x.approved.scope2_location), 5, 'S2 location'); near(dlt('s2m', (x) => x.approved.scope2_market), 3.6, 'S2 market'); near(dlt('s3', (x) => x.approved.scope3), 1.8 + 20 + 0.3 + 0.075, 'S3'); near(dlt('s1', (x) => x.approved.scope1), 0, 'S1 unchanged');
  near(now.approved.total_location, now.approved.scope1 + now.approved.scope2_location + now.approved.scope3); near(now.approved.total_market, now.approved.scope1 + now.approved.scope2_market + now.approved.scope3); assert.ok(now.approved.total_location - now.approved.total_market > 1.39 && now.approved.total_location - now.approved.total_market < 1.41, 'methods are reported separately, never summed');
  const cat6 = now.byCategory.find((c: any) => c.scope === 3 && c.category === 'cat6'); near(cat6.approved_tCO2e, 1.8 + 0.075); assert.equal(cat6.label, 'Cat 6: Business travel'); assert.ok(now.byCategory.some((c: any) => c.scope === 2 && c.label === 'Purchased electricity') && now.byCategory.some((c: any) => c.scope === 1));
  const plant1 = now.byFacility.find((f: any) => f.facility === 'Plant 1'); assert.ok(plant1.scope2_location >= 5 && plant1.scope2_market >= 3.6); assert.ok(now.byFacility.some((f: any) => f.facility.startsWith('Organisation-level')), 'scope 3 without facility is shown');
  const oct = now.byMonth.find((m: any) => m.month === '2025-10'); near(oct.scope2_location, 5); near(oct.scope2_market, 3.6); assert.ok(oct.scope3 > 22); assert.ok(now.byPeriod.find((p: any) => p.period === 'FY2025').total_location > 0);
  assert.ok(now.completeness[2].approved >= 1 && now.completeness[3].approved >= 4 && now.completeness[1].total >= 1); assert.deepEqual([now.scope3Categories.active, now.scope3Categories.excluded, now.scope3Categories.notAssessed, now.scope3Categories.withData], [6, 1, 8, 3]); assert.equal(now.illustrative, true); assert.match(now.note, /never added together/);
  assert.equal(now.provisional.total_location >= 0, true); const only3 = await inv(CONS, '&scope=3'); near(only3.approved.scope1, 0); near(only3.approved.scope2_location, 0); near(only3.approved.scope3, now.approved.scope3);
  const o = await inv(OTHER); near(o.approved.total_location, 0); assert.equal(o.completeness[1].total + o.completeness[2].total + o.completeness[3].total, 0, 'other tenant sees nothing');
});
test('emissions intensity uses period denominators', async () => {
  assert.equal((await inv()).intensity?.location.perEmployee ?? null, null, 'not configured yet');
  assert.equal((await call(CONS, 'PUT', `/api/orgs/${ORG}/periods/${PERIOD}`, { employees: 100, revenue: 5000000, floor_area_m2: 2500, production_output: 800, production_unit: 'tonnes' })).status, 200); assert.equal((await call(OWNER, 'PUT', `/api/orgs/${ORG}/periods/${PERIOD}`, { employees: 1 })).status, 403);
  const i = await inv(CONS, `&period=${PERIOD}`); const T = i.approved.total_location, M = i.approved.total_market; near(i.intensity.location.perEmployee, T / 100); near(i.intensity.location.perMillionRevenue, T / 5); near(i.intensity.location.kgPerM2, (T * 1000) / 2500); near(i.intensity.location.perProductionUnit, T / 800); near(i.intensity.market.perEmployee, M / 100); assert.equal(i.intensity.denominators.production_unit, 'tonnes');
});
test('quality flags for scope 2/3: spend-based, supplier factor, assumptions, market fallback, duplicates', async () => {
  const mk = async (d: any) => (await call(OWNER, 'POST', '/api/records', d)).data.id; const codes = async (id: string) => (await call(CONS, 'GET', `/api/records/${id}`)).data.quality.flags.map((f: any) => f.code);
  const a = await mk(rec3({ category: 'cat7', fuel_type: 'car_petrol', quantity: 5000, unit: 'pkm', asset_ref: 'COMM-1', description: '' })); assert.ok((await codes(a)).includes('ASSUMPTIONS_MISSING'));
  const b = await mk(rec3({ category: 'cat1', fuel_type: 'goods_general_spend', quantity: 777, unit: 'MYR', calc_method: 'spend', asset_ref: 'PO-9' })); assert.ok((await codes(b)).includes('SPEND_BASED'));
  const c = await mk(rec3({ category: 'cat5', fuel_type: 'waste_landfill', quantity: 300, unit: 'kg', asset_ref: 'W-1' })); const d2 = await mk(rec3({ category: 'cat5', fuel_type: 'waste_landfill', quantity: 300, unit: 'kg', asset_ref: 'W-2' })); assert.ok((await codes(c)).includes('POSSIBLE_DUPLICATE'));
  const e = await mk(rec2({ facility_id: PLANT2, reporting_month: '2025-11', asset_ref: 'MTR-S' })); assert.ok((await codes(e)).includes('MARKET_FALLBACK')); const f = await mk(rec2({ reporting_month: '2025-11', asset_ref: 'MTR-SUP', details: { supplier_factor: { value: 0.3, unit: 'kWh', source: 'Supplier statement' } } })); assert.ok((await codes(f)).includes('SUPPLIER_FACTOR'));
  const q = (await call(CONS, 'GET', `/api/quality/flags`)).data; for (const k of ['SPEND_BASED', 'SUPPLIER_FACTOR', 'MARKET_FALLBACK', 'POSSIBLE_DUPLICATE', 'ASSUMPTIONS_MISSING']) assert.ok(q[k].explanation.length > 30 && q[k].action, k);
});
test('factor library: category validation, geographic specificity, deactivation', async () => {
  const f = { code: 'ILL-TEST-GRID-GLOBAL', category: 'scope2_electricity', activity_type: 'electricity', unit: 'kWh', value: 0.9, effective_year: 2025, source_org: 'ILLUSTRATIVE', source_publication: 'Test placeholder', is_illustrative: true };
  assert.equal((await call(SUPER, 'POST', '/api/factors', { ...f, category: 'scope3_cat16' })).status, 400); assert.equal((await call(CONS, 'POST', '/api/factors', f)).status, 403); const ok = await call(SUPER, 'POST', '/api/factors', f); assert.equal(ok.status, 201);
  const pv = async (fid: string) => (await call(OWNER, 'POST', '/api/preview', rec2({ facility_id: fid }))).data; near((await pv(PLANT1)).kgCO2e, 5000, 'regional factor beats global');
  const nf = await call(CONS, 'POST', `/api/orgs/${ORG}/facilities`, { name: 'Plant NoRegion' }); assert.equal(nf.status, 201); const g = await pv(nf.data.id); near(g.kgCO2e, 9000, 'no region falls back to the global factor'); assert.equal(g.factorGeography, null);
  assert.equal((await call(SUPER, 'PUT', `/api/factors/${ok.data.id}`, { active: false })).status, 200); assert.equal((await call(OWNER, 'POST', '/api/preview', rec2({ facility_id: nf.data.id }))).status, 400, 'deactivated factor is not used; missing factor blocks (never substituted)');
});
test('reports across scopes: consistent figures in PDF, Excel and CSV; boundary, methodology, exclusions, intensity, instruments', async () => {
  const i = await inv(CONS, `&period=${PERIOD}`); const lab: Record<string, string> = { 'APPROVED Scope 1 (official inventory)': i.approved.scope1, 'APPROVED Scope 2, location-based': i.approved.scope2_location, 'APPROVED Scope 2, market-based': i.approved.scope2_market, 'APPROVED Scope 3': i.approved.scope3, 'APPROVED TOTAL, location-based (Scope 1 + Scope 2 location + Scope 3)': i.approved.total_location, 'APPROVED TOTAL, market-based (Scope 1 + Scope 2 market + Scope 3)': i.approved.total_market } as any;
  const rep = (t: string, fmt: string) => raw(CONS, `/api/reports/${t}?org=${ORG}&period=${PERIOD}&format=${fmt}`);
  const csv = await (await rep('inventory', 'csv')).text(); for (const [k, v] of Object.entries(lab)) assert.ok(csv.includes(`${k.includes(',') ? '"' + k + '"' : k},${(+v).toFixed(3)}`), `csv ${k} ${(+v).toFixed(3)}`);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load((await (await rep('inventory', 'xlsx')).arrayBuffer()) as any); const ws = wb.getWorksheet('Emissions summary')!; const xl: Record<string, string> = {}; ws.eachRow((row) => { xl[String(row.getCell(1).value)] = String(row.getCell(2).value); }); for (const [k, v] of Object.entries(lab)) assert.equal(xl[k], (+v).toFixed(3), `xlsx ${k}`);
  const pdf = pdfText(Buffer.from(await (await rep('inventory', 'pdf')).arrayBuffer())); const flat = pdf.replace(/\s+/g, ' '); for (const [k, v] of Object.entries(lab)) assert.ok(flat.includes(`${k.replace(/\s+/g, ' ')} ${(+v).toFixed(3)}`) || (flat.includes((+v).toFixed(3)) && flat.includes(k.slice(0, 22))), `pdf ${k}`);
  for (const m of [/Scope 3 category coverage/, /Excluded/, /No investments held/, /Not assessed/, /Emissions intensity/, /tCO2e per employee/, /Reporting boundary/, /operational control|Not configured/, /Scope 2 market-based/, /residual mix/, /never added together/, /Scope 3 categories excluded/, /not yet assessed/, /USER-SUPPLIED/, /DRAFT:/]) assert.match(flat, m);
  const s2 = pdfText(Buffer.from(await (await rep('scope2', 'pdf')).arrayBuffer())).replace(/\s+/g, ' '); assert.match(s2, /Scope 2 market-based detail/); assert.match(s2, /REC-2025-0042/); assert.match(s2, /APPROVED Scope 2, location-based/);
  const s3 = pdfText(Buffer.from(await (await rep('scope3', 'pdf')).arrayBuffer())).replace(/\s+/g, ' '); assert.match(s3, /Calculation method/); assert.match(s3, /Cat 6: Business travel/); assert.doesNotMatch(s3, /APPROVED Scope 2/);
  const cat = await (await rep('by_category', 'csv')).text(); assert.ok(cat.includes('Scope 3: Cat 6: Business travel') && cat.includes('Scope 2: Purchased electricity'));
  const fr = (await (await rep('factor_register', 'csv')).text()); assert.ok(fr.includes('ILL-SCOPE2-ELECTRICITY-ELECTRICITY-MY-PEN') && fr.includes('USER-SUPPLIED (evidence required)') && fr.includes('SUPPLIER-SPECIFIC'));
  const only1 = (await (await rep('scope1', 'csv')).text()); assert.ok(!only1.includes('APPROVED Scope 2')); assert.equal((await raw(OTHER, `/api/reports/inventory?org=${ORG}&format=pdf`)).status, 404);
  const ar = await (await rep('activity_register', 'csv')).text(); assert.ok(ar.includes('Market tCO2e') && ar.includes('MTR-1') === false || ar.includes('electricity'));
});
test('approved scope 2/3 results are unchanged when new factor versions are added', async () => {
  const before2 = (await call(CONS, 'GET', `/api/records/${s2id}`)).data.emissions; const lib = (await call(SUPER, 'GET', '/api/factors')).data; for (const cat of ['scope2_electricity', 'scope2_residual_mix']) { const f = lib.find((x: any) => x.category === cat && x.activity_type === 'electricity' && x.geography === 'MY-PEN'); assert.ok(f, cat); assert.equal((await call(SUPER, 'POST', `/api/factors/${f.id}/versions`, { value: 0.99, effective_year: 2025 })).status, 201); }
  const after = (await call(CONS, 'GET', `/api/records/${s2id}`)).data.emissions; near(after.tCO2e, before2.tCO2e); near(after.market.tCO2e, before2.market.tCO2e); assert.equal(after.factorVersion, before2.factorVersion); const now = await inv(); near(now.approved.scope2_location, (await inv(CONS)).approved.scope2_location);
  near((await call(OWNER, 'POST', '/api/preview', rec2())).data.kgCO2e, 9900, 'new drafts use the new version');
});
test('import: scope 2 and scope 3 rows validate and import as drafts only', async () => {
  const H = 'reporting_month,facility,department,scope,category,fuel_type,quantity,unit,asset_ref,description,remarks,distance_km,calc_method,grid_region,renewable_qty,instrument_type,instrument_ref,supplier_factor,supplier_unit,supplier_source,assumptions\n';
  const ok = '2025-12,Plant 1,,2,electricity,,2000,kWh,IMP-S2,Imported,,,,MY-PEN,500,REC,REC-IMP-1,,,,\n2025-12,,,3,cat6,rail,800,pkm,IMP-S3,Imported,,,activity,,,,,,,,\n';
  const bad = '2025-12,Plant 1,,2,electricity,,2000,kWh,IMP-S2B,x,,,,MY-PEN,500,REC,,,,,\n2025-12,,,3,cat8,leased_asset_spend,1000,MYR,IMP-X,x,,,spend,,,,,,,,\n2025-12,,,3,cat6,rail,800,pkm,IMP-S3C,x,,,supplier,,,,,,,,\n';
  const r = await imp(OWNER, 'dry_run=1', H + ok); assert.equal(r.data.valid, 2, JSON.stringify(r.data.errors)); const b = await imp(OWNER, '', H + ok + bad); assert.equal(b.data.errors.length, 3); assert.match(b.data.errors[0].message, /reference is required/); assert.match(b.data.errors[1].message, /not activated/); assert.match(b.data.errors[2].message, /Supplier-specific/); assert.equal(b.data.committed, false);
  const c = await imp(OWNER, '', H + ok); assert.equal(c.status, 201); assert.equal(c.data.saved, 2); const rows = (await call(CONS, 'GET', `/api/records?org=${ORG}&from=2025-12&to=2025-12`)).data; assert.ok(rows.length >= 2 && rows.every((x: any) => x.status === 'draft'));
});

test('pending approvals and the consultant overview include Scope 2 and Scope 3 submissions', async () => {
  const a = await call(OWNER, 'POST', '/api/records', rec2({ reporting_month: '2025-09', asset_ref: 'APPR-S2', details: null })); await call(OWNER, 'POST', `/api/records/${a.data.id}/evidence?name=ap2.pdf`, undefined, Buffer.from('%PDF-1.4 approvals s2')); assert.equal((await call(OWNER, 'POST', `/api/records/${a.data.id}/submit`)).status, 200);
  const b = await call(OWNER, 'POST', '/api/records', rec3({ reporting_month: '2025-09', asset_ref: 'APPR-S3', category: 'cat7', fuel_type: 'car_petrol', quantity: 100, unit: 'pkm', details: { assumptions: 'sample' } })); await call(OWNER, 'POST', `/api/records/${b.data.id}/evidence?name=ap3.pdf`, undefined, Buffer.from('%PDF-1.4 approvals s3')); assert.equal((await call(OWNER, 'POST', `/api/records/${b.data.id}/submit`)).status, 200);
  const ap = (await call(CONS, 'GET', '/api/approvals')).data; assert.ok(ap.some((x: any) => x.id === a.data.id && x.scope === 2) && ap.some((x: any) => x.id === b.data.id && x.scope === 3));
  const ov = (await call(CONS, 'GET', '/api/overview')).data.orgs.find((o: any) => o.id === ORG); assert.ok(ov.pending >= 2 && ov.approved_tCO2e > 0);
  // All three scopes per client, approved and provisional kept apart; totals use Scope 2 location-based.
  const A = ov.approved, P = ov.provisional; assert.ok(A.scope1 > 0 && A.scope2_location > 0 && A.scope3 > 0, 'approved Scope 1, 2 and 3 all present');
  assert.ok(Math.abs(A.total_location - (A.scope1 + A.scope2_location + A.scope3)) < 1e-9 && Math.abs(ov.approved_tCO2e - A.total_location) < 1e-9 && Math.abs(A.total_market - (A.scope1 + A.scope2_market + A.scope3)) < 1e-9);
  assert.ok(P.scope2_location > 0 && P.scope3 > 0, 'the submitted Scope 2 and 3 records count as provisional');
  const inv = (await call(CONS, 'GET', `/api/inventory?org=${ORG}`)).data; assert.ok(Array.isArray(inv.provisionalByMonth) && inv.provisionalByMonth.some((m: any) => m.month === '2025-09' && m.scope2_location > 0 && m.scope3 > 0));
  const pp = inv.provisionalByPeriod.reduce((t: number, x: any) => t + x.total_location, 0); assert.ok(Math.abs(pp - inv.provisional.total_location) < 1e-6, 'provisional by period adds up to the provisional total');
});

// ---------------- Phase 1 security hardening ----------------
const upload = (uid: string, id: string, tag: string) => call(uid, 'POST', `/api/records/${id}/evidence?name=invoice-${tag}.pdf`, undefined, Buffer.from('%PDF-1.4 phase1 ' + tag));
test('Phase 1 (S2): the consultant who entered a record cannot approve it; a second reviewer can', async () => {
  const c = await call(CONS, 'POST', '/api/records', rec({ fuel_type: 'lpg', unit: 'kg', quantity: 50, reporting_month: '2025-11', asset_ref: 'P1-SOD' })); assert.equal(c.status, 201); const id = c.data.id;
  assert.equal((await upload(CONS, id, 'sod')).status, 201); assert.equal((await call(CONS, 'POST', `/api/records/${id}/submit`)).status, 200);
  assert.equal((await call(CONS, 'POST', `/api/records/${id}/review`, { action: 'start' })).status, 200);
  const self = await call(CONS, 'POST', `/api/records/${id}/review`, { action: 'approve' }); assert.equal(self.status, 403); assert.match(self.data.error, /Segregation of duties/);
  assert.match((await call(CONS, 'GET', `/api/records/${id}`)).data.approvalBlockedReason, /another reviewer/); assert.equal((await call(SUPER, 'GET', `/api/records/${id}`)).data.approvalBlockedReason, null);
  assert.equal((await call(SUPER, 'POST', `/api/records/${id}/review`, { action: 'approve' })).status, 200);
  const r = (await call(ADM, 'GET', `/api/records/${id}`)).data; assert.equal(r.status, 'approved'); assert.equal(r.emissions.basis, 'approved');
  // the stored figure is the engine's figure: 50 kg x the library factor for LPG
  const f = (await admin.query(`select v.value from emission_factor_versions v join emission_factors f on f.id = v.factor_id where f.category = 'scope1_stationary' and f.activity_type = 'lpg' order by v.effective_year desc, v.version desc limit 1`)).rows[0];
  assert.ok(Math.abs(r.emissions.kgCO2e - 50 * Number(f.value)) < 1e-9, 'approved value equals quantity x factor');
});
test('Phase 1 (S2): a reviewer who corrects the data during review cannot then approve it', async () => {
  const c = await call(OWNER, 'POST', '/api/records', rec({ fuel_type: 'lpg', unit: 'kg', quantity: 20, reporting_month: '2025-10', asset_ref: 'P1-EDIT' })); assert.equal(c.status, 201); const id = c.data.id;
  assert.equal((await upload(OWNER, id, 'edit')).status, 201); assert.equal((await call(OWNER, 'POST', `/api/records/${id}/submit`)).status, 200);
  // the consultant corrects the quantity through the same database path the API uses (as role authenticated, RLS applies)
  const cl = await admin.connect(); try { await cl.query('begin'); await cl.query('set local role authenticated'); await cl.query("select set_config('request.jwt.claim.sub',$1,true)", [CONS]);
    await cl.query('update activity_records set quantity = 25 where id = $1', [id]); await cl.query('commit'); } finally { cl.release(); }
  assert.equal((await call(CONS, 'POST', `/api/records/${id}/review`, { action: 'start' })).status, 200);
  const self = await call(CONS, 'POST', `/api/records/${id}/review`, { action: 'approve' }); assert.equal(self.status, 403);
  assert.equal((await call(SUPER, 'POST', `/api/records/${id}/review`, { action: 'approve' })).status, 200);
});
test('Phase 1 (S6): a data owner cannot change another person\'s record', async () => {
  const c = await call(ADM, 'POST', '/api/records', rec({ fuel_type: 'lpg', unit: 'kg', quantity: 5, reporting_month: '2025-09', asset_ref: 'P1-OWN' })); assert.equal(c.status, 201);
  const put = await call(OWNER, 'PUT', `/api/records/${c.data.id}`, rec({ fuel_type: 'lpg', unit: 'kg', quantity: 6, reporting_month: '2025-09', asset_ref: 'P1-OWN' })); assert.equal(put.status, 403); assert.match(put.data.error, /only change records you own/);
  assert.equal((await call(OWNER, 'POST', `/api/records/${c.data.id}/submit`)).status, 403);
});
test('Phase 1 (S1): calculations are only stored by the server engine; a mismatched value is refused', async () => {
  const id = (await admin.query("select id from activity_records where status = 'approved' limit 1")).rows[0].id;
  const cl = await admin.connect(); try { await cl.query('begin'); await cl.query('set local role authenticated'); await cl.query("select set_config('request.jwt.claim.sub',$1,true)", [CONS]);
    await assert.rejects(cl.query(`insert into calculation_results(record_id,org_id,kgco2e,trace,factor_version_id,quantity,unit,inputs_md5) select id,org_id,1,'{"kgCO2e":2}',factor_version_id,quantity,unit,record_inputs_md5(r) from activity_records r where id=$1`, [id]), /does not match/);
  } finally { await cl.query('rollback').catch(() => {}); cl.release(); }
});

// ---------------- Step 1: sharper carbon accounting (ASUENE-inspired roadmap) ----------------
// TEST VALUES ONLY: arbitrary factor numbers used to check arithmetic and rules, not real emission factors.
const sf = (o: any) => ({ category: 'scope1_stationary', unit: 'L', effective_year: 2025, is_illustrative: true, source_org: 'Test Org', source_publication: 'Test Publication', ...o });
test('Step 1: verified factors are preferred over illustrative ones, even when the illustrative one is more specific', async () => {
  assert.equal((await call(SUPER, 'POST', '/api/factors', sf({ code: 'S1-PREF-ILL', activity_type: 's1pref', geography: 'MY', value: 9 }))).status, 201);
  let p = await call(OWNER, 'POST', '/api/preview', rec({ fuel_type: 's1pref', quantity: 10 })); assert.equal(p.data.factorId, 'S1-PREF-ILL'); assert.equal(p.data.kgCO2e, 90);
  assert.equal((await call(SUPER, 'POST', '/api/factors', sf({ code: 'S1-PREF-VER', activity_type: 's1pref', value: 3, is_illustrative: false, source_url: 'https://example.org/test' }))).status, 201);
  p = await call(OWNER, 'POST', '/api/preview', rec({ fuel_type: 's1pref', quantity: 10 })); assert.equal(p.data.factorId, 'S1-PREF-VER'); assert.equal(p.data.kgCO2e, 30); assert.equal(p.data.illustrative, false); assert.equal(p.data.factorSourceUrl, 'https://example.org/test');
});
test('Step 1: an older factor year is used openly, never silently (trace + FACTOR_YEAR_FALLBACK flag)', async () => {
  assert.equal((await call(SUPER, 'POST', '/api/factors', sf({ code: 'S1-OLD', activity_type: 's1old', value: 2, effective_year: 2023 }))).status, 201);
  const p = await call(OWNER, 'POST', '/api/preview', rec({ fuel_type: 's1old', quantity: 5 })); assert.equal(p.data.factorYear, 2023); assert.equal(p.data.recordYear, 2025);
  const id = (await call(OWNER, 'POST', '/api/records', rec({ fuel_type: 's1old', quantity: 5, reporting_month: '2025-04' }))).data.id; const r = (await call(OWNER, 'GET', `/api/records/${id}`)).data;
  const fl = r.quality.flags.find((f: any) => f.code === 'FACTOR_YEAR_FALLBACK'); assert.ok(fl); assert.match(fl.message, /2025.*2023/);
  const same = (await call(OWNER, 'POST', '/api/preview', rec())).data; assert.equal(same.factorYear, 2025); assert.equal(same.recordYear, 2025);
});
test('Step 1: factors can record a CO2/CH4/N2O split; CO2e is derived and the calculation shows the breakdown', async () => {
  const bad = await call(SUPER, 'POST', '/api/factors', sf({ code: 'S1-GAS-BAD', activity_type: 's1gasbad', co2: 1, ch4: 0.1, n2o: 0.01 })); assert.equal(bad.status, 400); assert.match(bad.data.error, /GWP/);
  assert.match((await call(SUPER, 'POST', '/api/factors', sf({ code: 'S1-GAS-BAD', activity_type: 's1gasbad', value: 99, co2: 1, ch4: 0.1, n2o: 0.01, gwp_version: 'AR6' }))).data.error, /does not match/);
  const ok = await call(SUPER, 'POST', '/api/factors', sf({ code: 'S1-GAS', activity_type: 's1gas', co2: 2, ch4: 0.01, n2o: 0.001, gwp_version: 'AR6' })); assert.equal(ok.status, 201);
  const v = (await call(SUPER, 'GET', `/api/factors/${ok.data.id}/versions`)).data[0]; assert.equal(Number(v.value), 2 + 0.279 + 0.273); assert.equal(v.gwp_version, 'AR6');
  const p = await call(OWNER, 'POST', '/api/preview', rec({ fuel_type: 's1gas', quantity: 100 })); assert.equal(p.data.kgCO2e, 255.2); assert.equal(p.data.gwpVersion, 'AR6'); assert.deepEqual(p.data.gasBreakdownKgCO2e, { CO2: 200, CH4: 27.9, N2O: 27.3 });
  assert.equal((await call(SUPER, 'POST', `/api/factors/${ok.data.id}/versions`, { co2: 2, ch4: 0.01, n2o: 0.001, gwp_version: 'AR5', effective_year: 2026 })).status, 201);
  assert.equal((await call(SUPER, 'PUT', `/api/factors/${ok.data.id}`, { source_url: 'ftp://nope' })).status, 400);
});
const csv = (rows: string[][]) => Buffer.from(rows.map((r) => r.join(',')).join('\n'));
const H = ['code', 'category', 'activity_type', 'geography', 'unit', 'value', 'co2', 'ch4', 'n2o', 'gwp_version', 'effective_year', 'publication_year', 'source_org', 'source_publication', 'source_url', 'methodology', 'is_illustrative'];
test('Step 1: bulk factor upload is super-admin only, all-or-nothing, with a dry run', async () => {
  const tpl = await fetch(base + '/api/factors/import/template', { headers: { authorization: 'Bearer ' + await tokenFor(SUPER) } }); assert.equal(tpl.status, 200); const t = await tpl.text(); assert.match(t, /^code,category/); assert.match(t, /EXAMPLE-/);
  const good = [H, ['S1-IMP-A', 'scope1_stationary', 's1impa', 'MY', 'L', '1.5', '', '', '', '', '2025', '2025', 'Test Org', 'Test Pub', '', 'test', 'no'], ['S1-IMP-B', 'scope1_stationary', 's1impb', '', 'kg', '', '1', '0', '0.001', 'AR5', '2025', '', 'Test Org', 'Test Pub', '', '', ''], ['ILL-S-DIESEL', 'scope1_stationary', 'diesel', '', 'L', '2.8', '', '', '', '', '2026', '', '', '', '', 'new year', '']];
  const imp = (uid: string, rows: string[][], dry: boolean, name = 'f.csv') => call(uid, 'POST', `/api/factors/import?name=${name}${dry ? '&dry_run=1' : ''}`, undefined, csv(rows));
  assert.equal((await imp(CONS, good, true)).status, 403); assert.equal((await imp(OWNER, good, true)).status, 403);
  const dry = await imp(SUPER, good, true); assert.equal(dry.status, 200); assert.equal(dry.data.valid, 3); assert.equal(dry.data.committed, false); assert.deepEqual(dry.data.results.map((r: any) => r.action), ['new factor', 'new factor', 'new version']);
  assert.equal((await call(OWNER, 'POST', '/api/preview', rec({ fuel_type: 's1impa', quantity: 1 }))).status, 400, 'dry run saves nothing');
  const bad = [...good, ['EXAMPLE-X', 'scope1_stationary', 'x', '', 'L', '1', '', '', '', '', '2025', '', '', '', '', '', ''], ['S1-IMP-C', 'scope9', 'x', '', 'L', '1', '', '', '', '', '2025', '', '', '', '', '', ''], ['S1-IMP-D', 'scope1_stationary', 's1impd', '', 'L', '1', '', '', '', '', '2025', '', '', '', '', '', 'no'], ['ILL-S-DIESEL', 'scope1_stationary', 'diesel', '', 'kg', '1', '', '', '', '', '2027', '', '', '', '', '', '']];
  const b = await imp(SUPER, bad, false); assert.equal(b.data.committed, false); assert.deepEqual(b.data.errors.map((e: any) => e.row), [5, 6, 7, 8]);
  assert.match(b.data.errors[0].message, /example row/); assert.match(b.data.errors[1].message, /Invalid category/); assert.match(b.data.errors[2].message, /source_org/); assert.match(b.data.errors[3].message, /different unit/);
  assert.equal((await call(OWNER, 'POST', '/api/preview', rec({ fuel_type: 's1impa', quantity: 1 }))).status, 400, 'nothing saved when any row fails');
  const before = (await call(SUPER, 'GET', '/api/factor-versions')).data.filter((v: any) => v.code === 'ILL-S-DIESEL').length;
  const ok = await imp(SUPER, good, false); assert.equal(ok.status, 201); assert.equal(ok.data.committed, true);
  const pa = await call(OWNER, 'POST', '/api/preview', rec({ fuel_type: 's1impa', quantity: 10 })); assert.equal(pa.data.kgCO2e, 15); assert.equal(pa.data.illustrative, false);
  const pb = await call(OWNER, 'POST', '/api/preview', rec({ fuel_type: 's1impb', unit: 'kg', quantity: 10 })); assert.equal(pb.data.kgCO2e, 12.65); assert.equal(pb.data.illustrative, true, 'blank is_illustrative = illustrative');
  const vs = (await call(SUPER, 'GET', '/api/factor-versions')).data.filter((v: any) => v.code === 'ILL-S-DIESEL'); assert.equal(vs.length, before + 1); assert.equal((await call(OWNER, 'POST', '/api/preview', rec())).data.factorYear, 2025, '2025 records keep a 2025 version');
  assert.equal((await imp(SUPER, good, true)).data.errors.length, 0, 'existing codes become new versions'); assert.equal((await imp(SUPER, [H], true)).status, 400);
});
test('Step 1: data checks: calculation errors, big year-on-year changes, missing months', async () => {
  const f = await call(SUPER, 'POST', '/api/factors', sf({ code: 'S1-CHK', activity_type: 's1chk', value: 1, effective_year: 2024 })); assert.equal(f.status, 201);
  const ids: string[] = []; for (const [m, q] of [['2025-01', 100], ['2025-03', 100]] as const) ids.push((await call(OWNER, 'POST', '/api/records', rec({ fuel_type: 's1chk', facility_id: PLANT2, quantity: q, reporting_month: m }))).data.id);
  // last year's January figure, loaded directly (period 2024 is closed to new entries in this test org)
  await admin.query(`insert into reporting_periods(id,org_id,label,start_date,end_date) values ('a2a2a2a2-0000-0000-0000-000000000000',$1,'FY2024','2024-01-01','2024-12-31') on conflict do nothing`, [ORG]);
  await admin.query(`insert into activity_records(org_id,period_id,facility_id,scope,category,fuel_type,reporting_month,quantity,unit,status) values ($1,'a2a2a2a2-0000-0000-0000-000000000000',$2,1,'stationary','s1chk','2024-01-01',40,'L','draft'),($1,'a2a2a2a2-0000-0000-0000-000000000000',$2,1,'stationary','s1chk','2024-03-01',90,'L','draft')`, [ORG, PLANT2]);
  const jan = (await call(OWNER, 'GET', `/api/records/${ids[0]}`)).data, mar = (await call(OWNER, 'GET', `/api/records/${ids[1]}`)).data;
  const y = jan.quality.flags.find((x: any) => x.code === 'YOY_CHANGE'); assert.ok(y); assert.match(y.message, /\+150%/); assert.ok(!mar.quality.flags.some((x: any) => x.code === 'YOY_CHANGE'), '+11% is not flagged');
  const q = (await call(CONS, 'GET', `/api/quality?org=${ORG}`)).data; const gap = q.missingMonths.find((g: any) => g.activity === 's1chk' && g.period === 'FY2025'); assert.ok(gap); assert.equal(gap.facility, 'Plant 2'); assert.ok(gap.missing.includes('2025-02') && !gap.missing.includes('2025-01') && gap.missing.length === 10);
  assert.equal(q.flagInfo.CALC_ERROR.severity, 'error');
  assert.equal((await call(SUPER, 'PUT', `/api/factors/${f.data.id}`, { active: false })).status, 200);
  const broken = (await call(OWNER, 'GET', `/api/records/${ids[0]}`)).data; assert.equal(broken.emissions, null); const ce = broken.quality.flags.find((x: any) => x.code === 'CALC_ERROR'); assert.ok(ce); assert.match(ce.message, /No emission factor/);
  assert.equal((await call(SUPER, 'PUT', `/api/factors/${f.data.id}`, { active: true })).status, 200);
});

// ---------------- Step 2: ESG data (energy, water, waste, people, safety, governance) ----------------
const esg = (o: any = {}) => ({ org_id: ORG, period_id: PERIOD, scope: 0, facility_id: PLANT1, category: 'water', fuel_type: 'WA-WITHDRAW-THIRD', unit: 'm3', quantity: 100, reporting_month: '2025-01', description: 'Water bill (TEST)', ...o });
test('Step 2: indicators are chosen per client by consultants or client admins only', async () => {
  const list = (await call(OWNER, 'GET', `/api/esg/metrics?org=${ORG}`)).data; assert.equal(list.length, 30); assert.ok(list.every((x: any) => x.enabled === false));
  const id = (code: string) => list.find((x: any) => x.code === code).id;
  assert.equal((await call(OWNER, 'PUT', `/api/esg/metrics?org=${ORG}`, { metric_id: id('WA-WITHDRAW-THIRD') })).status, 403);
  assert.equal((await call(OTHER, 'GET', `/api/esg/metrics?org=${ORG}`)).status, 403, 'other client cannot read this client\'s settings');
  for (const code of ['WA-WITHDRAW-THIRD', 'WA-DISCHARGE', 'WS-GENERAL', 'WS-RECYCLED', 'SA-HOURS-WORKED', 'SA-LTI', 'PE-HEADCOUNT', 'PE-FEMALE']) assert.equal((await call(ADM, 'PUT', `/api/esg/metrics?org=${ORG}`, { metric_id: id(code) })).status, 200);
  assert.equal((await call(CONS, 'PUT', `/api/esg/metrics?org=${ORG}`, { metric_id: id('WS-RECYCLED'), active: false })).status, 200);
  const after = (await call(OWNER, 'GET', `/api/esg/metrics?org=${ORG}`)).data; assert.equal(after.filter((x: any) => x.enabled).length, 7);
  assert.equal((await call(OWNER, 'POST', '/api/records', esg({ category: 'waste', fuel_type: 'WS-RECYCLED', unit: 't', quantity: 1 }))).status, 400, 'switched-off indicator refused');
});
let esgId = '';
test('Step 2: ESG entries use the same evidence, submit, review and approval steps as carbon records', async () => {
  assert.equal((await call(OWNER, 'POST', '/api/records', esg({ fuel_type: '' }))).status, 400); assert.equal((await call(OWNER, 'POST', '/api/records', esg({ unit: 'L' }))).status, 400);
  const r = await call(OWNER, 'POST', '/api/records', esg()); assert.equal(r.status, 201); esgId = r.data.id; assert.equal((await call(OWNER, 'POST', '/api/records', esg())).status, 409, 'duplicate month refused');
  const d = (await call(OWNER, 'GET', `/api/records/${esgId}`)).data; assert.equal(d.scope, 0); assert.equal(d.emissions, null); assert.equal(d.calcError, undefined); assert.ok(!d.quality.flags.some((f: any) => f.code === 'CALC_ERROR'));
  assert.notEqual((await call(OWNER, 'POST', `/api/records/${esgId}/submit`)).status, 200, 'evidence required');
  assert.equal((await upload(OWNER, esgId, 'esg-water')).status, 201); assert.equal((await call(OWNER, 'POST', `/api/records/${esgId}/submit`)).status, 200);
  assert.notEqual((await call(OWNER, 'POST', `/api/records/${esgId}/review`, { action: 'start' })).status, 200, 'data owner cannot review');
  assert.equal((await call(CONS, 'POST', `/api/records/${esgId}/review`, { action: 'start' })).status, 200); assert.equal((await call(CONS, 'POST', `/api/records/${esgId}/review`, { action: 'approve' })).status, 200);
  assert.equal((await call(OWNER, 'GET', `/api/records/${esgId}`)).data.status, 'approved'); const lk = await call(OWNER, 'PUT', `/api/records/${esgId}`, esg({ quantity: 5 })); assert.ok([400, 403].includes(lk.status), 'approved entry locked: ' + JSON.stringify(lk.data)); assert.equal((await call(OWNER, 'GET', `/api/records/${esgId}`)).data.quantity, 100);
  const inv = (await call(ADM, 'GET', `/api/inventory?org=${ORG}`)).data; assert.ok(!inv.byCategory.some((c: any) => c.category === 'water'), 'ESG never enters the carbon inventory');
});
test('Step 2: ESG summary shows approved totals, provisional figures, completeness and standard ratios', async () => {
  const mk = async (o: any, approve: boolean) => { const id = (await call(OWNER, 'POST', '/api/records', esg(o))).data.id; assert.ok(id, JSON.stringify(o)); if (approve) { await upload(OWNER, id, 'esg-' + id.slice(0, 8)); await call(OWNER, 'POST', `/api/records/${id}/submit`); await call(CONS, 'POST', `/api/records/${id}/review`, { action: 'start' }); assert.equal((await call(CONS, 'POST', `/api/records/${id}/review`, { action: 'approve' })).status, 200); } return id; };
  await mk({ reporting_month: '2025-02', quantity: 150 }, true); await mk({ reporting_month: '2025-03', quantity: 40 }, false);
  await mk({ fuel_type: 'WA-DISCHARGE', reporting_month: '2025-01', quantity: 200 }, true);
  await mk({ category: 'waste', fuel_type: 'WS-GENERAL', unit: 't', quantity: 4 }, true);
  await mk({ category: 'safety', fuel_type: 'SA-HOURS-WORKED', unit: 'hours', quantity: 250000, facility_id: null }, true); await mk({ category: 'safety', fuel_type: 'SA-LTI', unit: 'count', quantity: 1, facility_id: null }, true);
  await mk({ category: 'people', fuel_type: 'PE-HEADCOUNT', unit: 'people', quantity: 120, facility_id: null }, true); await mk({ category: 'people', fuel_type: 'PE-FEMALE', unit: 'people', quantity: 48, facility_id: null }, true);
  assert.equal((await call(OWNER, 'POST', '/api/records', esg({ category: 'people', fuel_type: 'PE-HEADCOUNT', unit: 'people', quantity: 1, facility_id: null, reporting_month: '2025-06' }))).status, 400, 'annual indicator must use the period start');
  const s = (await call(MGMT, 'GET', `/api/esg/summary?org=${ORG}&period=${PERIOD}`)).data; const w = s.areas.find((a: any) => a.area === 'water').metrics.find((x: any) => x.code === 'WA-WITHDRAW-THIRD');
  assert.equal(w.approved, 250); assert.equal(w.provisional, 40); assert.equal(w.monthsWithData, 3); assert.equal(w.monthsExpected, 12); assert.equal(w.completenessPct, 25); assert.deepEqual(w.byMonth, { '2025-01': 100, '2025-02': 150 });
  assert.equal(s.derived.water_withdrawn_m3, 250); assert.equal(s.derived.water_consumed_m3, 50); assert.equal(s.derived.waste_generated_t, 4); assert.equal(s.derived.waste_diversion_pct, null, 'no diversion data -> no ratio');
  assert.equal(s.derived.ltifr_per_million_hours, 4); assert.equal(s.derived.female_employees_pct, 40); assert.equal(s.areas.find((a: any) => a.area === 'people').metrics.find((x: any) => x.code === 'PE-HEADCOUNT').monthsExpected, 1);
  assert.ok(s.gridElectricity_kWh === null || s.gridElectricity_kWh >= 0); assert.equal((await call(OTHER, 'GET', `/api/esg/summary?org=${ORG}`)).status, 403);
  const rep = await fetch(base + `/api/reports/consolidated_ghg?org=${ORG}&format=csv`, { headers: { authorization: 'Bearer ' + await tokenFor(CONS) } }); assert.ok(rep.status === 200 || rep.status === 404); if (rep.status === 200) assert.ok(!(await rep.text()).includes('WA-WITHDRAW-THIRD'), 'carbon reports leave ESG data out');
});

// ---------------- Client-specific factor sets ----------------
test('Client factors: a client\'s own factor is used first for that client only, and is hidden from other clients', async () => {
  const before = (await call(OWNER, 'POST', '/api/preview', rec({ fuel_type: 'petrol', quantity: 10 }))).data; assert.equal(before.factorSet, 'shared');
  const f = await call(SUPER, 'POST', '/api/factors', { code: 'ABC-PETROL', category: 'scope1_stationary', activity_type: 'petrol', unit: 'L', value: 2.5, effective_year: 2025, is_illustrative: false, source_org: 'Test Org', source_publication: 'Client factor test', org_id: ORG }); assert.equal(f.status, 201);
  const after = (await call(OWNER, 'POST', '/api/preview', rec({ fuel_type: 'petrol', quantity: 10 }))).data; assert.equal(after.factorId, 'ABC-PETROL'); assert.equal(after.kgCO2e, 25); assert.equal(after.factorSet, 'client');
  const mine = (await call(OWNER, 'GET', '/api/factor-versions')).data.find((x: any) => x.code === 'ABC-PETROL'); assert.ok(mine); assert.equal(mine.org_name, 'ABC Manufacturing Sdn. Bhd. (ILLUSTRATIVE DEMO)');
  assert.ok(!(await call(OTHER, 'GET', '/api/factor-versions')).data.some((x: any) => x.code === 'ABC-PETROL'), 'other client cannot see it');
  const csvB = Buffer.from('code,category,activity_type,unit,value,effective_year,source_org,source_publication,is_illustrative\nABC-LPG,scope1_stationary,lpg,kg,3.1,2025,Test Org,Client import test,no\n');
  const imp = await call(SUPER, 'POST', `/api/factors/import?name=f.csv&org=${ORG}`, undefined, csvB); assert.equal(imp.status, 201); assert.equal((await call(OWNER, 'POST', '/api/preview', rec({ fuel_type: 'lpg', unit: 'kg', quantity: 10 }))).data.factorId, 'ABC-LPG');
  assert.match((await call(SUPER, 'POST', '/api/factors/import?name=f.csv&dry_run=1', undefined, csvB)).data.errors[0].message, /owner/, 'same code cannot switch between client and shared');
  await call(SUPER, 'PUT', `/api/factors/${f.data.id}`, { active: false }); for (const x of (await call(SUPER, 'GET', '/api/factor-versions')).data.filter((v: any) => v.code === 'ABC-LPG')) await call(SUPER, 'PUT', `/api/factors/${x.factor_id}`, { active: false });
  assert.equal((await call(OWNER, 'POST', '/api/preview', rec({ fuel_type: 'petrol', quantity: 10 }))).data.factorSet, 'shared');
});

// ---------------- Step 3: reporting frameworks ----------------
test('Frameworks: choose frameworks, see completeness from approved data, write answers, download a draft report', async () => {
  assert.equal((await call(OWNER, 'PUT', `/api/frameworks?org=${ORG}`, { framework: 'GRI' })).status, 403, 'data owners cannot choose frameworks');
  assert.equal((await call(OTHER, 'GET', `/api/frameworks?org=${ORG}`)).status, 403, 'other clients cannot see them');
  assert.equal((await call(CONS, 'PUT', `/api/frameworks?org=${ORG}`, { framework: 'NOPE' })).status, 400);
  for (const f of ['GRI', 'BURSA']) assert.equal((await call(CONS, 'PUT', `/api/frameworks?org=${ORG}`, { framework: f })).status, 200);
  const list = (await call(MGMT, 'GET', `/api/frameworks?org=${ORG}`)).data; assert.deepEqual(list.filter((x: any) => x.active).map((x: any) => x.framework), ['GRI', 'BURSA']); assert.ok(list.every((x: any) => x.disclosures > 0));
  const d = (await call(MGMT, 'GET', `/api/frameworks/disclosures?org=${ORG}&period=${PERIOD}`)).data; assert.deepEqual(d.frameworks.map((f: any) => f.framework), ['GRI', 'BURSA']); assert.match(d.note, /not a statement that the report complies/);
  const gri = d.frameworks[0]; assert.ok(gri.disclosures.every((x: any) => ['complete', 'partial', 'missing'].includes(x.status))); assert.equal(gri.counts.complete + gri.counts.partial + gri.counts.missing, gri.total);
  const inv = (await call(MGMT, 'GET', `/api/inventory?org=${ORG}&period=${PERIOD}`)).data; const s1 = gri.disclosures.find((x: any) => x.code === '305-1');
  if (inv.approved.scope1 > 0) assert.ok(Math.abs(s1.values[0].value - inv.approved.scope1) < 1e-6, 'GRI 305-1 equals the approved Scope 1 inventory'); else assert.equal(s1.status, 'missing');
  const n = gri.disclosures.find((x: any) => x.code === '305-5'); assert.equal(n.status, 'missing');
  assert.equal((await call(OWNER, 'PUT', `/api/frameworks/responses?org=${ORG}`, { period_id: PERIOD, disclosure_id: n.id, response: 'x' })).status, 403);
  assert.equal((await call(CONS, 'PUT', `/api/frameworks/responses?org=${ORG}`, { period_id: PERIOD, disclosure_id: n.id, response: '  ', status: 'ready' })).status, 400);
  assert.equal((await call(ADM, 'PUT', `/api/frameworks/responses?org=${ORG}`, { period_id: PERIOD, disclosure_id: n.id, response: 'LED retrofit reduced electricity use (sample).', status: 'draft' })).status, 200);
  assert.equal((await call(MGMT, 'GET', `/api/frameworks/disclosures?org=${ORG}&period=${PERIOD}&framework=GRI`)).data.frameworks[0].disclosures.find((x: any) => x.code === '305-5').status, 'partial');
  assert.equal((await call(CONS, 'PUT', `/api/frameworks/responses?org=${ORG}`, { period_id: PERIOD, disclosure_id: n.id, response: 'LED retrofit reduced electricity use (sample).', status: 'ready' })).status, 200);
  const after = (await call(MGMT, 'GET', `/api/frameworks/disclosures?org=${ORG}&period=${PERIOD}&framework=GRI`)).data.frameworks[0].disclosures.find((x: any) => x.code === '305-5'); assert.equal(after.status, 'complete'); assert.ok(after.response.by);
  const pdf = await fetch(base + `/api/frameworks/report?org=${ORG}&period=${PERIOD}&framework=GRI&format=pdf`, { headers: { authorization: 'Bearer ' + await tokenFor(MGMT) } }); assert.equal(pdf.status, 200); assert.equal(pdf.headers.get('content-type'), 'application/pdf'); assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 4).toString(), '%PDF');
  const csv = await (await fetch(base + `/api/frameworks/report?org=${ORG}&period=${PERIOD}&framework=BURSA&format=csv`, { headers: { authorization: 'Bearer ' + await tokenFor(MGMT) } })).text(); assert.match(csv, /does not state compliance/); assert.match(csv, /C11\(a\)/);
  const xl = await fetch(base + `/api/frameworks/report?org=${ORG}&period=${PERIOD}&framework=GRI&format=xlsx`, { headers: { authorization: 'Bearer ' + await tokenFor(MGMT) } }); assert.equal(xl.status, 200);
  assert.equal((await call(OTHER, 'GET', `/api/frameworks/report?org=${ORG}&period=${PERIOD}&framework=GRI&format=csv`)).status, 403);
});

// ---------------- Step 4: targets and initiatives ----------------
test('Targets: set a target, see progress from approved data only, track initiatives, and feed the frameworks', async () => {
  const T = { name: 'Cut Scope 1 and 2 by 40%', scopes: '1+2', base_period_id: PERIOD, target_year: 2030, reduction_pct: 40 };
  assert.equal((await call(OWNER, 'POST', `/api/targets?org=${ORG}`, T)).status, 403, 'data owners cannot set targets');
  assert.equal((await call(OTHER, 'GET', `/api/targets?org=${ORG}`)).status, 403);
  assert.equal((await call(CONS, 'POST', `/api/targets?org=${ORG}`, { ...T, target_year: 2024 })).status, 400);
  const c = await call(CONS, 'POST', `/api/targets?org=${ORG}`, T); assert.equal(c.status, 201);
  assert.equal((await call(CONS, 'PUT', `/api/targets/${c.data.id}?org=${ORG}`, { reduction_pct: 10 })).status, 400, 'an active target cannot be quietly weakened');
  const g = (await call(MGMT, 'GET', `/api/targets?org=${ORG}`)).data; const t = g.targets.find((x: any) => x.id === c.data.id); const inv = (await call(MGMT, 'GET', `/api/inventory?org=${ORG}&period=${PERIOD}`)).data;
  if (inv.approved.scope1 > 0 && inv.approved.scope2_location > 0) { assert.equal(t.progress.state, 'ok'); assert.ok(Math.abs(t.progress.baseValue - (inv.approved.scope1 + inv.approved.scope2_location)) < 1e-5, 'base = approved Scope 1 + 2'); assert.ok(Math.abs(t.progress.targetValue - t.progress.baseValue * 0.6) < 1e-5); }
  else assert.equal(t.progress.state, 'no_base'); assert.match(g.note, /approved emissions only/);
  assert.equal((await call(OWNER, 'POST', `/api/initiatives?org=${ORG}`, { name: 'x', category: 'other' })).status, 403);
  const i = await call(ADM, 'POST', `/api/initiatives?org=${ORG}`, { target_id: c.data.id, facility_id: PLANT1, name: 'LED retrofit', category: 'energy_efficiency', scope: 2, owner: 'Facilities manager', status: 'planned', capex: 15000, expected_reduction_t: 3.5 }); assert.equal(i.status, 201);
  assert.equal((await call(CONS, 'PUT', `/api/initiatives/${i.data.id}?org=${ORG}`, { status: 'completed', end_date: '2025-06-30', actual_reduction_t: 2 })).status, 400, 'a measured reduction must say how it was measured');
  assert.equal((await call(CONS, 'PUT', `/api/initiatives/${i.data.id}?org=${ORG}`, { status: 'completed', end_date: '2025-06-30', actual_reduction_t: 2, actual_basis: 'TNB bills before and after (test)' })).status, 200);
  const list = (await call(MGMT, 'GET', `/api/initiatives?org=${ORG}`)).data; assert.equal(list.find((x: any) => x.id === i.data.id).target_name, T.name);
  assert.equal((await call(MGMT, 'GET', `/api/targets?org=${ORG}`)).data.targets.find((x: any) => x.id === c.data.id).progress.initiatives?.expected_reduction_t, 3.5);
  await call(CONS, 'PUT', `/api/frameworks?org=${ORG}`, { framework: 'SEDG' }); await call(CONS, 'PUT', `/api/frameworks?org=${ORG}`, { framework: 'IFRS' });
  const fw = (await call(MGMT, 'GET', `/api/frameworks/disclosures?org=${ORG}&period=${PERIOD}`)).data; const find = (f: string, code: string) => fw.frameworks.find((x: any) => x.framework === f).disclosures.find((d: any) => d.code === code);
  assert.equal(find('SEDG', 'E1.4').status, 'complete'); assert.equal(find('SEDG', 'E1.4').values[0].value, 2); assert.equal(find('SEDG', 'E1.3').status, 'missing');
  assert.ok(find('IFRS', 'S2 Targets').values.some((v: any) => v.label.startsWith(T.name)));
});

// ---------------- Step 5: enterprise overview and insights ----------------
test('Overview and insights: read-only summary for the client, prompts not conclusions, other clients refused', async () => {
  assert.equal((await call(OTHER, 'GET', `/api/at-a-glance?org=${ORG}`)).status, 403); assert.equal((await call(OTHER, 'GET', `/api/insights?org=${ORG}`)).status, 403);
  const ovr = await call(MGMT, "GET", `/api/at-a-glance?org=${ORG}&period=${PERIOD}`); assert.equal(ovr.status, 200, JSON.stringify(ovr.data)); const o = ovr.data; assert.equal(o.period.id, PERIOD); assert.ok(o.workload.approved >= 0 && typeof o.workload.draft === 'number');
  const counts = (await admin.query(`select count(*) filter (where status='draft')::int d, count(*) filter (where status in ('submitted','under_review'))::int s from activity_records where org_id=$1 and period_id=$2`, [ORG, PERIOD])).rows[0];
  assert.equal(o.workload.draft, counts.d); assert.equal(o.workload.submitted, counts.s); assert.ok(o.targets.length >= 1, 'active target from step 4 shows'); assert.ok(o.frameworks.includes('GRI'));
  const i = (await call(MGMT, 'GET', `/api/insights?org=${ORG}&period=${PERIOD}`)).data; assert.match(i.method, /not conclusions/); assert.ok(Array.isArray(i.insights));
  for (const x of i.insights) { assert.ok(['warning', 'info'].includes(x.severity)); assert.ok(x.title && x.detail); }
  if (counts.d) assert.ok(i.insights.some((x: any) => x.kind === 'drafts'));
  const before = (await admin.query('select count(*)::int n from audit_logs')).rows[0].n; await call(MGMT, 'GET', `/api/insights?org=${ORG}`); assert.equal((await admin.query('select count(*)::int n from audit_logs')).rows[0].n, before, 'insights change no data');
});
test('bulk: one evidence file linked to many records, submit many, review many (same rules as one at a time)', async () => {
  const mk = async (n: number) => (await call(OWNER, 'POST', '/api/records', rec3({ reporting_month: '2025-11', asset_ref: `BULK-${n}`, category: 'cat7', fuel_type: 'car_petrol', quantity: 50 + n, unit: 'pkm', details: { assumptions: 'sample' } }))).data.id as string;
  const ids = [await mk(1), await mk(2), await mk(3), await mk(4)];
  // one upload, linked to the other records; the file is stored once
  const up = await call(OWNER, 'POST', `/api/records/${ids[0]}/evidence?name=claims.pdf`, undefined, Buffer.from('%PDF-1.4 bulk claims sheet')); assert.equal(up.status, 201);
  const ev = await call(OWNER, 'POST', '/api/records/bulk/evidence', { ids: [ids[0], ids[1], ids[2]], document_id: up.data.id }); assert.equal(ev.status, 200);
  assert.equal(ev.data.done, 2); assert.equal(ev.data.failed, 1); assert.match(ev.data.results.find((x: any) => x.id === ids[0]).error, /already attached/);
  const paths = (await admin.query('select distinct storage_path from supporting_documents where record_id = any($1::uuid[])', [ids.slice(0, 3)])).rows; assert.equal(paths.length, 1, 'one stored file');
  // other organisations cannot use the bulk routes on these records or this file
  const o1 = await call(OTHER, 'POST', '/api/records/bulk/submit', { ids }); assert.equal(o1.data.done, 0);
  const o2 = await call(OTHER, 'POST', '/api/records/bulk/evidence', { ids: [ids[3]], document_id: up.data.id }); assert.notEqual(o2.status, 200);
  assert.equal((await call(MGMT, 'POST', '/api/records/bulk/submit', { ids })).data.done, 0, 'management cannot submit');
  // submit many: the record without evidence is refused on its own, the others go through
  const sub = await call(OWNER, 'POST', '/api/records/bulk/submit', { ids }); assert.equal(sub.data.done, 3); assert.equal(sub.data.failed, 1);
  assert.ok(!sub.data.results.find((x: any) => x.id === ids[3]).ok);
  assert.equal((await call(OWNER, 'POST', '/api/records/bulk/submit', { ids: [ids[0]] })).data.failed, 1, 'cannot submit twice');
  // review many: the list shows what is needed; clients cannot review; reasons are required to return or reject
  const ap = (await call(CONS, 'GET', '/api/approvals')).data; const row = ap.find((x: any) => x.id === ids[0]); assert.ok(row && row.docs === 1 && row.tCO2e > 0 && Array.isArray(row.errors) && row.ownRecord === false);
  assert.equal((await call(OWNER, 'POST', '/api/records/bulk/review', { ids, action: 'approve' })).data.done, 0, 'data owner cannot approve');
  const noNote = await call(CONS, 'POST', '/api/records/bulk/review', { ids: [ids[2]], action: 'clarify' }); assert.equal(noNote.data.done, 0); assert.match(noNote.data.results[0].error, /reason is required/);
  assert.equal((await call(CONS, 'POST', '/api/records/bulk/review', { ids, action: 'publish' })).status, 400);
  const cl = await call(CONS, 'POST', '/api/records/bulk/review', { ids: [ids[2]], action: 'clarify', note: 'Which claim form covers this trip?' }); assert.equal(cl.data.done, 1, JSON.stringify(cl.data));
  const okr = await call(CONS, 'POST', '/api/records/bulk/review', { ids: [ids[0], ids[1], ids[2], ids[3]], action: 'approve' }); assert.equal(okr.data.done, 2); assert.equal(okr.data.failed, 2);
  assert.match(okr.data.results.find((x: any) => x.id === ids[2]).error, /Waiting for the client/); assert.match(okr.data.results.find((x: any) => x.id === ids[3]).error, /Only submitted records/);
  const st = (await admin.query('select id, status from activity_records where id = any($1::uuid[])', [ids])).rows; const s = (i: number) => st.find((x: any) => x.id === ids[i]).status;
  assert.deepEqual([s(0), s(1), s(2), s(3)], ['approved', 'approved', 'clarification_required', 'draft']);
  assert.equal((await admin.query('select count(*)::int n from calculation_results where record_id = any($1::uuid[])', [ids.slice(0, 2)])).rows[0].n, 2, 'calculation fixed at review for each record');
  assert.ok((await admin.query("select count(*)::int n from audit_logs where row_id = any($1::uuid[]) and new_data->>'status' = 'approved'", [ids.slice(0, 2)])).rows[0].n >= 2, 'each approval is in the audit log');
  // segregation of duties: a consultant cannot bulk-approve a record they entered
  const own = (await call(CONS, 'POST', '/api/records', rec3({ reporting_month: '2025-11', asset_ref: 'BULK-CONS', category: 'cat7', fuel_type: 'car_petrol', quantity: 10, unit: 'pkm', details: { assumptions: 'sample' } }))).data.id;
  await call(CONS, 'POST', `/api/records/${own}/evidence?name=c.pdf`, undefined, Buffer.from('%PDF-1.4 consultant own')); assert.equal((await call(CONS, 'POST', '/api/records/bulk/submit', { ids: [own] })).data.done, 1);
  assert.ok((await call(CONS, 'GET', '/api/approvals')).data.find((x: any) => x.id === own).ownRecord);
  const sod = await call(CONS, 'POST', '/api/records/bulk/review', { ids: [own], action: 'approve' }); assert.equal(sod.data.done, 0);
  assert.equal((await admin.query('select status from activity_records where id=$1', [own])).rows[0].status, 'submitted', 'nothing changes on a refused record'); assert.match(sod.data.results[0].error, /Segregation of duties/);
  // limits
  assert.equal((await call(CONS, 'POST', '/api/records/bulk/review', { ids: [], action: 'approve' })).status, 400);
  assert.equal((await call(CONS, 'POST', '/api/records/bulk/review', { ids: ['x'], action: 'approve' })).status, 400);
});
