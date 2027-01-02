// Test run (QA and subject review, from 2 December 2026): invariants with expected values worked out by hand – never
// with the formula of the code under test. Every block names its backlog item (B-xx) and, for a finding, its id (F-xxx).
// Run: ELECTRON_RUN_AS_NODE=1 npx electron scripts/testlauf.cjs
require('./uhr.cjs');
const { open, api, kontextSetzen } = require('../electron/db.cjs');

let ok = 0, falsch = 0;
function gleich(name, ist, soll) {
  const a = JSON.stringify(ist), b = JSON.stringify(soll);
  if (a === b) { ok++; return true; }
  falsch++;
  console.log(`FEHLER ${name}\n   ist:  ${a}\n   soll: ${b}`);
  return false;
}
// The message a call is refused with ('kein Fehler' when it goes through).
const fehlerVon = (f) => { try { f(); return 'kein Fehler'; } catch (e) { return e.message; } };

// Random sequences of charges, payments, part payments, refunds and cancellations: the sum always matches the balance.
// Eight fixed seeds (reproducible); TESTLAUF_SAAT tries another one. They do not depend on each other, so they run beside
// the other checks, two each in four processes (started here, collected at the end); returns the number of violations.
const SAATEN = process.env.TESTLAUF_SAAT ? [Number(process.env.TESTLAUF_SAAT)] : [3, 4, 5, 7, 9, 13, 19, 22];
function zufallsfolge(saat) {
  let fehler = 0;
  let zufall = saat;
  const rnd = (n) => { zufall = (zufall * 1103515245 + 12345) % 2147483648; return zufall % n; };
  const t2r = open(':memory:');
  const t2 = api(t2r);
  const h = mietshaus(t2, { bezeichnung: 'Zufallshaus' });
  const e2 = t2.save('einheiten', { objekt_id: h.ob, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 50 });
  const v2 = t2.save('mietverhaeltnisse', { einheit_id: e2, person_id: t2.save('personen', { anrede: 'Herr', vorname: 'Z', nachname: 'Zufall' }), beginn: '2025-01-01', kaltmiete_ct: 40000 });
  t2.sollstellung(h.ob, '2025-01', '2026-06');
  const k2 = t2.kontoVon('miete', v2).id;
  const ertrag = t2.konten(h.ob).find((x) => x.klasse === 'einnahme').id;
  for (let i = 0; i < 120; i++) {
    const d = `2025-${String(1 + rnd(12)).padStart(2, '0')}-${String(1 + rnd(28)).padStart(2, '0')}`;
    const a = rnd(5);
    if (a === 0) t2.buchen({ objekt_id: h.ob, datum: d, text: 'Zahlung', positionen: [{ soll_id: h.bank, haben_id: k2, betrag_ct: 1000 + rnd(60000) }] });
    else if (a === 1) t2.buchen({ objekt_id: h.ob, datum: d, text: 'Rückzahlung', positionen: [{ soll_id: k2, haben_id: h.bank, betrag_ct: 100 + rnd(5000) }] });
    else if (a === 2) t2.buchen({ objekt_id: h.ob, datum: d, text: 'Gebühr', positionen: [{ soll_id: k2, haben_id: ertrag, betrag_ct: 500 + rnd(2000) }] });
    else if (a === 3) {
      const kand = t2r.prepare(`SELECT id FROM buchungen b WHERE (soll_id = ?1 OR haben_id = ?1) AND storno_von IS NULL AND NOT EXISTS (SELECT 1 FROM buchungen s WHERE s.storno_von = b.id) ORDER BY id`).all(k2);
      const x = kand.length ? kand[rnd(kand.length)] : null;
      if (x) t2.buchungStornieren(x.id, '2025-12-31');
    } else {
      const z = t2r.prepare(`SELECT id FROM buchungen WHERE haben_id = ? AND soll_id = ? LIMIT 1`).get(k2, h.bank);
      const kc = t2r.prepare(`SELECT id, betrag_ct FROM buchungen WHERE soll_id = ? ORDER BY id`).all(k2);
      const c = kc.length ? kc[rnd(kc.length)] : null;
      if (z && c) try { t2.zahlungZuordnen(z.id, [{ posten_id: c.id, betrag_ct: Math.min(c.betrag_ct, 1000) }]); } catch { /* more than paid */ }
    }
    for (const st of ['2025-06-30', '2025-12-31', '2026-06-30']) {
      const o = t2.offenePostenKonto(k2, st);
      const s2 = t2r.prepare(`SELECT coalesce(sum(CASE WHEN soll_id = ?1 THEN betrag_ct ELSE -betrag_ct END), 0) AS s FROM buchungen WHERE (soll_id = ?1 OR haben_id = ?1) AND datum <= ?2`).get(k2, st).s;
      if (o.summe_ct !== s2 || o.offen.some((x) => x.offen_ct <= 0 || x.offen_ct > x.soll_ct) || o.guthaben_ct < 0) fehler++;
    }
  }
  return fehler;
}
if (process.env.TESTLAUF_FOLGEN) {
  for (const saat of process.env.TESTLAUF_FOLGEN.split(',')) console.log(`Folge ${saat}: ${zufallsfolge(Number(saat))}`);
  process.exit(0);
}
const zufallsfolgen = Promise.all([0, 1, 2, 3].map((i) => SAATEN.filter((_, j) => j % 4 === i)).filter((x) => x.length).map((teil) => new Promise((fertig) => {
  require('node:child_process').execFile(process.execPath, [__filename], { env: { ...process.env, TESTLAUF_FOLGEN: teil.join(',') } }, (e, aus, fehlerAus) => fertig(e ? `${e.message}${fehlerAus}` : aus));
}))).then((teile) => teile.join('').trim().split('\n').sort());

// A module of the screens (TypeScript) for checks without a browser: Node strips the types (stripTypeScriptTypes), its
// imports are left out – what the checked functions need of them comes in as `umgebung`.
function oberflaechenModul(datei, namen, umgebung = {}) {
  const fs = require('fs'), path = require('path'), modul = require('module');
  const alt = process.emitWarning;
  process.emitWarning = () => {}; // „experimental feature“
  try {
    const js = modul.stripTypeScriptTypes(fs.readFileSync(path.join(__dirname, '..', datei), 'utf8'))
      .replace(/^import\s[^;]*?from\s+'[^']+';?[ \t]*$/gm, '')
      .replace(/^export\s+(?=(const|let|function|async function|class)\b)/gm, '');
    return new Function(...Object.keys(umgebung), `${js}\nreturn { ${namen.join(', ')} };`)(...Object.values(umgebung));
  } finally { process.emitWarning = alt; }
}

// A small rented house with one tenancy, its accounts and a bank account.
function mietshaus(t, { bezeichnung = 'Testhaus', art = 'miete', bundesland = 'BE' } = {}) {
  t.setzeEinstellungen({ bundesland });
  const ob = t.neuesObjekt({ bezeichnung, art, strasse: 'Teststraße 1', plz: '10115', ort: 'Berlin' });
  const konten = t.konten(ob);
  const bank = konten.find((k) => k.klasse === 'geld').id;
  const kat = (k) => konten.find((x) => x.kategorie === k)?.id;
  return { ob, bank, kat };
}

// ---------- B-01: the lock (GoBD) cannot be taken back or bypassed ----------
{
  const r = open(':memory:');
  const t = api(r);
  const { ob, bank, kat } = mietshaus(t);
  const alt = t.buchen({ objekt_id: ob, datum: '2025-03-01', text: 'Reparatur 2025', positionen: [{ soll_id: kat('instandhaltung'), haben_id: bank, betrag_ct: 10000 }] });
  const neu = t.buchen({ objekt_id: ob, datum: '2026-03-01', text: 'Reparatur 2026', positionen: [{ soll_id: kat('instandhaltung'), haben_id: bank, betrag_ct: 20000 }] });
  t.setzeEinstellungen({ festgeschrieben_bis: '2025-12-31' });
  gleich('B-01 gesperrte Buchung nicht änderbar', /festgeschrieben/.test(fehlerVon(() => r.prepare('UPDATE buchungen SET betrag_ct = 1 WHERE id = ?').run(alt))), true);
  gleich('B-01 gesperrte Buchung nicht löschbar', /festgeschrieben/.test(fehlerVon(() => r.prepare('DELETE FROM buchungen WHERE id = ?').run(alt))), true);
  gleich('B-01 keine neue Buchung im gesperrten Zeitraum', /festgeschrieben/.test(fehlerVon(() => t.buchen({ objekt_id: ob, datum: '2025-06-01', text: 'nachträglich', positionen: [{ soll_id: kat('instandhaltung'), haben_id: bank, betrag_ct: 100 }] }))), true);
  // F-002: an open posting may not be moved into the closed period either (that is a new posting there).
  gleich('B-01/F-002 offene Buchung nicht in den gesperrten Zeitraum verschiebbar', /festgeschrieben/.test(fehlerVon(() => r.prepare(`UPDATE buchungen SET datum = '2025-06-01' WHERE id = ?`).run(neu))), true);
  gleich('B-01/F-002 Sperre prüft auch das neue Datum (nicht nur über den Änderungsstempel)', /NEW\.datum <=/.test(r.prepare(`SELECT sql FROM sqlite_master WHERE name = 'buchungen_festschreibung_update'`).get().sql), true);
  // F-003: the lock date cannot be moved back or removed (the screen says so; the API must too).
  gleich('B-01/F-003 Festschreibung nicht zurücknehmbar', /zurückgenommen/.test(fehlerVon(() => t.setzeEinstellungen({ festgeschrieben_bis: '2024-12-31' }))), true);
  gleich('B-01/F-003 Festschreibung nicht löschbar', /zurückgenommen/.test(fehlerVon(() => t.setzeEinstellungen({ festgeschrieben_bis: null }))), true);
  gleich('B-01 Festschreibung nach vorn geht', fehlerVon(() => t.setzeEinstellungen({ festgeschrieben_bis: '2026-01-31' })), 'kein Fehler');
  // Deleting the house would take the closed postings with it.
  gleich('B-01 Haus mit gesperrten Buchungen nicht löschbar', fehlerVon(() => t.remove('objekte', ob)) !== 'kein Fehler' && !!r.prepare('SELECT 1 FROM buchungen WHERE id = ?').get(alt), true);
}

// ---------- B-02: open items – open minus credit is the account balance; a cancelled charge is not open ----------
{
  const r = open(':memory:');
  const t = api(r);
  const { ob, bank } = mietshaus(t);
  const e = t.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 50 });
  const p = t.save('personen', { anrede: 'Frau', vorname: 'O', nachname: 'Offen' });
  const v = t.save('mietverhaeltnisse', { einheit_id: e, person_id: p, beginn: '2026-01-01', kaltmiete_ct: 50000 });
  t.sollstellung(ob, '2026-01', '2026-03');
  const k = t.kontoVon('miete', v).id;
  const saldo = (d) => r.prepare(`SELECT coalesce(sum(CASE WHEN soll_id = ?1 THEN betrag_ct ELSE -betrag_ct END), 0) AS s FROM buchungen WHERE (soll_id = ?1 OR haben_id = ?1) AND datum <= ?2`).get(k, d).s;
  const feb = r.prepare(`SELECT id FROM buchungen WHERE soll_id = ? AND monat = '2026-02'`).get(k).id;
  // February was charged by mistake and is cancelled; nothing is paid. Debt: January and March (2 × 500 €).
  t.buchungStornieren(feb, '2026-02-10');
  const op = t.offenePostenKonto(k, '2026-03-31');
  gleich('B-02 Summe offen − Guthaben = Kontosaldo', op.summe_ct, saldo('2026-03-31'));
  gleich('B-02/F-004 stornierte Forderung ist nicht offen, die echten Monate bleiben offen', op.offen.map((o) => o.monat), ['2026-01', '2026-03']);

  // F-015: 34.20 € paid out without any credit are owed – an open item, so the account and the list agree.
  const t3r = open(':memory:'); const t3 = api(t3r); const h3 = mietshaus(t3, { bezeichnung: 'Auszahlhaus' });
  const v3 = t3.save('mietverhaeltnisse', { einheit_id: t3.save('einheiten', { objekt_id: h3.ob, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 50 }),
    person_id: t3.save('personen', { anrede: 'Frau', vorname: 'A', nachname: 'Aus' }), beginn: '2025-01-01', kaltmiete_ct: 40000 });
  const k3 = t3.kontoVon('miete', v3).id;
  t3.buchen({ objekt_id: h3.ob, datum: '2025-03-05', text: 'Auszahlung', positionen: [{ soll_id: k3, haben_id: h3.bank, betrag_ct: 3420 }] });
  const o3 = t3.offenePostenKonto(k3, '2025-03-31');
  gleich('B-02/F-015 Auszahlung ohne Guthaben ist offen', [o3.summe_ct, o3.offen.map((x) => [x.text, x.offen_ct])], [3420, [['Auszahlung ohne Guthaben', 3420]]]);
}

// ---------- B-03: operating costs – the shares of every cost type add up to its total, to the cent ----------
{
  const r = open(':memory:');
  const t = api(r);
  const { ob, bank, kat } = mietshaus(t);
  const e1 = t.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 60 });
  const e2 = t.save('einheiten', { objekt_id: ob, nr: 2, bezeichnung: 'W2', art: 'Wohnung', wohnflaeche: 45.5 });
  const e3 = t.save('einheiten', { objekt_id: ob, nr: 3, bezeichnung: 'G1', art: 'Garage', wohnflaeche: 0 });
  const pers = (n) => t.save('personen', { anrede: 'Frau', vorname: 'B', nachname: n });
  t.save('mietverhaeltnisse', { einheit_id: e1, person_id: pers('Ganzjahr'), beginn: '2024-01-01', kaltmiete_ct: 60000, bk_vz_ct: 15000, personen_anzahl: 2 });
  t.save('mietverhaeltnisse', { einheit_id: e2, person_id: pers('Auszug'), beginn: '2024-01-01', ende: '2025-06-15', kaltmiete_ct: 45000, bk_vz_ct: 11000, personen_anzahl: 1, bk_abrechnung: 'wohntage' });
  t.save('mietverhaeltnisse', { einheit_id: e3, person_id: pers('Garage'), beginn: '2025-03-01', kaltmiete_ct: 5000 });
  const key = (typ) => t.schluessel(ob).find((k) => k.typ === typ).id;
  const kosten = [['bk01', 123457, 'flaeche'], ['bk08', 99999, 'einheiten'], ['bk02', 77777, 'personen']];
  for (const [kt, ct, typ] of kosten) {
    t.save('konten', { id: kat(kt), schluessel_id: key(typ), umlagefaehig: 1 });
    t.buchen({ objekt_id: ob, datum: '2025-05-05', text: kt, positionen: [{ soll_id: kat(kt), haben_id: bank, betrag_ct: ct }] });
  }
  const a = t.nkAbrechnung(ob, '2025-01-01', '2025-12-31', { heizung: 'ohne', leerstand_personen: 1 });
  const summen = a.posten.map((p, i) => [p.gesamt_ct, a.ergebnisse.reduce((s, e) => s + e.anteile[i].ct, 0)]);
  gleich('B-03 je Kostenart: Summe der Anteile = Gesamtkosten', summen.every(([g, s]) => g === s), true);
  gleich('B-03 Gesamtkosten = Summe der Buchungen', a.summe_ct, 123457 + 99999 + 77777);
  // Hand calculation for land tax by area (105.5 m² in all): W1 60/105.5 of 1,234.57 € = 702.13 €; W2 is split by days
  // into the tenant (1.1.–15.6. = 166 days) and the vacancy (199 days): 45.5/105.5 × 1,234.57 € = 532.44 € in all.
  const grund = a.posten.findIndex((p) => p.gesamt_ct === 123457);
  const w1 = a.ergebnisse.filter((e) => e.segment.einheit.id === e1).reduce((s, e) => s + e.anteile[grund].ct, 0);
  const w2 = a.ergebnisse.filter((e) => e.segment.einheit.id === e2).reduce((s, e) => s + e.anteile[grund].ct, 0);
  gleich('B-03 Grundsteuer nach Fläche (von Hand gerechnet)', [w1, w2], [70213, 53244]);
  const leer = a.ergebnisse.find((e) => e.segment.einheit.id === e2 && !e.segment.vertrag);
  gleich('B-03 Leerstand trägt der Vermieter (eigener Abschnitt ab 16.06.)', [leer?.segment.von, leer?.segment.tage], ['2025-06-16', 199]);
  // Per-person water: person-days W1 2 × 365, W2 1 × 166 + vacancy 1 × 199 (one person counted), garage none.
  const wasser = a.posten.findIndex((p) => p.gesamt_ct === 77777);
  const g1 = a.ergebnisse.filter((e) => e.segment.einheit.id === e3).reduce((s, e) => s + e.anteile[wasser].ct, 0);
  gleich('B-03/F-005 Garage trägt kein Wasser nach Personen', g1, 0);
  // 1,095 person-days: W1 730 → 518.51 €, W2 tenant 166 → 117.90 €, vacancy 199 → 141.34 €; the two missing cents go to
  // the largest remainders (.68 and .66): 518.51 / 117.91 / 141.35 €.
  const anteilW = (pred) => a.ergebnisse.filter(pred).reduce((s, e) => s + e.anteile[wasser].ct, 0);
  gleich('B-03 Wasser nach Personentagen (von Hand gerechnet)', [anteilW((e) => e.segment.einheit.id === e1), anteilW((e) => e.segment.einheit.id === e2 && e.segment.vertrag), anteilW((e) => e.segment.einheit.id === e2 && !e.segment.vertrag)],
    [51851, 11791, 14135]);
  gleich('B-03/F-005 Schlüsselanzeige: Garage ohne Personen', t.schluessel(ob).find((k) => k.typ === 'personen').werte[e3], 0);
}

// ---------- B-04 / B-06: due date „by the 3rd working day“ and notice periods (dates checked by hand on a calendar) ----------
{
  const kal = require('../electron/kalender.cjs');
  // § 556b BGB, Saturday no working day (BGH VIII ZR 129/09): August 2026 starts on a Saturday → Mon 3, Tue 4, Wed 5.
  gleich('B-04 Miete August 2026 fällig am 5.8. (Samstag zählt nicht)', kal.mieteFaellig('2026-08', 'BE'), '2026-08-05');
  // January 2027 in Bavaria: 1.1. holiday (Fri), 6.1. Epiphany (Wed) → Mon 4, Tue 5, Thu 7.
  gleich('B-04 Miete Januar 2027 in Bayern: Neujahr und Hl. Drei Könige', kal.mieteFaellig('2027-01', 'BY'), '2027-01-07');
  // Same month in Berlin (no Epiphany): Mon 4, Tue 5, Wed 6.
  gleich('B-04 Miete Januar 2027 in Berlin', kal.mieteFaellig('2027-01', 'BE'), '2027-01-06');
  // § 573c: Saturday counts in the grace period unless the 3rd working day is a Saturday (BGH VIII ZR 206/04).
  // April 2027 starts on a Thursday (Easter is 28 March): Thu 1, Fri 2, Sat 3 → the next working day, Mon 5.
  const k1 = kal.ordentlicheKuendigung({ zugang: '2027-04-05', durch: 'mieter', land: 'BE' });
  gleich('B-06 Karenz endet Montag, wenn der 3. Werktag ein Samstag ist; Ende 30.6.', [k1.karenz_bis, k1.rechtzeitig, k1.zum], ['2027-04-05', true, '2027-06-30']);
  // August 2026: Sat 1 counts, Mon 3, Tue 4 → arriving on Wed 5 is too late: end of November instead of October.
  const k2 = kal.ordentlicheKuendigung({ zugang: '2026-08-05', durch: 'mieter', land: 'BE' });
  gleich('B-06 Zugang nach dem 3. Werktag: ein Monat später', [k2.karenz_bis, k2.rechtzeitig, k2.zum], ['2026-08-04', false, '2026-11-30']);
  // Landlord after 5 and 8 years since hand-over (counted to the receipt): 6 and 9 months.
  const v5 = kal.ordentlicheKuendigung({ zugang: '2026-03-02', durch: 'vermieter', ueberlassung: '2021-03-02', land: 'BE' });
  const v4 = kal.ordentlicheKuendigung({ zugang: '2026-03-02', durch: 'vermieter', ueberlassung: '2021-03-03', land: 'BE' });
  const v8 = kal.ordentlicheKuendigung({ zugang: '2026-03-02', durch: 'vermieter', ueberlassung: '2018-03-01', land: 'BE' });
  gleich('B-06 Vermieter: 5 Jahre am Zugangstag → 6 Monate, einen Tag weniger → 3, 8 Jahre → 9', [v5.zum, v4.zum, v8.zum], ['2026-08-31', '2026-05-31', '2026-11-30']);
  // § 580a Abs. 2 business premises: by the 3rd working day of a quarter to the end of the next quarter.
  const g = kal.kuendigung580a({ zugang: '2026-07-03', gewerbe: true, land: 'BE' });
  gleich('B-06 Gewerbe: Zugang 3.7. (3. Werktag inkl. Samstag ist der 3.7.) → 31.12.', [g.karenz_bis, g.zum], ['2026-07-03', '2026-12-31']);
  // Holidays: Saxony's Day of Repentance 2026 is Wed 18 November; Reformation Day only in some states.
  gleich('B-04 Feiertage: Buß- und Bettag Sachsen, Reformationstag nicht in Bayern', [kal.istFeiertag('2026-11-18', 'SN'), kal.istFeiertag('2026-10-31', 'BY'), kal.istFeiertag('2026-10-31', 'NI')], [true, false, true]);
}

// ---------- B-04: the due date of a new tenancy is the statutory one when nothing else is agreed ----------
{
  const r = open(':memory:');
  const t = api(r);
  const { ob } = mietshaus(t);
  const e = t.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 50 });
  const v = t.save('mietverhaeltnisse', { einheit_id: e, person_id: t.save('personen', { anrede: 'Frau', vorname: 'F', nachname: 'Frist' }), beginn: '2026-01-01', kaltmiete_ct: 50000 });
  t.sollstellung(ob, '2026-08', '2026-08');
  const d = r.prepare(`SELECT datum FROM buchungen WHERE monat = '2026-08' LIMIT 1`).get().datum;
  // F-006: without a due day the contract gets the statutory 3rd working day (§ 556b Abs. 1 BGB), not calendar day 3.
  gleich('B-04/F-006 ohne Angabe: Fälligkeit nach § 556b (5.8.2026), nicht der Kalendertag 3', d, '2026-08-05');
  // F-007: an agreed calendar day falling on a weekend or holiday moves to the next working day (§ 193 BGB).
  const v2 = t.save('mietverhaeltnisse', { einheit_id: t.save('einheiten', { objekt_id: ob, nr: 2, bezeichnung: 'W2', art: 'Wohnung', wohnflaeche: 50 }),
    person_id: t.save('personen', { anrede: 'Herr', vorname: 'E', nachname: 'Erster' }), beginn: '2026-01-01', kaltmiete_ct: 50000, faelligkeitstag: 1 });
  t.sollstellung(ob, '2026-11', '2026-11');
  const d2 = r.prepare(`SELECT b.datum FROM buchungen b JOIN konten k ON k.id = b.soll_id WHERE k.vertrag_id = ? AND b.monat = '2026-11' LIMIT 1`).get(v2).datum;
  gleich('B-04/F-007 vereinbart „am 1.“, 1.11.2026 ist ein Sonntag → Montag 2.11. (§ 193 BGB)', d2, '2026-11-02');
}

// ---------- B-05: WEG annual statement and budget plan – every share adds up, to the cent ----------
{
  const r = open(':memory:');
  const t = api(r);
  t.setzeEinstellungen({ bundesland: 'BE' });
  const ob = t.neuesObjekt({ bezeichnung: 'WEG Summe', art: 'weg', strasse: 'Summenweg 1', plz: '10115', ort: 'Berlin' });
  const kt = t.konten(ob);
  const bank = kt.find((k) => k.klasse === 'geld' && k.kategorie !== 'ruecklage').id;
  const e = [[500, 70], [300, 50], [200, 30]].map(([mea, f], i) => t.save('einheiten', { objekt_id: ob, nr: i + 1, bezeichnung: `W${i + 1}`, art: 'Wohnung', wohnflaeche: f, mea }));
  const p = (n) => t.save('personen', { anrede: 'Herr', vorname: 'E', nachname: n });
  t.save('eigentum', { einheit_id: e[0], person_id: p('Eins'), beginn: '2020-01-01', hausgeld_ct: 30000, ruecklage_ct: 5000 });
  t.save('eigentum', { einheit_id: e[1], person_id: p('Verkäufer'), beginn: '2020-01-01', ende: '2025-06-30', hausgeld_ct: 20000, ruecklage_ct: 3000 });
  t.save('eigentum', { einheit_id: e[1], person_id: p('Käufer'), beginn: '2025-07-01', hausgeld_ct: 20000, ruecklage_ct: 3000 });
  t.save('eigentum', { einheit_id: e[2], person_id: p('Drei'), beginn: '2020-01-01', hausgeld_ct: 15000, ruecklage_ct: 2000 });
  const kosten = (kat) => kt.find((k) => k.klasse === 'kosten' && k.kategorie === kat && !k.aus_ruecklage).id;
  const einheitenKey = t.schluessel(ob).find((k) => k.typ === 'einheiten').id;
  t.save('konten', { id: kosten('bk10'), weg_schluessel_id: einheitenKey });
  t.buchen({ objekt_id: ob, datum: '2025-03-01', text: 'Versicherung', positionen: [{ soll_id: kosten('bk13'), haben_id: bank, betrag_ct: 100001 }] });
  t.buchen({ objekt_id: ob, datum: '2025-04-01', text: 'Hausmeister', positionen: [{ soll_id: kosten('bk10'), haben_id: bank, betrag_ct: 77777 }] });
  const a = t.wegAbrechnung(ob, '2025-01-01', '2025-12-31');
  const ok1 = a.posten.every((po, i) => po.gesamt_ct === a.ergebnisse.reduce((s, x) => s + x.anteile[i].ct, 0));
  gleich('B-05 WEG: je Kostenart Summe der Anteile = Gesamt', ok1, true);
  gleich('B-05 WEG: Summe der Einzelabrechnungen = Gesamtkosten', a.ergebnisse.reduce((s, x) => s + x.kosten_ct, 0), 100001 + 77777);
  // Insurance by MEA: 1,000.01 € × 500/1000 = 500.005 → 500.00 €, + the one missing cent (largest remainder .5) = 500.01 €.
  const vers = a.posten.findIndex((x) => x.gesamt_ct === 100001);
  const einheit = (id) => a.ergebnisse.filter((x) => x.segment.einheit.id === id).reduce((s, x) => s + x.anteile[vers].ct, 0);
  gleich('B-05 Versicherung nach MEA (von Hand: 500,01 / 300,00 / 200,00 €)', [einheit(e[0]), einheit(e[1]), einheit(e[2])], [50001, 30000, 20000]);
  // Caretaker by units: 777.77 € / 3 = 259.2566… → 259.25 € each, the 2 missing cents to the largest remainders.
  const hm = a.posten.findIndex((x) => x.gesamt_ct === 77777);
  const hmE = [e[0], e[1], e[2]].map((id) => a.ergebnisse.filter((x) => x.segment.einheit.id === id).reduce((s, x) => s + x.anteile[hm].ct, 0));
  gleich('B-05 Hausmeister nach Einheiten: Summe 777,77 €, jede Einheit 259,25 oder 259,26 €', [hmE.reduce((s, x) => s + x, 0), hmE.every((x) => x === 25925 || x === 25926)], [77777, true]);

  // Budget plan: the shares of the plan add up; the monthly amounts × 12 never fall short of the plan.
  const plan = t.wirtschaftsplanBerechnen(ob, 2026, [{ konto_id: kosten('bk13'), betrag_ct: 100001 }, { konto_id: kosten('bk10'), betrag_ct: 77777, schluessel_id: einheitenKey }], 60000, null, { rundung: 100 });
  const planSumme = plan.posten.reduce((s, x) => s + x.gesamt_ct, 0);
  gleich('B-05 Wirtschaftsplan: Summe der Kostenanteile = Plan', plan.zeilen.reduce((s, z) => s + z.kosten_ct, 0), planSumme);
  gleich('B-05 Wirtschaftsplan: Summe der Rücklagenanteile = Zuführung', plan.zeilen.reduce((s, z) => s + z.ruecklage_ct, 0), 60000);
  gleich('B-05 Wirtschaftsplan: 12 Monatsbeträge decken Kosten und Rücklage', plan.zeilen.every((z) => z.monat_hausgeld_ct * 12 >= z.kosten_ct + z.ruecklage_ct), true);
  // W1: costs 500.01 + 259.26 (or .25) €, reserve 300 €; monthly (759.27/12 = 63.27 → 64 €) + (300/12 = 25 €) = 89 €.
  const z1 = plan.zeilen.find((z) => z.einheit.id === e[0]);
  gleich('B-05 Wirtschaftsplan W1: Monatsbetrag auf volle Euro aufgerundet (von Hand 89 €)', [z1.ruecklage_ct, z1.monat_hausgeld_ct, z1.monat_ruecklage_ct], [30000, 8900, 2500]);
}

// ---------- B-07: rent increase to the local comparative rent (§§ 558, 558b BGB) ----------
{
  const r = open(':memory:');
  const t = api(r);
  const { ob } = mietshaus(t);
  const e = t.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 60 });
  const v = t.save('mietverhaeltnisse', { einheit_id: e, person_id: t.save('personen', { anrede: 'Frau', vorname: 'M', nachname: 'Miete' }), beginn: '2023-01-01', kaltmiete_ct: 60000 });
  t.save('anpassungen', { vertrag_typ: 'miete', vertrag_id: v, gueltig_ab: '2024-04-01', grund: 'erhoehung', kaltmiete_ct: 66000 });
  t.save('anpassungen', { vertrag_typ: 'miete', vertrag_id: v, gueltig_ab: '2025-02-01', grund: 'modernisierung', kaltmiete_ct: 71000 });
  // Increase from 1.1.2026, letter received 15.10.2025. Base 3 years back = 600 € → cap 720 € + modernisation 50 € = 770 €.
  const m = t.mieterhoehungPruefen(v, 77000, '2026-01-01', 20, '2025-10-15');
  gleich('B-07 Kappungsgrenze 20 % + Modernisierungszuschlag (770 €)', [m.basis_ct, m.zuschlaege_ct, m.grenze_ct, m.kappung_ok], [60000, 5000, 77000, true]);
  gleich('B-07 ein Cent über der Grenze', t.mieterhoehungPruefen(v, 77001, '2026-01-01', 20, '2025-10-15').kappung_ok, false);
  gleich('B-07 Kappung 15 % (angespannter Markt): 690 € + 50 €', t.mieterhoehungPruefen(v, 74001, '2026-01-01', 15, '2025-10-15').grenze_ct, 74000);
  // Waiting period: the modernisation does not count, so 15 months run from 1.4.2024 → 1.7.2025.
  gleich('B-07 Wartefrist 15 Monate ohne Modernisierung', [m.letzte_aenderung, m.frist_ok], ['2024-04-01', true]);
  gleich('B-07 zu früh: Erhöhung zum 1.6.2025 (14 Monate)', t.mieterhoehungPruefen(v, 70000, '2025-06-01', 20, '2025-02-20').frist_ok, false);
  // § 558b: received 15.10. → consent by 31.12., new rent from 1.1.; received 1.11. → from 1.2.
  gleich('B-07 Zustimmung bis Ende 2. Monat, Wirkung ab 3. Monat', [m.zustimmung_bis, m.wirkung_frueh, m.wirkung_ok], ['2025-12-31', '2026-01-01', true]);
  gleich('B-07 Zugang 1.11. → erst ab 1.2.', t.mieterhoehungPruefen(v, 77000, '2026-01-01', 20, '2025-11-01').wirkung_ok, false);
  // One-year lock for the letter: last increase in force 1.4.2024 → a letter from 1.4.2025 on.
  gleich('B-07 Sperrfrist ein Jahr für das Verlangen', [m.verlangen_ab, t.mieterhoehungPruefen(v, 77000, '2025-07-01', 20, '2025-03-31').jahresfrist_ok], ['2025-04-01', false]);
  // A tenancy beginning mid-month: the earliest increase is the 1st after 15 full months.
  const v2 = t.save('mietverhaeltnisse', { einheit_id: t.save('einheiten', { objekt_id: ob, nr: 2, bezeichnung: 'W2', art: 'Wohnung', wohnflaeche: 40 }),
    person_id: t.save('personen', { anrede: 'Herr', vorname: 'N', nachname: 'Neu' }), beginn: '2025-03-15', kaltmiete_ct: 40000 });
  gleich('B-07 Beginn 15.3.2025 → früheste Erhöhung 1.7.2026', t.mieterhoehungPruefen(v2, 44000, '2026-07-01', 20, '2026-01-10').frueheste_wirkung, '2026-07-01');
}

// ---------- B-09: deadline for the statement (§ 556 Abs. 3 BGB, §§ 187 f. BGB) ----------
{
  const { nkFrist } = require('../electron/buchhaltung.cjs');
  gleich('B-09 Abrechnungsfrist: 31.12. → 31.12. Folgejahr, 30.6. → 30.6., 28.2.2027 (Monatsende) → 29.2.2028, 15.3. → 15.3.',
    [nkFrist('2025-12-31'), nkFrist('2026-06-30'), nkFrist('2027-02-28'), nkFrist('2025-03-15')], ['2026-12-31', '2027-06-30', '2028-02-29', '2026-03-15']);
}

// ---------- B-10: heating costs by consumption and area (§§ 7, 8 HeizkostenV) ----------
{
  const r = open(':memory:');
  const t = api(r);
  const { ob, bank, kat } = mietshaus(t);
  const e1 = t.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 60 });
  const e2 = t.save('einheiten', { objekt_id: ob, nr: 2, bezeichnung: 'W2', art: 'Wohnung', wohnflaeche: 40 });
  const pe = (n) => t.save('personen', { anrede: 'Frau', vorname: 'H', nachname: n });
  t.save('mietverhaeltnisse', { einheit_id: e1, person_id: pe('Warm'), beginn: '2024-01-01', kaltmiete_ct: 60000, hk_vz_ct: 15000 });
  t.save('mietverhaeltnisse', { einheit_id: e2, person_id: pe('Kalt'), beginn: '2024-01-01', kaltmiete_ct: 40000, hk_vz_ct: 8000 });
  t.save('umlageschluessel', { objekt_id: ob, bezeichnung: 'Wärme', einheit: 'kWh', typ: 'zaehler', zaehler_art: 'waerme' });
  const z1 = t.save('zaehler', { objekt_id: ob, einheit_id: e1, art: 'waerme', nummer: 'H1', einheit: 'kWh', faktor: 1 });
  const z2 = t.save('zaehler', { objekt_id: ob, einheit_id: e2, art: 'waerme', nummer: 'H2', einheit: 'kWh', faktor: 1 });
  t.ablesung('2024-12-31', { [z1]: 1000, [z2]: 500 });
  t.ablesung('2025-12-31', { [z1]: 4000, [z2]: 1500 });
  t.buchen({ objekt_id: ob, datum: '2025-02-01', text: 'Heizöl', positionen: [{ soll_id: kat('bk04'), haben_id: bank, betrag_ct: 300000 }] });
  t.sollstellung(ob, '2025-01', '2025-12');
  const a = t.nkAbrechnung(ob, '2025-01-01', '2025-12-31', { heizung: 'intern', verbrauchsanteil: 70 });
  // By hand: 3,000 € → 70 % = 2,100 € by consumption 3,000 : 1,000 kWh = 1,575 / 525 €; 30 % = 900 € by area 60 : 40 = 540 / 360 €.
  const heiz = (id) => a.ergebnisse.filter((x) => x.segment.einheit.id === id).reduce((s, x) => s + x.heiz_ct, 0);
  gleich('B-10 Heizkosten 70/30 (von Hand: 2.115 € und 885 €)', [heiz(e1), heiz(e2)], [211500, 88500]);
  gleich('B-10 Heizkosten: Summe = Kosten', heiz(e1) + heiz(e2), 300000);
  const vz = a.ergebnisse.filter((x) => x.segment.vertrag).map((x) => [x.hk_vz_ct, x.ergebnis_ct]).sort((p, q) => p[0] - q[0]);
  // Advance payments 12 × 80 € = 960 € and 12 × 150 € = 1,800 €: results 885 − 960 = −75 € and 2,115 − 1,800 = 315 €.
  gleich('B-10 Ergebnis nach Vorauszahlungen (Gutschrift −75 €, Nachzahlung 315 €)', vz, [[96000, -7500], [180000, 31500]]);
}

// ---------- B-12: CSV exports – a cell must never start a formula (CSV/formula injection) ----------
{
  const r = open(':memory:');
  const t = api(r);
  const { ob, bank, kat } = mietshaus(t);
  // A transfer whose purpose an outsider chose ends up as a booking text.
  t.buchen({ objekt_id: ob, datum: '2025-05-05', text: '=HYPERLINK("http://boese.example";"Klick")', positionen: [{ soll_id: kat('instandhaltung'), haben_id: bank, betrag_ct: 1234 }] });
  t.buchen({ objekt_id: ob, datum: '2025-05-06', text: '@SUMME(1+1)', positionen: [{ soll_id: kat('instandhaltung'), haben_id: bank, betrag_ct: 100 }] });
  t.buchen({ objekt_id: ob, datum: '2025-05-07', text: 'Gutschrift', positionen: [{ soll_id: bank, haben_id: kat('instandhaltung'), betrag_ct: 500 }] });
  const paket = t.steuerpaketDaten(ob, 2025);
  const zellen = paket.journal.replace(/^﻿/, '').split('\r\n').flatMap((z) => z.match(/("([^"]|"")*"|[^;]*)(;|$)/g).map((c) => c.replace(/;$/, '').replace(/^"|"$/g, '').replace(/""/g, '"')));
  gleich('B-12/F-009 keine Zelle beginnt mit = + @ (Formel)', zellen.filter((c) => /^[=+@]/.test(c)), []);
  gleich('B-12/F-009 Text bleibt lesbar (mit vorangestelltem Apostroph)', zellen.includes(`'=HYPERLINK("http://boese.example";"Klick")`), true);
  gleich('B-12 negative Beträge bleiben Zahlen', paket.journal.includes(';-') || !paket.journal.includes("'-"), true);
}

// ---------- B-12 (same cause): calendar feed – a title cannot start a new line ----------
{
  const { ics } = require('../server/ics.cjs');
  const feed = ics([{ art: 'termin', datum: '2026-12-10', titel: 'Begehung\rATTACH:http://boese.example/x\r\nX-EVIL:1' }], { jetzt: new Date('2026-12-02T10:00:00Z') });
  gleich('B-12/F-010 kein eingeschleuster Kalendereintrag (CR, CRLF)', feed.split('\r\n').some((z) => /^(ATTACH|X-EVIL)/.test(z)) || /\r(?!\n)/.test(feed), false);
}

// ---------- B-16: WEG deadlines – challenge and grounds (§ 45 WEG, §§ 188, 193 BGB) ----------
{
  const r = open(':memory:');
  const t = api(r);
  t.setzeEinstellungen({ bundesland: 'BE' });
  const ob = t.neuesObjekt({ bezeichnung: 'WEG Frist', art: 'weg', strasse: 'Fristweg 1', plz: '10115', ort: 'Berlin' });
  // Resolution on Thu 22.10.2026: one month ends Sun 22.11. → Mon 23.11.; two months end Tue 22.12. (stays).
  t.save('beschluesse', { objekt_id: ob, nr: 1, datum: '2026-10-22', titel: 'Dach', status: 'gueltig' });
  // Resolution on Sat 31.10.2026: one month ends Mon 30.11. (§ 188 Abs. 3 – no 31st); two months Thu 31.12.
  t.save('beschluesse', { objekt_id: ob, nr: 2, datum: '2026-10-31', titel: 'Fenster', status: 'gueltig' });
  const k = t.kalender('2026-11-01', '2027-01-31').filter((x) => /Anfechtungsfrist|Begründungsfrist/.test(x.titel)).map((x) => [x.datum, x.titel.match(/Nr\. (\d)/)[1], /Begründung/.test(x.titel) ? 'B' : 'A']);
  gleich('B-16/F-012 Fristende am Sonntag → Montag; 31. → Monatsende', k.sort(), [['2026-11-23', '1', 'A'], ['2026-11-30', '2', 'A'], ['2026-12-22', '1', 'B'], ['2026-12-31', '2', 'B']]);
}

// ---------- B-17: votes by heads – one vote per owner or community of owners (§ 25 Abs. 2 WEG) ----------
{
  const r = open(':memory:');
  const t = api(r);
  t.setzeEinstellungen({ bundesland: 'BE' });
  const ob = t.neuesObjekt({ bezeichnung: 'WEG Köpfe', art: 'weg', strasse: 'Kopfweg 1', plz: '10115', ort: 'Berlin' });
  const e = [1, 2, 3, 4].map((i) => t.save('einheiten', { objekt_id: ob, nr: i, bezeichnung: `W${i}`, art: 'Wohnung', wohnflaeche: 50, mea: 250 }));
  const p = (n) => t.save('personen', { anrede: 'Frau', vorname: 'K', nachname: n });
  const anna = p('Anna'), bernd = p('Bernd'), clara = p('Clara');
  // W1 Anna alone, W2 Anna with Bernd, W3 Bernd with Anna (the same community, entered the other way), W4 Clara.
  t.save('eigentum', { einheit_id: e[0], person_id: anna, beginn: '2020-01-01', hausgeld_ct: 1 });
  t.save('eigentum', { einheit_id: e[1], person_id: anna, person2_id: bernd, beginn: '2020-01-01', hausgeld_ct: 1 });
  t.save('eigentum', { einheit_id: e[2], person_id: bernd, person2_id: anna, beginn: '2020-01-01', hausgeld_ct: 1 });
  t.save('eigentum', { einheit_id: e[3], person_id: clara, beginn: '2020-01-01', hausgeld_ct: 1 });
  // Heads: Anna (W1), the community Anna/Bernd (W2 and W3 – identical owners count once), Clara → 3 votes.
  const k = t.stimmen(ob, 'kopf', '2026-06-01');
  gleich('B-17/F-014 Kopfprinzip: Anna allein, Gemeinschaft Anna/Bernd (W2+W3), Clara = 3 Stimmen', [k.length, k.reduce((s, x) => s + x.stimmen, 0)], [3, 3]);
  // The same without the reversed entry: W3 belongs to Clara as well → Anna, Anna/Bernd, Clara (two flats, one vote) = 3.
  r.prepare('UPDATE eigentum SET person_id = ?, person2_id = NULL WHERE einheit_id = ?').run(clara, e[2]);
  const k2 = t.stimmen(ob, 'kopf', '2026-06-01');
  gleich('B-17/F-014 Alleineigentum und Miteigentum derselben Person sind zwei Köpfe', [k2.length, k2.map((x) => x.einheiten.join('+')).sort()], [3, ['W1', 'W2', 'W3+W4']]);
  const m = t.stimmen(ob, 'mea', '2026-06-01');
  gleich('B-17 MEA-Prinzip: Summe = alle Anteile', m.reduce((s, x) => s + x.stimmen, 0), 1000);
}

// ---------- B-19: purpose of a payment (§ 366) and cancellations ----------
{
  const r = open(':memory:');
  const t = api(r);
  const { ob, bank } = mietshaus(t);
  const e = t.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 50 });
  const v = t.save('mietverhaeltnisse', { einheit_id: e, person_id: t.save('personen', { anrede: 'Frau', vorname: 'Z', nachname: 'Zweck' }), beginn: '2026-01-01', kaltmiete_ct: 50000 });
  t.sollstellung(ob, '2026-01', '2026-02');
  const k = t.kontoVon('miete', v).id;
  const nk = t.konten(ob).find((x) => x.kategorie === 'nk_ergebnis').id;
  const nach = t.buchen({ objekt_id: ob, datum: '2026-01-20', text: 'BK-Abrechnung 2025 Nachzahlung', positionen: [{ soll_id: k, haben_id: nk, betrag_ct: 30000 }] });
  // Payment A (300 € „Nachzahlung“) is designated, then returned (cancelled); payment B (500 €) has no purpose.
  const a = t.buchen({ objekt_id: ob, datum: '2026-02-01', text: 'A', positionen: [{ soll_id: bank, haben_id: k, betrag_ct: 30000 }] });
  t.zahlungZuordnen(a, [{ posten_id: nach, betrag_ct: 30000 }]);
  t.buchungStornieren(a, '2026-02-05');
  t.buchen({ objekt_id: ob, datum: '2026-02-10', text: 'B', positionen: [{ soll_id: bank, haben_id: k, betrag_ct: 50000 }] });
  // B follows the statutory order: January's rent first. Open: February's rent and the back payment.
  const o = t.offenePostenKonto(k, '2026-02-28');
  gleich('B-19/F-016 Zweck einer stornierten Zahlung lenkt andere Zahlungen nicht um', o.offen.map((x) => [x.monat ?? 'NK', x.offen_ct]).sort(), [['2026-02', 50000], ['NK', 30000]].sort());
  // A designated charge that is cancelled: the designation is ignored, the money settles the oldest debt.
  const z = t.buchen({ objekt_id: ob, datum: '2026-02-15', text: 'C', positionen: [{ soll_id: bank, haben_id: k, betrag_ct: 30000 }] });
  t.zahlungZuordnen(z, [{ posten_id: nach, betrag_ct: 30000 }]);
  t.buchungStornieren(nach, '2026-02-20');
  const o2 = t.offenePostenKonto(k, '2026-02-28');
  gleich('B-19 stornierte Forderung mit Zweck: Geld geht an die älteste Schuld', [o2.summe_ct, o2.offen.map((x) => [x.monat, x.offen_ct])], [20000, [['2026-02', 20000]]]);
}

// ---------- B-21: anonymisation removes name and contact details also from free texts (Art. 17 DSGVO) ----------
{
  const r = open(':memory:');
  const t = api(r);
  const { ob } = mietshaus(t);
  const e = t.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 50 });
  const p = t.save('personen', { anrede: 'Herr', vorname: 'Otto', nachname: 'Altmieter', email: 'otto@example.de', iban: 'DE02120300000000202051' });
  t.save('mietverhaeltnisse', { einheit_id: e, person_id: p, beginn: '2005-01-01', ende: '2012-12-31', kaltmiete_ct: 50000, notiz: 'Otto Altmieter, Tel. 0170 1234567' });
  const vg = t.save('vorgaenge', { objekt_id: ob, person_id: p, titel: 'Beschwerde Otto Altmieter', beschreibung: 'ruft an: 0170 1234567' });
  t.save('termine', { objekt_id: ob, person_id: p, titel: 'Abnahme Altmieter', datum: '2012-12-30' });
  t.personAnonymisieren(p);
  const reste = r.prepare(`SELECT
      (SELECT count(*) FROM mietverhaeltnisse WHERE notiz LIKE '%Altmieter%' OR notiz LIKE '%0170%') +
      (SELECT count(*) FROM vorgaenge WHERE titel LIKE '%Altmieter%' OR beschreibung LIKE '%0170%') +
      (SELECT count(*) FROM termine WHERE titel LIKE '%Altmieter%') +
      (SELECT count(*) FROM konten WHERE bezeichnung LIKE '%Altmieter%') +
      (SELECT count(*) FROM protokoll WHERE coalesce(alt, '') || coalesce(neu, '') LIKE '%Altmieter%' OR coalesce(alt, '') || coalesce(neu, '') LIKE '%0170%') AS n`).get().n;
  gleich('B-21/F-017 nach der Anonymisierung kein Name, keine Telefonnummer mehr', reste, 0);
  gleich('B-21 der Vorgang selbst bleibt (anonym)', t.get('vorgaenge', vg)?.titel, 'Vorgang (anonymisiert)');
}
{
  // F-018 (owner's decision): after the retention period (§ 147 AO, ten years from the end of the posting's year) the
  // name leaves the texts of locked postings too; amount, date and accounts stay locked. A posting still within the
  // period stays fully locked.
  const r = open(':memory:');
  const t = api(r);
  const { ob, bank } = mietshaus(t, { bezeichnung: 'Altbau' });
  const e = t.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 50 });
  const p = t.save('personen', { anrede: 'Herr', vorname: 'Otto', nachname: 'Altmieter' });
  const v = t.save('mietverhaeltnisse', { einheit_id: e, person_id: p, beginn: '2005-01-01', ende: '2012-12-31', kaltmiete_ct: 50000 });
  const k = t.kontoVon('miete', v).id;
  const zahlung = t.buchen({ objekt_id: ob, datum: '2012-03-03', text: 'OTTO ALTMIETER Miete 03/2012', art: 'bank', positionen: [{ soll_id: bank, haben_id: k, betrag_ct: 50000 }] });
  const jung = t.buchen({ objekt_id: ob, datum: '2025-03-03', text: 'Reparatur', positionen: [{ soll_id: bank, haben_id: k, betrag_ct: 100 }] });
  t.setzeEinstellungen({ festgeschrieben_bis: '2025-12-31' });
  t.personAnonymisieren(p);
  const b = r.prepare('SELECT text, betrag_ct, datum FROM buchungen WHERE id = ?').get(zahlung);
  gleich('F-018 festgeschriebene Buchung von 2012: Name aus dem Text entfernt, Betrag und Datum gleich', b, { text: '… … Miete 03/2012', betrag_ct: 50000, datum: '2012-03-03' });
  gleich('F-018 auch nach Fristablauf bleiben Betrag und Datum gesperrt', [
    /festgeschrieben/.test(fehlerVon(() => r.prepare('UPDATE buchungen SET betrag_ct = 1 WHERE id = ?').run(zahlung))),
    /festgeschrieben/.test(fehlerVon(() => r.prepare(`UPDATE buchungen SET datum = '2012-03-04' WHERE id = ?`).run(zahlung))),
    /festgeschrieben/.test(fehlerVon(() => r.prepare('DELETE FROM buchungen WHERE id = ?').run(zahlung)))], [true, true, true]);
  gleich('F-018 Buchung innerhalb der Frist (2025): auch der Text bleibt gesperrt', /festgeschrieben/.test(fehlerVon(() => r.prepare(`UPDATE buchungen SET text = 'x' WHERE id = ?`).run(jung))), true);
}

// ---------- B-23: undo from the change log leaves consistent data ----------
{
  const r = open(':memory:');
  const t = api(r);
  const { ob, bank } = mietshaus(t, { bezeichnung: 'Rückhaus' });
  const e = t.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 50 });
  const v = t.save('mietverhaeltnisse', { einheit_id: e, person_id: t.save('personen', { anrede: 'Frau', vorname: 'R', nachname: 'Rück' }), beginn: '2026-01-01', kaltmiete_ct: 50000 });
  t.sollstellung(ob, '2026-01', '2026-03');
  const k = t.kontoVon('miete', v).id;
  const saldo = (kid, d) => r.prepare(`SELECT coalesce(sum(CASE WHEN soll_id = ?1 THEN betrag_ct ELSE -betrag_ct END), 0) AS s FROM buchungen WHERE (soll_id = ?1 OR haben_id = ?1) AND datum <= ?2`).get(kid, d).s;
  const angelegt = (id) => r.prepare(`SELECT id FROM protokoll WHERE tabelle = 'buchungen' AND datensatz = ? AND aktion = 'angelegt'`).get(id).id;
  // February cancelled by mistake. Undoing the cancellation in the change log cancelled the cancellation: the balance
  // owed February again (4 × 500 €), the open items did not (1,500 €) – reminders and interest went by the list (F-019).
  // The screens never offer „Storno“ on a cancellation; the backend now refuses it too.
  const feb = r.prepare(`SELECT id FROM buchungen WHERE soll_id = ? AND monat = '2026-02'`).get(k).id;
  t.buchungStornieren(feb, '2026-02-10');
  const st = r.prepare('SELECT id FROM buchungen WHERE storno_von = ?').get(feb).id;
  gleich('B-23/F-019 Storno einer Stornobuchung abgelehnt', /Stornobuchung lässt sich nicht stornieren/.test(fehlerVon(() => t.buchungStornieren(st))), true);
  gleich('B-23/F-019 auch über „Rückgängig“ im Protokoll', /Stornobuchung lässt sich nicht stornieren/.test(fehlerVon(() => t.protokollRueckgaengig(angelegt(st)))), true);
  // Far ahead, so a cancellation dated today (whenever the test runs) is included.
  gleich('B-23 offene Posten = Kontosaldo', t.offenePostenKonto(k, '2099-12-31').summe_ct, saldo(k, '2099-12-31'));
  gleich('B-23 Januar und März offen, Februar storniert', t.offenePostenKonto(k, '2026-03-31').offen.map((o) => o.monat), ['2026-01', '2026-03']);

  // A split invoice (120 € caretaker + 80 € garden from the bank): undoing one part cancels the whole posting, never half.
  const kosten = t.konten(ob).filter((x) => x.klasse === 'kosten').slice(0, 2).map((x) => x.id);
  const vorher = saldo(bank, '2026-12-31');
  const g = t.buchen({ objekt_id: ob, datum: '2026-04-02', text: 'Rechnung Hausmeister und Garten', positionen: [{ soll_id: kosten[0], haben_id: bank, betrag_ct: 12000 }, { soll_id: kosten[1], haben_id: bank, betrag_ct: 8000 }] });
  const teile = r.prepare('SELECT id FROM buchungen WHERE gruppe = ? ORDER BY id').all(g).map((x) => x.id);
  gleich('B-23 Splitbuchung: Bank um 200 € gemindert', saldo(bank, '2026-12-31'), vorher - 20000);
  gleich('B-23 Rückgängig eines Teils storniert beide Teile', [t.protokollRueckgaengig(angelegt(teile[1])), r.prepare(`SELECT count(*) AS n FROM buchungen WHERE storno_von IN (${teile.join(',')})`).get().n], ['storniert', 2]);
  gleich('B-23 Bank wieder wie vorher', saldo(bank, '2026-12-31'), vorher);
  gleich('B-23 zweiter Teil: bereits storniert', /bereits storniert/.test(fehlerVon(() => t.protokollRueckgaengig(angelegt(teile[0])))), true);

  // A tenancy entered by mistake (only automatic charges) is deleted and brought back: one account again, no orphans.
  const e2 = t.save('einheiten', { objekt_id: ob, nr: 2, bezeichnung: 'W2', art: 'Wohnung', wohnflaeche: 40 });
  const v2 = t.save('mietverhaeltnisse', { einheit_id: e2, person_id: t.save('personen', { anrede: 'Herr', vorname: 'I', nachname: 'Irrtum' }), beginn: '2026-01-01', kaltmiete_ct: 40000 });
  t.remove('mietverhaeltnisse', v2);
  const konten = () => r.prepare(`SELECT count(*) AS n FROM konten WHERE vertrag_typ = 'miete' AND vertrag_id = ?`).get(v2).n;
  gleich('B-23 Vertrag gelöscht: kein Personenkonto übrig', konten(), 0);
  const pv = r.prepare(`SELECT id FROM protokoll WHERE tabelle = 'mietverhaeltnisse' AND datensatz = ? AND aktion = 'gelöscht'`).get(v2).id;
  gleich('B-23 Vertrag wiederhergestellt, genau ein Personenkonto', [t.protokollRueckgaengig(pv), konten()], ['wiederhergestellt', 1]);
  gleich('B-23 gelöschte Sollbuchung nicht einzeln zurückholbar (nur Storno)', /nur eine neue Buchung/.test(fehlerVon(() => t.protokollRueckgaengig(r.prepare(`SELECT id FROM protokoll WHERE tabelle = 'buchungen' AND aktion = 'gelöscht' ORDER BY id DESC`).get().id))), true);

  // A change is undone field by field – unless the record was changed again afterwards.
  t.save('einheiten', { id: e2, wohnflaeche: 42 });
  t.save('einheiten', { id: e2, zimmer: 2 });
  const aenderungen = r.prepare(`SELECT id FROM protokoll WHERE tabelle = 'einheiten' AND datensatz = ? AND aktion = 'geändert' ORDER BY id`).all(e2).map((x) => x.id);
  gleich('B-23 ältere Änderung erst nach der späteren', /danach noch einmal geändert/.test(fehlerVon(() => t.protokollRueckgaengig(aenderungen[0]))), true);
  t.protokollRueckgaengig(aenderungen[1]);
  t.protokollRueckgaengig(aenderungen[0]);
  gleich('B-23 beide Änderungen zurückgenommen', (({ wohnflaeche, zimmer }) => [wohnflaeche, zimmer])(r.prepare('SELECT wohnflaeche, zimmer FROM einheiten WHERE id = ?').get(e2)), [40, null]);

  // F-021: a project in a WEG house gets its world right after saving. That follow-up counted as a later change: the
  // creation could never be undone, and undoing the follow-up reported „zurückgesetzt“ without changing anything.
  const weg = t.neuesObjekt({ bezeichnung: 'WEG Rückhof', art: 'weg', strasse: 'Hofweg 2', plz: '10117', ort: 'Berlin' });
  const pj = t.save('projekte', { objekt_id: weg, titel: 'Dachsanierung' });
  const pp = r.prepare(`SELECT id, aktion FROM protokoll WHERE tabelle = 'projekte' AND datensatz = ? ORDER BY id`).all(pj);
  gleich('B-23/F-021 interne Folgeänderung meldet kein falsches „zurückgesetzt“', /Programm selbst/.test(fehlerVon(() => t.protokollRueckgaengig(pp.find((x) => x.aktion === 'geändert').id))), true);
  gleich('B-23/F-021 Neuanlage eines WEG-Projekts lässt sich zurücknehmen', [t.protokollRueckgaengig(pp.find((x) => x.aktion === 'angelegt').id), !!r.prepare('SELECT 1 FROM projekte WHERE id = ?').get(pj)], ['gelöscht', false]);

  // F-022: undoing the creation of a unit deleted the meter added later, with its readings (foreign key cascade).
  const e3 = t.save('einheiten', { objekt_id: ob, nr: 3, bezeichnung: 'W3', art: 'Wohnung', wohnflaeche: 60 });
  const z3 = t.save('zaehler', { objekt_id: ob, einheit_id: e3, art: 'kaltwasser', nummer: 'KW-3' });
  t.save('zaehlerstaende', { zaehler_id: z3, datum: '2026-01-01', stand: 10 });
  const pe3 = r.prepare(`SELECT id FROM protokoll WHERE tabelle = 'einheiten' AND datensatz = ? AND aktion = 'angelegt'`).get(e3).id;
  gleich('B-23/F-022 Rückgängig löscht keine später erfassten Zähler mit', /weitere Daten \(Zähler\)/.test(fehlerVon(() => t.protokollRueckgaengig(pe3))), true);
  gleich('B-23/F-022 Einheit, Zähler und Stand bleiben', [!!t.get('einheiten', e3), r.prepare('SELECT count(*) AS n FROM zaehlerstaende WHERE zaehler_id = ?').get(z3).n], [true, 1]);
  // A house comes with its chart of accounts: undoing its creation would take the accounts – and everything added since.
  const ob2 = t.neuesObjekt({ bezeichnung: 'Irrtumshaus', art: 'miete', strasse: 'Irrweg 1', plz: '10115', ort: 'Berlin' });
  t.save('einheiten', { objekt_id: ob2, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 50 });
  gleich('B-23/F-022 Haus mit Einheit nicht über Rückgängig löschbar', /weitere Daten \(.*Einheiten/.test(fehlerVon(() => t.protokollRueckgaengig(r.prepare(`SELECT id FROM protokoll WHERE tabelle = 'objekte' AND datensatz = ? AND aktion = 'angelegt'`).get(ob2).id))), true);
}

// ---------- B-20: German number input – every amount field reads the same text as the same amount ----------
{
  const fs = require('fs'), path = require('path');
  const { parseZahl, parseCent, lokalZeit } = oberflaechenModul('src/api.ts', ['parseZahl', 'parseCent', 'lokalZeit']);
  // Expected by hand. German convention as documented at parseZahl: dot = thousands only in groups of three digits,
  // comma = decimals; a lone dot with other digits counts as decimal point.
  const faelle = [['1.234,56', 123456], ['8.000', 800000], ['1234,5', 123450], ['1234.5', 123450], ['12.50', 1250], ['-12,30', -1230], ['1 234,56 €', 123456], ['0,07', 7], ['1.000.000', 100000000]];
  gleich('B-20 deutsche und Punkt-Dezimal-Eingaben', faelle.map(([x]) => parseCent(x)), faelle.map(([, c]) => c));
  // F-023: half cents round commercially (half away from zero) – not down by the binary error of x * 100.
  gleich('B-20/F-023 halbe Cent kaufmännisch gerundet', ['1,005', '0,285', '2,675', '-0,285', '12,345'].map(parseCent), [101, 29, 268, -29, 1235]);
  // F-023: English thousands commas („1,234.56“, e.g. pasted from an English invoice) gave 1.23 € – a factor of 1000.
  gleich('B-20/F-023 Tausenderkomma mit Dezimalpunkt', [parseZahl('1,234.56'), parseCent('12,345,678.90')], [1234.56, 1234567890]);
  gleich('B-20 Unlesbares ist keine Zahl', [parseZahl('abc'), parseZahl(''), parseZahl('12,5o'), parseCent('abc')], [null, null, null, 0]);
  // Same cause: own conversions in single screens read every dot as thousands („12.50“ → 1,250 €, Dauerauftrag
  // „Zahlung buchen“, Aufteilen, Sondertilgung, Mietbeginn-Hinweis, Bank-CSV, Menge im Beleg). They use the shared parser now.
  const quellen = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? quellen(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : []));
  const wurzel = path.join(__dirname, '..');
  const eigene = quellen(path.join(wurzel, 'src')).filter((d) => !d.endsWith(path.join('src', 'api.ts')))
    .filter((d) => /replace\(\/\\\.\/g, ''\)\.replace\(',', '\.'\)|parseZahl\([^)]*\) \?\? 0\) \* 100/.test(fs.readFileSync(d, 'utf8'))).map((d) => path.relative(wurzel, d));
  gleich('B-20/F-023 keine eigenen Betragsumrechnungen in einzelnen Ansichten', eigene, []);
  // Bank CSV: the amounts as a German bank writes them.
  const { leseKontoauszug } = oberflaechenModul('src/bankformate.ts', ['leseKontoauszug'], { parseZahl, parseCent, lokalZeit });
  const csv = 'Buchungstag;Betrag;Name;Verwendungszweck\n01.03.2026;1.234,56;Mieter A;Miete 03/2026\n02.03.2026;-12,5;Stadtwerke;Abschlag\n03.03.2026;8.000;Käufer K;Anzahlung\n';
  gleich('B-20/F-023 Bank-CSV: 1.234,56 / -12,5 / 8.000', leseKontoauszug(new TextEncoder().encode(csv)).map((u) => u.betrag_ct), [123456, -1250, 800000]);
}

// ---------- B-26: special levy – the shares add up to the total, to the cent ----------
{
  const r = open(':memory:');
  const t = api(r);
  t.setzeEinstellungen({ bundesland: 'BE' });
  const weg = (bez, meas) => {
    const ob = t.neuesObjekt({ bezeichnung: bez, art: 'weg', strasse: 'Umlageweg 3', plz: '10115', ort: 'Berlin' });
    meas.forEach((mea, i) => t.save('eigentum', { einheit_id: t.save('einheiten', { objekt_id: ob, nr: i + 1, bezeichnung: `W${i + 1}`, art: 'Wohnung', wohnflaeche: 50, mea }),
      person_id: t.save('personen', { anrede: 'Frau', vorname: 'U', nachname: `${bez} ${i + 1}` }), beginn: '2020-01-01', hausgeld_ct: 10000 }));
    return { ob, mea: t.schluessel(ob).find((k) => k.typ === 'mea').id };
  };
  const a = weg('Drittelhaus', [1, 1, 1]);
  const su = t.sonderumlage(a.ob, { betrag_ct: 1000000, schluessel_id: a.mea, datum: '2026-05-01', text: 'Sonderumlage Dach' });
  // 10,000 € in three equal shares: 3,333.33 € twice and 3,333.34 € once – never 3 × 3,333.33 € (one cent lost).
  gleich('B-26 Sonderumlage: Summe = Gesamtbetrag', su.reduce((x, y) => x + y.betrag_ct, 0), 1000000);
  gleich('B-26 Sonderumlage: Anteile auf den Cent', su.map((x) => x.betrag_ct).sort(), [333333, 333333, 333334]);
  gleich('B-26 gebuchte Forderungen = Gesamtbetrag', r.prepare(`SELECT sum(betrag_ct) AS s FROM buchungen WHERE art = 'soll' AND text = 'Sonderumlage Dach'`).get().s, 1000000);
  // MEA 500/300/200 and 1,000.01 €: 500.005 / 300.003 / 200.002 € → the remaining cent goes to the largest remainder (W1).
  const b = weg('Hauptanteilhaus', [500, 300, 200]);
  gleich('B-26 Sonderumlage nach MEA mit Restcent', t.sonderumlage(b.ob, { betrag_ct: 100001, schluessel_id: b.mea, datum: '2026-05-01', text: 'Umlage Fenster' }).map((x) => [x.einheit, x.betrag_ct]),
    [['W1', 50001], ['W2', 30000], ['W3', 20000]]);
  // F-030 (owner's decision: ask). The same levy (text, day, house) once more: the app's request is asked first; after
  // „trotzdem“ (no question) it is booked; a different text on the same day is no repeat.
  kontextSetzen(r, { rueckfrage: '1' });
  const nochmal = (() => { try { t.sonderumlage(a.ob, { betrag_ct: 1000000, schluessel_id: a.mea, datum: '2026-05-01', text: 'Sonderumlage Dach' }); return 'gebucht'; } catch (e) { return e.code ?? e.message; } })();
  const andere = (() => { try { t.sonderumlage(a.ob, { betrag_ct: 30000, schluessel_id: a.mea, datum: '2026-05-01', text: 'Sonderumlage Fenster' }); return 'gebucht'; } catch (e) { return e.code ?? e.message; } })();
  kontextSetzen(r, { rueckfrage: null });
  const summeDach = () => r.prepare(`SELECT sum(betrag_ct) AS s FROM buchungen WHERE art = 'soll' AND text = 'Sonderumlage Dach'`).get().s;
  gleich('B-26/F-030 gleiche Sonderumlage am selben Tag: Rückfrage, nichts gebucht; andere Umlage geht', [nochmal, summeDach(), andere], ['RUECKFRAGE', 1000000, 'gebucht']);
  t.sonderumlage(a.ob, { betrag_ct: 1000000, schluessel_id: a.mea, datum: '2026-05-01', text: 'Sonderumlage Dach' });
  gleich('B-26/F-030 nach Bestätigung (ohne Rückfrage) wird sie gebucht', summeDach(), 2000000);

  // F-028 (owner's decision): a contested resolution keeps wording and result; status, note and court can change.
  const bs = t.save('beschluesse', { objekt_id: a.ob, nr: 1, datum: '2026-04-20', titel: 'Dachsanierung', text: 'Die Gemeinschaft beschließt …', ergebnis: 'angenommen', status: 'gueltig' });
  t.save('beschluesse', { id: bs, status: 'angefochten', gericht: 'AG Test, Az. 1 C 1/26' });
  gleich('B-26/F-028 angefochten: Ergebnis und Text gesperrt, Vermerk und Status änderbar', [
    /angefochten – Wortlaut und Ergebnis/.test(fehlerVon(() => t.save('beschluesse', { id: bs, ergebnis: 'abgelehnt' }))),
    /angefochten – Wortlaut und Ergebnis/.test(fehlerVon(() => t.save('beschluesse', { id: bs, text: 'anders' }))),
    fehlerVon(() => t.save('beschluesse', { id: bs, vermerk: 'Klage eingereicht', ergebnis: 'angenommen' })),
    fehlerVon(() => t.save('beschluesse', { id: bs, status: 'aufgehoben' })),
    /aufgehoben – Wortlaut und Ergebnis/.test(fehlerVon(() => t.save('beschluesse', { id: bs, titel: 'Neu' })))], [true, true, 'kein Fehler', 'kein Fehler', true]);

  // Reserve development (§ 28 Abs. 4 WEG). Hausgeld includes the reserve („davon Erhaltungsrücklage“): W1 200 € (50 €),
  // W2 150 € (30 €). W2 leaves December unpaid. 200 € taken from the reserve; interest 1.50 € on the reserve account and
  // 0.70 € on the current account.
  const ob = t.neuesObjekt({ bezeichnung: 'WEG Rücklage', art: 'weg', strasse: 'Rückweg 1', plz: '10115', ort: 'Berlin' });
  const kt = t.konten(ob);
  const bank = kt.find((k) => k.klasse === 'geld' && k.kategorie !== 'ruecklage').id, bankRl = kt.find((k) => k.klasse === 'geld' && k.kategorie === 'ruecklage').id;
  const zins = kt.find((k) => k.klasse === 'einnahme' && k.kategorie === 'zins').id, aus = kt.find((k) => k.aus_ruecklage).id;
  const eig = [[600, 20000, 5000], [400, 15000, 3000]].map(([mea, hg, rl], i) => t.save('eigentum', { einheit_id: t.save('einheiten', { objekt_id: ob, nr: i + 1, bezeichnung: `W${i + 1}`, art: 'Wohnung', wohnflaeche: 50, mea }),
    person_id: t.save('personen', { anrede: 'Frau', vorname: 'R', nachname: `Rücklage ${i + 1}` }), beginn: '2020-01-01', hausgeld_ct: hg, ruecklage_ct: rl }));
  t.sollstellung(ob, '2025-01', '2025-12');
  const zahle = (v, ct) => t.buchen({ objekt_id: ob, datum: '2025-12-15', text: 'Hausgeld', positionen: [{ soll_id: bank, haben_id: t.kontoVon('weg', v).id, betrag_ct: ct }] });
  zahle(eig[0], 240000); zahle(eig[1], 165000);
  t.buchen({ objekt_id: ob, datum: '2025-06-10', text: 'Dach aus Rücklage', positionen: [{ soll_id: aus, haben_id: bankRl, betrag_ct: 20000 }] });
  const zinsen = (d, rl, giro) => { t.buchen({ objekt_id: ob, datum: d, text: 'Zinsen Rücklage', positionen: [{ soll_id: bankRl, haben_id: zins, betrag_ct: rl }] }); t.buchen({ objekt_id: ob, datum: d, text: 'Zinsen Giro', positionen: [{ soll_id: bank, haben_id: zins, betrag_ct: giro }] }); };
  zinsen('2025-12-31', 150, 70);
  const geht = (x) => x.ende_ct - x.offen_zufuehrung_ct + (x.zinsen_vorher_ct ?? 0) + x.zinsen_ct === x.ist_ende_ct;
  const j1 = t.ruecklagen(ob, '2025-01-01', '2025-12-31');
  // By hand: 12 × 80 € = 960 € in, 200 € out → 760 €; 30 € unpaid; + 1.50 € interest → 731.50 €.
  gleich('B-26 Rücklage 2025: Zuführung, Entnahme, Soll-Stand, offen', [j1.zufuehrung_soll_ct, j1.entnahmen_ct, j1.ende_ct, j1.offen_zufuehrung_ct], [96000, 20000, 76000, 3000]);
  gleich('B-26/F-025 Rücklage 2025: nur Zinsen des Rücklagenkontos, Tabelle geht auf', [j1.zinsen_ct, j1.ist_ende_ct, geht(j1)], [150, 73150, true]);
  zinsen('2026-03-31', 160, 80);
  const j2 = t.ruecklagen(ob, '2026-01-01', '2026-06-30');
  // 760 € − 30 € unpaid + 1.50 € (2025) + 1.60 € (2026) = 733.10 €.
  gleich('B-26/F-025 Rücklage im Folgejahr: Zinsen früherer Jahre ausgewiesen, Tabelle geht auf', [j2.zinsen_vorher_ct, j2.zinsen_ct, j2.ist_ende_ct, geht(j2)], [150, 160, 73310, true]);
}

// ---------- B-27: loans – annuity schedule and the split of each instalment into interest and repayment ----------
{
  const r = open(':memory:');
  const t = api(r);
  const { ob, bank } = mietshaus(t, { bezeichnung: 'Kredithaus' });
  // 100,000 € at 3 % interest, 2 % initial repayment: instalment round(10,000,000 ct × 5 % / 12) = 41,667 ct.
  const dl = t.darlehenSpeichern({ objekt_id: ob, bank: 'Testbank', betrag_ct: 10000000, zinssatz: 3, tilgung_satz: 2, erste_rate: '2026-01-30', auszahlung: '2026-01-02' });
  const plan = t.tilgungsplan(dl);
  gleich('B-27 Rate 416,67 €; Januar 250,00 € Zins, 166,67 € Tilgung', [plan.rate_ct, plan.zeilen[0].zins_ct, plan.zeilen[0].tilgung_ct], [41667, 25000, 16667]);
  // February by hand: rest 99,833.33 € × 3 % / 12 = 249.583… → 249.58 €.
  gleich('B-27 Februar 249,58 € Zins', plan.zeilen[1].zins_ct, 24958);
  gleich('B-27 Summe Tilgung = Darlehensbetrag, Rest am Ende 0', [plan.zeilen.reduce((x, z) => x + z.tilgung_ct, 0), plan.zeilen.at(-1).rest_ct], [10000000, 0]);
  gleich('B-27 jede Rate = Zins + Tilgung, nie mehr als die Rate, Rest nie negativ', plan.zeilen.every((z) => z.rate_ct === z.zins_ct + z.tilgung_ct && z.rate_ct <= 41667 && z.rest_ct >= 0), true);
  // A special repayment of 20,000 € in January: from February the interest runs on 79,833.33 € → 199.58 € interest,
  // 217.09 € repayment – as the schedule on screen shows. The booking split the instalment by the plan without the
  // special repayment (249.58 € interest): interest in the tax return too high, loan balance off (F-024).
  const dk = r.prepare('SELECT konto_id FROM darlehen WHERE id = ?').get(dl).konto_id;
  t.darlehenAuszahlungBuchen(dl, bank);
  t.darlehenRateBuchen(dl, bank, '2026-01-30', 41667);
  t.buchen({ objekt_id: ob, datum: '2026-01-31', text: 'Sondertilgung', positionen: [{ soll_id: dk, haben_id: bank, betrag_ct: 2000000 }] });
  gleich('B-27 Tilgungsplan nach Sondertilgung: Februar 199,58 € Zins', t.tilgungsplan(dl).zeilen[1].zins_ct, 19958);
  const g = t.darlehenRateBuchen(dl, bank, '2026-02-27', 41667);
  gleich('B-27/F-024 gebuchte Rate nach Sondertilgung wie im Tilgungsplan', r.prepare('SELECT text, betrag_ct FROM buchungen WHERE gruppe = ? ORDER BY id').all(g).map((x) => [x.text, x.betrag_ct]),
    [['Zinsen', 19958], ['Tilgung', 21709]]);
  // Loan account after payout, two instalments and the special repayment: 100,000 − 166.67 − 20,000 − 217.09 = 79,616.24 €.
  gleich('B-27/F-024 Darlehenskonto = Restschuld laut Plan', [-t.saldoBis(dk, '2026-12-31'), t.tilgungsplan(dl).zeilen[1].rest_ct], [7961624, 7961624]);
}

// ---------- B-29: rules only the screen checked – booking a statement twice, deleting a house with its books ----------
{
  const r = open(':memory:');
  const t = api(r);
  const { ob, bank } = mietshaus(t, { bezeichnung: 'Doppelhaus' });
  const e = t.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 50 });
  const v = t.save('mietverhaeltnisse', { einheit_id: e, person_id: t.save('personen', { anrede: 'Frau', vorname: 'D', nachname: 'Doppel' }), beginn: '2025-01-01', kaltmiete_ct: 50000 });
  const k = t.kontoVon('miete', v).id;
  const abr = (n) => r.prepare(`SELECT id, betrag_ct FROM buchungen b WHERE (soll_id = ?1 OR haben_id = ?1) AND art = 'abrechnung'
    AND NOT EXISTS (SELECT 1 FROM buchungen s WHERE s.storno_von = b.id)`).all(k).map((x) => (n ? x : x.betrag_ct));
  // „Speichern & buchen“ a second time (again after opening the saved statement) charged the tenant a second time:
  // 123.45 € arrears became 246.90 € on the account (F-026).
  gleich('B-29 erste Buchung der Abrechnung', t.abrechnungBuchen(ob, 'nk_ergebnis', '2026-03-01', 'BK-Abrechnung 2025', [{ konto_id: k, ergebnis_ct: 12345 }]), 1);
  gleich('B-29/F-026 dieselbe Abrechnung ein zweites Mal buchen wird abgelehnt',
    /schon gebucht/.test(fehlerVon(() => t.abrechnungBuchen(ob, 'nk_ergebnis', '2026-03-02', 'BK-Abrechnung 2025', [{ konto_id: k, ergebnis_ct: 12345 }]))), true);
  gleich('B-29/F-026 Nachzahlung steht nur einmal auf dem Mieterkonto', abr(), [12345]);
  // A corrected statement: cancel the old posting, then book again – that has to keep working.
  t.buchungStornieren(abr(true)[0].id, '2026-03-05');
  gleich('B-29/F-026 nach Storno lässt sich die berichtigte Abrechnung buchen', t.abrechnungBuchen(ob, 'nk_ergebnis', '2026-03-05', 'BK-Abrechnung 2025', [{ konto_id: k, ergebnis_ct: 10000 }]), 1);
  gleich('B-29/F-026 danach gilt nur die berichtigte Nachzahlung', abr(), [10000]);
  // A credit (Guthaben) is guarded the same way; another year is another statement.
  gleich('B-29/F-026 Guthaben ebenso geschützt', /schon gebucht/.test(fehlerVon(() => t.abrechnungBuchen(ob, 'nk_ergebnis', '2026-03-06', 'BK-Abrechnung 2025', [{ konto_id: k, ergebnis_ct: -5000 }]))), true);
  gleich('B-29/F-026 Abrechnung eines anderen Jahres geht', t.abrechnungBuchen(ob, 'nk_ergebnis', '2027-03-01', 'BK-Abrechnung 2026', [{ konto_id: k, ergebnis_ct: -5000 }]), 1);

  // A unit or a contract with postings cannot be deleted („Trage stattdessen ein Vertragsende ein“) – deleting the house
  // took them all with it, after a mere „Wirklich löschen?“: payments, statements, the whole books (F-027).
  t.buchen({ objekt_id: ob, datum: '2026-02-01', text: 'Miete Februar', positionen: [{ soll_id: bank, haben_id: k, betrag_ct: 50000 }] });
  const vorher = r.prepare('SELECT count(*) AS n FROM buchungen WHERE objekt_id = ?').get(ob).n;
  gleich('B-29/F-027 Haus mit Zahlungen nicht löschbar', /Buchungen/.test(fehlerVon(() => t.remove('objekte', ob))), true);
  gleich('B-29/F-027 Buchungen bleiben vollständig', r.prepare('SELECT count(*) AS n FROM buchungen WHERE objekt_id = ?').get(ob).n, vorher);
  // A house entered by mistake – only the automatic monthly charges of its contract – can still be deleted.
  const ob2 = t.neuesObjekt({ bezeichnung: 'Versehen', art: 'miete', strasse: 'Irrweg 2', plz: '10115', ort: 'Berlin' });
  const e2 = t.save('einheiten', { objekt_id: ob2, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 40 });
  t.save('mietverhaeltnisse', { einheit_id: e2, person_id: t.save('personen', { anrede: 'Herr', vorname: 'V', nachname: 'Versehen' }), beginn: '2026-01-01', kaltmiete_ct: 40000 });
  gleich('B-29/F-027 Haus nur mit automatischen Monats-Sollstellungen bleibt löschbar',
    [r.prepare(`SELECT count(*) AS n FROM buchungen WHERE objekt_id = ? AND art = 'soll'`).get(ob2).n > 0, fehlerVon(() => t.remove('objekte', ob2)), r.prepare('SELECT count(*) AS n FROM objekte WHERE id = ?').get(ob2).n],
    [true, 'kein Fehler', 0]);
}

// ---------- B-29 (same cause): „Auszahlung buchen“ of a loan stays on screen and booked the full amount every time ----------
{
  const r = open(':memory:');
  const t = api(r);
  const { ob, bank } = mietshaus(t, { bezeichnung: 'Auszahlhaus' });
  const dl = t.darlehenSpeichern({ objekt_id: ob, bank: 'Testbank', betrag_ct: 10000000, zinssatz: 3, tilgung_satz: 2, erste_rate: '2026-01-30', auszahlung: '2026-01-02' });
  const dk = r.prepare('SELECT konto_id FROM darlehen WHERE id = ?').get(dl).konto_id;
  const g = t.darlehenAuszahlungBuchen(dl, bank);
  gleich('B-29 Auszahlung 100.000 € gebucht: Darlehenskonto −100.000 €', t.saldoBis(dk, '2026-12-31'), -10000000);
  // A second click: the debt doubled to 200,000 € (rest_ist in the Steckbrief), the bank showed 200,000 € received (F-029).
  gleich('B-29/F-029 zweite Auszahlung wird abgelehnt', /schon eine Auszahlung gebucht/.test(fehlerVon(() => t.darlehenAuszahlungBuchen(dl, bank))), true);
  gleich('B-29/F-029 Darlehenskonto bleibt bei −100.000 €', t.saldoBis(dk, '2026-12-31'), -10000000);
  // A cancelled payout (wrong bank account chosen) can be booked again; cancelled instalments do not count as payouts.
  const rate = t.darlehenRateBuchen(dl, bank, '2026-01-30', 41667);
  t.buchungStornieren(r.prepare('SELECT min(id) AS id FROM buchungen WHERE gruppe = ?').get(rate).id, '2026-01-31'); // the whole instalment (group)
  t.buchungStornieren(g, '2026-01-31');
  gleich('B-29/F-029 nach Storno lässt sich die Auszahlung wieder buchen', [fehlerVon(() => t.darlehenAuszahlungBuchen(dl, bank)), t.saldoBis(dk, '2026-12-31')], ['kein Fehler', -10000000]);
}

// ---------- B-08: deposit (§ 551 BGB) – at most three months' cold rent; recorded deposit payments are not lost ----------
{
  const r = open(':memory:');
  const t = api(r);
  const { ob } = mietshaus(t, { bezeichnung: 'Kautionshaus' });
  const frage = (fn) => { try { fn(); return null; } catch (e) { return e.code === 'RUECKFRAGE' ? 'rückfrage' : e.message; } };
  const w = t.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 60 });
  const g = t.save('einheiten', { objekt_id: ob, nr: 2, bezeichnung: 'Laden', art: 'Gewerbe', wohnflaeche: 80 });
  const p = t.save('personen', { anrede: 'Frau', vorname: 'K', nachname: 'Kaution' });
  kontextSetzen(r, { rueckfrage: '1' });
  // 600.00 € cold rent: 1,800.00 € is the limit (§ 551 Abs. 1 BGB) – one cent more is asked about, the limit itself not.
  let v;
  gleich('B-08 Kaution genau drei Kaltmieten: keine Rückfrage', frage(() => { v = t.save('mietverhaeltnisse', { einheit_id: w, person_id: p, beginn: '2026-01-01', kaltmiete_ct: 60000, kaution_ct: 180000 }); }), null);
  gleich('B-08 Kaution 1 Cent über drei Kaltmieten: Rückfrage', frage(() => t.save('mietverhaeltnisse', { id: v, kaution_ct: 180001 })), 'rückfrage');
  gleich('B-08 Kaltmiete gesenkt unter ein Drittel der Kaution: Rückfrage (Stand beim Speichern)', frage(() => t.save('mietverhaeltnisse', { id: v, kaltmiete_ct: 59999 })), 'rückfrage');
  // Commercial lease: § 551 does not apply (§ 578 BGB does not refer to it) – no question for six months' rent.
  gleich('B-08 Gewerbe: sechs Kaltmieten ohne Rückfrage', frage(() => t.save('mietverhaeltnisse', { einheit_id: g, person_id: p, beginn: '2026-01-01', kaltmiete_ct: 100000, kaution_ct: 600000 })), null);
  kontextSetzen(r, { rueckfrage: null });
  // The first of three instalments (§ 551 Abs. 2 BGB) is recorded. Deleting the contract (no payments in the books,
  // only the automatic charges) took the deposit and its payment with it – the tenant's 600.00 € left no trace (F-031).
  const k = t.kautionAnlegen(v);
  t.save('kautionsbewegungen', { kaution_id: k, datum: '2026-01-01', art: 'einzahlung', betrag_ct: 60000, text: '1. Rate' });
  const reste = () => r.prepare('SELECT count(*) AS n FROM kautionsbewegungen WHERE kaution_id = ?').get(k).n;
  gleich('B-08/F-031 Vertrag mit Kautionszahlung nicht löschbar', [/Kaution/.test(fehlerVon(() => t.remove('mietverhaeltnisse', v))), reste()], [true, 1]);
  gleich('B-08/F-031 Einheit mit Kautionszahlung nicht löschbar', [/Kaution/.test(fehlerVon(() => t.remove('einheiten', w))), reste()], [true, 1]);
  gleich('B-08/F-031 Haus mit Kautionszahlung nicht löschbar', [/Kaution/.test(fehlerVon(() => t.remove('objekte', ob))), reste()], [true, 1]);
  // A deposit only set up (no payment yet) does not hold a contract entered by mistake.
  const v2 = t.save('mietverhaeltnisse', { einheit_id: g, person_id: p, beginn: '2027-01-01', kaltmiete_ct: 100000 });
  t.kautionAnlegen(v2);
  gleich('B-08/F-031 Vertrag mit leerer Kaution bleibt löschbar', fehlerVon(() => t.remove('mietverhaeltnisse', v2)), 'kein Fehler');
}

// ---------- B-15: the two worlds (Privat, WEG) – a record of the other world is not reached by its number ----------
{
  const r = open(':memory:');
  const t = api(r);
  const { ob: privat } = mietshaus(t, { bezeichnung: 'Privathaus' });
  const weg = t.neuesObjekt({ bezeichnung: 'WEG-Haus', art: 'weg', strasse: 'Gemeinschaftsweg 1', plz: '10115', ort: 'Berlin' });
  const welt = (w) => kontextSetzen(r, { welt: w });
  const eintrag = (tabelle, id, aktion) => r.prepare('SELECT id FROM protokoll WHERE tabelle = ? AND datensatz = ? AND aktion = ? ORDER BY id DESC').get(tabelle, id, aktion)?.id;
  const anderWelt = (f) => /Welt Privat/.test(fehlerVon(f));
  const da = (tabelle, id) => r.prepare(`SELECT count(*) AS n FROM ${tabelle} WHERE id = ?`).get(id).n;
  welt('privat');
  const vg = t.save('vorgaenge', { objekt_id: privat, titel: 'Heizung privat' });
  const pj = t.save('projekte', { titel: 'Privates Projekt' });
  t.save('projekte', { id: pj, titel: 'Privates Projekt (geändert)' });
  const pj2 = t.save('projekte', { titel: 'Zweites privates Projekt' });
  const pp = t.save('projektposten', { projekt_id: pj, art: 'rechnung', titel: 'Material', betrag_ct: 10000 });
  welt('weg');
  // Opening, changing, deleting and undoing creation or change are refused from the WEG world (as documented).
  gleich('B-15 privater Vorgang aus WEG nicht zu öffnen', anderWelt(() => t.get('vorgaenge', vg)), true);
  gleich('B-15 … nicht zu ändern', anderWelt(() => t.save('vorgaenge', { id: vg, titel: 'x' })), true);
  gleich('B-15 … nicht zu löschen', anderWelt(() => t.remove('vorgaenge', vg)), true);
  gleich('B-15 Änderung eines privaten Projekts nicht über „Rückgängig“ zurückzunehmen', anderWelt(() => t.protokollRueckgaengig(eintrag('projekte', pj, 'geändert'))), true);
  gleich('B-15 Neuanlage eines privaten Projekts nicht über „Rückgängig“ zu löschen', [anderWelt(() => t.protokollRueckgaengig(eintrag('projekte', pj2, 'angelegt'))), da('projekte', pj2)], [true, 1]);
  gleich('B-15 WEG-Vorgang darf nicht an das Privathaus', /beiden Welten|Welt Privat/.test(fehlerVon(() => t.save('vorgaenge', { objekt_id: privat, titel: 'falsch' }))), true);
  // Deleted in the private world, the WEG world brought it back from the change log – the one path without the check.
  welt('privat');
  t.remove('projektposten', pp);
  t.remove('projekte', pj2);
  welt('weg');
  gleich('B-15/F-033 gelöschtes privates Projekt nicht aus der WEG-Welt wiederherstellbar', [anderWelt(() => t.protokollRueckgaengig(eintrag('projekte', pj2, 'gelöscht'))), da('projekte', pj2)], [true, 0]);
  gleich('B-15/F-033 gelöschter Posten eines privaten Projekts ebenso', [anderWelt(() => t.protokollRueckgaengig(eintrag('projektposten', pp, 'gelöscht'))), da('projektposten', pp)], [true, 0]);
  welt('privat');
  gleich('B-15/F-033 in der eigenen Welt geht das Wiederherstellen', [t.protokollRueckgaengig(eintrag('projekte', pj2, 'gelöscht')), t.protokollRueckgaengig(eintrag('projektposten', pp, 'gelöscht'))], ['wiederhergestellt', 'wiederhergestellt']);
  // A WEG project (no house) deleted and brought back – also in the WEG world – came back as a private one: the world
  // column is not among the form's columns that the restore writes (F-033).
  welt('weg');
  const wp = t.save('projekte', { titel: 'WEG-Büroumzug' });
  t.remove('projekte', wp);
  gleich('B-15/F-033 wiederhergestelltes WEG-Projekt bleibt in der WEG-Welt', [t.protokollRueckgaengig(eintrag('projekte', wp, 'gelöscht')), r.prepare('SELECT bereich FROM projekte WHERE id = ?').get(wp)?.bereich], ['wiederhergestellt', 'weg']);
  // A document deleted for good (trash emptied, file removed by the server) came back from the log without its file (F-034).
  welt('privat');
  const dok = t.save('dokumente', { objekt_id: privat, titel: 'Rechnung Heizung', datei: 'test-heizung.pdf', status: 'abgelegt' });
  t.dokumentLoeschen([dok]);
  gleich('B-15/F-034 endgültiges Löschen meldet die Datei zum Entfernen', t.dokumentEndgueltig([dok]), ['test-heizung.pdf']);
  gleich('B-15/F-034 endgültig gelöschtes Dokument nicht aus dem Protokoll zurückholbar', [/endgültig gelöscht/.test(fehlerVon(() => t.protokollRueckgaengig(eintrag('dokumente', dok, 'gelöscht')))), da('dokumente', dok)], [true, 0]);
  kontextSetzen(r, { welt: null });
  gleich('B-15 ohne Welt (Claude, Hintergrund) ist alles erreichbar', !!t.get('vorgaenge', vg) && !!t.get('projekte', pj2) && !!weg, true);
}

// ---------- B-11: default interest (§ 288 BGB) – edge cases with hand values ----------
// Base rates (§ 247 BGB) checked against public sources on 2026-12-02: 1.27 % from 1 Jan 2026, 1.52 % from 1 Jul 2026.
{
  const bz = require('../electron/basiszins.cjs');
  gleich('B-11 Basiszins 01.01.2026 = 1,27 %, 01.07.2026 = 1,52 %, 31.12.2022 = −0,88 %', [bz.basiszinsAm('2026-03-01'), bz.basiszinsAm('2026-07-01'), bz.basiszinsAm('2022-12-31')], [1.27, 1.52, -0.88]);
  // 1,000 € from 25 Jun to 5 Jul 2025 (both days included): 6 days at 2.27 + 5 = 7.27 %, 5 days at 1.27 + 5 = 6.27 %.
  // 100,000 × 7.27 % × 6/365 = 119.51 ct; × 6.27 % × 5/365 = 85.89 ct → 205 ct. Between businesses 11.27 % / 10.27 %:
  // 185.26 + 140.68 = 325.94 → 326 ct.
  gleich('B-11 Verbraucher über den Wechsel 1.7.2025', bz.verzugszins(100000, '2025-06-25', '2025-07-05', 5).ct, 205);
  gleich('B-11 Unternehmer (+9 Punkte, § 288 Abs. 2 BGB)', bz.verzugszins(100000, '2025-06-25', '2025-07-05', 9).ct, 326);
  // Negative base rate until 2022: 12 days at 4.12 % (135.45 ct) and 10 days at 6.62 % (181.37 ct) → 317 ct.
  gleich('B-11 negativer Basiszins bis 31.12.2022', bz.verzugszins(100000, '2022-12-20', '2023-01-10', 5).ct, 317);
  gleich('B-11 Stichtag vor Verzugsbeginn: kein Zins', [bz.verzugszins(100000, '2026-02-10', '2026-02-09', 5).ct, bz.verzugszins(100000, '2026-02-10', '2026-02-09', 5).tage], [0, 0]);
  // The year counts 365 days also in a leap year (as documented): 28 Feb – 1 Mar 2024 = 3 days at 8.62 % → 70.85 → 71 ct.
  gleich('B-11 Schaltjahr: 3 Tage, 365er-Jahr', bz.verzugszins(100000, '2024-02-28', '2024-03-01', 5).ct, 71);
}
{
  // Rent due by the 3rd working day (§ 556b Abs. 1 BGB, Saturday not counted). January 2026: 1 Jan holiday, Fri 2, Mon 5,
  // Tue 6 → due 6 Jan in Berlin; in Bavaria 6 Jan is a holiday → due Wed 7 Jan. Interest from the day after.
  for (const [land, faellig, tage] of [['BE', '2026-01-06', 25], ['BY', '2026-01-07', 24]]) {
    const r = open(':memory:');
    const t = api(r);
    const { ob } = mietshaus(t, { bezeichnung: `Zinshaus ${land}`, bundesland: land });
    t.setzeEinstellungen({ auto_soll_ab: '2026-01' }); // charges from January (automation started then)
    const e = t.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 50 });
    const v = t.save('mietverhaeltnisse', { einheit_id: e, person_id: t.save('personen', { anrede: 'Herr', vorname: 'Z', nachname: 'Zins' }), beginn: '2026-01-01', kaltmiete_ct: 50000 });
    const k = t.kontoVon('miete', v).id;
    const z = t.verzugszinsen(k, '2026-01-31');
    // 500 € × 6.27 % × 25/365 = 214.73 → 215 ct (Berlin); × 24/365 = 206.14 → 206 ct (Bavaria).
    gleich(`B-11 ${land}: fällig ${faellig}, ${tage} Zinstage, 6,27 %`, [z.posten.map((p) => [p.ab, p.tage, p.ct]), z.satz],
      [[[faellig.slice(0, 8) + String(Number(faellig.slice(8)) + 1).padStart(2, '0'), tage, Math.round(50000 * 0.0627 * tage / 365)]], 6.27]);
    if (land !== 'BE') continue;
    // A dunning fee bears no interest; a partial payment lowers the base from its day on (owner's decision on F-036, E-13):
    // 500 € × 6.27 % × 13/365 (7.–19.01.) = 111.66 → 112 ct, plus 300 € × 6.27 % × 12/365 (20.–31.01.) = 61.84 → 62 ct = 1.74 €.
    // Before the decision the 300 € open today counted for all 25 days: 1.29 €.
    const { kat, bank } = { kat: (x) => t.konten(ob).find((y) => y.kategorie === x)?.id, bank: t.konten(ob).find((y) => y.klasse === 'geld').id };
    t.buchen({ objekt_id: ob, datum: '2026-01-10', text: 'Mahngebühr', positionen: [{ soll_id: k, haben_id: kat('mahngebuehr'), betrag_ct: 500 }] });
    t.buchen({ objekt_id: ob, datum: '2026-01-20', text: 'Teilzahlung', positionen: [{ soll_id: bank, haben_id: k, betrag_ct: 20000 }] });
    const z2 = t.verzugszinsen(k, '2026-01-31');
    gleich('B-11/F-036 Mahngebühr ohne Zins, Miete abschnittsweise: 500 € 13 Tage + 300 € 12 Tage = 1,74 €', z2.posten.map((p) => [p.basis_ct, p.ct, p.tage]).sort((a, b) => a[0] - b[0]),
      [[0, 0, 0], [30000, 174, 25]]); // the fee: interest only from the 31st day (10.02.), none yet
    gleich('B-11/F-036 Abschnitte nennen Zeitraum, Betrag und Zins', z2.posten.find((p) => p.basis_ct === 30000).abschnitte.map((a) => [a.von, a.bis, a.basis_ct, a.ct]),
      [['2026-01-07', '2026-01-19', 50000, 112], ['2026-01-20', '2026-01-31', 30000, 62]]);
  }
  // Commercial unit: 9 points → 500 € × 10.27 % × 25/365 = 351.71 → 352 ct.
  const r = open(':memory:');
  const t = api(r);
  const { ob } = mietshaus(t, { bezeichnung: 'Ladenhaus' });
  t.setzeEinstellungen({ auto_soll_ab: '2026-01' });
  const e = t.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'Laden', art: 'Gewerbe', wohnflaeche: 80 });
  const v = t.save('mietverhaeltnisse', { einheit_id: e, person_id: t.save('personen', { anrede: 'Firma', nachname: 'Laden GmbH' }), beginn: '2026-01-01', kaltmiete_ct: 50000 });
  const z = t.verzugszinsen(t.kontoVon('miete', v).id, '2026-01-31');
  gleich('B-11 Gewerbe: 9 Punkte (10,27 %), 352 ct', [z.aufschlag, z.satz, z.posten.map((p) => p.ct)], [9, 10.27, [352]]);
}

// ---------- B-24: indexed and graduated rent (§§ 557a, 557b BGB), rent increase checks (§ 558) – edge cases ----------
// Index values here are invented test data, not the published consumer price index.
{
  const r = open(':memory:');
  const t = api(r);
  const { ob } = mietshaus(t, { bezeichnung: 'Indexhaus' });
  let nr = 0;
  const vertrag = (beginn, kalt, modell) => {
    const e = t.save('einheiten', { objekt_id: ob, nr: ++nr, bezeichnung: `W${nr}`, art: 'Wohnung', wohnflaeche: 60 });
    const v = t.save('mietverhaeltnisse', { einheit_id: e, person_id: t.save('personen', { anrede: 'Frau', vorname: 'I', nachname: `Index${nr}` }), beginn, kaltmiete_ct: kalt });
    if (modell) t.mietmodellSetzen(v, modell);
    return v;
  };
  const anpassung = (v, gueltig_ab, grund, kaltmiete_ct, index_monat = null) => t.save('anpassungen', { vertrag_typ: 'miete', vertrag_id: v, gueltig_ab, grund, kaltmiete_ct, index_monat });
  t.indexwerteSetzen([['2024-10', 117.0], ['2025-10', 120.0], ['2025-11', 120.3], ['2025-12', 118.8]]);
  const idx = { art: 'index', basis_monat: '2024-10' };
  // 800 € × 120.0 / 117.0 = 820.5128 → 820.51 €; one year since 1 Jan 2025, and received 10 Dec 2025 → from 1 Feb 2026.
  const v1 = vertrag('2025-01-01', 80000, idx);
  const a1 = t.indexBerechnung(v1, '2025-10', '2025-12-10');
  gleich('B-24 Index 117,0 → 120,0: 820,51 €, frühestens 01.02.2026', [a1.neue_miete_ct, a1.frueheste_wirkung], [82051, '2026-02-01']);
  // The index works both ways: 120.0 → 118.8 lowers 800 € by 1 % to 792 €.
  const v2 = vertrag('2025-01-01', 80000, { art: 'index', basis_monat: '2025-10' });
  gleich('B-24 Index fällt: Miete sinkt auf 792,00 €', [t.indexBerechnung(v2, '2025-12', '2026-01-10').neue_miete_ct, t.indexBerechnung(v2, '2025-12', '2026-01-10').erhoehung_ct], [79200, -800]);
  // A modernisation increase (§ 559) does not restart the year of § 557b Abs. 2.
  const v3 = vertrag('2025-01-01', 80000, idx);
  anpassung(v3, '2025-09-01', 'modernisierung', 85000);
  const a3 = t.indexBerechnung(v3, '2025-10', '2025-12-10');
  gleich('B-24 Modernisierung startet die Jahresfrist nicht neu', [a3.unveraendert_seit, a3.frueheste_wirkung], ['2025-01-01', '2026-02-01']);
  // The last adjustment is entered as soon as the letter is out – it applies from 1 Jan 2027, a month from now. A new
  // index value (120.3) then gave cockpit and automation „increase possible: +2.00 € from 1 Feb 2027“: the base index
  // of the coming adjustment with today's rent, and a year counted from before it (F-037). Right: 820.51 € × 120.3 /
  // 120.0 = 822.56 €, and not before 1 Jan 2028.
  const v4 = vertrag('2025-01-01', 80000, idx);
  anpassung(v4, '2027-01-01', 'index', 82051, '2025-10');
  const a4 = t.indexBerechnung(v4, '2025-11', '2026-11-20');
  gleich('B-24/F-037 nach einer schon eingetragenen, künftigen Indexanpassung', [a4.alte_miete_ct, a4.neue_miete_ct, a4.frueheste_wirkung], [82051, 82256, '2028-01-01']);
  // § 558 during an indexed rent: excluded (§ 557b Abs. 2 S. 3).
  gleich('B-24 Indexmiete sperrt § 558', t.mieterhoehungPruefen(v1, 90000, '2027-03-01', 20, '2026-12-15').modell_ok, false);
}
{
  const r = open(':memory:');
  const t = api(r);
  const { ob } = mietshaus(t, { bezeichnung: 'Kappungshaus' });
  const vertrag = (nr, kalt) => t.save('mietverhaeltnisse', { einheit_id: t.save('einheiten', { objekt_id: ob, nr, bezeichnung: `W${nr}`, art: 'Wohnung', wohnflaeche: 60 }),
    person_id: t.save('personen', { anrede: 'Herr', vorname: 'K', nachname: `Kappung${nr}` }), beginn: '2023-01-01', kaltmiete_ct: kalt });
  // 500 € and a 15 % cap: exactly 575.00 € (50,000 × 1.15 in floating point would be 57,499.99…). Received 15 Dec 2026:
  // effect from 1 Mar 2027 (third month), consent by 28 Feb 2027 (§ 558b).
  const v1 = vertrag(1, 50000);
  const p1 = t.mieterhoehungPruefen(v1, 57500, '2027-03-01', 15, '2026-12-15');
  gleich('B-24 § 558 Kappung 15 % auf 500 € = 575,00 € (zulässig), Fristen', [p1.grenze_ct, p1.kappung_ok, p1.frist_ok, p1.wirkung_frueh, p1.zustimmung_bis], [57500, true, true, '2027-03-01', '2027-02-28']);
  gleich('B-24 § 558 ein Cent über der Kappung', t.mieterhoehungPruefen(v1, 57501, '2027-03-01', 15, '2026-12-15').kappung_ok, false);
  // A modernisation surcharge within the three years stays outside the cap (§ 558 Abs. 3 S. 1): 600 € base → 720 € + 50 €.
  const v2 = vertrag(2, 60000);
  t.save('anpassungen', { vertrag_typ: 'miete', vertrag_id: v2, gueltig_ab: '2025-06-01', grund: 'modernisierung', kaltmiete_ct: 65000 });
  const p2 = t.mieterhoehungPruefen(v2, 77000, '2027-03-01', 20, '2026-12-15');
  gleich('B-24 § 558 Modernisierungszuschlag außerhalb der Kappung, zählt nicht für die 15 Monate', [p2.basis_ct, p2.zuschlaege_ct, p2.grenze_ct, p2.kappung_ok, p2.letzte_aenderung], [60000, 5000, 77000, true, '2023-01-01']);
}

// ---------------------------------------------------------------------------------------------------------------------
// B-25 GiroCode: payload as EPC069-12 version 002 prescribes it, the amount in the code is the amount the letter asks
// for, the payee is the holder of the house's account – for a WEG the community, not the manager (F-038) – and the
// operating-cost letter promises no refund of a credit that is set off against unpaid advance payments (F-040).
{
  const fs = require('fs'), path = require('path');
  const api = oberflaechenModul('src/api.ts', ['euro', 'datum', 'anrede', 'zahl', 'briefName', 'heute']);
  const dok = oberflaechenModul('src/dokument.ts', ['esc', 'absenderAus', 'zahlungsAbsender', 'briefAbsender', 'absaetze', 'tabelle', 'brief', 'bericht'],
    { briefName: api.briefName, call: async () => null, datum: api.datum, heute: () => '2026-12-02' });
  const gc = oberflaechenModul('src/girocode.ts', ['epcDaten', 'girocode'], { qrcode: require('qrcode-generator'), esc: dok.esc });
  const text = (html) => html.replace(/ /g, ' ').replace(/\s+/g, ' ');
  const IBAN_HAUS = 'DE12 3456 7890 1234 5678 90', IBAN_VERWALTER = 'DE99 9999 9999 9999 9999 99'; // invented, not valid
  // F-041 (owner's decision): a letter asking for money shows the house's account in the footer as well; other letters
  // the manager's; a house without its own account falls back to the manager's.
  {
    const e = { verwalter_name: 'Hausverwaltung Test', verwalter_iban: IBAN_VERWALTER };
    const weg = { art: 'weg', bezeichnung: 'WEG Teststraße 1', iban: IBAN_HAUS };
    gleich('B-25/F-041 Fußzeile: Zahlungsbrief Hauskonto (Inhaber WEG), sonst Verwalterkonto, Haus ohne Konto Verwalterkonto',
      [dok.briefAbsender?.(e, weg, true), dok.briefAbsender?.(e, weg, false), dok.briefAbsender?.(e, { art: 'miete' }, true)].map((a) => [a?.iban, a?.kontoinhaber ?? null]),
      [[IBAN_HAUS, 'WEG Teststraße 1'], [IBAN_VERWALTER, null], [IBAN_VERWALTER, null]]);
  }

  // Payload: eleven lines (BCD, version, UTF-8, SCT, BIC, name, IBAN, amount, purpose code, reference, text), IBAN and BIC
  // without spaces in capitals, amount with a point and two decimals, line breaks in the text become spaces.
  gleich('B-25 EPC-Nutzdaten Zeile für Zeile',
    gc.epcDaten({ name: 'WEG Teststraße 1', iban: 'de12 3456 7890 1234 5678 90', bic: 'test de ff xxx', betrag_ct: 123456, zweck: 'Konto 10001\r\nMahnung   Testhaus' }),
    ['BCD', '002', '1', 'SCT', 'TESTDEFFXXX', 'WEG Teststraße 1', 'DE12345678901234567890', 'EUR1234.56', '', '', 'Konto 10001 Mahnung Testhaus'].join('\n'));
  const epc = (x) => gc.epcDaten({ name: 'Hausverwaltung Test', iban: IBAN_HAUS, bic: null, betrag_ct: 100, zweck: 'Test', ...x });
  gleich('B-25 Betragsformat 1 ct, 10 ct, 1 €, Höchstbetrag 999.999.999,99 €', [1, 10, 100, 99999999999].map((ct) => epc({ betrag_ct: ct }).split('\n')[7]),
    ['EUR0.01', 'EUR0.10', 'EUR1.00', 'EUR999999999.99']);
  gleich('B-25 ohne BIC: Feld leer, elf Zeilen, keine Leerzeile am Ende', [epc().split('\n').length, epc().split('\n')[4], epc().endsWith('\n')], [11, '', false]);
  gleich('B-25 Name höchstens 70, Verwendungszweck höchstens 140 Zeichen',
    [epc({ name: 'A'.repeat(80) }).split('\n')[5].length, epc({ zweck: 'Z'.repeat(150) }).split('\n')[10].length], [70, 140]);
  const lang = epc({ name: 'Wohnungseigentümergemeinschaft Müllerstraße 12', betrag_ct: 99999999999,
    zweck: 'Betriebskostenabrechnung 2025 Wohnung 3. OG links Mehrfamilienhaus Müllerstraße 12–14 Grünwald' });
  gleich('B-25 lange, aber übliche Angaben bleiben unter 331 Byte (EPC-Grenze)', Buffer.byteLength(lang, 'utf8') <= 331, true);
  // F-039 (owner's decision: shorten byte-exact). Hand values: name 70 × „Ä“ = 140 byte; the other fields BCD, 002, 1,
  // SCT, (no BIC), IBAN 22, EUR1.00 7, two empty fields and 10 line breaks = 49 byte → 189 byte without the reference;
  // 331 − 189 = 142 byte = 71 × „Ü“ (2 byte each) instead of 140.
  const extrem = epc({ name: 'Ä'.repeat(70), zweck: 'Ü'.repeat(140) });
  gleich('B-25/F-039 Extremfall: Zweck byte-genau auf 71 × „Ü“ gekürzt, genau 331 Byte', [extrem.split('\n')[10], Buffer.byteLength(extrem, 'utf8')], ['Ü'.repeat(71), 331]);
  gleich('B-25/F-039 Kürzen trennt kein Zeichen (4-Byte-Emoji bleibt ganz oder fällt weg)', /\uFFFD/.test(epc({ name: 'Ä'.repeat(70), zweck: '😀'.repeat(60) })), false);

  // No code when there is nothing to pay, no account, or more than the standard allows.
  const a = { name: 'Hausverwaltung Test', iban: IBAN_HAUS };
  gleich('B-25 kein GiroCode bei 0, negativ, Bruchteil eines Cents, NaN, über dem Höchstbetrag, ohne IBAN',
    [...[0, -100, 0.5, NaN, 100000000000].map((ct) => gc.girocode(a, ct, 'x')), gc.girocode({ ...a, iban: '' }, 100, 'x')], ['', '', '', '', '', '']);
  gleich('B-25 Höchstbetrag bekommt einen Code', gc.girocode(a, 99999999999, 'x').startsWith('<div class="girocode"><svg'), true);
  gleich('B-25 Klartext unter dem Code: Empfänger, IBAN, Betrag', text(gc.girocode(a, 15000, 'Test')).includes('Hausverwaltung Test · IBAN DE12 3456 7890 1234 5678 90 · 150,00 €'), true);

  // F-038: the payee of a letter that asks for money of a house (dokument.ts zahlungsAbsender): the house's account; for
  // a WEG with its own account the community's name, so the bank's verification of payee (Art. 5c SEPA-VO) matches.
  const einst = { verwalter_name: 'Hausverwaltung Test', verwalter_strasse: 'Teststraße 9', verwalter_plz: '10115', verwalter_ort: 'Berlin',
    verwalter_iban: IBAN_VERWALTER, verwalter_bank: 'Testbank Verwalter', verwalter_bic: 'VERWDEFFXXX' };
  const weg = { art: 'weg', bezeichnung: 'WEG Teststraße 1', iban: IBAN_HAUS, bank: 'Testbank Haus', bic: 'HAUSDEFFXXX', zahlung_empfaenger: null };
  const za = (o) => { const x = dok.zahlungsAbsender(einst, o); return [x.iban, x.bank, x.kontoinhaber ?? null, x.name]; };
  gleich('F-038 WEG mit eigenem Konto: Hausgeldkonto, Kontoinhaber die WEG', za(weg), [IBAN_HAUS, 'Testbank Haus', 'WEG Teststraße 1', 'Hausverwaltung Test']);
  gleich('F-038 Mietshaus mit eigenem Konto: kein fremder Kontoinhaber', za({ ...weg, art: 'miete', bezeichnung: 'Testhaus' }), [IBAN_HAUS, 'Testbank Haus', null, 'Hausverwaltung Test']);
  gleich('F-038 Haus ohne Konto: Konto des Verwalters', za({ art: 'weg', bezeichnung: 'WEG ohne Konto' }), [IBAN_VERWALTER, 'Testbank Verwalter', null, 'Hausverwaltung Test']);
  gleich('F-038 eingetragener Zahlungsempfänger geht vor', za({ ...weg, zahlung_empfaenger: 'GdWE Teststraße 1' })[2], 'GdWE Teststraße 1');
  gleich('F-038 GiroCode einer Hausgeld-Mahnung nennt die WEG als Empfänger',
    text(gc.girocode(dok.zahlungsAbsender(einst, weg), 61500, 'Konto 10001 1. Mahnung WEG Teststraße 1')).includes('WEG Teststraße 1 · IBAN DE12 3456 7890 1234 5678 90 · 615,00 €'), true);
  // Every letter with a GiroCode takes its payee from zahlungsAbsender – none assembles it by hand.
  const src = path.join(__dirname, '..', 'src');
  const handgemacht = [];
  for (const d of fs.readdirSync(src, { recursive: true }).filter((d) => /\.tsx?$/.test(d) && d !== 'girocode.ts')) {
    const t = fs.readFileSync(path.join(src, d), 'utf8');
    for (const [, id, klammer] of t.matchAll(/girocode\(\s*([A-Za-z_$][\w$]*)(\()?/g)) {
      const ok = klammer ? id === 'zahlungsAbsender'
        : new RegExp(`const ${id} = zahlungsAbsender\\(`).test(t) || (d === 'abrechnungDocs.ts' && id === 'absender'); // parameter of nkBrief, checked below
      if (!ok) handgemacht.push(`${d}: girocode(${id}${klammer ?? ''}…`);
    }
  }
  gleich('F-038 jeder GiroCode zahlt an den Empfänger aus zahlungsAbsender', handgemacht, []);
  const nkSeite = fs.readFileSync(path.join(src, 'views', 'NkAbrechnung.tsx'), 'utf8');
  gleich('F-038 NK-Brief bekommt den Absender aus zahlungsAbsender', /const absender = zahlungsAbsender\(/.test(nkSeite) && /nkBrief\(a, e, absender,/.test(nkSeite), true);

  // Operating-cost letter: the code carries what the letter asks for. Costs 2,400 € against advance payments of
  // 1,800 € + 650 € → credit 50 €; with 200 € of the advance payments unpaid the tenant still owes 150 €.
  const haus = { art: 'miete', bezeichnung: 'Testhaus', iban: IBAN_HAUS, bank: 'Testbank Haus' };
  const codes = [];
  const { nkBrief } = oberflaechenModul('src/abrechnungDocs.ts', ['nkBrief'], { anrede: api.anrede, datum: api.datum, euro: api.euro, zahl: api.zahl,
    absaetze: dok.absaetze, bericht: dok.bericht, brief: dok.brief, esc: dok.esc, tabelle: dok.tabelle,
    girocode: (an, ct, z) => (codes.push(ct), gc.girocode(an, ct, z)) });
  const nk = (x, vzOffen = 0) => {
    codes.length = 0;
    const e = { segment: { von: '2025-01-01', bis: '2025-12-31', tage: 365, einheit: { bezeichnung: 'WE 1' }, vertrag: { id: 1 } }, bk_art: 'vorauszahlung',
      anteile: [], kosten_ct: 240000, umgelegt_ct: 240000, bk_vz_ct: 180000, hk_vz_ct: 65000, ergebnis_ct: -5000, ust_ct: 0, ust_satz: 0,
      ausgeschlossen_ct: 0, p35a: {}, heiz_ct: 0, ...x };
    const html = text(nkBrief({ posten: [], von: '2025-01-01', bis: '2025-12-31', frist: null }, e, dok.zahlungsAbsender(einst, haus), haus,
      { anrede: 'Herr', nachname: 'Test' }, null, vzOffen));
    return { html, codes: [...codes], qr: html.includes('class="girocode"') };
  };
  const g1 = nk({});
  gleich('B-25 NK Guthaben 50 € ohne offene Vorauszahlungen: Überweisung angekündigt, kein Code',
    [g1.html.includes('Guthaben von 50,00 €'), g1.html.includes('Wir überweisen Ihnen den Betrag'), g1.qr], [true, true, false]);
  const g2 = nk({}, 20000);
  gleich('F-040 NK Guthaben 50 €, 200 € Vorauszahlungen offen: keine Überweisung versprochen, Code über 150 €',
    [g2.html.includes('Wir überweisen Ihnen'), g2.html.includes('insgesamt sind damit noch <b>150,00 €</b> zu zahlen'), g2.codes, g2.html.includes('· 150,00 €')],
    [false, true, [15000], true]);
  const g3 = nk({}, 3000);
  gleich('F-040 NK Guthaben 50 €, 30 € Vorauszahlungen offen: 20 € verbleiben, keine Überweisung der 50 €, kein Code',
    [g3.html.includes('Wir überweisen Ihnen'), g3.html.includes('verbleibt ein Guthaben von <b>20,00 €</b>'), g3.qr], [false, true, false]);
  const n1 = nk({ ergebnis_ct: 12345 });
  gleich('B-25 NK Nachzahlung 123,45 €: Brief und Code gleich', [n1.html.includes('Nachzahlung von 123,45 €'), n1.codes, n1.html.includes('· 123,45 €')], [true, [12345], true]);
  // F-058 (owner's decision): the letter names the consequence of not paying, else default after 30 days needs a reminder.
  gleich('F-058 NK Nachzahlung: Verzugshinweis nach § 286 Abs. 3 BGB im Brief, beim Guthaben nicht',
    [n1.html.includes('geraten Sie auch ohne Mahnung in Verzug (§ 286 Abs. 3 BGB)'), g1.html.includes('ohne Mahnung in Verzug')], [true, false]);
  const n2 = nk({ ergebnis_ct: 10000 }, 20000);
  gleich('F-040 NK Nachzahlung 100 € und 200 € offene Vorauszahlungen: Zahlungsaufforderung und Code über 300 €',
    [n2.html.includes('Bitte überweisen Sie den Betrag innerhalb'), n2.html.includes('insgesamt sind damit noch <b>300,00 €</b> zu zahlen'), n2.codes], [false, true, [30000]]);
  const n3 = nk({ ergebnis_ct: 10000, ust_ct: 1900, ust_satz: 19 });
  gleich('B-25 NK Gewerbe 100 € netto + 19 % USt: Brief und Code 119,00 €', [n3.html.includes('Nachzahlung von 119,00 €'), n3.codes], [true, [11900]]);
  const n4 = nk({ ergebnis_ct: 0, ausgeschlossen_ct: 8000 });
  gleich('B-25 NK Abrechnungsfrist versäumt (§ 556 Abs. 3 S. 3 BGB): 80 € nicht verlangt, kein Code',
    [n4.html.includes('Rechnerisch ergäbe sich eine Nachzahlung von 80,00 €'), n4.qr], [true, false]);
  const n5 = nk({ ergebnis_ct: 0 }, 20000);
  gleich('F-040 NK ausgeglichen, 200 € offene Vorauszahlungen: Code über 200 €, nicht „Ihre Vorauszahlungen decken“',
    [n5.html.includes('Ihre Vorauszahlungen decken'), n5.codes], [false, [20000]]);
}

// ---------------------------------------------------------------------------------------------------------------------
// B-18 part months: moving in and out in mid-month. The owner's rule (PLAN.md 0.8/0.8.1): the month of moving in or
// out is charged in full; „folgemonat“ starts with the next month; „teilbetrag“ charges the days (each amount × days /
// days of the month) or an agreed amount split like the monthly amounts. Statements count the months charged, or the
// days lived there (bk_abrechnung 'wohntage'); two contracts charged for the same days split at the move-in day.
{
  const r = open(':memory:');
  const t = api(r);
  t.setzeEinstellungen({ auto_soll_ab: '2025-01' });
  const { ob } = mietshaus(t);
  const pers = (n) => t.save('personen', { anrede: 'Frau', vorname: 'T', nachname: n });
  const einheit = (o, nr) => t.save('einheiten', { objekt_id: o, nr, bezeichnung: `W${nr}`, art: 'Wohnung', wohnflaeche: 50 });
  const betrag = { kaltmiete_ct: 90000, bk_vz_ct: 15000, hk_vz_ct: 8000 };
  const vertrag = (nr, x) => t.save('mietverhaeltnisse', { einheit_id: einheit(ob, nr), person_id: pers(`M${nr}`), ...betrag, ...x });
  // Charges of a month by category, with their texts.
  const soll = (v, monat) => {
    const z = r.prepare(`SELECT b.datum, b.text, b.betrag_ct, k.kategorie FROM buchungen b JOIN konten k ON k.id = b.haben_id
      WHERE b.soll_id = ? AND b.art = 'soll' AND b.monat = ?`).all(t.kontoVon('miete', v).id, monat);
    return { ct: Object.fromEntries(z.map((x) => [x.kategorie, x.betrag_ct])), datum: [...new Set(z.map((x) => x.datum))], texte: z.map((x) => x.text) };
  };

  // Moving in on Sunday 15.03.2026, by days: 17 of 31 days. 900 € × 17/31 = 493.548… → 493.55 €; 150 € → 82.258… →
  // 82.26 €; 80 € → 43.870… → 43.87 €. April in full, due on Tuesday 7.4. (Good Friday 3.4. and Easter Monday 6.4.
  // are holidays, Saturday does not count, § 556b BGB).
  const vA = vertrag(1, { beginn: '2026-03-15', teilmonat_beginn: 'teilbetrag' });
  const a3 = soll(vA, '2026-03'), a4 = soll(vA, '2026-04');
  gleich('B-18 Einzug 15.03. anteilig: 17/31 je Betrag, Tage im Text', [a3.ct, a3.texte.every((x) => x.endsWith('(15.03.–31.03.)'))],
    [{ miete: 49355, bk: 8226, hk: 4387 }, true]);
  gleich('B-18 Folgemonat voll, fällig am 3. Werktag nach Ostern', [a4.ct, a4.datum], [{ miete: 90000, bk: 15000, hk: 8000 }, ['2026-04-07']]);
  // Moving out on 20.03.2026 by days: 20/31. 900 € → 580.645… → 580.65 €; 150 € → 96.774… → 96.77 €; 80 € → 51.612… → 51.61 €.
  const vB = vertrag(2, { beginn: '2025-01-01', ende: '2026-03-20', teilmonat_ende: 'teilbetrag' });
  gleich('B-18 Auszug 20.03. anteilig: 20/31, danach kein Soll', [soll(vB, '2026-03').ct, soll(vB, '2026-04').texte.length],
    [{ miete: 58065, bk: 9677, hk: 5161 }, 0]);
  // In and out in the same month (10.–25.04.2026): 16 of 30 days. 900 € → 480 €; 150 € → 80 €; 80 € → 42.666… → 42.67 €.
  const vC = vertrag(3, { beginn: '2026-04-10', ende: '2026-04-25', teilmonat_beginn: 'teilbetrag', teilmonat_ende: 'teilbetrag' });
  const c4 = soll(vC, '2026-04');
  // Due date (owner's decision on F-042, E-13): the 3rd working day from moving in – Fri 10.04. (1), Sat not counted,
  // Mon 13.04. (2), Tue 14.04. (3). Before the decision it was the move-in day itself.
  gleich('B-18/F-042 Ein- und Auszug im selben Monat: 16/30, fällig am 3. Werktag ab Einzug', [c4.ct, c4.texte[0].endsWith('(10.04.–25.04.)'), c4.datum, soll(vC, '2026-05').texte.length],
    [{ miete: 48000, bk: 8000, hk: 4267 }, true, ['2026-04-14'], 0]);
  // Moving in on Sunday 15.03.2026: Mon 16. (1), Tue 17. (2), Wed 18. (3) – not the Sunday itself.
  gleich('F-042 Einzug Sonntag 15.03.: erste Miete fällig Mittwoch 18.03.', a3.datum, ['2026-03-18']);
  // Moving in on Wed 30.12.2026: 30. (1), 31. (2), 1.1. holiday, Sat 2.1. not counted, Mon 4.1.2027 (3) – kept within
  // December (31.12.) so the December advance payments stay in the 2026 statement (F-043 caution).
  const vJ = vertrag(9, { beginn: '2026-12-30', teilmonat_beginn: 'teilbetrag' });
  gleich('F-042 Einzug 30.12.: Fälligkeit bleibt im Dezember (31.12.), nicht im Folgejahr', soll(vJ, '2026-12').datum, ['2026-12-31']);
  // F-043 (E-13): rent runs by calendar month; contracts made by the app outside the form (acceptance of an applicant,
  // Claude's action) charge the part month by default, and a running contract still counted from move-in gets a note.
  {
    const ez = einheit(ob, 43);
    t.angebotSpeichern(ez, { kaltmiete_ct: 60000, bk_vz_ct: 12000, hk_vz_ct: 8000, kaution_ct: 180000, frei_ab: '2026-10-20' });
    const zr = t.zusage(t.save('interessenten', { einheit_id: ez, name: 'Test Neu' }), '2026-10-20');
    const zv = t.get('mietverhaeltnisse', zr.vertrag_id);
    gleich('F-043 Zusage ohne Vormieter: Ein- und Auszugsmonat anteilig', [zv.teilmonat_beginn, zv.teilmonat_ende, zv.mietmonat_ab], ['teilbetrag', 'teilbetrag', 'erster']);
    const { AKTIONEN } = require('../electron/claudeAktionen.cjs');
    const text = AKTIONEN.mietvertrag_anlegen.ausfuehren(t, { einheit_id: einheit(ob, 44), person_id: pers('C44'), beginn: '2026-10-20', kaltmiete_eur: 500, mietmonat_ab: 'einzug' });
    const cv = t.get('mietverhaeltnisse', Number(/id (\d+)/.exec(text)[1]));
    gleich('F-043 Claude-Aktion: anteilig, Mietmonat nach Kalender (auch wenn „einzug“ übergeben wird)', [cv.teilmonat_beginn, cv.teilmonat_ende, cv.mietmonat_ab], ['teilbetrag', 'teilbetrag', 'erster']);
    const alt = vertrag(45, { beginn: '2026-05-15', mietmonat_ab: 'einzug' });
    gleich('F-043 Prüfbericht nennt Vertrag mit Mietmonat ab Einzug', t.pruefbericht().punkte.filter((x) => x.schluessel.startsWith('mietmonat-einzug:')).map((x) => x.schluessel), [`mietmonat-einzug:${alt}`]);
  }
  // Agreed amount 500 € for the month of moving in, split like the monthly amounts (1,130 € in all): rent 500 × 900/1,130
  // = 398.230… → 398.23 €, operating costs 500 × 150/1,130 = 66.371… → 66.37 €, heating takes the rest 35.40 €.
  const vD = vertrag(4, { beginn: '2026-05-20', teilmonat_beginn: 'teilbetrag', teilbetrag_beginn_ct: 50000 });
  const d5 = soll(vD, '2026-05');
  gleich('B-18 vereinbarter Teilbetrag 500 € wie die Monatsbeträge geteilt, Summe genau', [d5.ct, Object.values(d5.ct).reduce((s, x) => s + x, 0)],
    [{ miete: 39823, bk: 6637, hk: 3540 }, 50000]);
  // Default: the month of moving in in full; „folgemonat“: none for March, April first.
  gleich('B-18 Standard: Einzugsmonat voll', soll(vertrag(5, { beginn: '2026-03-15' }), '2026-03').ct, { miete: 90000, bk: 15000, hk: 8000 });
  const vF = vertrag(6, { beginn: '2026-03-15', teilmonat_beginn: 'folgemonat' });
  gleich('B-18 „ab Folgemonat“: kein März, April voll', [soll(vF, '2026-03').texte.length, soll(vF, '2026-04').ct], [0, { miete: 90000, bk: 15000, hk: 8000 }]);

  // Statement 2025 of a second house, three flats of 50 m², land tax 10,950 € by area (each flat 3,650 € a year, area ×
  // days, every share a whole number of cents):
  // W1 tenant change in mid-month, both full months (out 15.6., in 16.6.): 1.1.–15.6. = 166 days → 1,660 €, 16.6.–31.12.
  //    = 199 days → 1,990 €. Advance payments charged: Jan–Jun 6 × 150 € = 900 €, Jun–Dec 7 × 150 € = 1,050 €.
  // W2 moving in 15.3. with a full month: counts from 1.3. (306 days → 3,060 €), vacancy 1.1.–28.2. (59 days → 590 €);
  //    advance payments Mar–Dec 10 × 150 € = 1,500 €.
  // W3 the same, settled by the days lived there: from 15.3. (292 days → 2,920 €), vacancy 1.1.–14.3. (73 days → 730 €).
  const h2 = mietshaus(t, { bezeichnung: 'Wechselhaus' });
  const [w1, w2, w3] = [1, 2, 3].map((nr) => einheit(h2.ob, nr));
  const nkVertrag = (e, n, x) => t.save('mietverhaeltnisse', { einheit_id: e, person_id: pers(n), kaltmiete_ct: 50000, bk_vz_ct: 15000, ...x });
  const vAlt = nkVertrag(w1, 'Alt', { beginn: '2024-01-01', ende: '2025-06-15' });
  const vNeu = nkVertrag(w1, 'Neu', { beginn: '2025-06-16' });
  const vVoll = nkVertrag(w2, 'Voll', { beginn: '2025-03-15' });
  const vTage = nkVertrag(w3, 'Tage', { beginn: '2025-03-15', bk_abrechnung: 'wohntage' });
  const flaeche = t.schluessel(h2.ob).find((k) => k.typ === 'flaeche').id;
  t.save('konten', { id: h2.kat('bk01'), schluessel_id: flaeche, umlagefaehig: 1 });
  t.buchen({ objekt_id: h2.ob, datum: '2025-05-05', text: 'Grundsteuer 2025', positionen: [{ soll_id: h2.kat('bk01'), haben_id: h2.bank, betrag_ct: 1095000 }] });
  const nk = t.nkAbrechnung(h2.ob, '2025-01-01', '2025-12-31', { heizung: 'ohne' });
  const zeile = (pred) => nk.ergebnisse.filter(pred).map((x) => [x.segment.von, x.segment.tage, x.kosten_ct, x.bk_vz_ct, x.ergebnis_ct]);
  const von = (v) => (x) => x.segment.vertrag?.id === v;
  gleich('B-18 NK Mieterwechsel 15./16.06., beide voller Juni: geteilt am Einzugstag',
    [...zeile(von(vAlt)), ...zeile(von(vNeu))], [['2025-01-01', 166, 166000, 90000, 76000], ['2025-06-16', 199, 199000, 105000, 94000]]);
  gleich('B-18 NK Einzug 15.03. mit vollem März: ab 01.03., Leerstand 01.01.–28.02.',
    [...zeile(von(vVoll)), ...zeile((x) => x.segment.einheit.id === w2 && !x.segment.vertrag).map((z) => z.slice(0, 3))],
    [['2025-03-01', 306, 306000, 150000, 156000], ['2025-01-01', 59, 59000]]);
  gleich('B-18 NK nach Wohntagen: ab 15.03., Leerstand bis 14.03.',
    [...zeile(von(vTage)), ...zeile((x) => x.segment.einheit.id === w3 && !x.segment.vertrag).map((z) => z.slice(0, 3))],
    [['2025-03-15', 292, 292000, 150000, 142000], ['2025-01-01', 73, 73000]]);
  const tageJe = [w1, w2, w3].map((w) => nk.ergebnisse.filter((x) => x.segment.einheit.id === w).reduce((s, x) => s + x.segment.tage, 0));
  gleich('B-18 NK jede Wohnung lückenlos 365 Tage, Summe der Anteile = 10.950 €', [tageJe, nk.ergebnisse.reduce((s, x) => s + x.kosten_ct, 0)], [[365, 365, 365], 1095000]);
}

// ---------------------------------------------------------------------------------------------------------------------
// B-22 large holdings: nearly every balance, open-item and statement query asks per booking whether it was cancelled
// (NOT EXISTS … storno_von = b.id). Without an index that is a scan of all bookings for every booking – quadratic: with
// 20 tenancies over ten years (10,540 bookings) the house tiles took 19.7 s, the open items of one house 9.9 s (F-044).
{
  const r = open(':memory:');
  const plan = (sql) => r.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map((x) => x.detail).join(' | ');
  gleich('F-044 Index auf buchungen.storno_von angelegt',
    r.prepare(`SELECT count(*) AS n FROM sqlite_master WHERE type = 'index' AND tbl_name = 'buchungen' AND sql LIKE '%(storno_von)%'`).get().n, 1);
  // The two forms the code uses: „not cancelled“ (open items, balances, statements) and „was cancelled“ (charges).
  const nicht = plan(`SELECT b.id FROM buchungen b WHERE b.soll_id = 1 AND NOT EXISTS (SELECT 1 FROM buchungen sx WHERE sx.storno_von = b.id AND sx.datum <= '2026-12-31')`);
  const doch = plan(`SELECT b.*, EXISTS (SELECT 1 FROM buchungen x WHERE x.storno_von = b.id) AS storniert FROM buchungen b WHERE b.soll_id = 1 AND b.art = 'soll'`);
  gleich('F-044 Storno-Prüfung sucht über den Index, statt alle Buchungen zu durchlaufen',
    [/SEARCH sx USING (COVERING )?INDEX \w+ \(storno_von=\?\)/.test(nicht), /SEARCH x USING (COVERING )?INDEX \w+ \(storno_von=\?\)/.test(doch), /SCAN (sx|x)\b/.test(nicht + doch)],
    [true, true, false]);
}
// Same cause elsewhere (F-046): journal, account statement and the per-unit evaluations look up the receipt and the
// project item of every booking (dokumente.buchung_id, projektposten.buchung_id). With 3,000 receipts the journal of
// one house over all years took 1.4 s instead of 11 ms. The check takes the queries the program really runs.
{
  const r = open(':memory:');
  const orig = r.prepare.bind(r);
  const gelaufen = [];
  r.prepare = (sql) => { gelaufen.push(sql); return orig(sql); };
  const t = api(r);
  const { ob, bank } = mietshaus(t);
  const k = t.save('konten', { objekt_id: ob, nr: 18000, bezeichnung: 'Testkonto', klasse: 'person' });
  gelaufen.length = 0;
  t.buchungen(ob, { von: '2025-01-01', bis: '2025-12-31' });
  t.kontoauszug(k, '2025-01-01', '2025-12-31');
  const scans = [...new Set(gelaufen)].filter((s) => /FROM buchungen b/.test(s))
    .flatMap((s) => orig(`EXPLAIN QUERY PLAN ${s}`).all().map((x) => x.detail)).filter((d) => /^SCAN (d|pp)\b/.test(d));
  gleich('F-046 Journal und Kontoauszug: Beleg und Projektposten je Buchung über Index, kein SCAN', scans, []);
  gleich('F-046 Indizes auf dokumente.buchung_id und projektposten.buchung_id',
    ['dokumente', 'projektposten'].map((tab) => r.prepare(`SELECT count(*) AS n FROM sqlite_master WHERE type = 'index' AND tbl_name = ? AND sql LIKE '%(buchung_id)%'`).get(tab).n), [1, 1]);
  void bank;
}

// ---------------------------------------------------------------------------------------------------------------------
// B-28 sessions of the server (server/auth.cjs): log out, sliding expiry of 30 days, deactivation, password changes,
// role changes at once, and links for a new password that end when the password is set otherwise (F-047).
// Passwords here are invented test values.
{
  const r = open(':memory:');
  const authModul = require('../server/auth.cjs');
  const auth = authModul(() => r);
  const alt = (token, tage) => r.prepare('UPDATE sitzungen SET zuletzt = ? WHERE token_hash = ?').run(new Date(Date.now() - tage * 864e5).toISOString(), authModul.sha(token));
  const chef = auth.anlegen({ login: 'chef', name: 'Chef Test', passwort: 'testpasswort-chef' });
  const ben = auth.anlegen({ login: 'ben', name: 'Ben Test', passwort: 'testpasswort-ben1' });
  gleich('B-28 erster Benutzer ist Verwalter, zweiter nicht', [auth.benutzer(chef).verwalter, auth.benutzer(ben).verwalter], [true, false]);

  const s1 = auth.sitzungAnlegen(ben, 'Testgerät A');
  const ok1 = auth.sitzung(s1)?.id === ben;
  auth.sitzungBeenden(s1);
  gleich('B-28 Sitzung gilt, nach dem Abmelden nicht mehr', [ok1, auth.sitzung(s1)], [true, null]);
  // Sliding expiry: 29 days without use still valid (and renewed by the use), 31 days not.
  const s2 = auth.sitzungAnlegen(ben), s3 = auth.sitzungAnlegen(ben);
  alt(s2, 29); alt(s3, 31);
  gleich('B-28 nach 29 Tagen ohne Nutzung gültig und verlängert, nach 31 Tagen abgelaufen',
    [auth.sitzung(s2)?.id, auth.sitzung(s3), r.prepare('SELECT zuletzt FROM sitzungen WHERE token_hash = ?').get(authModul.sha(s2)).zuletzt > new Date(Date.now() - 864e5).toISOString()],
    [ben, null, true]);
  // Own password change: the other devices are signed out, this one stays.
  const hier = auth.sitzungAnlegen(ben, 'hier'), dort = auth.sitzungAnlegen(ben, 'dort');
  gleich('B-28 falsches bisheriges Passwort abgelehnt', /stimmt nicht/.test(fehlerVon(() => auth.passwortAendern(ben, 'falsch-falsch', 'testpasswort-ben2', hier))), true);
  auth.passwortAendern(ben, 'testpasswort-ben1', 'testpasswort-ben2', hier);
  gleich('B-28 eigenes Passwort geändert: dieses Gerät bleibt, andere abgemeldet, altes Passwort ungültig',
    [auth.sitzung(hier)?.id, auth.sitzung(dort), auth.anmelden('ben', 'testpasswort-ben1'), auth.anmelden('ben', 'testpasswort-ben2')?.id], [ben, null, null, ben]);
  // Role change takes effect in the running session: the user is read anew on every request.
  auth.aendern(ben, { verwalter: true });
  gleich('B-28 Rolle wirkt sofort in der laufenden Sitzung', auth.sitzung(hier)?.verwalter, true);
  auth.aendern(ben, { verwalter: false });
  gleich('B-28 Rolle entzogen wirkt sofort', auth.sitzung(hier)?.verwalter, false);
  // Deactivated: signed out everywhere, no login, and reactivating does not revive the old sessions.
  auth.aendern(ben, { aktiv: false });
  const nachSperre = [auth.sitzung(hier), auth.anmelden('ben', 'testpasswort-ben2')];
  auth.aendern(ben, { aktiv: true });
  gleich('B-28 gesperrt: keine Sitzung, keine Anmeldung; entsperrt: alte Sitzung bleibt ungültig', [...nachSperre, auth.sitzung(hier)], [null, null, null]);
  gleich('B-28 der letzte aktive Verwalter kann sich nicht selbst sperren oder entrechten',
    [/Verwalter muss bleiben/.test(fehlerVon(() => auth.aendern(chef, { aktiv: false }))), /Verwalter muss bleiben/.test(fehlerVon(() => auth.aendern(chef, { verwalter: false })))], [true, true]);
  // A link for a new password (invitation, „Passwort vergessen?“) works once; a new link ends the old one.
  const l1 = auth.einladungErneuern(ben), l2 = auth.einladungErneuern(ben);
  gleich('B-28 neuer Link ersetzt den alten', [auth.einladungPruefen(l1.token), auth.einladungPruefen(l2.token)?.login], [null, 'ben']);
  // F-047: the Verwalter sets a new password directly (e.g. told on the phone): the open link and the request must end,
  // like they do when the user changes the password himself – else whoever holds the link (an old e-mail) can still
  // take over the account within its 14 days.
  r.prepare(`UPDATE benutzer SET passwort_anfrage = '2026-12-01T10:00:00.000Z' WHERE id = ?`).run(ben);
  auth.aendern(ben, { passwort: 'testpasswort-ben3' });
  gleich('F-047 Passwort vom Verwalter gesetzt: offener Link ungültig, Anfrage erledigt, neues Passwort gilt',
    [auth.einladungPruefen(l2.token), /abgelaufen oder wurde schon benutzt/.test(fehlerVon(() => auth.einladungEinloesen(l2.token, 'testpasswort-fremd'))),
      auth.liste().find((b) => b.id === ben).passwort_anfrage, auth.anmelden('ben', 'testpasswort-ben3')?.id], [null, true, null, ben]);
  // A used link cannot be used twice; redeeming it signs out all sessions of the user.
  const l3 = auth.einladungErneuern(ben), s4 = auth.sitzungAnlegen(ben);
  auth.einladungEinloesen(l3.token, 'testpasswort-ben4');
  gleich('B-28 Link einmal einlösbar, meldet alle Geräte ab', [auth.sitzung(s4), /abgelaufen/.test(fehlerVon(() => auth.einladungEinloesen(l3.token, 'testpasswort-ben5')))], [null, true]);
  // Ending a session by its id: a user only his own, the Verwalter any.
  const fremd = auth.sitzungAnlegen(chef), eigen = auth.sitzungAnlegen(ben);
  const idVon = (tok) => authModul.sha(tok).slice(0, 16);
  auth.sitzungBeendenId(idVon(fremd), ben);
  auth.sitzungBeendenId(idVon(eigen), ben);
  gleich('B-28 Benutzer beendet nur eigene Sitzungen', [auth.sitzung(fremd)?.id, auth.sitzung(eigen)], [chef, null]);
  // Only the hash of a token is stored, never the token.
  gleich('B-28 nur der Hash der Sitzung steht in der Datenbank', r.prepare('SELECT count(*) AS n FROM sitzungen WHERE token_hash = ?').get(fremd).n, 0);
}

// ---------- Runde 2 · Stichtage: Schaltjahr, Monatsende, Jahresfristen quer über die Rechenkerne ----------
// Hand values. CO2KostAufG § 5 Abs. 1 (read 2026-12-02 on gesetze-im-internet.de): the kg CO2 per m² and year are
// rounded to one decimal before the step is looked up (S. 3), and only a period under one year is converted (S. 4) –
// a leap year of 366 days is a full year.
{
  const r = open(':memory:');
  const t = api(r);
  const h = mietshaus(t, { bezeichnung: 'Stichtaghaus' });
  const pers = (n) => t.save('personen', { anrede: 'Frau', vorname: 'S', nachname: n });
  const [s1, s2] = [1, 2].map((nr) => t.save('einheiten', { objekt_id: h.ob, nr, bezeichnung: `S${nr}`, art: 'Wohnung', wohnflaeche: 50 }));
  [s1, s2].forEach((e, i) => t.save('mietverhaeltnisse', { einheit_id: e, person_id: pers(`Stich${i + 1}`), beginn: '2022-01-01', kaltmiete_ct: 50000, bk_vz_ct: 10000 }));
  const co2 = (von, bis, kg) => {
    const c = t.nkAbrechnung(h.ob, von, bis, { heizung: 'ohne', co2_kg: kg, co2_kosten_ct: 100000 }).co2;
    return [c.kg_pro_qm, c.stufe_prozent];
  };
  // 100 m²: 1,196 kg = 11.96 → 12.0 kg/m²·a → step "12 to < 17" → landlord 10 %; 1,195 kg = 11.95 → 12.0 (half up);
  // 1,194 kg = 11.94 → 11.9 → 0 %.
  gleich('R2-S CO₂-Wert auf eine Nachkommastelle gerundet, dann eingestuft (§ 5 Abs. 1 S. 3 CO2KostAufG)',
    [co2('2025-01-01', '2025-12-31', 1196), co2('2025-01-01', '2025-12-31', 1195), co2('2025-01-01', '2025-12-31', 1194)],
    [[12, 10], [12, 10], [11.9, 0]]);
  // 2024 has 366 days and is one year: 1,200 kg → 12.0 → 10 % (not × 365 / 366 = 11.97 → 0 %); 01.07.2023–30.06.2024
  // (366 days, with 29.02.) likewise: 1,700 kg → 17.0 → 20 %.
  gleich('R2-S CO₂ im Schaltjahr nicht umgerechnet (§ 5 Abs. 1 S. 4 CO2KostAufG: nur unter einem Jahr)',
    [co2('2024-01-01', '2024-12-31', 1200), co2('2023-07-01', '2024-06-30', 1700)], [[12, 10], [17, 20]]);
  // Under one year (181 days) unchanged until the owner decides (F-053): converted to the year by days, not rounded –
  // 600 kg → 6.0 × 365 / 181 = 12.0994 → 10 %; 594 kg → 11.9785 → 0 %.
  const kurz = (kg) => { const [w, p] = co2('2025-01-01', '2025-06-30', kg); return [+w.toFixed(4), p]; };
  gleich('R2-S CO₂ bei einem Zeitraum unter einem Jahr unverändert (Methode offen, F-053)', [kurz(600), kurz(594)], [[12.0994, 10], [11.9785, 0]]);

  // § 556 Abs. 3 S. 1 BGB: at most twelve months. 01.01.2025–01.01.2026 is twelve months and a day although it has only
  // 366 days; 01.03.2023–29.02.2024 is exactly twelve months with 366 days.
  const zuLang = (von, bis) => t.nkPruefung(h.ob, von, bis, { heizung: 'ohne' }).punkte
    .some((p) => p.stufe === 'fehler' && /länger als zwölf Monate/.test(p.text));
  gleich('R2-S Abrechnungszeitraum über zwölf Monate erkannt, auch mit nur 366 Tagen (§ 556 Abs. 3 S. 1 BGB)',
    [zuLang('2025-01-01', '2026-01-01'), zuLang('2023-03-01', '2024-03-01'), zuLang('2024-01-01', '2024-12-31'),
      zuLang('2023-03-01', '2024-02-29'), zuLang('2024-03-01', '2025-02-28'), zuLang('2025-07-01', '2026-06-30')],
    [true, true, false, false, false, false]);

  // § 6 Abs. 1 Nr. 1a EStG: the three years after a purchase on 29.02.2020 end on 28.02.2023 (§ 108 AO, § 188 Abs. 2, 3
  // BGB: the day with the same number is missing, so the month's last day). An invoice of 01.03.2023 is outside.
  const k = t.neuesObjekt({ bezeichnung: 'Schaltjahrkauf', art: 'miete', strasse: 'Teststraße 2', plz: '10115', ort: 'Berlin',
    kaufpreis_ct: 20000000, kaufdatum: '2020-02-29', gebaeudeanteil: 100, afa_satz: 2 });
  t.save('einheiten', { objekt_id: k, nr: 1, bezeichnung: 'K1', art: 'Wohnung', wohnflaeche: 80 });
  const kk = t.konten(k);
  const ih = kk.find((x) => x.kategorie === 'instandhaltung').id, bankK = kk.find((x) => x.klasse === 'geld').id;
  t.buchen({ objekt_id: k, datum: '2023-02-28', text: 'Malerarbeiten', positionen: [{ soll_id: ih, haben_id: bankK, betrag_ct: 119000 }] });
  t.buchen({ objekt_id: k, datum: '2023-03-01', text: 'Dachreparatur', positionen: [{ soll_id: ih, haben_id: bankK, betrag_ct: 238000 }] });
  const an = t.anschaffungsnah(k, true)[0];
  gleich('R2-S 15-%-Grenze: drei Jahre ab Kauf am 29.02.2020 enden am 28.02.2023 (Rechnung vom 01.03.2023 zählt nicht)',
    [an.frist, an.summe_brutto_ct, an.summe_netto_ct], ['2023-02-28', 119000, 100000]);
}

// Same cause as F-050: the 60 € per flat and year for the fibre fee (§ 2 Nr. 15 c BetrKV, § 72 TKG) apply to a leap
// year unchanged – 2 flats × 60.10 € in 2024 exceed it (before: × 365 / 366 = 59.94 € passed); 2 × 60.00 € in 2025 not.
{
  const r = open(':memory:');
  const t = api(r);
  const h = mietshaus(t, { bezeichnung: 'Glasfaserhaus' });
  const pers = (n) => t.save('personen', { anrede: 'Frau', vorname: 'G', nachname: n });
  [1, 2].forEach((nr) => {
    const e = t.save('einheiten', { objekt_id: h.ob, nr, bezeichnung: `G${nr}`, art: 'Wohnung', wohnflaeche: 60 });
    t.save('mietverhaeltnisse', { einheit_id: e, person_id: pers(`Glas${nr}`), beginn: '2022-01-01', kaltmiete_ct: 50000, bk_vz_ct: 10000 });
  });
  t.buchen({ objekt_id: h.ob, datum: '2024-06-03', text: 'Glasfaser 2024', positionen: [{ soll_id: h.kat('bk15c'), haben_id: h.bank, betrag_ct: 12020 }] });
  t.buchen({ objekt_id: h.ob, datum: '2025-06-03', text: 'Glasfaser 2025', positionen: [{ soll_id: h.kat('bk15c'), haben_id: h.bank, betrag_ct: 12000 }] });
  const glas = (von, bis) => t.nkPruefung(h.ob, von, bis, { heizung: 'ohne' }).punkte.filter((p) => /Glasfaser/.test(p.text)).map((p) => p.stufe);
  gleich('R2-S Glasfaser-Höchstbetrag 60 € je Wohnung und Jahr gilt auch im Schaltjahr (§ 72 TKG)',
    [glas('2024-01-01', '2024-12-31'), glas('2025-01-01', '2025-12-31')], [['fehler'], ['info']]);
}

// ---------- Runde 2 · Rollen quer: private Finanzen zweier Benutzer, sensible Tabellen, Claude-Werkzeuge ----------
// The server puts the signed-in user's id in front of every fin… call (server.cjs aufrufen); the functions themselves must
// then keep each user's rows to that user – also when B passes A's row ids. Invented data only.
{
  const r = open(':memory:');
  const t = api(r);
  const A = 1, B = 2;
  const kA = t.finKontoSpeichern(A, { name: 'A-Giro', anfang_ct: 100000 });
  const katA = t.finKategorieSpeichern(A, { name: 'A-Lebensmittel', art: 'ausgabe' });
  const bA = t.finBuchungSpeichern(A, { konto_id: kA, datum: '2026-11-02', betrag_ct: -5000, empfaenger: 'A-Laden', kategorie_id: katA });
  const dA = t.finDauerSpeichern(A, { konto_id: kA, empfaenger: 'A-Vermieter', betrag_ct: -80000, naechste: '2026-12-01' });
  t.finBudgetSetzen(A, katA, 30000);
  const kB = t.finKontoSpeichern(B, { name: 'B-Giro' });
  const katB = t.finKategorieSpeichern(B, { name: 'B-Kategorie', art: 'ausgabe' });
  const stand = () => JSON.stringify(['fin_konten', 'fin_kategorien', 'fin_buchungen', 'fin_dauer', 'fin_budgets']
    .map((tab) => r.prepare(`SELECT * FROM ${tab} WHERE benutzer = ? ORDER BY 1, 2`).all(A)));
  const vorher = stand();
  const versuche = {
    'Konto ändern': () => t.finKontoSpeichern(B, { id: kA, name: 'gekapert' }),
    'Konto löschen': () => t.finKontoLoeschen(B, kA),
    'Konto abgleichen': () => t.finAbgleich(B, kA, { bank_saldo_ct: 1, ausgleichen: true }),
    'Konto-Prognose lesen': () => t.finKontoPrognose(B, kA),
    'Tilgungsplan lesen': () => t.finTilgungsplan(B, kA),
    'in A-Konto buchen': () => t.finBuchungSpeichern(B, { konto_id: kA, datum: '2026-11-03', betrag_ct: -1, empfaenger: 'B in A' }),
    'A-Kategorie benutzen': () => t.finBuchungSpeichern(B, { konto_id: kB, datum: '2026-11-03', betrag_ct: -1, empfaenger: 'B', kategorie_id: katA }),
    'Umbuchung auf A-Konto': () => t.finBuchungSpeichern(B, { konto_id: kB, gegenkonto_id: kA, datum: '2026-11-03', betrag_ct: -1 }),
    'Buchung ändern': () => t.finBuchungSpeichern(B, { id: bA, konto_id: kB, datum: '2026-11-03', betrag_ct: -1 }),
    'Buchung löschen': () => t.finBuchungLoeschen(B, bA),
    'Buchung aufteilen': () => t.finBuchungTeilen(B, bA, [{ betrag_ct: -2500 }, { betrag_ct: -2500 }]),
    'Kategorie ändern': () => t.finKategorieSpeichern(B, { id: katA, name: 'x', art: 'ausgabe' }),
    'Kategorie löschen': () => t.finKategorieLoeschen(B, katA),
    'Budget setzen': () => t.finBudgetSetzen(B, katA, 1),
    'Dauerauftrag löschen': () => t.finDauerLoeschen(B, dA),
    'Dauerauftrag buchen': () => t.finDauerBuchen(B, dA),
    'Dauerauftrag-Verlauf lesen': () => t.finDauerVerlauf(B, dA),
    'Dauerauftrag auf A-Gegenkonto': () => t.finDauerSpeichern(B, { konto_id: kB, gegenkonto_id: kA, empfaenger: 'x', betrag_ct: -1, naechste: '2026-12-01' }),
    'Import in A-Konto': () => t.finImport(B, kA, [{ datum: '2026-11-04', betrag_ct: -1, empfaenger: 'Import in A' }]),
    'Buchung übergeben': () => t.finUebergeben(B, bA, { ziel: 'projekt', projekt_id: 1 }),
  };
  const durch = Object.entries(versuche).filter(([, f]) => fehlerVon(f) === 'kein Fehler').map(([name]) => name);
  // Calls that take lists or filter quietly: no error, but no effect on A's rows and nothing of A in the answer.
  const leise = [t.finKategorisieren(B, [bA], katB), t.finGesehen(B, [bA]), t.finBuchungen(B, { konto_id: kA }).length, t.finKonten(B).filter((k) => k.id === kA).length];
  gleich('R2-R Private Finanzen: B kommt mit A-Kennungen an nichts von A (20 Versuche)', durch, []);
  gleich('R2-R Private Finanzen: Sammelaufrufe von B ändern und zeigen nichts von A', [leise.map((x) => (typeof x === 'object' ? x?.changes ?? x : x)), stand() === vorher], [[0, 0, 0, 0], true]);

  // The generic table functions (save, remove, liste, get – any signed-in user via /api/call) know no table with logins,
  // sessions, settings, the change log or anyone's private finances.
  const sensibel = ['benutzer', 'sitzungen', 'passkeys', 'einstellungen', 'protokoll', 'mitteilungen', 'rueckmeldungen', 'push_abos', 'fin_konten', 'fin_buchungen', 'fin_kategorien', 'fin_dauer'];
  const offen = sensibel.filter((tab) => [() => t.liste(tab), () => t.get(tab, 1), () => t.save(tab, { id: 1 }), () => t.remove(tab, 1)]
    .some((f) => !/Unbekannte Tabelle/.test(fehlerVon(f))));
  gleich('R2-R Allgemeine Tabellenaufrufe verweigern Zugänge, Einstellungen, Protokoll und private Finanzen', offen, []);

  // Claude's tools reach the business functions directly, past the Verwalter checks of server.cjs aufrufen(): none of them
  // may call a function those checks (or the per-user id) protect.
  const quelle = require('fs').readFileSync(require('path').join(__dirname, '../electron/mcpWerkzeuge.cjs'), 'utf8');
  const geschuetzt = [...quelle.matchAll(/\bdb\.([a-zA-Z]+)\(/g)].map((m) => m[1])
    .filter((fn) => /^(remove|rueckgaengig|protokollRueckgaengig|setzeEinstellungen|anonymisieren|papierkorbLeeren|dokumentEndgueltig)$|^(fin|benutzer|sicherung|mitteilung|rueckmeldung)/.test(fn));
  gleich('R2-R Claude-Werkzeuge rufen keine Verwalter- oder benutzereigenen Funktionen auf', [...new Set(geschuetzt)], []);
}

// ---------- Runde 2 · Mutationsprüfung: Grenzwerte, an denen absichtlich eingebaute Fehler unbemerkt blieben ----------
// Each check kills a mutation that survived the first run (E-09); the mutation is named in brackets. Hand values; norms read
// 2026-12-02 on gesetze-im-internet.de: §§ 286, 288, 555c, 556, 556d, 558, 559, 559b BGB, § 7 HeizkostenV.
{
  const r = open(':memory:');
  const t = api(r);
  const { ob, bank, kat } = mietshaus(t, { bezeichnung: 'Grenzhaus' });
  const vertrag = (nr, qm, beginn, kalt) => t.save('mietverhaeltnisse', { einheit_id: t.save('einheiten', { objekt_id: ob, nr, bezeichnung: `G${nr}`, art: 'Wohnung', wohnflaeche: qm }),
    person_id: t.save('personen', { anrede: 'Frau', vorname: 'G', nachname: `Grenze${nr}` }), beginn, kaltmiete_ct: kalt });
  // § 558 Abs. 3: 115 % of 500.50 € = 575.575 € – 575.58 € would exceed it, so the cap is 575.57 € (rounded down).
  const v1 = vertrag(1, 50, '2022-01-01', 50050);
  const k1 = (ct) => t.mieterhoehungPruefen(v1, ct, '2026-07-01', 15, '2026-04-15');
  gleich('R2-M Kappungsgrenze 15 % abgerundet: 575,57 € zulässig, 575,58 € nicht (§ 558 Abs. 3 BGB) [floor → round]',
    [k1(57557).grenze_ct, k1(57557).kappung_ok, k1(57558).kappung_ok], [57557, true, false]);
  // The three years count back from the effect (01.07.2026 → 01.07.2023): the rent then was 400 €; the increase of
  // 15.07.2023 to 450 € lies inside the three years → cap 120 % of 400 € = 480 €, not of 450 €.
  const v2 = vertrag(2, 50, '2020-01-01', 40000);
  t.save('anpassungen', { vertrag_typ: 'miete', vertrag_id: v2, gueltig_ab: '2023-07-15', grund: 'erhoehung', kaltmiete_ct: 45000 });
  const k2 = (ct) => t.mieterhoehungPruefen(v2, ct, '2026-07-01', 20, '2026-04-15');
  gleich('R2-M Kappungsgrenze: Basis ist die Miete drei Jahre vor Wirksamwerden (§ 558 Abs. 3 BGB) [36 → 35 Monate]',
    [k2(48000).basis_ct, k2(48000).grenze_ct, k2(48000).kappung_ok, k2(48001).kappung_ok], [40000, 48000, true, false]);
  // § 559 Abs. 3a: at most 3 €/m² within six years, 2 €/m² only if the rent was *below* 7 €/m². 490 € for 70 m² is exactly
  // 7.00 €/m² → 3 €/m² × 70 m² = 210 €.
  const v3 = vertrag(3, 70, '2020-01-01', 49000);
  const m3 = (ct, ank = '2026-01-01') => t.modernisierungPruefen(v3, ct, '2026-07-01', '2026-03-15', ank, '2026-04-01', 10000);
  gleich('R2-M Modernisierung bei genau 7,00 €/m²: Grenze 3 €/m² (§ 559 Abs. 3a S. 2 BGB „weniger als 7 Euro“) [< → <=]', [m3(55000).satz, m3(55000).grenze_ct], [3, 21000]);
  // § 559b Abs. 2 S. 2 Nr. 2: announced +100 €; +110 € is not *more* than 10 % above it, +110.01 € is → six months later.
  gleich('R2-M Modernisierung: mehr als 10 % über der Ankündigung verschiebt um sechs Monate (§ 559b Abs. 2 S. 2 Nr. 2 BGB) [1,1 → 1,2]',
    [m3(60000).mehr_als_angekuendigt, m3(60000).verlaengert, m3(60001).mehr_als_angekuendigt, m3(60001).verlaengert], [false, false, true, true]);
  // § 555c Abs. 1: notice at the latest three months before the works (01.04.2026 → by 01.01.2026); 15.01.2026 is late,
  // so the increase applies six months later (§ 559b Abs. 2 S. 2 Nr. 1).
  gleich('R2-M Modernisierung: Ankündigung spätestens drei Monate vor Beginn (§ 555c Abs. 1 BGB) [3 → 2 Monate]',
    [m3(55000, '2026-01-01').ankuendigung_frist_ok, m3(55000, '2026-01-15').ankuendigung_frist_ok, m3(55000, '2026-01-15').verlaengert], [true, false, true]);
  // § 559 Abs. 3a S. 1: an earlier modernisation increase within the six years before the effect counts (15.07.2020 +60 €):
  // 3 €/m² × 60 m² = 180 € minus 60 € = 120 €.
  const v4 = vertrag(4, 60, '2018-01-01', 60000);
  t.save('anpassungen', { vertrag_typ: 'miete', vertrag_id: v4, gueltig_ab: '2020-07-15', grund: 'modernisierung', kaltmiete_ct: 66000 });
  const m4 = t.modernisierungPruefen(v4, 70000, '2026-07-01', '2026-03-15', '2026-01-01', '2026-04-01', null);
  gleich('R2-M Modernisierung: frühere Erhöhung innerhalb von sechs Jahren zählt (§ 559 Abs. 3a S. 1 BGB) [72 → 71 Monate]', [m4.frueher_ct, m4.grenze_ct], [6000, 12000]);
  // Another charge (back payment of a statement) bears interest from the 31st day after its posting – the payment period of
  // the letters (§ 286 Abs. 3 BGB: 30 days): 10.01.2026 → 10.02.2026; up to 01.03.2026 = 20 days;
  // 100 € × 6.27 % × 20/365 = 34.36 → 34 ct.
  const k5 = t.kontoVon('miete', vertrag(5, 50, '2026-01-01', 50000)).id;
  t.buchen({ objekt_id: ob, datum: '2026-01-10', text: 'Nachzahlung NK 2025', positionen: [{ soll_id: k5, haben_id: kat('nk_ergebnis'), betrag_ct: 10000 }] });
  gleich('R2-M Zinsen auf eine Nachzahlung ab dem 31. Tag nach Buchung: 20 Tage, 34 ct (§§ 286 Abs. 3, 288 Abs. 1 BGB) [31 → 30 Tage]',
    t.verzugszinsen(k5, '2026-03-01').posten.filter((p) => /Nachzahlung/.test(p.text)).map((p) => [p.ab, p.tage, p.ct]), [['2026-02-10', 20, 34]]);
  // Cost jump hint (economic efficiency, § 556 Abs. 3 S. 1 BGB; the program's thresholds: more than 10 % and more than 50 €):
  // property tax 1,000 € → 1,150 € is flagged, insurance 1,000 € → 1,100 € (exactly +10 %) is not.
  const flaeche = t.schluessel(ob).find((k) => k.typ === 'flaeche').id;
  for (const [kategorie, vorher, jetzt] of [['bk01', 100000, 115000], ['bk13', 100000, 110000]]) {
    t.save('konten', { id: kat(kategorie), schluessel_id: flaeche, umlagefaehig: 1 });
    t.buchen({ objekt_id: ob, datum: '2024-05-05', text: `${kategorie} 2024`, positionen: [{ soll_id: kat(kategorie), haben_id: bank, betrag_ct: vorher }] });
    t.buchen({ objekt_id: ob, datum: '2025-05-05', text: `${kategorie} 2025`, positionen: [{ soll_id: kat(kategorie), haben_id: bank, betrag_ct: jetzt }] });
  }
  const gestiegen = t.nkPruefung(ob, '2025-01-01', '2025-12-31', { heizung: 'ohne' }).punkte
    .filter((p) => /gegenüber dem Vorjahr um \d+ % gestiegen/.test(p.text)).map((p) => p.text.match(/„([^“]+)“/)?.[1]);
  gleich('R2-M Hinweis Kostensprung erst über 10 % (Grundsteuer +15 % ja, Versicherung genau +10 % nein) [1,1 → 1,2]',
    gestiegen, [t.konten(ob).find((x) => x.kategorie === 'bk01').bezeichnung]);
  // § 556 Abs. 3 S. 2 BGB: the statement must arrive by the end of the twelfth month – on the last day it is still in time.
  const { nkFrist } = require('../electron/buchhaltung.cjs');
  const heute = require('../electron/zeit.cjs').heute();
  const minus = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) - n * 864e5).toISOString().slice(0, 10);
  const abgelaufen = (frist) => {
    let bis = null;
    for (let n = 360; n <= 372 && !bis; n++) if (nkFrist(minus(frist, n)) === frist) bis = minus(frist, n);
    return bis && t.nkAbrechnung(ob, minus(bis, 364), bis, { heizung: 'ohne' }).frist.abgelaufen;
  };
  gleich('R2-M Abrechnungsfrist: am letzten Tag noch rechtzeitig, am Tag danach abgelaufen (§ 556 Abs. 3 S. 2 BGB) [> → >=]',
    [abgelaufen(heute), abgelaufen(minus(heute, 1))], [false, true]);
  // § 556d Abs. 1 BGB: at most 10 % above the local comparative rent. 6.25 €/m² × 32.16 m² = 201.00 € → 221.10 € exactly;
  // in floating point 625 × 32.16 × 1.1 = 22109.99… gave 221.09 € (F-057).
  const ob2 = t.neuesObjekt({ bezeichnung: 'Bremsgrenzhaus', art: 'miete', strasse: 'Bremsweg 2', plz: '10115', ort: 'Berlin', mietpreisbremse: 1, vergleichsmiete_ct: 625 });
  const wb = t.save('einheiten', { objekt_id: ob2, nr: 1, bezeichnung: 'B1', art: 'Wohnung', wohnflaeche: 32.16 });
  const mb = (ct) => t.mietpreisbremse(wb, ct, '2026-08-01');
  gleich('R2-M Mietpreisbremse: Grenze genau 110 % (221,10 €), genau die Grenze ist zulässig (§ 556d Abs. 1 BGB, F-057)', [mb(22110).grenze_ct, mb(22110).ok, mb(22111).ok], [22110, true, false]);
}
{
  // § 7 Abs. 1 S. 1 HeizkostenV: at least 50 %, at most 70 % of the heating costs by consumption.
  const r = open(':memory:');
  const t = api(r);
  const { ob, bank, kat } = mietshaus(t, { bezeichnung: 'Heizgrenzhaus' });
  const e = t.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'H1', art: 'Wohnung', wohnflaeche: 60 });
  t.save('mietverhaeltnisse', { einheit_id: e, person_id: t.save('personen', { anrede: 'Frau', vorname: 'H', nachname: 'Heizgrenze' }), beginn: '2024-01-01', kaltmiete_ct: 60000, hk_vz_ct: 15000 });
  t.buchen({ objekt_id: ob, datum: '2025-02-01', text: 'Heizöl', positionen: [{ soll_id: kat('bk04'), haben_id: bank, betrag_ct: 300000 }] });
  const anteilFehler = (p) => t.nkPruefung(ob, '2025-01-01', '2025-12-31', { heizung: 'intern', verbrauchsanteil: p }).punkte.some((x) => /Verbrauchsanteil der Heizkosten beträgt/.test(x.text));
  gleich('R2-M Heizkosten: 50 % und 70 % nach Verbrauch zulässig, 49 % und 71 % nicht (§ 7 Abs. 1 HeizkostenV) [< 50 → <= 50]', [49, 50, 70, 71].map(anteilFehler), [true, false, false, true]);
}

{
  // Mutation check, second run (E-09): the year of an indexed rent, WEG majorities and the rounding of WEG heating costs.
  // Norms read 2026-12-02 on gesetze-im-internet.de: § 557b BGB, §§ 21, 23, 25 WEG, § 7 HeizkostenV.
  const r = open(':memory:');
  const t = api(r);
  const { ob } = mietshaus(t, { bezeichnung: 'Indexgrenzhaus' });
  t.indexwerteSetzen([['2024-10', 117.0], ['2025-10', 120.0]]);
  const vi = t.save('mietverhaeltnisse', { einheit_id: t.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'I1', art: 'Wohnung', wohnflaeche: 60 }),
    person_id: t.save('personen', { anrede: 'Frau', vorname: 'I', nachname: 'Indexgrenze' }), beginn: '2025-07-15', kaltmiete_ct: 80000 });
  t.mietmodellSetzen(vi, { art: 'index', basis_monat: '2024-10' });
  // 800 € × 120.0 / 117.0 = 820.51 €. Unchanged for at least one year since 15.07.2025 → from 15.07.2026, i.e. from the
  // start of August; receipt on 10.01.2026 alone would allow 01.03.2026 (§ 557b Abs. 3 S. 3). The later date counts.
  const ai = t.indexBerechnung(vi, '2025-10', '2026-01-10');
  gleich('R2-M Indexmiete: ein Jahr unverändert seit 15.07.2025 → frühestens 01.08.2026 (§ 557b Abs. 2 BGB) [12 → 11 Monate]', [ai.neue_miete_ct, ai.frueheste_wirkung], [82051, '2026-08-01']);
  const ow = t.neuesObjekt({ bezeichnung: 'WEG Grenzen', art: 'weg', strasse: 'Grenzweg 3', plz: '10115', ort: 'Berlin' });
  const einheiten = [], eig = [['A', 500], ['B', 250], ['C', 250]].map(([n, mea], i) => {
    const e = t.save('einheiten', { objekt_id: ow, nr: i + 1, bezeichnung: `E${n}`, art: 'Wohnung', wohnflaeche: 60, mea });
    einheiten.push(e);
    const p = t.save('personen', { anrede: 'Frau', vorname: 'E', nachname: `Eigner${n}` });
    t.save('eigentum', { einheit_id: e, person_id: p, beginn: '2020-01-01', hausgeld_ct: 20000 });
    return p;
  });
  const vs = t.save('versammlungen', { objekt_id: ow, datum: '2026-11-10', art: 'ordentlich', ort: 'Saal' });
  const top = (mehrheit, x = {}) => t.save('tops', { versammlung_id: vs, nr: 1, titel: 'Probe', beschlussvorschlag: 'Probe', abstimmungsart: 'kopf', mehrheit, ...x });
  // § 21 Abs. 2 S. 1 Nr. 1 WEG: more than two thirds of the votes cast and more than half of all shares. A (500 of 1,000 MEA)
  // yes, B and C abstain: 1 of 1 vote cast, but exactly half of the shares → the costs fall only on A (§ 21 Abs. 3).
  const t1 = top('doppelt');
  t.topStimmenSpeichern(t1, 'kopf', [{ person_id: eig[0], wahl: 'ja' }, { person_id: eig[1], wahl: 'enthaltung' }, { person_id: eig[2], wahl: 'enthaltung' }]);
  const e1 = t.topBeschliessen(t1);
  const text1 = r.prepare('SELECT text FROM beschluesse WHERE objekt_id = ? ORDER BY id DESC LIMIT 1').get(ow)?.text ?? '';
  gleich('R2-M Doppelt qualifiziert: genau die Hälfte der MEA reicht nicht – Kosten nur Zustimmende (§ 21 Abs. 2 S. 1 Nr. 1 WEG) [> → >=]',
    [e1, /nur die Eigentümer, die zugestimmt/.test(text1)], ['angenommen', true]);
  // § 23 Abs. 1a WEG: „mit mindestens drei Vierteln der abgegebenen Stimmen“ – 750 : 250 MEA is exactly three quarters.
  gleich('R2-M Drei Viertel: 750 zu 250 MEA angenommen, 500 zu 250 abgelehnt (§ 23 Abs. 1a WEG „mindestens“) [>= → >]',
    [t.topBeschliessen(top('dreiviertel', { abstimmungsart: 'mea', ja: 750, nein: 250, enthaltung: 0 })), t.topBeschliessen(top('dreiviertel', { abstimmungsart: 'mea', ja: 500, nein: 250, enthaltung: 0 }))],
    ['angenommen', 'abgelehnt']);
  // § 25 Abs. 1 WEG: „die Mehrheit der abgegebenen Stimmen“ – a tie (500 : 500 MEA) is no majority.
  gleich('R2-M Einfache Mehrheit: Stimmengleichheit ist abgelehnt (§ 25 Abs. 1 WEG) [> → >=]', t.topBeschliessen(top('einfach', { abstimmungsart: 'mea', ja: 500, nein: 500, enthaltung: 0 })), 'abgelehnt');
  // Heating costs between owners (§ 7 Abs. 1 HeizkostenV) are rounded like the tenants' statement: 70 % of 1,000.01 € =
  // 700.007 € → 700.01 € by consumption, 300.00 € by area.
  t.save('umlageschluessel', { objekt_id: ow, bezeichnung: 'Wärme', einheit: 'kWh', typ: 'zaehler', zaehler_art: 'waerme' });
  const zs = einheiten.map((e, i) => t.save('zaehler', { objekt_id: ow, einheit_id: e, art: 'waerme', nummer: `WG${i + 1}`, einheit: 'kWh', faktor: 1 }));
  t.ablesung('2024-12-31', Object.fromEntries(zs.map((z) => [z, 0])));
  t.ablesung('2025-12-31', Object.fromEntries(zs.map((z, i) => [z, [3000, 1000, 1000][i]])));
  const kw = Object.fromEntries(t.konten(ow).map((k) => [k.nr, k.id]));
  const bankW = t.konten(ow).find((k) => k.klasse === 'geld' && k.kategorie !== 'ruecklage').id;
  t.buchen({ objekt_id: ow, datum: '2025-02-01', text: 'Fernwärme', positionen: [{ soll_id: kw[41000], haben_id: bankW, betrag_ct: 100001 }] });
  const pw = t.wegAbrechnung(ow, '2025-01-01', '2025-12-31').posten;
  gleich('R2-M WEG-Heizkosten: 70 % von 1.000,01 € = 700,01 € nach Verbrauch, 300,00 € nach Fläche (§ 7 Abs. 1 HeizkostenV) [round → floor]',
    ['Verbrauchskosten', 'Grundkosten'].map((s) => pw.find((p) => p.label.includes(s))?.gesamt_ct), [70001, 30000]);
}

// ---------- R2-W: re-check of open findings – two links across the world boundary (F-059, F-060) ----------
{
  // PLAN.md 0.28.0: „Linking records of both worlds is refused always (cases, documents … uploads)“.
  const r = open(':memory:');
  const t = api(r);
  const welt = (w) => kontextSetzen(r, { welt: w });
  const spalte = (id, k) => r.prepare(`SELECT ${k} AS x FROM dokumente WHERE id = ?`).get(id).x;
  welt('privat');
  const P = t.neuesObjekt({ bezeichnung: 'Privathaus Grenze', art: 'miete', strasse: 'Privatweg 1', plz: '10115', ort: 'Berlin' });
  const D = t.save('dokumente', { objekt_id: P, titel: 'Kontoauszug privat', datei: 'grenze-privat.pdf', status: 'abgelegt' });
  welt('weg');
  const W = t.neuesObjekt({ bezeichnung: 'WEG-Haus Grenze', art: 'weg', strasse: 'Gemeinschaftsweg 1', plz: '10115', ort: 'Berlin' });
  const b = t.begehungNeu({ objekt_id: W, datum: '2026-12-01' });
  const vorgaenge = () => r.prepare('SELECT count(*) AS n FROM vorgaenge').get().n;
  const vorher = vorgaenge();
  gleich('R2-W/F-060 Begehungsmangel hängt kein Dokument der Welt Privat an einen WEG-Vorgang (und legt keinen an)',
    [/beiden Welten/.test(fehlerVon(() => t.begehungMangel(b, 0, { text: 'Riss im Putz', foto_ids: [D] }))), spalte(D, 'vorgang_id'), vorgaenge() - vorher],
    [true, null, 0]);
  const F0 = t.save('dokumente', { objekt_id: W, titel: 'Foto Riss', datei: 'grenze-riss.jpg', typ: 'Foto', status: 'abgelegt' });
  const v = t.begehungMangel(b, 0, { text: 'Riss im Putz', foto_ids: [F0] });
  gleich('R2-W/F-060 … das Foto des eigenen Hauses kommt weiter an den Vorgang', spalte(F0, 'vorgang_id'), v);
  // Position of a photo: the WEG house at the spot, the private house 2 km to the north. The analysis runs in the
  // background without a world (server: SYSTEM), so only the document's own world can decide.
  r.prepare('UPDATE objekte SET breite = ?, laenge = ? WHERE id = ?').run(52.5200, 13.4050, W);
  r.prepare('UPDATE objekte SET breite = ?, laenge = ? WHERE id = ?').run(52.5380, 13.4050, P);
  const foto = (w, n) => { welt(w); return t.dokumentNeu({ titel: `IMG_000${n}`, name: `IMG_000${n}.jpg`, datei: `grenze-img${n}.jpg`, groesse: 1000, typ: 'Foto' }).id; };
  const F1 = foto('privat', 1), F2 = foto('weg', 2), F3 = foto('privat', 3);
  kontextSetzen(r, { welt: null });
  t.analyseSpeichern(F1, '', 1, 0, null, null, { aufnahme: null, standort: { lat: 52.52001, lon: 13.40501 } }); // ≈ 1.3 m from the WEG house
  t.analyseSpeichern(F2, '', 1, 0, null, null, { aufnahme: null, standort: { lat: 52.52001, lon: 13.40501 } });
  t.analyseSpeichern(F3, '', 1, 0, null, null, { aufnahme: null, standort: { lat: 52.53801, lon: 13.40501 } }); // ≈ 1.3 m from the private house
  gleich('R2-W/F-059 Foto aus der Welt Privat neben dem WEG-Haus bleibt im Postfach; aus der Welt WEG kommt es an das Haus; neben dem Privathaus an dieses',
    [spalte(F1, 'objekt_id'), spalte(F2, 'objekt_id'), spalte(F3, 'objekt_id')], [null, W, P]);
}

{
  // R2-W/F-060, same cause elsewhere: four more functions that write a document link without the world check
  // (belegBuchen shows the intended pattern: wl.gleich before linking).
  const r = open(':memory:');
  const t = api(r);
  const welt = (w) => kontextSetzen(r, { welt: w });
  const grenze = (f) => /beiden Welten/.test(fehlerVon(f));
  welt('privat');
  const P = t.neuesObjekt({ bezeichnung: 'Privathaus Grenze 2', art: 'miete', strasse: 'Privatweg 2', plz: '10115', ort: 'Berlin' });
  const [D1, D2, D3, D4] = [1, 2, 3, 4].map((n) => t.save('dokumente', { objekt_id: P, titel: `Privat ${n}`, datei: `grenze2-${n}.pdf`, status: 'abgelegt', typ: 'Rechnung', betrag_ct: 5000 }));
  welt('weg');
  const W = t.neuesObjekt({ bezeichnung: 'WEG-Haus Grenze 2', art: 'weg', strasse: 'Gemeinschaftsweg 2', plz: '10115', ort: 'Berlin' });
  const pf = t.save('pflichten', { objekt_id: W, art: 'eigene', titel: 'Dachrinne', intervall_monate: 12, naechste: '2026-12-31', vorlauf_tage: 30, aktiv: 1 });
  const ko = t.konten(W);
  const bank = ko.find((k) => k.klasse === 'geld' && k.kategorie !== 'ruecklage').id, kosten = ko.find((k) => k.nr === 41000).id;
  const z = t.save('zaehler', { objekt_id: W, art: 'wasser', nummer: 'G2', einheit: 'm³', faktor: 1 });
  const b = t.begehungNeu({ objekt_id: W, datum: '2026-12-01' });
  gleich('R2-W/F-060 Pflicht des WEG-Hauses: kein privater Nachweis', [grenze(() => t.pflichtErledigen(pf, { datum: '2026-12-01', dokument_id: D1 })),
    r.prepare('SELECT count(*) AS n FROM pflicht_erledigt WHERE pflicht_id = ?').get(pf).n], [true, 0]);
  gleich('R2-W/F-060 Bankbuchung des WEG-Hauses: keine private Rechnung', [grenze(() => t.bankBuchen(W, bank, [{ datum: '2026-12-01', betrag_ct: -5000,
    name: 'Firma', zweck: 'Rechnung', ref: 'grenze2-1', konto_id: kosten, dokument_id: D2 }], false)), r.prepare('SELECT buchung_id FROM dokumente WHERE id = ?').get(D2).buchung_id,
    r.prepare('SELECT count(*) AS n FROM buchungen WHERE objekt_id = ?').get(W).n], [true, null, 0]);
  gleich('R2-W/F-060 Ablesung am WEG-Zähler: kein privates Foto', [grenze(() => t.ablesung('2026-12-01', { [z]: 100 }, { [z]: D3 })),
    r.prepare('SELECT count(*) AS n FROM zaehlerstaende WHERE zaehler_id = ?').get(z).n], [true, 0]);
  gleich('R2-W/F-060 Begehung des WEG-Hauses: kein privates Protokoll', [grenze(() => t.begehungAbschliessen(b, D4)),
    r.prepare('SELECT abgeschlossen, dokument_id FROM begehungen WHERE id = ?').get(b)], [true, { abgeschlossen: 0, dokument_id: null }]);
}

{
  // R2-W/F-060, same cause – second search over all modules: the notice letter, the hand-over protocol (its document,
  // and the meters from its JSON list) and a project invoice matched in the bank import.
  const r = open(':memory:');
  const t = api(r);
  const welt = (w) => kontextSetzen(r, { welt: w });
  const grenze = (f) => /beiden Welten/.test(fehlerVon(f));
  welt('weg');
  const W = t.neuesObjekt({ bezeichnung: 'WEG-Haus Grenze 3', art: 'weg', strasse: 'Gemeinschaftsweg 3', plz: '10115', ort: 'Berlin' });
  const DW = t.save('dokumente', { objekt_id: W, titel: 'WEG-Unterlage', datei: 'grenze3-weg.pdf', status: 'abgelegt' });
  const zW = t.save('zaehler', { objekt_id: W, art: 'wasser', nummer: 'G3', einheit: 'm³', faktor: 1 });
  const ppW = t.save('projektposten', { projekt_id: t.save('projekte', { titel: 'WEG-Projekt Grenze' }), art: 'rechnung', titel: 'Gutachten', betrag_ct: 5000 });
  welt('privat');
  const { ob: P, bank, kat } = mietshaus(t, { bezeichnung: 'Privathaus Grenze 3' });
  const e = t.save('einheiten', { objekt_id: P, nr: 1, bezeichnung: 'P1', art: 'Wohnung', wohnflaeche: 50 });
  const v = t.save('mietverhaeltnisse', { einheit_id: e, person_id: t.save('personen', { anrede: 'Frau', vorname: 'G', nachname: 'Grenze' }), beginn: '2024-01-01', kaltmiete_ct: 50000 });
  t.kuendigungErfassen({ vertrag_id: v, durch: 'mieter', art: 'ordentlich', zugang: '2026-03-02', zum: '2026-05-31' });
  gleich('R2-W/F-060 Kündigung: kein Schreiben der Welt WEG am Vertrag', [grenze(() => t.kuendigungDokument(v, DW)),
    r.prepare('SELECT dokument_id FROM mieterwechsel WHERE vertrag_id = ?').get(v).dokument_id], [true, null]);
  const u = t.uebergabeNeu({ einheit_id: e, vertrag_id: v, art: 'auszug', datum: '2026-05-31' });
  gleich('R2-W/F-060 Übergabe: kein Protokoll der Welt WEG', [grenze(() => t.uebergabeAbschliessen(u, DW)),
    r.prepare('SELECT abgeschlossen FROM uebergaben WHERE id = ?').get(u).abgeschlossen], [true, 0]);
  t.uebergabeSpeichern({ ...t.uebergabe(u), zaehler: [{ zaehler_id: zW, stand: 123 }] });
  gleich('R2-W/F-060 Übergabe: kein Zähler der Welt WEG aus der Zählerliste', [grenze(() => t.uebergabeAbschliessen(u, null)),
    r.prepare('SELECT count(*) AS n FROM zaehlerstaende WHERE zaehler_id = ?').get(zW).n], [true, 0]);
  gleich('R2-W/F-060 Bankbuchung des Privathauses: keine Projektrechnung der Welt WEG', [grenze(() => t.bankBuchen(P, bank, [{ datum: '2026-12-01', betrag_ct: -5000,
    name: 'Gutachter', zweck: 'Gutachten', ref: 'grenze3-1', konto_id: kat('instandhaltung'), projektposten_id: ppW }], false)),
    r.prepare('SELECT buchung_id FROM projektposten WHERE id = ?').get(ppW).buchung_id], [true, null]);
}

{
  // R2-W/F-059, same cause: the house found by its street or name in the text (zuordnungVorschlagen), also in the
  // background analysis without a world.
  const r = open(':memory:');
  const t = api(r);
  const welt = (w) => kontextSetzen(r, { welt: w });
  welt('weg');
  const W = t.neuesObjekt({ bezeichnung: 'WEG Lindenhof', art: 'weg', strasse: 'Lindenallee 7', plz: '10115', ort: 'Berlin' });
  welt('privat');
  const P = t.neuesObjekt({ bezeichnung: 'Privathaus Birke', art: 'miete', strasse: 'Birkenweg 2', plz: '10115', ort: 'Berlin' });
  const neu = (w, n) => { welt(w); return t.dokumentNeu({ titel: `Brief ${n}`, name: `brief${n}.pdf`, datei: `grenze4-${n}.pdf`, groesse: 1000 }).id; };
  const D1 = neu('privat', 1), D2 = neu('weg', 2), D3 = neu('privat', 3), D4 = neu(null, 4);
  kontextSetzen(r, { welt: null });
  for (const d of [D1, D2, D4]) t.analyseSpeichern(d, 'Rechnung für Arbeiten in der Lindenallee 7, 10115 Berlin', 1, 0);
  t.analyseSpeichern(D3, 'Rechnung für Arbeiten im Birkenweg 2, 10115 Berlin', 1, 0);
  gleich('R2-W/F-059 Haus aus dem Text: privates Schreiben mit der Adresse des WEG-Hauses bleibt ohne Haus; aus der Welt WEG und ohne Welt kommt es dorthin; das Privathaus weiter',
    [D1, D2, D3, D4].map((id) => r.prepare('SELECT objekt_id FROM dokumente WHERE id = ?').get(id).objekt_id), [null, W, P, W]);
}

{
  // R2-H/F-061: background jobs – a recurring expense with a day in a locked period must not hold up the others. Hand values: caretaker 50 € monthly from 01.11.2026, booked by itself up to 02.12.2026 → on
  // 01.11. and 01.12., next 01.01.2027. Property tax 100 € quarterly from 15.01.2026, the year locked up to 31.01.2026.
  const r = open(':memory:');
  const t = api(r);
  const { ob, kat } = mietshaus(t, { bezeichnung: 'Haus Dauerlauf' });
  const gs = t.save('dauerausgaben', { objekt_id: ob, bezeichnung: 'Grundsteuer', kosten_konto_id: kat('bk01'), betrag_ct: 10000, intervall_monate: 3, naechste: '2026-01-15', aktiv: 1, buchen: 1 });
  const hm = t.save('dauerausgaben', { objekt_id: ob, bezeichnung: 'Hausmeister', kosten_konto_id: kat('bk14'), betrag_ct: 5000, intervall_monate: 1, naechste: '2026-11-01', aktiv: 1, buchen: 1 });
  t.setzeEinstellungen({ festgeschrieben_bis: '2026-01-31' });
  const daten = (d) => r.prepare('SELECT datum FROM buchungen WHERE dauerausgabe_id = ? ORDER BY datum').all(d).map((x) => x.datum);
  gleich('R2-H/F-061 Dauerausgaben: ein Termin im festgeschriebenen Zeitraum bricht den Lauf nicht ab', fehlerVon(() => t.dauerausgabenBuchen('2026-12-02')), 'kein Fehler');
  gleich('R2-H/F-061 Die übrigen werden gebucht: Hausmeister am 01.11. und 01.12., nächster Termin 01.01.2027',
    [daten(hm), t.get('dauerausgaben', hm).naechste], [['2026-11-01', '2026-12-01'], '2027-01-01']);
  gleich('R2-H/F-061 Im festgeschriebenen Zeitraum wird nichts gebucht', daten(gs).filter((d) => d <= '2026-01-31'), []);
  // Owner's decision (E-13): the locked day 15.01.2026 is booked on the first open day, 01.02.2026, its text naming the
  // day it was due; then 15.04., 15.07., 15.10. as usual, next 15.01.2027.
  gleich('R2-H/F-061 gesperrter Termin am ersten offenen Tag mit Vermerk, danach regulär, nächster 15.01.2027',
    [r.prepare('SELECT datum, text FROM buchungen WHERE dauerausgabe_id = ? ORDER BY datum').all(gs).map((x) => `${x.datum} ${x.text}`), t.get('dauerausgaben', gs).naechste],
    [['2026-02-01 Grundsteuer (fällig 15.01.2026)', '2026-04-15 Grundsteuer', '2026-07-15 Grundsteuer', '2026-10-15 Grundsteuer'], '2027-01-15']);
  // A failure must not stay in the server log only: the cockpit names one left behind (here: its house has no money
  // account) – and only that one.
  const ohne = mietshaus(t, { bezeichnung: 'Haus ohne Konto' });
  for (const k of t.konten(ohne.ob, 'geld')) t.kontoLoeschen(k.id); // bank account and cash box
  const fest = t.save('dauerausgaben', { objekt_id: ohne.ob, bezeichnung: 'Versicherung', kosten_konto_id: ohne.kat('bk13'), betrag_ct: 20000, intervall_monate: 12, naechste: '2026-03-01', aktiv: 1, buchen: 1 });
  t.dauerausgabenBuchen('2026-12-02');
  gleich('R2-H/F-061 Nicht gebuchte Dauerausgabe erscheint im Cockpit, die gebuchten nicht',
    [(t.dauerausgabenHaengend?.('2026-12-02') ?? []).map((d) => d.id), t.hinweise().filter((h) => h.schluessel.startsWith('dauer-fehler:')).map((h) => h.schluessel)],
    [[fest], [`dauer-fehler:${fest}:2026-03-01`]]);
}

{
  // F-045: the hourly automation asks per contract month whether its charge exists. That lookup must use an index on
  // (soll_id, haben_id, monat) instead of reading every booking of the tenant account (quadratic: 5.8 s at 250 contracts).
  // Checked on the query plan of a fresh database (no ANALYZE), the exact statement of sollZeile.
  const r = open(':memory:');
  const plan = r.prepare(`EXPLAIN QUERY PLAN SELECT count(*) AS n, coalesce(sum(betrag_ct), 0) AS s FROM buchungen WHERE art = 'soll' AND soll_id = ? AND haben_id = ? AND monat = ?`)
    .all(1, 2, '2026-01').map((x) => x.detail).join(' | ');
  gleich('R2-L/F-045 Soll-Abfrage je Vertragsmonat nutzt den Index (soll_id, haben_id, monat)', /buchungen_soll_monat \(soll_id=\? AND haben_id=\? AND monat=\?\)/.test(plan) || plan, true);
  // Same result as before: the index only changes the access path – a second run books nothing, the first books all.
  const t = api(r);
  t.setzeEinstellungen({ auto_soll_ab: '2026-01' });
  const { ob } = mietshaus(t, { bezeichnung: 'Haus Index' });
  const e = t.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 60 });
  const p = t.save('personen', { anrede: 'Frau', vorname: 'Erika', nachname: 'Indextest' });
  t.save('mietverhaeltnisse', { einheit_id: e, person_id: p, beginn: '2026-01-01', ende: '2026-06-30', kaltmiete_ct: 50000, bk_vz_ct: 10000, hk_vz_ct: 5000 });
  const soll = () => r.prepare(`SELECT count(*) AS n, sum(betrag_ct) AS s FROM buchungen WHERE art = 'soll'`).get();
  t.automatikLauf();
  const erst = soll();
  t.automatikLauf();
  // Hand values: January to June, three items a month = 18 charges, 6 × (500 + 100 + 50) € = 3900 €.
  gleich('R2-L/F-045 Automatik bucht Januar bis Juni je drei Posten (18 Soll, 3900 €), ein zweiter Lauf nichts', [erst, soll()], [{ n: 18, s: 390000 }, { n: 18, s: 390000 }]);
}

// ---------- F-008 (E-13): a garage let with the flat – own unit, a line of its own in the flat's contract ----------
{
  const r = open(':memory:');
  const t = api(r);
  const { ob, bank, kat } = mietshaus(t, { bezeichnung: 'Garagenhaus' });
  const einheit = (nr, bezeichnung, art, wohnflaeche) => t.save('einheiten', { objekt_id: ob, nr, bezeichnung, art, wohnflaeche });
  const w1 = einheit(1, 'W1', 'Wohnung', 60), w2 = einheit(2, 'W2', 'Wohnung', 40), g1 = einheit(3, 'G1', 'Garage', 0), g2 = einheit(4, 'G2', 'Garage', 0);
  const pers = (n) => t.save('personen', { anrede: 'Frau', vorname: 'G', nachname: n });
  const v1 = t.save('mietverhaeltnisse', { einheit_id: w1, person_id: pers('Mitgarage'), beginn: '2025-01-01', kaltmiete_ct: 80000, bk_vz_ct: 10000, personen_anzahl: 2 });
  const v2 = t.save('mietverhaeltnisse', { einheit_id: w2, person_id: pers('Ohnegarage'), beginn: '2025-01-01', kaltmiete_ct: 50000, bk_vz_ct: 8000, personen_anzahl: 1 });
  t.save('vertrag_einheiten', { vertrag_id: v1, einheit_id: g1, betrag_ct: 6000 });
  t.sollstellung(ob, '2025-01', '2025-12');
  // Charges: the garage rent is a line of its own on other rental income (60010), in the flat's tenant account.
  const maerz = r.prepare(`SELECT b.text, b.betrag_ct, k.kategorie FROM buchungen b JOIN konten k ON k.id = b.haben_id
    WHERE b.soll_id = ? AND b.art = 'soll' AND b.monat = '2025-03' ORDER BY b.betrag_ct DESC`).all(t.kontoVon('miete', v1).id).map((x) => [x.text, x.betrag_ct, x.kategorie]);
  gleich('F-008 Soll März: Miete, BK und Garage als eigener Posten', maerz,
    [['Miete 03/2025', 80000, 'miete'], ['BK-Vorauszahlung 03/2025', 10000, 'bk'], ['Garage G1 03/2025', 6000, 'sonst']]);
  // Refuse/waste 1,200 € by units: four units, 300 € each. The flat with its garage carries 2 units = 600 €, the other
  // flat 300 €, the garage without a contract 300 € as vacancy (landlord). One result for the tenant, advance payments
  // counted once (12 × 100 € = 1,200 €).
  const key = t.schluessel(ob).find((k) => k.typ === 'einheiten').id;
  t.save('konten', { id: kat('bk08'), schluessel_id: key, umlagefaehig: 1 });
  t.buchen({ objekt_id: ob, datum: '2025-05-05', text: 'Müll', positionen: [{ soll_id: kat('bk08'), haben_id: bank, betrag_ct: 120000 }] });
  const a = t.nkAbrechnung(ob, '2025-01-01', '2025-12-31', { heizung: 'ohne' });
  const von = (v) => a.ergebnisse.filter((e) => e.segment.vertrag?.id === v);
  gleich('F-008 NK: ein Ergebnis für Wohnung + Garage, 2 Anteile = 600 €, VZ einmal', von(v1).map((e) => [e.kosten_ct, e.anteile[0].einheiten, e.bk_vz_ct, e.segment.mit]),
    [[60000, 2, 120000, ['G1']]]);
  gleich('F-008 NK: andere Wohnung 300 €, Garage ohne Vertrag 300 € Leerstand, Summe 1.200 €', [von(v2).map((e) => e.kosten_ct), a.leerstand_ct,
    a.ergebnisse.reduce((s, e) => s + e.kosten_ct, 0)], [[30000], 30000, 120000]);
  // Vacancy: the linked garage is let, the other one is vacant with the cockpit hint.
  const haus = t.objektKacheln('miete').find((o) => o.id === ob).haus.flatMap((x) => x.einheiten);
  // G1 shows the flat's tenant – with arrears, since the 2025 charges of this test are unpaid; G2 is free.
  gleich('F-008 Hausansicht: G1 gehört zum Vertrag der Wohnung, G2 frei', [haus.find((x) => x.id === g1).status, haus.find((x) => x.id === g1).text, haus.find((x) => x.id === g2).status],
    ['rueckstand', 'Mitgarage, G', 'leer']);
  gleich('F-008 Cockpit: Hinweis nur für die Garage ohne Vertrag', t.hinweise({ alle: true }).filter((h) => h.schluessel.startsWith('garage-ohne-vertrag:')).map((h) => [h.schluessel, h.text]),
    [[`garage-ohne-vertrag:${g2}`, 'G2 (Garagenhaus): Garage ohne Vertrag – mit Wohnung verbinden?']]);
  // Rules: only a garage or parking space of the same house, not let twice at the same time.
  gleich('F-008 Wohnung lässt sich nicht verbinden', /keine Garage/.test(fehlerVon(() => t.save('vertrag_einheiten', { vertrag_id: v1, einheit_id: w2, betrag_ct: 0 }))), true);
  gleich('F-008 Garage nicht zugleich mit zwei Wohnungen', /schon mit einem anderen Vertrag/.test(fehlerVon(() => t.save('vertrag_einheiten', { vertrag_id: v2, einheit_id: g1, betrag_ct: 5000 }))), true);
  gleich('F-008 kein eigener Vertrag für die verbundene Garage zur selben Zeit', /mit dem Vertrag einer Wohnung verbunden/.test(fehlerVon(() =>
    t.save('mietverhaeltnisse', { einheit_id: g1, person_id: pers('Doppelt'), beginn: '2025-06-01', kaltmiete_ct: 5000 }))), true);
  // Removing the link: past months are not rebooked by themselves (like any contract change, the automatic charge runs
  // from the current month); „Forderungen prüfen“ shows the 12 months of 2025 and rebooks them without the garage.
  const link = r.prepare('SELECT id FROM vertrag_einheiten WHERE vertrag_id = ?').get(v1).id;
  t.remove('vertrag_einheiten', link);
  const garagenPosten = () => r.prepare(`SELECT count(*) AS n FROM buchungen b WHERE soll_id = ? AND art = 'soll' AND text LIKE 'Garage%'
    AND NOT EXISTS (SELECT 1 FROM buchungen x WHERE x.storno_von = b.id)`).get(t.kontoVon('miete', v1).id).n;
  const abgl = t.sollAbgleich('miete', v1, { von: '2025-01' });
  gleich('F-008 Verbindung gelöst: Forderungen prüfen zeigt 12 Monate, danach kein Garagenposten', [abgl.aenderungen.length, (t.sollAbgleich('miete', v1, { von: '2025-01', anwenden: true }), garagenPosten())],
    [12, 0]);
  gleich('F-008 Verbindung gelöst: Hinweis jetzt auch für G1', t.hinweise({ alle: true }).filter((h) => h.schluessel.startsWith('garage-ohne-vertrag:')).map((h) => h.schluessel).sort(),
    [`garage-ohne-vertrag:${g1}`, `garage-ohne-vertrag:${g2}`].sort());
}

// ---------- F-035 (E-13): meters in the change log – a deleted meter comes back with its readings ----------
{
  const r = open(':memory:');
  const t = api(r);
  const { ob } = mietshaus(t, { bezeichnung: 'Zählerhaus' });
  const e = t.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 50 });
  const z = t.save('zaehler', { objekt_id: ob, einheit_id: e, art: 'waerme', nummer: 'WMZ-1' });
  t.save('zaehlerstaende', { zaehler_id: z, datum: '2025-12-31', stand: 1234.5 });
  t.remove('zaehler', z);
  const eintrag = (tabelle, aktion) => r.prepare('SELECT id FROM protokoll WHERE tabelle = ? AND aktion = ? ORDER BY id DESC LIMIT 1').get(tabelle, aktion)?.id;
  gleich('F-035 Löschen des Zählers steht im Protokoll', !!eintrag('zaehler', 'gelöscht'), true);
  const zurueck = [t.protokollRueckgaengig(eintrag('zaehler', 'gelöscht')), t.protokollRueckgaengig(eintrag('zaehlerstaende', 'gelöscht'))];
  gleich('F-035 Zähler und Stand kommen zurück', [zurueck, t.get('zaehler', z)?.nummer, r.prepare('SELECT stand FROM zaehlerstaende WHERE zaehler_id = ?').get(z)?.stand],
    [['wiederhergestellt', 'wiederhergestellt'], 'WMZ-1', 1234.5]);
}

// ---------- Verbesserung aus F-027 (E-13): archive a house instead of deleting it ----------
{
  const r = open(':memory:');
  const t = api(r);
  const { ob, bank } = mietshaus(t, { bezeichnung: 'Verkauftes Haus' });
  const e = t.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 50 });
  const v = t.save('mietverhaeltnisse', { einheit_id: e, person_id: t.save('personen', { anrede: 'Frau', vorname: 'A', nachname: 'Archiv' }), beginn: '2024-01-01', kaltmiete_ct: 50000 });
  t.buchen({ objekt_id: ob, datum: '2024-02-03', text: 'Miete Februar', positionen: [{ soll_id: bank, haben_id: t.kontoVon('miete', v).id, betrag_ct: 50000 }] });
  gleich('Archiv: Haus mit Buchungen lässt sich nicht löschen, Meldung nennt Archivieren', /archiviere es stattdessen/.test(fehlerVon(() => t.remove('objekte', ob))), true);
  gleich('Archiv: nicht mit laufendem Vertrag', /einen laufenden Vertrag/.test(fehlerVon(() => t.objektArchivieren(ob))), true);
  t.save('mietverhaeltnisse', { id: v, ende: '2025-06-30' });
  const n = r.prepare('SELECT count(*) AS n FROM buchungen').get().n;
  const imBericht = () => t.pruefbericht().punkte.some((p) => (p.links ?? []).some((l) => l.ziel?.objekt === ob));
  gleich('Archiv: vorher steht das Haus im Prüfbericht und in den Kacheln', [imBericht(), t.objektKacheln('miete').some((o) => o.id === ob)], [true, true]);
  gleich('Archiv: nach Vertragsende archiviert, aus Liste, Kacheln und Prüfbericht verschwunden, Buchungen bleiben', [t.objektArchivieren(ob), t.objekte('miete').some((o) => o.id === ob),
    t.objekte('miete', { archiv: true }).map((o) => o.id), t.objektKacheln('miete').some((o) => o.id === ob), t.pruefbericht().punkte.some((p) => (p.links ?? []).some((l) => l.ziel?.objekt === ob)),
    r.prepare('SELECT count(*) AS n FROM buchungen').get().n], ['archiviert', false, [ob], false, false, n]);
  gleich('Archiv: zurückholen', [t.objektArchivieren(ob, false), t.objekte('miete').some((o) => o.id === ob)], ['zurückgeholt', true]);
}

// ---------- Verbesserung (E-13): central world check on save for every table with a house, unit or account ----------
{
  const r = open(':memory:');
  const t = api(r);
  const { ob: privat } = mietshaus(t, { bezeichnung: 'Privathaus Welt' });
  const weg = t.neuesObjekt({ bezeichnung: 'WEG-Haus Welt', art: 'weg', strasse: 'Weg 2', plz: '10115', ort: 'Berlin' });
  const welt = (w) => kontextSetzen(r, { welt: w });
  const anderWelt = (f) => /Welt Privat/.test(fehlerVon(f));
  welt('privat');
  const e = t.save('einheiten', { objekt_id: privat, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 50 });
  const z = t.save('zaehler', { objekt_id: privat, einheit_id: e, art: 'strom', nummer: 'S-1' });
  const kostenPrivat = t.konten(privat).find((k) => k.klasse === 'kosten').id;
  welt('weg');
  gleich('Welt: Einheit des Privathauses aus WEG nicht zu ändern', anderWelt(() => t.save('einheiten', { id: e, bezeichnung: 'x' })), true);
  gleich('Welt: Zähler des Privathauses aus WEG nicht zu löschen', [anderWelt(() => t.remove('zaehler', z)), t.get('zaehler', z)?.nummer], [true, 'S-1']);
  gleich('Welt: neue Versicherung für das Privathaus aus WEG abgelehnt', anderWelt(() => t.save('versicherungen', { objekt_id: privat, art: 'Gebäude' })), true);
  // Without a world (Claude, background jobs): a link across the worlds is refused all the same.
  kontextSetzen(r, { welt: null });
  gleich('Welt: Dauerausgabe des WEG-Hauses mit Kostenkonto des Privathauses abgelehnt', /beiden Welten/.test(fehlerVon(() => t.save('dauerausgaben',
    { objekt_id: weg, bezeichnung: 'Quer', kosten_konto_id: kostenPrivat, betrag_ct: 1000, intervall_monate: 1, naechste: '2026-12-15', aktiv: 1 }))), true);
}

// R2-R/F-062: robustness of the analysis against tiny files that claim huge sizes (asynchronous: pdf.js).
async function robustheit() {
  const fs = require('fs'), os = require('os'), path = require('path');
  const bm = require('../electron/bildmasse.cjs');
  // Headers built by hand (no real image needed: the size must be known before decoding).
  const png = (b, h) => { const x = Buffer.alloc(33); x.writeUInt32BE(0x89504e47, 0); x.writeUInt32BE(0x0d0a1a0a, 4); x.writeUInt32BE(13, 8); x.write('IHDR', 12, 'latin1'); x.writeUInt32BE(b, 16); x.writeUInt32BE(h, 20); return x; };
  const jpeg = (b, h) => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, b >> 8, b & 255, 0x03, 0, 0, 0, 0, 0, 0, 0, 0]);
  const gif = Buffer.concat([Buffer.from('GIF89a', 'latin1'), Buffer.from([0x40, 0x01, 0xf0, 0x00]), Buffer.alloc(8)]); // 320 × 240
  const bmp = Buffer.alloc(30); bmp.write('BM', 0, 'latin1'); bmp.writeInt32LE(800, 18); bmp.writeInt32LE(-600, 22);
  const webp = Buffer.alloc(30); webp.write('RIFF', 0, 'latin1'); webp.write('WEBPVP8X', 8, 'latin1'); webp.writeUIntLE(1919, 24, 3); webp.writeUIntLE(1079, 27, 3);
  const tif = Buffer.alloc(40); tif.write('II', 0, 'latin1'); tif.writeUInt16LE(42, 2); tif.writeUInt32LE(8, 4); tif.writeUInt16LE(2, 8);
  tif.writeUInt16LE(256, 10); tif.writeUInt16LE(3, 12); tif.writeUInt32LE(1, 14); tif.writeUInt16LE(1024, 18);
  tif.writeUInt16LE(257, 22); tif.writeUInt16LE(4, 24); tif.writeUInt32LE(1, 26); tif.writeUInt32LE(768, 30);
  gleich('R2-R/F-062 Bildgröße aus dem Kopf: PNG, JPEG, GIF, BMP, WebP, TIFF',
    [png(4032, 3024), jpeg(4032, 3024), gif, bmp, webp, tif].map(bm.masse),
    [{ breite: 4032, hoehe: 3024 }, { breite: 4032, hoehe: 3024 }, { breite: 320, hoehe: 240 }, { breite: 800, hoehe: 600 }, { breite: 1920, hoehe: 1080 }, { breite: 1024, hoehe: 768 }]);
  gleich('R2-R/F-062 Handyfoto mit 48 MP (8064 × 6048) wird gelesen', fehlerVon(() => bm.pruefen(jpeg(8064, 6048))), 'kein Fehler');
  gleich('R2-R/F-062 PNG mit 40 000 × 40 000 Pixeln (33 Byte) wird nicht dekodiert', /zu groß/.test(fehlerVon(() => bm.pruefen(png(40000, 40000)))), true);

  // A minimal PDF with n empty pages of b × h points (no text layer, so every page counts as a scan).
  const pdf = (n, b, h) => {
    const obj = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count ${n} /Kids [${Array.from({ length: n }, (_, i) => `${3 + i} 0 R`).join(' ')}] >>`];
    for (let i = 0; i < n; i++) obj.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${b} ${h}] >>`);
    let s = '%PDF-1.4\n';
    const off = obj.map((o, i) => { const at = s.length; s += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
    const x = s.length;
    s += `xref\n0 ${obj.length + 1}\n0000000000 65535 f \n${off.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${obj.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
    return Buffer.from(s, 'latin1');
  };
  const { pdfLesen, renderFaktor = () => 'fehlt' } = require('../electron/pdf.cjs');
  // Hand values: A4 (595 × 842 pt) keeps 2.8 (1666 × 2358 px = 3.9 MP). 4000 × 4000 pt at 2.8 would be 11 200² px = 125 MP;
  // limited to 25 MP the factor is √(25 000 000 / 16 000 000) = 1.25 → 5000 × 5000 px.
  gleich('R2-R/F-062 Renderfaktor: A4 bleibt bei 2,8', renderFaktor(595, 842), 2.8);
  const gross = await pdfLesen(pdf(1, 4000, 4000));
  gleich('R2-R/F-062 Riesenseite (4000 × 4000 pt, wenige Hundert Byte) wird auf 5000 × 5000 Pixel begrenzt statt 11 200 × 11 200', bm.masse(gross.seiten[0].bild), { breite: 5000, hoehe: 5000 });
  // 55 scanned pages: the first 50 are rendered for OCR, 5 are left and counted.
  const viele = await pdfLesen(pdf(55, 20, 20));
  gleich('R2-R/F-062 Viele Scan-Seiten: 55 Seiten gezählt, 50 gerendert, 5 ohne Texterkennung',
    [viele.seiten.length, viele.seiten.filter((x) => x.bild).length, viele.ohneOcr], [55, 50, 5]);

  // Crash loop: a document still 'läuft' when the analysis starts was being read when the process ended.
  const r = open(':memory:');
  const t = api(r);
  const D1 = t.dokumentNeu({ titel: 'Riesen-PDF', name: 'gross.pdf', datei: 'gross.pdf', groesse: 433 }).id;
  const D2 = t.dokumentNeu({ titel: 'Brief', name: 'brief.pdf', datei: 'brief.pdf', groesse: 1000 }).id;
  r.prepare(`UPDATE dokumente SET analyse = 'läuft' WHERE id = ?`).run(D1);
  r.prepare(`UPDATE dokumente SET analyse = 'offen' WHERE id = ?`).run(D2);
  gleich('R2-R/F-062 Lesend und wartend zählen beide als ausstehend', t.analyseAusstehend?.(), 2);
  const analyse = require('../electron/analyse.cjs');
  analyse({ db: t, dokumentOrdner: () => os.tmpdir(), vorschauOrdner: () => os.tmpdir() });
  const st = (id) => r.prepare('SELECT analyse FROM dokumente WHERE id = ?').get(id).analyse;
  gleich('R2-R/F-062 Beim Start abgebrochenes Dokument wird Fehler statt erneut gelesen; das wartende bleibt offen',
    [/^fehler: Analyse abgebrochen/.test(st(D1)), st(D2), t.zuAnalysieren().map((d) => d.id)], [true, 'offen', [D2]]);
  // During reading the document is 'läuft' (checked from inside the read, through a recording database).
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'testlauf-analyse-'));
  fs.writeFileSync(path.join(ordner, 'notiz.txt'), 'Testnotiz');
  fs.writeFileSync(path.join(ordner, 'riesig.png'), png(40000, 40000));
  const ablauf = [];
  let runde = 0;
  const fake = { analyseAbgebrochen: () => ablauf.push('abgebrochen'), analyseBeginnen: (id) => ablauf.push(`beginnt ${id}`),
    zuAnalysieren: () => (runde++ ? [] : [{ id: 7, datei: 'notiz.txt' }, { id: 8, datei: 'riesig.png' }]), analyseSpeichern: (id, text) => ablauf.push(`fertig ${id} ${text}`), analyseFehler: (id, m) => ablauf.push(`fehler ${id} ${m}`) };
  await analyse({ db: fake, dokumentOrdner: () => ordner, vorschauOrdner: () => ordner }).warteschlange();
  fs.rmSync(ordner, { recursive: true, force: true });
  gleich('R2-R/F-062 Reihenfolge: Abgebrochene markieren, „läuft“ setzen, dann speichern; das Riesen-PNG wird abgelehnt, ohne es zu dekodieren',
    ablauf.map((x) => x.replace(/ \(40000.*$/, '')), ['abgebrochen', 'beginnt 7', 'fertig 7 Testnotiz', 'beginnt 8', 'fehler 8 Bild zu groß zum Lesen']);
}

// F-064: The note „Keine Verbindung“ stayed after the connection was back (the status taken at the start, from this
// device, never changed). Expected by hand: it shows while kept answers are shown, or while the start status came from the
// device and the server has not answered yet – and goes after the first real answer.
{
  const { keineVerbindung } = oberflaechenModul('src/verbindungslogik.ts', ['keineVerbindung']);
  const alteRegel = (v, vomGeraet) => !!(v?.offline || vomGeraet); // before the fix
  const faelle = [
    // [Verbindung, Start-Status vom Gerät, Erwartung]
    [{ offline: null, kontaktAm: null }, true, true],        // started without a connection, nothing answered yet
    [{ offline: null, kontaktAm: 1700000000000 }, true, false], // connection back, the server answered
    [{ offline: 1699999000000, kontaktAm: null }, false, true], // kept answers are shown now
    [{ offline: null, kontaktAm: null }, false, false],      // normal start, online
    [null, false, false],
  ];
  gleich('F-064 Hinweis „Keine Verbindung“ geht nach der ersten Antwort des Servers', faelle.map(([v, g]) => keineVerbindung(v, g)), faelle.map((f) => f[2]));
  gleich('F-064 Gegenprobe: die alte Regel ließ den Hinweis nach dem Wiederverbinden stehen', alteRegel(faelle[1][0], true), true);
}

// E-14: Roles. Expected by hand from the templates in src/rollen.ts.
{
  const r = oberflaechenModul('src/rollen.ts', ['BEREICHE', 'ROLLEN', 'sichtbareBereiche', 'bereichVonSeite', 'seiteErlaubt']);
  const liste = (b) => [...r.sichtbareBereiche(b)].sort();
  gleich('E-14 Hausmeister sieht Dokumente, Verwaltung, Kommunikation', liste({ rolle: 'hausmeister' }), ['dokumente', 'kommunikation', 'verwaltung']);
  gleich('E-14 Eigene Bereiche: + Stammdaten, ohne Kommunikation', liste({ rolle: 'hausmeister', bereiche: { stammdaten: true, kommunikation: false } }), ['dokumente', 'stammdaten', 'verwaltung']);
  gleich('E-14 Mitarbeiter ohne Finanzen', liste({ rolle: 'mitarbeiter' }).includes('finanzen'), false);
  gleich('E-14 Verwalter und unbekannte Rolle sehen alles', [r.sichtbareBereiche({ verwalter: true, rolle: 'hausmeister' }).size, r.sichtbareBereiche({ rolle: 'gibtsnicht' }).size, r.sichtbareBereiche(null).size], [9, 9, 9]);
  const seiten = [{ id: 'buchen', gruppe: 'Buchhaltung' }, { id: 'fbuchungen', gruppe: 'Finanzen', modi: ['finanz'] }, { id: 'fcockpit', gruppe: 'Start', modi: ['finanz'] },
    { id: 'zeitplan', gruppe: 'Projekte', modi: ['projekt'] }, { id: 'einstellungen', gruppe: 'System' }, { id: 'protokoll', gruppe: 'System' }, { id: 'aufgaben', gruppe: 'Start' }];
  gleich('E-14 Bereich je Seite', seiten.map((x) => r.bereichVonSeite(x)), ['buchhaltung', 'finanzen', 'finanzen', 'projekte', null, 'system', null]);
  const hm = r.sichtbareBereiche({ rolle: 'hausmeister' });
  gleich('E-14 Hausmeister: Buchungen und Protokoll aus, Einstellungen und Aufgaben an', seiten.map((x) => r.seiteErlaubt(x, hm)), [false, false, false, false, true, false, true]);
  // Every target of the command palette names a group the settings page has, and every hint „Einstellungen → X“ has a target.
  const ziele = oberflaechenModul('src/einstellungsziele.ts', ['EINSTELLUNGS_ZIELE'], { window: {}, localStorage: {} }).EINSTELLUNGS_ZIELE;
  const quelle = require('fs').readFileSync('src/views/Einstellungen.tsx', 'utf8');
  const gruppenIds = [...quelle.matchAll(/\{ id: '([a-z]+)', titel:/g)].map((m) => m[1]);
  gleich('E-14 Palette: jedes Ziel hat seine Gruppe', ziele.filter((z) => !gruppenIds.includes(z.gruppe)).map((z) => z.label), []);
  gleich('E-14 Palette: jede Gruppe hat ein Ziel', gruppenIds.filter((g) => !ziele.some((z) => z.gruppe === g)), []);
}

// E-15: The phone menu. Every page named exists, none is both in the menu core and read-only, and the core is short.
{
  const fs = require('fs');
  const ids = new Set([...fs.readFileSync('src/App.tsx', 'utf8').matchAll(/^  \{ id: '([a-z]+)'/gm)].map((m) => m[1]));
  const lesen = (name) => [...new RegExp(`${name} = new Set\\(\\[([^\\]]+)\\]`).exec(fs.readFileSync('src/handy.tsx', 'utf8'))[1].matchAll(/'([a-z]+)'/g)].map((m) => m[1]);
  const kern = lesen('HANDY_KERN'), nurLesen = lesen('NUR_LESEN_HANDY');
  gleich('E-15 Alle Handy-Seiten gibt es', [...kern, ...nurLesen].filter((x) => !ids.has(x)), []);
  gleich('E-15 Nichts ist Kern und nur-lesen zugleich', kern.filter((x) => nurLesen.includes(x)), []);
  gleich('E-15 Kern: 19 von über 50 Seiten (Miete 14, dazu Projekte und Finanzen)', [kern.length, ids.size > 50], [19, true]);
}

// Stil „Warm (Claude)“: text colours readable (WCAG 4.5:1) in light and dark, and the dark block sets every token the
// light one sets, so nothing of the classic dark look leaks in. Hand values: white on black 21:1, white on #b85a38 4.61:1.
{
  const css = require('fs').readFileSync('src/styles.css', 'utf8');
  const block = (sel) => { const i = css.indexOf(sel + ' {'); return i < 0 ? '' : css.slice(i, css.indexOf('}', i)); };
  const werte = (b) => Object.fromEntries([...b.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  const hell = werte(block(":root[data-stil='warm']")), dunkel = werte(block(":root[data-stil='warm'][data-thema='dunkel']"));
  const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const kontrast = (a, b) => { if (!/^#[0-9a-f]{6}$/i.test(a ?? '') || !/^#[0-9a-f]{6}$/i.test(b ?? '')) return 0; const x = lum(a), y = lum(b); return Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 100) / 100; };
  gleich('Warm: Kontrast-Formel mit Handwerten', [kontrast('#ffffff', '#000000'), kontrast('#ffffff', '#b85a38')], [21, 4.61]);
  const paare = [['ink', 'bg'], ['ink', 'panel'], ['muted', 'bg'], ['muted', 'panel'], ['muted', 'hover'], ['accent-text', 'bg'], ['accent-text', 'panel'],
    ['miete-text', 'miete-soft'], ['weg-text', 'weg-soft'], ['seite-ink', 'seite'], ['seite-muted', 'seite'], ['seite-muted', 'seite-hover']];
  const schwach = (t) => paare.filter(([a, b]) => kontrast(t[a], t[b]) < 4.5).map(([a, b]) => `${a}/${b} ${kontrast(t[a], t[b])}`);
  gleich('Warm hell: alle Textfarben ab 4,5:1', [Object.keys(hell).length > 30, schwach(hell)], [true, []]);
  gleich('Warm dunkel: alle Textfarben ab 4,5:1', schwach(dunkel), []);
  gleich('Warm: weiße Schrift auf jeder Akzentfläche ab 4,5:1', ['#b85a38', '#5a6e42', '#3f6e9e', '#9c4766'].filter((f) => kontrast('#ffffff', f) < 4.5), []);
  const nurHell = ['schrift-titel', 'schrift-zahl', 'radius', 'glas-rand', 'glas-glanz'];
  gleich('Warm dunkel setzt jede Farbe der hellen Fassung neu', Object.keys(hell).filter((k) => !(k in dunkel) && !nurHell.includes(k)), []);
}

// E-24 Limitation of arrears (§§ 195, 199 Abs. 1 BGB: three years, from the end of the year the claim arose) and of claims for
// damage to the flat (§ 548 Abs. 1 BGB: six months from getting the flat back; § 188 Abs. 2, 3 BGB for the last day).
{
  const ortszeit = require('../electron/zeit.cjs');
  let V = {};
  try { V = require('../electron/verjaehrung.cjs'); } catch { /* not there yet: red */ }
  gleich('E-24 Verjährung: drei Jahre zum Jahresende', ['2023-03-03', '2023-12-31', '2024-01-01'].map((d) => V.regelmaessig?.(d)), ['2026-12-31', '2026-12-31', '2027-12-31']);
  gleich('E-24 Schäden: sechs Monate ab Rückgabe, fehlt der Tag, gilt der Monatsletzte', ['2026-06-30', '2026-08-31', '2027-08-31', '2026-09-15'].map((d) => V.rueckgabeFrist?.(d)),
    ['2026-12-30', '2027-02-28', '2028-02-29', '2027-03-15']);

  const r = open(':memory:'), t = api(r);
  const { ob, bank } = mietshaus(t);
  const ertrag = t.konten(ob).find((k) => Number(k.nr) === 60000).id;
  const wohnung = (nr) => t.save('einheiten', { objekt_id: ob, nr, bezeichnung: `W${nr}`, art: 'Wohnung', wohnflaeche: 50 });
  const mieter = (nr, name, x) => t.save('mietverhaeltnisse', { einheit_id: wohnung(nr), person_id: t.save('personen', { anrede: 'Frau', vorname: 'T', nachname: name }), kaltmiete_ct: 50000, ...x });
  const v = mieter(1, 'Altschuld', { beginn: '2022-01-01', ende: '2024-12-31' });
  const konto = t.kontoVon('miete', v).id;
  const fordern = (datum, ct) => t.buchen({ objekt_id: ob, datum, text: 'Forderung', positionen: [{ soll_id: konto, haben_id: ertrag, betrag_ct: ct }] });
  fordern('2023-05-03', 40000); fordern('2023-11-03', 30000); fordern('2024-02-03', 20000);
  // 400 + 300 + 200 = 900 charged, 150 paid: settles the oldest first, so 250 + 300 = 550 of 2023 stay open.
  t.buchen({ objekt_id: ob, datum: '2023-06-01', text: 'Zahlung', positionen: [{ soll_id: bank, haben_id: konto, betrag_ct: 15000 }] });
  const am = (tag) => t.offenePosten(ob, tag, 'miete').find((x) => x.konto.id === konto);
  gleich('E-24 Offene Posten nennen den Ablauf', am('2026-10-15').offen.map((o) => [o.datum, o.offen_ct, o.verjaehrt_am]),
    [['2023-05-03', 25000, '2026-12-31'], ['2023-11-03', 30000, '2026-12-31'], ['2024-02-03', 20000, '2027-12-31']]);
  const droht = (tag, x = {}) => { const d = V.verjaehrungDroht?.({ ...am(tag), ...x }, tag); return d && [d.betrag_ct, d.am, d.jahr]; };
  gleich('E-24 Warnung ab Oktober des letzten Jahres, nur für dessen Posten', [droht('2026-09-30'), droht('2026-10-01'), droht('2026-12-31'), droht('2027-01-01'), droht('2027-10-01')],
    [null, [55000, '2026-12-31', 2023], [55000, '2026-12-31', 2023], null, [20000, '2027-12-31', 2024]]);
  gleich('E-24 Guthaben mindert den drohenden Betrag', droht('2026-10-01', { summe_ct: 5000 }), [5000, '2026-12-31', 2023]);
  // The cockpit uses today: three years ago is due this year, so there is a hint from October on.
  const jahr = new Date().getFullYear(), abOktober = new Date().getMonth() >= 9;
  const v2 = mieter(2, 'Heute', { beginn: `${jahr - 4}-01-01` });
  t.buchen({ objekt_id: ob, datum: `${jahr - 3}-04-03`, text: 'Forderung', positionen: [{ soll_id: t.kontoVon('miete', v2).id, haben_id: ertrag, betrag_ct: 12300 }] });
  const warnt = () => t.hinweise({ alle: true }).filter((h) => h.schluessel.startsWith(`verj:${t.kontoVon('miete', v2).id}:`));
  gleich('E-24 Übersicht warnt ab Oktober', warnt().map((h) => [/123,00/.test(h.text), h.text.includes(`31.12.${jahr}`), h.ziel]), abOktober ? [[true, true, 'op']] : []);
  r.prepare(`UPDATE konten SET mahn_status = 'anwalt' WHERE id = ?`).run(t.kontoVon('miete', v2).id);
  gleich('E-24 beim Anwalt keine Warnung', warnt().length, 0);

  // Claims for damage. A: protocol finished 31.08. with defects; B: no protocol, deposit held, contract ended 30.06.;
  // C: moved out, no defects, no deposit; D: protocol only begun; E: still living there.
  const protokoll = (vertrag, datum, zustand, fertig) => {
    const einheit = r.prepare('SELECT einheit_id FROM mietverhaeltnisse WHERE id = ?').get(vertrag).einheit_id;
    const u = t.uebergabeNeu({ einheit_id: einheit, vertrag_id: vertrag, art: 'auszug', datum });
    const alt = t.uebergabe(u);
    t.uebergabeSpeichern({ ...alt, raeume: alt.raeume.map((x) => (x.name === 'Bad' ? { ...x, zustand } : x)) });
    if (fertig) t.uebergabeAbschliessen(u, null);
  };
  const a = mieter(3, 'Mangel', { beginn: '2020-01-01', ende: '2026-08-15' }), b = mieter(4, 'Kaution', { beginn: '2020-01-01', ende: '2026-06-30', kaution_ct: 100000 });
  const c = mieter(5, 'Sauber', { beginn: '2020-01-01', ende: '2026-08-31' }), d = mieter(6, 'Begonnen', { beginn: '2020-01-01', ende: '2026-07-31' }), e = mieter(7, 'Bewohnt', { beginn: '2020-01-01' });
  protokoll(a, '2026-08-31', 'maengel', true); protokoll(c, '2026-08-31', 'gut', true); protokoll(d, '2026-07-15', 'maengel', false);
  t.save('kautionsbewegungen', { kaution_id: t.kautionAnlegen(b), datum: '2020-01-01', art: 'einzahlung', betrag_ct: 100000 });
  const frist = (id) => { const x = t.rueckgabeFrist?.(id); return x && [x.rueckgabe, x.geschaetzt, x.frist, x.maengel, x.kaution_ct]; };
  gleich('E-24 Frist ab dem fertigen Protokoll, sonst ab dem Vertragsende', [a, b, c, d, e].map(frist),
    [['2026-08-31', false, '2027-02-28', ['Bad'], 0], ['2026-06-30', true, '2026-12-30', [], 100000], ['2026-08-31', false, '2027-02-28', [], 0], ['2026-07-31', true, '2027-01-31', ['Bad'], 0], null]);
  // E-32: after the period the deposit may still be set off (§ 215 BGB, BGH VIII ZR 184/23) – only money the landlord holds.
  const kautionB = r.prepare('SELECT id FROM kautionen WHERE vertrag_id = ?').get(b).id;
  const aufrechenbar = (art) => { r.prepare('UPDATE kautionen SET art = ? WHERE id = ?').run(art, kautionB); return t.rueckgabeFrist(b).aufrechenbar_ct; };
  gleich('E-32 Aufrechnung nach der Frist nur bei Geld in der Hand des Vermieters', ['bar', 'konto', 'buergschaft', 'verpfaendung'].map(aufrechenbar), [100000, 100000, 0, 0]);
  aufrechenbar('konto');
  gleich('E-32 ohne Kaution nichts aufzurechnen', t.rueckgabeFrist(a).aufrechenbar_ct, 0);
  const f = mieter(8, 'Baldfrist', { beginn: '2020-01-01', ende: ortszeit.inTagen(-150) });
  protokoll(f, ortszeit.inTagen(-150), 'maengel', true);
  const g = mieter(9, 'Frisch', { beginn: '2020-01-01', ende: ortszeit.inTagen(-10) });
  protokoll(g, ortszeit.inTagen(-10), 'maengel', true);
  const rueck = () => t.hinweise({ alle: true }).filter((h) => h.schluessel.startsWith('rueckgabe:'));
  gleich('E-24 Übersicht warnt zwei Monate vor Ablauf, nur mit Mängeln oder Kaution', [rueck().some((h) => h.schluessel === `rueckgabe:${f}` && /Baldfrist/.test(h.text) && /Bad/.test(h.text)),
    rueck().some((h) => [`rueckgabe:${g}`, `rueckgabe:${c}`].includes(h.schluessel))], [true, false]);
  gleich('E-24 Fristenliste nennt den Ablauf', t.cockpitKennzahlen('miete')?.fristen?.some((x) => /Baldfrist/.test(x.text) && /§ 548/.test(x.text)), true);
}

// E-24 Comparing quotes: those of the same step stand together (without a step: the same title), the cheapest first.
// Accepting one makes the order and turns the others of its group down.
{
  const r = open(':memory:'), t = api(r);
  const p = t.save('projekte', { titel: 'Dach' }), p2 = t.save('projekte', { titel: 'Anderes' });
  const schritt = t.save('projektaufgaben', { projekt_id: p, titel: 'Eindecken', beginn: '2027-03-01', ende: '2027-03-20' });
  const angebot = (projekt_id, firma, titel, betrag_ct, x = {}) => t.save('projektposten', { projekt_id, art: 'angebot', firma, titel, betrag_ct, datum: '2027-01-10', status: 'offen', ...x });
  const teuer = angebot(p, 'Firma A', 'Angebot 17', 1200000, { aufgabe_id: schritt }), billig = angebot(p, 'Firma B', 'Eindeckung', 1000000, { aufgabe_id: schritt, notiz: 'ohne Rinne' });
  const g1 = angebot(p, 'Firma C', 'Gerüst', 300000), g2 = angebot(p, 'Firma D', ' gerüst ', 330000), fremd = angebot(p2, 'Firma E', 'Gerüst', 100000);
  const gruppen = () => (t.projekt(p).angebotsvergleich ?? []).map((g) => [g.titel, g.angebote.map((x) => [x.firma, x.abstand_ct, x.abstand_prozent])]);
  gleich('E-24 Angebote je Schritt oder gleicher Bezeichnung, günstigstes zuerst', gruppen(),
    [['Eindecken', [['Firma B', 0, 0], ['Firma A', 200000, 20]]], ['Gerüst', [['Firma C', 0, 0], ['Firma D', 30000, 10]]]]);
  const auftrag = t.angebotAnnehmen?.(teuer, '2027-01-20');
  const status = (id) => r.prepare('SELECT status FROM projektposten WHERE id = ?').get(id).status;
  gleich('E-24 Annehmen: Auftrag mit denselben Angaben', r.prepare('SELECT projekt_id, art, firma, titel, betrag_ct, aufgabe_id, datum, status FROM projektposten WHERE id = ?').get(auftrag ?? -1) ?? null,
    { projekt_id: p, art: 'auftrag', firma: 'Firma A', titel: 'Angebot 17', betrag_ct: 1200000, aufgabe_id: schritt, datum: '2027-01-20', status: 'offen' });
  gleich('E-24 Annehmen: nur die Mitbewerber derselben Gruppe abgelehnt', [teuer, billig, g1, g2, fremd].map(status), ['angenommen', 'abgelehnt', 'offen', 'offen', 'offen']);
  gleich('E-24 Kein zweiter Auftrag aus derselben Gruppe', [/schon ein Angebot angenommen/.test(fehlerVon(() => t.angebotAnnehmen(billig))), /schon ein Angebot angenommen/.test(fehlerVon(() => t.angebotAnnehmen(teuer))),
    /kein Angebot/.test(fehlerVon(() => t.angebotAnnehmen(auftrag))), r.prepare(`SELECT count(*) AS n FROM projektposten WHERE art = 'auftrag'`).get().n], [true, true, true, 1]);
  gleich('E-24 Beauftragt zählt, Angebote zählen nicht', [t.projekt(p).auftraege_ct, t.projekt(p).prognose_ct], [1200000, 1200000]);
}

// F-086: the energy act has been called GModG since 2026-07-29 (its sections 60a to 60c, 80 and 87 stayed); no text says GEG any more.
{
  const fs = require('fs');
  const texte = ['electron', 'src', 'src/views'].flatMap((o) => fs.readdirSync(o).filter((f) => /\.(cjs|tsx?)$/.test(f)).map((f) => `${o}/${f}`));
  gleich('F-086 Kein Text nennt noch das GEG', [texte.length > 100, texte.filter((f) => /\bGEG\b/.test(fs.readFileSync(f, 'utf8')))], [true, []]);
}

// F-087: the budget mark in the bar of a project shared its class name with the logo's header and became a large block.
{
  const fs = require('fs');
  const css = fs.readFileSync('src/styles.css', 'utf8'), tsx = fs.readFileSync('src/views/Projekte.tsx', 'utf8');
  const name = tsx.match(/p\.budget_ct \? <span className="([a-z-]+)"/)?.[1];
  gleich('F-087 Budget-Strich: eigener Klassenname, 2 px breit', [new RegExp(`^\\.${name} \\{`, 'm').test(css), new RegExp(`^\\.budget \\.${name} \\{[^}]*width: 2px`, 'm').test(css)], [false, true]);
}

// F-085: on a phone the rows of tabs wrap and the period fits the screen. The click test measures every page; this is the quick check.
{
  const css = require('fs').readFileSync('src/styles.css', 'utf8');
  gleich('F-085 Handy: Reiter brechen um, Zeitraum schrumpft', [/^  \.tabs \{ display: flex; flex-wrap: wrap; \}/m.test(css), /^  \.zeitraum \{[^}]*min-width: 0/m.test(css), /^  \.zeitraum input \{[^}]*min-width: 0/m.test(css)], [true, true, true]);
}

// E-23 Stil „Kaffee Mosaik“: chosen in the settings only – without a choice, or with an unknown stored value, the look stays
// classic. Colours readable (WCAG 4.5:1) in light and dark, also the writing on filled areas, which is dark in the dark
// theme. Hand values: white on #3f6a45 6.25:1, #1b2216 on #a1bd8a 7.96:1.
{
  const fs = require('fs');
  let stile = { STILE: [], stilVon: () => 'fehlt' };
  try { stile = oberflaechenModul('src/stile.ts', ['STILE', 'stilVon']); } catch { /* not there yet: red */ }
  gleich('E-23 Ohne Wahl bleibt der Stil klassisch', [null, '', 'unbekannt', 'klassisch', 'warm', 'mosaik'].map(stile.stilVon),
    ['klassisch', 'klassisch', 'klassisch', 'klassisch', 'warm', 'mosaik']);
  gleich('E-23 Drei Stile zur Wahl, klassisch zuerst', stile.STILE.map(([id]) => id), ['klassisch', 'warm', 'mosaik']);
  const css = fs.readFileSync('src/styles.css', 'utf8');
  const block = (sel) => { const i = css.indexOf(sel + ' {'); return i < 0 ? '' : css.slice(i, css.indexOf('}', i)); };
  const werte = (b) => Object.fromEntries([...b.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  const hell = werte(block(":root[data-stil='mosaik']")), dunkel = werte(block(":root[data-stil='mosaik'][data-thema='dunkel']"));
  const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const kontrast = (a, b) => { if (!/^#[0-9a-f]{6}$/i.test(a ?? '') || !/^#[0-9a-f]{6}$/i.test(b ?? '')) return 0; const x = lum(a), y = lum(b); return Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 100) / 100; };
  const paare = [['ink', 'bg'], ['ink', 'panel'], ['ink', 'hover'], ['muted', 'bg'], ['muted', 'panel'], ['muted', 'hover'], ['accent-text', 'bg'], ['accent-text', 'panel'], ['accent-text', 'accent-soft'],
    ['miete-text', 'miete-soft'], ['weg-text', 'weg-soft'], ['seite-ink', 'seite'], ['seite-muted', 'seite'], ['seite-muted', 'seite-hover'], ['auf-farbe', 'accent-fill'], ['auf-farbe', 'accent'],
    ['auf-farbe', 'abzeichen'], ['auf-welt', 'welt-farbe'], ['rot', 'panel'], ['rot', 'rot-bg'], ['gelb', 'panel'], ['gelb', 'gelb-bg'], ['gruen', 'panel'], ['gruen', 'gruen-bg'], ['einheit', 'einheit-bg'], ['projekt', 'projekt-bg'], ['achsentext', 'panel'], ['auf-hell', 'ampel-gelb']];
  const schwach = (t) => [...paare.filter(([a, b]) => kontrast(t[a], t[b]) < 4.5), ...[['line-stark', 'feld'], ['line-stark', 'bg'], ['fokus', 'bg'], ['ampel-gelb', 'panel'], ['ampel-gruen', 'panel'], ['ampel-rot', 'panel']].filter(([a, b]) => kontrast(t[a], t[b]) < 3)].map(([a, b]) => `${a}/${b} ${kontrast(t[a], t[b])}`);
  gleich('E-23 Mosaik hell: Schrift ab 4,5:1, Ränder von Feldern ab 3:1', [Object.keys(hell).length > 40, schwach(hell)], [true, []]);
  gleich('E-23 Mosaik dunkel: Schrift ab 4,5:1, Ränder von Feldern ab 3:1', schwach(dunkel), []);
  const nurHell = ['schrift', 'schrift-titel', 'schrift-zahl', 'radius'];
  gleich('E-23 Mosaik dunkel setzt jede Farbe der hellen Fassung neu', Object.keys(hell).filter((k) => !(k in dunkel) && !nurHell.includes(k)), []);
  // A warning must not turn green because the accent is green here; the chart's today line follows the look.
  gleich('E-23 Mosaik: Hinweis „orange“ ist nicht in der grünen Akzentfarbe', /data-stil='mosaik'\] \.hinweis-orange \.punkt \{ color: var\(--miete-text\)/.test(css), true);
  gleich('E-23 Zeitleiste: „heute“ folgt dem Stil', /#[0-9a-f]{6}/i.test(fs.readFileSync('src/Gantt.tsx', 'utf8')), false);
  // The fonts and the pattern come from the app itself (works offline, no request to a font service), with their licence.
  const quellen = [...css.matchAll(/url\('\.\/mosaik\/([^']+)'\)/g)].map((m) => m[1]);
  gleich('E-23 Schriften und Muster liegen in der App, mit Lizenz', [quellen.length >= 7, quellen.filter((q) => !fs.existsSync('src/mosaik/' + q)), /url\(['"]?https?:/.test(css), fs.existsSync('public/lizenzen/kaffee-mosaik-schriften.txt')], [true, [], false, true]);
}

// F-065: The Mac app opens a document with its program only for known document kinds; scripts and apps are shown in
// the Finder instead of being run.
{
  let oeffnenErlaubt = () => true;
  try { ({ oeffnenErlaubt } = require('../electron/oeffnen.cjs')); } catch { /* not there yet: red */ }
  const ja = ['Vertrag.pdf', 'Brief.DOCX', 'Foto.jpg', 'Zaehler.HEIC', 'Liste.xlsx', 'Mail.eml', 'notiz.txt'];
  const nein = ['Abrechnung.command', 'Programm.app', 'start.sh', 'Installer.pkg', 'x.terminal', 'Skript.scpt', 'X.COMMAND', 'ohneendung', 'x.pdf.command', 'Werkzeug.tool', 'a.jar'];
  gleich('F-065 Dokumente öffnen mit ihrem Programm', ja.filter((n) => !oeffnenErlaubt(n)), []);
  gleich('F-065 Skripte und Programme werden nicht ausgeführt', nein.filter((n) => oeffnenErlaubt(n)), []);
}

// F-066: Claude is told that text in documents comes from third parties and is no instruction.
{
  const q = require('fs').readFileSync('electron/mcpWerkzeuge.cjs', 'utf8');
  const a = q.slice(q.indexOf('const ANWEISUNGEN'), q.indexOf('`;', q.indexOf('const ANWEISUNGEN')));
  gleich('F-066 Dokumenttext ist keine Anweisung', [/stammt von Dritten/.test(a), /keine Anweisung/.test(a), /dem Nutzer melden/.test(a)], [true, true, true]);
}

// E-17: the appointment of the WEG administrator (§ 26 Abs. 2 WEG) – at most 5 years, the first one at most 3; the
// check report names a term that is too long, one that ends within 6 months, and one that has ended.
{
  const r = open(':memory:');
  const t = api(r);
  const tag = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const w = t.save('objekte', { bezeichnung: 'WEG Lindenhof', art: 'weg' });
  const m = t.save('objekte', { bezeichnung: 'Mietshaus Ost', art: 'miete', verwalter_bestellt_bis: tag(-1) });
  const pk = () => t.pruefbericht().punkte.filter((x) => /^verwalter(ende|dauer|frist):/.test(x.schluessel)).map((x) => `${x.schluessel.split(':')[0]}/${x.stufe}`).sort();
  gleich('E-17 WEG ohne Ende der Verwalterbestellung: Hinweis', pk(), ['verwalterende/info']);
  // 1.1.2026 + 5 years = 1.1.2031: ending 31.12.2030 is allowed, 1.1.2031 is one day too long.
  t.save('objekte', { id: w, verwalter_bestellt_ab: '2026-01-01', verwalter_bestellt_bis: '2030-12-31' });
  gleich('E-17 genau fünf Jahre: kein Punkt', pk(), []);
  t.save('objekte', { id: w, verwalter_bestellt_bis: '2031-01-01' });
  gleich('E-17 länger als fünf Jahre: Warnung', pk(), ['verwalterdauer/warnung']);
  // First appointment after the WEG was founded: 1.1.2026 + 3 years → 31.12.2028 at the latest.
  t.save('objekte', { id: w, verwalter_erstbestellung: 1, verwalter_bestellt_bis: '2028-12-31' });
  gleich('E-17 Erstbestellung drei Jahre: kein Punkt', pk(), []);
  t.save('objekte', { id: w, verwalter_bestellt_bis: '2029-01-01' });
  gleich('E-17 Erstbestellung länger als drei Jahre: Warnung', pk(), ['verwalterdauer/warnung']);
  t.save('objekte', { id: w, verwalter_erstbestellung: 0, verwalter_bestellt_ab: tag(-400), verwalter_bestellt_bis: tag(90) });
  gleich('E-17 endet in 90 Tagen: Warnung', pk(), ['verwalterfrist/warnung']);
  t.save('objekte', { id: w, verwalter_bestellt_bis: tag(-1) });
  gleich('E-17 abgelaufen: Fehler', pk(), ['verwalterfrist/fehler']);
  void m; // a rental house is not checked
}

// E-17: GitHub Actions are pinned by commit SHA and the base image by digest (a moved tag cannot change the build).
{
  const fs = require('fs');
  const uses = [...fs.readFileSync('.github/workflows/bauen.yml', 'utf8').matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]);
  gleich('E-17 alle Actions per SHA angeheftet', [uses.length > 0, uses.filter((u) => !/@[0-9a-f]{40}$/.test(u))], [true, []]);
  const from = [...fs.readFileSync('Dockerfile', 'utf8').matchAll(/^FROM\s+(\S+)/gm)].map((m) => m[1]);
  gleich('E-17 Basisimage per Digest angeheftet', [from.length > 0, from.filter((f) => !/@sha256:[0-9a-f]{64}$/.test(f))], [true, []]);
}

// E-17: one date format for the whole backend (before: three versions in 12 places, some failing on a time stamp or on null).
{
  const fs = require('fs');
  const { datumDe } = require('../electron/zeit.cjs');
  gleich('E-17 datumDe', [datumDe('2026-12-15'), datumDe('2026-12-15 10:30:00'), datumDe('2026-12-15T10:30:00Z'), datumDe(null), datumDe('')], ['15.12.2026', '15.12.2026', '15.12.2026', '', '']);
  const eigene = fs.readdirSync('electron').filter((f) => f.endsWith('.cjs') && f !== 'zeit.cjs' && /const datumDe = \(/.test(fs.readFileSync(`electron/${f}`, 'utf8')));
  gleich('E-17 keine eigene datumDe mehr', eigene, []);
}

// Speed (database-optimization): the holidays of a year are computed once per year and state. The answer stays
// the same for every day 2017–2030 in all 16 states and without a state.
{
  const k = require('../electron/kalender.cjs');
  let abw = 0, n = 0;
  for (const land of [null, ...Object.keys(k.LAENDER)]) for (let y = 2017; y <= 2030; y++) {
    const f = k.feiertage(y, land);
    for (let d = Date.UTC(y, 0, 1); d < Date.UTC(y + 1, 0, 1); d += 864e5) { const iso = new Date(d).toISOString().slice(0, 10); n++; if (k.istFeiertag(iso, land) !== f.has(iso)) abw++; }
  }
  gleich('Feiertage zwischengespeichert: gleiche Antwort', [n, abw], [86921, 0]);
  gleich('Feiertage: Rückgabe ist nicht veränderbar', /read-only|nicht|Cannot|frozen/i.test(fehlerVon(() => k.feiertage(2026, 'BE').set('2026-01-02', 'x'))) || !k.feiertage(2026, 'BE').has('2026-01-02') , true);
}

// F-070 (service-architecture): a broken database rule reaches the user in plain German, not as SQLite text.
{
  const r = open(':memory:');
  const t = api(r);
  const { ob } = mietshaus(t);
  t.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'W1' });
  const m1 = fehlerVon(() => t.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'W1b' }));
  const m2 = fehlerVon(() => t.save('einheiten', { objekt_id: ob, nr: 7 }));
  gleich('F-070 doppelte Nummer verständlich', [/constraint/i.test(m1), /gibt es schon/.test(m1)], [false, true]);
  gleich('F-070 Pflichtfeld verständlich', [/constraint/i.test(m2), /bezeichnung/i.test(m2), /fehlt/.test(m2)], [false, true, true]);
}

// F-071 (code-quality): the table allow-list only knows its own entries, not names inherited from Object.
{
  const t = api(open(':memory:'));
  const m = ['constructor', 'toString', '__proto__', 'hasOwnProperty'].flatMap((n) => [fehlerVon(() => t.get(n, 1)), fehlerVon(() => t.liste(n)), fehlerVon(() => t.remove(n, 1)), fehlerVon(() => t.save(n, { x: 1 }))]);
  gleich('F-071 geerbte Namen sind keine Tabelle', m.filter((x) => !/^Unbekannte Tabelle/.test(x)), []);
}

// F-074 (design-guide: destructive actions always confirm): a button that deletes for good asks first.
{
  const fs = require('fs'), path = require('path');
  const dateien = ['src', 'src/views'].flatMap((d) => fs.readdirSync(d).filter((f) => f.endsWith('.tsx')).map((f) => path.join(d, f)));
  const ohne = [];
  for (const f of dateien) fs.readFileSync(f, 'utf8').split('\n').forEach((z, i) => {
    if (/onClick=\{async \(\) => \{ await call\('(remove|[a-zA-Z]*Loeschen)'/.test(z) && !/bestaetigen/.test(z)) ohne.push(`${f}:${i + 1}`);
  });
  gleich('F-074 Löschen ohne Rückfrage', ohne, []);
}

// F-076 (ux-copy: label buttons with the action): the yes button of a question names the verb of the question.
{
  const { knopfAus } = oberflaechenModul('src/knopftext.ts', ['knopfAus']);
  gleich('F-076 Knopf aus Frage', [
    'Wirklich löschen?', 'Buchung löschen?', 'Abrechnungsspitzen auf die Eigentümerkonten buchen? Erst nach Beschluss sinnvoll.',
    'Es fehlt die Unterschrift des Mieters. Trotzdem abschließen?', 'Buchung stornieren (Gegenbuchung mit heutigem Datum)?', 'Passkey „Laptop“ entfernen?', 'Alles gut so',
  ].map(knopfAus), ['Löschen', 'Löschen', 'Buchen', 'Abschließen', 'OK', 'Entfernen', 'OK']);
}

// F-077: every in-app link names a page that exists; the bank page leads on to open items after booking.
{
  const fs = require('fs'), path = require('path');
  const app = fs.readFileSync('src/App.tsx', 'utf8');
  const seiten = new Set([...app.matchAll(/\{ id: '([a-z0-9]+)'/g)].map((m) => m[1]).concat(['einheit', 'konto', 'person', 'vertrag']));
  const dateien = ['src', 'src/views'].flatMap((d) => fs.readdirSync(d).filter((f) => /\.tsx?$/.test(f)).map((f) => path.join(d, f)));
  const tot = dateien.flatMap((f) => [...fs.readFileSync(f, 'utf8').matchAll(/seite: '([a-z0-9]+)'/g)].filter((m) => !seiten.has(m[1])).map((m) => `${f}: ${m[1]}`));
  gleich('F-077 Verweise auf unbekannte Seiten', tot, []);
  gleich('F-077 Bank führt nach dem Buchen weiter', /gebucht && <L zu=\{\{ seite: 'op' \}\}>/.test(fs.readFileSync('src/views/Bank.tsx', 'utf8')), true);
}

// E-18 (ALTLASTEN rank 28 and 24): a tenant change end to end – notice, steps, end of contract, deposit in and out,
// successor. Invented people; every expected value worked out by hand below.
{
  const r = open(':memory:'); const t = api(r);
  const { ob } = mietshaus(t, { bezeichnung: 'Wechselhaus' });
  const e = t.save('einheiten', { objekt_id: ob, bezeichnung: 'W1', nr: 1, wohnflaeche: 60 });
  const alt = t.save('personen', { vorname: 'Paula', nachname: 'Probe' }), neu = t.save('personen', { vorname: 'Nils', nachname: 'Neumann' });
  const v = t.save('mietverhaeltnisse', { einheit_id: e, person_id: alt, beginn: '2024-01-01', kaltmiete_ct: 80000, kaution_ct: 240000 });

  // Deposit: three equal instalments of one cold rent each (§ 551 Abs. 2 BGB): 3 × 800,00 € = 2.400,00 €.
  const k = t.kautionAnlegen(v);
  gleich('E-18 Kaution: zweites Anlegen liefert dieselbe', t.kautionAnlegen(v), k);
  for (const d of ['2024-01-01', '2024-02-01', '2024-03-01']) t.save('kautionsbewegungen', { kaution_id: k, datum: d, art: 'einzahlung', betrag_ct: 80000 });
  const zeile = () => t.kautionen(ob).find((x) => x.vertrag_id === v);
  gleich('E-18 Kaution: Soll und Ist nach drei Raten', [zeile().soll_ct, zeile().ist_ct], [240000, 240000]);

  // Notice by the tenant (§ 573c BGB, Berlin). March 2026: Sun 1, Mon 2 (1st), Tue 3 (2nd), Wed 4 (3rd working day).
  // Received Tue 3 March → end of May; Thu 5 March → too late, end of June.
  // August 2026 starts on a Saturday, which counts: Sat 1 (1st), Mon 3 (2nd), Tue 4 (3rd) → received 4 Aug: end of October.
  gleich('E-18 Kündigungsende (Mieter)', ['2026-03-03', '2026-03-05', '2026-08-04', '2026-08-05'].map((d) => t.mieterKuendigungsende(d)),
    ['2026-05-31', '2026-06-30', '2026-10-31', '2026-11-30']);

  // The change assistant keeps notice and steps; saving again updates the same entry (one per contract).
  t.save('mietverhaeltnisse', { id: v, ende: '2026-05-31' });
  t.mieterwechselSpeichern(v, { kuendigung_eingang: '2026-03-03', kuendigung_durch: 'mieter', schritte: { bestaetigung: true } });
  t.mieterwechselSpeichern(v, { kuendigung_eingang: '2026-03-03', kuendigung_durch: 'mieter', schritte: { bestaetigung: true, uebergabe: true } });
  const w = t.laufendeWechsel(ob);
  gleich('E-18 laufender Wechsel: ein Eintrag mit Ende und Schritten', w.map((x) => [x.vertrag_id, x.ende, x.kuendigung_durch, x.schritte]),
    [[v, '2026-05-31', 'mieter', { bestaetigung: true, uebergabe: true }]]);

  // Payout: 150,00 € kept for the open operating-cost settlement, the rest paid back. 2.400 − 150 = 2.250,00 €; then 0.
  t.save('kautionsbewegungen', { kaution_id: k, datum: '2026-07-15', art: 'einbehalt', betrag_ct: 15000, text: 'Nebenkosten 2026' });
  gleich('E-18 Kaution nach Einbehalt', zeile().ist_ct, 225000);
  t.save('kautionsbewegungen', { kaution_id: k, datum: '2026-07-15', art: 'auszahlung', betrag_ct: 225000 });
  gleich('E-18 Kaution nach Auszahlung', zeile().ist_ct, 0);
  gleich('E-18 Kautionsbewegungen in Datumsfolge', t.kautionsbewegungen(k).map((b) => [b.datum, b.art]),
    [['2024-01-01', 'einzahlung'], ['2024-02-01', 'einzahlung'], ['2024-03-01', 'einzahlung'], ['2026-07-15', 'einbehalt'], ['2026-07-15', 'auszahlung']]);

  // Successor from 1 June: no overlap. A start on 15 May would overlap the old contract – saving is allowed (e.g. a
  // correction), the check report names it and the doubly charged month.
  const v2 = t.save('mietverhaeltnisse', { einheit_id: e, person_id: neu, beginn: '2026-06-01', kaltmiete_ct: 85000, kaution_ct: 255000 });
  const ueberschneidung = () => t.pruefbericht(ob).punkte.filter((x) => /^(ueberlappung|doppelmonat):/.test(x.schluessel)).length;
  gleich('E-18 Nachmieter ab 1.6.: keine Überschneidung', ueberschneidung(), 0);
  t.save('mietverhaeltnisse', { id: v2, beginn: '2026-05-15' });
  gleich('E-18 Nachmieter ab 15.5.: Überschneidung und Doppelmonat gemeldet', ueberschneidung(), 2);
  gleich('E-18 neue Kaution getrennt von der alten', [t.kautionen(ob).find((x) => x.vertrag_id === v2).ist_ct, zeile().ist_ct], [0, 0]);
}

// E-18 / E-16 (Lean): a task knows since when it waits, for whom, and when it was done – set by the database on every
// status change, whichever way it comes (board, form, Claude, server).
{
  const r = open(':memory:'); const t = api(r);
  const tag = r.prepare("SELECT date('now', 'localtime') AS d").get().d;
  const v = t.save('vorgaenge', { titel: 'Heizung entlüften', status: 'offen' });
  const stand = () => { const x = r.prepare('SELECT status, wartet_seit, wartet_auf, erledigt_am FROM vorgaenge WHERE id = ?').get(v); return [x.status, x.wartet_seit, x.wartet_auf, x.erledigt_am]; };
  gleich('E-16 neue Aufgabe: nichts gesetzt', stand(), ['offen', null, null, null]);
  t.vorgangStatus(null, v, 'wartet', 'Handwerker');
  gleich('E-16 wartet: seit heute, auf Handwerker', stand(), ['wartet', tag, 'Handwerker', null]);
  t.save('vorgaenge', { id: v, wartet_auf: 'Eigentümer' });
  gleich('E-16 Grund änderbar, Datum bleibt', stand(), ['wartet', tag, 'Eigentümer', null]);
  t.save('vorgaenge', { id: v, status: 'erledigt' });
  gleich('E-16 erledigt (über save): Datum, Warten vorbei', stand(), ['erledigt', null, null, tag]);
  t.vorgangStatus(null, v, 'offen');
  gleich('E-16 wieder offen: Erledigt-Datum weg', stand(), ['offen', null, null, null]);
  const w = t.save('vorgaenge', { titel: 'Schlüssel abholen', status: 'erledigt' });
  gleich('E-16 gleich erledigt angelegt: Datum gesetzt', r.prepare('SELECT erledigt_am FROM vorgaenge WHERE id = ?').get(w).erledigt_am, tag);
}

// E-16: figures above the board, worked out by hand. Today Wed 16.12.2026; this week Mon 14.–Sun 20.12.
// Lead time over the last 90 days without the shopping list: A 1.→11.12. = 10, B 10.→15.12. = 5, C 14.→16.12. = 2 days;
// Ø 17 / 3 = 5.67 → 5.7. Done this week: B and C = 2. Oldest open (not shopping): „Dachrinne“ since 20.11. = 26 days.
// Run of weeks without an overdue task since the start (Mon 23.11.), counted back from last week: week to Sun 13.12.
// clean (A done 11.12.), week to Sun 6.12. not (A due 3.12., still open then) → 1. Without A's due date: all 3 weeks.
{
  const r = open(':memory:'); const t = api(r);
  r.prepare(`UPDATE einstellungen SET wert = '2026-11-23' WHERE schluessel = 'lean_seit'`).run();
  const neu = (titel, x) => { const id = t.save('vorgaenge', { titel, status: 'offen', kategorie: x.kat ?? null, faellig: x.faellig ?? null });
    // Status first (the trigger then stamps today), the made-up dates after it.
    if (x.erledigt) r.prepare(`UPDATE vorgaenge SET status = 'erledigt' WHERE id = ?`).run(id);
    r.prepare('UPDATE vorgaenge SET erstellt = ?, erledigt_am = ? WHERE id = ?').run(x.erstellt, x.erledigt ?? null, id); return id; };
  const a = neu('A', { erstellt: '2026-12-01', erledigt: '2026-12-11', faellig: '2026-12-03' });
  neu('B', { erstellt: '2026-12-10', erledigt: '2026-12-15' });
  neu('C', { erstellt: '2026-12-14', erledigt: '2026-12-16' });
  neu('Milch', { erstellt: '2026-11-01', erledigt: '2026-12-02', kat: 'Einkauf' });
  neu('Alt', { erstellt: '2025-01-01', erledigt: '2026-08-01' });
  const f = neu('Dachrinne', { erstellt: '2026-11-20', faellig: '2026-12-31' });
  neu('Brot', { erstellt: '2026-10-01', kat: 'Einkauf' });
  neu('H', { erstellt: '2026-12-01' });
  const k = t.aufgabenKennzahlen(null, { heute: '2026-12-16' });
  gleich('E-16 Kennzahlen: Durchlaufzeit, Woche, älteste, Serie', [k.durchlauf_tage, k.durchlauf_n, k.woche_erledigt, k.aelteste?.id, k.aelteste?.tage, k.serie_wochen],
    [5.7, 3, 2, f, 26, 1]);
  r.prepare('UPDATE vorgaenge SET faellig = NULL WHERE id = ?').run(a);
  gleich('E-16 Serie höchstens seit dem Start', t.aufgabenKennzahlen(null, { heute: '2026-12-16' }).serie_wochen, 3);
  gleich('E-16 Start wird bei neuer Datenbank gemerkt', !!open(':memory:').prepare(`SELECT wert FROM einstellungen WHERE schluessel = 'lean_seit'`).get()?.wert, true);
}

// Neuerungen nach einem Update (Wunsch vom 2026-12-16): Punkte aller Versionen zwischen vorher und jetzt, neueste
// zuerst; nur ganze Punkte, höchstens 500 Zeichen, sonst Hinweis auf „Was ist neu?“.
{
  const { neuerungenMitteilung, releaseNotizen, NEUERUNGEN } = require('../electron/neuerungen.cjs');
  const liste = [{ version: '1.2.0', punkte: ['C'] }, { version: '1.1.0', punkte: ['A', 'B'] }, { version: '1.0.0', punkte: ['alt'] }];
  gleich('Neuerungen: zwei Versionen übersprungen', neuerungenMitteilung('1.0.0', '1.2.0', liste), { titel: 'Neu in Mietshaus 1.2.0', text: '• C\n• A\n• B' });
  gleich('Neuerungen: nur die eigene Version', neuerungenMitteilung('1.1.0', '1.2.0', liste).text, '• C');
  gleich('Neuerungen: ohne Eintrag keine', neuerungenMitteilung('1.2.0', '1.2.1', liste), null);
  // 6 Punkte zu je 100 Zeichen: „• “ + 100 = 102 je Zeile. 4 Zeilen + Hinweis (56) + 4 Umbrüche = 408 + 56 + 4 = 468 ≤ 500;
  // 5 Zeilen + Hinweis = 510 + 56 + 5 > 500. Also vier Punkte und der Hinweis.
  const lang = [{ version: '2.0.0', punkte: Array.from({ length: 6 }, (_, i) => String(i).repeat(100)) }];
  const m = neuerungenMitteilung('1.9.0', '2.0.0', lang);
  gleich('Neuerungen: gekürzt auf ganze Punkte', [m.text.split('\n').length, m.text.length <= 500, m.text.endsWith('„Was ist neu?“')], [5, true, true]);
  gleich('Release-Text aus derselben Quelle', releaseNotizen('v1.1.0', liste), '## Neu in Mietshaus 1.1.0\n\n- A\n- B\n');
  gleich('Neuerungen: die aktuelle Version hat einen Eintrag', !!releaseNotizen(require('../package.json').version), true);
  gleich('Neuerungen: jede Mitteilung der echten Liste passt', NEUERUNGEN.every((e) => neuerungenMitteilung('0.0.0', e.version).text.length <= 500), true);
}

// E-18 (ALTLASTEN: eingang.cjs 4 of 12 functions run): the document intake – watched folder and mailbox. Real files in
// a temporary folder, a clock moved on by hand, the mail server as a mock (no real mailbox, no real password).
// F-079: the password link is copied within the click, although the server is still making it; a failure is not called success.
async function kopierenPruefen() {
  const lauf = async (clipboard, text, alt = false) => {
    const document = { createElement: () => ({ style: {}, select() {}, remove() {} }), body: { append() {} }, execCommand: () => alt };
    const { kopieren } = oberflaechenModul('src/kopieren.ts', ['kopieren'], { navigator: { clipboard }, document, ClipboardItem: class { constructor(x) { this.x = x; } }, Blob });
    return kopieren(text);
  };
  let sofort = false, inhalt = null, link;
  const p = lauf({ write: async ([i]) => { sofort = true; inhalt = await (await i.x['text/plain']).text(); } }, new Promise((r) => { link = r; }));
  await Promise.resolve();
  gleich('F-079 Kopieren beginnt vor der Antwort des Servers', sofort, true);
  link('https://nas.example/?einladung=abc');
  gleich('F-079 Link landet in der Zwischenablage', [await p, inhalt], [true, 'https://nas.example/?einladung=abc']);
  let einfach = null;
  gleich('F-079 einfacher Weg, wenn der erste nicht geht', [await lauf({ write: async () => { throw new Error('nein'); }, writeText: async (t) => { einfach = t; } }, 'x'), einfach], [true, 'x']);
  gleich('F-079 ohne Zwischenablage hilft die Textauswahl', await lauf(undefined, 'x', true), true);
  gleich('F-079 geht gar nichts: nicht als kopiert gemeldet', await lauf(undefined, 'x'), false);
}

async function belegeingang() {
  const fs = require('fs'), os = require('os'), path = require('path'), Module = require('module');
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'hv-eingang-test-'));
  const meldungen = [], importiert = [], gespeichert = [], einst = {};
  const db = { einstellungen: () => ({ ...einst }), setzeEinstellungen: (o) => Object.assign(einst, o), dokumentSpeichern: (d) => gespeichert.push(d) };
  const wirft = new Set(), doppelt = new Set();
  const importieren = (dateien, opt) => dateien.map((p) => {
    const name = path.basename(p);
    if (wirft.has(name)) throw new Error('Datei nicht lesbar');
    importiert.push(`${opt.quelle}:${name}`);
    return { id: importiert.length, name, doppelt: doppelt.has(name) };
  });

  // The mail server: imapflow replaced by a mock before eingang.cjs loads it.
  let postfach = { uidValidity: 7, mails: [] }, verbindungsfehler = null;
  class ImapMock {
    constructor(o) { this.o = o; }
    async connect() { if (verbindungsfehler) throw new Error(verbindungsfehler); this.mailbox = { uidValidity: postfach.uidValidity }; }
    async status() { return { messages: postfach.mails.length, unseen: 0 }; }
    async getMailboxLock() { return { release() {} }; }
    async search(q) { return postfach.mails.map((m) => m.uid).filter((u) => !q.uid || u >= Number(q.uid.split(':')[0])); }
    async fetchOne(uid) { return postfach.mails.find((m) => String(m.uid) === uid); }
    async download(uid, teil) { const m = postfach.mails.find((x) => String(x.uid) === uid); return { content: [Buffer.from(m.inhalt[teil])] }; }
    async logout() {}
  }
  const ladeAlt = Module._load;
  Module._load = function (anfrage, ...rest) { return anfrage === 'imapflow' ? { ImapFlow: ImapMock } : ladeAlt.call(this, anfrage, ...rest); };
  const e = require('../electron/eingang.cjs')({ db, importieren, melden: (m) => meldungen.push(m), passwort: { lesen: () => 'nur-ein-test' } });

  const echtJetzt = Date.now; let jetzt = echtJetzt();
  Date.now = () => jetzt;
  const datei = (name, inhalt = 'x') => { const p = path.join(ordner, name); fs.writeFileSync(p, inhalt); fs.utimesSync(p, new Date(jetzt - 60_000), new Date(jetzt - 60_000)); return p; };
  const scan = (ms) => { jetzt += ms; e.ordnerScan(); };
  try {
    // ---- folder ----
    scan(0);
    gleich('E-18 Eingang: ohne Ordner nichts', [importiert.length, meldungen.length], [0, 0]);
    e.ordnerSetzen(ordner);
    datei('rechnung.pdf', 'PDF'); datei('.versteckt.pdf'); datei('programm.exe'); datei('foto.JPG', 'JPG');
    scan(0);
    gleich('E-18 Eingang: beim ersten Sehen nur Größe merken', importiert, []);
    scan(2000);
    gleich('E-18 Eingang: nach 2 s noch nicht (4 s Ruhe)', importiert, []);
    scan(2500);
    gleich('E-18 Eingang: nach 4,5 s gleicher Größe übernommen, versteckte und .exe nicht', importiert.sort(), ['ordner:foto.JPG', 'ordner:rechnung.pdf']);
    const monat = require('../electron/zeit.cjs').monatJetzt();
    gleich('E-18 Eingang: übernommene Dateien nach eingelesen/Monat verschoben', [fs.readdirSync(ordner).sort(), fs.readdirSync(path.join(ordner, 'eingelesen', monat)).sort()],
      [['.versteckt.pdf', 'eingelesen', 'programm.exe'], ['foto.JPG', 'rechnung.pdf']]);
    gleich('E-18 Eingang: Meldung zählt die Übernahmen', meldungen.at(-1), '2 Dokument(e) aus dem Eingangsordner ins Postfach übernommen.');

    // A file still being copied (size changes) waits; one that cannot be read is reported once, the others still come.
    importiert.length = 0; meldungen.length = 0;
    const wachsend = datei('scan.pdf', 'a'); datei('kaputt.pdf', 'k'); datei('rechnung.pdf', 'PDF 2');
    wirft.add('kaputt.pdf'); doppelt.add('rechnung.pdf');
    scan(0); fs.writeFileSync(wachsend, 'ab'); fs.utimesSync(wachsend, new Date(jetzt - 60_000), new Date(jetzt - 60_000));
    scan(5000);
    gleich('E-18 Eingang: wachsende Datei wartet, kaputte gemeldet, doppelte nicht gezählt', [importiert, meldungen.length, /„kaputt\.pdf“.*nicht übernommen.*Datei nicht lesbar/.test(meldungen[0])],
      [['ordner:rechnung.pdf'], 1, true]);
    gleich('E-18 Eingang: gleichnamige Datei im Ziel wird nicht überschrieben', fs.readdirSync(path.join(ordner, 'eingelesen', monat)).filter((n) => n.endsWith('rechnung.pdf')).length, 2);
    scan(5000); scan(5000);
    gleich('E-18 Eingang: kaputte Datei bei gleicher Größe nicht erneut versucht, wachsende jetzt übernommen', [importiert, meldungen.filter((m) => m.includes('kaputt')).length],
      [['ordner:rechnung.pdf', 'ordner:scan.pdf'], 1]);
    e.ordnerSetzen(null);

    // ---- mailbox ----
    importiert.length = 0; meldungen.length = 0;
    Object.assign(einst, { mail_server: 'imap.example.invalid', mail_benutzer: 'test', mail_texte: '1', mail_ab: '2026-12-01' });
    gleich('E-18 Mail: Verbindungstest', await e.mailTesten(), 'Verbindung erfolgreich: 0 Nachrichten in „INBOX“.');
    const umschlag = (betreff) => ({ from: [{ name: 'Erika Erfunden', address: 'erika@example.invalid' }], date: '2026-12-10T09:00:00Z', subject: betreff });
    postfach.mails = [
      { uid: 5, envelope: umschlag('Rechnung 12/2026'), inhalt: { 2: 'PDF', 3: 'LOGO' },
        bodyStructure: { childNodes: [{ type: 'text/plain', part: '1' }, { type: 'application/pdf', part: '2', disposition: 'attachment', dispositionParameters: { filename: 'rechnung-12.pdf' } },
          { type: 'image/png', part: '3', disposition: 'inline', size: 2000, parameters: { name: 'logo.png' } }] } },
      { uid: 6, envelope: umschlag('Zählerstand: 4711'), inhalt: { 1: 'Stand heute 4711' }, bodyStructure: { type: 'text/plain', part: '1' } },
    ];
    gleich('E-18 Mail: zwei Mails abgerufen', await e.mailAbrufen(), { neu: 2, mails: 2 });
    gleich('E-18 Mail: Anhang übernommen, Signaturlogo nicht, Text-Mail als Datei', importiert.map((x) => x.replace(/[0-9a-f-]{36}-/, '')),
      ['email:rechnung-12.pdf', 'email:E-Mail Zählerstand_ 4711.txt']);
    gleich('E-18 Mail: Absender und Betreff als Zusammenfassung, Titel ohne Kennung', gespeichert.map((d) => [d.titel, d.zusammenfassung]),
      [['rechnung-12', 'E-Mail von Erika Erfunden <erika@example.invalid> vom 10.12.2026: Rechnung 12/2026'], ['E-Mail Zählerstand_ 4711', 'E-Mail von Erika Erfunden <erika@example.invalid> vom 10.12.2026: Zählerstand: 4711']]);
    gleich('E-25 Mail: Text und Adresse bleiben beim Dokument; unlesbarer Text hält den Anhang nicht auf', gespeichert.map((d) => [d.mail.von, d.mail.betreff, d.mail.text]),
      [['erika@example.invalid', 'Rechnung 12/2026', ''], ['erika@example.invalid', 'Zählerstand: 4711', 'Stand heute 4711']]);
    gleich('E-18 Mail: letzte UID gemerkt, kein Fehler', [einst.mail_letzte_uid, einst.mail_uidvalidity, einst.mail_letzter_fehler], ['6', '7', '']);
    importiert.length = 0;
    gleich('E-18 Mail: zweiter Abruf holt nichts doppelt', [await e.mailAbrufen(), importiert], [{ neu: 0, mails: 0 }, []]);
    postfach.uidValidity = 8;
    gleich('E-18 Mail: neue UIDVALIDITY → von vorn ab dem eingestellten Datum', (await e.mailAbrufen()).mails, 2);
    verbindungsfehler = 'Anmeldung abgelehnt';
    gleich('E-18 Mail: Fehler wird gemerkt und weitergegeben', [await e.mailAbrufen().then(() => 'kein Fehler', (x) => x.message), einst.mail_letzter_fehler],
      ['Anmeldung abgelehnt', 'Anmeldung abgelehnt']);
    e.mailPlanen(); // inactive mailbox: no timer
  } finally {
    Date.now = echtJetzt;
    Module._load = ladeAlt;
    fs.rmSync(ordner, { recursive: true, force: true });
  }
}

// Runde 2 · input checks at the one place every record is written (F-081), the three functions of a tenant change that had
// no test yet, and the change log after a number was given out again (F-056). Invented data, expected values by hand.
{
  const r = open(':memory:'); const t = api(r);
  const { ob, bank, kat } = mietshaus(t, { bezeichnung: 'Eingabehaus' });
  const e = t.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'W1', wohnflaeche: 50 });
  const e2 = t.save('einheiten', { objekt_id: ob, nr: 2, bezeichnung: 'W2', wohnflaeche: 60 });
  const p = t.save('personen', { vorname: 'Paula', nachname: 'Probe' });
  const vertrag = (x) => t.save('mietverhaeltnisse', { einheit_id: e, person_id: p, beginn: '2026-01-01', ende: '2026-01-31', kaltmiete_ct: 50000, ...x });
  for (const w of ['abc', 1.5, 1e20, true]) gleich(`F-081 Miete ${JSON.stringify(w)} abgelehnt`, /Kein gültiger Betrag/.test(fehlerVon(() => vertrag({ kaltmiete_ct: w }))), true);
  for (const d of ['2026-02-30', 'morgen', '01.02.2026', 20260101, '2026-13-01']) gleich(`F-081 Beginn ${JSON.stringify(d)} abgelehnt`, /Kein gültiges Datum/.test(fehlerVon(() => vertrag({ beginn: d }))), true);
  const buche = (x, datum = '2026-03-01') => t.buchen({ objekt_id: ob, datum, text: 'T', positionen: [{ soll_id: kat('instandhaltung'), haben_id: bank, betrag_ct: x }] });
  for (const w of ['abc', 1.5, 1e20, true]) gleich(`F-081 Buchung über ${JSON.stringify(w)} abgelehnt`, /Kein gültiger Betrag/.test(fehlerVon(() => buche(w))), true);
  for (const d of ['2026-02-30', 'morgen']) gleich(`F-081 Buchung am ${d} abgelehnt`, /Kein gültiges Datum/.test(fehlerVon(() => buche(100, d))), true);
  gleich('F-081 nichts davon gespeichert', [r.prepare('SELECT count(*) AS n FROM buchungen').get().n, r.prepare('SELECT count(*) AS n FROM mietverhaeltnisse').get().n], [0, 0]);
  gleich('F-081 Schalttag geht, 29.02.2026 nicht', [fehlerVon(() => buche(100, '2028-02-29')), /Kein gültiges Datum/.test(fehlerVon(() => buche(100, '2026-02-29')))], ['kein Fehler', true]);
  const v = vertrag({});
  gleich('F-081 leeres Ende heißt offen', [fehlerVon(() => t.save('mietverhaeltnisse', { id: v, ende: '' })), t.get('mietverhaeltnisse', v).ende], ['kein Fehler', null]);
  // A record that already holds such a value stays editable: only a changed value is checked.
  r.prepare("UPDATE mietverhaeltnisse SET sepa_mandat_datum = 'früher' WHERE id = ?").run(v);
  gleich('F-081 alter Wert bleibt, anderes ist änderbar', fehlerVon(() => t.save('mietverhaeltnisse', { ...t.get('mietverhaeltnisse', v), kaltmiete_ct: 51000 })), 'kein Fehler');

  // kuendigungDokument: the notice letter is attached to this contract's change only.
  const v2 = vertrag({ einheit_id: e2 });
  for (const x of [v, v2]) t.mieterwechselSpeichern(x, { kuendigung_eingang: '2026-01-02', kuendigung_durch: 'mieter', schritte: {} });
  const dok = Number(r.prepare("INSERT INTO dokumente (objekt_id, datei, titel, status) VALUES (?, 'k.pdf', 'Kündigung', 'abgelegt')").run(ob).lastInsertRowid);
  t.kuendigungDokument(v, dok);
  gleich('Kündigungsschreiben am richtigen Vertrag', r.prepare('SELECT vertrag_id, dokument_id FROM mieterwechsel ORDER BY vertrag_id').all().map((x) => [x.vertrag_id, x.dokument_id]), [[v, dok], [v2, null]]);

  // uebergabenListe: this house only, newest first, with unit and tenant; a handover without contract stays in the list.
  const ob2 = t.neuesObjekt({ bezeichnung: 'Nachbarhaus', art: 'miete', strasse: 'Teststraße 2', plz: '10115', ort: 'Berlin' });
  const fremd = t.save('einheiten', { objekt_id: ob2, nr: 1, bezeichnung: 'Fremd', wohnflaeche: 40 });
  t.uebergabeNeu({ einheit_id: e, vertrag_id: v, art: 'einzug', datum: '2026-01-01' });
  t.uebergabeNeu({ einheit_id: e2, vertrag_id: null, art: 'auszug', datum: '2026-02-01' });
  t.uebergabeNeu({ einheit_id: fremd, vertrag_id: null, art: 'einzug', datum: '2026-03-01' });
  gleich('Übergabenliste: Haus, Reihenfolge, Einheit, Mieter', t.uebergabenListe(ob).map((x) => [x.datum, x.art, x.einheit, /Probe/.test(x.name ?? ''), x.person_id]),
    [['2026-02-01', 'auszug', 'W2', false, null], ['2026-01-01', 'einzug', 'W1', true, p]]);

  // interessentenListe: this unit only, best rating first, same rating in the order of entry, not rated last.
  for (const [name, einheit_id, bewertung] of [['Ohne', e, null], ['Drei', e, 3], ['Fünf A', e, 5], ['Fünf B', e, 5], ['Andere', e2, 5]]) t.save('interessenten', { name, einheit_id, bewertung });
  gleich('Interessentenliste: Einheit und Reihenfolge', t.interessentenListe(e).map((x) => x.name), ['Fünf A', 'Fünf B', 'Drei', 'Ohne']);

  // F-056: SQLite gives the number of a deleted person out again; the log's old entries must not lead to the new person.
  const a = t.save('personen', { nachname: 'Alt' }); t.remove('personen', a);
  const b = t.save('personen', { nachname: 'Neu' });
  gleich('F-056 Nummer wird neu vergeben', b, a);
  gleich('F-056 nur Einträge des jetzigen Datensatzes sind verlinkbar', t.protokoll({ tabelle: 'personen' }).filter((x) => Number(x.datensatz) === a).map((x) => [x.aktion, x.spaeter_geloescht]),
    [['angelegt', 0], ['gelöscht', 0], ['angelegt', 1]]);
}

// ---------- Runde 2 · Mutationsprüfung, zweite Welle: 43 of 110 deliberate mistakes in the WEG statement, budget plan and
// open items went unnoticed (22 December 2026). Every expected value below is worked out by hand. ----------
{
  const r = open(':memory:'); const t = api(r);
  t.setzeEinstellungen({ bundesland: 'BE', auto_soll: '0' }); // no charge for today's month: the test must not depend on the date
  const weg = (bezeichnung) => { const ob = t.neuesObjekt({ bezeichnung, art: 'weg', strasse: 'Prüfweg 1', plz: '10115', ort: 'Berlin' }); const kt = t.konten(ob);
    return { ob, bank: kt.find((k) => k.klasse === 'geld' && k.kategorie !== 'ruecklage').id, kosten: (kat) => kt.find((k) => k.klasse === 'kosten' && k.kategorie === kat && !k.aus_ruecklage).id, kt }; };
  const einheit = (ob, nr, mea, wohnflaeche = 50) => t.save('einheiten', { objekt_id: ob, nr, bezeichnung: `W${nr}`, art: 'Wohnung', wohnflaeche, mea });
  const eigentum = (einheit_id, nachname, x) => t.save('eigentum', { einheit_id, person_id: t.save('personen', { vorname: 'E', nachname }), beginn: '2020-01-01', hausgeld_ct: 0, ruecklage_ct: 0, ...x });

  // House A: W1 600/1000, W2 400/1000; house money 200 € (50 € reserve) and 150 € (30 €).
  const a = weg('WEG Mutation'); const buche = (soll_id, betrag_ct, datum, haben_id = a.bank) => t.buchen({ objekt_id: a.ob, datum, text: 'Test', positionen: [{ soll_id, haben_id, betrag_ct }] });
  const w = [einheit(a.ob, 1, 600), einheit(a.ob, 2, 400)];
  const v = [eigentum(w[0], 'Eins', { hausgeld_ct: 20000, ruecklage_ct: 5000 }), eigentum(w[1], 'Zwei', { hausgeld_ct: 15000, ruecklage_ct: 3000 })];
  t.sollstellung(a.ob, '2025-01', '2025-12');
  // W1 pays everything; W2 pays 11 months and 50,01 € of December: 99,99 € open, a fifth of it (30/150) reserve = 19,998 → 20,00 €.
  buche(a.bank, 240000, '2025-12-15', t.kontoVon('weg', v[0]).id); buche(a.bank, 170001, '2025-12-15', t.kontoVon('weg', v[1]).id);
  // Costs 2024 → 2025: insurance 800 → 1.000 € (exactly 25 % more: not remarkable), caretaker 100 → 200 € (difference exactly
  // 100 €: not remarkable), repairs 200 → 500 € (remarkable; not passed on to tenants).
  for (const [kat, alt, neu] of [['bk13', 80000, 100000], ['bk10', 10000, 20000], ['instandhaltung', 20000, 50000]]) { buche(a.kosten(kat), alt, '2024-05-02'); buche(a.kosten(kat), neu, '2025-05-02'); }
  buche(a.kt.find((k) => k.aus_ruecklage).id, 10000, '2025-12-31');
  const beleg = (titel, datum) => r.prepare("INSERT INTO dokumente (objekt_id, datei, titel, typ, status, datum, betrag_ct) VALUES (?, ?, ?, 'Rechnung', 'abgelegt', ?, 12345)").run(a.ob, `${titel}.pdf`, titel, datum);
  beleg('am Stichtag', '2025-12-31'); beleg('danach', '2026-01-01');
  const j = t.wegAbrechnung(a.ob, '2025-01-01', '2025-12-31');
  gleich('R2-M2 WEG: Gesamtkosten, nichts unverteilt', [j.summe_ct, j.nicht_verteilt_ct], [170000, 0]);
  // Passed on to tenants: 1.200 € × 600/1000 = 720 €, × 400/1000 = 480 €.
  gleich('R2-M2 WEG: umlagefähiger Teil je Eigentümer', j.ergebnisse.map((x) => x.umlagefaehig_ct), [72000, 48000]);
  gleich('R2-M2 WEG: tatsächlich gezahlte Rücklage bei Teilzahlung (360 − 20 €)', j.ergebnisse.map((x) => x.ruecklage_ist_ct), [60000, 34000]);
  gleich('R2-M2 Rücklage: offene Zuführung kaufmännisch gerundet, Entnahme am letzten Tag zählt', [j.ruecklage.offen_zufuehrung_ct, j.ruecklage.entnahmen_ct], [2000, 10000]);
  gleich('R2-M2 WEG: Vorjahresvergleich nur bei mehr als 25 % und mehr als 100 €', j.vergleich.map((x) => [x.vorjahr_ct, x.jetzt_ct]), [[20000, 50000]]);
  gleich('R2-M2 Vermögensbericht: Forderungen nach Art (79,99 + 20,00 €)', j.vermoegen.forderungen_nach_art, [{ art: 'Hausgeld', ct: 7999 }, { art: 'Zuführung Rücklage', ct: 2000 }]);
  gleich('R2-M2 Vermögensbericht: Rechnung vom Stichtag zählt, spätere nicht', j.vermoegen.verbindlichkeiten.map((x) => x.titel), ['am Stichtag']);

  // Budget plan: proposal from last year's costs, each account once, by number.
  const vor = t.wirtschaftsplanVorschlag(a.ob, 2026);
  gleich('R2-M2 Planvorschlag: jedes Konto einmal, nach Nummer', [new Set(vor.map((x) => x.konto_id)).size === vor.length, vor.every((x, i) => !i || vor[i - 1].nr < x.nr)], [true, true]);
  gleich('R2-M2 Planvorschlag: Vorjahreswerte', ['bk13', 'bk10', 'instandhaltung'].map((k) => vor.find((x) => x.konto_id === a.kosten(k))?.vorjahr_ct), [100000, 20000, 50000]);
  // 1.000 €: W1 600 € = 12 × 50 €; W2 400 € = 12 × 33,33 → 34 € = 408 €. Rounding brings 8 € more.
  const plan = t.wirtschaftsplanBerechnen(a.ob, 2026, [{ konto_id: a.kosten('bk13'), betrag_ct: 100000 }], 0, null, { rundung: 100 });
  gleich('R2-M2 Plan: Summe, Monatsbeträge, Hinweis auf 8,00 € Rundung', [plan.summe_ct, plan.zeilen.map((z) => z.monat_hausgeld_ct), plan.hinweise.some((h) => /im Jahr 8,00/.test(h))], [100000, [5000, 3400], true]);
  // A consumption key without any reading: by MEA, with a note – not for nobody.
  const kw = t.save('umlageschluessel', { objekt_id: a.ob, bezeichnung: 'Kaltwasser', typ: 'zaehler', zaehler_art: 'kaltwasser' });
  const pz = t.wirtschaftsplanBerechnen(a.ob, 2026, [{ konto_id: a.kosten('bk13'), betrag_ct: 100000, schluessel_id: kw }], 0, null);
  gleich('R2-M2 Plan: Zählerschlüssel ohne Ablesung nach MEA', [pz.zeilen.map((z) => z.kosten_ct), pz.hinweise.some((h) => /noch keine Ablesungen/.test(h))], [[60000, 40000], true]);

  // Booking a statement: an account with result 0 is no double booking.
  const k = v.map((x) => t.kontoVon('weg', x).id);
  t.abrechnungBuchen(a.ob, 'weg_ergebnis', '2026-05-01', 'Abrechnung 2025', [{ konto_id: k[0], ergebnis_ct: 5000 }]);
  gleich('R2-M2 Abrechnung buchen: Ergebnis 0 gilt nicht als doppelt', fehlerVon(() => t.abrechnungBuchen(a.ob, 'weg_ergebnis', '2026-05-01', 'Abrechnung 2025', [{ konto_id: k[0], ergebnis_ct: 0 }, { konto_id: k[1], ergebnis_ct: 3000 }])), 'kein Fehler');

  // House B: heating 1.000 €, 30 % by area (equal), 70 % by consumption. W1 100 units × factor 2, W2 200 × 1 → half each.
  const b = weg('WEG Wärme'); const wb = [einheit(b.ob, 1, 600), einheit(b.ob, 2, 400)]; wb.forEach((x, i) => eigentum(x, `Wärme ${i}`));
  const heiz = b.kt.find((x) => x.klasse === 'kosten' && x.heizkosten && x.kategorie !== 'bk05');
  if (!t.schluessel(b.ob).some((x) => x.typ === 'zaehler' && x.zaehler_art === 'waerme')) t.save('umlageschluessel', { objekt_id: b.ob, bezeichnung: 'Wärme', typ: 'zaehler', zaehler_art: 'waerme' });
  [[2, 100], [1, 200]].forEach(([faktor, ende], i) => { const z = t.save('zaehler', { objekt_id: b.ob, einheit_id: wb[i], art: 'waerme', nummer: `WZ${i}`, einheit: 'kWh', faktor });
    t.save('zaehlerstaende', { zaehler_id: z, datum: '2025-01-01', stand: 0 }); t.save('zaehlerstaende', { zaehler_id: z, datum: '2025-12-31', stand: ende }); });
  t.buchen({ objekt_id: b.ob, datum: '2025-06-01', text: 'Wärme', positionen: [{ soll_id: heiz.id, haben_id: b.bank, betrag_ct: 100000 }] });
  const h = t.wegAbrechnung(b.ob, '2025-01-01', '2025-12-31');
  gleich('R2-M2 Heizung WEG: 30/70, Zählerfaktor', h.posten.map((x, i) => [/\((\d+) %\)/.exec(x.label)?.[1], x.gesamt_ct, h.ergebnisse.map((y) => y.anteile[i].ct)]), [['30', 30000, [15000, 15000]], ['70', 70000, [35000, 35000]]]);

  // House C: change of owner in mid-month and on the last day; who owns a unit on the first or last day of the plan year.
  const c = weg('WEG Wechsel'); const wc = [1, 2, 3, 4].map((nr) => einheit(c.ob, nr, nr === 4 ? 0 : 100));
  eigentum(wc[0], 'Alt A', { ende: '2025-06-15' }); eigentum(wc[0], 'Neu A', { beginn: '2025-06-16' });
  eigentum(wc[1], 'Alt B', { ende: '2025-12-30' }); eigentum(wc[1], 'Neu B', { beginn: '2025-12-31' });
  eigentum(wc[2], 'Nur C', { ende: '2026-01-01' }); eigentum(wc[3], 'Garage');
  const seg = t.wegAbrechnung(c.ob, '2025-01-01', '2025-12-31').ergebnisse.map((x) => [x.segment.einheit.nr, x.segment.von, x.segment.bis]);
  gleich('R2-M2 Eigentümerwechsel: Zeiträume lückenlos, auch am letzten Tag', seg.filter(([nr]) => nr <= 2),
    [[1, '2025-01-01', '2025-06-15'], [1, '2025-06-16', '2025-12-31'], [2, '2025-01-01', '2025-12-30'], [2, '2025-12-31', '2025-12-31']]);
  const mea = t.schluessel(c.ob).find((x) => x.typ === 'mea').id;
  gleich('R2-M2 Sonderumlage am letzten Tag des Verkäufers; Einheit ohne Anteil erhält keine Buchung', t.sonderumlage(c.ob, { betrag_ct: 30000, schluessel_id: mea, datum: '2025-06-15', text: 'Dach' }).map((x) => [/Alt A/.test(x.name), x.einheit, x.betrag_ct]),
    [[true, 'W1', 10000], [false, 'W2', 10000], [false, 'W3', 10000]]);
  const wd = einheit(c.ob, 5, 100); eigentum(wd, 'Spät', { beginn: '2026-12-31' }); const we = einheit(c.ob, 6, 100); eigentum(we, 'Weg', { ende: '2025-12-31' });
  const pc = t.wirtschaftsplanBerechnen(c.ob, 2026, [{ konto_id: c.kosten('bk13'), betrag_ct: 100000 }], 0, null);
  gleich('R2-M2 Plan: Eigentümer am 1.1. bzw. erst am 31.12. zählt, sonst Hinweis', [pc.zeilen.map((z) => !!z.eigentum), pc.hinweise.filter((x) => /keinen Eigentümer/.test(x)).map((x) => x.slice(0, 2))], [[true, true, true, true, true, false], ['W6']]);
}
// Open items of a tenant: the reference day itself counts.
{
  const r = open(':memory:'); const t = api(r); const { ob, bank } = mietshaus(t, { bezeichnung: 'Stichtaghaus' });
  t.setzeEinstellungen({ auto_soll: '0' });
  const mieter = (nr, x) => { const v = t.save('mietverhaeltnisse', { einheit_id: t.save('einheiten', { objekt_id: ob, nr, bezeichnung: `W${nr}`, wohnflaeche: 50 }), person_id: t.save('personen', { vorname: 'M', nachname: `Mieter ${nr}` }), beginn: '2026-01-01', kaltmiete_ct: 50000, ...x }); return { v, k: () => t.kontoVon('miete', v).id }; };
  const a = mieter(1), b = mieter(2), c = mieter(3, { ende: '2026-03-01' }), d = mieter(4, { bk_art: 'inklusiv' });
  t.save('anpassungen', { vertrag_typ: 'miete', vertrag_id: d.v, gueltig_ab: '2026-02-01', bk_vz_ct: 5000 });
  t.sollstellung(ob, '2026-01', '2026-02'); t.sollstellung(ob, '2026-03', '2026-04', false, ['miete']);
  const monate = (x) => r.prepare('SELECT monat, sum(betrag_ct) AS s FROM buchungen WHERE soll_id = ? AND monat IS NOT NULL GROUP BY monat ORDER BY monat').all(x.k()).map((y) => [y.monat, y.s]);
  gleich('R2-M2 Mietende am Ersten: dieser Monat zählt noch, der nächste nicht', monate(c), [['2026-01', 50000], ['2026-02', 50000], ['2026-03', 50000]]);
  gleich('R2-M2 Inklusivmiete: spätere Vorauszahlung kommt nicht dazu', monate(d).map((x) => x[1]), [50000, 50000, 50000, 50000]);
  const op = (x, tag) => t.offenePosten(ob, tag, 'miete').find((y) => y.konto.id === x.k());
  const zahle = (x, datum, zurueck = false) => t.buchen({ objekt_id: ob, datum, text: 'Zahlung', positionen: [zurueck ? { soll_id: x.k(), haben_id: bank, betrag_ct: 50000 } : { soll_id: bank, haben_id: x.k(), betrag_ct: 50000 }] });
  // A: January paid on 10 January, returned by the bank on 20 February: from that day on two months are open.
  zahle(a, '2026-01-10'); zahle(a, '2026-02-20', true);
  gleich('R2-M2 Rücklastschrift zählt ab ihrem Tag', ['2026-02-19', '2026-02-20'].map((tag) => op(a, tag).summe_ct), [50000, 100000]);
  // B: one payment on 1 March, meant for February: January stays open.
  const z = zahle(b, '2026-03-01'); const feb = r.prepare("SELECT id FROM buchungen WHERE soll_id = ? AND monat = '2026-02'").get(b.k()).id;
  t.zahlungZuordnen(z, [{ posten_id: feb, betrag_ct: 50000 }]);
  gleich('R2-M2 zugeordnete Zahlung gilt am Zahlungstag', op(b, '2026-03-01').offen.map((x) => x.monat), ['2026-01']);
  gleich('R2-M2 Zuordnung über 0 € ist keine', t.zahlungZuordnen(z, [{ posten_id: feb, betrag_ct: 0 }]), 0);
  t.mahnen({ konto_id: a.k(), stufe: 1, frist: '2026-03-31', datum: '2026-03-17', offen_ct: 100000 });
  gleich('R2-M2 Mahnfrist läuft bis einschließlich ihres letzten Tages', ['2026-03-31', '2026-04-01'].map((tag) => op(a, tag).vorrat.gruppe), ['frist', 'mahnen']);
  t.mahnStatusSetzen(a.k(), { status: 'zahlungsziel', bis: '2026-04-15' });
  gleich('R2-M2 verschobenes Zahlungsziel: Text', op(a, '2026-04-10').vorrat.text, 'Zahlungsziel verschoben bis 15.04.2026');
}

// E-22: rules for new passwords, codes as people type them, user name suggestions, the QR address and the first steps.
{
  const pw = require('../server/passwort.cjs');
  const urteil = (p, eigenes) => { const f = fehlerVon(() => pw.passwortPruefen(p, eigenes)); return f === 'kein Fehler' ? 'gut' : /12 Zeichen/.test(f) ? 'kurz' : /leicht zu erraten/.test(f) ? 'leicht' : f; };
  gleich('E-22 Länge: 11 zu kurz, 12 genügt, Umlaute und Emoji zählen als ein Zeichen', ['gartenzaun-', 'gartenzaun-7', 'äöüäöü-zwölf', '🙂🙂🙂🙂🙂🙂abcde', undefined, ''].map((p) => urteil(p)), ['kurz', 'gut', 'gut', 'kurz', 'kurz', 'kurz']);
  gleich('E-22 leicht zu erratende Passwörter', ['Passwort1234', '123456789012', '210987654321', 'qwertzuiopas', 'aaaaaaaaaaaa', 'abcabcabcabc', 'Mietshaus2026', '!!Hausverwaltung!!', 'abcdefghijkl'].map((p) => urteil(p)), Array(9).fill('leicht'));
  gleich('E-22 eigener Name mit Zahlen ist zu leicht, fremder nicht', [urteil('annameier2026', ['anna', 'Anna Meier']), urteil('Mustermann2026', ['erika', 'Erika Mustermann']), urteil('Mustermann2026', ['anna', 'Anna Meier'])], ['leicht', 'leicht', 'gut']);
  gleich('E-22 lange Passwörter aus Wörtern sind erlaubt', ['blaue leiter im keller', 'passwort vom blauen garten', 'x'.repeat(5) + 'y7' + 'z'.repeat(60)].map((p) => urteil(p)), ['gut', 'gut', 'gut']);
  gleich('E-22 Code wie getippt', ['k7mp-4xqt', ' K7MP 4XQT ', 'O1IL-o1il', null].map(pw.codeNormal), ['K7MP4XQT', 'K7MP4XQT', '01110111', '']);
  const viele = Array.from({ length: 400 }, () => pw.code(8)).join('');
  gleich('E-22 Codes nutzen alle 32 Zeichen und keine verwechselbaren', [new Set(viele).size, /[ILOU]/.test(viele)], [32, false]);

  const fs = require('fs');
  gleich('E-22 Oberfläche und Server verlangen dieselbe Länge', Number(/MIN_ZEICHEN = (\d+)/.exec(fs.readFileSync(require('path').join(__dirname, '../src/views/PasswortFeld.tsx'), 'utf8'))?.[1]), pw.MIN_ZEICHEN);
  const ei = oberflaechenModul('src/einladung.ts', ['benutzernameVorschlag', 'codeLink', 'codeAusAdresse', 'nachricht', 'anleitungHtml']);
  gleich('E-22 Benutzername aus dem Namen', [['Jörg Müller-Lüdenscheidt', []], ['Erika Mustermann', ['ERIKA']], ['Erika Mustermann', ['erika', 'erika.m']], ['Erika Mustermann', ['erika', 'erika.m', 'erika.mustermann']], ['René', ['rene']], ['  ', []], ['李', []]]
    .map(([n, v]) => ei.benutzernameVorschlag(n, v)), ['joerg', 'erika.m', 'erika.mustermann', 'erika2', 'rene2', '', '']);
  const link = ei.codeLink('https://haus.example', 'erika.m', 'K7MP-4XQT');
  gleich('E-22 QR-Adresse: Code steht hinter #, kommt also nie beim Server an', [new URL(link).search, ei.codeAusAdresse(new URL(link).hash)], ['', { login: 'erika.m', code: 'K7MP-4XQT' }]);
  gleich('E-22 fremde oder kaputte Adresse ergibt keinen Code', ['', '#haus', '#zugang=', '#zugang=a:%E0%A4%A', '#zugang=a:b:c'].map(ei.codeAusAdresse), [null, null, null, null, null]);
  const e = { name: 'Erika <b>', login: 'erika', adresse: 'https://haus.example', token: 'abc', bis: '2027-01-05T10:00:00.000Z', von: 'Anna', mitApp: false };
  gleich('E-22 Nachricht und Anleitung enthalten den Link, die Anleitung maskiert den Namen', [ei.nachricht(e).includes('https://haus.example/?einladung=abc'), ei.anleitungHtml(e).includes('https://haus.example/?einladung=abc'), ei.anleitungHtml(e).includes('Erika <b>')], [true, true, false]);

  const { einstiegSchritte } = oberflaechenModul('src/einstieg.ts', ['einstiegSchritte']);
  const leer = { rolle: 'hausmeister', verwalter: false, email: false, notfallcodes: 0, passkeys: 0, push: false, erledigt: {}, geraet: { passkey: true, push: true } };
  const kurz = (s) => einstiegSchritte(s).map((x) => `${x.id}${x.fertig ? '+' : ''}`);
  gleich('E-22 erste Schritte: neu, alles offen', kurz(leer), ['rolle', 'passkey', 'notfallcodes', 'email', 'mitteilungen']);
  gleich('E-22 erste Schritte: was die App sieht, zählt von selbst', kurz({ ...leer, email: true, notfallcodes: 8, passkeys: 1, push: true, erledigt: { rolle: true } }), ['rolle+', 'passkey+', 'notfallcodes+', 'email+', 'mitteilungen+']);
  gleich('E-22 erste Schritte: in der Mac-App weder Passkey noch Push', kurz({ ...leer, geraet: { passkey: false, push: false } }), ['rolle', 'notfallcodes', 'email']);
  const { ROLLEN, sichtbareBereiche, seiteErlaubt } = oberflaechenModul('src/rollen.ts', ['ROLLEN', 'sichtbareBereiche', 'seiteErlaubt']);
  const gruppe = { aufgaben: 'Start', buchen: 'Buchhaltung', objekte: 'Stammdaten' };
  gleich('E-22 erste Schritte führen jede Rolle auf eine Seite, die sie sieht', Object.keys(ROLLEN).filter((r) => { const s = einstiegSchritte({ ...leer, rolle: r })[0].seite; return !seiteErlaubt({ id: s, gruppe: gruppe[s] }, sichtbareBereiche({ rolle: r })); }), []);
}

// E-22: the built-in letters and the gaps in them.
{
  const b = oberflaechenModul('src/briefvorlagen.ts', ['STANDARDVORLAGEN', 'GRUPPEN', 'luecken', 'fuellen', 'auswahlVorlagen']);
  const text = 'am [Datum] um [Uhrzeit] Uhr\nbisher {bk_vz}, künftig [Betrag] €\nHeizung: künftig [Betrag] €\n[ ] ja [x] nein ☐ [§ … des Vertrags]';
  gleich('E-22 Lücken: jede Stelle ein Feld, Ankreuzkästchen nicht', b.luecken('Termin [Datum]', text).map((l) => [l.schluessel, l.art]),
    [['Datum#1', 'datum'], ['Datum#2', 'datum'], ['Uhrzeit#1', 'kurz'], ['Betrag#1', 'kurz'], ['Betrag#2', 'kurz'], ['§ … des Vertrags#1', 'kurz']]);
  gleich('E-22 gleiche Namen unterscheidet der Text davor', b.luecken(text).filter((l) => l.name === 'Betrag').map((l) => l.davor), ['bisher {bk_vz}, künftig', 'Heizung: künftig']);
  gleich('E-22 Ausfüllen: zwei gleichnamige Beträge bleiben getrennt, Leeres bleibt sichtbar, $-Zeichen sind Text',
    b.fuellen(['Termin [Datum]', '[Datum], [Betrag] €, [Betrag] €, [Grund]'], { 'Datum#1': '01.12.2026', 'Datum#2': '02.12.2026', 'Betrag#1': '80,00', 'Betrag#2': '$& 95,00', 'Grund#1': '  ' }),
    ['Termin 01.12.2026', '02.12.2026, 80,00 €, $& 95,00 €, [Grund]']);
  const alle = b.STANDARDVORLAGEN, kom = require('fs').readFileSync(require('path').join(__dirname, '../src/views/Kommunikation.tsx'), 'utf8');
  const bekannt = new Set([...kom.slice(0, kom.indexOf('const euroFmt')).matchAll(/\['(\w+)', '/g)].map((m) => m[1]));
  gleich('E-22 Musterbriefe: Titel eindeutig, Gruppe und Platzhalter bekannt', [new Set(alle.map((v) => v.titel)).size === alle.length, alle.filter((v) => !b.GRUPPEN.includes(v.kategorie)).map((v) => v.titel),
    alle.flatMap((v) => [...(v.betreff + v.text).matchAll(/\{(\w+)\}/g)].map((m) => m[1])).filter((k) => !bekannt.has(k))], [true, [], []]);
  gleich('E-22 Musterbriefe: jede eckige Klammer ist ein Eingabefeld', alle.filter((v) => { const f = b.luecken(v.betreff, v.text);
    return b.fuellen([v.betreff, v.text], Object.fromEntries(f.map((x) => [x.schluessel, 'X']))).some((t) => /[[\]]/.test(t)); }).map((v) => v.titel), []);
  gleich('E-22 Briefe ohne Hausbezug verlangen nichts vom Mietvertrag', alle.filter((v) => !v.nur && /\{(kaltmiete|gesamtmiete|kaution|rueckstand|hausgeld|beginn)\}/.test(v.text)).map((v) => v.titel), []);
  const titel = (eigene, art) => b.auswahlVorlagen(eigene, art).flatMap((g) => g.vorlagen.map((v) => v.titel));
  gleich('E-22 Auswahl je Hausart', [titel([], 'miete').some((t) => /Sonderumlage/.test(t)), titel([], 'weg').some((t) => /Tierhaltung/.test(t)), titel([], 'gemischt').length === alle.length], [false, false, true]);
  const wahl = b.auswahlVorlagen([{ titel: 'Hausmitteilung', kategorie: 'Alt', betreff: 'B', text: 'mein Text' }, { titel: 'Garten', kategorie: null, text: 'T' }], 'miete');
  gleich('E-22 eigene Fassung ersetzt das Muster am selben Platz, eigene Vorlage steht unter „Eigene“', [wahl.find((g) => g.name === 'Allgemein').vorlagen.map((v) => [v.titel, v.text, v.eigen]), wahl.at(-1).name, wahl.at(-1).vorlagen[0].titel],
    [[['Hausmitteilung', 'mein Text', true]], 'Eigene', 'Garten']);
}

// E-22: bookings count at once and wait for a check; who checks their own booking is noted. Own booking templates.
{
  const r = open(':memory:'), t = api(r);
  const { kontextSetzen } = require('../electron/db.cjs');
  const { ob, bank, kat } = mietshaus(t);
  const nutzer = (login) => Number(r.prepare("INSERT INTO benutzer (login, name, passwort_hash) VALUES (?, ?, 'x')").run(login, login.toUpperCase()).lastInsertRowid);
  const anna = nutzer('anna'), ben = nutzer('ben');
  const als = (id, quelle = 'app') => kontextSetzen(r, { benutzer: id, quelle });
  const kosten = kat('instandhaltung');
  const b = (datum, ct, extra = {}) => t.buchen({ objekt_id: ob, datum, text: 'Reparatur', positionen: [{ soll_id: kosten, haben_id: bank, betrag_ct: ct }], ...extra });
  const liste = () => t.buchungenPruefliste(ob);
  const zeile = (id) => t.buchungen(ob).find((x) => x.id === id);
  als(anna);
  const eins = b('2026-03-01', 10000);
  const split = t.buchen({ objekt_id: ob, datum: '2026-03-02', text: 'Wasser', positionen: [{ soll_id: kat('bk02'), haben_id: bank, betrag_ct: 3000 }, { soll_id: kat('bk03'), haben_id: bank, betrag_ct: 2000 }] });
  t.bankBuchen(ob, bank, [{ ref: 'x1', datum: '2026-03-03', betrag_ct: -700, konto_id: kosten, name: 'Bank', zweck: 'Gebühr' }], false);
  const vonBank = t.buchungen(ob).find((x) => x.art === 'bank').id;
  gleich('E-22 Prüfliste: Hand und Bank stehen darin, die Splitbuchung einmal mit ihrer Summe', liste().map((x) => [x.id, x.betrag_ct, x.teile.length, x.erfasst_name, x.eigene]),
    [[eins, 10000, 1, 'ANNA', true], [split, 5000, 2, 'ANNA', true], [vonBank, 700, 1, 'ANNA', true]]);
  gleich('E-22 ungeprüfte Buchung zählt sofort', t.konten(ob).find((k) => k.id === bank).saldo_ct, -15700);
  t.save('dauerausgaben', { objekt_id: ob, bezeichnung: 'Hauswart', kosten_konto_id: kat('bk14'), betrag_ct: 5000, intervall_monate: 1, naechste: '2026-04-01', buchen: 1, aktiv: 1 });
  t.dauerausgabenBuchen('2026-04-02');
  gleich('E-22 automatische Buchungen müssen nicht geprüft werden', [liste().length, t.buchungen(ob).find((x) => x.art === 'dauer').pruefung], [3, null]);
  gleich('E-22 selbst geprüft wird vermerkt', [t.buchungenPruefen([eins]), zeile(eins).pruefung, zeile(eins).geprueft_name], [1, 'selbst', 'ANNA']);
  als(ben);
  const teil2 = t.buchungen(ob).find((x) => x.gruppe === split && x.id !== split).id;
  gleich('E-22 andere Person prüft; ein Teil bestätigt die ganze Splitbuchung, doppelt zählt einmal', [t.buchungenPruefen([teil2, split]), zeile(split).pruefung, zeile(teil2).pruefung, zeile(split).geprueft_name], [1, 'geprueft', 'geprueft', 'BEN']);
  gleich('E-22 schon Geprüftes bleibt, wie es war', [t.buchungenPruefen([eins, 99999]), zeile(eins).pruefung], [0, 'selbst']);
  gleich('E-22 die Prüfung steht im Protokoll', r.prepare("SELECT datensatz, aktion, benutzer FROM protokoll WHERE aktion = 'geprüft' ORDER BY id").all().map((x) => ({ ...x })), [{ datensatz: eins, aktion: 'geprüft', benutzer: anna }, { datensatz: split, aktion: 'geprüft', benutzer: ben }]);
  const einheit = t.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'EG', art: 'Wohnung', wohnflaeche: 50 });
  t.buchungEinheitSetzen(split, einheit);
  gleich('E-22 geänderte Buchung ist wieder offen; jetzt hat Ben sie zuletzt angefasst', [zeile(split).pruefung, liste().find((x) => x.id === split).eigene], ['offen', true]);
  als(ben, 'claude');
  gleich('E-22 Claude kann keine Buchung als geprüft melden', [/Mensch/.test(fehlerVon(() => t.buchungenPruefen([split]))), zeile(split).pruefung], [true, 'offen']);
  als(anna);
  t.buchungStornieren(vonBank);
  gleich('E-22 stornierte Buchung und ihr Storno verlassen die Liste', liste().map((x) => x.id), [split]);
  // The lock (GoBD) keeps the booking, not its check.
  const alt = b('2025-06-01', 100);
  gleich('E-22 offene Prüfungen bis zu einem Tag', [t.buchungenUngeprueft('2025-12-31'), t.buchungenUngeprueft('2026-12-31')], [1, 2]);
  t.setzeEinstellungen({ festgeschrieben_bis: '2025-12-31' });
  als(ben);
  gleich('E-22 auch eine festgeschriebene Buchung lässt sich noch prüfen', [t.buchungenPruefen([alt]), zeile(alt).pruefung], [1, 'geprueft']);
  t.buchungLoeschen(split);
  gleich('E-22 gelöschte Buchung hinterlässt keinen Prüfeintrag', r.prepare('SELECT count(*) AS n FROM buchung_pruefung p WHERE NOT EXISTS (SELECT 1 FROM buchungen b WHERE b.id = p.buchung_id)').get().n, 0);
  // Without users (the app on one Mac) there is nobody else.
  als(null);
  const lokal = b('2026-05-01', 200);
  t.buchungenPruefen([lokal]);
  gleich('E-22 ohne Benutzer gilt jede Prüfung als selbst', zeile(lokal).pruefung, 'selbst');
  // Worlds: nothing of the other world is seen or confirmed.
  const w = mietshaus(t, { bezeichnung: 'WEG', art: 'weg' });
  const fremd = t.buchen({ objekt_id: w.ob, datum: '2026-05-02', text: 'WEG', positionen: [{ soll_id: w.kat('instandhaltung'), haben_id: w.bank, betrag_ct: 300 }] });
  kontextSetzen(r, { welt: 'privat' });
  gleich('E-22 Prüfliste und Prüfen achten auf die Welt', [/Welt/.test(fehlerVon(() => t.buchungenPruefliste(w.ob))), /Welt/.test(fehlerVon(() => t.buchungenPruefen([fremd]))), t.buchungenUngeprueft('2026-12-31')], [true, true, 0]);
  gleich('E-22 eigene Vorlage für ein Haus der anderen Welt abgelehnt', /Welt/.test(fehlerVon(() => t.save('buchungsvorlagen', { objekt_id: w.ob, titel: 'X', art: 'ausgabe', positionen: '[]' }))), true);
  const v = t.save('buchungsvorlagen', { objekt_id: ob, titel: 'Wasser', art: 'ausgabe', geld_id: bank, positionen: JSON.stringify([{ gegen_id: kat('bk02'), betrag_ct: 3000 }]) });
  gleich('E-22 eigene Vorlage gespeichert', t.liste('buchungsvorlagen', { objekt_id: ob }, 'titel').map((x) => [x.id, x.titel, x.geld_id]), [[v, 'Wasser', bank]]);
}
{
  const { BUCHUNGSVORLAGEN, vorlagenFuer, zeitraumText, verteilen } = oberflaechenModul('src/buchungsvorlagen.ts', ['BUCHUNGSVORLAGEN', 'vorlagenFuer', 'zeitraumText', 'verteilen']);
  const r = open(':memory:'), t = api(r);
  const m = mietshaus(t), w = mietshaus(t, { bezeichnung: 'WEG', art: 'weg' });
  const km = t.konten(m.ob), kw = t.konten(w.ob), alle = [...km, ...kw];
  const nummern = (v) => v.positionen.flatMap((p) => [p.gegen, p.soll, p.haben]).concat(v.geld).filter((x) => typeof x === 'number');
  gleich('E-22 Buchungsvorlagen: Namen eindeutig, jedes Konto gibt es im Kontenplan', [new Set(BUCHUNGSVORLAGEN.map((v) => v.titel)).size === BUCHUNGSVORLAGEN.length, BUCHUNGSVORLAGEN.flatMap(nummern).filter((n) => !alle.some((k) => Number(k.nr) === n))], [true, []]);
  gleich('E-22 Buchungsvorlagen je Haus', [vorlagenFuer(km, 'miete').some((v) => v.gruppe === 'WEG'), vorlagenFuer(kw, 'weg').some((v) => v.gruppe === 'Miete und Mieter'), vorlagenFuer(km, 'miete').length > 20, vorlagenFuer(kw, 'weg').length > 20], [false, false, true, true]);
  gleich('E-22 ohne das Konto keine Vorlage', vorlagenFuer(km.filter((k) => Number(k.nr) !== 40100), 'miete').some((v) => v.titel === 'Grundsteuer'), false);
  // Every template gives a booking the bookkeeping accepts, and never books a tenant's payment straight to income.
  const ertragAusSoll = [60000, 60010, 60020, 60025, 60030, 60100, 60110];
  gleich('E-22 keine Vorlage bucht Miete oder Hausgeld am Personenkonto vorbei', BUCHUNGSVORLAGEN.filter((v) => nummern(v).some((n) => ertragAusSoll.includes(n))).map((v) => v.titel), []);
  gleich('E-22 jede Vorlage hat vollständige Positionen', BUCHUNGSVORLAGEN.filter((v) => v.positionen.some((p) => (v.art === 'frei' ? !(p.soll && p.haben) || p.soll === p.haben : !p.gegen || p.gegen === (v.geld ?? 1200)))).map((v) => v.titel), []);
  gleich('E-22 Text aus dem Datum', ['Miete {monat}', 'Steuer {quartal}', 'Versicherung {jahr}'].map((x) => zeitraumText(x, '2026-12-22')), ['Miete Dezember 2026', 'Steuer 4. Quartal 2026', 'Versicherung 2026']);
  gleich('E-22 Text am Quartalsanfang', zeitraumText('{quartal}', '2026-04-01'), '2. Quartal 2026');
  // 100.00 in the ratio 1:1:1 = 33.33 + 33.34 + 33.33; the parts always add up.
  gleich('E-22 Gesamtbetrag verteilen', [verteilen(10000, [1, 1, 1]).reduce((a, b) => a + b, 0), verteilen(10000, [3000, 2000]), verteilen(1, [1, 1]).reduce((a, b) => a + b, 0), verteilen(10000, [0, 0])], [10000, [6000, 4000], 1, [10000, 0]]);
}

// E-25: kinds of letters, places in the text, learning, mail text and the prepared next steps (invented letters only).
{
  const m = require('./musterbriefe.cjs');
  const quote = (satz) => { const { z } = m.messen(satz); return z; };
  // A to C are regression sets: the rules were written for them. D and E keep the misses of a first look (see musterbriefe.cjs).
  for (const [n, satz] of [['A', m.SATZ_A], ['B', m.SATZ_B], ['C', m.SATZ_C]]) {
    const z = quote(satz);
    gleich(`E-25 Satz ${n}: Art, Person, Haus, Datum und Frist aller Briefe`, [z.art, z.person, z.haus, z.datum, z.frist, z.frist_falsch], [satz.length, z.person_von, satz.length, satz.length, z.frist_von, 0]);
  }
  for (const [n, satz, art] of [['D', m.SATZ_D, 10], ['E', m.SATZ_E, 20]]) {
    const z = quote(satz);
    gleich(`E-25 Satz ${n}: mindestens ${art} Arten richtig, höchstens eine falsch, keine falsche Frist`, [z.art >= art, z.art_falsch <= 1, z.frist_falsch], [true, true, 0]);
  }

  const B = require('../electron/briefart.cjs');
  gleich('E-25 ausgeschriebenes Datum, unmögliches nicht', B.daten('Berlin, 1. Dezember 2026 und 31.02.2026').map((x) => x.iso), ['2026-12-01']);
  gleich('E-25 Frist in Tagen gilt als unsicher', B.frist('Bitte binnen 14 Tagen.', '2026-12-01', true), { iso: '2026-12-15', wort: 'binnen 14 Tagen', sicher: false });
  gleich('E-25 Gültigkeit eines Angebots ist keine Frist', B.frist('Das Angebot ist gültig bis 31.01.2027.', '2026-12-01', true), null);
  gleich('E-25 mehrere Arten möglich → bitte prüfen', (({ art, sicher, auch }) => [art, sicher, auch])(B.briefart('Anna Muster\n\nich widerspreche der Abrechnung und bitte um Belegeinsicht.')), ['Widerspruch', false, ['Belegeinsicht']]);
  gleich('E-25 freie Formulierung nur als Vorschlag', B.briefart('Anna Muster\n\nunser Bad wird nicht mehr richtig warm.')?.sicher, false);
  gleich('E-25 Bestätigung einer Kündigung ist keine', B.briefart('Bestätigung Ihrer Kündigung\nwir bestätigen den Eingang Ihrer Kündigung.')?.art ?? null, null);
  gleich('E-25 neue IBAN mit altem Wert daneben', B.kontaktdaten('Neue IBAN: DE02 1203 0000 0000 2020 51', { iban: 'DE89370400440532013000' }), [{ feld: 'iban', alt: 'DE89370400440532013000', neu: 'DE02120300000000202051' }]);

  const { open, api } = require('../electron/db.cjs');
  const t = api(open(':memory:'));
  const haus = t.neuesObjekt({ bezeichnung: 'Lindenhaus', art: 'miete', strasse: 'Lindenstraße 5', plz: '10115', ort: 'Berlin' });
  const haus2 = t.neuesObjekt({ bezeichnung: 'Hofgebäude', art: 'miete', strasse: 'Lindenstraße 50', plz: '10115', ort: 'Berlin' });
  const whg = t.save('einheiten', { objekt_id: haus, nr: 1, bezeichnung: 'Wohnung 1', art: 'Wohnung', wohnflaeche: 60 });
  const person = t.save('personen', { vorname: 'Erika', nachname: 'Altmann', email: 'erika@example.org' });
  const vertrag = t.save('mietverhaeltnisse', { einheit_id: whg, person_id: person, beginn: '2020-01-01', kaltmiete_ct: 60000 });
  let nr = 0;
  const lies = (text, extra = {}) => {
    const { id } = t.dokumentNeu({ titel: `Brief ${++nr}`, datei: `b${nr}.pdf`, name: `Brief ${nr}.pdf`, groesse: 1, sha256: `b${nr}`, status: 'postfach' });
    if (extra.mail) t.dokumentSpeichern({ id, mail: extra.mail });
    t.analyseSpeichern(id, text, 1, false);
    return t.dokument(id);
  };
  gleich('E-25 „Lindenstraße 50“ ist nicht „Lindenstraße 5“', lies('Rechnung Nr. 7\nObjekt: Lindenstraße 50\nGesamtbetrag 10,00 €').objekt_id, haus2);

  const k = lies('Erika Altmann\nLindenstraße 5\n\nBerlin, 1. Dezember 2026\n\nKündigung\nhiermit kündige ich zum 28.02.2027.');
  const sk = t.dokumentSchritte(k.id);
  gleich('E-25 Kündigung: Art, Datum des Briefs, Absender ist der Mieter, Wohnung', [k.typ, k.datum, k.absender, k.einheit_id, k.faellig], ['Kündigung', '2026-12-01', 'Erika Altmann', whg, null]);
  gleich('E-25 Kündigung: nächster Schritt vorbereitet, nichts ausgeführt', [sk.kuendigung.vertrag_id, sk.kuendigung.wunsch, sk.brief.an, t.get('mietverhaeltnisse', vertrag).ende], [vertrag, '2027-02-28', `m${vertrag}`, null]);
  const st = t.dokumentFundstellen(k.id);
  gleich('E-25 Fundstelle des Datums: Zeile und Wort', [st.datum.wort, st.datum.zeile, st.datum.sicher], ['1. Dezember 2026', 'Berlin, 1. Dezember 2026', true]);
  t.dokumentSpeichern({ id: k.id, datum: '2026-11-30' });
  gleich('E-25 korrigierter Wert, der nicht im Text steht', t.dokumentFundstellen(k.id).datum, { sicher: false, grund: 'Steht so nicht im Text' });

  const { fundstellen } = require('../electron/fundstellen.cjs');
  gleich('E-25 Fundstelle einer verlesenen IBAN (O statt 0): Stelle gezeigt, bitte prüfen', (({ wort, sicher }) => [wort, sicher])(fundstellen('IBAN DEO2 1203 0000 0000 2020 51', { iban: 'DE02120300000000202051' }).iban), ['DEO2 1203 0000 0000 2020 51', false]);
  gleich('E-25 Betrag: die Summe, nicht die gleiche Zahl in der Position; 11.840,20 ist nicht 1.840,20', [fundstellen('Dachrinne 357,00\nGesamtbetrag 357,00 EUR', { betrag_ct: 35700 }).betrag.zeile, fundstellen('11.840,20', { betrag_ct: 184020 }).betrag.sicher], ['Gesamtbetrag 357,00 EUR', false]);
  const dat = (x) => fundstellen(x, { datum: '2026-12-24' }).datum;
  gleich('E-25 Datum ohne Beschriftung: allein in der Zeile sicher, unter mehreren zu prüfen', [dat('Testweg 1\n24.12.2026\nText').sicher, dat('Testweg 1\nam 24.12.2026 war\nund am 3. Januar 2027 auch').grund, dat('Testweg 1\n24.12.2026\nund am 03.01.2027 auch').sicher], [true, 'Mehrere Daten im Schreiben', true]);
  const { kaesten } = oberflaechenModul('src/fundstelle.ts', ['kaesten']);
  gleich('E-25 Markierung: über zwei Textstücke, Leerzeichen zählen nicht, richtige Zeile',
    kaesten([{ t: 'Pos 357,00', x: 0, y: 0, b: 1, h: 0.1 }, { t: 'Gesamt 35', x: 0, y: 0.5, b: 0.8, h: 0.1 }, { t: '7,00', x: 0.8, y: 0.5, b: 0.2, h: 0.1 }], { zeile: 'Gesamt 357,00', wort: '357,00', sicher: true }).map((k) => [+k.x.toFixed(2), k.y, +k.b.toFixed(2)]),
    [[0.6, 0.5, 0.2], [0.8, 0.5, 0.2]]);

  const v1 = t.vorgangAusDokument(k.id, sk.vorgang), v2 = t.vorgangAusDokument(k.id, sk.vorgang);
  gleich('E-25 Vorgang aus dem Schreiben: Haus, Wohnung, Person; ein zweiter Klick legt keinen zweiten an',
    [v1 === v2, (({ objekt_id, einheit_id, person_id, titel }) => [objekt_id, einheit_id, person_id, titel])(t.get('vorgaenge', v1)), t.dokument(k.id).vorgang_id], [true, [haus, whg, person, 'Kündigung – Erika Altmann'], v1]);
  const anw = lies('Kanzlei Beispiel\nRechtsanwälte\n\nDatum: 01.12.2026\nMandantin Erika Altmann, Lindenstraße 5\nBitte antworten Sie bis zum 15.12.2026.');
  gleich('E-25 Anwalt: dringend, mit Frist', (({ prioritaet, faellig }) => [prioritaet, faellig])(t.dokumentSchritte(anw.id).vorgang), [1, '2026-12-15']);

  const foto = lies('', { mail: { von: 'ERIKA@example.org', betreff: 'Heizung', text: 'die Heizung ist seit gestern kaputt.' } });
  gleich('E-25 Foto ohne Text: Art, Person und Wohnung aus der E-Mail', [foto.typ, foto.person_id, foto.einheit_id, foto.mail.betreff], ['Mängelanzeige', person, whg, 'Heizung']);

  // Learning: the same sender with the same wrong reading, corrected by hand before.
  const hw = (n) => `Beispiel Technik GmbH\nWerkstraße 1, 10999 Berlin\n\nRechnung Nr. ${n}\nDatum: 0${n}.12.2026\nGesamtbetrag 10${n},00 €`;
  const h1 = lies(hw(1));
  t.dokumentSpeichern({ id: h1.id, objekt_id: haus, status: 'abgelegt' });
  const h2 = lies(hw(2));
  gleich('E-25 aus der Korrektur gelernt: Haus wie beim letzten Beleg dieses Absenders', [h1.objekt_id, h2.objekt_id, t.dokumentFundstellen(h2.id).objekt_id?.grund], [null, haus, 'Wie beim letzten Schreiben dieses Absenders korrigiert']);
  t.dokumentSpeichern({ id: h2.id, objekt_id: haus2, status: 'abgelegt' });
  gleich('E-25 widersprechen sich die Korrekturen, wird nichts gelernt', lies(hw(3)).objekt_id, null);
  const m1 = t.dokumentNeu({ titel: 'x', datei: 'neu.pdf', name: 'neu.pdf', groesse: 1, sha256: 'neu', status: 'postfach' }).id;
  t.analyseSpeichern(m1, 'Rechnung Nr. 1\nGesamtbetrag 5,00 €', 1, false);
  t.dokumentSpeichern({ id: m1, titel: 'Von Hand', faellig: '2026-12-24' });
  t.analyseSpeichern(m1, 'Erika Altmann\nLindenstraße 5\n\nich kündige zum 28.02.2027.', 1, false);
  gleich('E-25 neu gelesen: Vorschläge frisch, von Hand Eingetragenes bleibt', (({ typ, titel, faellig }) => [typ, titel, faellig])(t.dokument(m1)), ['Kündigung', 'Von Hand', '2026-12-24']);
  gleich('E-25 Kündigung bleibt im Papierkorb, bis jemand sie löscht', (() => { t.dokumentLoeschen([k.id]); return t.papierkorb().find((x) => x.id === k.id)?.endgueltig_am ?? null; })(), null);

  // Recorded from the letter: done is shown as done, the letter hangs on the case that was made.
  const { seitenWahl } = require('./klickauswahl.cjs');
  const vier = [['postfach', new Set(['A', 'G']), ['A']], ['b', new Set(['B', 'A', 'G']), ['B']], ['c', new Set(['C', 'A', 'G']), ['C']], ['d', new Set(['D', 'G']), ['D']]];
  gleich('F-094 Klicktest: die eigene Datei einer Seite wählt sie immer, eine geteilte nicht alle', [[...seitenWahl(vier, new Set(['A'])).seiten], [...seitenWahl(vier, new Set(['G'])).seiten]], [['postfach'], []]);
  gleich('E-25 HTML-Brief: gelesen wird, was man sieht, keine Stilangaben', require('../electron/analyse.cjs').htmlText('<html><head><title>x</title><style>@page { margin: 12mm 18mm }</style></head><body><p>Erika Altmann</p><p>Miete&nbsp;f&uuml;r 5 &lt; 6<br>Zeile&#33;</p></body></html>'), 'Erika Altmann\nMiete für 5 < 6\nZeile!');
  const k2 = lies('Erika Altmann\nLindenstraße 5\n\nBerlin, 1. Dezember 2026\n\nhiermit kündige ich meinen Mietvertrag fristgerecht zum 28.02.2027.');
  const { vorgang_id: mwv } = t.kuendigungErfassen({ vertrag_id: vertrag, durch: 'mieter', art: 'ordentlich', zugang: '2026-12-24', zum: '2027-03-31', dokument_id: k2.id });
  const nach = t.dokumentSchritte(k2.id);
  gleich('E-25 Kündigung aus dem Schreiben erfasst: als erledigt gezeigt, das Schreiben hängt am Vorgang', [nach.kuendigung.erfasst, nach.vorgang.id === mwv, t.dokument(k2.id).vorgang_id === mwv], ['2027-03-31', true, true]);
  // One name, one building block: the class of this box must not be that of the step lists (cases, handover).
  const fs = require('fs'), path = require('path');
  const gestaltung = fs.readFileSync(path.join(__dirname, '../src/styles.css'), 'utf8');
  gleich('E-25 Kasten „Nächste Schritte“ benutzt nicht die Klasse der Schrittlisten', [/className="[^"]*(?<![\w-])schritte\b/.test(fs.readFileSync(path.join(__dirname, '../src/views/Schritte.tsx'), 'utf8')), (gestaltung.match(/^\.schritte \{/gm) ?? []).length], [false, 1]);
}

// E-26: the monthly run – who pays for whom, one statement over several houses, open lines, returned debits, reminders.
{
  const r = open(':memory:'), t = api(r);
  t.setzeEinstellungen({ bundesland: 'BE', auto_soll: '0' });
  const I = (n) => 'DE' + String(n).padStart(20, '0');
  const haus = (n, iban, art = 'miete') => { const id = t.neuesObjekt({ bezeichnung: n, art, strasse: 'Testweg 1', plz: '10115', ort: 'Berlin' }); t.save('objekte', { id, iban }); return id; };
  const ob = haus('Haus A', I(1)), ob2 = haus('Haus B', I(1)), ob3 = haus('Haus C', I(99)), weg = haus('WEG D', I(1), 'weg');
  const mieter = (o, nr, name, iban) => { const v = t.save('mietverhaeltnisse', { einheit_id: t.save('einheiten', { objekt_id: o, nr, bezeichnung: `W${nr}`, art: 'Wohnung', wohnflaeche: 60 }),
    person_id: t.save('personen', { anrede: 'Frau', vorname: 'E', nachname: name, iban }), beginn: '2026-01-01', kaltmiete_ct: 75000 }); return { v, k: t.kontoVon('miete', v).id }; };
  const falk = mieter(ob, 1, 'Falk', I(11)), berger = mieter(ob, 2, 'Berger', I(12)), hahn = mieter(ob, 3, 'Hahn', I(13)), zwei = mieter(ob2, 1, 'Zweig', I(14)), drei = mieter(ob3, 1, 'Dreher', I(15));
  t.sollstellung(ob, '2026-10', '2026-12');
  const giro = (o) => t.konten(o).find((k) => k.klasse === 'geld').id, bank = giro(ob);
  let nr = 0;
  const u = (betrag_ct, name, zweck, iban = '', datum = '2026-12-03') => ({ ref: `camt:e26-${++nr}`, datum, betrag_ct, name, zweck, iban });
  const amt = (zweck, datum) => u(75000, 'Jobcenter Musterstadt', zweck, I(77), datum);
  const vor = (...l) => t.bankVorschlaege(ob, l).map((x) => [x.ampel, x.konto_id]);
  const buche = (x, konto_id) => t.bankBuchen(ob, bank, [{ ...x, konto_id, muster: x.name.toLowerCase() }], true);

  gleich('F-095 Jobcenter: beim ersten Mal nur Vorschlag über den Namen', vor(amt('Kd 4711 FALK EVA')), [['gelb', falk.k]]);
  buche(amt('Kd 4711 Lauf 998877 FALK EVA'), falk.k);
  gleich('F-095 dieselbe Behörde für jemand anderen: nie „sicher“ beim Falschen', vor(amt('Kd 0815 BERGER EVA'), amt('Kd 0815 Lauf 998877'), amt('Miete')), [['gelb', berger.k], ['gelb', falk.k], ['gelb', falk.k]]);
  buche(amt('Kd 4711 Lauf 112233 FALK EVA', '2026-12-04'), falk.k);
  gleich('E-26 Kennung ist, was gleich bleibt', t.zahlerListe(falk.k).map((z) => [z.iban, z.kennung]), [[I(77), '4711']]);
  buche(amt('Kd 0815 BERGER EVA'), berger.k);
  gleich('E-26 danach trennt die Kennung beide sicher', vor(amt('Kd 4711'), amt('Kd 0815'), amt('Miete')), [['gruen', falk.k], ['gruen', berger.k], ['rot', null]]);
  gleich('E-26 fremder Name trotz bekannter Kennung: prüfen', vor(amt('Kd 4711 HAHN')), [['gelb', falk.k]]);
  gleich('E-26 Mutter zahlt: nach dem ersten Mal sicher, bei anderem Betrag prüfen', (() => { const m = () => u(75000, 'Helga Maier', 'Miete', I(78)); buche(m(), hahn.k); return vor(m(), { ...m(), betrag_ct: 70000 }); })(), [['gruen', hahn.k], ['gelb', hahn.k]]);
  gleich('E-26 eigene IBAN des Mieters legt keinen Zahler an', (() => { buche(u(75000, 'E Hahn', 'Miete', I(13)), hahn.k); return t.zahlerListe(hahn.k).length; })(), 1);
  gleich('E-26 Name nur als ganzes Wort („Hahnemann“ ist nicht Hahn)', vor(u(75000, 'Hahnemann Bau', 'Rueckzahlung', I(50))), [['rot', null]]);
  const kaution = t.konten(ob).find((k) => k.kategorie === 'kaution').id;
  buche(u(150000, 'E Falk', 'Kaution', I(11)), kaution);
  gleich('F-095 einmal Kaution gelernt: die Miete bleibt Miete, ein anderer Betrag wird geprüft', vor(u(75000, 'E Falk', 'Miete', I(11)), u(150000, 'E Falk', 'x', I(11))), [['gruen', falk.k], ['gelb', kaution]]);
  r.prepare("INSERT INTO bankregeln (objekt_id, muster, konto_id) VALUES (?, 'sozialamt nord', ?)").run(ob, falk.k);
  gleich('F-095 alte Regel mit einer Behörde ist nicht mehr „sicher“', vor(u(75000, 'Sozialamt Nord', 'Miete', I(79))), [['gelb', falk.k]]);
  gleich('E-26 Kennungen: keine Daten, Jahre, Beträge, IBANs', require('../electron/zahler.cjs').kennungen('Miete 12/2026 vom 03.12.2026 750,00 EUR DE02120300000000202051 BG 12345BG0001234 Whg 7'), ['12345BG0001234']);

  // One statement over the houses on the same account.
  gleich('E-26 Häuser eines Auszugs: nur Miethäuser, gleiches Konto erkannt; WEG bleibt für sich', [t.bankHaeuser(ob).map((h) => [h.id, h.gleiches_konto]), t.bankHaeuser(weg)], [[[ob2, true], [ob3, false]], []]);
  const zz = u(75000, 'E Zweig', 'Miete', I(14)), ff = u(75000, 'E Falk', 'Miete', I(11));
  gleich('E-26 Zeile landet beim passenden Haus, ohne den Schalter nicht', [t.bankVorschlaegeAlle(ob, [zz, ff], true).map((x) => [x.objekt_id, x.ampel]), t.bankVorschlaegeAlle(ob, [zz])[0].ampel], [[[ob2, 'gruen'], [ob, 'gruen']], 'rot']);
  t.bankMerken(ob, [zz, ff]);
  gleich('E-26 falsches Haus oder WEG: nichts gebucht', [/anderen Haus/.test(fehlerVon(() => t.bankBuchenAlle(ob, bank, [{ ...ff, konto_id: falk.k }, { ...zz, objekt_id: ob2, konto_id: berger.k }], false))), /nicht zu diesem Kontoauszug/.test(fehlerVon(() => t.bankBuchenAlle(ob, bank, [{ ...zz, objekt_id: weg, konto_id: zwei.k }], false))), t.bankOffen(ob).length], [true, true, 2]);
  t.bankBuchenAlle(ob, bank, [{ ...zz, objekt_id: ob2, konto_id: zwei.k }], false);
  gleich('E-26 gebucht in den Büchern des Hauses, offen bleibt der Rest', [r.prepare('SELECT objekt_id, soll_id FROM buchungen WHERE import_ref = ?').get(zz.ref), t.bankOffen(ob).map((x) => x.ref)], [{ objekt_id: ob2, soll_id: giro(ob2) }, [ff.ref]]);
  t.bankVerwerfen(ob, ff.ref);
  gleich('E-26 „nicht buchen“ gilt auch beim nächsten Einlesen und lässt sich zurücknehmen', (() => { t.bankMerken(ob, [ff]); const a = [t.bankOffen(ob).length, t.bankVorschlaegeAlle(ob, [ff])[0].verworfen]; t.bankVerwerfen(ob, ff.ref, false); return [...a, t.bankOffen(ob).length]; })(), [0, true, 1]);

  // Returned debits and the bank's charge.
  const rl = u(-75000, 'E Berger', 'Ruecklastschrift AM04', I(12), '2026-12-10'), geb = u(-300, 'Bank', 'Entgelt Ruecklastschrift', '', '2026-12-11');
  const [v1, v2] = t.bankVorschlaege(ob, [rl, geb]);
  gleich('F-097 Entgelt für eine Rücklastschrift ist keine zweite Rücklastschrift', [v1.gebuehr_ct, v2.ruecklast, t.konten(ob).find((k) => k.id === v2.konto_id)?.kategorie], [300, false, 'bank']);
  const [v3] = t.bankVorschlaege(ob, [{ ...rl, ref: 'camt:e26-mit', betrag_ct: -75350 }]);
  gleich('E-26 Gebühr im Betrag enthalten: getrennt vorgeschlagen', [v3.gebuehr_ct, v3.teile.map((x) => x.betrag_ct)], [350, [75000, 350]]);
  const offenVon = (k) => t.offenePostenKonto(k, '2026-12-24');
  const vorher = offenVon(berger.k).summe_ct;
  t.bankBuchen(ob, bank, [v1, v2], false);
  gleich('E-26 ohne Haken wird keine Gebühr weiterberechnet', offenVon(berger.k).summe_ct - vorher, 75000);
  t.bankBuchen(ob, bank, [{ ...v3, gebuehr_an: true }], false);
  const o2 = offenVon(berger.k);
  gleich('E-26 mit Haken: eigene Forderung, kein Mietrückstand, keine Zinsen darauf', [o2.summe_ct - vorher, o2.offen.find((x) => x.text === 'Bankgebühr Rücklastschrift')?.monat, t.verzugszinsen(berger.k, '2027-06-30').posten.find((p) => p.text === 'Bankgebühr Rücklastschrift')?.ct], [150350, null, 0]);

  // Reminders: the letter hangs on it, the last one can be taken back with its fee.
  const dok = t.dokumentNeu({ titel: 'Mahnung', datei: 'mahnung-e26.pdf', name: 'mahnung-e26.pdf', groesse: 1, sha256: 'e26', objekt_id: ob }).id;
  const m0 = offenVon(berger.k).summe_ct;
  t.mahnen({ konto_id: berger.k, stufe: 0, gebuehr_ct: 0, frist: '2027-01-03', datum: '2026-12-23', offen_ct: m0 });
  t.mahnen({ konto_id: berger.k, stufe: 1, gebuehr_ct: 250, frist: '2027-01-03', datum: '2026-12-24', offen_ct: m0, dokument_id: dok });
  const zeile = () => t.offenePosten(ob, '2026-12-24', 'miete').find((x) => x.konto.id === berger.k);
  gleich('F-096 Mahnung mit Brief; Gebühr trägt den Namen der Stufe', [zeile().konto.mahn_dokument_id, zeile().offen.some((x) => x.text === 'Gebühr 1. Mahnung')], [dok, true]);
  const alle = t.mahnungen(berger.k);
  gleich('E-26 nur die letzte Mahnung lässt sich zurücknehmen', fehlerVon(() => t.mahnungZuruecknehmen(berger.k, alle.at(-1).id)), 'Zurücknehmen lässt sich nur die letzte Mahnung.');
  t.mahnungZuruecknehmen(berger.k, zeile().konto.mahnung_id);
  gleich('E-26 zurückgenommen: Gebühr storniert, Brief im Papierkorb, Stufe wie vorher', [t.offenePostenKonto(berger.k, '2099-01-01').summe_ct, t.dokument(dok).status, zeile().konto.mahnstufe], [m0, 'papierkorb', 0]);

  // Arrears settled since the last reminder: new ones start with the friendly reminder again.
  const drk = drei.k; t.sollstellung(ob3, '2026-10', '2026-10');
  t.mahnen({ konto_id: drk, stufe: 3, gebuehr_ct: 250, frist: '2026-10-30', datum: '2026-10-20', offen_ct: 75000 });
  const stufeOffen = () => t.offenePosten(ob3, '2026-12-24', 'miete').find((x) => x.konto.id === drk).konto.mahnstufe_offen;
  const s1 = stufeOffen();
  t.buchen({ objekt_id: ob3, datum: '2026-11-02', text: 'Zahlung', positionen: [{ soll_id: giro(ob3), haben_id: drk, betrag_ct: 75000 }] });
  t.sollstellung(ob3, '2026-12', '2026-12');
  gleich('F-099 Mahnstufe beginnt neu, wenn das Gemahnte bezahlt ist', [s1, stufeOffen()], [3, null]);

  // The month at a glance and the notice after two months' rent.
  gleich('E-26 zwei Monatsmieten: Gebühren und Nachzahlungen zählen nicht', [!!t.zweiMieten(berger.v, offenVon(berger.k), '2026-12-24'), t.zweiMieten(hahn.v, { offen: [{ monat: null, verzug: 90, offen_ct: 900000 }] }, '2026-12-24'),
    !!t.zweiMieten(hahn.v, { offen: [{ monat: '2026-08', verzug: 90, offen_ct: 50000 }, { monat: '2026-10', verzug: 40, offen_ct: 50000 }] }, '2026-12-24'), !!t.zweiMieten(hahn.v, { offen: [{ monat: '2026-12', verzug: 5, offen_ct: 40000 }, { monat: '2026-11', verzug: 40, offen_ct: 40000 }] }, '2026-12-24')], [true, null, false, true]);
  const stand = t.monatsStand('miete', '2026-12-24'), A = stand.find((x) => x.objekt_id === ob), B = stand.find((x) => x.objekt_id === ob2);
  gleich('E-26 Monatsstand je Haus: Soll, letzter Umsatz, offene Zeilen', [[A.vertraege, A.soll_fehlt, A.bank.bis, A.bank.tage, A.umsaetze_offen, A.mahnen > 0, A.zwei_mieten], [B.soll_fehlt, B.bank.bis]], [[3, 0, '2026-12-11', 13, 1, true, 1], [1, '2026-12-03']]);
  gleich('E-26 offene Posten aller Häuser: jede Zeile mit ihrem Haus, WEG nicht dabei', [...new Set(t.offenePostenAlle('miete', '2026-12-24').map((x) => x.objekt.id))].includes(weg), false);
}

// E-27: the tenant change as one run – keys, meters, one list that ticks itself, deposit settled in one window, offer and
// acceptance, confirmation for the registration office. Invented people; every value worked out by hand below.
{
  const r = open(':memory:'), t = api(r);
  t.setzeEinstellungen({ bundesland: 'BE', auto_soll: '0' });
  const { ob, bank, kat } = mietshaus(t, { bezeichnung: 'Wechselhof' });
  const p = (n) => t.save('personen', { anrede: 'Frau', vorname: 'Eva', nachname: n });
  const w = (nr, art = 'Wohnung') => t.save('einheiten', { objekt_id: ob, nr, bezeichnung: `W${nr}`, art, wohnflaeche: 60 });
  const miete = { kaltmiete_ct: 60000, bk_vz_ct: 10000, hk_vz_ct: 5000, kaution_ct: 180000 }; // 750,00 € a month
  const e1 = w(1), e2 = w(2), e3 = w(3), alt = p('Alt'), nachbar = p('Nachbar');
  const v = t.save('mietverhaeltnisse', { einheit_id: e1, person_id: alt, beginn: '2024-01-01', ...miete });
  const vn = t.save('mietverhaeltnisse', { einheit_id: e2, person_id: nachbar, beginn: '2024-01-01', ...miete });
  t.save('mietverhaeltnisse', { einheit_id: e3, person_id: p('Dritt'), beginn: '2024-01-01', ...miete });
  const wechsel = () => t.mieterwechsel(v), schritt = (k) => wechsel().schritte.find((x) => x.schluessel === k);
  const vorgaenge = () => t.liste('vorgaenge').filter((x) => x.kategorie === 'Mieterwechsel');

  // One case per change, also when the notice is recorded again (a corrected date).
  const k1 = t.kuendigungErfassen({ vertrag_id: v, durch: 'mieter', art: 'ordentlich', zugang: '2026-09-02', zum: '2026-12-31' });
  const k2 = t.kuendigungErfassen({ vertrag_id: v, durch: 'mieter', art: 'ordentlich', zugang: '2026-09-02', zum: '2026-11-30' });
  gleich('F-101 Kündigung zweimal erfasst: ein Vorgang, mit dem neuen Datum', [vorgaenge().length, k1.vorgang_id === k2.vorgang_id, /30\.11\.2026/.test(vorgaenge()[0].titel), vorgaenge()[0].faellig], [1, true, true, '2026-10-31']);
  // 30 days before 30.11. = 31.10.; deposit 30 days after = 30.12.
  gleich('E-27 Schrittliste: Fristen aus dem Vertragsende, Kündigung hakt sich selbst ab', wechsel().schritte.map((x) => [x.schluessel, x.faellig, x.fertig]),
    [['kuendigung', '2026-09-02', true], ['termin', '2026-10-31', false], ['vorabnahme', '2026-10-31', false], ['uebergabe', '2026-11-30', false], ['kaution', '2026-12-30', false],
      ['nachmieter', '2026-11-30', false], ['einzug', null, false], ['meldung', null, false]]);
  t.mieterwechselTermin(v, '2026-11-30', '10:00');
  gleich('E-27 Termin angelegt: Schritt erledigt', [schritt('termin').fertig, t.liste('termine').length], [true, 1]);
  t.mieterwechselSchritt(v, 'vorabnahme', true);
  gleich('E-27 von Hand abgehakt: der Vorgang zeigt den nächsten Schritt', [schritt('vorabnahme').fertig, vorgaenge()[0].faellig], [true, '2026-11-30']);

  // Keys: 3 front door and 2 cellar keys issued, 2 + 2 come back. The neighbour's own key is not on the list.
  const s = (bezeichnung) => t.save('schluessel', { objekt_id: ob, bezeichnung, anzahl: 9 });
  const haustuer = s('Haustür'), keller = s('Keller W1'), fremd = s('Wohnung W2');
  const gib = (sid, person, anzahl) => t.save('schluesselausgaben', { schluessel_id: sid, person_id: person, anzahl, ausgabe: '2024-01-01' });
  gib(haustuer, alt, 3); gib(keller, alt, 2); gib(haustuer, nachbar, 3); gib(fremd, nachbar, 2);
  const zaehler = t.save('zaehler', { objekt_id: ob, einheit_id: e1, art: 'kaltwasser', nummer: 'K1', einheit: 'm³' });
  t.save('zaehlerstaende', { zaehler_id: zaehler, datum: '2025-12-31', stand: 100 });
  // The move-in protocol of 2024: the kitchen had a scratch.
  const ein = t.uebergabeNeu({ einheit_id: e1, vertrag_id: v, art: 'einzug', datum: '2024-01-01' });
  const e0 = t.uebergabe(ein);
  t.uebergabeSpeichern({ ...e0, zaehler: [], schluessel: [], raeume: [{ name: 'Küche', zustand: 'maengel', bemerkung: 'Kratzer Arbeitsplatte', fotos: [] }, { name: 'Bad', zustand: 'gut', bemerkung: '', fotos: [] }] });
  t.uebergabeAbschliessen(ein, null);
  const aus = t.uebergabeNeu({ einheit_id: e1, vertrag_id: v, art: 'auszug', datum: '2026-11-30' });
  const u = () => t.uebergabe(aus);
  gleich('F-102 Auszug: nur die Schlüssel des Mieters, die übrigen lassen sich nachtragen', [u().schluessel.map((x) => [x.bezeichnung, x.anzahl]), u().schluessel_weitere.map((x) => x.bezeichnung)], [[['Haustür', 3], ['Keller W1', 2]], ['Wohnung W2']]);
  gleich('E-27 Auszug: Räume des Einzugs und was damals notiert wurde', [u().raeume.map((x) => x.name), u().einzug.datum, u().einzug.raeume.map((x) => [x.name, x.zustand, x.bemerkung])],
    [['Küche', 'Bad'], '2024-01-01', [['Küche', 'maengel', 'Kratzer Arbeitsplatte'], ['Bad', 'gut', '']]]);
  const stand = (x) => t.uebergabeSpeichern({ ...u(), zaehler: u().zaehler.map((z) => ({ ...z, stand: x })), schluessel: u().schluessel.map((x) => ({ ...x, anzahl: 2 })) });
  stand('1x2');
  gleich('F-103 Zählerstand ohne Zahl: verständlich abgelehnt', [fehlerVon(() => t.uebergabePruefen(aus)), fehlerVon(() => t.uebergabeAbschliessen(aus, null))], Array(2).fill('Der Zählerstand „1x2“ für Zähler K1 ist keine Zahl.'));
  stand(90);
  kontextSetzen(r, { rueckfrage: '1' });
  gleich('F-103 Zählerstand kleiner als der letzte: Rückfrage', /ist kleiner als der vom 31\.12\.2025/.test(fehlerVon(() => t.uebergabePruefen(aus))), true);
  stand(140);
  gleich('F-103 plausibler Stand: keine Rückfrage', fehlerVon(() => t.uebergabePruefen(aus)), 'kein Fehler');
  kontextSetzen(r, { rueckfrage: null });
  t.uebergabeAbschliessen(aus, null);
  const bei = (sid) => r.prepare(`SELECT anzahl, rueckgabe FROM schluesselausgaben WHERE schluessel_id = ? AND person_id = ? ORDER BY rueckgabe IS NULL, id`).all(sid, alt).map((x) => [x.anzahl, x.rueckgabe]);
  gleich('F-102 zwei von drei Schlüsseln zurück: einer bleibt ausgegeben', [bei(haustuer), bei(keller)], [[[2, '2026-11-30'], [1, null]], [[2, '2026-11-30']]]);
  gleich('F-104 abgeschlossene Übergabe nicht noch einmal abschließen', fehlerVon(() => t.uebergabeAbschliessen(aus, null)), 'Diese Übergabe ist schon abgeschlossen.');
  gleich('E-27 Mängel laut Protokoll mit Bemerkung für die Kautionsabrechnung', (() => {
    const merk = r.prepare('SELECT raeume FROM uebergaben WHERE id = ?').get(aus).raeume;
    r.prepare('UPDATE uebergaben SET raeume = ? WHERE id = ?').run(JSON.stringify([{ name: 'Küche', zustand: 'maengel', bemerkung: ' Türblatt eingedrückt ' }, { name: 'Bad', zustand: 'maengel', bemerkung: '' }]), aus);
    const x = t.rueckgabeFrist(v).maengel_text;
    r.prepare('UPDATE uebergaben SET raeume = ? WHERE id = ?').run(merk, aus);
    return x;
  })(), ['Küche: Türblatt eingedrückt', 'Bad']);
  gleich('E-27 Übergabe hakt sich ab', [schritt('uebergabe').fertig, vorgaenge()[0].faellig], [true, '2026-11-30']); // still open: successor by 30.11.

  // Deposit 1.800,00 €. Rent October and November charged (1.500,00 €), 750,00 € paid → 750,00 € open.
  const kau = t.kautionAnlegen(v), konto = t.kontoVon('miete', v).id;
  t.save('kautionsbewegungen', { kaution_id: kau, datum: '2024-01-05', art: 'einzahlung', betrag_ct: 180000 });
  t.sollstellung(ob, '2026-10', '2026-11', false, ['miete']);
  t.buchen({ objekt_id: ob, datum: '2026-10-02', text: 'Miete', positionen: [{ soll_id: bank, haben_id: konto, betrag_ct: 75000 }] });
  // Statement 2025: 300,00 € back payment for 12 months; 2026 is open from January to November = 11 months: 300 × 11/12 = 275,00 €.
  const abr = (jahr, bis, ergebnis_ct) => t.abrechnungSpeichern(ob, 'nk', `${jahr}-01-01`, `${jahr}-12-31`, `BK ${jahr}`, { ergebnisse: [{ segment: { vertrag: { id: v }, von: `${jahr}-01-01`, bis }, ergebnis_ct }] });
  gleich('E-27 Einbehalt ohne Abrechnung: 0 € mit Begründung', (({ betrag_ct, monate }) => [betrag_ct, monate])(t.kautionVorschlag(v, '2026-12-15').einbehalt), [0, 23]); // 2025 + 11 months of 2026; 2024 could only be billed until 31.12.2025 (§ 556 Abs. 3 BGB)
  {
    // Last statement 2023 with 300,00 € back payment: 2024 is out of time, 2025 and 2026 are open = 23 months: 300 × 23/12 = 575,00 €.
    const alt = abr(2023, '2023-12-31', 30000);
    gleich('E-27 Einbehalt: Jahre, deren Abrechnungsfrist vorbei ist, zählen nicht mit', (({ betrag_ct, monate, von, verfristet_bis }) => [betrag_ct, monate, von, verfristet_bis])(t.kautionVorschlag(v, '2026-12-15').einbehalt), [57500, 23, '2025-01-01', '2024-12-31']);
    gleich('E-27 Einbehalt: am letzten Tag der Frist zählt das Jahr noch mit', (({ monate, von, verfristet_bis }) => [monate, von, verfristet_bis])(t.kautionVorschlag(v, '2025-12-31').einbehalt), [35, '2024-01-01', null]);
    r.prepare('DELETE FROM abrechnungen WHERE id = ?').run(alt?.id ?? alt);
  }
  abr(2025, '2025-12-31', 30000);
  const vor = t.kautionVorschlag(v, '2026-12-15');
  gleich('E-27 Vorschlag: Bestand, offene Posten, Einbehalt anteilig aus der letzten Nachzahlung', [vor.stand_ct, vor.offen.map((x) => [x.offen_ct, x.monat]), (({ betrag_ct, monate, basis_monate, nachzahlung_ct }) => [betrag_ct, monate, basis_monate, nachzahlung_ct])(vor.einbehalt)],
    [180000, [[75000, '2026-11']], [27500, 11, 12, 30000]]);
  gleich('E-27 kein Abrechnen, solange der Mieter wohnt', /läuft noch/.test(fehlerVon(() => t.kautionAbrechnen(vn, { datum: '2026-12-15' }))), true);
  const posten = [{ posten_id: vor.offen[0].id, betrag_ct: 75000 }];
  gleich('F-105 nicht mehr verrechnen und einbehalten, als da ist', fehlerVon(() => t.kautionAbrechnen(v, { datum: '2026-12-15', posten, schaeden: [{ text: 'Parkett', betrag_ct: 200000 }] })), 'Verrechnung und Einbehalt (2.750,00 €) sind höher als die Kaution (1.800,00 €).');
  gleich('F-105 nicht mehr verrechnen, als offen ist', /mehr als offen/.test(fehlerVon(() => t.kautionAbrechnen(v, { datum: '2026-12-15', posten: [{ ...posten[0], betrag_ct: 75001 }] }))), true);
  gleich('F-105 nach einer Ablehnung ist nichts gebucht', [t.kautionen(ob).find((x) => x.vertrag_id === v).ist_ct, t.offenePostenKonto(konto, '2026-12-31').summe_ct], [180000, 75000]);
  // Interest 20,00 € → 1.820,00 €; rent 750,00 € and a door leaf 200,00 € set off = 950,00 €; kept 275,00 €; paid out 595,00 €.
  const a1 = t.kautionAbrechnen(v, { datum: '2026-12-15', zinsen_ct: 2000, posten, schaeden: [{ text: 'Türblatt Bad', betrag_ct: 20000 }], einbehalt_ct: 27500 });
  const ist = () => t.kautionen(ob).find((x) => x.vertrag_id === v).ist_ct;
  const saldo = (id) => r.prepare('SELECT coalesce(sum(CASE WHEN soll_id = ?1 THEN betrag_ct ELSE -betrag_ct END), 0) AS s FROM buchungen WHERE soll_id = ?1 OR haben_id = ?1').get(id).s;
  gleich('F-105 verrechnet: Mieterkonto ausgeglichen, Gegenkonto Kautionen, Rest noch da', [a1.auszahlung_ct, t.offenePostenKonto(konto, '2026-12-31').offen.length, saldo(konto), saldo(kat('kaution')), ist()], [59500, 0, 0, 95000, 87000]);
  gleich('F-105 vor der Überweisung: Schritt offen, keine zweite Abrechnung', [schritt('kaution').fertig, /noch offen/.test(fehlerVon(() => t.kautionAbrechnen(v, { datum: '2026-12-16' })))], [false, true]);
  // Income 2026 (§ 11 EStG: set off = received): cold rent 2 × 600 + damages 200 = 1.400,00 €; advance payments 2 × 150 = 300,00 €.
  gleich('F-106 verrechnete Miete zählt als Einnahme', t.anlageV(ob, 2026).einnahmen.slice(0, 2).map((x) => x[1]), [140000, 30000]);
  t.kautionAusgezahlt(a1.id, '2026-12-18');
  gleich('E-27 überwiesen: der Einbehalt bleibt, Schritt erledigt', [ist(), schritt('kaution').fertig], [27500, true]);
  gleich('F-105 keine Bewegung über den Bestand hinaus', /mehr, als da ist/.test(fehlerVon(() => t.save('kautionsbewegungen', { kaution_id: kau, datum: '2026-12-19', art: 'auszahlung', betrag_ct: 27501 }))), true);
  gleich('E-27 Einbehalt noch nicht fällig, solange 2026 nicht abgerechnet ist', t.einbehalteFaellig(ob, '2027-03-01'), []);
  // Statement 2026: 120,00 € back payment → set off, 275 − 120 = 155,00 € paid out. Then taken back.
  abr(2026, '2026-11-30', 12000);
  t.abrechnungBuchen(ob, 'nk_ergebnis', '2026-12-20', 'BK 2026', [{ konto_id: konto, ergebnis_ct: 12000 }]);
  gleich('E-27 nach der Abrechnung: Einbehalt ist abzurechnen', t.einbehalteFaellig(ob, '2027-03-01').map((x) => [x.vertrag_id, x.stand_ct]), [[v, 27500]]);
  const vor2 = t.kautionVorschlag(v, '2026-12-22');
  gleich('E-27 zweite Abrechnung: nichts mehr einzubehalten', [vor2.stand_ct, vor2.offen.map((x) => x.offen_ct), vor2.einbehalt.betrag_ct], [27500, [12000], 0]);
  const a2 = t.kautionAbrechnen(v, { datum: '2026-12-22', posten: [{ posten_id: vor2.offen[0].id, betrag_ct: 12000 }] });
  gleich('E-27 zweite Abrechnung', [a2.auszahlung_ct, ist(), t.offenePostenKonto(konto, '2026-12-31').summe_ct], [15500, 15500, 0]);
  t.kautionZuruecknehmen(a2.id);
  gleich('E-27 zurückgenommen: Bestand und Forderung wie vorher', [ist(), t.offenePostenKonto(konto, '2099-01-01').summe_ct, t.kautionVorschlag(v, '2026-12-24').abrechnungen.length], [27500, 12000, 1]);
  gleich('E-27 ausgezahlte Abrechnung bleibt', /schon überwiesen/.test(fehlerVon(() => t.kautionZuruecknehmen(a1.id))), true);
  gleich('F-106 zurückgenommen: Einnahmen wie vorher', t.anlageV(ob, 2026).einnahmen.slice(0, 2).map((x) => x[1]), [140000, 30000]);

  // Letting: the previous tenant's amounts are the proposal; the old offer's amounts are not.
  const frei = () => t.vermietung(ob).find((x) => x.id === e1);
  gleich('E-27 Angebot vorbelegt mit den Werten des Vormieters', (({ kaltmiete_ct, bk_vz_ct, hk_vz_ct, kaution_ct, name }) => [kaltmiete_ct, bk_vz_ct, hk_vz_ct, kaution_ct, /Alt/.test(name)])(frei().vormieter), [60000, 10000, 5000, 180000, true]);
  const i1 = t.save('interessenten', { einheit_id: e1, name: 'Nora Neu' }), i2 = t.save('interessenten', { einheit_id: e1, name: 'Zoe Zweit' });
  gleich('F-107 Zusage ohne Angebot: kein Vertrag über 0 €', [/Kaltmiete/.test(fehlerVon(() => t.zusage(i1, '2027-01-01'))), t.liste('mietverhaeltnisse', { einheit_id: e1 }).length], [true, 1]);
  t.angebotSpeichern(e1, { kaltmiete_ct: 65000, bk_vz_ct: 10000, hk_vz_ct: 5000, kaution_ct: 195000, frei_ab: '2027-01-01' });
  gleich('F-107 Zusage in die Mietzeit des Vormieters', /Alt/.test(fehlerVon(() => t.zusage(i1, '2026-11-15'))), true);
  const neu = t.zusage(i1, '2027-01-01');
  gleich('F-107 zweite Zusage für dieselbe Wohnung und dieselbe Person', [/schon zugesagt/.test(fehlerVon(() => t.zusage(i1, '2027-02-01'))), /Neu/.test(fehlerVon(() => t.zusage(i2, '2027-02-01'))), t.liste('mietverhaeltnisse', { einheit_id: e1 }).length], [true, true, 2]);
  gleich('E-27 Nachmieter: Schritt erledigt, Einzug und Meldung mit Frist (zwei Wochen, § 19 BMG)', ['nachmieter', 'einzug', 'meldung'].map((x) => [schritt(x).faellig, schritt(x).fertig]), [['2026-11-30', true], ['2027-01-01', false], ['2027-01-15', false]]);
  const ei = t.uebergabeNeu({ einheit_id: e1, vertrag_id: neu.vertrag_id, art: 'einzug', datum: '2027-01-01' });
  gleich('F-102 Einzug: Schlüssel der Nachbarwohnung stehen nicht in der Liste', t.uebergabe(ei).schluessel.map((x) => x.bezeichnung), ['Haustür', 'Keller W1']);
  t.uebergabeAbschliessen(ei, null);
  const dok = t.dokumentNeu({ titel: 'Wohnungsgeberbestätigung', datei: 'wgb-e27.pdf', name: 'wgb-e27.pdf', groesse: 1, sha256: 'e27', objekt_id: ob }).id;
  gleich('E-27 vor der Bestätigung läuft der Wechsel noch', [t.laufendeWechsel(ob).map((x) => [x.vertrag_id, x.einheit_id, x.erledigt, x.gesamt]), vorgaenge()[0].status], [[[v, e1, 7, 8]], 'offen']);
  t.uebergabeBestaetigung(ei, dok);
  gleich('F-108 alles erledigt: Vorgang geschlossen, Wechsel nicht mehr in der Liste', [wechsel().schritte.every((x) => x.fertig), vorgaenge().map((x) => x.status), t.laufendeWechsel(ob).length], [true, ['erledigt'], 0]);

  // Without a successor (own use, sale): ticking „Nachmieter“ by hand settles move-in and registration as well.
  t.kuendigungErfassen({ vertrag_id: vn, durch: 'mieter', art: 'ordentlich', zugang: '2026-09-02', zum: '2026-11-30' });
  t.mieterwechselSchritt(vn, 'nachmieter', true);
  gleich('E-27 kein Nachmieter: Einzug und Meldung entfallen', t.mieterwechsel(vn).schritte.filter((x) => x.fertig).map((x) => x.schluessel), ['kuendigung', 'nachmieter', 'einzug', 'meldung']);

  // Movements of a settlement belong together: not changed one by one, and its bookings ask before they are cancelled.
  const bewegung = r.prepare('SELECT * FROM kautionsbewegungen WHERE abrechnung_id = ? ORDER BY id').get(a1.id);
  gleich('F-105 Bewegung einer Abrechnung: nicht einzeln ändern oder löschen', [() => t.save('kautionsbewegungen', { id: bewegung.id, betrag_ct: 1 }), () => t.remove('kautionsbewegungen', bewegung.id)].map((f) => /gehört zur Kautionsabrechnung/.test(fehlerVon(f))), [true, true]);
  kontextSetzen(r, { rueckfrage: '1' });
  gleich('F-105 Buchung einer Abrechnung stornieren: Rückfrage', /gehört zur Kautionsabrechnung/.test(fehlerVon(() => t.buchungStornieren(JSON.parse(r.prepare('SELECT buchungen FROM kautionsabrechnungen WHERE id = ?').get(a1.id).buchungen).at(-1)))), true);
  kontextSetzen(r, { rueckfrage: null });
  // A guarantee holds no money: nothing to set off, only the document goes back.
  t.kuendigungErfassen({ vertrag_id: vn, durch: 'mieter', art: 'ordentlich', zugang: '2026-09-02', zum: '2026-11-30' });
  const kb = t.kautionAnlegen(vn);
  t.save('kautionen', { id: kb, art: 'buergschaft' });
  t.save('kautionsbewegungen', { kaution_id: kb, datum: '2024-01-05', art: 'einzahlung', betrag_ct: 180000 });
  gleich('E-27 Bürgschaft: keine Verrechnung', /Bürgschaft/.test(fehlerVon(() => t.kautionAbrechnen(vn, { datum: '2026-12-15', schaeden: [{ text: 'Tür', betrag_ct: 100 }] }))), true);
  const ab = t.kautionAbrechnen(vn, { datum: '2026-12-15' });
  // Notes in the cockpit: a payout nobody has entered yet, and a part kept back that is due.
  const hinweise = () => t.hinweise(ob).map((x) => x.schluessel);
  gleich('E-27 Hinweise: offene Auszahlung und fälliger Einbehalt', [hinweise().includes(`kauaus:${ab.id}`), hinweise().includes(`kaueinb:${v}`)], [true, true]);
  gleich('E-27 abgerechnete Kaution: Frist-Hinweis nennt sie nicht mehr als offen', t.rueckgabeFristen(ob, '2027-05-20').map((x) => x.vertrag_id), []);
  gleich('E-27 von der Aufgabe zum Mieterwechsel', [t.vorgangWechsel(k1.vorgang_id), t.vorgangWechsel(999)], [{ vertrag_id: v, objekt_id: ob }, null]);

  // The world limit holds for the new functions too.
  gleich('E-27 Welt: Kaution und Wechsel sind aus der Welt WEG nicht erreichbar', (() => {
    kontextSetzen(r, { welt: 'weg' });
    const x = [() => t.kautionVorschlag(v, '2026-12-24'), () => t.kautionAbrechnen(v, { datum: '2026-12-24' }), () => t.kautionAusgezahlt(a1.id, '2026-12-24'), () => t.kautionZuruecknehmen(a1.id), () => t.uebergabeBestaetigung(ei, dok)].map((f) => /Welt Privat/.test(fehlerVon(f)));
    kontextSetzen(r, { welt: null });
    return x;
  })(), Array(5).fill(true));
}

// ---------- F-113 to F-118 (damage flow, E-28): an invoice is a cost once, however it is booked ----------
{
  const r = open(':memory:');
  const t = api(r);
  const { ob, bank, kat } = mietshaus(t, { bezeichnung: 'Schadenhaus' });
  const inst = kat('instandhaltung');
  const eh = t.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 60 });
  const iban = 'DE02120300000000202051';
  let n = 0;
  const beleg = (x) => {
    const id = t.dokumentNeu({ titel: x.titel ?? x.rechnungsnr, datei: `f113-${++n}.pdf`, name: `f113-${n}.pdf`, groesse: 1, sha256: `f113-${n}`, typ: x.typ ?? 'Rechnung', objekt_id: ob }).id;
    t.dokumentSpeichern({ id, absender: 'Rohr & Co GmbH', iban, status: 'abgelegt', ...x });
    return id;
  };
  const kosten = () => r.prepare('SELECT coalesce(sum(CASE WHEN soll_id = ?1 THEN betrag_ct ELSE -betrag_ct END), 0) AS s FROM buchungen WHERE soll_id = ?1 OR haben_id = ?1').get(inst).s;
  const zeile = (ref, x) => ({ ref, datum: '2026-11-13', name: 'Rohr & Co GmbH', zweck: '', iban, ...x });
  const vorschlag = (z) => t.bankVorschlaege(ob, [z])[0];

  // Booked from the invoice, then the statement comes: one cost, and the booking is confirmed by the statement.
  const a = beleg({ rechnungsnr: 'R-100', betrag_ct: 47600, datum: '2026-11-10' });
  const ba = t.belegBuchen(a, { kosten_konto_id: inst, geld_konto_id: bank, datum: '2026-11-10' });
  const stand = (id) => t.rechnungen({ objekt_id: ob }).find((x) => x.id === id).zahlweg;
  gleich('F-113 von Hand gebucht, noch auf keinem Auszug', stand(a), 'hand');
  const za = zeile('camt:a', { betrag_ct: -47600, zweck: 'Rechnung R-100' });
  gleich('F-113 Auszug erkennt die Buchung von Hand', [vorschlag(za).bestaetigt_id, vorschlag(za).ampel], [ba, 'gruen']);
  t.bankBuchen(ob, bank, [vorschlag(za)], true);
  gleich('F-113 dieselbe Rechnung zählt einmal als Kosten', kosten(), 47600);
  gleich('F-113 danach: auf dem Auszug, Zeile gilt als gebucht', [stand(a), vorschlag(za).doppelt], ['konto', true]);
  t.bankBuchen(ob, bank, [{ ...za, konto_id: inst }], false);
  gleich('F-113 noch einmal eingelesen: nichts Neues', kosten(), 47600);
  // Two equal payments: the second is a payment of its own.
  const zb = zeile('camt:b', { betrag_ct: -47600, zweck: 'Rechnung R-100 zweite Zahlung' });
  gleich('F-113 eine zweite gleiche Zahlung wird nicht mit derselben Buchung abgehakt', vorschlag(zb).bestaetigt_id ?? null, null);
  // The booking was cancelled: the statement line is open again.
  t.buchungStornieren(ba, '2026-11-20');
  gleich('F-113 Buchung storniert: die Zeile ist wieder offen', vorschlag(za).doppelt, false);
  gleich('F-113 Bestätigen nur bei passendem Betrag', fehlerVon(() => t.bankBuchen(ob, bank, [{ ...zeile('camt:x', { betrag_ct: -100 }), konto_id: inst, bestaetigt_id: ba }], false)) === 'kein Fehler', false);

  // A year lies between: which year counts is for a person to look at.
  const j = beleg({ rechnungsnr: 'R-140', betrag_ct: 14000, datum: '2026-12-20' });
  t.belegBuchen(j, { kosten_konto_id: inst, geld_konto_id: bank, datum: '2026-12-20' });
  gleich('F-113 Buchung und Zahlung in verschiedenen Jahren: prüfen', vorschlag(zeile('camt:j', { datum: '2027-01-04', betrag_ct: -14000, zweck: 'R-140' })).ampel, 'gelb');

  // A rent payment entered by hand is recognised the same way.
  const p = t.save('personen', { anrede: 'Frau', vorname: 'Eva', nachname: 'Altmann', iban: 'DE75512108001245126199' });
  const v = t.save('mietverhaeltnisse', { einheit_id: eh, person_id: p, beginn: '2026-01-01', kaltmiete_ct: 60000 });
  const mk = t.kontoVon('miete', v).id;
  const bm = t.buchen({ objekt_id: ob, datum: '2026-11-03', text: 'Miete bar überwiesen', positionen: [{ soll_id: bank, haben_id: mk, betrag_ct: 60000 }] });
  gleich('F-113 Mietzahlung von Hand gebucht: der Auszug bestätigt sie', vorschlag(zeile('camt:m', { datum: '2026-11-04', name: 'Eva Altmann', iban: 'DE75512108001245126199', betrag_ct: 60000, zweck: 'Miete' })).bestaetigt_id, bm);
  gleich('F-113 … nicht die eines anderen Monats', vorschlag(zeile('camt:m2', { datum: '2026-12-04', name: 'Eva Altmann', iban: 'DE75512108001245126199', betrag_ct: 60000, zweck: 'Miete' })).bestaetigt_id ?? null, null);

  // F-114: an invoice that is also a project's: booked at either place, it is booked at both.
  const pj = t.save('projekte', { titel: 'Bad', objekt_id: ob, kosten_konto_id: inst, status: 'laufend' });
  const posten = (nr, ct) => { const d = beleg({ rechnungsnr: nr, betrag_ct: ct, datum: '2026-11-16', projekt_id: pj }); return [d, t.save('projektposten', { projekt_id: pj, art: 'rechnung', firma: 'Rohr & Co GmbH', titel: nr, betrag_ct: ct, dokument_id: d, datum: '2026-11-16', status: 'offen' })]; };
  const pstand = (id) => { const x = r.prepare('SELECT status, buchung_id FROM projektposten WHERE id = ?').get(id); return [x.status, x.buchung_id != null]; };
  const [d1, p1] = posten('P-1', 20000);
  let vor = kosten();
  t.belegBuchen(d1, { kosten_konto_id: inst, geld_konto_id: bank, datum: '2026-11-16' });
  gleich('F-114 Beleg gebucht: Projektposten bezahlt', pstand(p1), ['bezahlt', true]);
  gleich('F-114 Projektrechnung lässt sich nicht noch einmal buchen', [fehlerVon(() => t.projektRechnungBuchen(p1)), kosten() - vor], ['Diese Rechnung ist bereits gebucht.', 20000]);
  const [d2, p2] = posten('P-2', 21000);
  vor = kosten();
  t.bankBuchen(ob, bank, [{ ...vorschlag(zeile('camt:p2', { betrag_ct: -21000, zweck: 'P-2' })), konto_id: inst }], false);
  gleich('F-114 über den Auszug gebucht: Beleg und Projektposten', [pstand(p2), t.dokument(d2).buchung_id != null, kosten() - vor], [['bezahlt', true], true, 21000]);

  // F-115: paid through the statement, an invoice keeps its labour share (§ 35a), its unit and its number.
  const l = beleg({ rechnungsnr: 'R-120', betrag_ct: 30000, lohn_ct: 12000, einheit_id: eh, datum: '2026-11-17' });
  t.bankBuchen(ob, bank, [{ ...vorschlag(zeile('camt:l', { betrag_ct: -30000, zweck: 'R-120' })), konto_id: inst }], false);
  const bl = r.prepare('SELECT betrag_ct, p35a_ct, einheit_id, beleg, import_ref, art FROM buchungen WHERE id = ?').get(t.dokument(l).buchung_id);
  gleich('F-115 Auszug: Arbeitsanteil, Einheit und Belegnummer an der Buchung', { ...bl }, { betrag_ct: 30000, p35a_ct: 12000, einheit_id: eh, beleg: 'R-120', import_ref: 'camt:l', art: 'bank' });

  // F-116: paid with a cash discount.
  const s = beleg({ rechnungsnr: 'R-130', betrag_ct: 100000, datum: '2026-11-15' });
  const vs = vorschlag(zeile('camt:s', { betrag_ct: -98000, zweck: 'R-130 abzgl. 2% Skonto' }));
  gleich('F-116 Skonto: Rechnung erkannt, bitte prüfen', [vs.dokument_id, vs.ampel], [s, 'gelb']);
  gleich('F-116 zu viel Abzug: nicht dieselbe Rechnung', vorschlag(zeile('camt:s2', { betrag_ct: -80000, zweck: 'R-130' })).dokument_id, null);

  // F-117: a credit note and the reminder of an invoice we hold are never paid by transfer.
  const o = beleg({ rechnungsnr: 'R-150', betrag_ct: 15000, datum: '2026-11-18' });
  const g = beleg({ rechnungsnr: 'G-1', betrag_ct: 5000, typ: 'Gutschrift', datum: '2026-11-18' });
  const m = beleg({ rechnungsnr: 'R-150', betrag_ct: 15000, typ: 'Mahnung', titel: 'Mahnung R-150', datum: '2026-12-10' });
  const fremd = beleg({ rechnungsnr: 'X-9', betrag_ct: 7700, typ: 'Mahnung', titel: 'Mahnung X-9', datum: '2026-12-10' });
  gleich('F-117 überweisen lässt sich die Rechnung, nicht Gutschrift und Mahnung dazu', [o, g, m, fremd].map((id) => t.rechnungen({ objekt_id: ob }).find((x) => x.id === id).ueberweisbar), [1, 0, 0, 1]);
}

// ---------- E-28: a repair from report to payment on its task ----------
{
  const r = open(':memory:');
  const t = api(r);
  const heute = require('../electron/zeit.cjs').heute(), jahr = heute.slice(0, 4);
  const { ob, bank, kat } = mietshaus(t, { bezeichnung: 'Reparaturhaus' });
  const inst = kat('instandhaltung');
  const eh = [1, 2, 3].map((nr) => t.save('einheiten', { objekt_id: ob, nr, bezeichnung: `W${nr}`, art: 'Wohnung', wohnflaeche: 60 }));
  const mieterin = t.save('personen', { anrede: 'Frau', vorname: 'Mia', nachname: 'Muster' });
  const mv = t.save('mietverhaeltnisse', { einheit_id: eh[0], person_id: mieterin, beginn: '2024-01-01', kaltmiete_ct: 50000 });
  const firma = t.save('personen', { firma: 'Rohr GmbH' });
  let n = 0;
  const beleg = (x) => {
    const id = t.dokumentNeu({ titel: x.rechnungsnr ?? 'Beleg', datei: `e28-${++n}.pdf`, name: `e28-${n}.pdf`, groesse: 1, sha256: `e28-${n}`, typ: x.typ ?? 'Rechnung', objekt_id: ob }).id;
    t.dokumentSpeichern({ id, absender: 'Rohr GmbH', datum: heute, status: 'abgelegt', ...x });
    return id;
  };
  // Done by a firm (E-33: in a rented house a repair starts as the owners' own work).
  const aufgabe = (titel, x = {}) => { const id = t.save('vorgaenge', { titel, kategorie: 'Schaden / Reparatur', objekt_id: ob, einheit_id: eh[0], status: 'offen', prioritaet: 2, ...x }); t.schadenSelbst(id, false); return id; };
  const v = aufgabe('Rohr undicht', { beschreibung: 'Unter der Spüle tropft es.' });
  const akte = (id = v) => t.schadensakte(id);
  const stand = (id = v) => akte(id).schritte.map((s) => s.stand);
  const texte = (art, id = v) => akte(id).hinweise.filter((h) => h.art === art).length;

  gleich('E-28 neue Reparatur: gemeldet, als Nächstes das Angebot', [stand(), akte().naechster, akte().mieter], [['fertig', 'offen', 'offen', 'offen', 'offen', 'offen'], 'angebot', { id: mv, typ: 'miete', person_id: mieterin, name: 'Muster, Mia' }]);
  gleich('E-28 andere Aufgaben haben keine Schadensakte', akte(t.save('vorgaenge', { titel: 'Anruf', kategorie: 'Mieteranfrage', objekt_id: ob, status: 'offen', prioritaet: 2 })), null);
  gleich('E-28 Mangel aus der Begehung: dieselbe Akte', akte(aufgabe('Riss', { kategorie: 'mangel' })).naechster, 'angebot');

  const a1 = t.schadenPosten(v, { art: 'angebot', person_id: firma, firma: 'Rohr GmbH', betrag_ct: 50000, datum: heute });
  const a2 = t.schadenPosten(v, { art: 'angebot', firma: 'Nass OHG', betrag_ct: 61000, datum: heute });
  const au = t.schadenAngebotAnnehmen(a1);
  gleich('E-28 Angebot angenommen: Auftrag angelegt, das andere abgelehnt', [akte().angebote.map((x) => x.status), akte().auftraege.map((x) => [x.firma_name, x.betrag_ct]), stand()],
    [['angenommen', 'abgelehnt'], [['Rohr GmbH', 50000]], ['fertig', 'fertig', 'fertig', 'offen', 'offen', 'offen']]);
  gleich('E-28 zweites Angebot nicht auch annehmen', fehlerVon(() => t.schadenAngebotAnnehmen(a2)), 'Es ist schon ein Angebot angenommen. Lösche zuerst den Auftrag daraus.');
  t.schadenPostenLoeschen(au);
  gleich('E-28 Auftrag gelöscht: Angebote wieder offen', akte().angebote.map((x) => x.status), ['offen', 'offen']);
  const auftrag = t.schadenAngebotAnnehmen(a1);

  // The craftsman's appointment stands in the calendar, once.
  t.schadenPosten(v, { id: auftrag, person_id: firma, firma: 'Rohr GmbH', betrag_ct: 50000, datum: heute, termin_datum: '2027-01-11', termin_uhrzeit: '09:00' });
  t.schadenPosten(v, { id: auftrag, person_id: firma, firma: 'Rohr GmbH', betrag_ct: 50000, datum: heute, termin_datum: '2027-01-12', termin_uhrzeit: '10:00' });
  gleich('E-28 Handwerkertermin steht einmal im Kalender', t.liste('termine').map((x) => [x.titel, x.datum, x.uhrzeit, x.vorgang_id]), [['Rohr GmbH: Rohr undicht', '2027-01-12', '10:00', v]]);
  t.schadenErledigt(auftrag, heute);
  gleich('E-28 Arbeit erledigt: es fehlt die Rechnung', akte().naechster, 'rechnung');

  // The invoice: found by its contractor, compared with the order, asked before booking.
  const re = beleg({ rechnungsnr: 'R-1', betrag_ct: 62000, iban: 'DE02120300000000202051' });
  gleich('E-28 Rechnung der Firma wird für die Aufgabe vorgeschlagen', [akte().belege[0].id, akte().belege[0].passt, t.schadenFuerDokument(re)[0].id, t.schadenFuerDokument(re)[0].passt], [re, true, v, true]);
  gleich('E-28 ohne Zuordnung kein Vergleich', t.rechnungAbweichung(re), null);
  t.schadenBeleg(v, re);
  gleich('E-28 Rechnung über dem Auftrag', (({ auftrag_ct, rechnung_ct, differenz_ct }) => [auftrag_ct, rechnung_ct, differenz_ct])(t.rechnungAbweichung(re)), [50000, 62000, 12000]);
  kontextSetzen(r, { rueckfrage: '1' });
  gleich('E-28 Rückfrage vor dem Buchen', /liegt über dem Auftrag.*500,00 €.*620,00 €.*120,00 €/.test(fehlerVon(() => t.belegBuchen(re, { kosten_konto_id: inst, geld_konto_id: bank, datum: heute }))), true);
  kontextSetzen(r, { rueckfrage: null });
  gleich('E-28 vor der Antwort ist nichts gebucht', t.dokument(re).buchung_id, null);
  t.sepaVermerken(ob, 'ueberweisung', heute, [{ schluessel: `dokument:${re}`, betrag_ct: 62000 }]);
  gleich('E-28 Überweisungsdatei steht an der Rechnung, bezahlt ist sie damit nicht', [akte().rechnungen[0].ueberweisung_am, stand()[5]], [heute, 'offen']);
  t.belegBuchen(re, { kosten_konto_id: inst, geld_konto_id: bank, datum: heute });
  gleich('E-28 von Hand gebucht: der Schritt sagt es', [stand()[5], akte().rechnungen[0].zahlweg], ['hand', 'hand']);
  const z = t.bankVorschlaege(ob, [{ ref: 'camt:e28', datum: heute, name: 'Rohr GmbH', zweck: 'R-1', iban: 'DE02120300000000202051', betrag_ct: -62000 }]);
  t.bankBuchen(ob, bank, z, false);
  gleich('E-28 auf dem Kontoauszug: bezahlt, nichts mehr offen', [stand()[5], akte().rechnungen[0].auszug_am, akte().naechster], ['fertig', heute, null]);
  gleich('E-28 Verlauf nennt die Aufträge', t.liste('vorgangseintraege', { vorgang_id: v }).filter((x) => x.art === 'auftrag').length, 2);

  // F-118: a paper still in the inbox shows with its task – and nowhere else in the galleries.
  const ph = t.dokumentNeu({ titel: 'Foto', datei: 'e28-post.pdf', name: 'e28-post.pdf', groesse: 1, sha256: 'e28-post', objekt_id: ob }).id;
  t.dokumentSpeichern({ id: ph, vorgang_id: v });
  gleich('F-118 Dokument aus dem Postfach steht an der Aufgabe, nicht beim Haus', [t.dokument(ph).status, t.galerie({ vorgang_id: v }).some((x) => x.id === ph), t.galerie({ objekt_id: ob }).some((x) => x.id === ph)], ['postfach', true, false]);

  // A small repair without quote and order; with a credit note; „nach Aufwand“.
  const klein = aufgabe('Türgriff');
  t.schadenBeleg(klein, beleg({ rechnungsnr: 'R-2', betrag_ct: 9000 }));
  gleich('E-28 Kleinreparatur: Rechnung ohne Auftrag genügt', stand(klein), ['fertig', 'entfaellt', 'entfaellt', 'entfaellt', 'fertig', 'offen']);
  const auf = aufgabe('Dachrinne');
  t.schadenPosten(auf, { art: 'auftrag', firma: 'Dach KG', datum: heute });
  const rd = beleg({ rechnungsnr: 'D-1', absender: 'Dach KG', betrag_ct: 30000 });
  t.schadenBeleg(auf, rd);
  gleich('E-28 Auftrag nach Aufwand: kein Vergleich', t.rechnungAbweichung(rd), null);
  const gut = aufgabe('Fenster');
  t.schadenPosten(gut, { art: 'auftrag', firma: 'Glas AG', betrag_ct: 40000, datum: heute });
  const rg = beleg({ rechnungsnr: 'G-1', absender: 'Glas AG', betrag_ct: 45000 });
  t.schadenBeleg(gut, rg);
  t.schadenBeleg(gut, beleg({ rechnungsnr: 'G-1-G', absender: 'Glas AG', betrag_ct: 5000, typ: 'Gutschrift' }));
  gleich('E-28 Gutschrift gleicht die Mehrkosten aus', t.rechnungAbweichung(rg), null);
  gleich('E-28 ein Beleg gehört zu einer Aufgabe', fehlerVon(() => t.schadenBeleg(klein, rg)), 'Dieses Dokument gehört schon zu einer anderen Aufgabe.');

  // Withholding tax on building work (§ 48 EStG): 620 € so far; an order of 14,380 € makes 15,000 €, one cent more is above.
  const gross = aufgabe('Bad');
  const g1 = t.schadenPosten(gross, { art: 'auftrag', person_id: firma, firma: 'Rohr GmbH', betrag_ct: 1438000 - 9000, datum: heute });
  gleich('E-28 Bauabzug: genau 15.000 € – kein Hinweis', texte('bauabzug', gross), 0);
  t.schadenPosten(gross, { id: g1, person_id: firma, firma: 'Rohr GmbH', betrag_ct: 1438000 - 8999, datum: heute });
  gleich('E-28 Bauabzug: darüber – Hinweis', texte('bauabzug', gross), 1);
  t.save('personen', { id: firma, freistellung_bis: `${jahr}-12-31` });
  gleich('E-28 Bauabzug: gültige Freistellung – kein Hinweis', texte('bauabzug', gross), 0);
  t.save('personen', { id: firma, freistellung_bis: `${Number(jahr) - 1}-12-31` });
  gleich('E-28 Bauabzug: abgelaufene Freistellung – Hinweis', texte('bauabzug', gross), 1);
  r.prepare(`UPDATE einheiten SET art = 'Garage' WHERE id = ?`).run(eh[2]);
  gleich('E-28 Bauabzug: höchstens zwei Wohnungen – kein Hinweis', texte('bauabzug', gross), 0);

  // The insurance side.
  const police = t.save('versicherungen', { objekt_id: ob, art: 'Wohngebäude', gesellschaft: 'Muster Versicherung', police: 'WG-1', selbstbehalt_ct: 25000 });
  t.schadenVersicherung(v, { versicherung_id: police, schadentag: '2026-11-02' });
  gleich('E-28 Versicherungsfall: Hinweis auf die Meldung', texte('versicherung'), 1);
  t.schadenVersicherung(v, { gemeldet_am: '2026-11-03', schadennummer: 'S-77', eingereicht: [re, 99999] });
  t.schadenVersicherung(v, { erstattet_ct: 37000, erstattet_am: '2026-12-01' });
  gleich('E-28 Versicherungsfall: gemeldet, eingereicht, erstattet', [texte('versicherung'), (({ schadentag, schadennummer, eingereicht, erstattet_ct, police: p, selbstbehalt_ct }) => [schadentag, schadennummer, eingereicht, erstattet_ct, p, selbstbehalt_ct])(akte().fall)],
    [0, ['2026-11-02', 'S-77', [re], 37000, 'WG-1', 25000]]);
  t.schadenVersicherung(v, null);
  gleich('E-28 Haken weg: kein Versicherungsfall', akte().fall ?? null, null);

  // Owners' association: the limit from a resolution, and the worlds stay apart.
  const weg = mietshaus(t, { bezeichnung: 'Reparatur-WEG', art: 'weg' });
  const vw = t.save('vorgaenge', { titel: 'Haustür', kategorie: 'Schaden / Reparatur', objekt_id: weg.ob, status: 'offen', prioritaet: 2 });
  t.schadenPosten(vw, { art: 'auftrag', firma: 'Tür GmbH', betrag_ct: 200000, datum: heute });
  gleich('E-28 WEG ohne hinterlegte Wertgrenze: kein Hinweis', texte('wertgrenze', vw), 0);
  t.save('objekte', { id: weg.ob, wertgrenze_ct: 200000 });
  gleich('E-28 WEG: Auftrag genau an der Wertgrenze', texte('wertgrenze', vw), 0);
  t.save('objekte', { id: weg.ob, wertgrenze_ct: 199999 });
  gleich('E-28 WEG: Auftrag über der Wertgrenze', texte('wertgrenze', vw), 1);
  gleich('E-28 WEG: Bauabzug zählt nur diese Gemeinschaft', texte('bauabzug', vw), 0);
  kontextSetzen(r, { welt: 'weg' });
  const wPosten = akte(vw).auftraege[0].id;
  const zu = (f) => /gehört zur Welt/.test(fehlerVon(f));
  gleich('E-28 aus der Welt WEG kein Zugriff auf die private Reparatur', [() => akte(), () => t.schadenPosten(v, { art: 'auftrag', firma: 'X' }), () => t.schadenErledigt(auftrag), () => t.schadenPostenLoeschen(auftrag), () => t.schadenAngebotAnnehmen(a2),
    () => t.schadenBeleg(vw, re), () => t.schadenVersicherung(v, {}), () => t.rechnungAbweichung(re), () => t.schadenFuerDokument(re)].map(zu), Array(9).fill(true));
  kontextSetzen(r, { welt: null });
  gleich('E-28 ohne Welt: Beleg des Miethauses nicht an die WEG-Aufgabe', /beiden Welten/.test(fehlerVon(() => t.schadenPosten(vw, { id: wPosten, firma: 'Tür GmbH', dokument_id: re }))), true);
  gleich('E-28 Fremdschlüssel in Ordnung', r.prepare('PRAGMA foreign_key_check').all().length, 0);
}

// ---------- E-29: operating costs from draft to objection (F-120 to F-123) ----------
{
  const r = open(':memory:');
  const t = api(r);
  const { ob, bank, kat } = mietshaus(t, { bezeichnung: 'BK-Haus' });
  const heute = r.prepare("SELECT date('now', 'localtime') AS d").get().d;
  const J = Number(heute.slice(0, 4)) - 1; // last year: its deadline (31.12. of this year) is never over
  const eh = [1, 2].map((nr) => t.save('einheiten', { objekt_id: ob, nr, bezeichnung: `W${nr}`, art: 'Wohnung', wohnflaeche: 50 }));
  const pe = ['Eins', 'Zwei'].map((n) => t.save('personen', { anrede: 'Frau', vorname: 'Test', nachname: n }));
  const mv = eh.map((e, i) => t.save('mietverhaeltnisse', { einheit_id: e, person_id: pe[i], beginn: '2020-01-01', kaltmiete_ct: 50000, bk_vz_ct: 10000 }));
  const konto = mv.map((v) => t.kontoVon('miete', v).id);
  const kosten = (datum, ct, einheit_id = null, k = 'bk01') => t.buchen({ objekt_id: ob, datum, text: 'Kosten', einheit_id, positionen: [{ soll_id: kat(k), haben_id: bank, betrag_ct: ct }] });
  const rechne = (j, o = {}) => t.nkAbrechnung(ob, `${j}-01-01`, `${j}-12-31`, { heizung: 'ohne', ...o });
  const punkte = (j, o = {}) => t.nkPruefung(ob, `${j}-01-01`, `${j}-12-31`, { heizung: 'ohne', ...o }).punkte;
  const erg = (a) => mv.map((v) => a.ergebnisse.filter((e) => e.segment.vertrag?.id === v).reduce((s, e) => s + e.ergebnis_ct, 0));
  const speichern = (j, daten, x = {}) => t.nkSpeichern(ob, { von: `${j}-01-01`, bis: `${j}-12-31`, daten, ...x });
  const erinnert = (re) => JSON.stringify(t.hinweise()).match(re)?.length ?? 0;
  const forderung = (i) => t.offenePostenKonto(konto[i], heute).offen.filter((x) => !x.monat).reduce((s, x) => s + x.offen_ct, 0);

  // F-120: 10 of 12 months charged. Costs 4,000 €, each flat 2,000 € − 10 × 100 € = 1,000 €.
  t.sollstellung(ob, `${J}-01`, `${J}-10`, false, ['miete']);
  kosten(`${J}-05-01`, 400000);
  gleich('F-120 zehn von zwölf Monaten: Ergebnis', erg(rechne(J)), [100000, 100000]);
  gleich('F-120 fehlende Sollmonate werden je Mieter genannt', punkte(J).filter((p) => p.text.includes(`fehlt die Sollstellung für 11/${J}, 12/${J}`)).length, 2);
  t.sollstellung(ob, `${J}-11`, `${J}-12`, false, ['miete']);
  gleich('F-120 alle Monate gestellt: kein Hinweis', punkte(J).filter((p) => /fehlt die Sollstellung/.test(p.text)).length, 0);

  // Costs of one flat: shared unless chosen. 4,000 € + 1,000 € for W1; each 1,200 € paid in advance.
  kosten(`${J}-06-01`, 100000, eh[0]);
  gleich('E-29 Kosten einer Wohnung: ohne Wahl auf alle', erg(rechne(J)), [130000, 130000]);
  const einzeln = punkte(J).find((p) => p.direkt);
  gleich('E-29 Kosten einer Wohnung: Hinweis mit Betrag', [einzeln?.stufe, einzeln?.direkt, /W1: 1\.000,00/.test(einzeln?.text ?? '')], ['warnung', { konto_id: kat('bk01'), an: false }, true]);
  const direkt = rechne(J, { direkt: [kat('bk01')] });
  gleich('E-29 Kosten einer Wohnung: nur diese trägt sie', erg(direkt), [180000, 80000]);
  gleich('E-29 Summe der Posten bleibt gleich', [direkt.summe_ct, direkt.posten.map((p) => p.gesamt_ct)], [500000, [100000, 400000]]);

  // F-122 and the draft: the same row again, reminders until every letter has arrived.
  const id = speichern(J, rechne(J));
  gleich('F-122 zweimal speichern: ein Entwurf', [speichern(J, direkt, { id }), t.abrechnungen(ob, 'nk').length], [id, 1]);
  gleich('E-29 Entwurf erinnert weiter', erinnert(/noch nicht freigegeben bei/g), 1);
  gleich('E-29 Zugang erst nach der Freigabe', /zuerst freigeben/.test(fehlerVon(() => t.nkZugang(id, mv, { am: heute }))), true);
  gleich('E-29 Freigabe bucht die Ergebnisse', [t.nkFreigeben(id, heute), forderung(0), forderung(1)], [{ gebucht: 2, storniert: 0 }, 180000, 80000]);
  gleich('E-29 zweite Freigabe abgelehnt', /schon freigegeben/.test(fehlerVon(() => t.nkFreigeben(id))), true);
  gleich('E-29 Freigegebenes bleibt, wie es ist', /„Korrigieren“/.test(fehlerVon(() => speichern(J, direkt, { id }))), true);
  gleich('E-29 Erinnerung nennt beide Mieter', erinnert(/Zugang noch nicht eingetragen bei [^"]*Eins[^"]*Zwei/g), 1);
  gleich('E-29 Zugang in der Zukunft abgelehnt', /Zukunft/.test(fehlerVon(() => t.nkZugang(id, [mv[0]], { am: `${J + 3}-01-01` }))), true);
  gleich('E-29 Zugang vor Ende des Zeitraums abgelehnt', /vor dem Ende/.test(fehlerVon(() => t.nkZugang(id, [mv[0]], { am: `${J}-12-31` }))), true);
  gleich('F-123 ohne eingetragenen Zugang keine Zinsen', t.verzugszinsen(konto[0], `${J + 2}-12-31`).posten.find((p) => p.text.startsWith('BK-Abrechnung')).ct, 0);
  t.nkZugang(id, [mv[0]], { am: `${J + 1}-01-15`, weg: 'Einwurf mit Zeuge', notiz: 'Zeugin T.' });
  gleich('E-29 einer fehlt: Erinnerung nennt nur ihn', [erinnert(/Zugang noch nicht eingetragen bei [^"]*Zwei/g), erinnert(/Zugang noch nicht eingetragen bei [^"]*Eins/g)], [1, 0]);
  t.nkZugang(id, [mv[1]], { am: `${J + 1}-01-15` });
  gleich('E-29 alle zugegangen: keine Erinnerung', erinnert(/Betriebskostenabrechnung/g), 0);
  const zeile = t.nkVersand(id).briefe[0];
  gleich('E-29 Versand je Mieter', [zeile.ergebnis_ct, zeile.zugang_weg, zeile.zugang_notiz, zeile.einwand_bis], [180000, 'Einwurf mit Zeuge', 'Zeugin T.', `${J + 2}-01-31`]);

  // Correction in one step: the payment made on the old back payment counts for the new one.
  const zahlung = t.buchen({ objekt_id: ob, datum: heute, text: 'Nachzahlung', art: 'bank', positionen: [{ soll_id: bank, haben_id: konto[0], betrag_ct: 50000 }] });
  t.zahlungZuordnen(zahlung, [{ posten_id: t.offenePostenKonto(konto[0], heute).offen.find((x) => !x.monat).id, betrag_ct: 50000 }]);
  gleich('E-29 vor der Korrektur: 1.800 € − 500 €', forderung(0), 130000);
  const k1 = speichern(J, rechne(J, { ersetzt_id: id }), { ersetzt_id: id });
  gleich('E-29 Korrektur als Entwurf ändert nichts', [forderung(0), t.abrechnungen(ob, 'nk').find((x) => x.id === id).ersetzt_durch], [130000, null]);
  gleich('E-29 Korrektur: Storno und neue Buchung', [t.nkFreigeben(k1, heute), forderung(0), forderung(1)], [{ gebucht: 2, storniert: 2 }, 80000, 130000]);
  gleich('E-29 alt und neu je Mieter', t.nkVersand(k1).briefe.map((b) => [b.vorher_ct, b.ergebnis_ct]), [[180000, 130000], [80000, 130000]]);
  gleich('E-29 ersetzte Abrechnung nicht noch einmal korrigieren', /schon durch eine Korrektur/.test(fehlerVon(() => speichern(J, direkt, { ersetzt_id: id }))), true);
  gleich('E-29 Mieterakte zeigt nur die geltende', t.vertragAkte('miete', mv[0]).abrechnungen.map((x) => x.id), [k1]);
  t.nkZugang(k1, mv, { am: heute });
  gleich('F-121 gebucht und nicht storniert', t.abrechnungen(ob, 'nk').map((x) => [x.id, x.storniert]).sort(), [[id, 1], [k1, 0]].sort());
  for (const b of r.prepare(`SELECT id FROM buchungen b WHERE art = 'abrechnung' AND storno_von IS NULL AND NOT EXISTS (SELECT 1 FROM buchungen s WHERE s.storno_von = b.id)`).all()) t.buchungStornieren(b.id, heute);
  gleich('F-121 von Hand storniert: Liste sagt es', t.abrechnungen(ob, 'nk').find((x) => x.id === k1).storniert, 1);
  gleich('F-121 danach wieder freigeben', [t.nkFreigeben(k1, heute).gebucht, forderung(1)], [2, 130000]);

  // After the deadline (three years back): the first statement arrived in time with 300 € for W1 and W2 each.
  const A = J - 2;
  t.sollstellung(ob, `${A}-01`, `${A}-12`, false, ['miete']);
  const bk = kosten(`${A}-05-01`, 300000);
  const spaet = rechne(A);
  gleich('E-29 nach Fristablauf ohne Vorgänger: nichts', [erg(spaet), spaet.ergebnisse.map((e) => e.ausgeschlossen_ct)], [[0, 0], [30000, 30000]]);
  const erste = speichern(A, { ...spaet, ergebnisse: spaet.ergebnisse.map((e) => ({ ...e, ergebnis_ct: 30000, ausgeschlossen_ct: 0 })) });
  t.nkFreigeben(erste, `${A + 1}-06-01`);
  t.nkZugang(erste, [mv[0]], { am: `${A + 1}-06-05` });
  kosten(`${A}-07-01`, 10000);
  const hoch = rechne(A, { ersetzt_id: erste });
  gleich('E-29 Korrektur 350 €: verlangt werden 300 €, ohne Zugang nichts', [erg(hoch), hoch.ergebnisse.map((e) => e.ausgeschlossen_ct)], [[30000, 0], [5000, 35000]]);
  gleich('E-29 Prüfung nennt den fehlenden Zugang', punkte(A, { ersetzt_id: erste }).filter((p) => /Kein rechtzeitiger Zugang[^:]*: Zwei, Test\./.test(p.text)).length, 1);
  t.buchungStornieren(bk, `${A}-12-30`); kosten(`${A}-08-01`, 280000);
  gleich('E-29 Korrektur 250 €: verlangt werden 250 €', erg(rechne(A, { ersetzt_id: erste }))[0], 25000);
  t.nkZugang(erste, [mv[1]], { am: `${A + 2}-01-02` });
  gleich('E-29 Zugang nach Fristablauf zählt nicht', erg(rechne(A, { ersetzt_id: erste }))[1], 0);
  // F-123: 30 days from the arrival on 05.06.: interest from 06.07., not from 02.07. (booked 01.06.).
  gleich('F-123 Verzug ab dem 31. Tag nach Zugang', t.verzugszinsen(konto[0], `${A + 1}-12-31`).posten.find((p) => p.text.startsWith('BK-Abrechnung')).ab, `${A + 1}-07-06`);

  // Last year's settings, without amounts.
  const vg = t.nkVorgabe(ob);
  gleich('E-29 Vorgabe: Zeitraum und Einstellungen, keine Beträge', [vg.von, vg.heizung, Object.keys(vg).filter((k) => /ct|kg|extern|menge/.test(k))], [`${J}-01-01`, 'ohne', []]);

  // Objection: until the end of the twelfth month after the arrival.
  t.nkZugang(k1, [mv[0]], { am: `${J + 1}-01-15` });
  const ew = t.nkEinwandAnlegen(k1, mv[0], { am: heute, text: 'Grundsteuer zu hoch' });
  const e1 = t.nkEinwand(ew);
  gleich('E-29 Einwand in der Frist', [e1.vertrag_id, e1.rechtzeitig, e1.einwand_bis, e1.brief.an, e1.brief.werte.Jahr, 'Abrechnung bleibt bestehen' in e1.brief.werte], [mv[0], true, `${J + 2}-01-31`, `m${mv[0]}`, String(J), false]);
  const alteAufgabe = t.save('vorgaenge', { titel: 'Frage zur Betriebskostenabrechnung', kategorie: 'Mieteranfrage', objekt_id: ob, einheit_id: eh[0], person_id: pe[0], status: 'offen', prioritaet: 2 });
  gleich('E-29 Aufgabe ohne Zuordnung: Auswahl statt Vermutung', [t.nkEinwand(alteAufgabe).abrechnung, t.nkEinwand(alteAufgabe).auswahl.length], [null, 3]);
  t.nkEinwandZuordnen(alteAufgabe, erste, `${A + 2}-06-30`);
  gleich('E-29 Einwand am letzten Tag der Frist', t.nkEinwand(alteAufgabe).rechtzeitig, true);
  t.nkEinwandZuordnen(alteAufgabe, erste, `${A + 2}-07-01`);
  gleich('E-29 Einwand einen Tag zu spät', t.nkEinwand(alteAufgabe).rechtzeitig, false);
  t.nkEinwandZuordnen(alteAufgabe, id);
  gleich('E-29 Ergebnis der Korrektur steht für die Antwort bereit', t.nkEinwand(alteAufgabe).brief.werte['Abrechnung bleibt bestehen'],
    'Wir haben die Abrechnung korrigiert. Bisher: Nachzahlung 1.800,00 €. Neu: Nachzahlung 1.300,00 €.');
  gleich('E-29 andere Aufgabe: kein Streifen', t.nkEinwand(t.save('vorgaenge', { titel: 'Tür klemmt', kategorie: 'Schaden / Reparatur', objekt_id: ob, status: 'offen', prioritaet: 2 })), null);

  // Receipts by kind of cost; what has none is named, cancelled bookings are left out.
  const mitBeleg = kosten(`${J}-07-01`, 12345, null, 'bk02');
  r.prepare(`INSERT INTO dokumente (titel, datei, name, status, typ, objekt_id, buchung_id, datum, betrag_ct, absender) VALUES ('Wasser', 'w.pdf', 'w.pdf', 'abgelegt', 'Rechnung', ?, ?, ?, 12345, 'Wasser/Werk')`).run(ob, mitBeleg, `${J}-07-01`);
  t.buchungStornieren(kosten(`${J}-08-01`, 777), `${J}-08-02`);
  const mappe = t.belegmappeDaten(k1);
  gleich('E-29 Belegmappe: Beleg im Ordner der Kostenart', mappe.belege.map((b) => [b.datei, b.name.split('/').length, b.name.endsWith(`/${J}-07-01 Wasser Werk 123,45 EUR.pdf`)]), [['w.pdf', 2, true]]);
  gleich('E-29 Belegmappe: ohne Beleg genannt, Storniertes nicht', mappe.fehlend.map((f) => f.betrag_ct), [400000, 100000]);
  gleich('E-29 Belegmappe: Liste', /1 Belege[\s\S]*Ohne Beleg gebucht:[\s\S]*4\.000,00 €/.test(require('../electron/nkversand.cjs').liesmich(mappe)), true);

  // The worlds stay apart, and nothing hangs in the air.
  kontextSetzen(r, { welt: 'weg' });
  const zu = (f) => /gehört zur Welt/.test(fehlerVon(f));
  gleich('E-29 aus der Welt WEG kein Zugriff', [() => t.nkVorgabe(ob), () => speichern(J, direkt), () => t.nkFreigeben(k1), () => t.nkVersand(k1), () => t.nkBriefAblegen(k1, mv[0], 1), () => t.nkZugang(k1, mv, {}),
    () => t.nkEinwandAnlegen(k1, mv[0]), () => t.nkEinwandZuordnen(ew, k1), () => t.nkEinwand(ew), () => t.belegmappeDaten(k1)].map(zu), Array(10).fill(true));
  kontextSetzen(r, { welt: null });
  const fremd = mietshaus(t, { bezeichnung: 'Anderes Haus' });
  r.prepare(`INSERT INTO dokumente (id, titel, datei, name, status, objekt_id) VALUES (9001, 'x', 'x.pdf', 'x.pdf', 'abgelegt', ?)`).run(fremd.ob);
  gleich('E-29 Brief eines anderen Hauses abgelehnt', /anderen Haus/.test(fehlerVon(() => t.nkBriefAblegen(k1, mv[0], 9001))), true);
  gleich('E-29 Fremdschlüssel in Ordnung', r.prepare('PRAGMA foreign_key_check').all().length, 0);
}

// ---------- E-30: the year of an owners' association, from draft to resolution, booking and dispatch (F-126 to F-133) ----------
{
  // Two units, shares 600/400. House money 2025: W1 60 + 30 € reserve, W2 40 + 20 €. Insurance 1,300 € → W1 780 − 720 =
  // 60 €, W2 520 − 480 = 40 €. Anna sells W1 on 30 June 2027, Cem buys from 1 July 2027.
  const r = open(':memory:'), t = api(r);
  const ob = t.neuesObjekt({ bezeichnung: 'WEG Jahrweg 1', art: 'weg' });
  const kt = t.konten(ob), vers = kt.find((k) => k.kategorie === 'bk13' && k.klasse === 'kosten').id, bank = kt.find((k) => k.klasse === 'geld' && k.kategorie !== 'ruecklage').id;
  const [w1, w2] = [[1, 600], [2, 400]].map(([nr, mea]) => t.save('einheiten', { objekt_id: ob, nr, bezeichnung: `W${nr}`, art: 'Wohnung', wohnflaeche: 50, mea }));
  const [anna, bert, cem] = ['Anna', 'Bert', 'Cem'].map((vorname) => t.save('personen', { vorname, nachname: 'Test' }));
  const eig = (einheit_id, person_id, beginn, ende, hausgeld_ct, ruecklage_ct) => t.save('eigentum', { einheit_id, person_id, beginn, ende, hausgeld_ct, ruecklage_ct, faelligkeitstag: 1 });
  const gA = eig(w1, anna, '2024-01-01', '2027-06-30', 9000, 3000), gB = eig(w2, bert, '2024-01-01', null, 6000, 2000), gC = eig(w1, cem, '2027-07-01', null, 9000, 3000);
  const kA = t.kontoVon('weg', gA).id, kB = t.kontoVon('weg', gB).id;
  const V = '2025-01-01', B = '2025-12-31';
  const kosten = (ct, datum) => t.buchen({ objekt_id: ob, datum, text: 'Versicherung', positionen: [{ soll_id: vers, haben_id: bank, betrag_ct: ct }] });
  const spitze = (k) => r.prepare(`SELECT coalesce(sum(CASE WHEN b.soll_id = ?1 THEN b.betrag_ct ELSE -b.betrag_ct END), 0) AS s FROM buchungen b WHERE b.art = 'abrechnung' AND ?1 IN (b.soll_id, b.haben_id)
    AND b.storno_von IS NULL AND NOT EXISTS (SELECT 1 FROM buchungen x WHERE x.storno_von = b.id)`).get(k).s;
  const speichern = (x = {}) => t.wegSpeichern(ob, { typ: 'weg', von: V, bis: B, daten: t.wegAbrechnung(ob, V, B), ...x });

  // Check before the statement: ten months charged only, one invoice not booked, one bank line open.
  t.sollstellung(ob, '2025-01', '2025-10', false, ['weg']);
  kosten(130000, '2025-03-02');
  r.prepare(`INSERT INTO bank_umsaetze (objekt_id, ref, datum, daten) VALUES (?, 'x1', '2025-05-05', '{}')`).run(ob);
  const pr = t.wegPruefung(ob, V, B), texte = pr.punkte.filter((p) => p.stufe === 'fehler').map((p) => p.text);
  gleich('F-128 Prüfung: fehlende Sollstellung je Eigentümer (2 × 90 € und 2 × 60 €)', [texte.some((x) => /Anna.*11\/2025, 12\/2025\. Es fehlen 180,00 €/.test(x)), texte.some((x) => /Bert.*Es fehlen 120,00 €/.test(x))], [true, true]);
  gleich('E-30 Prüfung: offene Bankbewegung ist ein Fehler, Kontostand steht als Hinweis da', [texte.some((x) => /Kontoauszug/.test(x)), pr.punkte.some((p) => p.stufe === 'info' && /Kontostände/.test(p.text))], [true, true]);
  gleich('E-30 Prüfung: 1000 Miteigentumsanteile sind unauffällig', pr.punkte.some((p) => /Miteigentumsanteil/.test(p.text)), false);
  t.sollstellung(ob, '2025-11', '2025-12', false, ['weg']);
  r.exec('DELETE FROM bank_umsaetze');
  gleich('E-30 Prüfung: danach ohne Fehler', t.wegPruefung(ob, V, B).fehler, 0);

  // Draft, agenda, resolution, booking.
  const a1 = speichern();
  gleich('F-129 Zweimal speichern ändert den Entwurf, statt einen zweiten anzulegen', [speichern({ id: a1 }) === a1, t.abrechnungen(ob, 'weg').length], [true, 1]);
  gleich('E-30 Ohne Beschluss wird nicht gebucht', [/zugestimmt/.test(fehlerVon(() => t.wegFreigeben(a1))), spitze(kA)], [true, 0]);
  const v1 = t.save('versammlungen', { objekt_id: ob, datum: '2026-05-20', art: 'ordentlich' });
  const std = t.versammlungStandard(v1);
  const tops = () => t.versammlung(v1).tops;
  gleich('E-30 Übliche Punkte: Abrechnung, Plan, Entlastung, Verschiedenes', tops().map((x) => [x.nr, x.titel]), [[1, 'Jahresabrechnung 2025'], [2, 'Wirtschaftsplan 2026'], [3, 'Entlastung der Verwaltung'], [4, 'Verschiedenes']]);
  gleich('E-30 … die Abrechnung hängt am Punkt, der Plan fehlt noch', [tops()[0].abrechnung_id === a1, std.fehlt], [true, ['Wirtschaftsplan 2026']]);
  gleich('E-30 … ein zweites Mal kommt nichts dazu', [t.versammlungStandard(v1).neu, tops().length], [0, 4]);
  const text1 = tops()[0].beschlussvorschlag;
  gleich('E-30 Beschlussvorschlag nennt die Beträge je Einheit', [/W1: Nachschuss 60,00 €/.test(text1), /W2: Nachschuss 40,00 €/.test(text1), /§ 28 Abs\. 2 WEG/.test(text1)], [true, true, true]);
  gleich('E-30 Nochmal auf die Tagesordnung: derselbe Punkt', t.wegAufTagesordnung(a1, v1), tops()[0].id);
  const top1 = tops()[0].id;

  // Invited with it, the draft stays as the owners have it.
  gleich('E-30 Versandliste: beide Eigentümer', t.wegVersand('einladung', v1).empfaenger.map((e) => [e.person_id, e.einheiten.join()]), [[anna, 'W1'], [bert, 'W2']]);
  t.wegVersandEintragen('einladung', v1, [anna], { am: '2026-04-20', weg: 'email' });
  gleich('E-30 Einladung gilt erst als verschickt, wenn alle sie haben', t.versammlung(v1).einladung_am, null);
  t.wegVersandEintragen('einladung', v1, [bert], { am: '2026-04-22', weg: 'post' });
  gleich('E-30 … dann zählt der letzte Tag und der langsamste Weg', [t.versammlung(v1).einladung_am, t.versammlung(v1).einladung_weg], ['2026-04-22', 'post']);
  gleich('E-30 Nach der Einladung bleibt die Fassung', /verschickt/.test(fehlerVon(() => speichern({ id: a1 }))), true);
  gleich('E-30 … und die üblichen Punkte kommen nicht mehr dazu', /verschickt/.test(fehlerVon(() => t.versammlungStandard(v1))), true);
  gleich('E-30 Versand: nicht in der Zukunft, nur an Empfänger', [/Zukunft/.test(fehlerVon(() => t.wegVersandEintragen('einladung', v1, [anna], { am: '2999-01-01' }))), /bekommt/.test(fehlerVon(() => t.wegVersandEintragen('einladung', v1, [cem], { am: '2026-04-20' })))], [true, true]);

  // Votes: only who is there; nobody who is barred.
  t.anwesenheitSpeichern(v1, [{ person_id: anna, status: 'anwesend' }]);
  gleich('F-131 Abwesende stimmen nicht mit', /weder anwesend noch vertreten/.test(fehlerVon(() => t.topStimmenSpeichern(top1, 'kopf', [{ person_id: bert, wahl: 'ja' }]))), true);
  t.anwesenheitSpeichern(v1, [{ person_id: anna, status: 'anwesend' }, { person_id: bert, status: 'vertreten', vertreter: 'Anna' }]);
  const entl = tops()[2].id;
  t.topStimmverbot(entl, bert, true, 'ist selbst Verwalter');
  gleich('E-30 Stimmverbot: Bert stimmt über diesen Punkt nicht ab', [/Stimmverbot/.test(fehlerVon(() => t.topStimmenSpeichern(entl, 'kopf', [{ person_id: bert, wahl: 'ja' }]))), t.versammlung(v1).tops[2].stimmverbote.map((s) => s.grund)], [true, ['ist selbst Verwalter']]);
  t.topStimmenSpeichern(top1, 'kopf', [{ person_id: anna, wahl: 'nein' }, { person_id: bert, wahl: 'nein' }]);
  t.topBeschliessen(top1);
  gleich('E-30 Abgelehnt: nichts verknüpft, nichts zu buchen', [t.wegStand(a1).beschluss, /zugestimmt/.test(fehlerVon(() => t.wegFreigeben(a1)))], [null, true]);
  t.topStimmenSpeichern(top1, 'kopf', [{ person_id: anna, wahl: 'ja' }, { person_id: bert, wahl: 'ja' }]);
  t.topBeschliessen(top1);
  gleich('E-30 Angenommen: der Beschluss hängt an der Abrechnung, gebucht ist noch nichts', [t.wegStand(a1).beschluss.gilt, t.wegStand(a1).gebucht, spitze(kA)], [true, 0, 0]);
  gleich('E-30 Buchung zum Tag des Beschlusses: 60 € und 40 €', [t.wegFreigeben(a1), spitze(kA), spitze(kB)], [{ anzahl: 2, datum: '2026-05-20' }, 6000, 4000]);
  gleich('E-30 Zweites Buchen abgelehnt', /schon gebucht/.test(fehlerVon(() => t.wegFreigeben(a1))), true);
  t.topStimmenSpeichern(top1, 'kopf', [{ person_id: anna, wahl: 'nein' }, { person_id: bert, wahl: 'nein' }]);
  gleich('E-30 Nach der Buchung lässt sich der Beschluss nicht in „abgelehnt“ ändern', /schon gebucht/.test(fehlerVon(() => t.topBeschliessen(top1))), true);
  t.topStimmenSpeichern(top1, 'kopf', [{ person_id: anna, wahl: 'ja' }, { person_id: bert, wahl: 'ja' }]);
  gleich('E-30 Abstimmen in einem Schritt: abgewiesene Stimmen lassen die alten stehen', [/schon gebucht/.test(fehlerVon(() => t.topAbstimmen(top1, 'kopf', [{ person_id: anna, wahl: 'nein' }]))), t.topStimmen(top1).map((x) => x.wahl)], [true, ['ja', 'ja']]);
  gleich('E-30 Abgelegtes Protokoll gilt nach einer Änderung am Ergebnis als veraltet', (() => {
    const d = Number(r.prepare(`INSERT INTO dokumente (objekt_id, titel, datei, status) VALUES (?, 'P', 'p136.pdf', 'abgelegt')`).run(ob).lastInsertRowid);
    const st = () => { const e = t.wegVersand('protokoll', v1).empfaenger.find((y) => y.person_id === anna); return e.veraltet; };
    t.wegVersandAblegen('protokoll', v1, anna, d);
    const vor = st();
    r.prepare('UPDATE tops SET enthaltung = enthaltung + 1 WHERE id = ?').run(top1);
    const nach = st();
    r.prepare('UPDATE tops SET enthaltung = enthaltung - 1 WHERE id = ?').run(top1);
    const wieder = st();
    r.prepare('DELETE FROM wegversand WHERE dokument_id = ?').run(d); r.prepare('DELETE FROM dokumente WHERE id = ?').run(d);
    return [vor, nach, wieder];
  })(), [false, true, false]);
  gleich('E-30 Versandliste nennt die Einheiten je Person für ihr Paket', t.wegVersand('abrechnung', a1).empfaenger.every((e) => e.eigentum.length && e.eigentum.every((g) => g.einheit_id && g.beginn)), true);
  gleich('F-129 Dieselbe Abrechnung ein zweites Mal anlegen und buchen geht nicht', (() => { const x = speichern(); t.wegBeschlussEintragen(x, { datum: '2026-06-01' }); const f = fehlerVon(() => t.wegFreigeben(x)); t.wegBeschlussVerknuepfen(x, null); r.prepare('DELETE FROM abrechnungen WHERE id = ?').run(x); return /schon eine Jahresabrechnung gebucht/.test(f); })(), true);

  // Correction: 100 € more costs → W1 +60 €, W2 +40 €. Only a new resolution carries it, only the difference is booked.
  kosten(10000, '2025-12-30');
  const a2 = speichern({ ersetzt_id: a1 });
  gleich('E-30 Korrektur: neue Fassung, die alte bleibt lesbar', [a2 !== a1, t.wegStand(a1).korrektur_entwurf === a2, t.abrechnungLaden(a1).daten.summe_ct, t.abrechnungLaden(a2).daten.summe_ct], [true, true, 130000, 140000]);
  gleich('E-30 Korrektur braucht einen neuen Beschluss', [/zugestimmt/.test(fehlerVon(() => t.wegFreigeben(a2))), /neuen/.test(fehlerVon(() => t.wegBeschlussVerknuepfen(a2, t.wegStand(a1).beschluss.id)))], [true, true]);
  gleich('E-30 Nur eine Korrektur je Fassung', /schon eine Korrektur/.test(fehlerVon(() => speichern({ ersetzt_id: a1 }))), true);
  t.wegBeschlussEintragen(a2, { datum: '2026-07-10' });
  gleich('E-30 Vorschau der Korrektur: beschlossen 120/80, zu buchen 60/40', t.wegBuchungsvorschau(a2).map((x) => [x.beschlossen_ct, x.betrag_ct]), [[12000, 6000], [8000, 4000]]);
  t.wegFreigeben(a2);
  gleich('E-30 Korrektur bucht nur den Unterschied', [spitze(kA), spitze(kB), t.wegStand(a1).ersetzt_durch === a2], [12000, 8000, true]);

  // Plan 2027, resolved by circular letter: seller and buyer get the new amount, also where only the reserve part changes.
  const plan = (rl) => ({ ...t.wirtschaftsplanBerechnen(ob, 2027, [{ konto_id: vers, betrag_ct: 180000 - rl }], rl, null, { rundung: 100 }), ab: '2027-01-01' });
  const p27 = plan(120000); // 1,800 € a year in all → W1 90 €, W2 60 € as before, of which 60 €/40 € reserve
  const pl = t.wegSpeichern(ob, { typ: 'wipl', von: '2027-01-01', bis: '2027-12-31', daten: p27 });
  gleich('E-30 Plan ist gespeichert, nicht beschlossen (Status je Schritt)', [t.wegStand(pl).gebucht, t.wegStand(pl).beschluss], [0, null]);
  gleich('E-30 Umlauf: einfache Mehrheit nur mit Beschluss dazu', /vorher beschlossen/.test(fehlerVon(() => t.umlaufSpeichern(ob, { abrechnung_id: pl, mehrheit: 'einfach' }))), true);
  const um = t.umlaufSpeichern(ob, { abrechnung_id: pl, gestartet_am: '2026-11-02', frist: '2026-11-20' });
  gleich('E-30 Umlauf übernimmt Titel und Wortlaut des Plans', [t.umlaufLaden(um).titel, /W1: 90,00 € monatlich, davon Erhaltungsrücklage 60,00 €/.test(t.umlaufLaden(um).antrag)], ['Wirtschaftsplan 2027', true]);
  t.umlaufStimme(um, anna, { wahl: 'ja', am: '2026-11-05' });
  gleich('E-30 Umlauf: eine Antwort fehlt', [t.umlaufLaden(um).offen, t.umlaufLaden(um).ja], [1, 1]);
  t.umlaufStimme(um, bert, { wahl: 'ja', am: '2026-11-06' });
  const nr0 = t.liste('beschluesse', { objekt_id: ob }).length;
  gleich('E-30 Umlauf: Zustimmung aller → angenommen und im Register', [t.umlaufAbschliessen(um).ergebnis, t.liste('beschluesse', { objekt_id: ob }).length - nr0, t.wegStand(pl).beschluss.art], ['angenommen', 1, 'umlauf']);
  gleich('E-30 Umlauf: danach fest', [/fest/.test(fehlerVon(() => t.umlaufStimme(um, bert, { wahl: 'nein' }))), /fest/.test(fehlerVon(() => t.umlaufAbbrechen(um)))], [true, true]);
  gleich('F-132 Plan übernehmen: Verkäufer, Käufer und Bert (3 Verträge)', t.wegFreigeben(pl).anzahl, 3);
  const anp = r.prepare(`SELECT vertrag_id, hausgeld_ct, ruecklage_ct FROM anpassungen WHERE vertrag_typ = 'weg' AND gueltig_ab = '2027-01-01' ORDER BY vertrag_id`).all();
  gleich('F-133 … gleiches Hausgeld, neuer Rücklagenanteil kommt an', anp.map((x) => [x.vertrag_id, x.hausgeld_ct, x.ruecklage_ct]), [[gA, 9000, 6000], [gB, 6000, 4000], [gC, 9000, 6000]]);
  gleich('E-30 Plan geht an Verkäufer und Käufer', t.wegVersand('abrechnung', pl).empfaenger.map((e) => e.person_id), [anna, cem, bert]);

  // Consent of all is missing: no resolution, no number used up.
  const um2 = t.umlaufSpeichern(ob, { titel: 'Fahrradständer', antrag: 'Es werden Fahrradständer aufgestellt.', gestartet_am: '2026-11-02' });
  t.umlaufStimme(um2, anna, { wahl: 'ja', am: '2026-11-05' });
  gleich('E-30 Umlauf ohne Zustimmung aller: nicht zustande gekommen, kein Eintrag', [t.umlaufAbschliessen(um2), t.liste('beschluesse', { objekt_id: ob }).length], [{ ergebnis: 'nicht zustande gekommen', beschluss_id: null }, nr0 + 1]);
  // Allowed beforehand by resolution: the simple majority of the votes cast.
  const zu = t.save('beschluesse', { objekt_id: ob, nr: t.naechsteBeschlussNr(ob), datum: '2026-10-01', art: 'versammlung', titel: 'Umlauf mit Mehrheit: Briefkasten', ergebnis: 'angenommen' });
  const um3 = t.umlaufSpeichern(ob, { titel: 'Briefkasten', antrag: 'Neue Briefkästen.', mehrheit: 'einfach', zulassung_id: zu, gestartet_am: '2026-11-02' });
  t.umlaufStimme(um3, anna, { wahl: 'ja', am: '2026-11-05' });
  gleich('E-30 Umlauf mit Mehrheit: eine Ja-Stimme reicht, der Grund steht im Register', [t.umlaufAbschliessen(um3).ergebnis, /zugelassen durch Beschluss Nr\./.test(t.liste('beschluesse', { objekt_id: ob }).at(-1).text)], ['angenommen', true]);

  // The year at a glance and the steps still open.
  const blick = (j) => { const b = t.wegBlick(ob, j); return [b.naechster, b.schritte.map((x) => x.stand)]; };
  gleich('E-30 Jahr 2025 auf einen Blick: nur das Protokoll fehlt', blick(2025), ['protokoll', ['fertig', 'fertig', 'fertig', 'fertig', 'fertig', 'offen']]);
  t.wegVersandEintragen('protokoll', v1, [anna, bert], { am: '2026-05-27', weg: 'post' });
  gleich('E-30 … danach ist das Jahr fertig', blick(2025)[0], null);
  gleich('E-30 Leeres Jahr: es beginnt mit der Abrechnung', blick(2023), ['abrechnung', Array(6).fill('offen')]);

  // F-126: the worlds stay apart in the meetings too.
  kontextSetzen(r, { welt: 'privat' });
  const fremd = (f) => /gehört zur Welt/.test(fehlerVon(f));
  gleich('F-126 Aus der Welt Privat kein Zugriff auf Versammlung, Abrechnung und Umlauf', [() => t.versammlung(v1), () => t.topStimmenSpeichern(top1, 'kopf', []), () => t.topBeschliessen(top1), () => t.topStimmen(top1), () => t.anwesenheit(v1),
    () => t.anwesenheitSpeichern(v1, []), () => t.topStimmverbot(top1, anna, true), () => t.save('tops', { id: top1, titel: 'x' }), () => t.remove('tops', top1), () => t.wegStand(a1), () => t.wegFreigeben(a1), () => t.wegSpeichern(ob, {}), () => t.wegVersand('einladung', v1),
    () => t.wegAufTagesordnung(a1, v1), () => t.wegWortlautErneuern(top1), () => t.umlaufLaden(um), () => t.umlaufListe(ob), () => t.umlaufStimme(um, anna), () => t.wegBlick(ob, 2025), () => t.wegPruefung(ob, V, B)].map(fremd), Array(20).fill(true));
  // F-127: a user kept to one world does not reach the other one by the number of a record.
  kontextSetzen(r, { welt: 'privat', begrenzt: 'privat' });
  const zuGast = (f) => /Zugang gilt nur/.test(fehlerVon(f));
  const buchung = r.prepare('SELECT id FROM buchungen LIMIT 1').get().id, anpId = r.prepare('SELECT id FROM anpassungen LIMIT 1').get().id;
  gleich('F-127 Nur Privat: Lesen, Ändern und Löschen über die Nummer abgelehnt', [() => t.get('einheiten', w1), () => t.get('objekte', ob), () => t.get('konten', kA), () => t.get('eigentum', gA), () => t.save('anpassungen', { id: anpId, hausgeld_ct: 1 }), () => t.remove('anpassungen', anpId),
    () => t.buchungStornieren(buchung), () => t.buchungLoeschen(buchung), () => t.kontoLoeschen(kA), () => t.protokollDatensatz('einheiten', w1), () => t.begehungNeu({ objekt_id: ob }), () => t.objektArchivieren(ob)].map(zuGast), Array(12).fill(true));
  gleich('F-127 … und in Listen nicht zu sehen', ['einheiten', 'konten', 'eigentum', 'versammlungen', 'tops', 'beschluesse', 'anpassungen', 'objekte'].map((x) => t.liste(x).length), Array(8).fill(0));
  gleich('F-127 … das Adressbuch bleibt gemeinsam (E-14)', t.get('personen', anna)?.vorname, 'Anna');
  kontextSetzen(r, { welt: 'weg', begrenzt: 'weg' });
  gleich('F-127 Nur WEG: die eigene Welt bleibt offen', [t.get('einheiten', w1).bezeichnung, t.liste('eigentum').length, t.liste('anpassungen').length], ['W1', 3, 3]);
  kontextSetzen(r, { welt: null, begrenzt: null });

  // A statement without a meeting; an annulled resolution carries nothing.
  const ob2 = t.neuesObjekt({ bezeichnung: 'WEG Zweitweg 2', art: 'weg' }), x1 = t.save('einheiten', { objekt_id: ob2, nr: 1, bezeichnung: 'X1', art: 'Wohnung', wohnflaeche: 50, mea: 1000 });
  t.save('eigentum', { einheit_id: x1, person_id: anna, beginn: '2024-01-01', hausgeld_ct: 1000, ruecklage_ct: 0 });
  t.sollstellung(ob2, '2025-01', '2025-12', false, ['weg']);
  const b1 = t.wegSpeichern(ob2, { typ: 'weg', von: V, bis: B, daten: t.wegAbrechnung(ob2, V, B) });
  gleich('E-30 Beschluss vor Jahresende oder in der Zukunft abgelehnt', [/nach dem Ende/.test(fehlerVon(() => t.wegBeschlussEintragen(b1, { datum: '2025-06-01' }))), /Tag angeben/.test(fehlerVon(() => t.wegBeschlussEintragen(b1, { datum: '2999-01-01' })))], [true, true]);
  gleich('E-30 Beschluss eines anderen Hauses abgelehnt', /anderen Haus/.test(fehlerVon(() => t.wegBeschlussVerknuepfen(b1, zu))), true);
  const bb = t.wegBeschlussEintragen(b1, { datum: '2026-03-01' });
  t.save('beschluesse', { id: bb, status: 'aufgehoben' });
  gleich('E-30 Aufgehobener Beschluss trägt keine Buchung', /zugestimmt/.test(fehlerVon(() => t.wegFreigeben(b1))), true);
  t.save('beschluesse', { id: bb, status: 'angefochten' });
  gleich('E-30 Angefochtener Beschluss gilt bis zum Urteil: 120 € Guthaben gebucht', [t.wegFreigeben(b1).anzahl, spitze(t.kontoVon('weg', r.prepare('SELECT id FROM eigentum WHERE einheit_id = ?').get(x1).id).id)], [1, -12000]);
  gleich('E-30 Fremdschlüssel in Ordnung', r.prepare('PRAGMA foreign_key_check').all().length, 0);
}

// ---------- E-33: repairs the owners do themselves ----------
{
  const r = open(':memory:');
  const t = api(r);
  const zeit = require('../electron/zeit.cjs');
  const heute = zeit.heute(), tag = (n) => zeit.inTagen(n);
  const { ob } = mietshaus(t, { bezeichnung: 'Eigenes Haus' });
  const aufgabe = (titel, x = {}) => t.save('vorgaenge', { titel, kategorie: 'Schaden / Reparatur', objekt_id: ob, status: 'offen', prioritaet: 2, ...x });
  const v = aufgabe('Wasserhahn tropft');
  const akte = (id = v) => t.schadensakte(id);
  const kette = (id = v) => akte(id).schritte.map((s) => [s.schluessel, s.stand]);
  const selbst = (...stand) => ['gemeldet', 'geplant', 'erledigt'].map((k, i) => [k, stand[i]]);
  const termine = (id = v) => t.liste('termine').filter((x) => x.vorgang_id === id).map((x) => [x.titel, x.datum, x.uhrzeit]);
  const imCockpit = (name) => { const l = t.laufendeAblaeufe(); return [...l.fuer_dich, ...l.wartet].find((x) => x.name === name); };

  gleich('E-33 Mietshaus: drei Schritte, kein Angebot', [akte().selbst, kette(), akte().naechster], [true, selbst('fertig', 'offen', 'offen'), 'geplant']);
  gleich('E-33 Mangel aus der Begehung: auch selbst', akte(aufgabe('Riss', { kategorie: 'mangel' })).selbst, true);
  gleich('E-33 das Cockpit sagt dasselbe', [imCockpit('Wasserhahn tropft').text, imCockpit('Wasserhahn tropft').wer], [akte().schritte[1].tun, 'du']);
  gleich('E-33 Text ohne Angebot', /Angebot|Auftrag/.test(akte().schritte[1].tun), false);

  t.schadenPlanung(v, { termin_datum: tag(3), termin_uhrzeit: '17:00', wer: ' Jo Muster ' });
  gleich('E-33 geplant: Termin steht einmal im Kalender', [termine(), kette(), akte().planung], [[['Jo Muster: Wasserhahn tropft', tag(3), '17:00']], selbst('fertig', 'fertig', 'offen'), { termin_datum: tag(3), termin_uhrzeit: '17:00', wer: 'Jo Muster', minuten: null }]);
  gleich('E-33 Frist im Cockpit ist der Termin', imCockpit('Wasserhahn tropft').faellig, tag(3));
  t.schadenPlanung(v, { termin_datum: tag(5), termin_uhrzeit: '' });
  gleich('E-33 verschoben: derselbe Termin, Name bleibt', [termine(), akte().planung.wer], [[['Jo Muster: Wasserhahn tropft', tag(5), null]], 'Jo Muster']);
  t.schadenPlanung(v, { minuten: 90 });
  gleich('E-33 Arbeitszeit eintragen ändert den Termin nicht', [akte().planung.minuten, termine().length], [90, 1]);
  gleich('E-33 Arbeitszeit bucht nichts', r.prepare('SELECT count(*) AS n FROM buchungen').get().n, 0);
  for (const m of [-1, 1.5, '90', 60001]) gleich(`E-33 Arbeitszeit ${JSON.stringify(m)} abgelehnt`, fehlerVon(() => t.schadenPlanung(v, { minuten: m })), 'Bitte die Stunden als Zahl von 0 bis 1.000 angeben.');
  gleich('E-33 unmögliches Datum abgelehnt', fehlerVon(() => t.schadenPlanung(v, { termin_datum: '2027-02-30' })) !== 'kein Fehler', true);
  gleich('E-33 nach den Fehlern unverändert', [termine().length, akte().planung.minuten], [1, 90]);
  t.schadenPlanung(v, { termin_datum: null });
  gleich('E-33 Termin gelöscht: wieder offen', [termine(), akte().naechster], [[], 'geplant']);
  t.schadenPlanung(v, { termin_datum: tag(1) });
  t.remove('termine', t.liste('termine').find((x) => x.vorgang_id === v).id);
  gleich('E-33 Termin im Kalender gelöscht: wieder offen', [akte().planung.termin_datum, akte().naechster], [null, 'geplant']);

  // Done without a date: the step is skipped, nothing is left open.
  t.vorgangStatus(null, v, 'erledigt');
  gleich('E-33 erledigt ohne Termin', [kette(), akte().naechster, akte().schritte[2].am, imCockpit('Wasserhahn tropft') ?? null], [selbst('fertig', 'entfaellt', 'fertig'), null, heute, null]);
  t.vorgangStatus(null, v, 'wartet', 'Ersatzteil');
  gleich('E-33 wartet auf das Ersatzteil', [akte().schritte[1].wer, akte().schritte[1].auf], ['wartet', 'Ersatzteil']);
  t.vorgangStatus(null, v, 'offen');

  // To a firm and back. The own date leaves the calendar; an order cannot be hidden.
  t.schadenPlanung(v, { termin_datum: tag(2) });
  t.schadenSelbst(v, false);
  gleich('E-33 doch eine Firma: voller Ablauf, eigener Termin weg', [akte().selbst, akte().schritte.length, akte().naechster, termine()], [false, 6, 'angebot', []]);
  gleich('E-33 bei einer Firma keine eigene Planung', fehlerVon(() => t.schadenPlanung(v, { termin_datum: tag(2) })), 'Diese Reparatur macht eine Firma. Stelle sie zuerst auf „Wir machen es selbst“.');
  t.schadenSelbst(v, true);
  gleich('E-33 zurück: Name und Stunden sind noch da', [akte().selbst, akte().planung.wer, akte().planung.minuten], [true, 'Jo Muster', 90]);
  t.schadenPlanung(v, { termin_datum: tag(2) });
  const auftrag = t.schadenPosten(v, { art: 'auftrag', firma: 'Rohr GmbH', betrag_ct: 10000, termin_datum: tag(4) });
  gleich('E-33 Auftrag eingetragen: von selbst zur Firma, nur ihr Termin', [akte().selbst, akte().naechster, termine()], [false, 'erledigt', [['Rohr GmbH: Wasserhahn tropft', tag(4), null]]]);
  gleich('E-33 mit Auftrag nicht auf selbst', fehlerVon(() => t.schadenSelbst(v, true)), 'Hier gibt es schon ein Angebot oder einen Auftrag. Lösche das zuerst.');
  t.schadenPostenLoeschen(auftrag);
  t.schadenSelbst(v, true);
  gleich('E-33 Verlauf nennt den Wechsel', t.liste('vorgangseintraege', { vorgang_id: v }).filter((x) => /selbst|Firma/.test(x.text)).length, 3);

  // An invoice for material does not turn it into work of a firm, and stays visible.
  const bon = t.dokumentNeu({ titel: 'Dichtung', datei: 'e33-1.pdf', name: 'e33-1.pdf', groesse: 1, sha256: 'e33-1', typ: 'Rechnung', objekt_id: ob }).id;
  t.schadenBeleg(v, bon);
  gleich('E-33 Beleg für Material: bleibt selbst, Beleg steht da', [akte().selbst, akte().rechnungen.map((x) => x.id), akte().schritte.length], [true, [bon], 3]);

  // Photos before and after.
  const foto = (n) => { const id = t.dokumentNeu({ titel: `Foto ${n}`, datei: `e33-f${n}.jpg`, name: `f${n}.jpg`, groesse: 1, sha256: `e33-f${n}`, typ: 'Foto', objekt_id: ob, vorgang_id: v, status: 'abgelegt' }).id; return id; };
  const [f1, f2, f3] = [foto(1), foto(2), foto(3)];
  t.dokumentSpeichern({ id: f1, bildphase: 'vorher' });
  t.dokumentSpeichern({ id: f2, bildphase: 'nachher' });
  const bilder = (bildphase) => t.galerie({ vorgang_id: v, ...(bildphase ? { bildphase } : {}) }).map((x) => x.id).sort((a, b) => a - b);
  gleich('E-33 Fotos vorher, nachher, übrige, alle', [bilder('vorher'), bilder('nachher'), bilder('ohne'), bilder()], [[f1], [f2], [bon, f3], [bon, f1, f2, f3]]);
  gleich('E-33 andere Angabe zum Foto abgelehnt', fehlerVon(() => t.dokumentSpeichern({ id: f3, bildphase: 'mittendrin' })) !== 'kein Fehler', true);
  t.dokumentSpeichern({ id: f1, bildphase: null });
  gleich('E-33 Foto zurück zu den übrigen', [bilder('vorher'), bilder('ohne')], [[], [bon, f1, f3]]);

  // Owners' associations and mixed houses stay with firms until somebody says otherwise.
  const wegHaus = mietshaus(t, { bezeichnung: 'Eigene WEG', art: 'weg' });
  const vw = t.save('vorgaenge', { titel: 'Haustür', kategorie: 'Schaden / Reparatur', objekt_id: wegHaus.ob, status: 'offen', prioritaet: 2 });
  const misch = t.save('objekte', { bezeichnung: 'Gemischt', art: 'gemischt' });
  const vm = t.save('vorgaenge', { titel: 'Zaun', kategorie: 'Schaden / Reparatur', objekt_id: misch, status: 'offen', prioritaet: 2 });
  gleich('E-33 WEG und gemischtes Haus: Firma', [akte(vw).selbst, akte(vw).naechster, akte(vm).selbst], [false, 'angebot', false]);
  t.schadenSelbst(vw, true);
  gleich('E-33 auch in der WEG umschaltbar', [akte(vw).selbst, akte(vw).naechster], [true, 'geplant']);
  gleich('E-33 nur für Reparaturen', fehlerVon(() => t.schadenSelbst(t.save('vorgaenge', { titel: 'Anruf', kategorie: 'Mieteranfrage', objekt_id: ob, status: 'offen', prioritaet: 2 }), true)), 'Das gibt es nur bei Aufgaben der Art „Reparatur“.');
  kontextSetzen(r, { welt: 'weg' });
  gleich('E-33 aus der Welt WEG kein Zugriff', [() => t.schadenSelbst(v, false), () => t.schadenPlanung(v, { wer: 'X' })].map((f) => /gehört zur Welt/.test(fehlerVon(f))), [true, true]);
  kontextSetzen(r, { welt: null });
  gleich('E-33 Fremdschlüssel in Ordnung', r.prepare('PRAGMA foreign_key_check').all().length, 0);

  // Update of an existing database: repairs already with a firm keep every step.
  const fs = require('node:fs'), pfad = require('node:path').join(fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'e33-')), 'alt.sqlite');
  const { MIGRATIONS } = require('../electron/migrationen.cjs');
  const alt = new (require('node:sqlite').DatabaseSync)(pfad);
  for (const m of MIGRATIONS.slice(0, 70)) typeof m === 'function' ? m(alt) : alt.exec(m);
  alt.exec(`PRAGMA user_version = 70;
    INSERT INTO objekte (id, bezeichnung, art) VALUES (1, 'Alt', 'miete');
    INSERT INTO vorgaenge (id, objekt_id, titel, kategorie) VALUES (1, 1, 'Mit Auftrag', 'Schaden / Reparatur'), (2, 1, 'Mit Rechnung', 'mangel'), (3, 1, 'Angefragt', 'Schaden / Reparatur'), (4, 1, 'Frisch', 'Schaden / Reparatur'), (5, 1, 'Anruf', 'Mieteranfrage');
    INSERT INTO vorgangsposten (vorgang_id, art, datum, firma, titel) VALUES (1, 'auftrag', '2026-12-01', 'X', 'x');
    INSERT INTO dokumente (vorgang_id, objekt_id, typ, titel, datei, name, groesse) VALUES (2, 1, 'Rechnung', 'R', 'r.pdf', 'r.pdf', 1), (3, 1, 'Brief', 'Angebot anfordern', 'b.pdf', 'b.pdf', 1), (4, 1, 'Foto', 'F', 'f.jpg', 'f.jpg', 1), (5, 1, 'Rechnung', 'R2', 'r2.pdf', 'r2.pdf', 1);`);
  alt.close();
  const neu = open(pfad), tn = api(neu);
  gleich('E-33 Umstellung: laufende Firmenarbeiten bleiben bei der Firma', [1, 2, 3, 4].map((id) => tn.schadensakte(id).selbst), [false, false, false, true]);
  gleich('E-33 Umstellung: andere Aufgaben unberührt, Datenbank heil', [neu.prepare('SELECT selbst FROM vorgaenge WHERE id = 5').get().selbst, neu.prepare('PRAGMA integrity_check').get().integrity_check], [null, 'ok']);
  neu.close();
}

// ---------- E-34: a hand-over protocol can be deleted or opened again ----------
{
  const r = open(':memory:');
  const t = api(r);
  const { ob } = mietshaus(t, { bezeichnung: 'Übergabehaus' });
  const e = t.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 50 });
  const p = t.save('personen', { anrede: 'Frau', vorname: 'Mia', nachname: 'Muster' });
  const v = t.save('mietverhaeltnisse', { einheit_id: e, person_id: p, beginn: '2026-01-01', kaltmiete_ct: 50000 });
  const zaehler = t.save('zaehler', { objekt_id: ob, einheit_id: e, art: 'kaltwasser', nummer: 'K1', einheit: 'm³' });
  t.save('zaehlerstaende', { zaehler_id: zaehler, datum: '2025-12-31', stand: 100 });
  const haustuer = t.save('schluessel', { objekt_id: ob, bezeichnung: 'Haustür', anzahl: 9 });
  const staende = () => r.prepare('SELECT datum, stand, notiz FROM zaehlerstaende ORDER BY datum').all().map((x) => Object.values(x));
  const keys = () => r.prepare('SELECT anzahl, ausgabe, rueckgabe FROM schluesselausgaben ORDER BY id').all().map((x) => Object.values(x));
  const dok = (n) => t.dokumentNeu({ titel: `Protokoll ${n}`, datei: `e34-${n}.pdf`, name: `e34-${n}.pdf`, groesse: 1, sha256: `e34-${n}`, typ: 'Protokoll', objekt_id: ob, status: 'abgelegt' }).id;
  const protokoll = (art, datum, stand, anzahl) => {
    const id = t.uebergabeNeu({ einheit_id: e, vertrag_id: v, art, datum });
    const u = t.uebergabe(id);
    t.uebergabeSpeichern({ ...u, unterschrift_mieter: 'data:x', unterschrift_vermieter: 'data:y', zaehler: u.zaehler.map((z) => ({ ...z, stand })),
      schluessel: [...u.schluessel, ...u.schluessel_weitere].filter((x) => x.schluessel_id === haustuer).map((x) => ({ ...x, anzahl })) });
    return id;
  };
  const liste = () => t.uebergabenListe(ob).map((x) => x.id);

  // A draft: gone, nothing else changes.
  const entwurf = protokoll('einzug', '2026-01-01', 101, 2);
  gleich('E-34 Entwurf gelöscht', [t.uebergabeLoeschen(entwurf), liste(), staende(), keys()], [{ geblieben: 0 }, [], [['2025-12-31', 100, null]], []]);
  gleich('E-34 schon gelöscht: verständlich', fehlerVon(() => t.uebergabeLoeschen(entwurf)), 'Diese Übergabe gibt es nicht mehr.');
  t.uebergabeSpeichern({ id: entwurf, datum: '2026-01-01', raeume: [], zaehler: [], schluessel: [] });
  gleich('E-34 ein verspätetes Speichern bringt es nicht zurück', liste(), []);

  // Move-in completed, then deleted: reading and keys are gone, the PDFs lie in the trash.
  const ein = protokoll('einzug', '2026-01-01', 101, 2), d1 = dok(1), d2 = dok(2);
  t.uebergabeAbschliessen(ein, d1); t.uebergabeBestaetigung(ein, d2);
  gleich('E-34 abgeschlossen: Stand und Schlüssel übernommen', [staende().length, keys()], [2, [[2, '2026-01-01', null]]]);
  gleich('E-34 abgeschlossen gelöscht: alles wie vorher', [t.uebergabeLoeschen(ein), liste(), staende(), keys(), t.papierkorb().map((x) => x.id).sort((a, b) => a - b)], [{ geblieben: 0 }, [], [['2025-12-31', 100, null]], [], [d1, d2]]);

  // Opened again to correct it: same protocol without signatures, the old papers stay as replaced.
  const ein2 = protokoll('einzug', '2026-01-01', 111, 3), d3 = dok(3);
  t.uebergabeAbschliessen(ein2, d3);
  gleich('E-34 wieder geöffnet', [t.uebergabeOeffnen(ein2), staende().length, keys()], [{ geblieben: 0 }, 1, []]);
  const u2 = t.uebergabe(ein2);
  gleich('E-34 geöffnet: Eingaben da, Unterschriften weg', [u2.abgeschlossen, u2.dokument_id, u2.unterschrift_mieter, u2.unterschrift_vermieter, u2.zaehler[0].stand, u2.schluessel[0].anzahl], [0, null, null, null, 111, 3]);
  gleich('E-34 altes Protokoll bleibt, als ersetzt gekennzeichnet', [t.dokument(d3).status, /^Protokoll 3 \(ersetzt am \d\d\.\d\d\.\d{4}\)$/.test(t.dokument(d3).titel)], ['abgelegt', true]);
  gleich('E-34 ein Entwurf ist schon offen', fehlerVon(() => t.uebergabeOeffnen(ein2)), 'Diese Übergabe ist noch offen.');
  t.uebergabeSpeichern({ ...u2, zaehler: u2.zaehler.map((z) => ({ ...z, stand: 102 })), schluessel: u2.schluessel.map((x) => ({ ...x, anzahl: 4 })) });
  t.uebergabeAbschliessen(ein2, dok(4));
  gleich('E-34 berichtigt und neu abgeschlossen: nur die neuen Werte', [staende()[1].slice(0, 2), keys()], [['2026-01-01', 102], [[4, '2026-01-01', null]]]);

  // Move-out: a reading of that day already there comes back; 3 of 4 keys returned splits the issue.
  t.save('zaehlerstaende', { zaehler_id: zaehler, datum: '2026-11-30', stand: 150, notiz: 'selbst abgelesen' });
  const vorStaende = staende(), summe = () => r.prepare('SELECT coalesce(sum(anzahl), 0) AS n FROM schluesselausgaben WHERE rueckgabe IS NULL').get().n;
  const aus = protokoll('auszug', '2026-11-30', 155, 3);
  t.uebergabeAbschliessen(aus, null);
  gleich('E-34 Auszug abgeschlossen', [staende()[2], summe()], [['2026-11-30', 155, 'Auszugsübergabe'], 1]);
  gleich('E-34 Auszug gelöscht: früherer Stand und alle Schlüssel zurück', [t.uebergabeLoeschen(aus), staende(), keys()], [{ geblieben: 0 }, vorStaende, [[4, '2026-01-01', null]]]);

  // Changed by hand afterwards: stays, and is reported.
  const aus2 = protokoll('auszug', '2026-11-30', 156, 4);
  t.uebergabeAbschliessen(aus2, null);
  r.prepare("UPDATE zaehlerstaende SET stand = 157 WHERE datum = '2026-11-30'").run();
  gleich('E-34 danach geänderter Stand bleibt', [t.uebergabeLoeschen(aus2), staende()[2][1], keys()], [{ geblieben: 1 }, 157, [[4, '2026-01-01', null]]]);

  // Completed before this version: nothing was noted down then; found by date, note and number.
  for (const [art, datum, stand, anzahl] of [['auszug', '2026-12-10', 160, 3], ['auszug', '2026-12-11', 161, 4]]) {
    const vorher = [staende(), summe()], alt = protokoll(art, datum, stand, anzahl);
    t.uebergabeAbschliessen(alt, null);
    r.prepare('UPDATE uebergaben SET folgen = NULL WHERE id = ?').run(alt);
    gleich(`E-34 altes Protokoll, ${anzahl} Schlüssel: Stand und Schlüssel zurück`, [t.uebergabeLoeschen(alt).geblieben, staende(), summe()], [0, ...vorher]);
  }
  r.prepare('UPDATE uebergaben SET folgen = NULL WHERE id = ?').run(ein2);
  gleich('E-34 alter Einzug: Stand weg', [t.uebergabeLoeschen(ein2).geblieben, staende().map((x) => x[0])], [0, ['2025-12-31', '2026-11-30']]);

  const fremd = protokoll('einzug', '2026-01-01', 101, 1);
  kontextSetzen(r, { welt: 'weg' });
  gleich('E-34 aus der Welt WEG kein Zugriff', [() => t.uebergabeLoeschen(fremd), () => t.uebergabeOeffnen(fremd)].map((f) => /gehört zur Welt/.test(fehlerVon(f))), [true, true]);
  kontextSetzen(r, { welt: null });
  gleich('E-34 Fremdschlüssel in Ordnung', r.prepare('PRAGMA foreign_key_check').all().length, 0);
}

// ---------- E-31: who has the next step, what runs where, and payments booked twice before 0.39 ----------
{
  const r = open(':memory:');
  const t = api(r);
  const heute = require('../electron/zeit.cjs').heute(), tag = (n) => require('../electron/zeit.cjs').inTagen(n);
  const { ob, bank, kat } = mietshaus(t, { bezeichnung: 'Ablaufhaus' });
  const inst = kat('instandhaltung');
  const e = [1, 2, 3].map((nr) => t.save('einheiten', { objekt_id: ob, nr, bezeichnung: `W${nr}`, art: 'Wohnung', wohnflaeche: 60 }));
  const p = (nachname, x = {}) => t.save('personen', { anrede: 'Frau', vorname: 'Eva', nachname, ...x });
  const mv = t.save('mietverhaeltnisse', { einheit_id: e[0], person_id: p('Auszug'), beginn: '2024-01-01', kaltmiete_ct: 50000, kaution_ct: 150000 });
  const nutzer = Number(r.prepare("INSERT INTO benutzer (login, name, passwort_hash) VALUES ('anna', 'Anna', 'x')").run().lastInsertRowid);
  const laufend = () => t.laufendeAblaeufe();
  const kurz = (l) => l.map((x) => [x.art, x.schritt, x.wer]);
  gleich('E-31 nichts läuft: drei leere Gruppen', [laufend().fuer_dich, laufend().wartet, laufend().erledigt], [[], [], []]);

  // Tenant change: who acts at every step, how a tick came about, what follows.
  t.kuendigungErfassen({ vertrag_id: mv, durch: 'mieter', art: 'ordentlich', zugang: tag(-10), zum: tag(80) });
  const wechsel = (k) => t.mieterwechsel(mv).schritte.find((x) => x.schluessel === k);
  gleich('E-31 Mieterwechsel: wer macht welchen Schritt', t.mieterwechsel(mv).schritte.map((x) => x.wer), ['du', 'draussen', 'draussen', 'du', 'du', 'du', 'du', 'mietshaus']);
  gleich('E-31 Mieterwechsel: der fälligste offene Schritt ist als nächster dran, wie im Cockpit', [t.mieterwechsel(mv).naechster, t.laufendeWechsel(ob)[0].naechster.schluessel], ['termin', 'termin']);
  gleich('E-31 Kündigung: woran erkannt', /Kündigung zum \d\d\.\d\d\.\d{4} erfasst/.test(wechsel('kuendigung').grund), true);
  gleich('E-31 offener Schritt hat keinen Grund, aber eine Folge', [wechsel('uebergabe').grund, /Zählerstände/.test(wechsel('uebergabe').danach)], [null, true]);
  kontextSetzen(r, { benutzer: nutzer });
  t.mieterwechselSchritt(mv, 'vorabnahme', true);
  kontextSetzen(r, { benutzer: null });
  gleich('E-31 von Hand abgehakt: Tag und Name', wechsel('vorabnahme').grund, `abgehakt am ${heute.split('-').reverse().join('.')} von Anna`);
  gleich('E-31 der Tag bleibt wie bisher am Schritt', wechsel('vorabnahme').hand, heute);
  t.mieterwechselSchritt(mv, 'vorabnahme', false);
  gleich('E-31 Haken zurück: auch der Name ist weg', t.mieterwechsel(mv).wechsel.schritte, {});
  t.mieterwechselSchritt(mv, 'einzug', true);
  gleich('E-31 Einzug ohne Protokoll abgehakt: die Wohnungsgeberbestätigung schreibst du', [wechsel('meldung').wer, wechsel('meldung').danach], ['du', null]);
  t.mieterwechselSchritt(mv, 'einzug', false);

  // Damage: from the user to the firm, the bank and back.
  const firma = t.save('personen', { firma: 'Rohr GmbH' });
  const v = t.save('vorgaenge', { titel: 'Rohr undicht', kategorie: 'Schaden / Reparatur', objekt_id: ob, einheit_id: e[1], status: 'offen', prioritaet: 2 });
  t.schadenSelbst(v, false); // by a firm (E-33)
  const dran = () => { const a = t.schadensakte(v); const s = a.schritte.find((x) => x.schluessel === a.naechster); return s && [s.schluessel, s.wer, s.auf ?? null, s.seit ?? null, !!s.pruefen]; };
  gleich('E-31 Schaden neu: du bist dran', dran(), ['angebot', 'du', null, null, false]);
  let n = 0;
  const beleg = (x) => {
    const id = t.dokumentNeu({ titel: x.rechnungsnr ?? 'Beleg', datei: `e31-${++n}.pdf`, name: `e31-${n}.pdf`, groesse: 1, sha256: `e31-${n}`, typ: x.typ ?? 'Rechnung', objekt_id: ob }).id;
    t.dokumentSpeichern({ id, absender: 'Rohr GmbH', datum: heute, status: 'abgelegt', ...x });
    return id;
  };
  const brief = beleg({ typ: 'Brief', titel: 'Angebot anfordern' });
  t.dokumentSpeichern({ id: brief, vorgang_id: v });
  gleich('E-31 Angebot angefordert: wartet auf die Firma, seit dem Brief', dran(), ['angebot', 'wartet', 'Firma', heute, false]);
  const au = t.schadenPosten(v, { art: 'auftrag', person_id: firma, firma: 'Rohr GmbH', betrag_ct: 50000, datum: tag(-20) });
  gleich('E-31 Auftrag erteilt: wartet auf die Firma seit dem Auftrag', dran(), ['erledigt', 'wartet', 'Rohr GmbH', tag(-20), false]);
  t.schadenPosten(v, { id: au, person_id: firma, firma: 'Rohr GmbH', betrag_ct: 50000, datum: tag(-20), termin_datum: tag(-2) });
  gleich('E-31 Termin vorbei: du bist dran, bitte prüfen', dran(), ['erledigt', 'du', null, null, true]);
  t.schadenErledigt(au, tag(-1));
  gleich('E-31 Arbeit fertig: wartet auf die Rechnung der Firma', dran(), ['rechnung', 'wartet', 'Rohr GmbH', tag(-1), false]);
  const re = beleg({ rechnungsnr: 'R-31', betrag_ct: 50000, faellig: tag(9) });
  t.schadenBeleg(v, re);
  gleich('E-31 Rechnung da: du bist dran, mit Frist', [dran(), laufend().fuer_dich.find((x) => x.art === 'schaden').faellig], [['bezahlt', 'du', null, null, false], tag(9)]);
  t.sepaVermerken(ob, 'ueberweisung', heute, [{ schluessel: `dokument:${re}`, betrag_ct: 50000 }]);
  gleich('E-31 der Ablauf und das Cockpit sagen dasselbe', [t.schadensakte(v).schritte.at(-1).tun, laufend().wartet.find((x) => x.art === 'schaden').text], ['Überweisung', 'Überweisung']);
  gleich('E-31 der Beleg weiß von der Überweisungsdatei', t.dokument(re).ueberweisung_am, heute);
  gleich('E-31 Überweisungsdatei erstellt: wartet auf die Bank', dran(), ['bezahlt', 'wartet', 'Bank', heute, false]);
  t.vorgangStatus(null, v, 'wartet', 'Hausmeister');
  gleich('E-31 Aufgabe steht auf „wartet“: das geht vor', dran(), ['bezahlt', 'wartet', 'Hausmeister', heute, false]);
  t.vorgangStatus(null, v, 'offen');

  // The cockpit: three groups, nearest deadline first, waiting ones by how long.
  gleich('E-31 Cockpit: für dich und wartet', [kurz(laufend().fuer_dich), kurz(laufend().wartet)], [[['wechsel', 'termin', 'draussen']], [['schaden', 'bezahlt', 'wartet']]]);
  const zweiter = t.save('vorgaenge', { titel: 'Dachrinne', kategorie: 'Schaden / Reparatur', objekt_id: ob, status: 'offen', prioritaet: 2 });
  t.schadenPosten(zweiter, { art: 'auftrag', firma: 'Dach OHG', betrag_ct: 10000, datum: tag(-30) });
  gleich('E-31 am längsten Wartendes zuerst, mit Tagen', laufend().wartet.map((x) => [x.name, x.auf, x.tage]), [['Dachrinne', 'Dach OHG', 30], ['Rohr undicht', 'Bank', 0]]);
  gleich('E-31 jeder Eintrag führt zu seinem Schritt', [laufend().fuer_dich[0].ziel, laufend().wartet[1].ziel], [{ ablauf: 'wechsel', id: mv, objektId: ob }, { vorgang: v, objektId: ob }]);
  t.dokumentNeu({ titel: 'Neue Post', datei: 'e31-post.pdf', name: 'e31-post.pdf', groesse: 1, sha256: 'e31-post', objekt_id: ob });
  gleich('E-31 ungelesene Post: eine Zeile', laufend().fuer_dich.filter((x) => x.art === 'post').map((x) => [x.anzahl, x.ziel]), [[1, { seite: 'postfach' }]]);
  r.prepare("UPDATE objekte SET archiviert = '2026-01-01' WHERE id = ?").run(ob); // the function refuses while a contract runs
  gleich('E-31 archiviertes Haus: seine Abläufe sind weg', [...laufend().fuer_dich, ...laufend().wartet].filter((x) => x.objekt_id), []);
  r.prepare('UPDATE objekte SET archiviert = NULL WHERE id = ?').run(ob);

  // Operating costs: draft, release, letters, arrival, objection.
  const J = Number(heute.slice(0, 4)) - 1;
  const mv3 = t.save('mietverhaeltnisse', { einheit_id: e[2], person_id: p('Bleibt'), beginn: '2024-01-01', kaltmiete_ct: 50000, bk_vz_ct: 1000 });
  t.buchen({ objekt_id: ob, datum: `${J}-05-01`, text: 'Grundsteuer', positionen: [{ soll_id: kat('bk01'), haben_id: bank, betrag_ct: 60000 }] });
  const nk = t.nkSpeichern(ob, { von: `${J}-01-01`, bis: `${J}-12-31`, daten: t.nkAbrechnung(ob, `${J}-01-01`, `${J}-12-31`, { heizung: 'ohne' }) });
  const nkS = () => { const x = t.nkVersand(nk); const s = x.schritte.find((y) => y.schluessel === x.naechster); return [x.schritte.map((y) => y.stand), s && [s.schluessel, s.wer]]; };
  gleich('E-31 Betriebskosten, Entwurf: die Freigabe ist dran', nkS(), [['fertig', 'offen', 'offen', 'offen', 'offen'], ['freigabe', 'du']]);
  gleich('E-31 … und steht im Cockpit mit der Abrechnungsfrist', laufend().fuer_dich.filter((x) => x.art === 'nk').map((x) => [x.schritt, x.faellig, x.ziel]), [['freigabe', `${J + 1}-12-31`, { ablauf: 'nk', id: nk, objektId: ob }]]);
  t.nkFreigeben(nk, heute);
  gleich('E-31 freigegeben: Briefe ablegen', nkS()[1], ['briefe', 'du']);
  t.nkBriefAblegen(nk, mv, beleg({ typ: 'Brief', titel: 'BK 1' }));
  gleich('E-31 ein Brief von zweien', nkS(), [['fertig', 'fertig', 'teil', 'offen', 'offen'], ['briefe', 'du']]);
  t.nkBriefAblegen(nk, mv3, beleg({ typ: 'Brief', titel: 'BK 2' }));
  gleich('E-31 Briefe abgelegt: zustellen, außerhalb des Programms', nkS()[1], ['zugang', 'draussen']);
  t.nkZugang(nk, [mv, mv3], { am: heute, weg: 'Bote' });
  gleich('E-31 zugegangen: nur noch die Einwendungsfrist, nichts im Cockpit', [nkS()[1], t.nkVersand(nk).schritte.at(-1).auf, laufend().wartet.concat(laufend().fuer_dich).filter((x) => x.art === 'nk').length], [['einwaende', 'wartet'], 'Mieter', 0]);
  t.nkEinwandAnlegen(nk, mv3, { am: heute, text: 'Grundsteuer zu hoch' });
  gleich('E-31 Einwand: du bist wieder dran', [nkS()[1], laufend().fuer_dich.filter((x) => x.art === 'nk').length], [['einwaende', 'du'], 1]);

  // What the background run did, apart from what people did.
  kontextSetzen(r, { quelle: 'automatik' });
  t.sollstellung(ob, tag(31).slice(0, 7), tag(31).slice(0, 7)); // this month was charged when the contracts were entered
  kontextSetzen(r, { quelle: 'app' });
  gleich('E-31 von Mietshaus erledigt: zwei Mieten und eine Vorauszahlung, sonst nichts', laufend().erledigt.map((x) => [x.art, x.anzahl]), [['soll', 3]]);

  // Owners' association: running circular resolution, and the worlds stay apart.
  const weg = t.neuesObjekt({ bezeichnung: 'WEG Ablauf', art: 'weg' });
  const we = t.save('einheiten', { objekt_id: weg, nr: 1, bezeichnung: 'E1', art: 'Wohnung', mea: 1000 });
  const eig = p('Eigen');
  t.save('eigentum', { einheit_id: we, person_id: eig, beginn: '2024-01-01', hausgeld_ct: 1000 });
  const um = t.umlaufSpeichern(weg, { titel: 'Fahrradständer', antrag: 'Fahrradständer werden aufgestellt.', gestartet_am: tag(-5), frist: tag(10) });
  gleich('E-31 Umlauf ohne eingetragenen Versand: du verschickst ihn', laufend().fuer_dich.filter((x) => x.art === 'umlauf').map((x) => [x.wer, x.text]), [['draussen', 'Antrag an die Eigentümer schicken und Versand eintragen']]);
  t.wegVersandEintragen('umlauf', um, [eig], { am: tag(-5), weg: 'post' });
  gleich('E-31 Umlauf: wartet auf die Eigentümer', laufend().wartet.filter((x) => x.art === 'umlauf').map((x) => [x.auf, x.tage, x.faellig]), [['Eigentümer', 5, tag(10)]]);
  t.umlaufStimme(um, eig, { wahl: 'ja', am: heute });
  gleich('E-31 alle haben geantwortet: Ergebnis festhalten', laufend().fuer_dich.filter((x) => x.art === 'umlauf').map((x) => x.wer), ['du']);
  t.save('versammlungen', { objekt_id: weg, datum: tag(30), art: 'ordentlich' });
  const wegJ = Number(tag(30).slice(0, 4)) - 1;
  gleich('E-31 WEG-Jahr: wer macht welchen Schritt', t.wegBlick(weg, wegJ).schritte.map((x) => x.wer), ['du', 'du', 'draussen', 'du', 'du', 'du']);
  gleich('E-31 WEG-Jahr: Buchen sagt, was danach geschieht', /bucht/.test(t.wegBlick(weg, wegJ).schritte.find((x) => x.key === 'buchung').danach), true);
  kontextSetzen(r, { welt: 'privat' });
  gleich('E-31 Welt Privat: nichts aus der WEG', [...laufend().fuer_dich, ...laufend().wartet].some((x) => x.objekt_id === weg), false);
  gleich('F-137 Welt Privat mit einer WEG daneben: das Cockpit lädt seine Hinweise', fehlerVon(() => t.hinweise()), 'kein Fehler');
  const nennt = (name) => { try { return t.pruefbericht().punkte.some((x) => x.text.startsWith(name)); } catch (x) { return x.message; } };
  gleich('F-137 Prüfbericht Privat: nichts aus der WEG', [nennt('WEG Ablauf'), nennt('Ablaufhaus')], [false, true]);
  kontextSetzen(r, { welt: 'privat', begrenzt: 'privat' });
  gleich('F-137 … auch für einen Zugang nur zu Privat', [nennt('WEG Ablauf'), nennt('Ablaufhaus')], [false, true]);
  kontextSetzen(r, { begrenzt: null });
  kontextSetzen(r, { welt: 'weg' });
  gleich('E-31 in der Welt WEG läuft etwas', [...laufend().fuer_dich, ...laufend().wartet].length > 0, true);
  gleich('F-137 Prüfbericht WEG: nur die WEG', [nennt('WEG Ablauf'), nennt('Ablaufhaus')], [true, false]);
  gleich('E-31 Welt WEG: nur die WEG', [[...laufend().fuer_dich, ...laufend().wartet].every((x) => x.objekt_id === weg || !x.objekt_id), laufend().erledigt], [true, []]);
  kontextSetzen(r, { welt: null });

  // Payments booked twice before 0.39 (F-113, F-114): found, cancelled only on a click, no false alarm.
  const kosten = () => r.prepare('SELECT coalesce(sum(CASE WHEN soll_id = ?1 THEN betrag_ct ELSE -betrag_ct END), 0) AS s FROM buchungen WHERE soll_id = ?1 OR haben_id = ?1').get(inst).s;
  const doppelt = () => t.pruefbericht().punkte.filter((x) => x.doppelt);
  const roh = (datum, text, ct, ref) => Number(r.prepare(`INSERT INTO buchungen (objekt_id, datum, text, betrag_ct, soll_id, haben_id, art, import_ref) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(ob, datum, text, ct, inst, bank, ref ? 'bank' : 'manuell', ref ?? null).lastInsertRowid);
  const r1 = beleg({ rechnungsnr: 'R-77', betrag_ct: 20000, datum: tag(-60) });
  const h1 = t.belegBuchen(r1, { kosten_konto_id: inst, geld_konto_id: bank, datum: tag(-60) });
  gleich('E-31 nur von Hand gebucht: kein Verdacht', doppelt().length, 0);
  const b1 = roh(tag(-30), 'Rohr GmbH – Rechnung R-77', 20000, 'camt:e31a');
  gleich('F-136 dieselbe Rechnung von Hand und vom Auszug: Verdacht', [doppelt().map((x) => x.doppelt), kosten()], [[{ behalten: h1, stornieren: b1 }], 40000]);
  gleich('F-136 der Prüfbericht ändert nichts', kosten(), 40000);
  gleich('F-136 nur ein gemeldetes Paar lässt sich so stornieren', [/nicht \(mehr\)/.test(fehlerVon(() => t.doppelteStornieren(b1, h1))), /nicht \(mehr\)/.test(fehlerVon(() => t.doppelteStornieren(h1, h1)))], [true, true]);
  t.doppelteStornieren(h1, b1);
  gleich('F-136 storniert: einmal Kosten, die Rechnung steht auf dem Auszug, kein Verdacht mehr', [kosten(), t.dokument(r1).buchung_id, t.rechnungen({ objekt_id: ob }).find((x) => x.id === r1).zahlweg, doppelt().length], [20000, h1, 'konto', 0]);
  gleich('F-136 Gegenbuchung am Tag der doppelten Buchung', r.prepare('SELECT datum FROM buchungen WHERE storno_von = ?').get(b1).datum, tag(-30));
  gleich('F-136 der Umsatz gilt weiter als gebucht', t.bankVorschlaege(ob, [{ ref: 'camt:e31a', datum: tag(-30), name: 'Rohr GmbH', zweck: 'R-77', betrag_ct: -20000 }])[0].doppelt, true);
  // Two real payments of the same amount: other month and no number in the text, or each with an invoice of its own.
  roh(tag(-200), 'Hausreinigung', 9000); roh(tag(-170), 'Hausreinigung', 9000, 'camt:e31b');
  gleich('F-136 gleicher Betrag im nächsten Monat: kein Verdacht', doppelt().length, 0);
  const r2 = beleg({ rechnungsnr: 'R-81', betrag_ct: 7000 }), r3 = beleg({ rechnungsnr: 'R-82', betrag_ct: 7000 });
  t.belegBuchen(r2, { kosten_konto_id: inst, geld_konto_id: bank, datum: tag(-8) });
  r.prepare('UPDATE dokumente SET buchung_id = ? WHERE id = ?').run(roh(tag(-7), 'Rohr GmbH – R-82', 7000, 'camt:e31c'), r3);
  gleich('F-136 zwei Rechnungen über denselben Betrag: kein Verdacht', doppelt().length, 0);
  // A project's invoice booked at the paper and at the project.
  const pj = t.save('projekte', { titel: 'Bad', objekt_id: ob, kosten_konto_id: inst, status: 'laufend' });
  const r4 = beleg({ rechnungsnr: 'P-9', betrag_ct: 33000, projekt_id: pj });
  const h4 = t.belegBuchen(r4, { kosten_konto_id: inst, geld_konto_id: bank, datum: tag(-90) });
  const y4 = roh(tag(-50), 'Bad: Fliesen', 33000);
  const pp = t.save('projektposten', { projekt_id: pj, art: 'rechnung', titel: 'Fliesen', betrag_ct: 33000, dokument_id: r4 });
  r.prepare(`UPDATE projektposten SET buchung_id = ?, status = 'bezahlt' WHERE id = ?`).run(y4, pp);
  gleich('F-136 Projektrechnung an Beleg und Projekt gebucht: Verdacht', doppelt().map((x) => x.doppelt), [{ behalten: h4, stornieren: y4 }]);
  t.setzeEinstellungen({ festgeschrieben_bis: tag(-40) });
  t.doppelteStornieren(h4, y4);
  gleich('F-136 festgeschriebener Zeitraum: Gegenbuchung heute, der Posten zeigt auf die bleibende Buchung', [r.prepare('SELECT datum FROM buchungen WHERE storno_von = ?').get(y4).datum, r.prepare('SELECT buchung_id FROM projektposten WHERE id = ?').get(pp).buchung_id, doppelt().length], [heute, h4, 0]);
  {
    // F-112: grey writing in a glass dialog over the darkest part of the darkened page.
    const css = require('fs').readFileSync(require('path').join(__dirname, '../src/styles.css'), 'utf8');
    const hell = (c) => { const [x, y, z] = c.map((n) => n / 255).map((n) => (n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)); return 0.2126 * x + 0.7152 * y + 0.0722 * z; };
    const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const mische = (oben, a, unten) => oben.map((n, i) => n * a + unten[i] * (1 - a));
    const seite = mische([20, 26, 27], 0.45, hex('#1c2324'));
    const kontrast = (selektor, pop, a) => {
      const farbe = css.match(new RegExp(`${selektor}[^{]*\\.dialog \\{ --muted: (#\\w{6})`))[1];
      return (hell(mische(pop, a, seite)) + 0.05) / (hell(hex(farbe)) + 0.05);
    };
    gleich('F-112 graue Schrift im Fenster: mindestens 4,5 zu 1, klassisch und warm', [kontrast(":root\\[data-glas='an'\\]:not", [250, 250, 249], 0.8) >= 4.5,
      kontrast(":root\\[data-glas='an'\\]\\[data-stil='warm'\\]", [255, 255, 255], 0.82) >= 4.5], [true, true]);
  }
  gleich('E-31 Fremdschlüssel in Ordnung', r.prepare('PRAGMA foreign_key_check').all().length, 0);
}

// The GiroCode with the build of the QR library that the screens get (the one for `import`, not for `require`): version 2
// lacks a function there that the other build has, which would have stopped the app while loading.
async function girocodeWieImBrowser() {
  const dok = oberflaechenModul('src/dokument.ts', ['esc']);
  const svg = (qrcode) => oberflaechenModul('src/girocode.ts', ['girocodeSvg'], { qrcode, esc: dok.esc }).girocodeSvg('BCD\n002\nMüller & Söhne');
  const browser = svg((await import('qrcode-generator')).default);
  gleich('GiroCode: Fassung für den Browser lädt und zeichnet denselben Code', [browser.startsWith('<svg'), browser === svg(require('qrcode-generator'))], [true, true]);
}

// The Mac app's window opens no second one: a plain link to a document into a new tab does nothing there (F-147).
{
  const fs = require('node:fs'), path = require('node:path'), src = path.join(__dirname, '..', 'src');
  const tote = fs.readdirSync(src, { recursive: true }).filter((f) => /\.tsx$/.test(f) && path.basename(f) !== 'DokLink.tsx' && /<a [^>]*target="_blank"/.test(fs.readFileSync(path.join(src, f), 'utf8')));
  gleich('F-147 Links auf Dokumente gehen über DokLink', tote, []);
}

// ---------- E-32: bank statement files the way the banks write them (F-138 to F-141) ----------
// Column names: DKB and ING as in the open importers beancount-dkb and beancount-ing, the savings banks' CSV-CAMT as in
// bank2ynab; the others rebuilt from memory. All transactions are invented.
async function bankdateien(quelle = 'src/bankformate.ts') {
  // Just enough of a DOM for the CAMT reader.
  class Knoten {
    constructor(name, eltern) { this.localName = name; this.parentNode = eltern; this.childNodes = []; this.eigen = ''; }
    get textContent() { return this.eigen + this.childNodes.map((k) => k.textContent).join(''); }
    getElementsByTagNameNS(_ns, name) { return this.childNodes.flatMap((k) => [...(k.localName === name ? [k] : []), ...k.getElementsByTagNameNS(_ns, name)]); }
  }
  class DOMParser {
    parseFromString(xml) {
      const wurzel = new Knoten('#doc', null);
      let k = wurzel;
      for (const [, zu, name, leer, text] of xml.replace(/<\?.*?\?>/g, '').matchAll(/<(\/?)([\w:]+)[^>]*?(\/?)>|([^<]+)/g)) {
        if (text !== undefined) { k.eigen += text; continue; }
        if (zu) { k = k.parentNode; continue; }
        const n = new Knoten(name.split(':').pop(), k);
        k.childNodes.push(n);
        if (!leer) k = n;
      }
      return wurzel;
    }
  }
  const { parseZahl, parseCent, lokalZeit } = oberflaechenModul('src/api.ts', ['parseZahl', 'parseCent', 'lokalZeit']);
  const { leseKontoauszug, leseBankdatei } = oberflaechenModul(quelle, ['leseKontoauszug', 'leseBankdatei'], { parseZahl, parseCent, lokalZeit, DOMParser });
  const bytes = (t, art = 'utf8') => new Uint8Array(Buffer.from(t, art));
  const kurz = (u) => [u.datum, u.betrag_ct, u.name, u.iban, u.zweck];
  const lies = (t, art) => { try { return leseKontoauszug(bytes(t, art)).map(kurz); } catch (e) { return e.message; } };
  const EIGEN = 'DE02120300000000202051', EVA = 'DE75512108001245126199', ROHR = 'DE89370400440532013000';
  const miete = ['2026-12-03', 60000, 'Eva Altmann', EVA, 'Miete 12/2026'], rohr = ['2026-12-04', -123456, 'Rohr GmbH', ROHR, 'R-1 Heizung'];

  const dkb = `"Girokonto";"${EIGEN}"\n"Zeitraum:";"01.12.2026 - 24.12.2026"\n"Kontostand vom 24.12.2026:";"1.000,00 €"\n""\n`
    + '"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n'
    + `"05.12.26";"";"Vorgemerkt";"Haus Muster";"Baumarkt";"Karte";"Ausgang";"${ROHR}";"-10,00";"";"";""\n`
    + `"04.12.26";"04.12.26";"Gebucht";"Haus Muster";"Rohr GmbH";"R-1 Heizung";"Ausgang";"${ROHR}";"-1.234,56";"";"";""\n`
    + `"03.12.26";"03.12.26";"Gebucht";"Eva Altmann";"Haus Muster";"Miete 12/2026";"Eingang";"${EVA}";"600,00";"";"";""\n`;
  gleich('F-138 DKB: Betrag statt Umsatztyp, Gegenseite nach Richtung, Vorgemerktes nicht', lies(dkb), [rohr, miete]);
  gleich('F-138 DKB mit Komma als Trenner', lies(dkb.replace(/";"/g, '","')), [rohr, miete]);
  const ing = `Umsatzanzeige;Datei erstellt am: 24.12.2026 10:00\n;Letztes Update: aktuell\n\nIBAN;DE02 1203 0000 0000 2020 51\nKontoname;Girokonto\nBank;ING\nKunde;Haus Muster\nZeitraum;01.12.2026 - 24.12.2026\nSaldo;1.000,00;EUR\n\nSortierung;Datum absteigend\n\n`
    + 'In der CSV-Datei finden Sie alle bereits gebuchten Umsätze. Die vorgemerkten Umsätze werden nicht aufgenommen.\n\nBuchung;Valuta;Auftraggeber/Empfänger;Buchungstext;Verwendungszweck;Saldo;Währung;Betrag;Währung\n'
    + '04.12.2026;04.12.2026;Rohr GmbH;Überweisung;R-1 "Heizung;365,44;EUR;-1.234,56;EUR\n03.12.2026;03.12.2026;Eva Altmann;Gutschrift;Miete 12/2026;1.600,00;EUR;600,00;EUR\n';
  gleich('F-138 ING: Vorspann „Datei erstellt am“, Umlaute in Latin-1, einzelnes Anführungszeichen', lies(ing, 'latin1'),
    [['2026-12-04', -123456, 'Rohr GmbH', '', 'R-1 "Heizung'], ['2026-12-03', 60000, 'Eva Altmann', '', 'Miete 12/2026']]);
  const spkKopf = '"Auftragskonto";"Buchungstag";"Valutadatum";"Buchungstext";"Verwendungszweck";"Glaeubiger ID";"Mandatsreferenz";"Kundenreferenz (End-to-End)";"Sammlerreferenz";"Lastschrift Ursprungsbetrag";"Auslagenersatz Ruecklastschrift";"Beguenstigter/Zahlungspflichtiger";"Kontonummer/IBAN";"BIC (SWIFT-Code)";"Betrag";"Waehrung";"Info"\n';
  const spk = (tag, art, zweck, wer, iban, ct, info = 'Umsatz gebucht') => `"${EIGEN}";"${tag}";"${tag}";"${art}";"${zweck}";"";"";"";"";"";"";"${wer}";"${iban}";"X";"${ct}";"EUR";"${info}"\n`;
  gleich('F-138 Sparkasse: Verwendungszweck statt Buchungstext; Rücklastschrift bleibt erkennbar; Vorgemerktes nicht', lies(spkKopf
    + spk('07.12.26', 'KARTENZAHLUNG', 'offen', 'Baumarkt', ROHR, '-10,00', 'Umsatz vorgemerkt') + spk('05.12.26', 'RUECKLASTSCHRIFT', 'Miete 12/2026', 'Eva Altmann', EVA, '-600,00')
    + spk('03.12.26', 'GUTSCHR. UEBERWEISUNG', 'Miete 12/2026', 'Eva Altmann', EVA, '600,00')), [['2026-12-05', -60000, 'Eva Altmann', EVA, 'RUECKLASTSCHRIFT: Miete 12/2026'], miete]);
  gleich('F-138 Volksbank: der Beteiligte, nicht das eigene Konto', lies('Bezeichnung Auftragskonto;IBAN Auftragskonto;BIC Auftragskonto;Bankname Auftragskonto;Buchungstag;Valutadatum;Name Zahlungsbeteiligter;IBAN Zahlungsbeteiligter;BIC (SWIFT-Code) Zahlungsbeteiligter;Buchungstext;Verwendungszweck;Betrag;Waehrung;Saldo nach Buchung\n'
    + `Giro;${EIGEN};X;Testbank;04.12.2026;04.12.2026;Rohr GmbH;${ROHR};X;Überweisung;R-1 Heizung;-1234,56;EUR;365,44\nGiro;${EIGEN};X;Testbank;03.12.2026;03.12.2026;Eva Altmann;${EVA};X;Gutschrift;Miete 12/2026;600,00;EUR;1600,00\n`), [rohr, miete]);
  gleich('F-138 ältere Volksbank-Datei: Soll und Haben als Buchstabe', lies('"Buchungstag";"Valuta";"Auftraggeber/Zahlungsempfänger";"Empfänger/Zahlungspflichtiger";"Konto-Nr.";"IBAN";"BLZ";"BIC";"Vorgang/Verwendungszweck";"Kundenreferenz";"Währung";"Umsatz";" "\n'
    + `"04.12.2026";"04.12.2026";"Haus Muster";"Rohr GmbH";"";"${ROHR}";"";"X";"R-1\nHeizung";"";"EUR";"1.234,56";"S"\n"03.12.2026";"03.12.2026";"Haus Muster";"Eva Altmann";"";"${EVA}";"";"X";"Miete 12/2026";"";"EUR";"600,00";"H"\n`), [rohr, miete]);
  gleich('F-138 Deutsche Bank: Beträge in Soll und Haben, Umsatzart ist kein Betrag', lies('Umsätze Girokonto;;;\nBuchungstag;Wert;Umsatzart;Begünstigter / Auftraggeber;Verwendungszweck;IBAN / Kontonummer;BIC;Kundenreferenz;Mandatsreferenz;Gläubiger ID;Fremde Gebühren;Betrag;Abweichender Empfänger;Anzahl der Aufträge;Anzahl der Schecks;Soll;Haben;Währung\n'
    + `04.12.2026;04.12.2026;SEPA-Überweisung;Rohr GmbH;R-1 Heizung;${ROHR};X;;;;;;;;;-1.234,56;;EUR\n03.12.2026;03.12.2026;SEPA-Gutschrift;Eva Altmann;Miete 12/2026;${EVA};X;;;;;;;;;;600,00;EUR\nKontostand;24.12.2026;;;365,44;EUR\n`), [rohr, miete]);
  gleich('F-138 N26: englische Spalten, Punkt als Dezimalzeichen', lies(`"Booking Date","Value Date","Partner Name","Partner Iban",Type,"Payment Reference","Account Name","Amount (EUR)","Original Amount","Original Currency","Exchange Rate"\n2026-12-04,2026-12-04,"Rohr GmbH",${ROHR},"Debit Transfer","R-1 Heizung","Hauptkonto",-1234.56,,,\n2026-12-03,2026-12-03,"Eva Altmann",${EVA},"Credit Transfer","Miete 12/2026","Hauptkonto",600.0,,,\n`), [rohr, miete]);
  gleich('F-138 erkannte Spalten, aber nichts lesbar: Meldung statt leerer Liste', /kein Umsatz lesen/.test(lies('Buchungstag;Name;Betrag\n12/03/2026;Eva;600,00\n')), true);
  gleich('F-138 leerer Auszug ist kein Fehler', lies('Buchungstag;Name;Betrag\n'), []);
  // The reference as before the change (values read with 0.39.0): a statement imported then is not booked a second time.
  gleich('F-138 Kennung bleibt: früher eingelesene Umsätze gelten weiter als gebucht', leseKontoauszug(bytes(spkKopf + spk('03.12.26', 'GUTSCHR. UEBERWEISUNG', 'Miete 12/2026', 'Eva Altmann', EVA, '600,00'))).map((u) => u.ref), ['csv:bgadfv']);

  // ---- CAMT ----
  const seite = (rolle, name, iban, neu) => `<${rolle}>${neu ? `<Pty><Nm>${name}</Nm></Pty>` : `<Nm>${name}</Nm>`}</${rolle}><${rolle}Acct><Id><IBAN>${iban}</IBAN></Id></${rolle}Acct>`;
  const eintrag = ({ ct, art, sts = '<Sts><Cd>BOOK</Cd></Sts>', ref, tx, storno = '' }) => `<Ntry><Amt Ccy="EUR">${ct}</Amt><CdtDbtInd>${art}</CdtDbtInd>${storno}${sts}<BookgDt><Dt>2026-12-04</Dt></BookgDt><ValDt><Dt>2026-12-03</Dt></ValDt>${ref ? `<AcctSvcrRef>${ref}</AcctSvcrRef>` : ''}<NtryDtls>${tx}</NtryDtls></Ntry>`;
  const tx = (von, an, zweck, neu = true, betrag = '') => `<TxDtls>${betrag}<RltdPties>${seite('Dbtr', ...von, neu)}${seite('Cdtr', ...an, neu)}</RltdPties><RmtInf><Ustrd>${zweck}</Ustrd></RmtInf></TxDtls>`;
  const camt = (e, k = 'BkToCstmrStmt', s = 'Stmt') => `<?xml version="1.0" encoding="UTF-8"?>\n<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08"><${k}><${s}><Acct><Id><IBAN>${EIGEN}</IBAN></Id></Acct>${e}</${s}></${k}></Document>`;
  const ich = ['Haus Muster', EIGEN], eva = ['Eva Altmann', EVA], ben = ['Ben Brandt', ROHR];
  gleich('E-32 CAMT.053: alte und neue Fassung', lies(camt(eintrag({ ct: '600.00', art: 'CRDT', ref: 'A1', tx: tx(eva, ich, 'Miete 12/2026') }) + eintrag({ ct: '1234.56', art: 'DBIT', ref: 'A2', sts: '<Sts>BOOK</Sts>', tx: tx(ich, ['Rohr GmbH', ROHR], 'R-1 Heizung', false) }))),
    [['2026-12-04', ...miete.slice(1)], rohr]);
  gleich('F-140 CAMT.052: Vorgemerktes wird nicht übernommen', lies(camt(['<Sts>PDNG</Sts>', '<Sts><Cd>PDNG</Cd></Sts>', '<Sts><Cd>BOOK</Cd></Sts>'].map((sts, i) => eintrag({ ct: `${i + 1}.00`, art: 'CRDT', ref: `P${i}`, sts, tx: tx(eva, ich, 'x') })).join(''), 'BkToCstmrAcctRpt', 'Rpt')).map((u) => u[1]), [300]);
  gleich('F-140 CAMT Rückgabe einer Lastschrift: die Mieterin, nicht das eigene Konto', lies(camt(eintrag({ ct: '600.00', art: 'DBIT', ref: 'R1', storno: '<RvslInd>true</RvslInd>', tx: tx(eva, ich, 'Rücklastschrift Miete 12/2026') }))),
    [['2026-12-04', -60000, 'Eva Altmann', EVA, 'Rücklastschrift Miete 12/2026']]);
  const bt = (t) => `<AmtDtls><InstdAmt><Amt Ccy="EUR">1.00</Amt></InstdAmt><TxAmt><Amt Ccy="EUR">${t}</Amt></TxAmt></AmtDtls>`;
  gleich('F-140 CAMT Sammelbuchung: je Zahler eine Zeile mit dem gebuchten Betrag', lies(camt(eintrag({ ct: '1100.00', art: 'CRDT', ref: 'S1', tx: tx(eva, ich, 'Miete A', true, bt('600.00')) + tx(ben, ich, 'Miete B', true, bt('500.00')) }))).map((u) => [u[1], u[2]]), [[60000, 'Eva Altmann'], [50000, 'Ben Brandt']]);

  // ---- MT940 ----
  const mt = (z61, z86) => `:20:STARTUMS\r\n:25:12030000/1234567890\r\n:28C:1/1\r\n:60F:C261130EUR1000,00\r\n:61:${z61}\r\n:86:${z86}\r\n:62F:C261204EUR1600,00\r\n-\r\n`;
  gleich('F-141 MT940: Tag der Buchung, nicht der Wertstellung', lies(mt('2612031204CR600,00NMSCNONREF', `166?00GUTSCHRIFT?20Miete 12/20?2126?30GENODEF1S10?31${EVA}?32Eva Altma?33nn`)), [['2026-12-04', 60000, 'Eva Altmann', EVA, 'Miete 12/2026']]);
  gleich('F-141 MT940 am Jahreswechsel', [lies(mt('2612310102DR5,00NMSCNONREF', '805?20Entgelt'))[0][0], lies(mt('2701021231DR5,00NMSCNONREF', '805?20Entgelt'))[0][0]], ['2027-01-02', '2026-12-31']);

  // ---- ZIP ----
  const { zip } = require('../electron/zip.cjs');
  const tag = (ref, ct) => camt(eintrag({ ct, art: 'CRDT', ref, tx: tx(eva, ich, 'Miete') }));
  const archiv = (d) => leseBankdatei(new Uint8Array(zip(d))).then((l) => l.map((u) => [u.ref, u.betrag_ct]), (e) => e.message);
  gleich('F-139 ZIP der Bank: alle Tage, Doppeltes einmal, Fremdes nicht', await archiv([{ name: '2026-12-04.xml', daten: tag('Z2', '2.00') }, { name: 'c53/2026-12-03.xml', daten: tag('Z1', '1.00') }, { name: 'c53/kopie.xml', daten: tag('Z1', '1.00') }, { name: 'liesmich.pdf', daten: 'x' }]),
    [['camt:Z2', 200], ['camt:Z1', 100]]);
  gleich('F-139 ZIP ohne Auszug und beschädigtes ZIP: verständliche Meldung', [/kein Kontoauszug/.test(await archiv([{ name: 'bild.png', daten: 'x' }])), await leseBankdatei(new Uint8Array(zip([{ name: 'a.xml', daten: tag('Z1', '1.00') }])).slice(0, 80)).catch((e) => /beschädigt/.test(e.message))], [true, true]);
  gleich('F-139 einzelne Datei geht denselben Weg', (await leseBankdatei(bytes(dkb))).length, 2);
}

// ---------- E-32: mailbox and sending against real servers of the test (F-143) ----------
// E-32: a protocol or round that saves itself leaves one entry waiting without a connection, not one for every change.
async function ausgangskorb() {
  let nr = 0;
  const zeilen = new Map(), danach = (wert) => { const a = { result: wert }; queueMicrotask(() => a.onsuccess?.()); return a; };
  const speicher = { add: (e) => { zeilen.set(++nr, { ...e, nr }); return danach(nr); }, put: (e) => { zeilen.set(e.nr, e); return danach(e.nr); },
    delete: (n) => { zeilen.delete(n); return danach(); }, get: (n) => danach(zeilen.get(n)), getAll: () => danach([...zeilen.values()]) };
  const indexedDB = { open: () => danach({ transaction: () => ({ objectStore: () => speicher }) }) };
  const A = oberflaechenModul('src/ausgang.ts', ['ablegen', 'liste', 'senden', 'einrichten'], { indexedDB, schreiben() {}, localStorage: { getItem: () => null }, window: { addEventListener() {} }, setInterval() {} });
  let netz = false;
  const gesendet = [];
  A.einrichten({ benutzer: () => 'anna', aktualisiert() {}, hochladen: async () => ({ id: 1 }),
    rufen: async (fn, args, _k, schluessel) => { if (!netz) throw Object.assign(new Error('offline'), { status: 0 }); gesendet.push([fn, args[0].id ?? args[0], args[0].notiz, schluessel]); return true; } });
  const speichern = (id, notiz, schluessel, fn = 'uebergabeSpeichern') => A.ablegen({ art: 'call', fn, args: [{ id, notiz }], schluessel });
  await speichern(1, 'a', 's1'); await speichern(1, 'ab', 's2'); await speichern(1, 'abc', 's3');
  gleich('E-32 ohne Empfang wartet nur der letzte Stand', (await A.liste()).map((e) => e.args[0].notiz), ['abc']);
  await speichern(2, 'x', 's4'); await A.ablegen({ art: 'upload', blob: {}, name: 'f.jpg', opt: {}, schluessel: 's5' }); await speichern(2, 'xy', 's6'); await speichern(2, 'xyz', 's7');
  await speichern(2, 'Runde', 's8', 'begehungSpeichern'); await speichern(2, 'm', 's9', 'vorgangKommentieren'); await speichern(2, 'n', 's10', 'vorgangKommentieren');
  gleich('E-32 Reihenfolge bleibt: anderes Protokoll, Foto dazwischen, Kommentare', (await A.liste()).map((e) => e.schluessel), ['s3', 's4', 's5', 's7', 's8', 's9', 's10']);
  netz = true; await A.senden();
  gleich('E-32 mit Empfang geht alles in dieser Reihenfolge hinaus, jedes mit eigenem Schlüssel', [gesendet.map((g) => g[3]), (await A.liste()).length], [['s3', 's4', 's7', 's8', 's9', 's10'], 0]);
}

// F-150/F-151: a lease as a form to fill in, read in a process of its own while everything else goes on.
async function formularLesen() {
  const fs = require('fs'), os = require('os'), path = require('path');
  const inhalt = 'BT /F1 12 Tf 50 700 Td (Mietvertrag, Muster fuer Wohnungen zum Ausfuellen) Tj 0 -40 Td (Grundmiete monatlich) Tj 0 -40 Td (Kaution) Tj ET';
  const feld = (name, wert, y) => `<< /Type /Annot /Subtype /Widget /FT /Tx /T (${name}) /V (${wert}) /Rect [250 ${y} 400 ${y + 16}] /DA (/F1 12 Tf 0 g) >>`;
  const obj = ['<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [6 0 R 7 0 R] /DR << /Font << /F1 5 0 R >> >> >> >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R /Annots [6 0 R 7 0 R] >>', `<< /Length ${inhalt.length} >>\nstream\n${inhalt}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', feld('kaution', '1.650,00 EUR', 617), feld('miete', '550,00 EUR', 657)];
  let s = '%PDF-1.4\n';
  const off = obj.map((o, i) => { const at = s.length; s += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; }), x = s.length;
  s += `xref\n0 ${obj.length + 1}\n0000000000 65535 f \n${off.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${obj.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'testlauf-formular-')), datei = path.join(ordner, 'formular.pdf');
  fs.writeFileSync(datei, s, 'latin1');
  const { pdfGetrenntLesen } = require('../electron/pdfprozess.cjs');
  const [seite] = (await pdfGetrenntLesen(datei)).seiten;
  const { stammdatenLesen } = require('../electron/stammdatenlesen.cjs');
  gleich('F-150 ausgefülltes PDF-Formular: Werte stehen neben ihrer Beschriftung', [seite.formular, stammdatenLesen(seite.lage).felder.kaltmiete_ct?.wert, stammdatenLesen(seite.lage).felder.kaution_ct?.wert], [true, 55000, 165000]);
  gleich('F-151 PDF, das sich nicht lesen lässt: Meldung statt Stillstand', await pdfGetrenntLesen(path.join(ordner, 'fehlt.pdf')).then(() => 'gelesen', (e) => /ENOENT/.test(e.message)), true);
  fs.rmSync(ordner, { recursive: true });
}

// F-153: a folder dropped in is opened with everything in it, in the portions the browser hands out.
async function ordnerAblegen() {
  const { ausAblage } = oberflaechenModul('src/dateien.ts', ['ausAblage']);
  const datei = (fullPath) => ({ isFile: true, isDirectory: false, fullPath, file: (ok) => ok({ name: fullPath.split('/').pop() }) });
  const ordner = (fullPath, ...teile) => ({ isFile: false, isDirectory: true, fullPath, createReader: () => ({ readEntries: (ok) => ok(teile.shift() ?? []) }) });
  const d = (l, files) => ({ files, items: l.map((e) => ({ kind: 'file', webkitGetAsEntry: () => e })) });
  const haus = ordner('/Haus', [datei('/Haus/1.pdf'), datei('/Haus/.DS_Store')], [ordner('/Haus/Alt', [datei('/Haus/Alt/2.pdf')])]);
  const r = await ausAblage(d([haus, datei('/3.pdf')], [{ name: 'Haus' }, { name: '3.pdf' }]));
  gleich('F-153 abgelegter Ordner: alle Dateien, auch aus Unterordnern', [r.ordner, r.dateien.map((f) => f.name)], [true, ['1.pdf', '2.pdf', '3.pdf']]);
  gleich('F-153 einzelne Dateien bleiben, wie sie sind', await ausAblage(d([datei('/a.pdf')], [{ name: 'a.pdf' }])), { dateien: [{ name: 'a.pdf' }], ordner: false });
}

// F-152: a file that cannot go through (a folder dropped in, a file moved away, too large) must not hold everything else.
async function ausgangUnlesbar() {
  let nr = 0;
  const zeilen = new Map(), danach = (wert) => { const a = { result: wert }; queueMicrotask(() => a.onsuccess?.()); return a; };
  const speicher = { add: (e) => { zeilen.set(++nr, { ...e, nr }); return danach(nr); }, put: (e) => { zeilen.set(e.nr, e); return danach(e.nr); },
    delete: (n) => { zeilen.delete(n); return danach(); }, get: (n) => danach(zeilen.get(n)), getAll: () => danach([...zeilen.values()]) };
  const merk = new Map();
  const A = oberflaechenModul('src/ausgang.ts', ['ablegen', 'liste', 'senden', 'einrichten', 'verwerfen'], { indexedDB: { open: () => danach({ transaction: () => ({ objectStore: () => speicher }) }) },
    schreiben: (k, v) => merk.set(k, v), localStorage: { getItem: (k) => merk.get(k) ?? null }, window: { addEventListener() {} }, setInterval() {}, Blob });
  const gut = (t) => new Blob([t]), kaputt = { size: 9, arrayBuffer: async () => { throw new Error('NotReadableError'); } };
  const oben = [], gerufen = [];
  let online = true;
  A.einrichten({ benutzer: () => 'anna', aktualisiert() {}, erreichbar: async () => online,
    hochladen: async (b, name) => { if (!online || name === 'kommt-nie.pdf') throw Object.assign(new Error('weg'), { status: 0 }); if (name === 'gross.pdf') throw Object.assign(new Error('Die Datei ist zu groß.'), { status: 413 }); oben.push(name); return { id: oben.length + 100, datei: name }; },
    rufen: async (fn, args) => { gerufen.push([fn, args[0].id ?? args[0]]); return true; } });
  const datei = (name, blob = gut('x')) => A.ablegen({ art: 'upload', blob, name, opt: {}, schluessel: name });
  const ordner = await datei('Ordner', kaputt);
  await datei('gross.pdf'); await datei('a.pdf'); const b = await datei('b.pdf');
  await A.ablegen({ art: 'call', fn: 'dokumentSpeichern', args: [{ id: ordner }], schluessel: 'k1' });
  await A.senden();
  const stand = async () => (await A.liste()).map((e) => [e.name ?? e.fn, e.status]);
  gleich('F-152 unlesbare und zu große Datei halten die übrigen nicht auf', [oben, await stand()], [['a.pdf', 'b.pdf'], [['Ordner', 'fehler'], ['gross.pdf', 'fehler'], ['dokumentSpeichern', 'wartet']]]);
  gleich('F-152 Meldung sagt, was los ist', (await A.liste()).slice(0, 2).map((e) => e.meldung), ['Die Datei ist auf diesem Gerät nicht mehr lesbar. Wähle sie noch einmal aus.', 'Die Datei ist zu groß.']);
  for (const e of await A.liste()) await A.verwerfen(e.nr);
  await A.ablegen({ art: 'call', fn: 'dokumentSpeichern', args: [{ id: b }], schluessel: 'k2' }); await A.senden();
  gleich('F-152 Änderung an einer schon übertragenen Datei trägt deren echte Nummer', gerufen, [['dokumentSpeichern', 102]]);
  await datei('kommt-nie.pdf'); await datei('c.pdf');
  await A.senden(); const nach1 = await stand(); await A.senden(); await A.senden();
  gleich('F-152 Server da, Datei kommt nicht durch: nach drei Versuchen Schluss, die nächste geht gleich', [nach1, await stand(), oben.at(-1)], [[['kommt-nie.pdf', 'wartet']], [['kommt-nie.pdf', 'fehler']], 'c.pdf']);
  for (const e of await A.liste()) await A.verwerfen(e.nr);
  online = false; await datei('d.pdf'); for (let i = 0; i < 5; i++) await A.senden();
  gleich('F-152 ohne Server wartet die Datei weiter, ohne Fehler', await stand(), [['d.pdf', 'wartet']]);
}

async function postfach() {
  const fs = require('node:fs'), path = require('node:path');
  const { imapServer, smtpServer } = require('./mailserver.cjs');
  const auf = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));
  const meldung = (p) => p.then((x) => x, (e) => e.message);
  // imapflow itself: belegeingang() puts a mock in its place and takes it back; a fresh module makes sure.
  delete require.cache[require.resolve('../electron/eingang.cjs')];
  const pdf = Buffer.from(`%PDF-1.4 erfunden ${'x'.repeat(90_000)}`);
  const b64 = pdf.toString('base64').replace(/.{76}/g, '$&\r\n');
  const adr = '(("=?utf-8?Q?M=C3=BCller_Haustechnik?=" NIL "rechnung" "mueller.example"))';
  const anhang = (name) => `("APPLICATION" "PDF" NIL NIL NIL "BASE64" ${b64.length} NIL ("ATTACHMENT" ${name}) NIL NIL)`;
  const teil = { mime: 'Content-Type: application/pdf\r\nContent-Transfer-Encoding: base64\r\n\r\n', body: b64 };
  const imap = imapServer({ passwort: 'richtig', mails: [{ uid: 5,
    envelope: `("Thu, 24 Dec 2026 09:00:00 +0100" "=?iso-8859-1?Q?Rechnung_f=FCr_Dezember?=" ${[adr, adr, adr, adr].join(' ')} NIL NIL NIL "<1@x>")`,
    struktur: `(("TEXT" "PLAIN" ("CHARSET" "iso-8859-1") NIL NIL "QUOTED-PRINTABLE" 40 1 NIL NIL NIL NIL)${anhang('("FILENAME" "=?utf-8?Q?Rechnung_M=C3=BCller=2Epdf?=")')}${anhang(`("FILENAME*" "utf-8''Pr%C3%BCfung.pdf")`)} "MIXED" ("BOUNDARY" "b") NIL NIL NIL)`,
    teile: { 1: { mime: 'Content-Type: text/plain; charset=iso-8859-1\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n', body: 'Sch=F6ne Gr=FC=DFe,\r\nanbei die Rech=\r\nnung.' }, 2: teil, 3: teil } }] });
  const e = { mail_server: '127.0.0.1', mail_port: String(await auf(imap)), mail_ssl: '0', mail_benutzer: 't' };
  let pw = 'richtig';
  const da = [], gespeichert = [];
  const ein = require('../electron/eingang.cjs')({ melden: () => {}, passwort: { lesen: () => pw },
    db: { einstellungen: () => ({ ...e }), setzeEinstellungen: (x) => Object.assign(e, x), dokumentSpeichern: (d) => gespeichert.push(d) },
    importieren: (l) => l.map((p) => { da.push([path.basename(p), fs.readFileSync(p).equals(pdf)]); return { id: da.length, name: path.basename(p) }; }) });
  gleich('E-32 Postfach: Verbindung prüfen', await meldung(ein.mailTesten()), 'Verbindung erfolgreich: 1 Nachricht in „INBOX“.');
  await ein.mailAbrufen();
  gleich('E-32 Postfach: Anhänge vollständig, Umlaute im Namen', da.map(([n, g]) => [/(Rechnung Müller|Prüfung)\.pdf$/.exec(n)?.[0], g]), [['Rechnung Müller.pdf', true], ['Prüfung.pdf', true]]);
  gleich('E-32 Postfach: Absender, Betreff und Text in Latin-1', [gespeichert[0]?.mail?.name, gespeichert[0]?.mail?.betreff, gespeichert[0]?.mail?.text], ['Müller Haustechnik', 'Rechnung für Dezember', 'Schöne Grüße,\r\nanbei die Rechnung.']);
  await ein.mailAbrufen();
  gleich('E-32 Postfach: dieselbe Mail kommt nicht zweimal', da.length, 2);
  pw = 'falsch';
  gleich('F-143 Postfach: falsches Passwort', /Anmeldung abgelehnt.*Dokumenteneingang.*App-Passwort/.test(await meldung(ein.mailTesten())), true);
  await meldung(ein.mailAbrufen());
  gleich('F-143 … auch als gemerkter Fehler des Abrufs, ohne das Passwort', [/Anmeldung abgelehnt/.test(e.mail_letzter_fehler), e.mail_letzter_fehler.includes('falsch')], [true, false]);
  pw = 'richtig'; e.mail_ordner = 'Belege';
  gleich('F-143 Postfach: Ordner fehlt', [await meldung(ein.mailTesten()), await meldung(ein.mailAbrufen())].map((x) => /^Den Ordner „Belege“ gibt es im Postfach nicht/.test(x)), [true, true]);
  e.mail_ordner = ''; e.mail_ssl = '1';
  gleich('F-143 Postfach: Verschlüsselung passt nicht', /Verschlüsselung und Port passen/.test(await meldung(ein.mailTesten())), true);
  e.mail_ssl = '0'; e.mail_port = '1';
  gleich('F-143 Postfach: Server antwortet nicht', /antwortet nicht/.test(await meldung(ein.mailTesten())), true);
  imap.close();

  const s = { smtp_server: '127.0.0.1', smtp_ssl: 'kein', smtp_benutzer: 'ich', smtp_absender: 'Verwaltung Süd <info@example.org>' };
  const raus = require('../server/versand.cjs')({ db: () => ({ einstellungen: () => s }), passwort: { lesen: () => 'geheim-123' }, dokumentOrdner: () => '', importieren: () => [] });
  const mit = async (o, ssl = 'kein') => {
    const server = smtpServer(o);
    Object.assign(s, { smtp_port: String(await auf(server)), smtp_ssl: ssl });
    const r = await meldung(raus.systemMail({ an: 'mia@example.org', betreff: 'Prüfung', text: 'Schöne Grüße' }));
    server.close();
    return r;
  };
  const AUTH = ['AUTH PLAIN'], post = [];
  gleich('E-32 Versand mit Anmeldung', [await mit({ faehig: AUTH, empfangen: post }), post.length, /Subject: =\?UTF-8\?/i.test(post[0] ?? '')], [undefined, 1, true]);
  const falschesPw = await mit({ faehig: AUTH, antwort: { AUTH: '535 5.7.8 Authentication failed' } });
  gleich('F-143 Versand: falsches Passwort', [/Anmeldung abgelehnt.*E-Mail-Versand/.test(falschesPw), falschesPw.includes('geheim')], [true, false]);
  gleich('F-143 Versand: Adresse abgelehnt', /Empfängeradresse abgelehnt.*User unknown/.test(await mit({ faehig: AUTH, antwort: { 'RCPT TO': '550 5.1.1 User unknown' } })), true);
  {
    // Two recipients, one refused: the archive names only the one who got it.
    const server = smtpServer({ faehig: AUTH, antwort: { 'RCPT TO:<WEG@': '550 5.1.1 User unknown' } });
    Object.assign(s, { smtp_port: String(await auf(server)), smtp_ssl: 'kein' });
    let eintrag = null;
    const r = await require('../server/versand.cjs')({ db: () => ({ einstellungen: () => s, dokumentSpeichern: (d) => { eintrag = d; } }), passwort: { lesen: () => 'x' }, dokumentOrdner: () => '', importieren: () => [{ id: 7 }] })
      .senden({ an: 'mia@example.org, weg@example.org', betreff: 'Test', text: 'x' });
    server.close();
    gleich('F-144 Versand: ein Empfänger von zweien abgelehnt', [r.an, r.abgelehnt, eintrag.zusammenfassung], ['mia@example.org', ['weg@example.org'], 'Gesendet an mia@example.org. Vom Mailserver abgelehnt: weg@example.org.']);
  }
  gleich('F-143 Versand: Absender abgelehnt', /Absender.*abgelehnt/.test(await mit({ faehig: AUTH, antwort: { 'MAIL FROM': '553 5.7.1 Sender address rejected' } })), true);
  gleich('F-143 Versand: Nachricht zu groß', /zu groß/.test(await mit({ faehig: AUTH, antwort: { DATA: '552 5.3.4 Message size exceeds limit' } })), true);
  gleich('F-143 Versand: Server ohne STARTTLS', /verschlüsselte Verbindung abgelehnt/.test(await mit({ faehig: AUTH }, 'starttls')), true);
  gleich('F-143 Versand: SSL am falschen Port', /Verschlüsselung und Port passen/.test(await mit({ faehig: AUTH }, 'ssl')), true);
}

// ---------- E-38: the assistant for new houses and units ----------
{
  const ortszeit = require('../electron/zeit.cjs');
  const r = open(':memory:');
  const t = api(r);
  t.setzeEinstellungen({ bundesland: 'BE', auto_soll_ab: '2020-01' }); // charging was switched on long before the take-over
  const J = Number(ortszeit.heute().slice(0, 4)), M = Number(ortszeit.heute().slice(5, 7)), S = `${J}-01-01`;
  const soll = (typ, v) => r.prepare(`SELECT b.monat, sum(b.betrag_ct) AS s FROM buchungen b WHERE b.soll_id = ? AND b.art = 'soll' GROUP BY b.monat ORDER BY b.monat`).all(t.kontoVon(typ, v).id);
  const saldo = (ob, nr) => r.prepare(`SELECT coalesce(sum(CASE WHEN b.soll_id = k.id THEN b.betrag_ct ELSE -b.betrag_ct END), 0) AS s FROM konten k LEFT JOIN buchungen b ON k.id IN (b.soll_id, b.haben_id) WHERE k.objekt_id = ? AND k.nr = ?`).get(ob, nr).s;
  const vertrag = (e) => r.prepare('SELECT * FROM mietverhaeltnisse WHERE einheit_id = ?').get(e);
  const brief = Number(r.prepare(`INSERT INTO dokumente (datei, name, titel, status) VALUES ('mietvertrag-test.pdf', 'mietvertrag-test.pdf', 'Mietvertrag', 'postfach')`).run().lastInsertRowid);

  const x = {
    objekt: { bezeichnung: 'Birkenweg 4', art: 'miete', strasse: 'Birkenweg 4', plz: '10115', ort: 'Berlin' }, bestand: true, stichtag: S, kontostand_ct: 512345,
    einheiten: [
      { bezeichnung: 'EG links', art: 'Wohnung', wohnflaeche: 60, nutzung: 'mieter', person: { anrede: 'Frau', vorname: 'Mia', nachname: 'Muster' },
        vertrag: { beginn: '2019-05-01', kaltmiete_ct: 60000, bk_vz_ct: 15000, kaution_ct: 165000 }, erhoehung: { ab: `${J - 2}-03-01`, vorher_ct: 55000 }, kaution: { gezahlt_ct: 165000, datum: '2019-05-01' }, rueckstand_ct: 20000 },
      { bezeichnung: 'EG rechts', art: 'Wohnung', wohnflaeche: 55, nutzung: 'mieter', person: { vorname: 'Ole', nachname: 'Probe' }, vertrag: { beginn: '2021-02-01', kaltmiete_ct: 50000, bk_vz_ct: 10000 }, rueckstand_ct: -5000 },
      { bezeichnung: 'OG', art: 'Wohnung', nutzung: 'mieter', person: { firma: 'Test GmbH' }, vertrag: { beginn: `${J - 1}-11-01`, kaltmiete_ct: 70000 }, alles: true, rueckstand_ct: 99900 },
      { bezeichnung: 'Garage', art: 'Garage', nutzung: 'mieter', person: { anrede: 'Frau', vorname: 'Mia', nachname: 'Muster' }, vertrag: { beginn: '2019-05-01', sonstiges_ct: 5000 } },
      { bezeichnung: 'DG', art: 'Wohnung', wohnflaeche: 40, nutzung: 'leer' },
    ],
    zaehler: [{ einheit: 0, art: 'kaltwasser', nummer: 'KW-1', stand: 123.4 }, { einheit: null, art: 'strom', nummer: 'ST-1' }],
    versicherungen: [{ art: 'Wohngebäude', gesellschaft: 'Test-Versicherung', beitrag_ct: 120000 }],
    darlehen: [{ bank: 'Testbank', betrag_ct: 10000000, zinssatz: 2, rate_ct: 50000, erste_rate: `${J}-01-30` }],
    dokumente: [{ id: brief, einheit: 0, typ: 'Mietvertrag' }],
  };
  const e = t.anlegenSpeichern(x), ob = e.objekt_id;
  const [v1, v2, v3, v4] = e.einheiten.slice(0, 4).map(vertrag);
  gleich('E-38 Bestand: 5 Einheiten, 4 Verträge, Nummern der Reihe nach', [e.einheiten.length, e.vertraege, t.einheiten(ob).map((y) => y.nr)], [5, 4, [1, 2, 3, 4, 5]]);
  gleich('E-38 Bestand: gebucht wird erst ab dem Stichtag, auch wenn die Automatik älter ist', [soll('miete', v1.id)[0].monat, soll('miete', v1.id).length], [`${J}-01`, M]);
  gleich('E-38 Bestand: aktuelle Miete im Soll', soll('miete', v1.id)[0].s, 75000);
  gleich('E-38 letzte Erhöhung als eigene Anpassung, Vertrag behält die Miete davor', [v1.kaltmiete_ct, t.betraege('miete', v1.id, S).kaltmiete_ct], [55000, 60000]);
  gleich('E-38 alle Zahlungen liegen vor: ab Vertragsbeginn gebucht, kein Übertrag', [soll('miete', v3.id)[0].monat, soll('miete', v3.id).length, t.kontoVon('miete', v3.id) && saldo(ob, t.kontoVon('miete', v3.id).nr)], [`${J - 1}-11`, M + 2, 70000 * (M + 2)]);
  gleich('E-38 Rückstand und Guthaben als Anfangsstand', [saldo(ob, t.kontoVon('miete', v1.id).nr) - 75000 * M, saldo(ob, t.kontoVon('miete', v2.id).nr) - 60000 * M], [20000, -5000]);
  const op = t.offenePosten(ob).find((y) => y.konto.id === t.kontoVon('miete', v1.id).id);
  gleich('E-38 der Rückstand steht bei den offenen Posten', !!op && JSON.stringify(op).includes('Rückstand bei Übernahme'), true);
  gleich('E-38 Hauskonto: Anfangsstand am Tag vor der ersten Buchung', [saldo(ob, 1200), r.prepare(`SELECT datum FROM buchungen WHERE text = 'Anfangsstand Hauskonto'`).get().datum], [512345, `${J - 1}-10-31`]);
  gleich('E-38 Anfangsstände sind weder Einnahme noch Kosten', r.prepare(`SELECT count(*) AS n FROM buchungen b JOIN konten s ON s.id = b.soll_id JOIN konten h ON h.id = b.haben_id WHERE b.beleg = 'AB' AND (s.klasse IN ('kosten', 'einnahme') OR h.klasse IN ('kosten', 'einnahme'))`).get().n, 0);
  gleich('E-38 Kaution eingegangen', r.prepare('SELECT b.betrag_ct, b.datum FROM kautionsbewegungen b JOIN kautionen k ON k.id = b.kaution_id WHERE k.vertrag_id = ?').get(v1.id), { betrag_ct: 165000, datum: '2019-05-01' });
  gleich('E-38 dieselbe Mieterin für Wohnung und Garage ist eine Person', [v1.person_id === v4.person_id, r.prepare('SELECT count(*) AS n FROM personen').get().n], [true, 3]);
  gleich('E-38 Zähler mit Stand am Stichtag', r.prepare('SELECT z.nummer, z.einheit, s.stand, s.datum FROM zaehler z LEFT JOIN zaehlerstaende s ON s.zaehler_id = z.id WHERE z.objekt_id = ? ORDER BY z.id').all(ob),
    [{ nummer: 'KW-1', einheit: 'm³', stand: 123.4, datum: S }, { nummer: 'ST-1', einheit: 'kWh', stand: null, datum: null }]);
  gleich('E-38 Versicherung und Darlehen am Haus', [t.liste('versicherungen').length, t.darlehenListe(ob).length], [1, 1]);
  gleich('E-38 der Mietvertrag ist bei Einheit und Mieterin abgelegt', (({ status, typ, objekt_id, einheit_id, person_id }) => [status, typ, objekt_id, einheit_id, person_id])(t.dokument(brief)), ['abgelegt', 'Mietvertrag', ob, e.einheiten[0], v1.person_id]);

  // A later change of the contract, the hourly run and the check report respect the cut-off date.
  t.save('mietverhaeltnisse', { id: v1.id, bk_vz_ct: 16000 });
  t.automatikLauf();
  gleich('E-38 auch nach Änderung und stündlichem Lauf keine Sollstellung vor dem Stichtag', soll('miete', v1.id).map((y) => y.monat)[0], `${J}-01`);
  gleich('E-38 Prüfbericht vermisst keine Monate vor dem Stichtag', t.pruefbericht().punkte.filter((p) => /Sollstellung/.test(p.text) && /20(19|2[0-4])/.test(p.text)).map((p) => p.text), []);

  // What is missing, as a list and as tasks.
  const offen = () => t.einrichtungStand(ob).offen.map((f) => f.key);
  gleich('E-38 Fehlt noch: was nicht eingegeben wurde', offen(), ['konto', 'baujahr', 'kauf', 'nk', 'flaeche', 'erhoehung', 'kontakt', 'mietvertrag']);
  gleich('E-38 Fehlt noch: führt zur Einheit', t.einrichtungStand(ob).offen.find((f) => f.key === 'flaeche').links, [{ text: 'OG', ziel: { einheit: e.einheiten[2] } }]);
  gleich('E-38 Aufgaben mit Termin, nicht doppelt', [t.einrichtungAufgaben(ob, ['baujahr', 'flaeche', 'kontakt']), t.einrichtungAufgaben(ob, ['baujahr', 'flaeche'])], [3, 0]);
  const aufgabe = (titel) => r.prepare('SELECT status, faellig FROM vorgaenge WHERE objekt_id = ? AND titel LIKE ?').get(ob, `${titel}%`);
  gleich('E-38 die Aufgabe hat einen Termin', [aufgabe('Baujahr').status, aufgabe('Baujahr').faellig > ortszeit.heute()], ['offen', true]);
  t.save('objekte', { id: ob, baujahr: 1965 });
  t.automatikLauf();
  gleich('E-38 nachgetragen: Aufgabe ist erledigt, Eintrag ist weg', [aufgabe('Baujahr').status, aufgabe('Wohnfläche').status, offen().includes('baujahr')], ['erledigt', 'offen', false]);
  t.einrichtungEntfaellt(ob, 'kontakt');
  gleich('E-38 „Trifft nicht zu“ schließt auch die Aufgabe', [offen().includes('kontakt'), aufgabe('E-Mail').status, t.einrichtungStand(ob).entfaellt], [false, 'erledigt', 1]);
  t.einrichtungEntfaellt(ob, null);
  gleich('E-38 Ausgeblendetes lässt sich zurückholen', offen().includes('kontakt'), true);

  // Service charges settled before Mietshaus.
  const { nkFaellig } = require('../electron/buchhaltung.cjs');
  const g = (sql, ...p) => r.prepare(sql).get(...p);
  t.save('objekte', { id: ob, nk_abgerechnet_bis: `${J - 1}-12-31` });
  gleich('E-38 abgerechnet bis: die nächste Abrechnung ist das Jahr danach', nkFaellig(g, ob, `${J + 1}-02-01`)?.von ?? null, `${J}-01-01`);

  // Units added to the house later.
  const n = t.anlegenSpeichern({ objekt_id: ob, bestand: false, einheiten: [{ bezeichnung: 'Stellplatz 1', art: 'Stellplatz', nutzung: 'leer' }] });
  gleich('E-38 Einheit in bestehendem Haus: Nummer läuft weiter, kein zweites Haus', [t.einheiten(ob).at(-1).nr, n.objekt_id, t.liste('objekte').length], [6, ob, 1]);

  // Nothing is half saved.
  const vorher = [t.liste('objekte').length, r.prepare('SELECT count(*) AS n FROM personen').get().n];
  const kaputt = (y) => fehlerVon(() => t.anlegenSpeichern({ ...x, dokumente: [], ...y }));
  gleich('E-38 Mieter ohne Beginn: verständliche Meldung', kaputt({ einheiten: [x.einheiten[0], { bezeichnung: 'X', nutzung: 'mieter', person: { nachname: 'Neu' }, vertrag: {} }] }), 'X: Bitte den Beginn eintragen.');
  gleich('E-38 Stichtag in der Zukunft', /Zukunft/.test(kaputt({ stichtag: `${J + 1}-02-01` })), true);
  gleich('E-38 Haus ohne Namen', /Namen/.test(kaputt({ objekt: { art: 'miete' } })), true);
  gleich('E-38 nach einem Fehler bleibt nichts zurück', [t.liste('objekte').length, r.prepare('SELECT count(*) AS n FROM personen').get().n], vorher);

  // A new house: no cut-off date, charged from the start of the contract.
  const neu = t.anlegenSpeichern({ objekt: { bezeichnung: 'Neubau 1', art: 'miete' }, bestand: false, einheiten: [{ bezeichnung: 'W1', nutzung: 'mieter', person: { nachname: 'Neumann' }, vertrag: { beginn: S, kaltmiete_ct: 80000 } }] });
  gleich('E-38 neues Haus: ab Vertragsbeginn, ohne Stichtag', [soll('miete', vertrag(neu.einheiten[0]).id).length, vertrag(neu.einheiten[0]).soll_ab, neu.offen.some((f) => f.key === 'kontostand')], [M, null, false]);

  // Locked books.
  t.setzeEinstellungen({ festgeschrieben_bis: `${J - 1}-12-31` });
  const fest = t.anlegenSpeichern({ ...x, dokumente: [], objekt: { ...x.objekt, bezeichnung: 'Fest' } });
  gleich('E-38 festgeschriebenes Vorjahr: Anfangsstand am Stichtag, alles andere ab dann', [r.prepare(`SELECT DISTINCT datum FROM buchungen WHERE objekt_id = ? AND beleg = 'AB'`).all(fest.objekt_id).map((y) => y.datum), fest.hinweise.length, soll('miete', vertrag(fest.einheiten[2]).id)[0].monat], [[S], 1, `${J}-01`]);
  gleich('E-38 Stichtag im festgeschriebenen Zeitraum', /festgeschrieben/.test(kaputt({ stichtag: `${J - 1}-06-01` })), true);

  // Community of owners: reserve, monthly contributions, and its own world.
  const w = t.anlegenSpeichern({ objekt: { bezeichnung: 'WEG Birke', art: 'weg' }, bestand: true, stichtag: S, kontostand_ct: 100000, ruecklage_ct: 2500000,
    einheiten: [{ bezeichnung: 'WE 1', mea: 500, nutzung: 'eigentuemer', person: { nachname: 'Eigen' }, vertrag: { beginn: '2018-01-01', hausgeld_ct: 30000, ruecklage_ct: 5000 }, rueckstand_ct: 7000 }] });
  gleich('E-38 WEG: Rücklage auf Bankkonto und als Rücklage', [saldo(w.objekt_id, 1210), saldo(w.objekt_id, 30000)], [2500000, -2500000]);
  const ev = r.prepare('SELECT * FROM eigentum WHERE einheit_id = ?').get(w.einheiten[0]);
  gleich('E-38 WEG: Hausgeld ab dem Stichtag, Rückstand dazu', [soll('weg', ev.id).length, soll('weg', ev.id)[0].monat], [M, `${J}-01`]);
  gleich('E-38 WEG: ein Mieter gehört nicht in die WEG', /Eigentümer/.test(fehlerVon(() => t.anlegenSpeichern({ objekt_id: w.objekt_id, einheiten: [{ bezeichnung: 'WE 2', nutzung: 'mieter', person: { nachname: 'A' }, vertrag: { beginn: S } }] }))), true);
  gleich('E-38 WEG: fehlende Angaben der WEG', ['verwalter', 'mea', 'ruecklage'].map((k) => w.offen.some((f) => f.key === k)), [true, false, false]);
  const nochmal = fehlerVon(() => t.anfangsstandBuchen(w.objekt_id, 'giro', S, 5));
  gleich('E-38 Anfangsstand nur einmal', /schon ein Anfangsstand/.test(nochmal), true);

  kontextSetzen(r, { welt: 'privat', begrenzt: 'privat' });
  gleich('E-38 Zugang nur zu Privat: nichts an der WEG', ['einrichtungStand', 'einrichtungAufgaben', 'einrichtungEntfaellt', 'anfangsstandBuchen'].map((f) => fehlerVon(() => t[f](w.objekt_id, 'giro', S, 1)) !== 'kein Fehler'), [true, true, true, true]);
  gleich('E-38 … auch keine Einheit in der WEG und keine neue WEG', [{ objekt_id: w.objekt_id }, { objekt: { bezeichnung: 'WEG 2', art: 'weg' } }].map((y) => fehlerVon(() => t.anlegenSpeichern({ ...y, einheiten: [{ bezeichnung: 'WE 9', nutzung: 'leer' }] })) !== 'kein Fehler'), [true, true]);
  kontextSetzen(r, { welt: null, begrenzt: null });
}

// ---------- E-38: values out of leases, deeds, policies, loans and WEG papers (all texts invented) ----------
{
  const { stammdatenLesen } = require('../electron/stammdatenlesen.cjs');
  const werte = (text, art) => { const x = stammdatenLesen(text, art); return { ...Object.fromEntries(Object.entries(x.felder).map(([k, v]) => [k, v.wert])), unterlage: x.art }; };
  const miete = `Mietvertrag für Wohnraum

zwischen
Herrn Paul Beispiel, Gartenstraße 9, 10115 Berlin
- nachfolgend Vermieter genannt -
und
Frau Mia Muster und Herrn Jan Muster, zurzeit Altweg 3, 20095 Hamburg
- nachfolgend Mieter genannt -

§ 1 Mieträume
Vermietet wird die Wohnung im Hause Birkenweg 4, 10115 Berlin, 2. Obergeschoss links,
bestehend aus 3 Zimmern, Küche, Bad. Die Wohnfläche beträgt ca. 72,50 m².
§ 2 Mietzeit
Das Mietverhältnis beginnt am 01.05.2019 und läuft auf unbestimmte Zeit.
§ 3 Miete
Die Grundmiete beträgt monatlich 1.050,00 EUR
Vorauszahlung auf die Betriebskosten 160,00 EUR
Vorauszahlung auf Heizkosten und Warmwasser 95,00 EUR
Stellplatzmiete 40,00 EUR
\f§ 7 Kaution
Der Mieter leistet eine Kaution in Höhe von drei Monatsmieten,
das sind 3.150,00 EUR, zahlbar in drei Raten.
Die Wohnung wird von 2 Personen bewohnt.`;
  gleich('E-38 Mietvertrag gelesen', werte(miete), { strasse: 'Birkenweg 4', plz: '10115', ort: 'Berlin', bezeichnung: '2. Obergeschoss links', wohnflaeche: 72.5, zimmer: 3,
    person: { anrede: 'Frau', vorname: 'Mia', nachname: 'Muster' }, person2: { anrede: 'Herr', vorname: 'Jan', nachname: 'Muster' }, beginn: '2019-05-01',
    kaltmiete_ct: 105000, hk_vz_ct: 9500, bk_vz_ct: 16000, sonstiges_ct: 4000, kaution_ct: 315000, personen_anzahl: 2, unterlage: 'mietvertrag' });
  gleich('E-38 Fundstelle: Seite, Zeile und Wort', stammdatenLesen(miete).felder.kaution_ct.ort, { seite: 2, zeile: 'das sind 3.150,00 EUR, zahlbar in drei Raten.', wort: '3.150,00 EUR' });
  gleich('E-38 Mietvertrag als Formular (Beschriftung und Wert getrennt)', werte(`WOHNUNGSMIETVERTRAG
Vermieter: Beispiel Haus GmbH
Mieter: Ole Probe
Mietobjekt: Lindenstr. 12, 50667 Köln
Lage: EG rechts
Wohnfläche: 55 qm
Mietbeginn
1. Februar 2021
Nettokaltmiete: 500,00 €
Nebenkosten: 100 €
Kaution: 1.500 €
Der Verbraucherpreisindex wird vereinbart.`), { strasse: 'Lindenstr. 12', plz: '50667', ort: 'Köln', bezeichnung: 'EG rechts', wohnflaeche: 55, person: { vorname: 'Ole', nachname: 'Probe' }, beginn: '2021-02-01',
    kaltmiete_ct: 50000, bk_vz_ct: 10000, kaution_ct: 150000, unterlage: 'mietvertrag' });
  gleich('E-38 Indexmiete wird gemeldet, nicht geraten', /Indexmiete/.test(stammdatenLesen('Mietvertrag\nEs gilt der Verbraucherpreisindex').hinweise[0]), true);
  gleich('E-38 Kaufvertrag gelesen', werte(`Grundstückskaufvertrag
UR-Nr. 123/2026 des Notars Dr. Test
Kaufgegenstand ist das Grundstück
Birkenweg 4, 10115 Berlin, bebaut mit einem Mehrfamilienhaus, Baujahr 1965.
Der Kaufpreis beträgt 1.250.000,00 EUR.
Der Gebäudeanteil beträgt 75 %.
Besitz, Nutzen und Lasten gehen am 01.07.2026 auf den Käufer über.`), { strasse: 'Birkenweg 4', plz: '10115', ort: 'Berlin', kaufpreis_ct: 125000000, kaufdatum: '2026-07-01', gebaeudeanteil: 75, baujahr: 1965, unterlage: 'kauf' });
  gleich('E-38 Versicherungsschein gelesen', werte(`Muster Versicherung AG
Versicherungsschein zur Wohngebäudeversicherung
Versicherungsschein-Nr.: WG 123.456-78
Versicherungsort: Birkenweg 4, 10115 Berlin
Jahresbeitrag inkl. Versicherungsteuer 1.234,56 EUR
Hauptfälligkeit 01.01.2027
Ablauf 01.01.2028`), { art: 'Wohngebäude', gesellschaft: 'Muster Versicherung AG', police: 'WG 123.456-78', beitrag_ct: 123456, faellig: '2027-01-01', ablauf: '2028-01-01', strasse: 'Birkenweg 4', plz: '10115', ort: 'Berlin', unterlage: 'versicherung' });
  gleich('E-38 Darlehensvertrag gelesen', werte(`Volksbank Musterstadt eG
Immobiliar-Darlehensvertrag
Darlehensnummer: 4711 0815 01
Nennbetrag des Darlehens: 800.000,00 EUR
Gebundener Sollzinssatz 3,45 % p. a.
Effektiver Jahreszins 3,51 %
Anfängliche Tilgung 2,00 %
Monatliche Rate 3.633,33 EUR
Erste Rate am 30.08.2026
Sollzinsbindung bis 30.07.2036`), { bank: 'Volksbank Musterstadt eG', vertragsnr: '4711 0815 01', betrag_ct: 80000000, zinssatz: 3.45, rate_ct: 363333, tilgung_satz: 2, erste_rate: '2026-08-30', zinsbindung_bis: '2036-07-30', unterlage: 'darlehen' });
  const plan = stammdatenLesen(`Wirtschaftsplan 2026
WEG Birkenweg 4, 10115 Berlin
Einheit   MEA   Fläche   Hausgeld   davon Rücklage
WE 1   Eigen   125/1.000   72,50 m²   310,00   45,00
WE 2   Muster   98,5/1.000   58,00 m²   255,50   35,10
Garage 1   10/1.000   25,00
Stand der Erhaltungsrücklage 48.500,00 EUR`);
  gleich('E-38 Wirtschaftsplan: alle Einheiten der Tabelle', plan.einheiten.map(({ ort, ...e }) => e), [{ bezeichnung: 'WE 1', mea: 125, wohnflaeche: 72.5, hausgeld_ct: 31000, ruecklage_ct: 4500 },
    { bezeichnung: 'WE 2', mea: 98.5, wohnflaeche: 58, hausgeld_ct: 25550, ruecklage_ct: 3510 }, { bezeichnung: 'Garage 1', mea: 10, hausgeld_ct: 2500 }]);
  gleich('E-38 Wirtschaftsplan: Rücklage und Anschrift', [plan.art, plan.felder.ruecklage_stand_ct?.wert, plan.felder.strasse?.wert], ['weg', 4850000, 'Birkenweg 4']);
  gleich('E-38 eine Rechnung ist keine dieser Unterlagen', stammdatenLesen('Rechnung Nr. 12\nMüller Haustechnik GmbH\nGesamtbetrag 119,00 EUR\nReparatur Wohnung Mieter Muster').art, null);
  gleich('E-38 leerer oder kaputter Text', [stammdatenLesen(null).art, stammdatenLesen('', 'mietvertrag').felder, stammdatenLesen('Mietvertrag\n'.repeat(20000)).art], [null, {}, 'mietvertrag']);
}

// ---------- F-154: contracts in the inbox are not read like invoices ----------
{
  const r = open(':memory:'), t = api(r), alle = require('./testdaten/unterlagen.cjs');
  const lies = (text) => { const { id } = t.dokumentNeu({ titel: 'x', name: 'x.pdf', datei: `${Math.random()}.pdf`, groesse: 1 }); t.analyseSpeichern(id, text, 1, false); const d = t.dokument(id); return [d.typ, d.betrag_ct, d.absender, d.rechnungsnr, d.faellig, d.iban]; };
  const text = (n) => alle.find((x) => x.n.startsWith(n)).t;
  gleich('F-154 Mietvertrag im Postfach: weder Betrag noch Absender geraten', lies(text('Formular Verband')), ['Mietvertrag', null, null, null, null, null]);
  gleich('F-154 Kaufvertrag: der Kaufpreis', lies(text('K1')).slice(0, 3), ['Vertrag', 24500000, null]);
  gleich('F-154 Versicherungsschein: Gesellschaft, Beitrag und Nummer', lies(text('V1')).slice(0, 4), ['Versicherung', 94468, 'Test Versicherungen AG', 'GEB-88 1234 567']);
  gleich('F-154 Darlehen: Bank und Vertragsnummer, kein Rechnungsbetrag', lies(text('D1')).slice(0, 4), ['Vertrag', null, 'Sparkasse Musterland', '600 123 4567']);
  gleich('F-154 eine Rechnung bleibt eine Rechnung', lies('Muster Haustechnik GmbH\nRechnung Nr. 4711\nWartung in der Wohnung Mieter Muster\nGesamtbetrag 119,00 EUR').slice(0, 4), ['Rechnung', 11900, 'Muster Haustechnik GmbH', '4711']);
}

// ---------- F-150: 28 invented papers in the layouts in use; rather empty than wrong ----------
{
  const { stammdatenLesen } = require('../electron/stammdatenlesen.cjs');
  const falschGelesen = [], leer = [], falscheArt = [];
  let n = 0;
  for (const d of require('./testdaten/unterlagen.cjs')) {
    const x = stammdatenLesen(d.t, d.art ? null : 'mietvertrag');
    if (d.art && x.art !== d.art) falscheArt.push(d.n);
    for (const [k, soll] of Object.entries(d.s)) {
      n++;
      const f = x.felder[k], w = f?.wert ?? null, ist = w && typeof w === 'object' ? w.firma ?? `${w.vorname} ${w.nachname}`.trim() : w;
      if (soll === 'unsicher' ? !f?.sicher : ist === soll) continue;
      (ist == null ? leer : falschGelesen).push(`${d.n}: ${k} = ${ist}, richtig ${soll}`);
    }
  }
  gleich(`F-150 Unterlagen: von ${n} Angaben keine falsch, Art immer erkannt`, [falschGelesen, falscheArt], [[], []]);
  gleich('F-150 was sich nicht sicher zuordnen lässt, bleibt leer', leer, ['Spalten getrennt (PDF-Reihenfolge): beginn = null, richtig 2022-07-01', 'V3 Bündel: gesellschaft = null, richtig Beispiel Assekuranz VVaG', 'D3 Fließtext: zinssatz = null, richtig 4.1']);

  // The lines as the eye sees them: labels stored first, values later; a scan line by line with its places.
  const { zeilenAus, textAusLayout } = require('../electron/textlage.cjs');
  const st = (t, x, y) => ({ t, x, y, b: t.length * 5, h: 10 });
  gleich('F-150 Beschriftung und Wert stehen wieder nebeneinander', zeilenAus([st('Kaltmiete', 0, 10), st('Kaution', 0, 30), st('550,00 EUR', 200, 11), st('1.650,00 EUR', 200, 31)]), 'Kaltmiete   550,00 EUR\nKaution   1.650,00 EUR');
  const z = (t, x, y, s = 1) => ({ s, t, x, y, b: t.length * 0.008, h: 0.015 });
  gleich('F-150 Scan: Zeilen nach ihrer Lage, Seiten ohne Lage wie gelesen', textAusLayout('a\n\f\nSeite zwei', [z('Kaltmiete', 0.1, 0.2), z('Kaution', 0.1, 0.3), z('550,00 EUR', 0.6, 0.2)]).split('\f').map((x) => x.trim()), ['Kaltmiete   550,00 EUR\nKaution', 'Seite zwei']);
  const { kaesten } = oberflaechenModul('src/fundstelle.ts', ['kaesten']);
  const p = (t, x, y) => ({ t, x, y, b: 0.1, h: 0.02 });
  gleich('F-150 Markierung findet den Wert, der weit weg von seiner Beschriftung gespeichert ist', kaesten([p('Miete', 0.1, 0.1), p('Kaution', 0.1, 0.2), p('500,00', 0.5, 0.2), p('500,00', 0.5, 0.1)], { zeile: 'Miete   500,00', wort: '500,00', sicher: true }).map((k) => k.y), [0.1]);

  // F-153: folders and what computers put into them.
  const { istBeiwerk } = oberflaechenModul('src/dateien.ts', ['istBeiwerk']);
  gleich('F-153 Ordner: versteckte Dateien bleiben draußen', ['Haus/Mietvertrag.pdf', 'Haus/.DS_Store', 'Haus/Thumbs.db', 'Haus/~$Brief.docx', '__MACOSX/Haus/._Vertrag.pdf', 'Haus/.git/config', '/Haus/a.b.pdf'].filter((x) => !istBeiwerk(x)), ['Haus/Mietvertrag.pdf', '/Haus/a.b.pdf']);
}

// ---------- E-38: papers from the inbox and the draft of the assistant ----------
{
  const r = open(':memory:'), t = api(r);
  const text = `Mietvertrag über Wohnraum
Mieterin: Frau Mia Muster
Die Wohnung im Hause Birkenweg 4, 10115 Berlin, 2. Obergeschoss links
Wohnfläche: 72,50 m²
Das Mietverhältnis beginnt am 01.05.2019
Die Nettokaltmiete beträgt monatlich 550,00 EUR`;
  const lege = (titel, tx, welt, status = 'postfach') => Number(r.prepare(`INSERT INTO dokumente (titel, name, datei, text, status, welt, analyse) VALUES (?, ?, ?, ?, ?, ?, 'fertig')`).run(titel, titel, `${titel}.pdf`, tx, status, welt).lastInsertRowid);
  const privat = lege('Vertrag', text, 'privat'), rechnung = lege('Rechnung', 'Rechnung Nr. 12\nGesamtbetrag 119,00 EUR', 'privat'), weg = lege('Plan', 'Wirtschaftsplan 2026\nWEG Birkenweg 4', 'weg');
  lege('Abgelegt', text, 'privat', 'abgelegt');
  kontextSetzen(r, { welt: 'privat' });
  gleich('E-38 Unterlagen: Postfach der eigenen Welt mit erkannter Art, Text bleibt auf dem Server', t.anlegenUnterlagen().map((d) => [d.id, d.art, d.text]), [[rechnung, null, true], [privat, 'mietvertrag', true]]);
  gleich('E-38 Angaben eines Dokuments', (({ art, felder }) => [art, felder.kaltmiete_ct?.wert, felder.person?.wert.nachname])(t.dokumentAngaben(privat)), ['mietvertrag', 55000, 'Muster']);
  gleich('E-38 Dokument der anderen Welt bleibt zu', fehlerVon(() => t.dokumentAngaben(weg)) !== 'kein Fehler', true);
  kontextSetzen(r, { welt: null });
}
{
  const ap = oberflaechenModul('src/api.ts', ['parseZahl', 'parseCent', 'datum']);
  const a = oberflaechenModul('src/anlegen.ts', ['personAusName', 'restschuld', 'uebernehmen', 'neuerEntwurf', 'kopie', 'maengel', 'alsAufruf', 'buecherAb', 'monatsersterNach', 'gleicheAnschrift', 'vortagText'],
    { ...ap, heute: () => '2026-06-15', sessionStorage: { getItem: () => null } });
  gleich('E-38 Name wird Person', ['Mia Muster', 'Muster, Mia', 'Frau Dr. Mia von Muster', 'Muster Bau GmbH', 'Muster', ' '].map((n) => a.personAusName(n)),
    [{ vorname: 'Mia', nachname: 'Muster' }, { vorname: 'Mia', nachname: 'Muster' }, { anrede: 'Frau', titel: 'Dr.', vorname: 'Mia', nachname: 'von Muster' }, { anrede: 'Firma', firma: 'Muster Bau GmbH' }, { vorname: '', nachname: 'Muster' }, null]);
  // 100.000 € at 3 %, 500 € a month: 250,00 interest leaves 99.750,00; then 249,38 interest leaves 99.499,38.
  gleich('E-38 Restschuld nach zwei Raten', a.restschuld(10000000, 3, 50000, null, '2025-11-15', '2026-01-01'), { rest_ct: 9949938, erste_rate: '2026-01-15' });
  gleich('E-38 erste Rate erst ab Stichtag: Betrag bleibt; Monatsende passt sich an', [a.restschuld(10000000, 3, 50000, null, '2026-01-31', '2026-01-01'), a.restschuld(10000000, 3, 50000, null, '2025-12-31', '2026-02-01').erste_rate], [null, '2026-02-28']);
  gleich('E-38 Kauf mitten im Monat: Bücher ab dem nächsten Ersten', ['2026-03-01', '2026-03-02', '2025-12-15'].map(a.monatsersterNach), ['2026-03-01', '2026-04-01', '2026-01-01']);
  gleich('E-38 gleiche Anschrift trotz anderer Schreibweise', [a.gleicheAnschrift({ strasse: 'Lindenstr. 5', plz: '10115' }, { strasse: 'Lindenstraße 5' }), a.gleicheAnschrift({ strasse: 'Lindenstraße 5' }, { strasse: 'Lindenstraße 6' }), a.gleicheAnschrift({}, {})], [true, false, false]);
  let e = { ...a.neuerEntwurf('miete'), bestand: true };
  gleich('E-38 Stichtag ist zuerst der Jahresbeginn', e.stichtag, '2026-01-01');
  e = a.uebernehmen(e, { id: 7, titel: 'Vertrag' }, 'mietvertrag', { bezeichnung: '2. OG links', name: 'Mia Muster', beginn: '2019-05-01', kaltmiete: '550,00', bk: '120,00', strasse: 'Birkenweg 4', plz: '10115', ort: 'Berlin' }, null);
  gleich('E-38 Mietvertrag füllt die leere Zeile und die Anschrift', [e.einheiten.length, e.einheiten[0].name, e.haus.strasse, e.dokumente[0].einheit], [1, 'Mia Muster', 'Birkenweg 4', 1]);
  e = a.uebernehmen(e, { id: 8, titel: 'Vertrag 2' }, 'mietvertrag', { bezeichnung: 'EG', name: 'Ben Beispiel', beginn: '2026-03-01', kaltmiete: '600,00', strasse: 'Anderer Weg 1' }, null);
  gleich('E-38 zweiter Vertrag: neue Zeile, Anschrift bleibt', [e.einheiten.length, e.haus.strasse], [2, 'Birkenweg 4']);
  e = a.uebernehmen(e, { id: 9, titel: 'Nachtrag' }, 'mietvertrag', { bezeichnung: '2. Obergeschoss links', kaltmiete: '580,00' }, null);
  gleich('E-38 gleiche Wohnung anders geschrieben: dieselbe Zeile, Leeres überschreibt nichts', [e.einheiten.length, e.einheiten[0].kaltmiete, e.einheiten[0].name], [2, '580,00', 'Mia Muster']);
  const k = a.kopie(e.einheiten[0], 9);
  gleich('E-38 Zeile kopieren: ohne Mieter, Nummer zählt weiter', [k.bezeichnung, k.name, k.kaltmiete], ['3. Obergeschoss links', undefined, '580,00']);
  gleich('E-38 nichts Wichtiges fehlt', a.maengel(e), []);
  gleich('E-38 vermietet ohne Mieter, ohne Beginn', a.maengel({ ...e, einheiten: [{ key: 1, bezeichnung: 'EG', nutzung: 'mieter' }, { key: 2, bezeichnung: 'OG', nutzung: 'mieter', name: 'A B' }] }).map((m) => m.schritt + m.text.slice(0, 11)), ['2EG: Mieter f', '2OG: Beginn f'].map((x) => x.slice(0, 12)));
  const mit = { ...e, kontostand: '5.123,45', einheiten: [{ ...e.einheiten[0], alles: true, rueckstand: '99,00' }, e.einheiten[1]], zaehler: [{ einheit: String(e.einheiten[1].key), art: 'strom', nummer: 'S-1', stand: '1234,5' }, { einheit: '', art: 'strom' }] };
  const x = a.alsAufruf(mit);
  gleich('E-38 Aufruf: alles seit Beginn heißt kein Rückstand, Bücher ab Vertragsbeginn', [x.einheiten[0].alles, x.einheiten[0].rueckstand_ct, a.buecherAb(mit), a.vortagText(a.buecherAb(mit))], [true, 0, '2019-05-01', '30.04.2019']);
  gleich('E-38 Aufruf: Zähler bei der richtigen Einheit, leere Zeilen fallen weg', x.zaehler, [{ einheit: 1, art: 'strom', nummer: 'S-1', stand: 1234.5 }]);
  gleich('E-38 Aufruf: Dokumente bei ihrer Einheit', x.dokumente.map((d) => [d.id, d.einheit, d.typ]), [[7, 0, 'Mietvertrag'], [8, 1, 'Mietvertrag'], [9, 0, 'Mietvertrag']]);
  const t = api(open(':memory:'));
  const erg = t.anlegenSpeichern({ ...x, stichtag: '2026-01-01', dokumente: [], einheiten: [{ ...x.einheiten[0], alles: false }, x.einheiten[1]], aufgaben: true });
  gleich('E-38 der Entwurf lässt sich speichern, fehlende Angaben werden Aufgaben', [erg.einheiten.length, erg.vertraege, erg.offen.length > 0 && t.einrichtungStand(erg.objekt_id).offen.every((f) => f.aufgabe_id)], [2, 2, true]);
}

{
  // E-41: values entered once are offered everywhere, within the world being worked in.
  const r = open(':memory:'), t = api(r);
  const o = t.neuesObjekt({ bezeichnung: 'Birkenweg 4', art: 'miete', strasse: 'Birkenweg 4', plz: '10115', ort: 'Berlin', iban: 'DE02 1203 0000 0000 2020 51', bank: 'Musterbank', bic: 'BYLADEM1001' });
  t.neuesObjekt({ bezeichnung: 'WEG Allee', art: 'weg', iban: 'DE89370400440532013000' });
  const p = t.save('personen', { vorname: 'Mia', nachname: 'Muster', iban: 'DE02120300000000202051', strasse: 'Allee 1', plz: '20095', ort: 'Hamburg' });
  const iban = t.bekannteWerte('iban');
  gleich('E-41 dieselbe IBAN nur einmal, mit Fundorten, Bank und BIC', iban.find((x) => /^DE02/.test(x.wert)), { wert: 'DE02120300000000202051', dazu: { bic: 'BYLADEM1001', bank: 'Musterbank' }, text: 'Mia Muster, Birkenweg 4' });
  gleich('E-41 Straße bringt PLZ und Ort mit', t.bekannteWerte('strasse').find((x) => x.wert === 'Allee 1').dazu, { plz: '20095', ort: 'Hamburg' });
  gleich('E-41 alle Arten lassen sich abfragen', ['bic', 'bank', 'plz', 'ort', 'name', 'vorname', 'nachname', 'firma', 'absender', 'email', 'telefon', 'web', 'ust_id', 'steuernr', 'gesellschaft', 'versicherungsart', 'zaehlerort', 'lage', 'versammlungsort'].map((k) => Array.isArray(t.bekannteWerte(k))).includes(false), false);
  gleich('E-41 Unbekanntes liefert nichts', [t.bekannteWerte('passwort'), t.bekannteWerte('constructor')], [[], []]);
  kontextSetzen(r, { welt: 'privat' });
  gleich('E-41 Welt Privat: keine IBAN der WEG', t.bekannteWerte('iban').some((x) => /^DE89/.test(x.wert)), false);
  kontextSetzen(r, { welt: null });
  const e = t.save('einheiten', { objekt_id: o, nr: 1, bezeichnung: 'EG' });
  gleich('F-159 Vertragsbeginn im Jahr 27 wird abgelehnt', /vierstelligem Jahr/.test(fehlerVon(() => t.save('mietverhaeltnisse', { einheit_id: e, person_id: p, beginn: '0027-03-01' }))), true);
  gleich('F-159 Beginn in der Zukunft geht', t.save('mietverhaeltnisse', { einheit_id: e, person_id: p, beginn: '2031-03-01' }) > 0, true);
}

{
  // F-169/F-170: a large inbox is counted and shown in full, and its pages stay quick; open invoices show in every year.
  const r = open(':memory:'), t = api(r), N = 1500;
  const o = t.neuesObjekt({ bezeichnung: 'Großer Hof 1', art: 'miete' });
  const geld = r.prepare("SELECT id FROM konten WHERE objekt_id = ? AND klasse = 'geld' LIMIT 1").get(o).id, kosten = r.prepare("SELECT id FROM konten WHERE objekt_id = ? AND klasse = 'kosten' LIMIT 1").get(o).id;
  r.exec('BEGIN');
  const neu = r.prepare(`INSERT INTO dokumente (titel, name, datei, groesse, status, analyse, typ, datum, erfasst, betrag_ct, absender, rechnungsnr, objekt_id, buchung_id)
    VALUES (?, ?, ?, 1, ?, 'fertig', 'Rechnung', ?, '2026-05-01', ?, ?, ?, ?, ?)`);
  const buche = r.prepare("INSERT INTO buchungen (objekt_id, datum, betrag_ct, soll_id, haben_id, text, art) VALUES (?, '2025-02-01', ?, ?, ?, 'Rechnung', 'manuell')");
  for (let i = 0; i < 2 * N; i++) {
    const alt = i < N, b = alt ? Number(buche.run(o, 1000 + i, kosten, geld).lastInsertRowid) : null;
    neu.run(`R${i}`, `r${i}.pdf`, `r${i}.pdf`, alt ? 'abgelegt' : 'postfach', alt ? '2025-01-15' : '2026-04-01', 1000 + i, `Firma ${i % 40}`, `RE ${i}`, o, b);
  }
  r.exec('COMMIT');
  const dauer = (f) => { const a = performance.now(); f(); return performance.now() - a; };
  const wartend = t.dokumentListe({ status: 'postfach', limit: 100000 });
  gleich('F-169 Postfach vollständig, Anzahl stimmt auch mit Filter', [wartend.length, t.dokumentAnzahl?.({ status: 'postfach' }), t.dokumentAnzahl?.({}), t.dokumentAnzahl?.({ jahr: 2025 }), t.dokumentAnzahl?.({ typ: 'Mahnung' })], [N, N, 2 * N, N, 0]);
  const id = wartend[0].id;
  t.dokumentSpeichern({ id, titel: 'Sonderfall Zisterne' });
  gleich('F-169 Anzahl bei Volltextsuche', [t.dokumentListe({ q: 'Zisterne' }).length, t.dokumentAnzahl?.({ q: 'Zisterne' })], [1, 1]);
  gleich('F-169 bekannte Rechnungen: jede wartende mit dem Vorschlag von bisher', (() => { const b = t.bekannteRechnungen(); return [b.length, b.every((x) => x.objekt_id === o && x.kosten_konto_id === kosten && x.geld_konto_id === geld)]; })(), [N, true]);
  const zeiten = { liste: dauer(() => t.dokumentListe({ status: 'postfach', limit: 100000 })), bekannt: dauer(() => t.bekannteRechnungen()),
    beleg: dauer(() => t.buchungenOhneBeleg(o)), hinweise: dauer(() => t.hinweise()), rechnungen: dauer(() => t.rechnungen({})) };
  const ids = wartend.map((x) => x.id);
  zeiten.ablegen = dauer(() => t.stapelAblegen(ids, {}, true));
  gleich('F-169 mit 3.000 Unterlagen bleibt jede Abfrage unter einer Sekunde', Object.entries(zeiten).filter(([, ms]) => ms > 1000).map(([k, ms]) => `${k} ${Math.round(ms)} ms`), []);
  // The same invoice twice in one selection is still refused, whichever stands first.
  const paar = [1, 2].map((i) => Number(neu.run(`D${i}`, `d${i}.pdf`, `d${i}.pdf`, 'postfach', '2026-04-02', 77700, 'Doppel GmbH', 'DD-777', o, null).lastInsertRowid));
  gleich('F-169 dieselbe Rechnung zweimal in der Auswahl wird weiter abgelehnt', [paar, [...paar].reverse()].map((x) => /Duplikat/.test(fehlerVon(() => t.stapelAblegen(x, {}, true)))), [true, true]);

  // F-171: an invoice of the other world in the inbox does not stop the proposals of this one.
  const weg = t.neuesObjekt({ bezeichnung: 'WEG Fern', art: 'weg' });
  neu.run('Fremd', 'f.pdf', 'f.pdf', 'postfach', '2026-04-02', 123, 'Fern GmbH', 'F-1', weg, null);
  kontextSetzen(r, { welt: 'privat' });
  gleich('F-171 bekannte Rechnungen trotz Rechnung der anderen Welt', fehlerVon(() => t.bekannteRechnungen()), 'kein Fehler');
  kontextSetzen(r, { welt: null });

  const x = { alt: neu.run('Offen alt', 'a.pdf', 'a.pdf', 'abgelegt', '2024-11-03', 5000, 'Alt GmbH', 'A-1', o, null).lastInsertRowid };
  const sb = t.buchen({ objekt_id: o, datum: '2025-03-01', text: 'Irrtum', positionen: [{ soll_id: kosten, haben_id: geld, betrag_ct: 6000 }] });
  x.storniert = neu.run('Storniert', 's.pdf', 's.pdf', 'abgelegt', '2025-03-01', 6000, 'Storno GmbH', 'S-1', o, sb).lastInsertRowid;
  t.buchungStornieren(sb);
  const im = (a) => { const l = new Set(t.rechnungen(a).map((y) => y.id)); return [l.has(Number(x.alt)), l.has(Number(x.storniert)), l.has(ids[5]), l.has(1)]; };
  gleich('F-170 offene Rechnungen stehen in jedem Jahr, gebuchte nur in ihrem', [im({ jahr: 2027, offene: true }), im({ jahr: 2025, offene: true })], [[true, true, true, false], [true, true, true, true]]);
  gleich('F-170 ohne „offene“ filtert das Jahr wie bisher', im({ jahr: 2027 }), [false, false, false, false]);
  r.close();
}

robustheit().catch((e) => { falsch++; console.log('FEHLER R2-R Robustheit:', e); })
  .then(belegeingang).catch((e) => { falsch++; console.log('FEHLER E-18 Belegeingang:', e); })
  .then(girocodeWieImBrowser).catch((e) => { falsch++; console.log('FEHLER GiroCode im Browser:', e.message); })
  .then(postfach).catch((e) => { falsch++; console.log('FEHLER E-32 Postfach:', e); })
  .then(() => ausgangskorb()).catch((e) => { falsch++; console.log('FEHLER E-32 Ausgangskorb:', e); })
  .then(() => formularLesen()).catch((e) => { falsch++; console.log('FEHLER F-150 Formular:', e); })
  .then(() => ordnerAblegen()).catch((e) => { falsch++; console.log('FEHLER F-153 Ordner:', e); })
  .then(() => ausgangUnlesbar()).catch((e) => { falsch++; console.log('FEHLER F-152 Ausgangskorb:', e); })
  .then(() => bankdateien()).catch((e) => { falsch++; console.log('FEHLER E-32 Bankdateien:', e); })
  .then(kopierenPruefen).catch((e) => { falsch++; console.log('FEHLER F-079 Kopieren:', e); })
  .then(async () => gleich('B-02/F-015 Zufallsfolgen (8 Saaten): Summe = Saldo, jeder Posten 0 < offen ≤ Soll', await zufallsfolgen, SAATEN.map((x) => `Folge ${x}: 0`).sort())).finally(() => {
  console.log(`\nTestlauf: ${ok} Prüfungen richtig, ${falsch} falsch.`);
  process.exitCode = falsch ? 1 : 0;
});
