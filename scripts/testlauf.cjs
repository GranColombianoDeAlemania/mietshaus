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

console.log(`\nTestlauf: ${ok} Prüfungen richtig, ${falsch} falsch.`);
process.exitCode = falsch ? 1 : 0;
