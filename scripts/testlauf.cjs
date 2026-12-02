// Test run (QA and subject review, from 2 December 2026): invariants with expected values worked out by hand – never
// with the formula of the code under test. Every block names its backlog item (B-xx) and, for a finding, its id (F-xxx).
// Run: ELECTRON_RUN_AS_NODE=1 npx electron scripts/testlauf.cjs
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

  // Random sequences of charges, payments, part payments, refunds and cancellations: the sum always matches the balance.
  let zufall = 7;
  const rnd = (n) => { zufall = (zufall * 1103515245 + 12345) % 2147483648; return zufall % n; };
  const t2r = open(':memory:');
  const t2 = api(t2r);
  const h = mietshaus(t2, { bezeichnung: 'Zufallshaus' });
  const e2 = t2.save('einheiten', { objekt_id: h.ob, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 50 });
  const v2 = t2.save('mietverhaeltnisse', { einheit_id: e2, person_id: t2.save('personen', { anrede: 'Herr', vorname: 'Z', nachname: 'Zufall' }), beginn: '2025-01-01', kaltmiete_ct: 40000 });
  t2.sollstellung(h.ob, '2025-01', '2026-06');
  const k2 = t2.kontoVon('miete', v2).id;
  const ertrag = t2.konten(h.ob).find((x) => x.klasse === 'einnahme').id;
  let fehler = 0;
  for (let i = 0; i < 120; i++) {
    const d = `2025-${String(1 + rnd(12)).padStart(2, '0')}-${String(1 + rnd(28)).padStart(2, '0')}`;
    const a = rnd(5);
    if (a === 0) t2.buchen({ objekt_id: h.ob, datum: d, text: 'Zahlung', positionen: [{ soll_id: h.bank, haben_id: k2, betrag_ct: 1000 + rnd(60000) }] });
    else if (a === 1) t2.buchen({ objekt_id: h.ob, datum: d, text: 'Rückzahlung', positionen: [{ soll_id: k2, haben_id: h.bank, betrag_ct: 100 + rnd(5000) }] });
    else if (a === 2) t2.buchen({ objekt_id: h.ob, datum: d, text: 'Gebühr', positionen: [{ soll_id: k2, haben_id: ertrag, betrag_ct: 500 + rnd(2000) }] });
    else if (a === 3) {
      const x = t2r.prepare(`SELECT id FROM buchungen b WHERE (soll_id = ?1 OR haben_id = ?1) AND storno_von IS NULL AND NOT EXISTS (SELECT 1 FROM buchungen s WHERE s.storno_von = b.id) ORDER BY random() LIMIT 1`).get(k2);
      if (x) t2.buchungStornieren(x.id, '2025-12-31');
    } else {
      const z = t2r.prepare(`SELECT id FROM buchungen WHERE haben_id = ? AND soll_id = ? LIMIT 1`).get(k2, h.bank);
      const c = t2r.prepare(`SELECT id, betrag_ct FROM buchungen WHERE soll_id = ? ORDER BY random() LIMIT 1`).get(k2);
      if (z && c) try { t2.zahlungZuordnen(z.id, [{ posten_id: c.id, betrag_ct: Math.min(c.betrag_ct, 1000) }]); } catch { /* more than paid */ }
    }
    for (const st of ['2025-06-30', '2025-12-31', '2026-06-30']) {
      const o = t2.offenePostenKonto(k2, st);
      const s2 = t2r.prepare(`SELECT coalesce(sum(CASE WHEN soll_id = ?1 THEN betrag_ct ELSE -betrag_ct END), 0) AS s FROM buchungen WHERE (soll_id = ?1 OR haben_id = ?1) AND datum <= ?2`).get(k2, st).s;
      if (o.summe_ct !== s2 || o.offen.some((x) => x.offen_ct <= 0 || x.offen_ct > x.soll_ct) || o.guthaben_ct < 0) fehler++;
    }
  }
  gleich('B-02 Zufallsfolgen: Summe = Saldo, jeder Posten 0 < offen ≤ Soll', fehler, 0);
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

console.log(`\nTestlauf: ${ok} Prüfungen richtig, ${falsch} falsch.`);
process.exitCode = falsch ? 1 : 0;
