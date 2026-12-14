-- ILLUSTRATIVE DEMO DATA. Factor values are PLACEHOLDERS, not official factors. Replace with verified DEFRA/IPCC/Malaysian sources before any real use.
grant usage on schema public, auth to authenticated; grant all on all tables in schema public to authenticated; grant all on all sequences in schema public to authenticated; grant execute on all functions in schema public to authenticated;
insert into auth.users(id,email) select ('00000000-0000-0000-0000-00000000000'||n)::uuid, 'demo'||n||'@example.invalid' from generate_series(1,6) n;
update profiles p set full_name = v.l from (values ('00000000-0000-0000-0000-000000000001','Ertha Super Admin'),('00000000-0000-0000-0000-000000000002','Ertha Consultant (assigned: ABC)'),('00000000-0000-0000-0000-000000000003','ABC Client Admin'),('00000000-0000-0000-0000-000000000004','ABC Data Owner'),('00000000-0000-0000-0000-000000000005','ABC Management'),('00000000-0000-0000-0000-000000000006','Other Client Data Owner')) v(i,l) where p.id = v.i::uuid;
insert into platform_roles values ('00000000-0000-0000-0000-000000000001','super_admin');
insert into organisations(id,name,country,is_demo) values ('aaaaaaaa-0000-0000-0000-000000000000','ABC Manufacturing Sdn. Bhd. (ILLUSTRATIVE DEMO)','MY',true),('bbbbbbbb-0000-0000-0000-000000000000','Other Client (ILLUSTRATIVE DEMO)','MY',true);
insert into memberships values ('00000000-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-000000000000','consultant'),('00000000-0000-0000-0000-000000000003','aaaaaaaa-0000-0000-0000-000000000000','client_admin'),('00000000-0000-0000-0000-000000000004','aaaaaaaa-0000-0000-0000-000000000000','client_data_owner'),('00000000-0000-0000-0000-000000000005','aaaaaaaa-0000-0000-0000-000000000000','client_management'),('00000000-0000-0000-0000-000000000006','bbbbbbbb-0000-0000-0000-000000000000','client_data_owner');
insert into facilities(id,org_id,name) values ('fac1fac1-0000-0000-0000-000000000000','aaaaaaaa-0000-0000-0000-000000000000','Plant 1'),('fac2fac2-0000-0000-0000-000000000000','aaaaaaaa-0000-0000-0000-000000000000','Plant 2'),('fac3fac3-0000-0000-0000-000000000000','bbbbbbbb-0000-0000-0000-000000000000','Other HQ');
insert into departments(org_id,name) values ('aaaaaaaa-0000-0000-0000-000000000000','Production'),('aaaaaaaa-0000-0000-0000-000000000000','Logistics'),('aaaaaaaa-0000-0000-0000-000000000000','Facilities'),('bbbbbbbb-0000-0000-0000-000000000000','Ops');
insert into reporting_periods(id,org_id,label,start_date,end_date) values ('a1a1a1a1-0000-0000-0000-000000000000','aaaaaaaa-0000-0000-0000-000000000000','FY2025','2025-01-01','2025-12-31'),('b1b1b1b1-0000-0000-0000-000000000000','bbbbbbbb-0000-0000-0000-000000000000','FY2025','2025-01-01','2025-12-31');
with f as (insert into emission_factors(code,category,activity_type,unit,gas_coverage,source_org,source_publication,is_illustrative) values
 ('ILL-S-DIESEL','scope1_stationary','diesel','L','CO2e','ILLUSTRATIVE','Placeholder, not an official factor',true),
 ('ILL-S-PETROL','scope1_stationary','petrol','L','CO2e','ILLUSTRATIVE','Placeholder, not an official factor',true),
 ('ILL-S-NG','scope1_stationary','natural_gas','m3','CO2e','ILLUSTRATIVE','Placeholder, not an official factor',true),
 ('ILL-S-LPG','scope1_stationary','lpg','kg','CO2e','ILLUSTRATIVE','Placeholder, not an official factor',true),
 ('ILL-M-DIESEL','scope1_mobile','diesel','L','CO2e','ILLUSTRATIVE','Placeholder, not an official factor',true),
 ('ILL-M-PETROL','scope1_mobile','petrol','L','CO2e','ILLUSTRATIVE','Placeholder, not an official factor',true),
 ('ILL-F-R410A','scope1_fugitive','R-410A','kg','CO2e','ILLUSTRATIVE','Placeholder GWP, verify against IPCC AR',true),
 ('ILL-F-R32','scope1_fugitive','R-32','kg','CO2e','ILLUSTRATIVE','Placeholder GWP, verify against IPCC AR',true),
 ('ILL-F-R134A','scope1_fugitive','R-134a','kg','CO2e','ILLUSTRATIVE','Placeholder GWP, verify against IPCC AR',true) returning id, code)
insert into emission_factor_versions(factor_id,version,value,effective_year,publication_year,methodology)
select id, 1, case code when 'ILL-S-DIESEL' then 2.7 when 'ILL-M-DIESEL' then 2.7 when 'ILL-S-PETROL' then 2.3 when 'ILL-M-PETROL' then 2.3 when 'ILL-S-NG' then 2.0 when 'ILL-S-LPG' then 3.0
  when 'ILL-F-R410A' then 1924 when 'ILL-F-R32' then 677 else 1300 end, 2025, 2025, 'kgCO2e per unit (illustrative)' from f;

