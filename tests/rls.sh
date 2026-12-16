#!/bin/bash
# Usage: tests/rls.sh <migration files...>  -- builds a throwaway Postgres DB with a Supabase-style auth stub, applies migrations, runs adversarial RLS/workflow tests.
P() { runuser -u postgres -- psql -q -X -v ON_ERROR_STOP=1 "$@"; }
pg_lsclusters | grep -q online || pg_ctlcluster 16 main start; sleep 2
P -d postgres -c "drop database if exists ch" -c "create database ch" >/dev/null
P -d ch -f scripts/supabase-stub.sql >/dev/null
for f in "$@"; do P -d ch -f "$f" >/dev/null || { echo "MIGRATION FAILED: $f"; exit 1; }; done
P -d ch >/dev/null <<'SQL'
grant usage on schema public, auth, storage to authenticated; grant all on all tables in schema storage to authenticated; grant execute on all functions in schema storage to authenticated; grant all on all tables in schema public to authenticated; grant all on all sequences in schema public to authenticated; grant execute on all functions in schema public to authenticated;
insert into auth.users select ('00000000-0000-0000-0000-00000000000'||n)::uuid from generate_series(1,6) n; insert into auth.users(id) values ('00000000-0000-0000-0000-000000000009');
insert into platform_roles values ('00000000-0000-0000-0000-000000000001','super_admin');
insert into organisations(id,name) values ('aaaaaaaa-0000-0000-0000-000000000000','A'),('bbbbbbbb-0000-0000-0000-000000000000','B');
insert into memberships values ('00000000-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-000000000000','consultant'),('00000000-0000-0000-0000-000000000009','aaaaaaaa-0000-0000-0000-000000000000','consultant'),('00000000-0000-0000-0000-000000000003','aaaaaaaa-0000-0000-0000-000000000000','client_admin'),('00000000-0000-0000-0000-000000000004','aaaaaaaa-0000-0000-0000-000000000000','client_data_owner'),('00000000-0000-0000-0000-000000000005','aaaaaaaa-0000-0000-0000-000000000000','client_management'),('00000000-0000-0000-0000-000000000006','bbbbbbbb-0000-0000-0000-000000000000','client_data_owner');
insert into reporting_periods(id,org_id,label,start_date,end_date) values ('a1a1a1a1-0000-0000-0000-000000000000','aaaaaaaa-0000-0000-0000-000000000000','A25','2025-01-01','2025-12-31'),('b1b1b1b1-0000-0000-0000-000000000000','bbbbbbbb-0000-0000-0000-000000000000','B25','2025-01-01','2025-12-31');
insert into emission_factors(id,code,category,activity_type,unit,gas_coverage) values ('f0f0f0f0-0000-0000-0000-000000000000','TEST','x','y','L','CO2e');
insert into emission_factor_versions(id,factor_id,version,value,effective_year) values ('fafafafa-0000-0000-0000-000000000000','f0f0f0f0-0000-0000-0000-000000000000',1,2,2025);
insert into activity_records(id,org_id,period_id,scope,category,reporting_month,quantity,unit,status,data_owner) values
 ('a0000001-0000-0000-0000-000000000000','aaaaaaaa-0000-0000-0000-000000000000','a1a1a1a1-0000-0000-0000-000000000000',1,'stationary','2025-01-01',10,'L','submitted','00000000-0000-0000-0000-000000000004'),
 ('a0000002-0000-0000-0000-000000000000','aaaaaaaa-0000-0000-0000-000000000000','a1a1a1a1-0000-0000-0000-000000000000',1,'stationary','2025-02-01',10,'L','draft','00000000-0000-0000-0000-000000000004'),
 ('b0000001-0000-0000-0000-000000000000','bbbbbbbb-0000-0000-0000-000000000000','b1b1b1b1-0000-0000-0000-000000000000',1,'stationary','2025-01-01',99,'L','draft','00000000-0000-0000-0000-000000000006');
