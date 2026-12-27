// Reads the values the assistant for new houses asks for (E-38) out of a lease, a deed of purchase or land register, an
// insurance policy, a loan contract and the papers of a WEG. Rules only, no AI, nothing leaves the server. Every value
// comes with its place (page, line, words) so it can be compared with the original; nothing is taken over unseen.
const { STRASSE, PLZORT } = require('./belege.cjs');
const { daten } = require('./briefart.cjs');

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

// ---------- finding a value beside its label ----------
const GELD = /(?<![\d,.])(\d{1,3}(?:[.\s]\d{3})+|\d+)(?:,(\d{2}|-{1,2}|–))?(?![\d.]*\d)(?!\s*(?:m²|m2|qm|%))\s*(€|EUR|Euro)?/i;
const ct = (m) => Number(m[1].replace(/[.\s]/g, '')) * 100 + (/^\d/.test(m[2] ?? '') ? Number(m[2]) : 0);
const zahl = (s) => Number(String(s).replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'));

function leser(text) {
  const zeilen = String(text ?? '').split('\f').flatMap((s, i) => s.split('\n').map((z) => ({ seite: i + 1, z: z.replace(/\t/g, '  ').trimEnd() })).filter((x) => x.z.trim()));
  const ort = (x, wort) => ({ seite: x.seite, zeile: x.z.trim().slice(0, 400), wort });
  // wert(rest) looks for the value in the rest of the label's line, then at the next lines (forms put it below).
  function neben(schild, wert, { zeilenWeit = 1, nicht = null } = {}) {
    for (let i = 0; i < zeilen.length; i++) {
      const m = schild.exec(zeilen[i].z);
      if (!m || nicht?.test(zeilen[i].z)) continue;
      for (let k = 0; k <= zeilenWeit && i + k < zeilen.length; k++) {
        const w = wert(k ? zeilen[i + k].z : zeilen[i].z.slice(m.index + m[0].length), k > 0);
        if (w) return { wert: w.wert, ort: ort(zeilen[i + k], w.wort), sicher: k === 0 && w.sicher !== false };
      }
    }
    return null;
  }
  const geld = (rest, naechste) => {
    // Only a sum of money: with its currency or its cents, so „§ 3“ and „Nr. 12“ are none.
    for (const m of rest.matchAll(new RegExp(GELD.source, 'gi'))) if (m[3] || m[2]) return naechste && rest.slice(0, m.index).replace(/[^A-Za-zÄÖÜäöüß]/g, '').length > 12 ? null : { wert: ct(m), wort: m[0].trim() };
    return null;
  };
  const datum = (rest) => { const d = daten(rest)[0]; return d ? { wert: d.iso, wort: d.wort.trim() } : null; };
  const muster = (re, f = (m) => m[1].trim()) => (rest) => { const m = re.exec(rest); return m ? { wert: f(m), wort: (m[1] ?? m[0]).trim() } : null; };
  return { zeilen, neben, geld, datum, muster, ort };
}

const PROZENT = /(\d{1,2}(?:,\d{1,4})?)\s*(?:%|v\.\s?H\.|Prozent)/;
const EINHEIT = /\b((?:Erdgeschoss|Dachgeschoss|Hochparterre|Souterrain|Untergeschoss|\d{1,2}\.\s?(?:Obergeschoss|Etage|Stock(?:werk)?|OG)|EG|DG|HP|UG)(?:[,\s]+(?:links|rechts|mitte|hinten|vorne|vorn))?)(?![\wäöü])/i;
const WOHNUNG_NR = /\b((?:Wohnung|Whg\.?|WE|Einheit|Wohneinheit|Garage|Stellplatz)\s*(?:Nr\.?\s*)?\d{1,3}[a-z]?)\b/i;
const NAME = /\b(Herrn?|Frau|Firma)\s+((?:(?:Dr|Prof)\.\s+)*[A-ZÄÖÜ][\wäöüß'-]+(?:\s+(?:von|zu|de|van|der)\b)*(?:\s+[A-ZÄÖÜ&][\wäöüß&.'-]*){0,4})/g;
const FIRMA = /\b(?:GmbH|mbH|AG|KG|UG|OHG|GbR|e\.\s?V\.|e\.\s?K\.)/;

