// Reading amounts, dates, deadlines and numbers out of a letter: by their role, by what was corrected for this sender
// before, and checked against each other (E-47). Everything here is made up.
// ELECTRON_RUN_AS_NODE=1 npx electron scripts/feldertest.cjs
require('./uhr.cjs');
const { open, api } = require('../electron/db.cjs');
const { bekannt, fremd, unbequem } = require('./testdaten/schreiben.cjs');
let gut = 0, schlecht = 0, nr = 0;
const pruefe = (name, ok, dazu = '') => { if (ok) gut++; else { schlecht++; console.log(`FALSCH ${name} ${dazu}`); } };
const FELDER = ['typ', 'betrag_ct', 'datum', 'faellig', 'rechnungsnr'];
const neueDb = () => { const raw = open(':memory:'); return { raw, t: api(raw) }; };
const lies = (t, text) => { const { id } = t.dokumentNeu({ titel: 'Scan', name: `scan${++nr}.pdf`, datei: `f${nr}.pdf`, groesse: 1 }); t.analyseBeginnen(id); t.analyseSpeichern(id, text, 1, false); return id; };
const gleich = (ist, soll) => (soll instanceof RegExp ? soll.test(ist ?? '') : (ist ?? null) === soll);

// Each letter on its own, in an empty database: nothing learnt, only the rules.
function messen(liste) {
  let richtig = 0, alle = 0, still = 0; const fehler = [];
  for (const { n, t: text, s } of liste) {
    const { raw, t } = neueDb(), id = lies(t, text), d = t.dokument(id), stellen = t.dokumentFundstellen(id);
    for (const k of FELDER) {
      if (s[k] === undefined) continue;
      alle++;
      if (gleich(d[k], s[k])) { richtig++; continue; }
      const grund = stellen[k.replace('_ct', '')]?.grund;
      if (d[k] != null && !grund) still++;
      fehler.push(`${n}: ${k} = ${d[k]}, richtig ${s[k]}${grund ? ' [Bitte prüfen]' : ''}`);
    }
    raw.close();
  }
  return { richtig, alle, still, fehler };
}
for (const [name, liste] of [['bekannt', bekannt], ['fremd', fremd], ['unbequem', unbequem]]) {
  const r = messen(liste);
  console.log(`Schreiben ${name}: ${r.richtig} von ${r.alle} Feldern richtig, ${r.still} falsch ohne Hinweis${r.fehler.map((f) => `\n  ${f}`).join('')}`);
  pruefe(`Felder ${name}`, r.richtig === r.alle, `${r.richtig}/${r.alle}`);
  pruefe(`Felder ${name}: falsche fast nie ohne Hinweis`, r.still === 0, r.still);
}

