// Calculation test: builds a sample house with two years of data and recomputes every figure independently, to the cent.
// Run: ELECTRON_RUN_AS_NODE=1 npx electron scripts/rechentest.cjs
require('./uhr.cjs');
const { open, api, kontextSetzen } = require('../electron/db.cjs');
const kalender = require('../electron/kalender.cjs');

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

// ---------- independent date helpers ----------
const pad = (n) => String(n).padStart(2, '0');
const tageImMonat = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const plusTage = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const tageInkl = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;
const wochentag = (s) => new Date(s + 'T00:00:00Z').getUTCDay();
function monate(von, bis) {
  const out = [];
  let [y, m] = von.split('-').map(Number);
  const [y2, m2] = bis.split('-').map(Number);
  while (y < y2 || (y === y2 && m <= m2)) { out.push(`${y}-${pad(m)}`); if (++m > 12) { m = 1; y++; } }
  return out;
}
// Public holidays in Berlin 2025–2027 (Easter 2025-04-20, 2026-04-05, 2027-03-28).
const FEIERTAGE_BE = new Set([
  '2025-01-01', '2025-03-08', '2025-04-18', '2025-04-21', '2025-05-01', '2025-05-29', '2025-06-09', '2025-10-03', '2025-12-25', '2025-12-26',
  '2026-01-01', '2026-03-08', '2026-04-03', '2026-04-06', '2026-05-01', '2026-05-14', '2026-05-25', '2026-10-03', '2026-12-25', '2026-12-26',
  '2027-01-01', '2027-03-08', '2027-03-26', '2027-03-29', '2027-05-01', '2027-05-06', '2027-05-17', '2027-10-03', '2027-12-25', '2027-12-26',
]);
// Rent: 3rd working day, Saturdays not counted (BGH VIII ZR 129/09).
function dritterWerktagMiete(monat) {
  let n = 0;
  for (let d = 1; ; d++) {
    const s = `${monat}-${pad(d)}`;
    if (wochentag(s) !== 0 && wochentag(s) !== 6 && !FEIERTAGE_BE.has(s) && ++n === 3) return s;
  }
}

// An agreed calendar day on a Saturday, Sunday or holiday: the next working day (§ 193 BGB).
// Moving in during a month: the third working day counted from the day of moving in (that day counts, Saturday does
// not), but never past the end of the month, so the part month is charged in its own month (owner's decision E-13, F-042).
function dritterWerktagAbHand(s) {
  for (let n = 0; ; s = plusTage(s, 1)) if (wochentag(s) !== 0 && wochentag(s) !== 6 && !FEIERTAGE_BE.has(s) && ++n === 3) return s;
}

function werktagAbHand(s) {
  while (wochentag(s) === 0 || wochentag(s) === 6 || FEIERTAGE_BE.has(s)) s = plusTage(s, 1);
  return s;
}

// ---------- 1. Calendar ----------
const HAND = { '2025-01': '2025-01-06', '2025-05': '2025-05-06', '2025-10': '2025-10-06', '2026-04': '2026-04-07', '2026-10': '2026-10-05', '2026-01': '2026-01-06' };
for (const [m, d] of Object.entries(HAND)) gleich(`Handwert 3. Werktag ${m}`, dritterWerktagMiete(m), d);
for (const m of monate('2025-01', '2027-12')) gleich(`3. Werktag Miete ${m}`, kalender.mieteFaellig(m, 'BE'), dritterWerktagMiete(m));

// ---------- 2. Sample data: rented house ----------
const raw = open(':memory:');
const db = api(raw);
db.setzeEinstellungen({ bundesland: 'BE', verwalter_name: 'Hausverwaltung Muster', verwalter_strasse: 'Hauptstr. 1', verwalter_plz: '10115', verwalter_ort: 'Berlin' });
const o = db.neuesObjekt({ bezeichnung: 'Musterhaus Lindenstraße 5', art: 'miete', strasse: 'Lindenstraße 5', plz: '10115', ort: 'Berlin',
  kaufpreis_ct: 120000000, kaufnebenkosten_ct: 9600000, kaufdatum: '2024-05-01', gebaeudeanteil: 75, afa_satz: 2 });
const EINHEITEN = [['WE01', 'EG links', 'Wohnung', 72.5], ['WE02', 'EG rechts', 'Wohnung', 58], ['WE03', '1. OG links', 'Wohnung', 85.25],
  ['WE04', '1. OG rechts', 'Wohnung', 64], ['GE01', 'Laden', 'Gewerbe', 110], ['ST01', 'Stellplatz 1', 'Stellplatz', 0]];
const E = {};
EINHEITEN.forEach(([k, b, art, f], i) => { E[k] = { id: db.save('einheiten', { objekt_id: o, nr: i + 1, bezeichnung: b, art, wohnflaeche: f }), flaeche: f, art, nr: i + 1 }; });
const person = (vorname, nachname, extra = {}) => db.save('personen', { anrede: extra.anrede ?? 'Frau', vorname, nachname, strasse: 'Lindenstraße 5', plz: '10115', ort: 'Berlin', ...extra });
const P = {
  meier: person('Anna', 'Meier'), becker: person('Jonas', 'Becker', { anrede: 'Herr' }), schulz: person('Petra', 'Schulz'),
  wagner: person('Karl', 'Wagner', { anrede: 'Herr' }), neumann: person('Lena', 'Neumann'), krume: db.save('personen', { firma: 'Bäckerei Krume GmbH', strasse: 'Lindenstraße 5', plz: '10115', ort: 'Berlin' }),
  richter: person('Tom', 'Richter', { anrede: 'Herr' }),
};
// Contracts: amounts in cents. sonst = other rent.
const VERTRAEGE = {
  v1: { einheit: 'WE01', person_id: P.meier, beginn: '2020-04-01', kaltmiete_ct: 78000, bk_vz_ct: 16000, hk_vz_ct: 9500, personen_anzahl: 2, faelligkeitstag: 0 },
  v2: { einheit: 'WE02', person_id: P.becker, beginn: '2025-03-15', kaltmiete_ct: 60000, bk_vz_ct: 13000, hk_vz_ct: 8000, personen_anzahl: 1, faelligkeitstag: 0, teilmonat_beginn: 'anteilig' },
  v3: { einheit: 'WE03', person_id: P.schulz, beginn: '2018-01-01', ende: '2025-06-20', kaltmiete_ct: 90000, bk_vz_ct: 18000, hk_vz_ct: 11000, personen_anzahl: 3, faelligkeitstag: 0, teilmonat_ende: 'anteilig' },
  v3b: { einheit: 'WE03', person_id: P.wagner, beginn: '2025-08-16', kaltmiete_ct: 98000, bk_vz_ct: 18000, hk_vz_ct: 11000, personen_anzahl: 2, faelligkeitstag: 0, teilmonat_beginn: 'voll' },
  v4: { einheit: 'WE04', person_id: P.neumann, beginn: '2025-10-10', kaltmiete_ct: 72000, bk_vz_ct: 14000, hk_vz_ct: 8500, personen_anzahl: 1, faelligkeitstag: 0, teilmonat_beginn: 'folgemonat' },
  v5: { einheit: 'GE01', person_id: P.krume, beginn: '2024-01-01', kaltmiete_ct: 150000, bk_vz_ct: 25000, hk_vz_ct: 15000, personen_anzahl: 0, faelligkeitstag: 1, ust_satz: 19 },
  v6: { einheit: 'ST01', person_id: P.richter, beginn: '2023-01-01', kaltmiete_ct: 5000, personen_anzahl: 0, faelligkeitstag: 1 },
};
const V = {};
for (const [k, v] of Object.entries(VERTRAEGE)) {
  V[k] = { ...v, einheit_id: E[v.einheit].id, teilmonat_beginn: v.teilmonat_beginn ?? 'anteilig', teilmonat_ende: v.teilmonat_ende ?? 'anteilig', ust_satz: v.ust_satz ?? 0 };
  const { einheit, ...row } = V[k];
  V[k].id = db.save('mietverhaeltnisse', row);
}
// Adjustments: increase (§ 558), graduated rent, indexed rent.
const ANPASSUNGEN = [
  { v: 'v1', gueltig_ab: '2025-08-01', grund: 'erhoehung', kaltmiete_ct: 85000 },
  { v: 'v2', gueltig_ab: '2026-03-01', grund: 'staffel', kaltmiete_ct: 63000 },
];
db.mietmodellSetzen(V.v4.id, { art: 'index', basis_monat: '2025-09' });
db.indexwerteSetzen([['2025-09', 121.7], ['2026-07', 124.5]]);
const idx = db.indexBerechnung(V.v4.id, '2026-07', '2026-08-20');
gleich('Index neue Miete', idx.neue_miete_ct, Math.round(72000 * 124.5 / 121.7));
gleich('Index frühestens (1 Jahr seit 10.10.2025 → 1.11.2026)', idx.frueheste_wirkung, '2026-11-01');
ANPASSUNGEN.push({ v: 'v4', gueltig_ab: idx.frueheste_wirkung, grund: 'index', kaltmiete_ct: idx.neue_miete_ct, index_monat: '2026-07', notiz: `Index 2026-07: 124.5 (Basis 2025-09: 121.7)` });
for (const a of ANPASSUNGEN) db.save('anpassungen', { vertrag_typ: 'miete', vertrag_id: V[a.v].id, gueltig_ab: a.gueltig_ab, grund: a.grund, kaltmiete_ct: a.kaltmiete_ct, index_monat: a.index_monat ?? null, notiz: a.notiz ?? null });
{
  // The base of the next index adjustment is the index month of the last one, whatever its note says (free text).
  const a = db.anpassungen('miete', V.v4.id).find((x) => x.grund === 'index');
  db.save('anpassungen', { id: a.id, notiz: 'Erklärung per Einschreiben verschickt' });
  db.indexwerteSetzen([['2027-07', 126.0]]);
  const r = db.indexBerechnung(V.v4.id, '2027-07', '2027-08-20');
  gleich('Index: Basis bleibt der Indexmonat der letzten Anpassung', [r.basis_monat, r.basis_wert], ['2026-07', 124.5]);
  db.save('anpassungen', { id: a.id, index_monat: null });
  gleich('Index: ohne Indexmonat eine klare Meldung', /fehlt der Indexmonat/.test(fehlerVon(() => db.indexBerechnung(V.v4.id, '2027-07'))), true);
  db.save('anpassungen', { id: a.id, index_monat: '2026-07', notiz: `Index 2026-07: 124.5 (Basis 2025-09: 121.7)` });
  db.indexwertLoeschen('2027-07');
}

// ---------- 3. Monthly debits ----------
function betraegeAm(k, datum) {
  const v = V[k];
  const b = { kaltmiete_ct: v.kaltmiete_ct ?? 0, sonstiges_ct: v.sonstiges_ct ?? 0, bk_vz_ct: v.bk_vz_ct ?? 0, hk_vz_ct: v.hk_vz_ct ?? 0 };
  for (const a of ANPASSUNGEN.filter((a) => a.v === k && a.gueltig_ab <= datum).sort((x, y) => (x.gueltig_ab < y.gueltig_ab ? -1 : 1)))
    for (const f of Object.keys(b)) if (a[f] != null) b[f] = a[f];
  return b;
}
// Expected charge of one contract for one month: { datum, posten: { label: ct }, summe }. Rent is a monthly amount:
// the month of moving in or out is charged in full ("anteilig" from older versions counts as full), moving in
// during a month the contract may say "from the next month".
function erwartetesSoll(k, monat) {
  const v = V[k];
  const [y, m] = monat.split('-').map(Number);
  const T = tageImMonat(y, m), erster = `${monat}-01`, letzter = `${monat}-${pad(T)}`;
  if (v.beginn > letzter || (v.ende && v.ende < erster)) return null;
  const beginntHier = v.beginn > erster;
  if (beginntHier && v.teilmonat_beginn === 'folgemonat') return null;
  const b = betraegeAm(k, beginntHier ? v.beginn : erster);
  const posten = {};
  let netto = 0;
  for (const [f, label] of [['kaltmiete_ct', 'Miete'], ['sonstiges_ct', 'Sonstiges'], ['bk_vz_ct', 'BK-Vorauszahlung'], ['hk_vz_ct', 'HK-Vorauszahlung']]) {
    const ct = b[f];
    if (ct > 0) { posten[label] = ct; netto += ct; }
  }
  if (v.ust_satz && netto) posten[`USt ${v.ust_satz} %`] = Math.round(netto * v.ust_satz / 100);
  let datum = v.faelligkeitstag === 0 ? dritterWerktagMiete(monat) : werktagAbHand(`${monat}-${pad(Math.min(v.faelligkeitstag, T))}`);
  if (beginntHier && datum < v.beginn) datum = [dritterWerktagAbHand(v.beginn), letzter].sort()[0];
  return { datum, posten, summe: Object.values(posten).reduce((s, x) => s + x, 0) };
}
const zeilen = db.sollstellung(o, '2025-01', '2026-12');
for (const [k, v] of Object.entries(V)) {
  for (const monat of monate('2025-01', '2026-12')) {
    const soll = erwartetesSoll(k, monat);
    const z = zeilen.filter((x) => x.vertrag_id === v.id && x.monat === monat);
    const ist = z.length ? { datum: z[0].datum, posten: Object.fromEntries(z.map((x) => [x.posten, x.betrag_ct])) } : null;
    gleich(`Soll ${k} ${monat}`, ist, soll && { datum: soll.datum, posten: soll.posten });
  }
}
// Spot checks by hand: Becker moves in on 15 March 2025 (stored as "anteilig" by an old version) and pays the full month,
// Schulz moves out on 20 June and pays June in full, Wagner August (full), Neumann first in November.
gleich('Becker 03/2025 voller Monat 600 € (Einzug 15.3., nicht 17/31)', zeilen.find((x) => x.vertrag_id === V.v2.id && x.monat === '2025-03' && x.posten === 'Miete')?.betrag_ct, 60000);
gleich('Becker gespeichert als „voller Monat“', db.get('mietverhaeltnisse', V.v2.id).teilmonat_beginn, 'voll');
// Sat 15.03.: Mon 17. is the 1st, Tue 18. the 2nd, Wed 19. the 3rd working day (E-13, F-042).
gleich('Becker 03/2025 fällig am 3. Werktag ab Einzug', zeilen.find((x) => x.vertrag_id === V.v2.id && x.monat === '2025-03')?.datum, '2025-03-19');
gleich('Schulz 06/2025 voller Monat 900 € (Auszug 20.6., nicht 20/30)', zeilen.find((x) => x.vertrag_id === V.v3.id && x.monat === '2025-06' && x.posten === 'Miete')?.betrag_ct, 90000);
// Sat 16.08.: Mon 18., Tue 19., Wed 20.
gleich('Wagner 08/2025 voller Monat, fällig 20.8.', zeilen.filter((x) => x.vertrag_id === V.v3b.id && x.monat === '2025-08').map((x) => [x.datum, x.betrag_ct]),
  [['2025-08-20', 98000], ['2025-08-20', 18000], ['2025-08-20', 11000]]);
gleich('Neumann erst ab 11/2025', zeilen.filter((x) => x.vertrag_id === V.v4.id && x.monat <= '2025-10').length, 0);
gleich('Krume USt 19 % auf 1.900 €', zeilen.find((x) => x.vertrag_id === V.v5.id && x.monat === '2025-01' && /^USt/.test(x.posten))?.betrag_ct, 36100);

// ---------- 4. Payments ----------
const kt = Object.fromEntries(db.konten(o).map((k) => [k.nr, k.id]));
const bank = kt[1200];
const kontoVon = (k) => db.kontoVon('miete', V[k].id).id;
const ZAHLUNGEN = {};
const zahle = (k, datum, ct) => {
  (ZAHLUNGEN[k] ??= []).push({ datum, ct });
  db.buchen({ objekt_id: o, datum, text: `Zahlung ${k}`, art: 'bank', positionen: [{ soll_id: bank, haben_id: kontoVon(k), betrag_ct: ct }] });
};
const STICHTAG = '2026-10-16';
for (const k of Object.keys(V)) {
  for (const monat of monate('2025-01', '2026-10')) {
    const s = erwartetesSoll(k, monat);
    if (!s) continue;
    let ct = s.summe, datum = s.datum;
    if (k === 'v1' && monat === '2025-09') { zahle(k, datum, 50000); zahle(k, '2025-10-20', s.summe - 50000); continue; }
    if (k === 'v1' && monat === '2026-09') continue; // missed: October's payment settles September
    if (k === 'v2' && monat >= '2026-03') ct = s.summe - 3000; // keeps paying the rent before the graduated step
    if (k === 'v3b' && (monat === '2026-08' || monat === '2026-09')) continue;
    if (k === 'v2' && monat === '2025-12') datum = '2026-01-15';
    zahle(k, datum, ct);
  }
}
zahle('v3b', '2026-10-15', 50000); // first instalment

// Expected open items: payments settle the oldest month first; a month not paid in full stays open with its whole charge.
function erwarteteOP(k, stichtag) {
  const lasten = monate('2025-01', '2026-12').map((m) => erwartetesSoll(k, m)).filter((s) => s && s.datum <= stichtag);
  let gezahlt = (ZAHLUNGEN[k] ?? []).filter((z) => z.datum <= stichtag).reduce((s, z) => s + z.ct, 0);
  const offen = [];
  for (const l of lasten) {
    const b = Math.min(gezahlt, l.summe);
    gezahlt -= b;
    if (b < l.summe) offen.push({ datum: l.datum, soll_ct: l.summe, bezahlt_ct: b, offen_ct: l.summe - b });
  }
  return { offen, guthaben_ct: gezahlt };
}
for (const k of Object.keys(V)) {
  const op = db.offenePostenKonto(kontoVon(k), STICHTAG);
  gleich(`Offene Posten ${k}`, { offen: op.offen.map((x) => ({ datum: x.datum, soll_ct: x.soll_ct, bezahlt_ct: x.bezahlt_ct, offen_ct: x.offen_ct })), guthaben_ct: op.guthaben_ct }, erwarteteOP(k, STICHTAG));
}
// By hand: Meier missed September, October's payment settled it → October open in full (1.105 €), not a part.
gleich('Meier: Oktober voll offen', db.offenePostenKonto(kontoVon('v1'), STICHTAG).offen.map((x) => [x.monat, x.offen_ct, x.status]), [['2026-10', 110500, 'nicht bezahlt']]);
gleich('Becker: 8 × 30 € zu wenig → Oktober Rest 240 €', db.offenePostenKonto(kontoVon('v2'), STICHTAG).offen.map((x) => [x.monat, x.offen_ct]), [['2026-10', 24000]]);

// ---------- 5. Instalment plan (Wagner: August and September 2026 missed, plan agreed 20.9.) ----------
const rp = db.ratenplanAnlegen({ konto_id: kontoVon('v3b'), datum: '2026-09-20', betrag_ct: 254000, rate_ct: 50000, erste_rate: '2026-10-15' });
const st = db.ratenplanStand(rp, STICHTAG);
// Paid after the plan: October rent 1.270 € (settles August) + 500 € → September rest 770 € open; October itself is new arrears.
gleich('Ratenplan getilgt', st.getilgt_ct, 254000 - 77000);
gleich('Ratenplan neue Rückstände', st.neue_rueckstaende_ct, 127000);
gleich('Ratenplan Raten', st.raten.map((r) => [r.faellig, r.betrag_ct]), [['2026-10-15', 50000], ['2026-11-15', 50000], ['2026-12-15', 50000], ['2027-01-15', 50000], ['2027-02-15', 50000], ['2027-03-15', 4000]]);

// ---------- 6. Notice periods (§ 573c BGB; Saturday counts, but not as the last day) ----------
const KUENDIGUNG = [
  ['mieter', '2026-10-05', '2026-12-31', true],   // Oct 1 Thu, 2 Fri, 3 Sat = holiday, 5 Mon = 3rd working day
  ['mieter', '2026-10-06', '2027-01-31', false],
  ['mieter', '2025-11-04', '2026-01-31', true],   // Nov 1 Sat counts → Sat, Mon, Tue
  ['mieter', '2025-11-05', '2026-02-28', false],
  ['mieter', '2027-04-05', '2027-06-30', true],   // Apr 1 Thu, 2 Fri, 3 Sat would be 3rd → last day on a Saturday moves to Monday
  ['vermieter', '2026-10-05', '2027-03-31', true], // Meier since 1.4.2020: more than 5 years → 6 months
];
for (const [durch, zugang, zum, rechtzeitig] of KUENDIGUNG) {
  const r = db.kuendigungBerechnen({ vertrag_id: V.v1.id, durch, zugang });
  gleich(`Kündigung ${durch} Zugang ${zugang}`, [r.zum, r.rechtzeitig], [zum, rechtzeitig]);
}

// ---------- 7. Deposit interest ----------
const kaution = db.kautionAnlegen(V.v1.id);
db.save('kautionen', { id: kaution, art: 'konto', zinssatz: 0.25 });
db.save('kautionsbewegungen', { kaution_id: kaution, datum: '2020-04-01', art: 'einzahlung', betrag_ct: 234000 });
// Credited at each year's end and earning interest from then on (§ 551 Abs. 3 BGB):
// 2020: 234000 × 0.25 % × 275/366 = 439.55 → 440 · 2021: 234440 × 0.25 % = 586.10 → 586 · 2022: 235026 → 587.57 → 588
// 2023: 235614 → 589.04 → 589 · 2024: 236203 → 590.51 → 591 · 2025 to 30.12.: 236794 × 0.25 % × 364/365 = 590.36 → 590
gleich('Kautionszinsen bis 31.12.2025 mit Zinseszins', db.kautionZinsVorschlag(kaution, '2025-12-31'), 440 + 586 + 588 + 589 + 591 + 590);
{
  // A top-up in the middle of the year keeps the half year before it; a payout lowers the balance from its date.
  const k2 = db.kautionAnlegen(V.v5.id);
  db.save('kautionen', { id: k2, art: 'konto', zinssatz: 1 });
  db.save('kautionsbewegungen', { kaution_id: k2, datum: '2024-01-01', art: 'einzahlung', betrag_ct: 100000 });
  db.save('kautionsbewegungen', { kaution_id: k2, datum: '2024-07-01', art: 'einzahlung', betrag_ct: 50000 });
  // 182 days × 100000 × 1 % / 366 = 497.27 plus 183 days × 150000 × 1 % / 366 = 750.00
  gleich('Kautionszinsen: Nachzahlung verliert den Zeitraum davor nicht', db.kautionZinsVorschlag(k2, '2024-12-31'), 1247);
  db.save('kautionsbewegungen', { kaution_id: k2, datum: '2024-12-31', art: 'zinsen', betrag_ct: 1247 });
  // From the interest entry: 1 day of 2024 on 151247 = 4.13 → 4 (credited), then 364 days of 2025 on 151251 = 1508.37
  gleich('Kautionszinsen: ab der letzten Zinsbuchung', db.kautionZinsVorschlag(k2, '2025-12-31'), 4 + 1508);
  const k3 = db.kautionAnlegen(V.v6.id);
  db.save('kautionen', { id: k3, art: 'konto', zinssatz: 1 });
  db.save('kautionsbewegungen', { kaution_id: k3, datum: '2024-01-01', art: 'einzahlung', betrag_ct: 100000 });
  db.save('kautionsbewegungen', { kaution_id: k3, datum: '2024-07-01', art: 'auszahlung', betrag_ct: 40000 });
  // 497.27 + 183 days × 60000 × 1 % / 366 = 300.00
  gleich('Kautionszinsen: Auszahlung zählt ab ihrem Tag', db.kautionZinsVorschlag(k3, '2024-12-31'), 797);
  db.remove('kautionen', k2);
  db.remove('kautionen', k3);
}

// ---------- 8. Loan ----------
const darlehen = db.darlehenSpeichern({ objekt_id: o, bank: 'Sparkasse', betrag_ct: 30000000, auszahlung: '2024-05-15', zinssatz: 3.5, tilgung_satz: 2, erste_rate: '2024-06-30' });
const tp = db.tilgungsplan(darlehen);
{
  const rate = Math.round(30000000 * 5.5 / 100 / 12);
  let rest = 30000000;
  const jahre = {};
  const z = [];
  for (let i = 0; rest > 0 && i < 600; i++) {
    const d = new Date(Date.UTC(2024, 5 + i, 1)).toISOString().slice(0, 7);
    const zins = Math.round(rest * 3.5 / 100 / 12);
    const tilgung = Math.min(rest, rate - zins);
    rest -= tilgung;
    z.push([d, zins, tilgung, rest]);
    const j = (jahre[d.slice(0, 4)] ??= [0, 0]);
    j[0] += zins; j[1] += tilgung;
  }
  gleich('Darlehen Rate', tp.rate_ct, 137500);
  gleich('Darlehen erste 3 Monate', tp.zeilen.slice(0, 3).map((x) => [x.monat, x.zins_ct, x.tilgung_ct, x.rest_ct]), z.slice(0, 3));
  gleich('Darlehen Laufzeit', tp.zeilen.length, z.length);
  gleich('Darlehen Zinsen 2025', tp.jahre.find((j) => j.jahr === '2025').zins_ct, jahre['2025'][0]);
}

// ---------- 9. Operating costs 2025 and the service-charge statement ----------
const kosten = (nr, datum, ct, text) => db.buchen({ objekt_id: o, datum, text, positionen: [{ soll_id: kt[nr], haben_id: bank, betrag_ct: ct }] });
for (const d of ['2025-02-15', '2025-05-15', '2025-08-15', '2025-11-15']) kosten(40100, d, 46250, 'Grundsteuer');
kosten(40200, '2025-12-10', 187220, 'Wasser');
kosten(40300, '2025-12-10', 124820, 'Abwasser');
kosten(40600, '2025-06-30', 123600, 'Müllabfuhr');
kosten(40900, '2025-12-20', 41280, 'Allgemeinstrom');
kosten(41300, '2025-01-20', 234567, 'Gebäudeversicherung');
kosten(41400, '2025-12-31', 180000, 'Hauswart');
kosten(40800, '2025-10-01', 96000, 'Gartenpflege');
kosten(41000, '2025-12-15', 987654, 'Gas');
kosten(45000, '2025-12-31', 120000, 'Verwaltung'); // not allocable
kosten(41510, '2025-03-01', 30000, 'Kabel-TV');  // not allocable since 1.7.2024
db.save('konten', { id: kt[41400], schluessel_id: db.schluessel(o).find((s) => s.typ === 'einheiten').id });
// Heat meters per unit; readings are the state at the end of the day.
const waerme = db.save('umlageschluessel', { objekt_id: o, bezeichnung: 'Wärmeverbrauch', einheit: 'Einh.', typ: 'zaehler', zaehler_art: 'waerme' });
const Z = {};
for (const k of ['WE01', 'WE02', 'WE03', 'WE04', 'GE01']) Z[k] = db.save('zaehler', { objekt_id: o, einheit_id: E[k].id, art: 'waerme', nummer: `W-${k}`, einheit: 'Einh.', faktor: 1 });
const ABLESUNG = {
  '2024-12-31': { WE01: 1000, WE02: 500, WE03: 2000, WE04: 300, GE01: 4000 },
  '2025-06-20': { WE03: 2810 },
  '2025-08-15': { WE03: 2850 },
  '2025-10-09': { WE04: 420 },
  '2025-12-31': { WE01: 2450, WE02: 1610, WE03: 3600, WE04: 1210, GE01: 7600 },
};
for (const [d, w] of Object.entries(ABLESUNG)) db.ablesung(d, Object.fromEntries(Object.entries(w).map(([k, x]) => [Z[k], x])));
const CO2 = { co2_kg: 18000, co2_kosten_ct: 99000 };
const nk = db.nkAbrechnung(o, '2025-01-01', '2025-12-31', { heizung: 'intern', verbrauchsanteil: 70, ...CO2, leerstand_personen: 1 });

{
  // Segments by unit: contracts and vacancies. A contract counts for the rent months it is charged for: from the 1st of
  // the month of moving in (the next month with "from the next month") to the end of the month of moving out.
  const VON = '2025-01-01', BIS = '2025-12-31', JAHR = 365;
  const monatsletzter = (d) => `${d.slice(0, 7)}-${pad(tageImMonat(...d.slice(0, 7).split('-').map(Number)))}`;
  const zeitraumMonate = (v) => {
    let von = `${v.beginn.slice(0, 7)}-01`;
    if (v.beginn > von && v.teilmonat_beginn === 'folgemonat') von = plusTage(monatsletzter(v.beginn), 1);
    return { von, bis: v.ende ? monatsletzter(v.ende) : '9999-12-31' };
  };
  const seg = [];
  for (const [ek, e] of Object.entries(E)) {
    const vs = Object.entries(V).filter(([, v]) => v.einheit === ek && zeitraumMonate(v).von <= BIS && zeitraumMonate(v).bis >= VON).sort((a, b) => (a[1].beginn < b[1].beginn ? -1 : 1));
    let cursor = VON;
    for (const [vk, v] of vs) {
      const z = zeitraumMonate(v);
      const a = z.von > VON ? z.von : VON, b = z.bis < BIS ? z.bis : BIS;
      if (a > cursor) seg.push({ ek, vk: null, von: cursor, bis: plusTage(a, -1) });
      seg.push({ ek, vk, von: a, bis: b });
      cursor = plusTage(b, 1);
    }
    if (cursor <= BIS) seg.push({ ek, vk: null, von: cursor, bis: BIS });
  }
  for (const s of seg) s.tage = tageInkl(s.von, s.bis);
  gleich('Abschnitte', nk.ergebnisse.map((e) => [e.segment.einheit.id, e.segment.vertrag?.id ?? null, e.segment.von, e.segment.bis]),
    seg.map((s) => [E[s.ek].id, s.vk ? V[s.vk].id : null, s.von, s.bis]));
  // Allocation keys.
  const flaeche = (s) => E[s.ek].flaeche * s.tage / JAHR;
  const flaecheGesamt = Object.values(E).reduce((x, e) => x + e.flaeche, 0);
  const personen = (s) => (s.vk ? V[s.vk].personen_anzahl : E[s.ek].art === 'Wohnung' ? 1 : 0) * s.tage / JAHR;
  const personenGesamt = seg.reduce((x, s) => x + personen(s), 0);
  const einheiten = (s) => s.tage / JAHR;
  // Meter reading at the end of a day, linear in between.
  const stand = (ek, d) => {
    const st = Object.entries(ABLESUNG).filter(([, w]) => w[ek] != null).map(([dd, w]) => [dd, w[ek]]).sort();
    if (d <= st[0][0]) return st[0][1];
    for (let i = 1; i < st.length; i++) if (d <= st[i][0]) return st[i - 1][1] + (st[i][1] - st[i - 1][1]) * (tageInkl(st[i - 1][0], d) - 1) / (tageInkl(st[i - 1][0], st[i][0]) - 1);
    return st.at(-1)[1];
  };
  const verbrauch = (s) => (Z[s.ek] ? stand(s.ek, s.bis) - stand(s.ek, plusTage(s.von, -1)) : 0);
  const verbrauchGesamt = Object.keys(Z).reduce((x, ek) => x + stand(ek, BIS) - stand(ek, '2024-12-31'), 0);
  const POSTEN = [
    ['Grundsteuer', 185000, flaeche, flaecheGesamt], ['Wasserversorgung', 187220, personen, personenGesamt], ['Entwässerung', 124820, personen, personenGesamt],
    ['Müllbeseitigung', 123600, personen, personenGesamt], ['Gartenpflege', 96000, flaeche, flaecheGesamt], ['Allgemeinstrom / Beleuchtung', 41280, flaeche, flaecheGesamt],
    ['Sach- und Haftpflichtversicherung', 234567, flaeche, flaecheGesamt], ['Hauswart', 180000, einheiten, Object.keys(E).length],
    ['Heizkosten (Brennstoff, Wartung) – Grundkosten (30 %)', 987654 - Math.round(987654 * 0.7), flaeche, flaecheGesamt],
    ['Heizkosten (Brennstoff, Wartung) – Verbrauchskosten (70 %)', Math.round(987654 * 0.7), verbrauch, verbrauchGesamt],
  ];
  gleich('NK Posten', nk.posten.filter((p) => !p.co2).map((p) => [p.label, p.gesamt_ct]).sort(), POSTEN.map(([l, ct]) => [l, ct]).sort());
  const kg = 18000 / flaecheGesamt;
  // § 5 Abs. 1 S. 3 CO2KostAufG: the value is rounded to one decimal before the step is looked up (F-049) – exact check.
  gleich('CO₂ kg/m² (auf eine Nachkommastelle gerundet)', nk.co2.kg_pro_qm, Math.round(kg * 10) / 10);
  gleich('CO₂ Stufe (42–47 kg → 70 %)', nk.co2.vermieter_prozent, 70);
  const heizGesamt = 987654;
  // Shares in whole cents by the largest remainder (Hare-Niemeyer): each exact share rounded down, then the largest
  // remainders (ties: in order) get one cent more until the shares add up to the amount.
  const hare = (ct, gewichte, gesamt) => {
    const genau = gewichte.map((g) => Math.abs(ct) * g / gesamt);
    const teile = genau.map((x) => Math.floor(x));
    const fehlt = Math.round(genau.reduce((a, b) => a + b, 0)) - teile.reduce((a, b) => a + b, 0);
    [...genau.keys()].sort((a, b) => (genau[b] - teile[b]) - (genau[a] - teile[a]) || a - b).slice(0, fehlt).forEach((i) => teile[i]++);
    return teile.map((t) => (ct < 0 ? -t : t));
  };
  const verteilt = Object.fromEntries(POSTEN.map(([l, ct, f, g]) => [l, hare(ct, seg.map(f), g)]));
  const co2Je = hare(-Math.round(99000 * 70 / 100), seg.map((_, i) => verteilt[POSTEN[8][0]][i] + verteilt[POSTEN[9][0]][i]), heizGesamt);
  gleich('NK: die Anteile jeder Kostenart ergeben genau ihren Betrag, auch die CO₂-Gutschrift', nk.posten.map((p, j) => nk.ergebnisse.reduce((s, e) => s + e.anteile[j].ct, 0)),
    nk.posten.map((p) => p.gesamt_ct));
  for (const [i, s] of seg.entries()) {
    const anteile = Object.fromEntries(POSTEN.map(([l]) => [l, verteilt[l][i]]));
    const co2 = co2Je[i];
    const kostenSoll = Object.values(anteile).reduce((x, y) => x + y, 0) + co2;
    // Advance payments charged (by due date) within the segment.
    let bk = 0, hk = 0;
    if (s.vk) for (const m of monate('2025-01', '2025-12')) {
      const e = erwartetesSoll(s.vk, m);
      if (e && e.datum >= s.von && e.datum <= s.bis) { bk += e.posten['BK-Vorauszahlung'] ?? 0; hk += e.posten['HK-Vorauszahlung'] ?? 0; }
    }
    const e = nk.ergebnisse[i];
    const ist = Object.fromEntries(nk.posten.map((p, j) => [p.co2 ? 'co2' : p.label, e.anteile[j].ct]));
    gleich(`NK ${s.ek} ${s.vk ?? 'Leerstand'} Anteile`, ist, { ...anteile, co2 });
    gleich(`NK ${s.ek} ${s.vk ?? 'Leerstand'} Ergebnis`, [e.kosten_ct, e.bk_vz_ct, e.hk_vz_ct, e.ergebnis_ct, e.ust_ct],
      [kostenSoll, bk, hk, kostenSoll - bk - hk, s.vk && V[s.vk].ust_satz ? Math.round((kostenSoll - bk - hk) * V[s.vk].ust_satz / 100) : 0]);
  }
  // Not allocable costs stay out; the check flags TV fees booked as allocable antenna costs.
  kosten(41500, '2025-03-01', 12000, 'Kabelanschluss TV-Gebühren');
  const pr = db.nkPruefung(o, '2025-01-01', '2025-12-31', { heizung: 'intern', verbrauchsanteil: 70, ...CO2 });
  gleich('NK-Prüfung meldet Kabel-TV als Fehler', pr.punkte.some((x) => x.stufe === 'fehler' && /Kabel-TV/.test(x.text)), true);
}

