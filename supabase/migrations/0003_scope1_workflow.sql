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
