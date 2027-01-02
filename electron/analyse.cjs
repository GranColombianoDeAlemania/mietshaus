// File intake and text recognition for the document archive, in plain Node (Mac app and server alike).
// PDFs are read with pdf.js (pdf.cjs, scans rendered as images); images and scanned pages are read by PaddleOCR and
// Tesseract, which check each other (E-46).
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');

const erechnung = require('./erechnung.cjs');
const { OFFICE, officeText } = require('./office.cjs');
const { pdfGetrenntLesen } = require('./pdfprozess.cjs');
const { unterlagenArt } = require('./stammdatenlesen.cjs');
const bildmasse = require('./bildmasse.cjs');
const bereit = require('./bildaufbereiten.cjs');
const paddle = require('./paddle.cjs');
const { abgleich } = require('./abgleich.cjs');

const BILDER = new Set(['.png', '.jpg', '.jpeg', '.tif', '.tiff', '.bmp', '.webp', '.gif']);
const TEXT = new Set(['.txt', '.csv', '.md', '.xml', '.json', '.eml', '.html', '.htm']);

// tessdata: folder with the Tesseract language files (resources/tessdata); cacheOrdner: Tesseract's cache.
// When and where a photo was taken (EXIF): the time for the document date and title, the position to find the house.
async function fotoDaten(bild) {
  try {
    const e = await require('exifr').parse(bild, { gps: true, pick: ['DateTimeOriginal', 'CreateDate', 'latitude', 'longitude'] });
    const zeit = e?.DateTimeOriginal ?? e?.CreateDate;
    return { aufnahme: zeit instanceof Date && !Number.isNaN(zeit.getTime()) ? zeit.toISOString() : null,
      standort: Number.isFinite(e?.latitude) && Number.isFinite(e?.longitude) ? { lat: e.latitude, lon: e.longitude } : null };
  } catch { return null; }
}