// ---------- 10. 15 % rule, Anlage V, VAT ----------
kosten(45100, '2026-03-10', 2500000, 'Dachreparatur');
const an = db.anschaffungsnah(o)[0];
gleich('15-%-Grenze', [an.gebaeude_ct, an.grenze_ct, an.frist], [97200000, 14580000, '2027-05-01']);
gleich('15-%-Grenze netto (19 % heraus)', an.summe_netto_ct, Math.round(2500000 / 1.19));
db.buchen({ objekt_id: o, datum: '2025-04-10', text: 'USt Q1', positionen: [{ soll_id: db.konten(o).find((k) => k.kategorie === 'ust_fa').id, haben_id: bank, betrag_ct: 108300 }] });
{
  // Cash received in 2025 by category: payments settle charges in date order.
  const ein = {};
  const kat = { Miete: 'miete', Sonstiges: 'sonst', 'BK-Vorauszahlung': 'bk', 'HK-Vorauszahlung': 'hk', 'USt 19 %': 'ust19' };
  for (const k of Object.keys(V)) {
    let rest = (ZAHLUNGEN[k] ?? []).filter((z) => z.datum <= '2025-12-31').reduce((s, z) => s + z.ct, 0);
    const lasten = monate('2025-01', '2026-12').map((m) => erwartetesSoll(k, m)).filter(Boolean).sort((a, b) => (a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : 0));
    for (const l of lasten) for (const [p, ct] of Object.entries(l.posten)) { const x = Math.min(rest, ct); rest -= x; if (x) ein[kat[p]] = (ein[kat[p]] ?? 0) + x; }
  }
  const av = db.anlageV(o, 2025);
  const zeile = (t) => av.einnahmen.find(([l]) => l.startsWith(t))?.[1] ?? 0;
  gleich('Anlage V Mieteinnahmen', zeile('Mieteinnahmen'), (ein.miete ?? 0) + (ein.sonst ?? 0));
  gleich('Anlage V Umlagen', zeile('Umlagen'), (ein.bk ?? 0) + (ein.hk ?? 0));
  gleich('Anlage V vereinnahmte USt', zeile('Vereinnahmte'), ein.ust19);
  const afa = Math.round(Math.round((120000000 + 9600000) * 75 / 100) * 2 / 100);
  gleich('Anlage V AfA', av.werbungskosten.find(([l]) => /AfA/.test(l))[1], afa);
  const kostenSumme = 185000 + 187220 + 124820 + 123600 + 41280 + 234567 + 180000 + 96000 + 987654 + 120000 + 30000 + 12000;
  gleich('Anlage V Werbungskosten gesamt', av.summe_werbungskosten_ct, afa + kostenSumme + 108300);
  const ust = db.ustUebersicht(o, 2025, { zeitraum: 'quartal', versteuerung: 'soll' });
  gleich('USt Q1 (Soll)', [ust.zeilen[0].kz81_bemessung_ct, ust.zeilen[0].kz81_steuer_ct, ust.zeilen[0].kz83_ct, ust.zeilen[0].gezahlt_ct], [570000, 108300, 108300, 0]);
  gleich('USt Q2 an das Finanzamt gezahlt', ust.zeilen[1].gezahlt_ct, 108300);
  const ist = db.ustUebersicht(o, 2025, { zeitraum: 'monat', versteuerung: 'ist' });
  gleich('USt Ist Jan', ist.zeilen[0].kz81_steuer_ct, 36100);
}

// ---------- 11. Owners' association ----------
const w = db.neuesObjekt({ bezeichnung: 'WEG Parkallee 12', art: 'weg', strasse: 'Parkallee 12', plz: '10117', ort: 'Berlin' });
const WE = [['W1', 70, 250], ['W2', 70, 250], ['W3', 85, 300], ['W4', 55, 200]].map(([b, f, mea], i) => ({ b, mea, id: db.save('einheiten', { objekt_id: w, nr: i + 1, bezeichnung: b, art: 'Wohnung', wohnflaeche: f, mea }) }));
const eig = (i, p, beginn, hg, rl, ende = null) => db.save('eigentum', { einheit_id: WE[i].id, person_id: p, beginn, ende, hausgeld_ct: hg, ruecklage_ct: rl, faelligkeitstag: 1 });
const EIG = [
  { e: 0, id: eig(0, person('Eva', 'Ost'), '2015-01-01', 30000, 6000), von: '2025-01-01', bis: '2025-12-31' },
  { e: 1, id: eig(1, person('Udo', 'Süd', { anrede: 'Herr' }), '2015-01-01', 30000, 6000, '2025-06-30'), von: '2025-01-01', bis: '2025-06-30' },
  { e: 1, id: eig(1, person('Ina', 'West'), '2025-07-01', 30000, 6000), von: '2025-07-01', bis: '2025-12-31' },
  { e: 2, id: eig(2, person('Max', 'Nord', { anrede: 'Herr' }), '2010-01-01', 36000, 7200), von: '2025-01-01', bis: '2025-12-31' },
  { e: 3, id: eig(3, person('Ali', 'Mitte', { anrede: 'Herr' }), '2012-01-01', 24000, 4800), von: '2025-01-01', bis: '2025-12-31' },
];
db.sollstellung(w, '2025-01', '2025-12');
const wk = Object.fromEntries(db.konten(w).map((k) => [k.nr, k.id]));
db.buchen({ objekt_id: w, datum: '2024-12-31', text: 'Eröffnung Rücklage', positionen: [{ soll_id: wk[1210], haben_id: wk[30000], betrag_ct: 2000000 }] });
const wkosten = (nr, datum, ct, gegen = wk[1200]) => db.buchen({ objekt_id: w, datum, text: 'Kosten', positionen: [{ soll_id: wk[nr], haben_id: gegen, betrag_ct: ct }] });
wkosten(41300, '2025-01-15', 240000);
wkosten(41400, '2025-12-31', 360000);
wkosten(45000, '2025-12-31', 144000);
wkosten(40900, '2025-12-20', 48000);
wkosten(45400, '2025-09-01', 500000, wk[1210]);
const wa = db.wegAbrechnung(w, '2025-01-01', '2025-12-31');
{
  const mea = (x, tage) => WE[x.e].mea * tage / 365;
  const anz = (x, tage) => tage / 365;
  // Accounts in number order: power (MEA), insurance (MEA), caretaker (MEA), administrator fee (per unit).
  const P2 = [[48000, mea, 1000], [240000, mea, 1000], [360000, mea, 1000], [144000, anz, 4]];
  for (const x of EIG) {
    const tage = tageInkl(x.von, x.bis);
    const anteile = P2.map(([ct, f, g]) => Math.round(ct * f(x, tage) / g));
    const monateAnz = monate(x.von.slice(0, 7), x.bis.slice(0, 7)).length;
    const hgNetto = (EIG.find((y) => y.id === x.id) && x.e === 2 ? 36000 - 7200 : x.e === 3 ? 24000 - 4800 : 30000 - 6000) * monateAnz;
    const e = wa.ergebnisse.find((r) => r.segment.vertrag.id === x.id);
    const kostenSoll = anteile.reduce((a, b) => a + b, 0);
    gleich(`WEG ${WE[x.e].b} ${x.von} Anteile/Ergebnis`, [e.anteile.map((a) => a.ct), e.kosten_ct, e.hausgeld_soll_ct, e.ergebnis_ct], [anteile, kostenSoll, hgNetto, kostenSoll - hgNetto]);
  }
  gleich('WEG: die Anteile jedes Kontos ergeben genau seine Kosten', wa.posten.map((p, j) => wa.ergebnisse.reduce((s, e) => s + e.anteile[j].ct, 0)), wa.posten.map((p) => p.gesamt_ct));
  gleich('WEG Rücklage', [wa.ruecklage.anfang_ct, wa.ruecklage.zufuehrung_soll_ct, wa.ruecklage.entnahmen_ct, wa.ruecklage.ende_ct],
    [2000000, 12 * (6000 + 6000 + 7200 + 4800), 500000, 2000000 + 12 * 24000 - 500000]);
  // Budget plan 2026: monthly house money rounded up to whole euros, costs and reserve separately.
  const plan = [[wk[41300], 250000], [wk[41400], 370000], [wk[45000], 150000], [wk[40900], 50000]];
  const wp = db.wirtschaftsplanBerechnen(w, 2026, plan.map(([konto_id, betrag_ct]) => ({ konto_id, betrag_ct })), 300000, null);
  const k2 = [[250000, 'mea'], [370000, 'mea'], [150000, 'anz'], [50000, 'mea']];
  for (const [i, e] of WE.entries()) {
    const kosten = k2.reduce((s, [ct, t]) => s + Math.round(t === 'mea' ? ct * e.mea / 1000 : ct / 4), 0);
    const rl = Math.round(300000 * e.mea / 1000);
    const z = wp.zeilen.find((x) => x.einheit.id === e.id);
    gleich(`Wirtschaftsplan ${e.b}`, [z.kosten_ct, z.ruecklage_ct, z.monat_hausgeld_ct, z.monat_ruecklage_ct],
      [kosten, rl, Math.ceil(kosten / 1200) * 100 + Math.ceil(rl / 1200) * 100, Math.ceil(rl / 1200) * 100]);
    void i;
  }
}

// ---------- 12. Rent increase checks ----------
{
  const p = db.mieterhoehungPruefen(V.v1.id, 95000, '2027-01-01', null, '2026-10-10');
  // Last increase 1.8.2025: 15 months → 1.11.2026; received 10.10.2026 → effect from 1.1.2027; consent by 31.12.2026.
  gleich('§ 558 Fristen', [p.frist_ok, p.jahresfrist_ok, p.wirkung_frueh, p.zustimmung_bis], [true, true, '2027-01-01', '2026-12-31']);
  // Rent 3 years before 1.1.2027 (1.1.2024): 780 € → cap 20 % = 936 €; 950 € exceeds it.
  gleich('§ 558 Kappung', [p.basis_ct, p.grenze_ct, p.kappung_ok], [78000, 93600, false]);
  const p2 = db.mieterhoehungPruefen(V.v2.id, 66000, '2026-12-01', null, '2026-08-20');
  // Becker: last change 1.3.2026 (graduated step) → request only from 1.3.2027, effect only from 1.6.2027.
  gleich('§ 558 Sperrfristen nach Staffel', [p2.jahresfrist_ok, p2.verlangen_ab, p2.frist_ok, p2.frueheste_wirkung], [false, '2027-03-01', false, '2027-06-01']);
}

// ---------- 13. Booking the statement, reminder fees, long tenancies ----------
{
  const liste = nk.ergebnisse.filter((e) => e.segment.vertrag).map((e) => ({ konto_id: e.segment.konto_id, ergebnis_ct: e.ergebnis_ct + e.ust_ct }));
  db.abrechnungBuchen(o, 'nk_ergebnis', '2026-05-31', 'Betriebskostenabrechnung 2025', liste);
  const meier = nk.ergebnisse.find((e) => e.segment.vertrag?.id === V.v1.id);
  const op = db.offenePostenKonto(kontoVon('v1'), '2026-06-01');
  if (meier.ergebnis_ct > 0) gleich('Nachzahlung Meier als eigener offener Posten', op.offen.map((x) => [x.datum, x.offen_ct]), [['2026-05-31', meier.ergebnis_ct]]);
  else gleich('Guthaben Meier', op.guthaben_ct, -meier.ergebnis_ct);
  db.mahnen({ konto_id: kontoVon('v2'), stufe: 1, gebuehr_ct: 500, frist: '2026-10-30', datum: STICHTAG, offen_ct: 24000 });
  gleich('Mahngebühr als Forderung', db.offenePostenKonto(kontoVon('v2'), STICHTAG).summe_ct, 24000 + 500 + Math.max(0, nk.ergebnisse.filter((e) => e.segment.vertrag?.id === V.v2.id).reduce((x, e) => x + e.ergebnis_ct, 0))
    - Math.max(0, -nk.ergebnisse.filter((e) => e.segment.vertrag?.id === V.v2.id).reduce((x, e) => x + e.ergebnis_ct, 0)));
  // Schulz since 1.1.2018: more than 8 years at receipt → 9 months for the landlord.
  const r = db.kuendigungBerechnen({ vertrag_id: V.v3.id, durch: 'vermieter', zugang: '2026-10-05' });
  gleich('Vermieterkündigung nach 8 Jahren', [r.frist_monate, r.zum], [9, '2027-06-30']);
}

// ---------- 14. E-invoices (EN 16931) ----------
{
  const er = require('../electron/erechnung.cjs');
  const fs = require('node:fs');
  const lies = (f) => er.lesen(fs.readFileSync(require('node:path').join(__dirname, 'testdaten', f), 'utf8'));
  const cii = lies('erechnung-cii.xml'), ubl = lies('erechnung-ubl.xml');
  gleich('ZUGFeRD (CII)', [cii.syntax, cii.nummer, cii.datum, cii.faellig, cii.verkaeufer.name, cii.verkaeufer.ust_id, cii.iban, cii.netto_ct, cii.ust_ct, cii.zahlbetrag_ct, cii.zeilen.length],
    ['CII', 'RE-2026-0815', '2026-09-14', '2026-09-28', 'Sanitär Krüger GmbH', 'DE123456789', 'DE02120300000000202051', 31840, 6050, 37890, 2]);
  gleich('XRechnung (UBL)', [ubl.syntax, ubl.nummer, ubl.datum, ubl.faellig, ubl.verkaeufer.name, ubl.leistung_von, ubl.leistung_bis, ubl.netto_ct, ubl.ust_ct, ubl.zahlbetrag_ct],
    ['UBL', '2026/4711', '2026-10-02', '2026-10-30', 'Gartenbau Grün & Söhne', '2026-07-01', '2026-09-30', 45000, 8550, 53550]);
  gleich('Kein E-Rechnungs-XML', er.lesen('<?xml version="1.0"?><Document><BkToCstmrStmt/></Document>'), null);
  // Positions add up: net = sum of line totals, gross = net + VAT.
  gleich('CII Summen stimmen', [cii.zeilen.reduce((x, z) => x + z.netto_ct, 0), cii.netto_ct + cii.ust_ct], [cii.netto_ct, cii.brutto_ct]);
}

// ---------- 15. New contract, payment by hand (report of 16.10.2026: 800 € warm, 400 € paid, no arrears shown) ----------
// The charges used to appear only with the next hourly run, so the payment counted as credit. Relative to the
// current month so it holds whenever the test runs: the automation started last month.
{
  const rohDb = open(':memory:');
  const t = api(rohDb);
  const HEUTE = require('../electron/zeit.cjs').heute(); // local date like the program (F-048)
  const monatPlus = (m, n) => { const [y, mm] = m.split('-').map(Number); return new Date(Date.UTC(y, mm - 1 + n, 1)).toISOString().slice(0, 7); };
  const M = HEUTE.slice(0, 7), VM = monatPlus(M, -1), VVM = monatPlus(M, -2), NM = monatPlus(M, 1);
  const letzterTag = (m) => `${m}-${pad(tageImMonat(...m.split('-').map(Number)))}`;
  t.setzeEinstellungen({ bundesland: 'BE', auto_soll_ab: VM });
  const ob = t.neuesObjekt({ bezeichnung: 'Testhaus', art: 'miete', strasse: 'Teststr. 1', plz: '10115', ort: 'Berlin' });
  const eh = [1, 2, 3].map((nr) => t.save('einheiten', { objekt_id: ob, nr, bezeichnung: `WE0${nr}`, art: 'Wohnung', wohnflaeche: 60 }));
  const pe = ['Test', 'Zukunft', 'Irrtum'].map((n) => t.save('personen', { anrede: 'Herr', vorname: 'Max', nachname: n }));
  const vertrag = (i, beginn, extra = {}) => t.save('mietverhaeltnisse', { einheit_id: eh[i], person_id: pe[i], beginn, kaltmiete_ct: 60000, bk_vz_ct: 12000, hk_vz_ct: 8000,
    personen_anzahl: 1, faelligkeitstag: 0, teilmonat_beginn: 'anteilig', teilmonat_ende: 'anteilig', ust_satz: 0, ...extra });
  const soll = (vid) => Object.fromEntries(Object.entries(t.buchungen(ob, {}).filter((b) => b.art === 'soll' && b.soll_id === t.kontoVon('miete', vid).id)
    .reduce((m, b) => ({ ...m, [b.monat]: (m[b.monat] ?? 0) + b.betrag_ct }), {})).sort());
  const bank = t.konten(ob).find((k) => k.nr === 1200).id;
  const zahlung = (vid, ct) => t.buchen({ objekt_id: ob, datum: HEUTE, text: 'Zahlung', positionen: [{ soll_id: bank, haben_id: t.kontoVon('miete', vid).id, betrag_ct: ct }] });

  const vt = vertrag(0, `${VM}-01`);
  const kk = t.kontoVon('miete', vt).id;
  gleich('Neuer Vertrag: Forderungen sofort gebucht, nicht erst beim nächsten Lauf', soll(vt), { [VM]: 80000, [M]: 80000 });
  gleich('... fällig am 3. Werktag', [...new Set(t.buchungen(ob, {}).filter((b) => b.art === 'soll').map((b) => b.datum))].sort(), [dritterWerktagMiete(VM), dritterWerktagMiete(M)].sort());
  gleich('Stündlicher Lauf bucht nichts doppelt', t.automatikLauf().erzeugt, 0);
  zahlung(vt, 40000);
  const faelligM = dritterWerktagMiete(M) <= HEUTE, verzugM = dritterWerktagMiete(M) < HEUTE;
  gleich('800 € fällig, 400 € gezahlt: 400 € offen', t.offenePostenKonto(kk, HEUTE).offen.map((x) => [x.monat, x.offen_ct, x.status]),
    [[VM, 40000, 'teilweise bezahlt'], ...(faelligM ? [[M, 80000, 'nicht bezahlt']] : [])]);
  gleich('Vertragsseite: Rückstand', t.vertragAkte('miete', vt).vertrag.ueberfaellig_ct, 40000 + (verzugM ? 80000 : 0));
  const ks = t.kontoStatus(kk, HEUTE);
  gleich('Zahlungsformular: Stand und nächste Fälligkeit', [ks.saldo_ct, ks.guthaben_ct, ks.naechste.datum, ks.naechste.betrag_ct],
    [40000 + (faelligM ? 80000 : 0), 0, faelligM ? dritterWerktagMiete(NM) : dritterWerktagMiete(M), 80000]);

  // Corrections reach the charges at once: contract amount, rent change from this month, its removal.
  t.save('mietverhaeltnisse', { id: vt, kaltmiete_ct: 70000 });
  gleich('Vertrag korrigiert: Forderungen folgen', soll(vt), { [VM]: 90000, [M]: 90000 });
  const an = t.save('anpassungen', { vertrag_typ: 'miete', vertrag_id: vt, gueltig_ab: `${M}-01`, grund: 'erhoehung', kaltmiete_ct: 75000 });
  gleich('Mietanpassung ab diesem Monat', soll(vt), { [VM]: 90000, [M]: 95000 });
  t.remove('anpassungen', an);
  gleich('Mietanpassung gelöscht', soll(vt), { [VM]: 90000, [M]: 90000 });
  // Start on the 15th of last month: the full month (rent is a monthly amount, never by day), due on the day of moving in.
  t.save('mietverhaeltnisse', { id: vt, beginn: `${VM}-15` });
  gleich('Beginn am 15.: voller Monat, nicht tageweise', soll(vt), { [VM]: 90000, [M]: 90000 });
  gleich('... fällig am 3. Werktag ab Einzug (E-13, F-042)', [...new Set(t.buchungen(ob, {}).filter((b) => b.art === 'soll' && b.monat === VM).map((b) => b.datum))], [dritterWerktagAbHand(`${VM}-15`)]);
  t.save('mietverhaeltnisse', { id: vt, teilmonat_beginn: 'anteilig' });
  gleich('... „anteilig“ (alte Einstellung) wird zum vollen Monat', [t.get('mietverhaeltnisse', vt).teilmonat_beginn, soll(vt)], ['voll', { [VM]: 90000, [M]: 90000 }]);
  t.save('mietverhaeltnisse', { id: vt, teilmonat_beginn: 'folgemonat' });
  gleich('... erst ab Folgemonat', soll(vt), { [M]: 90000 });

  // A start before the automation: the months before are offered, not booked by themselves.
  t.save('mietverhaeltnisse', { id: vt, beginn: `${VVM}-01`, teilmonat_beginn: 'anteilig' });
  gleich('Früherer Beginn: Monate davor nur angeboten', [t.sollAbgleich('miete', vt).fehlend.map((f) => [f.monat, f.betrag_ct]), soll(vt)],
    [[[VVM, 90000]], { [VM]: 90000, [M]: 90000 }]);
  t.sollAbgleich('miete', vt, { nachholen: true });
  gleich('... nach Zustimmung gebucht', soll(vt), { [VVM]: 90000, [VM]: 90000, [M]: 90000 });
  t.save('mietverhaeltnisse', { id: vt, kaltmiete_ct: 60000 });
  gleich('Ältere Monate: Änderung wird angeboten, nicht still gebucht', [t.sollAbgleich('miete', vt).aenderungen.map((a) => [a.monat, a.alt_ct, a.neu_ct]), soll(vt)],
    [[[VVM, 90000, 80000]], { [VVM]: 90000, [VM]: 80000, [M]: 80000 }]);
  gleich('Sollstellung zeigt die Abweichung', t.sollstellung(ob, VVM, VVM, true).filter((z) => z.abweichend).map((z) => [z.posten, z.vorhanden_ct, z.betrag_ct]), [['Miete', 70000, 60000]]);
  gleich('Prüfbericht meldet die Abweichung', t.pruefbericht().punkte.some((p) => p.schluessel.startsWith(`sollabw:miete:${vt}:`)), true);
  t.setzeEinstellungen({ festgeschrieben_bis: letzterTag(VVM) });
  t.sollAbgleich('miete', vt, { anwenden: true });
  gleich('Festgeschriebener Monat bleibt unverändert', [t.sollAbgleich('miete', vt).aenderungen.map((a) => [a.monat, a.gesperrt]), soll(vt)[VVM]], [[[VVM, true]], 90000]);
  // Lifting the lock is only possible by maintenance directly in the database (the API refuses it, F-003).
  rohDb.prepare(`DELETE FROM einstellungen WHERE schluessel = 'festgeschrieben_bis'`).run();
  t.sollAbgleich('miete', vt, { anwenden: true });
  gleich('... nach Aufheben der Sperre angepasst', [soll(vt)[VVM], t.sollAbgleich('miete', vt).aenderungen.length], [80000, 0]);

  // New contracts start on the 1st of next month by default: a payment before that is credit, the first rent is shown.
  const vz = vertrag(1, `${NM}-01`);
  zahlung(vz, 40000);
  const opz = t.offenePostenKonto(t.kontoVon('miete', vz).id, HEUTE);
  gleich('Beginn nächster Monat: nichts fällig, Zahlung als Guthaben', [soll(vz), opz.offen.length, opz.guthaben_ct], [{}, 0, 40000]);
  gleich('... erste Fälligkeit angezeigt', t.vertragAkte('miete', vz).naechste, { monat: NM, datum: dritterWerktagMiete(NM), betrag_ct: 80000 });

  // A contract entered by mistake can be deleted while it only carries automatic charges; with a payment it stays.
  const vi = vertrag(2, `${VM}-01`);
  const ki = t.kontoVon('miete', vi).id;
  t.remove('mietverhaeltnisse', vi);
  gleich('Irrtümlicher Vertrag gelöscht samt Forderungen', [t.get('mietverhaeltnisse', vi) ?? null, t.get('konten', ki) ?? null,
    t.buchungen(ob, {}).filter((b) => b.soll_id === ki).length], [null, null, 0]);
  let meldung = null;
  try { t.remove('mietverhaeltnisse', vt); } catch (e) { meldung = e.message; }
  gleich('Vertrag mit Zahlung bleibt', /Zahlungen/.test(meldung ?? ''), true);

  // Automation switched off: saving books nothing, the months are offered.
  t.setzeEinstellungen({ auto_soll: '0' });
  const va = vertrag(2, `${VM}-01`);
  gleich('Automatik aus: nichts gebucht, Monate angeboten', [soll(va), t.sollAbgleich('miete', va).fehlend.map((f) => f.monat)], [{}, [VM, M]]);
}

