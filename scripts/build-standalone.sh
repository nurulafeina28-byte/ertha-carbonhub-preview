#!/bin/bash
# Builds dist/ertha-carbonhub-demo.html (single self-contained file) from the demo database. Requires `npm run db:dev` + `scripts/demo-data.ts` data (this script reseeds).
cd "$(dirname "$0")/.."; export SUPABASE_JWT_SECRET=demo-secret-demo-secret-demo-secret-123 SUPABASE_URL=http://127.0.0.1:54321 STORAGE_DRIVER=fs EVIDENCE_DIR=/tmp/ertha-standalone-evidence
rm -rf /tmp/ertha-standalone-evidence; scripts/dev-db.sh >/dev/null || exit 1; node --experimental-strip-types scripts/demo-data.ts >/dev/null || exit 1
node --experimental-strip-types scripts/export-standalone-data.ts /tmp/standalone-data.json || exit 1
python3 - <<'PY'
import json
d=open('/tmp/standalone-data.json').read(); t=open('scripts/standalone/template.html').read()
assert '/*DATA*/null' in t; open('dist/ertha-carbonhub-demo.html','w').write(t.replace('/*DATA*/null', d.replace('</','<\\/')))
PY
ls -la dist/ertha-carbonhub-demo.html | awk '{print $5" bytes"}'
