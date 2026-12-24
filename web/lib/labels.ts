// Plain-language names for the codes stored in records (categories and activity types). Display only: the stored codes do not change,
// and each label keeps the code in a tooltip so it can still be traced to the emission factor.
const S1: Record<string, string> = { stationary: 'Stationary combustion', mobile: 'Mobile combustion (vehicles)', fugitive: 'Refrigerants (fugitive)' };
const S2: Record<string, string> = { electricity: 'Purchased electricity', steam: 'Purchased steam', heating: 'Purchased heating', cooling: 'Purchased cooling' };
const S3 = ['Purchased goods and services', 'Capital goods', 'Fuel- and energy-related activities', 'Upstream transportation', 'Waste generated in operations', 'Business travel', 'Employee commuting', 'Upstream leased assets', 'Downstream transportation', 'Processing of sold products', 'Use of sold products', 'End-of-life of sold products', 'Downstream leased assets', 'Franchises', 'Investments'];
export function categoryLabel(scope: number, cat: string) { if (Number(scope) === 1) return S1[cat] ?? cat; if (Number(scope) === 2) return S2[cat] ?? cat;
  const m = /^cat(\d+)$/.exec(cat ?? ''); if (Number(scope) === 3 && m) return S3[Number(m[1]) - 1] ?? cat; return Number(scope) === 0 && cat ? cat.charAt(0).toUpperCase() + cat.slice(1) : cat; }
// Everyday words for the dashboard; the official category name stays in the tooltip.
const PLAIN: Record<string, string> = { stationary: 'Fuel burned on site', mobile: 'Company vehicles', fugitive: 'Refrigerant gas', cat3: 'Fuel and energy supply', cat5: 'Waste' };
export const plainCategory = (scope: number, cat: string) => PLAIN[cat] ?? categoryLabel(scope, cat);
const ACT: Record<string, string> = {
  water_supply_air_selangor: 'Water supply (Air Selangor)', waste_domestic_landfill: 'General waste to landfill', waste_metal_mixed_cans: 'Mixed cans (metal) recycling', waste_paper_board: 'Paper and board recycling',
  waste_paper_mixed: 'Mixed paper recycling', waste_plastics: 'Plastics recycling', travel_business_car: 'Business travel by car', travel_international_flight: 'International flight', travel_national_rail: 'National rail',
  commute_bus: 'Bus', commute_car_average_petrol: 'Average petrol car', commute_car_large_petrol: 'Large petrol car', commute_lrt: 'LRT', commute_motorbike_average: 'Motorbike (average)', commute_mrt: 'MRT', commute_walk: 'Walking',
  air_short_haul: 'Short-haul flight', air_long_haul: 'Long-haul flight', car_petrol: 'Petrol car', car_diesel: 'Diesel car', natural_gas: 'Natural gas', lpg: 'LPG', diesel: 'Diesel', petrol: 'Petrol',
};
// ESG indicators (scope 0): the names used on the ESG data page.
const ESG: Record<string, string> = {
  'EN-ELEC-SOLAR': 'Electricity generated on site (solar)',
  'EN-ELEC-EXPORT': 'Electricity exported to the grid',
  'EN-FUEL-GJ': 'Fuel energy consumed (as stated on bills)',
  'WA-WITHDRAW-THIRD': 'Water withdrawn: third-party (municipal) supply',
  'WA-WITHDRAW-GROUND': 'Water withdrawn: groundwater',
  'WA-WITHDRAW-SURFACE': 'Water withdrawn: surface water',
  'WA-RAINWATER': 'Rainwater harvested',
  'WA-DISCHARGE': 'Water discharged',
  'WA-RECYCLED': 'Water recycled or reused',
  'WS-SCHEDULED': 'Scheduled waste generated',
  'WS-GENERAL': 'Non-hazardous waste generated',
  'WS-RECYCLED': 'Waste recycled',
  'WS-COMPOSTED': 'Waste composted',
  'WS-LANDFILL': 'Waste sent to landfill',
  'WS-INCINERATED': 'Waste incinerated',
  'PE-HEADCOUNT': 'Employees at the end of the period',
  'PE-FEMALE': 'Female employees at the end of the period',
  'PE-NEW-HIRES': 'New hires during the period',
  'PE-LEAVERS': 'Employees who left during the period',
  'TR-HOURS': 'Training hours (all employees)',
  'SA-HOURS-WORKED': 'Hours worked',
  'SA-LTI': 'Lost-time injuries',
  'SA-RECORDABLE': 'Recordable work-related injuries',
  'SA-FATALITIES': 'Work-related fatalities',
  'DV-WOMEN-BOARD': 'Women on the board',
  'DV-WOMEN-MGMT': 'Women in management',
  'GV-BOARD-INDEP': 'Independent directors on the board',
  'GV-ANTICORR-TRAINED': 'Employees trained on anti-corruption',
  'GV-CORRUPTION': 'Confirmed incidents of corruption',
  'CO-INVESTMENT': 'Community investment',
};
const UPPER = new Set(['lrt', 'mrt', 'ktm', 'lpg', 'hfc', 'erl']);
/** "commute_car_large_petrol" -> "Large petrol car" when known, otherwise a readable version of the code ("Car large petrol"). */
export function activityLabel(code?: string | null) { if (!code) return ''; if (ACT[code] || ESG[code]) return ACT[code] ?? ESG[code]; if (/^R-/i.test(code)) return code.toUpperCase();
  const w = code.replace(/^(commute|travel|waste)_/, '').split(/[_\s]+/).filter(Boolean).map((x) => (UPPER.has(x.toLowerCase()) ? x.toUpperCase() : x)); if (!w.length) return code;
  const s = w.join(' '); return s.charAt(0).toUpperCase() + s.slice(1); }
/** Emissions for tables: small amounts in kg so they never show as 0.000 t. */
export function co2e(t: number | null | undefined) { if (t === null || t === undefined || !isFinite(Number(t))) return '–'; const v = Number(t); if (v === 0) return '0 kg';
  if (v !== 0 && Math.abs(v) < 0.1) return `${(v * 1000).toLocaleString('en-GB', { maximumFractionDigits: Math.abs(v) < 0.001 ? 3 : 1 })} kg`; return `${v.toLocaleString('en-GB', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} t`; }
