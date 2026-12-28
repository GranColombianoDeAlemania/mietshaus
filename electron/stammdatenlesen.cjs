// Reads the values the assistant for new houses asks for (E-38) out of a lease, a deed of purchase or land register, an
// insurance policy, a loan contract and the papers of a WEG. Rules only, no AI, nothing leaves the server. Every value
// comes with its place (page, line, words) so it can be compared with the original; nothing is taken over unseen.
const { leser, zahl, ct, anschrift, baujahr, PROZENT, WOHNUNG_NR } = require('./lesehilfe.cjs');
const { mietvertrag } = require('./mietvertraglesen.cjs');

const ARTEN = { mietvertrag: 'Mietvertrag', kauf: 'Kaufvertrag / Grundbuch', versicherung: 'Versicherung', darlehen: 'Darlehen', weg: 'WEG-Unterlagen' };

// ---------- what kind of paper ----------
// The heading counts most: a lease also speaks of insurance, a deed of purchase of the loan.
const KOPF = [
  ['kauf', /^\s*(?:grundst(?:ü|ue)cks|wohnungs|immobilien)?kaufvertrag|^\s*grundbuch(?:auszug|blatt)?\b|amtsgericht.*grundbuch/im],
  ['weg', /^\s*(?:gesamt-?|einzel-?)?wirtschaftsplan|^\s*(?:\d\.\s*)?teilungserkl(?:ä|ae)rung|^\s*hausgeld(?:abrechnung|bescheid)?\b/im],
  ['mietvertrag', /^\s*(?:wohn(?:ungs|raum)|gewerbe(?:raum)?|garagen|stellplatz|haus)?-?\s*mietvertrag|^\s*mietvertrag\s+(?:über|fuer|für)/im],
  ['darlehen', /^\s*(?:immobiliar-?|annuit(?:ä|ae)ten|verbraucher|bau)*-?\s*darlehensvertrag|^\s*(?:bau)?finanzierungs(?:vertrag|zusage|bestätigung)|^\s*(?:bank)?darlehen\b/im],
  ['versicherung', /^\s*(?:nachtrag zum\s+)?versicherungsschein|^\s*(?:verbundene\s+)?(?:wohn)?geb(?:ä|ae)udeversicherung|^\s*versicherungspolice|^\s*beitragsrechnung.*versicherung/im],
];
const WORTE = {
  mietvertrag: [/vermieter/i, /mieter\b/i, /(?:grund|kalt)miete/i, /kaution|mietsicherheit/i, /mietverh(?:ä|ae)ltnis/i],
  kauf: [/verk(?:ä|ae)ufer/i, /k(?:ä|ae)ufer/i, /kaufpreis/i, /auflassung/i, /nutzen und lasten/i, /notar/i],
  versicherung: [/versicherungsnehmer/i, /versicherungs(?:nummer|schein)/i, /versicherte gefahren|leitungswasser/i, /beitrag/i],
  darlehen: [/sollzins/i, /darlehens(?:nehmer|betrag)/i, /tilgung/i, /zinsbindung/i],
  weg: [/miteigentumsanteil/i, /hausgeld/i, /wirtschaftsplan/i, /erhaltungsr(?:ü|ue)cklage|instandhaltungsr(?:ü|ue)cklage/i, /sondereigentum/i],
};
function unterlagenArt(text, typ = null) {
  const t = String(text ?? ''), kopf = t.slice(0, 700);
  const k = KOPF.find(([, re]) => re.test(kopf));
  if (k) return k[0];
  const punkte = Object.entries(WORTE).map(([a, l]) => [a, l.filter((re) => re.test(t)).length]).sort((a, b) => b[1] - a[1]);
  if (punkte[0][1] >= 3 && punkte[0][1] > punkte[1][1]) return punkte[0][0];
  return typ === 'Mietvertrag' ? 'mietvertrag' : typ === 'Versicherung' && punkte.find(([a]) => a === 'versicherung')[1] >= 2 ? 'versicherung' : null;
}

