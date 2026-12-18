// Reads the text of a utility bill or fuel receipt and suggests the figures for a record.
// Rules only (no AI): suggestions are shown to a person, who checks and confirms them. Nothing is saved until they do,
// and the saved record is a DRAFT that still needs evidence review and a consultant's approval.
export type BillKind = 'electricity' | 'water' | 'fuel' | 'unknown';
export interface Candidate { value: number; unit: string; line: string; score: number }
export interface BillReading { kind: BillKind; supplier: string | null; quantity: number | null; unit: string | null; candidates: Candidate[]; reporting_month: string | null;
  period: { from: string; to: string } | null; billDate: string | null; account: string | null; amountRM: number | null; grid_region: string | null; fuel_type: string | null;
  confidence: 'high' | 'medium' | 'low'; notes: string[] }

const MON: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, mei: 5, jun: 6, jul: 7, aug: 8, ogos: 8, sep: 9, sept: 9, oct: 10, okt: 10, nov: 11, dec: 12, dis: 12 };
const num = (s: string) => Number(s.replace(/,/g, ''));
const iso = (y: number, m: number, d: number) => (y > 1999 && y < 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null);
// Dates as written on Malaysian bills: 15/03/2025, 15.03.2025, 15-03-2025, 15 Mar 2025, 15 Mac 2025.
export function findDates(text: string): { date: string; index: number }[] {
  const out: { date: string; index: number }[] = [];
  for (const m of text.matchAll(/\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})\b/g)) { const d = iso(+m[3], +m[2], +m[1]); if (d) out.push({ date: d, index: m.index! }); }
  for (const m of text.matchAll(/\b(\d{1,2})\s+(jan|feb|mac|mar|apr|mei|may|jun|jul|ogos|aug|sept?|okt|oct|nov|dis|dec)[a-z]*\.?\s+(\d{4})\b/gi)) { const k = m[2].toLowerCase(); const d = iso(+m[3], MON[k === 'mac' ? 'mar' : k] ?? 0, +m[1]); if (d) out.push({ date: d, index: m.index! }); }
  return out.sort((a, b) => a.index - b.index);
}
// The month that holds most days of a billing period (bills often run mid-month to mid-month).
export function mainMonth(from: string, to: string): string {
  const days: Record<string, number> = {}; for (let d = new Date(from + 'T00:00:00Z'); d <= new Date(to + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) { const k = d.toISOString().slice(0, 7); days[k] = (days[k] ?? 0) + 1; }
  return Object.entries(days).sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0][0];
}

const KEY = /(jumlah\s+penggunaan|penggunaan|usage|consumption|jumlah|total|kuantiti|quantity|qty|volume)/i;
const SKIP = /(bacaan|reading|meter\s*(no|number)|kadar|rate|tarif|sen\/|rm\s*\/|per\s+kwh|\/kwh|\/m3|\/l\b)/i;
function candidates(text: string, unitRe: RegExp, unit: string): Candidate[] {
  const out: Candidate[] = [];
  for (const line of text.split(/\r?\n/)) { for (const m of line.matchAll(unitRe)) { const v = num(m[1]); if (!(v > 0) || v > 1e9) continue; let score = 1; if (KEY.test(line)) score += 3; if (SKIP.test(line)) score -= 3; out.push({ value: v, unit, line: line.trim().slice(0, 140), score }); } }
  return out.sort((a, b) => b.score - a.score || b.value - a.value);
}