SQL
P -d ch >/dev/null <<'SQL'
insert into facilities(id,org_id,name) values ('fac1fac1-0000-0000-0000-000000000000','aaaaaaaa-0000-0000-0000-000000000000','Plant 1');
SQL
U() { echo "00000000-0000-0000-0000-00000000000$1"; }
A=aaaaaaaa-0000-0000-0000-000000000000; B=bbbbbbbb-0000-0000-0000-000000000000
t() { local sql="$4"; if [[ "$4" =~ ^(update|delete) ]] && [[ "$4" != *\;* ]]; then sql="do \$\$ declare n int; begin $4; get diagnostics n = row_count; if n=0 then raise exception 'zero rows affected'; end if; end \$\$;"; fi; local out; out=$(printf "set role authenticated; select set_config('request.jwt.claim.sub','%s',false) \\\\g /dev/null\n%s" "$3" "$sql" | P -d ch 2>&1); local rc=$?; local got=fail; [ $rc -eq 0 ] && got=ok; [ "$got" = "$2" ] && echo "PASS  $1" || echo "FAIL  $1  (expected $2, got $got) ${out: -90}"; }
cnt() { t "$1" ok "$2" "do \$\$ begin if (select count(*) from $3) <> $4 then raise exception 'got %', (select count(*) from $3); end if; end \$\$;"; }
cnt "client B sees none of org A records" "$(U 6)" "activity_records where org_id='$A'" 0
cnt "client B sees only its own record" "$(U 6)" "activity_records" 1
cnt "consultant (assigned A only) sees nothing of org B" "$(U 2)" "activity_records where org_id='$B'" 0
cnt "consultant cannot read org B row in organisations" "$(U 2)" "organisations where id='$B'" 0
cnt "super admin sees all records" "$(U 1)" "activity_records" 3
t "management user cannot insert records" fail "$(U 5)" "insert into activity_records(org_id,period_id,scope,category,reporting_month,quantity,unit) values ('$A','a1a1a1a1-0000-0000-0000-000000000000',1,'stationary','2025-03-01',1,'L')"
t "data owner can insert draft in own org" ok "$(U 4)" "insert into activity_records(org_id,period_id,scope,category,reporting_month,quantity,unit) values ('$A','a1a1a1a1-0000-0000-0000-000000000000',1,'stationary','2025-03-01',1,'L')"
t "data owner cannot insert into other org" fail "$(U 4)" "insert into activity_records(org_id,period_id,scope,category,reporting_month,quantity,unit) values ('$B','b1b1b1b1-0000-0000-0000-000000000000',1,'stationary','2025-03-01',1,'L')"
t "data owner cannot approve" fail "$(U 4)" "update activity_records set status='approved' where id='a0000001-0000-0000-0000-000000000000'"
t "data owner cannot move record to org B" fail "$(U 4)" "update activity_records set org_id='$B' where id='a0000002-0000-0000-0000-000000000000'"
t "record cannot reference another org's period" fail "$(U 4)" "insert into activity_records(org_id,period_id,scope,category,reporting_month,quantity,unit) values ('$A','b1b1b1b1-0000-0000-0000-000000000000',1,'stationary','2025-03-01',1,'L')"
t "consultant cannot approve draft directly (must be submitted/under review)" fail "$(U 2)" "update activity_records set status='approved' where id='a0000002-0000-0000-0000-000000000000'"
t "consultant cannot approve without factor + calculation" fail "$(U 2)" "update activity_records set status='approved' where id='a0000001-0000-0000-0000-000000000000'"
t "data owner cannot edit quantity while under review" fail "$(U 4)" "update activity_records set status='under_review' where id='a0000001-0000-0000-0000-000000000000'"
t "consultant can start review" ok "$(U 2)" "update activity_records set status='under_review' where id='a0000001-0000-0000-0000-000000000000'"
t "data owner cannot edit quantity of record under review" fail "$(U 4)" "update activity_records set quantity=1 where id='a0000001-0000-0000-0000-000000000000'"
t "approval without active evidence is blocked" fail "$(U 2)" "update activity_records set factor_version_id='fafafafa-0000-0000-0000-000000000000' where id='a0000001-0000-0000-0000-000000000000'; insert into calculation_results(record_id,org_id,kgco2e,trace,factor_version_id,quantity,unit,inputs_md5) values ('a0000001-0000-0000-0000-000000000000','$A',20,'{\"kgCO2e\":20}','fafafafa-0000-0000-0000-000000000000',10,'L',(select record_inputs_md5(r) from activity_records r where r.id='a0000001-0000-0000-0000-000000000000')); update activity_records set status='approved' where id='a0000001-0000-0000-0000-000000000000'"
t "full approval: evidence + factor + calculation + approve" ok "$(U 2)" "insert into supporting_documents(org_id,record_id,file_name,size_bytes,sha256,storage_path) values ('$A','a0000001-0000-0000-0000-000000000000','inv.pdf',1,'h1','p1'); update activity_records set factor_version_id='fafafafa-0000-0000-0000-000000000000' where id='a0000001-0000-0000-0000-000000000000'; insert into calculation_results(record_id,org_id,kgco2e,trace,factor_version_id,quantity,unit,inputs_md5) values ('a0000001-0000-0000-0000-000000000000','$A',20,'{\"kgCO2e\":20}','fafafafa-0000-0000-0000-000000000000',10,'L',(select record_inputs_md5(r) from activity_records r where r.id='a0000001-0000-0000-0000-000000000000')); update activity_records set status='approved' where id='a0000001-0000-0000-0000-000000000000'"
cnt "record 1 is now approved" "$(U 1)" "activity_records where id='a0000001-0000-0000-0000-000000000000' and status='approved'" 1
t "approved record is locked even for consultant" fail "$(U 2)" "update activity_records set quantity=1 where id='a0000001-0000-0000-0000-000000000000'"
t "approved record is locked for super admin" fail "$(U 1)" "update activity_records set quantity=1 where id='a0000001-0000-0000-0000-000000000000'"
t "approved record cannot be deleted" fail "$(U 2)" "delete from activity_records where id='a0000001-0000-0000-0000-000000000000'"
t "factor version cannot be edited" fail "$(U 1)" "update emission_factor_versions set value=999"
t "factor version cannot be deleted" fail "$(U 1)" "delete from emission_factor_versions"
t "consultant cannot create factors" fail "$(U 2)" "insert into emission_factors(code,category,activity_type,unit,gas_coverage) values ('X','a','b','L','CO2e')"
t "calc results cannot be edited" fail "$(U 2)" "update calculation_results set kgco2e=1"
t "calc results cannot be deleted" fail "$(U 2)" "delete from calculation_results"
cnt "audit log has the approval transition with old+new" "$(U 2)" "audit_logs where action='UPDATE' and old_data->>'status'='under_review' and new_data->>'status'='approved'" 1
cnt "client B cannot read org A audit logs" "$(U 6)" "audit_logs where org_id='$A'" 0
t "audit log cannot be altered" fail "$(U 1)" "update audit_logs set action='X'"
t "audit log cannot be deleted" fail "$(U 1)" "delete from audit_logs"
t "factor changes are audited" ok "$(U 1)" "insert into emission_factors(code,category,activity_type,unit,gas_coverage) values ('Y','a','b','L','CO2e')"
cnt "factor insert produced an audit entry" "$(U 1)" "audit_logs where table_name='emission_factors' and new_data->>'code'='Y'" 1
cnt "approved_emissions view only shows approved rows" "$(U 3)" "approved_emissions" 1
cnt "approved_emissions respects tenancy (client B sees none)" "$(U 6)" "approved_emissions" 0
cnt "dashboard total equals approved calculation (20 kgCO2e)" "$(U 3)" "approved_emissions where kgco2e=20" 1
R="a0000001-0000-0000-0000-000000000000"
t "data owner cannot reopen" fail "$(U 4)" "select reopen_record('$R','x')"
t "reopen needs a reason" fail "$(U 2)" "select reopen_record('$R',' ')"
t "consultant can reopen with reason" ok "$(U 2)" "select reopen_record('$R','client corrected diesel quantity')"
cnt "reopened record leaves the dashboard" "$(U 3)" "approved_emissions" 0
cnt "reopen is in the audit trail with reason" "$(U 2)" "audit_logs where action='REOPEN' and new_data->>'reason' like 'client corrected%'" 1
t "stale calculation blocks re-approval after quantity change" fail "$(U 2)" "update activity_records set quantity=12, status='approved' where id='$R'"
D="a0000002-0000-0000-0000-000000000000"; F="fac1fac1-0000-0000-0000-000000000000"; PA="a1a1a1a1-0000-0000-0000-000000000000"
INS="insert into activity_records(org_id,period_id,facility_id,scope,category,fuel_type,reporting_month,quantity,unit) values ('$A','$PA','$F',1,'stationary','diesel','2025-05-01',5,'L')"
t "client cannot assign factor at insert" fail "$(U 4)" "insert into activity_records(org_id,period_id,scope,category,reporting_month,quantity,unit,factor_version_id) values ('$A','$PA',1,'stationary','2025-05-01',5,'L','fafafafa-0000-0000-0000-000000000000')"
t "reporting month outside period rejected" fail "$(U 4)" "insert into activity_records(org_id,period_id,scope,category,reporting_month,quantity,unit) values ('$A','$PA',1,'stationary','2026-05-01',5,'L')"
t "scope 1 category must be stationary/mobile/fugitive" fail "$(U 4)" "insert into activity_records(org_id,period_id,scope,category,reporting_month,quantity,unit) values ('$A','$PA',1,'bogus','2025-05-01',5,'L')"
t "scope 1 entry accepted" ok "$(U 4)" "$INS"
t "duplicate scope 1 entry rejected" fail "$(U 4)" "$INS"
t "submit without evidence rejected" fail "$(U 4)" "update activity_records set status='submitted' where id='$D'"
t "other org cannot attach evidence to org A record" fail "$(U 6)" "insert into supporting_documents(org_id,record_id,file_name,size_bytes,sha256,storage_path) values ('$A','$D','x.pdf',1,'h','p')"
t "data owner attaches evidence" ok "$(U 4)" "insert into supporting_documents(org_id,record_id,file_name,size_bytes,sha256,storage_path) values ('$A','$D','bill.pdf',1,'h','p')"
cnt "org B cannot see org A evidence" "$(U 6)" "supporting_documents" 0
cnt "org A can see its evidence" "$(U 3)" "supporting_documents" 2
t "evidence is append-only" fail "$(U 4)" "delete from supporting_documents"
t "submit with evidence ok" ok "$(U 4)" "update activity_records set status='submitted' where id='$D'"
cnt "submission stamped" "$(U 4)" "activity_records where id='$D' and submitted_at is not null and submitted_by is not null" 1
t "comment author cannot be forged" fail "$(U 4)" "insert into review_comments(org_id,record_id,author,kind,body) values ('$A','$D','$(U 2)','note','x')"
t "reject needs reason" fail "$(U 2)" "select review_action('$D','reject','')"
t "start review" ok "$(U 2)" "select review_action('$D','start',null)"
t "client cannot call review_action" fail "$(U 4)" "select review_action('$D','approve',null)"
t "clarify with reason" ok "$(U 2)" "select review_action('$D','clarify','Please attach the March invoice')"
cnt "reviewer stamped + comment stored" "$(U 4)" "review_comments where record_id='$D' and kind='clarification'" 1
cnt "reviewer recorded on record" "$(U 2)" "activity_records where id='$D' and reviewed_by is not null" 1
t "client can resubmit after clarification" ok "$(U 4)" "update activity_records set status='submitted' where id='$D'"
# ---- Phase 2: membership management, profiles, evidence removal, storage, factor rules
M1="00000000-0000-0000-0000-000000000007"; M2="00000000-0000-0000-0000-000000000008"; P -d ch -c "insert into auth.users(id,email) values ('$M1','new@example.invalid'),('$M2','m2@example.invalid')" >/dev/null
cnt "profile auto-created for new auth user" "$(U 1)" "profiles where id='$M1'" 1
cnt "client B cannot read org A user profiles" "$(U 6)" "profiles where id <> '$(U 6)'" 0
cnt "org A members see colleague profiles" "$(U 4)" "profiles where id='$(U 3)'" 1
t "client cannot change own email in profile" ok "$(U 4)" "update profiles set email='spoof@x', full_name='Me' where id='$(U 4)'"
cnt "email unchanged after attempt" "$(U 4)" "profiles where id='$(U 4)' and coalesce(email,'') not like 'spoof%'" 1
t "client admin can add data owner to own org" ok "$(U 3)" "insert into memberships values ('$M1','$A','client_data_owner')"
t "client admin cannot add a consultant" fail "$(U 3)" "insert into memberships values ('$M1','$A','consultant')"
t "client admin cannot add users to org B" fail "$(U 3)" "insert into memberships values ('$M1','$B','client_data_owner')"
t "data owner cannot manage members" fail "$(U 4)" "insert into memberships values ('$M1','$A','client_management')"
t "management cannot read membership list" ok "$(U 5)" "select 1"
cnt "management sees only own membership" "$(U 5)" "memberships" 1
cnt "client admin sees org A membership list" "$(U 3)" "memberships where org_id='$A'" 6
t "client admin cannot escalate a user to consultant" fail "$(U 3)" "update memberships set role='consultant' where user_id='$M1'"
t "client admin cannot remove themselves" fail "$(U 3)" "delete from memberships where user_id='$(U 3)'"
t "client admin can remove a data owner" ok "$(U 3)" "delete from memberships where user_id='$M1' and org_id='$A'"
t "consultant can add client users, not consultants" ok "$(U 2)" "insert into memberships values ('$M1','$A','client_data_owner')"
t "consultant cannot add another consultant" fail "$(U 2)" "insert into memberships values ('$M2','$A','consultant')"
t "only super admin assigns consultants" ok "$(U 1)" "insert into memberships values ('$M2','$A','consultant')"
t "evidence cannot be deleted directly" fail "$(U 4)" "delete from supporting_documents"
DOC=$(printf "select id from supporting_documents where record_id='$D' limit 1" | P -d ch -At)
t "evidence removal needs a reason" fail "$(U 2)" "select remove_document('$DOC',' ')"
t "other org cannot remove evidence" fail "$(U 6)" "select remove_document('$DOC','x')"
t "consultant removes evidence with reason" ok "$(U 2)" "select remove_document('$DOC','Wrong file uploaded')"
cnt "removal recorded (who/when/why) and file row retained" "$(U 2)" "supporting_documents where id='$DOC' and removed_at is not null and removed_by is not null and removal_reason is not null" 1
cnt "removal is in the audit trail" "$(U 2)" "audit_logs where table_name='supporting_documents' and new_data->>'removal_reason'='Wrong file uploaded'" 1
t "evidence content cannot be rewritten" fail "$(U 2)" "update supporting_documents set file_name='x' where id='$DOC'"
t "evidence cannot be removed twice" fail "$(U 2)" "select remove_document('$DOC','again')"
cnt "second removal did not overwrite the first" "$(U 2)" "supporting_documents where id='$DOC' and removal_reason='Wrong file uploaded'" 1
t "verified factor must name a real source" fail "$(U 1)" "insert into emission_factors(code,category,activity_type,unit,gas_coverage,is_illustrative,source_org) values ('V1','a','b','L','CO2e',false,'ILLUSTRATIVE')"
t "verified factor with source accepted" ok "$(U 1)" "insert into emission_factors(code,category,activity_type,unit,gas_coverage,is_illustrative,source_org,source_publication) values ('V2','a','b','L','CO2e',false,'Test Org','Test Pub 2025')"
t "factor version requires effective year" fail "$(U 1)" "insert into emission_factor_versions(factor_id,version,value) select id,1,1 from emission_factors where code='V2'"
t "storage: org A member may upload under own org path" ok "$(U 4)" "insert into storage.objects(bucket_id,name) values ('evidence','$A/rec/file.pdf')"
t "storage: org B user cannot upload under org A path" fail "$(U 6)" "insert into storage.objects(bucket_id,name) values ('evidence','$A/rec/x.pdf')"
t "storage: management role cannot upload" fail "$(U 5)" "insert into storage.objects(bucket_id,name) values ('evidence','$A/rec/y.pdf')"
cnt "storage: org B cannot read org A objects" "$(U 6)" "storage.objects" 0
cnt "storage: org A can read its objects" "$(U 3)" "storage.objects" 1
t "storage: objects cannot be deleted by users" fail "$(U 4)" "delete from storage.objects"
cnt "storage: object still there after delete attempt" "$(U 3)" "storage.objects" 1
[ "$(echo "select public from storage.buckets where id='evidence'" | P -d ch -At)" = f ] && echo "PASS  storage: evidence bucket is private" || echo "FAIL  storage: evidence bucket is private"
for tbl in activity_records organisations memberships profiles supporting_documents emission_factors audit_logs approved_emissions; do
  out=$(printf "set role anon; select count(*) from %s" "$tbl" | P -d ch 2>&1); echo "$out" | grep -q "permission denied" && echo "PASS  anon has no access to $tbl" || echo "FAIL  anon has no access to $tbl ($out)"; done
