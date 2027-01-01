// What kind of letter is it, by when does it want something, and which contact details does it bring? Rules only, no AI,
// nothing leaves the server. First who writes (law firm, authority, insurer, company, private person), then what.
// More than one kind possible, or a date that had to be worked out: said so (sicher: false), never decided silently.
const { STRASSE, PLZORT } = require('./belege.cjs');

const norm = (s) => String(s ?? '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');

// The kinds of letters, besides the papers known before (invoice, notice of assessment …).
const BRIEFARTEN = ['Kündigung', 'Mängelanzeige', 'Widerspruch', 'Belegeinsicht', 'Anfrage', 'Zahlungsproblem', 'Neue Kontaktdaten',
  'Anwalt / Mieterverein', 'Behörde', 'Schadenfall', 'Preisänderung'];
// Those written by a tenant (or owner): no invoice sender, no amount guessed.
const MIETERPOST = ['Kündigung', 'Mängelanzeige', 'Widerspruch', 'Belegeinsicht', 'Anfrage', 'Zahlungsproblem', 'Neue Kontaktdaten'];

// ---------- dates ----------
const MONATE = ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'];
const DATUM = /(?<![\d.])(\d{1,2})\.\s?(?:(\d{1,2})\.\s?(\d{4}|\d{2})(?!\d)|(januar|februar|märz|maerz|april|mai|juni|juli|august|september|oktober|november|dezember|jan|feb|mär|apr|jun|jul|aug|sept?|okt|nov|dez)\.?\s+(\d{4}))/gi;
function daten(text) {
  const out = [];
  for (const m of String(text ?? '').matchAll(DATUM)) {
    const monat = m[2] ? Number(m[2]) : MONATE.findIndex((x) => x.startsWith(m[4].toLowerCase().replace('maerz', 'märz').slice(0, 3))) + 1;
    const jahr = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : Number(m[5]);
    const d = new Date(Date.UTC(jahr, monat - 1, Number(m[1])));
    if (d.getUTCMonth() !== monat - 1 || d.getUTCDate() !== Number(m[1])) continue;
    out.push({ iso: d.toISOString().slice(0, 10), von: m.index, bis: m.index + m[0].length, vor: text.slice(Math.max(0, m.index - 45), m.index), wort: m[0],
      nach: text.slice(m.index + m[0].length, m.index + m[0].length + 90) });
  }
  // The first day of a period („01.01.2024 - 31.12.2024“) is no date of a letter.
  for (const x of out) x.zeitraum = /^\s*(?:-|–|bis)\s*(?:zum\s*)?\d{1,2}\./i.test(x.nach);
  return out;
}
const plusTage = (iso, n) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);

// The date of the letter: a labelled one, „Ort, den …“, else the first that is not a deadline or a reference.
function briefdatum(text) {
  const d = daten(text);
  return (d.find((x) => /(?<!(?:liefer|leistungs|fälligkeits|geburts|ausführungs|buchungs|eingangs|vertrags|einzugs|auszugs)[- ]?)datum[^\d\n]{0,15}$|(?:erstellt|ausgestellt)\s+am:?\s*$/i.test(x.vor))
    ?? d.find((x) => /(?:^|\n)\s*(?:\d{5}\s+)?[A-ZÄÖÜ][\wäöüß. -]{2,30},\s*(?:den\s+)?$/.test(x.vor))
    ?? d.find((x) => !x.zeitraum && !/(?:\bbis|\bzum|\bab|\bseit|\bam|\bvom|spätestens|\bdem|[-–])\s*$/i.test(x.vor)))?.iso ?? null;
}

