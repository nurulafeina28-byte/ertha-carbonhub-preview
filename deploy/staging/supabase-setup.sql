-- Ertha Sphere: one-time database setup for a NEW, EMPTY Supabase project (staging first).
-- Paste all of this into Supabase > SQL Editor > New query, then click Run. It runs as one transaction: if anything fails, nothing is changed.
-- Contains: migrations 0001-0012 (tables, security rules, audit trail) and the published factor library (Energy Commission grid factors 2022-24, IPCC AR6 refrigerant GWPs).
-- Contains NO sign-in accounts, NO demo data and NO secrets.
begin;

-- ===== supabase/migrations/0001_core_schema.sql
-- Ertha CarbonHub core schema (Phase 1, part 1). NOT yet run against a live Supabase project.
create type app_role as enum ('super_admin','consultant','client_admin','client_data_owner','client_management');
create type record_status as enum ('not_started','draft','submitted','under_review','clarification_required','approved','rejected');

create table organisations (id uuid primary key default gen_random_uuid(), name text not null, registration_no text, industry text, country text,
  base_year int, boundary_approach text, reporting_currency text default 'MYR', is_demo boolean default false, active boolean default true, created_at timestamptz default now());
create table memberships (user_id uuid references auth.users on delete cascade, org_id uuid references organisations on delete cascade,
  role app_role not null, primary key (user_id, org_id));          -- client roles + consultant assignments
create table platform_roles (user_id uuid primary key references auth.users on delete cascade, role app_role not null check (role = 'super_admin'));
create table facilities (id uuid primary key default gen_random_uuid(), org_id uuid not null references organisations on delete cascade, name text not null, country text, grid_region text);
create table departments (id uuid primary key default gen_random_uuid(), org_id uuid not null references organisations on delete cascade, name text not null);
create table reporting_periods (id uuid primary key default gen_random_uuid(), org_id uuid not null references organisations on delete cascade, label text not null, start_date date not null, end_date date not null, check (end_date > start_date));

create table emission_factors (id uuid primary key default gen_random_uuid(), code text not null, category text not null, activity_type text not null, geography text,
  unit text not null, gas_coverage text not null check (gas_coverage in ('CO2','CH4','N2O','CO2e')), source_org text, source_publication text,
  is_illustrative boolean not null default true, created_at timestamptz default now());
create table emission_factor_versions (id uuid primary key default gen_random_uuid(), factor_id uuid not null references emission_factors, version int not null,
  value numeric not null, publication_year int, effective_year int, methodology text, created_at timestamptz default now(), unique (factor_id, version)); -- immutable: new value = new version

create table activity_records (id uuid primary key default gen_random_uuid(), org_id uuid not null references organisations on delete cascade, period_id uuid not null references reporting_periods,
  facility_id uuid references facilities, department_id uuid references departments, scope smallint not null check (scope in (1,2,3)), category text not null,
  reporting_month date not null, description text, quantity numeric not null check (quantity >= 0), unit text not null,
  factor_version_id uuid references emission_factor_versions, status record_status not null default 'draft', data_owner uuid references auth.users,
  created_at timestamptz default now(), updated_at timestamptz default now());
create index on activity_records (org_id, period_id, status);
create table calculation_results (id uuid primary key default gen_random_uuid(), record_id uuid not null references activity_records, org_id uuid not null references organisations,
  kgco2e numeric not null, trace jsonb not null, created_at timestamptz default now());   -- trace = engine CalcResult (factor version, GWP, formula)
create table audit_logs (id bigserial primary key, org_id uuid, actor uuid, table_name text, row_id uuid, action text, old_data jsonb, new_data jsonb, at timestamptz default now());

-- helpers (SECURITY DEFINER so policies don't recurse)
create function is_super() returns boolean language sql stable security definer as $$ select exists(select 1 from platform_roles where user_id = auth.uid()) $$;
create function has_org(o uuid) returns boolean language sql stable security definer as $$ select is_super() or exists(select 1 from memberships where user_id = auth.uid() and org_id = o) $$;
create function can_edit(o uuid) returns boolean language sql stable security definer as $$ select is_super() or exists(select 1 from memberships where user_id = auth.uid() and org_id = o and role in ('consultant','client_admin','client_data_owner')) $$;
create function can_review(o uuid) returns boolean language sql stable security definer as $$ select is_super() or exists(select 1 from memberships where user_id = auth.uid() and org_id = o and role = 'consultant') $$;

-- RLS
do $$ declare t text; begin foreach t in array array['organisations','memberships','facilities','departments','reporting_periods','activity_records','calculation_results','audit_logs','emission_factors','emission_factor_versions','platform_roles'] loop
  execute format('alter table %I enable row level security', t); end loop; end $$;
create policy org_read on organisations for select using (has_org(id));
create policy org_write on organisations for all using (is_super()) with check (is_super());
create policy mem_read on memberships for select using (user_id = auth.uid() or has_org(org_id));
create policy mem_write on memberships for all using (is_super()) with check (is_super());
create policy fac_all on facilities for all using (has_org(org_id)) with check (can_review(org_id));
create policy dep_all on departments for all using (has_org(org_id)) with check (can_review(org_id));
create policy per_all on reporting_periods for all using (has_org(org_id)) with check (can_review(org_id));
create policy rec_read on activity_records for select using (has_org(org_id));
create policy rec_ins on activity_records for insert with check (can_edit(org_id) and status in ('draft','submitted'));
create policy rec_upd on activity_records for update using (can_edit(org_id) and status in ('draft','clarification_required','rejected','submitted','under_review')) with check (can_edit(org_id));
create policy calc_read on calculation_results for select using (has_org(org_id));
create policy audit_read on audit_logs for select using (org_id is not null and has_org(org_id));
create policy ef_read on emission_factors for select using (auth.uid() is not null);
create policy ef_write on emission_factors for all using (is_super()) with check (is_super());
create policy efv_read on emission_factor_versions for select using (auth.uid() is not null);
create policy efv_ins on emission_factor_versions for insert with check (is_super());   -- no update/delete policy: versions are immutable
create policy pr_read on platform_roles for select using (user_id = auth.uid() or is_super());

-- Only consultants/super admin may set approve/reject/review states; approved rows are frozen.
create function guard_record() returns trigger language plpgsql security definer as $$
begin
  if old.status = 'approved' then raise exception 'Approved records are locked; use the reopen workflow'; end if;
  if new.status in ('approved','rejected','under_review','clarification_required') and not can_review(new.org_id) then raise exception 'Only a consultant may set status %', new.status; end if;
  new.updated_at := now(); return new;
end $$;
create trigger trg_guard before update on activity_records for each row execute function guard_record();
create function log_change() returns trigger language plpgsql security definer as $$
begin insert into audit_logs(org_id, actor, table_name, row_id, action, old_data, new_data)
  values (coalesce(new.org_id, old.org_id), auth.uid(), tg_table_name, coalesce(new.id, old.id), tg_op, case when tg_op <> 'INSERT' then to_jsonb(old) end, case when tg_op <> 'DELETE' then to_jsonb(new) end); return coalesce(new, old); end $$;
create trigger trg_audit after insert or update or delete on activity_records for each row execute function log_change();

-- ===== supabase/migrations/0002_integrity_fixes.sql
-- QA fixes. Assumes 0001 not yet deployed with data (adds NOT NULL columns).
-- 1. Tenant integrity: a record can only reference a period/facility/department of its own org.
alter table reporting_periods add unique (id, org_id); alter table facilities add unique (id, org_id); alter table departments add unique (id, org_id);
alter table activity_records add unique (id, org_id);
alter table activity_records drop constraint activity_records_period_id_fkey, drop constraint activity_records_facility_id_fkey, drop constraint activity_records_department_id_fkey;
alter table activity_records add foreign key (period_id, org_id) references reporting_periods (id, org_id),
  add foreign key (facility_id, org_id) references facilities (id, org_id), add foreign key (department_id, org_id) references departments (id, org_id);
-- 2. Calculations snapshot what they were computed from, so approval can prove they match the record.
alter table calculation_results drop constraint calculation_results_record_id_fkey;
alter table calculation_results add column factor_version_id uuid not null references emission_factor_versions, add column quantity numeric not null, add column unit text not null;
alter table calculation_results add foreign key (record_id, org_id) references activity_records (id, org_id);
create policy calc_ins on calculation_results for insert with check (can_review(org_id));
-- 3. Immutable tables: raise instead of RLS's silent zero-row result (also blocks service-role edits).
create function forbid_change() returns trigger language plpgsql as $$ begin raise exception '% is append-only', tg_table_name; end $$;
create trigger trg_immut before update or delete on emission_factor_versions for each row execute function forbid_change();
create trigger trg_immut before update or delete on calculation_results for each row execute function forbid_change();
create trigger trg_immut before update or delete on audit_logs for each row execute function forbid_change();
-- 4. Workflow guard: transitions, roles, locked fields, approval prerequisites, controlled reopen.
create or replace function guard_record() returns trigger language plpgsql security definer as $$
declare rev boolean := can_review(old.org_id); c calculation_results;
begin
  if new.org_id <> old.org_id or new.period_id <> old.period_id then raise exception 'org/period cannot change'; end if;
  if old.status = 'approved' and not (new.status = 'under_review' and current_setting('app.reopen', true) = 'on') then raise exception 'Approved records are locked; use reopen_record()'; end if;
  if not rev then
    if old.status not in ('draft','clarification_required','rejected') then raise exception 'Record is not editable in status %', old.status; end if;
    if new.status not in ('draft','submitted') then raise exception 'Only a consultant may set status %', new.status; end if;
    if new.factor_version_id is distinct from old.factor_version_id then raise exception 'Only a consultant may assign emission factors'; end if;
  elsif new.status <> old.status and not ((old.status, new.status) in (('submitted','under_review'),('under_review','approved'),('under_review','rejected'),('under_review','clarification_required'),('approved','under_review'),('draft','submitted'),('clarification_required','submitted'),('rejected','draft'),('clarification_required','draft'))) then
    raise exception 'Invalid transition % -> %', old.status, new.status; end if;
  if new.status = 'approved' and old.status <> 'approved' then
    select * into c from calculation_results where record_id = new.id order by created_at desc, id desc limit 1;
    if new.factor_version_id is null or c.id is null or c.factor_version_id <> new.factor_version_id or c.quantity <> new.quantity or c.unit <> new.unit then
      raise exception 'Approval requires a calculation matching the record''s current quantity, unit and factor version'; end if;
  end if;
  new.updated_at := now(); return new;
end $$;
create function guard_delete() returns trigger language plpgsql security definer as $$ begin if old.status <> 'draft' then raise exception 'Only draft records can be deleted'; end if; return old; end $$;
create trigger trg_guard_del before delete on activity_records for each row execute function guard_delete();
create policy rec_del on activity_records for delete using (can_edit(org_id));
create function reopen_record(rid uuid, reason text) returns void language plpgsql security definer as $$
declare o uuid; begin select org_id into o from activity_records where id = rid; if o is null or not can_review(o) then raise exception 'Not permitted'; end if;
  if coalesce(trim(reason),'') = '' then raise exception 'Reason required'; end if;
  perform set_config('app.reopen','on',true); update activity_records set status='under_review' where id = rid and status='approved'; perform set_config('app.reopen','off',true);
  insert into audit_logs(org_id, actor, table_name, row_id, action, new_data) values (o, auth.uid(), 'activity_records', rid, 'REOPEN', jsonb_build_object('reason', reason)); end $$;
-- 5. Audit coverage beyond activity_records.
create or replace function log_change() returns trigger language plpgsql security definer as $$
declare j jsonb := to_jsonb(coalesce(new, old)); o uuid := coalesce((j->>'org_id')::uuid, case when tg_table_name='organisations' then (j->>'id')::uuid end);
begin insert into audit_logs(org_id, actor, table_name, row_id, action, old_data, new_data) values (o, auth.uid(), tg_table_name, (j->>'id')::uuid, tg_op,
  case when tg_op <> 'INSERT' then to_jsonb(old) end, case when tg_op <> 'DELETE' then to_jsonb(new) end); return coalesce(new, old); end $$;
do $$ declare t text; begin foreach t in array array['emission_factors','emission_factor_versions','calculation_results','memberships','organisations','facilities','departments','reporting_periods'] loop
  execute format('create trigger trg_audit after insert or update or delete on %I for each row execute function log_change()', t); end loop; end $$;
drop policy audit_read on audit_logs;
create policy audit_read on audit_logs for select using ((org_id is null and is_super()) or (org_id is not null and can_review(org_id)));
-- 6. Dashboard source of truth: approved records with a calculation matching their factor version. Tenancy via security_invoker.
create view approved_emissions with (security_invoker = true) as
select r.org_id, r.period_id, r.facility_id, r.department_id, r.scope, r.category, r.reporting_month, c.kgco2e, c.factor_version_id, r.id as record_id
from activity_records r join lateral (select * from calculation_results x where x.record_id = r.id order by x.created_at desc, x.id desc limit 1) c on true
where r.status = 'approved' and c.factor_version_id = r.factor_version_id;

-- ===== supabase/migrations/0003_scope1_workflow.sql
-- Scope 1 workflow: record detail columns, evidence, review comments, review RPC, stamps, duplicate/period guards.
alter table activity_records add column fuel_type text, add column asset_ref text, add column remarks text,
  add column distance_km numeric check (distance_km is null or distance_km >= 0),
  add column submitted_at timestamptz, add column submitted_by uuid, add column reviewed_at timestamptz, add column reviewed_by uuid;
alter table activity_records add constraint scope1_category check (scope <> 1 or category in ('stationary','mobile','fugitive'));
create unique index uq_scope1_entry on activity_records (org_id, facility_id, category, fuel_type, coalesce(asset_ref,''), reporting_month) where scope = 1 and status <> 'rejected';

create table supporting_documents (id uuid primary key default gen_random_uuid(), org_id uuid not null, record_id uuid not null, file_name text not null,
  content_type text, size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760), sha256 text not null, storage_path text not null,
  uploaded_by uuid default auth.uid(), created_at timestamptz default now(), foreign key (record_id, org_id) references activity_records (id, org_id));