export function parseBill(raw: string): BillReading {
  const text = raw.replace(/\u00a0/g, ' ').replace(/m³/g, 'm3'); const low = text.toLowerCase(); const notes: string[] = [];
  let kind: BillKind = 'unknown', supplier: string | null = null, grid: string | null = null, fuel: string | null = null;
  if (/tenaga nasional|\btnb\b/.test(low)) { kind = 'electricity'; supplier = 'Tenaga Nasional Berhad (TNB)'; grid = 'MY-PEN'; }
  else if (/sabah electricity|\bsesb\b/.test(low)) { kind = 'electricity'; supplier = 'Sabah Electricity Sdn. Bhd. (SESB)'; grid = 'MY-SAB'; }
  else if (/sarawak energy|\bsesco\b/.test(low)) { kind = 'electricity'; supplier = 'Sarawak Energy'; grid = 'MY-SAR'; }
  else if (/air selangor|pengurusan air selangor|syabas|ranhill saj|pbapp|air kelantan|laku|indah water/.test(low)) { kind = 'water'; supplier = (text.match(/(Air Selangor|Pengurusan Air Selangor|SYABAS|Ranhill SAJ|PBAPP|Air Kelantan|LAKU)/i)?.[1]) ?? 'Water utility'; }
  else if (/petronas|shell|petron|bhpetrol|caltex|ron\s?9[57]|diesel|primax/.test(low)) { kind = 'fuel'; supplier = (text.match(/(Petronas|Shell|Petron|BHPetrol|Caltex)/i)?.[1]) ?? null; }
  else if (/\bkwh\b/.test(low)) kind = 'electricity'; else if (/\bm3\b|meter padu/.test(low)) kind = 'water'; else if (/\b(litre|liter|ltr)s?\b/.test(low)) kind = 'fuel';
  if (kind === 'fuel') fuel = /diesel/.test(low) ? 'diesel' : /ron\s?9[57]|petrol|unleaded|primax|v-power racing|v-power 97|blaze/.test(low) ? 'petrol' : null;
  const NUM = String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)`;
  const cands = kind === 'electricity' ? candidates(text, new RegExp(NUM + String.raw`\s*kwh\b`, 'gi'), 'kWh') : kind === 'water' ? candidates(text, new RegExp(NUM + String.raw`\s*(?:m3|meter padu)\b`, 'gi'), 'm3')
    : kind === 'fuel' ? candidates(text, new RegExp(NUM + String.raw`\s*(?:l|ltr|litre|liter)s?\b`, 'gi'), 'L') : [];
  const best = cands[0] ?? null; const dates = findDates(text);
  // Billing period: two dates joined by "-" or "hingga"/"to", or the first two dates near a period label.
  let period: { from: string; to: string } | null = null;
  const pm = text.match(/(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{4}|\d{1,2}\s+[A-Za-z]{3,9}\.?\s+\d{4})\s*(?:-|–|to|hingga|sehingga|until)\s*(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{4}|\d{1,2}\s+[A-Za-z]{3,9}\.?\s+\d{4})/i);
  if (pm) { const a = findDates(pm[1])[0]?.date, b = findDates(pm[2])[0]?.date; if (a && b && a <= b) period = { from: a, to: b }; }
  const billDate = (() => { const m = text.match(/(tarikh\s+bil|bill\s+date|invoice\s+date|tarikh|date)[^\n\d]{0,20}(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{4}|\d{1,2}\s+[A-Za-z]{3,9}\.?\s+\d{4})/i); return m ? findDates(m[2])[0]?.date ?? null : dates[0]?.date ?? null; })();
  const reporting_month = period ? mainMonth(period.from, period.to) : billDate ? billDate.slice(0, 7) : null;
  const account = text.match(/(no\.?\s*akaun|account\s*(?:no|number)\.?|akaun\s*no\.?|contract\s*account)\s*[:#]?\s*([0-9][0-9 \-]{5,20}[0-9])/i)?.[2].replace(/\s+/g, '') ?? null;
  const amt = text.match(/(jumlah\s+(?:perlu\s+dibayar|bil\s+semasa|caj\s+semasa|bayaran)|amount\s+(?:due|payable)|total\s+(?:amount|due|payable)?)\s*[:]?\s*(?:rm)\s*(\d{1,3}(?:,\d{3})*(?:\.\d{2}))/i);
  const amountRM = amt ? num(amt[2]) : null;
  if (kind === 'unknown') notes.push('The bill type could not be recognised. Fill in the figures yourself.');
  if (!best && kind !== 'unknown') notes.push(`No ${kind === 'electricity' ? 'kWh' : kind === 'water' ? 'm3' : 'litre'} figure was found. Type the quantity from the bill.`);
  if (cands.length > 1 && best && cands[1].score === best.score) notes.push('More than one possible quantity was found. Check which one is the usage for the period.');
  if (!reporting_month) notes.push('No billing date or period was found. Choose the month yourself.');
  if (kind === 'fuel' && !fuel) notes.push('The fuel type (diesel or petrol) could not be recognised.');
  const confidence = best && best.score >= 4 && reporting_month && kind !== 'unknown' ? 'high' : best && reporting_month ? 'medium' : 'low';
  return { kind, supplier, quantity: best?.value ?? null, unit: best?.unit ?? (kind === 'electricity' ? 'kWh' : kind === 'water' ? 'm3' : kind === 'fuel' ? 'L' : null), candidates: cands.slice(0, 6), reporting_month, period, billDate, account, amountRM, grid_region: grid, fuel_type: fuel, confidence, notes };
}
