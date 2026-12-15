// Emission factor input helpers: gas breakdown validation and the bulk-import file format. No factor values are defined here.
import { GWP, r6, type GwpVersion } from './engine/calc.ts';
import { toCsv } from './io.ts';

const num = (v: any) => (v === undefined || v === null || String(v).trim() === '' ? null : Number(v));

// Values for one factor version. Either a CO2e value, or a gas split (CO2/CH4/N2O kg per unit) plus the GWP set, from which CO2e is derived.
// When both are given they must agree (to 6 decimals). The database checks the same rule (migration 0008).
export function versionValues(b: any): { value: number; co2: number | null; ch4: number | null; n2o: number | null; gwp_version: GwpVersion | null } {
  const co2 = num(b.co2), ch4 = num(b.ch4), n2o = num(b.n2o), given = num(b.value); const gw = String(b.gwp_version ?? '').trim().toUpperCase();
  for (const [k, v] of [['co2', co2], ['ch4', ch4], ['n2o', n2o], ['value', given]] as const) if (v !== null && (!Number.isFinite(v) || v < 0)) throw new Error(`${k} must be a number of zero or more`);
  const hasGas = co2 !== null || ch4 !== null || n2o !== null;
  if (!hasGas) { if (gw) throw new Error('A GWP version is only needed with a gas breakdown (co2, ch4, n2o)'); if (given === null) throw new Error('Value (kgCO2e per unit) is required'); return { value: given, co2: null, ch4: null, n2o: null, gwp_version: null }; }
  if (gw !== 'AR5' && gw !== 'AR6') throw new Error('A gas breakdown needs a GWP version: AR5 or AR6');
  const g = GWP[gw as GwpVersion]; const derived = r6((co2 ?? 0) * g.CO2 + (ch4 ?? 0) * g.CH4 + (n2o ?? 0) * g.N2O);
  if (given !== null && Math.abs(given - derived) > 1e-6) throw new Error(`Value ${given} does not match the gas breakdown, which gives ${derived} kgCO2e per unit with ${gw} GWP values`);
  return { value: derived, co2, ch4, n2o, gwp_version: gw as GwpVersion };
}

export const insertVersion = async (c: any, factorId: string, b: any, version?: number) => {
  const v = versionValues(b); const yr = Number(b.effective_year); if (!Number.isInteger(yr) || yr < 1990 || yr > 2100) throw new Error('Effective year must be a year such as 2024');
  const vals = [factorId, v.value, yr, num(b.publication_year), b.methodology || null, v.co2, v.ch4, v.n2o, v.gwp_version];
  const r = version ? await c.query('insert into emission_factor_versions(factor_id, version, value, effective_year, publication_year, methodology, co2, ch4, n2o, gwp_version) values ($1,$10,$2,$3,$4,$5,$6,$7,$8,$9) returning version', [...vals, version])
    : await c.query('insert into emission_factor_versions(factor_id, version, value, effective_year, publication_year, methodology, co2, ch4, n2o, gwp_version) select $1, coalesce(max(version),0)+1, $2, $3, $4, $5, $6, $7, $8, $9 from emission_factor_versions where factor_id=$1 returning version', vals);
  return r.rows[0].version as number;
};

export const sourceUrl = (u: any) => { const s = String(u ?? '').trim(); if (!s) return null; if (!/^https?:\/\/\S+$/i.test(s)) throw new Error('Source link must start with http:// or https://'); return s; };

export const FACTOR_IMPORT_COLUMNS = ['code', 'category', 'activity_type', 'geography', 'unit', 'value', 'co2', 'ch4', 'n2o', 'gwp_version', 'effective_year', 'publication_year', 'source_org', 'source_publication', 'source_url', 'methodology', 'is_illustrative'] as const;
export const FACTOR_REQUIRED = ['code', 'category', 'activity_type', 'unit', 'effective_year'];
// Template rows are clearly fake (code EXAMPLE-..., source "EXAMPLE") and must be replaced with real published values.
export const factorTemplateCsv = () => toCsv([...FACTOR_IMPORT_COLUMNS], [
  ['EXAMPLE-DIESEL-MY', 'scope1_stationary', 'diesel', 'MY', 'L', '', '0.1', '0.0001', '0.00002', 'AR6', '2024', '2024', 'EXAMPLE source organisation', 'EXAMPLE publication title', 'https://example.org/factors', 'Example row: delete it and add real published factors (rows whose code starts with EXAMPLE- are refused)', 'yes'],
  ['EXAMPLE-GRID-MY', 'scope2_electricity', 'electricity', 'MY', 'kWh', '0.5', '', '', '', '', '2024', '2024', 'EXAMPLE source organisation', 'EXAMPLE publication title', '', 'Example row with a single CO2e value', 'yes']]);
export const yesNo = (v: any, dflt: boolean) => { const s = String(v ?? '').trim().toLowerCase(); if (!s) return dflt; if (['yes', 'y', 'true', '1'].includes(s)) return true; if (['no', 'n', 'false', '0'].includes(s)) return false; throw new Error(`is_illustrative must be yes or no (got "${v}")`); };
