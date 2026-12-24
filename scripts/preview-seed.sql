-- PREVIEW SEED: sign-in accounts and the shared emission factor library from PUBLISHED sources only. No sample companies, no placeholder factors.
-- The company's own data and factors are loaded afterwards by scripts/company/company-data.ts. (Tests and local development still use seed-dev.sql.)
grant usage on schema public, auth to authenticated; grant all on all tables in schema public to authenticated; grant all on all sequences in schema public to authenticated; grant execute on all functions in schema public to authenticated;
insert into auth.users(id,email) select ('00000000-0000-0000-0000-00000000000'||n)::uuid, 'demo'||n||'@example.invalid' from generate_series(1,8) n;
update profiles p set full_name = v.l from (values ('00000000-0000-0000-0000-000000000001','Ertha Super Admin'),('00000000-0000-0000-0000-000000000002','Ertha Consultant'),('00000000-0000-0000-0000-000000000003','Company Client Admin'),('00000000-0000-0000-0000-000000000004','Company Data Owner'),('00000000-0000-0000-0000-000000000005','Company Management'),('00000000-0000-0000-0000-000000000006','Demo Company Client Admin'),('00000000-0000-0000-0000-000000000007','Demo Company Data Owner'),('00000000-0000-0000-0000-000000000008','Demo Company Management')) v(i,l) where p.id = v.i::uuid;
insert into platform_roles values ('00000000-0000-0000-0000-000000000001','super_admin');

-- Malaysia grid emission factors: Energy Commission (Suruhanjaya Tenaga), "Grid Emission Factor (GEF) in Malaysia, 2022-2024 (Provisional)", published 23 Feb 2026.
-- Generation-weighted average grid factors, Gg CO2e/GWh (= kgCO2e/kWh). 2024 is the latest published year.
with f as (insert into emission_factors(code,category,activity_type,geography,unit,gas_coverage,source_org,source_publication,is_illustrative,source_url)
  select 'ST-GEF-'||g, 'scope2_electricity', 'electricity', g, 'kWh', 'CO2e', 'Energy Commission (Suruhanjaya Tenaga), Malaysia',
    'Grid Emission Factor (GEF) in Malaysia, 2022-2024 (Provisional), published 23 Feb 2026', false, 'https://myenergystats.st.gov.my/documents/d/guest/grid-emission-factor-gef-in-malaysia-2022-2024-provisional-'
  from (values ('MY-PEN'),('MY-SAB'),('MY-SAR')) v(g) returning id, geography)
insert into emission_factor_versions(factor_id,version,value,effective_year,publication_year,methodology)
select f.id, row_number() over (partition by f.id order by v.y), v.val, v.y, 2026, 'Average grid emission factor for '||v.y||' ('||v.region||'), provisional, as published by the Energy Commission. Location-based Scope 2.'
from f join (values ('MY-PEN',2022,0.769,'Peninsular Malaysia'),('MY-PEN',2023,0.760,'Peninsular Malaysia'),('MY-PEN',2024,0.740,'Peninsular Malaysia'),
  ('MY-SAB',2022,0.531,'Sabah'),('MY-SAB',2023,0.545,'Sabah'),('MY-SAB',2024,0.539,'Sabah'),('MY-SAR',2022,0.199,'Sarawak'),('MY-SAR',2023,0.206,'Sarawak'),('MY-SAR',2024,0.199,'Sarawak')) v(g,y,val,region) on v.g = f.geography;

-- Refrigerant global warming potentials: IPCC Sixth Assessment Report (AR6, 2021), Working Group I, Chapter 7, Table 7.SM.7 (100-year GWP).
-- R-410A is a 50/50 blend by mass of HFC-32 (771) and HFC-125 (3,740): 0.5 x 771 + 0.5 x 3,740 = 2,255.5.
with f as (insert into emission_factors(code,category,activity_type,unit,gas_coverage,source_org,source_publication,is_illustrative,source_url)
  select 'IPCC-AR6-'||upper(replace(t,'-','')), 'scope1_fugitive', t, 'kg', 'CO2e', 'IPCC', 'Sixth Assessment Report (AR6), WG I, Chapter 7, Table 7.SM.7, 100-year GWP (2021)', false, 'https://www.ipcc.ch/report/ar6/wg1/chapter/chapter-7/'
  from (values ('R-32'),('R-134a'),('R-410A')) v(t) returning id, activity_type)
insert into emission_factor_versions(factor_id,version,value,effective_year,publication_year,methodology)
select f.id, 1, v.val, 2021, 2021, v.m from f join (values ('R-32',771,'HFC-32 GWP-100 (AR6): kgCO2e per kg released'),('R-134a',1530,'HFC-134a GWP-100 (AR6): kgCO2e per kg released'),
  ('R-410A',2255.5,'R-410A = 50% HFC-32 (771) + 50% HFC-125 (3,740) by mass, GWP-100 (AR6): kgCO2e per kg released')) v(t,val,m) on v.t = f.activity_type;
