import type { NextConfig } from 'next';
const API = process.env.API_URL ?? 'http://127.0.0.1:3001';
const SUPA = process.env.SUPABASE_URL ?? '', DEV = process.env.NODE_ENV !== 'production';
const csp = `default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${DEV ? " 'unsafe-eval'" : ''}; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ${SUPA}${DEV ? ' ws:' : ''}; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`;
const config: NextConfig = { async headers() { return [{ source: '/(.*)', headers: [{ key: 'Content-Security-Policy', value: csp }, { key: 'X-Frame-Options', value: 'DENY' }, { key: 'X-Content-Type-Options', value: 'nosniff' }, { key: 'Referrer-Policy', value: 'no-referrer' }, { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' }] }]; }, async rewrites() { return [{ source: '/api/:path*', destination: `${API}/api/:path*` }]; }, poweredByHeader: false, experimental: { proxyClientMaxBodySize: '12mb' } };
export default config;
