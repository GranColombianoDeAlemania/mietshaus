// A proposal of Claude's beside the paper it comes from (E-42): every value with the place in the paper where it stands, what
// is entered so far, and where in Mietshaus it goes. A value that is not found is said so: that is the one to check by eye.
const { suchen, datumMuster, betragMuster, muster, ibanMuster } = require('./fundstellen.cjs');
const { NAMEN, spalten, zeigen } = require('./claudeSchutz.cjs');
const { istBezug } = require('./claudeBezuege.cjs');

const MEHR = { titel: 'Titel', typ: 'Art', art: 'Art', bezeichnung: 'Bezeichnung', beginn: 'Beginn', person2_id: 'Zweite Person', unvollstaendig: 'Unvollständig', name: 'Name', inhaber: 'Inhaber', ust_id: 'USt-IdNr.', steuernr: 'Steuernummer',
  register: 'Register', web: 'Internet', text: 'Text', betrag: 'Betrag', menge: 'Menge', einheit: 'Einheit', satz: 'Steuersatz', netto: 'Netto', steuer: 'Steuer', arbeitskosten: 'Arbeitskosten', kaltmiete: 'Kaltmiete', gesellschaft: 'Versicherer',
  police: 'Versicherungsnummer', stand: 'Zählerstand', nummer: 'Nummer', zaehlernummer: 'Zählernummer', nr: 'Nummer' };
const GRUPPE = { rechnungssteller: 'Rechnungssteller', mwst: 'Mehrwertsteuer', positionen: 'Position', einheiten: 'Einheit' };
// Written by Claude or chosen from a list: these words need not stand in the paper.
const FORMULIERT = new Set(['titel', 'typ', 'art', 'zusammenfassung', 'unvollstaendig', 'notiz', 'bezeichnung', 'anrede', 'text']);
const NICHT_ZEIGEN = new Set(['id', 'ids', 'quelle_dokument_id', 'im_postfach_lassen', 'dokument_id']);
const ZIEL = { person_aendern: ['personen', (a) => ({ person: a.id })], haus_ergaenzen: ['objekte', (a) => ({ objekt: a.id })], einheit_ergaenzen: ['einheiten', (a) => ({ einheit: a.id })],
  mietvertrag_ergaenzen: ['mietverhaeltnisse', (a) => ({ vertrag: a.id, typ: 'miete' })], eigentum_ergaenzen: ['eigentum', (a) => ({ vertrag: a.id, typ: 'weg' })] };

const feldname = (k) => {
  const kurz = k.replace(/_eur$/, '');
  if (NAMEN[k] ?? NAMEN[`${kurz}_ct`] ?? MEHR[kurz]) return NAMEN[k] ?? NAMEN[`${kurz}_ct`] ?? MEHR[kurz];
  const t = kurz.replace(/_id$/, '').replace(/_/g, ' ');
  return t[0].toUpperCase() + t.slice(1);
};

// texte: [{ dokument_id, text }]. Several tries, the exact one first.
function finden(texte, versuche) {
  for (const { m, schild, pflicht, sicher = true } of versuche) for (const t of texte) {
    const x = suchen(t.text, m, schild, pflicht);
    if (x) return { dokument_id: t.dokument_id, stelle: { seite: x.seite, zeile: x.zeile, wort: x.wort, sicher } };
  }
  return null;
}