// What a reader sees of an HTML letter: no style sheets, scripts or tags (a line of CSS once became the sender).
const ZEICHEN = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', euro: '€', sect: '§', ndash: '–' };
const htmlText = (h) => h.replace(/<!--[\s\S]*?-->/g, '').replace(/<(style|script|title)\b[\s\S]*?<\/\1\s*>/gi, '')
  .replace(/<br\b[^>]*>|<\/(p|div|h\d|li|tr|table)\s*>/gi, '\n').replace(/<\/t[dh]\s*>/gi, ' ').replace(/<[^>]*>/g, '')
  .replace(/&#(\d+);/g, (_, n) => (n < 0x110000 ? String.fromCodePoint(+n) : '')).replace(/&(\w+);/g, (g, n) => ZEICHEN[n] ?? g)
  .replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

// How many papers are read at once: a processor core each, one stays free for whoever works in the app. Each may take
// 1.5 GB (a scan of 50 pages is drawn in one go), and 2 GB are kept for the server itself and PaddleOCR. Never more than four.
const GB = 1024 ** 3, JE_PLATZ = 1.5 * GB, FUER_SERVER = 2 * GB;
const plaetze = (kerne, speicher) => Math.max(1, Math.min(4, kerne - 1, Math.floor((speicher - FUER_SERVER) / JE_PLATZ)));
// The memory this server may use: its container's limit (mem_limit), or all there is.
const speicherHier = () => Math.min(os.totalmem(), process.constrainedMemory() || Infinity);
const plaetzeHier = () => plaetze(os.availableParallelism(), speicherHier());
// PaddleOCR takes up to 0.9 GB more: with less than 2 GB Tesseract reads alone, as before.
const mitPaddle = (speicher = speicherHier()) => speicher >= 2 * GB;

module.exports = function analyse({ db, dokumentOrdner, vorschauOrdner, onFertig, tessdata = path.join(__dirname, '..', 'resources', 'tessdata'),
  cacheOrdner = path.join(os.tmpdir(), 'mietshaus-ocr'), gleichzeitig = 1, paddleOrdner = path.join(tessdata, 'paddle') }) {
  const zweiter = mitPaddle() ? paddle({ ordner: paddleOrdner }) : null;
  // Documents left 'läuft' by a process that ended mid-read are not read again on their own (F-062).
  try { db.analyseAbgebrochen?.(); db.nachlesen?.(); } catch (e) { console.error('Analyse', e); }

  // Files inside the packaged app archive cannot be loaded by worker threads, so they are read from the unpacked copy.
  const ausserhalbAsar = (p) => p.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);

  // One recogniser per place ({ w: promise of the worker }). The language files are read where they lie: a cache would keep
  // the old ones after an update.
  const erkenner = new Set();
  const frei = [];
  const wartende = [];
  function neuerPlatz() {
    const { createWorker } = require('tesseract.js');
    const p = { w: createWorker(['deu', 'eng'], 1, {
      langPath: tessdata,
      gzip: false,
      cacheMethod: 'none',
      workerPath: ausserhalbAsar(require.resolve('tesseract.js/src/worker-script/node/index.js')),
      // Without a handler tesseract.js throws an unreadable image (a broken photo) out of its message handler and ends
      // the whole server; with it only this recognition fails (its promise rejects and the document is marked).
      errorHandler: () => {},
    }) };
    // One that could not start gives its place up, so the next page tries again.
    p.w.catch(() => { erkenner.delete(p); });
    erkenner.add(p);
    return p;
  }
  // A free recogniser, a new one while there are places left, or the next one that becomes free.
  const holen = () => frei.pop() ?? (erkenner.size < gleichzeitig ? neuerPlatz() : new Promise((ok) => { wartende.push(ok); }));
  function zurueck(p) {
    const weiter = wartende.shift();
    if (weiter) weiter(erkenner.has(p) ? p : neuerPlatz());
    else if (erkenner.has(p)) frei.push(p);
  }
  // When everything is read, one stays ready; the others give their memory back.
  async function aufraeumen() {
    while (frei.length > 1) {
      const p = frei.pop();
      erkenner.delete(p);
      await (await p.w).terminate();
    }
  }

  async function tesseract(bild) {
    const platz = await holen();
    let data, a;
    try {
      // A format that cannot be prepared (TIFF) is read as it is.
      a = await bereit.getrennt(bild).catch(() => null);
      ({ data } = await (await platz.w).recognize(a?.png ?? bild, {}, { text: true, blocks: true }));
    } finally { zurueck(platz); }
    // Besides the text, every line with its position and height: the sender's name is usually the largest writing at
    // the top (electron/belege.cjs: stellerErkennen).
    const zeilen = [];
    for (const b of data.blocks ?? []) for (const p of b.paragraphs ?? []) for (const l of p.lines ?? []) {
      const t = (l.text ?? '').trim();
      if (t) zeilen.push({ text: t, y: l.bbox.y0, hoehe: l.bbox.y1 - l.bbox.y0, links: l.bbox.x0, rechts: l.bbox.x1, ...(a ? { ort: bereit.zurueck(l.bbox, a) } : {}) });
    }
    return { text: data.text ?? '', zeilen };
  }

  // Both read the page at the same time. PaddleOCR reads poor scans far better; without it Tesseract's reading counts.
  async function ocr(bild) {
    const [t, p] = await Promise.all([tesseract(bild), zweiter?.lesen(bild).catch((e) => { console.error('PaddleOCR', e.message); return null; })]);
    if (!p?.length) return { ...t, zweifel: [] };
    const { zeilen, zweifel } = abgleich(p, t.text);
    return { text: zeilen.map((z) => z.text).join('\n'), zeilen, zweifel };
  }

  // The lines of a scanned page as shares of its size (0–1), to mark a value in the original at any zoom.
  const stellenVon = (bild, zeilen, seite) => {
    if (zeilen.some((z) => z.ort)) return zeilen.map((z) => ({ s: seite, t: z.text, ...z.ort }));
    const m = bildmasse.masse(bild);
    return m ? zeilen.map((z) => ({ s: seite, t: z.text, x: z.links / m.breite, y: z.y / m.hoehe, b: (z.rechts - z.links) / m.breite, h: z.hoehe / m.hoehe })) : [];
  };

  // Reads one stored document: returns its text, page count and whether OCR was needed.
  async function lesen(datei) {
    const ext = path.extname(datei).toLowerCase();
    const voll = path.join(dokumentOrdner(), datei);
    if (ext === '.pdf') {
      const r = await pdfGetrenntLesen(voll);
      // Leases, deeds, loans … are forms: their label and value belong side by side, as on the page (F-150).
      const unterlage = !!unterlagenArt(r.seiten.map((s) => s.text).join('\n\f\n'));
      let ocrNoetig = false;
      let layout = null;
      const stellen = [], zweifel = [];
      const seiten = [];
      // The scanned pages go to whoever is free; they are put together below in their order.
      const gelesen = new Map(r.seiten.filter((s) => s.bild).map((s) => [s, ocr(s.bild)]));
      for (const g of gelesen.values()) g.catch(() => {}); // reported where the page is used
      for (const s of r.seiten) {
        // Pages without a text layer are scans: their rendering is recognised and kept as a preview for Claude.
        if (s.bild) {
          ocrNoetig = true;
          const png = s.bild;
          fs.mkdirSync(vorschauOrdner(), { recursive: true });
          fs.writeFileSync(path.join(vorschauOrdner(), `${path.parse(datei).name}-${s.nr}.png`), png);
          const o = await gelesen.get(s);
          if (!seiten.length) layout = o.zeilen;
          stellen.push(...stellenVon(png, o.zeilen, s.nr));
          zweifel.push(...o.zweifel);
          seiten.push(o.text);
        } else seiten.push((unterlage || s.formular) && s.lage ? s.lage : s.text);
      }
      // An embedded e-invoice gives the exact invoice data.
      const e = r.xml ? erechnung.lesen(r.xml) : null;
      // Scanned pages past the OCR limit are named in the text, so a search does not silently miss them.
      const rest = r.ohneOcr ? `\n\f\n[${r.ohneOcr} weitere gescannte Seite(n) ohne Texterkennung – nur die ersten Seiten werden gelesen.]` : '';
      return { text: seiten.join('\n\f\n') + rest + (e ? `\n\f\n${erechnung.alsText(e)}` : ''), seiten: r.seiten.length, ocr: ocrNoetig, erechnung: e, layout, stellen, zweifel };
    }
    if (BILDER.has(ext)) {
      const bild = fs.readFileSync(voll);
      bildmasse.pruefen(bild);
      const o = await ocr(bild);
      // A photo with a rotation flag that could not be prepared is read as stored: its places would not fit.
      const gedreht = await require('exifr').orientation(bild).catch(() => 1);
      return { text: o.text, seiten: 1, ocr: true, layout: o.zeilen, zweifel: o.zweifel, foto: await fotoDaten(bild), stellen: (gedreht ?? 1) === 1 || o.zeilen.some((z) => z.ort) ? stellenVon(bild, o.zeilen, 1) : null };
    }
    if (ext === '.xml') {
      const xml = fs.readFileSync(voll, 'utf8');
      const e = erechnung.lesen(xml);
      if (e) return { text: erechnung.alsText(e), seiten: 1, ocr: false, erechnung: e };
    }
    if (TEXT.has(ext)) {
      const roh = fs.readFileSync(voll, 'utf8').slice(0, 2_000_000);
      return { text: /^\.html?$/.test(ext) ? htmlText(roh) : roh, seiten: 1, ocr: false };
    }
    if (OFFICE.has(ext)) return { text: officeText(fs.readFileSync(voll), ext), seiten: null, ocr: false };
    return { text: '', seiten: null, ocr: false };
  }

  // Works through all documents waiting for analysis in the background, as many at once as there are places.
  let leser = 0, beendet = false; // beendet: the database is about to be closed, no reader may touch it any more (F-168)
  const liste = [];
  // Deleted for good while it was being read, its number may belong to the next paper already, which must not get this
  // text (F-167). A paper whose file was exchanged meanwhile is read again.
  const gleicheDatei = (d) => !db.dokument || db.dokument(d.id)?.datei === d.datei;
  function verwerfen(d, neu) {
    if (!neu) db.neuLesenVerworfen(d.id);
    if (db.dokument(d.id)?.analyse === 'läuft') db.analyseZuruecksetzen(d.id);
  }
  async function leseWeiter() {
    leser++;
    try {
      while (!beendet) {
        // Taking a document and marking it as being read happen without a pause, so no two readers get the same one.
        if (!liste.length) liste.push(...db.zuAnalysieren());
        const neu = liste.shift();
        // Nothing new left: one of those to be read once more (neulesen.cjs).
        const d = neu ?? db.neuLesenNaechste?.();
        if (!d) return;
        try {
          if (neu) db.analyseBeginnen?.(d.id);
          const r = await lesen(d.datei);
          if (beendet) return;
          if (!gleicheDatei(d)) { verwerfen(d, neu); continue; }
          db[neu ? 'analyseSpeichern' : 'neuLesenErgebnis'](d.id, r.text, r.seiten, r.ocr, r.erechnung ?? null, r.layout ?? null, r.foto ?? null, r.stellen ?? null, r.zweifel ?? []);
        } catch (e) {
          if (beendet) return;
          if (!gleicheDatei(d)) { verwerfen(d, neu); continue; }
          db[neu ? 'analyseFehler' : 'neuLesenFehler'](d.id, String(e?.message ?? e));
        }
        onFertig?.(d.id, !neu);
      }
    } finally {
      // In the same step as finding nothing left: a document added a moment later must start a new reader.
      leser--;
    }
  }
  async function warteschlange() {
    await Promise.all(Array.from({ length: gleichzeitig - leser }, leseWeiter));
    if (!leser && !beendet) await aufraeumen();
  }

  // Copies files into the archive; identical files (same SHA-256) are only stored once. alsBenutzer: the data access of a
  // request (with its user), so the new document is logged under whoever uploaded it instead of the system.
  function importieren(pfade, { objekt_id = null, einheit_id = null, projekt_id = null, person_id = null, buchung_id = null, vorgang_id = null, typ = null, quelle = 'upload', status = 'postfach', alsBenutzer = null } = {}) {
    const dbA = alsBenutzer ?? db;
    fs.mkdirSync(dokumentOrdner(), { recursive: true });
    const out = [];
    for (const p of pfade) {
      let daten = fs.readFileSync(p);
      const sha256 = crypto.createHash('sha256').update(daten).digest('hex');
      let ext = path.extname(p).toLowerCase();
      // iPhone photos (HEIC) cannot be shown or read by the app: they become JPEG (macOS: built-in sips; elsewhere heic-convert).
      if (ext === '.heic' || ext === '.heif') {
        const jpeg = heicZuJpeg(p, daten);
        if (jpeg) { daten = jpeg; ext = '.jpg'; }
      }
      const datei = `${crypto.randomUUID()}${ext}`;
      const name = path.basename(p);
      // A photo taken for a house, a unit, a case or a project is filed there at once – no inbox, no questions.
      const foto = BILDER.has(ext) && !typ && !!(objekt_id || einheit_id || vorgang_id || projekt_id) && quelle === 'upload';
      // The file first, written completely under a temporary name, then the record: a failed write (disk full) leaves no
      // record without its file, which would make every new upload of the same file a "duplicate" of a broken entry.
      const ziel = path.join(dokumentOrdner(), datei);
      const tmp = `${ziel}.${process.pid}.tmp`;
      try { fs.writeFileSync(tmp, daten); fs.renameSync(tmp, ziel); } catch (err) { fs.rmSync(tmp, { force: true }); throw err; }
      let r;
      try {
        r = dbA.dokumentNeu({ objekt_id, einheit_id, projekt_id, person_id, buchung_id, vorgang_id, typ: foto ? 'Foto' : typ, titel: name.replace(/\.[^.]+$/, ''), datei, name,
          groesse: daten.length, sha256, quelle, status: foto ? 'abgelegt' : status });
      } catch (err) { fs.rmSync(ziel, { force: true }); throw err; }
      if (r.doppelt || r.wiederhergestellt) {
        // The archive has this file already: its copy stays – and is repaired if it went missing.
        const alt = dbA.dokument(r.id)?.datei;
        const altPfad = alt ? path.join(dokumentOrdner(), path.basename(alt)) : null;
        if (altPfad && altPfad !== ziel && !fs.existsSync(altPfad)) fs.renameSync(ziel, altPfad);
        else if (altPfad !== ziel) fs.rmSync(ziel, { force: true });
      }
      out.push({ ...r, name });
    }
    setImmediate(warteschlange);
    return out;
  }

  // Digits of a meter photo: the lines with their height (the counter is the largest), read on a black-and-white copy
  // twice – as one block and as sparse text – by a worker that only knows digits.
  let ziffernWorker = null;
  async function ziffernLesen(bild) {
    if (!ziffernWorker) {
      const { createWorker } = require('tesseract.js');
      ziffernWorker = await createWorker(['eng'], 1, { langPath: tessdata, gzip: false, cachePath: cacheOrdner, errorHandler: () => {},
        workerPath: ausserhalbAsar(require.resolve('tesseract.js/src/worker-script/node/index.js')) });
    }
    const { createCanvas, loadImage } = require('@napi-rs/canvas');
    bildmasse.pruefen(Buffer.isBuffer(bild) ? bild : Buffer.from(bild));
    const img = await loadImage(bild);
    // Large phone photos are scaled down to 1600 px: faster and no worse for digits.
    const f = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = createCanvas(Math.round(img.width * f), Math.round(img.height * f));
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0, c.width, c.height);
    const d = g.getImageData(0, 0, c.width, c.height);
    for (let i = 0; i < d.data.length; i += 4) {
      const v = d.data[i] * 0.3 + d.data[i + 1] * 0.59 + d.data[i + 2] * 0.11 > 128 ? 255 : 0;
      d.data[i] = d.data[i + 1] = d.data[i + 2] = v;
    }
    g.putImageData(d, 0, 0);
    const sw = c.toBuffer('image/png');
    const zeilen = [];
    for (const psm of ['6', '11']) {
      await ziffernWorker.setParameters({ tessedit_char_whitelist: '0123456789,.', tessedit_pageseg_mode: psm });
      const { data } = await ziffernWorker.recognize(sw, {}, { text: true, blocks: true });
      for (const b of data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) zeilen.push({ text: l.text.trim(), hoehe: l.bbox.y1 - l.bbox.y0 });
    }
    return zeilen;
  }

  return {
    importieren,
    warteschlange,
    ziffernLesen,
    neuAnalysieren: (id) => {
      db.analyseZuruecksetzen(id);
      setImmediate(warteschlange);
    },
    beenden: async () => {
      beendet = true;
      zweiter?.beenden();
      for (const p of erkenner) await p.w.then((w) => w.terminate(), () => {});
      if (ziffernWorker) await ziffernWorker.terminate();
    },
  };
};

