// Where in the document does a value stand? Looked up by the value itself (as printed: 09.12.2026, 9. Dezember 2026,
// 1.840,20), so it also holds for values someone corrected. Returns per field { seite, zeile, wort, sicher, grund }:
// the line and the words to mark in the original (src/Original.tsx), and why a value needs a second look.
const { zahlen } = require('./abgleich.cjs');

const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

const muster = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const datumMuster = (iso) => {
  const [j, m, t] = iso.split('-');
  return `(?<!\\d)0?${Number(t)}\\.\\s?(?:0?${Number(m)}\\.\\s?(?:${j}|${j.slice(2)})(?!\\d)|${MONATE[m - 1].slice(0, 3)}[a-zä]*\\.?\\s+${j})`;
};
const betragMuster = (ct) => {
  const [e, c] = (Math.abs(ct) / 100).toFixed(2).split('.');
  return `(?<![\\d.,])${e.replace(/\B(?=(\d{3})+$)/g, '\\.?')},${c}(?!\\d)`;
};
// Spaces and line-reading noise between the characters do not matter (IBAN, invoice number).
const locker = (s) => [...String(s).replace(/\s/g, '')].map(muster).join('\\s?');

const SCHILD = {
  datum: /datum|den\s|^\s*[A-ZÄÖÜ][\wäöüß -]+,/i,
  faellig: /bis|fällig|frist|zahlbar|termin|spätestens|abgebucht|eingezogen|buchen|ziehen/i,
  betrag: /gesamt|rechnungsbetrag|endbetrag|zu zahlen|zahlbetrag|brutto|summe|betrag|fällig|nachzahlung|nachforderung|guthaben|zusammen/i,
};
const EIN_DATUM = /(?<!\d)\d{1,2}\.\s?(?:\d{1,2}\.\s?(?:\d{4}|\d{2})(?!\d)|(?:Jan|Feb|Mär|Apr|Mai|Jun|Jul|Aug|Sep|Okt|Nov|Dez)[a-zä]*\.?\s+\d{4})/g;
const PRUEFEN = { datum: 'Mehrere Daten im Schreiben', faellig: 'Nicht als Frist beschriftet', betrag: 'Nicht als Summe beschriftet' };

// Line reading takes 0 for O and 1 for I.
const ibanMuster = (iban) => [locker(iban), [...iban.replace(/\s/g, '')].map((c) => (c === '0' ? '[0O]' : c === '1' ? '[1Il|]' : muster(c))).join('\\s?')];
const zeilenVon = (text) => String(text ?? '').split('\f').flatMap((s, i) => s.split('\n').map((z) => ({ seite: i + 1, z: z.trim() })).filter((x) => x.z));
// The first line with the pattern, one with the label before the others; pflicht: only one with the label.
function suchen(text, m, schild = null, pflicht = false) {
  const re = new RegExp(m, 'iu');
  const alle = zeilenVon(text).map((x) => ({ ...x, m: re.exec(x.z) })).filter((x) => x.m);
  const x = (schild && alle.find((y) => schild.test(y.z))) ?? (pflicht ? null : alle[0]);
  return x ? { seite: x.seite, zeile: x.z.slice(0, 400), wort: x.m[0] } : null;
}

