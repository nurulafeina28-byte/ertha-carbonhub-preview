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
