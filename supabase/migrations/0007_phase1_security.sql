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
