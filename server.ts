// Ertha CarbonHub API. Identity = verified Supabase access token (Authorization: Bearer). Every DB call runs as role `authenticated`
// with that user's id inside one transaction, so PostgreSQL RLS is the access control. The service-role key is used ONLY for invitations, after a DB permission check.
import http from 'node:http'; import crypto from 'node:crypto'; import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url'; import pg from 'pg'; import { createClient } from '@supabase/supabase-js';
import { calculate, type Factor } from './lib/engine/calc.ts'; import { makeVerifier, AuthError, type Identity } from './lib/auth.ts'; import { makeStorage, type Storage } from './lib/storage.ts';
import { validateEvidence, safeName } from './lib/files.ts'; import { parseCsv, parseXlsx, toObjects, toObjectsWith, toCsv, toXlsx, templateCsv } from './lib/io.ts'; import { insertVersion, sourceUrl, FACTOR_REQUIRED, factorTemplateCsv, yesNo } from './lib/factors.ts'; import { checkRecord } from './lib/quality.ts'; import { extRoute } from './lib/ext.ts'; import { esgRoute } from './lib/esg.ts'; import { frameworkRoute } from './lib/frameworks.ts'; import { targetRoute } from './lib/targets.ts'; import { insightRoute } from './lib/insights.ts'; import { calcFor } from './lib/calcfor.ts'; import { validFactorCategory } from './lib/catalogue.ts';
pg.types.setTypeParser(1082, (v: string) => v);
const PROD = process.env.NODE_ENV === 'production';
const DB_URL = process.env.DATABASE_URL ?? (PROD ? '' : 'postgres://postgres:dev@127.0.0.1/carbonhub_dev');
if (!DB_URL) throw new Error('DATABASE_URL is required in production');
const pool = new pg.Pool({ connectionString: DB_URL, ...(PROD ? { ssl: process.env.DATABASE_SSL_CA ? { ca: fs.readFileSync(process.env.DATABASE_SSL_CA, 'utf8'), rejectUnauthorized: true } : process.env.DATABASE_SSL_INSECURE === '1' ? { rejectUnauthorized: false } : { rejectUnauthorized: true } } : {}) });
class HttpErr extends Error { code: number; constructor(code: number, m: string) { super(m); this.code = code; } }
class RollbackWith extends Error { body: any; constructor(body: any) { super('rollback'); this.body = body; } }
type C = pg.PoolClient;
export interface AuthAdmin { invite(email: string, redirectTo?: string): Promise<{ id: string }> }
export function makeAuthAdmin(env = process.env): AuthAdmin {
  const url = env.SUPABASE_URL, key = env.SUPABASE_SERVICE_ROLE_KEY;
  return { async invite(email, redirectTo) { if (!url || !key) throw new HttpErr(500, 'Invitations are not configured (SUPABASE_SERVICE_ROLE_KEY)');
    const { data, error } = await createClient(url, key, { auth: { persistSession: false } }).auth.admin.inviteUserByEmail(email, { redirectTo }); if (error || !data.user) throw new HttpErr(400, `Invite failed: ${error?.message}`); return { id: data.user.id }; } };
}
export interface Deps { verify?: (t?: string) => Promise<Identity>; storage?: Storage; authAdmin?: AuthAdmin }
async function withUser<T>(id: Identity, fn: (c: C) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try { await c.query('begin'); await c.query('set local role authenticated'); await c.query("select set_config('request.jwt.claim.sub',$1,true), set_config('request.jwt.claims',$2,true)", [id.id, JSON.stringify(id.claims)]);
    const r = await fn(c); await c.query('commit'); return r; } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
}
const insertRecord = async (c: C, i: any) => (await c.query(`insert into activity_records(org_id, period_id, facility_id, department_id, scope, category, fuel_type, asset_ref, description, reporting_month, quantity, unit, distance_km, remarks, calc_method, details, status)
  values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'draft') returning id`, [i.org_id, i.period_id, i.facility_id, i.department_id, i.scope, i.category, i.fuel_type, i.asset_ref, i.description, i.month, i.quantity, i.unit, i.distance_km, i.remarks, i.calc_method, i.details ? JSON.stringify(i.details) : null])).rows[0].id as string;
// ESG entries (scope 0) have no emissions calculation; carbon records must calculate before they are saved.
const calcCheck = (c: C, i: any) => (Number(i.scope) === 0 ? Promise.resolve(null) : calcFor(c, i));
const yearOf = (d: string) => Number(d.slice(0, 4));
const monthDate = (m: string) => { if (!/^\d{4}-\d{2}(-\d{2})?$/.test(m ?? '')) throw new HttpErr(400, 'Reporting month must be YYYY-MM'); return m.slice(0, 7) + '-01'; };
const UUID = /^[0-9a-f-]{36}$/;
function recInput(b: any, org?: string, scope?: number, strict = true) {
  const sc = Number(scope ?? b.scope ?? 1); if (![0, 1, 2, 3].includes(sc)) throw new HttpErr(400, 'Scope must be 1, 2 or 3 (or 0 for ESG data)'); const month = monthDate(b.reporting_month); const category = String(b.category ?? '');
  if (strict && sc !== 3 && sc !== 0 && !b.facility_id) throw new HttpErr(400, 'Facility is required');
  if (sc === 0 && !String(b.fuel_type ?? '').trim()) throw new HttpErr(400, 'Choose an ESG indicator'); const fuel = sc === 2 ? (b.fuel_type || category) : (b.fuel_type || null);
  let details = b.details ?? null; if (typeof details === 'string') { try { details = JSON.parse(details); } catch { throw new HttpErr(400, 'details must be valid JSON'); } } if (details && (typeof details !== 'object' || Array.isArray(details))) throw new HttpErr(400, 'details must be an object');
  return { org_id: org ?? b.org_id, period_id: b.period_id, facility_id: b.facility_id || null, department_id: b.department_id || null, scope: sc, category, fuel_type: fuel, asset_ref: b.asset_ref || null, description: b.description || null, month, quantity: Number(b.quantity), unit: String(b.unit ?? ''), distance_km: b.distance_km ? Number(b.distance_km) : null, remarks: b.remarks || null, calc_method: b.calc_method || (sc === 3 ? 'activity' : null), details };
}
type Filters = { scope?: string | null; period?: string | null; facility?: string | null; department?: string | null; category?: string | null; fuel?: string | null; status?: string | null; from?: string | null; to?: string | null };
const filtersOf = (u: URL): Filters => { const g = (k: string) => u.searchParams.get(k) || null; const f = { scope: g('scope'), period: g('period'), facility: g('facility'), department: g('department'), category: g('category'), fuel: g('fuel'), status: g('status'), from: g('from'), to: g('to') };
  if (f.scope && !['0', '1', '2', '3'].includes(f.scope)) throw new HttpErr(400, 'Invalid scope filter'); for (const k of ['period', 'facility', 'department'] as const) if (f[k] && !UUID.test(f[k]!)) throw new HttpErr(400, `Invalid ${k} filter`); for (const k of ['from', 'to'] as const) if (f[k]) f[k] = monthDate(f[k]!); return f; };
