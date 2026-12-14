// Identity comes ONLY from a verified Supabase access token. Fails closed if no verification key is configured.
import { jwtVerify, createRemoteJWKSet } from 'jose';
export interface Identity { id: string; claims: Record<string, unknown> }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function makeVerifier(env: { SUPABASE_URL?: string; SUPABASE_JWT_SECRET?: string } = process.env) {
  const issuer = env.SUPABASE_URL ? `${env.SUPABASE_URL.replace(/\/$/, '')}/auth/v1` : undefined;
  const hs = env.SUPABASE_JWT_SECRET ? new TextEncoder().encode(env.SUPABASE_JWT_SECRET) : null;
  const jwks = !hs && issuer ? createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`)) : null;
  if (!hs && !jwks) throw new Error('Set SUPABASE_URL (asymmetric keys) or SUPABASE_JWT_SECRET (legacy HS256); refusing to start without token verification');
  return async function verify(token: string | undefined): Promise<Identity> {
    if (!token) throw new AuthError('Missing bearer token');
    try {
      const opts: any = { audience: 'authenticated', ...(issuer ? { issuer } : {}) };
      const { payload } = hs ? await jwtVerify(token, hs, { ...opts, algorithms: ['HS256'] }) : await jwtVerify(token, jwks!, { ...opts, algorithms: ['RS256', 'ES256'] });
      if (payload.role !== 'authenticated' || typeof payload.sub !== 'string' || !UUID.test(payload.sub)) throw new Error('not an authenticated user token');
      if (payload.is_anonymous === true) throw new Error('anonymous sessions are not allowed');
      return { id: payload.sub, claims: payload as Record<string, unknown> };
    } catch (e: any) { throw new AuthError(`Invalid session: ${e.code ?? e.message}`); }
  };
}
export class AuthError extends Error { code = 401; }