// By when: „bis (spätestens/zum) …“, „fällig am …“, „Frist: …“. The end of a period („vom … bis …“) and how long an offer
// holds are none. „binnen 14 Tagen“ counts from the date of the letter: earlier than from its receipt, so on the safe side.
const FRIST_VOR = /(?:zahlbar\s+bis|fällig(?:keit(?:sdatum|stag)?)?|\bbis|\bfrist|\btermin|spätestens)(?:\s*:|\s+(?:am|zum|spätestens|den|dem))*\s*$/i;
const ZAHLWORT = { zwei: 2, drei: 3, vier: 4, fuenf: 5, sechs: 6, sieben: 7, acht: 8, zehn: 10, vierzehn: 14, einer: 1 };
// The part of the sentence a place stands in; a line that goes on in small letters belongs to it.
const teilsatz = (text, von, bis) => (/(?:[^\n;.,]|[.,](?=\d)|\n(?=[a-zäöü]))*$/.exec(text.slice(Math.max(0, von - 120), von))?.[0] ?? '')
  + text.slice(von, bis) + (/^(?:[^\n;.,]|[.,](?=\d)|\n(?=[a-zäöü]))*/.exec(text.slice(bis, bis + 120))?.[0] ?? '');
const ABBUCHUNG_VOR = /(?:buchen|ziehen)\b[^.!?\n]{0,60}\b(?:am|zum|ab)\s*$/i, ABBUCHUNG_NACH = /^[^.!?\n]{0,60}\b(?:abgebucht|eingezogen|abbuchen|einziehen|belastet)\b/i;
const TAGE = /(?:(binnen|innerhalb)\s+(?:von\s+)?)?\b(\d{1,2}|zwei|drei|vier|fünf|sechs|sieben|acht|zehn|vierzehn|einer)\s+(Tage?n?|Wochen?)\b(\s+(?:rein\s+)?netto|\s+ohne\s+Abzug)?/gi;
// An invoice's period of payment: the longest one without discount.
function zahlungsziel(text) {
  let best = null;
  for (const m of text.matchAll(TAGE)) {
    const satz = teilsatz(text, m.index, m.index + m[0].length), zeile = text.slice(text.lastIndexOf('\n', m.index) + 1, m.index + m[0].length + 60);
    if (/skonto/i.test(satz) || /widerruf|widerspruch|einspruch|gewährleistung|lieferzeit/i.test(satz)) continue;
    if (!m[4] && !(m[1] && /zahl|überweis|begleich|ausgleich|fällig|abzug/i.test(zeile)) && !/(?:zahlungsziel|zahlungsbedingung\w*|zahlbar)[:\s]*(?:in\s+)?$/i.test(text.slice(Math.max(0, m.index - 30), m.index))) continue;
    const tage = (Number(m[2]) || ZAHLWORT[norm(m[2])]) * (/^w/i.test(m[3]) ? 7 : 1);
    if (tage > (best?.tage ?? 0)) best = { tage, wort: m[0] };
  }
  return best;
}
// brief: a letter, any „binnen 14 Tagen“ counts; rechnung: days count only as a period of payment.
function frist(text, datum, brief, rechnung = false) {
  const d = daten(text);
  let abschlag = null;
  for (const x of d) {
    const abgebucht = ABBUCHUNG_VOR.test(x.vor) || (/\b(?:am|zum|ab)\s*$/i.test(x.vor) && ABBUCHUNG_NACH.test(x.nach));
    if ((!FRIST_VOR.test(x.vor) && !abgebucht) || (datum && x.iso < datum)) continue;
    const satz = x.vor.split(/[.!?]\s|\n/).pop(), teil = teilsatz(text, x.von, x.bis);
    if (/gilt|gültig|befristet|bindend/i.test(satz) || /^[^.!?\n]{0,30}\b(?:gebunden|gültig|bindend)/i.test(x.nach)
      || d.some((y) => y.bis <= x.von && x.von - y.bis < 14 && /^\s*(?:bis|-|–)/i.test(text.slice(y.bis, x.von)))) continue;
    // Until then with a discount only: the invoice itself is due later.
    if (/skonto/i.test(teil) && !/ohne\s+skonto/i.test(teil)) continue;
    const r = { iso: x.iso, wort: x.wort, sicher: true };
    // The next instalment comes after what this letter itself asks for.
    if (/abschl(?:ag|äg)/i.test(satz)) { abschlag ??= r; continue; }
    return r;
  }
  const ziel = !brief && rechnung && datum ? zahlungsziel(text) : null;
  if (ziel) return { iso: plusTage(datum, ziel.tage), wort: ziel.wort, sicher: false };
  if (abschlag) return abschlag;
  const r = brief && datum && /(?:binnen|innerhalb)\s+(?:von\s+)?(\d{1,2}|zwei|drei|vier|fuenf|sechs|sieben|acht|zehn|vierzehn|einer)\s+(tag|woche)\w*/.exec(norm(text));
  if (!r) return null;
  const wort = /(?:binnen|innerhalb)\s+(?:von\s+)?\S+\s+(?:Tag|Woche)\w*/i.exec(text)?.[0] ?? null;
  return { iso: plusTage(datum, (Number(r[1]) || ZAHLWORT[r[1]]) * (r[2] === 'woche' ? 7 : 1)), wort, sicher: false };
}

