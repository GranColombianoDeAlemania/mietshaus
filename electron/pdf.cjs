// Reads PDFs in plain Node (no browser window), so the same code runs in the Mac app and in the server on the NAS:
// the text layer of each page, an embedded e-invoice (ZUGFeRD / Factur-X / XRechnung) and, for pages without text
// (scans), a rendering as PNG for OCR. pdf.js draws with @napi-rs/canvas in Node.

// A page with fewer characters than this is treated as a scan.
const MIN_ZEICHEN = 40;
// The XML file embedded in an e-invoice PDF.
const EXML = /^(factur-x|zugferd-invoice|zugferd_invoice|xrechnung|zugferd).*\.xml$/i;
// Limits for scans (F-062): a rendered page has at most this many pixels (A4 at 2.8 has 3.9 MP and stays as it is;
// a poster-sized page is drawn smaller instead of taking gigabytes), and only the first pages are rendered for OCR.
const MAX_PIXEL = 25_000_000;
const MAX_OCR_SEITEN = 50;
// Scale for a page of b × h points: about 200 dpi, which Tesseract reads well, but never more than MAX_PIXEL.
const renderFaktor = (b, h) => Math.min(2.8, Math.sqrt(MAX_PIXEL / Math.max(1, b * h)));

let pdfjs = null;
const laden = async () => (pdfjs ??= await import('pdfjs-dist/legacy/build/pdf.mjs'));

// daten: Buffer or Uint8Array of the PDF. Returns { seiten: [{ nr, text, bild?: Buffer }], xml, ohneOcr } – ohneOcr:
// scanned pages past MAX_OCR_SEITEN that were not rendered.
async function pdfLesen(daten) {
  const { getDocument } = await laden();
  const aufgabe = getDocument({ data: new Uint8Array(daten), isEvalSupported: false, useSystemFonts: false, verbosity: 0 });
  const pdf = await aufgabe.promise;
  try {
    let xml = null;
    try {
      // pdf.js 6: a Map of id → { filename }, the content is fetched separately.
      const anhaenge = await pdf.getAttachments();
      const liste = anhaenge ? [...anhaenge.entries()].map(([id, a]) => ({ id, name: a.filename ?? id })) : [];
      const a = liste.find((x) => EXML.test(x.name)) ?? liste.find((x) => /\.xml$/i.test(x.name));
      if (a) {
        const inhalt = await pdf.getAttachmentContent(a.id);
        if (inhalt) xml = new TextDecoder('utf-8').decode(inhalt);
      }
    } catch {
      // A broken attachment must not stop reading the text.
    }
    const seiten = [];
    let gerendert = 0;
    let ohneOcr = 0;
    for (let nr = 1; nr <= pdf.numPages; nr++) {
      const page = await pdf.getPage(nr);
      const inhalt = await page.getTextContent();
      // Keep line breaks: pdf.js marks the end of a line with hasEOL.
      const text = inhalt.items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : ' ') : '')).join('').replace(/[ \t]+\n/g, '\n');
      if (text.replace(/\s/g, '').length >= MIN_ZEICHEN) {
        seiten.push({ nr, text });
        page.cleanup();
        continue;
      }
      if (gerendert >= MAX_OCR_SEITEN) {
        ohneOcr++;
        seiten.push({ nr, text });
        page.cleanup();
        continue;
      }
      gerendert++;
      const eins = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: renderFaktor(eins.width, eins.height) });
      const { createCanvas } = require('@napi-rs/canvas');
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise;
      seiten.push({ nr, text, bild: canvas.toBuffer('image/png') });
      page.cleanup();
    }
    return { seiten, xml, ohneOcr };
  } finally {
    await aufgabe.destroy();
  }
}

module.exports = { pdfLesen, renderFaktor, MAX_PIXEL, MAX_OCR_SEITEN };
