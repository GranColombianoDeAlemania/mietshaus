// What the readers of leases, deeds, policies, loans and WEG papers share (E-38, F-150): the lines of a paper, a value
// beside its label, streets, names. Rather nothing than something wrong: a value that does not fit is left out.
const { STRASSE, PLZORT } = require('./belege.cjs');
const { daten } = require('./briefart.cjs');

const zahl = (s) => Number(String(s).replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'));
const ct = (m) => Number(m[1].replace(/[.\s]/g, '')) * 100 + (/^\d/.test(m[2] ?? '') ? Number(m[2]) : 0);
const ZIFFERN = '(?<![\\d,.])(\\d{1,3}(?:[.\\s]\\d{3})+|\\d+)(?:,\\s?(\\d{2}|-{1,2}|–|—))?(?![\\d.]*\\d)(?!\\s*(?:m²|m2|qm|%|v\\.\\s?H))';
const GELD = new RegExp(`(?:(€|EUR|Euro)\\s*)?${ZIFFERN}\\s*(€|EUR|Euro|DM\\b)?`, 'gi');
// The sums of money in a piece of text: with a currency or with cents, so „§ 3“ and „Nr. 12“ are none; marks are none either.
const betraege = (s) => [...s.matchAll(GELD)].filter((m) => (m[1] || m[3] || m[4]) && !/^DM$/i.test(m[4] ?? ''))
  .map((m) => ({ wert: ct([0, m[2], m[3]]), wort: m[0].trim(), von: m.index, bis: m.index + m[0].length }));
// A date; „1.4.87“ is 1987, not 2087.
const datumIn = (s, jahr = new Date().getFullYear()) => daten(s).filter((d) => !/geb(?:oren|\.)?\s*(?:am\s*)?:?\s*$/i.test(d.vor))
  .map((d) => ({ wert: Number(d.iso.slice(0, 4)) > jahr + 30 ? `${Number(d.iso.slice(0, 4)) - 100}${d.iso.slice(4)}` : d.iso, wort: d.wort.trim() }));

function leser(text) {
  // Dots and lines to write on are blanks; the place keeps the line as it stands there.
  const zeilen = String(text ?? '').split('\f').flatMap((s, i) => s.split('\n').map((roh) => ({ seite: i + 1, roh, z: roh.replace(/\t/g, '   ').replace(/(?:[._…]\s?){2,}(?!\d)|[_…]/g, (m) => ' '.repeat(m.length)).trimEnd() })).filter((x) => x.z.trim()))
    // Long lines hold several sentences; what one says about its sum must not count for the other.
    .flatMap((x) => (x.z.length < 100 ? [x] : x.z.split(/(?<=[a-zäöüß€]{4}\.|EUR\.)\s+(?=[A-ZÄÖÜ])/).map((z) => ({ ...x, z }))));
  const ort = (x, wort) => ({ seite: x.seite, zeile: x.roh.trim().slice(0, 400), wort });
  // wert(rest) looks for the value in the rest of the label's line, then in the next lines (forms put it below).
  // nicht: lines whose label does not count. halt: a next line that speaks of something else ends the search.
  function neben(schild, wert, { zeilenWeit = 1, nicht = null, halt = null, von = 0, bis = zeilen.length, davor = false } = {}) {
    for (let i = von; i < Math.min(bis, zeilen.length); i++) {
      const z = zeilen[i].z, m = schild.exec(z);
      if (!m || nicht?.test(z)) continue;
      const rest = z.slice(m.index + m[0].length), hier0 = wert(rest, false);
      // „90 € Nebenkosten, insgesamt 470 €“: the next sum in the line already belongs to another word.
      const hier = hier0 && halt?.test(rest.slice(0, Math.max(0, rest.indexOf(hier0.wort))).replace(/\([^)]*\)/g, ' ')) ? null : hier0;
      if (hier) return { wert: hier.wert, ort: ort(zeilen[i], hier.wort), sicher: hier.sicher !== false, i };
      // „120,00 € Betriebskosten“: the sum stands right before its label.
      const v = davor && betraege(z.slice(0, m.index)).pop();
      if (v && m.index - v.bis < 4) return { wert: v.wert, ort: ort(zeilen[i], v.wort), sicher: true, i };
      for (let k = i + 1; k <= i + zeilenWeit && k < zeilen.length; k++) {
        if (halt?.test(zeilen[k].z)) break;
        const w = wert(zeilen[k].z, true);
        if (w) return { wert: w.wert, ort: ort(zeilen[k], w.wort), sicher: false, i: k };
      }
    }
    return null;
  }
  // On the next line only when the sum is what that line is about (few words before it).
  const geld = (rest, naechste) => { const b = betraege(rest)[0]; return !b || (naechste && rest.slice(0, b.von).replace(/[^A-Za-zÄÖÜäöüß]/g, '').length > 12) ? null : b; };
  const datum = (rest) => datumIn(rest)[0] ?? null;
  const muster = (re, f = (m) => m[1].trim()) => (rest) => { const m = re.exec(rest); return m ? { wert: f(m), wort: (m[1] ?? m[0]).trim() } : null; };
  return { zeilen, neben, geld, datum, muster, ort };
}