// ---------- kinds ----------
const ZEILE = (muster) => new RegExp(`^[ \\t]*(?:betr\\w*\\.?:?[ \\t]*)?(?:${muster})`, 'm');
const RECHNUNG_STARK = /(?<!ab)rechnungs?[- ]?(?:nr|nummer)|(?<!ab)rechnungsbetrag|(?<!ab)rechnungsdatum|^[ \t]*[a-z]*(?<!ab)rechnung\b(?:[ \t]*$|[ \t]+(?:nr|[a-z]{0,3}[-/]?\d|fuer|vom|ueber|zur?m?\b))/m;
const FIRMA = /\b(?:gmbh|mbh|ag|kg|ohg|gbr|ug|se|e\.\s?k|e\.\s?kfm|e\.\s?v|aoer|partg\w*)\b|stadtwerke|sparkasse|\bbank\b/;
const AMT = /\b(?!gesamt)[a-z]*(?:amt|behoerde|gericht|ministerium|verwaltungsgemeinschaft)\b|landeshauptstadt|stadtverwaltung|\bstadt [a-z]+|\bgemeinde\b|magistrat|buergermeister|landkreis|landratsamt|bauaufsicht|jobcenter|zweckverband/;
const VERSICHERER = /versicherung|assekuranz|\bversicherer/;
const ANWALT_KOPF = /rechtsanw(?:ae|a)lt|fachanw(?:ae|a)lt|kanzlei|mieterverein|mieterbund|mieterschutz|mietervereinigung/;
const ANWALT_TEXT = /\bmandant(?:in|en|innen|schaft)?\b|anwaltlich versicher|vertretung (?:von|der|des|unsere[rs])\b|\bin vollmacht (?:von|fuer|unsere)|namens und in vollmacht/;

