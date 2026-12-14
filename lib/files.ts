// Evidence validation: extension allow-list, size cap, magic-number check (never trust the client-declared type).
export const MAX_BYTES = 10 * 1024 * 1024;
const MIME: Record<string, string> = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.csv': 'text/csv',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
const starts = (b: Buffer, hex: string) => b.subarray(0, hex.length / 2).toString('hex') === hex;
export function validateEvidence(name: string, data: Buffer): { ext: string; mime: string } {
  const ext = (name.match(/\.[A-Za-z0-9]+$/)?.[0] ?? '').toLowerCase(); const mime = MIME[ext];
  if (!mime) throw new Error('Allowed evidence types: pdf, png, jpg, xlsx, csv, docx');
  if (!data.length) throw new Error('Empty file'); if (data.length > MAX_BYTES) throw new Error('File too large (10 MB max)');
  const ok = ext === '.pdf' ? starts(data, '25504446') : ext === '.png' ? starts(data, '89504e47') : ext === '.jpg' || ext === '.jpeg' ? starts(data, 'ffd8ff')
    : ext === '.csv' ? !data.subarray(0, 4096).includes(0) : starts(data, '504b0304'); // xlsx/docx are zip containers
  if (!ok) throw new Error(`File content does not match its ${ext} extension`);
  return { ext, mime };
}
export const safeName = (n: string) => n.replace(/[^\w.\- ]+/g, '_').slice(0, 120) || 'file';