function person(anrede, name) {
  const n = name.replace(/\s+/g, ' ').replace(/[,;.]+$/, '').trim();
  if (anrede === 'Firma' || FIRMA.test(n)) return { anrede: 'Firma', firma: n };
  const titel = /^((?:(?:Dr|Prof)\.\s+)+)/.exec(n)?.[1].trim();
  const teile = (titel ? n.slice(titel.length).trim() : n).split(' ');
  const vor = teile.findIndex((x, i) => i > 0 && /^(?:von|zu|de|van)$/.test(x));
  const ab = vor > 0 ? vor : Math.max(teile.length - 1, 0);
  return { ...(anrede ? { anrede: anrede === 'Herrn' ? 'Herr' : anrede } : {}), ...(titel ? { titel } : {}), vorname: teile.slice(0, ab).join(' '), nachname: teile.slice(ab).join(' ') };
}

// The address of the house: beside or below one of the labels, else the first line with street and town that is not a party's.
function anschrift(l, schild) {
  const out = {};
  const nimm = (i) => {
    for (let k = i; k <= i + 3 && k < l.zeilen.length; k++) {
      const s = !out.strasse && STRASSE.exec(l.zeilen[k].z), o = !out.plz && PLZORT.exec(l.zeilen[k].z);
      if (s) out.strasse = { wert: s[1].replace(/^(?:(?:Das|Die|Der|Im|In|Am(?=\s+(?:Haus|Grundst))|Hause?|Wohnung|WEG|Gemeinschaft|Grundstück|Mietobjekt|Objekt|gelegen|Anwesen|Straße:?)\s+)+/i, '').trim(), ort: l.ort(l.zeilen[k], s[1].trim()), sicher: true };
      if (o) { out.plz = { wert: o[1], ort: l.ort(l.zeilen[k], o[1]), sicher: true }; out.ort = { wert: o[2].replace(/[.,\s]+$/, ''), ort: l.ort(l.zeilen[k], o[2].trim()), sicher: true }; }
      if (out.strasse && out.plz) return true;
    }
    return !!out.strasse;
  };
  for (const [i, x] of l.zeilen.entries()) if (schild.test(x.z) && nimm(i)) return out;
  return out;
}