// ---------- streets ----------
const STRASSE_WORT = /^(?:straße|strasse|str\.?|weg|allee|platz|gasse|ring|damm|ufer|chaussee|steig|pfad|markt|hof|berg|feld|garten|park|kamp|stieg)$/i;
const VORWORT = /^(?:Am|An|Im|In|Auf|Zum|Zur|Unter|Hinter|Vor|Bei|Beim|Alte[rnsm]?|Neue[rnsm]?|Große[rnsm]?|Kleine[rnsm]?|Obere[rnsm]?|Untere[rnsm]?|Lange[rnsm]?|Hohe[rnsm]?)$/;
const KEIN_NAME = /^(?:Das|Die|Der|Dem|Den|Des|Hause?s?|\w*haus|Wohnung|WEG|Gemeinschaft|Grundstück|Mietobjekt|Kaufobjekt|Objekt|Anwesen|Straße:?|Mieter(?:in)?|Vermieter(?:in)?|Anschrift:?|Lage:?|Adresse:?)$/i;
const OHNE_ENDUNG = /(?<![\wäöüß])((?:Am|An\s+de[rnm]|Im|In\s+de[rnm]|Auf\s+de[rm]|Zum|Zur|Unter\s+den|Hinter\s+de[rm])\s+(?:[A-Za-zäöü]+en\s+)?[A-ZÄÖÜ][\wäöüß-]+\s+\d{1,3}(?:\s?[a-z](?![\wäöüß]))?)(?=\s*(?:[,;.)]|$|in\s))/;
// „Osterdeich 144, 28205 Bremen“: any name with a number counts when postcode and town stand beside it.
const VOR_PLZ = /(?:^|,|:)\s*([A-ZÄÖÜ][\wäöüß-]+(?:\s+[A-ZÄÖÜa-z][\wäöüß-]+){0,2}\s+\d{1,3}(?:\s?[a-z](?![\wäöüß]))?)\s*,?\s+(?:in\s+)?(?=\d{5}\s+[A-ZÄÖÜ])/;
const NACH_PLZ = /\d{5}\s+[A-ZÄÖÜ][\wäöüß-]+\s*,\s*([A-ZÄÖÜ][\wäöüß-]+(?:\s+[A-ZÄÖÜ][\wäöüß-]+){0,2}\s+\d{1,3}(?:\s?[a-z](?![\wäöüß]))?)(?=\s*(?:[,;.)]|$))/;
// The street with its number out of a line, without the words of the sentence before it („… im Hause Birkenweg 4“).
function strasseIn(z) {
  const m = STRASSE.exec(z);
  if (!m) {
    const o = (OHNE_ENDUNG.exec(z) ?? VOR_PLZ.exec(z) ?? NACH_PLZ.exec(z))?.[1];
    if (!o || /(?:Zimmer|Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)\b/.test(o)) return null;
    const w = o.split(' ');
    while (w.length > 2 && KEIN_NAME.test(w[0])) w.shift();
    return KEIN_NAME.test(w[0]) ? null : w.join(' ');
  }
  // „8 in 99096“: the letter behind the number belongs to the next word.
  const ganz = m[1] + z.slice(m.index + m[0].length).match(/^[\wäöüß]*/)[0];
  const nr = /\s*(\d{1,4}(?:\s?[a-zA-Z](?![\wäöüß]))?(?:\s*[-–/]\s*\d{1,3}(?:\s?[a-zA-Z](?![\wäöüß]))?)?)[^\d]*$/.exec(ganz);
  if (!nr) return null;
  const woerter = ganz.slice(0, nr.index).trim().split(/\s+/);
  let ab = woerter.length - 1;
  const allein = STRASSE_WORT.test(woerter[ab]);
  if (allein && !ab) return null;
  for (let i = ab - 1, merke = ab; i >= 0; i--) {
    const w = woerter[i];
    if (VORWORT.test(w)) { ab = i; if (!/^(?:Alt|Neu|Gro|Klein|Ober|Unter[es]|Lang|Hoh)/.test(w)) break; merke = i; continue; }
    if (KEIN_NAME.test(w) && !/^(?:der|den|dem|des)$/.test(w)) break;
    if (/^[a-zäöü]/.test(w)) { if (merke === ab && i === woerter.length - 2 || /^(?:der|den|dem|des|von|alten|neuen)$/.test(w)) continue; break; }
    if (!allein) break;
    ab = i; merke = i;
  }
  const teil = woerter.slice(ab);
  if (teil.length === 1 && STRASSE_WORT.test(teil[0])) return null;
  const s = `${teil.join(' ')} ${nr[1].trim()}`;
  return z.includes(s) ? s : new RegExp(teil.concat(nr[1].trim()).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*')).exec(z)?.[0] ?? s;
}
const PERSOENLICH = /wohnhaft|anschrift\s+des\s+(?:ver)?mieters|derzeit|zurzeit|z\.\s?zt|bisherig|geb(?:oren|\.)|vertreten|konto|iban|telefon|verwalter|notar|(?:^|\s)(?:ver)?mieter(?:in)?\s*:/i;
const ohneOrt = (s) => s.replace(/[.,\s]+$/, '').replace(/\s+(?:im|in|bei|vor|an|am|der)$/i, '');
// The address of the house: the street that stands with one of the labels, its town on the same line or beside it.
// ab: the line the part about the house starts at; what stands before it are the parties' addresses.
function anschrift(l, schild, ab = -1) {
  let beste = null;
  const orte = new Set(l.zeilen.map((x) => PLZORT.exec(x.z)?.[2].split(/[\s,]/)[0]).filter(Boolean));
  for (const [i, x] of l.zeilen.entries()) {
    let s = strasseIn(x.z);
    if (!s) continue;
    // „in Essen Frohnhauser Str. 212“: a town the paper names elsewhere is not part of the street.
    const [erstes, ...weitere] = s.split(/\s+/);
    if (weitere.length > 2 && orte.has(erstes)) s = s.slice(erstes.length).trim();
    const vor = [x, l.zeilen[i - 1], l.zeilen[i - 2]].filter(Boolean), nah = vor.findIndex((y) => schild.test(y.z));
    const vorn = x.z.slice(0, x.z.indexOf(s));
    let p = nah === 0 ? 6 : nah > 0 ? 4 : 0;
    if (ab >= 0) p += i >= ab && i <= ab + 8 ? 4 : i < ab ? -4 : -2;
    if (PERSOENLICH.test(vorn) || (!vorn.trim() && l.zeilen[i - 1] && PERSOENLICH.test(l.zeilen[i - 1].z))) p -= 8;
    if (p > 0 && (!beste || p > beste.p)) beste = { p, i, x, s };
  }
  if (!beste) return {};
  const out = { strasse: { wert: beste.s.replace(/\s+/g, ' '), ort: l.ort(beste.x, beste.s), sicher: beste.p >= 6 } };
  // A form has its label „PLZ, Ort“ between the two.
  for (const k of [beste.i, beste.i + 1, ...(/PLZ/i.test(l.zeilen[beste.i + 1]?.z ?? '') ? [beste.i + 2] : []), beste.i - 1]) {
    const y = l.zeilen[k], o = y && PLZORT.exec(y.z);
    if (!o || (k !== beste.i && (strasseIn(y.z) || PERSOENLICH.test(y.z)))) continue;
    out.plz = { wert: o[1], ort: l.ort(y, o[1]), sicher: beste.p >= 6 };
    out.ort = { wert: ohneOrt(o[2]), ort: l.ort(y, ohneOrt(o[2])), sicher: beste.p >= 6 };
    break;
  }
  return out;
}

// ---------- people ----------
const FIRMA = /\b(?:GmbH|mbH|AG|KG|UG|OHG|GbR|SE|e\.\s?V\.|e\.\s?K\.)(?![\wäöüß])/;
function person(anrede, name) {
  const n = name.replace(/\s+/g, ' ').replace(/[,;.]+$/, '').trim();
  if (anrede === 'Firma' || FIRMA.test(name)) return { anrede: 'Firma', firma: name.replace(/\s+/g, ' ').trim() };
  const titel = /^((?:(?:Dr|Prof)\.\s+)+)/.exec(n)?.[1].trim();
  const teile = (titel ? n.slice(titel.length).trim() : n).split(' ');
  const vor = teile.findIndex((x, i) => i > 0 && /^(?:von|zu|de|van)$/.test(x));
  const ab = vor > 0 ? vor : Math.max(teile.length - 1, 0);
  return { ...(anrede ? { anrede: anrede === 'Herrn' ? 'Herr' : anrede } : {}), ...(titel ? { titel } : {}), vorname: teile.slice(0, ab).join(' '), nachname: teile.slice(ab).join(' ') };
}

// The year a house was built, not that of a renovation in the same sentence.
function baujahr(l) {
  const jahr = '(1[89]\\d{2}|20\\d{2})';
  for (const re of [new RegExp(`baujahr\\D{0,14}${jahr}\\b`, 'i'), new RegExp(`\\b${jahr}\\s+(?:erbaut|errichtet|gebaut|fertiggestellt|bezugsfertig)`, 'i'), new RegExp(`(?:erbaut|errichtet|bezugsfertig)\\s+(?:im\\s+jahre?|in|um|ca\\.|seit)?\\s*${jahr}\\b`, 'i')])
    for (const x of l.zeilen) { const m = re.exec(x.z); if (m) return { wert: Number(m[1]), ort: l.ort(x, m[1]), sicher: true }; }
  return l.neben(/baujahr/i, l.muster(new RegExp(`^\\s*${jahr}\\s*$`), (m) => Number(m[1])), { zeilenWeit: 1 });
}

const PROZENT = /(\d{1,2}(?:,\d{1,4})?)\s*(?:%|v\.\s?H\.|Prozent)/;
const WOHNUNG_NR = /\b((?:Wohnung|Whg\.?|WE|Einheit|Wohneinheit|Garage|Stellplatz)\s*(?:Nr\.?\s*)?\d{1,3}[a-z]?)\b/i;

module.exports = { leser, betraege, datumIn, zahl, ct, strasseIn, anschrift, person, baujahr, FIRMA, PROZENT, WOHNUNG_NR, PLZORT };