function versucheFuer(feld, x) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(x)) return [{ m: datumMuster(x) }];
  if (feld.endsWith('_eur')) {
    const ct = Math.round(Math.abs(Number(x)) * 100), glatt = ct % 100 === 0 ? betragMuster(ct).replace(/,00\(\?!\\d\)$/, '') : null;
    return [{ m: betragMuster(ct) }, ...(glatt ? [{ m: `${glatt}(?:,-+|\\s?(?:€|EUR|Euro|DM))` }] : [])];
  }
  if (typeof x === 'number') {
    const m = `(?<![\\d.,])${String(Math.abs(x)).replace('.', '[.,]').replace(/^(\d+)(\d{3})(?=\D|$)/, '$1\\.?$2')}0*(?![\\d]|[.,]\\d)`;
    const schild = new RegExp(muster(feldname(feld).slice(0, 5)), 'i');
    // A small number stands in every paper; without its label beside it the place would be a guess.
    return [{ m, schild, pflicht: true }, ...(Math.abs(x) >= 100 ? [{ m, sicher: false }] : [])];
  }
  const s = String(x).trim();
  if (/iban/.test(feld)) return ibanMuster(s).map((m, i) => ({ m, sicher: i === 0 }));
  const exakt = s.split(/\s+/).map((w) => muster(w).replace(/stra(?:ß|ss)e$|str\\\.$/i, 'str(?:aße|asse|\\.)')).join('[\\s,]*');
  const lang = s.split(/[\s,./-]+/).filter((w) => /\p{L}{4,}/u.test(w)).sort((a, b) => b.length - a.length)[0];
  return [{ m: /^[\p{L}\d]/u.test(s) ? `(?<![\\p{L}\\d])${exakt}` : exakt }, ...(lang && lang !== s ? [{ m: `(?<!\\p{L})${muster(lang)}`, sicher: false }] : [])];
}

// name: (field, id) → what a linked record is called; such: (field, id) → the words that stand for it in a paper.
function vergleich({ werkzeug, argumente: a, texte, alt, name, such }) {
  const ziel = ZIEL[werkzeug];
  const werte = [];
  const gehe = (x, gruppe) => {
    for (const [k, v] of Object.entries(x)) {
      if (v == null || v === '' || typeof v === 'boolean' || NICHT_ZEIGEN.has(k) || (werkzeug === 'seiten_ordnen' && ['seiten', 'weglassen'].includes(k))) continue;
      if (Array.isArray(v)) { v.forEach((y, i) => { if (y && typeof y === 'object') gehe(y, k === 'ergebnisse' ? (v.length > 1 ? y.titel : null) : `${GRUPPE[k] ?? feldname(k)}${v.length > 1 ? ` ${i + 1}` : ''}`); }); continue; }
      if (typeof v === 'object') { gehe(v, GRUPPE[k] ?? feldname(k)); continue; }
      const verweis = k.endsWith('_id'), feld = k.endsWith('_eur') ? k.replace(/_eur$/, '_ct') : k;
      const zeile = { feld: k, name: feldname(k), gruppe, wert: verweis ? name(k, v) : k.endsWith('_eur') ? zeigen(feld, Math.round(Number(v) * 100)) : typeof v === 'number' ? String(v).replace('.', ',') : zeigen(k, v) };
      if (ziel && alt && !gruppe) { const b = alt[Object.keys(spalten({ [k]: v }))[0]]; zeile.bisher = b == null || b === '' || (feld.endsWith('_ct') && b === 0) ? null : verweis ? name(k, b) : typeof b === 'number' && !feld.endsWith('_ct') ? String(b).replace('.', ',') : zeigen(feld, b); }
      const worte = verweis ? (istBezug(v) ? [] : such(k, v)) : null;
      const ort = verweis ? finden(texte, worte.map((w) => ({ m: versucheFuer('name', w)[0].m }))) : finden(texte, versucheFuer(k, v));
      const frei = verweis || FORMULIERT.has(k);
      if (ort && !(frei && !verweis && !ort.stelle.sicher)) Object.assign(zeile, ort, { stand: ort.stelle.sicher ? 'gefunden' : 'teilweise' });
      else zeile.stand = frei ? 'frei' : 'fehlt';
      werte.push(zeile);
    }
  };
  gehe(a, null);
  const ort = ziel ? ziel[1](a) : werkzeug === 'vertrag_beenden' ? { vertrag: a.vertrag_id, typ: a.art === 'weg' ? 'weg' : 'miete' } : typeof a.einheit_id === 'number' ? { einheit: a.einheit_id } : typeof a.objekt_id === 'number' ? { objekt: a.objekt_id } : null;
  return { werte, ziel: ort, ergaenzt: !!ziel };
}

module.exports = { vergleich, ZIEL };