// Letters of a private person, the weightier kind first. ohne: what speaks against it.
const PRIVAT = [
  ['Kündigung', new RegExp([ZEILE('(?:(?:fristlose|ordentliche|ausserordentliche|fristgerechte) )?[a-z]*(?<!an)kuendigung\\b(?:[ \\t]*$|[ \\t]+(?:der|des|meine[rs]?|unsere[rs]?|zum|wegen|von))').source,
    '\\b(?:ich|wir|hiermit)\\b[^.!?]{0,60}\\bkuendigen?\\b', '\\bkuendigen? (?:ich|wir)\\b',
    '(?:mietverhaeltnis|mietvertrag)[^.!?]{0,60}\\b(?:beenden|aufloesen|enden)\\b', '\\bgeben?\\b[^.!?]{0,40}\\bwohnung\\b[^.!?]{0,20}\\bauf\\b',
    'gilt als kuendigung', '\\baus dem mietv\\w+ (?:heraus|raus|aussteigen)', '\\b(?:ich|wir)\\b[^.!?]{0,60}\\bauszieh(?:e|en)\\b', '\\bzieh(?:e|en) (?:ich|wir)\\b[^.!?]{0,40}\\baus\\b'].join('|'), 'm'),
  /bestaetig\w*[^.!?]{0,40}kuendigung|kuendigung[^.!?]{0,60}(?:widersprech|zurueck)|widersprech\w*[^.!?]{0,60}kuendigung/],
  ['Widerspruch', /\bwiderspruch\b|widersprech\w*|\beinspruch\b|\beinwend\w+|nicht einverstanden|nicht akzeptier\w*|\blehnen?\b[^.!?]{0,60}\bab\b|(?:abrechnung|erhoehung)[^.!?]{0,60}(?:nicht stimmen|stimmt nicht|falsch|fehlerhaft|nicht korrekt)|beanstand\w*|\berkennen?\b[^.!?]{0,40}\bnicht an\b|\bsehen?\b[^.!?]{0,20}\bnicht ein\b|zu unrecht/, /widersprich?e?t? nicht/],
  ['Belegeinsicht', /belegeinsicht|einsicht (?:in|nehmen)[^.!?]{0,40}(?:beleg|unterlagen|rechnung)|\w*beleg\w*[^.!?]{0,70}(?:einseh|einsicht|pruefen|sehen|kopie|schick|send)|(?:unterlagen|rechnungen)[^.!?]{0,60}abrechnung[^.!?]{0,30}einseh|(?:rechnungs|beleg)kopien|kopien?[^.!?]{0,30}(?:rechnung|beleg)|(?:rechnungen|unterlagen|nachweise?)[^.!?]{0,30}\b(?:ansehen|anschauen|einsehen|durchsehen)\b/],
  ['Zahlungsproblem', /ratenzahlung|\bin (?:\w+ )?raten\b|\bstund(?:ung|en)\b(?=[^.!?]{0,3}[.!?]|$)|\bstundung\b|zahlungsaufschub|\babzahlen\b|\bkann\b[^.!?]{0,40}\b(?:miete|nachzahlung|betrag|rate)\b[^.!?]{0,60}\b(?:nicht|erst|spaeter)\b|(?:miete|nachzahlung)[^.!?]{0,60}(?:nicht auf einmal|nicht aufbringen|nicht zahlen|erst am|naechste woche)|(?:betrag|miete|nachzahlung|summe)[^.!?]{0,40}\bin (?:\w+ )?teilen\b|finanziell\w*[^.!?]{0,30}(?:knapp|eng|schwierig)|\bmiete\b[^.!?]{0,40}\b(?:spaeter|ausnahmsweise)\b|jobcenter|sozialamt|arbeitslos|kurzarbeit|lastschrift[^.!?]{0,30}(?:geplatzt|zurueckgegeben)/],
  ['Neue Kontaktdaten', /\bneuen?[rs]? (?:[a-z]+ )?(?:bankverbindung|iban|konto\w*|adresse|anschrift|telefonnummer|handynummer|mobilnummer|nummer|e-?mail\S*)|(?:kuenftig|ab sofort|in zukunft|jetzt)[^.!?]{0,40}\bkonto\b|(?:bank|konto) gewechselt|\bgeheiratet\b|\bheissen? jetzt\b|erreichen sie mich|(?:adresse|anschrift|nummer|bankverbindung|iban)[^.!?]{0,40}geaendert/],
  ['Anfrage', /\berlaub\w*|genehmig\w*|(?<!meine |unsere )\bzustimmung\b|einverstanden\?|\bin ordnung,? wenn\b|\bdarf\b[^.!?]{0,60}\?|\bbei (?:mir|uns) (?:ein)?(?:wohnen|einziehen)\b|\bdarf ich\b|\bduerfen wir\b|untervermiet\w*|untermieter\w*|\bzieht\b[^.!?]{0,40}\bein\b|\bbeantrag\w*|\bmoechten?\b[^.!?]{0,60}\b(?:einbauen|anbringen|halten)\b/],
  ['Mängelanzeige', /maengel(?!ruege)\w*|\bmangel\b|\bdefekt\w*|\bkaputt\w*|schimmel\w*|\btropft\b|undicht\w*|wasserschaden|rohrbruch|verstopf\w*|ausgefallen|heizung[^.!?]{0,60}\b(?:kalt|aus)\b|\b(?:geht|gehen|laesst|lassen|laeuft|schliesst|springt|funktioniert|funktionieren)\b[^.!?]{0,50}\bnicht\b|\bkein (?:warmes )?(?:wasser|strom|licht)\b|\b(?:steht|kommt|laeuft) (?:das )?wasser\b|\breparatur\b|\brepariert?\w*|\babhilfe\b|(?:minder|kuerz)\w*[^.!?]{0,30}miete|ungeziefer|\briecht?\b|gestank|\bstinkt\b|\bfeucht\w*|(?:aufzug|fahrstuhl|heizung)[^.!?]{0,20}\bsteht\b|\blaeuft es\b[^.!?]{0,50}\bherein\b|\bregnet\b[^.!?]{0,20}\brein\b|\bloest sich\b/, /\b(?:danke?|vielen dank)\b[^.!?]{0,30}(?:reparatur|behebung|hilfe)|funktioniert wieder/],
];

