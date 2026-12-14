#!/bin/bash
# DEV MODE ONLY: local Postgres with a Supabase-style auth stub + ILLUSTRATIVE demo data. Production uses real Supabase Auth.
P() { runuser -u postgres -- psql -q -X -v ON_ERROR_STOP=1 "$@"; }
pg_lsclusters | grep -q online || pg_ctlcluster 16 main start; sleep 2
P -d postgres -c "alter user postgres password 'dev'" -c "drop database if exists carbonhub_dev" -c "create database carbonhub_dev" >/dev/null
P -d carbonhub_dev -f scripts/supabase-stub.sql >/dev/null
for f in supabase/migrations/*.sql; do P -d carbonhub_dev -f "$f" >/dev/null || { echo "MIGRATION FAILED $f"; exit 1; }; done
P -d carbonhub_dev -f scripts/seed-dev.sql >/dev/null && echo "dev db ready"