// ---------- 16. Key figures and self-use (pick of 16.10.2026: K1–K7, K9, M1–M5, M7, E1–E5, N1–N5, Z1) ----------
// A small house: EG (60 m², Anna), 1. OG (80 m², Bernd until 31.05.2025, vacant June/July, Carla from 01.08.2025),
// DG (100 m², the landlord's own flat since 01.06.2024, 2 persons) and a parking space (Paul). Every figure is recomputed
// here on its own: payments in first-in-first-out order, shares by area and day, keys by person-days.
{
  const S = '2026-10-16';
  const k = api(open(':memory:'));
  k.setzeEinstellungen({ bundesland: 'BE', verwalter_name: 'Test', auto_soll: '0' });
  const ko = k.neuesObjekt({ bezeichnung: 'Testhaus Selbstnutzung', art: 'miete', strasse: 'Teststr. 1', plz: '10115', ort: 'Berlin',
    kaufpreis_ct: 60000000, kaufnebenkosten_ct: 4800000, kaufdatum: '2024-03-01', gebaeudeanteil: 80, afa_satz: 2,
    vergleichsmiete_ct: 1200, mietspiegel_von_ct: 1000, mietspiegel_bis_ct: 1400 });
  const FL = { A: 60, B: 80, C: 100, P: 0 };
  const KE = {};
  [['A', 'EG', 'Wohnung'], ['B', '1. OG', 'Wohnung'], ['C', 'DG', 'Wohnung'], ['P', 'Stellplatz', 'Stellplatz']]
    .forEach(([x, b, art], i) => { KE[x] = k.save('einheiten', { objekt_id: ko, nr: i + 1, bezeichnung: b, art, wohnflaeche: FL[x] }); });
  const kp = (n) => k.save('personen', { vorname: 'Test', nachname: n });
  const KV = {
    anna: { einheit: 'A', person_id: kp('Anna'), beginn: '2022-01-01', kaltmiete_ct: 60000, bk_vz_ct: 12000, hk_vz_ct: 8000, personen_anzahl: 2, faelligkeitstag: 0, kaution_ct: 180000 },
    bernd: { einheit: 'B', person_id: kp('Bernd'), beginn: '2020-06-01', ende: '2025-05-31', kaltmiete_ct: 80000, bk_vz_ct: 15000, hk_vz_ct: 10000, personen_anzahl: 1, faelligkeitstag: 0 },
    carla: { einheit: 'B', person_id: kp('Carla'), beginn: '2025-08-01', kaltmiete_ct: 96000, bk_vz_ct: 16000, hk_vz_ct: 11000, personen_anzahl: 3, faelligkeitstag: 0 },
    paul: { einheit: 'P', person_id: kp('Paul'), beginn: '2023-01-01', kaltmiete_ct: 5000, bk_vz_ct: 0, hk_vz_ct: 0, personen_anzahl: 0, faelligkeitstag: 1 },
  };
  for (const v of Object.values(KV)) {
    const { einheit, ...row } = v;
    v.id = k.save('mietverhaeltnisse', { ...row, einheit_id: KE[einheit], teilmonat_beginn: 'anteilig', teilmonat_ende: 'anteilig', ust_satz: 0 });
  }
  const selbstId = k.save('selbstnutzung', { einheit_id: KE.C, beginn: '2024-06-01', personen: 2 });
  k.sollstellung(ko, '2025-01', '2026-10');
  const kkt = Object.fromEntries(k.konten(ko).map((x) => [x.nr, x.id]));
  const kbank = kkt[1200];
  const kKonto = (x) => k.kontoVon('miete', KV[x].id).id;
  const KZAHL = {};
  const kzahle = (x, datum, ct, text = `Zahlung ${x}`) => {
    (KZAHL[x] ??= []).push({ datum, ct });
    return k.buchen({ objekt_id: ko, datum, text, art: 'bank', positionen: [{ soll_id: kbank, haben_id: kKonto(x), betrag_ct: ct }] });
  };
  const faellig = (x, m) => (KV[x].faelligkeitstag === 0 ? dritterWerktagMiete(m) : werktagAbHand(`${m}-${pad(KV[x].faelligkeitstag)}`));
  const summeMonat = (x) => KV[x].kaltmiete_ct + KV[x].bk_vz_ct + KV[x].hk_vz_ct;
  for (const m of monate('2025-01', '2026-10')) {
    // Anna: March 2026 five days late, September 2026 missed. Carla: September and October 2026 missed.
    if (m === '2026-03') kzahle('anna', plusTage(faellig('anna', m), 5), summeMonat('anna'));
    else if (m !== '2026-09') kzahle('anna', faellig('anna', m), summeMonat('anna'));
    if (m <= '2025-05') kzahle('bernd', faellig('bernd', m), summeMonat('bernd'));
    if (m >= '2025-08' && m <= '2026-08') kzahle('carla', faellig('carla', m), summeMonat('carla'));
    kzahle('paul', faellig('paul', m), 5000);
  }
  const KOST = [];
  const kkosten = (nr, datum, ct, text, einheit_id = null) => {
    KOST.push({ nr, datum, ct });
    return k.buchen({ objekt_id: ko, datum, text, einheit_id, positionen: [{ soll_id: kkt[nr], haben_id: kbank, betrag_ct: ct }] });
  };
  for (const d of ['2025-02-15', '2025-05-15', '2025-08-15', '2025-11-15', '2026-02-15', '2026-05-15', '2026-08-15']) kkosten(40100, d, 30000, 'Grundsteuer');
  kkosten(40200, '2025-12-10', 240000, 'Wasser');
  kkosten(41300, '2025-01-20', 120000, 'Gebäudeversicherung');
  kkosten(41400, '2025-12-31', 96000, 'Hauswart');
  kkosten(45000, '2025-12-31', 60000, 'Verwaltung');
  kkosten(45100, '2025-07-15', 300000, 'Renovierung 1. OG', KE.B);
  kkosten(45100, '2025-09-01', 200000, 'Bad DG', KE.C);
  const dach = kkosten(45100, '2025-10-01', 150000, 'Dachreparatur');
  k.steuerangabenSetzen(ko, 2025, { schuldzinsen_ct: 900000 });
  k.darlehenSpeichern({ objekt_id: ko, bank: 'Testbank', betrag_ct: 20000000, auszahlung: '2024-04-01', zinssatz: 3, tilgung_satz: 2, erste_rate: '2024-04-30', zinsbindung_bis: '2034-04-30' });
  k.save('versicherungen', { objekt_id: ko, art: 'Gebäudeversicherung', gesellschaft: 'Test-Versicherung', beitrag_ct: 125000, faellig: '2026-01-10', kuendbar_bis: '2026-11-30' });
  const kau = k.kautionAnlegen(KV.anna.id);
  k.save('kautionen', { id: kau, art: 'konto', zinssatz: 0.5, bank: 'Testbank' });
  k.save('kautionsbewegungen', { kaution_id: kau, datum: '2022-01-01', art: 'einzahlung', betrag_ct: 180000 });
  k.save('kautionsbewegungen', { kaution_id: kau, datum: '2025-12-31', art: 'zinsen', betrag_ct: 450 });
  const KZ = {};
  for (const x of ['A', 'B', 'C']) KZ[x] = k.save('zaehler', { objekt_id: ko, einheit_id: KE[x], art: 'kaltwasser', nummer: `KW-${x}`, einheit: 'm³', faktor: 1 });
  k.ablesung('2023-12-31', { [KZ.A]: 100, [KZ.B]: 200, [KZ.C]: 50 });
  k.ablesung('2024-12-31', { [KZ.A]: 160, [KZ.B]: 280, [KZ.C]: 90 });
  k.ablesung('2025-12-31', { [KZ.A]: 250, [KZ.B]: 350, [KZ.C]: 140 });

  // ----- N1: the own flat is neither vacant nor up for letting -----
  gleich('N1 Einheit selbst genutzt, nicht leer', [k.einheiten(ko).find((e) => e.id === KE.C).selbstgenutzt, k.objektKacheln('miete').find((x) => x.id === ko).leer,
    k.objektKacheln('miete').find((x) => x.id === ko).selbst, k.vermietung(ko).map((e) => e.id), k.einheitAkte(KE.C).leertage], [1, 0, 1, [], 0]);
  gleich('N1 kein Leerstand-Hinweis für die eigene Wohnung', k.hinweise().filter((h) => h.schluessel.startsWith(`leer:${ko}:`)).length, 0);
  const vUeber = k.save('mietverhaeltnisse', { einheit_id: KE.C, person_id: KV.paul.person_id, beginn: '2026-11-01', kaltmiete_ct: 100000, personen_anzahl: 1, faelligkeitstag: 0 });
  gleich('N1 Prüfbericht: Mietvertrag überschneidet die Selbstnutzung', k.pruefbericht().punkte.filter((p) => p.schluessel === `selbstmiete:${selbstId}:${vUeber}`).map((p) => p.stufe), ['fehler']);
  k.remove('mietverhaeltnisse', vUeber);
  gleich('N1 ohne Überschneidung keine Meldung', k.pruefbericht().punkte.filter((p) => /^selbst/.test(p.schluessel)).length, 0);

  // ----- N2: service charges 2025 with the landlord's own share -----
  const SEG = [
    { e: 'A', v: KV.anna.id, von: '2025-01-01', bis: '2025-12-31', personen: 2 },
    { e: 'B', v: KV.bernd.id, von: '2025-01-01', bis: '2025-05-31', personen: 1 },
    { e: 'B', v: 'leer', von: '2025-06-01', bis: '2025-07-31', personen: 1 },
    { e: 'B', v: KV.carla.id, von: '2025-08-01', bis: '2025-12-31', personen: 3 },
    { e: 'C', v: 'selbst', von: '2025-01-01', bis: '2025-12-31', personen: 2 },
    { e: 'P', v: KV.paul.id, von: '2025-01-01', bis: '2025-12-31', personen: 0 },
  ];
  const UMLAGE25 = [[120000, 'flaeche'], [240000, 'personen'], [120000, 'flaeche'], [96000, 'flaeche']];
  const wertSeg = (x, key) => (key === 'flaeche' ? FL[x.e] : x.personen) * tageInkl(x.von, x.bis) / 365;
  const gesamtKey = (key) => (key === 'flaeche' ? 240 : SEG.reduce((y, x) => y + wertSeg(x, 'personen'), 0));
  const anteilSeg = (x) => UMLAGE25.reduce((y, [ct, key]) => y + Math.round(ct * wertSeg(x, key) / gesamtKey(key)), 0);
  const nk25 = k.nkAbrechnung(ko, '2025-01-01', '2025-12-31');
  gleich('N2 Abschnitte: Mieter, Leerstand, Selbstnutzung', nk25.ergebnisse.map((e) => [e.segment.einheit.id, e.segment.vertrag?.id ?? (e.segment.selbst ? 'selbst' : 'leer'), e.segment.von, e.segment.bis]),
    SEG.map((x) => [KE[x.e], x.v, x.von, x.bis]));
  gleich('N2 Kosten je Abschnitt (eigene Wohnung mit 2 Personen)', nk25.ergebnisse.map((e) => e.kosten_ct), SEG.map(anteilSeg));
  gleich('N2 Eigenanteil getrennt vom Leerstand', [nk25.eigenanteil_ct, nk25.leerstand_ct], [anteilSeg(SEG[4]), anteilSeg(SEG[2])]);
  gleich('N2 Prüfung nennt den Eigenanteil', k.nkPruefung(ko, '2025-01-01', '2025-12-31').punkte.some((p) => p.text.includes(`entfallen ${new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(anteilSeg(SEG[4]) / 100)} (Eigenanteil)`)), true);

  // ----- N4: what the own flat costs per month (operating costs 2025, interest by area, maintenance 2023–2025) -----
  const n4 = k.selbstKosten(KE.C, S);
  gleich('N4 Kosten der eigenen Wohnung', n4.posten.map((x) => x.ct), [Math.round(anteilSeg(SEG[4]) / 12), Math.round(900000 * 100 / 240 / 12), Math.round((200000 + 150000 * 100 / 240) / 36)]);
  gleich('N4 vermietet brächte sie', [n4.fiktiv_ct, n4.qm_ct, n4.quelle, n4.monat_ct], [120000, 1200, 'objekt', n4.posten.reduce((x, p) => x + p.ct, 0)]);
  gleich('N4 nur für selbst genutzte Einheiten', k.selbstKosten(KE.A, S), null);

  // ----- N3: Anlage V 2025 only for the rented part (140 of 240 m² all year = 7/12) -----
  const A7 = 7 / 12;
  const afaGanz = Math.round((60000000 + 4800000) * 80 / 100 * 2 / 100);
  const av = k.anlageV(ko, 2025);
  gleich('N3 vermieteter Anteil nach Fläche und Tagen', [Math.round(av.selbstnutzung.anteil * 1e9), av.selbstnutzung.flaeche_vermietet], [Math.round(A7 * 1e9), 140]);
  gleich('N3 gesamt und absetzbar je Zeile', av.selbstnutzung.zeilen.map(([l, g, a]) => [l.split(' ')[0], g, a]), [
    ['Absetzung', afaGanz, Math.round(afaGanz * A7)],
    ['Schuldzinsen', 900000, Math.round(900000 * A7)],
    ['Erhaltungsaufwendungen', 650000, 300000 + Math.round(150000 * A7)],
    ['Grundsteuer,', 576000, [120000, 240000, 120000, 96000].reduce((x, ct) => x + Math.round(ct * A7), 0)],
    ['Verwaltungskosten', 60000, Math.round(60000 * A7)],
  ]);
  gleich('N3 Summe Werbungskosten', av.summe_werbungskosten_ct, Math.round(afaGanz * A7) + Math.round(900000 * A7) + 300000 + Math.round(150000 * A7) + 576000 * 7 / 12 + Math.round(60000 * A7));
  gleich('N3 Jahr ohne Selbstnutzung bleibt ungeteilt', k.anlageV(ko, 2023).selbstnutzung, null);
  const erhaltung = () => k.anlageV(ko, 2025).werbungskosten.find(([l]) => l.startsWith('Erhaltung'))[1];
  k.buchungEinheitSetzen(dach, KE.C);
  const dachEigen = erhaltung();
  k.buchungEinheitSetzen(dach, KE.A);
  const dachVermietet = erhaltung();
  k.buchungEinheitSetzen(dach, null);
  gleich('N3 Dach der eigenen / einer vermieteten Einheit zugeordnet', [dachEigen, dachVermietet, erhaltung()], [300000, 450000, 300000 + Math.round(150000 * A7)]);
  // 15 % rule for the rented part: area-days from purchase (01.03.2024) to 01.03.2027, self-use from 01.06.2024.
  const a15 = 1 - 100 * tageInkl('2024-06-01', '2027-03-01') / (240 * tageInkl('2024-03-01', '2027-03-01'));
  const geb15 = Math.round(Math.round((60000000 + 4800000) * 80 / 100) * a15);
  const w15 = k.anschaffungsnah(ko)[0];
  gleich('15 % anteilig: Gebäudeteil und Grenze', [w15.gebaeude_ct, w15.grenze_ct], [geb15, Math.round(geb15 * 0.15)]);
  gleich('15 % anteilig: Kosten (vermietet voll, eigene nicht, Haus anteilig)', [w15.summe_netto_ct, w15.summe_brutto_ct],
    [Math.round(300000 / 1.19) + Math.round(Math.round(150000 / 1.19) * a15), 300000 + Math.round(150000 * a15)]);

  // ----- N5: yield of the rented part, or as if the own flat were let at the comparative rent -----
  const r25 = k.rendite(ko, new Date().getFullYear() - 2024).zeilen.find((z) => z.jahr === 2025);
  const kostenTeil = 300000 + Math.round(150000 * A7) + [120000, 240000, 120000, 96000].reduce((x, ct) => x + Math.round(ct * A7), 0) + Math.round(60000 * A7);
  gleich('N5 Kaltmiete und Umlagen 2025 (alles pünktlich bezahlt)', [r25.ist_kaltmiete_ct, r25.umlagen_ct],
    [12 * 60000 + 5 * 80000 + 5 * 96000 + 12 * 5000, 12 * 20000 + 5 * 25000 + 5 * 27000]);
  gleich('N5 vermieteter Teil: Kosten, Überschuss, Kaufpreisanteil', [r25.selbst.kosten_ct, r25.selbst.netto_ct, r25.selbst.invest_ct],
    [kostenTeil, r25.ist_kaltmiete_ct + r25.umlagen_ct - kostenTeil, Math.round(64800000 * A7)]);
  gleich('N5 Rendite vermieteter Teil', r25.selbst.netto_rendite.toFixed(9), (r25.selbst.netto_ct / (64800000 * A7) * 100).toFixed(9));
  gleich('N5 als ob vermietet', [r25.selbst.fiktiv_kaltmiete_ct, r25.selbst.eigenanteil_ct, r25.selbst.fiktiv_netto_ct, r25.selbst.fiktiv_netto_rendite.toFixed(9)],
    [1440000, anteilSeg(SEG[4]), r25.netto_ct + 1440000 + anteilSeg(SEG[4]), ((r25.netto_ct + 1440000 + anteilSeg(SEG[4])) / 64800000 * 100).toFixed(9)]);
  k.steuerangabenSetzen(ko, 2025, { schuldzinsen_ct: 900000, zins_anteil: 90 });
  gleich('N3 eigener Zinsanteil 90 %', k.anlageV(ko, 2025).werbungskosten.find(([l]) => l === 'Schuldzinsen')[1], 810000);
  gleich('N4 Zinsen mit eigenem Satz: 10 % trägt die eigene Wohnung', k.selbstKosten(KE.C, S).posten[1].ct, Math.round(900000 * 0.1 / 12));

  // ----- M1–M3: payment behaviour, calendar and account history, recomputed in first-in-first-out order -----
  function erwartet(x, stichtag, anzahl = 24) {
    const lasten = monate('2025-01', '2026-10').filter((m) => `${m}-31` >= KV[x].beginn && (!KV[x].ende || `${m}-01` <= KV[x].ende))
      .map((m) => ({ monat: m, datum: faellig(x, m), ct: summeMonat(x) })).filter((l) => l.datum <= stichtag);
    const zahlungen = (KZAHL[x] ?? []).filter((z) => z.datum <= stichtag).sort((a, b) => a.datum.localeCompare(b.datum));
    let schwelle = 0;
    const gesamt = zahlungen.reduce((y, z) => y + z.ct, 0);
    for (const l of lasten) {
      l.von = schwelle; schwelle += l.ct;
      let lauf = 0;
      l.am = gesamt >= schwelle ? zahlungen.find((z) => (lauf += z.ct) >= schwelle).datum : null;
      l.bezahlt = Math.max(0, Math.min(l.ct, gesamt - l.von));
    }
    const [y, m] = stichtag.split('-').map(Number);
    const liste = Array.from({ length: anzahl }, (_, i) => {
      const d = new Date(Date.UTC(y, m - anzahl + i, 1)).toISOString().slice(0, 7);
      const l = lasten.find((q) => q.monat === d);
      if (!l) return [d, 'keine', 0];
      if (!l.am) return [d, l.datum === stichtag ? 'kuenftig' : 'offen', l.datum === stichtag ? 0 : tageInkl(l.datum, stichtag) - 1];
      return l.am <= l.datum ? [d, 'puenktlich', 0] : [d, 'verspaetet', tageInkl(l.datum, l.am) - 1];
    });
    const due = liste.filter(([, st]) => ['puenktlich', 'verspaetet', 'offen'].includes(st));
    const punkte = due.reduce((s2, [, st, t]) => s2 + (st === 'puenktlich' ? 100 : st === 'verspaetet' ? Math.max(0, 100 - 4 * t) : 0), 0);
    const offen = due.filter(([, st]) => st === 'offen').length;
    const score = due.length ? Math.max(0, Math.min(100, Math.round(punkte / due.length - 15 * offen))) : null;
    return { liste, score, label: score >= 85 ? 'zuverlässig' : score >= 70 ? 'meist pünktlich' : score >= 60 ? 'unregelmäßig' : 'kritisch', lasten };
  }
  for (const x of ['anna', 'carla', 'paul']) {
    const z = k.zahlungsverhalten('miete', KV[x].id, { stichtag: S });
    const e = erwartet(x, S);
    gleich(`M2 Zahlungskalender ${x}`, z.monate.map((q) => [q.monat, q.status, q.tage ?? 0]), e.liste);
    gleich(`M1 Zahlungsverhalten ${x}`, [z.score, z.label], [e.score, e.label]);
  }
  gleich('M1 von Hand: Anna 19 pünktlich, März 5 Tage, September 32 Tage, Oktober offen', (() => {
    const z = k.zahlungsverhalten('miete', KV.anna.id, { stichtag: S });
    return [z.faellig, z.puenktlich, z.verspaetet, z.offen, z.score, z.monate.find((q) => q.monat === '2026-09').tage];
  })(), [22, 19, 2, 1, Math.round((19 * 100 + 80) / 22 - 15), 32]);
  const verlauf = k.kontoverlauf('miete', KV.anna.id, { stichtag: S });
  gleich('M3 Kontoverlauf Anna (Monatsende und heute)', [verlauf.length, verlauf.slice(0, -2).every((p) => p.ct === 0), verlauf.slice(-2)],
    [24, true, [{ datum: '2026-09-30', ct: 80000 }, { datum: S, ct: 80000 }]]);

  // ----- M4, M5, M7 -----
  const mk = k.mieterKennzahlen(KV.anna.id, S);
  gleich('M4 Mietverhältnis in Zahlen', [mk.fakten.jahre, mk.fakten.monate, mk.fakten.gezahlt_ct, mk.fakten.kalt_aenderung, mk.fakten.frist_monate],
    [4, 9, KZAHL.anna.reduce((x, z) => x + z.ct, 0), 0, 3]);
  // § 558: unchanged since 01.01.2022, receipt in three days → effect 01.01.2027; 12,00 €/m² × 60 m² = 720 €, cap 20 % of 600 € = 720 €.
  gleich('M4 nächste Schritte', mk.fakten.schritte.map((x) => [x.datum, x.art, x.plus_ct ?? null]), [['2027-01-01', '558', 12000], ['2027-01-01', 'frist', null]]);
  gleich('M5 Miete je m² im Vergleich', [mk.vergleich.qm_ct, mk.vergleich.haus_ct, mk.vergleich.von_ct, mk.vergleich.bis_ct, mk.vergleich.mittel_ct],
    [1000, Math.round((60000 + 96000) / 140), 1000, 1400, 1200]);
  gleich('M7 Kaution', [mk.kaution.vereinbart_ct, mk.kaution.bestand_ct, mk.kaution.raten, mk.kaution.zinsen_vorjahr_ct, mk.kaution.quote], [180000, 180450, 1, 450, 1]);

  // ----- E1–E4 for the 1st floor (Bernd → 61 days vacant → Carla) -----
  const ek = k.einheitKennzahlen(KE.B, S);
  // Vacancy costs whole months without rent: June and July (not 61/365 of a year's rent).
  const leer61 = 2 * 80000;
  gleich('E1 Belegung seit 2020', ek.belegung.segmente.map((x) => [x.art, x.von, x.bis, x.tage, x.entgangen_ct ?? null]), [
    ['miete', '2020-06-01', '2025-05-31', tageInkl('2020-06-01', '2025-05-31'), null], ['leer', '2025-06-01', '2025-07-31', 61, leer61],
    ['miete', '2025-08-01', S, tageInkl('2025-08-01', S), null]]);
  gleich('E1 Quote und Wechsel', [ek.belegung.quote.toFixed(9), ek.belegung.wechsel, ek.belegung.leer_jahr],
    [(1 - 61 / tageInkl('2020-06-01', S)).toFixed(9), 1, 0]);
  gleich('E2 Ertrag je Jahr (Soll, gezahlt, Kosten der Einheit)', ek.ertrag.map((x) => [x.jahr, x.soll_ct, x.ist_ct, x.kosten_ct]),
    [[2025, 5 * 80000 + 5 * 96000, 5 * 80000 + 5 * 96000, 300000], [2026, 10 * 96000, 8 * 96000, 0]]);
  gleich('E4 Mieterwechsel', [ek.wechsel.posten.map((x) => [x.label, x.ct]), ek.wechsel.summe_ct, ek.wechsel.schnitt_jahre.toFixed(9)],
    [[['Leerstand 61 Tage (2 Monate ohne Miete)', leer61], ['Renovierung und Reparaturen', 300000]], leer61 + 300000,
      ((tageInkl('2020-06-01', '2025-05-31') + tageInkl('2025-08-01', S)) / 2 / 365.25).toFixed(9)]);
  const e3 = k.einheitKennzahlen(KE.A, S).verbrauch;
  gleich('E3 Kaltwasser je m² gegen Haus und Vorjahr', e3.map((x) => [x.art, x.jahr, x.wert, x.vorjahr, x.qm, x.haus_qm, x.aenderung]),
    [['kaltwasser', 2025, 90, 60, 1.5, 210 / 240, 50]]);
  gleich('E3 großer Sprung wird gemeldet (nur EG: +50 %)', k.verbrauchSpruenge(S).map((x) => [x.einheit_id, x.art, x.aenderung]), [[KE.A, 'kaltwasser', 50]]);
  gleich('E3 Hinweis im Cockpit', k.hinweise().some((h) => h.schluessel === `verbrauch:${KE.A}:kaltwasser:2025`), true);

  // ----- E5: house view by floor -----
  gleich('E5 Hausansicht', k.hausansicht(ko, 'miete', S).map((f) => [f.name, f.einheiten.map((x) => [x.id, x.status, x.betrag_ct ?? 0])]), [
    ['DG', [[KE.C, 'selbst', 0]]], ['1. OG', [[KE.B, 'rueckstand', 246000]]], ['EG', [[KE.A, 'rueckstand', 80000]]], ['Außen', [[KE.P, 'vermietet', 0]]]]);

  // ----- Cockpit -----
  const c = k.cockpitKennzahlen('miete', S);
  gleich('K1 Mieteingang Oktober (älteste Monate zuerst bezahlt)', [c.eingang.soll_ct, c.eingang.ist_ct, c.eingang.offen.map((x) => [x.vertrag_id, x.offen_ct, x.faellig])],
    [80000 + 123000 + 5000, 5000, [[KV.carla.id, 123000, faellig('carla', '2026-10')], [KV.anna.id, 80000, faellig('anna', '2026-10')]]]);
  gleich('K3 Rückstände nach Alter', [c.rueckstaende.stufen.map((x) => x.ct), c.rueckstaende.summe_ct], [[80000 + 123000, 123000, 0, 0], 326000]);
  gleich('K3 § 543: zwei Monatsmieten offen', c.rueckstaende.p543.map((x) => [x.vertrag_id, x.ct, x.monatsmieten, x.folge]), [[KV.carla.id, 246000, 2, true]]);
  const c2 = k.cockpitKennzahlen('miete', '2026-06-30');
  gleich('K2 Vermietung 12 Monate (Fläche × Tage, eigene Wohnung zählt nicht; Leerstand Juli = 1 Monatsmiete)', [c2.vermietung.quote.toFixed(9), c2.vermietung.leerstand_ct, c2.vermietung.vermietet, c2.vermietung.selbst, c2.vermietung.leer],
    [((60 * 365 + 80 * 334) / (60 * 365 + 80 * 365)).toFixed(9), 80000, 3, 1, 0]);
  // K4: expected rent at the share and delay of the last 12 months, loan instalments, insurance, last year's recurring costs.
  const quote = (x) => { const e = erwartet(x, S, 12); const due = e.lasten.filter((l) => l.datum >= '2025-11-01'); return due.reduce((y, l) => y + l.bezahlt, 0) / due.reduce((y, l) => y + l.ct, 0); };
  const verzug = (x) => { const e = erwartet(x, S, 12).liste.filter(([, st]) => st === 'puenktlich' || st === 'verspaetet'); return Math.round(e.reduce((y, [, st, t]) => y + (st === 'verspaetet' ? t : 0), 0) / e.length); };
  const EIN = [];
  for (const x of ['anna', 'carla', 'paul']) for (const m of ['2026-11', '2026-12', '2027-01']) {
    const d = plusTage(faellig(x, m), verzug(x));
    if (d <= '2027-01-14') EIN.push([d, Math.round(summeMonat(x) * quote(x))]);
  }
  const AUS = [['2026-10-30', -83333], ['2026-11-30', -83333], ['2026-12-30', -83333], ['2027-01-10', -125000], ['2026-11-15', -30000], ['2026-12-10', -240000], ['2026-12-31', -96000], ['2026-12-31', -60000]];
  const EREIG = [...EIN, ...AUS].sort((a, b) => a[0].localeCompare(b[0]) || a[1] - b[1]);
  gleich('K4 erwartete Ein- und Ausgänge', c.vorschau.ereignisse.map((x) => [x.datum, x.ct]), EREIG);
  const start = Object.values(KZAHL).flat().reduce((x, z) => x + z.ct, 0) - KOST.reduce((x, z) => x + z.ct, 0);
  let lauf = start, tief = { datum: S, ct: start };
  for (let n = 1; n <= 90; n++) {
    const d = plusTage(S, n);
    lauf += EREIG.filter(([dd]) => dd === d).reduce((x, [, ct]) => x + ct, 0);
    if (lauf < tief.ct) tief = { datum: d, ct: lauf };
  }
  gleich('K4 Start, Ende, tiefster Punkt', [c.vorschau.start_ct, c.vorschau.ende_ct, c.vorschau.tief.datum, c.vorschau.tief.ct], [start, lauf, tief.datum, tief.ct]);
  const summeZ = (von, bis) => Object.values(KZAHL).flat().filter((z) => z.datum >= von && z.datum <= bis).reduce((x, z) => x + z.ct, 0);
  const summeK = (von, bis) => KOST.filter((z) => z.datum >= von && z.datum <= bis).reduce((x, z) => x + z.ct, 0);
  gleich('K5 Jahresvergleich', c.vergleich.zeilen.map((x) => [x.ct, x.vorjahr_ct]), [
    [summeZ('2026-01-01', S), summeZ('2025-01-01', '2025-10-16')], [summeK('2026-01-01', S), summeK('2025-01-01', '2025-10-16')],
    [summeZ('2026-01-01', S) - summeK('2026-01-01', S), summeZ('2025-01-01', '2025-10-16') - summeK('2025-01-01', '2025-10-16')],
    [summeZ('2026-01-01', S) - summeK('2026-01-01', S), summeZ('2025-01-01', '2025-10-16') - summeK('2025-01-01', '2025-10-16')]]);
  gleich('K6 Mieterhöhungs-Radar (EG § 558 +120 € ab 01.01.2027; 1. OG schon bei der Vergleichsmiete)',
    [c.radar.summe_ct, c.radar.eintraege.map((x) => [x.vertrag_id, x.art, x.ab, x.plus_ct, x.neu_ct])], [12000, [[KV.anna.id, '558', '2027-01-01', 12000, 72000]]]);
  gleich('K7 Fristen der nächsten 90 Tage', c.fristen.map((x) => [x.datum, x.text.split(' (')[0], !!x.wichtig]), [
    ['2026-11-15', 'Grundsteuer', false], ['2026-11-30', 'Gebäudeversicherung', false], ['2026-12-31', 'Betriebskostenabrechnung 2025 muss beim Mieter sein', true],
    ['2026-12-31', 'Kautionszinsen gutschreiben', false], ['2027-01-10', 'Gebäudeversicherung', false]]);
  gleich('K9 Kosten 2026 nach Art', [c.kosten.gruppen.map((x) => [x.label, x.ct]), c.kosten.summe_ct, c.kosten.umlagefaehig_anteil], [[['Grundsteuer', 90000]], 90000, 1]);

  // ----- Z1: small gauges in the lists -----
  const lk = k.listenKennzahlen(ko, S);
  gleich('Z1 Mieterliste: Zahlungsverhalten und €/m²', ['anna', 'carla', 'paul'].map((x) => [lk.vertraege[KV[x].id].score, lk.vertraege[KV[x].id].qm_ct]),
    [[erwartet('anna', S).score, 1000], [erwartet('carla', S).score, 1200], [100, null]]);
  gleich('Z1 Einheitenliste: Belegung 12 Monate', ['A', 'B', 'C', 'P'].map((x) => [lk.einheiten[KE[x]].belegung, lk.einheiten[KE[x]].selbst]), [[1, false], [1, false], [1, true], [1, false]]);

  // ----- Returned direct debit and a cancelled payment (after the cockpit figures) -----
  const juni = faellig('paul', '2026-06');
  k.buchen({ objekt_id: ko, datum: '2026-06-08', text: 'Rücklastschrift Paul', art: 'bank', positionen: [{ soll_id: kKonto('paul'), haben_id: kbank, betrag_ct: 5000 }] });
  KZAHL.paul.push({ datum: '2026-06-08', ct: -5000 });
  kzahle('paul', '2026-06-20', 5000);
  const irrtum = kzahle('paul', '2026-07-10', 5000, 'Zahlung irrtümlich');
  k.buchungStornieren(irrtum, '2026-07-12');
  const zp = k.zahlungsverhalten('miete', KV.paul.id, { stichtag: S });
  gleich('M1 Rücklastschrift öffnet den Juni wieder, Storno zählt nicht', [zp.monate.find((q) => q.monat === '2026-06').status, zp.monate.find((q) => q.monat === '2026-06').tage, zp.ruecklastschriften, zp.score],
    ['verspaetet', tageInkl(juni, '2026-06-20') - 1, 1, Math.round((21 * 100 + Math.max(0, 100 - 4 * (tageInkl(juni, '2026-06-20') - 1))) / 22 - 10)]);
}

// ---------- 17. Rent is a monthly amount (report of 17.10.2026: "800 € warm, 500 € paid = 300 € missing, not a share by day") ----------
// Starts and ends in mid-month charge whole months; a rent month may run from the day of moving in; a tenant change in
// mid-month; statements by rent months or by days; flat fee and rent including operating costs; vacancy in months;
// the one-time conversion of months booked by day before.
{
  const S = '2026-10-17';
  const werktagAb = (d0, n = 3) => { let z = 0; for (let d = d0; ; d = plusTage(d, 1)) if (wochentag(d) !== 0 && wochentag(d) !== 6 && !FEIERTAGE_BE.has(d) && ++z === n) return d; };
  const haus = () => {
    const raw = open(':memory:');
    const t = api(raw);
    t.setzeEinstellungen({ bundesland: 'BE', auto_soll: '0' });
    const ob = t.neuesObjekt({ bezeichnung: 'Monatshaus', art: 'miete', strasse: 'Monatsweg 1', plz: '10115', ort: 'Berlin' });
    const bank = t.konten(ob).find((k) => k.nr === 1200).id;
    let nr = 0;
    const einheit = () => t.save('einheiten', { objekt_id: ob, nr: ++nr, bezeichnung: `WE${nr}`, art: 'Wohnung', wohnflaeche: 60 });
    const vertrag = (eh, beginn, x = {}) => t.save('mietverhaeltnisse', { einheit_id: eh, person_id: t.save('personen', { anrede: 'Herr', vorname: 'Max', nachname: `Mieter ${eh}-${beginn}` }),
      beginn, kaltmiete_ct: 60000, bk_vz_ct: 12000, hk_vz_ct: 8000, personen_anzahl: 1, faelligkeitstag: 0, ust_satz: 0, ...x });
    const konto = (vid) => t.kontoVon('miete', vid).id;
    const zahle = (vid, datum, ct) => t.buchen({ objekt_id: ob, datum, text: 'Zahlung', art: 'bank', positionen: [{ soll_id: bank, haben_id: konto(vid), betrag_ct: ct }] });
    const lasten = (vid) => t.buchungen(ob, {}).filter((b) => b.art === 'soll' && b.soll_id === konto(vid));
    const monate17 = (vid, bis = '9999-99') => {
      const m = {};
      for (const b of lasten(vid).filter((b) => b.monat <= bis)) (m[b.monat] ??= { ct: 0, datum: b.datum }).ct += b.betrag_ct;
      return Object.fromEntries(Object.entries(m).sort().map(([k, x]) => [k, [x.ct, x.datum]]));
    };
    return { raw, t, ob, bank, einheit, vertrag, konto, zahle, lasten, monate17 };
  };

  // ----- Julian's case with every start and end: 800 € warm, 500 € paid on 17.10.2026 -----
  const H = haus();
  const FAELLE = [
    // [name, start, extra, payments, expected months up to 11/2026 {monat: [ct, due]}, [overdue, due today, credit] on 17.10.,
    //  optional [day, [overdue, due today, credit]] after a later due day]. Moving in during the month is due on the
    // third working day from that day (E-13, F-042): Thu 15.10. → Mon 19.10., Sat 17.10. → Wed 21.10., Wed 16.09. → Fri 18.09.;
    // 30.09. would be 02.10., kept on 30.09. so the part month stays in September. Before that day the 500 € are credit.
    ['Beginn 01.10.', '2026-10-01', {}, [[S, 50000]], { '2026-10': [80000, '2026-10-05'], '2026-11': [80000, '2026-11-04'] }, [30000, 0, 0]],
    ['Beginn 02.10.', '2026-10-02', {}, [[S, 50000]], { '2026-10': [80000, '2026-10-05'], '2026-11': [80000, '2026-11-04'] }, [30000, 0, 0]],
    ['Beginn 15.10.', '2026-10-15', {}, [[S, 50000]], { '2026-10': [80000, '2026-10-19'], '2026-11': [80000, '2026-11-04'] }, [0, 0, 50000], ['2026-10-20', [30000, 0, 0]]],
    ['Beginn 17.10. (Samstag)', '2026-10-17', {}, [[S, 50000]], { '2026-10': [80000, '2026-10-21'], '2026-11': [80000, '2026-11-04'] }, [0, 0, 50000], ['2026-10-21', [0, 30000, 0]]],
    ['Beginn 16.09. (Monat mit 30 Tagen)', '2026-09-16', {}, [[S, 50000]], { '2026-09': [80000, '2026-09-18'], '2026-10': [80000, '2026-10-05'], '2026-11': [80000, '2026-11-04'] }, [110000, 0, 0]],
    ['Beginn 30.09. (ein Tag im September)', '2026-09-30', {}, [[S, 50000]], { '2026-09': [80000, '2026-09-30'], '2026-10': [80000, '2026-10-05'], '2026-11': [80000, '2026-11-04'] }, [110000, 0, 0]],
    ['Auszug 15.10.', '2026-09-01', { ende: '2026-10-15' }, [['2026-09-03', 80000], [S, 50000]], { '2026-09': [80000, '2026-09-03'], '2026-10': [80000, '2026-10-05'] }, [30000, 0, 0]],
    ['Beginn 01.11. (nichts fällig)', '2026-11-01', {}, [[S, 50000]], { '2026-11': [80000, '2026-11-04'] }, [0, 0, 50000]],
    ['Beginn 17.10., erst ab Folgemonat', '2026-10-17', { teilmonat_beginn: 'folgemonat' }, [[S, 50000]], { '2026-11': [80000, '2026-11-04'] }, [0, 0, 50000]],
  ].map(([name, beginn, x, z, mon, stand, spaeter]) => ({ name, vid: H.vertrag(H.einheit(), beginn, x), z, mon, stand, spaeter }));
  H.t.sollstellung(H.ob, '2026-01', '2027-03');
  for (const f of FAELLE) for (const [d, ct] of f.z) H.zahle(f.vid, d, ct);
  for (const f of FAELLE) {
    gleich(`800/500 ${f.name}: Monate voll`, H.monate17(f.vid, '2026-11'), f.mon);
    const ks = H.t.kontoStatus(H.konto(f.vid), S);
    gleich(`800/500 ${f.name}: überfällig, heute fällig, Guthaben`, [ks.ueberfaellig_ct, ks.heute_faellig_ct, ks.guthaben_ct], f.stand);
    if (f.spaeter) {
      const k2 = H.t.kontoStatus(H.konto(f.vid), f.spaeter[0]);
      gleich(`800/500 ${f.name}: am ${f.spaeter[0]}`, [k2.ueberfaellig_ct, k2.heute_faellig_ct, k2.guthaben_ct], f.spaeter[1]);
    }
  }
  gleich('800/500: nirgends ein Tagesanteil im Buchungstext', FAELLE.flatMap((f) => H.lasten(f.vid)).filter((b) => /anteilig|Tage\)/.test(b.text)).length, 0);
  gleich('800/500 Beginn 15.10.: Vertragsseite zeigt 300 € Rückstand', H.t.vertragAkte('miete', FAELLE[2].vid).vertrag.ueberfaellig_ct >= 0 && H.t.offenePostenKonto(H.konto(FAELLE[2].vid), '2026-10-20').offen.map((o) => [o.monat, o.soll_ct, o.bezahlt_ct, o.offen_ct, o.status]),
    [['2026-10', 80000, 50000, 30000, 'teilweise bezahlt']]);
  gleich('800/500 Beginn 16.09.: September und Oktober voll, 500 € auf den September', H.t.offenePostenKonto(H.konto(FAELLE[4].vid), S).offen.map((o) => [o.monat, o.offen_ct]),
    [['2026-09', 30000], ['2026-10', 80000]]);
  gleich('800/500 Cockpit: Mieteingang Oktober zählt volle Monate', (() => { const k1 = H.t.cockpitKennzahlen('miete', S).eingang; return k1.soll_ct; })(),
    FAELLE.reduce((x, f) => x + (f.mon['2026-10']?.[0] ?? 0), 0));

  // ----- Rent month from the day of moving in (the 15th to the 14th) -----
  const J = haus();
  const vj = J.vertrag(J.einheit(), '2026-10-15', { mietmonat_ab: 'einzug', ende: '2027-03-10' });
  const vj15 = J.vertrag(J.einheit(), '2026-10-15', { mietmonat_ab: 'einzug', faelligkeitstag: 15 });
  J.t.sollstellung(J.ob, '2026-01', '2027-06');
  gleich('Mietmonat ab 15.: volle Monate, fällig am 3. Werktag ab dem 15., letzter Monat 15.02.–14.03. voll', J.monate17(vj),
    Object.fromEntries(['2026-10', '2026-11', '2026-12', '2027-01', '2027-02'].map((m) => [m, [80000, werktagAb(`${m}-15`)]])));
  gleich('... Text nennt den Mietmonat', [...new Set(J.lasten(vj).filter((b) => b.monat === '2026-10').map((b) => b.text))].sort(),
    ['BK-Vorauszahlung 10/2026 (15.10.–14.11.)', 'HK-Vorauszahlung 10/2026 (15.10.–14.11.)', 'Miete 10/2026 (15.10.–14.11.)']);
  // 15 November 2026 is a Sunday: due on Monday the 16th (§ 193 BGB).
  gleich('... fällig am 15.', Object.values(J.monate17(vj15, '2026-12')).map(([, d]) => d), ['2026-10-15', '2026-11-16', '2026-12-15']);
  J.zahle(vj, S, 50000);
  gleich('... vor dem 3. Werktag kein Rückstand, danach 300 €', [J.t.kontoStatus(J.konto(vj), S).ueberfaellig_ct, J.t.kontoStatus(J.konto(vj), '2026-10-20').ueberfaellig_ct], [0, 30000]);
  gleich('... offener Posten mit Mietmonat', J.t.offenePostenKonto(J.konto(vj), '2026-10-20').offen.map((o) => o.text), ['Monatssoll 10/2026 (15.10.–14.11.)']);
  gleich('... Betriebskosten ab dem 15. (Abrechnung nach Mietmonaten)', J.t.nkAbrechnung(J.ob, '2026-01-01', '2026-12-31').ergebnisse.filter((e) => e.segment.vertrag?.id === vj).map((e) => [e.segment.von, e.segment.bis]),
    [['2026-10-15', '2026-12-31']]);
  const v31 = J.vertrag(J.einheit(), '2027-01-31', { mietmonat_ab: 'einzug' });
  const r31 = J.t.get('mietverhaeltnisse', v31);
  gleich('Mietmonat ab 31.: kürzere Monate beginnen am Monatsletzten', ['2027-01', '2027-02', '2027-03', '2027-04'].map((m) => { const x = J.t.periode(r31, m); return [x.von, x.bis]; }),
    [['2027-01-31', '2027-02-27'], ['2027-02-28', '2027-03-30'], ['2027-03-31', '2027-04-29'], ['2027-04-30', '2027-05-30']]);

  // ----- Tenant change in mid-month -----
  const W = haus();
  const ew = W.einheit();
  const alt = W.vertrag(ew, '2026-01-01', { ende: '2026-10-15' });
  const neu = W.vertrag(ew, '2026-10-16');
  W.t.sollstellung(W.ob, '2026-01', '2026-12');
  gleich('Wechsel 15./16.10. mit vollem Monat: Oktober doppelt → Prüfbericht', W.t.pruefbericht().punkte.filter((p) => p.schluessel.startsWith('doppelmonat:')).map((p) => p.schluessel), [`doppelmonat:miete:${alt}:${neu}`]);
  const info = W.t.mietbeginnInfo('miete', { id: neu, einheit_id: ew, beginn: '2026-10-16', teilmonat_beginn: 'voll', mietmonat_ab: 'erster', faelligkeitstag: 0 });
  gleich('... Formular schlägt „ab Folgemonat“ vor', [info.erste.von, info.doppelt.von, info.doppelt.bis, info.doppelt.folgemonat], ['2026-10-01', '2026-10-01', '2026-10-31', true]);
  W.t.save('mietverhaeltnisse', { id: neu, teilmonat_beginn: 'folgemonat' });
  W.t.sollAbgleich('miete', neu, { anwenden: true });
  gleich('... mit „ab Folgemonat“: Oktober nur beim Vormieter, keine Warnung', [Object.keys(W.monate17(neu, '2026-11')), Object.keys(W.monate17(alt)).at(-1),
    W.t.pruefbericht().punkte.some((p) => p.schluessel.startsWith('doppelmonat:'))], [['2026-11'], '2026-10', false]);
  const Z = haus();
  const ez = Z.einheit();
  Z.vertrag(ez, '2026-01-01', { ende: '2026-10-15' });
  Z.t.angebotSpeichern(ez, { kaltmiete_ct: 60000, bk_vz_ct: 12000, hk_vz_ct: 8000, kaution_ct: 180000, frei_ab: '2026-10-16' });
  const zr = Z.t.zusage(Z.t.save('interessenten', { einheit_id: ez, name: 'Lea Neu' }), '2026-10-16');
  gleich('Zusage nach Auszug am 15.: neuer Mieter erst ab November', [Z.t.get('mietverhaeltnisse', zr.vertrag_id).teilmonat_beginn, !!zr.folgemonat], ['folgemonat', true]);

  // ----- Service-charge statement 2025: by rent months (standard), by days, rent month from the 15th, overlap -----
  const L = haus();
  const [lx, ly, lz, lw] = [L.einheit(), L.einheit(), L.einheit(), L.einheit()];
  const xa = L.vertrag(lx, '2024-01-01', { ende: '2025-06-15' });
  const xb = L.vertrag(lx, '2025-06-16', { teilmonat_beginn: 'folgemonat' });
  const ya = L.vertrag(ly, '2025-03-15', { bk_abrechnung: 'wohntage' });
  const za = L.vertrag(lz, '2025-05-15', { mietmonat_ab: 'einzug' });
  const wa2 = L.vertrag(lw, '2024-01-01', { ende: '2025-10-15' });
  const wb2 = L.vertrag(lw, '2025-10-16');
  L.t.sollstellung(L.ob, '2024-01', '2025-12');
  const lk = Object.fromEntries(L.t.konten(L.ob).map((k) => [k.nr, k.id]));
  L.t.buchen({ objekt_id: L.ob, datum: '2025-03-01', text: 'Grundsteuer', positionen: [{ soll_id: lk[40100], haben_id: L.bank, betrag_ct: 240000 }] });
  const nkL = L.t.nkAbrechnung(L.ob, '2025-01-01', '2025-12-31');
  gleich('NK nach Mietmonaten: Abschnitte', nkL.ergebnisse.map((e) => [e.segment.einheit.id, e.segment.vertrag?.id ?? null, e.segment.von, e.segment.bis]), [
    [lx, xa, '2025-01-01', '2025-06-30'], [lx, xb, '2025-07-01', '2025-12-31'],
    [ly, null, '2025-01-01', '2025-03-14'], [ly, ya, '2025-03-15', '2025-12-31'],
    [lz, null, '2025-01-01', '2025-05-14'], [lz, za, '2025-05-15', '2025-12-31'],
    [lw, wa2, '2025-01-01', '2025-10-15'], [lw, wb2, '2025-10-16', '2025-12-31']]);
  gleich('... angerechnete BK-Vorauszahlungen je Abschnitt', nkL.ergebnisse.filter((e) => e.segment.vertrag).map((e) => e.bk_vz_ct), [6, 6, 10, 8, 10, 3].map((n) => n * 12000));
  gleich('... Grundsteuer nach Fläche und Tagen der Abschnitte', nkL.ergebnisse.map((e) => e.kosten_ct),
    nkL.ergebnisse.map((e) => Math.round(240000 * tageInkl(e.segment.von, e.segment.bis) / 365 / 4)));

  // ----- V1: flat fee and rent including operating costs -----
  const P2 = haus();
  const [pp, pi, pv] = [P2.einheit(), P2.einheit(), P2.einheit()];
  const vp = P2.vertrag(pp, '2025-01-01', { bk_art: 'pauschale', bk_vz_ct: 10000 });
  const vi = P2.vertrag(pi, '2025-01-01', { bk_art: 'inklusiv', kaltmiete_ct: 72000, bk_vz_ct: 12000 });
  const vv = P2.vertrag(pv, '2025-01-01');
  P2.t.sollstellung(P2.ob, '2025-01', '2025-12');
  const pk = P2.t.konten(P2.ob);
  const kat = (id) => pk.find((k) => k.id === id).kategorie;
  gleich('Pauschale: eigenes Ertragskonto', pk.filter((k) => k.kategorie === 'bk_pauschale').map((k) => [k.nr, k.bezeichnung]), [[60025, 'Betriebskostenpauschalen']]);
  gleich('Pauschale: monatlich als „BK-Pauschale“', P2.lasten(vp).filter((b) => b.monat === '2025-03').map((b) => [b.text, b.betrag_ct, kat(b.haben_id)]).sort(),
    [['BK-Pauschale 03/2025', 10000, 'bk_pauschale'], ['HK-Vorauszahlung 03/2025', 8000, 'hk'], ['Miete 03/2025', 60000, 'miete']]);
  gleich('Inklusivmiete: kein eigener BK-Betrag, keine BK-Forderung', [P2.t.get('mietverhaeltnisse', vi).bk_vz_ct, P2.lasten(vi).filter((b) => b.monat === '2025-03').map((b) => b.text).sort()],
    [0, ['HK-Vorauszahlung 03/2025', 'Miete 03/2025']]);
  const pkn = Object.fromEntries(pk.map((k) => [k.nr, k.id]));
  P2.t.buchen({ objekt_id: P2.ob, datum: '2025-03-01', text: 'Grundsteuer', positionen: [{ soll_id: pkn[40100], haben_id: P2.bank, betrag_ct: 180000 }] });
  P2.t.buchen({ objekt_id: P2.ob, datum: '2025-12-01', text: 'Gas', positionen: [{ soll_id: pkn[41000], haben_id: P2.bank, betrag_ct: 90000 }] });
  for (const vid of [vp, vi, vv]) P2.zahle(vid, '2025-12-31', P2.lasten(vid).reduce((x, b) => x + b.betrag_ct, 0));
  const nkP = P2.t.nkAbrechnung(P2.ob, '2025-01-01', '2025-12-31', { heizung: 'intern' });
  gleich('Pauschale/Inklusiv: nur Heizung abgerechnet, Betriebskosten trägt der Vermieter', nkP.ergebnisse.map((e) => [e.bk_art, e.kosten_ct, e.umgelegt_ct, e.nicht_umgelegt_ct, e.bk_vz_ct, e.hk_vz_ct, e.ergebnis_ct, e.neu_bk_vz_ct]),
    [['pauschale', 90000, 30000, 60000, 0, 96000, 30000 - 96000, null], ['inklusiv', 90000, 30000, 60000, 0, 96000, 30000 - 96000, null],
      ['vorauszahlung', 90000, 90000, 0, 144000, 96000, 90000 - 240000, 5000]]);
  gleich('... Summe beim Vermieter und Hinweis in der Prüfung', [nkP.pauschal_ct, P2.t.nkPruefung(P2.ob, '2025-01-01', '2025-12-31', { heizung: 'intern' }).punkte.some((p) => /nicht abgerechnet: 1\.200,00\s€ trägt der Vermieter/.test(p.text))], [120000, true]);
  const avP = P2.t.anlageV(P2.ob, 2025);
  gleich('Anlage V: Pauschale zählt zu den Umlagen', avP.einnahmen.map(([l, ct]) => [l.split(' ')[0], ct]).slice(0, 2), [['Mieteinnahmen', 12 * (60000 + 72000 + 60000)], ['Umlagen,', 12 * (10000 + 12000) + 3 * 12 * 8000]]);
  const mi = P2.t.mieterKennzahlen(vi, S);
  gleich('Inklusivmiete: kein Mietspiegel-Vergleich, § 558 mit Hinweis', [mi.vergleich.quelle, mi.vergleich.von_ct, mi.fakten.schritte.find((x) => x.art === '558')?.plus_ct ?? null,
    /Betriebskosten/.test(mi.fakten.schritte.find((x) => x.art === '558')?.text ?? '')], ['brutto', null, null, true]);
  P2.t.save('mietverhaeltnisse', { id: vp, bk_vz_ct: 0 });
  gleich('Pauschale ohne Betrag → Prüfbericht', P2.t.pruefbericht().punkte.some((p) => p.schluessel === `pauschale0:${vp}`), true);

  // ----- Vacancy in whole months: out 15.06. (June paid), in 16.08. (August paid) → only July lost -----
  const O2 = haus();
  const eo = O2.einheit();
  O2.vertrag(eo, '2024-01-01', { ende: '2026-06-15' });
  O2.vertrag(eo, '2026-08-16');
  const lo = O2.t.einheitKennzahlen(eo, S).belegung.segmente.find((x) => x.art === 'leer');
  gleich('Leerstand 16.06.–15.08.: ein Monat ohne Miete', [lo.von, lo.bis, lo.tage, lo.monate, lo.entgangen_ct], ['2026-06-16', '2026-08-15', 61, 1, 60000]);

  // ----- One-time conversion of months booked by day (database of version 0.7) -----
  const U = haus();
  const [eu1, eu2] = [U.einheit(), U.einheit()];
  const vu1 = U.vertrag(eu1, '2026-09-16');
  const vu2 = U.vertrag(eu2, '2026-08-15');
  U.t.sollstellung(U.ob, '2026-08', '2026-10');
  // As version 0.7 left it: "anteilig" set and the first month booked by day (September 15/30, August 17/31).
  for (const [vid, monat, tg, T] of [[vu1, '2026-09', 15, 30], [vu2, '2026-08', 17, 31]]) {
    U.raw.prepare(`UPDATE mietverhaeltnisse SET teilmonat_beginn = 'anteilig' WHERE id = ?`).run(vid);
    for (const b of U.lasten(vid).filter((b) => b.monat === monat)) U.raw.prepare('UPDATE buchungen SET betrag_ct = ?, text = ? WHERE id = ?')
      .run(Math.round(b.betrag_ct * tg / T), `${b.text} (anteilig ${tg}/${T} Tage)`, b.id);
  }
  U.t.setzeEinstellungen({ festgeschrieben_bis: '2026-08-31' });
  U.raw.prepare(`DELETE FROM einstellungen WHERE schluessel = 'umstellung_monatlich'`).run();
  const um = U.t.umstellungMonatlich();
  gleich('Umstellung: Teilmonat umgebucht, festgeschriebener bleibt', um.map((x) => [x.vertrag_id, x.monat, x.alt_ct, x.neu_ct, x.gebucht]),
    [[vu1, '2026-09', 30000 + 6000 + 4000, 80000, true], [vu2, '2026-08', Math.round(60000 * 17 / 31) + Math.round(12000 * 17 / 31) + Math.round(8000 * 17 / 31), 80000, false]]);
  gleich('... September jetzt voll, August unverändert', [U.monate17(vu1)['2026-09'], U.monate17(vu2)['2026-08'][0]], [[80000, '2026-09-18'], Math.round(60000 * 17 / 31) + Math.round(12000 * 17 / 31) + Math.round(8000 * 17 / 31)]);
  gleich('... Hinweis im Cockpit, nur einmal', [U.t.hinweise().some((h) => h.schluessel === 'umstellung:monatlich' && /400,00\s€ → 800,00\s€/.test(h.text)), U.t.umstellungMonatlich()], [true, null]);

  // ----- Optional part months (pick of 17.10.2026: "1 ja 2 ok aber als option") -----
  // Only where a tenancy says so: the month of moving in for its days (or an agreed amount), the month of moving out up
  // to its day. Arrears stay per charge; statements and vacancy follow the days charged.
  const T = haus();
  const teil = (tage, T0) => Math.round(60000 * tage / T0) + Math.round(12000 * tage / T0) + Math.round(8000 * tage / T0);
  const t1 = T.vertrag(T.einheit(), '2026-10-20', { teilmonat_beginn: 'teilbetrag' });
  const t2 = T.vertrag(T.einheit(), '2026-10-20', { teilmonat_beginn: 'teilbetrag', teilbetrag_beginn_ct: 30000 });
  const t3 = T.vertrag(T.einheit(), '2026-09-01', { ende: '2026-10-20', teilmonat_ende: 'teilbetrag' });
  const t4 = T.vertrag(T.einheit(), '2026-10-10', { ende: '2026-10-20', teilmonat_beginn: 'teilbetrag', teilmonat_ende: 'teilbetrag' });
  T.t.sollstellung(T.ob, '2026-01', '2026-12');
  // Tue 20.10.: Tue 20., Wed 21., Thu 22. – the part amount is due on 22.10., still in October (E-13, F-042).
  gleich('Einzug 20.10. anteilig: 12/31 je Betrag, fällig am 3. Werktag ab Einzug, ab November voll', T.monate17(t1, '2026-11'),
    { '2026-10': [teil(12, 31), '2026-10-22'], '2026-11': [80000, '2026-11-04'] });
  gleich('... Text nennt die Tage', [...new Set(T.lasten(t1).filter((b) => b.monat === '2026-10').map((b) => b.text))].sort(),
    ['BK-Vorauszahlung 10/2026 (20.10.–31.10.)', 'HK-Vorauszahlung 10/2026 (20.10.–31.10.)', 'Miete 10/2026 (20.10.–31.10.)']);
  gleich('Einzug 20.10. mit vereinbarten 300 €: aufgeteilt wie die Monatsbeträge', T.lasten(t2).filter((b) => b.monat === '2026-10').map((b) => [b.text.split(' ')[0], b.betrag_ct]).sort(),
    [['BK-Vorauszahlung', 4500], ['HK-Vorauszahlung', 3000], ['Miete', 22500]]);
  gleich('Auszug 20.10. anteilig: 20/31, normal fällig', T.monate17(t3)['2026-10'], [teil(20, 31), '2026-10-05']);
  gleich('Ein- und Auszug im selben Monat (10.–20.10.): 11/31', T.monate17(t4)['2026-10'][0], teil(11, 31));
  T.zahle(t1, '2026-10-22', 20000);
  gleich('Teilbetrag 309,68 €, 200 € gezahlt: 109,68 € offen', T.t.kontoStatus(T.konto(t1), '2026-10-25').ueberfaellig_ct, teil(12, 31) - 20000);
  const fi = T.t.mietbeginnInfo('miete', { beginn: '2026-10-20', ende: '', teilmonat_beginn: 'teilbetrag', mietmonat_ab: 'erster', faelligkeitstag: 0, kaltmiete_ct: 60000, bk_vz_ct: 12000, hk_vz_ct: 8000 });
  gleich('... Formular zeigt Teilbetrag, Tage und Fälligkeit', [fi.erste.von, fi.erste.bis, fi.erste.betrag_ct, fi.erste.datum, fi.erste.teil.tage, fi.erste.teil.tage_periode],
    ['2026-10-20', '2026-10-31', teil(12, 31), '2026-10-22', 12, 31]);
  const fe = T.t.mietbeginnInfo('miete', { beginn: '2026-09-01', ende: '2026-10-20', teilmonat_ende: 'teilbetrag', faelligkeitstag: 0, kaltmiete_ct: 60000, bk_vz_ct: 12000, hk_vz_ct: 8000 });
  gleich('... und den letzten Teilmonat', [fe.letzte.von, fe.letzte.bis, fe.letzte.betrag_ct], ['2026-10-01', '2026-10-20', teil(20, 31)]);
  gleich('Teilbetrag nur bei Mietverhältnissen, „anteilig“ bleibt voll', (() => {
    const g = T.t.save('eigentum', { einheit_id: T.einheit(), person_id: T.t.save('personen', { nachname: 'Eig' }), beginn: '2026-10-20', hausgeld_ct: 30000, teilmonat_beginn: 'teilbetrag', teilmonat_ende: 'teilbetrag' });
    const m = T.t.save('mietverhaeltnisse', { id: t1, teilmonat_beginn: 'anteilig' });
    return [T.t.get('eigentum', g).teilmonat_beginn, T.t.get('eigentum', g).teilmonat_ende, T.t.get('mietverhaeltnisse', m).teilmonat_beginn];
  })(), ['voll', 'voll', 'voll']);

  const T2 = haus();
  const [ta, tb, tc] = [T2.einheit(), T2.einheit(), T2.einheit()];
  const ta1 = T2.vertrag(ta, '2024-01-01', { ende: '2025-06-15', teilmonat_ende: 'teilbetrag' });
  const ta2 = T2.vertrag(ta, '2025-06-16', { teilmonat_beginn: 'teilbetrag' });
  const tb1 = T2.vertrag(tb, '2024-01-01', { ende: '2025-06-15' });
  const tb2 = T2.vertrag(tb, '2025-08-20', { teilmonat_beginn: 'teilbetrag' });
  const tc1 = T2.vertrag(tc, '2024-01-01', { ende: '2025-06-15' });
  const tc2 = T2.vertrag(tc, '2025-06-20', { teilmonat_beginn: 'teilbetrag' });
  T2.t.sollstellung(T2.ob, '2024-01', '2025-12');
  gleich('NK mit Teilmonaten: ab dem Einzugstag, bis zum Auszugstag', T2.t.nkAbrechnung(T2.ob, '2025-01-01', '2025-12-31').ergebnisse
    .map((e) => [e.segment.einheit.id, e.segment.vertrag?.id ?? null, e.segment.von, e.segment.bis]), [
    [ta, ta1, '2025-01-01', '2025-06-15'], [ta, ta2, '2025-06-16', '2025-12-31'],
    [tb, tb1, '2025-01-01', '2025-06-30'], [tb, null, '2025-07-01', '2025-08-19'], [tb, tb2, '2025-08-20', '2025-12-31'],
    [tc, tc1, '2025-01-01', '2025-06-19'], [tc, tc2, '2025-06-20', '2025-12-31']]);
  gleich('Wechsel 15./16.06. beide anteilig: nichts doppelt; voll bis 30.06. und anteilig ab 20.06.: 20.–30.06. doppelt',
    T2.t.pruefbericht().punkte.filter((p) => p.schluessel.startsWith('doppelmonat:')).map((p) => p.schluessel), [`doppelmonat:miete:${tc1}:${tc2}`]);
  const lb = T2.t.einheitKennzahlen(tb, '2025-12-31').belegung.segmente.find((x) => x.art === 'leer');
  gleich('Leerstand 16.06.–19.08. (Juni voll bezahlt, ab 20.08. anteilig): Juli und 19/31 August', [lb.von, lb.bis, +lb.monate.toFixed(9), lb.entgangen_ct],
    ['2025-06-16', '2025-08-19', +(1 + 19 / 31).toFixed(9), Math.round(60000 * (1 + 19 / 31))]);

  // ----- WEG: house money of the month of an owner change once; a special levy on a date goes to the owner then -----
  const G = haus();
  const wo = G.t.neuesObjekt({ bezeichnung: 'WEG Monatsplatz', art: 'weg', strasse: 'Monatsplatz 2', plz: '10115', ort: 'Berlin' });
  const [g1, g2] = [1, 2].map((nr) => G.t.save('einheiten', { objekt_id: wo, nr, bezeichnung: `W${nr}`, art: 'Wohnung', wohnflaeche: 50, mea: 500 }));
  const eigen = (eh, name, beginn, x = {}) => G.t.save('eigentum', { einheit_id: eh, person_id: G.t.save('personen', { nachname: name }), beginn, hausgeld_ct: 30000, ruecklage_ct: 5000, faelligkeitstag: 1, ...x });
  const ga = eigen(g1, 'Alt', '2020-01-01', { ende: '2026-06-15' });
  const gb = eigen(g1, 'Neu', '2026-06-16', { teilmonat_beginn: 'folgemonat' });
  eigen(g2, 'Zwei', '2020-01-01');
  G.t.sollstellung(wo, '2026-01', '2026-12');
  const hg = (vid) => { const k = G.t.kontoVon('weg', vid).id; return [...new Set(G.t.buchungen(wo, {}).filter((b) => b.art === 'soll' && b.soll_id === k && b.monat).map((b) => b.monat))].sort(); };
  gleich('WEG Wechsel 15./16.06.: Juni nur beim alten Eigentümer (voll)', [hg(ga).at(-1), hg(gb)[0]], ['2026-06', '2026-07']);
  const meaKey = G.t.schluessel(wo).find((x) => x.typ === 'mea').id;
  const su = G.t.sonderumlage(wo, { betrag_ct: 100000, schluessel_id: meaKey, datum: '2026-06-20', text: 'Sonderumlage Dach' });
  gleich('Sonderumlage am 20.06.: schuldet der Eigentümer an diesem Tag (Neu, obwohl Hausgeld erst ab Juli)', su.map((x) => [x.name, x.betrag_ct]), [['Neu', 50000], ['Zwei', 50000]]);
}

