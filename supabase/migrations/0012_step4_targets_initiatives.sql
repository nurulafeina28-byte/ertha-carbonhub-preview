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
