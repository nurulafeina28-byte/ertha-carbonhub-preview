// PREVIEW HOSTING ONLY. Starts the unchanged Ertha Sphere app (mock sign-in + API + Next.js web app) with a
// PREVIEW database and SAMPLE DATA, behind a single URL that asks for a preview access code first.
// It never connects to Supabase or any real client data. Not for production: see SETUP.md / STAGING_CHECKLIST.md.
//
// Environment:
//   PREVIEW_ACCESS_CODE  required. Code a reviewer types once per browser to open the preview.
//   PORT                 public port (Render sets it). Default 10000.
//   PUBLIC_URL           public https URL. On Render, RENDER_EXTERNAL_URL is used automatically.
//   DATABASE_URL         optional. A dedicated, empty PREVIEW database. If unset, a private PostgreSQL 16 runs inside
//                        this service (data resets whenever the service restarts).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, '.data');
const PORT = Number(process.env.PORT ?? 10000);
const PUBLIC_URL = (process.env.PUBLIC_URL ?? process.env.RENDER_EXTERNAL_URL ?? `http://localhost:${PORT}`).replace(/\/$/, '');
const CODE = process.env.PREVIEW_ACCESS_CODE ?? '';
if (CODE.length < 8) { console.error('Refusing to start: set PREVIEW_ACCESS_CODE (at least 8 characters).'); process.exit(1); }
const INTERNAL = { web: 3000, api: 3001, auth: 54321 };
// Throwaway secrets, new on every start and never sent to the browser. Restarting signs everyone out.
const JWT_SECRET = crypto.randomBytes(32).toString('hex');
const GATE_KEY = crypto.createHash('sha256').update('ertha-preview-gate:' + CODE).digest();
const GATE_TOKEN = crypto.createHmac('sha256', GATE_KEY).update('ok').digest('hex');
const log = (...a) => console.log('[preview]', ...a);

let state = 'starting'; // starting | ready | failed
let failure = '';
const children = [];
let embedded = null;

// ---------- database ----------
async function startDatabase() {
  if (process.env.DATABASE_URL) { log('using DATABASE_URL (dedicated preview database)'); return process.env.DATABASE_URL; }
  const { default: EmbeddedPostgres } = await import('embedded-postgres');
  const dir = path.join(DATA, 'pg'), fresh = !fs.existsSync(path.join(dir, 'PG_VERSION'));
  const password = crypto.randomBytes(18).toString('hex');
  embedded = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password, port: 5433, persistent: false, onLog: () => {}, onError: (e) => console.error('[postgres]', String(e).trim()),
    postgresFlags: ['-c', 'shared_buffers=32MB', '-c', 'max_connections=40', '-c', 'listen_addresses=127.0.0.1'] });
  if (!fresh) fs.rmSync(dir, { recursive: true, force: true }); // never reuse a previous run's data
  await embedded.initialise(); await embedded.start(); await embedded.createDatabase('carbonhub_preview');
  log('private preview database started');
  return `postgres://postgres:${password}@127.0.0.1:5433/carbonhub_preview`;
}

async function prepareSchema(url) {
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try {
    if ((await c.query("select to_regclass('public.organisations') t")).rows[0].t) { log('schema already present'); return; }
    const run = async (f) => { log('applying', path.relative(ROOT, f)); await c.query(fs.readFileSync(f, 'utf8')); };
    await run(path.join(ROOT, 'scripts/supabase-stub.sql'));
    for (const f of fs.readdirSync(path.join(ROOT, 'supabase/migrations')).filter((n) => n.endsWith('.sql')).sort()) await run(path.join(ROOT, 'supabase/migrations', f));
    await run(path.join(ROOT, 'scripts/preview-seed.sql'));
  } finally { await c.end(); }
}

async function countRecords(url) { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return (await c.query('select count(*)::int n from activity_records')).rows[0].n; } finally { await c.end(); } }