// ---------- invoices: sender, VAT, line items, labour share (§ 35a), booking with input tax, recycle bin ----------
{
  const belege = require('../electron/belege.cjs');
  const RECHNUNG = `Müller Haustechnik GmbH
Müller Haustechnik GmbH · Industriestr. 12 · 80939 München
Hausverwaltung Probe
Gartenweg 3
81675 München
Rechnung Nr. 2026-1187
Rechnungsdatum: 14.10.2026
Pos. Bezeichnung Menge Einzelpreis Gesamt
1 Heizungsventil 1 Stk 89,00 89,00
2 Arbeitszeit Geselle 1,5 Std 58,00 87,00
3 Dichtungssatz 2 Stk 6,50 13,00
4 Anfahrt pauschal 25,00
Summe netto 214,00
zzgl. 19 % MwSt 40,66
Gesamtbetrag 254,66 €
Müller Haustechnik GmbH | Geschäftsführer: Hans Müller | Amtsgericht München HRB 123456
USt-IdNr. DE123456789 | Tel. 089 123456-0 | info@mueller-haustechnik.de | www.mueller-haustechnik.de
Stadtsparkasse München | IBAN DE02 7015 0000 0000 1234 56 | BIC SSKMDEMMXXX`;
  const eigene = { namen: ['Hausverwaltung Probe'], adressen: ['Gartenweg 3 81675 München'] };
  const st = belege.stellerErkennen(RECHNUNG, eigene);
  gleich('Rechnungssteller: Name, Anschrift (nicht die eigene), Steuer- und Registerdaten',
    [st.name, st.strasse, st.plz, st.ort, st.ust_id, st.register, st.inhaber, st.telefon, st.email, st.web, st.iban, st.bic, st.bank],
    ['Müller Haustechnik GmbH', 'Industriestr. 12', '80939', 'München', 'DE123456789', 'HRB 123456, Amtsgericht München', 'Hans Müller', '089 123456-0',
      'info@mueller-haustechnik.de', 'www.mueller-haustechnik.de', 'DE02701500000000123456', 'SSKMDEMMXXX', 'Stadtsparkasse München']);
  gleich('Rechnungssteller: Adresse im Briefkopf ist nur die eigene → keine Anschrift',
    belege.stellerErkennen('Elektro Klein e.K.\nHausverwaltung Probe\nGartenweg 3\n81675 München\nRechnung', eigene)?.plz ?? null, null);
  // Company name: cut where it ends, the sender line above the window, the largest writing, checked against the domain.
  gleich('Name nach der Rechtsform abgeschnitten', ['Müller Haustechnik GmbH Sitz München Registergericht München HRB 123456', 'Bau Nord GmbH & Co. KG Hafenstraße 3',
    'Elektro Klein e.K. Inhaber Peter Klein', 'Schmidt AG, Vorstand: A. Schmidt'].map(belege.nameSchneiden),
    ['Müller Haustechnik GmbH', 'Bau Nord GmbH & Co. KG', 'Elektro Klein e.K.', 'Schmidt AG']);
  const name = (t, layout) => { const x = belege.stellerErkennen(t, eigene, layout); return [x?.name ?? null, !!x?.name_unsicher]; };
  gleich('Logo nicht lesbar: Firma aus der Fußzeile, ohne den Rest der Zeile',
    name('[LOGO]\nHausverwaltung Probe\nGartenweg 3\n81675 München\nRechnung Nr. 55\nGesamt 100,00\nMüller Haustechnik GmbH Sitz München Registergericht München HRB 123456\nTel. 089 1234 info@mueller-haustechnik.de'),
    ['Müller Haustechnik GmbH', false]);
  gleich('Absenderzeile über dem Fenster (mit Kommas)', name('M Ü L L E R\nMüller Haustechnik GmbH, Industriestr. 12, 80939 München\nHausverwaltung Probe\nGartenweg 3\n81675 München\nRechnung'),
    ['Müller Haustechnik GmbH', false]);
  gleich('Straße ohne den Namen davor', belege.stellerErkennen('Hausverwaltung Probe\nGartenweg 3\n81675 München\nRechnung\nGesamt 50,00\nElektro Klein e.K. Hauptstraße 4 10115 Berlin', eigene).strasse, 'Hauptstraße 4');
  gleich('Größte Schrift oben, passend zur Website', name('ACME\nBauservice Nord\nHausverwaltung Probe\nRechnung\nGesamt 10,00\nwww.bauservice-nord.de',
    [{ text: 'ACME', y: 40, hoehe: 90 }, { text: 'Bauservice Nord', y: 150, hoehe: 60 }, { text: 'Hausverwaltung Probe', y: 300, hoehe: 25 }, { text: 'Rechnung', y: 450, hoehe: 30 }, { text: 'Gesamt 10,00', y: 1400, hoehe: 25 }]),
    ['Bauservice Nord', false]);
  gleich('Nur erste Zeile, keine Adresse zum Gegenprüfen: unsicher', name('Schwarz Gebäudereinigung\nHausverwaltung Probe\nGartenweg 3\n81675 München\nRechnung'), ['Schwarz Gebäudereinigung', true]);
  gleich('Passt nicht zur E-Mail-Adresse: unsicher', name('Gesamt 10,00\nWeber Dach GmbH\nkontakt@gruen-garten.de'), ['Weber Dach GmbH', true]);
  gleich('Freemail-Adresse prüft nichts', [belege.domainName('weber.dach@gmail.com'), belege.domainName(null, 'www.weber-dach.de/kontakt')], [null, 'weber-dach']);
  gleich('MwSt 19 % aus „Summe netto“ und „zzgl. MwSt“', belege.steuerErkennen(RECHNUNG, 25466), [{ satz: 19, netto_ct: 21400, ust_ct: 4066 }]);
  gleich('MwSt 7 % und 19 % nebeneinander', belege.steuerErkennen('Netto 100,00\nMwSt 7% 3,50\nMwSt 19% 9,50\nGesamt 113,00', 11300),
    [{ satz: 19, netto_ct: 5000, ust_ct: 950 }, { satz: 7, netto_ct: 5000, ust_ct: 350 }]);
  gleich('MwSt-Tabelle ohne Stichwort in der Zeile', belege.steuerErkennen('MwSt-Satz Netto MwSt\n19 % 41,10 7,81\nGesamt 48,91', 4891), [{ satz: 19, netto_ct: 4110, ust_ct: 781 }]);
  gleich('„enthaltene MwSt 7 %“ (Kassenbon)', belege.steuerErkennen('Summe 10,70\nenthaltene MwSt 7 % 0,70', 1070), [{ satz: 7, netto_ct: 1000, ust_ct: 70 }]);
  gleich('„inkl. 19 % MwSt.“ ohne Betrag: berechnet und markiert', belege.steuerErkennen('Gesamt 119,00 inkl. 19% MwSt.', 11900), [{ satz: 19, netto_ct: 10000, ust_ct: 1900, berechnet: true }]);
  gleich('Kleinunternehmer (§ 19 UStG): 0 %', belege.steuerErkennen('Betrag 120,00\nGemäß § 19 UStG wird keine Umsatzsteuer berechnet.', 12000), [{ satz: 0, netto_ct: 12000, ust_ct: 0 }]);
  gleich('Unstimmige MwSt bleibt leer (nicht raten)', belege.steuerErkennen('Gesamt 254,66\nMwSt 19% 99,99', 25466), null);
  gleich('Ohne jede MwSt-Angabe: leer', belege.steuerErkennen('Rechnung\nGesamt 80,00', 8000), null);
  const pos = belege.positionenErkennen(RECHNUNG);
  gleich('Positionen mit Menge, Einheit, Betrag und Art', pos.map((p) => [p.text, p.menge, p.einheit, p.betrag_ct, p.art]),
    [['Heizungsventil', 1, 'Stk', 8900, 'material'], ['Arbeitszeit Geselle', 1.5, 'Std', 8700, 'arbeit'], ['Dichtungssatz', 2, 'Stk', 1300, 'material'], ['Anfahrt pauschal', null, null, 2500, 'anfahrt']]);
  gleich('Arbeits- und Fahrtkosten brutto aus Nettopositionen (112,00 € netto × 1,19)', belege.lohnBerechnen(pos, { brutto: 25466, netto: 21400 }), 13328);
  gleich('Positionen passen nicht zur Rechnung → kein Arbeitsanteil', belege.lohnBerechnen(pos.slice(1), { brutto: 25466, netto: 21400 }), null);
  gleich('Kurztext aus den Positionen', belege.kurztext(pos), 'Leistung: Heizungsventil, Arbeitszeit Geselle, Dichtungssatz, Anfahrt pauschal');

  // In the database: a house with a commercial unit let with VAT (input tax accounts), half of the input tax deductible.
  const raw = open(':memory:');
  const t = api(raw);
  t.setzeEinstellungen({ bundesland: 'BE', auto_soll: '0', verwalter_name: 'Hausverwaltung Probe', verwalter_strasse: 'Gartenweg 3', verwalter_plz: '81675', verwalter_ort: 'München' });
  const ob = t.neuesObjekt({ bezeichnung: 'Belegehaus', art: 'miete', strasse: 'Belegweg 1', plz: '10115', ort: 'Berlin' });
  const eh = t.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'Laden', art: 'Gewerbe', wohnflaeche: 100 });
  t.save('mietverhaeltnisse', { einheit_id: eh, person_id: t.save('personen', { firma: 'Bäckerei Korn' }), beginn: '2025-01-01', kaltmiete_ct: 100000, bk_vz_ct: 10000, hk_vz_ct: 0, ust_satz: 19, personen_anzahl: 0 });
  const konten = t.konten(ob);
  const bank = konten.find((k) => k.nr === 1200).id;
  const instand = konten.find((k) => k.kategorie === 'instandhaltung' && !k.aus_ruecklage).id;
  const garten = konten.find((k) => k.bezeichnung === 'Gartenpflege').id;
  const vst19 = konten.find((k) => k.kategorie === 'vorsteuer19')?.id;
  const vst7 = konten.find((k) => k.kategorie === 'vorsteuer7')?.id;
  gleich('Vorsteuerkonten bei Vermietung mit USt', [!!vst19, !!vst7], [true, true]);
  let nr = 0;
  const beleg = (text, x = {}) => {
    const { id } = t.dokumentNeu({ titel: `Beleg ${++nr}`, datei: `beleg-${nr}.pdf`, name: `beleg-${nr}.pdf`, groesse: 1, sha256: `sha-${nr}` });
    t.analyseSpeichern(id, text, 1, false);
    if (Object.keys(x).length) t.dokumentSpeichern({ id, ...x });
    return id;
  };
  const d1 = beleg(RECHNUNG, { objekt_id: ob });
  const g1 = t.dokument(d1);
  gleich('Analyse: Absender = Firma, MwSt, Positionen, Arbeitsanteil, Kurztext',
    [g1.absender, g1.betrag_ct, g1.netto_ct, g1.ust_ct, g1.steuer, g1.positionen.length, g1.lohn_ct, g1.zusammenfassung, g1.steller.ust_id],
    ['Müller Haustechnik GmbH', 25466, 21400, 4066, [{ satz: 19, netto_ct: 21400, ust_ct: 4066 }], 4, 13328, 'Leistung: Heizungsventil, Arbeitszeit Geselle, Dichtungssatz, Anfahrt pauschal', 'DE123456789']);
  const kontakt = t.kontaktAusSteller(d1);
  const pk = t.get('personen', kontakt);
  gleich('Kontakt aus dem Rechnungssteller', [pk.firma, pk.ust_id, pk.ort, pk.iban, t.dokument(d1).person_id], ['Müller Haustechnik GmbH', 'DE123456789', 'München', 'DE02701500000000123456', kontakt]);
  const d2 = beleg(RECHNUNG.replace('2026-1187', '2026-1250'));
  gleich('Nächste Rechnung derselben Firma: Kontakt über die USt-IdNr. verknüpft', t.dokument(d2).person_id, kontakt);
  gleich('Kontakt wird nicht doppelt angelegt', t.kontaktAusSteller(d2), kontakt);
  // Learnt: the contact's company name beats the guess; without a contact the name corrected on a filed document.
  t.save('personen', { id: kontakt, firma: 'Müller Haustechnik' });
  gleich('Name aus dem Kontakt (über die USt-IdNr.)', [t.dokument(beleg(RECHNUNG.replace('2026-1187', '2026-1301'))).steller.name, t.dokument(nr).absender], ['Müller Haustechnik', 'Müller Haustechnik']);
  const KLEIN = 'Hausverwaltung Probe\nGartenweg 3\n81675 München\nRechnung\nGesamt 50,00\nEK Elektrotechnik Fußzeile Klein und Söhne\nUSt-IdNr. DE111222333';
  const kl = beleg(KLEIN);
  t.dokumentSpeichern({ id: kl, steller: { ...t.dokument(kl).steller, name: 'Elektro Klein e.K.' }, status: 'abgelegt' });
  gleich('Name aus dem korrigierten, abgelegten Beleg derselben USt-IdNr.', [t.dokument(beleg(KLEIN.replace('50,00', '60,00'))).steller.name, t.dokument(nr).steller.name_unsicher ?? null], ['Elektro Klein e.K.', null]);

  const a1 = t.belegAufteilung(d1, { kosten_konto_id: instand });
  gleich('Aufteilung: volle Vorsteuer, Arbeitsanteil anteilig auf den Nettoaufwand', [a1.abziehbar_ct, a1.kosten_ct, a1.p35a_ct, a1.p35a_konto], [4066, 21400, 11200, 'handwerker']);
  t.save('objekte', { id: ob, vorsteuer_quote: 50 });
  const a2 = t.belegAufteilung(d1, { kosten_konto_id: instand });
  gleich('Vorsteuerquote 50 %: halbe Vorsteuer', [a2.abziehbar_ct, a2.kosten_ct], [2033, 23433]);
  gleich('Ohne Vorsteuer-Haken: alles auf das Kostenkonto', t.belegAufteilung(d1, { kosten_konto_id: instand, vorsteuer: false }).abziehbar_ct, 0);
  t.save('objekte', { id: ob, vorsteuer_quote: 100 });
  const b1 = t.belegBuchen(d1, { kosten_konto_id: instand, geld_konto_id: bank, datum: '2025-10-20' });
  const gebucht = t.buchungen(ob, {}).filter((b) => b.id === b1 || b.gruppe === b1).sort((x, y) => x.id - y.id).map((b) => [b.soll_id === instand ? 'kosten' : b.soll_id === vst19 ? 'vst19' : b.soll_id, b.betrag_ct, b.p35a_ct ?? null]);
  gleich('Gebucht: Aufwand mit Arbeitsanteil, Vorsteuer 19 % getrennt', gebucht, [['kosten', 21400, 11200], ['vst19', 4066, null]]);
  gleich('Beleg verknüpft und abgelegt', [t.dokument(d1).buchung_id, t.dokument(d1).status], [b1, 'abgelegt']);
  let doppelt = null;
  try { t.belegBuchen(d1, { kosten_konto_id: instand, geld_konto_id: bank }); } catch (e) { doppelt = e.message; }
  gleich('Zweimal buchen geht nicht', /bereits gebucht/.test(doppelt ?? ''), true);

  const d3 = beleg('Gärtnerei Grün GmbH\nRechnung\nGartenpflege Juni\nGesamt 80,00', { objekt_id: ob });
  const a3 = t.belegAufteilung(d3, { kosten_konto_id: garten });
  gleich('MwSt unbekannt: keine Vorsteuer geschätzt, Arbeitsanteil unbekannt', [a3.ust_bekannt, a3.abziehbar_ct, a3.p35a_ct], [false, 0, null]);
  const d4 = beleg('Bau & Garten KG\nRechnung\nNetto 100,00\nMwSt 7% 3,50\nMwSt 19% 9,50\nGesamt 113,00', { objekt_id: ob });
  const a4 = t.belegAufteilung(d4, { kosten_konto_id: instand });
  gleich('Zwei Steuersätze → zwei Vorsteuerkonten', a4.vorsteuer.map((v) => [v.konto_id === vst19 ? 19 : v.konto_id === vst7 ? 7 : 0, v.ct]), [[19, 950], [7, 350]]);

  // § 35a in the statement: only the labour share of an invoice that has one, the full amount of postings without.
  const R = open(':memory:');
  const r = api(R);
  r.setzeEinstellungen({ bundesland: 'BE', auto_soll: '0' });
  const ro = r.neuesObjekt({ bezeichnung: 'Gartenhaus', art: 'miete', strasse: 'Gartenweg 9', plz: '10115', ort: 'Berlin' });
  const re = r.save('einheiten', { objekt_id: ro, nr: 1, bezeichnung: 'WE1', art: 'Wohnung', wohnflaeche: 80 });
  r.save('mietverhaeltnisse', { einheit_id: re, person_id: r.save('personen', { nachname: 'Linde' }), beginn: '2024-01-01', kaltmiete_ct: 70000, bk_vz_ct: 10000, hk_vz_ct: 0, personen_anzahl: 1 });
  const rk = r.konten(ro);
  const rGarten = rk.find((k) => k.bezeichnung === 'Gartenpflege').id;
  const rBank = rk.find((k) => k.nr === 1200).id;
  r.buchen({ objekt_id: ro, datum: '2025-05-10', text: 'Gartenpflege mit Pflanzen', positionen: [{ soll_id: rGarten, haben_id: rBank, betrag_ct: 10000, p35a_ct: 6000 }] });
  r.buchen({ objekt_id: ro, datum: '2025-08-10', text: 'Gartenpflege', positionen: [{ soll_id: rGarten, haben_id: rBank, betrag_ct: 5000 }] });
  const nkG = r.nkAbrechnung(ro, '2025-01-01', '2025-12-31');
  const linde = nkG.ergebnisse.find((e) => e.segment.vertrag);
  gleich('§ 35a: Arbeitsanteil 60,00 € + Rechnung ohne Angabe voll 50,00 €', [linde.kosten_ct, linde.p35a.dienstleistung], [15000, 11000]);
  gleich('Prüfung nennt die Buchung ohne Arbeitsanteil', r.nkPruefung(ro, '2025-01-01', '2025-12-31').punkte.some((x) => /^1 Buchung\(en\).*keinen Arbeitsanteil/.test(x.text)), true);
  r.buchungStornieren(r.buchungen(ro, {}).find((b) => b.p35a_ct === 6000).id, '2025-05-11');
  gleich('Storno nimmt den Arbeitsanteil mit zurück', r.nkAbrechnung(ro, '2025-01-01', '2025-12-31').ergebnisse.find((e) => e.segment.vertrag).p35a.dienstleistung, 5000);

  // Duplicates: a copy of a filed or booked invoice is neither filed nor booked; filing makes the sender a contact.
  const NEU = 'Dachdecker Brandt GmbH\nRechnung Nr. RE-777\nRechnungsdatum: 03.09.2026\nGesamtbetrag 500,00 €\nUSt-IdNr. DE444555666';
  const o1 = beleg(NEU, { objekt_id: ob });
  const o2 = beleg(NEU + '\n(Foto)', { objekt_id: ob });
  gleich('Zwei gleiche Rechnungen im Postfach: beide als mögliches Duplikat markiert', [t.dokument(o1).duplikat?.id, t.dokument(o2).duplikat?.id], [o2, o1]);
  const vorKontakte = t.personen().length;
  t.dokumentSpeichern({ id: o1, status: 'abgelegt' });
  const brandt = t.dokument(o1).person_id;
  gleich('Ablegen legt den Rechnungssteller als Kontakt an', [!!brandt, t.get('personen', brandt)?.firma, t.get('personen', brandt)?.ust_id, t.personen().length], [true, 'Dachdecker Brandt GmbH', 'DE444555666', vorKontakte + 1]);
  let fehlerAblegen = null;
  try { t.dokumentSpeichern({ id: o2, status: 'abgelegt' }); } catch (e) { fehlerAblegen = e.message; }
  gleich('Kopie lässt sich nicht ablegen', [/gibt es schon/.test(fehlerAblegen ?? ''), t.dokument(o2).status], [true, 'postfach']);
  let fehlerBuchen = null;
  try { t.belegBuchen(o2, { kosten_konto_id: instand, geld_konto_id: bank }); } catch (e) { fehlerBuchen = e.message; }
  gleich('Kopie lässt sich nicht buchen', [/nicht doppelt gebucht/.test(fehlerBuchen ?? ''), t.dokument(o2).buchung_id], [true, null]);
  let fehlerStapel = null;
  try { t.stapelAblegen([o2], { typ: 'Rechnung' }, true); } catch (e) { fehlerStapel = e.message; }
  gleich('Auch nicht über die Mehrfachauswahl', [/Duplikat/.test(fehlerStapel ?? ''), t.dokument(o2).status], [true, 'postfach']);
  t.dokumentSpeichern({ id: o2, rechnungsnr: 'RE-778' });
  gleich('Andere Rechnungsnummer: kein Duplikat mehr, ablegen geht', [t.dokument(o2).duplikat, (t.dokumentSpeichern({ id: o2, status: 'abgelegt' }), t.dokument(o2).status)], [null, 'abgelegt']);
  gleich('Zweite Rechnung derselben Firma: kein zweiter Kontakt', [t.dokument(o2).person_id, t.personen().length], [brandt, vorKontakte + 1]);
  const o3 = beleg(NEU.replace('03.09.2026', '03.10.2026'), { objekt_id: ob });
  gleich('Gleiche Nummer und Betrag, anderes Datum (z. B. Monatsrechnung): kein Duplikat', t.dokument(o3).duplikat, null);
  const o4 = beleg(NEU.replace('Dachdecker Brandt GmbH', 'Brandt Dachdecker GmbH'), { objekt_id: ob });
  gleich('Absender anders gelesen, aber gleiche USt-IdNr.: Duplikat', t.dokument(o4).duplikat?.id, o1);
  t.dokumentLoeschen([o1]);
  gleich('Original im Papierkorb: die Kopie zählt nicht mehr als Duplikat', t.dokument(o4).duplikat, null);
  t.dokumentWiederherstellen([o1]);

  // The pages of one bill, uploaded as two documents, put together as one PDF.
  {
    const s1 = beleg('Seite 1 Malerbetrieb', { objekt_id: ob, typ: 'Rechnung' });
    const s2 = beleg('Seite 2 Gesamt 80,00');
    const zus = beleg('Seite 1 Malerbetrieb\fSeite 2 Gesamt 80,00');
    const r = t.dokumenteZusammengefuegt(zus, [s1, s2]);
    const z = t.dokument(zus);
    gleich('Zusammengefügt: neues Dokument übernimmt Haus und Typ, die Seiten liegen im Papierkorb',
      [r, z.objekt_id, z.typ, z.status, t.dokument(s1).status, t.dokument(s2).status, t.dokument(s1).geloescht_aus],
      [{ id: zus, entfernt: 2 }, ob, 'Rechnung', 'postfach', 'papierkorb', 'papierkorb', 'postfach']);
    t.dokumentWiederherstellen([s1, s2]);
    const b1 = beleg('Gebuchte Seite', { objekt_id: ob });
    const b2 = beleg('Andere gebuchte Seite', { objekt_id: ob });
    t.dokumentSpeichern({ id: b1, betrag_ct: 100, datum: '2026-09-01', absender: 'Seitentest A', rechnungsnr: 'S-1' });
    t.dokumentSpeichern({ id: b2, betrag_ct: 200, datum: '2026-09-02', absender: 'Seitentest B', rechnungsnr: 'S-2' });
    t.belegBuchen(b1, { kosten_konto_id: instand, geld_konto_id: bank });
    t.belegBuchen(b2, { kosten_konto_id: instand, geld_konto_id: bank });
    const bu1 = t.dokument(b1).buchung_id;
    const neu2 = beleg('zusammen');
    let fz = null;
    try { t.dokumenteZusammengefuegt(neu2, [b1, b2]); } catch (e) { fz = e.message; }
    gleich('Zwei verschiedene Buchungen: nicht zusammenfügen, nichts gelöscht', [/verschiedenen Buchungen/.test(fz ?? ''), t.dokument(b1).status !== 'papierkorb'], [true, true]);
    const neu3 = beleg('zusammen 2');
    t.dokumenteZusammengefuegt(neu3, [b1, s1]);
    gleich('Eine Seite gebucht: das neue Dokument hängt an der Buchung und ist abgelegt', [t.dokument(neu3).buchung_id, t.dokument(neu3).status], [bu1, 'abgelegt']);
    // What referred to a page (here the invoice of a kitchen in the inventory) refers to the merged document afterwards,
    // so it survives the bin; a picture in use stops the merge before anything is made.
    const r1 = beleg('Küche Seite 1', { objekt_id: ob });
    const r2 = beleg('Küche Seite 2', { objekt_id: ob });
    const inv = t.save('inventar', { objekt_id: ob, bezeichnung: 'Einbauküche', dokument_id: r2 });
    const abgelehnt = (ids, muster) => muster.test(fehlerVon(() => t.dokumenteZusammenfuegbar(ids)));
    gleich('Vorab-Prüfung: zwei Buchungen abgelehnt, Seiten ohne Buchung gehen', [abgelehnt([neu3, b2], /verschiedenen Buchungen/), t.dokumenteZusammenfuegbar([r1, r2])], [true, true]);
    const neu4 = beleg('Küche zusammen');
    t.dokumenteZusammengefuegt(neu4, [r1, r2]);
    gleich('Zusammengefügt: das Inventar zeigt auf das neue Dokument', t.get('inventar', inv).dokument_id, neu4);
    const foto = beleg('Hausfoto', { objekt_id: ob });
    t.save('objekte', { id: ob, titelbild_id: foto });
    gleich('Titelbild: nicht in ein PDF zusammenfügen', abgelehnt([foto, s2], /als Bild in Gebrauch/), true);
    t.save('objekte', { id: ob, titelbild_id: null });
    t.remove('inventar', inv);
    t.dokumentLoeschen([s2, b2, neu2, neu3, zus, neu4, foto]);
    t.papierkorbLeeren(30, Date.now() + 31 * 864e5);
    // Booked receipts are kept (retention, § 147 AO): only deleting them by hand removes them.
    const bleiben = t.papierkorb();
    gleich('Papierkorb leert gebuchte Belege nicht von selbst', [bleiben.length > 0, bleiben.every((x) => !!x.buchung_id && x.endgueltig_am === null)], [true, true]);
    t.dokumentEndgueltig(bleiben.map((x) => x.id));
  }

  // Recycle bin.
  const k1 = beleg('Doppelt eingelegt\nGesamt 12,00');
  t.dokumentLoeschen([k1]);
  gleich('Papierkorb: nicht im Postfach, nicht im Archiv, im Papierkorb', [t.dokumentListe({ status: 'postfach' }).some((x) => x.id === k1), t.dokumentListe({}).some((x) => x.id === k1),
    t.papierkorb().map((x) => [x.id, x.geloescht_aus]), t.papierkorbAnzahl()], [false, false, [[k1, 'postfach']], 1]);
  gleich('Papierkorb: nicht in der Volltextsuche', t.suche('eingelegt').dokumente.length, 0);
  t.dokumentWiederherstellen([k1]);
  gleich('Wiederhergestellt: zurück im Postfach und in der Suche', [t.dokument(k1).status, t.suche('eingelegt').dokumente.length], ['postfach', 1]);
  t.dokumentLoeschen(k1);
  gleich('Erneut hochgeladene Datei kommt aus dem Papierkorb zurück', [t.dokumentNeu({ titel: 'x', datei: 'neu.pdf', name: 'neu.pdf', groesse: 1, sha256: `sha-${nr}` }), t.dokument(k1).status],
    [{ id: k1, doppelt: false, wiederhergestellt: true, titel: `Beleg ${nr}` }, 'postfach']);
  t.dokumentLoeschen(k1);
  gleich('Nach 29 Tagen bleibt es', t.papierkorbLeeren(30, Date.now() + 29 * 864e5), []);
  gleich('Nach 31 Tagen: endgültig entfernt, Datei zum Löschen', [t.papierkorbLeeren(30, Date.now() + 31 * 864e5), t.dokument(k1) ?? null], [[`beleg-${nr}.pdf`], null]);
  const k2 = beleg('Falsche Datei');
  gleich('Endgültig löschen nur aus dem Papierkorb', t.dokumentEndgueltig([k2]), []);
  t.dokumentLoeschen(k2);
  gleich('Endgültig löschen aus dem Papierkorb', [t.dokumentEndgueltig([k2]), t.papierkorbAnzahl()], [[`beleg-${nr}.pdf`], 0]);
}

