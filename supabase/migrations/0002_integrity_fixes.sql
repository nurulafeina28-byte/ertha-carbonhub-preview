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
