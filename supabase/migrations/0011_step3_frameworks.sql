-- Step 3: reporting frameworks (GRI, Bursa Malaysia, IFRS S1/S2 under Malaysia's NSRF, SEDG).
-- A disclosure is either filled from APPROVED data (carbon inventory or ESG indicators) or answered in writing.
-- CarbonHub shows how complete each disclosure is. It never states that a client complies with a framework.

-- 1. Disclosure catalogue. source: carbon:<key> | esg:<CODE,CODE> | derived:<key> | energy:total | narrative.
create table framework_disclosures (id uuid primary key default gen_random_uuid(),
  framework text not null check (framework in ('GRI','BURSA','IFRS','SEDG')), code text not null, topic text not null, title text not null,
  requirement text not null, source text not null check (source ~ '^(carbon|esg|derived|energy):[A-Za-z0-9_,:-]+$' or source = 'narrative'),
  note text, sort int not null default 100, active boolean not null default true, created_at timestamptz default now(), unique (framework, code));
-- 2. Frameworks each client reports against.
create table org_frameworks (org_id uuid not null references organisations on delete cascade, framework text not null check (framework in ('GRI','BURSA','IFRS','SEDG')),
  active boolean not null default true, updated_at timestamptz default now(), primary key (org_id, framework));
-- 3. Written answers and notes, per client, period and disclosure.
create table disclosure_responses (id uuid primary key default gen_random_uuid(), org_id uuid not null references organisations on delete cascade,
  period_id uuid not null references reporting_periods on delete cascade, disclosure_id uuid not null references framework_disclosures,
  response text not null default '' check (length(response) <= 20000), status text not null default 'draft' check (status in ('draft','ready')),
  updated_by uuid default auth.uid(), updated_at timestamptz default now(), unique (org_id, period_id, disclosure_id));
create index ix_resp_period on disclosure_responses (period_id);

alter table framework_disclosures enable row level security; alter table org_frameworks enable row level security; alter table disclosure_responses enable row level security;
create policy fd_read on framework_disclosures for select using (auth.uid() is not null);
create policy fd_write on framework_disclosures for all using (is_super()) with check (is_super());
create policy of_read on org_frameworks for select using (has_org(org_id));
create policy of_ins on org_frameworks for insert with check (is_org_manager(org_id));
create policy of_upd on org_frameworks for update using (is_org_manager(org_id)) with check (is_org_manager(org_id));
create policy dr_read on disclosure_responses for select using (has_org(org_id));
create policy dr_ins on disclosure_responses for insert with check (is_org_manager(org_id));
create policy dr_upd on disclosure_responses for update using (is_org_manager(org_id)) with check (is_org_manager(org_id));
-- No delete policies: answers are cleared, not deleted, so the audit trail stays complete.

-- The period must belong to the same client, and closed periods are locked for written answers too.
create or replace function guard_disclosure_response() returns trigger language plpgsql as $$
declare p reporting_periods;
begin
  select * into p from reporting_periods where id = new.period_id;
  if p.org_id is distinct from new.org_id then raise exception 'The reporting period belongs to another organisation'; end if;
  if tg_op = 'UPDATE' and (new.org_id, new.period_id, new.disclosure_id) is distinct from (old.org_id, old.period_id, old.disclosure_id) then raise exception 'An answer cannot be moved to another client, period or disclosure'; end if;
  if p.status = 'closed' then raise exception 'The reporting period is closed. Reopen the period before changing its disclosures.'; end if;
  if new.status = 'ready' and length(trim(new.response)) = 0 then raise exception 'An empty answer cannot be marked ready'; end if;
  new.updated_by := auth.uid(); new.updated_at := now(); return new;
end $$;
create trigger trg_guard_response before insert or update on disclosure_responses for each row execute function guard_disclosure_response();

create trigger trg_audit after insert or update or delete on framework_disclosures for each row execute function log_change();
create trigger trg_audit after insert or update or delete on org_frameworks for each row execute function log_change();
create trigger trg_audit after insert or update or delete on disclosure_responses for each row execute function log_change();
do $$ declare t text; begin foreach t in array array['framework_disclosures','org_frameworks','disclosure_responses'] loop
  execute format('create policy api_only on %I as restrictive for all using (not is_direct_data_api()) with check (not is_direct_data_api())', t);
  execute format('create trigger trg_api_only before insert or update or delete on %I for each row execute function deny_direct_data_api()', t);
end loop; end $$;

-- 4. Starter catalogue. Wording is a short summary of each requirement; always read the full standard before publishing.
insert into framework_disclosures (framework, code, topic, title, requirement, source, note, sort) values
-- GRI Standards
('GRI','2-7','General','Employees','Total number of employees, with a breakdown by gender.','esg:PE-HEADCOUNT,PE-FEMALE',null,10),
('GRI','2-9','Governance','Governance structure and composition','Structure and composition of the highest governance body.','esg:GV-BOARD-INDEP,DV-WOMEN-BOARD','Add a written description of the board and its committees.',20),
('GRI','205-2','Anti-corruption','Communication and training on anti-corruption','Employees who received anti-corruption training.','esg:GV-ANTICORR-TRAINED',null,30),
('GRI','205-3','Anti-corruption','Confirmed incidents of corruption','Number and nature of confirmed incidents of corruption and actions taken.','esg:GV-CORRUPTION',null,40),
('GRI','302-1','Energy','Energy consumption within the organisation','Total energy consumption, including fuel, electricity and self-generated renewable electricity.','energy:total',null,50),
('GRI','303-3','Water','Water withdrawal','Total water withdrawal by source.','derived:water_withdrawn_m3',null,60),
('GRI','303-4','Water','Water discharge','Total water discharge.','esg:WA-DISCHARGE',null,70),
('GRI','303-5','Water','Water consumption','Total water consumption (withdrawal minus discharge).','derived:water_consumed_m3',null,80),
('GRI','305-1','Emissions','Direct (Scope 1) GHG emissions','Gross direct (Scope 1) GHG emissions in tonnes of CO2 equivalent.','carbon:scope1',null,90),
('GRI','305-2','Emissions','Energy indirect (Scope 2) GHG emissions','Gross location-based and, if applicable, market-based Scope 2 GHG emissions.','carbon:scope2',null,100),
('GRI','305-3','Emissions','Other indirect (Scope 3) GHG emissions','Gross other indirect (Scope 3) GHG emissions and the categories included.','carbon:scope3',null,110),
('GRI','305-4','Emissions','GHG emissions intensity','GHG emissions intensity ratio and the denominator chosen.','carbon:intensity',null,120),
('GRI','305-5','Emissions','Reduction of GHG emissions','GHG emissions reduced as a direct result of reduction initiatives.','narrative','Targets and initiatives arrive in step 4; until then describe reductions in writing.',130),
('GRI','306-3','Waste','Waste generated','Total weight of waste generated.','derived:waste_generated_t',null,140),
('GRI','306-4','Waste','Waste diverted from disposal','Total weight of waste diverted from disposal (recycled, composted).','derived:waste_diverted_t',null,150),
('GRI','306-5','Waste','Waste directed to disposal','Total weight of waste directed to disposal (landfill, incineration).','esg:WS-LANDFILL,WS-INCINERATED',null,160),
('GRI','401-1','Employment','New employee hires and employee turnover','Number of new hires and employee turnover during the period.','esg:PE-NEW-HIRES,PE-LEAVERS',null,170),
('GRI','403-9','Health and safety','Work-related injuries','Fatalities, recordable injuries, hours worked and injury rates.','esg:SA-FATALITIES,SA-RECORDABLE,SA-LTI,SA-HOURS-WORKED',null,180),
('GRI','404-1','Training','Average hours of training per employee','Average hours of training per employee during the period.','derived:training_hours_per_employee',null,190),
('GRI','405-1','Diversity','Diversity of governance bodies and employees','Percentage of individuals in governance bodies and employees by gender.','esg:DV-WOMEN-BOARD,DV-WOMEN-MGMT,PE-FEMALE','Age-group breakdowns are not collected yet; add them in writing.',200),
-- Bursa Malaysia common sustainability matters (Main Market)
('BURSA','C1(a)','Anti-corruption','Employees trained on anti-corruption','Percentage of employees who have received training on anti-corruption, by employee category.','esg:GV-ANTICORR-TRAINED','Breakdown by employee category is not collected yet.',10),
('BURSA','C1(c)','Anti-corruption','Confirmed incidents of corruption','Confirmed incidents of corruption and action taken.','esg:GV-CORRUPTION',null,20),
('BURSA','C2(a)','Community','Community investment','Total amount invested in the community.','esg:CO-INVESTMENT',null,30),
('BURSA','C3(a)','Diversity','Employees by gender and age group','Percentage of employees by gender and age group, for each employee category.','esg:PE-FEMALE,PE-HEADCOUNT','Age groups and employee categories are not collected yet.',40),
('BURSA','C3(b)','Diversity','Directors by gender and age group','Percentage of directors by gender and age group.','esg:DV-WOMEN-BOARD','Age groups are not collected yet.',50),
('BURSA','C4(a)','Energy','Total energy consumption','Total energy consumption, in megawatt-hours.','energy:total',null,60),
('BURSA','C5(a)','Health and safety','Work-related fatalities','Number of work-related fatalities.','esg:SA-FATALITIES',null,70),
('BURSA','C5(b)','Health and safety','Lost time incident rate','Lost time incident rate (LTIR).','derived:ltifr_per_million_hours','CarbonHub uses lost-time injuries x 1,000,000 / hours worked; state the multiplier you report.',80),
('BURSA','C5(c)','Health and safety','Employees trained on health and safety','Number of employees trained on health and safety standards.','narrative',null,90),
('BURSA','C6(a)','Labour','Training hours','Total hours of training by employee category.','esg:TR-HOURS','Breakdown by employee category is not collected yet.',100),
('BURSA','C6(c)','Labour','Employee turnover','Total number of employee turnover by employee category.','esg:PE-LEAVERS',null,110),
('BURSA','C7(a)','Supply chain','Spending on local suppliers','Proportion of spending on local suppliers.','narrative','Supplier data arrives in step 6.',120),
('BURSA','C8(a)','Data privacy','Customer privacy complaints','Number of substantiated complaints concerning breaches of customer privacy and losses of customer data.','narrative',null,130),
('BURSA','C9(a)','Water','Total water used','Total volume of water used, in megalitres.','derived:water_withdrawn_m3','1 megalitre = 1,000 m3.',140),
('BURSA','C10(a)','Waste','Waste generated, diverted and disposed','Total waste generated, with the amounts diverted from disposal and directed to disposal.','derived:waste_generated_t,waste_diverted_t',null,150),
('BURSA','C11(a)','Emissions','Scope 1 emissions','Scope 1 emissions in tonnes of CO2e.','carbon:scope1',null,160),
('BURSA','C11(b)','Emissions','Scope 2 emissions','Scope 2 emissions in tonnes of CO2e.','carbon:scope2',null,170),
('BURSA','C11(c)','Emissions','Scope 3 emissions','Scope 3 emissions in tonnes of CO2e, at least business travel and employee commuting.','carbon:scope3:cat6,cat7',null,180),
-- IFRS S1 and S2 (adopted in Malaysia through the National Sustainability Reporting Framework)
('IFRS','S1 Governance','General','Sustainability governance','Governance processes, controls and procedures used to monitor and manage sustainability-related risks and opportunities.','narrative',null,10),
('IFRS','S1 Strategy','General','Sustainability strategy','Sustainability-related risks and opportunities that could affect the entity''s prospects, and their effects.','narrative',null,20),
('IFRS','S1 Risk management','General','Sustainability risk management','Processes used to identify, assess, prioritise and monitor sustainability-related risks and opportunities.','narrative',null,30),
('IFRS','S2 Governance','Climate','Climate governance','Governance body and management role in overseeing climate-related risks and opportunities.','narrative',null,40),
('IFRS','S2 Strategy','Climate','Climate risks, opportunities and resilience','Climate-related risks and opportunities, their effects, transition plans and climate resilience (scenario analysis).','narrative',null,50),
('IFRS','S2 Risk management','Climate','Climate risk management','Processes used to identify, assess and monitor climate-related risks and opportunities.','narrative',null,60),
('IFRS','S2 29(a) Scope 1','Climate metrics','Scope 1 GHG emissions','Absolute gross Scope 1 GHG emissions, measured with the GHG Protocol.','carbon:scope1',null,70),
('IFRS','S2 29(a) Scope 2','Climate metrics','Scope 2 GHG emissions','Absolute gross location-based Scope 2 emissions, with contractual instruments information.','carbon:scope2',null,80),
('IFRS','S2 29(a) Scope 3','Climate metrics','Scope 3 GHG emissions','Absolute gross Scope 3 emissions and the categories included.','carbon:scope3',null,90),
('IFRS','S2 Targets','Climate metrics','Climate-related targets','Climate-related targets set, and performance against them.','narrative','Targets arrive in step 4.',100),
-- SEDG: Simplified ESG Disclosure Guide for SMEs (Capital Markets Malaysia)
('SEDG','E1.1','Emissions','Scope 1 GHG emissions','Scope 1 (direct) GHG emissions in tCO2e.','carbon:scope1',null,10),
('SEDG','E1.2','Emissions','Scope 2 GHG emissions','Scope 2 (indirect) GHG emissions in tCO2e.','carbon:scope2',null,20),
('SEDG','E1.5','Emissions','Scope 3 GHG emissions','Total Scope 3 (other indirect) GHG emissions in tCO2e.','carbon:scope3',null,30),
('SEDG','E2.1','Energy','Energy consumption','Total energy consumption from fuels, electricity, heating, cooling and steam.','energy:total',null,40),
('SEDG','E3.1','Water','Water withdrawal','Total water withdrawn, by source.','derived:water_withdrawn_m3','SEDG asks for litres: 1 m3 = 1,000 litres.',50),
('SEDG','E4.1','Waste','Waste generated, diverted and disposed','Total waste generated, diverted from disposal and directed to disposal, in tonnes.','derived:waste_generated_t,waste_diverted_t',null,60),
('SEDG','S1.1','Labour','Child and forced labour incidents','Number and nature of incidents of child labour and forced labour.','narrative',null,70),
('SEDG','S2.1','Training','Average training hours per employee','Average training hours per employee.','derived:training_hours_per_employee',null,80),
('SEDG','S2.2','Employment','Employees and turnover rate','Total number of employees and the turnover rate.','derived:turnover_pct','Headcount comes from PE-HEADCOUNT.',90),
('SEDG','S3.1','Diversity','Employees by gender and age','Percentage of employees by gender and age.','derived:female_employees_pct','Age groups are not collected yet.',100),
('SEDG','S3.2','Diversity','Directors by gender and age','Percentage of directors by gender and age.','esg:DV-WOMEN-BOARD','Age groups are not collected yet.',110),
('SEDG','S4.1','Health and safety','Work-related fatalities and injuries','Number of work-related fatalities and injuries.','esg:SA-FATALITIES,SA-RECORDABLE',null,120),
('SEDG','S5.1','Community','Community investment and donations','Total community investments and donations, in MYR.','esg:CO-INVESTMENT',null,130),
('SEDG','G1.1','Governance','Number of directors','Number of directors on the board.','narrative',null,140),
('SEDG','G2.1','Governance','Company policies','Policies in place (code of conduct, anti-corruption, whistleblowing, health and safety).','narrative',null,150),
('SEDG','G4.1','Anti-corruption','Confirmed incidents of corruption','Number and nature of confirmed corruption incidents.','esg:GV-CORRUPTION',null,160),
('SEDG','G4.2','Anti-corruption','Anti-corruption training','Number and percentage of employees trained on anti-bribery and anti-corruption.','esg:GV-ANTICORR-TRAINED',null,170);

-- Disclosures that ask for a breakdown CarbonHub does not collect yet stay "partial" until a written answer marked ready covers it.
alter table framework_disclosures add column data_gap boolean not null default false;
update framework_disclosures set data_gap = true where note like '%not collected yet%';