// Second step when no phrase above fits: two groups of words in one letter (part of the building + what is wrong with it).
// Broader, so never certain: shown with „bitte prüfen“.
const BAUTEIL = /\bbad\b|badezimmer|thermostat|treppenhaus|tuer|schloss|fenster|heizung|heizkoerper|therme|boiler|toilette|\bwc\b|spuel|wasser|abfluss|dusche|badewanne|waschbecken|\bdecke|\bwand|waende|\bdach|balkon|keller|aufzug|fahrstuhl|licht|lampe|klingel|gegensprech|briefkasten|roll[l]?aeden|rollladen|jalousie|steckdose|sicherung|strom|rauchmelder|treppe|gelaender|lueftung|\bherd|\bofen|parkett|fliese|boden|tapete|nachbar|muell|garage|\btor\b/;
const STOERUNG = /nicht (?:mehr|richtig|dicht|warm)|kaputt|laerm|\blaut\b|\briss|\blocker|wackel|klemm|flacker|brumm|klapper|rausch|bleibt[^.!?]{0,30}(?:stehen|kalt)|ausfall|faellt|blaettert|lose\b|gebrochen|zerbroch|gesprungen|beschaedigt|verschmutzt|dreckig|ueberlauf|sperrmuell|springt[^.!?]{0,40}(?:heraus|raus)|\bkalt\b/;
const WEIT = [
  ['Kündigung', /mietverhaeltnis|mietvertrag|wohnung/, /\bkuendig(?:e|en|ung)\b|\bbeenden\b|umzieh|umzug|auszug|nachmieter/],
  ['Zahlungsproblem', /miete|nachzahlung|rueckstand|betrag|zahl/, /rueckstand|zahlungsplan|schulden|nicht rechtzeitig|insolvenz|krankengeld|wohngeld|verspaetet|zahlungsschwierigk/],
  ['Belegeinsicht', /einblick|einsicht|\beinseh|nachweis|\bkopie/, /vertr(?:ag|aege)|rechnung|abrechnung|beleg|kosten|position/],
  ['Widerspruch', /abrechnung|nachforderung|nachzahlung|erhoehung|betrag|kosten|mahnung/, /ueberhoeht|zu hoch|falsch|fehler|nicht nachvollzieh|unverstaendlich|pruefen sie|korrigier|nicht richtig|bereits (?:bezahlt|ueberwiesen)|bestreite/],
  ['Neue Kontaktdaten', /\bnamen?\b|anschrift|adresse|telefon|nummer|e-?mail|konto/, /hochzeit|scheidung|umgezogen|geaendert|aendert sich|\bneue?[nrs]?\b|ab sofort|kuenftig/],
  ['Mängelanzeige', BAUTEIL, STOERUNG],
  ['Anfrage', /\b(?:ich|wir|mein\w*|unser\w*)\b/, /\b(?:kann|koennte|koennen|darf|duerfte|duerfen|waere)\b[^.!?]{0,120}\?|spricht etwas dagegen|wuerde[n]? (?:ich |wir )?(?:gern|gerne)/],
];

