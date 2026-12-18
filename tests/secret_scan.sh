#!/bin/bash
# Fails if a service-role key / JWT-shaped secret appears in frontend source, the built frontend bundle, or tracked config. Run after `npm run web:build`.
# Bundle check: an actual secret key is sb_secret_ followed by characters. supabase-js itself contains the bare prefix check startsWith("sb_secret_"), which is not a key.
cd "$(dirname "$0")/.."; bad=0; JWT='eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}'
chk() { local d="$1" pat="$2" what="$3"; shift 3; if grep -rEn "$pat" "$@" $d 2>/dev/null | grep -v node_modules | head -3 | grep -q .; then echo "FAIL  $what"; grep -rEn "$pat" "$@" $d 2>/dev/null | grep -v node_modules | head -3 | cut -c1-160; bad=1; else echo "PASS  $what"; fi; }
chk "web/app web/components web/lib web/next.config.ts" 'SERVICE_ROLE|service_role|sb_secret_' "no service-role reference in frontend source"
[ -d web/.next/static ] && chk "web/.next/static" 'SERVICE_ROLE|service_role|sb_secret_[A-Za-z0-9]' "no service-role reference in built browser bundle" || echo "SKIP  built bundle not present (run npm run web:build)"
[ -d web/.next/static ] && chk "web/.next/static" "$JWT" "no JWT-shaped string baked into the browser bundle"
chk "server.ts lib scripts supabase web/app web/components web/lib SETUP.md STAGING_CHECKLIST.md" "$JWT" "no JWT-shaped secret in source, scripts or docs"
n=$(grep -rl 'SUPABASE_SERVICE_ROLE_KEY' server.ts lib | wc -l); [ "$n" = 1 ] && echo "PASS  service-role key referenced by $n server file (server.ts)" || { echo "FAIL  service-role key referenced by $n files"; bad=1; }
ls .env .env.* web/.env* 2>/dev/null | grep -q . && { echo "FAIL  an .env file exists in the project (do not ship it)"; bad=1; } || echo "PASS  no .env files in the project"
grep -q '^\.env' .gitignore && echo "PASS  .env* is git-ignored" || { echo "FAIL  .env* not in .gitignore"; bad=1; }
exit $bad
