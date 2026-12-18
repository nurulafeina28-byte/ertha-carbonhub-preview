// Ertha Sphere on a REAL Supabase project (staging first, then production). Not the preview: no embedded database, no mock sign-in.
// Starts the API (server.ts) on 127.0.0.1:3001 and the web app on $PORT; the web app forwards /api/* to the API, so only the web app is public.
// All secrets come from the host's environment variables (Render > Environment). Nothing secret is stored in the repository.
import { spawn } from 'node:child_process'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const need = ['DATABASE_URL', 'SUPABASE_URL', 'SUPABASE_ANON_KEY', 'APP_URL']; const missing = need.filter((k) => !process.env[k]);
if (missing.length) { console.error(`[staging] Missing settings: ${missing.join(', ')}. Add them in Render > Environment.`); process.exit(1); }
for (const k of ['STORAGE_DRIVER', 'DEMO_MODE']) if (process.env[k]) { console.error(`[staging] ${k} must not be set on a real deployment.`); process.exit(1); }
const base = { ...process.env, NODE_ENV: 'production' }; const kids = [];
const run = (name, args, cwd, env) => { const p = spawn(process.execPath, args, { cwd, env, stdio: 'inherit' }); kids.push(p);
  p.on('exit', (c) => { console.error(`[staging] ${name} stopped (${c}); stopping.`); for (const k of kids) k.kill(); process.exit(c || 1); }); };
run('api', ['--experimental-strip-types', 'server.ts'], ROOT, { ...base, PORT: '3001' });
run('web', [path.join(ROOT, 'web/node_modules/next/dist/bin/next'), 'start', '-p', process.env.PORT ?? '3000', '-H', '0.0.0.0'], path.join(ROOT, 'web'), base);
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { for (const k of kids) k.kill(s); });
