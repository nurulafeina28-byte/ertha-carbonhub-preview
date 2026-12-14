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