const LESER = {
  mietvertrag,

  kauf(l, t, setze) {
    const a = anschrift(l, /kaufgegenstand|kaufobjekt|grundst(?:ü|ue)ck|gelegen|lage\s*:|geb(?:ä|ae)ude-\s*und\s*freifl|wirtschaftsart|anwesen|objekt\s*:/i);
    for (const k of ['strasse', 'plz', 'ort']) setze(k, a[k]);
    setze('kaufpreis_ct', l.neben(/kaufpreis/i, l.geld, { nicht: /fällig|anteil|davon|teilbetrag/i, zeilenWeit: 2 }) ?? l.neben(/kaufpreis/i, l.geld, { zeilenWeit: 2 }));
    setze('kaufdatum', l.neben(/nutzen\s+und\s+lasten|besitz(?:ü|ue)bergang|wirtschaftlicher\s+(?:ü|ue)bergang|(?:ü|ue)bergabe(?:tag)?|verrechnungstag/i, l.datum, { zeilenWeit: 2 }));
    setze('kaufnebenkosten_ct', l.neben(/kaufnebenkosten|erwerbsnebenkosten|nebenkosten des erwerbs/i, l.geld));
    setze('gebaeudeanteil', l.neben(/geb(?:ä|ae)ude(?:wert)?-?anteil|anteil\s+(?:des\s+)?geb(?:ä|ae)udes?/i, l.muster(PROZENT, (m) => zahl(m[1])))
      ?? l.neben(/(?=\d{1,2}(?:,\d+)?\s*%\s+(?:des\s+\S+\s+)?auf\s+(?:das|die)\s+geb(?:ä|ae)ude)/i, l.muster(PROZENT, (m) => zahl(m[1])), { zeilenWeit: 0 }));
    setze('baujahr', baujahr(l));
    setze('mea', l.neben(/(?=\d[\d.,]*\s*\/\s*1\d?[.\s]?000)/, l.muster(/(\d[\d.,]*)\s*\/\s*1\d?[.\s]?000/, (m) => zahl(m[1])), { zeilenWeit: 0 }));
    return [];
  },

  versicherung(l, t, setze) {
    const arten = [['Wohngebäude', /geb(?:ä|ae)udeversicherung|wohngeb(?:ä|ae)ude/i], ['Haus- und Grundbesitzerhaftpflicht', /grundbesitzer-?\s*haftpflicht|haftpflichtversicherung/i], ['Glas', /glas(?:bruch)?versicherung/i],
      ['Elementarschäden', /elementarversicherung/i], ['Gewässerschadenhaftpflicht', /gew(?:ä|ae)sserschaden/i], ['Mietausfall', /mietausfallversicherung/i]];
    let beste = null;
    for (const [i, x] of l.zeilen.entries()) for (const [name, re] of arten) { const m = re.exec(x.z); if (m && (!beste || i < beste.i)) beste = { i, wert: name, ort: l.ort(x, m[0]), sicher: true }; }
    setze('art', beste);
    const ges = l.zeilen.slice(0, 40).map((x) => [x, /((?:[A-ZÄÖÜ][\wäöüß&.-]*\s+){0,4}[A-ZÄÖÜ][\wäöüß-]*(?:versicherung(?:s-?[\wäöüß]*)?|assekuranz)(?:\s+[A-ZÄÖÜ][\wäöüß-]*){0,2}?\s+(?:AG|a\.\s?G\.|VVaG|SE|GmbH))|((?:[A-ZÄÖÜ][\wäöüß&.-]*\s+){1,4}(?:Versicherung(?:en|sgruppe)?|Versicherungs)\s*(?:AG|a\.\s?G\.|VVaG|SE))/i.exec(x.z)]).find(([, m]) => m);
    if (ges) setze('gesellschaft', { wert: (ges[1][1] ?? ges[1][2]).trim(), ort: l.ort(ges[0], (ges[1][1] ?? ges[1][2]).trim()), sicher: true });
    setze('police', l.neben(/versicherungs(?:schein|vertrags)?-?\s*(?:nr|nummer)\.?|police(?:n-?(?:nr|nummer))?\.?|vertrags-?(?:nr|nummer)\.?/i, l.muster(/^[\s:.]*([A-Z0-9][A-Z0-9 ./-]{4,24}\d)/)));
    setze('beitrag_ct', l.neben(/jahresbeitrag|gesamtbeitrag|jahrespr(?:ä|ae)mie|beitrag\s+(?:j(?:ä|ae)hrlich|inkl|brutto|einschl)|zu zahlender beitrag|beitrag/i, l.geld, { nicht: /netto/i }));
    setze('faellig', l.neben(/hauptf(?:ä|ae)lligkeit|n(?:ä|ae)chste\s+f(?:ä|ae)lligkeit|f(?:ä|ae)llig(?:keit)?\s+(?:am|zum)/i, l.datum));
    setze('ablauf', l.neben(/vertragsablauf|versicherungsablauf|ablauf|vertragsende/i, l.datum));
    const a = anschrift(l, /versicherungsort|versichertes?\s+(?:objekt|geb(?:ä|ae)ude|grundst(?:ü|ue)ck)|risikoort|risikoanschrift/i);
    for (const k of ['strasse', 'plz', 'ort']) setze(k, a[k]);
    setze('baujahr', baujahr(l));
    return [];
  },

  darlehen(l, t, setze) {
    const bank = l.zeilen.slice(0, 40).map((x) => [x, /((?:[A-ZÄÖÜ][\wäöüß&.-]*\s+){0,3}(?:[A-ZÄÖÜ][\wäöüß-]*)?(?:[Bb]ank|[Ss]parkasse)(?:\s+(?:[A-ZÄÖÜ][\wäöüß-]*|e\.?\s?G|eG|AG))*)/.exec(x.z)]).find(([, m]) => m && !/bank(?:verbindung|leitzahl|darlehen)/i.test(m[1]));
    if (bank) setze('bank', { wert: bank[1][1].trim(), ort: l.ort(bank[0], bank[1][1].trim()), sicher: true });
    setze('vertragsnr', l.neben(/(?:darlehens?|vertrags?|kredit)(?:konto|vertrag)?-?\s*(?:nr|nummer)\.?/i, l.muster(/^[\s:.]*([A-Z0-9][A-Z0-9 ./-]{3,24}\d)/)));
    setze('betrag_ct', l.neben(/darlehens(?:betrag|summe)|ursprungs(?:betrag|darlehen)|urspr(?:ü|ue)ngliche[rs]?\s+(?:darlehens)?betrag|nennbetrag|nettodarlehensbetrag|darlehen\s+(?:in höhe von|über)/i, l.geld));
    setze('rest_ct', l.neben(/restschuld|restkapital|(?:aktueller\s+)?darlehensstand|valuta/i, l.geld, { nicht: /ende der (?:zins|sollzins)bindung|voraussichtlich/i }));
    setze('zinssatz', l.neben(/(?:gebundener\s+)?sollzins(?:satz)?|nominalzins|zinssatz/i, l.muster(PROZENT, (m) => zahl(m[1])), { nicht: /effektiv/i, halt: /tilg/i, zeilenWeit: 1 }));
    setze('rate_ct', l.neben(/monatliche?\s+(?:rate|leistung|annuit(?:ä|ae)t)|(?:monats|annuit(?:ä|ae)ten|darlehens)rate|annuit(?:ä|ae)t|rate/i, l.geld));
    setze('tilgung_satz', l.neben(/(?:anf(?:ä|ae)nglich\w*\s+)?tilgung(?:ssatz)?/i, l.muster(PROZENT, (m) => zahl(m[1])), { nicht: /sondertilgung|gezahlt/i, halt: /zins/i }));
    setze('auszahlung', l.neben(/auszahlung(?:stag|sdatum)?/i, l.datum, { zeilenWeit: 0 }));
    setze('erste_rate', l.neben(/erste\s+(?:rate|zahlung|f(?:ä|ae)lligkeit)|erstmals|zahlungsbeginn/i, l.datum, { zeilenWeit: 0 }));
    setze('zinsbindung_bis', l.neben(/(?:soll)?zinsbindung(?:sfrist)?|zinsfestschreibung|festgeschrieben|gebunden\s+bis|zinssatz\s+ist\s+bis/i, l.datum));
    return [];
  },

  weg(l, t, setze, einheiten) {
    const a = anschrift(l, /weg\b|wohnungseigent(?:ü|ue)mergemeinschaft|grundst(?:ü|ue)ck|objekt|gemeinschaft/i);
    for (const k of ['strasse', 'plz', 'ort']) setze(k, a[k]);
    // The table of units: „WE 3 … 125/1.000 … 72,50 m² … 310,00“, in one line per unit.
    const spalten = l.zeilen.find((x) => /hausgeld/i.test(x.z) && /r(?:ü|ue)cklage/i.test(x.z));
    const erstHausgeld = !spalten || spalten.z.search(/hausgeld/i) < spalten.z.search(/r(?:ü|ue)cklage/i);
    for (const x of l.zeilen) {
      const w = /^\s*(?:Nr\.?\s*)?((?:Wohnung|Whg\.?|WE|Einheit|Wohneinheit|Garage|Stellplatz|Teileigentum|TE)\s*(?:Nr\.?\s*)?\d{1,3}[a-z]?)\b/i.exec(x.z);
      if (!w) continue;
      const rest = x.z.slice(w[0].length), e = { bezeichnung: w[1].replace(/\s+/g, ' ') };
      const mea = /(\d[\d.,]*)\s*\/\s*1\d?[.\s]?000/.exec(rest), fl = /(\d{1,4}(?:,\d{1,2})?)\s*(?:m²|m2|qm)/i.exec(rest);
      if (mea) e.mea = zahl(mea[1]);
      if (fl) e.wohnflaeche = zahl(fl[1]);
      const geld = [...rest.matchAll(/(?<![\d,.])(\d{1,3}(?:\.\d{3})*|\d+),(\d{2})(?!\d|\s*(?:m²|m2|qm|\/))/g)].map(ct);
      if (geld.length === 1) e.hausgeld_ct = geld[0];
      if (geld.length >= 2) Object.assign(e, erstHausgeld ? { hausgeld_ct: geld[0], ruecklage_ct: geld[1] } : { hausgeld_ct: geld[1], ruecklage_ct: geld[0] });
      if (e.mea == null && e.hausgeld_ct == null && e.wohnflaeche == null) continue;
      const da = einheiten.find((y) => y.bezeichnung.toLowerCase() === e.bezeichnung.toLowerCase());
      if (da) { for (const k of Object.keys(e)) da[k] ??= e[k]; } else einheiten.push({ ...e, ort: l.ort(x, w[1]) });
    }
    // One unit without its amounts is the heading of a paper for that unit, not a table.
    if (einheiten.length === 1 && einheiten[0].hausgeld_ct == null) einheiten.length = 0;
    if (!einheiten.length) {
      setze('bezeichnung', l.neben(/(?=(?:wohnung|we|einheit)\s*(?:nr\.?\s*)?\d)/i, l.muster(WOHNUNG_NR), { zeilenWeit: 0 }));
      setze('mea', l.neben(/(?=\d[\d.,]*\s*\/\s*1\d?[.\s]?000)/, l.muster(/(\d[\d.,]*)\s*\/\s*1\d?[.\s]?000/, (m) => zahl(m[1])), { zeilenWeit: 0 }));
      // Asked for is the sum of a month; plans and statements mostly name that of the year.
      const monat = (v) => v && { ...v, sicher: v.sicher && /monat/i.test(v.ort.zeile) };
      setze('hausgeld_ct', monat(l.neben(/hausgeld|wohngeld/i, l.geld, { nicht: /vorauszahl|abrechnung|j(?:ä|ae)hrlich|nachzahl|guthaben|r(?:ü|ue)ckstand/i, zeilenWeit: 1, halt: /j(?:ä|ae)hrlich|nachzahl/i })));
      setze('ruecklage_ct', monat(l.neben(/(?:zuf(?:ü|ue)hrung|beitrag|anteil)[^\n]*r(?:ü|ue)cklage/i, l.geld)));
    }
    setze('ruecklage_stand_ct', l.neben(/(?:stand|bestand|h(?:ö|oe)he)\s+der\s+(?:erhaltungs|instandhaltungs)r(?:ü|ue)cklage|r(?:ü|ue)cklagen(?:be)?stand/i, l.geld));
    setze('verwalter_bestellt_ab', l.neben(/verwalter[^\n]{0,140}bestell/i, l.datum));
    setze('verwalter_bestellt_bis', l.neben(/bestellung\s+(?:endet|l(?:ä|ae)uft)|bestellt\s+(?:[^\n]*\s)?bis/i, l.datum));
    return einheiten.length ? ['Prüfe je Einheit, ob Hausgeld und Rücklage Monatsbeträge sind. Manche Pläne nennen den Jahresbetrag.'] : [];
  },
};

// { art, felder: { key: { wert, ort, sicher } }, einheiten: [...], hinweise: [...] }
function stammdatenLesen(text, art = null, typ = null) {
  const a = LESER[art] ? art : unterlagenArt(text, typ);
  const felder = {}, einheiten = [];
  if (!a) return { art: null, felder, einheiten, hinweise: [] };
  const hinweise = LESER[a](leser(text), String(text ?? ''), (k, v) => { if (v && v.wert !== '' && v.wert != null && !Number.isNaN(v.wert)) felder[k] = v; }, einheiten);
  return { art: a, felder, einheiten, hinweise };
}

module.exports = { stammdatenLesen, unterlagenArt, UNTERLAGEN: ARTEN };