// ---------- 0.17: bell, tasks, recurring invoices, plausibility questions, photos ----------
{
  const raw = open(':memory:');
  const t = api(raw);
  t.setzeEinstellungen({ bundesland: 'BE', auto_soll: '0' });
  // Bell: without users once, with users once each; morning overviews stay push-only.
  gleich('Glocke ohne Benutzer: ein Eintrag', [t.mitteilungAnlegen({ art: 'postfach', titel: 'Neue Dokumente', ziel: { seite: 'postfach' } }), t.mitteilungenUngelesen(null)], [1, 1]);
  const anna = Number(raw.prepare(`INSERT INTO benutzer (login, name, passwort_hash) VALUES ('anna', 'Anna Meier', '!')`).run().lastInsertRowid);
  const ben = Number(raw.prepare(`INSERT INTO benutzer (login, name, passwort_hash) VALUES ('ben', 'Ben Kurz', '!')`).run().lastInsertRowid);
  gleich('Glocke an alle: je Benutzer', [t.mitteilungAnlegen({ art: 'server', titel: 'Wenig Speicher' }), t.mitteilungenUngelesen(anna), t.mitteilungenUngelesen(ben)], [2, 1, 1]);
  gleich('Morgenübersicht nur als Push', t.mitteilungAnlegen({ art: 'morgen', titel: 'Guten Morgen', benutzer: anna }), 0);
  t.mitteilungAnlegen({ art: 'aufgaben', benutzer: anna, titel: 'Zugewiesen', ziel: { vorgang: 1 } });
  const m = t.mitteilungen(anna);
  gleich('Glocke: neueste zuerst, Ziel als Objekt', [m.length, m[0].titel, m[0].ziel], [2, 'Zugewiesen', { vorgang: 1 }]);
  t.mitteilungGelesen(anna, m[0].id);
  gleich('Gelesen markiert, fremde nicht', [t.mitteilungenUngelesen(anna), (t.mitteilungGelesen(ben, m[1].id), t.mitteilungenUngelesen(anna))], [1, 1]);
  gleich('Alle gelesen', [t.alleMitteilungenGelesen(anna), t.mitteilungenUngelesen(anna), t.mitteilungenUngelesen(ben)], [1, 0, 1]);

  // Tasks.
  const ob = t.neuesObjekt({ bezeichnung: 'Aufgabenhaus', art: 'miete', strasse: 'Weg 1', plz: '10115', ort: 'Berlin' });
  const v1 = t.save('vorgaenge', { objekt_id: ob, titel: 'Dachrinne reinigen', status: 'offen', prioritaet: 2, zustaendig: anna, faellig: '2026-11-04' });
  const v2 = t.save('vorgaenge', { objekt_id: ob, titel: 'Heizung prüfen', status: 'offen', prioritaet: 1, zustaendig: ben, faellig: '2026-10-30' });
  gleich('Board: beide offen, Hohe Priorität zuerst', t.aufgabenListe(anna, {}).map((v) => v.titel), ['Heizung prüfen', 'Dachrinne reinigen']);
  gleich('Board: nur meine', t.aufgabenListe(anna, { nur_meine: true }).map((v) => v.titel), ['Dachrinne reinigen']);
  t.vorgangStatus(anna, v1, 'in_arbeit');
  gleich('Statuswechsel im Verlauf mit Name', t.liste('vorgangseintraege', { vorgang_id: v1 }).map((e) => [e.art, e.text, e.von]), [['status', 'Offen → In Arbeit', 'Anna Meier']]);
  gleich('Gleicher Status: kein Eintrag', t.vorgangStatus(anna, v1, 'in_arbeit'), false);
  gleich('Kommentar von Ben an Annas Aufgabe: Anna wird benachrichtigt', t.vorgangKommentieren(ben, v1, 'Leiter steht im Keller').benachrichtigen?.map((n) => n.benutzer), [anna]);
  gleich('Eigener Kommentar: keine Benachrichtigung', t.vorgangKommentieren(anna, v1, 'Danke'), {});
  gleich('Kommentare zählen, Status nicht', t.aufgabenListe(anna, {}).find((v) => v.id === v1).eintraege, 2);
  const e1 = t.faelligeErinnerungen('2026-11-03');
  gleich('Erinnerung: morgen fällig und überfällig', e1.map((n) => [n.benutzer, n.titel]).sort(), [[anna, 'Morgen fällig: Dachrinne reinigen'], [ben, 'Überfällig: Heizung prüfen']].sort());
  gleich('Erinnerung nur einmal am Tag', [t.faelligeErinnerungen('2026-11-03').length, t.faelligeErinnerungen('2026-11-04').length], [0, 2]);
  t.vorgangStatus(ben, v2, 'erledigt');
  gleich('Erledigt: keine Erinnerung mehr, bleibt 14 Tage auf dem Board', [t.faelligeErinnerungen('2026-11-05').map((n) => n.benutzer), t.aufgabenListe(null, {}).some((v) => v.id === v2)], [[anna], true]);

  // Recurring invoices: the same sender booked twice alike → proposal, one click or all at once.
  const kt = t.konten(ob);
  const bank = kt.find((k) => k.nr === 1200).id;
  const muell = kt.find((k) => k.bezeichnung === 'Müllabfuhr')?.id ?? kt.find((k) => k.klasse === 'kosten').id;
  let nr = 0;
  const rechnung = (betrag, x = {}) => {
    const { id } = t.dokumentNeu({ titel: `Abfall ${++nr}`, datei: `abfall-${nr}.pdf`, name: `abfall-${nr}.pdf`, groesse: 1, sha256: `abfall-${nr}` });
    t.analyseSpeichern(id, `BSR Berliner Stadtreinigung AöR\nRechnung Nr. A-${nr}\nRechnungsdatum: 0${nr}.10.2026\nGesamtbetrag ${betrag} €`, 1, false);
    t.dokumentSpeichern({ id, objekt_id: ob, typ: 'Rechnung', ...x });
    return id;
  };
  const r1 = rechnung('120,00');
  gleich('Erste Rechnung: noch kein Vorschlag', t.rechnungWieBisher(r1), null);
  t.belegBuchen(r1, { kosten_konto_id: muell, geld_konto_id: bank, datum: '2026-10-05' });
  const r2 = rechnung('125,00');
  t.belegBuchen(r2, { kosten_konto_id: muell, geld_konto_id: bank, datum: '2026-10-06' });
  const r3 = rechnung('118,00');
  const vor = t.rechnungWieBisher(r3);
  gleich('Nach zwei gleichen Buchungen: Vorschlag', [vor?.kosten_konto_id, vor?.geld_konto_id, vor?.anzahl], [muell, bank, 2]);
  const r4 = rechnung('119,00');
  gleich('Bekannte Rechnungen im Postfach', t.bekannteRechnungen().map((x) => x.id).sort(), [r3, r4].sort());
  const sammel = t.bekannteBuchen([r3, r4]);
  gleich('Alle bekannten gebucht und abgelegt', [sammel.gebucht, sammel.fehler, t.dokument(r3).status, !!t.dokument(r4).buchung_id], [2, [], 'abgelegt', true]);

  // Plausibility questions: only when the app asks for them (kontext 'rueckfrage').
  const frage = (fn) => { try { fn(); return null; } catch (e) { return e.code === 'RUECKFRAGE' ? 'rückfrage' : e.message; } };
  const alt = { objekt_id: ob, datum: '2024-01-15', text: 'Alt', positionen: [{ soll_id: muell, haben_id: bank, betrag_ct: 1000 }] };
  gleich('Ohne Rückfrage-Kontext (Import, Test): altes Datum geht', frage(() => t.buchen(alt)), null);
  kontextSetzen(raw, { rueckfrage: '1' });
  gleich('Buchungsdatum über ein Jahr zurück: Rückfrage', frage(() => t.buchen(alt)), 'rückfrage');
  const in90 = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10); // from today: a fixed date came too close
  gleich('Buchungsdatum 90 Tage voraus: Rückfrage', frage(() => t.buchen({ ...alt, datum: in90 })), 'rückfrage');
  gleich('Normales Datum: keine Rückfrage', frage(() => t.buchen({ ...alt, datum: '2026-10-20' })), null);
  const p = t.save('personen', { nachname: 'Iban', iban: 'DE02120300000000202051' });
  gleich('IBAN-Änderung: Rückfrage', frage(() => t.save('personen', { id: p, iban: 'DE89370400440532013000' })), 'rückfrage');
  gleich('Andere Felder ohne Rückfrage', frage(() => t.save('personen', { id: p, telefon: '030 1' })), null);
  const z = t.save('zaehler', { objekt_id: ob, art: 'kaltwasser', nummer: 'KW-1' });
  t.ablesung('2026-01-01', { [z]: 100 });
  gleich('Kleinerer Zählerstand: Rückfrage', frage(() => t.ablesung('2026-06-01', { [z]: 90 })), 'rückfrage');
  gleich('Größerer Zählerstand: keine', frage(() => t.ablesung('2026-06-01', { [z]: 110 })), null);
  const r5 = rechnung('1.900,00');
  gleich('Rechnung über dem Fünffachen des Absenders: Rückfrage', frage(() => t.belegBuchen(r5, { kosten_konto_id: muell, geld_konto_id: bank, datum: '2026-10-21' })), 'rückfrage');
  kontextSetzen(raw, { rueckfrage: null });
  gleich('Bestätigt (ohne Rückfrage-Kontext): gebucht', frage(() => t.belegBuchen(r5, { kosten_konto_id: muell, geld_konto_id: bank, datum: '2026-10-21' })), null);

  // Photos: the house by its position, the date and title from the photo.
  t.save('objekte', { id: ob, breite: 52.52, laenge: 13.405 });
  gleich('Objekt beim Standort (50 m entfernt)', t.objektBeiStandort(52.52045, 13.405)?.id, ob);
  gleich('Zu weit weg (500 m): keins', t.objektBeiStandort(52.5245, 13.405), null);
  const { id: fid } = t.dokumentNeu({ titel: 'IMG_4711', datei: 'f.jpg', name: 'IMG_4711.jpg', groesse: 1, sha256: 'foto-1', typ: 'Foto', status: 'postfach' });
  t.analyseSpeichern(fid, 'Rechnung 01.01.2020', 1, true, null, null, { aufnahme: '2026-10-12T09:30:00.000Z', standort: { lat: 52.5201, lon: 13.4051 } });
  const fd = t.dokument(fid);
  gleich('Foto: Aufnahmetag, Titel, Objekt aus dem Standort', [fd.datum, fd.titel, fd.objekt_id], ['2026-10-12', 'Foto vom 12.10.2026, 11:30', ob]);
}

// ---------- code review of 0.18: statements, deadlines, bank imports ----------
{
  const { nkFaellig } = require('../electron/buchhaltung.cjs');
  const raw2 = open(':memory:');
  const t = api(raw2);
  const get = (sql, ...p) => raw2.prepare(sql).get(...p);
  t.setzeEinstellungen({ bundesland: 'BE', auto_soll: '0' });
  const ob = t.neuesObjekt({ bezeichnung: 'Prüfhaus', art: 'miete', strasse: 'Prüfweg 1', plz: '10115', ort: 'Berlin' });
  const konten = t.konten(ob);
  const bank = konten.find((k) => k.nr === 1200).id;
  const [e1, e2] = [1, 2].map((nr) => t.save('einheiten', { objekt_id: ob, nr, bezeichnung: `WE${nr}`, art: 'Wohnung', wohnflaeche: 100 }));
  const vertrag = (eh, name) => t.save('mietverhaeltnisse', { einheit_id: eh, person_id: t.save('personen', { nachname: name }), beginn: '2020-01-01',
    kaltmiete_ct: 50000, bk_vz_ct: 10000, hk_vz_ct: 0, personen_anzahl: 1, faelligkeitstag: 0, ust_satz: 0 });
  const v1 = vertrag(e1, 'Eins'), v2 = vertrag(e2, 'Zwei');
  t.sollstellung(ob, '2025-01', '2025-12');
  const kostenKonto = konten.find((k) => k.klasse === 'kosten' && k.umlagefaehig && !k.heizkosten).id;
  const heizKonto = konten.find((k) => k.klasse === 'kosten' && k.heizkosten).id;
  t.buchen({ objekt_id: ob, datum: '2025-06-30', text: 'Müllabfuhr', positionen: [{ soll_id: kostenKonto, haben_id: bank, betrag_ct: 240000 }] });
  t.buchen({ objekt_id: ob, datum: '2025-12-31', text: 'Gas', positionen: [{ soll_id: heizKonto, haben_id: bank, betrag_ct: 400000 }] });
  // A cancelled advance payment no longer counts as paid in the statement.
  const k1 = t.kontoVon('miete', v1).id;
  const bkKonten = new Set(konten.filter((k) => k.kategorie === 'bk').map((k) => k.id));
  const maerz = t.buchungen(ob, {}).find((b) => b.art === 'soll' && b.soll_id === k1 && b.monat === '2025-03' && bkKonten.has(b.haben_id));
  t.buchungStornieren(maerz.id, '2025-04-10');
  const nk = t.nkAbrechnung(ob, '2025-01-01', '2025-12-31', { heizung: 'ohne', co2_kg: 8000, co2_kosten_ct: 50000 });
  const n1 = nk.ergebnisse.find((x) => x.segment.vertrag?.id === v1), n2 = nk.ergebnisse.find((x) => x.segment.vertrag?.id === v2);
  gleich('Stornierte BK-Vorauszahlung März: nur 11 Monate abgezogen', [n1.bk_vz_ct, n2.bk_vz_ct], [110000, 120000]);
  // CO2 in mode "ohne": the landlord's share is credited to the tenants by their heating costs, nothing gets lost.
  const ci = nk.posten.findIndex((p) => p.co2);
  gleich('CO₂-Anteil im Modus „ohne“ vollständig gutgeschrieben', nk.ergebnisse.reduce((s, x) => s + x.anteile[ci].ct, 0), nk.posten[ci].gesamt_ct);
  gleich('CO₂-Gutschrift gleich verteilt (gleiche Fläche)', n1.anteile[ci].ct, n2.anteile[ci].ct);

  // Statement deadline for a period that is not a calendar year (§ 556 Abs. 3 BGB).
  t.abrechnungSpeichern(ob, 'nk', '2024-07-01', '2025-06-30', 'BK 2024/25', {});
  const f = nkFaellig(get, ob, '2026-09-01');
  gleich('BK-Frist 07–06: nächster Zeitraum und Frist', [f.von, f.bis, f.frist, f.name], ['2025-07-01', '2026-06-30', '2027-06-30', '2025/26']);
  gleich('BK-Frist: Zeitraum noch nicht vorbei → nichts fällig', nkFaellig(get, ob, '2026-06-15'), null);

  // Bank import: the same payment from another source (CAMT, then online fetch) is recognised; two equal payments still need two bookings.
  t.bankBuchen(ob, bank, [{ ref: 'camt:ABC123', datum: '2025-11-03', betrag_ct: 60000, name: 'Eins', zweck: 'Miete 11', konto_id: k1 }], false);
  const vs = t.bankVorschlaege(ob, [
    { ref: 'fints:x1', datum: '2025-11-03', betrag_ct: 60000, name: 'Eins', iban: '', zweck: 'Miete 11' },
    { ref: 'fints:x2', datum: '2025-11-03', betrag_ct: 60000, name: 'Eins', iban: '', zweck: 'Miete 11' },
  ]);
  gleich('Bankimport: derselbe Umsatz aus anderer Quelle vermutlich doppelt, der zweite nicht', vs.map((x) => !!x.vermutlich_doppelt), [true, false]);
  gleich('Bankimport: alte CAMT-Referenz ohne Richtung gilt als gebucht', t.bankVorschlaege(ob, [{ ref: 'camt:ABC123:C', datum: '2025-11-03', betrag_ct: 60000, name: '', iban: '', zweck: '' }])[0].doppelt, true);

  // AfA ends when the building is written off (§ 7 Abs. 4 EStG): purchase 03/1970, 2 % of 240.000 €.
  const alt = t.neuesObjekt({ bezeichnung: 'Altbau', art: 'miete', strasse: 'Altweg 1', plz: '10115', ort: 'Berlin', kaufpreis_ct: 30000000, kaufdatum: '1970-03-01', gebaeudeanteil: 80, afa_satz: 2 });
  const afaAus = (x) => { if (Array.isArray(x) && typeof x[0] === 'string' && x[0].startsWith('Absetzung für Abnutzung')) return x[1];
    if (x && typeof x === 'object') for (const v of Object.values(x)) { const r = afaAus(v); if (r !== undefined) return r; } return undefined; };
  gleich('AfA: 1971 voll, 2020 Rest, 2025 nichts mehr', [1971, 2020, 2025].map((j) => afaAus(t.anlageV(alt, j)) ?? 0), [480000, 80000, 0]);

  // WEG: a special levy counts like an advance in the statement; the costs it paid are not charged a second time.
  const w2 = t.neuesObjekt({ bezeichnung: 'WEG Prüfstraße', art: 'weg', strasse: 'Prüfstraße 2', plz: '10115', ort: 'Berlin' });
  const [u1, u2] = [1, 2].map((nr) => t.save('einheiten', { objekt_id: w2, nr, bezeichnung: `W${nr}`, art: 'Wohnung', wohnflaeche: 50, mea: 500 }));
  for (const [u, n] of [[u1, 'Erste'], [u2, 'Zweite']]) t.save('eigentum', { einheit_id: u, person_id: t.save('personen', { nachname: n }), beginn: '2020-01-01', hausgeld_ct: 10000, ruecklage_ct: 0, faelligkeitstag: 1 });
  t.sollstellung(w2, '2025-01', '2025-12');
  const wk2 = t.konten(w2).filter((k) => k.klasse === 'kosten' && !k.aus_ruecklage);
  const wbank = t.konten(w2).find((k) => k.nr === 1200).id;
  const mea2 = t.schluessel(w2).find((x) => x.typ === 'mea').id;
  t.sonderumlage(w2, { betrag_ct: 1000000, schluessel_id: mea2, datum: '2025-03-01', text: 'Sonderumlage Dach' });
  t.buchen({ objekt_id: w2, datum: '2025-09-01', text: 'Dach', positionen: [{ soll_id: wk2[0].id, haben_id: wbank, betrag_ct: 1000000 }] });
  t.buchen({ objekt_id: w2, datum: '2025-12-31', text: 'Versicherung', positionen: [{ soll_id: wk2[1].id, haben_id: wbank, betrag_ct: 240000 }] });
  const wa2 = t.wegAbrechnung(w2, '2025-01-01', '2025-12-31');
  gleich('WEG: Sonderumlage angerechnet (Kosten 6.200 − Hausgeld 1.200 − Sonderumlage 5.000 = 0)', wa2.ergebnisse.map((x) => [x.kosten_ct, x.hausgeld_soll_ct, x.sonderumlage_ct, x.ergebnis_ct]),
    [[620000, 120000, 500000, 0], [620000, 120000, 500000, 0]]);

  // Budget plan: a consumption key without readings for the plan year uses last year's consumption.
  const kw = t.save('umlageschluessel', { objekt_id: w2, bezeichnung: 'Kaltwasser', einheit: 'm³', typ: 'zaehler', zaehler_art: 'kaltwasser' });
  const [z1, z2] = [u1, u2].map((u, i) => t.save('zaehler', { objekt_id: w2, einheit_id: u, art: 'kaltwasser', nummer: `KW${i + 1}` }));
  t.ablesung('2024-12-31', { [z1]: 100, [z2]: 100 });
  t.ablesung('2025-12-31', { [z1]: 130, [z2]: 190 });
  const plan = t.wirtschaftsplanBerechnen(w2, 2026, [{ konto_id: wk2[0].id, betrag_ct: 300000, schluessel_id: kw }], 0, null);
  gleich('Wirtschaftsplan: Wasser nach Verbrauch 2025 (30 : 90)', plan.zeilen.map((z) => z.anteile[0]), [75000, 225000]);
  gleich('Wirtschaftsplan: Hinweis zur Verteilung', plan.hinweise.filter((h) => /Verbrauch/.test(h)).length, 1);
}

// ---------- 0.20: duties of a house ----------
{
  const { plusMonate } = require('../electron/pflichten.cjs');
  const raw2 = open(':memory:');
  const t = api(raw2);
  t.setzeEinstellungen({ bundesland: 'BE', auto_soll: '0' });
  const ob = t.neuesObjekt({ bezeichnung: 'Pflichtenhaus', art: 'miete', strasse: 'Prüfweg 2', plz: '10115', ort: 'Berlin' });
  gleich('Pflichten: ein neues Haus hat keine', t.pflichten(ob).length, 0);
  gleich('Turnus: 31.01. + 1 Monat = 28.02.', plusMonate('2025-01-31', 1), '2025-02-28');
  gleich('Turnus: 29.02.2024 + 12 Monate = 28.02.2025', plusMonate('2024-02-29', 12), '2025-02-28');
  gleich('Turnus: 15.03. + 36 Monate', plusMonate('2025-03-15', 36), '2028-03-15');
  const heute = require('../electron/zeit.cjs').heute();
  const [rm, sf] = t.pflichtenAnlegen(ob, [{ art: 'rauchmelder', naechste: heute }, { art: 'schornstein', naechste: '2099-01-01' }]);
  gleich('Pflichten: nur die ausgewählten angelegt', t.pflichten(ob).map((p) => p.art).sort(), ['rauchmelder', 'schornstein']);
  gleich('Pflichten: dieselbe nicht doppelt', t.pflichtenAnlegen(ob, [{ art: 'rauchmelder' }]).length, 0);
  gleich('Pflichten: Turnus und Kostenart aus dem Katalog', [t.get('pflichten', rm).intervall_monate, t.get('pflichten', rm).kategorie, t.get('pflichten', sf).intervall_monate], [12, 'bk17', null]);
  gleich('Vorgang: einmal angelegt, auch bei zwei Läufen', [t.pflichtVorgaenge(), t.pflichtVorgaenge()], [1, 0]);
  const vg = raw2.prepare('SELECT * FROM vorgaenge WHERE pflicht_id = ?').get(rm);
  gleich('Vorgang: Titel, Fälligkeit, Kategorie', [vg.titel, vg.faellig, vg.kategorie], ['Rauchmelder prüfen', heute, 'pflicht']);
  const r = t.pflichtErledigen(rm, { datum: heute, notiz: 'alle 6 Melder ok' });
  gleich('Erledigt: nächster Termin ein Jahr später', r.naechste, plusMonate(heute, 12));
  gleich('Erledigt: Vorgang geschlossen, Verlauf vermerkt', [raw2.prepare('SELECT status FROM vorgaenge WHERE id = ?').get(vg.id).status, t.pflichtVerlauf(rm).length], ['erledigt', 1]);
  gleich('Erledigt: kein neuer Vorgang bis zum Vorlauf', t.pflichtVorgaenge(), 0);
  gleich('Ohne Turnus: nächster Termin laut Bescheid', t.pflichtErledigen(sf, { datum: heute, naechste: '2030-05-01' }).naechste, '2030-05-01');
  t.save('pflichten', { id: sf, aktiv: 0, naechste: heute });
  gleich('Pausiert: kein Vorgang, Zustand pausiert', [t.pflichtVorgaenge(), t.pflichten(ob).find((p) => p.id === sf).zustand], [0, 'pausiert']);
  const k = t.kalender(heute, heute).filter((x) => /Schornstein|Rauchmelder/.test(x.titel));
  gleich('Kalender: pausierte und erledigte nicht als fällig', k.length, 0);
  t.save('pflichten', { id: sf, aktiv: 1 });
  gleich('Kalender: fällige Pflicht erscheint', t.kalender(heute, plusMonate(heute, 1)).some((x) => /Schornstein/.test(x.titel)), true);
  let fehler = '';
  try { t.pflichtErledigen(rm, { datum: '2999-01-01' }); } catch (e) { fehler = e.message; }
  gleich('Erledigt: kein Datum in der Zukunft', /Zukunft/.test(fehler), true);
  const firma = t.save('personen', { firma: 'Wärme Krause GmbH' });
  const [hz] = t.pflichtenAnlegen(ob, [{ art: 'heizung', firma_id: firma }]);
  const hk = t.konten(ob).find((x) => x.kategorie === 'bk04');
  gleich('Rechnung der Firma: Kostenart der Pflicht vorgeschlagen', [t.kontoVorschlag(ob, 'Wärme Krause GmbH · Rechnung 17'), t.kontoVorschlag(ob, null, firma)], [hk.id, hk.id]);
  gleich('Rechnung einer anderen Firma: kein Vorschlag', t.kontoVorschlag(ob, 'Dachdecker Rot'), null);
  gleich('Pflicht mit Firma angelegt', t.get('pflichten', hz).firma_id, firma);
}

// ---------- 0.20: inventory and the write-off of movable assets ----------
{
  const { afaPosten, restwert } = require('../electron/inventar.cjs');
  const kueche = { preis_ct: 600000, kaufdatum: '2025-03-10', nutzungsdauer_jahre: 10 };
  gleich('Küche 6.000 € im März: 10/12 im ersten Jahr', afaPosten(kueche, 2025), [50000, 'linear']);
  gleich('Küche: volle Jahresrate danach', afaPosten(kueche, 2026), [60000, 'linear']);
  gleich('Küche: Rest im elften Jahr (2 Monate)', afaPosten(kueche, 2035), [10000, 'linear']);
  gleich('Küche: danach nichts mehr', afaPosten(kueche, 2036), [0, 'linear']);
  gleich('Küche: Restwert Ende 2026', restwert(kueche, 2026), 490000);
  gleich('Küche entsorgt 2027: Restbuchwert im Abgangsjahr', afaPosten({ ...kueche, abgang_am: '2027-06-30', abgang_art: 'entsorgt' }, 2027), [490000, 'abgang']);
  gleich('Küche verkauft 2027: nur AfA bis Juni, kein Restbuchwert', afaPosten({ ...kueche, abgang_am: '2027-06-30', abgang_art: 'verkauft' }, 2027), [30000, 'verkauf']);
  gleich('Im Kaufjahr verkauft: AfA März bis Mai', afaPosten({ ...kueche, abgang_am: '2025-05-20', abgang_art: 'verkauft' }, 2025), [15000, 'verkauf']);
  gleich('Fest eingebaute Haustechnik: keine Abschreibung (Erhaltungsaufwand)', [afaPosten({ ...kueche, kategorie: 'haustechnik' }, 2025)[0], restwert({ ...kueche, kategorie: 'haustechnik' }, 2025)], [0, null]);
  gleich('Nach dem Abgang nichts mehr', afaPosten({ ...kueche, abgang_am: '2027-06-30' }, 2028), [0, null]);
  gleich('GWG 952 € brutto (800 € netto): sofort voll', afaPosten({ preis_ct: 95200, kaufdatum: '2025-11-02', nutzungsdauer_jahre: 10 }, 2025), [95200, 'gwg']);
  gleich('Über der GWG-Grenze: linear', afaPosten({ preis_ct: 96000, kaufdatum: '2025-12-02', nutzungsdauer_jahre: 10 }, 2025)[1], 'linear');
  gleich('GWG mit Vorsteuerabzug: Grenze auf den Nettopreis', afaPosten({ preis_ct: 85000, kaufdatum: '2025-01-02', nutzungsdauer_jahre: 10 }, 2025, true)[1], 'linear');

  const raw2 = open(':memory:');
  const t = api(raw2);
  t.setzeEinstellungen({ bundesland: 'BE', auto_soll: '0' });
  const ob = t.neuesObjekt({ bezeichnung: 'Küchenhaus', art: 'miete', strasse: 'Herdweg 1', plz: '10115', ort: 'Berlin' });
  const [e1, e2] = [1, 2].map((nr) => t.save('einheiten', { objekt_id: ob, nr, bezeichnung: `WE${nr}`, art: 'Wohnung', wohnflaeche: 50 }));
  t.save('selbstnutzung', { einheit_id: e2, beginn: '2020-01-01', personen: 1 });
  const konten = t.konten(ob);
  const anschaffung = konten.find((k) => k.kategorie === 'anschaffung');
  gleich('Konto für Anschaffungen im Kontenplan', !!anschaffung, true);
  const bank = konten.find((k) => k.nr === 1200).id;
  t.buchen({ objekt_id: ob, datum: '2025-03-10', text: 'Einbauküche WE1', positionen: [{ soll_id: anschaffung.id, haben_id: bank, betrag_ct: 600000 }] });
  t.save('inventar', { objekt_id: ob, einheit_id: e1, bezeichnung: 'Einbauküche', kategorie: 'kueche', kaufdatum: '2025-03-10', preis_ct: 600000, nutzungsdauer_jahre: 10 });
  t.save('inventar', { objekt_id: ob, einheit_id: e2, bezeichnung: 'Spülmaschine (eigene Wohnung)', kategorie: 'geraet', kaufdatum: '2025-05-01', preis_ct: 59500, nutzungsdauer_jahre: 10 });
  const av = t.anlageV(ob, 2025);
  const zeile = av.selbstnutzung.zeilen.find((z) => /bewegliche/.test(z[0]));
  gleich('Anlage V: AfA Küche voll, Spülmaschine der eigenen Wohnung nicht', [zeile[1], zeile[2]], [50000 + 59500, 50000]);
  gleich('Anlage V: die gebuchte Anschaffung wird nicht sofort abgezogen', av.werbungskosten.some(([l]) => /Sonstige/.test(l)), false);
  gleich('Anlage V: Anschaffung vollständig im Inventar', av.anschaffung_ohne_inventar_ct, 0);
  t.buchen({ objekt_id: ob, datum: '2025-08-01', text: 'Waschmaschine', positionen: [{ soll_id: anschaffung.id, haben_id: bank, betrag_ct: 70000 }] });
  gleich('Anlage V: Hinweis auf Anschaffung ohne Inventar', t.anlageV(ob, 2025).anschaffung_ohne_inventar_ct, 10500);
  t.save('inventar', { objekt_id: ob, einheit_id: e1, bezeichnung: 'Waschmaschine', kaufdatum: '2026-08-01', garantie_bis: require('../electron/zeit.cjs').heute().slice(0, 4) + '-12-31', preis_ct: 70000 });
  gleich('Inventar: Liste der Einheit mit Restwert', t.inventar(ob, e1).map((x) => [x.bezeichnung, x.restwert_ct != null]), [['Einbauküche', true], ['Waschmaschine', true]]);
  // The inventory list and the Anlage V agree on the GWG limit: the 900 € paid are net once the house deducts input tax.
  const herd = t.save('inventar', { objekt_id: ob, einheit_id: e1, bezeichnung: 'Herd', kategorie: 'geraet', kaufdatum: '2025-06-01', preis_ct: 90000, nutzungsdauer_jahre: 10 });
  const gwg = () => [t.inventar(ob, e1).find((x) => x.id === herd).gwg, t.anlageV(ob, 2025).inventar.find((x) => x.id === herd).art === 'gwg'];
  gleich('Ohne Vorsteuerabzug: 900 € brutto = 756 € netto, GWG in Liste und Anlage V', gwg(), [true, true]);
  t.save('objekte', { id: ob, vorsteuer_quote: 100 });
  gleich('Mit Vorsteuerabzug: 900 € netto, kein GWG – in Liste und Anlage V gleich', gwg(), [false, false]);
}

