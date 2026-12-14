#!/bin/bash
# PREVIEW ONLY. Runs once when the preview database container is first created: Supabase stand-in, all migrations, sample organisation.
set -euo pipefail
P() { psql -v ON_ERROR_STOP=1 -q -X -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"; }
P -f /carbonhub/scripts/supabase-stub.sql
for f in /carbonhub/supabase/migrations/*.sql; do echo "applying $(basename "$f")"; P -f "$f"; done
P -f /carbonhub/scripts/seed-dev.sql
echo "CarbonHub preview database ready (SAMPLE DATA only)"