// text: the recognised text; eigene: own names (manager), whose lines say nothing about the sender.
// Returns { art, sicher, auch: other kinds that fit, wort: the words it was recognised by } – art null: no idea.
function briefart(text, eigene = []) {
  const zeilen = String(text ?? '').replace(/\f/g, '\n').split('\n').map((z) => z.trim()).filter(Boolean);
  const eigen = eigene.map(norm).filter((x) => x.length > 3);
  // The point in a date does not end a sentence („zum 28.02.2027 beenden“); same length, so places stay.
  const n = norm(zeilen.join('\n')).replace(/(\d)\./g, '$1·');
  const kopf = norm(zeilen.slice(0, 5).filter((z) => !eigen.some((e) => norm(z).includes(e))).join('\n'));
  // The words as they stand in the letter: the line they start in, cut to the match.
  const wort = (re) => {
    const m = re.exec(n);
    if (!m) return null;
    let von = m.index, bis = m.index + m[0].length;
    while (/\s/.test(n[von] ?? '')) von++;
    const zeile = n.slice(0, von).split('\n').length - 1, roh = zeilen[zeile];
    const a = von - (n.lastIndexOf('\n', von - 1) + 1), b = Math.min(norm(roh).length, a + bis - von);
    // Folding ä → ae moves places: count along the original.
    const stelle = (ziel) => { let i = 0, k = 0; while (i < roh.length && k < ziel) k += norm(roh[i++]).length; return i; };
    return roh.slice(stelle(a), stelle(b)).trim().slice(0, 120) || null;
  };
  const ja = (art, re, sicher = true, auch = []) => ({ art, sicher, auch, wort: wort(re) });

  if (ZEILE('(?:wohnraum|gewerberaum|gewerbe|stellplatz|garagen)?-?mietvertrag(?:[ \\t]*$|[ \\t]+(?:ueber|fuer|nr|zwischen))').test(n)) return ja('Mietvertrag', /[a-z]*-?mietvertrag/);
  if (ZEILE('[a-z]*protokoll\\b|niederschrift').test(n)) return ja('Protokoll', /[a-z]*protokoll|niederschrift/);
  const MAHNUNG = ZEILE('(?:(?:erste|zweite|dritte|letzte|\\d[.·]) )?mahnung\\b|zahlungserinnerung');
  if (MAHNUNG.test(n)) return ja('Mahnung', MAHNUNG);
  if (RECHNUNG_STARK.test(n)) return /gutschrift/.test(n) ? null : ja('Rechnung', RECHNUNG_STARK);
  if (ANWALT_KOPF.test(kopf) || ANWALT_TEXT.test(n)) return ja('Anwalt / Mieterverein', ANWALT_KOPF.test(kopf) ? ANWALT_KOPF : ANWALT_TEXT);
  if (/\bbescheid\b|[a-z]+bescheid\b|\bbescheids\b/.test(n) && (AMT.test(kopf) || ZEILE('[a-z]*bescheid').test(n))) return ja('Bescheid', /[a-z]*bescheid/);
  if (VERSICHERER.test(kopf)) return /schaden/.test(n) ? ja('Schadenfall', /[a-z]*schaden[a-z]*(?:-nr\.? ?\S+)?/) : ja('Versicherung', VERSICHERER);
  if (AMT.test(kopf)) return ja('Behörde', AMT);
  const firma = FIRMA.test(kopf);
  const ABRECHNUNG = ZEILE('[a-z]*abrechnung\\b');
  if (firma) {
    const ANGEBOT = new RegExp(`${ZEILE('angebot|kostenvoranschlag').source}|unser angebot|bieten wir ihnen`, 'm');
    if (ANGEBOT.test(n)) return ja('Angebot', ANGEBOT);
    if (ABRECHNUNG.test(n)) return ja('Abrechnung', ABRECHNUNG);
    const PREIS = /preis[a-z]*(?:anpassung|aenderung|erhoehung)|\b(?:aendern|erhoehen|senken)\b[^.!?]{0,40}\bpreise?\b|\bneuen?[rs]? (?:preise?|abschlag|abschlaege)\b|preis\b[^.!?]{0,20}\b(?:steigt|sinkt)\b|\babschl(?:ag|aege)\b[^.!?]{0,40}(?:aender|angepasst|steigt|sinkt)\w*/;
    if (PREIS.test(n)) return ja('Preisänderung', PREIS);
    // A company as tenant: only the notice, and only one that names the lease.
    const [, k, ohne] = PRIVAT[0];
    return k.test(n) && !ohne.test(n) && /mietv|laden|gewerber|bueror|stellpl/.test(n) ? ja('Kündigung', k, false) : null;
  }
  const treffer = PRIVAT.filter(([, re, ohne]) => re.test(n) && !ohne?.test(n));
  if (!treffer.length) {
    const weit = /\b(?:ich|wir|mein\w*|unser\w*|mir|uns)\b/.test(n) && !/\b(?:vielen dank|danke)\b/.test(n) ? WEIT.filter(([, a, b]) => a.test(n) && b.test(n)) : [];
    return weit.length ? ja(weit[0][0], weit[0][2], false, weit.slice(1).map(([a]) => a)) : null;
  }
  const [art, re] = treffer[0];
  return ja(art, re, treffer.length === 1, treffer.slice(1).map(([a]) => a));
}

