// Scope 2 (location + market based) and Scope 3 calculation helpers. Pure functions over factors supplied from the factor library or entered by the user as supplier-specific values.
import { calculate, convert, r6, type CalcResult, type Factor } from './calc.ts';
export const INSTRUMENTS = ['REC', 'GoO', 'PPA', 'green_tariff', 'other'] as const;
export interface S2Input { quantity: number; unit: string; grid: Factor; residualMix?: Factor; supplier?: Factor; renewable?: { quantity: number; unit?: string; instrumentType: string; reference?: string; emissionFactor?: number } }
export interface MarketLine { label: string; quantity: number; unit: string; factorKgPerUnit: number; kgCO2e: number }
export interface MarketResult { kgCO2e: number; tCO2e: number; basis: string; lines: MarketLine[]; notes: string[]; factors: { role: string; id: string; version: number; source: string; illustrative: boolean; userSupplied: boolean; value?: number; unit?: string }[] }
const fRef = (role: string, f: Factor) => ({ role, id: f.id, version: f.version, source: f.source, illustrative: !!f.isIllustrative, userSupplied: !!f.userSupplied, value: f.co2e, unit: f.unit });
export function calcScope2(i: S2Input): { location: CalcResult; market: MarketResult } {
  if (!Number.isFinite(i.quantity) || i.quantity <= 0) throw new Error('Energy quantity must be greater than zero');
  const location = calculate({ activityValue: i.quantity, activityUnit: i.unit, factor: i.grid, method: 'electricity' });
  const notes: string[] = [], lines: MarketLine[] = [], factors = [fRef('grid (location-based)', i.grid)]; const gu = i.grid.unit; const total = convert(i.quantity, i.unit, gu); let covered = 0, kg = 0; const bases: string[] = [];
  if (i.renewable && i.renewable.quantity > 0) { const r = i.renewable;
    if (!(INSTRUMENTS as readonly string[]).includes(r.instrumentType)) throw new Error(`Instrument type must be one of ${INSTRUMENTS.join(', ')}`); if (!r.reference?.trim()) throw new Error('A certificate / contract reference is required for contractual instruments');
    covered = convert(r.quantity, r.unit ?? i.unit, gu); if (covered > total + 1e-9) throw new Error('Quantity covered by instruments cannot exceed total consumption'); const ef = r.emissionFactor ?? 0; if (!Number.isFinite(ef) || ef < 0) throw new Error('Instrument emission factor must be zero or positive');
    const ckg = r6(covered * ef); kg += ckg; lines.push({ label: `Covered by ${r.instrumentType} (${r.reference})`, quantity: covered, unit: gu, factorKgPerUnit: ef, kgCO2e: ckg }); bases.push(`contractual instrument (${r.instrumentType})`);
    notes.push(ef === 0 ? 'Instrument-covered energy counted at the instrument emission factor of zero. Certificate must be retired for this reporting period and evidence attached.' : `Instrument-covered energy counted at the stated instrument factor ${ef} kgCO2e/${gu}.`); }
  const rest = total - covered;
  if (rest > 1e-9) { const f = i.supplier ?? i.residualMix ?? i.grid; const role = i.supplier ? 'supplier-specific' : i.residualMix ? 'residual mix' : 'grid average (fallback)';
    const r = calculate({ activityValue: rest, activityUnit: gu, factor: f, method: 'electricity' }); kg += r.kgCO2e; lines.push({ label: `Remaining energy: ${role}`, quantity: rest, unit: gu, factorKgPerUnit: r.kgCO2e / rest, kgCO2e: r.kgCO2e }); factors.push(fRef(role, f)); bases.push(role);
    if (!i.supplier && !i.residualMix) notes.push('No supplier-specific or residual-mix factor is available, so the grid-average factor was used for the market-based method on the uncovered portion. Disclose this limitation.'); if (i.supplier) notes.push('Supplier-specific factor was entered by the user; supporting evidence from the supplier is required.'); }
  kg = r6(kg); return { location, market: { kgCO2e: kg, tCO2e: kg / 1000, basis: bases.join(' + ') || 'none', lines, notes, factors } };
}
export interface S3Input { method: 'activity' | 'spend' | 'mass_distance' | 'supplier'; quantity: number; unit: string; distanceKm?: number; factor: Factor }
export function calcScope3(i: S3Input): CalcResult {
  if (i.method === 'mass_distance') { if (!(i.distanceKm! > 0)) throw new Error('Distance (km) is required for mass x distance calculations'); const t = convert(i.quantity, i.unit, 't');
    return calculate({ activityValue: t * i.distanceKm!, activityUnit: 'tkm', factor: i.factor, method: 'activity', derivation: `mass ${i.quantity} ${i.unit} (= ${t} t) x distance ${i.distanceKm} km = ${t * i.distanceKm!} tkm` }); }
  if (i.method === 'spend') return calculate({ activityValue: i.quantity, activityUnit: i.unit, factor: i.factor, method: 'spend', derivation: `spend-based: ${i.quantity} ${i.unit} (no currency conversion is applied; the factor must be in the same currency)` });
  return calculate({ activityValue: i.quantity, activityUnit: i.unit, factor: i.factor, method: 'activity', derivation: i.method === 'supplier' ? 'supplier-specific factor supplied by the user' : undefined });
}
export const supplierFactor = (d: any): Factor => { const v = Number(d?.value); if (!Number.isFinite(v) || v < 0) throw new Error('Supplier factor value must be a non-negative number'); if (!d?.unit) throw new Error('Supplier factor unit is required'); if (!String(d?.source ?? '').trim()) throw new Error('Supplier factor source (document or supplier name) is required');
  return { id: 'SUPPLIER-SPECIFIC', version: 1, unit: d.unit, co2e: v, gasCoverage: 'CO2e', source: `Supplier-specific (user supplied): ${d.source}`, isIllustrative: false, userSupplied: true, methodology: 'Supplier-specific emission factor entered by the data owner; requires supporting evidence and consultant review.' }; };