// Learning: one correction, and the next letter of this sender is read at the same place.
{
  const { t, raw } = neueDb();
  const brief = (nummer, tag, kosten, anteil) => `Messdienst Warm GmbH\nIBAN DE02 1203 0000 0000 2020 51\nAbrechnung der Wärmekosten\nVorgang ${nummer}\nGesamtbetrag der Anlage ${kosten} €\nIhr Nutzeranteil ${anteil} €\nStand der Auswertung ${tag}\nDruck 01.01.2025`;
  const ablegen = (id, x = {}) => t.dokumentSpeichern({ id, status: 'abgelegt', ...x });
  const a = lies(t, brief('VG-1001', '14.03.2025', '8.400,00', '512,40'));
  pruefe('Lernen: vorher liest die Regel den Gesamtbetrag', t.dokument(a).betrag_ct === 840000, t.dokument(a).betrag_ct);
  ablegen(a, { betrag_ct: 51240, rechnungsnr: 'VG-1001', datum: '2025-03-14' });
  const b = lies(t, brief('VG-2044', '11.04.2026', '9.120,00', '603,17')), d = t.dokument(b), s = t.dokumentFundstellen(b);
  pruefe('Lernen: Betrag an derselben Stelle', d.betrag_ct === 60317, d.betrag_ct);
  pruefe('Lernen: Nummer an derselben Stelle', d.rechnungsnr === 'VG-2044', d.rechnungsnr);
  pruefe('Lernen: Datum an derselben Stelle', d.datum === '2026-04-11', d.datum);
  pruefe('Lernen: der Grund steht dabei', /letzten Schreiben dieses Absenders/.test(s.betrag?.grund ?? '') && s.betrag.sicher === true, JSON.stringify(s.betrag));
  ablegen(b);
  // Filed without a look: what Mietshaus read itself is no correction.
  const u = neueDb(), v = lies(u.t, brief('VG-1', '14.03.2025', '8.400,00', '512,40'));
  u.t.dokumentSpeichern({ id: v, status: 'abgelegt' });
  pruefe('Lernen: nur aus Korrekturen', u.t.dokument(lies(u.t, brief('VG-2', '14.03.2026', '9.000,00', '1,00'))).betrag_ct === 900000);
  // Another sender with the same words: untouched.
  const f = lies(t, brief('VG-3', '01.02.2026', '7.000,00', '99,00').replace('Messdienst Warm GmbH', 'Ablesung Kalt GmbH').replace('DE02 1203 0000 0000 2020 51', 'DE89 3704 0044 0532 0130 00'));
  pruefe('Lernen: nicht für andere Absender', t.dokument(f).betrag_ct === 700000, t.dokument(f).betrag_ct);
  // Tax and period of payment follow the corrected amount and date.
  const bill = (n, tag, x) => `Gerüstbau Turm GmbH\nIBAN DE89 3704 0044 0532 0130 00\nRechnung Nr. ${n}\nAuftrag vom 02.01.2025\nAusgefertigt ${tag}\nNetto ${x}00,00 €\n19 % MwSt ${x * 19},00 €\nEndpreis ${x * 119},00 €\nVertragsstrafe je Tag Gesamtbetrag 5.000,00 €\nZahlungsziel: 14 Tage`;
  const k1 = lies(t, bill('G-10', '05.03.2025', 2));
  ablegen(k1, { betrag_ct: 23800, datum: '2025-03-05', faellig: '2025-03-19' });
  const k2 = t.dokument(lies(t, bill('G-11', '06.04.2026', 3)));
  pruefe('Lernen: Steuer und Zahlungsziel folgen', k2.betrag_ct === 35700 && k2.ust_ct === 5700 && k2.datum === '2026-04-06' && k2.faellig === '2026-04-20', JSON.stringify([k2.betrag_ct, k2.ust_ct, k2.datum, k2.faellig]));
  // The place is missing this time: the rules decide as before.
  const g = lies(t, 'Messdienst Warm GmbH\nIBAN DE02 1203 0000 0000 2020 51\nRechnung Nr. 77\nDatum 01.06.2026\nGesamtbetrag 120,00 €');
  pruefe('Lernen: fehlt die Stelle, gilt die Regel', t.dokument(g).betrag_ct === 12000 && t.dokument(g).rechnungsnr === '77', JSON.stringify([t.dokument(g).betrag_ct, t.dokument(g).rechnungsnr]));
  // By hand stays by hand, also when read once more.
  const h = t.dokumentNeu({ titel: 'x', name: 'h.pdf', datei: 'h.pdf', groesse: 1 }).id;
  t.dokumentSpeichern({ id: h, betrag_ct: 777, rechnungsnr: 'HAND' });
  t.analyseZuruecksetzen(h); t.analyseBeginnen(h); t.analyseSpeichern(h, brief('VG-9', '11.04.2026', '9.120,00', '603,17'), 1, false);
  pruefe('Handeingaben bleiben', t.dokument(h).betrag_ct === 777 && t.dokument(h).rechnungsnr === 'HAND');
  raw.close(); u.raw.close();
}

// „Neu lesen“: what was read badly and nobody touched is read afresh, amount and number too.
{
  const { t, raw } = neueDb();
  const id = lies(t, 'Kesselbau Nord GmbH\nRechnung Nr. 2025-0411\nNetto 100,00 €\n19 % MwSt 19,00 €\nGesamtbetrag 119,00 €');
  const nochmal = (text) => { t.analyseZuruecksetzen(id); t.analyseBeginnen(id); t.analyseSpeichern(id, text, 1, false); return t.dokument(id); };
  const d = nochmal('Kesselbau Nord GmbH\nRechnung Nr. 2025-0417\nNetto 200,00 €\n19 % MwSt 38,00 €\nGesamtbetrag 238,00 €');
  pruefe('Neu lesen: Betrag, Nummer und Steuer frisch', d.betrag_ct === 23800 && d.rechnungsnr === '2025-0417' && d.ust_ct === 3800, JSON.stringify([d.betrag_ct, d.rechnungsnr, d.ust_ct]));
  t.dokumentSpeichern({ id, betrag_ct: 5000 });
  pruefe('Neu lesen: von Hand Geändertes bleibt', nochmal('Kesselbau Nord GmbH\nRechnung Nr. 9\nGesamtbetrag 1,00 €').betrag_ct === 5000);
  raw.close();
}

