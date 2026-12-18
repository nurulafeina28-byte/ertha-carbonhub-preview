'use client';
// Gets the text out of a bill inside the browser: PDF text with PDF.js, photos and scanned PDFs with Tesseract OCR.
// Both are free and open source, loaded from this site (public/ocr). The file is not sent anywhere for reading.
export async function readBillText(file: File, onStep?: (s: string) => void): Promise<{ text: string; method: string }> {
  const buf = await file.arrayBuffer(); const isPdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf';
  if (isPdf) {
    onStep?.('Reading the text inside the PDF…'); const pdfjs: any = await import('pdfjs-dist'); pdfjs.GlobalWorkerOptions.workerSrc = '/ocr/pdf.worker.min.mjs';
    const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, enableXfa: false }).promise; let text = '';
    for (let i = 1; i <= Math.min(doc.numPages, 5); i++) { const page = await doc.getPage(i); const tc = await page.getTextContent(); let lastY: number | null = null;
      for (const it of tc.items as any[]) { const y = it.transform?.[5]; if (lastY !== null && y !== undefined && Math.abs(y - lastY) > 2) text += '\n'; else if (text && !text.endsWith('\n')) text += ' '; text += it.str; lastY = y ?? lastY; } text += '\n'; }
    if (text.replace(/\s/g, '').length > 40) return { text, method: 'PDF text (PDF.js)' };
    onStep?.('This PDF is a scan. Reading it with OCR (this can take up to a minute)…'); const page = await doc.getPage(1); const vp = page.getViewport({ scale: 2.5 }); const canvas = document.createElement('canvas'); canvas.width = vp.width; canvas.height = vp.height;
    await page.render({ canvasContext: canvas.getContext('2d')!, viewport: vp, canvas }).promise; return { text: await ocr(canvas), method: 'OCR of a scanned PDF (Tesseract)' };
  }
  onStep?.('Reading the photo with OCR (this can take up to a minute)…'); return { text: await ocr(file), method: 'OCR of an image (Tesseract)' };
}
async function ocr(image: any): Promise<string> {
  const T: any = await import('tesseract.js'); const worker = await T.createWorker('eng', 1, { workerPath: '/ocr/worker.min.js', corePath: '/ocr', langPath: '/ocr', workerBlobURL: false, gzip: true });
  try { const r = await worker.recognize(image); return r.data.text as string; } finally { await worker.terminate(); }
}
