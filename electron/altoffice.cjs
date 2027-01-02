// Text of the old binary office files: Word (.doc) and Excel (.xls) from version 97. Both are containers with named
// streams inside ("compound file"). Every position read from the file is checked: a damaged one gives an error, never a hang.
const ALT = new Set(['.doc', '.xls']);
const KENNUNG = Buffer.from('d0cf11e0a1b11ae1', 'hex');
const KAPUTT = 'Die Datei ist beschädigt.', GESCHUETZT = 'Die Datei ist mit einem Kennwort geschützt.';
const ZU_ALT = 'Die Datei stammt aus einer Version vor Office 97. Bitte als PDF speichern.';
const istAlt = (b) => b.subarray(0, 8).equals(KENNUNG);
const cp1252 = new TextDecoder('windows-1252');

// The streams of the container: name → content.
function behaelter(b) {
  const gross = 1 << b.readUInt16LE(30), klein = 1 << b.readUInt16LE(32), grenze = b.readUInt32LE(56);
  if (gross !== 512 && gross !== 4096) throw new Error(KAPUTT);
  const sektor = (n) => b.subarray((n + 1) * gross, (n + 2) * gross);
  // No chain has more links than the file has sectors: a longer one runs in a circle.
  const kette = (start, tabelle, lesen, hoechstens = b.length / gross) => {
    const teile = [];
    for (let n = start; n < 0xfffffffa; n = tabelle[n]) {
      if (n >= tabelle.length || teile.length > hoechstens) throw new Error(KAPUTT);
      teile.push(lesen(n));
    }
    return Buffer.concat(teile);
  };
  const zahlen = (x) => Array.from({ length: x.length >> 2 }, (_, i) => x.readUInt32LE(i * 4));
  const fatSektoren = zahlen(b.subarray(76, 512));
  for (let n = b.readUInt32LE(68), i = 0; n < 0xfffffffa; i++) {
    if (i * gross > b.length) throw new Error(KAPUTT);
    const z = zahlen(sektor(n));
    n = z.pop() ?? 0xfffffffe;
    fatSektoren.push(...z);
  }
  const belegt = fatSektoren.filter((n) => n < 0xfffffffa);
  if (belegt.length > b.length / gross) throw new Error(KAPUTT);
  const fat = belegt.flatMap((n) => zahlen(sektor(n)));
  const verzeichnis = kette(b.readUInt32LE(48), fat, sektor), eintraege = [];
  for (let i = 0; i + 128 <= verzeichnis.length; i += 128) {
    const e = verzeichnis.subarray(i, i + 128), lang = e.readUInt16LE(64);
    eintraege.push({ name: e.toString('utf16le', 0, Math.max(0, Math.min(64, lang) - 2)), art: e[66], start: e.readUInt32LE(116), groesse: e.readUInt32LE(120) });
  }
  const wurzel = eintraege.find((e) => e.art === 5);
  if (!wurzel) throw new Error(KAPUTT);
  const kleinTabelle = zahlen(kette(b.readUInt32LE(60), fat, sektor)), kleine = kette(wurzel.start, fat, sektor);
  return (name) => {
    const e = eintraege.find((x) => x.art === 2 && x.name === name);
    return e && (e.groesse < grenze ? kette(e.start, kleinTabelle, (n) => kleine.subarray(n * klein, (n + 1) * klein), kleine.length / klein) : kette(e.start, fat, sektor)).subarray(0, e.groesse);
  };
}