// ---------- 0.20: workflow templates ----------
{
  const raw2 = open(':memory:');
  const t = api(raw2);
  t.setzeEinstellungen({ bundesland: 'BE', auto_soll: '0' });
  const ob = t.neuesObjekt({ bezeichnung: 'Ablaufhaus', art: 'miete', strasse: 'Weg 3', plz: '10115', ort: 'Berlin' });
  const eh = t.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'WE1', art: 'Wohnung', wohnflaeche: 50 });
  const vorlagen = t.ablaeufe();
  gleich('Abläufe: vier Vorlagen mitgeliefert', vorlagen.map((a) => a.art).sort(), ['mieterwechsel', 'neuvermietung', 'nk', 'schaden']);
  const mw = vorlagen.find((a) => a.art === 'mieterwechsel');
  const heute = require('../electron/zeit.cjs').heute();
  const plus = (n) => new Date(Date.parse(`${heute}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const id = t.ablaufStarten(mw.id, { objekt_id: ob, einheit_id: eh, stichtag: plus(40) });
  const teile = t.ablaufSchritte(id);
  gleich('Ablauf: ein Schritt je Vorlagenschritt', teile.length, mw.schritte.length);
  gleich('Ablauf: vergangene Schritte heute fällig, spätere nach Stichtag', [teile[0].faellig, teile.find((x) => x.titel.startsWith('Auszug')).faellig], [heute, plus(40)]);
  const h = raw2.prepare('SELECT * FROM vorgaenge WHERE id = ?').get(id);
  gleich('Ablauf: Hauptvorgang mit Einheit, fällig mit dem letzten Schritt', [h.titel, h.einheit_id, h.faellig], ['Mieterwechsel: WE1', eh, plus(70)]);
  const liste = t.aufgabenListe(null, {});
  gleich('Board: Fortschritt am Hauptvorgang, Herkunft am Schritt', [liste.find((v) => v.id === id).schritte, liste.find((v) => v.id === teile[0].id).eltern_titel], [mw.schritte.length, 'Mieterwechsel: WE1']);
  t.vorgangStatus(null, teile[0].id, 'erledigt');
  gleich('Board: erledigte Schritte gezählt', t.aufgabenListe(null, {}).find((v) => v.id === id).schritte_erledigt, 1);
  t.remove('vorgaenge', id);
  gleich('Hauptvorgang gelöscht: Schritte gehen mit', raw2.prepare('SELECT count(*) AS n FROM vorgaenge WHERE eltern_id = ?').get(id).n, 0);
  const eigene = t.save('ablaeufe', { titel: 'Treppenhaus streichen', anlass: 'Termin', schritte: JSON.stringify([{ tage: -7, titel: 'Mieter informieren' }, { tage: 0, titel: 'Maler' }, { tage: 'x', titel: 'kaputt' }]) });
  gleich('Eigene Vorlage: ungültige Schritte fallen weg', t.ablaeufe().find((a) => a.id === eigene).schritte.length, 2);
  let fehler = '';
  try { t.ablaufStarten(eigene, { objekt_id: ob }); } catch (e) { fehler = e.message; }
  gleich('Ablauf ohne Stichtag: verständlicher Fehler', /Termin/.test(fehler), true);
}

// ---------- 0.21: inspection on the phone ----------
{
  const raw2 = open(':memory:');
  const t = api(raw2);
  t.setzeEinstellungen({ bundesland: 'BE', auto_soll: '0' });
  const ob = t.neuesObjekt({ bezeichnung: 'Rundganghaus', art: 'miete', strasse: 'Weg 4', plz: '10115', ort: 'Berlin' });
  const eh = t.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'WE1', art: 'Wohnung', wohnflaeche: 50 });
  const heute = require('../electron/zeit.cjs').heute();
  const [hz, rm] = t.pflichtenAnlegen(ob, [{ art: 'heizung', naechste: heute }, { art: 'rauchmelder', naechste: '2099-01-01' }]);
  const id = t.begehungNeu({ objekt_id: ob });
  let b = t.begehung(id);
  gleich('Begehung: Standardbereiche und die Einheit', [b.bereiche.length, b.bereiche.at(-1).name, b.bereiche.at(-1).einheit_id], [9, 'WE1', eh]);
  gleich('Begehung: fällige Pflicht im passenden Bereich, spätere nicht', [b.bereiche.find((x) => x.name === 'Heizraum').pruefpunkte.map((p) => p.pflicht_id), b.bereiche.flatMap((x) => x.pruefpunkte).length], [[hz], 1]);
  const dok = t.dokumentNeu({ objekt_id: ob, titel: 'Foto Keller', datei: 'keller.jpg', name: 'keller.jpg', groesse: 1000, typ: 'Foto', status: 'abgelegt' }).id;
  b.bereiche[1].fotos = [{ id: dok, datei: 'keller.jpg' }];
  b.bereiche[1].notiz = 'Wand feucht';
  t.begehungSpeichern(b);
  const v = t.begehungMangel(id, 1, { text: 'Feuchte Kellerwand', foto_ids: [dok], prioritaet: 1 });
  const vg = raw2.prepare('SELECT * FROM vorgaenge WHERE id = ?').get(v);
  gleich('Mangel: Vorgang mit Dringlichkeit, Foto am Vorgang', [vg.titel, vg.prioritaet, vg.kategorie, raw2.prepare('SELECT vorgang_id FROM dokumente WHERE id = ?').get(dok).vorgang_id], ['Feuchte Kellerwand', 1, 'mangel', v]);
  b = t.begehung(id);
  gleich('Mangel: im Bereich vermerkt, Notiz bleibt', [b.bereiche[1].zustand, b.bereiche[1].maengel.length, b.bereiche[1].notiz], ['maengel', 1, 'Wand feucht']);
  const v2 = t.begehungMangel(id, 9 - 1, { text: 'Fenster undicht', ablauf: true });
  gleich('Mangel als Schadensfall: Vorgang mit Schritten an der Einheit', [t.ablaufSchritte(v2).length > 0, raw2.prepare('SELECT einheit_id FROM vorgaenge WHERE id = ?').get(v2).einheit_id], [true, eh]);
  t.pflichtErledigen(hz, { datum: heute });
  gleich('Prüfpunkt: als erledigt angezeigt, wenn die Pflicht erledigt ist', t.begehung(id).bereiche.find((x) => x.name === 'Heizraum').pruefpunkte[0].erledigt, true);
  t.begehungAbschliessen(id, null);
  let fehler = '';
  try { t.begehungSpeichern(t.begehung(id)); } catch (e) { fehler = e.message; }
  gleich('Abgeschlossen: nicht mehr änderbar', /abgeschlossen/.test(fehler), true);
  gleich('Liste: geprüft und Mängel gezählt', t.begehungen(ob).map((x) => [x.maengel, x.abgeschlossen]), [[2, 1]]);
  gleich('Rauchmelder später fällig: kein Prüfpunkt', !!rm, true);
}

// ---------- 0.21: voice notes become a case draft ----------
{
  const raw2 = open(':memory:');
  const t = api(raw2);
  t.setzeEinstellungen({ bundesland: 'BE', auto_soll: '0' });
  const ob = t.neuesObjekt({ bezeichnung: 'Sonnenhof', art: 'miete', strasse: 'Sonnenweg 3', plz: '10115', ort: 'Berlin' });
  const ob2 = t.neuesObjekt({ bezeichnung: 'Lindenhaus', art: 'miete', strasse: 'Lindenstraße 5', plz: '10115', ort: 'Berlin' });
  const [e1, e3] = [1, 3].map((nr) => t.save('einheiten', { objekt_id: ob, nr, bezeichnung: nr === 1 ? 'EG links' : 'OG rechts', art: 'Wohnung', wohnflaeche: 50 }));
  const meier = t.save('personen', { anrede: 'Herr', vorname: 'Klaus', nachname: 'Meier' });
  t.save('mietverhaeltnisse', { einheit_id: e3, person_id: meier, beginn: '2020-01-01', kaltmiete_ct: 50000, bk_vz_ct: 0, hk_vz_ct: 0, personen_anzahl: 1, faelligkeitstag: 0, ust_satz: 0 });
  const heute = require('../electron/zeit.cjs').heute();
  const plus = (n) => new Date(Date.parse(`${heute}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const d1 = t.diktatDeuten('Herr Meier, Wohnung 3, tropfender Wasserhahn, dringend');
  gleich('Diktat: Person, Einheit über die Nummer, Haus, dringend', [d1.person_id, d1.einheit_id, d1.objekt_id, d1.prioritaet], [meier, e3, ob, 1]);
  gleich('Diktat: Titel ohne Name, Einheit und Dringlichkeit', d1.titel, 'Tropfender Wasserhahn');
  const d2 = t.diktatDeuten('Meier Heizung kalt morgen');
  gleich('Diktat: Einheit und Haus des Mieters, wenn keine genannt; morgen fällig', [d2.einheit_id, d2.objekt_id, d2.faellig, d2.titel], [e3, ob, plus(1), 'Heizung kalt']);
  const d3 = t.diktatDeuten('EG links Klingel defekt bei Gelegenheit', ob);
  gleich('Diktat: Einheit über den Namen, bei Gelegenheit', [d3.einheit_id, d3.prioritaet, d3.titel], [e1, 3, 'Klingel defekt']);
  const d4 = t.diktatDeuten('Lindenhaus Dachrinne verstopft in drei Tagen');
  gleich('Diktat: Haus über den Namen, „in drei Tagen“', [d4.objekt_id, d4.faellig, d4.titel], [ob2, plus(3), 'Dachrinne verstopft']);
  gleich('Diktat: ohne Treffer bleibt der Text der Titel', t.diktatDeuten('Müll steht im Hof').titel, 'Müll steht im Hof');
}

// ---------- 0.21: local image search (keywords from an image vector) ----------
{
  const { stichworte, WOERTER, alsBytes, ausBytes } = require('../electron/bildsuche.cjs');
  const vektorVon = (wort) => Float32Array.from(WOERTER.find(([de]) => de === wort)[1], (x) => x / 127);
  gleich('Bildsuche: Wortschatz geladen', WOERTER.length > 80 && WOERTER.every(([, v]) => v.length === 512), true);
  gleich('Bildsuche: Vektor eines Worts ergibt das Wort zuerst', ['Heizung', 'Schimmel', 'Dachrinne'].map((w) => stichworte(vektorVon(w))[0]), ['Heizung', 'Schimmel', 'Dachrinne']);
  gleich('Bildsuche: höchstens drei Stichworte', stichworte(vektorVon('Küche')).length <= 3, true);
  const v = vektorVon('Rauchmelder');
  gleich('Bildsuche: Vektor gespeichert und zurückgelesen', Math.max(...ausBytes(alsBytes(v)).map((x, i) => Math.abs(x - v[i]))) < 0.01, true);

  const raw2 = open(':memory:');
  const t = api(raw2);
  const ob = t.neuesObjekt({ bezeichnung: 'Fotohaus', art: 'miete', strasse: 'Weg 5', plz: '10115', ort: 'Berlin' });
  const d = t.dokumentNeu({ objekt_id: ob, titel: 'IMG_0042', datei: 'img0042.jpg', name: 'IMG_0042.jpg', groesse: 1000, typ: 'Foto', status: 'abgelegt' }).id;
  t.dokumentNeu({ objekt_id: ob, titel: 'Vertrag', datei: 'vertrag.pdf', name: 'vertrag.pdf', groesse: 1000, status: 'abgelegt' });
  gleich('Bildsuche: nur Bilder ohne Stichworte stehen an', t.bilderOhneStichworte(5).map((x) => x.id), [d]);
  t.bildStichworteSetzen(d, ['Heizung', 'Keller'], alsBytes(v));
  gleich('Bildsuche: Stichworte gespeichert, Stand gezählt', [raw2.prepare('SELECT stichworte FROM dokumente WHERE id = ?').get(d).stichworte, t.bildsucheZaehlen().fertig, t.bilderOhneStichworte(5).length], ['Heizung, Keller', 1, 0]);
  gleich('Bildsuche: die Volltextsuche findet das Foto über das Stichwort', raw2.prepare(`SELECT rowid FROM dokumente_fts WHERE dokumente_fts MATCH 'heizung'`).all().map((r) => r.rowid), [d]);
}

// ---------- 0.22: shopping in projects ----------
{
  const raw2 = open(':memory:');
  const t = api(raw2);
  const heute = require('../electron/zeit.cjs').heute();
  const plus = (n) => new Date(Date.parse(`${heute}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const pid = t.save('projekte', { titel: 'Bad sanieren', status: 'laufend', budget_ct: 1000000 });
  const fliesen = t.save('projektaufgaben', { projekt_id: pid, titel: 'Bad fliesen', beginn: plus(2), ende: plus(5) });
  const e1 = t.einkaufNeu(pid, { titel: '3 Sack Fliesenkleber', laden: 'Bauhaus', preis_ct: 4500, projektaufgabe_id: fliesen });
  const e2 = t.einkaufNeu(pid, { titel: 'Silikon weiß', preis_ct: 900 });
  let l = t.einkaufsliste(pid);
  gleich('Einkauf: Menge aus „3 Sack …“ abgetrennt', [l.liste.find((x) => x.id === e1).titel, l.liste.find((x) => x.id === e1).menge], ['Fliesenkleber', '3 Sack']);
  gleich('Einkauf: offen und geschätzte Summe', [l.offen, l.offen_geschaetzt_ct], [2, 5400]);
  gleich('Einkauf: fällig am Tag vor dem Arbeitsschritt', l.liste.find((x) => x.id === e1).faellig, plus(1));
  gleich('Zeitplan: Material fehlt für Schritt in 2 Tagen', t.materialFehlt(pid).map((x) => [x.titel, x.offen]), [['Bad fliesen', 1]]);
  gleich('Board: Einkauf mit Projektname', t.aufgabenListe(null, {}).find((v) => v.id === e1).projekt, 'Bad sanieren');
  t.einkaufGekauft(e1, { betrag_ct: 4870 });
  l = t.einkaufsliste(pid);
  const p = t.projekt(pid);
  gleich('Gekauft: erledigt, Rechnung im Projekt, bezahlt', [l.offen, p.posten[0].art, p.posten[0].betrag_ct, p.posten[0].status, p.posten[0].firma], [1, 'rechnung', 4870, 'bezahlt', 'Bauhaus']);
  gleich('Gekauft: Kosten im Budget gezählt', p.rechnungen_ct, 4870);
  gleich('Zeitplan: nichts fehlt mehr', t.materialFehlt(pid).length, 0);
  t.einkaufGekauft(e2);
  gleich('Gekauft ohne Bon und Preisangabe: keine Rechnung', t.projekt(pid).posten.length, 1);
  const haus = t.neuesObjekt({ bezeichnung: 'Einkaufshaus', art: 'miete', strasse: 'Weg 6', plz: '10115', ort: 'Berlin' });
  const e3 = t.einkaufNeu(null, { titel: '6 Stk Rauchmelder', objekt_id: haus });
  gleich('Einkauf für ein Haus ohne Projekt', [raw2.prepare('SELECT objekt_id, projekt_id, menge FROM vorgaenge WHERE id = ?').get(e3)].map((x) => [x.objekt_id, x.projekt_id, x.menge]), [[haus, null, '6 Stk']]);
}

// ---------- 0.23: cart, one receipt for several articles, the shop remembered, suggestions, steps by hand ----------
{
  const raw2 = open(':memory:');
  const t = api(raw2);
  const pa = t.save('projekte', { titel: 'Bad', status: 'laufend' });
  const pb = t.save('projekte', { titel: 'Küche', status: 'laufend' });
  const a1 = t.einkaufNeu(pa, { titel: 'Silikon weiß', laden: 'Bauhaus', preis_ct: 900 });
  const a2 = t.einkaufNeu(pa, { titel: '2 Eimer Farbe', laden: 'Bauhaus', preis_ct: 5000 });
  const b1 = t.einkaufNeu(pb, { titel: 'Spülmittel', laden: 'Bauhaus', preis_ct: 300 });
  const o1 = t.einkaufNeu(null, { titel: 'Kaffee', laden: 'Bauhaus', preis_ct: 800 });
  const wagen = (id) => raw2.prepare('SELECT im_wagen FROM vorgaenge WHERE id = ?').get(id).im_wagen;
  gleich('Wagen: abgehakt, aber noch offen', [t.einkaufWagen(a1, true), wagen(a1), t.einkaufsliste(pa).offen], [true, 1, 2]);
  gleich('Wagen: wieder herausgenommen', [t.einkaufWagen(a1, false), wagen(a1)], [true, 0]);
  gleich('Liste aller Projekte: auch Artikel ohne Projekt, mit Projektname', t.einkaufsliste(null).liste.map((v) => [v.titel, v.projekt ?? null]).sort(),
    [['Farbe', 'Bad'], ['Kaffee', null], ['Silikon weiß', 'Bad'], ['Spülmittel', 'Küche']]);
  t.einkaufWagen(a1, true);
  // One receipt of 69,00 € for 70,00 € of articles: Bad 59,00, Küche 3,00, no project 8,00 – shared by the prices.
  t.einkaufAbschliessen({ ids: [a1, a2, b1, o1], betrag_ct: 6900, preise: { [a1]: 900, [a2]: 5000, [b1]: 300, [o1]: 800 }, datum: '2026-11-05' });
  gleich('Kassenbon: je Projekt eine bezahlte Rechnung, nach den Artikelpreisen geteilt', [t.projekt(pa).posten.map((p) => [p.betrag_ct, p.status, p.datum]), t.projekt(pb).posten.map((p) => p.betrag_ct)],
    [[[5816, 'bezahlt', '2026-11-05']], [296]]);
  gleich('Kassenbon: Laden und Artikel im Titel', t.projekt(pa).posten[0].titel, 'Einkauf Bauhaus: Silikon weiß, 2 Eimer Farbe');
  gleich('Kassenbon: alle erledigt, aus dem Wagen, Preis am Artikel', [a1, a2, b1, o1].map((id) => raw2.prepare('SELECT status, im_wagen, preis_ct FROM vorgaenge WHERE id = ?').get(id)).map((x) => [x.status, x.im_wagen, x.preis_ct]),
    [['erledigt', 0, 900], ['erledigt', 0, 5000], ['erledigt', 0, 300], ['erledigt', 0, 800]]);
  gleich('Wagen: ein gekaufter Artikel kommt nicht mehr hinein', t.einkaufWagen(a1, true), false);
  const n = t.einkaufNeu(pa, { titel: 'silikon weiß ' });
  gleich('Laden gemerkt: „silikon weiß“ wieder bei Bauhaus', raw2.prepare('SELECT laden FROM vorgaenge WHERE id = ?').get(n).laden, 'Bauhaus');
  gleich('Zuletzt bezahlt steht am neuen Artikel', t.einkaufsliste(pa).liste.find((v) => v.id === n).zuletzt_ct, 900);
  const vs = t.einkaufVorschlaege(null);
  gleich('Vorschläge: Gekauftes, aber nicht, was schon wieder auf der Liste steht', vs.map((x) => x.titel).sort(), ['Farbe', 'Kaffee', 'Spülmittel']);
  gleich('Vorschläge: mit Menge, Laden und letztem Preis', [vs.find((x) => x.titel === 'Farbe')].map((x) => [x.menge, x.laden, x.preis_ct]), [['2 Eimer', 'Bauhaus', 5000]]);
  gleich('Bekannte Läden', t.einkaufLaeden(), ['Bauhaus']);
  const k = t.einkaufNeu(pb, { titel: 'Topf' });
  t.einkaufAbschliessen({ ids: [k] });
  gleich('Kassenbon ohne Betrag: erledigt, aber keine Rechnung', [raw2.prepare('SELECT status FROM vorgaenge WHERE id = ?').get(k).status, t.projekt(pb).posten.length], ['erledigt', 1]);
  const k2 = t.einkaufNeu(pb, { titel: 'Pfanne', preis_ct: 2000 });
  t.einkaufAbschliessen({ ids: [k2] });
  gleich('Nur geschätzter Preis: bucht nichts', t.projekt(pb).posten.length, 1);
  gleich('Kassenbon ohne Artikel: Fehler', (() => { try { t.einkaufAbschliessen({ ids: [999] }); return 'kein Fehler'; } catch (e) { return e.message; } })(), 'Diese Einkäufe gibt es nicht mehr.');
  // 0.25: articles for a unit instead of a project – the house comes with the unit, the receipt goes to the inbox.
  {
    const hausE = t.neuesObjekt({ bezeichnung: 'Einheitenhaus', art: 'miete', strasse: 'Weg 7', plz: '10115', ort: 'Berlin' });
    const wohnung = t.save('einheiten', { objekt_id: hausE, bezeichnung: '2 OG Rechts', nr: '5' });
    const u1 = t.einkaufNeu(null, { titel: 'Stellantrieb', laden: 'Bauhaus', einheit_id: wohnung });
    const u2 = t.einkaufNeu(pa, { titel: 'Fugenweiß', laden: 'Bauhaus', einheit_id: wohnung });
    gleich('Einkauf für eine Einheit: Haus kommt mit, kein Projekt', [raw2.prepare('SELECT objekt_id, einheit_id, projekt_id FROM vorgaenge WHERE id = ?').get(u1)].map((x) => [x.objekt_id, x.einheit_id, x.projekt_id]), [[hausE, wohnung, null]]);
    gleich('… mit Projekt gewinnt das Projekt', [raw2.prepare('SELECT einheit_id, projekt_id FROM vorgaenge WHERE id = ?').get(u2)].map((x) => [x.einheit_id, x.projekt_id]), [[null, pa]]);
    gleich('… die Liste nennt die Einheit', t.einkaufsliste(null).liste.find((v) => v.id === u1).einheit, '2 OG Rechts');
    const bon = raw2.prepare(`INSERT INTO dokumente (titel, datei, name, status, typ) VALUES ('Bon', 'bon.jpg', 'bon.jpg', 'abgelegt', 'Rechnung')`).run().lastInsertRowid;
    const vorher = t.projekt(pa).posten.length;
    const r = t.einkaufAbschliessen({ ids: [u1, u2], betrag_ct: 3000, preise: { [u1]: 2000, [u2]: 1000 }, dokument_id: Number(bon), datum: '2026-11-15' });
    const d = raw2.prepare('SELECT status, typ, einheit_id, objekt_id, betrag_ct, notiz FROM dokumente WHERE id = ?').get(bon);
    gleich('Kassenbon mit Einheit: Anteil der Einheit, Projektanteil als Rechnung', [r.einheit_ct, r.ins_postfach, t.projekt(pa).posten.length - vorher], [2000, true, 1]);
    gleich('… der Bon liegt im Postfach bei der Einheit, mit ihrem Anteil', [d.status, d.typ, d.einheit_id, d.objekt_id, d.betrag_ct], ['postfach', 'Rechnung', wohnung, hausE, 2000]);
    gleich('… und sagt, was zu tun ist', /2 OG Rechts – Anteil 20,00 €; der Projektanteil steht schon/.test(d.notiz ?? ''), true);
  }
  // Steps added by hand to a task.
  const h = t.save('vorgaenge', { titel: 'Wasserhahn tropft', status: 'offen', prioritaet: 2 });
  t.save('vorgaenge', { titel: 'Handwerker anrufen', eltern_id: h, status: 'offen', prioritaet: 2 });
  t.save('vorgaenge', { titel: 'Termin mit Mieter', eltern_id: h, status: 'erledigt', prioritaet: 2 });
  const zeile = t.aufgabenListe(null, {}).find((v) => v.id === h);
  gleich('Schritte von Hand: gezählt am Vorgang', [zeile.schritte, zeile.schritte_erledigt, t.ablaufSchritte(h).length], [2, 1, 2]);
}

// ---------- 0.24: private finances per user, hand-over to houses and projects ----------
{
  const raw2 = open(':memory:');
  const t = api(raw2);
  t.setzeEinstellungen({ auto_soll: '0' });
  const heute = require('../electron/zeit.cjs').heute();
  const monat = heute.slice(0, 7);
  const A = 1, Bn = 2;
  const giro = t.finKontoSpeichern(A, { name: 'Giro', art: 'giro', anfang_ct: 100000 });
  const spar = t.finKontoSpeichern(A, { name: 'Tagesgeld', art: 'spar', anfang_ct: 500000 });
  const fremd = t.finKontoSpeichern(Bn, { name: 'Giro B', anfang_ct: 7700 });
  const kat = (b, name) => t.finKategorien(b).find((c) => c.name === name).id;
  gleich('Finanzen: Startkategorien je Benutzer', [t.finKategorien(A).length > 15, t.finKategorien(Bn).every((c) => c.benutzer === Bn)], [true, true]);
  const essen = t.finBuchungSpeichern(A, { konto_id: giro, datum: `${monat}-03`, betrag_ct: -4250, empfaenger: 'REWE Markt', kategorie_id: kat(A, 'Lebensmittel') });
  t.finBuchungSpeichern(A, { konto_id: giro, datum: `${monat}-01`, betrag_ct: 300000, empfaenger: 'Arbeitgeber GmbH', kategorie_id: kat(A, 'Gehalt') });
  const um = t.finBuchungSpeichern(A, { konto_id: giro, gegenkonto_id: spar, datum: `${monat}-02`, betrag_ct: -50000 });
  gleich('Kontostände: Anfang plus Buchungen, Umbuchung auf beiden Seiten', t.finKonten(A).map((k) => [k.name, k.saldo_ct]), [['Giro', 345750], ['Tagesgeld', 550000]]);
  const u = t.finUebersicht(A);
  gleich('Übersicht: Vermögen; Umbuchung ist weder Einnahme noch Ausgabe', [u.vermoegen_ct, u.ein_ct, u.aus_ct, u.sparquote], [895750, 300000, 4250, 98.6]);
  gleich('Verlauf: zwölf Monate, letzter ist heute', [u.verlauf.length, u.verlauf[11].vermoegen_ct, u.verlauf[10].vermoegen_ct], [12, 895750, 600000]);
  gleich('Benutzer B sieht nichts von A', [t.finKonten(Bn).map((k) => k.name), t.finBuchungen(Bn).length, t.finUebersicht(Bn).vermoegen_ct], [['Giro B'], 0, 7700]);  gleich('B kann A nicht buchen, ändern oder löschen', [fehlerVon(() => t.finBuchungSpeichern(Bn, { konto_id: giro, datum: heute, betrag_ct: -1 })),
    fehlerVon(() => t.finBuchungLoeschen(Bn, essen)), fehlerVon(() => t.finKontoSpeichern(Bn, { id: giro, name: 'meins' })), fehlerVon(() => t.finBuchungSpeichern(Bn, { konto_id: fremd, datum: heute, betrag_ct: -1, kategorie_id: kat(A, 'Gehalt') }))],
    Array(4).fill('Diesen Eintrag gibt es nicht (mehr).'));
  gleich('Finanztabellen sind über save/liste nicht erreichbar', [fehlerVon(() => t.liste('fin_buchungen')), fehlerVon(() => t.save('fin_konten', { name: 'x' }))], ['Unbekannte Tabelle: fin_buchungen', 'Unbekannte Tabelle: fin_konten']);
  t.finBuchungLoeschen(A, um);
  gleich('Umbuchung löschen entfernt beide Seiten', t.finKonten(A).map((k) => k.saldo_ct), [395750, 500000]);
  // Rules and import.
  t.finKategorisieren(A, [essen], kat(A, 'Lebensmittel'), 'rewe');
  const imp = t.finImport(A, giro, [{ ref: 'r1', datum: `${monat}-05`, betrag_ct: -1999, name: 'REWE Sagt Danke', zweck: 'Einkauf' }, { ref: 'r2', datum: `${monat}-06`, betrag_ct: -5000, name: 'Tankstelle', zweck: '' }]);
  gleich('Import: neu, Regel greift', [imp.neu, imp.doppelt, imp.kategorisiert], [2, 0, 1]);
  gleich('Import zweimal: nichts doppelt', t.finImport(A, giro, [{ ref: 'r1', datum: `${monat}-05`, betrag_ct: -1999, name: 'REWE Sagt Danke' }]).neu, 0);
  gleich('Ohne Kategorie: nur die Tankstelle', t.finBuchungen(A, { ohne_kategorie: true }).map((x) => x.empfaenger), ['Tankstelle']);
  t.finRegelSpeichern(A, { muster: 'Tankstelle', kategorie_id: kat(A, 'Mobilität') });
  gleich('Regeln nachträglich anwenden', [t.finRegelnAnwenden(A), t.finUebersicht(A).ohne_kategorie], [1, 0]);
  // Budget.
  t.finBudgetSetzen(A, kat(A, 'Lebensmittel'), 5000);
  gleich('Budget: Ist und Rest (überzogen)', t.finBudgets(A, monat).map((g) => [g.name, g.ist_ct, g.rest_ct]), [['Lebensmittel', 6249, -1249]]);
  t.finBudgetSetzen(A, kat(A, 'Lebensmittel'), 0);
  gleich('Budget 0 entfernt es', t.finBudgets(A, monat).length, 0);
  // Standing orders and forecast.
  const tag1 = (n) => { const d = new Date(Date.UTC(Number(heute.slice(0, 4)), Number(heute.slice(5, 7)) - 1 + n, 1)); return d.toISOString().slice(0, 10); };
  const miete = t.finDauerSpeichern(A, { konto_id: giro, empfaenger: 'Vermieter', betrag_ct: -80000, rhythmus_monate: 1, naechste: tag1(1), kategorie_id: kat(A, 'Wohnen') });
  t.finDauerSpeichern(A, { konto_id: giro, empfaenger: 'Kfz-Versicherung', betrag_ct: -60000, rhythmus_monate: 12, naechste: tag1(2) });
  const pr = t.finPrognose(A, 3);
  gleich('Prognose: Miete ab nächstem Monat, Versicherung im übernächsten', pr.map((p) => p.aus_ct), [0, 80000, 140000]);
  gleich('Prognose: Kontostand am Ende', pr[2].stand_ct, 888751 - 220000);
  gleich('Feste Ausgaben je Monat (jährlich durch 12)', t.finUebersicht(A).fix_monat_ct, 85000);
  t.finDauerBuchen(A, miete);
  const d = t.finDauer(A).find((x) => x.id === miete);
  gleich('Dauerauftrag gebucht: Termin einen Monat weiter, Buchung mit Kategorie', [d.naechste, t.finBuchungen(A, { suche: 'Vermieter' }).map((x) => [x.betrag_ct, x.kategorie])], [tag1(2), [[-80000, 'Wohnen']]]);
  // Auswertung.
  const aw = t.finAuswertung(A, { von: `${monat}-01`, bis: `${monat}-28` });
  gleich('Auswertung: Summen, größte Ausgabe zuerst', [aw.ein_ct, aw.aus_ct, aw.ausgaben[0].name, aw.ausgaben[0].summe_ct], [300000, 11249, 'Lebensmittel', 6249]);
  // Hand-over to a project and to a house, and back.
  const projekt = t.save('projekte', { titel: 'Bad', status: 'laufend' });
  const fliesen = t.finBuchungSpeichern(A, { konto_id: giro, datum: heute, betrag_ct: -25000, empfaenger: 'Fliesen Müller', zweck: 'Rechnung 12' });
  t.finUebergeben(A, fliesen, { ziel: 'projekt', projekt_id: projekt });
  gleich('An Projekt übergeben: bezahlte Rechnung', t.projekt(projekt).posten.map((p) => [p.titel, p.betrag_ct, p.status, p.firma]), [['Fliesen Müller – Rechnung 12', 25000, 'bezahlt', 'Fliesen Müller']]);
  gleich('Zweimal übergeben geht nicht', fehlerVon(() => t.finUebergeben(A, fliesen, { ziel: 'projekt', projekt_id: projekt })), 'Diese Buchung wurde schon übergeben.');
  gleich('B kann A-Buchungen nicht übergeben', fehlerVon(() => t.finUebergeben(Bn, essen, { ziel: 'projekt', projekt_id: projekt })), 'Diesen Eintrag gibt es nicht (mehr).');
  const haus = t.neuesObjekt({ bezeichnung: 'Finanzhaus', art: 'miete', strasse: 'Weg 7', plz: '10115', ort: 'Berlin' });
  const kosten = t.finObjektKonten(A, haus).find((k) => k.klasse === 'kosten' && /Instandhaltung/.test(k.bezeichnung)).id;
  const klempner = t.finBuchungSpeichern(A, { konto_id: giro, datum: heute, betrag_ct: -18000, empfaenger: 'Klempner' });
  const r = t.finUebergeben(A, klempner, { ziel: 'objekt', objekt_id: haus, konto_id: kosten });
  const bu = raw2.prepare('SELECT b.betrag_ct, s.id AS soll, h.kategorie AS haben FROM buchungen b JOIN konten s ON s.id = b.soll_id JOIN konten h ON h.id = b.haben_id WHERE b.id = ?').get(r.ziel_id);
  gleich('An Haus übergeben: Kosten an Privatkonto', [bu.betrag_ct, bu.soll, bu.haben], [18000, kosten, 'privat']);
  const bank = raw2.prepare(`SELECT id FROM konten WHERE objekt_id = ? AND klasse = 'geld' AND kategorie = 'giro'`).get(haus).id;
  const privat = raw2.prepare(`SELECT id FROM konten WHERE objekt_id = ? AND kategorie = 'privat'`).get(haus).id;
  const entnahme = t.buchen({ objekt_id: haus, datum: heute, text: 'Entnahme', positionen: [{ soll_id: privat, haben_id: bank, betrag_ct: 40000 }] });
  gleich('Übernehmbar: die Entnahme vom Objektkonto als Einnahme (Privat-gegen-Kosten zählt nicht)', t.finUebernehmbar(A, { objekt_id: haus }).map((q) => [q.id, q.betrag_ct]), [[entnahme, 40000]]);
  const eink = raw2.prepare(`SELECT id FROM konten WHERE objekt_id = ? AND klasse = 'einnahme' LIMIT 1`).get(haus).id;
  const auszahlung = t.buchen({ objekt_id: haus, datum: heute, text: 'Auszahlung Überschuss', positionen: [{ soll_id: eink, haben_id: bank, betrag_ct: 40000 }] });
  gleich('Übernehmbar: Geld verlässt das Objektkonto', t.finUebernehmbar(A, { objekt_id: haus }).map((q) => [q.id, q.betrag_ct]), [[auszahlung, 40000], [entnahme, 40000]]);
  const ueb = t.finUebernehmen(A, { quelle: 'buchung', id: auszahlung, konto_id: giro, kategorie_id: kat(A, 'Mieteinnahmen') });
  gleich('Übernommen: private Einnahme, nur einmal', [t.finBuchungen(A).find((x) => x.id === ueb).betrag_ct, t.finUebernehmbar(A, { objekt_id: haus }).length,
    fehlerVon(() => t.finUebernehmen(A, { quelle: 'buchung', id: auszahlung, konto_id: giro }))], [40000, 1, 'Das wurde schon übernommen.']);
  gleich('B sieht beide Zahlungen des Hauses, aber nicht die privat bezahlte Rechnung von A', t.finUebernehmbar(Bn, { objekt_id: haus }).length, 2);
  gleich('Konto mit Buchungen wird archiviert, leeres gelöscht', [t.finKontoLoeschen(A, giro), t.finKontoLoeschen(A, t.finKontoSpeichern(A, { name: 'leer' }))], ['archiviert', 'geloescht']);
}

// ---------- 0.24: finances in depth – splits, sub-categories, budgets, contracts, rules, reconciliation, loan, depot ----------
{
  const raw2 = open(':memory:');
  const t = api(raw2);
  const heute = require('../electron/zeit.cjs').heute();
  const monat = heute.slice(0, 7), jahr = heute.slice(0, 4);
  const plusT = (n) => new Date(Date.parse(`${heute}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const U = 5;  const giro = t.finKontoSpeichern(U, { name: 'Giro', anfang_ct: 200000, dispo_ct: 50000, min_ct: 30000 });
  const kat = (name) => t.finKategorien(U).find((c) => c.name === name).id;
  // Sub-categories.
  const auto = t.finKategorieSpeichern(U, { name: 'Tanken', art: 'ausgabe', eltern_id: kat('Mobilität') });
  gleich('Unterkategorie: Pfad, nur eine Ebene, gleiche Art', [t.finKategorien(U).find((c) => c.id === auto).pfad,
    fehlerVon(() => t.finKategorieSpeichern(U, { name: 'Diesel', art: 'ausgabe', eltern_id: auto })), fehlerVon(() => t.finKategorieSpeichern(U, { name: 'X', art: 'einnahme', eltern_id: kat('Mobilität') }))],
    ['Mobilität › Tanken', 'Unterkategorien gehen nur eine Ebene tief.', 'Haupt- und Unterkategorie müssen beide Einnahme oder beide Ausgabe sein.']);
  // Split booking: one purchase, two categories.
  const einkauf = t.finBuchungSpeichern(U, { konto_id: giro, datum: `${monat}-02`, betrag_ct: -10000, empfaenger: 'Supermarkt' });
  gleich('Split: Teile müssen zum Betrag passen', fehlerVon(() => t.finBuchungTeilen(U, einkauf, [{ betrag_ct: -6000, kategorie_id: kat('Lebensmittel') }, { betrag_ct: -3000, kategorie_id: kat('Kleidung') }])),
    'Die Teile ergeben -90,00 €, die Buchung hat -100,00 €.');
  t.finBuchungTeilen(U, einkauf, [{ betrag_ct: -6000, kategorie_id: kat('Lebensmittel') }, { betrag_ct: -4000, kategorie_id: kat('Kleidung') }]);
  t.finBuchungSpeichern(U, { konto_id: giro, datum: `${monat}-03`, betrag_ct: -5000, empfaenger: 'Tankstelle', kategorie_id: auto });
  gleich('Split: Kontostand zählt die Buchung einmal', t.finKonten(U)[0].saldo_ct, 185000);
  const aw = t.finAuswertung(U, { von: `${monat}-01`, bis: `${monat}-28` });
  gleich('Split: Auswertung nach den Teilen; Unterkategorie unter der Hauptkategorie', [aw.aus_ct, aw.ausgaben.map((k) => [k.name, k.summe_ct, k.unter.map((u) => u.name)])],
    [15000, [['Lebensmittel', 6000, []], ['Mobilität', 5000, ['Tanken']], ['Kleidung', 4000, []]]]);
  gleich('Split: in der Liste eine Zeile mit den Kategorien der Teile', t.finBuchungen(U, { suche: 'Supermarkt' }).map((x) => [x.teile, x.teil_kategorien, x.betrag_ct]), [[2, 'Lebensmittel, Kleidung', -10000]]);
  gleich('Split: über die Kategorie eines Teils gefunden; Betrag ändern verlangt neue Aufteilung', [t.finBuchungen(U, { kategorie_id: kat('Kleidung') }).length,
    fehlerVon(() => t.finBuchungSpeichern(U, { id: einkauf, konto_id: giro, datum: `${monat}-02`, betrag_ct: -12000 }))], [1, 'Diese Buchung ist aufgeteilt. Ändere zuerst die Aufteilung, damit die Teile wieder zum Betrag passen.']);
  // Budgets: with sub-categories, per quarter, with the forecast.
  t.finBudgetSetzen(U, { kategorie_id: kat('Mobilität'), betrag_ct: 20000, intervall_monate: 1, mit_unter: 1 });
  t.finBudgetSetzen(U, { kategorie_id: kat('Kleidung'), betrag_ct: 30000, intervall_monate: 12 });
  const bud = t.finBudgets(U, monat);
  gleich('Budget: Unterkategorie zählt mit; Jahresbudget über das Jahr', bud.map((g) => [g.name, g.ist_ct, g.rest_ct, g.von.slice(0, 4) === jahr && g.von.slice(5), g.bis.slice(5)]).sort(),
    [['Kleidung', 4000, 26000, '01-01', '12-31'], ['Mobilität', 5000, 15000, `${monat.slice(5)}-01`, bud.find((g) => g.name === 'Mobilität').bis.slice(5)]]);
  t.finBudgetSetzen(U, { kategorie_id: kat('Mobilität'), betrag_ct: 20000, mit_unter: 0 });
  gleich('Budget ohne Unterkategorien', t.finBudgets(U, monat).find((g) => g.name === 'Mobilität').ist_ct, 0);
  // Rules with conditions.
  t.finRegelSpeichern(U, { muster: 'amazon', kategorie_id: kat('Freizeit') });
  t.finRegelSpeichern(U, { muster: 'amazon', kategorie_id: kat('Beruf und Fortbildung'), betrag_von_ct: 50000, kennzeichen: 'Steuer', rang: 5 });
  t.finRegelSpeichern(U, { muster: 'miete', kategorie_id: kat('Wohnen'), feld: 'zweck' });
  const imp = t.finImport(U, giro, [{ ref: 'a', datum: `${monat}-04`, betrag_ct: -2000, name: 'AMAZON EU', zweck: 'Buch' }, { ref: 'b', datum: `${monat}-04`, betrag_ct: -80000, name: 'Amazon EU', zweck: 'Laptop' },
    { ref: 'c', datum: `${monat}-05`, betrag_ct: -1000, name: 'Miete & Co KG', zweck: 'Blumen' }]);
  const nach = Object.fromEntries(t.finBuchungen(U, { nur_neue: true }).map((x) => [x.zweck, [x.kategorie, x.kennzeichen]]));
  gleich('Regeln: Betragsgrenze und Rang, Kennzeichen, Feld „Zweck“ greift beim Empfänger nicht', [imp.kategorisiert, nach.Buch, nach.Laptop, nach.Blumen],
    [2, ['Freizeit', null], ['Beruf und Fortbildung', 'Steuer'], [null, null]]);
  gleich('Neu-Markierung: drei neue, nach „gesehen“ keine', [t.finUebersicht(U).neue, t.finGesehen(U), t.finUebersicht(U).neue], [3, 3, 0]);
  gleich('Kennzeichen-Liste', t.finKennzeichen(U), [{ kennzeichen: 'Steuer', anzahl: 1 }]);
  // Expected movement confirmed by the statement instead of doubled.
  const erwartet = t.finBuchungSpeichern(U, { konto_id: giro, datum: `${monat}-10`, betrag_ct: -4990, empfaenger: 'Zahnarzt', kategorie_id: kat('Gesundheit'), vorgemerkt: 1 });
  gleich('Vorgemerkt: steht in der Übersicht', [t.finUebersicht(U).vorgemerkt.n, t.finUebersicht(U).vorgemerkt.summe_ct], [1, -4990]);
  const imp2 = t.finImport(U, giro, [{ ref: 'd', datum: `${monat}-12`, betrag_ct: -4990, name: 'Dr. Zahn', zweck: 'Rechnung 7' }]);
  const z = t.finBuchungen(U, { suche: 'Zahnarzt' })[0];
  gleich('Vorgemerkt: vom Kontoauszug bestätigt, nicht doppelt; Kategorie bleibt', [imp2.bestaetigt, imp2.neu, z.id, z.vorgemerkt, z.datum, z.kategorie, z.zweck], [1, 0, erwartet, 0, `${monat}-12`, 'Gesundheit', 'Rechnung 7']);
  // Reconciliation.
  const stand = t.finKonten(U)[0].saldo_ct;
  gleich('Abgleich: Bank zeigt 12,34 € weniger', t.finAbgleich(U, giro, { bank_saldo_ct: stand - 1234, datum: `${monat}-28` }).abgleich_ct, -1234);
  gleich('Abgleich ausgleichen: Korrekturbuchung, Differenz 0', [t.finAbgleich(U, giro, { bank_saldo_ct: stand - 1234, datum: `${monat}-28`, ausgleichen: true }).abgleich_ct, t.finKonten(U)[0].saldo_ct], [0, stand - 1234]);
  // Transfer seen from both sides.
  const spar = t.finKontoSpeichern(U, { name: 'Tagesgeld', art: 'spar' });
  t.finImport(U, giro, [{ ref: 'u1', datum: `${monat}-15`, betrag_ct: -30000, name: 'Übertrag', zweck: '' }]);
  t.finImport(U, spar, [{ ref: 'u2', datum: `${monat}-16`, betrag_ct: 30000, name: 'Übertrag', zweck: '' }]);
  const vor = t.finUmbuchungVorschlaege(U);
  gleich('Umbuchung erkannt: beide Hälften aus zwei Kontoauszügen', vor.map((v) => [v.von_konto, v.nach_konto, v.betrag_ct]), [['Giro', 'Tagesgeld', -30000]]);
  const ausVorher = t.finAuswertung(U, { von: `${monat}-01`, bis: `${monat}-28` }).aus_ct;
  t.finUmbuchungVerbinden(U, vor[0].von_id, vor[0].nach_id);
  gleich('Umbuchung verbunden: keine Ausgabe mehr, kein Vorschlag mehr', [ausVorher - t.finAuswertung(U, { von: `${monat}-01`, bis: `${monat}-28` }).aus_ct, t.finUmbuchungVorschlaege(U).length], [30000, 0]);
  // Contracts: renewal and notice period.
  const v = (row) => { const id = t.finDauerSpeichern(U, { konto_id: giro, betrag_ct: -3000, naechste: plusT(10), ...row }); return t.finDauer(U).find((d) => d.id === id); };
  const handy = v({ empfaenger: 'Mobilfunk', laufzeit_bis: plusT(100), verlaengerung_monate: 12, kuendigungsfrist_tage: 90 });
  gleich('Vertrag: Kündigung bis Laufzeitende minus Frist, bald fällig', [handy.kuendigen_bis, handy.vertragsstand], [plusT(10), 'bald']);
  const alt = v({ empfaenger: 'Fitness', laufzeit_bis: plusT(-20), verlaengerung_monate: 12, kuendigungsfrist_tage: 30 });
  gleich('Vertrag: abgelaufene Laufzeit hat sich verlängert', [alt.laufzeit_ende > heute, alt.vertragsstand], [true, 'ok']);
  const weg = v({ empfaenger: 'Zeitung', laufzeit_bis: plusT(45), verlaengerung_monate: 12, kuendigungsfrist_tage: 30, gekuendigt_am: heute });
  gleich('Vertrag gekündigt: keine Frist mehr, Zahlungen enden mit der Laufzeit', [weg.vertragsstand, weg.kuendigen_bis, t.finKontoPrognose(U, giro, 400).punkte.filter((p) => p.text === 'Zeitung').length], ['gekuendigt', null, 2]);
  gleich('Übersicht: Kündigungsfrist steht an', t.finUebersicht(U).kuendigen.map((d) => d.empfaenger), ['Mobilfunk']);
  // Variable amount and history.
  const strom = t.finDauerSpeichern(U, { konto_id: giro, empfaenger: 'Stadtwerke', betrag_ct: -9000, naechste: `${monat}-20`, variabel: 1, kategorie_id: kat('Strom, Gas, Wasser') });
  t.finDauerBuchen(U, strom, -9500);
  gleich('Variabler Betrag gebucht; Verlauf des Vertrags', [t.finDauerVerlauf(U, strom).zeilen.map((x) => x.betrag_ct), t.finDauerVerlauf(U, strom).jahre[0].summe_ct], [[-9500], -9500]);
  // Account forecast: lowest point against the minimum.
  const leer = t.finKontoSpeichern(U, { name: 'Zweitkonto', anfang_ct: 10000, min_ct: 0 });
  t.finDauerSpeichern(U, { konto_id: leer, empfaenger: 'Rate', betrag_ct: -6000, naechste: plusT(5) });
  const kp = t.finKontoPrognose(U, leer, 60);
  gleich('Kontoprognose: Tiefststand und Warnung', [kp.tief.stand_ct, kp.warnung, kp.punkte.length], [-2000, 'min', 2]);
  // Loan: repayment plan.
  const kredit = t.finKontoSpeichern(U, { name: 'Autokredit', art: 'kredit', anfang_ct: -1200000, zins_prozent: '6', rate_ct: 50000 });
  const plan = t.finTilgungsplan(U, kredit);
  gleich('Tilgungsplan: erster Monat 60 € Zinsen, 440 € Tilgung', [plan.zeilen[0].zins_ct, plan.zeilen[0].tilgung_ct, plan.zeilen[0].rest_ct], [6000, 44000, 1156000]);
  gleich('Tilgungsplan: läuft aus, Rest 0, Summe stimmt', [plan.zeilen[plan.zeilen.length - 1].rest_ct, plan.zeilen.reduce((s2, r) => s2 + r.tilgung_ct, 0), plan.zinsen_ct === plan.zeilen.reduce((s2, r) => s2 + r.zins_ct, 0)], [0, 1200000, true]);
  const sonder = t.finTilgungsplan(U, kredit, { sonder_ct: 200000 });
  gleich('Sondertilgung spart Zinsen und Monate', [sonder.zinsen_ct < plan.zinsen_ct, sonder.zeilen.length < plan.zeilen.length], [true, true]);
  gleich('Rate deckt die Zinsen nicht: kein Plan', t.finTilgungsplan(U, kredit, { rate_ct: 5000 }).tilgt, false);
  // Depot.
  const depot = t.finKontoSpeichern(U, { name: 'Depot', art: 'depot' });
  gleich('Wertpapier nur im Depot', fehlerVon(() => t.finWertpapierSpeichern(U, { konto_id: giro, name: 'ETF' })), 'Wertpapiere gehören in ein Konto der Art „Depot“.');
  const etf = t.finWertpapierSpeichern(U, { konto_id: depot, name: 'Welt-ETF', isin: 'ie00b4l5y983', stueck: '12,5', einstand_ct: 100000, kurs_ct: 9000, kurs_datum: `${monat}-01` });
  t.finWertpapierSpeichern(U, { id: etf, konto_id: depot, name: 'Welt-ETF', isin: 'IE00B4L5Y983', stueck: 12.5, einstand_ct: 100000, kurs_ct: 10000, kurs_datum: `${monat}-20` });
  const w = t.finWertpapiere(U)[0];
  gleich('Depot: Wert, Gewinn, Kursverlauf', [w.wert_ct, w.gewinn_ct, w.gewinn_prozent, w.isin, t.finKurse(U, etf).map((k) => k.kurs_ct)], [125000, 25000, 25, 'IE00B4L5Y983', [10000, 9000]]);
  gleich('Depot zählt zum Vermögen des Kontos', t.finKonten(U).find((k) => k.id === depot).wert_ct, 125000);
  // A standing order and the bank statement: booked by hand it is confirmed, not doubled; unbooked, the statement's
  // payment is its run and the contract moves on.
  const k2 = t.finKontoSpeichern(U, { name: 'Auszugskonto', anfang_ct: 500000 });
  t.finImport(U, k2, [{ ref: 'x0', datum: plusT(-40), betrag_ct: -100, name: 'Kiosk', zweck: '' }]);
  const versich = t.finDauerSpeichern(U, { konto_id: k2, empfaenger: 'Allsicher', betrag_ct: -4500, naechste: plusT(-2), kategorie_id: kat('Versicherungen') });
  const vb = t.finDauerBuchen(U, versich);
  gleich('Dauerauftrag auf einem Konto mit Kontoauszügen: vorgemerkt gebucht', t.finBuchungen(U, { konto_id: k2 }).find((x) => x.id === vb).vorgemerkt, 1);
  const i3 = t.finImport(U, k2, [{ ref: 'x1', datum: plusT(-1), betrag_ct: -4500, name: 'ALLSICHER VERSICHERUNG AG', zweck: 'Beitrag' }]);
  gleich('… und vom Auszug bestätigt statt verdoppelt', [i3.bestaetigt, i3.neu, t.finBuchungen(U, { konto_id: k2, suche: 'Allsicher' }).length], [1, 0, 1]);
  const naechste = t.finDauer(U).find((d) => d.id === versich).naechste;
  const i4 = t.finImport(U, k2, [{ ref: 'x2', datum: naechste, betrag_ct: -4600, name: 'Allsicher Versicherung AG', zweck: 'Beitrag' }, { ref: 'x3', datum: naechste, betrag_ct: -4500, name: 'Baumarkt', zweck: '' }]);
  const zug = t.finBuchungen(U, { konto_id: k2, suche: 'Beitrag' }).find((x) => x.import_ref === 'x2');
  gleich('Ungebuchter Lauf kommt über den Auszug: Vertrag zugeordnet, Kategorie, Termin weiter; fremder Empfänger nicht', [i4.zugeordnet, zug.dauer_id, zug.kategorie, t.finDauer(U).find((d) => d.id === versich).naechste > naechste],
    [1, versich, 'Versicherungen', true]);
  gleich('Konto mit Vertrag, aber ohne Buchungen: archiviert statt gelöscht; Sparauftrag aufs selbe Konto abgelehnt', (() => {
    const k3 = t.finKontoSpeichern(U, { name: 'Leer mit Vertrag' });
    const d3 = t.finDauerSpeichern(U, { konto_id: k3, empfaenger: 'Abo', betrag_ct: -500, naechste: heute });
    return [t.finKontoLoeschen(U, k3), t.finDauer(U).some((d) => d.id === d3), fehlerVon(() => t.finDauerSpeichern(U, { konto_id: k3, gegenkonto_id: k3, empfaenger: 'Sparen', betrag_ct: -100, naechste: heute }))];
  })(), ['archiviert', true, 'Bitte zwei verschiedene Konten wählen.']);
  // Comparison of two periods.
  t.finBuchungSpeichern(U, { konto_id: giro, datum: `${Number(jahr) - 1}-06-10`, betrag_ct: -9000, empfaenger: 'Laden', kategorie_id: kat('Lebensmittel') });
  const vg = t.finVergleich(U, { von: `${monat}-01`, bis: `${monat}-28`, von2: `${Number(jahr) - 1}-06-01`, bis2: `${Number(jahr) - 1}-06-30` }).zeilen.find((r) => r.name === 'Lebensmittel');
  gleich('Vergleich zweier Zeiträume', [vg.a_ct, vg.b_ct, vg.diff_ct, vg.prozent], [6000, 9000, -3000, -33.3]);
  gleich('Anderer Benutzer: weder Teile noch Depot noch Tilgungsplan', [fehlerVon(() => t.finBuchungTeile(9, einkauf)), fehlerVon(() => t.finKurse(9, etf)), fehlerVon(() => t.finTilgungsplan(9, kredit)), t.finWertpapiere(9).length],
    ['Diesen Eintrag gibt es nicht (mehr).', 'Diesen Eintrag gibt es nicht (mehr).', 'Diesen Eintrag gibt es nicht (mehr).', 0]);
}

// ---------- 0.28: Jago – help topics, ideas and faults ----------
{
  const { THEMEN } = require('../electron/jago.cjs');
  const seiten = new Set([...require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'src', 'App.tsx'), 'utf8').matchAll(/\{ id: '([a-z]+)'/g)].map((m) => m[1]));
  gleich('Jago: mindestens 250 Hilfethemen, jedes mit Antwort', [THEMEN.length >= 250, THEMEN.every((x) => x.titel && x.stichworte && x.antwort.length > 20)], [true, true]);
  gleich('Jago: jedes Thema führt auf eine vorhandene Seite', THEMEN.filter((x) => !seiten.has(x.seite)).map((x) => x.titel), []);
  gleich('Jago: Titel nicht doppelt', THEMEN.length - new Set(THEMEN.map((x) => x.titel)).size, 0);
  const raw2 = open(':memory:');
  const t = api(raw2);
  const erstes = (frage) => t.jagoHilfe(frage)[0]?.titel ?? null;
  gleich('Jago versteht typische Fragen', ['Wie mache ich die Nebenkostenabrechnung?', 'wo trage ich zählerstände ein', 'passwort vergessen', 'Kaution Zinsen', 'wie buche ich eine rechnung', 'kann ich das rückgängig machen'].map(erstes),
    ['Nebenkostenabrechnung', 'Zählerstand erfassen', 'Passwort vergessen', 'Kautionszinsen', 'Rechnung buchen', 'Rückgängig']);
  gleich('Jago: nur Füllwörter ergeben nichts', t.jagoHilfe('wie kann ich das'), []);
  // Ideas and faults: everyone their own, a Verwalter all; on a Mac working alone (null) everything.
  const ich = { id: 1, verwalter: false }, andere = { id: 2, verwalter: false }, chef = { id: 3, verwalter: true };
  const f1 = t.rueckmeldungNeu(ich, { art: 'fehler', text: 'Postfach lädt nicht', seite: 'miete/postfach', diagnose: { geraet: 'iPhone · Safari', fehler: [{ zeit: '10:00', text: 'Server nicht erreichbar' }], wege: ['miete/uebersicht', 'miete/postfach'] } });
  t.rueckmeldungNeu(andere, { art: 'idee', text: 'Zählerstände per Foto' });
  gleich('Rückmeldung braucht Text und Art', [fehlerVon(() => t.rueckmeldungNeu(ich, { art: 'fehler', text: ' ' })), fehlerVon(() => t.rueckmeldungNeu(ich, { art: 'lob', text: 'x' }))],
    ['Was ist passiert? Bitte kurz beschreiben.', 'Fehler oder Idee?']);
  gleich('Rückmeldungen: jeder sieht seine, der Verwalter alle', [t.rueckmeldungen(ich).map((x) => x.text), t.rueckmeldungen(chef).length, t.rueckmeldungen(null).length, t.rueckmeldungenOffen(andere)],
    [['Postfach lädt nicht'], 2, 2, 1]);
  gleich('Fremde Rückmeldung nicht änderbar', fehlerVon(() => t.rueckmeldungAendern(andere, f1, { status: 'erledigt' })), 'Diese Rückmeldung gibt es nicht (mehr).');
  t.rueckmeldungAendern(chef, f1, { status: 'erledigt', notiz: 'behoben in 0.28' });
  const r = t.rueckmeldungen(ich)[0];
  gleich('Erledigt mit Notiz und Diagnose', [r.status, r.notiz, !!r.erledigt_am, r.diagnose.geraet, r.version], ['erledigt', 'behoben in 0.28', true, 'iPhone · Safari', require('../package.json').version]);
  t.rueckmeldungAendern(ich, f1, { status: 'offen' });
  const text = t.rueckmeldungenText(chef);
  gleich('Als Text: Fehler mit Gerät, Weg und Meldungen, dann Ideen', [/## Fehler \(1\)/.test(text), /iPhone · Safari/.test(text), /miete\/uebersicht → miete\/postfach/.test(text), /Server nicht erreichbar/.test(text), /## Ideen \(1\)/.test(text), text.indexOf('## Fehler') < text.indexOf('## Ideen')],
    [true, true, true, true, true, true]);
}

// ---------- 0.29: review against the literature ----------
{
  const { nkFrist } = require('../electron/buchhaltung.cjs');
  gleich('Abrechnungsfrist § 556: Monatsende, Monatsmitte, Februar', ['2025-12-31', '2025-06-15', '2024-02-29'].map(nkFrist), ['2026-12-31', '2026-06-15', '2025-02-28']);
  // § 580a BGB (Berlin): business premises by the 3rd working day of a quarter to the end of the next quarter.
  const k = (zugang, gewerbe) => kalender.kuendigung580a({ zugang, gewerbe, land: 'BE' }).zum;
  gleich('§ 580a: Gewerbe, Garage/Stellplatz', [k('2026-01-05', true), k('2026-01-07', true), k('2026-02-10', true), k('2026-03-04', false), k('2026-03-05', false)],
    ['2026-06-30', '2026-09-30', '2026-09-30', '2026-05-31', '2026-06-30']);
  const r2 = open(':memory:');
  const t2 = api(r2);
  t2.setzeEinstellungen({ bundesland: 'BE' });
  const ob = t2.neuesObjekt({ bezeichnung: 'Prüfhaus', art: 'miete', strasse: 'Prüfweg 1', plz: '10115', ort: 'Berlin' });
  const we = t2.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'Whg. 1', art: 'Wohnung', wohnflaeche: 60 });
  const ge = t2.save('einheiten', { objekt_id: ob, nr: 2, bezeichnung: 'Laden', art: 'Gewerbe', wohnflaeche: 40 });
  const pe = t2.save('personen', { anrede: 'Frau', vorname: 'Erika', nachname: 'Probe', strasse: 'Prüfweg 1', plz: '10115', ort: 'Berlin' });
  const vm = t2.save('mietverhaeltnisse', { einheit_id: we, person_id: pe, beginn: '2023-01-01', kaltmiete_ct: 50000, personen_anzahl: 1 });
  const vg = t2.save('mietverhaeltnisse', { einheit_id: ge, person_id: pe, beginn: '2020-01-01', kaltmiete_ct: 90000 });
  gleich('Kündigungsrechner: Gewerbe nach § 580a, Wohnung nach § 573c', [t2.kuendigungBerechnen({ vertrag_id: vg, durch: 'vermieter', zugang: '2026-01-05' }).zum,
    t2.kuendigungBerechnen({ vertrag_id: vm, durch: 'vermieter', zugang: '2026-01-05' }).zum], ['2026-06-30', '2026-03-31']);
  const kt2 = Object.fromEntries(t2.konten(ob).map((x) => [x.kategorie + ':' + x.klasse, x.id]));
  const bank2 = t2.konten(ob).find((x) => x.klasse === 'geld').id;
  // Deadline: the 2023 statement is long overdue – the additional payment is excluded unless a reason is given.
  t2.buchen({ objekt_id: ob, datum: '2023-06-01', text: 'Grundsteuer 2023', positionen: [{ soll_id: kt2['bk01:kosten'], haben_id: bank2, betrag_ct: 100000 }] });
  const nk = (grund) => t2.nkAbrechnung(ob, '2023-01-01', '2023-12-31', { heizung: 'ohne', verspaetung_grund: grund }).ergebnisse.find((e) => e.segment.vertrag?.id === vm);
  gleich('Frist abgelaufen: Nachzahlung gesperrt, mit Grund verlangt', [nk('').ergebnis_ct, nk('').ausgeschlossen_ct, nk('Bescheid kam erst 2025').ergebnis_ct], [0, 60000, 60000]);
  // Payments settle the monthly rent first: an open BK additional payment is no rent arrears (§ 543).
  t2.sollstellung(ob, '2026-01', '2026-03');
  const konto2 = t2.kontoVon('miete', vm).id;
  t2.abrechnungBuchen(ob, 'nk_ergebnis', '2026-01-02', 'BK 2025', [{ konto_id: konto2, ergebnis_ct: 30000 }]);
  for (const d of ['2026-01-05', '2026-02-03', '2026-03-03']) t2.buchen({ objekt_id: ob, datum: d, text: 'Miete', art: 'bank', positionen: [{ soll_id: bank2, haben_id: konto2, betrag_ct: 50000 }] });
  gleich('Zahlungen gehen zuerst auf die Miete, offen bleibt die Nachzahlung', t2.offenePostenKonto(konto2, '2026-03-31').offen.map((x) => [x.monat, x.offen_ct]), [[null, 30000]]);
  // Duty on a fixed date: done late, the next date stays on the same day.
  const pf = t2.save('pflichten', { objekt_id: ob, art: 'eigene', titel: 'Winterdienst', intervall_monate: 12, naechste: '2025-10-01', vorlauf_tage: 30, aktiv: 1, fester_termin: 1 });
  t2.pflichtErledigen(pf, { datum: '2025-11-20' });
  gleich('Fester Stichtag bleibt beim Erledigen', t2.get('pflichten', pf).naechste, '2026-10-01');
  // GDPR: deleting a person blanks the change log.
  const px = t2.save('personen', { anrede: 'Herr', vorname: 'Max', nachname: 'Geheim', email: 'max@example.de' });
  t2.save('personen', { id: px, telefon: '030 1' });
  t2.remove('personen', px);
  const log = r2.prepare(`SELECT aktion, alt, neu FROM protokoll WHERE tabelle = 'personen' AND datensatz = ?`).all(px);
  gleich('Gelöschte Person: 30 Tage rückgängig machbar, danach getilgt', [JSON.stringify(log).includes('Geheim'), t2.protokollAnonymisieren(30, '2099-01-01') >= 3,
    JSON.stringify(r2.prepare(`SELECT alt, neu FROM protokoll WHERE tabelle = 'personen' AND datensatz = ?`).all(px)).includes('Geheim')], [true, true, false]);
}

// ---------- 0.30: service charges – gaps from the literature ----------
{
  const r3 = open(':memory:');
  const t3 = api(r3);
  t3.setzeEinstellungen({ bundesland: 'BE' });
  const ob = t3.neuesObjekt({ bezeichnung: 'Heizhaus', art: 'miete', strasse: 'Ofenweg 1', plz: '10115', ort: 'Berlin' });
  const w1 = t3.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 60 });
  const w2 = t3.save('einheiten', { objekt_id: ob, nr: 2, bezeichnung: 'W2', art: 'Wohnung', wohnflaeche: 40 });
  const pe = (n) => t3.save('personen', { anrede: 'Frau', vorname: 'A', nachname: n });
  t3.save('mietverhaeltnisse', { einheit_id: w1, person_id: pe('Eins'), beginn: '2024-01-01', kaltmiete_ct: 60000, personen_anzahl: 2 });
  t3.save('mietverhaeltnisse', { einheit_id: w2, person_id: pe('Zwei'), beginn: '2024-01-01', kaltmiete_ct: 40000, personen_anzahl: 1, bk_vz_ct: 10000 });
  const kt3 = Object.fromEntries(t3.konten(ob).map((k) => [k.nr, k.id]));
  const bank3 = t3.konten(ob).find((k) => k.klasse === 'geld').id;
  t3.buchen({ objekt_id: ob, datum: '2025-02-01', text: 'Gas', positionen: [{ soll_id: kt3[41000], haben_id: bank3, betrag_ct: 1000000 }] });
  t3.save('umlageschluessel', { objekt_id: ob, bezeichnung: 'Wärme', einheit: 'kWh', typ: 'zaehler', zaehler_art: 'waerme' });
  t3.save('umlageschluessel', { objekt_id: ob, bezeichnung: 'Warmwasser', einheit: 'm³', typ: 'zaehler', zaehler_art: 'warmwasser' });
  const z = (e, art, nr) => t3.save('zaehler', { objekt_id: ob, einheit_id: e, art, nummer: nr, einheit: art === 'waerme' ? 'kWh' : 'm³', faktor: 1, eichung_bis: '2025-06-30' });
  const wz1 = z(w1, 'waerme', 'W1'), wz2 = z(w2, 'waerme', 'W2'), ww1 = z(w1, 'warmwasser', 'WW1'), ww2 = z(w2, 'warmwasser', 'WW2');
  t3.ablesung('2024-12-31', { [wz1]: 0, [wz2]: 0, [ww1]: 0, [ww2]: 0 });
  t3.ablesung('2025-12-31', { [wz1]: 6000, [wz2]: 4000, [ww1]: 30, [ww2]: 20 });
  // § 9 HeizkostenV formula: 2.5 × 50 m³ × (60 − 10) = 6,250 kWh of 100,000 kWh → 6.25 % of the gas for hot water.
  const nk = t3.nkAbrechnung(ob, '2025-01-01', '2025-12-31', { ww: { art: 'formel', energie_kwh: 100000, tw: 60 } });
  gleich('Warmwasser nach § 9: Anteil und Aufteilung', [nk.heizung.ww.anteil, nk.posten.filter((p) => p.heizung).map((p) => [p.label.replace(/ \(.*?\)/g, ''), p.gesamt_ct])],
    [0.0625, [['Heizkosten – Heizung – Grundkosten', 281250], ['Heizkosten – Heizung – Verbrauchskosten', 656250],
      ['Heizkosten – Warmwasser – Grundkosten', 18750], ['Heizkosten – Warmwasser – Verbrauchskosten', 43750]]]);
  gleich('§ 6a: Verbrauch je Mieter und Hausdurchschnitt', nk.ergebnisse.map((e) => e.vergleich && [Math.round(e.vergleich.jetzt), e.vergleich.haus_je_qm]), [[6000, 100], [4000, 100]]);
  const pr = t3.nkPruefung(ob, '2025-01-01', '2025-12-31', {}).punkte.map((x) => x.text);
  gleich('Prüfung: Eichung abgelaufen, fehlende Vorauszahlungen, nicht fernablesbar', [pr.some((x) => /Eichung abgelaufen/.test(x)), pr.some((x) => /keine Vorauszahlungen im Zeitraum/.test(x)), pr.some((x) => /nicht als fernablesbar/.test(x))], [true, true, true]);
  // F-067: tenant change on 30.06./01.07. without a reading that day → warning with the date; with a reading → none.
  {
    const ow = t3.neuesObjekt({ bezeichnung: 'Wechselhaus', art: 'miete', strasse: 'Umzugsweg 2', plz: '10115', ort: 'Berlin' });
    const we = t3.save('einheiten', { objekt_id: ow, nr: 1, bezeichnung: 'W', art: 'Wohnung', wohnflaeche: 50 });
    t3.save('mietverhaeltnisse', { einheit_id: we, person_id: pe('Alt'), beginn: '2024-01-01', ende: '2025-06-30', kaltmiete_ct: 50000, personen_anzahl: 1 });
    t3.save('mietverhaeltnisse', { einheit_id: we, person_id: pe('Neu'), beginn: '2025-07-01', kaltmiete_ct: 50000, personen_anzahl: 1 });
    t3.save('umlageschluessel', { objekt_id: ow, bezeichnung: 'Wärme', einheit: 'kWh', typ: 'zaehler', zaehler_art: 'waerme' });
    const zw = t3.save('zaehler', { objekt_id: ow, einheit_id: we, art: 'waerme', nummer: 'WX', einheit: 'kWh', faktor: 1 });
    t3.ablesung('2024-12-31', { [zw]: 0 });
    t3.ablesung('2025-12-31', { [zw]: 1000 });
    const wechsel = () => t3.nkPruefung(ow, '2025-01-01', '2025-12-31', {}).punkte.map((x) => x.text).filter((x) => /Mieterwechsel/.test(x));
    const ohne = wechsel();
    t3.ablesung('2025-06-30', { [zw]: 600 });
    gleich('F-067 Mieterwechsel ohne Zwischenablesung wird gemeldet, mit Ablesung nicht', [ohne.length, ohne.some((x) => x.includes('30.06.2025')), wechsel().length], [1, true, 0]);
  }
  // CO2: a building of business premises only splits half and half; a listed building halves the landlord's share.
  const og = t3.neuesObjekt({ bezeichnung: 'Ladenhaus', art: 'miete', strasse: 'Markt 1', plz: '10115', ort: 'Berlin' });
  const lg = t3.save('einheiten', { objekt_id: og, nr: 1, bezeichnung: 'Laden', art: 'Gewerbe', wohnflaeche: 100 });
  t3.save('mietverhaeltnisse', { einheit_id: lg, person_id: pe('Laden'), beginn: '2024-01-01', kaltmiete_ct: 100000 });
  const ktg = Object.fromEntries(t3.konten(og).map((k) => [k.nr, k.id]));
  t3.buchen({ objekt_id: og, datum: '2025-02-01', text: 'Gas', positionen: [{ soll_id: ktg[41000], haben_id: t3.konten(og).find((k) => k.klasse === 'geld').id, betrag_ct: 200000 }] });
  const co = (halb) => t3.nkAbrechnung(og, '2025-01-01', '2025-12-31', { heizung: 'ohne', co2_kg: 5000, co2_kosten_ct: 20000, co2_halbieren: halb }).co2.vermieter_prozent;
  gleich('CO₂: Nichtwohngebäude 50 %, halbiert 25 %', [co(false), co(true)], [50, 25]);
  gleich('§ 35a: keine Tabelle für Gewerbe', t3.nkAbrechnung(og, '2025-01-01', '2025-12-31', { heizung: 'ohne' }).ergebnisse.find((e) => e.segment.vertrag).p35a, { dienstleistung: 0, handwerker: 0 });
  // Meter reading against last year: more than double asks once more.
  kontextSetzen(r3, { rueckfrage: '1' });
  gleich('Zählerstand: doppelt so viel wie im Vorjahr fragt nach', /mehr als doppelt so viel/.test(fehlerVon(() => t3.ablesung('2026-12-31', { [wz1]: 19000 }))), true);
  kontextSetzen(r3, { rueckfrage: '0' });
}