out=$(printf "set role anon; select review_action('a0000001-0000-0000-0000-000000000000','approve',null)" | P -d ch 2>&1); echo "$out" | grep -q "permission denied" && echo "PASS  anon cannot call workflow functions" || echo "FAIL  anon cannot call workflow functions"
# ---- Phase 3: organisation management
FAC2="fac2fac2-0000-0000-0000-000000000000"
t "member cannot delete a facility (previously possible)" fail "$(U 4)" "delete from facilities where id='$F'"
t "client admin cannot edit a facility" fail "$(U 3)" "update facilities set name='Hacked' where id='$F'"
t "consultant can add a facility to own org" ok "$(U 2)" "insert into facilities(id,org_id,name) values ('$FAC2','$A','Plant 2')"
t "consultant cannot add facility to another org" fail "$(U 2)" "insert into facilities(org_id,name) values ('$B','X')"
t "duplicate facility name rejected" fail "$(U 2)" "insert into facilities(org_id,name) values ('$A','plant 2')"
t "nobody can delete facilities (deactivate instead)" fail "$(U 1)" "delete from facilities where id='$FAC2'"
t "consultant can deactivate a facility" ok "$(U 2)" "update facilities set active=false where id='$FAC2'"
t "data owner cannot add a department" fail "$(U 4)" "insert into departments(org_id,name) values ('$A','Hack')"
t "consultant can add a department" ok "$(U 2)" "insert into departments(org_id,name) values ('$A','Finance')"
t "data owner cannot delete departments" fail "$(U 4)" "delete from departments"
t "consultant adds a subsidiary" ok "$(U 2)" "insert into subsidiaries(id,org_id,name,ownership_pct) values ('5b5b5b5b-0000-0000-0000-000000000000','$A','ABC Logistics Sdn Bhd',100)"
t "ownership above 100 rejected" fail "$(U 2)" "insert into subsidiaries(org_id,name,ownership_pct) values ('$A','Bad',150)"
t "data owner cannot add subsidiaries" fail "$(U 4)" "insert into subsidiaries(org_id,name) values ('$A','Hack')"
cnt "org B cannot see org A subsidiaries" "$(U 6)" "subsidiaries" 0
cnt "org A members can see subsidiaries" "$(U 4)" "subsidiaries" 1
t "facility can link to a subsidiary in the same org" ok "$(U 2)" "update facilities set subsidiary_id='5b5b5b5b-0000-0000-0000-000000000000' where id='$F'"
t "facility cannot link to another org's subsidiary" fail "$(U 2)" "insert into subsidiaries(id,org_id,name) values ('5b5b5b5c-0000-0000-0000-000000000000','$B','B sub'); update facilities set subsidiary_id='5b5b5b5c-0000-0000-0000-000000000000' where id='$F'"
t "consultant can edit own org profile and boundary" ok "$(U 2)" "update organisations set industry='Manufacturing', boundary_approach='operational_control', employee_count=120 where id='$A'"
t "invalid boundary approach rejected" fail "$(U 2)" "update organisations set boundary_approach='whatever' where id='$A'"
t "consultant cannot edit another org" fail "$(U 2)" "update organisations set industry='x' where id='$B'"
t "client admin cannot edit organisation profile" fail "$(U 3)" "update organisations set industry='x' where id='$A'"
t "consultant cannot deactivate an organisation" fail "$(U 2)" "update organisations set active=false where id='$A'"
t "super admin can deactivate an organisation" ok "$(U 1)" "update organisations set active=false where id='$B'"
t "consultant cannot create organisations" fail "$(U 2)" "insert into organisations(name) values ('Rogue')"
t "super admin creates organisation" ok "$(U 1)" "insert into organisations(name,country,boundary_approach) values ('New Client','MY','financial_control')"
t "reporting period: consultant can add" ok "$(U 2)" "insert into reporting_periods(id,org_id,label,start_date,end_date,status) values ('a2a2a2a2-0000-0000-0000-000000000000','$A','FY2026','2026-01-01','2026-12-31','closed')"
t "client cannot insert into a closed period" fail "$(U 4)" "insert into activity_records(org_id,period_id,facility_id,scope,category,fuel_type,reporting_month,quantity,unit) values ('$A','a2a2a2a2-0000-0000-0000-000000000000','$F',1,'stationary','diesel','2026-02-01',5,'L')"
t "closed period is locked for reviewers too (Phase 1, S4)" fail "$(U 2)" "insert into activity_records(org_id,period_id,facility_id,scope,category,fuel_type,reporting_month,quantity,unit) values ('$A','a2a2a2a2-0000-0000-0000-000000000000','$F',1,'stationary','diesel','2026-02-01',5,'L')"
t "client cannot edit or delete periods" fail "$(U 4)" "delete from reporting_periods"
t "used factor: unit cannot change" fail "$(U 1)" "update emission_factors set unit='kg' where code='TEST'"
t "used factor: source metadata can be corrected" ok "$(U 1)" "update emission_factors set source_org='Corrected Org' where code='TEST'"
t "factor can be deactivated by super admin" ok "$(U 1)" "update emission_factors set active=false where code='TEST'"
t "consultant cannot deactivate factors" fail "$(U 2)" "update emission_factors set active=true where code='TEST'"
t "factor codes are unique (case-insensitive)" fail "$(U 1)" "insert into emission_factors(code,category,activity_type,unit,gas_coverage) values ('test','a','b','L','CO2e')"
cnt "organisation edits are audited" "$(U 1)" "audit_logs where table_name='organisations' and action='UPDATE'" 2
# ---- Scope 2 / Scope 3 model
S2="insert into activity_records(org_id,period_id,facility_id,scope,category,fuel_type,reporting_month,quantity,unit,asset_ref) values ('$A','$PA','$F',2,'electricity','grid_electricity','2025-07-01',1000,'kWh','METER-1')"
t "scope 2 record accepted" ok "$(U 4)" "$S2"
t "duplicate scope 2 entry rejected" fail "$(U 4)" "$S2"
t "scope 2 category must be energy type" fail "$(U 4)" "insert into activity_records(org_id,period_id,scope,category,reporting_month,quantity,unit) values ('$A','$PA',2,'cat1','2025-07-01',1,'kWh')"
t "scope 1 category cannot be used for scope 3" fail "$(U 2)" "insert into activity_records(org_id,period_id,scope,category,reporting_month,quantity,unit) values ('$A','$PA',3,'stationary','2025-07-01',1,'kg')"
t "scope 3 blocked while category is not activated" fail "$(U 4)" "insert into activity_records(org_id,period_id,scope,category,fuel_type,reporting_month,quantity,unit) values ('$A','$PA',3,'cat6','air','2025-07-01',100,'pkm')"
t "data owner cannot activate categories" fail "$(U 4)" "insert into scope3_category_settings(org_id,category,status) values ('$A','cat6','active')"
t "consultant activates a category" ok "$(U 2)" "insert into scope3_category_settings(org_id,category,status) values ('$A','cat6','active')"
t "exclusion needs a reason" fail "$(U 2)" "insert into scope3_category_settings(org_id,category,status) values ('$A','cat15','excluded')"
t "consultant excludes a category with a reason" ok "$(U 2)" "insert into scope3_category_settings(org_id,category,status,reason) values ('$A','cat15','excluded','No investments held')"
t "invalid category key rejected" fail "$(U 2)" "insert into scope3_category_settings(org_id,category,status) values ('$A','cat16','active')"
cnt "other org cannot read category settings" "$(U 6)" "scope3_category_settings" 0
t "scope 3 accepted once activated" ok "$(U 4)" "insert into activity_records(id,org_id,period_id,scope,category,fuel_type,reporting_month,quantity,unit,calc_method) values ('c3c3c3c3-0000-0000-0000-000000000000','$A','$PA',3,'cat6','air_short_haul','2025-07-01',100,'pkm','activity')"
t "active category with records cannot be excluded" fail "$(U 2)" "update scope3_category_settings set status='excluded', reason='x' where org_id='$A' and category='cat6'"
t "details must be a JSON object" fail "$(U 4)" "update activity_records set details='[1]'::jsonb where id='c3c3c3c3-0000-0000-0000-000000000000'"
t "unknown calc method rejected" fail "$(U 4)" "update activity_records set calc_method='magic' where id='c3c3c3c3-0000-0000-0000-000000000000'"
t "scope 3 evidence attached" ok "$(U 4)" "insert into supporting_documents(org_id,record_id,file_name,size_bytes,sha256,storage_path) values ('$A','c3c3c3c3-0000-0000-0000-000000000000','tkt.pdf',1,'h9','p9')"
t "scope 3 submit (evidence required for all scopes)" ok "$(U 4)" "update activity_records set status='submitted' where id='c3c3c3c3-0000-0000-0000-000000000000'"
t "scope 3: start review" ok "$(U 2)" "select review_action('c3c3c3c3-0000-0000-0000-000000000000','start',null)"
t "scope 3: calculation with wrong inputs hash is refused at approval" fail "$(U 2)" "update activity_records set factor_version_id='fafafafa-0000-0000-0000-000000000000' where id='c3c3c3c3-0000-0000-0000-000000000000'; insert into calculation_results(record_id,org_id,kgco2e,trace,factor_version_id,quantity,unit,inputs_md5) values ('c3c3c3c3-0000-0000-0000-000000000000','$A',15,'{\"kgCO2e\":15}','fafafafa-0000-0000-0000-000000000000',100,'pkm','deadbeef'); update activity_records set status='approved' where id='c3c3c3c3-0000-0000-0000-000000000000'"
t "scope 3: correct hash approves" ok "$(U 2)" "update activity_records set factor_version_id='fafafafa-0000-0000-0000-000000000000' where id='c3c3c3c3-0000-0000-0000-000000000000'; insert into calculation_results(record_id,org_id,kgco2e,kgco2e_market,trace,factor_version_id,quantity,unit,inputs_md5) select id,org_id,15,null,'{\"kgCO2e\":15}','fafafafa-0000-0000-0000-000000000000',100,'pkm',record_inputs_md5(r) from activity_records r where id='c3c3c3c3-0000-0000-0000-000000000000'; update activity_records set status='approved' where id='c3c3c3c3-0000-0000-0000-000000000000'"
cnt "scope 3 approved record is in the inventory view" "$(U 3)" "approved_emissions where scope=3 and category='cat6'" 1
t "approved scope 3 record is locked" fail "$(U 2)" "update activity_records set quantity=1 where id='c3c3c3c3-0000-0000-0000-000000000000'"
t "changing an input after calculation blocks re-approval (stale calc)" fail "$(U 2)" "select reopen_record('c3c3c3c3-0000-0000-0000-000000000000','fix'); update activity_records set fuel_type='air_long_haul' where id='c3c3c3c3-0000-0000-0000-000000000000'; update activity_records set status='approved' where id='c3c3c3c3-0000-0000-0000-000000000000'"
t "period denominators cannot be negative" fail "$(U 2)" "update reporting_periods set employees=-5 where id='$PA'"
t "consultant sets period denominators" ok "$(U 2)" "update reporting_periods set employees=120, revenue=5000000, floor_area_m2=2500, production_output=800, production_unit='tonnes' where id='$PA'"
t "supplier-specific record prepared for approval without a library factor version" ok "$(U 2)" "insert into activity_records(id,org_id,period_id,scope,category,fuel_type,reporting_month,quantity,unit,calc_method,status,details) values ('c4c4c4c4-0000-0000-0000-000000000000','$A','$PA',3,'cat6','hotel','2025-08-01',3,'night','supplier','submitted','{\"supplier_factor\":{\"value\":20,\"unit\":\"night\",\"source\":\"Hotel statement\"}}'); insert into supporting_documents(org_id,record_id,file_name,size_bytes,sha256,storage_path) values ('$A','c4c4c4c4-0000-0000-0000-000000000000','h.pdf',1,'hs','ps'); select review_action('c4c4c4c4-0000-0000-0000-000000000000','start',null); insert into calculation_results(record_id,org_id,kgco2e,trace,factor_version_id,quantity,unit,inputs_md5) select id,org_id,60,'{\"kgCO2e\":60}',null,quantity,unit,record_inputs_md5(r) from activity_records r where id='c4c4c4c4-0000-0000-0000-000000000000'"
t "supplier-specific record approved by a second reviewer (segregation of duties)" ok "$(U 9)" "update activity_records set status='approved' where id='c4c4c4c4-0000-0000-0000-000000000000'"
cnt "supplier-specific approved record appears in the inventory view" "$(U 3)" "approved_emissions where record_id='c4c4c4c4-0000-0000-0000-000000000000' and factor_version_id is null" 1
t "non-supplier record cannot be approved without a factor version" fail "$(U 2)" "insert into activity_records(id,org_id,period_id,scope,category,fuel_type,reporting_month,quantity,unit,calc_method,status) values ('c5c5c5c5-0000-0000-0000-000000000000','$A','$PA',3,'cat6','rail','2025-08-01',3,'pkm','activity','submitted'); insert into supporting_documents(org_id,record_id,file_name,size_bytes,sha256,storage_path) values ('$A','c5c5c5c5-0000-0000-0000-000000000000','h.pdf',1,'hs2','ps2'); select review_action('c5c5c5c5-0000-0000-0000-000000000000','start',null); insert into calculation_results(record_id,org_id,kgco2e,trace,factor_version_id,quantity,unit,inputs_md5) select id,org_id,1,'{\"kgCO2e\":1}',null,quantity,unit,record_inputs_md5(r) from activity_records r where id='c5c5c5c5-0000-0000-0000-000000000000'; update activity_records set status='approved' where id='c5c5c5c5-0000-0000-0000-000000000000'"