create table review_comments (id uuid primary key default gen_random_uuid(), org_id uuid not null, record_id uuid not null, author uuid not null default auth.uid(),
  kind text not null check (kind in ('rejection','clarification','response','note')), body text not null check (length(trim(body)) > 0), created_at timestamptz default now(),
  foreign key (record_id, org_id) references activity_records (id, org_id));
alter table supporting_documents enable row level security; alter table review_comments enable row level security;
create policy doc_read on supporting_documents for select using (has_org(org_id));
create policy doc_ins on supporting_documents for insert with check (can_edit(org_id) and uploaded_by = auth.uid()
  and exists (select 1 from activity_records r where r.id = record_id and r.org_id = supporting_documents.org_id and (r.status in ('draft','clarification_required','rejected') or can_review(r.org_id))));
create policy cmt_read on review_comments for select using (has_org(org_id));
create policy cmt_ins on review_comments for insert with check (can_edit(org_id) and author = auth.uid());
create trigger trg_immut before update or delete on supporting_documents for each row execute function forbid_change();
create trigger trg_immut before update or delete on review_comments for each row execute function forbid_change();
create trigger trg_audit after insert or update or delete on supporting_documents for each row execute function log_change();
create trigger trg_audit after insert or update or delete on review_comments for each row execute function log_change();

create function guard_insert() returns trigger language plpgsql as $$
declare p reporting_periods;
begin
  select * into p from reporting_periods where id = new.period_id;
  if new.reporting_month < p.start_date or new.reporting_month > p.end_date then raise exception 'Reporting month is outside the reporting period'; end if;
  new.data_owner := coalesce(new.data_owner, auth.uid());
  if not can_review(new.org_id) then
    if new.factor_version_id is not null then raise exception 'Emission factors are assigned by the consultant at review'; end if;
    if new.data_owner <> auth.uid() then raise exception 'data_owner must be the submitting user'; end if;
  end if;
  return new;
end $$;
create trigger trg_guard_ins before insert on activity_records for each row execute function guard_insert();
create function require_evidence() returns trigger language plpgsql security definer as $$
begin if new.status = 'submitted' and old.status <> 'submitted' and new.scope = 1 and not exists (select 1 from supporting_documents where record_id = new.id) then
  raise exception 'Supporting evidence is required before submission'; end if; return new; end $$;
create trigger trg_require_evidence before update on activity_records for each row execute function require_evidence();
create function stamp_record() returns trigger language plpgsql as $$
begin if new.status is distinct from old.status then
  if new.status = 'submitted' then new.submitted_at := now(); new.submitted_by := auth.uid();
  elsif new.status in ('under_review','approved','rejected','clarification_required') then new.reviewed_at := now(); new.reviewed_by := auth.uid(); end if; end if; return new; end $$;
create trigger trg_stamp before update on activity_records for each row execute function stamp_record();

create function review_action(rid uuid, act text, note text) returns void language plpgsql security definer as $$
declare r activity_records; ns record_status; k text;
begin select * into r from activity_records where id = rid;
  if not found or not can_review(r.org_id) then raise exception 'Not permitted'; end if;
  ns := case act when 'start' then 'under_review' when 'approve' then 'approved' when 'reject' then 'rejected' when 'clarify' then 'clarification_required' end;
  if ns is null then raise exception 'Unknown review action %', act; end if;
  if act in ('reject','clarify') and coalesce(trim(note),'') = '' then raise exception 'A reason is required to % a record', act; end if;
  update activity_records set status = ns where id = rid;
  if coalesce(trim(note),'') <> '' then
    k := case act when 'reject' then 'rejection' when 'clarify' then 'clarification' else 'note' end;
    insert into review_comments(org_id, record_id, author, kind, body) values (r.org_id, rid, auth.uid(), k, note); end if;
end $$;

drop view approved_emissions;
create view approved_emissions with (security_invoker = true) as
select r.org_id, r.period_id, r.facility_id, r.department_id, r.scope, r.category, r.fuel_type, r.reporting_month, r.quantity, r.unit, c.kgco2e, c.factor_version_id, r.id as record_id
from activity_records r join lateral (select * from calculation_results x where x.record_id = r.id order by x.created_at desc, x.id desc limit 1) c on true
where r.status = 'approved' and c.factor_version_id = r.factor_version_id;

-- ===== supabase/migrations/0004_supabase_integration.sql
-- Phase 2: profiles, membership management, evidence removal, storage policies, factor verification rules, approval-evidence guard.
-- 1. Profiles (names/emails for display); created automatically for every auth user.
create table profiles (id uuid primary key references auth.users on delete cascade, email text, full_name text, created_at timestamptz default now());
create function handle_new_user() returns trigger language plpgsql security definer as $$
begin insert into profiles(id, email, full_name) values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', new.email)) on conflict do nothing; return new; end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();
insert into profiles(id, email, full_name) select id, email, coalesce(raw_user_meta_data->>'full_name', email) from auth.users on conflict do nothing;
create function profile_lock() returns trigger language plpgsql as $$ begin new.id := old.id; new.email := old.email; return new; end $$;
create trigger trg_profile_lock before update on profiles for each row execute function profile_lock();
-- 2. Membership management by role (no privilege escalation, no self-edit).
alter table memberships add constraint no_super_membership check (role <> 'super_admin');
create function is_org_manager(o uuid) returns boolean language sql stable security definer as $$ select is_super() or exists(select 1 from memberships where user_id = auth.uid() and org_id = o and role in ('consultant','client_admin')) $$;
create function can_manage_role(o uuid, r app_role) returns boolean language sql stable security definer as $$
  select is_super() or (r in ('client_admin','client_data_owner','client_management') and exists(select 1 from memberships where user_id = auth.uid() and org_id = o and role in ('consultant','client_admin'))) $$;
create function shares_org(u uuid) returns boolean language sql stable security definer as $$ select u = auth.uid() or is_super() or exists(select 1 from memberships a join memberships b on a.org_id = b.org_id where a.user_id = auth.uid() and b.user_id = u) $$;
drop policy mem_read on memberships; drop policy mem_write on memberships;
create policy mem_read on memberships for select using (user_id = auth.uid() or is_org_manager(org_id));
create policy mem_ins on memberships for insert with check (can_manage_role(org_id, role) and user_id <> auth.uid());
create policy mem_upd on memberships for update using (can_manage_role(org_id, role) and user_id <> auth.uid()) with check (can_manage_role(org_id, role));
create policy mem_del on memberships for delete using (can_manage_role(org_id, role) and user_id <> auth.uid());
alter table profiles enable row level security;
create policy prof_read on profiles for select using (shares_org(id));
create policy prof_upd on profiles for update using (id = auth.uid()) with check (id = auth.uid());
-- 3. Evidence removal: soft delete with reason; the stored file is retained for audit.
alter table supporting_documents add column removed_at timestamptz, add column removed_by uuid, add column removal_reason text;
drop trigger trg_immut on supporting_documents;
create function guard_doc() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'Evidence is retained; use remove_document()'; end if;
  if coalesce(current_setting('app.doc_remove', true), '') <> 'on' or old.removed_at is not null
     or (to_jsonb(new) - 'removed_at' - 'removed_by' - 'removal_reason') <> (to_jsonb(old) - 'removed_at' - 'removed_by' - 'removal_reason') then raise exception 'Evidence is immutable'; end if;
  return new; end $$;
