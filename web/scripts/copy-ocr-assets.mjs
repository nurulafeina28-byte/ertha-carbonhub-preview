// Copies the free, open-source reading engines (PDF.js and Tesseract OCR) into public/ocr so the browser loads them from this site only.
// Bills are read inside the user's browser: the document is not sent to any outside service for reading.
import fs from 'node:fs'; import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..'), out = path.join(root, 'public/ocr'), nm = (p) => path.join(root, 'node_modules', p);
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
const copy = (from, to = path.basename(from)) => fs.copyFileSync(nm(from), path.join(out, to));
copy('tesseract.js/dist/worker.min.js'); copy('pdfjs-dist/build/pdf.worker.min.mjs');
for (const f of fs.readdirSync(nm('tesseract.js-core'))) if (/^tesseract-core.*\.(wasm|wasm\.js|js)$/.test(f)) copy(`tesseract.js-core/${f}`);
copy('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz');
console.log('OCR and PDF reading assets copied to public/ocr');
