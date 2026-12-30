// Makes a scan or a photo of a paper ready for text recognition (E-44): shadows evened out, grain softened, lines set
// straight, small pictures enlarged. Only a copy is changed, and it runs in a thread of its own so the server keeps
// answering. The picture's own size and the way back to it come along, so a value is marked at its place in the original.
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');

// More than this only costs time: 6 megapixels are an A4 page at 250 dpi.
const MAX_PIXEL = 6_000_000, MIN_BREITE = 1100, MAX_WINKEL = 10;
const GRAD = Math.PI / 180;

// Brightness of every pixel, softened a little (3 × 3).
function helligkeit(p, w, h) {
  const roh = new Float32Array(w * h);
  for (let i = 0; i < roh.length; i++) roh[i] = 0.3 * p[i * 4] + 0.59 * p[i * 4 + 1] + 0.11 * p[i * 4 + 2];
  const g = roh.slice();
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    g[i] = (4 * roh[i] + 2 * (roh[i - 1] + roh[i + 1] + roh[i - w] + roh[i + w]) + roh[i - w - 1] + roh[i - w + 1] + roh[i + w - 1] + roh[i + w + 1]) / 16;
  }
  return g;
}

// Every pixel against the average around it: paper becomes white and writing dark, in the light and in the shadow.
function ausgleichen(g, w, h) {
  const s = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let zeile = 0;
    for (let x = 0; x < w; x++) { zeile += g[y * w + x]; s[(y + 1) * (w + 1) + x + 1] = s[y * (w + 1) + x + 1] + zeile; }
  }
  const r = Math.max(8, Math.round(w / 40)), aus = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) {
    const o = Math.max(0, y - r), u = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const l = Math.max(0, x - r), k = Math.min(w, x + r + 1);
      const mittel = (s[u * (w + 1) + k] - s[o * (w + 1) + k] - s[u * (w + 1) + l] + s[o * (w + 1) + l]) / ((u - o) * (k - l));
      aus[y * w + x] = mittel < 8 ? 255 : ((g[y * w + x] / mittel - 0.3) / 0.63) * 255;
    }
  }
  return aus;
}

// The angle at which the dark pixels fall into the clearest lines.
function neigung(b, w, h) {
  const punkte = [], schritt = Math.max(2, Math.round(w / 800));
  for (let y = 0; y < h; y += schritt) for (let x = 0; x < w; x += schritt) if (b[y * w + x] < 150) punkte.push(x - w / 2, y);
  const guete = (grad) => {
    const t = Math.tan(grad * GRAD), zeilen = new Float64Array(h + 1);
    for (let i = 0; i < punkte.length; i += 2) zeilen[Math.max(0, Math.min(h, Math.round((punkte[i + 1] - punkte[i] * t) / 2 + h / 4)))]++;
    let summe = 0;
    for (let i = 1; i < zeilen.length; i++) summe += (zeilen[i] - zeilen[i - 1]) ** 2;
    return summe;
  };
  let bester = 0, wert = guete(0) * 1.02;
  const pruefen = (a) => { const v = guete(a); if (v > wert) { wert = v; bester = a; } };
  for (let a = -MAX_WINKEL; a <= MAX_WINKEL; a++) pruefen(a);
  const grob = bester;
  for (let k = -4; k <= 4; k++) pruefen(grob + k / 5);
  return Math.abs(bester) < 0.3 ? 0 : bester;
}

// Returns { png, winkel, w, h }: w × h is the prepared picture. The picture is shown as the camera was held:
// loadImage turns it by its rotation flag, as a browser does.
async function aufbereiten(daten) {
  const { createCanvas, loadImage } = require('@napi-rs/canvas');
  const bild = await loadImage(Buffer.from(daten));
  const faktor = Math.min(bild.width < MIN_BREITE ? 1.8 : 1, Math.sqrt(MAX_PIXEL / (bild.width * bild.height)));
  const w = Math.max(1, Math.round(bild.width * faktor)), h = Math.max(1, Math.round(bild.height * faktor));
  const c = createCanvas(w, h), g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, h);
  g.drawImage(bild, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h), b = ausgleichen(helligkeit(d.data, w, h), w, h);
  const winkel = neigung(b, w, h);
  for (let i = 0; i < b.length; i++) { d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = b[i]; d.data[i * 4 + 3] = 255; }
  g.putImageData(d, 0, 0);
  let fertig = c;
  if (winkel) {
    fertig = createCanvas(w, h);
    const f = fertig.getContext('2d');
    f.fillStyle = '#fff';
    f.fillRect(0, 0, w, h);
    f.translate(w / 2, h / 2);
    f.rotate(-winkel * GRAD);
    f.drawImage(c, -w / 2, -h / 2);
  }
  return { png: fertig.toBuffer('image/png'), winkel, w, h };
}

// A line's box in the prepared picture → its place in the original, as shares of the shown size (0–1).
function zurueck({ x0, y0, x1, y1 }, a) {
  const c = Math.cos(a.winkel * GRAD), s = Math.sin(a.winkel * GRAD);
  // All four corners turned back; a slanted line gets the box around it.
  const ecken = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => [(x - a.w / 2) * c - (y - a.h / 2) * s + a.w / 2, (x - a.w / 2) * s + (y - a.h / 2) * c + a.h / 2]);
  const klemmen = (v) => Math.min(1, Math.max(0, v));
  const xs = ecken.map((e) => e[0] / a.w), ys = ecken.map((e) => e[1] / a.h);
  const x = klemmen(Math.min(...xs)), y = klemmen(Math.min(...ys));
  return { x, y, b: klemmen(Math.max(...xs)) - x, h: klemmen(Math.max(...ys)) - y };
}

if (!isMainThread && workerData?.aufbereiten) {
  aufbereiten(workerData.aufbereiten).then((wert) => parentPort.postMessage({ wert }), (e) => parentPort.postMessage({ fehler: String(e?.message ?? e) }));
}
const getrennt = (daten) => new Promise((ok, nein) => {
  const w = new Worker(__filename, { workerData: { aufbereiten: daten } });
  w.once('message', (m) => (m.fehler ? nein(new Error(m.fehler)) : ok({ ...m.wert, png: Buffer.from(m.wert.png) })));
  w.once('error', nein);
  w.once('exit', () => nein(new Error('Das Bild ließ sich nicht aufbereiten.')));
});

module.exports = { aufbereiten, getrennt, zurueck };