create trigger trg_immut before update or delete on supporting_documents for each row execute function guard_doc();
create function remove_document(did uuid, reason text) returns void language plpgsql security definer as $$
declare d supporting_documents; r activity_records;
begin select * into d from supporting_documents where id = did; if not found then raise exception 'Not found'; end if;
  if d.removed_at is not null then raise exception 'Evidence is already removed'; end if;
  select * into r from activity_records where id = d.record_id;
  if not can_edit(d.org_id) or not (r.status in ('draft','clarification_required','rejected') or can_review(d.org_id)) or r.status = 'approved' then raise exception 'Evidence cannot be removed in this status'; end if;
  if coalesce(trim(reason), '') = '' then raise exception 'A reason is required to remove evidence'; end if;
  perform set_config('app.doc_remove', 'on', true);
  update supporting_documents set removed_at = now(), removed_by = auth.uid(), removal_reason = reason where id = did and removed_at is null;
  perform set_config('app.doc_remove', 'off', true); end $$;
create or replace function require_evidence() returns trigger language plpgsql security definer as $$
begin if new.scope = 1 and ((new.status = 'submitted' and old.status <> 'submitted') or (new.status = 'approved' and old.status <> 'approved'))
  and not exists (select 1 from supporting_documents where record_id = new.id and removed_at is null) then raise exception 'Active supporting evidence is required'; end if; return new; end $$;
-- 4. Factors: verified factors must name a real source; values non-negative.
alter table emission_factors add constraint verified_needs_source check (is_illustrative or (coalesce(trim(source_org),'') <> '' and coalesce(trim(source_publication),'') <> '' and upper(source_org) <> 'ILLUSTRATIVE'));
alter table emission_factor_versions add constraint value_nonneg check (value >= 0), add constraint effective_year_req check (effective_year is not null);
-- 5. Dashboard view exposes whether a figure rests on an illustrative factor.
drop view approved_emissions;
create view approved_emissions with (security_invoker = true) as
select r.org_id, r.period_id, r.facility_id, r.department_id, r.scope, r.category, r.fuel_type, r.reporting_month, r.quantity, r.unit, c.kgco2e, c.factor_version_id, r.id as record_id, coalesce((c.trace->>'illustrative')::boolean, true) as illustrative
from activity_records r join lateral (select * from calculation_results x where x.record_id = r.id order by x.created_at desc, x.id desc limit 1) c on true
where r.status = 'approved' and c.factor_version_id = r.factor_version_id;
-- 6. Private evidence bucket + org-scoped storage policies (path: <org_id>/<record_id>/<file>). Objects are never updated or deleted by users.
do $$ begin if to_regclass('storage.objects') is not null then
  insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types) values ('evidence','evidence', false, 10485760,
    array['application/pdf','image/png','image/jpeg','text/csv','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.openxmlformats-officedocument.wordprocessingml.document']) on conflict (id) do update set public = false;
  execute $p$ create policy ev_read on storage.objects for select using (bucket_id = 'evidence' and has_org(((storage.foldername(name))[1])::uuid)) $p$;
  execute $p$ create policy ev_ins on storage.objects for insert with check (bucket_id = 'evidence' and can_edit(((storage.foldername(name))[1])::uuid)) $p$;
end if; end $$;
-- 7. Anonymous (not signed in) users get no direct table or function access. Supabase grants anon broad defaults; remove them.
do $$ begin if exists (select 1 from pg_roles where rolname = 'anon') then
  revoke all on all tables in schema public from anon; revoke all on all sequences in schema public from anon; revoke execute on all functions in schema public from anon;
  revoke execute on all functions in schema public from public; grant execute on all functions in schema public to authenticated;
  alter default privileges in schema public revoke execute on functions from public; alter default privileges in schema public grant execute on functions to authenticated;
  alter default privileges in schema public revoke all on tables from anon; alter default privileges in schema public revoke all on sequences from anon; alter default privileges in schema public revoke execute on functions from anon;
end if; end $$;

-- ===== supabase/migrations/0005_org_management.sql
-- Phase 3: organisation profile/boundary, subsidiaries, facility/department/period management, factor lifecycle.
-- 1. SECURITY FIX: facilities/departments/periods were "for all using (has_org)", which let any member DELETE rows. Read for members, write for reviewers, no delete (deactivate instead).
drop policy fac_all on facilities; drop policy dep_all on departments; drop policy per_all on reporting_periods;
create policy fac_read on facilities for select using (has_org(org_id)); create policy fac_ins on facilities for insert with check (can_review(org_id)); create policy fac_upd on facilities for update using (can_review(org_id)) with check (can_review(org_id));
create policy dep_read on departments for select using (has_org(org_id)); create policy dep_ins on departments for insert with check (can_review(org_id)); create policy dep_upd on departments for update using (can_review(org_id)) with check (can_review(org_id));
create policy per_read on reporting_periods for select using (has_org(org_id)); create policy per_ins on reporting_periods for insert with check (can_review(org_id)); create policy per_upd on reporting_periods for update using (can_review(org_id)) with check (can_review(org_id));
-- 2. Organisation profile and reporting boundary.
alter table organisations add column business_activities text, add column head_office_address text, add column employee_count int check (employee_count is null or employee_count >= 0),
  add column operational_boundary text, add column reporting_year int, add column updated_at timestamptz default now();
alter table organisations add constraint boundary_ck check (boundary_approach is null or boundary_approach in ('operational_control','financial_control','equity_share'));
create policy org_update_reviewer on organisations for update using (can_review(id)) with check (can_review(id));
create function guard_org() returns trigger language plpgsql as $$
begin if not is_super() and (new.active is distinct from old.active or new.is_demo is distinct from old.is_demo or new.id <> old.id) then raise exception 'Only a super administrator can change activation or demo status'; end if; new.updated_at := now(); return new; end $$;
create trigger trg_guard_org before update on organisations for each row execute function guard_org();
-- 3. Subsidiaries; facility/department deactivation; unique names; period status.
create table subsidiaries (id uuid primary key default gen_random_uuid(), org_id uuid not null references organisations on delete cascade, name text not null, registration_no text, country text,
  ownership_pct numeric check (ownership_pct between 0 and 100), in_boundary boolean not null default true, active boolean not null default true, unique (id, org_id));
create unique index uq_sub_name on subsidiaries (org_id, lower(name));
alter table subsidiaries enable row level security;
create policy sub_read on subsidiaries for select using (has_org(org_id)); create policy sub_ins on subsidiaries for insert with check (can_review(org_id)); create policy sub_upd on subsidiaries for update using (can_review(org_id)) with check (can_review(org_id));
create trigger trg_audit after insert or update or delete on subsidiaries for each row execute function log_change();
alter table facilities add column subsidiary_id uuid, add column address text, add column active boolean not null default true; alter table facilities add foreign key (subsidiary_id, org_id) references subsidiaries (id, org_id);
alter table departments add column active boolean not null default true;
create unique index uq_fac_name on facilities (org_id, lower(name)); create unique index uq_dep_name on departments (org_id, lower(name)); create unique index uq_per_label on reporting_periods (org_id, lower(label));
alter table reporting_periods add column status text not null default 'open' check (status in ('open','closed')), add column is_base_year boolean not null default false;
create function period_guard() returns trigger language plpgsql as $$
begin if (select status from reporting_periods where id = new.period_id) = 'closed' and not can_review(new.org_id) then raise exception 'The reporting period is closed'; end if; return new; end $$;
create trigger trg_period_guard before insert or update on activity_records for each row execute function period_guard();
-- 4. Factor lifecycle: deactivate instead of delete; core definition frozen once used in a calculation; unique codes.
alter table emission_factors add column active boolean not null default true; create unique index uq_factor_code on emission_factors (lower(code));
create function guard_factor() returns trigger language plpgsql as $$
begin if (new.code, new.category, new.activity_type, new.unit, new.gas_coverage) is distinct from (old.code, old.category, old.activity_type, old.unit, old.gas_coverage)
   and exists (select 1 from emission_factor_versions v join calculation_results c on c.factor_version_id = v.id where v.factor_id = old.id)
  then raise exception 'This factor is used in calculations; its code, category, type, unit and gas coverage cannot change. Add a new version or a new factor.'; end if; return new; end $$;
create trigger trg_guard_factor before update on emission_factors for each row execute function guard_factor();

-- ===== supabase/migrations/0006_scopes_2_3.sql
-- Scope 2 and Scope 3 support on the shared record/workflow model. Assumes no production data yet (adds NOT NULL columns).
-- 1. Records: scope-aware categories, structured inputs, calculation method.
alter table activity_records add column details jsonb, add column calc_method text;
alter table activity_records add constraint details_obj check (details is null or jsonb_typeof(details) = 'object'), add constraint calc_method_ck check (calc_method is null or calc_method in ('activity','spend','mass_distance','supplier'));
alter table activity_records drop constraint scope1_category;
alter table activity_records add constraint scope_category_ck check ((scope = 1 and category in ('stationary','mobile','fugitive')) or (scope = 2 and category in ('electricity','steam','heating','cooling')) or (scope = 3 and category ~ '^cat([1-9]|1[0-5])$'));
create unique index uq_scope2_entry on activity_records (org_id, facility_id, category, coalesce(fuel_type,''), coalesce(asset_ref,''), reporting_month) where scope = 2 and status <> 'rejected';
-- 2. Calculation snapshots: market-based result (Scope 2) and a hash of every input that affects the result, so a stale calculation can never be approved.
create function record_inputs_md5(r activity_records) returns text language sql stable as $$
  select md5(concat_ws('|', r.scope::text, r.category, coalesce(r.fuel_type,''), r.quantity::text, r.unit, coalesce(r.distance_km::text,''), coalesce(r.details::text,''), r.reporting_month::text, coalesce(r.facility_id::text,''), coalesce(r.calc_method,''))) $$;
alter table calculation_results add column kgco2e_market numeric, add column inputs_md5 text not null;
alter table calculation_results alter column factor_version_id drop not null; -- supplier-specific factors have no library version
create or replace function guard_record() returns trigger language plpgsql security definer as $$
declare rev boolean := can_review(old.org_id); c calculation_results;
begin
  if new.org_id <> old.org_id or new.period_id <> old.period_id then raise exception 'org/period cannot change'; end if;
  if old.status = 'approved' and not (new.status = 'under_review' and current_setting('app.reopen', true) = 'on') then raise exception 'Approved records are locked; use reopen_record()'; end if;
  if not rev then
    if old.status not in ('draft','clarification_required','rejected') then raise exception 'Record is not editable in status %', old.status; end if;
    if new.status not in ('draft','submitted') then raise exception 'Only a consultant may set status %', new.status; end if;
    if new.factor_version_id is distinct from old.factor_version_id then raise exception 'Only a consultant may assign emission factors'; end if;
  elsif new.status <> old.status and not ((old.status, new.status) in (('submitted','under_review'),('under_review','approved'),('under_review','rejected'),('under_review','clarification_required'),('approved','under_review'),('draft','submitted'),('clarification_required','submitted'),('rejected','draft'),('clarification_required','draft'))) then
    raise exception 'Invalid transition % -> %', old.status, new.status; end if;
  if new.status = 'approved' and old.status <> 'approved' then
    select * into c from calculation_results where record_id = new.id order by created_at desc, id desc limit 1;
    if (new.factor_version_id is null and new.calc_method is distinct from 'supplier') or c.id is null or c.factor_version_id is distinct from new.factor_version_id or c.quantity <> new.quantity or c.unit <> new.unit or c.inputs_md5 <> record_inputs_md5(new) then
      raise exception 'Approval requires a calculation matching the record''s current inputs and factor version'; end if; end if;
  new.updated_at := now(); return new;
