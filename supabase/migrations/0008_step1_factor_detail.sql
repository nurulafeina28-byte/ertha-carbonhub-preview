-- Step 1 (ASUENE-inspired roadmap): sharper carbon accounting.
-- Adds an optional per-gas breakdown (CO2, CH4, N2O) and the GWP set used to each factor version, and a source link to each factor.
-- Nothing existing changes: all new columns are nullable, existing versions keep their single CO2e value, and versions stay immutable
-- (trg_immut from 0002 still forbids update/delete). No new tables, so the Data API lockout from 0007 already covers everything here.

alter table emission_factor_versions
  add column if not exists co2 numeric,
  add column if not exists ch4 numeric,
  add column if not exists n2o numeric,
  add column if not exists gwp_version text;

alter table emission_factor_versions
  add constraint efv_gases_nonneg check (coalesce(co2, 0) >= 0 and coalesce(ch4, 0) >= 0 and coalesce(n2o, 0) >= 0),
  add constraint efv_gwp_valid check (gwp_version is null or gwp_version in ('AR5', 'AR6')),
  -- A gas split always names its GWP set, and a GWP set is only stored with a gas split.
  add constraint efv_gases_need_gwp check ((co2 is null and ch4 is null and n2o is null) = (gwp_version is null)),
  -- The CO2e value used in calculations must equal the gas split combined with the stated GWP-100 values
  -- (AR5: CH4 28, N2O 265; AR6: CH4 27.9, N2O 273, as in lib/engine/calc.ts). Tolerance: rounding to 6 decimals.
  add constraint efv_gases_match_value check (gwp_version is null or abs(value - (coalesce(co2, 0)
      + coalesce(ch4, 0) * case gwp_version when 'AR5' then 28 else 27.9 end
      + coalesce(n2o, 0) * case gwp_version when 'AR5' then 265 else 273 end)) <= 0.000001);

alter table emission_factors
  add column if not exists source_url text;
alter table emission_factors
  add constraint ef_source_url_http check (source_url is null or source_url ~* '^https?://[^\s]+$');