// ---------- rent: gaps from the literature ----------
{
  const r4 = open(':memory:');
  const t4 = api(r4);
  t4.setzeEinstellungen({ bundesland: 'BE' });
  const ob = t4.neuesObjekt({ bezeichnung: 'Bremshaus', art: 'miete', strasse: 'Bremsweg 1', plz: '10115', ort: 'Berlin', mietpreisbremse: 1, vergleichsmiete_ct: 1000 });
  const w = t4.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 50 });
  const pe = (n) => t4.save('personen', { anrede: 'Herr', vorname: 'B', nachname: n });
  // 10 €/m² × 50 m² × 1.1 = 550 €; the previous tenant paid 600 € – so 600 € are allowed, with the notice of § 556g Abs. 1a.
  t4.save('mietverhaeltnisse', { einheit_id: w, person_id: pe('Vor'), beginn: '2020-01-01', ende: '2026-06-30', kaltmiete_ct: 60000 });
  const m = (ct) => t4.mietpreisbremse(w, ct, '2026-08-01');
  gleich('Mietpreisbremse: Grenze, Vormiete, zu hoch', [m(55000).grenze_ct, m(60000).ok, m(60000).auskunft, m(65000).ok], [55000, true, 'vormiete', false]);
  t4.save('einheiten', { id: w, mpb_ausnahme: 'neubau' });
  gleich('Mietpreisbremse: Neubau ist ausgenommen, Auskunft nötig', [m(90000).ok, m(90000).auskunft], [true, 'neubau']);
  kontextSetzen(r4, { rueckfrage: '1' });
  gleich('Kaution über drei Kaltmieten fragt nach', /höher als drei Nettokaltmieten/.test(fehlerVon(() => t4.save('mietverhaeltnisse', { einheit_id: w, person_id: pe('Neu'), beginn: '2026-08-01', kaltmiete_ct: 50000, kaution_ct: 160000 }))), true);
  kontextSetzen(r4, { rueckfrage: '0' });
  const vn = t4.save('mietverhaeltnisse', { einheit_id: w, person_id: pe('Neu2'), beginn: '2026-08-01', kaltmiete_ct: 50000 });
  // Modernisation: notice less than three months before the works → six months later.
  const mod = (ank, arb) => t4.modernisierungPruefen(vn, 52000, '2027-01-01', '2026-10-05', ank, arb, 2000);
  gleich('Modernisierung: rechtzeitig angekündigt / zu spät', [mod('2026-04-01', '2026-07-15').wirkung_frueh, mod('2026-06-01', '2026-07-15').wirkung_frueh], ['2027-01-01', '2027-07-01']);
  gleich('Befristeter Vertrag: Hinweis im Kündigungsrechner', t4.kuendigungBerechnen({ vertrag_id: t4.save('mietverhaeltnisse', { einheit_id: w, person_id: pe('Frist'), beginn: '2026-01-01', ende: '2028-12-31', kaltmiete_ct: 50000 }), durch: 'mieter', zugang: '2026-11-03' }).hinweise.some((h) => /befristet/.test(h)), true);
}