// Word: the text lies in pieces, each in one byte or two per character. Where a table row ends is a property of its paragraph.
function word(strom) {
  const w = strom('WordDocument');
  if (!w || w.readUInt16LE(0) !== 0xa5ec || w.readUInt16LE(2) < 101) throw new Error(ZU_ALT);
  const kennzeichen = w.readUInt16LE(10);
  if (kennzeichen & 0x100) throw new Error(GESCHUETZT);
  const t = strom(kennzeichen & 0x200 ? '1Table' : '0Table');
  if (!t) throw new Error(w.readUInt16LE(2) < 193 ? ZU_ALT : KAPUTT);
  const bereich = (pos) => t.subarray(w.readUInt32LE(pos), w.readUInt32LE(pos) + w.readUInt32LE(pos + 4));
  const zeilenende = new Set();
  const seiten = bereich(0x102), wieviel = Math.max(0, Math.floor((seiten.length - 4) / 8));
  for (let i = 0; i < wieviel; i++) {
    const s = w.subarray((seiten.readUInt32LE((wieviel + 1) * 4 + i * 4) & 0x3fffff) * 512).subarray(0, 512), n = s[511];
    if (s.length < 512 || (n + 1) * 4 + n * 13 > 511) continue;
    for (let j = 0; j < n; j++) {
      const p = s[(n + 1) * 4 + j * 13] * 2;
      if (p && s.subarray(p, p + 1 + (s[p] ? s[p] * 2 - 1 : 1 + s[p + 1] * 2)).includes(Buffer.from([0x17, 0x24, 1]))) zeilenende.add(s.readUInt32LE(j * 4 + 4));
    }
  }
  const clx = bereich(0x1a2);
  let p = 0, aus = '';
  while (clx[p] === 1) p += 3 + clx.readUInt16LE(p + 1);
  if (clx[p] !== 2) throw new Error(KAPUTT);
  const plc = clx.subarray(p + 5, p + 5 + clx.readUInt32LE(p + 1)), n = Math.floor((plc.length - 4) / 12), ende = w.readUInt32LE(0x4c);
  for (let i = 0; i < n; i++) {
    const von = plc.readUInt32LE(i * 4), bis = Math.min(ende, plc.readUInt32LE(i * 4 + 4)), fc = plc.readUInt32LE((n + 1) * 4 + i * 8 + 2);
    if (bis <= von) continue;
    const schmal = (fc & 0x40000000) !== 0, start = schmal ? (fc & 0x3fffffff) >>> 1 : fc & 0x3fffffff, breite = schmal ? 1 : 2;
    const stueck = w.subarray(start, start + (bis - von) * breite);
    const text = schmal ? cp1252.decode(stueck) : stueck.toString('utf16le');
    aus += text.replace(/\x07/g, (_, k) => (zeilenende.has(start + (k + 1) * breite) ? '\n' : '\t'));
  }
  // Fields keep what they show, not their instruction (a link's address, a page number's code).
  let vorher;
  do { vorher = aus; aus = aus.replace(/\x13[^\x13\x14\x15]*(?:\x14([^\x13\x15]*))?\x15/g, (_, sichtbar) => sichtbar ?? ''); } while (aus !== vorher);
  return aus.replace(/[\r\x0b\x0c\x0e]/g, '\n').replace(/\x1e/g, '-').replace(/\xa0/g, ' ').replace(/[\x00-\x08\x10-\x1f]/g, '');
}

// Reads across the records a long list of texts is cut into; a text cut in two says again how wide its characters are.
function leser(teile) {
  let i = 0, p = 0;
  const sichern = () => { while (i < teile.length && p >= teile[i].length) { i++; p = 0; } if (i >= teile.length) throw new Error(KAPUTT); };
  const byte = () => { sichern(); return teile[i][p++]; };
  const u16 = () => byte() | (byte() << 8), u32 = () => (u16() | (u16() << 16)) >>> 0;
  const weg = (n) => { while (n > 0) { sichern(); const m = Math.min(n, teile[i].length - p); p += m; n -= m; } };
  return { u16, u32, weg, byte, text(n) {
    let art = byte(), aus = '';
    const laeufe = art & 8 ? u16() : 0, zusatz = art & 4 ? u32() : 0;
    while (n > 0) {
      if (p >= teile[i].length) { sichern(); art = byte(); }
      const breite = art & 1 ? 2 : 1, m = Math.min(n, Math.floor((teile[i].length - p) / breite));
      if (!m) throw new Error(KAPUTT);
      aus += teile[i].toString(breite === 2 ? 'utf16le' : 'latin1', p, p + m * breite);
      p += m * breite; n -= m;
    }
    weg(laeufe * 4 + zusatz);
    return aus;
  } };
}

