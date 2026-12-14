// REAL Supabase integration test: real Auth, real PostgREST RLS, real Storage. NOT RUN in the build sandbox (no network/credentials).
// Run against a STAGING project only (it creates and deletes users/orgs):
//   SUPABASE_URL=... SUPABASE_ANON_KEY=... SUPABASE_SERVICE_ROLE_KEY=... npm run test:supabase
import { test, after } from 'node:test'; import assert from 'node:assert/strict'; import { createClient } from '@supabase/supabase-js';
const { SUPABASE_URL: url, SUPABASE_ANON_KEY: anon, SUPABASE_SERVICE_ROLE_KEY: svc } = process.env; const skip = !(url && anon && svc) && 'set SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY to run';
const opt = { auth: { persistSession: false, autoRefreshToken: false } }; const pw = 'Ertha-Test-' + Math.random().toString(36).slice(2) + 'Aa1!', tag = Date.now();
const admin = skip ? (null as any) : createClient(url!, svc!, opt); const mk = () => createClient(url!, anon!, opt);
const ids: { users: string[]; orgs: string[] } = { users: [], orgs: [] }; const S: any = {};
test('setup: two orgs, two users in different orgs', { skip }, async () => {
  for (const k of ['A', 'B']) { const o = await admin.from('organisations').insert({ name: `IT-${k}-${tag}`, country: 'MY', is_demo: true }).select().single(); assert.ifError(o.error); S['org' + k] = o.data.id; ids.orgs.push(o.data.id);
    const u = await admin.auth.admin.createUser({ email: `it-${k.toLowerCase()}-${tag}@example.com`, password: pw, email_confirm: true }); assert.ifError(u.error); S['uid' + k] = u.data.user!.id; ids.users.push(u.data.user!.id);
    assert.ifError((await admin.from('memberships').insert({ user_id: S['uid' + k], org_id: S['org' + k], role: 'client_data_owner' })).error);
    S['c' + k] = mk(); assert.ifError((await S['c' + k].auth.signInWithPassword({ email: `it-${k.toLowerCase()}-${tag}@example.com`, password: pw })).error); }
  const per = await admin.from('reporting_periods').insert({ org_id: S.orgA, label: 'IT', start_date: '2025-01-01', end_date: '2025-12-31' }).select().single(); S.period = per.data.id;
});
test('RLS: each user sees only their own organisation and records', { skip }, async () => {
  assert.ifError((await admin.from('activity_records').insert({ org_id: S.orgA, period_id: S.period, scope: 1, category: 'stationary', fuel_type: 'diesel', reporting_month: '2025-01-01', quantity: 1, unit: 'L', status: 'draft' })).error);
  const a = await S.cA.from('organisations').select('id'); assert.deepEqual(a.data!.map((x: any) => x.id), [S.orgA]); const b = await S.cB.from('organisations').select('id'); assert.deepEqual(b.data!.map((x: any) => x.id), [S.orgB]);
  assert.equal((await S.cA.from('activity_records').select('id')).data!.length, 1); assert.equal((await S.cB.from('activity_records').select('id')).data!.length, 0);
  assert.ok((await S.cB.from('activity_records').insert({ org_id: S.orgA, period_id: S.period, scope: 1, category: 'stationary', reporting_month: '2025-02-01', quantity: 1, unit: 'L' })).error, 'B must not insert into A');
  assert.equal((await mk().from('activity_records').select('id')).data?.length ?? 0, 0, 'anon sees nothing');
  assert.ok((await S.cA.from('memberships').insert({ user_id: S.uidB, org_id: S.orgA, role: 'client_data_owner' })).error, 'data owner cannot manage members');
});
test('Storage: private bucket, org-scoped upload/read, no public access, no delete', { skip }, async () => {
  const pdf = Buffer.from('%PDF-1.4 it'), pa = `${S.orgA}/rec/${tag}.pdf`;
  assert.ifError((await S.cA.storage.from('evidence').upload(pa, pdf, { contentType: 'application/pdf' })).error);
  assert.ok((await S.cB.storage.from('evidence').upload(`${S.orgA}/rec/b-${tag}.pdf`, pdf, { contentType: 'application/pdf' })).error, 'B cannot upload into A');
  assert.ok((await S.cA.storage.from('evidence').upload(`${S.orgB}/rec/a-${tag}.pdf`, pdf, { contentType: 'application/pdf' })).error, 'A cannot upload into B');
  assert.ok((await S.cB.storage.from('evidence').download(pa)).error, 'B cannot read A');
  assert.ifError((await S.cA.storage.from('evidence').download(pa)).error);
  assert.notEqual((await fetch(`${url}/storage/v1/object/public/evidence/${pa}`)).status, 200, 'bucket must not be public');
  await S.cA.storage.from('evidence').remove([pa]); assert.ifError((await S.cA.storage.from('evidence').download(pa)).error);
  assert.ok((await S.cA.storage.from('evidence').upload(`${S.orgA}/rec/x-${tag}.exe`, Buffer.from('MZ'), { contentType: 'application/x-msdownload' })).error, 'mime allow-list');
});
test('Auth: reset email request, invitation creates a profile, sign-out ends the session', { skip }, async () => {
  assert.ifError((await mk().auth.resetPasswordForEmail(`it-a-${tag}@example.com`)).error);
  const inv = await admin.auth.admin.inviteUserByEmail(`it-inv-${tag}@example.com`); assert.ifError(inv.error); ids.users.push(inv.data.user.id);
  assert.equal((await admin.from('profiles').select('id').eq('id', inv.data.user.id)).data!.length, 1);
  await S.cA.auth.signOut(); assert.equal((await S.cA.auth.getSession()).data.session, null);
});
after(async () => { if (skip) return; for (const o of ids.orgs) { await admin.from('activity_records').delete().eq('org_id', o); } for (const u of ids.users) await admin.auth.admin.deleteUser(u); });
