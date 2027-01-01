// Reads the text of a scan or photo with PaddleOCR (PP-OCRv6 small, resources/tessdata/paddle; E-46): one model finds the
// lines, the other reads each of them. It runs in a process of its own (as pdfprozess.cjs does): when memory runs out only
// this process ends and the page is read by Tesseract alone. One page at a time; after a minute without work it ends.
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { fork } = require('node:child_process');

// A picture's longer side: more only costs time and memory. An A4 page at 200 dpi has 2339 dots.
const MAX_SEITE = 2400, MAX_SUCHE = 1600;
// From the models' settings: a dot counts as writing, a line counts at all, and how far its box is widened.
const PUNKT = 0.2, ZEILE = 0.45, WEITEN = 1.4, ZEILENHOEHE = 48;
const GRENZE = 3 * 60_000, RUHE = 60_000;

// Pixels → the models' input: blue, green, red one after the other, each normalised.
function eingabe(c, mittel, streuung) {
  const p = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, n = c.width * c.height, a = new Float32Array(n * 3);
  for (let k = 0; k < 3; k++) for (let i = 0; i < n; i++) a[k * n + i] = (p[i * 4 + 2 - k] / 255 - mittel[k]) / streuung[k];
  return a;
}

// The map of writing (0–1 per dot) → one slanted box per connected patch: { x, y } its middle, b × h, winkel.
function kaesten(karte, w, h) {
  const da = new Uint8Array(w * h), stapel = new Int32Array(w * h), out = [];
  for (let s = 0; s < da.length; s++) {
    if (da[s] || karte[s] <= PUNKT) continue;
    let n = 0, ende = 1, summe = 0, mx = 0, my = 0, xx = 0, yy = 0, xy = 0;
    stapel[0] = s; da[s] = 1;
    const dazu = (j) => { if (!da[j] && karte[j] > PUNKT) { da[j] = 1; stapel[ende++] = j; } };
    while (n < ende) {
      const i = stapel[n++], x = i % w, y = (i - x) / w;
      summe += karte[i]; mx += x; my += y; xx += x * x; yy += y * y; xy += x * y;
      if (x > 0) dazu(i - 1);
      if (x < w - 1) dazu(i + 1);
      if (y > 0) dazu(i - w);
      if (y < h - 1) dazu(i + w);
    }
    if (n < 12 || summe / n < ZEILE) continue;
    mx /= n; my /= n;
    let winkel = 0.5 * Math.atan2(2 * (xy / n - mx * my), xx / n - mx * mx - yy / n + my * my);
    if (Math.abs(winkel) > 0.6) winkel = 0; // a short word or a single sign has no direction
    const c = Math.cos(winkel), t = Math.sin(winkel);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let k = 0; k < n; k++) {
      const x = stapel[k] % w - mx, y = Math.floor(stapel[k] / w) - my, u = x * c + y * t, v = y * c - x * t;
      if (u < u0) u0 = u;
      if (u > u1) u1 = u;
      if (v < v0) v0 = v;
      if (v > v1) v1 = v;
    }
    const b = u1 - u0 + 1, hoch = v1 - v0 + 1, rand = b * hoch * WEITEN / (b + hoch), um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
    if (hoch >= 3) out.push({ x: mx + um * c - vm * t, y: my + um * t + vm * c, b: b + rand, h: hoch + rand, winkel });
  }
  return out;
}

// Boxes side by side are one line, as on the page; straight = as if the page lay straight.
function zeilenOrdnen(teile, w, h) {
  const neigungen = teile.filter((t) => t.b > 5 * t.h).map((t) => t.winkel).sort((a, b) => a - b), schraeg = Math.tan(neigungen[neigungen.length >> 1] ?? 0);
  for (const t of teile) t.gerade = t.y - t.x * schraeg;
  const reihen = [];
  for (const t of [...teile].sort((a, b) => a.gerade - b.gerade)) {
    const r = reihen.at(-1);
    if (r && Math.abs(r[0].gerade - t.gerade) < Math.min(r[0].h, t.h) * 0.5) r.push(t); else reihen.push([t]);
  }
  return reihen.map((r) => {
    r.sort((a, b) => a.x - b.x);
    const ecken = r.flatMap((t) => [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => [t.x + (i * t.b * Math.cos(t.winkel) - j * t.h * Math.sin(t.winkel)) / 2, t.y + (i * t.b * Math.sin(t.winkel) + j * t.h * Math.cos(t.winkel)) / 2]));
    const klemmen = (v) => Math.min(1, Math.max(0, v)), xs = ecken.map((e) => e[0]), ys = ecken.map((e) => e[1]);
    const x = klemmen(Math.min(...xs) / w), y = klemmen(Math.min(...ys) / h), hoehe = Math.max(...r.map((t) => t.h));
    return { text: r.map((t) => t.text).join(' ').replace(/(?<=\p{L}\p{L}|\d)\s*·\s*(?=[\p{L}\d])/gu, ' · '), y: Math.round(r[0].gerade - hoehe / 2), hoehe: Math.round(hoehe), links: Math.round(Math.min(...xs)), rechts: Math.round(Math.max(...xs)),
      ort: { x, y, b: klemmen(Math.max(...xs) / w) - x, h: klemmen(Math.max(...ys) / h) - y } };
  });
}

