// Reads a lease (E-38, F-150). A lease names many streets, people and sums: first its parts are found (who, what, how
// much), then every value is looked for in its part only. What cannot be told apart stays empty, what contradicts the
// rest is marked as unsure.
const { betraege, datumIn, zahl, strasseIn, anschrift, person, FIRMA, PLZORT } = require('./lesehilfe.cjs');

const OBJEKT = /miets(?:ache|achen)\b|mietobjekt|mietr(?:ä|ae)ume|mietgegenstand|vermietet\s+(?:wird|werden|dem|der|an)|(?:wird|werden)\s+.*vermietet|im\s+hause?\b|zu\s+wohnzwecken/i;
const LAGE = /mietobjekt|mietsache|mietgegenstand|vermietet|im\s+hause?\b|des\s+hauses|anwesen|gelegen|grundst(?:ü|ue)ck|(?:objekt|haus)\s*:|geb(?:ä|ae)ude/i;

// ---------- who ----------
const MIETER = /(?<![\wäöüß-])mieter(?:in|\(in\)|\/in|innen)?(?![\wäöüß])/i;
const VERMIETER = /(?<![\wäöüß])vermieter(?:in|\(in\)|\/in|innen)?(?![\wäöüß])/i;
const N = "[A-ZÄÖÜ][a-zäöüßéèáóç'’]+(?:-[A-ZÄÖÜ][a-zäöüß]+)*";
const ZU = '(?:\\s+(?:von|zu|de|van|der|den|el|al))*';
const ANREDE = new RegExp(`(?<![\\wäöüß/])(Herrn?|Frau|Firma)\\s+((?:(?:Dr|Prof)\\.\\s+)*${N}(?:${ZU}\\s+${N}){0,3})`, 'g');
const UMGEKEHRT = new RegExp(`^\\s*(?:\\d[.)]\\s*)?(?:Name(?:,\\s*Vorname)?:?\\s*)?(${N}${`(?:\\s+${N})?`}),\\s*(${N}(?:\\s+${N})?)(?=\\s*(?:,|;|$|geb|\\*|\\(|\\s{2}))`);
const GERADE = new RegExp(`^\\s*(?:\\d[.)]\\s*)?(?:(?:Name|Vor- und Nachname|Vorname,? Name):?\\s*)?((?:(?:Dr|Prof)\\.\\s+)*${N}(?:${ZU}\\s+${N}){1,3})(?=\\s*(?:,|;|$|geb|\\*|\\(|und\\b|&|\\s{2}))`);
const KEIN_MENSCH = /^(?:name|vorname|nachname|anschrift|adresse|stra(?:ß|ss)e|wohnhaft|wohnort|geburts\w*|telefon|e-?mail|datum|unterschrift|personalausweis|beruf|hausverwaltung|eigent(?:ü|ue)mer\w*|wohnung\w*|miet\w*|haus\w*|zwischen|folgend\w*|nachfolgend\w*|die|der|das|als|und|beide|bank|konto\w*|erbengemeinschaft|zimmer|k(?:ü|ue)che|bad|vertrag\w*|paragra\w*|berlin|hamburg|m(?:ü|ue)nchen|k(?:ö|oe)ln)$/i;