// Checked against each other and against what is known.
{
  const { t, raw } = neueDb();
  const stelle = (text, feld) => t.dokumentFundstellen(lies(t, text))[feld];
  const rechnung = (x = {}) => `Kesselbau Nord GmbH\nRechnung Nr. ${x.nr ?? '2025-1'}\nDatum ${x.datum ?? '14.03.2025'}\nNettobetrag ${x.netto ?? '100,00'} €\n19 % MwSt ${x.ust ?? '19,00'} €\nGesamtbetrag ${x.brutto ?? '119,00'} €\nIBAN ${x.iban ?? 'DE02 1203 0000 0000 2020 51'}`;
  pruefe('Prüfen: stimmt die Rechnung, kein Hinweis', !stelle(rechnung(), 'betrag').grund, JSON.stringify(stelle(rechnung(), 'betrag')));
  const b = stelle(rechnung({ brutto: '179,00' }), 'betrag');
  pruefe('Prüfen: Netto und Steuer ergeben etwas anderes', b.sicher === false && /119,00/.test(b.grund ?? ''), JSON.stringify(b));
  const z = stelle(rechnung({ datum: '14.03.2035' }), 'datum');
  pruefe('Prüfen: Datum in der Zukunft', z.sicher === false && /Zukunft/.test(z.grund ?? ''), JSON.stringify(z));
  const g = stelle(fremd.find((x) => x.n === 'Fernwärme Guthaben').t, 'betrag');
  pruefe('Prüfen: ein Guthaben heißt so', g.sicher === false && /Guthaben/.test(g.grund ?? ''), JSON.stringify(g));
  const p = stelle(rechnung({ iban: 'DE03 1203 0000 0000 2020 51' }), 'iban');
  pruefe('Prüfen: Prüfziffer der IBAN', p.sicher === false && /Prüfziffer/.test(p.grund ?? ''), JSON.stringify(p));
  t.dokumentSpeichern({ id: lies(t, rechnung({ nr: '2025-2' })), status: 'abgelegt' });
  const i = stelle(rechnung({ nr: '2025-3', iban: 'DE89 3704 0044 0532 0130 00' }), 'iban');
  pruefe('Prüfen: andere IBAN als bisher', i.sicher === false && /Andere IBAN/.test(i.grund ?? ''), JSON.stringify(i));
  pruefe('Prüfen: dieselbe IBAN, kein Hinweis', !stelle(rechnung({ nr: '2025-4' }), 'iban').grund);
  raw.close();
}

// Numbers kept in the master data lead to the house.
{
  const { t, raw } = neueDb();
  const haus = ['Ahornweg 7', 'Birkenstraße 11'].map((s) => { const o = t.neuesObjekt({ bezeichnung: s, art: 'miete', strasse: s, plz: '10100', ort: 'Musterstadt' }); return o?.id ?? o; });
  raw.prepare("INSERT INTO versicherungen (objekt_id, police, art) VALUES (?, 'WG 44 556 677', 'Gebäude')").run(haus[1]);
  const w = t.save('einheiten', { objekt_id: haus[0], nr: 1, bezeichnung: 'EG' });
  raw.prepare("INSERT INTO zaehler (objekt_id, einheit_id, nummer, art) VALUES (?, ?, '1ESY 1160 2233', 'Strom')").run(haus[0], w);
  const police = lies(t, 'Musterversicherung AG\nVersicherungsschein-Nr. WG 44 556 677\nIhr Beitrag ist gestiegen.');
  pruefe('Stammdaten: Haus aus der Policennummer', t.dokument(police).objekt_id === haus[1], t.dokument(police).objekt_id);
  pruefe('Stammdaten: der Grund steht dabei', /Versicherung/.test(t.dokumentFundstellen(police).objekt_id?.grund ?? ''), JSON.stringify(t.dokumentFundstellen(police).objekt_id));
  const zaehler = t.dokument(lies(t, 'Netzbetreiber Muster\nZählerwechsel\nZählernummer: 1ESY11602233'));
  pruefe('Stammdaten: Haus und Wohnung aus der Zählernummer', zaehler.objekt_id === haus[0] && zaehler.einheit_id === w, JSON.stringify([zaehler.objekt_id, zaehler.einheit_id]));
  raw.prepare("INSERT INTO versicherungen (objekt_id, police, art) VALUES (?, 'WG 44 556 677', 'Haftpflicht')").run(haus[0]);
  pruefe('Stammdaten: dieselbe Nummer bei zwei Häusern, keine Antwort', t.dokument(lies(t, 'Musterversicherung AG\nVersicherungsschein-Nr. WG 44 556 677\nNachtrag')).objekt_id == null);
  raw.close();
}
// Nonsense from a bad scan must not hold up the server.
{
  const { t, raw } = neueDb(), t0 = Date.now();
  for (const x of ['Rechnungsnummer '.repeat(20000), 'Datum\n'.repeat(20000), 'a-\n'.repeat(20000) + ' , '.repeat(20000), `${'1'.repeat(200)}.`.repeat(200), 'innerhalb von 3 Tagen '.repeat(10000), 'bis 01.02.2025 '.repeat(10000)]) lies(t, x);
  pruefe('Unsinniger Text bleibt schnell', Date.now() - t0 < 4000, `${Date.now() - t0} ms`);
  raw.close();
}
console.log(`Feldertest: ${gut} Prüfungen richtig, ${schlecht} falsch.`);
process.exit(schlecht ? 1 : 0);
