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