// text: the recognised text, pages divided by \f; d: the document's fields; gelesen: what the recognition noted.
function fundstellen(text, d, gelesen = null) {
  const zeilen = zeilenVon(text);
  const suche = (m, schild) => {
    const re = new RegExp(m, 'i');
    const alle = zeilen.map((x) => ({ ...x, m: re.exec(x.z) })).filter((x) => x.m);
    const x = (schild && alle.find((y) => schild.test(y.z))) ?? alle[0];
    return x ? { seite: x.seite, zeile: x.z.slice(0, 400), wort: x.m[0], beschriftet: !!schild?.test(x.z) } : null;
  };
  const out = {};
  const setze = (feld, m, schild) => {
    const x = suche(m, schild);
    if (!x) return void (out[feld] = { sicher: false, grund: 'Steht so nicht im Text' });
    const { beschriftet, ...ort } = x;
    out[feld] = { ...ort, sicher: !schild || beschriftet, ...(schild && !beschriftet ? { grund: PRUEFEN[feld] } : {}) };
  };
  const exakt = !!d.erechnung;
  if (d.datum) setze('datum', datumMuster(d.datum), SCHILD.datum);
  // Unlabelled, but alone on its line (letter head) or the only date there is: nothing to mix it up with.
  if (out.datum?.wort && !out.datum.sicher && (out.datum.zeile === out.datum.wort
    || (zeilen.map((x) => x.z).join('\n').match(EIN_DATUM) ?? []).length === 1)) { out.datum.sicher = true; delete out.datum.grund; }
  if (d.betrag_ct) setze('betrag', betragMuster(d.betrag_ct).replace(/,00(?=\(\?!)/, ',(?:00|--?|–)'), SCHILD.betrag);
  if (d.faellig) {
    if (gelesen?.frist_wort && gelesen.gesetzt?.faellig === d.faellig) {
      setze('faellig', muster(gelesen.frist_wort));
      out.faellig = { ...out.faellig, sicher: false, grund: 'Ab dem Datum des Schreibens gerechnet' };
    } else setze('faellig', datumMuster(d.faellig), SCHILD.faellig);
  }
  if (d.iban) {
    setze('iban', locker(d.iban));
    // Line reading takes 0 for O and 1 for I; the recognition repaired that – the place is shown, to compare it by eye.
    if (!out.iban.wort) {
      const x = suche(ibanMuster(d.iban)[1]);
      if (x) out.iban = { seite: x.seite, zeile: x.zeile, wort: x.wort, sicher: false, grund: 'Schlecht lesbar, mit dem Original vergleichen' };
    }
  }
  if (d.rechnungsnr) setze('rechnungsnr', locker(d.rechnungsnr));
  if (d.absender) { const x = suche(muster(d.absender)); if (x) out.absender = { seite: x.seite, zeile: x.zeile, wort: x.wort, sicher: true }; }
  if (d.nachname || d.firma) { const x = suche(muster(d.nachname || d.firma)); if (x) out.person_id = { seite: x.seite, zeile: x.zeile, wort: x.wort, sicher: true }; }
  if (d.objekt_strasse) { const x = suche(muster(d.objekt_strasse).replace(/stra(?:ß|ss)e|str\\\./i, 'str(?:aße|asse|\\.)')); if (x) out.objekt_id = { seite: x.seite, zeile: x.zeile, wort: x.wort, sicher: true }; }
  if (gelesen && d.typ === gelesen.gesetzt?.typ) {
    const x = gelesen.wort ? suche(muster(gelesen.wort)) : null;
    const gelernt = gelesen.gelernt?.includes('typ');
    const aehnlich = gelesen.warum?.typ;
    out.typ = { ...(x ? { seite: x.seite, zeile: x.zeile, wort: x.wort } : {}), sicher: gelernt || gelesen.sicher !== false,
      ...(gelernt ? { grund: 'Wie beim letzten Schreiben dieses Absenders korrigiert' } : aehnlich ? { grund: aehnlich } : gelesen.sicher === false ? { grund: gelesen.auch?.length ? `Auch möglich: ${gelesen.auch.join(', ')}` : 'Nicht eindeutig' } : {}) };
  }
  if (gelesen?.gelernt?.includes('objekt_id') && d.objekt_id === gelesen.gesetzt?.objekt_id)
    out.objekt_id = { ...out.objekt_id, sicher: true, grund: 'Wie beim letzten Schreiben dieses Absenders korrigiert' };
  // Taken from similar filed papers: shown as a guess, with the reason.
  else if (gelesen?.warum?.objekt_id && d.objekt_id === gelesen.gesetzt?.objekt_id) out.objekt_id = { ...out.objekt_id, sicher: false, grund: gelesen.warum.objekt_id };
  // Found where the user had found it in an earlier letter of this sender, or something does not add up (archiv.cjs).
  for (const k of ['betrag', 'datum', 'faellig', 'iban', 'rechnungsnr']) {
    const spalte = k === 'betrag' ? 'betrag_ct' : k;
    if (!out[k]?.wort || d[spalte] !== gelesen?.gesetzt?.[spalte]) continue;
    if (gelesen.gelernt?.includes(spalte)) out[k] = { ...out[k], sicher: true, grund: 'Wie beim letzten Schreiben dieses Absenders korrigiert' };
    else if (gelesen.pruef?.[k]) out[k] = { ...out[k], sicher: false, grund: gelesen.pruef[k] };
  }
  // The two readers of a scan saw different digits here (abgleich.cjs).
  const uneinig = new Set(gelesen?.zweifel);
  if (uneinig.size) for (const k of ['datum', 'betrag', 'faellig', 'iban', 'rechnungsnr'])
    if (zahlen(out[k]?.wort ?? '').some((z) => uneinig.has(z))) out[k] = { ...out[k], sicher: false, grund: 'Schlecht lesbar, mit dem Original vergleichen' };
  // E-invoice data is exact, whatever the visible page says.
  if (exakt) for (const k of ['datum', 'betrag', 'faellig', 'iban', 'rechnungsnr', 'typ']) if (out[k]) { out[k].sicher = true; delete out[k].grund; }
  return out;
}

module.exports = { fundstellen, suchen, datumMuster, betragMuster, muster, ibanMuster };
