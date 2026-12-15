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