function where(f: Filters, alias: string, params: any[], withStatus = true) { const w: string[] = [];
  const add = (col: string, v: any, op = '=') => { params.push(v); w.push(`${alias}.${col} ${op} $${params.length}`); };
  if (f.scope) add('scope', Number(f.scope)); if (f.period) add('period_id', f.period); if (f.facility) add('facility_id', f.facility); if (f.department) add('department_id', f.department); if (f.category) add('category', f.category);
  if (f.fuel) add('fuel_type', f.fuel); if (withStatus && f.status) add('status', f.status, '::text ='); if (f.from) add('reporting_month', f.from, '>='); if (f.to) add('reporting_month', f.to, '<='); return w.length ? ' and ' + w.join(' and ') : ''; }
async function nameMap(c: C): Promise<Record<string, string>> { return Object.fromEntries((await c.query('select id, coalesce(full_name, email) n from profiles')).rows.map((r) => [r.id, r.n])); }
async function recordRows(c: C, org: string, f: Filters = {}, id?: string) {
  const params: any[] = [org]; let idc = ''; if (id) { params.push(id); idc = ` and r.id = $${params.length}`; }
  const rows = (await c.query(`select r.*, f.name facility, d.name department,
    (select trace from calculation_results x where x.record_id = r.id and x.factor_version_id is not distinct from r.factor_version_id order by x.created_at desc limit 1) approved_trace
    from activity_records r left join facilities f on f.id = r.facility_id left join departments d on d.id = r.department_id where r.org_id = $1${idc}${where(f, 'r', params)} order by r.reporting_month desc, r.created_at desc`, params)).rows;
  const nm = await nameMap(c); const docs = (await c.query('select record_id, sha256, removed_at from supporting_documents where org_id=$1', [org])).rows;
  const hashRecs = new Map<string, Set<string>>(); for (const d of docs) { if (!hashRecs.has(d.sha256)) hashRecs.set(d.sha256, new Set()); hashRecs.get(d.sha256)!.add(d.record_id); }
  const peers = (await c.query(`select id, scope, category, fuel_type, quantity, unit, reporting_month, facility_id from activity_records where org_id=$1 and status <> 'rejected'`, [org])).rows;
  // Year-on-year comparison: total quantity per facility + scope + category + activity + unit + month.
  const series = (p: any, month: string) => `${p.facility_id ?? ''}|${p.scope}|${p.category}|${p.fuel_type ?? ''}|${p.unit}|${month}`; const monthTotals = new Map<string, number>();
  for (const p of peers) { const k = series(p, p.reporting_month); monthTotals.set(k, (monthTotals.get(k) ?? 0) + Number(p.quantity)); }
  const lastYear = (m: string) => `${Number(m.slice(0, 4)) - 1}${m.slice(4)}`;
  for (const r of rows) {
    r.owner = nm[r.data_owner] ?? r.data_owner; r.reviewer = r.reviewed_by ? nm[r.reviewed_by] ?? r.reviewed_by : null; r.quantity = Number(r.quantity);
    if (r.status === 'approved' && r.approved_trace) r.emissions = { basis: 'approved', ...r.approved_trace };
    else if (Number(r.scope) === 0) r.emissions = null;
    else { try { r.emissions = { basis: 'provisional', ...(await calcFor(c, { ...r, month: r.reporting_month, quantity: r.quantity, distance_km: r.distance_km != null ? Number(r.distance_km) : null })).emissions }; } catch (e: any) { r.emissions = null; r.calcError = e.message; } }
    const mine = docs.filter((d) => d.record_id === r.id); r.docs = mine.filter((d) => !d.removed_at).length;
    const reused = new Set<string>(); for (const d of mine) for (const o of hashRecs.get(d.sha256) ?? []) if (o !== r.id) reused.add(o);
    const same = peers.filter((p) => p.id !== r.id && p.scope === r.scope && p.category === r.category && p.fuel_type === r.fuel_type && p.unit === r.unit); const dupes = r.scope === 3 ? same.filter((p) => p.reporting_month === r.reporting_month && Number(p.quantity) === r.quantity).length : 0;
    r.quality = checkRecord({ ...r, submitted_at: r.submitted_at?.toISOString?.() ?? r.submitted_at, illustrative: r.emissions?.illustrative }, mine.map((d) => ({ sha256: d.sha256, removed_at: d.removed_at?.toISOString?.() ?? d.removed_at })), reused.size,
      same.map((p) => Number(p.quantity)), { dupes, marketFallback: !!r.emissions?.market?.notes?.some((n: string) => /grid-average factor was used/.test(n)), calcError: r.calcError ?? null, factorYear: r.emissions?.factorYear, recordYear: r.emissions?.recordYear,
        yoy: r.status === 'rejected' ? null : (() => { const prev = monthTotals.get(series(r, lastYear(r.reporting_month))); return prev ? { previous: prev, current: monthTotals.get(series(r, r.reporting_month)) ?? r.quantity, unit: r.unit } : null; })() });
    delete r.approved_trace;
  }
  return rows;
}
// One review step on one record (start, approve, clarify, reject). Used by the record page and by bulk review, so both follow exactly the same rules:
// the calculation is fixed when review starts, approval is refused while the record has data quality errors, and review_action() in the database
// enforces permissions, segregation of duties, closed periods and the audit trail.
const friendly = (e: any) => { if (e instanceof HttpErr || e?.code || (e instanceof Error && !(e instanceof TypeError) && !(e instanceof RangeError))) return String(e.message); console.error(e); return 'Internal error'; };
async function reviewOne(c: C, rid: string, action: string, note?: string | null) {
      if (action === 'start') { const rec = (await c.query('select * from activity_records where id=$1', [rid])).rows[0]; if (!rec) throw new HttpErr(404, 'Not found');
        if (Number(rec.scope) !== 0) {
        const out = await calcFor(c, { ...rec, month: rec.reporting_month, quantity: Number(rec.quantity), distance_km: rec.distance_km != null ? Number(rec.distance_km) : null });
        await c.query('update activity_records set factor_version_id=$2 where id=$1', [rid, out.versionId]);
        await c.query(`insert into calculation_results(record_id, org_id, kgco2e, kgco2e_market, trace, factor_version_id, quantity, unit, inputs_md5) select r.id, r.org_id, $2, $3, $4, $5, r.quantity, r.unit, record_inputs_md5(r) from activity_records r where r.id = $1`,
          [rid, out.emissions.kgCO2e, out.emissions.market?.kgCO2e ?? null, JSON.stringify(out.emissions), out.versionId]); } }
      if (action === 'approve') { const rec = (await c.query('select org_id from activity_records where id=$1', [rid])).rows[0]; if (!rec) throw new HttpErr(404, 'Not found');
        const q = (await recordRows(c, rec.org_id, {}, rid))[0]?.quality; const errs = q?.flags.filter((f: any) => f.severity === 'error'); if (errs?.length) throw new HttpErr(400, `Cannot approve: ${errs.map((e: any) => e.message).join(' ')}`); }
  await c.query('select review_action($1,$2,$3)', [rid, action, note ?? null]); }