# ---------------- Phase 1 security hardening (migration 0007) ----------------
echo "--- Phase 1 security tests"
X="00000000-0000-0000-0000-000000000010"   # a second data owner in org A
P -d ch -c "insert into auth.users(id) values ('$X'); insert into memberships values ('$X','$A','client_data_owner')" >/dev/null
P -d ch -c "update reporting_periods set status='open' where org_id='$A'" >/dev/null
NEW="insert into activity_records(id,org_id,period_id,facility_id,scope,category,fuel_type,reporting_month,quantity,unit) values"
EV="insert into supporting_documents(org_id,record_id,file_name,size_bytes,sha256,storage_path) values"
CALC() { echo "update activity_records set factor_version_id='fafafafa-0000-0000-0000-000000000000' where id='$1'; insert into calculation_results(record_id,org_id,kgco2e,trace,factor_version_id,quantity,unit,inputs_md5) select id,org_id,quantity*2,jsonb_build_object('kgCO2e',quantity*2),'fafafafa-0000-0000-0000-000000000000',quantity,unit,record_inputs_md5(r) from activity_records r where id='$1'"; }
# S2: segregation of duties
S1R="d1d1d1d1-0000-0000-0000-000000000000"
t "S2 consultant creates, evidences and submits a record" ok "$(U 2)" "$NEW ('$S1R','$A','$PA','$F',1,'stationary','lpg','2025-09-01',7,'kg'); $EV ('$A','$S1R','a.pdf',1,'sod1','sod1'); update activity_records set status='submitted' where id='$S1R'"
t "S2 another consultant starts review and stores the calculation" ok "$(U 9)" "select review_action('$S1R','start',null); $(CALC $S1R)"
t "S2 creator cannot approve their own record" fail "$(U 2)" "select review_action('$S1R','approve',null)"
t "S2 a different consultant can approve it" ok "$(U 9)" "select review_action('$S1R','approve',null)"
S2R="d2d2d2d2-0000-0000-0000-000000000000"
t "S2 data owner creates and submits own record" ok "$(U 4)" "$NEW ('$S2R','$A','$PA','$F',1,'stationary','lpg','2025-06-01',8,'kg'); $EV ('$A','$S2R','b.pdf',1,'sod2','sod2'); update activity_records set status='submitted' where id='$S2R'"
t "S2 consultant changes the quantity during review" ok "$(U 2)" "select review_action('$S2R','start',null); update activity_records set quantity=9 where id='$S2R'; $(CALC $S2R)"
t "S2 the consultant who changed the data cannot approve it" fail "$(U 2)" "select review_action('$S2R','approve',null)"
t "S2 a second reviewer can approve the corrected record" ok "$(U 9)" "select review_action('$S2R','approve',null)"
cnt "S2 approver, submitter and editor are all recorded" "$(U 1)" "activity_records where id='$S2R' and reviewed_by='$(U 9)' and submitted_by='$(U 4)' and inputs_changed_by='$(U 2)' and created_by='$(U 4)'" 1
S3R="d3d3d3d3-0000-0000-0000-000000000000"
t "S2 super admin cannot approve a record they created" fail "$(U 1)" "$NEW ('$S3R','$A','$PA','$F',1,'stationary','lpg','2025-10-01',3,'kg'); $EV ('$A','$S3R','c.pdf',1,'sod3','sod3'); update activity_records set status='submitted' where id='$S3R'; select review_action('$S3R','start',null); $(CALC $S3R); select review_action('$S3R','approve',null)"
t "S2 created_by cannot be forged at insert" ok "$(U 4)" "insert into activity_records(id,org_id,period_id,facility_id,scope,category,fuel_type,reporting_month,quantity,unit,created_by) values ('d4d4d4d4-0000-0000-0000-000000000000','$A','$PA','$F',1,'stationary','lpg','2025-11-01',2,'kg','$(U 2)')"
cnt "S2 created_by is set to the real author" "$(U 1)" "activity_records where id='d4d4d4d4-0000-0000-0000-000000000000' and created_by='$(U 4)'" 1
t "S2 created_by cannot be changed later" fail "$(U 2)" "update activity_records set created_by='$(U 9)' where id='d4d4d4d4-0000-0000-0000-000000000000'; do \$\$ begin if (select created_by from activity_records where id='d4d4d4d4-0000-0000-0000-000000000000') <> '$(U 4)' then return; end if; raise exception 'unchanged'; end \$\$"
# S6: ownership
t "S6 another data owner cannot edit someone else's draft" fail "$X" "update activity_records set quantity=99 where id='d4d4d4d4-0000-0000-0000-000000000000'"
t "S6 another data owner cannot submit someone else's draft" fail "$X" "update activity_records set status='submitted' where id='d4d4d4d4-0000-0000-0000-000000000000'"
t "S6 another data owner cannot delete someone else's draft" fail "$X" "delete from activity_records where id='d4d4d4d4-0000-0000-0000-000000000000'"
t "S6 data owner cannot reassign ownership" fail "$(U 4)" "update activity_records set data_owner='$X' where id='d4d4d4d4-0000-0000-0000-000000000000'"
t "S6 client admin can correct any draft in their client" ok "$(U 3)" "update activity_records set quantity=3 where id='d4d4d4d4-0000-0000-0000-000000000000'"
t "S6 owner can still edit own draft" ok "$(U 4)" "update activity_records set quantity=4 where id='d4d4d4d4-0000-0000-0000-000000000000'"
# S1b: calculation must match its trace
t "S1b calculation whose value differs from its trace is refused" fail "$(U 2)" "insert into calculation_results(record_id,org_id,kgco2e,trace,factor_version_id,quantity,unit,inputs_md5) select id,org_id,1,'{\"kgCO2e\":999}','fafafafa-0000-0000-0000-000000000000',quantity,unit,record_inputs_md5(r) from activity_records r where id='d4d4d4d4-0000-0000-0000-000000000000'"
t "S1b calculation without a trace is refused" fail "$(U 2)" "insert into calculation_results(record_id,org_id,kgco2e,trace,factor_version_id,quantity,unit,inputs_md5) select id,org_id,1,'{}','fafafafa-0000-0000-0000-000000000000',quantity,unit,record_inputs_md5(r) from activity_records r where id='d4d4d4d4-0000-0000-0000-000000000000'"
# S4: closed periods
S4R="d5d5d5d5-0000-0000-0000-000000000000"
t "S4 a period with records awaiting review cannot be closed" fail "$(U 2)" "$NEW ('$S4R','$A','$PA','$F',1,'stationary','lpg','2025-12-01',1,'kg'); $EV ('$A','$S4R','d.pdf',1,'s4','s4'); update activity_records set status='submitted' where id='$S4R'; update reporting_periods set status='closed' where id='$PA'"
P -d ch -c "alter table activity_records disable trigger user; update activity_records set status='rejected' where org_id='$A' and status in ('submitted','under_review','clarification_required'); alter table activity_records enable trigger user" >/dev/null
t "S4 period closes once nothing is awaiting review" ok "$(U 2)" "update reporting_periods set status='closed' where id='$PA'"
t "S4 consultant cannot edit a record in a closed period" fail "$(U 2)" "update activity_records set quantity=5 where id='d4d4d4d4-0000-0000-0000-000000000000'"
t "S4 data owner cannot delete a draft in a closed period" fail "$(U 4)" "delete from activity_records where id='d4d4d4d4-0000-0000-0000-000000000000'"
t "S4 approved records in a closed period cannot be reopened" fail "$(U 9)" "select reopen_record('$S2R','late correction')"
t "S4 consultant can reopen the period (audited)" ok "$(U 2)" "update reporting_periods set status='open' where id='$PA'"
cnt "S4 period reopening is in the audit log" "$(U 2)" "audit_logs where table_name='reporting_periods' and row_id='$PA' and old_data->>'status'='closed' and new_data->>'status'='open'" 1
# S5: factor freeze
t "S5 used factor cannot switch between illustrative and verified" fail "$(U 1)" "update emission_factors set is_illustrative=not is_illustrative where code='TEST'"
t "S5 used factor cannot change geography" fail "$(U 1)" "update emission_factors set geography='MY' where code='TEST'"
t "S5 used factor can still be deactivated" ok "$(U 1)" "update emission_factors set active=false where code='TEST'"
# S1: direct Data API (PostgREST logs in as 'authenticator') is locked out, even for valid users
dapi() { local out; out=$(printf "set session authorization authenticator; set role authenticated; select set_config('request.jwt.claim.sub','%s',false) \\\\g /dev/null\n%s" "$3" "$4" | P -d ch 2>&1); local rc=$?; local got=fail; [ $rc -eq 0 ] && got=ok; [ "$got" = "$2" ] && echo "PASS  $1" || echo "FAIL  $1  (expected $2, got $got) ${out: -120}"; }
dapi "S1 Data API: consultant cannot insert a calculation" fail "$(U 2)" "insert into calculation_results(record_id,org_id,kgco2e,trace,factor_version_id,quantity,unit,inputs_md5) values ('d4d4d4d4-0000-0000-0000-000000000000','$A',0,'{\"kgCO2e\":0}','fafafafa-0000-0000-0000-000000000000',6,'kg','x')"
dapi "S1 Data API: consultant cannot assign a factor version" fail "$(U 2)" "do \$\$ declare n int; begin update activity_records set factor_version_id='fafafafa-0000-0000-0000-000000000000' where id='d4d4d4d4-0000-0000-0000-000000000000'; get diagnostics n = row_count; if n = 0 then raise exception 'zero rows'; end if; end \$\$"
dapi "S1 Data API: review_action (approve) is refused" fail "$(U 9)" "select review_action('d4d4d4d4-0000-0000-0000-000000000000','start',null)"
dapi "S1 Data API: reopen_record is refused" fail "$(U 9)" "select reopen_record('$S2R','x')"
dapi "S1 Data API: data owner cannot insert records" fail "$(U 4)" "$NEW ('d6d6d6d6-0000-0000-0000-000000000000','$A','$PA','$F',1,'stationary','lpg','2025-09-01',1,'kg')"
dapi "S1 Data API: reads return nothing" ok "$(U 1)" "do \$\$ begin if (select count(*) from activity_records) + (select count(*) from calculation_results) + (select count(*) from memberships) + (select count(*) from profiles) <> 0 then raise exception 'rows visible'; end if; end \$\$"
dapi "S1 Data API: evidence rows cannot be added" fail "$(U 4)" "$EV ('$A','d4d4d4d4-0000-0000-0000-000000000000','e.pdf',1,'dapi','dapi')"
t "S1 same user through the CarbonHub API path still works" ok "$(U 4)" "update activity_records set quantity=6 where id='d4d4d4d4-0000-0000-0000-000000000000'"
# every table in public carries the lockout (guards future migrations)
out=$(P -d ch -At -c "select string_agg(c.relname, ',') from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and (not exists (select 1 from pg_trigger g where g.tgrelid=c.oid and g.tgname='trg_api_only') or not exists (select 1 from pg_policy p where p.polrelid=c.oid and p.polname='api_only'))")
[ -z "$out" ] && echo "PASS  every public table has the Data API lockout" || echo "FAIL  tables without the Data API lockout: $out"
# Step 1 (migration 0008): gas breakdown, GWP set and source link on factors
FV="insert into emission_factor_versions(factor_id,version,value,effective_year,co2,ch4,n2o,gwp_version) values ('f0f0f0f0-0000-0000-0000-000000000000'"
t "Step1 super admin can add a version with a gas split matching its CO2e value (AR6)" ok "$(U 1)" "$FV,50,301.9,2026,1,1,1,'AR6')"
t "Step1 super admin can add a version with a gas split matching its CO2e value (AR5)" ok "$(U 1)" "$FV,51,294,2026,1,1,1,'AR5')"
t "Step1 gas split that does not match the CO2e value is refused" fail "$(U 1)" "$FV,52,5,2026,1,1,1,'AR6')"
t "Step1 gas split without a GWP set is refused" fail "$(U 1)" "$FV,53,1,2026,1,null,null,null)"
t "Step1 unknown GWP set is refused" fail "$(U 1)" "$FV,54,1,2026,1,0,0,'AR4')"
t "Step1 negative gas value is refused" fail "$(U 1)" "$FV,55,0,2026,-1,0,0.00366300366,'AR6')"
t "Step1 versions with a gas split stay immutable" fail "$(U 1)" "update emission_factor_versions set co2=2 where factor_id='f0f0f0f0-0000-0000-0000-000000000000' and version=50"
t "Step1 consultant cannot add factor versions" fail "$(U 2)" "$FV,56,301.9,2026,1,1,1,'AR6')"
t "Step1 source link must be a web address" fail "$(U 1)" "update emission_factors set source_url='javascript:alert(1)' where code='TEST'"
t "Step1 source link can be set on a used factor" ok "$(U 1)" "update emission_factors set source_url='https://example.org/factors' where code='TEST'"
t "Step1 consultant cannot change a source link" fail "$(U 2)" "update emission_factors set source_url='https://evil.example' where code='TEST'"
# ---------------- Step 2: ESG data (migration 0009) ----------------
echo "--- Step 2 ESG tests"
MW="(select id from esg_metrics where code='WA-WITHDRAW-THIRD')"; MP="(select id from esg_metrics where code='DV-WOMEN-BOARD')"; MH="(select id from esg_metrics where code='PE-HEADCOUNT')"
E1="e1e1e1e1-0000-0000-0000-000000000000"; E2="e2e2e2e2-0000-0000-0000-000000000000"
cnt "Step2 the indicator catalogue is readable by signed-in users" "$(U 4)" "esg_metrics where active" 30
t "Step2 consultant cannot change the indicator catalogue" fail "$(U 2)" "update esg_metrics set unit='L' where code='WA-WITHDRAW-THIRD'"
t "Step2 data owner cannot switch indicators on" fail "$(U 4)" "insert into org_esg_metrics(org_id,metric_id) values ('$A',$MW)"
t "Step2 client admin cannot switch indicators on for another client" fail "$(U 3)" "insert into org_esg_metrics(org_id,metric_id) values ('$B',$MW)"
t "Step2 ESG entry for an indicator that is not switched on is refused" fail "$(U 4)" "$NEW ('$E1','$A','$PA','$F',0,'water','WA-WITHDRAW-THIRD','2025-10-01',120,'m3')"
t "Step2 client admin switches indicators on" ok "$(U 3)" "insert into org_esg_metrics(org_id,metric_id) values ('$A',$MW),('$A',$MP),('$A',$MH)"
t "Step2 ESG entry in the wrong unit is refused" fail "$(U 4)" "$NEW ('$E1','$A','$PA','$F',0,'water','WA-WITHDRAW-THIRD','2025-10-01',120,'L')"
t "Step2 ESG entry under the wrong area is refused" fail "$(U 4)" "$NEW ('$E1','$A','$PA','$F',0,'waste','WA-WITHDRAW-THIRD','2025-10-01',120,'m3')"
t "Step2 percentage above 100 is refused" fail "$(U 4)" "$NEW ('$E2','$A','$PA',null,0,'diversity','DV-WOMEN-BOARD','2025-01-01',120,'%')"
t "Step2 annual indicator must use the first month of the period" fail "$(U 4)" "$NEW ('$E2','$A','$PA',null,0,'people','PE-HEADCOUNT','2025-06-01',200,'people')"
t "Step2 annual indicator on the first month is accepted (zero is a valid value)" ok "$(U 4)" "$NEW ('$E2','$A','$PA',null,0,'diversity','DV-WOMEN-BOARD','2025-01-01',0,'%')"
t "Step2 ESG entry cannot carry an emission factor" fail "$(U 2)" "insert into activity_records(org_id,period_id,scope,category,fuel_type,reporting_month,quantity,unit,factor_version_id) values ('$A','$PA',0,'people','PE-HEADCOUNT','2025-01-01',5,'people','fafafafa-0000-0000-0000-000000000000')"
t "Step2 data owner records monthly water use" ok "$(U 4)" "$NEW ('$E1','$A','$PA','$F',0,'water','WA-WITHDRAW-THIRD','2025-10-01',120,'m3')"
t "Step2 the same indicator, facility and month cannot be entered twice" fail "$(U 4)" "$NEW (gen_random_uuid(),'$A','$PA','$F',0,'water','WA-WITHDRAW-THIRD','2025-10-01',99,'m3')"
cnt "Step2 another client cannot see the ESG entry" "$(U 6)" "activity_records where id='$E1'" 0
t "Step2 ESG entry cannot be submitted without evidence" fail "$(U 4)" "update activity_records set status='submitted' where id='$E1'"
t "Step2 data owner adds evidence and submits" ok "$(U 4)" "$EV ('$A','$E1','w.pdf',1,'esg1','esg1'); update activity_records set status='submitted' where id='$E1'"
t "Step2 data owner cannot approve" fail "$(U 4)" "update activity_records set status='approved' where id='$E1'"
t "Step2 consultant starts review" ok "$(U 2)" "select review_action('$E1','start',null)"
t "Step2 the reviewer who changed the value cannot approve (segregation of duties)" fail "$(U 2)" "update activity_records set quantity=121 where id='$E1'; select review_action('$E1','approve',null)"
t "Step2 a second consultant approves without any emissions calculation" ok "$(U 9)" "select review_action('$E1','approve',null)"
t "Step2 approved ESG entry is locked" fail "$(U 2)" "update activity_records set quantity=1 where id='$E1'"
cnt "Step2 ESG entries never enter the emissions inventory" "$(U 2)" "approved_emissions where record_id='$E1'" 0
t "Step2 a carbon record cannot be turned into an ESG entry" fail "$(U 4)" "update activity_records set scope=0, category='water', fuel_type='WA-WITHDRAW-THIRD', unit='m3' where id='a0000002-0000-0000-0000-000000000000'"
t "Step2 an indicator with data cannot change its unit" fail "$(U 1)" "update esg_metrics set unit='L' where code='WA-WITHDRAW-THIRD'"
t "Step2 consultant closes the period" ok "$(U 2)" "update reporting_periods set status='closed' where id='$PA'"
t "Step2 closed period blocks ESG entries too" fail "$(U 4)" "$NEW (gen_random_uuid(),'$A','$PA','$F',0,'water','WA-WITHDRAW-THIRD','2025-11-01',5,'m3')"
t "Step2 consultant reopens the period" ok "$(U 2)" "update reporting_periods set status='open' where id='$PA'"
cnt "Step2 indicator choices are in the audit log" "$(U 2)" "audit_logs where table_name='org_esg_metrics' and org_id='$A'" 3
# ---------------- Client-specific factor sets (migration 0010) ----------------
t "Client factors: super admin adds a factor only for org B" ok "$(U 1)" "insert into emission_factors(id,code,category,activity_type,unit,gas_coverage,org_id) values ('f0f0f0f0-0000-0000-0000-0000000000bb','B-ONLY','scope2_electricity','electricity','kWh','CO2e','$B'); insert into emission_factor_versions(factor_id,version,value,effective_year) values ('f0f0f0f0-0000-0000-0000-0000000000bb',1,0.5,2025)"
cnt "Client factors: org B user sees its own factor" "$(U 6)" "emission_factors where code='B-ONLY'" 1
cnt "Client factors: org A consultant cannot see org B's factor" "$(U 2)" "emission_factors where code='B-ONLY'" 0
cnt "Client factors: org A cannot see org B's factor versions" "$(U 4)" "emission_factor_versions where factor_id='f0f0f0f0-0000-0000-0000-0000000000bb'" 0
cnt "Client factors: shared factors stay visible to everyone" "$(U 6)" "emission_factors where code='TEST'" 1
t "Client factors: consultant cannot create client factors" fail "$(U 2)" "insert into emission_factors(code,category,activity_type,unit,gas_coverage,org_id) values ('A-X','scope2_electricity','electricity','kWh','CO2e','$A')"
t "Client factors: a used factor cannot move to a client" fail "$(U 1)" "update emission_factors set org_id='$A' where code='TEST'"
# ---------------- Step 3: reporting frameworks (migration 0011) ----------------
P -d ch -c "update reporting_periods set status='open' where id='$PA'" >/dev/null
GRI1=$(P -d ch -Atc "select id from framework_disclosures where framework='GRI' and code='305-5'")
cnt "Step3 every signed-in user can read the disclosure catalogue" "$(U 6)" "framework_disclosures" "$(P -d ch -Atc 'select count(*) from framework_disclosures')"
t "Step3 consultant cannot change the disclosure catalogue" fail "$(U 2)" "update framework_disclosures set title='x' where id='$GRI1'"
t "Step3 consultant chooses GRI for org A" ok "$(U 2)" "insert into org_frameworks(org_id,framework) values ('$A','GRI')"
t "Step3 data owner cannot choose frameworks" fail "$(U 4)" "insert into org_frameworks(org_id,framework) values ('$A','BURSA')"
t "Step3 org B cannot choose frameworks for org A" fail "$(U 6)" "insert into org_frameworks(org_id,framework) values ('$A','SEDG')"
t "Step3 unknown framework is refused" fail "$(U 2)" "insert into org_frameworks(org_id,framework) values ('$A','XYZ')"
t "Step3 client admin writes an answer" ok "$(U 3)" "insert into disclosure_responses(org_id,period_id,disclosure_id,response) values ('$A','$PA','$GRI1','Draft answer')"
t "Step3 data owner cannot write answers" fail "$(U 4)" "update disclosure_responses set response='x' where org_id='$A'"
t "Step3 answer cannot point at another client's period" fail "$(U 2)" "insert into disclosure_responses(org_id,period_id,disclosure_id,response) values ('$A','b1b1b1b1-0000-0000-0000-000000000000','$GRI1','x')"
t "Step3 empty answer cannot be marked ready" fail "$(U 2)" "update disclosure_responses set status='ready', response=' ' where org_id='$A'"
cnt "Step3 org B cannot read org A's answers" "$(U 6)" "disclosure_responses" 0
cnt "Step3 management can read their own answers" "$(U 5)" "disclosure_responses where org_id='$A'" 1
t "Step3 answers cannot be deleted" fail "$(U 2)" "delete from disclosure_responses where org_id='$A'"
t "Step3 consultant closes the period" ok "$(U 2)" "update reporting_periods set status='closed' where id='$PA'"
t "Step3 closed period locks written answers" fail "$(U 2)" "update disclosure_responses set response='changed' where org_id='$A'"
P -d ch -c "update reporting_periods set status='open' where id='$PA'" >/dev/null
cnt "Step3 answers are in the audit log" "$(U 2)" "audit_logs where table_name='disclosure_responses' and org_id='$A'" 1
dapi "Step3 Data API cannot read answers directly" fail "$(U 2)" "do \$\$ begin if (select count(*) from disclosure_responses) = 0 then raise exception 'blocked'; end if; end \$\$;"
dapi "Step3 Data API cannot choose frameworks directly" fail "$(U 2)" "insert into org_frameworks(org_id,framework) values ('$A','SEDG')"
# ---------------- Step 4: targets and initiatives (migration 0012) ----------------
FAC2B=fbfbfbfb-0000-0000-0000-000000000001; P -d ch -c "insert into facilities(id,org_id,name) values ('$FAC2B','$B','B plant')" >/dev/null
TG=7a7a7a7a-0000-0000-0000-000000000001; TD=7a7a7a7a-0000-0000-0000-000000000002; IN=7b7b7b7b-0000-0000-0000-000000000001
t "Step4 consultant sets an active target" ok "$(U 2)" "insert into targets(id,org_id,name,scopes,base_period_id,target_year,reduction_pct) values ('$TG','$A','Cut Scope 1+2','1+2','$PA',2030,40)"
t "Step4 client admin sets a draft target" ok "$(U 3)" "insert into targets(id,org_id,name,scopes,base_period_id,target_year,reduction_pct,status) values ('$TD','$A','Draft','1','$PA',2028,10,'draft')"
t "Step4 data owner cannot set targets" fail "$(U 4)" "insert into targets(org_id,name,scopes,base_period_id,target_year,reduction_pct) values ('$A','x','1','$PA',2030,10)"
t "Step4 org B cannot set targets for org A" fail "$(U 6)" "insert into targets(org_id,name,scopes,base_period_id,target_year,reduction_pct) values ('$A','x','1','$PA',2030,10)"
t "Step4 base period must belong to the same client" fail "$(U 2)" "insert into targets(org_id,name,scopes,base_period_id,target_year,reduction_pct) values ('$A','x','1','b1b1b1b1-0000-0000-0000-000000000000',2030,10)"
t "Step4 target year must be after the base year" fail "$(U 2)" "insert into targets(org_id,name,scopes,base_period_id,target_year,reduction_pct) values ('$A','x','1','$PA',2025,10)"
t "Step4 reduction must be between 0 and 100 percent" fail "$(U 2)" "insert into targets(org_id,name,scopes,base_period_id,target_year,reduction_pct) values ('$A','x','1','$PA',2030,120)"
t "Step4 an active target's promise cannot be changed" fail "$(U 2)" "update targets set reduction_pct=20 where id='$TG'"
t "Step4 a draft target can still be changed" ok "$(U 2)" "update targets set reduction_pct=15 where id='$TD'"
t "Step4 an active target can be renamed" ok "$(U 2)" "update targets set name='Cut Scope 1 and 2 by 2030' where id='$TG'"
t "Step4 targets cannot be deleted" fail "$(U 2)" "delete from targets where id='$TD'"
t "Step4 retire a target" ok "$(U 2)" "update targets set status='retired' where id='$TD'"
t "Step4 a retired target cannot come back" fail "$(U 2)" "update targets set status='active' where id='$TD'"
cnt "Step4 org B cannot see org A targets" "$(U 6)" "targets" 0
cnt "Step4 management sees its own targets" "$(U 5)" "targets where org_id='$A'" 2
t "Step4 consultant adds an initiative" ok "$(U 2)" "insert into initiatives(id,org_id,target_id,facility_id,name,category,scope,status,expected_reduction_t) values ('$IN','$A','$TG','$F','LED retrofit','energy_efficiency',2,'in_progress',12)"
t "Step4 initiative cannot use another client's facility" fail "$(U 2)" "insert into initiatives(org_id,name,category,facility_id) values ('$A','x','other','$FAC2B')"
t "Step4 actual reduction needs a completed initiative" fail "$(U 2)" "update initiatives set actual_reduction_t=10, actual_basis='meter' where id='$IN'"
t "Step4 completed initiative needs an end date" fail "$(U 2)" "update initiatives set status='completed' where id='$IN'"
t "Step4 actual reduction needs an explanation" fail "$(U 2)" "update initiatives set status='completed', end_date='2025-06-30', actual_reduction_t=10 where id='$IN'"
t "Step4 record a measured reduction" ok "$(U 2)" "update initiatives set status='completed', end_date='2025-06-30', actual_reduction_t=10, actual_basis='TNB bills before and after' where id='$IN'"
t "Step4 data owner cannot change initiatives" fail "$(U 4)" "update initiatives set name='x' where id='$IN'"
t "Step4 initiatives cannot be deleted" fail "$(U 2)" "delete from initiatives where id='$IN'"
cnt "Step4 org B cannot see org A initiatives" "$(U 6)" "initiatives" 0
cnt "Step4 targets and initiatives are in the audit log" "$(U 2)" "audit_logs where table_name in ('targets','initiatives') and org_id='$A'" 7
dapi "Step4 Data API cannot add targets directly" fail "$(U 2)" "insert into targets(org_id,name,scopes,base_period_id,target_year,reduction_pct) values ('$A','x','1','$PA',2030,10)"
