#!/bin/bash
# PREVIEW ONLY: mock sign-in service + CarbonHub API + Next.js web app, then loads labelled SAMPLE DATA through the real API (once).
set -uo pipefail
cd /app
node --experimental-strip-types tests/mock-gotrue.ts & 
node --experimental-strip-types server.ts & 
until node -e "new (require('pg').Pool)({connectionString:process.env.DATABASE_URL}).query('select 1 from organisations limit 1').then(()=>process.exit(0)).catch(()=>process.exit(1))" 2>/dev/null; do echo "waiting for database..."; sleep 2; done
N=$(node -e "new (require('pg').Pool)({connectionString:process.env.DATABASE_URL}).query('select count(*)::int n from activity_records').then(r=>{console.log(r.rows[0].n);process.exit(0)})")
if [ "$N" = "0" ]; then node --experimental-strip-types scripts/demo-data.ts || echo "WARNING: sample data did not load"; else echo "sample data already present ($N records)"; fi
cat <<MSG

==============================================================================
 Ertha CarbonHub PREVIEW is running:  http://localhost:3000
 PREVIEW MODE: mock sign-in service, local database, SAMPLE DATA, illustrative emission factors.
 Password for every account: correct-horse
   demo1@example.invalid  Ertha super administrator
   demo2@example.invalid  Ertha carbon consultant (assigned to ABC Manufacturing)
   demo3@example.invalid  ABC client administrator
   demo4@example.invalid  ABC client data owner
   demo5@example.invalid  ABC client management (read-only)
   demo6@example.invalid  Other client data owner (separate client: sees none of ABC's data)
==============================================================================
MSG
cd web && NODE_ENV=production exec npx next start -p 3000
