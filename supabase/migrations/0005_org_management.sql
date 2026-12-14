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