// ---------- WEG meeting: gaps from the literature ----------
{
  const r5 = open(':memory:');
  const t5 = api(r5);
  t5.setzeEinstellungen({ bundesland: 'BE' });
  const ob = t5.neuesObjekt({ bezeichnung: 'WEG Probe', art: 'weg', strasse: 'Probeweg 1', plz: '10115', ort: 'Berlin' });
  const pe = (n) => t5.save('personen', { anrede: 'Frau', vorname: 'C', nachname: n });
  const eig = [['W1', 400, 'A'], ['W2', 300, 'B'], ['W3', 300, 'C']].map(([b, mea, n], i) => {
    const e = t5.save('einheiten', { objekt_id: ob, nr: i + 1, bezeichnung: b, art: 'Wohnung', wohnflaeche: 60, mea });
    const p = pe(n); t5.save('eigentum', { einheit_id: e, person_id: p, beginn: '2020-01-01', hausgeld_ct: 20000 }); return p;
  });
  const vs = t5.save('versammlungen', { objekt_id: ob, datum: '2026-11-10', art: 'ordentlich', ort: 'Saal' });
  const top = (mehrheit) => t5.save('tops', { versammlung_id: vs, nr: 1, titel: 'Aufzug', beschlussvorschlag: 'Einbau eines Aufzugs', abstimmungsart: 'kopf', mehrheit });
  gleich('Keine Stimmen: kein Beschluss', fehlerVon(() => t5.topBeschliessen(top('einfach'))), 'Keine Stimmen erfasst – bitte die Stimmen der Anwesenden eintragen.');
  // Doubly qualified: 2 of 3 heads yes (> 2/3 not reached), or with the shares: A+B yes = 700 of 1000 MEA, 2 of 2 votes cast.
  const t1 = top('doppelt');
  t5.topStimmenSpeichern(t1, 'kopf', [{ person_id: eig[0], wahl: 'ja' }, { person_id: eig[1], wahl: 'ja' }, { person_id: eig[2], wahl: 'nein' }]);
  const t2 = top('doppelt');
  t5.topStimmenSpeichern(t2, 'kopf', [{ person_id: eig[0], wahl: 'ja' }, { person_id: eig[1], wahl: 'ja' }, { person_id: eig[2], wahl: 'enthaltung' }]);
  // A structural change passes with a simple majority (§ 20 Abs. 1 WEG); the doubly qualified majority only decides who
  // pays (Testlauf F-013): 2:1 – adopted, costs only for those in favour; 2:0 with 700 of 1000 MEA – costs for all.
  gleich('Bauliche Veränderung: 2:1 angenommen (Kosten nur Zustimmende), 2:0 mit 700 MEA (Kosten alle)', [t5.topBeschliessen(t1), t5.topBeschliessen(t2)], ['angenommen', 'angenommen']);
  const texte = r5.prepare('SELECT text FROM beschluesse WHERE objekt_id = ?').all(ob).filter((b) => /Bauliche Veränderung/.test(b.text ?? '')).map((b) => /nur die Eigentümer, die zugestimmt/.test(b.text) ? 'zustimmende' : /tragen alle/.test(b.text) ? 'alle' : '?');
  gleich('... Kostenfolge im Beschlusstext (§ 21 Abs. 2/3 WEG)', texte.sort(), ['alle', 'zustimmende']);
  // A new vote gets a new number; the old entry is set aside with a note. Deleted numbers are never given again.
  t5.topStimmenSpeichern(t1, 'kopf', [{ person_id: eig[0], wahl: 'ja' }, { person_id: eig[1], wahl: 'ja' }, { person_id: eig[2], wahl: 'ja' }]);
  t5.topBeschliessen(t1);
  const reg = r5.prepare('SELECT nr, status, vermerk FROM beschluesse WHERE objekt_id = ? ORDER BY nr').all(ob);
  gleich('Neue Abstimmung: neuer Eintrag, alter aufgehoben', reg.map((x) => [x.nr, x.status, /ersetzt durch Nr\. 3/.test(x.vermerk ?? '')]), [[1, 'aufgehoben', true], [2, 'gueltig', false], [3, 'gueltig', false]]);
  t5.remove('beschluesse', r5.prepare('SELECT id FROM beschluesse WHERE objekt_id = ? AND nr = 3').get(ob).id);
  gleich('Gelöschte Nummer wird nicht wieder vergeben', t5.naechsteBeschlussNr(ob), 4);
  // § 45 WEG: the period to challenge appears among the deadlines; an invitation by post three days earlier.
  const kal = () => t5.kalender('2026-11-21', '2027-02-20').map((x) => [x.datum, x.titel]);
  gleich('Anfechtungsfrist im Kalender', kal().some(([d, x]) => d === '2026-12-10' && /^Anfechtungsfrist Beschluss Nr\. 2/.test(x)), true);
  t5.save('versammlungen', { objekt_id: ob, datum: '2027-01-20', art: 'ordentlich', einladung_weg: 'post' });
  gleich('Einladung per Post: 21 + 3 Tage vorher', kal().some(([d, x]) => d === '2026-12-27' && /Einladung/.test(x)), true);
}

// ---------- WEG finances: gaps from the literature ----------
{
  const t6 = api(open(':memory:'));
  t6.setzeEinstellungen({ bundesland: 'BE' });
  const ob = t6.neuesObjekt({ bezeichnung: 'WEG Kasse', art: 'weg', strasse: 'Kassenweg 1', plz: '10115', ort: 'Berlin' });
  const eig = [['W1', 600], ['W2', 400]].map(([b, mea], i) => {
    const e = t6.save('einheiten', { objekt_id: ob, nr: i + 1, bezeichnung: b, art: 'Wohnung', wohnflaeche: 50, mea });
    const p = t6.save('personen', { anrede: 'Herr', vorname: 'D', nachname: b }); return t6.save('eigentum', { einheit_id: e, person_id: p, beginn: '2020-01-01', hausgeld_ct: 10000 });
  });
  const kt6 = Object.fromEntries(t6.konten(ob).map((k) => [k.nr, k.id]));
  const bank6 = t6.konten(ob).find((k) => k.klasse === 'geld' && k.kategorie !== 'ruecklage').id;
  t6.buchen({ objekt_id: ob, datum: '2025-03-01', text: 'Versicherung', positionen: [{ soll_id: kt6[41300], haben_id: bank6, betrag_ct: 100000 }] });
  t6.buchen({ objekt_id: ob, datum: '2025-06-30', text: 'Zinsen', positionen: [{ soll_id: bank6, haben_id: kt6[68900], betrag_ct: 10000 }] });
  const a6 = t6.wegAbrechnung(ob, '2025-01-01', '2025-12-31');
  // 1,000 € costs minus 100 € interest = 900 €, by MEA 540 : 360.
  gleich('WEG-Abrechnung: Einnahmen mindern die Kosten (nach MEA)', [a6.einnahmen.length, a6.ergebnisse.map((e) => e.kosten_ct)], [1, [54000, 36000]]);
  gleich('WEG-Abrechnung: Kontenentwicklung geht auf', a6.konten_entwicklung.every((k) => k.stimmt), true);
  // Budget plan: 2 % shortfall on 1,000 €, an income of 120 € a year, rounded to 5 €.
  const wp = t6.wirtschaftsplanBerechnen(ob, 2026, [{ konto_id: kt6[41300], betrag_ct: 100000 }], 0, null, { ausfall_prozent: 2, einnahmen: [{ bezeichnung: 'Stellplatz', betrag_ct: 12000 }], rundung: 1000 });
  gleich('Wirtschaftsplan: Ausfall, Einnahme, Rundung auf 10 €', [wp.posten.map((p) => p.gesamt_ct), wp.zeilen.map((z) => z.monat_hausgeld_ct)], [[100000, 2000, -12000], [5000, 3000]]);
}

// ---------- duties and insurance: gaps from the literature ----------
{
  const t7 = api(open(':memory:'));
  const ob = t7.neuesObjekt({ bezeichnung: 'Pflichthaus', art: 'miete', strasse: 'Pflichtweg 1', plz: '10115', ort: 'Berlin' });
  const z = t7.save('zaehler', { objekt_id: ob, art: 'kaltwasser', nummer: 'K1', einbau: '2024-05-10' });
  const zw = t7.save('zaehler', { objekt_id: ob, art: 'waerme', nummer: 'W1', einbau: '2024-05-10' });
  gleich('Eichfrist vorgeschlagen: Kaltwasser 6, Wärme 5 Jahre', [t7.get('zaehler', z).eichung_bis, t7.get('zaehler', zw).eichung_bis], ['2030-12-31', '2029-12-31']);
  t7.save('versicherungen', { objekt_id: ob, art: 'Wohngebäude', kuendbar_bis: '2025-09-30' });
  gleich('Kündigungstermin läuft jährlich weiter', t7.kalender('2026-09-01', '2026-10-31').some((x) => x.datum === '2026-09-30' && /Kündigung muss/.test(x.titel)), true);
  const pf = t7.save('pflichten', { objekt_id: ob, art: 'begehung', titel: 'Hausbegehung', intervall_monate: 12, naechste: '2026-06-01', vorlauf_tage: 30, aktiv: 1 });
  const bg = t7.begehungNeu({ objekt_id: ob, datum: '2026-05-20' });
  t7.begehungAbschliessen(bg, null);
  gleich('Abgeschlossene Begehung erledigt die Pflicht', t7.get('pflichten', pf).naechste, '2027-05-20');
}

// ---------- tax and data protection: gaps from the literature ----------
{
  const r8 = open(':memory:');
  const t8 = api(r8);
  t8.setzeEinstellungen({ bundesland: 'BE' });
  // Declining balance 5 %: 400,000 € building bought in July 2024 → 2024: 6/12 × 20,000 = 10,000; 2025: 5 % of 390,000 = 19,500.
  const ob = t8.neuesObjekt({ bezeichnung: 'Neubau', art: 'miete', strasse: 'Neuweg 1', plz: '10115', ort: 'Berlin', kaufpreis_ct: 40000000, kaufdatum: '2024-07-01', gebaeudeanteil: 100, afa_satz: 5 });
  const afaZeile = (j) => t8.anlageV(ob, j).werbungskosten.find(([l]) => /AfA\) Gebäude/.test(l))?.[1];
  gleich('Degressive AfA 5 % vom Restwert', [afaZeile(2024), afaZeile(2025)], [1000000, 1950000]);
  // 15 % rule: 70,000 € repairs in the first three years exceed 60,000 € – moved to the building's depreciation.
  const kt8 = Object.fromEntries(t8.konten(ob).map((k) => [k.kategorie + ':' + k.klasse, k.id]));
  const bank8 = t8.konten(ob).find((k) => k.klasse === 'geld').id;
  t8.buchen({ objekt_id: ob, datum: '2025-03-01', text: 'Bad', positionen: [{ soll_id: kt8['instandhaltung:kosten'], haben_id: bank8, betrag_ct: 8330000 }] });
  const av = t8.anlageV(ob, 2025);
  gleich('15-%-Grenze: Instandhaltung wandert in die AfA', [av.anschaffungsnah_ct, av.werbungskosten.some(([l]) => /Erhaltung/.test(l))], [8330000, false]);
  // 10-day rule: January rent paid on 28 December belongs to the new year.
  const e8 = t8.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 80 });
  const p8 = t8.save('personen', { anrede: 'Frau', vorname: 'E', nachname: 'Zehn' });
  const v8 = t8.save('mietverhaeltnisse', { einheit_id: e8, person_id: p8, beginn: '2025-12-01', kaltmiete_ct: 100000 });
  t8.sollstellung(ob, '2025-12', '2026-01');
  const k8 = t8.kontoVon('miete', v8).id;
  t8.buchen({ objekt_id: ob, datum: '2025-12-03', text: 'Miete 12', art: 'bank', positionen: [{ soll_id: bank8, haben_id: k8, betrag_ct: 100000 }] });
  t8.buchen({ objekt_id: ob, datum: '2025-12-28', text: 'Miete 01', art: 'bank', positionen: [{ soll_id: bank8, haben_id: k8, betrag_ct: 100000 }] });
  const miete = (j) => t8.anlageV(ob, j).einnahmen.find(([l]) => /^Mieteinnahmen/.test(l))?.[1];
  gleich('10-Tage-Regel: Januarmiete vom 28.12. zählt im neuen Jahr', [miete(2025), miete(2026)], [100000, 100000]);
  // GDPR: anonymise a person whose tenancy ended more than ten years ago.
  const alt = t8.save('personen', { anrede: 'Herr', vorname: 'Otto', nachname: 'Alt', email: 'otto@example.de' });
  t8.save('mietverhaeltnisse', { einheit_id: e8, person_id: alt, beginn: '2005-01-01', ende: '2012-12-31', kaltmiete_ct: 50000 });
  t8.personAnonymisieren(alt);
  gleich('Alte Person anonymisiert, Auskunft liefert Verträge', [t8.get('personen', alt).nachname, t8.get('personen', alt).email, t8.personDatenauskunft(alt).vertraege.length], [`Ehemalige Person Nr. ${alt}`, null, 1]);
  gleich('Aktuelle Mieterin lässt sich nicht anonymisieren', /zehn Jahren/.test(fehlerVon(() => t8.personAnonymisieren(p8))), true);
}

// ---------- key figures and risk: early warnings (f33) ----------
{
  const t9 = api(open(':memory:'));
  t9.setzeEinstellungen({ bundesland: 'BE' });
  const ob = t9.neuesObjekt({ bezeichnung: 'Risikohaus', art: 'miete', strasse: 'Risikoweg 1', plz: '10115', ort: 'Berlin', kaufdatum: '2023-01-01', kaufpreis_ct: 40000000 });
  const e1 = t9.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 100 });
  const e2 = t9.save('einheiten', { objekt_id: ob, nr: 2, bezeichnung: 'W2', art: 'Wohnung', wohnflaeche: 50 });
  const p1 = t9.save('personen', { anrede: 'Frau', vorname: 'R', nachname: 'Eins' });
  const p2 = t9.save('personen', { anrede: 'Herr', vorname: 'R', nachname: 'Zwei' });
  const v1 = t9.save('mietverhaeltnisse', { einheit_id: e1, person_id: p1, beginn: '2023-01-01', kaltmiete_ct: 100000 });
  const v2 = t9.save('mietverhaeltnisse', { einheit_id: e2, person_id: p2, beginn: '2023-01-01', ende: '2025-12-31', kaltmiete_ct: 50000 });
  t9.sollstellung(ob, '2025-12', '2026-11');
  const bank9 = t9.konten(ob).find((k) => k.klasse === 'geld').id;
  const k1 = t9.kontoVon('miete', v1).id, k2 = t9.kontoVon('miete', v2).id;
  // Eleven rents paid, November 2026 is overdue; W2 paid December and is empty since 1 January.
  for (let m = 0; m < 11; m++) {
    const monat = new Date(Date.UTC(2025, 11 + m, 3)).toISOString().slice(0, 10);
    t9.buchen({ objekt_id: ob, datum: monat, text: 'Miete', art: 'bank', positionen: [{ soll_id: bank9, haben_id: k1, betrag_ct: 100000 }] });
  }
  t9.buchen({ objekt_id: ob, datum: '2025-12-03', text: 'Miete', art: 'bank', positionen: [{ soll_id: bank9, haben_id: k2, betrag_ct: 50000 }] });
  // 200,000 € at 3 % + 2 % repayment: 833.33 € a month; fixed interest ends in seven months.
  const d9 = t9.darlehenSpeichern({ objekt_id: ob, bank: 'Risikobank', betrag_ct: 20000000, auszahlung: '2023-01-15', zinssatz: 3, tilgung_satz: 2, erste_rate: '2023-02-28', zinsbindung_bis: '2027-06-30' });
  const f = t9.fruehwarnung({}, '2026-11-27');
  const p = (art) => f.punkte.find((x) => x.art === art);
  // 11,500 € received, no costs, 12 × 833.33 € debt service → 1.15: below the 1.2 banks expect.
  gleich('DSCR = Überschuss / Kapitaldienst, gelb unter 1,2', [Math.round(p('dscr').wert * 100) / 100, p('dscr').ampel], [1.15, 'gelb']);
  const tp = t9.tilgungsplan(d9);
  gleich('Zinsbindung: Mehrkosten 2 Pkt. auf die Restschuld', [p('zinsbindung').ampel, p('zinsbindung').mehrkosten_ct], ['gelb', Math.round(tp.rest_zinsbindung_ct * 0.02)]);
  gleich('Rückstandsquote über 3 % ist rot', [p('rueckstand').ampel, Math.round(p('rueckstand').wert * 1000)], ['rot', Math.round(100000 / 1250000 * 1000)]);
  gleich('Leerstand über 6 Monate ist rot', [p('leerstand').titel, p('leerstand').ampel], ['Leerstand W2', 'rot']);
  gleich('Instandhaltung unter Richtwert', p('instandhaltung').ampel, 'gelb');
  gleich('Liquiditätsreserve wird bewertet', typeof p('liquiditaet').wert, 'number');
  // Stress: + 2 points on today's balance, the dearest unit (W1, 1,000 €) empty three months.
  const rest = tp.zeilen.filter((z) => z.monat <= '2026-10').at(-1).rest_ct; // the November rate falls due on the 28th
  gleich('Stresstest: Mehrzins und Mietausfall', [f.stresstest.zins_mehr_ct, f.stresstest.ausfall_ct, f.stresstest.einheit], [Math.round(rest * 0.02), 300000, 'W1']);
  const f2 = t9.fruehwarnung({ zins_pp: 4, leer_monate: 6 }, '2026-11-27');
  gleich('Eigene Stresswerte', [f2.stresstest.zins_mehr_ct, f2.stresstest.ausfall_ct], [Math.round(rest * 0.04), 600000]);
  gleich('Frühwarnung im Cockpit (rot zuerst)', t9.cockpitKennzahlen('miete', '2026-11-27').fruehwarnung.punkte[0].ampel, 'rot');
  // Loans: first instalment in the future → nothing repaid yet; an instalment below the interest is flagged.
  t9.darlehenSpeichern({ objekt_id: ob, bank: 'Zukunft', betrag_ct: 10000000, auszahlung: '2099-01-01', zinssatz: 3, tilgung_satz: 2, erste_rate: '2099-01-31' });
  t9.darlehenSpeichern({ objekt_id: ob, bank: 'Zuwenig', betrag_ct: 10000000, auszahlung: '2024-01-01', zinssatz: 6, rate_ct: 40000, erste_rate: '2024-01-31' });
  const liste = Object.fromEntries(t9.darlehenListe(ob).map((d) => [d.bank, d]));
  gleich('Erste Rate in der Zukunft: Restschuld = Betrag', liste.Zukunft.rest_plan_ct, 10000000);
  gleich('Rate unter dem Zins wird gemeldet', [!!liste.Zuwenig.warnung, liste.Risikobank.warnung], [true, null]);
}

// ---------- professional workflows: dunning list, bank ampel, trial run, invoice duplicates (p01–p09) ----------
{
  const r10 = open(':memory:');
  const t10 = api(r10);
  t10.setzeEinstellungen({ bundesland: 'BE' });
  const ob = t10.neuesObjekt({ bezeichnung: 'Ablaufhaus', art: 'miete', strasse: 'Ablaufweg 1', plz: '10115', ort: 'Berlin' });
  const einheit = (nr) => t10.save('einheiten', { objekt_id: ob, nr, bezeichnung: `W${nr}`, art: 'Wohnung', wohnflaeche: 50 });
  const mieter = (name, iban) => t10.save('personen', { anrede: 'Frau', vorname: 'A', nachname: name, iban });
  const vA = t10.save('mietverhaeltnisse', { einheit_id: einheit(1), person_id: mieter('Anwalt', 'DE02120300000000202051'), beginn: '2026-01-01', kaltmiete_ct: 50000 });
  const vB = t10.save('mietverhaeltnisse', { einheit_id: einheit(2), person_id: mieter('Bitte', 'DE02100100100006820101'), beginn: '2026-01-01', kaltmiete_ct: 60000 });
  t10.sollstellung(ob, '2026-09', '2026-11');
  const kA = t10.kontoVon('miete', vA), kB = t10.kontoVon('miete', vB);
  const gruppe = (k) => t10.offenePosten(ob, '2026-11-27', 'miete').find((r) => r.konto.id === k.id)?.vorrat.gruppe;
  gleich('Arbeitsvorrat: Rückstand ohne Mahnung = jetzt mahnen', gruppe(kA), 'mahnen');
  t10.mahnStatusSetzen(kA.id, { status: 'anwalt', notiz: 'Kanzlei X' });
  t10.mahnStatusSetzen(kB.id, { status: 'zahlungsziel', bis: '2026-12-15' });
  gleich('Beim Anwalt / Zahlungsziel verschoben', [gruppe(kA), gruppe(kB)], ['anwalt', 'zahlungsziel']);
  gleich('Zurückstellen ohne Datum geht nicht', /Datum/.test(fehlerVon(() => t10.mahnStatusSetzen(kB.id, { status: 'zurueckgestellt' }))), true);
  gleich('Nach dem Zahlungsziel wieder mahnen', t10.offenePosten(ob, '2026-12-20', 'miete').find((r) => r.konto.id === kB.id).vorrat.gruppe, 'mahnen');
  t10.mahnStatusSetzen(kA.id, {});
  t10.mahnen({ konto_id: kA.id, stufe: 0, frist: '2026-12-05', datum: '2026-11-25', offen_ct: 150000 });
  gleich('Frist der letzten Mahnung läuft', gruppe(kA), 'frist');

  // Bank: IBAN and amount fit = green; name only = yellow; nothing = red; the same reference again = already booked.
  const vs = t10.bankVorschlaege(ob, [
    { ref: 'x:1', datum: '2026-11-03', betrag_ct: 50000, name: 'A Anwalt', iban: 'DE02120300000000202051', zweck: 'Miete' },
    { ref: 'x:2', datum: '2026-11-03', betrag_ct: 45000, name: 'A Anwalt', iban: 'DE02120300000000202051', zweck: 'Miete' },
    { ref: 'x:3', datum: '2026-11-04', betrag_ct: 60000, name: 'Bitte', iban: '', zweck: 'Miete November' },
    { ref: 'x:4', datum: '2026-11-05', betrag_ct: -9900, name: 'Unbekannt GmbH', iban: '', zweck: 'Rechnung 77' },
  ]);
  gleich('Bank-Ampel: grün, gelb (Betrag), gelb (Name), rot', vs.map((v) => v.ampel), ['gruen', 'gelb', 'gelb', 'rot']);
  const bank10 = t10.konten(ob).find((k) => k.klasse === 'geld').id;
  t10.bankBuchen(ob, bank10, vs.filter((v) => v.ampel === 'gruen'), false);
  gleich('Schon gebucht wird grau', t10.bankVorschlaege(ob, [vs[0]])[0].ampel, 'grau');

  // Trial run: what would be booked, the month before, and what looks odd (a raise, a contract without amounts).
  t10.sollstellung(ob, '2026-12', '2026-12');
  t10.save('anpassungen', { vertrag_typ: 'miete', vertrag_id: vB, gueltig_ab: '2027-01-01', grund: 'manuell', kaltmiete_ct: 65000 });
  const vC = t10.save('mietverhaeltnisse', { einheit_id: einheit(3), person_id: mieter('Leer'), beginn: '2026-10-01' });
  const pr = t10.sollProbelauf(ob, '2027-01', '2027-01', ['miete']);
  gleich('Probelauf: zwei Forderungen, nichts gebucht', [pr.anzahl, pr.summe_ct, t10.sollstellung(ob, '2027-01', '2027-01', true, ['miete']).filter((z) => !z.vorhanden).length], [2, 115000, 2]);
  gleich('Probelauf: Erhöhung gelb, Vertrag ohne Beträge rot', [pr.auffaellig.some((a) => a.stufe === 'gelb' && a.vertrag_id === vB), pr.auffaellig.some((a) => a.stufe === 'rot' && a.vertrag_id === vC)], [true, true]);

  // Invoice duplicates: same sender and amount within a week, no invoice number → asks before booking.
  const kosten = t10.konten(ob).find((k) => k.kategorie === 'instandhaltung').id;
  const re = (datum, nr) => t10.save('dokumente', { objekt_id: ob, titel: 'Klempner', typ: 'Rechnung', datum, betrag_ct: 23800, absender: 'Klempner Kurz', rechnungsnr: nr, status: 'eingang', datei: `k${datum}.pdf`, name: 'k.pdf' });
  const d1 = re('2026-11-10', null), d2 = re('2026-11-13', null), d3 = re('2026-11-14', 'R-2');
  t10.belegBuchen(d1, { kosten_konto_id: kosten, geld_konto_id: bank10, vorsteuer: false });
  kontextSetzen(r10, { rueckfrage: '1' });
  gleich('Vermutlich doppelte Rechnung fragt nach', /Vermutlich doppelt/.test(fehlerVon(() => t10.belegBuchen(d2, { kosten_konto_id: kosten, geld_konto_id: bank10, vorsteuer: false }))), true);
  kontextSetzen(r10, { rueckfrage: '0' });
  gleich('In der Rechnungsliste markiert', !!t10.rechnungen({ objekt_id: ob }).find((r) => r.id === d2).aehnlich_wie, true);
  t10.save('dokumente', { id: d1, rechnungsnr: 'R-1' });
  // R-2 still resembles d2 (no number), but not R-1: two different numbers are two invoices.
  // Damage case (f26): seven steps with hints, the hints become the descriptions of the sub-cases.
  const sch = t10.ablaeufe().find((a) => a.art === 'schaden');
  gleich('Schadensfall: sieben Schritte, Abschlag nach 30 Tagen', [sch.schritte.length, sch.schritte.find((x) => /Abschlag/.test(x.titel)).tage, sch.schritte.every((x) => x.hinweis)], [7, 30, true]);
  const fall = t10.ablaufStarten(sch.id, { objekt_id: ob, stichtag: '2026-11-27' });
  gleich('Schritt trägt den Hinweis (§ 82 VVG)', /§ 82 VVG/.test(r10.prepare('SELECT beschreibung FROM vorgaenge WHERE eltern_id = ? ORDER BY id LIMIT 1').get(fall).beschreibung), true);
  gleich('Andere Rechnungsnummer = keine Dublette', [t10.rechnungen({ objekt_id: ob }).find((r) => r.id === d3).aehnlich_wie, t10.dokumentAehnlich(d3)], [d2, null]);
}

// ---------- 0.32: purpose of payments, default interest, receipt numbers, recurring expenses, splits, history, own fields ----------
{
  const r11 = open(':memory:');
  const t11 = api(r11);
  t11.setzeEinstellungen({ bundesland: 'BE' });
  const ob = t11.neuesObjekt({ bezeichnung: 'Praxishaus', art: 'miete', strasse: 'Praxisweg 1', plz: '10115', ort: 'Berlin' });
  const e1 = t11.save('einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 60 });
  const e2 = t11.save('einheiten', { objekt_id: ob, nr: 2, bezeichnung: 'Garage', art: 'Garage', wohnflaeche: 0 });
  const p1 = t11.save('personen', { anrede: 'Frau', vorname: 'Z', nachname: 'Zweck', iban: 'DE02120300000000202051' });
  const v1 = t11.save('mietverhaeltnisse', { einheit_id: e1, person_id: p1, beginn: '2026-01-01', kaltmiete_ct: 80000 });
  const v2 = t11.save('mietverhaeltnisse', { einheit_id: e2, person_id: p1, beginn: '2026-01-01', kaltmiete_ct: 6000 });
  t11.sollstellung(ob, '2026-08', '2026-10');
  const k1 = t11.kontoVon('miete', v1).id, k2 = t11.kontoVon('miete', v2).id;
  const bank = t11.konten(ob).find((k) => k.klasse === 'geld').id;
  const nk = t11.konten(ob).find((k) => k.klasse === 'einnahme' && k.kategorie === 'nk_ergebnis');
  // A back payment of the 2025 statement is charged, then the tenant pays 300 € „Nachzahlung NK 2025“ while August rent is open.
  t11.buchen({ objekt_id: ob, datum: '2026-08-10', text: 'BK-Abrechnung 2025 Nachzahlung', positionen: [{ soll_id: k1, haben_id: nk.id, betrag_ct: 30000 }] });
  const vs = t11.bankVorschlaege(ob, [{ ref: 'z:1', datum: '2026-09-01', betrag_ct: 30000, name: 'Z Zweck', iban: 'DE02120300000000202051', zweck: 'Nachzahlung NK 2025' }]);
  gleich('§ 366: Zweck aus dem Verwendungszweck erkannt', [vs[0].zuordnung?.length, vs[0].ampel], [1, 'gruen']);
  t11.bankBuchen(ob, bank, vs, false);
  const offen = (d) => t11.offenePostenKonto(k1, d).offen.map((o) => [o.monat ?? 'NK', o.offen_ct]);
  // Without the purpose the 300 € would go to August's rent (statutory order); with it the back payment is settled.
  gleich('§ 366 Abs. 1: Nachzahlung beglichen, Miete August bleibt offen', offen('2026-09-05').filter(([m]) => m === 'NK' || m === '2026-08'), [['2026-08', 80000]]);
  const zahlung = r11.prepare(`SELECT id FROM buchungen WHERE import_ref = 'z:1'`).get().id;
  t11.zahlungZuordnen(zahlung, []);
  gleich('Ohne Bestimmung wieder gesetzliche Reihenfolge (Miete zuerst)', offen('2026-09-05').filter(([m]) => m === 'NK' || m === '2026-08'), [['2026-08', 50000], ['NK', 30000]]);
  gleich('Mehr zuordnen als gezahlt geht nicht', /mehr, als gezahlt/.test(fehlerVon(() => t11.zahlungZuordnen(zahlung, [{ posten_id: r11.prepare(`SELECT id FROM buchungen WHERE text LIKE 'BK-Abrechnung%'`).get().id, betrag_ct: 99999 }]))), true);

  // Default interest: of August's rent (due by the 3rd working day, Wed 5 Aug 2026 – Saturday the 1st does not count)
  // 500 € are still open (the 300 € paid on 1 Sep went to it); rate 1.52 % + 5 = 6.52 %, from 6 Aug to 2 Sep 28 days.
  // Period by period (owner's decision on F-036): 800 € × 6.52 % × 26/365 (6.–31.08.) = 3.716 → 3.72 €, then
  // 500 € × 6.52 % × 2/365 (1.–2.09.) = 0.179 → 0.18 € = 3.90 € (before: 500 € for all 28 days = 2.50 €).
  const zins = t11.verzugszinsen(k1, '2026-09-02');
  const aug = zins.posten.find((p) => p.text.includes('08/2026'));
  gleich('Verzugszinsen: Basiszins + 5 Punkte, tagesgenau, abschnittsweise', [zins.satz, aug.tage, aug.ct, aug.abschnitte.map((x) => [x.von, x.bis, x.basis_ct])],
    [6.52, 28, Math.round(80000 * 0.0652 * 26 / 365) + Math.round(50000 * 0.0652 * 2 / 365), [['2026-08-06', '2026-08-31', 80000], ['2026-09-01', '2026-09-02', 50000]]]);
  // Across the change on 1 July: 1.27 % until 30 June, 1.52 % after.
  const bz = require('../electron/basiszins.cjs');
  gleich('Zins über den Wechsel des Basiszinssatzes', bz.verzugszins(100000, '2026-06-21', '2026-07-10', 5).ct, Math.round(100000 * 0.0627 * 10 / 365 + 100000 * 0.0652 * 10 / 365));
  gleich('Eigener neuer Basiszinssatz zählt', bz.basiszinsAm('2027-02-01', [{ ab: '2027-01-01', satz: 2 }]), 2);

  // Receipt numbers: per house and year, the postings of one booking share theirs.
  const nr = r11.prepare(`SELECT journal_nr FROM buchungen WHERE objekt_id = ? ORDER BY id`).all(ob).map((x) => x.journal_nr);
  gleich('Beleg-Nr. fortlaufend je Jahr', [nr[0], nr.every((x) => /^2026-\d{5}$/.test(x)), new Set(nr).size === nr.length], ['2026-00001', true, true]);
  const g = t11.buchen({ objekt_id: ob, datum: '2027-01-05', text: 'Aufgeteilt', positionen: [{ soll_id: t11.konten(ob).find((k) => k.kategorie === 'instandhaltung').id, haben_id: bank, betrag_ct: 100 }, { soll_id: t11.konten(ob).find((k) => k.kategorie === 'bk08').id, haben_id: bank, betrag_ct: 200 }] });
  gleich('Neues Jahr beginnt bei 1, Teile einer Buchung teilen die Nummer', r11.prepare('SELECT journal_nr FROM buchungen WHERE id = ? OR gruppe = ?').all(g, g).map((x) => x.journal_nr), ['2027-00001', '2027-00001']);

  // Recurring expense: expected caretaker 250 € on the 15th, matched in the bank; one booked by itself.
  const hm = t11.konten(ob).find((k) => k.kategorie === 'bk10').id;
  const da = t11.save('dauerausgaben', { objekt_id: ob, bezeichnung: 'Hausmeister Huber', kosten_konto_id: hm, betrag_ct: 25000, intervall_monate: 1, naechste: '2026-10-15', aktiv: 1, buchen: 0 });
  const vd = t11.bankVorschlaege(ob, [{ ref: 'd:1', datum: '2026-10-17', betrag_ct: -25000, name: 'Huber Hausmeisterservice', iban: '', zweck: 'Oktober' }]);
  gleich('Wiederkehrende Ausgabe im Kontoauszug erkannt', [vd[0].konto_id, vd[0].dauerausgabe_id, vd[0].ampel], [hm, da, 'gruen']);
  t11.bankBuchen(ob, bank, vd, false);
  gleich('Danach rückt der Termin weiter', t11.get('dauerausgaben', da).naechste, '2026-11-15');
  const db31 = t11.save('dauerausgaben', { objekt_id: ob, bezeichnung: 'Wartung', kosten_konto_id: hm, betrag_ct: 1000, intervall_monate: 1, naechste: '2026-01-31', aktiv: 1, buchen: 1 });
  t11.dauerausgabenBuchen('2026-03-31');
  gleich('Selbst buchen: jeder Termin, der 31. bleibt Monatsende', [r11.prepare('SELECT datum FROM buchungen WHERE dauerausgabe_id = ? ORDER BY datum').all(db31).map((x) => x.datum), t11.get('dauerausgaben', db31).naechste],
    [['2026-01-31', '2026-02-28', '2026-03-31'], '2026-04-30']);

  // Split: one transfer for flat and garage (800 + 60 €) is split automatically; a manual split books two postings.
  const vsp = t11.bankVorschlaege(ob, [{ ref: 's:1', datum: '2026-10-02', betrag_ct: 86000, name: 'Z Zweck', iban: 'DE02120300000000202051', zweck: 'Miete Oktober' }]);
  gleich('Zahlung für zwei Verträge aufgeteilt', [vsp[0].teile?.map((x) => x.konto_id).sort(), vsp[0].ampel], [[k1, k2].sort(), 'gruen']);
  t11.bankBuchen(ob, bank, vsp, false);
  const sp = r11.prepare(`SELECT haben_id, betrag_ct, journal_nr FROM buchungen WHERE id = (SELECT id FROM buchungen WHERE import_ref = 's:1') OR gruppe = (SELECT id FROM buchungen WHERE import_ref = 's:1') ORDER BY betrag_ct`).all();
  gleich('Aufteilung gebucht: zwei Teile, eine Beleg-Nr.', [sp.map((x) => [x.haben_id, x.betrag_ct]), new Set(sp.map((x) => x.journal_nr)).size], [[[k2, 6000], [k1, 80000]], 1]);
  gleich('Falsche Aufteilung wird abgelehnt', /ergibt nicht den Betrag/.test(fehlerVon(() => t11.bankBuchen(ob, bank, [{ ref: 's:2', datum: '2026-10-03', betrag_ct: 10000, konto_id: k1, teile: [{ konto_id: k1, betrag_ct: 5000 }, { konto_id: k2, betrag_ct: 1000 }] }], false))), true);

  // History: a note and a change of the contract appear in the contract's history.
  t11.notizSpeichern('miete', v1, 'Mieterin ruft wegen Heizung an');
  t11.save('mietverhaeltnisse', { id: v1, notiz: 'Heizung prüfen' });
  const zl = t11.vertragAkte('miete', v1).zeitleiste;
  gleich('Verlauf: Notiz und Änderung des Vertrags', [zl.some((z) => z.art === 'notiz' && /Heizung/.test(z.text)), zl.some((z) => z.art === 'aenderung' && /Notiz/.test(z.text))], [true, true]);

  // Own fields: stored as JSON, removed with the anonymisation of a person.
  t11.save('zusatzfelder', { tabelle: 'personen', schluessel: 'parkplatz', bezeichnung: 'Parkplatz', typ: 'text' });
  t11.save('personen', { id: p1, zusatz: JSON.stringify({ parkplatz: 'P7' }) });
  gleich('Zusatzfeld gespeichert', JSON.parse(t11.get('personen', p1).zusatz).parkplatz, 'P7');
}

console.log(`\nRechentest: ${ok} Prüfungen richtig, ${falsch} falsch.`);
if (falsch) process.exitCode = 1;
// The click test reuses the sample data.
module.exports = { db, raw, o, w, V, E, P, falsch };
