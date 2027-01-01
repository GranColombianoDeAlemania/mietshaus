// What the amounts and numbers of a letter are: told by the words beside them, not by their size (E-47). An amount is the sum
// to be paid, a total, a net amount, a tax or an instalment; a number belongs to the label it stands beside or below.
const norm = (s) => String(s ?? '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
const DATUM = String.raw`\d{1,2}\.\s?(?:\d{1,2}\.\s?\d{2,4}|[A-Za-zä]{3,9}\.?\s+\d{4})`;
const GELD = String.raw`(?:\d{1,3}(?:\.\d{3})+|\d+),(?:\d{2}|--?|–)`;
// An invoice or file number: at most a short prefix in capitals, then digits and the usual separators.
const NUMMER = String.raw`(?:[A-Z]{1,5}[ \-\/.]?)?\d[A-Z0-9]*(?:[\-\/.][A-Z0-9]+)*`;

// ---------- labels above their values ----------
const SCHILD = String.raw`(?:rechnungs?|kunden|beleg|auftrags?|angebots?|vertrags?|liefer(?:schein)?|vorgangs?|bestell|leistungs|f[äa]lligkeits)?[\- ]?(?:nummer|nr\b\.?|datum)|seite|zeichen|f[äa]llig(?:keit)?(?: am)?|zahlbar bis|(?:rechnungs|gesamt|end|zahl|brutto|netto)betrag|gesamtsumme|endsumme|zu zahlen`;
const NUR_SCHILD = new RegExp(String.raw`^(?:${SCHILD})\s*:?$`, 'i');
const NUR_WERT = new RegExp(String.raw`^(?:${DATUM}|(?:€|EUR)?\s?${GELD}\s?(?:€|EUR)?|${NUMMER})$`);
// Returns the lines with every label beside its value: „Rechnungsnummer  Datum“ over „4711  17.05.2025“, and single labels
// each followed by its value, or a block of labels followed by a block of values.
function beschriftet(text) {
  // A word broken at the end of a line („Rechnungs-“ / „nummer“) is put together again.
  const z = String(text ?? '').replace(/(\p{Ll})-[ \t]*\n[ \t]*(?=\p{Ll}{3})(?!und\b|oder\b|bzw)/gu, '$1').split(/[\n\f]/).map((x) => x.trim().slice(0, 1000)).filter(Boolean), aus = [];
  for (let i = 0; i < z.length; i++) {
    const koepfe = [...z[i].matchAll(new RegExp(SCHILD, 'gi'))].map((m) => m[0]);
    if (koepfe.length >= 2 && !/[\p{L}\d]/u.test(z[i].replace(new RegExp(SCHILD, 'gi'), '')) && z[i + 1]) {
      const werte = [/\s{2,}|\t/, /\s+/].map((t) => z[i + 1].split(t)).find((w) => w.length === koepfe.length);
      if (werte?.every((w) => /\d/.test(w))) { koepfe.forEach((k, n) => aus.push(`${k}: ${werte[n]}`)); i++; continue; }
    }
    let n = 0;
    while (n < 8 && NUR_SCHILD.test(z[i + n] ?? '')) n++;
    if (n && Array.from({ length: n }, (_, k) => z[i + n + k] ?? '').every((w) => NUR_WERT.test(w))) {
      for (let k = 0; k < n; k++) aus.push(`${z[i + k].replace(/:$/, '')}: ${z[i + n + k]}`);
      i += 2 * n - 1;
      continue;
    }
    aus.push(z[i]);
  }
  return aus;
}

// ---------- amounts ----------
const ZAHLEN = /nachzahlung|nachforderung|rest(?:betrag|forderung|zahlung)|\brest\b|zu zahlen|zahl(?:ungs)?betrag|offene\w* (?:gesamt)?(?:betrag|summe|forderung|posten)|verbleibend|noch offen|abbuchungsbetrag|forderungsbetrag|zu ueberweisen/;
const GUTHABEN = /guthaben|erstattung|zu ihren gunsten|ueberzahlung/;
const SUMME = /gesamt(?!flaeche|verbrauch|einheit|anteil|wohn)|rechnungsbetrag|endbetrag|endsumme|brutto|(?:rechnungs|angebots|auftrags)summe|jahresbetrag|\btotal\b/;
const TEIL = /summe|betrag|zusammen|beitrag/;
const STEUER = /mwst|mw\.?-?st|mehrwertsteuer|\bust\b|umsatzsteuer|versicherungs?steuer|steuerbetrag/;
const NETTO = /netto|zwischensumme|warenwert/;
const KEINE = /rabatt|nachlass|abschlag|abschlaeg|vorauszahl|anzahlung|geleistet|gezahlt|bereits|ihre zahlungen|mahngebuehr|selbstbe(?:teiligung|halt)|versicherungssumme|uebertrag|vorjahr/;
const ct = (s) => Math.round(Number(s.replace(/\./g, '').replace(/,(?:--?|–)/, '').replace(',', '.')) * 100);

// Every amount with the words before it (since the last amount; none: the line above) and the role they give it.
function betraege(zeilen) {
  const aus = [];
  zeilen.forEach((z, i) => {
    let ab = 0;
    for (const m of z.matchAll(new RegExp(String.raw`(?<![\d,.])${GELD}(?!\d|\s?%)`, 'g'))) {
      let wort = norm(z.slice(ab, m.index));
      ab = m.index + m[0].length;
      if (!/[a-z]{2}/.test(wort.replace(/\beur\b/g, '')) && m.index < 6 && !new RegExp(GELD).test(zeilen[i - 1] ?? '')) wort = norm(zeilen[i - 1]);
      const davor = norm(z.slice(0, m.index)), summe = SUMME.test(wort);
      const rolle = /skonto/.test(davor) ? 'skonto'
        : /abschl(?:ag|aeg)/.test(wort) && !/nachzahlung|rest|guthaben/.test(wort) ? 'teil'
          : GUTHABEN.test(wort) ? 'guthaben' : ZAHLEN.test(wort) ? 'zahlen'
            : STEUER.test(wort) && !((summe || TEIL.test(wort)) && /inkl|einschl|brutto/.test(wort)) ? 'steuer'
              : NETTO.test(wort) ? 'netto' : KEINE.test(wort) ? 'teil' : summe ? 'summe' : TEIL.test(wort) ? 'zwischen' : null;
      const wert = ct(m[0]);
      if (wert > 0 && wert < 1e9) aus.push({ ct: wert, rolle, wort: wort.trim() });
    }
  });
  return aus;
}

// The amount of the letter: what is to be paid, else the total, else the largest that is no instalment.
function hauptbetrag(zeilen) {
  const alle = betraege(zeilen), groesster = (l) => l.reduce((a, b) => (b.ct > (a?.ct ?? 0) ? b : a), null);
  const x = alle.findLast((b) => b.rolle === 'zahlen' || b.rolle === 'guthaben') ?? alle.findLast((b) => b.rolle === 'summe')
    ?? groesster(alle.filter((b) => b.rolle === 'zwischen')) ?? groesster(alle.filter((b) => !['skonto', 'teil'].includes(b.rolle)));
  return x ?? null;
}

// Net and tax as printed make another total than the one read: that sum, else null. Only for one net amount and one tax.
function andereSumme(zeilen, betrag) {
  const alle = betraege(zeilen), eine = (r) => { const s = new Set(alle.filter((b) => b.rolle === r).map((b) => b.ct)); return s.size === 1 ? [...s][0] : null; };
  const netto = eine('netto'), steuer = eine('steuer');
  if (!netto || !steuer || alle.some((b) => ['zahlen', 'guthaben', 'teil'].includes(b.rolle))) return null;
  return Math.abs(netto + steuer - betrag) > 2 ? netto + steuer : null;
}

// ---------- numbers ----------
const EIN_DATUM = new RegExp(`^${DATUM}`);
const wertNach = (rest, streng) => {
  const m = new RegExp(String.raw`^\s*(?:\([^)\n]{0,40}\)\s*)?[:#]?\s*(${NUMMER})(?![\p{L}\d])`, 'u').exec(rest);
  if (!m || EIN_DATUM.test(m[1]) || EIN_DATUM.test(rest.trim().replace(/^[:#]\s*/, ''))) return null;
  // Without „Nr.“ it must look like one: no bare year, and nothing that counts something („Rechnung 3 Wohnungen“).
  if (streng && (/^(?:19|20)\d\d$/.test(m[1]) || !/\d\D*\d/.test(m[1]) || !/^\s*(?:$|vom\b|über\b|\/|\()/.test(rest.slice(m[0].length)))) return null;
  return m[1];
};
function suche(zeilen, muster, streng = false) {
  for (const z of zeilen) for (const m of z.matchAll(new RegExp(muster, 'gi'))) {
    const w = wertNach(z.slice(m.index + m[0].length), streng);
    if (w) return w;
  }
  return null;
}
const RECHNUNG_NR = String.raw`(?<!ab)rechnungs?[\- ]?(?:nummer|nr\b\.?)|\b(?:rg|re|rech)\.?-?\s?nr\b\.?|\bbeleg-?\s?(?:nummer|nr\b\.?)|\binvoice\s?(?:number|no\b\.?|nr\b\.?)`;
function rechnungsnummer(zeilen, typ) {
  const unterKopf = (kopf) => {
    const i = zeilen.findIndex((z) => kopf.test(z));
    for (const z of i < 0 ? [] : zeilen.slice(i + 1, i + 4)) { const m = /^(?:nr\b\.?|nummer)/i.exec(z), w = m && wertNach(z.slice(m[0].length), false); if (w) return w; }
    return null;
  };
  if (typ === 'Angebot') return suche(zeilen, String.raw`(?:angebots?|kostenvoranschlags?)[\- ]?(?:nummer|nr\b\.?)`) ?? suche(zeilen, String.raw`\b(?:angebot|kostenvoranschlag)\b`, true) ?? unterKopf(/^(?:angebot|kostenvoranschlag)$/i);
  const nr = suche(zeilen, RECHNUNG_NR) ?? suche(zeilen, String.raw`(?<!ab)rechnung\b`, true) ?? unterKopf(/^[a-zäöü]*(?<!ab)rechnung$/i);
  return nr ?? (typ === 'Bescheid' ? suche(zeilen, String.raw`kassenzeichen|buchungszeichen|bescheid-?(?:nummer|nr\b\.?)|aktenzeichen|geschäftszeichen`) : null);
}

module.exports = { beschriftet, betraege, hauptbetrag, andereSumme, rechnungsnummer, NUMMER, GELD, norm, ct };
