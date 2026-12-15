// Resolve emission factors and calculate one activity record for any scope. Used by preview, save, review and reports so every path gives the same answer.
import { calculate, type Factor } from './engine/calc.ts'; import { calcScope2, calcScope3, supplierFactor } from './engine/scopes.ts'; import { validateInput } from './catalogue.ts';
export class CalcError extends Error { code = 400; }
export interface CalcInput { org_id: string; scope: number; category: string; fuel_type?: string | null; quantity: number; unit: string; month: string; facility_id?: string | null; distance_km?: number | null; details?: any; calc_method?: string | null }
// Factor choice (in order): the client's own factor set before the shared library (migration 0010), verified before illustrative, most specific geography (grid region, then country, then global), latest effective year
// not after the record's year, latest version. When the chosen factor's year is earlier than the record's year the trace says so (factorYear)
// and the data-quality check FACTOR_YEAR_FALLBACK flags it: an older factor is never used silently.
const SQL = `select v.id vid, v.version, v.value, v.methodology, v.effective_year, v.co2, v.ch4, v.n2o, v.gwp_version, f.code, f.unit, f.geography, f.source_org, f.source_publication, f.source_url, f.is_illustrative, f.gas_coverage, f.org_id
  from emission_factor_versions v join emission_factors f on f.id = v.factor_id
  where f.active and f.category = $1 and f.activity_type = $2 and (f.geography is null or f.geography = any($3::text[])) and v.effective_year <= $4 and (f.org_id is null or f.org_id = $5)
  order by (f.org_id is null), f.is_illustrative, (f.geography is null), array_position($3::text[], f.geography), v.effective_year desc, v.version desc limit 1`;
async function resolveFactor(c: any, category: string, type: string, geos: string[], year: number, org: string) { const r = (await c.query(SQL, [category, type, geos, year, org])).rows[0]; if (!r) return null;
  const gases = r.gwp_version ? { CO2: Number(r.co2 ?? 0), CH4: Number(r.ch4 ?? 0), N2O: Number(r.n2o ?? 0) } : undefined;
  const factor: Factor = { id: r.code, version: r.version, unit: r.unit, co2e: Number(r.value), gasCoverage: r.gas_coverage, source: `${r.source_org}: ${r.source_publication}`, isIllustrative: r.is_illustrative, methodology: r.methodology ?? undefined, gases, gwp: r.gwp_version ?? undefined };
  return { factor, vid: r.vid as string, geography: r.geography as string | null, meta: { factorGeography: r.geography as string | null, factorYear: Number(r.effective_year), recordYear: year, factorSourceUrl: r.source_url ?? undefined, factorSet: r.org_id ? 'client' : 'shared' } }; }
export async function calcFor(c: any, i: CalcInput): Promise<{ emissions: any; versionId: string | null }> {
  const q = Number(i.quantity); if (!Number.isFinite(q) || q <= 0) throw new CalcError('Quantity must be a number greater than zero');
  const details = i.details ?? null, method = i.calc_method ?? (i.scope === 3 ? 'activity' : null);
  try { validateInput({ scope: i.scope, category: i.category, calc_method: method, distance_km: i.distance_km, details, quantity: q, unit: i.unit }); } catch (e: any) { throw new CalcError(e.message); }
  const o = (await c.query('select country from organisations where id = $1', [i.org_id])).rows[0]; if (!o) throw new CalcError('Organisation not found'); const year = Number(String(i.month).slice(0, 4));
  let region: string | null = details?.grid_region ?? null; if (!region && i.facility_id) region = (await c.query('select grid_region from facilities where id = $1 and org_id = $2', [i.facility_id, i.org_id])).rows[0]?.grid_region ?? null; const geos = [region, o.country].filter(Boolean) as string[];
  const need = async (cat: string, type: string) => { const r = await resolveFactor(c, cat, type, geos, year, i.org_id); if (!r) throw new CalcError(`No emission factor is available for ${cat} / ${type} / ${year}${geos.length ? ` (${geos.join(', ')})` : ''}. Ask your Ertha consultant to add one. No value has been assumed.`); return r; };
  const guard = <T>(f: () => T, unit?: string): T => { try { return f(); } catch (e: any) { throw new CalcError(unit ? `${e.message}. This factor is per ${unit}.` : e.message); } };
  if (i.scope === 1) { if (!i.fuel_type) throw new CalcError('Fuel or refrigerant type is required'); const r = await need('scope1_' + i.category, i.fuel_type);
    const calc = guard(() => calculate({ activityValue: q, activityUnit: i.unit, factor: r.factor, method: i.category === 'fugitive' ? 'refrigerant' : 'fuel' }), r.factor.unit); return { emissions: { ...calc, ...r.meta }, versionId: r.vid }; }
  if (i.scope === 2) { const grid = await need('scope2_' + i.category, i.category); const resid = i.category === 'electricity' ? await resolveFactor(c, 'scope2_residual_mix', i.category, geos, year, i.org_id) : null; const ren = details?.renewable;
    const r = guard(() => calcScope2({ quantity: q, unit: i.unit, grid: grid.factor, residualMix: resid?.factor, supplier: details?.supplier_factor ? supplierFactor(details.supplier_factor) : undefined,
      renewable: ren && Number(ren.quantity) > 0 ? { quantity: Number(ren.quantity), unit: ren.unit, instrumentType: ren.instrument_type, reference: ren.reference, emissionFactor: ren.emission_factor != null && ren.emission_factor !== '' ? Number(ren.emission_factor) : undefined } : undefined }), grid.factor.unit);
    return { emissions: { ...r.location, ...grid.meta, market: r.market }, versionId: grid.vid }; }
  if (!i.fuel_type && method !== 'supplier') throw new CalcError('Activity type is required'); const m = method as 'activity' | 'spend' | 'mass_distance' | 'supplier';
  if (m === 'supplier') { const f = guard(() => supplierFactor(details.supplier_factor)); return { emissions: guard(() => calcScope3({ method: m, quantity: q, unit: i.unit, distanceKm: Number(i.distance_km) || undefined, factor: f })), versionId: null }; }
  const r = await need('scope3_' + i.category, i.fuel_type!); return { emissions: { ...guard(() => calcScope3({ method: m, quantity: q, unit: i.unit, distanceKm: Number(i.distance_km) || undefined, factor: r.factor }), r.factor.unit), ...r.meta }, versionId: r.vid };
}