// The models, loaded once per process.
async function laden(ordner) {
  const ort = require('onnxruntime-node'), { createCanvas, loadImage } = require('@napi-rs/canvas');
  // Without the arena the memory of a large page is given back at once.
  const wahl = { intraOpNumThreads: Math.max(1, Math.min(4, os.availableParallelism() >> 1)), enableCpuMemArena: false, enableMemPattern: false };
  const suche = await ort.InferenceSession.create(path.join(ordner, 'zeilen.onnx'), wahl), lese = await ort.InferenceSession.create(path.join(ordner, 'text.onnx'), wahl);
  const zeichen = ['', ...JSON.parse(fs.readFileSync(path.join(ordner, 'zeichen.json'), 'utf8')), ' '];
  const rechnen = async (s, c, mittel, streuung) => (await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', eingabe(c, mittel, streuung), [1, 3, c.height, c.width]) }))[s.outputNames[0]];

  // One line, cut out straight and scaled to the height the model expects → its text.
  async function zeileLesen(seite, k) {
    const breite = Math.max(16, Math.min(3200, Math.ceil(k.b / k.h * ZEILENHOEHE)));
    const c = createCanvas(Math.max(breite, 320), ZEILENHOEHE), g = c.getContext('2d');
    g.fillStyle = 'rgb(127,127,127)';
    g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    g.beginPath(); g.rect(0, 0, breite, ZEILENHOEHE); g.clip();
    g.translate(breite / 2, ZEILENHOEHE / 2); g.scale(breite / k.b, ZEILENHOEHE / k.h); g.rotate(-k.winkel);
    g.drawImage(seite, -k.x, -k.y);
    const { data, dims: [, schritte, arten] } = await rechnen(lese, c, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5]);
    let text = '', vor = 0;
    for (let i = 0; i < schritte; i++) {
      let bestes = 0;
      for (let j = 1, o = i * arten; j < arten; j++) if (data[o + j] > data[o + bestes]) bestes = j;
      if (bestes && bestes !== vor) text += zeichen[bestes];
      vor = bestes;
    }
    return text.trim();
  }

  return async (daten) => {
    // loadImage turns the picture by its rotation flag, as a browser does.
    const bild = await loadImage(daten), f = Math.min(1, MAX_SEITE / Math.max(bild.width, bild.height));
    const seite = createCanvas(Math.max(1, Math.round(bild.width * f)), Math.max(1, Math.round(bild.height * f))), g = seite.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, seite.width, seite.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(bild, 0, 0, seite.width, seite.height);
    // The model wants sides divisible by 32.
    const s = Math.min(1, MAX_SUCHE / Math.max(seite.width, seite.height)), mass = (x) => Math.max(32, Math.round(x * s / 32) * 32);
    const klein = createCanvas(mass(seite.width), mass(seite.height)), kg = klein.getContext('2d');
    kg.imageSmoothingQuality = 'high';
    kg.drawImage(seite, 0, 0, klein.width, klein.height);
    const sx = seite.width / klein.width, sy = seite.height / klein.height;
    const teile = [];
    for (const k of kaesten((await rechnen(suche, klein, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225])).data, klein.width, klein.height)) {
      const t = { x: k.x * sx, y: k.y * sy, b: k.b * sx, h: k.h * sy, winkel: k.winkel };
      t.text = await zeileLesen(seite, t);
      if (t.text) teile.push(t);
    }
    return zeilenOrdnen(teile, seite.width, seite.height);
  };
}

if (process.env.MIETSHAUS_PADDLE && process.send) {
  let leser = null;
  process.on('message', async ({ daten }) => {
    try { leser ??= laden(process.env.MIETSHAUS_PADDLE); process.send({ wert: await (await leser)(Buffer.from(daten)) }); }
    catch (e) { process.send({ fehler: String(e?.message ?? e) }); }
  });
  process.on('disconnect', () => process.exit(0));
}

// { lesen(picture) → the lines, or an error; beenden }.
module.exports = function paddle({ ordner }) {
  let kind = null, ruhe = null, kette = Promise.resolve();
  function starten() {
    kind = fork(__filename, [], { serialization: 'advanced', execArgv: [], stdio: ['ignore', 'ignore', 'inherit', 'ipc'], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', MIETSHAUS_PADDLE: ordner } });
    // Whoever works in the app goes first.
    try { os.setPriority(kind.pid, 10); } catch { /* not allowed here */ }
    const k = kind;
    k.on('error', () => {});
    k.once('exit', () => { if (kind === k) kind = null; });
  }
  function beenden() { clearTimeout(ruhe); kind?.kill('SIGKILL'); kind = null; }
  const eine = (daten) => new Promise((ok, nein) => {
    clearTimeout(ruhe);
    if (!kind) starten();
    const k = kind;
    const ende = (fn, x) => {
      clearTimeout(uhr); k.off('message', antwort); k.off('exit', weg);
      ruhe = setTimeout(beenden, RUHE); ruhe.unref();
      fn(x);
    };
    const antwort = (m) => (m.fehler ? ende(nein, new Error(m.fehler)) : ende(ok, m.wert)), weg = () => ende(nein, new Error('PaddleOCR wurde beendet, vermutlich fehlte Speicher.'));
    const uhr = setTimeout(() => k.kill('SIGKILL'), GRENZE);
    k.on('message', antwort); k.once('exit', weg);
    k.send({ daten }, (e) => { if (e) k.kill('SIGKILL'); });
  });
  return {
    lesen: (daten) => { const r = kette.then(() => eine(daten)); kette = r.catch(() => {}); return r; },
    beenden,
    pid: () => kind?.pid ?? null,
  };
};
Object.assign(module.exports, { kaesten, zeilenOrdnen });