const LESER = {
  mietvertrag(l, t, setze) {
    const a = anschrift(l, /mietobjekt|mietsache|mietr(?:ä|ae)ume|vermietet\s+(?:werden|wird|an)|im\s+hause?\b|grundst(?:ü|ue)ck|anwesen|gelegen/i);
    for (const k of ['strasse', 'plz', 'ort']) setze(k, a[k]);
    setze('bezeichnung', l.neben(/mietobjekt|mietsache|mietr(?:ä|ae)ume|wohnung|geschoss|lage|\bim\b/i, (z) => l.muster(WOHNUNG_NR)(z) ?? l.muster(EINHEIT)(z), { zeilenWeit: 2 })
      ?? (() => { for (const x of l.zeilen) { const m = EINHEIT.exec(x.z); if (m) return { wert: m[1], ort: l.ort(x, m[1]), sicher: false }; } return null; })());
    setze('wohnflaeche', l.neben(/wohnfl(?:ä|ae)che|mietfl(?:ä|ae)che|nutzfl(?:ä|ae)che|größe|fl(?:ä|ae)che/i, l.muster(/(\d{1,4}(?:[.,]\d{1,2})?)\s*(?:m²|m2|qm|Quadratmeter)/i, (m) => zahl(m[1].replace('.', ',')))));
    setze('zimmer', l.neben(/(?=zimmer)|(?=\d(?:[.,]5)?\s*-?\s*zimmer)/i, l.muster(/(\d{1,2}(?:,5)?)\s*-?\s*zimmer|zimmer(?:zahl|anzahl)?\s*:?\s*(\d{1,2}(?:,5)?)/i, (m) => zahl(m[1] ?? m[2])), { zeilenWeit: 0 }));
    // The tenant: named beside „Mieter:“, else the names between the landlord and „nachfolgend Mieter“.
    const mieter = [];
    const i = l.zeilen.findIndex((x) => /^\s*(?:§\s*)?(?:\d[.)]\s*)?Mieter(?:in|\(in\)|\/in)?(?:\s*\d)?\s*(?::|$)/i.test(x.z));
    const merke = (x, m) => mieter.push({ wert: person(m[1], m[2]), ort: l.ort(x, m[2].trim()), sicher: true });
    if (i >= 0) {
      const x = l.zeilen[i], rest = x.z.replace(/^.*?mieter(?:in|\(in\)|\/in)?(?:\s*\d)?\s*:?\s*/i, '');
      for (const y of rest.trim() ? [{ ...x, z: rest, ganz: x }] : l.zeilen.slice(i + 1, i + 4)) {
        const n = [...y.z.matchAll(NAME)];
        if (n.length) for (const m of n) merke(y.ganz ?? y, m);
        else if (!mieter.length) {
          const m = /^\s*(?:Name:?\s*)?([A-ZÄÖÜ][\wäöüß'-]+(?:\s+[A-ZÄÖÜ&][\wäöüß&.'-]*){1,4})/.exec(y.z);
          if (m && !STRASSE.test(m[1])) mieter.push({ wert: person(null, m[1]), ort: l.ort(y.ganz ?? y, m[1]), sicher: false });
        }
        if (mieter.length) break;
      }
    }
    if (!mieter.length) {
      const ende = l.zeilen.findIndex((x) => /(?:nachfolgend|nachstehend|im folgenden|als|genannt|[-–„"(])\s*[„"]?\s*mieter(?:in)?\b/i.test(x.z));
      const vm = l.zeilen.findIndex((x) => /vermieter/i.test(x.z));
      if (ende >= 0) for (let k = Math.max(vm < ende ? vm + 1 : 0, ende - 5, 0); k <= ende; k++) for (const m of l.zeilen[k].z.matchAll(NAME)) merke(l.zeilen[k], m);
    }
    setze('person', mieter[0]); setze('person2', mieter[1]);
    setze('beginn', l.neben(/miet(?:verh(?:ä|ae)ltnis|vertrag|zeit)?\s*(?:beginnt?|beginn)|beginn(?:t)?\s+(?:des|der|am)|mietbeginn|mietzeit|beginnt/i, l.datum));
    setze('ende', l.neben(/befristet|endet\s+(?:am|mit\s+(?:ablauf\s+)?(?:des|dem))|mietende/i, l.datum, { nicht: /unbefristet/i }));
    setze('kaltmiete_ct', l.neben(/(?:netto-?\s*)?(?:grund|kalt)miete|nettomiete|miete\s*\(?(?:netto|kalt)/i, l.geld, { nicht: /kaution|sicherheit|dreifach|h(?:ö|oe)chstens/i }));
    const VZ = /voraus(?:zahlung|leistung)|abschlag|pauschale|monatlich|€|EUR|\d,\d{2}/i;
    setze('hk_vz_ct', l.neben(/heizkosten|heizung(?:\s+(?:und|\/|\+)\s*warmwasser)?|w(?:ä|ae)rme(?:kosten|versorgung)/i, (z, n) => (VZ.test(z) || n ? l.geld(z, n) : null), { nicht: /betriebskosten|nebenkosten/i }));
    setze('bk_vz_ct', l.neben(/betriebskosten|nebenkosten/i, (z, n) => (VZ.test(z) || n ? l.geld(z, n) : null)));
    setze('sonstiges_ct', l.neben(/(?:garagen?|stellplatz|k(?:ü|ue)chen)-?\s?(?:miete|zuschlag)|(?:garage|stellplatz)\b|m(?:ö|oe)blierungszuschlag/i, l.geld, { zeilenWeit: 0 }));
    setze('kaution_ct', l.neben(/kaution|mietsicherheit|sicherheitsleistung/i, l.geld, { zeilenWeit: 2 }));
    setze('personen_anzahl', l.neben(/personen(?:zahl|anzahl)?|bewohner/i, l.muster(/^\D{0,20}(\d{1,2})\b/, (m) => Number(m[1])), { zeilenWeit: 0 })
      ?? l.neben(/(?=\d{1,2}\s+person)/i, l.muster(/(\d{1,2})\s+Person/i, (m) => Number(m[1])), { zeilenWeit: 0 }));
    if (/indexmiete|verbraucherpreisindex/i.test(t)) return ['Der Vertrag spricht von einer Indexmiete. Richte sie danach unter „Mietanpassungen“ ein.'];
    if (/staffelmiete/i.test(t)) return ['Der Vertrag spricht von einer Staffelmiete. Trage die Staffeln danach unter „Mietanpassungen“ ein.'];
    return [];
  },

  kauf(l, t, setze) {
    const a = anschrift(l, /kaufgegenstand|kaufobjekt|grundst(?:ü|ue)ck|gelegen|lage\s*:|geb(?:ä|ae)ude-\s*und\s*freifl|wirtschaftsart|anwesen|objekt\s*:/i);
    for (const k of ['strasse', 'plz', 'ort']) setze(k, a[k]);
    setze('kaufpreis_ct', l.neben(/kaufpreis/i, l.geld, { nicht: /fällig|anteil|davon|teilbetrag/i, zeilenWeit: 2 }) ?? l.neben(/kaufpreis/i, l.geld, { zeilenWeit: 2 }));
    setze('kaufdatum', l.neben(/nutzen\s+und\s+lasten|besitz(?:ü|ue)bergang|wirtschaftlicher\s+(?:ü|ue)bergang|(?:ü|ue)bergabe(?:tag)?|verrechnungstag/i, l.datum, { zeilenWeit: 2 }));
    setze('kaufnebenkosten_ct', l.neben(/kaufnebenkosten|erwerbsnebenkosten|nebenkosten des erwerbs/i, l.geld));
    setze('gebaeudeanteil', l.neben(/geb(?:ä|ae)ude(?:wert)?-?anteil|anteil\s+(?:des\s+)?geb(?:ä|ae)udes?/i, l.muster(PROZENT, (m) => zahl(m[1]))));
    setze('baujahr', l.neben(/baujahr|erbaut|errichtet|bezugsfertig/i, l.muster(/\b(1[89]\d{2}|20\d{2})\b/, (m) => Number(m[1]))));
    setze('mea', l.neben(/(?=\d[\d.,]*\s*\/\s*1\d?[.\s]?000)/, l.muster(/(\d[\d.,]*)\s*\/\s*1\d?[.\s]?000/, (m) => zahl(m[1])), { zeilenWeit: 0 }));
    return [];
  },

  versicherung(l, t, setze) {
    const arten = [['Wohngebäude', /geb(?:ä|ae)udeversicherung|wohngeb(?:ä|ae)ude/i], ['Haus- und Grundbesitzerhaftpflicht', /grundbesitzer-?\s*haftpflicht|haftpflichtversicherung/i], ['Glas', /glas(?:bruch)?versicherung/i],
      ['Elementarschäden', /elementarversicherung/i], ['Gewässerschadenhaftpflicht', /gew(?:ä|ae)sserschaden/i], ['Mietausfall', /mietausfallversicherung/i]];
    let beste = null;
    for (const [i, x] of l.zeilen.entries()) for (const [name, re] of arten) { const m = re.exec(x.z); if (m && (!beste || i < beste.i)) beste = { i, wert: name, ort: l.ort(x, m[0]), sicher: true }; }
    setze('art', beste);
    const ges = l.zeilen.slice(0, 40).map((x) => [x, /((?:[A-ZÄÖÜ][\wäöüß&.-]*\s+){0,4}[A-ZÄÖÜ][\wäöüß-]*(?:versicherung(?:s-?[\wäöüß]*)?|assekuranz)(?:\s+[A-ZÄÖÜ][\wäöüß-]*){0,2}\s+(?:AG|a\.\s?G\.|VVaG|SE|GmbH))|((?:[A-ZÄÖÜ][\wäöüß&.-]*\s+){1,4}(?:Versicherung(?:en|sgruppe)?|Versicherungs)\s*(?:AG|a\.\s?G\.|VVaG|SE))/i.exec(x.z)]).find(([, m]) => m);
    if (ges) setze('gesellschaft', { wert: (ges[1][1] ?? ges[1][2]).trim(), ort: l.ort(ges[0], (ges[1][1] ?? ges[1][2]).trim()), sicher: true });
    setze('police', l.neben(/versicherungs(?:schein|vertrags)?-?\s*(?:nr|nummer)\.?|police(?:n-?(?:nr|nummer))?\.?|vertrags-?(?:nr|nummer)\.?/i, l.muster(/^[\s:.]*([A-Z0-9][A-Z0-9 ./-]{4,24}\d)/)));
    setze('beitrag_ct', l.neben(/jahresbeitrag|gesamtbeitrag|jahrespr(?:ä|ae)mie|beitrag\s+(?:j(?:ä|ae)hrlich|inkl|brutto|einschl)|zu zahlender beitrag|beitrag/i, l.geld, { nicht: /netto/i }));
    setze('faellig', l.neben(/hauptf(?:ä|ae)lligkeit|n(?:ä|ae)chste\s+f(?:ä|ae)lligkeit|f(?:ä|ae)llig(?:keit)?\s+(?:am|zum)/i, l.datum));
    setze('ablauf', l.neben(/vertragsablauf|versicherungsablauf|ablauf|vertragsende/i, l.datum));
    const a = anschrift(l, /versicherungsort|versichertes?\s+(?:objekt|geb(?:ä|ae)ude|grundst(?:ü|ue)ck)|risikoort|risikoanschrift/i);
    for (const k of ['strasse', 'plz', 'ort']) setze(k, a[k]);
    setze('baujahr', l.neben(/baujahr/i, l.muster(/\b(1[89]\d{2}|20\d{2})\b/, (m) => Number(m[1]))));
    return [];
  },

  darlehen(l, t, setze) {
    const bank = l.zeilen.slice(0, 40).map((x) => [x, /((?:[A-ZÄÖÜ][\wäöüß&.-]*\s+){0,3}(?:[A-ZÄÖÜ][\wäöüß-]*)?(?:[Bb]ank|[Ss]parkasse)(?:\s+(?:[A-ZÄÖÜ][\wäöüß-]*|e\.?\s?G|eG|AG))*)/.exec(x.z)]).find(([, m]) => m && !/bank(?:verbindung|leitzahl|darlehen)/i.test(m[1]));
    if (bank) setze('bank', { wert: bank[1][1].trim(), ort: l.ort(bank[0], bank[1][1].trim()), sicher: true });
    setze('vertragsnr', l.neben(/(?:darlehens|vertrags|kredit)(?:konto)?-?\s*(?:nr|nummer)\.?/i, l.muster(/^[\s:.]*([A-Z0-9][A-Z0-9 ./-]{3,24}\d)/)));
    setze('betrag_ct', l.neben(/darlehens(?:betrag|summe)|nennbetrag|nettodarlehensbetrag|darlehen\s+(?:in höhe von|über)/i, l.geld));
    setze('rest_ct', l.neben(/restschuld|restkapital|(?:aktueller\s+)?darlehensstand|valuta/i, l.geld, { nicht: /ende der (?:zins|sollzins)bindung|voraussichtlich/i }));
    setze('zinssatz', l.neben(/(?:gebundener\s+)?sollzins(?:satz)?|nominalzins|zinssatz/i, l.muster(PROZENT, (m) => zahl(m[1])), { nicht: /effektiv/i }));
    setze('rate_ct', l.neben(/monatliche?\s+(?:rate|leistung|annuit(?:ä|ae)t)|(?:monats|annuit(?:ä|ae)ten|darlehens)rate|annuit(?:ä|ae)t|rate/i, l.geld));
    setze('tilgung_satz', l.neben(/(?:anf(?:ä|ae)nglich\w*\s+)?tilgung(?:ssatz)?/i, l.muster(PROZENT, (m) => zahl(m[1])), { nicht: /sondertilgung/i }));
    setze('auszahlung', l.neben(/auszahlung(?:stag|sdatum)?/i, l.datum, { zeilenWeit: 0 }));
    setze('erste_rate', l.neben(/erste\s+(?:rate|zahlung|f(?:ä|ae)lligkeit)|erstmals|zahlungsbeginn/i, l.datum, { zeilenWeit: 0 }));
    setze('zinsbindung_bis', l.neben(/(?:soll)?zinsbindung(?:sfrist)?|zinsfestschreibung|festgeschrieben/i, l.datum));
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
    if (!einheiten.length) {
      setze('bezeichnung', l.neben(/(?=(?:wohnung|we|einheit)\s*(?:nr\.?\s*)?\d)/i, l.muster(WOHNUNG_NR), { zeilenWeit: 0 }));
      setze('mea', l.neben(/(?=\d[\d.,]*\s*\/\s*1\d?[.\s]?000)/, l.muster(/(\d[\d.,]*)\s*\/\s*1\d?[.\s]?000/, (m) => zahl(m[1])), { zeilenWeit: 0 }));
      setze('hausgeld_ct', l.neben(/(?:monatliches?\s+)?hausgeld/i, l.geld));
      setze('ruecklage_ct', l.neben(/(?:zuf(?:ü|ue)hrung|beitrag|anteil)[^\n]*r(?:ü|ue)cklage/i, l.geld));
    }
    setze('ruecklage_stand_ct', l.neben(/(?:stand|bestand|h(?:ö|oe)he)\s+der\s+(?:erhaltungs|instandhaltungs)r(?:ü|ue)cklage|r(?:ü|ue)cklagen(?:be)?stand/i, l.geld));
    setze('verwalter_bestellt_ab', l.neben(/verwalter[^\n]{0,60}bestell/i, l.datum));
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
