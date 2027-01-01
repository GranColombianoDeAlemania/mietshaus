// Learns where a sender writes a value (E-47): the words beside one the user corrected („Ihr Nutzeranteil 512,40 €“) lead to
// the value in the next letter of the same sender. Only a place that is found exactly once counts – no answer otherwise.
const { beschriftet, NUMMER, GELD, norm, ct } = require('./felder.cjs');
const { daten } = require('./briefart.cjs');

const WERTE = {
  betrag_ct: (z) => [...z.matchAll(new RegExp(String.raw`(?<![\d,.])${GELD}(?!\d|\s?%)`, 'g'))].map((m) => ({ von: m.index, bis: m.index + m[0].length, wert: ct(m[0]) })),
  datum: (z) => daten(z).map((x) => ({ von: x.von, bis: x.bis, wert: x.iso })),
  rechnungsnr: (z) => [...z.matchAll(new RegExp(String.raw`(?<![\p{L}\d\-\/.,])${NUMMER}(?![\p{L}\d]|[,.]\d)`, 'gu'))].map((m) => ({ von: m.index, bis: m.index + m[0].length, wert: m[0] })),
};
WERTE.faellig = WERTE.datum;
const FELDER = Object.keys(WERTE);
const wort = (s) => norm(s).replace(/\beur\b/g, '').replace(/[^a-z]+/g, ' ').trim();

// All values of this kind, each with the words before it (none: those of the line above).
function stellen(text, feld) {
  const zeilen = beschriftet(text), aus = [];
  zeilen.forEach((z, i) => {
    let ab = 0;
    for (const x of WERTE[feld](z)) {
      const davor = wort(z.slice(ab, x.von));
      ab = x.bis;
      const anker = davor.length >= 3 ? davor : aus.at(-1)?.i !== i && wort(zeilen[i - 1]).length >= 3 ? `^${wort(zeilen[i - 1])}` : null;
      aus.push({ i, anker, wert: x.wert });
    }
  });
  return aus;
}
const gleich = (a, b) => (typeof a === 'string' ? norm(a).replace(/\s/g, '') === norm(b).replace(/\s/g, '') : a === b);
const eindeutig = (liste, anker) => { const w = [...new Set(liste.filter((x) => x.anker === anker).map((x) => x.wert))]; return w.length === 1 ? w[0] : null; };

// korrigiert: { text, wert } of a letter the user corrected; andere: filed letters of this sender, which must not contradict.
function wieKorrigiert(text, feld, korrigiert, andere) {
  const alt = stellen(korrigiert.text, feld), neu = stellen(text, feld);
  for (const { anker, wert } of alt) {
    if (!anker || !gleich(wert, korrigiert.wert) || eindeutig(alt, anker) == null) continue;
    const gefunden = eindeutig(neu, anker);
    if (gefunden == null) continue;
    if (andere.some((d) => { const w = d.wert == null ? null : eindeutig(stellen(d.text, feld), anker); return w != null && !gleich(w, d.wert); })) continue;
    return gefunden;
  }
  return null;
}

module.exports = { wieKorrigiert, FELDER };