-- Scope 2 and Scope 3 ILLUSTRATIVE PLACEHOLDER factors (obviously round numbers, NOT official values). Replace with verified sources.
with f as (insert into emission_factors(code,category,activity_type,geography,unit,gas_coverage,source_org,source_publication,is_illustrative)
 select 'ILL-'||upper(replace(cat,'_','-'))||'-'||upper(replace(typ,'_','-'))||coalesce('-'||geo,''), cat, typ, geo, unit, 'CO2e', 'ILLUSTRATIVE', 'Placeholder, not an official factor', true
 from (values
  ('scope2_electricity','electricity','MY-PEN','kWh',0.5),('scope2_electricity','electricity','MY-SAB','kWh',0.6),('scope2_electricity','electricity','MY-SAR','kWh',0.4),('scope2_residual_mix','electricity','MY-PEN','kWh',0.6),
  ('scope2_steam','steam',null,'GJ',70),('scope2_heating','heating',null,'GJ',60),('scope2_cooling','cooling',null,'kWh',0.3),
  ('scope3_cat1','goods_general_spend',null,'MYR',0.4),('scope3_cat2','capital_goods_spend',null,'MYR',0.3),('scope3_cat3','diesel_upstream',null,'L',0.6),('scope3_cat3','electricity_tnd_losses',null,'kWh',0.05),
  ('scope3_cat4','road_freight',null,'tkm',0.1),('scope3_cat4','freight_spend',null,'MYR',0.2),('scope3_cat5','waste_landfill',null,'kg',0.5),('scope3_cat5','waste_recycled',null,'kg',0.02),('scope3_cat5','waste_incinerated',null,'kg',0.9),('scope3_cat5','wastewater',null,'m3',0.7),
  ('scope3_cat6','air_short_haul',null,'pkm',0.15),('scope3_cat6','air_long_haul',null,'pkm',0.12),('scope3_cat6','rail',null,'pkm',0.04),('scope3_cat6','taxi',null,'km',0.2),('scope3_cat6','ride_hailing',null,'km',0.18),('scope3_cat6','rental_car',null,'km',0.17),('scope3_cat6','hotel_night',null,'night',20),
  ('scope3_cat7','car_petrol',null,'pkm',0.2),('scope3_cat7','motorcycle',null,'pkm',0.1),('scope3_cat7','bus',null,'pkm',0.1),('scope3_cat7','rail_commuter',null,'pkm',0.04),('scope3_cat7','carpool',null,'pkm',0.1),('scope3_cat7','remote_working_day',null,'unit',2),
  ('scope3_cat8','leased_asset_spend',null,'MYR',0.35),('scope3_cat9','downstream_freight',null,'tkm',0.1),('scope3_cat10','processing_spend',null,'MYR',0.45),('scope3_cat11','use_phase_electricity',null,'kWh',0.5),
  ('scope3_cat12','eol_landfill',null,'kg',0.5),('scope3_cat13','leased_out_spend',null,'MYR',0.3),('scope3_cat14','franchise_spend',null,'MYR',0.3),('scope3_cat15','investment_spend',null,'MYR',0.2)
 ) v(cat,typ,geo,unit,val) returning id, category, activity_type, geography)
insert into emission_factor_versions(factor_id,version,value,effective_year,publication_year,methodology)
select f.id, 1, v.val, 2025, 2025, 'Illustrative placeholder value for demonstration only' from f join (values
  ('scope2_electricity','electricity','MY-PEN',0.5),('scope2_electricity','electricity','MY-SAB',0.6),('scope2_electricity','electricity','MY-SAR',0.4),('scope2_residual_mix','electricity','MY-PEN',0.6),
  ('scope2_steam','steam',null,70),('scope2_heating','heating',null,60),('scope2_cooling','cooling',null,0.3),
  ('scope3_cat1','goods_general_spend',null,0.4),('scope3_cat2','capital_goods_spend',null,0.3),('scope3_cat3','diesel_upstream',null,0.6),('scope3_cat3','electricity_tnd_losses',null,0.05),
  ('scope3_cat4','road_freight',null,0.1),('scope3_cat4','freight_spend',null,0.2),('scope3_cat5','waste_landfill',null,0.5),('scope3_cat5','waste_recycled',null,0.02),('scope3_cat5','waste_incinerated',null,0.9),('scope3_cat5','wastewater',null,0.7),
  ('scope3_cat6','air_short_haul',null,0.15),('scope3_cat6','air_long_haul',null,0.12),('scope3_cat6','rail',null,0.04),('scope3_cat6','taxi',null,0.2),('scope3_cat6','ride_hailing',null,0.18),('scope3_cat6','rental_car',null,0.17),('scope3_cat6','hotel_night',null,20),
  ('scope3_cat7','car_petrol',null,0.2),('scope3_cat7','motorcycle',null,0.1),('scope3_cat7','bus',null,0.1),('scope3_cat7','rail_commuter',null,0.04),('scope3_cat7','carpool',null,0.1),('scope3_cat7','remote_working_day',null,2),
  ('scope3_cat8','leased_asset_spend',null,0.35),('scope3_cat9','downstream_freight',null,0.1),('scope3_cat10','processing_spend',null,0.45),('scope3_cat11','use_phase_electricity',null,0.5),
  ('scope3_cat12','eol_landfill',null,0.5),('scope3_cat13','leased_out_spend',null,0.3),('scope3_cat14','franchise_spend',null,0.3),('scope3_cat15','investment_spend',null,0.2)
) v(cat,typ,geo,val) on v.cat=f.category and v.typ=f.activity_type and v.geo is not distinct from f.geography;
update facilities set grid_region='MY-PEN' where name in ('Plant 1','Other HQ'); update facilities set grid_region='MY-SAB' where name='Plant 2';