function namenIn(stueck) {
  const out = [];
  for (const { x, z: z0 } of stueck) {
    if (!z0.trim()) continue;
    // Who acts for a company is not the tenant.
    const z = z0.replace(/,?\s*(?:gesetzlich\s+)?vertreten\s+durch.*$/i, '').replace(/^(\s*(?:und\s+)?)(?:die\s+)?(?:Eheleute|Ehepaar|Familie)\s+/i, '');
    const f = new RegExp(`((?:[A-ZÄÖÜ][\\wäöüßé&.'-]*\\s+){1,6}?${FIRMA.source}(?:\\s*(?:&|\\+)\\s*Co\\.?\\s*KG)?)`).exec(z);
    if (f) { out.push({ wert: person('Firma', f[1].replace(/^Firma\s+/, '')), ort: { x, wort: f[1].trim() }, sicher: true }); continue; }
    const an = [...z.matchAll(ANREDE)];
    if (an.length) {
      for (const [k, m] of an.entries()) {
        let p = person(m[1], m[2]);
        // „Frau Mia und Herrn Jan Muster“: the surname stands with the last one.
        if (!p.vorname && an[k + 1]) p = { ...p, vorname: p.nachname, nachname: person(null, an[k + 1][2]).nachname };
        if (KEIN_MENSCH.test(p.nachname)) continue;
        out.push({ wert: p, ort: { x, wort: m[2].trim() }, sicher: true });
      }
      continue;
    }
    if (strasseIn(z) && !/,/.test(z.slice(0, z.indexOf(strasseIn(z))))) continue;
    // „Mia und Jan Muster“
    const paar = new RegExp(`^\\s*(${N})\\s+(?:und|&|u\\.)\\s+(${N})\\s+(${N})(?=\\s*(?:,|$|\\())`).exec(z);
    if (paar && !paar.slice(1).some((w) => KEIN_MENSCH.test(w))) { for (const v of [1, 2]) out.push({ wert: { vorname: paar[v], nachname: paar[3] }, ort: { x, wort: paar[0].trim() }, sicher: false }); continue; }
    const u = UMGEKEHRT.exec(z);
    if (u && !PLZORT.test(z.slice(0, u.index + u[0].length)) && ![...u[1].split(/\s/), ...u[2].split(/\s/)].some((w) => KEIN_MENSCH.test(w))) {
      out.push({ wert: { vorname: u[2], nachname: u[1] }, ort: { x, wort: z.slice(z.indexOf(u[1]), u.index + u[0].length).trim() }, sicher: /geb|\*/.test(z) }); continue;
    }
    for (const teil of z.split(/\s+(?:und|&)\s+/)) {
      const g = GERADE.exec(teil);
      if (g && !g[1].split(/\s/).some((w) => KEIN_MENSCH.test(w))) out.push({ wert: person(null, g[1]), ort: { x, wort: g[1].trim() }, sicher: false });
    }
  }
  // A name that comes again (address, signature) is the same person.
  const schon = new Set();
  return out.filter((p) => { const k = `${p.wert.vorname ?? ''} ${p.wert.nachname ?? p.wert.firma}`.toLowerCase(); return !schon.has(k) && schon.add(k); });
}