end $$;
create or replace function require_evidence() returns trigger language plpgsql security definer as $$
begin if ((new.status = 'submitted' and old.status <> 'submitted') or (new.status = 'approved' and old.status <> 'approved'))
  and not exists (select 1 from supporting_documents where record_id = new.id and removed_at is null) then raise exception 'Active supporting evidence is required'; end if; return new; end $$;
-- 3. Scope 3 category activation (relevance screening). Data entry needs an ACTIVE category; exclusions need a reason and are disclosed in reports.
create table scope3_category_settings (org_id uuid not null references organisations on delete cascade, category text not null check (category ~ '^cat([1-9]|1[0-5])$'),
  status text not null default 'not_assessed' check (status in ('active','excluded','not_assessed')), reason text, updated_at timestamptz default now(), updated_by uuid default auth.uid(),
  primary key (org_id, category), check (status <> 'excluded' or length(trim(coalesce(reason,''))) > 0));
alter table scope3_category_settings enable row level security;
create policy s3_read on scope3_category_settings for select using (has_org(org_id)); create policy s3_ins on scope3_category_settings for insert with check (can_review(org_id)); create policy s3_upd on scope3_category_settings for update using (can_review(org_id)) with check (can_review(org_id));
create trigger trg_audit after insert or update or delete on scope3_category_settings for each row execute function log_change();
create function guard_s3_settings() returns trigger language plpgsql security definer as $$
begin new.updated_at := now(); new.updated_by := auth.uid();
  if new.status <> 'active' and exists (select 1 from activity_records where org_id = new.org_id and scope = 3 and category = new.category and status <> 'rejected') then raise exception 'Category % has records; it cannot be excluded or un-assessed', new.category; end if; return new; end $$;
create trigger trg_guard_s3 before insert or update on scope3_category_settings for each row execute function guard_s3_settings();
create or replace function guard_insert() returns trigger language plpgsql as $$
declare p reporting_periods;
begin
  select * into p from reporting_periods where id = new.period_id;
  if new.reporting_month < p.start_date or new.reporting_month > p.end_date then raise exception 'Reporting month is outside the reporting period'; end if;
  new.data_owner := coalesce(new.data_owner, auth.uid());
  if not can_review(new.org_id) then
    if new.factor_version_id is not null then raise exception 'Emission factors are assigned by the consultant at review'; end if;
    if new.data_owner <> auth.uid() then raise exception 'data_owner must be the submitting user'; end if; end if;
  if new.scope = 3 and not exists (select 1 from scope3_category_settings where org_id = new.org_id and category = new.category and status = 'active') then raise exception 'Scope 3 category % is not activated for this organisation', new.category; end if;
  return new; end $$;
-- 4. Period denominators for emissions-intensity metrics.
alter table reporting_periods add column employees int check (employees is null or employees >= 0), add column revenue numeric check (revenue is null or revenue >= 0), add column floor_area_m2 numeric check (floor_area_m2 is null or floor_area_m2 >= 0),
  add column production_output numeric check (production_output is null or production_output >= 0), add column production_unit text;
-- 5. Inventory view across all scopes.
drop view approved_emissions;
create view approved_emissions with (security_invoker = true) as
select r.org_id, r.period_id, r.facility_id, r.department_id, r.scope, r.category, r.fuel_type, r.calc_method, r.reporting_month, r.quantity, r.unit, c.kgco2e, c.kgco2e_market, c.factor_version_id, r.id as record_id, coalesce((c.trace->>'illustrative')::boolean, true) as illustrative
from activity_records r join lateral (select * from calculation_results x where x.record_id = r.id order by x.created_at desc, x.id desc limit 1) c on true
where r.status = 'approved' and c.factor_version_id is not distinct from r.factor_version_id;
grant select on approved_emissions to authenticated;

-- ===== supabase/migrations/0007_phase1_security.sql
-- Phase 1 security hardening. Additive: keeps all existing data, tables, policies and functions.
set client_min_messages = warning;
-- S1  Block the Supabase Data API (PostgREST) from reading or writing application tables. All data goes through the CarbonHub API,
--     which calculates emissions with the server-side engine. Without this, a consultant could write a calculation row with any value.
-- S1b A stored calculation must agree with its own trace (the engine output it was saved from).
-- S2  Segregation of duties: nobody may approve a record they created, submitted or whose inputs they last changed.
-- S4  A closed reporting period is locked for every role; it cannot be closed while records are awaiting review.
-- S5  Once a factor is used in a calculation, its geography and verification status (illustrative vs verified) are frozen too.
--     Source wording can still be corrected (audited), so a typo fix does not force a new factor.
-- S6  Client data owners may change only their own records (client admins and consultants may change any record in their client).

-- ---------------------------------------------------------------------------------------------------------------------------
-- S1. Direct Data API lockout.
-- Supabase's Data API (PostgREST, including RPC and GraphQL) always logs in as the role `authenticator` and then switches to
-- anon / authenticated / service_role. The CarbonHub API logs in with its own database user, and Supabase Storage with its own.
-- So "session_user = authenticator" identifies a request that came straight from the browser with the anon key, bypassing the API.
-- Primary control: remove `public` from Supabase > Project Settings > Data API > Exposed schemas (see SETUP.md). This is the
-- database-level backstop in case that setting is ever changed back.
create or replace function is_direct_data_api() returns boolean language sql stable as $$ select session_user = 'authenticator' $$;
create or replace function deny_direct_data_api() returns trigger language plpgsql as $$
begin
  if is_direct_data_api() then raise exception 'Direct database access is disabled. Use the CarbonHub application.' using errcode = '42501'; end if;
  return coalesce(new, old);
end $$;
-- Applied to every table in public: a restrictive policy (reads and writes through RLS) and a trigger (writes made inside
-- SECURITY DEFINER functions such as review_action, which bypass RLS but still fire triggers).
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('drop policy if exists api_only on %I', t);
    execute format('create policy api_only on %I as restrictive for all using (not is_direct_data_api()) with check (not is_direct_data_api())', t);
    execute format('drop trigger if exists trg_api_only on %I', t);
    execute format('create trigger trg_api_only before insert or update or delete on %I for each row execute function deny_direct_data_api()', t);
  end loop; end $$;

-- S1b. A calculation row must match the engine trace it carries; the trace records the factor version and formula.
create or replace function guard_calculation() returns trigger language plpgsql as $$
begin
  if new.trace is null or (new.trace->>'kgCO2e') is null then raise exception 'A calculation must carry the engine trace'; end if;
  if abs((new.trace->>'kgCO2e')::numeric - new.kgco2e) > 1e-9 * greatest(1, abs(new.kgco2e)) then raise exception 'Calculated value does not match its calculation trace'; end if;
  if new.kgco2e_market is distinct from nullif(new.trace->'market'->>'kgCO2e', '')::numeric
     and abs(coalesce(new.kgco2e_market, -1) - coalesce(nullif(new.trace->'market'->>'kgCO2e', '')::numeric, -1)) > 1e-9 * greatest(1, abs(coalesce(new.kgco2e_market, 0)))
    then raise exception 'Market-based value does not match its calculation trace'; end if;
  return new;
end $$;
drop trigger if exists trg_guard_calc on calculation_results;
create trigger trg_guard_calc before insert on calculation_results for each row execute function guard_calculation();

-- ---------------------------------------------------------------------------------------------------------------------------
-- S2 and S6. Record ownership and segregation of duties.
alter table activity_records add column if not exists created_by uuid, add column if not exists inputs_changed_by uuid, add column if not exists inputs_changed_at timestamptz;
-- Backfill existing rows (approved rows are locked by guard_record, so user triggers are paused for this one statement).
alter table activity_records disable trigger user;
update activity_records set created_by = coalesce(created_by, data_owner), inputs_changed_by = coalesce(inputs_changed_by, data_owner), inputs_changed_at = coalesce(inputs_changed_at, updated_at, created_at)
  where created_by is null or inputs_changed_by is null;
alter table activity_records enable trigger user;

create or replace function record_duties_insert() returns trigger language plpgsql as $$
begin
  new.created_by := auth.uid(); new.inputs_changed_by := auth.uid(); new.inputs_changed_at := now();   -- never taken from the client
  return new;
end $$;
drop trigger if exists trg_duties_ins on activity_records;
create trigger trg_duties_ins before insert on activity_records for each row execute function record_duties_insert();

create or replace function record_duties_update() returns trigger language plpgsql security definer as $$
declare me uuid := auth.uid();
begin
  new.created_by := old.created_by;                                                       -- immutable
  if record_inputs_md5(new) is distinct from record_inputs_md5(old) then
    -- S6: a data owner may change only records they own; client admins and consultants may change any record of their client.
    if not is_org_manager(old.org_id) and old.data_owner is distinct from me then raise exception 'You can only change records you own' using errcode = '42501'; end if;
    new.inputs_changed_by := me; new.inputs_changed_at := now();
  else
    new.inputs_changed_by := old.inputs_changed_by; new.inputs_changed_at := old.inputs_changed_at;
  end if;
  if new.data_owner is distinct from old.data_owner and not is_org_manager(old.org_id) then raise exception 'Only a client administrator or consultant can reassign a record' using errcode = '42501'; end if;
  -- S6: submission by a data owner is limited to their own records.
  if new.status = 'submitted' and old.status <> 'submitted' and not is_org_manager(old.org_id) and old.data_owner is distinct from me then
    raise exception 'You can only submit records you own' using errcode = '42501'; end if;
  -- S2: segregation of duties at approval.
  if new.status = 'approved' and old.status <> 'approved' then
    if me is null then raise exception 'Approval requires a signed-in reviewer'; end if;
    if me = old.data_owner or me = old.created_by or me = old.submitted_by or me = new.inputs_changed_by then
      raise exception 'Segregation of duties: you cannot approve a record you created, own, submitted or changed. Another reviewer must approve it.' using errcode = '42501'; end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_duties_upd on activity_records;
create trigger trg_duties_upd before update on activity_records for each row execute function record_duties_update();

-- S6 for deletes (drafts only, per guard_delete): owners delete their own drafts; managers any.
create or replace function record_duties_delete() returns trigger language plpgsql security definer as $$
begin
  if not is_org_manager(old.org_id) and old.data_owner is distinct from auth.uid() then raise exception 'You can only delete records you own' using errcode = '42501'; end if;
  return old;
end $$;
drop trigger if exists trg_duties_del on activity_records;
create trigger trg_duties_del before delete on activity_records for each row execute function record_duties_delete();

