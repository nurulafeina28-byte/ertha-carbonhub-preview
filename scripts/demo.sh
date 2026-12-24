#!/bin/bash
# One-command DEMO: local database + mock sign-in service + API + web app + sample data. DEMO ONLY: the sign-in service is a mock, not real authentication.
#   scripts/demo.sh           start everything and keep it running (Ctrl+C to stop)
#   scripts/demo.sh --check   start, seed, verify, stop
cd "$(dirname "$0")/.."; export SUPABASE_JWT_SECRET=demo-secret-demo-secret-demo-secret-123 SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_ANON_KEY=mock-anon STORAGE_DRIVER=fs EVIDENCE_DIR="$PWD/.data/evidence" PORT=3001 DEMO_MODE=1
WEB=${WEB_PORT:-3000}; rm -rf .data/evidence; scripts/dev-db.sh || exit 1
[ -d web/node_modules ] || (cd web && npm install --silent); (cd web && npm run build >/tmp/web-build.log 2>&1) || { echo "web build failed, see /tmp/web-build.log"; exit 1; }
node --experimental-strip-types tests/mock-gotrue.ts & node --experimental-strip-types server.ts >/tmp/api.log 2>&1 & (cd web && exec npx next start -p $WEB >/tmp/web.log 2>&1) & trap 'kill $(jobs -p) 2>/dev/null' EXIT; sleep 5
node --experimental-strip-types scripts/demo-data.ts || { echo "demo data failed"; exit 1; }
node --experimental-strip-types scripts/company/company-data.ts || { echo "company data failed"; exit 1; }
node --experimental-strip-types scripts/demo/demo-company.ts || { echo "sample company failed"; exit 1; }
[ "$1" = "--check" ] && { curl -sf http://127.0.0.1:$WEB/login >/dev/null && echo "web app reachable"; exit 0; }
cat <<MSG

Ertha CarbonHub DEMO is running: http://localhost:$WEB   (DEMO MODE: mock sign-in, sample data, illustrative emission factors)
Sample accounts (password for all: correct-horse):
  demo1@example.invalid  Ertha super administrator
  demo2@example.invalid  Ertha carbon consultant (assigned to ABC Manufacturing)
  demo3@example.invalid  ABC client administrator
  demo4@example.invalid  ABC client data owner
  demo5@example.invalid  ABC client management
  demo6@example.invalid  Other client data owner (separate tenant, sees none of ABC's data)
Press Ctrl+C to stop.
MSG
wait