async function readBody(req: http.IncomingMessage, max = 10 * 1024 * 1024) { const ch: Buffer[] = []; let n = 0; for await (const x of req) { n += x.length; if (n > max) throw new HttpErr(413, 'Request too large'); ch.push(x); } return Buffer.concat(ch); }
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/; const ROLES = ['client_admin', 'client_data_owner', 'client_management', 'consultant'];
type Out = { code?: number; body?: any; raw?: { type: string; data: Buffer; name: string } };
async function route(req: http.IncomingMessage, url: URL, id: Identity, token: string, d: Required<Deps>): Promise<Out> {
  const m = req.method!, p = url.pathname; let x: RegExpMatchArray | null; const json = async () => { const b = await readBody(req, 1e6); return b.length ? JSON.parse(b.toString()) : {}; };
  try { return await withUser(id, async (c) => {
    if (m === 'GET' && p === '/api/context') { const orgs = (await c.query('select id, name, country from organisations where active order by name')).rows;
      const mem = (await c.query('select org_id, role from memberships where user_id = auth.uid()')).rows; const sup = (await c.query('select 1 from platform_roles where user_id = auth.uid()')).rowCount! > 0;
      for (const o of orgs) o.role = sup ? 'super_admin' : mem.find((r) => r.org_id === o.id)?.role ?? 'none';
      const me = (await c.query('select full_name, email from profiles where id = auth.uid()')).rows[0]; return { body: { me: { id: id.id, ...me }, orgs: orgs.filter((o) => o.role !== 'none') } }; }
    if (m === 'GET' && p === '/api/lookups') { const org = url.searchParams.get('org')!; const q = (t: string, cols: string, w = '') => c.query(`select ${cols} from ${t} where org_id = $1 ${w} order by 2`, [org]).then((r) => r.rows);
      return { body: { facilities: await q('facilities', 'id, name', 'and active'), departments: await q('departments', 'id, name', 'and active'), periods: await q('reporting_periods', 'id, label, start_date, end_date, status', ''), activities: (await c.query('select distinct scope, category, fuel_type from activity_records where org_id = $1 and fuel_type is not null order by 1, 2, 3', [org])).rows } }; }
    if (m === 'POST' && p === '/api/preview') { const b = await json(); const out = await calcFor(c, recInput(b, undefined, undefined, false) as any); return { body: { ...out.emissions, basis: 'provisional' } }; }
    if (m === 'GET' && p === '/api/records') { let rows = await recordRows(c, url.searchParams.get('org')!, filtersOf(url)); const flag = url.searchParams.get('flag'), qual = url.searchParams.get('quality');
      if (flag) rows = rows.filter((r) => r.quality.flags.some((f: any) => f.code === flag)); if (qual === 'issues') rows = rows.filter((r) => r.quality.flags.some((f: any) => f.severity !== 'info')); return { body: rows }; }
    if (m === 'POST' && p === '/api/records') { const b = await json(); const i = recInput(b); await calcCheck(c, i); return { code: 201, body: { id: await insertRecord(c, i) } }; }
    if ((x = p.match(/^\/api\/records\/([0-9a-f-]{36})$/)) && m === 'GET') { const rec = (await c.query('select org_id from activity_records where id=$1', [x[1]])).rows[0]; if (!rec) throw new HttpErr(404, 'Not found');
      const row = (await recordRows(c, rec.org_id, {}, x[1]))[0]; const nm = await nameMap(c);
      const docs = (await c.query('select id, file_name, size_bytes, sha256, created_at, uploaded_by, removed_at, removed_by, removal_reason from supporting_documents where record_id=$1 order by created_at', [x[1]])).rows;
      const comments = (await c.query('select kind, body, author, created_at from review_comments where record_id=$1 order by created_at', [x[1]])).rows;
      const audit = (await c.query(`select at, actor, action, old_data->>'status' old_status, new_data->>'status' new_status, new_data->>'reason' reason, new_data->>'removal_reason' removal_reason, table_name from audit_logs where row_id=$1 or (new_data->>'record_id')=$2 order by id`, [x[1], x[1]])).rows;
      // Segregation of duties (enforced in the database by migration 0007); exposed here only so the UI can explain why Approve is unavailable.
      const sod = [row.data_owner, row.created_by, row.submitted_by, row.inputs_changed_by].includes(id.id) ? 'You entered, own, submitted or changed this record, so another reviewer must approve it (segregation of duties).' : null;
      return { body: { ...row, approvalBlockedReason: sod, documents: docs.map((q) => ({ ...q, uploaded_by: nm[q.uploaded_by] ?? q.uploaded_by, removed_by: q.removed_by ? nm[q.removed_by] ?? q.removed_by : null })), comments: comments.map((k) => ({ ...k, author: nm[k.author] ?? k.author })), audit: audit.map((a) => ({ ...a, actor: nm[a.actor] ?? a.actor })) } }; }
    if ((x = p.match(/^\/api\/records\/([0-9a-f-]{36})$/)) && m === 'PUT') { const b = await json(); const cur = (await c.query('select org_id, scope from activity_records where id=$1', [x[1]])).rows[0]; if (!cur) throw new HttpErr(404, 'Not found');
      const i = recInput(b, cur.org_id, cur.scope); await calcCheck(c, i);
      const r = await c.query(`update activity_records set facility_id=$2, department_id=$3, category=$4, fuel_type=$5, asset_ref=$6, description=$7, reporting_month=$8, quantity=$9, unit=$10, distance_km=$11, remarks=$12, calc_method=$13, details=$14 where id=$1 and status in ('draft','clarification_required','rejected')`,
        [x[1], i.facility_id, i.department_id, i.category, i.fuel_type, i.asset_ref, i.description, i.month, i.quantity, i.unit, i.distance_km, i.remarks, i.calc_method, i.details ? JSON.stringify(i.details) : null]);
      if (!r.rowCount) throw new HttpErr(403, 'This record cannot be edited in its current status'); return { body: { ok: true } }; }
    // Bulk actions: each record is handled on its own (savepoint), with the same rules as one at a time; one failure never blocks the others.
    if (m === 'POST' && ['/api/records/bulk/submit', '/api/records/bulk/review', '/api/records/bulk/evidence'].includes(p)) { const b = await json();
      const ids: string[] = Array.isArray(b.ids) ? [...new Set(b.ids.map(String))] as string[] : []; if (!ids.length) throw new HttpErr(400, 'Choose at least one record'); if (ids.length > 1000) throw new HttpErr(400, 'At most 1,000 records at a time');
      if (ids.some((v) => !UUID.test(v))) throw new HttpErr(400, 'Invalid record id'); const recs = (await c.query('select id, org_id, status from activity_records where id = any($1::uuid[])', [ids])).rows;
      if (new Set(recs.map((r) => r.org_id)).size > 1) throw new HttpErr(400, 'All records must belong to the same organisation');
      let doc: any = null; if (p.endsWith('/evidence')) { if (!UUID.test(String(b.document_id ?? ''))) throw new HttpErr(400, 'document_id is required');
        doc = (await c.query('select org_id, record_id, file_name, content_type, size_bytes, sha256, storage_path from supporting_documents where id=$1 and removed_at is null', [b.document_id])).rows[0]; if (!doc) throw new HttpErr(404, 'Evidence file not found');
        if (recs.some((r) => r.org_id !== doc.org_id)) throw new HttpErr(400, 'The evidence file belongs to another organisation'); }
      const action = String(b.action ?? ''); if (p.endsWith('/review') && !['approve', 'clarify', 'reject'].includes(action)) throw new HttpErr(400, 'action must be approve, clarify or reject');
      const results: any[] = [];
      for (const rid of ids) { const rec = recs.find((r) => r.id === rid); if (!rec) { results.push({ id: rid, ok: false, error: 'Not found' }); continue; }
        await c.query('savepoint b');
        try {
          if (p.endsWith('/submit')) { const r = await c.query(`update activity_records set status='submitted' where id=$1 and status in ('draft','clarification_required','rejected')`, [rid]); if (!r.rowCount) throw new Error(`Cannot submit a record that is ${String(rec.status).replace(/_/g, ' ')}`); }
          else if (p.endsWith('/review')) { if (!['submitted', 'under_review'].includes(rec.status)) throw new Error(rec.status === 'clarification_required' ? 'Waiting for the client to answer the clarification' : `Only submitted records can be reviewed (this one is ${String(rec.status).replace(/_/g, ' ')})`); if (rec.status === 'submitted') await reviewOne(c, rid, 'start', null); await reviewOne(c, rid, action, b.note ?? null); }
          else { if (rid === doc.record_id) throw new Error('This file is already attached to this record');
            await c.query('insert into supporting_documents(id, org_id, record_id, file_name, content_type, size_bytes, sha256, storage_path) values ($1,$2,$3,$4,$5,$6,$7,$8)', [crypto.randomUUID(), doc.org_id, rid, doc.file_name, doc.content_type, doc.size_bytes, doc.sha256, doc.storage_path]); }
          await c.query('release savepoint b'); results.push({ id: rid, ok: true });
        } catch (e: any) { await c.query('rollback to savepoint b'); results.push({ id: rid, ok: false, error: friendly(e) }); } }
      return { body: { done: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results } }; }
    if ((x = p.match(/^\/api\/records\/([0-9a-f-]{36})\/submit$/)) && m === 'POST') { const r = await c.query(`update activity_records set status='submitted' where id=$1 and status in ('draft','clarification_required','rejected')`, [x[1]]); if (!r.rowCount) throw new HttpErr(403, 'Cannot submit this record'); return { body: { ok: true } }; }
    if ((x = p.match(/^\/api\/records\/([0-9a-f-]{36})\/evidence$/)) && m === 'POST') {
      const rec = (await c.query('select org_id from activity_records where id=$1', [x[1]])).rows[0]; if (!rec) throw new HttpErr(404, 'Not found');
      const name = safeName(path.basename(url.searchParams.get('name') ?? 'file')); const data = await readBody(req); let v; try { v = validateEvidence(name, data); } catch (e: any) { throw new HttpErr(400, e.message); }
      const did = crypto.randomUUID(), rel = `${rec.org_id}/${x[1]}/${did}${v.ext}`;
      await c.query('insert into supporting_documents(id, org_id, record_id, file_name, content_type, size_bytes, sha256, storage_path) values ($1,$2,$3,$4,$5,$6,$7,$8)', [did, rec.org_id, x[1], name, v.mime, data.length, crypto.createHash('sha256').update(data).digest('hex'), rel]);
      await d.storage.put(rel, data, v.mime, token); return { code: 201, body: { id: did } }; }
    if ((x = p.match(/^\/api\/evidence\/([0-9a-f-]{36})$/)) && m === 'GET') { const r = (await c.query('select file_name, storage_path, content_type from supporting_documents where id=$1', [x[1]])).rows[0]; if (!r) throw new HttpErr(404, 'Not found');
      return { raw: { type: r.content_type, name: r.file_name, data: await d.storage.get(r.storage_path, token) } }; }
    if ((x = p.match(/^\/api\/evidence\/([0-9a-f-]{36})$/)) && m === 'DELETE') { const b = await json(); await c.query('select remove_document($1,$2)', [x[1], b.reason ?? '']); return { body: { ok: true } }; }
    if ((x = p.match(/^\/api\/records\/([0-9a-f-]{36})\/review$/)) && m === 'POST') { const { action, note } = await json(); await reviewOne(c, x[1], action, note); return { body: { ok: true } }; }
    if ((x = p.match(/^\/api\/records\/([0-9a-f-]{36})\/reopen$/)) && m === 'POST') { const b = await json(); await c.query('select reopen_record($1,$2)', [x[1], b.reason ?? '']); return { body: { ok: true } }; }
    if ((x = p.match(/^\/api\/records\/([0-9a-f-]{36})\/respond$/)) && m === 'POST') { const b = await json(); const rec = (await c.query('select org_id, status from activity_records where id=$1', [x[1]])).rows[0]; if (!rec) throw new HttpErr(404, 'Not found');
      await c.query("insert into review_comments(org_id, record_id, author, kind, body) values ($1,$2,auth.uid(),'response',$3)", [rec.org_id, x[1], b.body ?? '']);
      if (rec.status === 'clarification_required') await c.query("update activity_records set status='submitted' where id=$1", [x[1]]); return { body: { ok: true } }; }
    if (m === 'GET' && p === '/api/dashboard') { const org = url.searchParams.get('org')!, f = filtersOf(url), params: any[] = [org];
      const ap = (await c.query(`select a.category, a.fuel_type, fa.name facility, to_char(a.reporting_month,'YYYY-MM') mon, sum(a.kgco2e) kg, count(*)::int n, bool_or(a.illustrative) ill from approved_emissions a left join facilities fa on fa.id = a.facility_id where a.org_id=$1 and a.scope=1${where(f, 'a', params, false)} group by 1,2,3,4`, params)).rows;
      const sum = (key: (r: any) => string) => { const o: Record<string, number> = {}; for (const r of ap) o[key(r)] = (o[key(r)] ?? 0) + Number(r.kg) / 1000; return o; };
      const sp: any[] = [org]; const status = Object.fromEntries((await c.query(`select status, count(*)::int n from activity_records r where r.org_id=$1 and r.scope=1${where({ ...f, status: null }, 'r', sp)} group by 1`, sp)).rows.map((r) => [r.status, r.n]));
      const all = await recordRows(c, org, { ...f, status: null, scope: '1' }); const prov = all.filter((r) => ['draft', 'submitted', 'under_review', 'clarification_required'].includes(r.status) && r.emissions);
      const live = all.filter((r) => r.status !== 'rejected'); const avgQ = live.length ? Math.round(live.reduce((a, r) => a + r.quality.score, 0) / live.length) : null;
      return { body: { approvedTotal_tCO2e: Object.values(sum(() => 't')).reduce((a, b) => a + b, 0), approvedUsesIllustrativeFactors: ap.some((r) => r.ill), byCategory: sum((r) => r.category), byFuel: sum((r) => r.fuel_type), byFacility: sum((r) => r.facility), byMonth: sum((r) => r.mon),
        statusCounts: status, pendingApprovals: (status.submitted ?? 0) + (status.under_review ?? 0), provisionalTotal_tCO2e: prov.reduce((a, r) => a + r.emissions.tCO2e, 0), dataQuality: { averageScore: avgQ, recordsWithErrors: live.filter((r) => r.quality.flags.some((q: any) => q.severity === 'error')).length, recordsWithWarnings: live.filter((r) => r.quality.flags.some((q: any) => q.severity === 'warning')).length },
        note: 'Provisional figures are draft/pending and NOT part of the approved inventory.' } }; }
    if (m === 'GET' && p === '/api/members') { const rows = (await c.query('select m.user_id, m.role, p.full_name, p.email from memberships m left join profiles p on p.id = m.user_id where m.org_id = $1 order by p.full_name', [url.searchParams.get('org')])).rows; return { body: rows }; }
    if ((p === '/api/members') && ['POST', 'PATCH', 'DELETE'].includes(m)) {
      const b = m === 'DELETE' ? { org_id: url.searchParams.get('org'), user_id: url.searchParams.get('user') } : await json();
      if (m === 'POST') { if (!EMAIL.test(b.email ?? '')) throw new HttpErr(400, 'A valid email is required'); if (!ROLES.includes(b.role)) throw new HttpErr(400, 'Invalid role');
        if (!(await c.query('select can_manage_role($1, $2::app_role) ok', [b.org_id, b.role])).rows[0].ok) throw new HttpErr(403, 'You are not permitted to grant this role');
        const ex = (await pool.query('select id from auth.users where lower(email) = lower($1)', [b.email])).rows[0]; const uid = ex?.id ?? (await d.authAdmin.invite(b.email, process.env.APP_URL ? process.env.APP_URL.replace(/\/$/, '') + '/accept-invite' : undefined)).id;
        await c.query('insert into memberships(user_id, org_id, role) values ($1,$2,$3)', [uid, b.org_id, b.role]); return { code: 201, body: { user_id: uid, invited: !ex } }; }
      if (m === 'PATCH') { if (!ROLES.includes(b.role)) throw new HttpErr(400, 'Invalid role'); const r = await c.query('update memberships set role=$3 where org_id=$1 and user_id=$2', [b.org_id, b.user_id, b.role]); if (!r.rowCount) throw new HttpErr(403, 'Not permitted or not found'); return { body: { ok: true } }; }
      const r = await c.query('delete from memberships where org_id=$1 and user_id=$2', [b.org_id, b.user_id]); if (!r.rowCount) throw new HttpErr(403, 'Not permitted or not found'); return { body: { ok: true } }; }
    if (m === 'GET' && p === '/api/factors') return { body: (await c.query(`select f.id, f.active, f.code, f.category, f.activity_type, f.geography, f.unit, f.gas_coverage, f.source_org, f.source_publication, f.source_url, f.is_illustrative, f.org_id, (select name from organisations o where o.id = f.org_id) org_name, v.version, v.value, v.effective_year, v.publication_year, v.methodology, v.co2, v.ch4, v.n2o, v.gwp_version,
      (select count(*)::int from emission_factor_versions z where z.factor_id = f.id) versions from emission_factors f left join lateral (select * from emission_factor_versions z where z.factor_id = f.id order by effective_year desc, version desc limit 1) v on true order by f.category, f.activity_type`)).rows };
    if (m === 'POST' && p === '/api/factors') { const b = await json(); const ill = b.is_illustrative !== false; if (!validFactorCategory(String(b.category))) throw new HttpErr(400, 'Invalid factor category (scope1_stationary|mobile|fugitive, scope2_electricity|steam|heating|cooling|residual_mix, scope3_cat1 to scope3_cat15)');
      let url2: string | null; try { url2 = sourceUrl(b.source_url); } catch (e: any) { throw new HttpErr(400, e.message); }
      const f = (await c.query('insert into emission_factors(code, category, activity_type, geography, unit, gas_coverage, source_org, source_publication, is_illustrative, source_url, org_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id', [b.code, b.category, b.activity_type, b.geography || null, b.unit, b.gas_coverage || 'CO2e', b.source_org, b.source_publication, ill, url2, b.org_id || null])).rows[0];
      try { await insertVersion(c, f.id, b, 1); } catch (e: any) { if (e.code) throw e; throw new HttpErr(400, e.message); } return { code: 201, body: { id: f.id } }; }
    if ((x = p.match(/^\/api\/factors\/([0-9a-f-]{36})\/versions$/)) && m === 'POST') { const b = await json();
      try { return { code: 201, body: { version: await insertVersion(c, x[1], b) } }; } catch (e: any) { if (e.code) throw e; throw new HttpErr(400, e.message); } }
    if ((x = p.match(/^\/api\/factors\/([0-9a-f-]{36})\/versions$/)) && m === 'GET') return { body: (await c.query('select version, value, effective_year, publication_year, methodology, co2, ch4, n2o, gwp_version, created_at from emission_factor_versions where factor_id=$1 order by version', [x[1]])).rows };
    if (m === 'GET' && p === '/api/factors/import/template') return { raw: { type: 'text/csv', name: 'emission_factor_import_template.csv', data: Buffer.from(factorTemplateCsv()) } };
    // Bulk factor upload (super admin; RLS on emission_factors enforces it). Existing code = new version of that factor; new code = new factor.
    // All-or-nothing, with a dry run. Factors are never invented: every value comes from the uploaded file, and verified rows must name their source.
    if (m === 'POST' && p === '/api/factors/import') { const dry = url.searchParams.get('dry_run') === '1', name = url.searchParams.get('name') ?? ''; const forOrg = url.searchParams.get('org') || null; if (forOrg && !UUID.test(forOrg)) throw new HttpErr(400, 'Invalid organisation');
      if (!(await c.query('select exists(select 1 from platform_roles where user_id = auth.uid()) s')).rows[0].s) throw new HttpErr(403, 'Only a super admin can upload emission factors');
      const data = await readBody(req); let rows: Record<string, string>[]; try { rows = toObjectsWith(/\.xlsx$/i.test(name) ? await parseXlsx(data) : /\.csv$/i.test(name) ? parseCsv(data.toString('utf8')) : (() => { throw new Error('Use a .csv or .xlsx file'); })(), FACTOR_REQUIRED); } catch (e: any) { throw new HttpErr(400, e.message); }
      const errors: { row: number; message: string }[] = []; const results: { row: number; code: string; action: string; version: number }[] = []; const seen = new Set<string>();
      for (let i = 0; i < rows.length; i++) { const r = rows[i], n = i + 2; await c.query('savepoint s');
        try { const code = r.code; if (!code) throw new Error('code is required'); if (/^EXAMPLE-/i.test(code)) throw new Error('This is an example row from the template. Delete it.'); const key = `${code.toLowerCase()}|${r.effective_year}`; if (seen.has(key)) throw new Error(`Code ${code} appears twice in this file for year ${r.effective_year}`); seen.add(key);
          if (!validFactorCategory(r.category)) throw new Error(`Invalid category "${r.category}"`);
          const ex = (await c.query('select id, category, activity_type, unit, geography, org_id from emission_factors where lower(code) = lower($1)', [code])).rows[0];
          if (ex) { const diff = (['category', 'activity_type', 'unit'] as const).filter((k) => String(ex[k]) !== r[k]).concat((ex.geography ?? '') !== (r.geography ?? '') ? ['geography'] : []);
            if ((ex.org_id ?? null) !== forOrg) diff.push('owner (shared library or client)'); if (diff.length) throw new Error(`Code ${code} already exists with a different ${diff.join(', ')}. Use a new code for a different factor.`);
            results.push({ row: n, code, action: 'new version', version: await insertVersion(c, ex.id, r) }); }
          else { const ill = yesNo(r.is_illustrative, true);
            const f = (await c.query('insert into emission_factors(code, category, activity_type, geography, unit, gas_coverage, source_org, source_publication, is_illustrative, source_url, org_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id', [code, r.category, r.activity_type, r.geography || null, r.unit, 'CO2e', r.source_org || null, r.source_publication || null, ill, sourceUrl(r.source_url), forOrg])).rows[0];
            results.push({ row: n, code, action: 'new factor', version: await insertVersion(c, f.id, r, 1) }); }
          await c.query('release savepoint s');
        } catch (e: any) { await c.query('rollback to savepoint s'); errors.push({ row: n, message: e.constraint === 'verified_needs_source' ? 'A verified factor (is_illustrative = no) needs source_org and source_publication' : e.message }); } }
      const report = { total: rows.length, valid: rows.length - errors.length, errors, results, committed: false, note: 'All-or-nothing: nothing is saved if any row has an error. Factors without is_illustrative = no are saved as illustrative.' };
      if (dry || errors.length) throw new RollbackWith({ ...report, dry_run: dry }); return { code: 201, body: { ...report, committed: true } }; }
    if (m === 'GET' && p === '/api/import/template') return { raw: { type: 'text/csv', name: 'scope1_import_template.csv', data: Buffer.from(templateCsv()) } };
    if (m === 'POST' && p === '/api/import') { const org = url.searchParams.get('org')!, period = url.searchParams.get('period')!, dry = url.searchParams.get('dry_run') === '1'; const name = url.searchParams.get('name') ?? '';
      const data = await readBody(req); let rows: Record<string, string>[]; try { rows = toObjects(/\.xlsx$/i.test(name) ? await parseXlsx(data) : /\.csv$/i.test(name) ? parseCsv(data.toString('utf8')) : (() => { throw new Error('Use a .csv or .xlsx file'); })()); } catch (e: any) { throw new HttpErr(400, e.message); }
      const fac = new Map((await c.query('select id, lower(name) n from facilities where org_id=$1', [org])).rows.map((r) => [r.n, r.id])), dep = new Map((await c.query('select id, lower(name) n from departments where org_id=$1', [org])).rows.map((r) => [r.n, r.id]));
      const errors: { row: number; message: string }[] = []; let saved = 0;
      for (let i = 0; i < rows.length; i++) { const r = rows[i], n = i + 2; await c.query('savepoint s');
        try { const sc = Number(r.scope || 1); const fid = r.facility ? fac.get(r.facility.toLowerCase()) : null; if (r.facility && !fid) throw new Error(`Unknown facility "${r.facility}"`); const did = r.department ? dep.get(r.department.toLowerCase()) : null; if (r.department && !did) throw new Error(`Unknown department "${r.department}"`);
          const details: any = {}; if (r.grid_region) details.grid_region = r.grid_region; if (Number(r.renewable_qty) > 0) details.renewable = { quantity: Number(r.renewable_qty), instrument_type: r.instrument_type, reference: r.instrument_ref }; if (r.supplier_factor) details.supplier_factor = { value: Number(r.supplier_factor), unit: r.supplier_unit, source: r.supplier_source }; if (r.assumptions) details.assumptions = r.assumptions;
          const inp = recInput({ ...r, org_id: org, period_id: period, facility_id: fid, department_id: did, details: Object.keys(details).length ? details : null, calc_method: r.calc_method || null }, org, sc); await calcCheck(c, inp); await insertRecord(c, inp); await c.query('release savepoint s'); saved++;
        } catch (e: any) { await c.query('rollback to savepoint s'); errors.push({ row: n, message: e.code === '23505' ? 'Duplicate of an existing or earlier record (same facility, month, category, activity and reference)' : e.message }); } }
      const report = { total: rows.length, valid: rows.length - errors.length, errors, saved: 0, committed: false, note: 'Imported records are saved as DRAFTS and are never auto-approved. All-or-nothing: nothing is saved if any row has an error.' };
      if (dry || errors.length) throw new RollbackWith({ ...report, dry_run: dry }); return { code: 201, body: { ...report, saved, committed: true } }; }
    if (m === 'GET' && p === '/api/export') { const org = url.searchParams.get('org')!, f = filtersOf(url); let rows = await recordRows(c, org, f); if (url.searchParams.get('approved_only') === '1') rows = rows.filter((r) => r.status === 'approved');
      const head = ['reporting_month', 'facility', 'department', 'category', 'fuel_type', 'asset_ref', 'description', 'quantity', 'unit', 'status', 'basis', 'kgCO2e', 'tCO2e', 'factor_id', 'factor_version', 'factor_source', 'illustrative_factor', 'methodology', 'active_evidence', 'quality_score', 'data_owner', 'submitted_at', 'reviewer', 'reviewed_at', 'remarks', 'scope', 'calc_method', 'tCO2e_market', 'details_json'];
      const body = rows.map((r) => [r.reporting_month.slice(0, 7), r.facility, r.department, r.category, r.fuel_type, r.asset_ref, r.description, r.quantity, r.unit, r.status, r.emissions?.basis ?? 'n/a', r.emissions?.kgCO2e ?? '', r.emissions?.tCO2e ?? '', r.emissions?.factorId, r.emissions?.factorVersion, r.emissions?.factorSource, r.emissions ? (r.emissions.illustrative ? 'YES' : 'no') : '', r.emissions?.methodology, r.docs, r.quality.score, r.owner, r.submitted_at ? new Date(r.submitted_at).toISOString() : '', r.reviewer, r.reviewed_at ? new Date(r.reviewed_at).toISOString() : '', r.remarks, r.scope, r.calc_method ?? '', r.emissions?.market?.tCO2e ?? '', r.details ? JSON.stringify(r.details) : '']);
      const xl = url.searchParams.get('format') === 'xlsx'; return { raw: { type: xl ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'text/csv', name: `activity_register.${xl ? 'xlsx' : 'csv'}`, data: xl ? await toXlsx(head, body, 'Activity register') : Buffer.from(toCsv(head, body)) } }; }
    const ext = await extRoute(m, p, url, c, id, { HttpErr, readBody, filtersOf, recordRows, nameMap, req, where }); if (ext) return ext;
    const esg = await esgRoute(m, p, url, c, { HttpErr, readBody, recordRows, req }); if (esg) return esg;
    const fwk = await frameworkRoute(m, p, url, c, id, { HttpErr, readBody, recordRows, nameMap, req }); if (fwk) return fwk;
    const tgt = await targetRoute(m, p, url, c, { HttpErr, readBody, req }); if (tgt) return tgt;
    const ins = await insightRoute(m, p, url, c, { HttpErr, recordRows }); if (ins) return ins;
    throw new HttpErr(404, 'Unknown endpoint');
  }); } catch (e) { if (e instanceof RollbackWith) return { code: 200, body: e.body }; throw e; }
}
const SEC = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY' };
export function createServer(deps: Deps = {}) {
  const d: Required<Deps> = { verify: deps.verify ?? makeVerifier(), storage: deps.storage ?? makeStorage(), authAdmin: deps.authAdmin ?? makeAuthAdmin() };
  const supaHost = process.env.SUPABASE_URL ?? '';
  return http.createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://x');
    try {
      if (req.method === 'GET' && url.pathname === '/') { res.writeHead(200, { ...SEC, 'content-type': 'application/json' }); return void res.end(JSON.stringify({ service: 'ertha-carbonhub-api', ui: 'served by the Next.js app in web/' })); }
      if (req.method === 'GET' && url.pathname === '/api/config') { res.writeHead(200, { ...SEC, 'content-type': 'application/json' }); return void res.end(JSON.stringify({ supabaseUrl: process.env.SUPABASE_URL ?? null, anonKey: process.env.SUPABASE_ANON_KEY ?? null, demo: process.env.DEMO_MODE === '1' })); }
      if (req.method === 'GET' && url.pathname === '/healthz') { res.writeHead(200); return void res.end('ok'); }
      const auth = String(req.headers.authorization ?? ''); const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''; const id = await d.verify(token); await checkSession(id);
      const out = await route(req, url, id, token, d);
      if (out.raw) { res.writeHead(200, { ...SEC, 'cache-control': 'no-store', 'content-type': out.raw.type, 'content-disposition': `attachment; filename="${out.raw.name.replace(/[^\w.\- ]/g, '_')}"` }); return void res.end(out.raw.data); }
      res.writeHead(out.code ?? 200, { ...SEC, 'cache-control': 'no-store', 'content-type': 'application/json' }); res.end(JSON.stringify(out.body));
    } catch (e: any) {
      const code = e instanceof HttpErr ? e.code : e instanceof AuthError ? 401 : e.code === '42501' ? 403 : e.code === '23505' ? 409 : e.code ? 400 : 500;
      if (code === 500) console.error(e); res.writeHead(code, { ...SEC, 'content-type': 'application/json' }); res.end(JSON.stringify({ error: code === 500 ? 'Internal error' : e.message }));
    }
  });
}
// Access tokens are stateless JWTs. To make sign-out take effect immediately, the token's session_id must still exist in auth.sessions.
// SESSION_CHECK=on|off (default: on in production, off otherwise). Fails closed. Verified locally against a stub table only.
async function checkSession(id: Identity) {
  if ((process.env.SESSION_CHECK ?? (PROD ? 'on' : 'off')) !== 'on') return; const sid = id.claims.session_id;
  if (typeof sid !== 'string' || !UUID.test(sid)) throw new AuthError('Session id missing from token');
  if (!(await pool.query('select 1 from auth.sessions where id = $1 and user_id = $2', [sid, id.id])).rowCount) throw new AuthError('Session ended. Please sign in again.');
}
export const closePool = () => pool.end();
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) { const port = Number(process.env.PORT ?? 3001); createServer().listen(port, () => console.log(`Ertha CarbonHub on http://localhost:${port}`)); }