module.exports.htmlText = htmlText;
module.exports.plaetze = plaetze;
module.exports.plaetzeHier = plaetzeHier;
module.exports.mitPaddle = mitPaddle;
module.exports.heicZuJpeg = (...a) => heicZuJpeg(...a);

// HEIC/HEIF → JPEG, or null when it cannot be converted (the file is then kept as it is).
function heicZuJpeg(datei, daten) {
  if (process.platform === 'darwin') {
    const tmp = path.join(os.tmpdir(), `${crypto.randomUUID()}.jpg`);
    try {
      require('node:child_process').execFileSync('/usr/bin/sips', ['-s', 'format', 'jpeg', datei, '--out', tmp], { stdio: 'ignore' });
      return fs.readFileSync(tmp);
    } catch { return null; } finally { fs.rmSync(tmp, { force: true }); }
  }
  try {
    // heic-convert works in pure JavaScript but returns a promise; run it in a child process to keep importieren synchronous.
    const skript = `require(${JSON.stringify(require.resolve('heic-convert'))})({ buffer: require('fs').readFileSync(process.argv[1]), format: 'JPEG', quality: 0.9 })
      .then((b) => process.stdout.write(Buffer.from(b)))`;
    return require('node:child_process').execFileSync(process.execPath, ['-e', skript, datei], { maxBuffer: 200 * 1024 * 1024, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
  } catch { return null; }
}
