// Page pictures for Claude: Claude Desktop refuses results over about 1 MB, and a phone photo alone has 3 to 8. So the
// longer side is at most 1500 pixels, which stays readable, and several pages share the room.
const fs = require('node:fs');
const path = require('node:path');
const bildmasse = require('./bildmasse.cjs');
const { pdfSeitenGetrennt } = require('./pdfprozess.cjs');
const BILD = /\.(png|jpe?g|gif|webp|bmp)$/i;
const RAUM = 600_000; // bytes of all pictures of one answer; as base64 a third more
const HOECHSTENS = 6;

async function verkleinert(daten, raum) {
  const { createCanvas, loadImage } = require('@napi-rs/canvas');
  bildmasse.pruefen(daten);
  const bild = await loadImage(daten);
  let kante = 1500, jpeg = null;
  for (const guete of [75, 60, 50, 45, 40]) {
    const f = Math.min(1, kante / Math.max(bild.width, bild.height));
    const c = createCanvas(Math.max(1, Math.round(bild.width * f)), Math.max(1, Math.round(bild.height * f))), g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bild, 0, 0, c.width, c.height);
    jpeg = c.toBuffer('image/jpeg', guete);
    if (jpeg.length <= raum) break;
    kante *= 0.8;
  }
  return jpeg;
}

// The pages asked for as [{ nr, jpeg }]: photos, kept previews of scanned pages, and other PDF pages drawn on demand.
async function seitenbilder(ordner, datei, seiten) {
  const liste = seiten.slice(0, HOECHSTENS), voll = path.join(ordner, datei), raum = RAUM / Math.max(1, liste.length);
  if (BILD.test(datei)) return [{ nr: 1, jpeg: await verkleinert(fs.readFileSync(voll), RAUM) }];
  if (!/\.pdf$/i.test(datei)) return [];
  const vorschau = (nr) => path.join(ordner, 'vorschau', `${path.parse(datei).name}-${nr}.png`);
  const roh = new Map(liste.filter((nr) => fs.existsSync(vorschau(nr))).map((nr) => [nr, fs.readFileSync(vorschau(nr))]));
  const offen = liste.filter((nr) => !roh.has(nr));
  if (offen.length && fs.existsSync(voll)) for (const s of await pdfSeitenGetrennt(voll, offen)) roh.set(s.nr, Buffer.from(s.bild));
  const fertig = [];
  for (const nr of liste) if (roh.has(nr)) fertig.push({ nr, jpeg: await verkleinert(roh.get(nr), raum) });
  return fertig;
}

module.exports = { seitenbilder, HOECHSTENS };