-- ---------------------------------------------------------------------------------------------------------------------------
-- S4. Closed periods are locked for every role (previously consultants could still add and change records).
-- To correct data in a closed period, a consultant reopens the period (status -> open); that change is audited.
create or replace function period_guard() returns trigger language plpgsql as $$
declare pid uuid := coalesce(new.period_id, old.period_id);
begin
  if (select status from reporting_periods where id = pid) = 'closed' then raise exception 'The reporting period is closed. Reopen the period before changing its records.'; end if;
  return coalesce(new, old);
end $$;
drop trigger if exists trg_period_guard on activity_records;
create trigger trg_period_guard before insert or update or delete on activity_records for each row execute function period_guard();
create or replace function period_close_guard() returns trigger language plpgsql as $$
begin
  if new.status = 'closed' and old.status <> 'closed' and exists (select 1 from activity_records where period_id = new.id and status in ('submitted','under_review','clarification_required')) then
    raise exception 'This period has records awaiting review. Approve, reject or return them before closing the period.'; end if;
  return new;
end $$;
drop trigger if exists trg_period_close on reporting_periods;
create trigger trg_period_close before update on reporting_periods for each row execute function period_close_guard();

-- ---------------------------------------------------------------------------------------------------------------------------
-- S5. Freeze geography and verification status of factors already used in calculations (in addition to 0005's freeze).
create or replace function guard_factor() returns trigger language plpgsql as $$
begin
  if (new.code, new.category, new.activity_type, new.unit, new.gas_coverage, new.geography, new.is_illustrative)
     is distinct from (old.code, old.category, old.activity_type, old.unit, old.gas_coverage, old.geography, old.is_illustrative)
   and exists (select 1 from emission_factor_versions v join calculation_results c on c.factor_version_id = v.id where v.factor_id = old.id)
  then raise exception 'This factor is used in calculations; its definition, geography and verification status cannot change. Add a new factor instead (you can deactivate this one).'; end if;
  return new;
end $$;

-- New tables must get the same protection: checked by tests/privileges.sh.

-- ===== supabase/migrations/0008_step1_factor_detail.sql
-- Step 1 (ASUENE-inspired roadmap): sharper carbon accounting.
-- Adds an optional per-gas breakdown (CO2, CH4, N2O) and the GWP set used to each factor version, and a source link to each factor.
-- Nothing existing changes: all new columns are nullable, existing versions keep their single CO2e value, and versions stay immutable
-- (trg_immut from 0002 still forbids update/delete). No new tables, so the Data API lockout from 0007 already covers everything here.

alter table emission_factor_versions
  add column if not exists co2 numeric,
  add column if not exists ch4 numeric,
  add column if not exists n2o numeric,
  add column if not exists gwp_version text;

alter table emission_factor_versions
  add constraint efv_gases_nonneg check (coalesce(co2, 0) >= 0 and coalesce(ch4, 0) >= 0 and coalesce(n2o, 0) >= 0),
  add constraint efv_gwp_valid check (gwp_version is null or gwp_version in ('AR5', 'AR6')),
  -- A gas split always names its GWP set, and a GWP set is only stored with a gas split.
  add constraint efv_gases_need_gwp check ((co2 is null and ch4 is null and n2o is null) = (gwp_version is null)),
  -- The CO2e value used in calculations must equal the gas split combined with the stated GWP-100 values
  -- (AR5: CH4 28, N2O 265; AR6: CH4 27.9, N2O 273, as in lib/engine/calc.ts). Tolerance: rounding to 6 decimals.
  add constraint efv_gases_match_value check (gwp_version is null or abs(value - (coalesce(co2, 0)
      + coalesce(ch4, 0) * case gwp_version when 'AR5' then 28 else 27.9 end
      + coalesce(n2o, 0) * case gwp_version when 'AR5' then 265 else 273 end)) <= 0.000001);

alter table emission_factors
  add column if not exists source_url text;
alter table emission_factors
  add constraint ef_source_url_http check (source_url is null or source_url ~* '^https?://[^\s]+$');

-- ===== supabase/migrations/0009_step2_esg_data.sql
-- Step 2 (ASUENE / IBM Envizi roadmap): energy, water, waste and other ESG data.
-- Design: ESG data entries are stored as activity_records with scope = 0. They therefore reuse, unchanged, every control carbon records have:
-- client separation (RLS), roles, evidence before submission, submit -> review -> approve, segregation of duties (0007), reopen with a reason,
-- closed-period locking, the audit log and the Data API lockout. ESG entries have no emissions calculation and never appear in approved_emissions.
-- Existing data is untouched: this migration only widens two checks and adds two tables.

-- 1. Indicator catalogue (platform-wide, maintained by super admins). Indicators are definitions, not factors: no values are assumed.
create table esg_metrics (id uuid primary key default gen_random_uuid(), code text not null unique check (code ~ '^[A-Z0-9-]+$'),
  pillar text not null check (pillar in ('environment','social','governance')),
  area text not null check (area in ('energy','water','waste','people','training','safety','diversity','governance','community')),
  name text not null, unit text not null, frequency text not null check (frequency in ('monthly','annual')), description text, gri_ref text,
  sort int not null default 100, active boolean not null default true, created_at timestamptz default now());
-- Which indicators each client reports (managed by consultants and client admins).
create table org_esg_metrics (org_id uuid not null references organisations on delete cascade, metric_id uuid not null references esg_metrics,
  active boolean not null default true, updated_at timestamptz default now(), primary key (org_id, metric_id));
alter table esg_metrics enable row level security; alter table org_esg_metrics enable row level security;
create policy esgm_read on esg_metrics for select using (auth.uid() is not null);
create policy esgm_write on esg_metrics for all using (is_super()) with check (is_super());
create policy oesg_read on org_esg_metrics for select using (has_org(org_id));
create policy oesg_ins on org_esg_metrics for insert with check (is_org_manager(org_id));
create policy oesg_upd on org_esg_metrics for update using (is_org_manager(org_id)) with check (is_org_manager(org_id));
create trigger trg_audit after insert or update or delete on esg_metrics for each row execute function log_change();
create trigger trg_audit after insert or update or delete on org_esg_metrics for each row execute function log_change();
-- Indicator definitions cannot change once data uses them (deactivate and add a new one instead).
create or replace function guard_esg_metric() returns trigger language plpgsql as $$
begin
  if (new.code, new.area, new.unit, new.frequency) is distinct from (old.code, old.area, old.unit, old.frequency)
     and exists (select 1 from activity_records where scope = 0 and fuel_type = old.code)
  then raise exception 'This indicator has data; its code, area, unit and frequency cannot change. Add a new indicator instead.'; end if;
  return new;
end $$;
create trigger trg_guard_esg_metric before update on esg_metrics for each row execute function guard_esg_metric();

-- Data API lockout (0007) for the two new tables.
do $$ declare t text; begin foreach t in array array['esg_metrics','org_esg_metrics'] loop
  execute format('create policy api_only on %I as restrictive for all using (not is_direct_data_api()) with check (not is_direct_data_api())', t);
  execute format('create trigger trg_api_only before insert or update or delete on %I for each row execute function deny_direct_data_api()', t);
end loop; end $$;

-- 2. Allow scope 0 (ESG) in activity_records. category = the indicator's area, fuel_type = the indicator code, quantity = the value.
alter table activity_records drop constraint activity_records_scope_check;
alter table activity_records add constraint activity_records_scope_check check (scope in (0,1,2,3));
alter table activity_records drop constraint scope_category_ck;
alter table activity_records add constraint scope_category_ck check ((scope = 1 and category in ('stationary','mobile','fugitive')) or (scope = 2 and category in ('electricity','steam','heating','cooling'))
  or (scope = 3 and category ~ '^cat([1-9]|1[0-5])$') or (scope = 0 and category in ('energy','water','waste','people','training','safety','diversity','governance','community') and fuel_type is not null));
create unique index uq_esg_entry on activity_records (org_id, coalesce(facility_id, '00000000-0000-0000-0000-000000000000'::uuid), fuel_type, reporting_month) where scope = 0 and status <> 'rejected';

create or replace function guard_esg_record() returns trigger language plpgsql security definer as $$
declare m esg_metrics; p reporting_periods;
begin
  if new.scope <> 0 then return new; end if;
  if tg_op = 'UPDATE' and old.scope <> 0 then raise exception 'A carbon record cannot become an ESG entry'; end if;
  if tg_op = 'UPDATE' and record_inputs_md5(new) is not distinct from record_inputs_md5(old) and new.fuel_type = old.fuel_type then return new; end if;
  select * into m from esg_metrics where code = new.fuel_type;
  if not found or not m.active then raise exception 'Unknown or inactive ESG indicator %', new.fuel_type; end if;
  if m.area <> new.category then raise exception 'Indicator % belongs to %, not %', m.code, m.area, new.category; end if;
  if not exists (select 1 from org_esg_metrics where org_id = new.org_id and metric_id = m.id and active) then raise exception 'Indicator % is not switched on for this organisation', m.code; end if;
  if new.unit <> m.unit then raise exception 'Indicator % is reported in %', m.code, m.unit; end if;
  if m.unit = '%' and new.quantity > 100 then raise exception 'A percentage cannot be more than 100'; end if;
  if new.factor_version_id is not null or new.calc_method is not null or new.distance_km is not null then raise exception 'ESG entries have no emission factor, calculation method or distance'; end if;
  if m.frequency = 'annual' then select * into p from reporting_periods where id = new.period_id;
    if date_trunc('month', new.reporting_month) <> date_trunc('month', p.start_date) then raise exception 'Indicator % is reported once per period: use the first month of the period (%)', m.code, to_char(p.start_date, 'YYYY-MM'); end if; end if;
  return new;
end $$;
create trigger trg_guard_esg before insert or update on activity_records for each row execute function guard_esg_record();

-- 3. Approval: ESG entries need no emissions calculation (guard_record from 0006, one condition added).
create or replace function guard_record() returns trigger language plpgsql security definer as $$
declare rev boolean := can_review(old.org_id); c calculation_results;
begin
  if new.org_id <> old.org_id or new.period_id <> old.period_id then raise exception 'org/period cannot change'; end if;
  if old.status = 'approved' and not (new.status = 'under_review' and current_setting('app.reopen', true) = 'on') then raise exception 'Approved records are locked; use reopen_record()'; end if;
  if not rev then
    if old.status not in ('draft','clarification_required','rejected') then raise exception 'Record is not editable in status %', old.status; end if;
    if new.status not in ('draft','submitted') then raise exception 'Only a consultant may set status %', new.status; end if;
    if new.factor_version_id is distinct from old.factor_version_id then raise exception 'Only a consultant may assign emission factors'; end if;
  elsif new.status <> old.status and not ((old.status, new.status) in (('submitted','under_review'),('under_review','approved'),('under_review','rejected'),('under_review','clarification_required'),('approved','under_review'),('draft','submitted'),('clarification_required','submitted'),('rejected','draft'),('clarification_required','draft'))) then
    raise exception 'Invalid transition % -> %', old.status, new.status; end if;
  -- Step 2: ESG data (scope 0) has no emissions calculation, so approval does not require one. Everything else is unchanged from 0006.
  if new.status = 'approved' and old.status <> 'approved' and new.scope <> 0 then
    select * into c from calculation_results where record_id = new.id order by created_at desc, id desc limit 1;
    if (new.factor_version_id is null and new.calc_method is distinct from 'supplier') or c.id is null or c.factor_version_id is distinct from new.factor_version_id or c.quantity <> new.quantity or c.unit <> new.unit or c.inputs_md5 <> record_inputs_md5(new) then
      raise exception 'Approval requires a calculation matching the record''s current inputs and factor version'; end if; end if;
  new.updated_at := now(); return new;
end $$;

-- 4. Starter indicator catalogue. Definitions only (name, unit, how often); GRI references are for orientation, not a compliance claim.
insert into esg_metrics(code, pillar, area, name, unit, frequency, gri_ref, sort, description) values
 ('EN-ELEC-SOLAR','environment','energy','Electricity generated on site (solar)','kWh','monthly','GRI 302-1',10,'Self-generated renewable electricity used on site. Grid electricity is taken from Scope 2 records, so it is not entered again here.'),
 ('EN-ELEC-EXPORT','environment','energy','Electricity exported to the grid','kWh','monthly','GRI 302-1',11,null),
 ('EN-FUEL-GJ','environment','energy','Fuel energy consumed (as stated on bills)','GJ','monthly','GRI 302-1',12,'Only where the supplier states the energy content. CarbonHub does not convert litres to GJ with assumed values.'),
 ('WA-WITHDRAW-THIRD','environment','water','Water withdrawn: third-party (municipal) supply','m3','monthly','GRI 303-3',20,null),
 ('WA-WITHDRAW-GROUND','environment','water','Water withdrawn: groundwater','m3','monthly','GRI 303-3',21,null),
 ('WA-WITHDRAW-SURFACE','environment','water','Water withdrawn: surface water','m3','monthly','GRI 303-3',22,null),
 ('WA-RAINWATER','environment','water','Rainwater harvested','m3','monthly','GRI 303-3',23,null),
 ('WA-DISCHARGE','environment','water','Water discharged','m3','monthly','GRI 303-4',24,null),
 ('WA-RECYCLED','environment','water','Water recycled or reused','m3','monthly',null,25,null),
 ('WS-SCHEDULED','environment','waste','Scheduled waste generated','t','monthly','GRI 306-3',30,'Hazardous waste as defined in the Environmental Quality (Scheduled Wastes) Regulations 2005.'),
 ('WS-GENERAL','environment','waste','Non-hazardous waste generated','t','monthly','GRI 306-3',31,null),
 ('WS-RECYCLED','environment','waste','Waste recycled','t','monthly','GRI 306-4',32,null),
 ('WS-COMPOSTED','environment','waste','Waste composted','t','monthly','GRI 306-4',33,null),
 ('WS-LANDFILL','environment','waste','Waste sent to landfill','t','monthly','GRI 306-5',34,null),
 ('WS-INCINERATED','environment','waste','Waste incinerated','t','monthly','GRI 306-5',35,null),
 ('PE-HEADCOUNT','social','people','Employees at the end of the period','people','annual','GRI 2-7',40,null),
 ('PE-FEMALE','social','people','Female employees at the end of the period','people','annual','GRI 405-1',41,null),
 ('PE-NEW-HIRES','social','people','New hires during the period','people','annual','GRI 401-1',42,null),
 ('PE-LEAVERS','social','people','Employees who left during the period','people','annual','GRI 401-1',43,null),
 ('TR-HOURS','social','training','Training hours (all employees)','hours','annual','GRI 404-1',50,null),
 ('SA-HOURS-WORKED','social','safety','Hours worked','hours','monthly','GRI 403-9',60,'Used to calculate injury rates.'),
 ('SA-LTI','social','safety','Lost-time injuries','count','monthly','GRI 403-9',61,null),
 ('SA-RECORDABLE','social','safety','Recordable work-related injuries','count','monthly','GRI 403-9',62,null),
 ('SA-FATALITIES','social','safety','Work-related fatalities','count','monthly','GRI 403-9',63,null),
 ('DV-WOMEN-BOARD','social','diversity','Women on the board','%','annual','GRI 405-1',70,null),
 ('DV-WOMEN-MGMT','social','diversity','Women in management','%','annual','GRI 405-1',71,null),
 ('GV-BOARD-INDEP','governance','governance','Independent directors on the board','%','annual','GRI 2-9',80,null),
 ('GV-ANTICORR-TRAINED','governance','governance','Employees trained on anti-corruption','%','annual','GRI 205-2',81,null),
 ('GV-CORRUPTION','governance','governance','Confirmed incidents of corruption','count','annual','GRI 205-3',82,null),
 ('CO-INVESTMENT','social','community','Community investment','MYR','annual',null,90,null);

-- ===== supabase/migrations/0010_client_factor_sets.sql
-- Client-specific emission factors (pulled forward from step 8 so a client's own factor set never changes another client's results).
-- emission_factors.org_id: null = shared library (as today); set = used only for that organisation's records and visible only to its users.
-- Existing factors stay shared (org_id null). Calculation choice: the client's own factor first, then the shared library (lib/calcfor.ts).
alter table emission_factors add column if not exists org_id uuid references organisations on delete restrict;
create index if not exists ix_factor_org on emission_factors (org_id) where org_id is not null;

drop policy if exists ef_read on emission_factors;
create policy ef_read on emission_factors for select using (auth.uid() is not null and (org_id is null or has_org(org_id)));
drop policy if exists efv_read on emission_factor_versions;
create policy efv_read on emission_factor_versions for select using (auth.uid() is not null and exists (select 1 from emission_factors f where f.id = factor_id and (f.org_id is null or has_org(f.org_id))));

-- The owning organisation joins the fields that are frozen once a factor is used (0005/0007).
create or replace function guard_factor() returns trigger language plpgsql as $$
begin
  if (new.code, new.category, new.activity_type, new.unit, new.gas_coverage, new.geography, new.is_illustrative, new.org_id)
     is distinct from (old.code, old.category, old.activity_type, old.unit, old.gas_coverage, old.geography, old.is_illustrative, old.org_id)
   and exists (select 1 from emission_factor_versions v join calculation_results c on c.factor_version_id = v.id where v.factor_id = old.id)
  then raise exception 'This factor is used in calculations; its definition, geography, owner and verification status cannot change. Add a new factor instead (you can deactivate this one).'; end if;
  return new;
end $$;

-- ===== supabase/migrations/0011_step3_frameworks.sql
-- Step 3: reporting frameworks (GRI, Bursa Malaysia, IFRS S1/S2 under Malaysia's NSRF, SEDG).
-- A disclosure is either filled from APPROVED data (carbon inventory or ESG indicators) or answered in writing.
-- CarbonHub shows how complete each disclosure is. It never states that a client complies with a framework.

-- 1. Disclosure catalogue. source: carbon:<key> | esg:<CODE,CODE> | derived:<key> | energy:total | narrative.
create table framework_disclosures (id uuid primary key default gen_random_uuid(),
  framework text not null check (framework in ('GRI','BURSA','IFRS','SEDG')), code text not null, topic text not null, title text not null,
  requirement text not null, source text not null check (source ~ '^(carbon|esg|derived|energy):[A-Za-z0-9_,:-]+$' or source = 'narrative'),
  note text, sort int not null default 100, active boolean not null default true, created_at timestamptz default now(), unique (framework, code));
-- 2. Frameworks each client reports against.
create table org_frameworks (org_id uuid not null references organisations on delete cascade, framework text not null check (framework in ('GRI','BURSA','IFRS','SEDG')),
  active boolean not null default true, updated_at timestamptz default now(), primary key (org_id, framework));
-- 3. Written answers and notes, per client, period and disclosure.
create table disclosure_responses (id uuid primary key default gen_random_uuid(), org_id uuid not null references organisations on delete cascade,
  period_id uuid not null references reporting_periods on delete cascade, disclosure_id uuid not null references framework_disclosures,
  response text not null default '' check (length(response) <= 20000), status text not null default 'draft' check (status in ('draft','ready')),
  updated_by uuid default auth.uid(), updated_at timestamptz default now(), unique (org_id, period_id, disclosure_id));
create index ix_resp_period on disclosure_responses (period_id);

alter table framework_disclosures enable row level security; alter table org_frameworks enable row level security; alter table disclosure_responses enable row level security;
create policy fd_read on framework_disclosures for select using (auth.uid() is not null);
create policy fd_write on framework_disclosures for all using (is_super()) with check (is_super());
create policy of_read on org_frameworks for select using (has_org(org_id));
create policy of_ins on org_frameworks for insert with check (is_org_manager(org_id));
create policy of_upd on org_frameworks for update using (is_org_manager(org_id)) with check (is_org_manager(org_id));
create policy dr_read on disclosure_responses for select using (has_org(org_id));
create policy dr_ins on disclosure_responses for insert with check (is_org_manager(org_id));
create policy dr_upd on disclosure_responses for update using (is_org_manager(org_id)) with check (is_org_manager(org_id));
-- No delete policies: answers are cleared, not deleted, so the audit trail stays complete.

-- The period must belong to the same client, and closed periods are locked for written answers too.
create or replace function guard_disclosure_response() returns trigger language plpgsql as $$
declare p reporting_periods;
begin
  select * into p from reporting_periods where id = new.period_id;
  if p.org_id is distinct from new.org_id then raise exception 'The reporting period belongs to another organisation'; end if;
  if tg_op = 'UPDATE' and (new.org_id, new.period_id, new.disclosure_id) is distinct from (old.org_id, old.period_id, old.disclosure_id) then raise exception 'An answer cannot be moved to another client, period or disclosure'; end if;
  if p.status = 'closed' then raise exception 'The reporting period is closed. Reopen the period before changing its disclosures.'; end if;
  if new.status = 'ready' and length(trim(new.response)) = 0 then raise exception 'An empty answer cannot be marked ready'; end if;
  new.updated_by := auth.uid(); new.updated_at := now(); return new;
end $$;
create trigger trg_guard_response before insert or update on disclosure_responses for each row execute function guard_disclosure_response();

create trigger trg_audit after insert or update or delete on framework_disclosures for each row execute function log_change();
create trigger trg_audit after insert or update or delete on org_frameworks for each row execute function log_change();
create trigger trg_audit after insert or update or delete on disclosure_responses for each row execute function log_change();
do $$ declare t text; begin foreach t in array array['framework_disclosures','org_frameworks','disclosure_responses'] loop
  execute format('create policy api_only on %I as restrictive for all using (not is_direct_data_api()) with check (not is_direct_data_api())', t);
  execute format('create trigger trg_api_only before insert or update or delete on %I for each row execute function deny_direct_data_api()', t);
end loop; end $$;

-- 4. Starter catalogue. Wording is a short summary of each requirement; always read the full standard before publishing.
insert into framework_disclosures (framework, code, topic, title, requirement, source, note, sort) values
-- GRI Standards
('GRI','2-7','General','Employees','Total number of employees, with a breakdown by gender.','esg:PE-HEADCOUNT,PE-FEMALE',null,10),
('GRI','2-9','Governance','Governance structure and composition','Structure and composition of the highest governance body.','esg:GV-BOARD-INDEP,DV-WOMEN-BOARD','Add a written description of the board and its committees.',20),
('GRI','205-2','Anti-corruption','Communication and training on anti-corruption','Employees who received anti-corruption training.','esg:GV-ANTICORR-TRAINED',null,30),
('GRI','205-3','Anti-corruption','Confirmed incidents of corruption','Number and nature of confirmed incidents of corruption and actions taken.','esg:GV-CORRUPTION',null,40),
('GRI','302-1','Energy','Energy consumption within the organisation','Total energy consumption, including fuel, electricity and self-generated renewable electricity.','energy:total',null,50),
('GRI','303-3','Water','Water withdrawal','Total water withdrawal by source.','derived:water_withdrawn_m3',null,60),
('GRI','303-4','Water','Water discharge','Total water discharge.','esg:WA-DISCHARGE',null,70),
('GRI','303-5','Water','Water consumption','Total water consumption (withdrawal minus discharge).','derived:water_consumed_m3',null,80),
('GRI','305-1','Emissions','Direct (Scope 1) GHG emissions','Gross direct (Scope 1) GHG emissions in tonnes of CO2 equivalent.','carbon:scope1',null,90),
('GRI','305-2','Emissions','Energy indirect (Scope 2) GHG emissions','Gross location-based and, if applicable, market-based Scope 2 GHG emissions.','carbon:scope2',null,100),
('GRI','305-3','Emissions','Other indirect (Scope 3) GHG emissions','Gross other indirect (Scope 3) GHG emissions and the categories included.','carbon:scope3',null,110),
('GRI','305-4','Emissions','GHG emissions intensity','GHG emissions intensity ratio and the denominator chosen.','carbon:intensity',null,120),
('GRI','305-5','Emissions','Reduction of GHG emissions','GHG emissions reduced as a direct result of reduction initiatives.','narrative','Targets and initiatives arrive in step 4; until then describe reductions in writing.',130),
('GRI','306-3','Waste','Waste generated','Total weight of waste generated.','derived:waste_generated_t',null,140),
('GRI','306-4','Waste','Waste diverted from disposal','Total weight of waste diverted from disposal (recycled, composted).','derived:waste_diverted_t',null,150),
('GRI','306-5','Waste','Waste directed to disposal','Total weight of waste directed to disposal (landfill, incineration).','esg:WS-LANDFILL,WS-INCINERATED',null,160),
('GRI','401-1','Employment','New employee hires and employee turnover','Number of new hires and employee turnover during the period.','esg:PE-NEW-HIRES,PE-LEAVERS',null,170),
('GRI','403-9','Health and safety','Work-related injuries','Fatalities, recordable injuries, hours worked and injury rates.','esg:SA-FATALITIES,SA-RECORDABLE,SA-LTI,SA-HOURS-WORKED',null,180),
('GRI','404-1','Training','Average hours of training per employee','Average hours of training per employee during the period.','derived:training_hours_per_employee',null,190),
('GRI','405-1','Diversity','Diversity of governance bodies and employees','Percentage of individuals in governance bodies and employees by gender.','esg:DV-WOMEN-BOARD,DV-WOMEN-MGMT,PE-FEMALE','Age-group breakdowns are not collected yet; add them in writing.',200),
-- Bursa Malaysia common sustainability matters (Main Market)
('BURSA','C1(a)','Anti-corruption','Employees trained on anti-corruption','Percentage of employees who have received training on anti-corruption, by employee category.','esg:GV-ANTICORR-TRAINED','Breakdown by employee category is not collected yet.',10),
('BURSA','C1(c)','Anti-corruption','Confirmed incidents of corruption','Confirmed incidents of corruption and action taken.','esg:GV-CORRUPTION',null,20),
('BURSA','C2(a)','Community','Community investment','Total amount invested in the community.','esg:CO-INVESTMENT',null,30),
('BURSA','C3(a)','Diversity','Employees by gender and age group','Percentage of employees by gender and age group, for each employee category.','esg:PE-FEMALE,PE-HEADCOUNT','Age groups and employee categories are not collected yet.',40),
('BURSA','C3(b)','Diversity','Directors by gender and age group','Percentage of directors by gender and age group.','esg:DV-WOMEN-BOARD','Age groups are not collected yet.',50),
('BURSA','C4(a)','Energy','Total energy consumption','Total energy consumption, in megawatt-hours.','energy:total',null,60),
('BURSA','C5(a)','Health and safety','Work-related fatalities','Number of work-related fatalities.','esg:SA-FATALITIES',null,70),
('BURSA','C5(b)','Health and safety','Lost time incident rate','Lost time incident rate (LTIR).','derived:ltifr_per_million_hours','CarbonHub uses lost-time injuries x 1,000,000 / hours worked; state the multiplier you report.',80),
('BURSA','C5(c)','Health and safety','Employees trained on health and safety','Number of employees trained on health and safety standards.','narrative',null,90),
('BURSA','C6(a)','Labour','Training hours','Total hours of training by employee category.','esg:TR-HOURS','Breakdown by employee category is not collected yet.',100),
('BURSA','C6(c)','Labour','Employee turnover','Total number of employee turnover by employee category.','esg:PE-LEAVERS',null,110),
('BURSA','C7(a)','Supply chain','Spending on local suppliers','Proportion of spending on local suppliers.','narrative','Supplier data arrives in step 6.',120),
('BURSA','C8(a)','Data privacy','Customer privacy complaints','Number of substantiated complaints concerning breaches of customer privacy and losses of customer data.','narrative',null,130),
('BURSA','C9(a)','Water','Total water used','Total volume of water used, in megalitres.','derived:water_withdrawn_m3','1 megalitre = 1,000 m3.',140),
('BURSA','C10(a)','Waste','Waste generated, diverted and disposed','Total waste generated, with the amounts diverted from disposal and directed to disposal.','derived:waste_generated_t,waste_diverted_t',null,150),
('BURSA','C11(a)','Emissions','Scope 1 emissions','Scope 1 emissions in tonnes of CO2e.','carbon:scope1',null,160),
('BURSA','C11(b)','Emissions','Scope 2 emissions','Scope 2 emissions in tonnes of CO2e.','carbon:scope2',null,170),
('BURSA','C11(c)','Emissions','Scope 3 emissions','Scope 3 emissions in tonnes of CO2e, at least business travel and employee commuting.','carbon:scope3:cat6,cat7',null,180),
-- IFRS S1 and S2 (adopted in Malaysia through the National Sustainability Reporting Framework)
('IFRS','S1 Governance','General','Sustainability governance','Governance processes, controls and procedures used to monitor and manage sustainability-related risks and opportunities.','narrative',null,10),
('IFRS','S1 Strategy','General','Sustainability strategy','Sustainability-related risks and opportunities that could affect the entity''s prospects, and their effects.','narrative',null,20),
('IFRS','S1 Risk management','General','Sustainability risk management','Processes used to identify, assess, prioritise and monitor sustainability-related risks and opportunities.','narrative',null,30),
('IFRS','S2 Governance','Climate','Climate governance','Governance body and management role in overseeing climate-related risks and opportunities.','narrative',null,40),
('IFRS','S2 Strategy','Climate','Climate risks, opportunities and resilience','Climate-related risks and opportunities, their effects, transition plans and climate resilience (scenario analysis).','narrative',null,50),
('IFRS','S2 Risk management','Climate','Climate risk management','Processes used to identify, assess and monitor climate-related risks and opportunities.','narrative',null,60),
('IFRS','S2 29(a) Scope 1','Climate metrics','Scope 1 GHG emissions','Absolute gross Scope 1 GHG emissions, measured with the GHG Protocol.','carbon:scope1',null,70),
('IFRS','S2 29(a) Scope 2','Climate metrics','Scope 2 GHG emissions','Absolute gross location-based Scope 2 emissions, with contractual instruments information.','carbon:scope2',null,80),
('IFRS','S2 29(a) Scope 3','Climate metrics','Scope 3 GHG emissions','Absolute gross Scope 3 emissions and the categories included.','carbon:scope3',null,90),
('IFRS','S2 Targets','Climate metrics','Climate-related targets','Climate-related targets set, and performance against them.','narrative','Targets arrive in step 4.',100),
-- SEDG: Simplified ESG Disclosure Guide for SMEs (Capital Markets Malaysia)
('SEDG','E1.1','Emissions','Scope 1 GHG emissions','Scope 1 (direct) GHG emissions in tCO2e.','carbon:scope1',null,10),
('SEDG','E1.2','Emissions','Scope 2 GHG emissions','Scope 2 (indirect) GHG emissions in tCO2e.','carbon:scope2',null,20),
('SEDG','E1.5','Emissions','Scope 3 GHG emissions','Total Scope 3 (other indirect) GHG emissions in tCO2e.','carbon:scope3',null,30),
('SEDG','E2.1','Energy','Energy consumption','Total energy consumption from fuels, electricity, heating, cooling and steam.','energy:total',null,40),
('SEDG','E3.1','Water','Water withdrawal','Total water withdrawn, by source.','derived:water_withdrawn_m3','SEDG asks for litres: 1 m3 = 1,000 litres.',50),
('SEDG','E4.1','Waste','Waste generated, diverted and disposed','Total waste generated, diverted from disposal and directed to disposal, in tonnes.','derived:waste_generated_t,waste_diverted_t',null,60),
('SEDG','S1.1','Labour','Child and forced labour incidents','Number and nature of incidents of child labour and forced labour.','narrative',null,70),
('SEDG','S2.1','Training','Average training hours per employee','Average training hours per employee.','derived:training_hours_per_employee',null,80),
('SEDG','S2.2','Employment','Employees and turnover rate','Total number of employees and the turnover rate.','derived:turnover_pct','Headcount comes from PE-HEADCOUNT.',90),
('SEDG','S3.1','Diversity','Employees by gender and age','Percentage of employees by gender and age.','derived:female_employees_pct','Age groups are not collected yet.',100),
('SEDG','S3.2','Diversity','Directors by gender and age','Percentage of directors by gender and age.','esg:DV-WOMEN-BOARD','Age groups are not collected yet.',110),
('SEDG','S4.1','Health and safety','Work-related fatalities and injuries','Number of work-related fatalities and injuries.','esg:SA-FATALITIES,SA-RECORDABLE',null,120),
('SEDG','S5.1','Community','Community investment and donations','Total community investments and donations, in MYR.','esg:CO-INVESTMENT',null,130),
('SEDG','G1.1','Governance','Number of directors','Number of directors on the board.','narrative',null,140),
('SEDG','G2.1','Governance','Company policies','Policies in place (code of conduct, anti-corruption, whistleblowing, health and safety).','narrative',null,150),
('SEDG','G4.1','Anti-corruption','Confirmed incidents of corruption','Number and nature of confirmed corruption incidents.','esg:GV-CORRUPTION',null,160),
('SEDG','G4.2','Anti-corruption','Anti-corruption training','Number and percentage of employees trained on anti-bribery and anti-corruption.','esg:GV-ANTICORR-TRAINED',null,170);

-- Disclosures that ask for a breakdown CarbonHub does not collect yet stay "partial" until a written answer marked ready covers it.
alter table framework_disclosures add column data_gap boolean not null default false;
update framework_disclosures set data_gap = true where note like '%not collected yet%';

-- ===== supabase/migrations/0012_step4_targets_initiatives.sql
-- Step 4: reduction targets and initiatives.
-- Progress is worked out from APPROVED emissions only. Forecasts are calculated on the fly and always labelled as forecasts; none are stored.
-- Initiative savings are estimates entered by people, shown as estimates, and never added to or subtracted from the inventory.

create table targets (id uuid primary key default gen_random_uuid(), org_id uuid not null references organisations on delete cascade,
  name text not null check (length(trim(name)) > 0),
  scopes text not null check (scopes in ('1','2','3','1+2','1+2+3')),
  scope2_basis text not null default 'location' check (scope2_basis in ('location','market')),
  metric text not null default 'absolute' check (metric in ('absolute','per_employee','per_revenue')),
  base_period_id uuid not null references reporting_periods, target_year int not null check (target_year between 2000 and 2100),
  reduction_pct numeric not null check (reduction_pct > 0 and reduction_pct <= 100),
  status text not null default 'active' check (status in ('draft','active','achieved','retired')), description text,
  created_by uuid default auth.uid(), created_at timestamptz default now(), updated_at timestamptz default now());
create index ix_targets_org on targets (org_id);

create table initiatives (id uuid primary key default gen_random_uuid(), org_id uuid not null references organisations on delete cascade,
  target_id uuid references targets, facility_id uuid references facilities, name text not null check (length(trim(name)) > 0), description text,
  category text not null check (category in ('energy_efficiency','renewable_energy','fuel_switch','travel_commuting','waste','water','process','other')),
  scope int check (scope in (1,2,3)), owner text, status text not null default 'planned' check (status in ('idea','planned','in_progress','completed','cancelled')),
  start_date date, end_date date, capex numeric check (capex >= 0), annual_cost_saving numeric, expected_reduction_t numeric check (expected_reduction_t >= 0),
  actual_reduction_t numeric check (actual_reduction_t >= 0), actual_basis text,
  created_by uuid default auth.uid(), created_at timestamptz default now(), updated_at timestamptz default now(),
  check (end_date is null or start_date is null or end_date >= start_date));
create index ix_init_org on initiatives (org_id);

alter table targets enable row level security; alter table initiatives enable row level security;
create policy tg_read on targets for select using (has_org(org_id));
create policy tg_ins on targets for insert with check (is_org_manager(org_id));
create policy tg_upd on targets for update using (is_org_manager(org_id)) with check (is_org_manager(org_id));
create policy in_read on initiatives for select using (has_org(org_id));
create policy in_ins on initiatives for insert with check (is_org_manager(org_id));
create policy in_upd on initiatives for update using (is_org_manager(org_id)) with check (is_org_manager(org_id));
-- No delete policies: targets are retired and initiatives cancelled, so the history stays.

create or replace function guard_target() returns trigger language plpgsql as $$
declare p reporting_periods;
begin
  select * into p from reporting_periods where id = new.base_period_id;
  if p.org_id is distinct from new.org_id then raise exception 'The base period belongs to another organisation'; end if;
  if new.target_year <= extract(year from p.start_date) then raise exception 'The target year must be after the base year'; end if;
  if tg_op = 'UPDATE' and new.org_id <> old.org_id then raise exception 'A target cannot move to another organisation'; end if;
  -- Once active, the promise itself is fixed: change it by retiring the target and setting a new one (keeps the record honest).
  if tg_op = 'UPDATE' and old.status <> 'draft' and (new.scopes, new.scope2_basis, new.metric, new.base_period_id, new.target_year, new.reduction_pct) is distinct from (old.scopes, old.scope2_basis, old.metric, old.base_period_id, old.target_year, old.reduction_pct)
    then raise exception 'An active target cannot be changed. Retire it and set a new target instead.'; end if;
  if tg_op = 'UPDATE' and old.status = 'retired' and new.status <> 'retired' then raise exception 'A retired target cannot be reactivated'; end if;
  new.updated_at := now(); return new;
end $$;
create trigger trg_guard_target before insert or update on targets for each row execute function guard_target();

create or replace function guard_initiative() returns trigger language plpgsql as $$
begin
  if new.target_id is not null and (select org_id from targets where id = new.target_id) is distinct from new.org_id then raise exception 'The target belongs to another organisation'; end if;
  if new.facility_id is not null and (select org_id from facilities where id = new.facility_id) is distinct from new.org_id then raise exception 'The facility belongs to another organisation'; end if;
  if tg_op = 'UPDATE' and new.org_id <> old.org_id then raise exception 'An initiative cannot move to another organisation'; end if;
  if new.actual_reduction_t is not null and new.status <> 'completed' then raise exception 'An actual reduction can only be recorded for a completed initiative'; end if;
  if new.actual_reduction_t is not null and length(trim(coalesce(new.actual_basis, ''))) = 0 then raise exception 'Explain how the actual reduction was measured'; end if;
  if new.status = 'completed' and new.end_date is null then raise exception 'A completed initiative needs an end date'; end if;
  new.updated_at := now(); return new;
end $$;
create trigger trg_guard_initiative before insert or update on initiatives for each row execute function guard_initiative();

create trigger trg_audit after insert or update or delete on targets for each row execute function log_change();
create trigger trg_audit after insert or update or delete on initiatives for each row execute function log_change();
do $$ declare t text; begin foreach t in array array['targets','initiatives'] loop
  execute format('create policy api_only on %I as restrictive for all using (not is_direct_data_api()) with check (not is_direct_data_api())', t);
  execute format('create trigger trg_api_only before insert or update or delete on %I for each row execute function deny_direct_data_api()', t);
end loop; end $$;

-- Framework disclosures that targets and initiatives now fill (step 3 catalogue).
alter table framework_disclosures drop constraint framework_disclosures_source_check;
alter table framework_disclosures add constraint framework_disclosures_source_check check (source ~ '^(carbon|esg|derived|energy|initiatives):[A-Za-z0-9_,:-]+$' or source in ('narrative','targets'));
update framework_disclosures set source = 'initiatives:all', note = 'Filled from completed initiatives with a measured reduction that ended in the period; a written answer can explain more.' where framework = 'GRI' and code = '305-5';
update framework_disclosures set source = 'targets', note = 'Filled from the targets on the Targets page; add the written context (method, milestones).' where framework = 'IFRS' and code = 'S2 Targets';
insert into framework_disclosures (framework, code, topic, title, requirement, source, note, sort) values
('SEDG','E1.3','Emissions','Scope 1 reductions from initiatives','Scope 1 GHG reductions from reduction initiatives, in tCO2e.','initiatives:1',null,15),
('SEDG','E1.4','Emissions','Scope 2 reductions from initiatives','Scope 2 GHG reductions from reduction initiatives, in tCO2e.','initiatives:2',null,25),
('SEDG','E1.6','Emissions','Scope 3 reductions from initiatives','Scope 3 GHG reductions from reduction initiatives, in tCO2e.','initiatives:3',null,35);

-- ===== Published factor library (from scripts/preview-seed.sql, without the preview sign-ins)
-- Malaysia grid emission factors: Energy Commission (Suruhanjaya Tenaga), "Grid Emission Factor (GEF) in Malaysia, 2022-2024 (Provisional)", published 23 Feb 2026.
-- Generation-weighted average grid factors, Gg CO2e/GWh (= kgCO2e/kWh). 2024 is the latest published year.
with f as (insert into emission_factors(code,category,activity_type,geography,unit,gas_coverage,source_org,source_publication,is_illustrative,source_url)
  select 'ST-GEF-'||g, 'scope2_electricity', 'electricity', g, 'kWh', 'CO2e', 'Energy Commission (Suruhanjaya Tenaga), Malaysia',
    'Grid Emission Factor (GEF) in Malaysia, 2022-2024 (Provisional), published 23 Feb 2026', false, 'https://myenergystats.st.gov.my/documents/d/guest/grid-emission-factor-gef-in-malaysia-2022-2024-provisional-'
  from (values ('MY-PEN'),('MY-SAB'),('MY-SAR')) v(g) returning id, geography)
insert into emission_factor_versions(factor_id,version,value,effective_year,publication_year,methodology)
select f.id, row_number() over (partition by f.id order by v.y), v.val, v.y, 2026, 'Average grid emission factor for '||v.y||' ('||v.region||'), provisional, as published by the Energy Commission. Location-based Scope 2.'
from f join (values ('MY-PEN',2022,0.769,'Peninsular Malaysia'),('MY-PEN',2023,0.760,'Peninsular Malaysia'),('MY-PEN',2024,0.740,'Peninsular Malaysia'),
  ('MY-SAB',2022,0.531,'Sabah'),('MY-SAB',2023,0.545,'Sabah'),('MY-SAB',2024,0.539,'Sabah'),('MY-SAR',2022,0.199,'Sarawak'),('MY-SAR',2023,0.206,'Sarawak'),('MY-SAR',2024,0.199,'Sarawak')) v(g,y,val,region) on v.g = f.geography;

-- Refrigerant global warming potentials: IPCC Sixth Assessment Report (AR6, 2021), Working Group I, Chapter 7, Table 7.SM.7 (100-year GWP).
-- R-410A is a 50/50 blend by mass of HFC-32 (771) and HFC-125 (3,740): 0.5 x 771 + 0.5 x 3,740 = 2,255.5.
with f as (insert into emission_factors(code,category,activity_type,unit,gas_coverage,source_org,source_publication,is_illustrative,source_url)
  select 'IPCC-AR6-'||upper(replace(t,'-','')), 'scope1_fugitive', t, 'kg', 'CO2e', 'IPCC', 'Sixth Assessment Report (AR6), WG I, Chapter 7, Table 7.SM.7, 100-year GWP (2021)', false, 'https://www.ipcc.ch/report/ar6/wg1/chapter/chapter-7/'
  from (values ('R-32'),('R-134a'),('R-410A')) v(t) returning id, activity_type)
insert into emission_factor_versions(factor_id,version,value,effective_year,publication_year,methodology)
select f.id, 1, v.val, 2021, 2021, v.m from f join (values ('R-32',771,'HFC-32 GWP-100 (AR6): kgCO2e per kg released'),('R-134a',1530,'HFC-134a GWP-100 (AR6): kgCO2e per kg released'),
  ('R-410A',2255.5,'R-410A = 50% HFC-32 (771) + 50% HFC-125 (3,740) by mass, GWP-100 (AR6): kgCO2e per kg released')) v(t,val,m) on v.t = f.activity_type;

commit;
