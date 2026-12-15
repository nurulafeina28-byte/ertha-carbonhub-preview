// CSV/XLSX import parsing and export generation. Parsing only: validation/persistence lives in the server so it reuses calculation checks.
import ExcelJS from 'exceljs';
export const IMPORT_COLUMNS = ['reporting_month', 'facility', 'department', 'scope', 'category', 'fuel_type', 'quantity', 'unit', 'asset_ref', 'description', 'remarks', 'distance_km', 'calc_method', 'grid_region', 'renewable_qty', 'instrument_type', 'instrument_ref', 'supplier_factor', 'supplier_unit', 'supplier_source', 'assumptions'] as const;
export const MAX_ROWS = 2000;
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], f = '', q = false; text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) { const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; } else f += c; }
  if (f !== '' || row.length) { row.push(f); rows.push(row); } return rows.filter((r) => r.some((x) => x.trim() !== ''));
}
export async function parseXlsx(buf: Buffer): Promise<string[][]> {
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf as any); const ws = wb.worksheets[0]; if (!ws) throw new Error('Workbook has no sheets'); const out: string[][] = [];
  ws.eachRow({ includeEmpty: false }, (r) => { const v = (r.values as any[]).slice(1).map((c) => c == null ? '' : c instanceof Date ? c.toISOString().slice(0, 7) : typeof c === 'object' ? String(c.result ?? c.text ?? '') : String(c)); out.push(v); });
  return out;
}
// Generic version: rows -> objects keyed by lower-case header, checking the required columns.
export function toObjectsWith(rows: string[][], required: readonly string[]): Record<string, string>[] {
  if (rows.length < 2) throw new Error('File has no data rows'); if (rows.length - 1 > MAX_ROWS) throw new Error(`Too many rows (max ${MAX_ROWS})`);
  const head = rows[0].map((h) => h.trim().toLowerCase()); const missing = required.filter((c) => !head.includes(c)); if (missing.length) throw new Error(`Missing required columns: ${missing.join(', ')}`);
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}
export function toObjects(rows: string[][]): Record<string, string>[] {
  if (rows.length < 2) throw new Error('File has no data rows'); if (rows.length - 1 > MAX_ROWS) throw new Error(`Too many rows (max ${MAX_ROWS})`);
  const head = rows[0].map((h) => h.trim().toLowerCase()); const missing = IMPORT_COLUMNS.filter((c) => !['asset_ref', 'description', 'remarks', 'distance_km', 'department', 'scope', 'calc_method', 'grid_region', 'renewable_qty', 'instrument_type', 'instrument_ref', 'supplier_factor', 'supplier_unit', 'supplier_source', 'assumptions'].includes(c) && !head.includes(c));
  if (missing.length) throw new Error(`Missing required columns: ${missing.join(', ')}`);
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}
// Spreadsheet formula injection guard: cells that start with = + - @ are neutralised on export.
export const safeCell = (v: unknown) => { const s = v == null ? '' : String(v); return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; };
export function toCsv(head: string[], rows: unknown[][]): string { const q = (v: unknown) => { const s = safeCell(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }; return [head, ...rows].map((r) => r.map(q).join(',')).join('\r\n') + '\r\n'; }
export async function toXlsx(head: string[], rows: unknown[][], sheet = 'Scope 1'): Promise<Buffer> {
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet(sheet); ws.addRow(head).font = { bold: true }; for (const r of rows) ws.addRow(r.map((v) => typeof v === 'number' ? v : safeCell(v)));
  ws.columns.forEach((c) => (c.width = 18)); return Buffer.from(await wb.xlsx.writeBuffer());
}
export const templateCsv = () => toCsv([...IMPORT_COLUMNS], [
  ['2025-01', 'Plant 1', 'Production', 1, 'stationary', 'diesel', 1000, 'L', 'BOILER-1', 'Scope 1 example row: delete me', '', '', '', '', '', '', '', '', '', '', ''],
  ['2025-01', 'Plant 1', 'Facilities', 2, 'electricity', '', 50000, 'kWh', 'METER-1', 'Scope 2 example row: delete me', '', '', '', 'MY-PEN', 10000, 'REC', 'REC-2025-001', '', '', '', ''],
  ['2025-01', '', '', 3, 'cat6', 'air_short_haul', 12000, 'pkm', 'TRIP-2025-01', 'Scope 3 category 6 example row: delete me', '', '', 'activity', '', '', '', '', '', '', '', '']]);
