// Evidence storage. Production: private Supabase Storage bucket, accessed with the USER's token so Storage RLS applies.
// 'fs' driver is for local development and tests only and is refused when NODE_ENV=production.
import fs from 'node:fs'; import path from 'node:path'; import { createClient } from '@supabase/supabase-js';
export interface Storage { put(p: string, data: Buffer, mime: string, token: string): Promise<void>; get(p: string, token: string): Promise<Buffer> }
export function makeStorage(env: Record<string, string | undefined> = process.env): Storage {
  if ((env.STORAGE_DRIVER ?? 'supabase') === 'fs') {
    if (env.NODE_ENV === 'production') throw new Error('STORAGE_DRIVER=fs is not allowed in production');
    const dir = env.EVIDENCE_DIR ?? path.join(process.cwd(), '.data', 'evidence');
    return { async put(p, d) { const f = path.join(dir, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, d, { flag: 'wx' }); }, async get(p) { return fs.readFileSync(path.join(dir, p)); } };
  }
  const url = env.SUPABASE_URL, key = env.SUPABASE_ANON_KEY; if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_ANON_KEY are required for Supabase Storage');
  const client = (token: string) => createClient(url, key, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
  return {
    async put(p, d, mime, token) { const { error } = await client(token).storage.from('evidence').upload(p, d, { contentType: mime, upsert: false }); if (error) throw new Error(`Storage upload failed: ${error.message}`); },
    async get(p, token) { const { data, error } = await client(token).storage.from('evidence').download(p); if (error || !data) throw new Error(`Storage download failed: ${error?.message}`); return Buffer.from(await data.arrayBuffer()); },
  };
}
