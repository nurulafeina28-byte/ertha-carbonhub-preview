// Ertha CarbonHub calculation engine. Pure functions, no I/O, fully traceable.
// Factor values are DATA from the emission_factors table; none are hardcoded here.
export type GwpVersion = 'AR5' | 'AR6';
// IPCC GWP-100 values. Verify against the IPCC reports before client use.
export const GWP: Record<GwpVersion, { CO2: number; CH4: number; N2O: number }> = {
  AR5: { CO2: 1, CH4: 28, N2O: 265 },
  AR6: { CO2: 1, CH4: 27.9, N2O: 273 },
};
const UNITS: Record<string, { dim: string; toBase: number }> = {
  kWh: { dim: 'energy', toBase: 1 }, MWh: { dim: 'energy', toBase: 1000 }, GJ: { dim: 'energy', toBase: 1000 / 3.6 },
  L: { dim: 'volume', toBase: 1 }, kL: { dim: 'volume', toBase: 1000 }, m3: { dim: 'volume', toBase: 1000 },
  kg: { dim: 'mass', toBase: 1 }, t: { dim: 'mass', toBase: 1000 },
  km: { dim: 'distance', toBase: 1 }, mi: { dim: 'distance', toBase: 1.609344 },
  tkm: { dim: 'freight', toBase: 1 }, MYR: { dim: 'MYR', toBase: 1 }, USD: { dim: 'USD', toBase: 1 }, SGD: { dim: 'SGD', toBase: 1 }, EUR: { dim: 'EUR', toBase: 1 }, GBP: { dim: 'GBP', toBase: 1 }, AED: { dim: 'AED', toBase: 1 }, INR: { dim: 'INR', toBase: 1 },
  pkm: { dim: 'pkm', toBase: 1 }, night: { dim: 'night', toBase: 1 }, unit: { dim: 'unit', toBase: 1 }, m2: { dim: 'area', toBase: 1 }, MJ: { dim: 'energy', toBase: 1 / 3.6 }, // currencies never inter-convert; FX is an explicit input, not a unit conversion
};
// Results are rounded to 6 decimal places (micro-units) so binary floating-point noise (e.g. 0.30000000000000004) never reaches stored values or reports.
export const r6 = (n: number) => Math.round(n * 1e6) / 1e6;
export function convert(value: number, from: string, to: string): number {
  if (from === to) return value;
  const f = UNITS[from], t = UNITS[to];
  if (!f || !t) throw new Error(`Unknown unit: ${!f ? from : to}`);
  if (f.dim !== t.dim) throw new Error(`Incompatible units: ${from} (${f.dim}) -> ${to} (${t.dim})`);
  return (value * f.toBase) / t.toBase;
}
export interface Factor {
  id: string; version: number; unit: string; source: string; isIllustrative?: boolean;
  methodology?: string;                                   // documented method, stored in the calculation trace
  userSupplied?: boolean;                                 // supplier-specific value entered by the user (evidence required), not a library factor
  gasCoverage?: 'CO2'|'CH4'|'N2O'|'CO2e';                 // 'co2e' value is only valid when coverage is CO2e (or unset legacy)
  co2e?: number;                                          // kgCO2e per unit
  gases?: { CO2?: number; CH4?: number; N2O?: number };   // kg gas per unit
  gwpOverride?: number;                                   // e.g. refrigerant GWP (kgCO2e per kg)
  gwp?: GwpVersion;                                       // GWP set the per-gas values were combined with (library factors with a gas breakdown)
}
export interface CalcInput { activityValue: number; activityUnit: string; factor: Factor; gwp?: GwpVersion; method: 'fuel'|'distance'|'spend'|'electricity'|'refrigerant'|'waste'|'activity'; derivation?: string }
export interface CalcResult {
  kgCO2e: number; tCO2e: number; originalValue: number; originalUnit: string; convertedValue: number; factorUnit: string;
  factorId: string; factorVersion: number; factorSource: string; gwpVersion?: GwpVersion;
  gasBreakdownKgCO2e?: Record<string, number>; formula: string; illustrative: boolean; methodology?: string; derivation?: string; factorKind?: string; factorValue?: number;
}
export function calculate(i: CalcInput): CalcResult {
  if (!Number.isFinite(i.activityValue) || i.activityValue < 0) throw new Error('Activity value must be a non-negative number');
  const f = i.factor;
  const DIM: Record<CalcInput['method'], string[]> = { fuel: ['volume','mass','energy'], distance: ['distance'], spend: ['MYR','USD','SGD','EUR','GBP','AED','INR'], electricity: ['energy'], refrigerant: ['mass'], waste: ['mass'], activity: [] };
  const ud = UNITS[i.activityUnit]?.dim; if (!ud || (i.method !== 'activity' && !DIM[i.method].includes(ud))) throw new Error(`Unit ${i.activityUnit} is not valid for method ${i.method}`);
  if (f.gasCoverage && f.gasCoverage !== 'CO2e' && f.co2e !== undefined) throw new Error(`Factor ${f.id} covers ${f.gasCoverage} only; it cannot be used as CO2e`);
  for (const v of [f.co2e, f.gwpOverride, ...Object.values(f.gases ?? {})]) if (v !== undefined && (!Number.isFinite(v) || v < 0)) throw new Error('Factor values must be finite and non-negative');
  const converted = r6(convert(i.activityValue, i.activityUnit, f.unit));
  let perUnit: number, breakdown: Record<string, number> | undefined, formula: string;
  const gwp = i.gwp ?? f.gwp;
  if (f.co2e !== undefined) { perUnit = f.co2e; formula = `${converted} ${f.unit} x ${perUnit} kgCO2e/${f.unit}`;
    // Library factor that also records its gas split: the stored CO2e value stays authoritative; the split is shown for transparency only.
    if (f.gases && gwp) { const g = GWP[gwp]; breakdown = {}; for (const k of ['CO2', 'CH4', 'N2O'] as const) breakdown[k] = r6((f.gases[k] ?? 0) * converted * g[k]); } }
  else if (f.gases) {
    if (!gwp) throw new Error('GWP version required for gas-specific factors');
    const g = GWP[gwp]; breakdown = {}; perUnit = 0;
    for (const k of ['CO2', 'CH4', 'N2O'] as const) { const v = f.gases[k] ?? 0; breakdown[k] = r6(v * converted * g[k]); perUnit += v * g[k]; } perUnit = r6(perUnit);
    formula = `${converted} ${f.unit} x sum(gas x GWP ${gwp}) = ${converted} x ${perUnit}`;
  } else if (f.gwpOverride !== undefined) { perUnit = f.gwpOverride; formula = `${converted} ${f.unit} x GWP ${perUnit}`; }
  else throw new Error('Factor has no co2e, gases or gwpOverride');
  const kg = r6(converted * perUnit);
  return { kgCO2e: kg, tCO2e: kg / 1000, originalValue: i.activityValue, originalUnit: i.activityUnit, convertedValue: converted,
    factorUnit: f.unit, factorId: f.id, factorVersion: f.version, factorSource: f.source, gwpVersion: breakdown ? gwp : i.gwp,
    gasBreakdownKgCO2e: breakdown, formula: `${formula} = ${kg} kgCO2e`, illustrative: !!f.isIllustrative, methodology: f.methodology, derivation: i.derivation, factorKind: f.userSupplied ? 'supplier' : 'library', factorValue: perUnit };
}
// Scope 2: location- and market-based are reported separately, never netted silently.
export function scope2(kWh: number, grid: Factor, market?: { supplierFactor?: Factor; renewableKWh?: number }) {
  const location = calculate({ activityValue: kWh, activityUnit: 'kWh', factor: grid, method: 'electricity' });
  const rk = market?.renewableKWh ?? 0; if (!Number.isFinite(rk) || rk < 0) throw new Error('renewableKWh must be non-negative');
  const residual = kWh - Math.min(market?.renewableKWh ?? 0, kWh);
  const marketBased = calculate({ activityValue: residual, activityUnit: 'kWh', factor: market?.supplierFactor ?? grid, method: 'electricity' });
  return { location, market: marketBased };
}