// A notice: to when; a change of price: from when.
function wirkung(text, art) {
  const re = art === 'Kündigung' ? /(?:\bzum|ablauf\s+des|\benden?(?:\s+am)?|\bper)\s*$/i : art === 'Preisänderung' || art === 'Versicherung' ? /(?:\bab|\bab\s+dem|\bzum)\s*$/i : null;
  return re ? daten(text).find((x) => re.test(x.vor))?.iso ?? null : null;
}

// New contact details in a letter, compared with what is stored. fremd: addresses that are not the writer's new one (houses, manager).
function kontaktdaten(text, person, fremd = []) {
  const t = String(text ?? ''), ohne = (x) => norm(x).replace(/[^a-z0-9@+]/g, ''), neu = {};
  const iban = /\b(DE\d{2}(?:\s?\d{4}){4}\s?\d{2})\b/.exec(t);
  if (iban) neu.iban = iban[1].replace(/\s/g, '');
  const mail = [...t.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g)].map((m) => m[0]).find((m) => !fremd.some((f) => ohne(f) === ohne(m)));
  if (mail) neu.email = mail;
  const tel = /(?:nummer|telefon|tel\.?|handy|mobil|erreichbar)[^\d\n+]{0,40}(\+?\d[\d \t/-]{6,18}\d)/i.exec(t);
  if (tel && !/^\d{5}$/.test(tel[1])) neu[/^(?:\+49|0049|0)\s?1[5-7]/.test(tel[1]) ? 'mobil' : 'telefon'] = tel[1].trim();
  for (const z of t.split('\n').reverse()) {
    const ort = PLZORT.exec(z), str = STRASSE.exec(z);
    if (!ort || !str || fremd.some((f) => ohne(f).includes(ohne(str[1])))) continue;
    Object.assign(neu, { strasse: str[1].replace(/^(?:unter|lautet|jetzt|nun|ist|in|der|die|dem)\s+/i, '').trim(), plz: ort[1], ort: ort[2].replace(/[.\s]+$/, '') });
    break;
  }
  return Object.entries(neu).filter(([k, v]) => ohne(person?.[k]) !== ohne(v)).map(([feld, wert]) => ({ feld, alt: person?.[feld] ?? null, neu: wert }));
}

module.exports = { BRIEFARTEN, MIETERPOST, daten, briefdatum, frist, briefart, wirkung, kontaktdaten };
