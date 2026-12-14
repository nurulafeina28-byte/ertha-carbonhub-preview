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
