#!/bin/bash
# Production build of the Next.js UI + API + MOCK auth server; browser test, then the 10 MB upload-through-proxy check. Ports: mock 54321, API 3001, web 3055.
cd "$(dirname "$0")/.."; scripts/dev-db.sh >/dev/null 2>&1
export SUPABASE_JWT_SECRET=ui-test-secret-ui-test-secret-123456 SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_ANON_KEY=mock-anon STORAGE_DRIVER=fs EVIDENCE_DIR=/tmp/ertha-ui-evidence PORT=3001
(cd web && npm run build >/dev/null 2>&1)
node --experimental-strip-types tests/mock-gotrue.ts & M=$!; node --experimental-strip-types server.ts >/tmp/srv.log 2>&1 & S=$!; (cd web && exec setsid npx next start -p 3055 >/tmp/web.log 2>&1) & W=$!; sleep 5
timeout 250 python3 tests/ui_next.py 3055; R=$?; python3 tests/proxy_upload.py 3055; kill $M $S 2>/dev/null; kill -- -$W 2>/dev/null; sleep 1; exit $R