// ---------- app processes (the app's own entry points, unchanged) ----------
function start(name, args, cwd, env) {
  const p = spawn(process.execPath, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const pre = (s) => s.toString().split('\n').filter(Boolean).forEach((l) => console.log(`[${name}] ${l}`));
  p.stdout.on('data', pre); p.stderr.on('data', pre);
  p.on('exit', (code) => { if (!shuttingDown) { console.error(`[preview] ${name} stopped (code ${code}); restarting the whole preview`); shutdown(1); } });
  children.push(p); return p;
}
const runOnce = (args, env) => new Promise((res, rej) => { const p = spawn(process.execPath, args, { cwd: ROOT, env, stdio: 'inherit' }); p.on('exit', (c) => (c === 0 ? res() : rej(new Error(`${args.join(' ')} exited ${c}`)))); });
const waitFor = async (port, p = '/') => { for (let i = 0; i < 180; i++) { try { await fetch(`http://127.0.0.1:${port}${p}`); return; } catch {} await new Promise((r) => setTimeout(r, 1000)); } throw new Error(`port ${port} did not open`); };

async function boot() {
  const DATABASE_URL = await startDatabase();
  await prepareSchema(DATABASE_URL);
  const env = { ...process.env, NODE_ENV: 'development', DATABASE_URL, SUPABASE_URL: PUBLIC_URL, SUPABASE_ANON_KEY: 'preview-anon', SUPABASE_JWT_SECRET: JWT_SECRET,
    STORAGE_DRIVER: 'fs', EVIDENCE_DIR: path.join(DATA, 'evidence'), DEMO_MODE: '1', MOCK_AUTH_HOST: '127.0.0.1' };
  delete env.PREVIEW_ACCESS_CODE; delete env.PORT;
  fs.rmSync(path.join(DATA, 'evidence'), { recursive: true, force: true });
  const strip = ['--experimental-strip-types', '--no-warnings'];
  start('auth', [...strip, 'tests/mock-gotrue.ts'], ROOT, env);
  start('api', [...strip, 'server.ts'], ROOT, { ...env, PORT: String(INTERNAL.api) });
  start('web', [path.join(ROOT, 'web/node_modules/next/dist/bin/next'), 'start', '-p', String(INTERNAL.web), '-H', '127.0.0.1'], path.join(ROOT, 'web'),
    { ...env, NODE_ENV: 'production', API_URL: `http://127.0.0.1:${INTERNAL.api}` });
  await waitFor(INTERNAL.api, '/api/config'); await waitFor(INTERNAL.web, '/login');
  if ((await countRecords(DATABASE_URL)) === 0 && fs.existsSync(path.join(ROOT, 'data/company/factors.csv'))) { log('loading the company data (Carbon Emission Tracker) through the real API'); await runOnce([...strip, 'scripts/company/company-data.ts'], env); }
  if (fs.existsSync(path.join(ROOT, 'data/demo/factors.csv')) && process.env.PREVIEW_SAMPLE_COMPANY !== 'off') { log('loading the sample company (Demo Company Sdn. Bhd., SAMPLE DATA) through the real API'); await runOnce([...strip, 'scripts/demo/demo-company.ts'], env); }
  state = 'ready'; log(`Ertha Sphere PREVIEW is ready at ${PUBLIC_URL}`);
}

// ---------- public front door: access code, then route to the app ----------
const page = (title, body, status = 200, extra = {}) => (res) => { res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'", ...extra });
  res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{font:16px/1.5 system-ui,sans-serif;background:#f4f7f5;color:#17302a;display:grid;place-items:center;min-height:100vh;margin:0}main{background:#fff;padding:32px;border-radius:12px;box-shadow:0 2px 12px #0001;max-width:420px;width:90%}h1{font-size:20px;margin:0 0 8px}p{color:#4a5f59;font-size:14px}input{width:100%;box-sizing:border-box;padding:10px;font-size:16px;border:1px solid #b8c7c2;border-radius:8px;margin:8px 0 12px}button{background:#17694f;color:#fff;border:0;padding:10px 18px;border-radius:8px;font-size:15px;cursor:pointer}.err{color:#a3261d}</style></head><body><main>${body}</main></body></html>`); };
const loginPage = (err = '') => page('Ertha Sphere preview', `<h1>Ertha Sphere preview</h1><p>PREVIEW environment with the company data loaded from the Carbon Emission Tracker, plus a clearly labelled sample company for demonstrations. Enter the preview access code you were given.</p>${err ? `<p class="err">${err}</p>` : ''}<form method="post" action="/__preview/login"><input name="code" type="password" autocomplete="current-password" autofocus aria-label="Preview access code" placeholder="Preview access code"><button>Open preview</button></form>`, err ? 401 : 200);
const startingPage = () => page('Starting…', `<h1>Ertha Sphere preview is starting</h1><p>${state === 'failed' ? 'The preview could not start. Check the service logs.' : 'Loading the company data and the sample company. This page refreshes by itself; it usually takes under a minute.'}</p>`, 503, state === 'failed' ? {} : { refresh: '5' });
const cookies = (req) => Object.fromEntries((req.headers.cookie ?? '').split(';').map((s) => s.trim().split('=')).filter((p) => p.length === 2));
const authed = (req) => { const v = cookies(req).ch_preview ?? ''; return v.length === GATE_TOKEN.length && crypto.timingSafeEqual(Buffer.from(v), Buffer.from(GATE_TOKEN)); };
const attempts = new Map(); // ip -> [count, windowStart]
const tooMany = (ip) => { const now = Date.now(), a = attempts.get(ip); if (!a || now - a[1] > 15 * 60e3) { attempts.set(ip, [1, now]); return false; } a[0]++; return a[0] > 10; };

function proxy(req, res, port) {
  const headers = { ...req.headers, host: `127.0.0.1:${port}`, 'x-forwarded-proto': PUBLIC_URL.startsWith('https') ? 'https' : 'http', 'x-forwarded-host': req.headers.host ?? '' };
  const up = http.request({ host: '127.0.0.1', port, method: req.method, path: req.url, headers }, (r) => { res.writeHead(r.statusCode ?? 502, r.headers); r.pipe(res); });
  up.on('error', () => { if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain' }); res.end('Preview service unavailable, retry in a moment.'); });
  req.pipe(up);
}

const front = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname === '/__preview/health') { res.writeHead(200, { 'content-type': 'text/plain' }); return void res.end(state); }
  if (url.pathname === '/__preview/login' && req.method === 'POST') {
    const ip = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '').split(',')[0].trim();
    let body = ''; req.on('data', (c) => { body += c; if (body.length > 4096) req.destroy(); });
    return void req.on('end', () => {
      if (tooMany(ip)) return loginPage('Too many attempts. Wait 15 minutes and try again.')(res);
      const code = new URLSearchParams(body).get('code') ?? '';
      const ok = crypto.timingSafeEqual(crypto.createHash('sha256').update(code).digest(), crypto.createHash('sha256').update(CODE).digest());
      if (!ok) return loginPage('That code is not right.')(res);
      attempts.delete(ip);
      res.writeHead(303, { location: '/', 'set-cookie': `ch_preview=${GATE_TOKEN}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 86400}${PUBLIC_URL.startsWith('https') ? '; Secure' : ''}`, 'cache-control': 'no-store' }); res.end();
    });
  }
  if (!authed(req)) { if (req.method === 'GET' && (req.headers.accept ?? '').includes('text/html')) return loginPage()(res); res.writeHead(401, { 'content-type': 'application/json' }); return void res.end('{"error":"preview access code required"}'); }
  if (state !== 'ready') return startingPage()(res);
  // Only the sign-in endpoints of the mock sign-in service are public; its test helpers (/__mint, /__calls) are not.
  if (url.pathname.startsWith('/auth/v1/')) return proxy(req, res, INTERNAL.auth);
  proxy(req, res, INTERNAL.web);
});
front.requestTimeout = 120e3;
front.listen(PORT, '0.0.0.0', () => log(`front door listening on ${PORT} (public URL ${PUBLIC_URL})`));

let shuttingDown = false;
async function shutdown(code = 0) { if (shuttingDown) return; shuttingDown = true; for (const c of children) c.kill('SIGTERM'); try { await embedded?.stop(); } catch {} process.exit(code); }
process.on('SIGTERM', () => shutdown(0)); process.on('SIGINT', () => shutdown(0));
boot().catch((e) => { state = 'failed'; failure = String(e?.stack ?? e); console.error('[preview] start failed:', failure); setTimeout(() => shutdown(1), 30e3); });