// Excel: sheets, each [name, rows of cells]. zelle(number, format number, format code, 1904) writes a number as its cell shows it.
function excel(strom, zelle) {
  const b = strom('Workbook');
  if (!b) throw new Error(ZU_ALT);
  const blaetter = [], texte = [], formate = new Map(), zellformat = [];
  let ab1904 = false;
  // The records of one part, up to its end. A chart inside a sheet is a part of its own: its numbers are left out.
  function* saetze(pos) {
    let tiefe = 0;
    while (pos + 4 <= b.length) {
      const art = b.readUInt16LE(pos), teile = [];
      do { const lang = b.readUInt16LE(pos + 2); teile.push(b.subarray(pos + 4, pos + 4 + lang)); pos += 4 + lang; } while (pos + 4 <= b.length && b.readUInt16LE(pos) === 0x3c);
      if (art === 0x809) tiefe++;
      if (tiefe === 1) yield [art, teile[0], teile];
      if (art === 0x0a && --tiefe <= 0) return;
    }
  }
  for (const [art, d, teile] of saetze(0)) {
    if (art === 0x809 && d.readUInt16LE(0) !== 0x600) throw new Error(ZU_ALT);
    if (art === 0x2f) throw new Error(GESCHUETZT);
    if (art === 0x22) ab1904 = d.readUInt16LE(0) === 1;
    if (art === 0x85 && d[5] === 0) blaetter.push([d.readUInt32LE(0), leser([d.subarray(7)]).text(d[6])]);
    if (art === 0x41e) formate.set(d.readUInt16LE(0), leser([d.subarray(4)]).text(d.readUInt16LE(2)));
    if (art === 0xe0) zellformat.push(d.readUInt16LE(2));
    if (art === 0xfc) { const l = leser(teile); l.u32(); for (let n = l.u32(); n > 0; n--) texte.push(l.text(l.u16())); }
  }
  const kurz = (d, pos) => { const r = d.readInt32LE(pos), z = r & 2 ? r >> 2 : (() => { const x = Buffer.alloc(8); x.writeInt32LE(r & ~3, 4); return x.readDoubleLE(0); })(); return r & 1 ? z / 100 : z; };
  return blaetter.map(([pos, name]) => {
    const zeilen = new Map();
    let offen = null;
    const setzen = (z, s, v) => { if (!zeilen.has(z)) zeilen.set(z, new Map()); zeilen.get(z).set(s, v); };
    const zahl = (z, s, xf, v) => setzen(z, s, zelle(v, zellformat[xf] ?? 0, formate.get(zellformat[xf]), ab1904));
    for (const [art, d, teile] of saetze(pos)) {
      if (d.length < 6) continue;
      const z = d.readUInt16LE(0), s = d.readUInt16LE(2);
      if (art === 0xfd) setzen(z, s, texte[d.readUInt32LE(6)] ?? '');
      else if (art === 0x203) zahl(z, s, d.readUInt16LE(4), d.readDoubleLE(6));
      else if (art === 0x27e) zahl(z, s, d.readUInt16LE(4), kurz(d, 6));
      else if (art === 0xbd) for (let i = 0; 4 + (i + 1) * 6 <= d.length - 2; i++) zahl(z, s + i, d.readUInt16LE(4 + i * 6), kurz(d, 6 + i * 6));
      else if (art === 0x204 || art === 0xd6) setzen(z, s, leser([d.subarray(8)]).text(d.readUInt16LE(6)));
      else if (art === 0x205) { if (!d[7]) setzen(z, s, d[6] ? 'ja' : 'nein'); }
      else if (art === 0x06) {
        if (d.readUInt16LE(12) !== 0xffff) zahl(z, s, d.readUInt16LE(4), d.readDoubleLE(6));
        else if (d[6] === 0) offen = [z, s];
        else if (d[6] === 1) setzen(z, s, d[8] ? 'ja' : 'nein');
      } else if (art === 0x207 && offen) { const l = leser(teile); setzen(...offen, l.text(l.u16())); offen = null; }
    }
    return [name, [...zeilen].sort((x, y) => x[0] - y[0]).map(([, z]) => [...z].sort((x, y) => x[0] - y[0]).map(([, v]) => v))];
  });
}

const fest = (f) => (b, ...x) => { try { return f(behaelter(b), ...x); } catch (e) { throw e instanceof RangeError || e.code ? new Error(KAPUTT) : e; } };
module.exports = { ALT, istAlt, altWord: fest(word), altExcel: fest(excel) };