function mieterIn(l, bis) {
  const z = l.zeilen.slice(0, bis);
  // Side by side: „Vermieter      Mieter“ above two columns.
  const spalten = z.findIndex((x) => /^\s*vermieter(?:in)?\s*:?\s{2,}mieter(?:in)?\s*:?\s*$/i.test(x.z));
  if (spalten >= 0) { const n = namenIn(z.slice(spalten + 1, spalten + 5).map((x) => ({ x, z: x.z.trim().split(/\s{2,}/)[1] ?? '' }))); if (n.length) return n.map((p) => ({ ...p, sicher: false })); }
  // „Mieter: …“ – the names follow, up to the next label or address.
  const vorn = z.findIndex((x) => /^\s*(?:§\s*)?(?:\d{1,2}[.)]\s*)?(?:und\s+)?Mieter(?:in|\(in\)|\/in|innen)?(?:\s*\d)?\s*(?::|\s{3,}|\(\w+\)\s*:|$)/i.test(x.z));
  if (vorn >= 0) {
    // Both headings right below each other: whose name is whose cannot be told.
    if (/^\s*vermieter(?:in)?\s*:?\s*$/i.test(z[vorn - 1]?.z ?? '')) return [];
    const stueck = [{ x: z[vorn], z: z[vorn].z.replace(/^.*?mieter(?:in|\(in\)|\/in|innen)?(?:\s*\d)?\s*(?:\(\w+\))?\s*:?/i, '') }];
    for (let k = vorn + 1; k < Math.min(z.length, vorn + 14); k++) {
      if (VERMIETER.test(z[k].z) || OBJEKT.test(z[k].z) || /^\s*(?:§|\d+\.\s+[A-ZÄÖÜ]\w+$)/.test(z[k].z)) break;
      if (/anschrift|wohnhaft|stra(?:ß|ss)e|telefon|e-?mail|iban/i.test(z[k].z) || strasseIn(z[k].z)) { if (namenIn(stueck).length) break; continue; }
      stueck.push({ x: z[k], z: z[k].z.replace(/^\s*Mieter(?:in)?\s*\d\s*:?/i, '') });
    }
    const n = namenIn(stueck);
    if (n.length) return n;
  }
  // „… nachfolgend Mieter genannt“, „als Mieter“, „(Mieter)“ – the names stand before it, after the landlord's part.
  const ende = z.findIndex((x) => { const m = MIETER.exec(x.z); return m && !/^\s*(?:der|die|den|dem|des|vom)\s+$/i.test(x.z.slice(0, m.index)) && !/miet(?:er)?vertrag/i.test(x.z.slice(m.index, m.index + 14)); });
  if (ende < 0) return [];
  const grenze = MIETER.exec(z[ende].z).index;
  let ab = -1, abZeichen = 0;
  for (let k = ende; k >= 0; k--) {
    const zeile = k === ende ? z[k].z.slice(0, grenze) : z[k].z, v = [...zeile.matchAll(new RegExp(VERMIETER.source, 'gi'))].pop();
    if (v) { ab = k; abZeichen = v.index + v[0].length; break; }
  }
  if (ab < 0) return [];
  return namenIn(z.slice(ab, ende + 1).map((x, k) => ({ x, z: x.z.slice(ab + k === ab ? abZeichen : 0, ab + k === ende ? grenze : undefined).replace(/^\s*(?:genannt|bezeichnet)?[\s)"“„–—-]*(?:und\s+)?/i, '') })));
}

// ---------- what ----------
const STOCK = '(?:Erdgeschoss|Dachgeschoss|Hochparterre|Parterre|Souterrain|Untergeschoss|Maisonette|(?:\\d{1,2}\\.|[Ee]rsten?|[Zz]weiten?|[Dd]ritten?|[Vv]ierten?)\\s?(?:Obergeschoss|Etage|Stock(?:werk)?|OG)|EG|DG|HP|UG)';
const SEITE = '(?:links|rechts|mitte|hinten|vorne?|Hinterhaus|Vorderhaus)';
const STOCK_SEITE = new RegExp(`(?<![\\wäöüß])(${STOCK}[,\\s]+(?:Lage:?\\s+)?${SEITE})(?![\\wäöüß])`, 'i');
const NUR_STOCK = new RegExp(`(?<![\\wäöüß])(${STOCK})(?![\\wäöüß])`, 'i');
const NUMMER = /(?<![\wäöüß-])((?:Wohnung|Whg\.?|WE|Wohneinheit|Einheit|Apartment|App\.?)\s*(?:Nr\.?\s*)?\d{1,3}[a-z]?)(?![\wäöüß,]*\s*(?:m²|qm|Zimmer))/;
const PLATZ = /(?<![\wäöüß-])((?:Garage|Stellplatz|Tiefgaragenplatz|TG)\s*(?:Nr\.?\s*)?\d{1,3}[a-z]?)(?![\wäöüß])/;

function bezeichnung(l, von, bis, t) {
  const arten = /^\s*(?:garagen|stellplatz)-?mietvertrag/im.test(t) ? [PLATZ] : [STOCK_SEITE, NUMMER, NUR_STOCK];
  for (const re of arten) for (let i = von; i < Math.min(bis, l.zeilen.length); i++) {
    const x = l.zeilen[i], m = re.exec(x.z);
    if (m && !/keller|speicher|schl(?:ü|ue)ssel/i.test(x.z.slice(Math.max(0, m.index - 12), m.index))) return { wert: m[1].replace(/\s+/g, ' ').replace(/,? Lage:? /i, ' '), ort: l.ort(x, m[1]), sicher: true };
  }
  return null;
}

// ---------- how much ----------
const FREMD = /kaution|sicherheit|kleinrepara|sch(?:ö|oe)nheits|instandhalt|mahn|einzelfall|jahres|j(?:ä|ae)hrlich|schl(?:ü|ue)ssel|haftpflicht|umsatzsteuer|konto|iban|§\s*5[45]\d|staffel/i;
const ANDERES = /repara|kaution|sicherheit|heiz|w(?:ä|ae)rme|grundmiete|kaltmiete|garage|stellplatz|gesamt|insgesamt|warmmiete|betriebskosten|nebenkosten|^\s*§/i;
const BK = /(?<!ohne )(?<!ohne die )(?:betriebs|neben)kosten(?:vorauszahlung|vorschuss|abschlag|pauschale)?|betriebs-?\s*(?:und|\/|u\.)\s*heizkosten/i;

function mietvertrag(l, t, setze) {
  const hinweise = [];
  let teil = l.zeilen.findIndex((x, i) => i > 0 && OBJEKT.test(x.z));
  if (teil < 0) teil = Math.min(20, l.zeilen.length);
  // The heading „§ 1“ belongs to the part, „Mietvertrag für Wohnräume“ at the very top does not start it.
  const wo = anschrift(l, LAGE, teil);
  for (const k of ['strasse', 'plz', 'ort']) setze(k, wo[k]);
  setze('bezeichnung', bezeichnung(l, teil, teil + 14, t));
  const m2 = l.muster(/(\d{1,4}(?:[.,]\d{1,2})?)\s*(?:m²|m2|m\^2|qm|Quadratmetern?)(?![\wäöüß])/i, (m) => zahl(m[1].replace('.', ',')));
  const flaeche = (rest) => { const w = m2(rest); return w && w.wert >= 8 && w.wert <= 2000 ? w : null; };
  setze('wohnflaeche', l.neben(/wohnfl(?:ä|ae)che|mietfl(?:ä|ae)che|nutzfl(?:ä|ae)che|gesamtfl(?:ä|ae)che/i, flaeche, { zeilenWeit: 3 }) ?? l.neben(/gr(?:ö|oe)(?:ß|ss)e|fl(?:ä|ae)che/i, flaeche, { von: teil, bis: teil + 14, nicht: /garten|keller|terrasse|balkon/i })
    ?? (() => { const alle = l.zeilen.slice(teil, teil + 14).map((x) => [x, flaeche(x.z)]).filter(([, w]) => w); return alle.length === 1 ? { wert: alle[0][1].wert, ort: l.ort(alle[0][0], alle[0][1].wort), sicher: false } : null; })());
  const zimmer = l.muster(/(?:^|[^\d,])(\d{1,2}(?:[,.]5)?)\s*-?\s*(?:Zimmern?\b|Zi\.|Wohnr(?:ä|ae)ume|R(?:ä|ae)umen?\b)|(?:zimmerzahl|anzahl\s+der\s+(?:zimmer|r(?:ä|ae)ume)|zimmer)\s*:?\s+(\d{1,2}(?:[,.]5)?)(?!\s*(?:K(?:ü|ue)che|Bad|m²|qm|\.))/i, (m) => zahl((m[1] ?? m[2]).replace('.', ',')));
  for (const x of l.zeilen.slice(teil, teil + 14)) { const w = zimmer(x.z); if (w && w.wert >= 1 && w.wert <= 15) { setze('zimmer', { wert: w.wert, ort: l.ort(x, /\d{1,2}(?:[,.]5)?\s*-?\s*(?:Zi|Wohnr|R)[\wäöü.]*|zimmer\D{0,14}\d+(?:[,.]5)?/i.exec(x.z)?.[0].trim() ?? w.wort), sicher: true }); break; } }

  const mieter = mieterIn(l, Math.max(teil, 1)).map((p) => ({ wert: p.wert, ort: l.ort(p.ort.x, p.ort.wort), sicher: p.sicher }));
  setze('person', mieter[0]); setze('person2', mieter[1]);
  if (mieter.length > 2) hinweise.push(`Im Vertrag stehen ${mieter.length} Mieter. Hier passen zwei, trage die übrigen danach beim Vertrag ein.`);

  // ---- when ----
  const kein = /k(?:ü|ue)ndig|geb(?:oren|\.)|staffel|unterschrift|vertrag\s+vom|r(?:ü|ue)ckgabe/i;
  const beginn = l.neben(/miet(?:verh(?:ä|ae)ltnis|vertrag|zeit|dauer)?\s*(?:beginnt?|beginn)|(?:vertrag|mietverh(?:ä|ae)ltnis)\s+(?:beginnt|l(?:ä|ae)uft\s+(?:ab|vom|seit))|beginn(?:t)?\s+(?:des|der|am|mit)|mietbeginn|^\s*beginn\s*:?|beginnt/i, l.datum, { nicht: kein, zeilenWeit: 2 })
    ?? l.neben(/mietzeit|mietdauer|vermietet\s+ab|ab\s+dem/i, l.datum, { nicht: kein, zeilenWeit: 2 });
  setze('beginn', beginn);
  const ende = l.neben(/befristet|(?<!be)endet\s+(?:am|mit\s+(?:ablauf\s+)?(?:des|dem))|mietende|^\s*ende\s*:?|(?:feste\s+)?laufzeit|zeitmietvertrag|auf\s+bestimmte\s+zeit/i, (r) => { const d = datumIn(r); return d.find((x) => !beginn || x.wert > beginn.wert) ?? null; }, { nicht: /unbefristet|nicht\s+(?:befristet|geschlossen)|k(?:ü|ue)ndig|unbestimmte/i, zeilenWeit: 1, halt: ANDERES });
  if (ende && beginn && ende.wert > beginn.wert) setze('ende', ende);

  // ---- money: what it is called decides, and only sums that make sense together stay ----
  const { geld } = l, ab = l.zeilen.slice(teil).some((x) => /miete|kaution/i.test(x.z)) ? teil : 0;
  const kalt = l.neben(/netto-?\s*(?:kalt)?-?miete|grundmiete|kaltmiete|miete\s*\(?(?:netto|kalt)(?:\s*kalt)?|miete\s*\(ohne[^)]*\)/i, geld, { nicht: FREMD, halt: ANDERES, von: ab, zeilenWeit: 2 })
    ?? l.neben(/(?:monatliche\s+)?miete\s+(?:betr(?:ä|ae)gt|von|in\s+h(?:ö|oe)he)|mietzins|monatsmiete|als\s+miete|monatlich\w*\s+miete|^\s*(?:[a-z\d][.)]\s*)?miete\b/i, geld, { nicht: new RegExp(`${FREMD.source}|gesamt|warm|garage|stellplatz|monatsmieten`, 'i'), halt: ANDERES, von: ab, zeilenWeit: 2 })
    ?? l.neben(/(?<![\wäöüß])kalt(?![\wäöüß])/i, () => null, { nicht: FREMD, von: ab, zeilenWeit: 0, davor: true });
  const sonst = l.neben(/(?:garagen?|stellplatz|k(?:ü|ue)chen|m(?:ö|oe)blierungs)[\w/ -]{0,20}?(?:miete|zuschlag)|zuschlag\s+(?:f(?:ü|ue)r\s+)?[\wäöüß]+|(?:garage|stellplatz)\b/i, geld, { nicht: FREMD, zeilenWeit: 0, von: ab });
  const heiz = l.neben(/heizkosten(?:vorauszahlung|vorschuss|abschlag|pauschale)?|heiz-\s*(?:und|\/|u\.)\s*warmwasser(?:kosten)?|heizung(?:\s*(?:und|\/|\+|,|u\.)\s*warmwasser)?|w(?:ä|ae)rme(?:kosten|versorgung)/i, geld, { nicht: new RegExp(`${FREMD.source}|betriebs(?:kosten|-)|nebenkosten`, 'i'), halt: ANDERES, von: ab, davor: true });
  const VZ = /voraus|vorschuss|vorsch(?:ü|ue)sse|abschlag|pauschal|monatlich|€|EUR|\d,\d{2}/i;
  const bk = l.neben(BK, (z, n) => (VZ.test(z) ? (n ? betraege(z)[0] ?? null : geld(z, false)) : null), { nicht: FREMD, halt: /repara|kaution|sicherheit|heiz|w(?:ä|ae)rme|grundmiete|kaltmiete|garage|stellplatz|gesamt|warmmiete|j(?:ä|ae)hrlich|^\s*§/i, von: ab, zeilenWeit: 2, davor: true });
  const kaution = l.neben(/kaution|mietsicherheit|sicherheitsleistung|sicherheit\s+(?:in|von)/i, geld, { zeilenWeit: 2, halt: /repara|miete\s+betr/i, von: ab });
  const gesamt = l.neben(/gesamtmiete|warmmiete|bruttomiete|insgesamt|gesamtbetrag|(?:monatlich\w*\s+)?gesamt/i, geld, { von: ab, nicht: /kaution|sicherheit|fl(?:ä|ae)che/i, zeilenWeit: 1 });
  const K = kalt?.wert ?? 0, posten = [kalt, bk, heiz, sonst].filter(Boolean);
  // One and the same sum under two labels: only the first one can be right.
  const gleich = (a, b) => a && b && a.ort.zeile === b.ort.zeile && a.ort.wort === b.ort.wort;
  const bk1 = gleich(bk, kalt) ? null : bk, heiz1 = gleich(heiz, kalt) || gleich(heiz, bk) ? null : heiz;
  const summe = posten.reduce((n, p) => n + p.wert, 0);
  const probe = !!gesamt && posten.length > 1 && gesamt.wert === summe;
  const passt = (p, unten, oben) => p && { ...p, sicher: probe || (p.sicher && p.wert >= unten && p.wert <= oben && !(gesamt && !probe && posten.length > 1)) };
  if (kalt && K >= 2000) setze('kaltmiete_ct', passt(kalt, 5000, 5_000_000));
  setze('hk_vz_ct', passt(heiz1, 500, K ? K * 1.2 : 200_000));
  setze('bk_vz_ct', passt(bk1, 500, K ? K * 1.2 : 200_000));
  setze('sonstiges_ct', passt(sonst, 500, K || 100_000));
  if (kaution && !gleich(kaution, kalt)) setze('kaution_ct', { ...kaution, sicher: K ? kaution.wert >= K * 0.9 && kaution.wert <= K * 3.05 : kaution.sicher });
  if (gesamt && !probe && posten.length > 1) hinweise.push('Die gelesenen Beträge ergeben zusammen nicht die Gesamtmiete im Vertrag. Sieh sie dir im Original an.');
  setze('personen_anzahl', l.neben(/(?=\d{1,2}\s+person)/i, l.muster(/(\d{1,2})\s+Person/i, (m) => Number(m[1])), { zeilenWeit: 0, nicht: /h(?:ö|oe)chstens|maximal|je\s+/i })
    ?? l.neben(/personen(?:zahl|anzahl)|(?:anzahl|zahl)\s+der\s+(?:personen|bewohner)/i, l.muster(/^\D{0,20}(\d{1,2})\b/, (m) => Number(m[1])), { zeilenWeit: 0 }));

  if (/\d\s*(?:,-\s*)?DM\b|Deutsche\s+Mark/.test(t)) hinweise.push('Der Vertrag nennt Beträge in DM. Trage die heutige Miete in Euro ein.');
  if (/indexmiete|verbraucherpreisindex/i.test(t)) hinweise.push('Der Vertrag spricht von einer Indexmiete. Richte sie danach unter „Mietanpassungen“ ein.');
  else if (/staffelmiete/i.test(t)) hinweise.push('Der Vertrag spricht von einer Staffelmiete. Trage die Staffeln danach unter „Mietanpassungen“ ein.');
  return hinweise;
}

module.exports = { mietvertrag };
