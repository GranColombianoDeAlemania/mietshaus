// Bookkeeping: chart of accounts, postings, charges (Sollstellung), open items, dunning, meters and bank import.
const kalender = require('./kalender.cjs');
const { betragPruefen, tagPruefen } = require('./eingaben.cjs');
const { regelmaessig } = require('./verjaehrung.cjs');
const ortszeit = require('./zeit.cjs');
const welt = require('./welt.cjs');
const bz = require('./basiszins.cjs');
const { weiter: dauerWeiter } = require('./dauerausgaben.cjs');
const zahlerModul = require('./zahler.cjs');
const { ZAHLWEG, AUSZUG_AM, GILT } = require('./zahlweg.cjs');
// Double entry: every posting moves betrag_ct from the credit account (haben) to the debit account (soll).
// Balance of an account = sum of debits − sum of credits.

// Standard accounts created per object. side: which management type needs them.
// Kosten categories follow § 2 BetrKV so service-charge statements can group them.
// A bank's charge for a returned debit is at most this much (cents); more is not taken for one.
const RUECKGEBUEHR_MAX = 1500;
const MAHNSTUFEN = ['Zahlungserinnerung', '1. Mahnung', '2. Mahnung', 'Letzte Mahnung'];
const STANDARDKONTEN = [
  // [nr, bezeichnung, klasse, kategorie, side, extra]
  [1200, 'Bankkonto (Objektkonto)', 'geld', 'giro', 'beide'],
  [1210, 'Rücklagenkonto', 'geld', 'ruecklage', 'weg'],
  [1300, 'Kasse', 'geld', 'kasse', 'beide'],
  [30000, 'Erhaltungsrücklage', 'ruecklage', 'ruecklage', 'weg'],
  [60000, 'Miete (kalt)', 'einnahme', 'miete', 'miete'],
  [60010, 'Sonstige Mieteinnahmen (Garage, Stellplatz)', 'einnahme', 'sonst', 'miete'],
  [60020, 'Betriebskosten-Vorauszahlungen', 'einnahme', 'bk', 'miete'],
  [60025, 'Betriebskostenpauschalen', 'einnahme', 'bk_pauschale', 'miete', { seit: 3 }],
  [60030, 'Heizkosten-Vorauszahlungen', 'einnahme', 'hk', 'miete'],
  [60080, 'Kautionen', 'einnahme', 'kaution', 'miete'],
  [60090, 'Nebenkostenabrechnung Mieter', 'einnahme', 'nk_ergebnis', 'miete'],
  [60100, 'Hausgeld', 'einnahme', 'hausgeld', 'weg'],
  [60110, 'Zuführung Erhaltungsrücklage', 'einnahme', 'ruecklage', 'weg'],
  [60180, 'Sonderumlagen', 'einnahme', 'sonderumlage', 'weg'],
  [60190, 'Hausgeldabrechnung Eigentümer', 'einnahme', 'weg_ergebnis', 'weg'],
  [60200, 'Mahngebühren', 'einnahme', 'mahngebuehr', 'beide'],
  [68900, 'Zinserträge', 'einnahme', 'zins', 'beide'],
  [40100, 'Grundsteuer', 'kosten', 'bk01', 'beide', { umlagefaehig: 1 }],
  [40200, 'Wasserversorgung', 'kosten', 'bk02', 'beide', { umlagefaehig: 1, schluessel: 'personen' }],
  [40300, 'Entwässerung', 'kosten', 'bk03', 'beide', { umlagefaehig: 1, schluessel: 'personen' }],
  [41000, 'Heizkosten (Brennstoff, Wartung)', 'kosten', 'bk04', 'beide', { umlagefaehig: 1, heizkosten: 1 }],
  [41100, 'Warmwasserkosten', 'kosten', 'bk05', 'beide', { umlagefaehig: 1, heizkosten: 1 }],
  [40400, 'Aufzug', 'kosten', 'bk07', 'beide', { umlagefaehig: 1, p35a: 'handwerker' }],
  [40500, 'Straßenreinigung', 'kosten', 'bk08', 'beide', { umlagefaehig: 1, p35a: 'dienstleistung' }],
  [40600, 'Müllbeseitigung', 'kosten', 'bk08', 'beide', { umlagefaehig: 1, schluessel: 'personen' }],
  [40700, 'Gebäudereinigung', 'kosten', 'bk09', 'beide', { umlagefaehig: 1, p35a: 'dienstleistung' }],
  [40800, 'Gartenpflege', 'kosten', 'bk10', 'beide', { umlagefaehig: 1, p35a: 'dienstleistung' }],
  [40900, 'Allgemeinstrom / Beleuchtung', 'kosten', 'bk11', 'beide', { umlagefaehig: 1 }],
  [41200, 'Schornsteinreinigung', 'kosten', 'bk12', 'beide', { umlagefaehig: 1, p35a: 'handwerker' }],
  [41300, 'Sach- und Haftpflichtversicherung', 'kosten', 'bk13', 'beide', { umlagefaehig: 1 }],
  [41400, 'Hauswart', 'kosten', 'bk14', 'beide', { umlagefaehig: 1, p35a: 'dienstleistung' }],
  // § 2 Nr. 15 BetrKV since 1 July 2024: only power and maintenance of the aerial / distribution system remain chargeable;
  // cable TV fees are not. A fibre provision fee (§ 72 TKG) is chargeable within its limits.
  [41500, 'Antenne/Breitband: Betriebsstrom & Wartung', 'kosten', 'bk15', 'beide', { umlagefaehig: 1, schluessel: 'einheiten' }],
  [41510, 'Kabel-TV-Gebühren (seit 1.7.2024 nicht umlagefähig)', 'kosten', 'kabel_tv', 'beide', { seit: 2 }],
  [41520, 'Glasfaser-Bereitstellungsentgelt (§ 72 TKG)', 'kosten', 'bk15c', 'beide', { umlagefaehig: 1, schluessel: 'einheiten', seit: 2 }],
  [41600, 'Sonstige Betriebskosten', 'kosten', 'bk17', 'beide', { umlagefaehig: 1 }],
  [45000, 'Verwaltervergütung', 'kosten', 'verwaltung', 'beide', { schluessel: 'einheiten' }],
  [45100, 'Instandhaltung / Reparaturen', 'kosten', 'instandhaltung', 'beide', { p35a: 'handwerker' }],
  [45200, 'Bankgebühren', 'kosten', 'bank', 'beide'],
  [45300, 'Sonstige nicht umlagefähige Kosten', 'kosten', 'sonstige', 'beide'],
  [45400, 'Instandhaltung aus Rücklage', 'kosten', 'instandhaltung', 'weg', { aus_ruecklage: 1, p35a: 'handwerker' }],
  // Kitchens and appliances for a unit: not deducted at once but written off via the inventory (Anlage V).
  [45500, 'Anschaffungen (Einbauküche, Geräte) – Abschreibung über das Inventar', 'kosten', 'anschaffung', 'miete', { seit: 4 }],
];

// VAT accounts, created once an object has a commercial letting with VAT.
const USTKONTEN = [
  [1576, 'Vorsteuer 19 %', 'steuer', 'vorsteuer19'],
  [1571, 'Vorsteuer 7 %', 'steuer', 'vorsteuer7'],
  [1776, 'Umsatzsteuer 19 %', 'steuer', 'ust19'],
  [1771, 'Umsatzsteuer 7 %', 'steuer', 'ust7'],
  [1780, 'Umsatzsteuer: Zahlungen an / Erstattungen vom Finanzamt', 'steuer', 'ust_fa'],
];
// Version of the standard chart; objects created earlier get the accounts added later (marker 'k3' in kontenplan).
const KONTENPLAN_VERSION = 4;

// Contract amounts and the income account category each one is charged to.
const POSTEN = {
  miete: [['kaltmiete_ct', 'miete', 'Miete'], ['sonstiges_ct', 'sonst', 'Sonstiges'],
    ['bk_vz_ct', 'bk', 'BK-Vorauszahlung'], ['hk_vz_ct', 'hk', 'HK-Vorauszahlung']],
  weg: [['hausgeld_netto_ct', 'hausgeld', 'Hausgeld'], ['ruecklage_ct', 'ruecklage', 'Rücklage']],
};

const pad = (n) => String(n).padStart(2, '0');
const tageImMonat = (monat) => {
  const [y, m] = monat.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};
const monatsliste = (von, bis) => {
  const out = [];
  let [y, m] = von.split('-').map(Number);
  const [by, bm] = bis.split('-').map(Number);
  while (y < by || (y === by && m <= bm)) {
    out.push(`${y}-${pad(m)}`);
    if (++m > 12) { m = 1; y++; }
  }
  return out;
};
const tageZwischen = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const vorTag = (iso) => new Date(Date.parse(iso) - 864e5).toISOString().slice(0, 10);
const nachTag = (iso) => new Date(Date.parse(iso) + 864e5).toISOString().slice(0, 10);
const monatPlus = (monat, n) => new Date(Date.UTC(Number(monat.slice(0, 4)), Number(monat.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 7);
// Day of the month a contract's rent month starts on: 1, or the day of moving in for tenancies that run from it.
const ankertag = (v) => (v?.mietmonat_ab === 'einzug' && v.beginn && Number(v.beginn.slice(8, 10)) > 1 ? Number(v.beginn.slice(8, 10)) : 1);
// Start of the rent month in calendar month `monat` (the last day of a shorter month for days 29 to 31).
const periodeBeginn = (monat, anker) => `${monat}-${pad(Math.min(anker, tageImMonat(monat)))}`;

// SQL condition: the unit `e` is used by the landlord himself on date `d` (a column, parameter or literal).
const selbstSql = (e, d) => `EXISTS (SELECT 1 FROM selbstnutzung sn WHERE sn.einheit_id = ${e}.id AND sn.beginn <= ${d}
  AND (sn.ende IS NULL OR sn.ende = '' OR sn.ende >= ${d}))`;
// SQL expression: the unit a posting `b` concerns – set on the posting, or taken from its receipt or its project.
const einheitVonSql = (b) => `coalesce(${b}.einheit_id,
  (SELECT d.einheit_id FROM dokumente d WHERE d.buchung_id IN (${b}.id, coalesce(${b}.gruppe, -1)) AND d.einheit_id IS NOT NULL AND d.status <> 'papierkorb' ORDER BY d.id LIMIT 1),
  (SELECT pj.einheit_id FROM projektposten pp JOIN projekte pj ON pj.id = pp.projekt_id WHERE pp.buchung_id IN (${b}.id, coalesce(${b}.gruppe, -1))
    AND pj.einheit_id IS NOT NULL LIMIT 1))`;

// The next service-charge statement an object owes (§ 556 Abs. 3 BGB): the period after the last saved statement
// (any period, e.g. 01.07.–30.06.), or last calendar year if there is none; due at the end of the twelfth month after
// the period. null if the period has not ended yet or had no tenancy.
// Deadline of a service-charge statement (§ 556 Abs. 3 S. 2 BGB): the end of the twelfth month after the period –
// for a period ending on a month's last day the last day of that month a year later, otherwise the same day a year later.
function nkFrist(bis) {
  const [y, m, d] = bis.split('-').map(Number);
  const monatsEnde = d === new Date(Date.UTC(y, m, 0)).getUTCDate();
  return monatsEnde ? new Date(Date.UTC(y + 1, m, 0)).toISOString().slice(0, 10) : `${y + 1}-${String(m).padStart(2, '0')}-${String(Math.min(d, new Date(Date.UTC(y + 1, m, 0)).getUTCDate())).padStart(2, '0')}`;
}

// Objections against a statement: until the end of the twelfth month after it arrived (§ 556 Abs. 3 S. 5 BGB). Whether that
// is the end of the calendar month or the same day a year on is disputed; the later one, so none is called late too early.
const nkEinwandBis = (zugang) => new Date(Date.UTC(Number(zugang.slice(0, 4)) + 1, Number(zugang.slice(5, 7)), 0)).toISOString().slice(0, 10);

// Statements that have not reached every tenant yet (E-29): not replaced by a released correction; of several drafts only
// the newest, and none once the period is released.
function nkOhneZugang(all, objektId) {
  return all(`SELECT a.id, a.von, a.bis, a.gebucht, a.ersetzt_id FROM abrechnungen a WHERE a.objekt_id = ? AND a.typ = 'nk'
      AND NOT EXISTS (SELECT 1 FROM abrechnungen n WHERE n.ersetzt_id = a.id AND n.gebucht = 1)
      AND (a.gebucht = 1 OR NOT EXISTS (SELECT 1 FROM abrechnungen n WHERE n.objekt_id = a.objekt_id AND n.typ = 'nk' AND n.von = a.von AND n.bis = a.bis AND n.id <> a.id AND (n.gebucht = 1 OR n.id > a.id)))
      AND EXISTS (SELECT 1 FROM abrechnungsbriefe b WHERE b.abrechnung_id = a.id AND b.zugang_am IS NULL) ORDER BY a.bis, a.id`, objektId)
    .map((a) => ({ ...a, frist: nkFrist(a.bis), name: a.von.slice(5) === '01-01' && a.bis.slice(5) === '12-31' ? a.von.slice(0, 4) : `${a.von.slice(0, 4)}/${a.bis.slice(2, 4)}`,
      vertraege: all('SELECT vertrag_id FROM abrechnungsbriefe WHERE abrechnung_id = ? AND zugang_am IS NULL ORDER BY id', a.id).map((b) => b.vertrag_id) }));
}

function nkFaellig(get, objektId, t) {
  const tag = (iso, monate, tage = 0) => {
    const d = new Date(iso + 'T00:00:00Z');
    const z = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + monate, 1));
    z.setUTCDate(Math.min(d.getUTCDate(), new Date(Date.UTC(z.getUTCFullYear(), z.getUTCMonth() + 1, 0)).getUTCDate()) + tage);
    return z.toISOString().slice(0, 10);
  };
  // Settled before Mietshaus counts like a statement of its own (E-38).
  const letzte = [get(`SELECT max(bis) AS bis FROM abrechnungen WHERE objekt_id = ? AND typ = 'nk'`, objektId).bis,
    get('SELECT nk_abgerechnet_bis AS bis FROM objekte WHERE id = ?', objektId)?.bis].filter(Boolean).sort().at(-1);
  const jahr = Number(t.slice(0, 4));
  const von = letzte ? tag(letzte, 0, 1) : `${jahr - 1}-01-01`;
  const bis = letzte ? tag(von, 12, -1) : `${jahr - 1}-12-31`;
  if (bis >= t) return null;
  if (!get(`SELECT 1 FROM mietverhaeltnisse m JOIN einheiten e ON e.id = m.einheit_id WHERE e.objekt_id = ? AND m.beginn <= ?
      AND (m.ende IS NULL OR m.ende = '' OR m.ende >= ?)`, objektId, bis, von)) return null;
  const frist = nkFrist(bis);
  const name = von.slice(5) === '01-01' && bis.slice(5) === '12-31' ? von.slice(0, 4) : `${von.slice(0, 4)}/${bis.slice(2, 4)}`;
  return { von, bis, frist, name, nach_zwei_monaten: tag(bis, 2), drei_monate_vorher: tag(frist, -3) };
}

module.exports = function buchhaltung({ db, all, get, tx, save, aktuell, PERSON_NAME }) {
  // A bank line is booked already under its reference – CAMT lines known only by their end-to-end id were imported
  // without the direction suffix before (":C"/":D").
  const schonGebucht = (ref) => !!get('SELECT 1 FROM buchungen WHERE import_ref = ?', ref) ||
    (/^camt:.+:[CD]$/.test(ref ?? '') && !!get('SELECT 1 FROM buchungen WHERE import_ref = ?', ref.slice(0, -2))) ||
    // … or it only confirmed a booking made by hand (while that booking counts).
    !!get(`SELECT 1 FROM bankbelege WHERE ref = ? AND ${GILT('buchung_id')}`, ref);
  // An invoice booked at one place is booked at the other too: the document and the project item of the same amount (F-114).
  function rechnungGebucht(buchungId, datum, { dokument_id = null, projektposten_id = null }) {
    const dok = dokument_id ?? (projektposten_id ? get('SELECT dokument_id FROM projektposten WHERE id = ?', projektposten_id)?.dokument_id : null) ?? null;
    if (dok) db.prepare(`UPDATE dokumente SET buchung_id = ?1 WHERE id = ?2 AND (buchung_id IS NULL OR NOT ${GILT('buchung_id')})
      AND (?3 IS NOT NULL OR betrag_ct = (SELECT betrag_ct FROM projektposten WHERE id = ?4))`).run(buchungId, dok, dokument_id, projektposten_id);
    db.prepare(`UPDATE projektposten SET buchung_id = ?1, status = 'bezahlt', bezahlt_am = coalesce(bezahlt_am, ?2)
      WHERE id = ?3 OR (?4 IS NOT NULL AND dokument_id = ?4 AND art = 'rechnung' AND status <> 'bezahlt' AND buchung_id IS NULL
        AND betrag_ct = (SELECT betrag_ct FROM dokumente WHERE id = ?4))`).run(buchungId, datum, projektposten_id, dok);
  }
  const vertragTabelle = (typ) => (typ === 'weg' ? 'eigentum' : 'mietverhaeltnisse');
  // State for public holidays (affects working-day due dates); empty = nationwide holidays only.
  const land = () => get(`SELECT wert FROM einstellungen WHERE schluessel = 'bundesland'`)?.wert || null;

  // Creates missing standard accounts and one account per contract; keeps contract account names current.
  function syncKonten() {
    for (const o of all('SELECT id, art, kontenplan FROM objekte')) {
      const plan = o.kontenplan.split(',').filter(Boolean);
      const seiten = o.art === 'gemischt' ? ['miete', 'weg'] : [o.art];
      const fehlend = seiten.filter((s) => !plan.includes(s));
      // Accounts added to the standard chart later reach objects whose chart is older (only those newer than its version).
      const nachtrag = plan.length > 0 && !plan.includes(`k${KONTENPLAN_VERSION}`);
      const planVersion = Number(plan.find((x) => /^k\d+$/.test(x))?.slice(1) ?? 1);
      if (fehlend.length || nachtrag) {
        const keys = Object.fromEntries(all('SELECT typ, id FROM umlageschluessel WHERE objekt_id = ? ORDER BY id DESC', o.id).map((k) => [k.typ, k.id]));
        const ins = db.prepare(`INSERT OR IGNORE INTO konten (objekt_id, nr, bezeichnung, klasse, kategorie, umlagefaehig,
          heizkosten, schluessel_id, weg_schluessel_id, aus_ruecklage, p35a) VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
        for (const [nr, bez, klasse, kat, side, x = {}] of STANDARDKONTEN) {
          const neuSeite = fehlend.includes(side) || (side === 'beide' && fehlend.length === seiten.length);
          const neuVersion = nachtrag && (x.seit ?? 1) > planVersion && (side === 'beide' || plan.includes(side));
          if (!neuSeite && !neuVersion) continue;
          const sKey = keys[x.schluessel] ?? keys.flaeche ?? null;
          const wKey = (x.schluessel === 'einheiten' ? keys.einheiten : null) ?? keys.mea ?? keys.flaeche ?? null;
          // An account added later takes the next free number if the user already uses its number for something else.
          let n = nr;
          if (neuVersion && !neuSeite) {
            if (get('SELECT 1 FROM konten WHERE objekt_id = ? AND klasse = ? AND kategorie = ?', o.id, klasse, kat)) continue;
            while (get('SELECT 1 FROM konten WHERE objekt_id = ? AND nr = ?', o.id, n)) n++;
          }
          ins.run(o.id, n, bez, klasse, kat, x.umlagefaehig ?? 0, x.heizkosten ?? 0,
            klasse === 'kosten' ? sKey : null, klasse === 'kosten' ? wKey : null, x.aus_ruecklage ?? 0, x.p35a ?? null);
        }
        if (nachtrag) db.prepare(`UPDATE konten SET bezeichnung = 'Antenne/Breitband: Betriebsstrom & Wartung'
          WHERE objekt_id = ? AND nr = 41500 AND bezeichnung = 'Kabel / Antenne'`).run(o.id);
        const neu = [...new Set([...plan.filter((x) => !/^k\d+$/.test(x)), ...fehlend, `k${KONTENPLAN_VERSION}`])].join(',');
        db.prepare('UPDATE objekte SET kontenplan = ? WHERE id = ?').run(neu, o.id);
      }
      // Objects with a VAT-able letting get the VAT accounts.
      if (get(`SELECT 1 FROM mietverhaeltnisse m JOIN einheiten e ON e.id = m.einheit_id WHERE e.objekt_id = ? AND m.ust_satz > 0`, o.id)) ustKontenAnlegen(o.id);
    }

    for (const typ of ['miete', 'weg']) {
      const basis = typ === 'weg' ? 200000 : 100000;
      const vertraege = all(`SELECT v.id, e.objekt_id, e.nr, e.bezeichnung AS einheit, ${PERSON_NAME} AS name
        FROM ${vertragTabelle(typ)} v JOIN einheiten e ON e.id = v.einheit_id JOIN personen p ON p.id = v.person_id`);
      for (const v of vertraege) {
        const bez = `${v.name} – ${v.einheit}`;
        const k = get('SELECT id, objekt_id FROM konten WHERE vertrag_typ = ? AND vertrag_id = ?', typ, v.id);
        if (k) {
          db.prepare('UPDATE konten SET bezeichnung = ? WHERE id = ?').run(bez, k.id);
          continue;
        }
        const max = get('SELECT max(nr) AS m FROM konten WHERE objekt_id = ? AND nr BETWEEN ? AND ?',
          v.objekt_id, basis + v.nr * 100, basis + v.nr * 100 + 99).m;
        const nr = max == null ? basis + v.nr * 100 : max + 1;
        db.prepare(`INSERT INTO konten (objekt_id, nr, bezeichnung, klasse, vertrag_typ, vertrag_id)
          VALUES (?, ?, ?, 'person', ?, ?)`).run(v.objekt_id, nr, bez, typ, v.id);
      }
      // Accounts of deleted contracts disappear unless they still carry postings.
      db.prepare(`DELETE FROM konten WHERE vertrag_typ = ? AND vertrag_id NOT IN (SELECT id FROM ${vertragTabelle(typ)})
        AND NOT EXISTS (SELECT 1 FROM buchungen b WHERE b.soll_id = konten.id OR b.haben_id = konten.id)`).run(typ);
    }
  }

  function ustKontenAnlegen(objektId) {
    const ins = db.prepare(`INSERT OR IGNORE INTO konten (objekt_id, nr, bezeichnung, klasse, kategorie) VALUES (?, ?, ?, ?, ?)`);
    for (const [nr, bez, klasse, kat] of USTKONTEN) {
      if (!get('SELECT 1 FROM konten WHERE objekt_id = ? AND klasse = ? AND kategorie = ?', objektId, klasse, kat)) ins.run(objektId, nr, bez, klasse, kat);
    }
  }

  const kontoVon = (typ, id) => get('SELECT * FROM konten WHERE vertrag_typ = ? AND vertrag_id = ?', typ, id);
  const kontoKat = (objektId, kategorie, klasse = 'einnahme') =>
    get('SELECT * FROM konten WHERE objekt_id = ? AND klasse = ? AND kategorie = ? AND inaktiv = 0 ORDER BY nr LIMIT 1', objektId, klasse, kategorie);

  // Amounts in force on a date: the contract's base amounts overridden by the latest change on or before it.
  function betraege(typ, vertragId, datum) {
    const v = get(`SELECT * FROM ${vertragTabelle(typ)} WHERE id = ?`, vertragId);
    const r = { ...v };
    for (const a of all(`SELECT * FROM anpassungen WHERE vertrag_typ = ? AND vertrag_id = ? AND gueltig_ab <= ?
      ORDER BY gueltig_ab`, typ, vertragId, datum)) {
      for (const k of ['kaltmiete_ct', 'bk_vz_ct', 'hk_vz_ct', 'sonstiges_ct', 'hausgeld_ct', 'ruecklage_ct'])
        if (a[k] != null) r[k] = a[k];
    }
    if (typ === 'weg') r.hausgeld_netto_ct = Math.max(0, (r.hausgeld_ct ?? 0) - (r.ruecklage_ct ?? 0));
    // Operating costs included in the rent: there is no separate amount (later changes cannot add one either).
    if (typ === 'miete' && v?.bk_art === 'inklusiv') r.bk_vz_ct = 0;
    return r;
  }

  function saldo(kontoId, bis = '9999-12-31', von = '0000-01-01') {
    return get(`SELECT
      coalesce((SELECT sum(betrag_ct) FROM buchungen WHERE soll_id = ?1 AND datum BETWEEN ?2 AND ?3), 0) -
      coalesce((SELECT sum(betrag_ct) FROM buchungen WHERE haben_id = ?1 AND datum BETWEEN ?2 AND ?3), 0) AS s`,
    kontoId, von, bis).s;
  }

  // A booking a person made (by hand, from a receipt or a bank line) counts at once and waits for a check (E-22). Changing it
  // later opens the check again; then whoever changed it counts as the one who entered it.
  const kontext = (k) => get('SELECT wert FROM temp.kontext WHERE schluessel = ?', k)?.wert ?? null;
  const pruefungOeffnen = (id) => db.prepare(`INSERT INTO buchung_pruefung (buchung_id, erfasst_von) VALUES (?, ?)
    ON CONFLICT (buchung_id) DO UPDATE SET erfasst_von = excluded.erfasst_von, geprueft_am = NULL, geprueft_von = NULL, selbst = 0`).run(id, kontext('benutzer'));

  // ohneTx: for callers that already run inside a transaction.
  // einheit_id: the unit the costs concern (also per position); p35a_ct: the labour share of a position (§ 35a).
  function buchen({ objekt_id, datum, beleg, text, art = 'manuell', monat = null, import_ref = null, einheit_id = null, positionen }, ohneTx = false) {
    if (!datum) throw new Error('Bitte ein Buchungsdatum angeben.');
    tagPruefen(datum, 'Buchungsdatum');
    for (const p of positionen) betragPruefen(p.betrag_ct);
    const pos = positionen.filter((p) => p.betrag_ct);
    if (!pos.length) throw new Error('Bitte einen Betrag angeben.');
    for (const p of pos) {
      if (!p.soll_id || !p.haben_id) throw new Error('Bitte Soll- und Habenkonto wählen.');
      if (p.soll_id === p.haben_id) throw new Error('Soll- und Habenkonto müssen verschieden sein.');
      // A negative amount is booked the other way round.
      if (p.betrag_ct < 0) [p.soll_id, p.haben_id, p.betrag_ct] = [p.haben_id, p.soll_id, -p.betrag_ct];
    }
    // Every account of a booking is one of this house's – so nothing is booked across houses, nor across the worlds
    // (private and WEG, electron/welt.cjs).
    for (const k of new Set(pos.flatMap((p) => [p.soll_id, p.haben_id])))
      if (Number(get('SELECT objekt_id FROM konten WHERE id = ?', k)?.objekt_id) !== Number(objekt_id)) throw new Error('Ein Konto dieser Buchung gehört nicht zu diesem Haus.');
    return (ohneTx ? (f) => f() : tx)(() => {
      const st = db.prepare(`INSERT INTO buchungen (objekt_id, datum, beleg, text, betrag_ct, soll_id, haben_id, art, monat, gruppe, import_ref, einheit_id, p35a_ct)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
      let gruppe = null;
      const ids = pos.map((p, i) => {
        const id = Number(st.run(objekt_id, datum, beleg || null, p.text || text || null, p.betrag_ct, p.soll_id, p.haben_id,
          art, p.monat ?? monat, gruppe, i === 0 ? import_ref : null, p.einheit_id || einheit_id || null,
          p.p35a_ct != null ? Math.max(0, Math.min(p.betrag_ct, Math.round(p.p35a_ct))) : null).lastInsertRowid);
        if (i === 0 && pos.length > 1) {
          gruppe = id;
          db.prepare('UPDATE buchungen SET gruppe = ? WHERE id = ?').run(id, id);
        }
        return id;
      });
      if (art === 'manuell' || art === 'bank') pruefungOeffnen(ids[0]);
      return ids[0];
    });
  }

  const BUCHUNG_SQL = `SELECT b.*, s.nr AS soll_nr, s.bezeichnung AS soll_bez, h.nr AS haben_nr, h.bezeichnung AS haben_bez,
      s.klasse AS soll_klasse, h.klasse AS haben_klasse, s.vertrag_typ AS soll_vtyp, s.vertrag_id AS soll_vid, h.vertrag_typ AS haben_vtyp, h.vertrag_id AS haben_vid,
      (SELECT d.id FROM dokumente d WHERE d.buchung_id IN (b.id, coalesce(b.gruppe, -1)) AND d.status <> 'papierkorb' ORDER BY d.id LIMIT 1) AS dok_id,
      (SELECT d.datei FROM dokumente d WHERE d.buchung_id IN (b.id, coalesce(b.gruppe, -1)) AND d.status <> 'papierkorb' ORDER BY d.id LIMIT 1) AS dok_datei,
      EXISTS (SELECT 1 FROM buchungen x WHERE x.storno_von = b.id) AS storniert,
      ${einheitVonSql('b')} AS einheit_eff, (SELECT x.bezeichnung FROM einheiten x WHERE x.id = ${einheitVonSql('b')}) AS einheit_bez,
      b.datum <= coalesce((SELECT wert FROM einstellungen WHERE schluessel = 'festgeschrieben_bis'), '0000-00-00') AS festgeschrieben,
      CASE WHEN pr.buchung_id IS NULL THEN NULL WHEN pr.geprueft_am IS NULL THEN 'offen' WHEN pr.selbst THEN 'selbst' ELSE 'geprueft' END AS pruefung,
      pr.geprueft_am, (SELECT name FROM benutzer WHERE id = pr.geprueft_von) AS geprueft_name,
      ${ZAHLWEG('coalesce(b.gruppe, b.id)')} AS zahlweg, ${AUSZUG_AM('coalesce(b.gruppe, b.id)')} AS auszug_am
    FROM buchungen b JOIN konten s ON s.id = b.soll_id JOIN konten h ON h.id = b.haben_id
      LEFT JOIN buchung_pruefung pr ON pr.buchung_id = coalesce(b.gruppe, b.id)`;
  // Bookings waiting for a check: neither cancelled nor a cancellation.
  const UNGEPRUEFT = `buchung_pruefung p JOIN buchungen b ON b.id = p.buchung_id WHERE p.geprueft_am IS NULL
    AND NOT EXISTS (SELECT 1 FROM buchungen x WHERE x.storno_von = b.id)`;

  // Open items of a contract account on a reference date (default: today).
  // Charges are grouped by due date: one monthly charge (rent + advance payments, or house money) is one item.
  // Only charges due on or before the reference date count; a charge not paid on its due date is open in full.
  // Payments settle the oldest due month first. Money paid back to the tenant/owner (e.g. a returned direct
  // debit) reduces the payments, so the affected month becomes open again.
  // Where an account with arrears stands in the dunning work: with the lawyer, set aside or a later payment date
  // (until the day given), on an instalment plan, waiting for the deadline of the last reminder, or due for a reminder.
  // k needs mahn_status, mahn_bis and – for the last two – mahn_frist and ratenplan from the open-items query.
  function mahnVorrat(k, stichtag) {
    if (k.mahn_status === 'anwalt') return { gruppe: 'anwalt', text: 'beim Anwalt' };
    if (k.mahn_status && k.mahn_bis && k.mahn_bis >= stichtag)
      return { gruppe: k.mahn_status, bis: k.mahn_bis, text: `${k.mahn_status === 'zahlungsziel' ? 'Zahlungsziel verschoben' : 'zurückgestellt'} bis ${k.mahn_bis.split('-').reverse().join('.')}` };
    if (k.ratenplan) return { gruppe: 'ratenplan', text: 'Ratenplan läuft' };
    if (k.mahn_frist && k.mahn_frist >= stichtag) return { gruppe: 'frist', bis: k.mahn_frist, text: `Frist der letzten Mahnung bis ${k.mahn_frist.split('-').reverse().join('.')}` };
    return { gruppe: 'mahnen', text: k.mahn_status ? 'wieder mahnen – Zurückstellung abgelaufen' : 'mahnen' };
  }

  // Reverses a posting (and its whole split group) with counter-postings; the original stays.
  const stornieren = (id, datum = ortszeit.heute()) => tx(() => {
    const b = get('SELECT * FROM buchungen WHERE id = ?', id);
    if (!b) throw new Error('Buchung nicht gefunden');
    if (get('SELECT 1 FROM buchungen WHERE storno_von = ?', id)) throw new Error('Diese Buchung wurde bereits storniert.');
    // As on the screens: a cancellation is not cancelled again. A chain would count in the balance but not in the open
    // items (F-019); a posting that is to apply after all is entered anew.
    if (b.storno_von != null) throw new Error('Eine Stornobuchung lässt sich nicht stornieren. Soll die ursprüngliche Buchung doch gelten, buche sie neu.');
    const gruppe = b.gruppe ? all('SELECT * FROM buchungen WHERE gruppe = ? ORDER BY id', b.gruppe) : [b];
    let neueGruppe = null;
    for (const [i, x] of gruppe.entries()) {
      const nid = Number(db.prepare(`INSERT INTO buchungen (objekt_id, datum, beleg, text, betrag_ct, soll_id, haben_id, art, monat, gruppe, storno_von, p35a_ct)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'storno', ?, ?, ?, ?)`).run(x.objekt_id, datum, x.beleg, `Storno: ${x.text ?? ''}`.slice(0, 300), x.betrag_ct,
        x.haben_id, x.soll_id, x.monat, neueGruppe, x.id, x.p35a_ct ?? null).lastInsertRowid);
      if (i === 0 && gruppe.length > 1) { neueGruppe = nid; db.prepare('UPDATE buchungen SET gruppe = ? WHERE id = ?').run(nid, nid); }
    }
    return gruppe.length;
  });

  // Whether the arrears can carry a notice without notice period (§ 543 Abs. 2 Nr. 3 BGB): two consecutive dates with more than
  // one month's rent, or two months' rent in total. Only rent and advance payments overdue count, not additional payments or fees.
  function zweiMieten(vertragId, op, t) {
    const b = betraege('miete', vertragId, t);
    const miete = (b.kaltmiete_ct ?? 0) + (b.bk_vz_ct ?? 0) + (b.hk_vz_ct ?? 0) + (b.sonstiges_ct ?? 0);
    const mieten = op.offen.filter((x) => x.monat && x.verzug >= 1);
    const ct = mieten.reduce((s, x) => s + x.offen_ct, 0);
    const monate = mieten.map((x) => x.monat).sort();
    const letzte = mieten.filter((x) => monate.slice(-2).includes(x.monat)).reduce((s, x) => s + x.offen_ct, 0);
    const nr = (m) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5));
    const folge = monate.length >= 2 && nr(monate.at(-1)) - nr(monate.at(-2)) === 1;
    return miete > 0 && (ct >= 2 * miete || (folge && letzte > miete)) ? { ct, monatsmieten: ct / miete, folge } : null;
  }

  // Default interest on the open items of an account (§ 288 BGB): from the day after the due date for rent and house
  // money (a date by the calendar, § 286 Abs. 2 Nr. 1), for other charges (back payment of a statement, damages) from
  // the 31st day after the posting – the payment period the letters give. Period by period on the amount open then: a
  // partial payment lowers the base from its day on (owner's decision on F-036; before, the amount open today counted
  // for the whole time). Dunning fees bear none. 9 points above the base rate for commercial tenancies (unit „Gewerbe“
  // or VAT on the rent), 5 otherwise.
  const eigeneBasiszinsen = () => { try { return JSON.parse(get(`SELECT wert FROM einstellungen WHERE schluessel = 'basiszins_eigene'`)?.wert ?? '[]'); } catch { return []; } };
  function verzugszinsen(kontoId, stichtag = ortszeit.heute()) {
    const k = get('SELECT * FROM konten WHERE id = ?', kontoId);
    const v = k?.vertrag_typ === 'miete' ? get('SELECT m.ust_satz, e.art FROM mietverhaeltnisse m JOIN einheiten e ON e.id = m.einheit_id WHERE m.id = ?', k.vertrag_id) : null;
    const gewerbe = !!v && (v.art === 'Gewerbe' || Number(v.ust_satz) > 0);
    const aufschlag = gewerbe ? 9 : 5;
    const eigene = eigeneBasiszinsen();
    const plus = (iso, n) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
    const basisVon = (o) => (o ? Math.max(0, o.offen_ct - o.teile.filter((t) => t.kategorie === 'mahngebuehr').reduce((s, t) => s + t.betrag_ct, 0)) : 0);
    // The open items change only on days with a posting on the account: those days split the time into periods.
    const tageMitBuchung = all(`SELECT DISTINCT datum FROM buchungen WHERE (soll_id = ?1 OR haben_id = ?1) AND datum <= ?2 ORDER BY datum`, kontoId, stichtag).map((x) => x.datum);
    const stand = new Map();
    const offenAm = (d) => { if (!stand.has(d)) stand.set(d, new Map(offenePostenKonto(kontoId, d).offen.map((o) => [o.id, o]))); return stand.get(d); };
    const posten = [...offenAm(stichtag).values()].map((o) => {
      const basis = basisVon(o);
      // The back payment of a statement: the letter gives 30 days from its arrival, not from the posting (F-123).
      const brief = o.monat ? null : k.vertrag_typ !== 'miete' ? null : get(`SELECT b.zugang_am FROM abrechnungsbriefe b JOIN abrechnungen a ON a.id = b.abrechnung_id
        WHERE b.vertrag_id = ? AND EXISTS (SELECT 1 FROM json_each(a.buchungen) j WHERE j.value = ?)`, k.vertrag_id, o.id);
      const ab = o.monat ? plus(o.datum, 1) : !brief ? plus(o.datum, 31) : brief.zugang_am ? plus(brief.zugang_am > o.datum ? brief.zugang_am : o.datum, 31) : '9999-12-31';
      const grenzen = [ab, ...tageMitBuchung.filter((d) => d > ab)];
      const abschnitte = [];
      grenzen.forEach((von, i) => {
        const bis = i + 1 < grenzen.length ? plus(grenzen[i + 1], -1) : stichtag;
        const b = basisVon(offenAm(von).get(o.id));
        if (abschnitte.length && abschnitte.at(-1).basis_ct === b) abschnitte.at(-1).bis = bis;
        else abschnitte.push({ von, bis, basis_ct: b });
      });
      for (const a of abschnitte) Object.assign(a, (({ ct, tage }) => ({ ct, tage }))(bz.verzugszins(a.basis_ct, a.von, a.bis, aufschlag, eigene)));
      const tage = ab <= stichtag ? bz.verzugszins(1, ab, stichtag, aufschlag, eigene).tage : 0;
      return { id: o.id, text: o.text, basis_ct: basis, ab, tage, ct: abschnitte.reduce((s, a) => s + a.ct, 0), abschnitte: abschnitte.filter((a) => a.basis_ct > 0) };
    });
    return { aufschlag, gewerbe, basiszins: bz.basiszinsAm(stichtag, eigene), satz: (bz.basiszinsAm(stichtag, eigene) ?? 0) + aufschlag,
      posten, summe_ct: posten.reduce((s, p) => s + p.ct, 0), fehlt_basiszins: bz.fehltAktuell(stichtag, eigene) };
  }

  function zahlungZuordnen(zahlungId, liste) {
    const z = get(`SELECT b.* FROM buchungen b JOIN konten k ON k.id = b.haben_id AND k.klasse = 'person' WHERE b.id = ?`, zahlungId);
    if (!z) throw new Error('Nur eine Zahlung auf ein Mieter- oder Eigentümerkonto lässt sich zuordnen.');
    const teile = (liste ?? []).map((x) => ({ posten_id: Number(x.posten_id), betrag_ct: Math.round(Number(x.betrag_ct)) })).filter((x) => x.posten_id && x.betrag_ct > 0);
    if (teile.reduce((s, x) => s + x.betrag_ct, 0) > z.betrag_ct) throw new Error('Zugeordnet ist mehr, als gezahlt wurde.');
    for (const t of teile) {
      const p = get('SELECT id FROM buchungen WHERE id = ? AND soll_id = ?', t.posten_id, z.haben_id);
      if (!p) throw new Error('Eine Forderung gehört nicht zu diesem Konto.');
    }
    db.prepare('DELETE FROM zahlung_zuordnung WHERE zahlung_id = ?').run(zahlungId);
    const st = db.prepare('INSERT INTO zahlung_zuordnung (zahlung_id, posten_id, betrag_ct) VALUES (?, ?, ?)');
    for (const t of teile) st.run(zahlungId, t.posten_id, t.betrag_ct);
    return teile.length;
  }

  // A cancelled posting and its cancellation leave the open items together (F-004): a charge cancelled by mistake is
  // not open, and its cancellation does not settle another month. Before the day of the cancellation it still counts.
  const NICHT_STORNIERT = (b) => `NOT EXISTS (SELECT 1 FROM buchungen sx WHERE sx.storno_von = ${b}.id AND sx.datum <= ?2)
    AND NOT (${b}.storno_von IS NOT NULL AND EXISTS (SELECT 1 FROM buchungen ox WHERE ox.id = ${b}.storno_von AND ox.datum <= ?2))`;
  function offenePostenKonto(kontoId, stichtag = ortszeit.heute()) {
    const lasten = all(`SELECT b.id, b.datum, b.monat, b.text, b.betrag_ct, g.kategorie FROM buchungen b JOIN konten g ON g.id = b.haben_id
      WHERE b.soll_id = ?1 AND g.klasse <> 'geld' AND b.datum <= ?2 AND ${NICHT_STORNIERT('b')} ORDER BY b.datum, b.id`, kontoId, stichtag);
    let zahlungen = get(`SELECT
        coalesce((SELECT sum(b.betrag_ct) FROM buchungen b WHERE b.haben_id = ?1 AND b.datum <= ?2 AND ${NICHT_STORNIERT('b')}), 0) -
        coalesce((SELECT sum(b.betrag_ct) FROM buchungen b JOIN konten g ON g.id = b.haben_id WHERE b.soll_id = ?1 AND g.klasse = 'geld' AND b.datum <= ?2 AND ${NICHT_STORNIERT('b')}), 0) AS s`,
    kontoId, stichtag).s;
    // One item per due date and month (several postings of the same monthly charge belong together).
    const posten = [];
    for (const l of lasten) {
      const key = l.monat ? `${l.datum}|${l.monat}` : `${l.datum}|#${l.id}`;
      let p = posten.at(-1)?.key === key ? posten.at(-1) : null;
      if (!p) posten.push((p = { key, id: l.id, datum: l.datum, monat: l.monat, teile: [], soll_ct: 0, bezahlt_ct: 0 }));
      p.teile.push({ id: l.id, text: l.text, betrag_ct: l.betrag_ct, kategorie: l.kategorie });
      p.soll_ct += l.betrag_ct;
    }
    // A payment with a stated purpose (§ 366 Abs. 1 BGB: the debtor decides which debt it pays) settles that charge
    // first; only the rest of the payments follows the statutory order below (§ 366 Abs. 2 BGB).
    // The purpose of a cancelled payment (returned transfer) no longer steers anything (F-016).
    const bestimmt = new Map(all(`SELECT z.posten_id, sum(z.betrag_ct) AS ct FROM zahlung_zuordnung z JOIN buchungen zb ON zb.id = z.zahlung_id
      WHERE zb.haben_id = ?1 AND zb.datum <= ?2 AND ${NICHT_STORNIERT('zb')} GROUP BY z.posten_id`, kontoId, stichtag).map((x) => [x.posten_id, x.ct]));
    if (bestimmt.size) for (const p of posten) {
      const wunsch = p.teile.reduce((s, t) => s + (bestimmt.get(t.id) ?? 0), 0);
      const ct = Math.max(0, Math.min(wunsch, p.soll_ct, zahlungen));
      p.bezahlt_ct = ct;
      p.bestimmt = ct > 0;
      zahlungen -= ct;
    }
    const offen = [];
    // Payments settle the running rent and advance payments first (items with a month), then everything else – BK
    // additional payments, fees, damages –, each oldest first. So an unpaid additional payment never turns into "rent
    // arrears" (it does not count for § 543 Abs. 2 Nr. 3 BGB) while the monthly rent is paid.
    for (const p of [...posten.filter((p) => p.monat), ...posten.filter((p) => !p.monat)]) {
      const dazu = Math.max(0, Math.min(zahlungen, p.soll_ct - p.bezahlt_ct));
      zahlungen -= dazu;
      const bezahlt = p.bezahlt_ct + dazu;
      if (p.soll_ct > bezahlt) {
        const [y, m] = (p.monat ?? '').split('-');
        // A rent month from another day than the 1st keeps its days: "Monatssoll 10/2026 (15.10.–14.11.)".
        const tage = p.monat ? p.teile[0].text.match(/\s\d{2}\/\d{4}( \(\d{2}\.\d{2}\.–\d{2}\.\d{2}\.\))/)?.[1] ?? '' : '';
        offen.push({
          id: p.id, datum: p.datum, monat: p.monat,
          text: p.monat ? `${p.teile.length > 1 ? 'Monatssoll' : p.teile[0].text.replace(/\s\d{2}\/\d{4}.*$/, '')} ${m}/${y}${tage}` : p.teile[0].text,
          teile: p.teile, soll_ct: p.soll_ct, bezahlt_ct: bezahlt, offen_ct: p.soll_ct - bezahlt,
          status: bezahlt > 0 ? 'teilweise bezahlt' : 'nicht bezahlt', bestimmt: !!p.bestimmt,
          verzug: Math.max(0, tageZwischen(p.datum, stichtag)),
        });
      }
    }
    // More paid out to the person than they paid in (a refund without credit): the excess is owed like a charge (F-015).
    if (zahlungen < 0) {
      const aus = get(`SELECT b.id, b.datum, b.text FROM buchungen b JOIN konten g ON g.id = b.haben_id WHERE b.soll_id = ?1 AND g.klasse = 'geld'
        AND b.datum <= ?2 AND ${NICHT_STORNIERT('b')} ORDER BY b.datum DESC, b.id DESC LIMIT 1`, kontoId, stichtag);
      offen.push({ id: aus?.id ?? 0, datum: aus?.datum ?? stichtag, monat: null, text: 'Auszahlung ohne Guthaben', teile: [{ id: aus?.id ?? 0, text: aus?.text ?? 'Auszahlung', betrag_ct: -zahlungen, kategorie: 'auszahlung' }],
        soll_ct: -zahlungen, bezahlt_ct: 0, offen_ct: -zahlungen, status: 'nicht bezahlt', bestimmt: false, verzug: Math.max(0, tageZwischen(aus?.datum ?? stichtag, stichtag)) });
    }
    const guthaben = Math.max(0, zahlungen);
    offen.sort((a, b) => (a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : a.id - b.id));
    for (const o of offen) o.verjaehrt_am = regelmaessig(o.datum);
    return { offen, guthaben_ct: guthaben, summe_ct: offen.reduce((s, o) => s + o.offen_ct, 0) - guthaben };
  }

  // Rent and house money are monthly amounts. The rent month is the calendar month, or – for a tenancy that says so –
  // runs from the day of moving in (e.g. the 15th) to the day before it in the next month. A month in which a contract
  // starts or ends is charged in full; moving in during a calendar month, the contract may say "from the next month".
  // Only where a tenancy says so explicitly ('teilbetrag'), the month of moving in is charged for its days from the
  // move-in day (or an agreed amount), and the month of moving out for its days up to the move-out day.
  // The first charge is never due before the start.
  // periode(v, monat): the rent month starting in calendar month `monat` (YYYY-MM) if the contract is charged for it;
  // von/bis are the days charged, teil the share of a part month.
  function periode(v, monat) {
    const anker = ankertag(v);
    const pVon = periodeBeginn(monat, anker);
    const pBis = vorTag(periodeBeginn(monatPlus(monat, 1), anker));
    if (!v.beginn || v.beginn > pBis || (v.ende && v.ende < pVon)) return null;
    const beginntHier = v.beginn > pVon;
    if (beginntHier && v.teilmonat_beginn === 'folgemonat') return null;
    const teilBeginn = beginntHier && v.teilmonat_beginn === 'teilbetrag';
    const teilEnde = !!v.ende && v.ende < pBis && v.teilmonat_ende === 'teilbetrag';
    const von = teilBeginn ? v.beginn : pVon, bis = teilEnde ? v.ende : pBis;
    let datum = faelligAb(v.faelligkeitstag, pVon);
    // Moving in after the due day: the first rent month runs from the move-in day, so it is due by the 3rd working day
    // from then (§ 556b Abs. 1 BGB, never on a Sunday, § 193 BGB – owner's decision on F-042) – but within the rent
    // month, so the charge stays in its month and year for the statement (F-043).
    if (datum < v.beginn) {
      datum = kalender.mieteFaelligAb(v.beginn, land());
      if (datum > pBis) datum = pBis;
    }
    return { monat, von, bis, anker, datum, stichtag: beginntHier ? v.beginn : pVon,
      teil: teilBeginn || teilEnde ? { tage: tageZwischen(von, bis) + 1, tage_periode: tageZwischen(pVon, pBis) + 1, beginn: teilBeginn, ende: teilEnde } : null };
  }
  // The rent month containing a date (whether charged or not).
  function periodeAm(v, datum) {
    const anker = ankertag(v);
    const m = datum.slice(0, 7);
    const monat = datum >= periodeBeginn(m, anker) ? m : monatPlus(m, -1);
    return { monat, von: periodeBeginn(monat, anker), bis: vorTag(periodeBeginn(monatPlus(monat, 1), anker)) };
  }
  // First and last rent month a contract is charged for (null: never charged / no end).
  function erstePeriode(v) {
    const m = v.beginn.slice(0, 7);
    return periode(v, m) ?? periode(v, monatPlus(m, 1));
  }
  const letztePeriode = (v) => (v.ende ? periode(v, periodeAm(v, v.ende).monat) : null);
  // Days charged twice when a contract of a unit follows another in mid-month: the outgoing one pays its last month in
  // full, and the incoming one is charged for the same days (e.g. out on the 15th, in on the 16th with a full month).
  function doppelteMiete(alt, neu) {
    const a = letztePeriode(alt), b = erstePeriode(neu);
    if (!a || !b || b.von > a.bis || a.von > b.bis) return null;
    return { monat: b.monat, von: b.von > a.von ? b.von : a.von, bis: a.bis < b.bis ? a.bis : b.bis };
  }
  // What the form shows for a contract being entered: its first rent month with its amount and due date, the last one
  // if it ends, and whether the previous contract of the unit is charged for the same days. Amounts as entered (cents).
  function mietbeginnInfo(typ, v) {
    if (!v?.beginn || !/^\d{4}-\d{2}-\d{2}$/.test(v.beginn)) return null;
    const x = { ...v, faelligkeitstag: v.faelligkeitstag === '' || v.faelligkeitstag == null ? 0 : Number(v.faelligkeitstag), ende: v.ende || null };
    const b = Object.fromEntries(['kaltmiete_ct', 'bk_vz_ct', 'hk_vz_ct', 'sonstiges_ct', 'hausgeld_ct', 'ruecklage_ct'].map((k) => [k, Number(v[k]) || 0]));
    if (typ === 'weg') b.hausgeld_netto_ct = Math.max(0, b.hausgeld_ct - b.ruecklage_ct);
    const mitBetrag = (t) => (t ? { ...t, betrag_ct: monatsPosten(typ, x, b, t).reduce((s, p) => s + p.ct, 0) } : null);
    const erste = mitBetrag(erstePeriode(x));
    const letzte = x.ende ? mitBetrag(letztePeriode(x)) : null;
    let doppelt = null;
    if (v.einheit_id) {
      const alt = get(`SELECT v.*, ${PERSON_NAME} AS name FROM ${vertragTabelle(typ)} v JOIN personen p ON p.id = v.person_id
        WHERE v.einheit_id = ? AND v.id <> ? AND v.beginn < ? AND v.ende IS NOT NULL AND v.ende <> '' ORDER BY v.ende DESC LIMIT 1`, Number(v.einheit_id), Number(v.id) || -1, v.beginn);
      const d = alt && doppelteMiete(alt, x);
      if (d) doppelt = { ...d, name: alt.name, ende: alt.ende, vertrag_id: alt.id, folgemonat: x.teilmonat_beginn !== 'folgemonat' && ankertag(x) === 1 && x.beginn > `${x.beginn.slice(0, 7)}-01` };
    }
    return { erste, letzte, doppelt };
  }

  // Calendar months whose 1st lies in [von, bis] (dates) and for which no tenancy of the unit is charged – the months
  // a vacancy or the landlord's own use costs rent (a month a tenant pays for counts as let, even if he moved in or
  // out during it).
  function monateOhneMiete(einheitId, von, bis) {
    const vs = all('SELECT * FROM mietverhaeltnisse WHERE einheit_id = ?', einheitId);
    const out = [];
    for (let m = von.endsWith('-01') ? von.slice(0, 7) : monatPlus(von.slice(0, 7), 1); `${m}-01` <= bis; m = monatPlus(m, 1)) {
      const a = `${m}-01`, b = `${m}-${pad(tageImMonat(m))}`;
      if (!vs.some((v) => [monatPlus(m, -1), m].some((k) => { const p = periode(v, k); return p && p.von <= b && p.bis >= a; }))) out.push(m);
    }
    return out;
  }
  // Rent months a period of a unit lacks: per calendar month, the days of [von, bis] no tenancy is charged for, as a
  // share of that month. A whole month without any rent counts 1; a month a tenant pays in full counts nothing, even
  // if he moved in or out during it; of a part month only its unpaid days count.
  function fehlendeMietmonate(einheitId, von, bis) {
    const vs = all('SELECT * FROM mietverhaeltnisse WHERE einheit_id = ?', einheitId);
    const gedeckt = [];
    for (const v of vs) {
      for (let m = monatPlus(von.slice(0, 7), -1); m <= bis.slice(0, 7); m = monatPlus(m, 1)) {
        const p = periode(v, m);
        if (p && p.von <= bis && p.bis >= von) gedeckt.push([p.von, p.bis]);
      }
    }
    let monate = 0;
    for (let m = von.slice(0, 7); m <= bis.slice(0, 7); m = monatPlus(m, 1)) {
      const ende = `${m}-${pad(tageImMonat(m))}`;
      let frei = 0;
      for (let d = `${m}-01` > von ? `${m}-01` : von; d <= ende && d <= bis; d = nachTag(d)) if (!gedeckt.some(([a, z]) => a <= d && d <= z)) frei++;
      monate += frei / tageImMonat(m);
    }
    return monate;
  }
  // Due date of a rent month starting on `von`: day 0 is the statutory rule (3rd working day of the rent month,
  // § 556b BGB, Saturdays not counted), otherwise the first such day of a month on or after the start. An agreed day
  // on a Saturday, Sunday or public holiday moves to the next working day (§ 193 BGB, F-007).
  function faelligAb(tag, von) {
    if (tag === 0) return kalender.mieteFaelligAb(von, land());
    const n = Number(tag) || 1;
    const amTag = (monat) => `${monat}-${pad(Math.min(n, tageImMonat(monat)))}`;
    const d = amTag(von.slice(0, 7));
    return kalender.naechsterWerktag(d >= von ? d : amTag(monatPlus(von.slice(0, 7), 1)), land());
  }

  function sollZeile({ monat, datum, konto, ertrag, v, typ, posten, betrag_ct, t }) {
    const vorhanden = get(`SELECT count(*) AS n, coalesce(sum(betrag_ct), 0) AS s FROM buchungen WHERE art = 'soll' AND soll_id = ? AND haben_id = ? AND monat = ?`,
      konto.id, ertrag.id, monat);
    return { monat, datum, konto_id: konto.id, name: v.name, einheit: v.einheit, typ, vertrag_id: v.id, einheit_id: v.einheit_id, person_id: v.person_id,
      posten, betrag_ct, ertrag_id: ertrag.id, vorhanden: vorhanden.n > 0, vorhanden_ct: vorhanden.s, periode_von: t.von, periode_bis: t.bis, anker: t.anker,
      teil: t.teil ?? null };
  }

  // The amounts a contract is charged for one rent month: operating costs as a flat fee go to their own income
  // account (no statement), included in the rent there is none. A part month (only where the contract says so) is
  // charged for its days, or – moving in – with the agreed amount split like the monthly amounts.
  function monatsPosten(typ, v, b, t) {
    const posten = [];
    for (const [feld, kat0, label0] of POSTEN[typ]) {
      const bk = typ === 'miete' && feld === 'bk_vz_ct';
      if (bk && v.bk_art === 'inklusiv') continue;
      const [kat, label] = bk && v.bk_art === 'pauschale' ? ['bk_pauschale', 'BK-Pauschale'] : [kat0, label0];
      if ((b[feld] ?? 0) > 0) posten.push({ kat, label, ct: b[feld] });
    }
    // A garage or parking space let with the flat: its rent is a line of its own on other rental income (F-008).
    if (typ === 'miete' && v.id) {
      for (const z of all(`SELECT z.betrag_ct, e.art, e.bezeichnung FROM vertrag_einheiten z JOIN einheiten e ON e.id = z.einheit_id
          WHERE z.vertrag_id = ? AND z.betrag_ct > 0 ORDER BY e.nr, e.id`, v.id))
        posten.push({ kat: 'sonst', label: z.bezeichnung.toLowerCase().startsWith(z.art.toLowerCase()) ? z.bezeichnung : `${z.art} ${z.bezeichnung}`, ct: z.betrag_ct });
    }
    if (!t.teil) return posten;
    const voll = posten.reduce((s, p) => s + p.ct, 0);
    const fest = t.teil.beginn && !t.teil.ende && Number(v.teilbetrag_beginn_ct) > 0 ? Number(v.teilbetrag_beginn_ct) : null;
    if (fest != null && voll > 0) {
      let rest = fest;
      return posten.map((p, i) => {
        const ct = i === posten.length - 1 ? rest : Math.round(fest * p.ct / voll);
        rest -= ct;
        return { ...p, ct };
      });
    }
    return posten.map((p) => ({ ...p, ct: Math.round(p.ct * t.teil.tage / t.teil.tage_periode) }));
  }

  // Charge lines of one contract for one month; none when the contract does not run (or is not charged) that month.
  function sollZeilenVertrag(typ, v, monat) {
    const konto = kontoVon(typ, v.id);
    // Taken over with its history: the books start with soll_ab, what was owed before is one opening booking (E-38).
    if (v.soll_ab && monat < v.soll_ab.slice(0, 7)) return [];
    const t = konto && periode(v, monat);
    if (!t) return [];
    const b = betraege(typ, v.id, t.stichtag);
    const zeilen = [];
    let netto = 0;
    for (const p of monatsPosten(typ, v, b, t)) {
      if (p.ct <= 0) continue;
      const ertrag = kontoKat(konto.objekt_id, p.kat);
      if (!ertrag) continue;
      netto += p.ct;
      zeilen.push(sollZeile({ monat, datum: t.datum, konto, ertrag, v, typ, posten: p.label, betrag_ct: p.ct, t }));
    }
    // Commercial lettings with VAT: one VAT charge per month on the net total.
    const satz = typ === 'miete' ? Number(v.ust_satz) || 0 : 0;
    if (satz > 0 && netto > 0) {
      const ust = kontoKat(konto.objekt_id, satz === 7 ? 'ust7' : 'ust19', 'steuer');
      if (ust) zeilen.push(sollZeile({ monat, datum: t.datum, konto, ertrag: ust, v, typ,
        posten: `USt ${String(satz).replace('.', ',')} %`, betrag_ct: Math.round(netto * satz / 100), t }));
    }
    return zeilen;
  }

  const gesperrtBis = () => get(`SELECT wert FROM einstellungen WHERE schluessel = 'festgeschrieben_bis'`)?.wert ?? '0000-00-00';
  const summe = (xs) => xs.reduce((s, x) => s + x.betrag_ct, 0);
  // Text of a charge: "Miete 10/2026"; a rent month from another day or a part month names its days:
  // "Miete 10/2026 (15.10.–14.11.)", "Miete 10/2026 (20.10.–31.10.)".
  const sollText = (z) => {
    const [y, m] = z.monat.split('-');
    const kurz = (d) => `${d.slice(8, 10)}.${d.slice(5, 7)}.`;
    return `${z.posten} ${m}/${y}${z.anker > 1 || z.teil ? ` (${kurz(z.periode_von)}–${kurz(z.periode_bis)})` : ''}`;
  };
  function sollEinfuegen(objektId, z) {
    db.prepare(`INSERT INTO buchungen (objekt_id, datum, text, betrag_ct, soll_id, haben_id, art, monat) VALUES (?, ?, ?, ?, ?, ?, 'soll', ?)`)
      .run(objektId, z.datum, sollText(z), z.betrag_ct, z.konto_id, z.ertrag_id, z.monat);
  }
  const vertragMitNamen = (typ, id) => get(`SELECT v.*, e.bezeichnung AS einheit, e.objekt_id, ${PERSON_NAME} AS name FROM ${vertragTabelle(typ)} v
    JOIN einheiten e ON e.id = v.einheit_id JOIN personen p ON p.id = v.person_id WHERE v.id = ?`, id);

  // Compares a contract's booked monthly charges (from month `von` on) with what the contract says: amounts and their
  // changes, start, end and part months. Returns the months whose charges differ and the months from the start up to
  // the current month without any charge. `anwenden` rebooks the differing months, except in a locked period or where
  // a charge was cancelled by hand; `nachholen` charges the missing months. `nurTeilmonate`: rebook only months that
  // were charged by day (before version 0.8).
  // Comparing and rebooking happen in one transaction, so nothing can be charged in between.
  function sollAbgleich(typ, vertragId, opt = {}) {
    return opt.anwenden || opt.nachholen ? tx(() => sollAbgleichIntern(typ, vertragId, opt)) : sollAbgleichIntern(typ, vertragId, opt);
  }
  function sollAbgleichIntern(typ, vertragId, { von = '0000-00', anwenden = false, nachholen = false, nurTeilmonate = false } = {}) {
    const v = vertragMitNamen(typ, vertragId);
    const konto = v && kontoVon(typ, v.id);
    if (!konto) return { aenderungen: [], fehlend: [] };
    const jetzt = ortszeit.monatJetzt();
    const sperre = gesperrtBis();
    const gebucht = new Map();
    for (const b of all(`SELECT b.*, EXISTS (SELECT 1 FROM buchungen x WHERE x.storno_von = b.id) AS storniert FROM buchungen b
        WHERE b.soll_id = ? AND b.art = 'soll' AND b.monat >= ? ORDER BY b.monat, b.id`, konto.id, von)) {
      if (!gebucht.has(b.monat)) gebucht.set(b.monat, []);
      gebucht.get(b.monat).push(b);
    }
    const kennung = (xs) => xs.map((x) => `${x.haben_id ?? x.ertrag_id}|${x.betrag_ct}|${x.datum}`).sort().join(',');
    const aenderungen = [];
    for (const [monat, alt] of gebucht) {
      const neu = sollZeilenVertrag(typ, v, monat);
      if (kennung(alt) === kennung(neu)) continue;
      aenderungen.push({ monat, alt_ct: summe(alt), neu_ct: summe(neu), alt_datum: alt[0].datum, neu_datum: neu[0]?.datum ?? null,
        gesperrt: alt.some((b) => b.datum <= sperre) || neu.some((z) => z.datum <= sperre), manuell: alt.some((b) => b.storniert),
        teilmonat: alt.some((b) => /\(anteilig \d/.test(b.text ?? '')), ids: alt.map((b) => b.id), zeilen: neu });
    }
    const start = [v.beginn.slice(0, 7), von].sort().at(-1);
    const ende = [(v.ende || '9999-12').slice(0, 7), jetzt].sort()[0];
    const fehlend = (start > ende ? [] : monatsliste(start, ende)).filter((m) => !gebucht.has(m))
      .map((monat) => ({ monat, zeilen: sollZeilenVertrag(typ, v, monat) }))
      .filter((f) => f.zeilen.length && f.zeilen[0].datum > sperre)
      .map((f) => ({ ...f, datum: f.zeilen[0].datum, betrag_ct: summe(f.zeilen) }));
    if (anwenden || nachholen) {
      tx(() => {
        if (anwenden) for (const a of aenderungen.filter((a) => !a.gesperrt && !a.manuell && (!nurTeilmonate || a.teilmonat))) {
          db.prepare(`DELETE FROM buchungen WHERE id IN (${a.ids.map(() => '?').join(', ')})`).run(...a.ids);
          for (const z of a.zeilen) sollEinfuegen(v.objekt_id, z);
        }
        if (nachholen) for (const f of fehlend) for (const z of f.zeilen) sollEinfuegen(v.objekt_id, z);
      });
    }
    const ohne = ({ ids, zeilen, ...x }) => x;
    return { vertrag_id: v.id, typ, name: v.name, einheit: v.einheit, beginn: v.beginn, aenderungen: aenderungen.map(ohne), fehlend: fehlend.map(ohne) };
  }

  // Automatic charging: after every change of a contract or its amounts, its charges from the month automation
  // started on are brought in line at once (missing months up to the current one are added), not only at the next
  // hourly run. Months before that start are left to the user (see sollAbgleich).
  function sollAutomatisch(typ, vertragId) {
    const e = Object.fromEntries(all(`SELECT schluessel, wert FROM einstellungen WHERE schluessel IN ('auto_soll', 'auto_soll_ab')`)
      .map((r) => [r.schluessel, r.wert]));
    if (e.auto_soll === '0') return null;
    const ab = e.auto_soll_ab ?? ortszeit.monatJetzt();
    if (!e.auto_soll_ab) db.prepare(`INSERT INTO einstellungen (schluessel, wert) VALUES ('auto_soll_ab', ?) ON CONFLICT (schluessel) DO NOTHING`).run(ab);
    return sollAbgleich(typ, vertragId, { von: ab, anwenden: true, nachholen: true });
  }

  // One-time conversion (version 0.8): months that used to be charged by day are rebooked as full months, except in a
  // locked period or where a charge was cancelled by hand. What changed is kept for a note in the cockpit.
  function umstellungMonatlich() {
    if (get(`SELECT 1 FROM einstellungen WHERE schluessel = 'umstellung_monatlich'`)) return null;
    const liste = [];
    tx(() => {
      // App and Claude start at the same time after an update: only one of them converts.
      if (get(`SELECT 1 FROM einstellungen WHERE schluessel = 'umstellung_monatlich'`)) return;
      for (const typ of ['miete', 'weg']) {
        for (const { id } of all(`SELECT id FROM ${vertragTabelle(typ)} ORDER BY id`)) {
          const r = sollAbgleich(typ, id, { anwenden: true, nurTeilmonate: true });
          for (const a of r.aenderungen.filter((a) => a.teilmonat)) {
            liste.push({ typ, vertrag_id: id, name: r.name, einheit: r.einheit, monat: a.monat, alt_ct: a.alt_ct, neu_ct: a.neu_ct, gebucht: !a.gesperrt && !a.manuell });
          }
        }
      }
      db.prepare(`INSERT INTO einstellungen (schluessel, wert) VALUES ('umstellung_monatlich', ?) ON CONFLICT (schluessel) DO NOTHING`)
        .run(JSON.stringify({ datum: ortszeit.heute(), monate: liste }));
    });
    return liste;
  }

  // The next charge of a contract after the reference date (for "next due" hints).
  function naechsteFaelligkeit(typ, vertragId, stichtag = ortszeit.heute()) {
    const v = vertragMitNamen(typ, vertragId);
    if (!v) return null;
    let [y, m] = stichtag.slice(0, 7).split('-').map(Number);
    for (let i = 0; i < 15; i++) {
      const zeilen = sollZeilenVertrag(typ, v, `${y}-${pad(m)}`);
      if (zeilen.length && zeilen[0].datum > stichtag) return { monat: `${y}-${pad(m)}`, datum: zeilen[0].datum, betrag_ct: summe(zeilen) };
      if (++m > 12) { m = 1; y++; }
    }
    return null;
  }

  // Schedule and progress of an instalment plan on a date.
  function ratenplanStand(id, stichtag) {
    const p = get('SELECT * FROM ratenplaene WHERE id = ?', id);
    if (!p) return null;
    const raten = [];
    let rest = p.betrag_ct;
    for (let i = 0; rest > 0 && i < 240; i++) {
      const d = new Date(p.erste_rate + 'T00:00:00Z');
      const tag = d.getUTCDate();
      const f = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + i, 1));
      const letzter = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + 1, 0)).getUTCDate();
      f.setUTCDate(Math.min(tag, letzter));
      const betrag = Math.min(p.rate_ct, rest);
      raten.push({ nr: i + 1, faellig: f.toISOString().slice(0, 10), betrag_ct: betrag });
      rest -= betrag;
    }
    const op = offenePostenKonto(p.konto_id, stichtag);
    const offenAlt = op.offen.filter((o) => o.datum <= p.datum).reduce((s, o) => s + o.offen_ct, 0);
    const getilgt = Math.max(0, p.betrag_ct - offenAlt);
    const soll = raten.filter((r) => r.faellig <= stichtag).reduce((s, r) => s + r.betrag_ct, 0);
    const neu = op.offen.filter((o) => o.datum > p.datum && o.verzug >= 1).reduce((s, o) => s + o.offen_ct, 0);
    let bezahlt = getilgt;
    for (const r of raten) { r.bezahlt_ct = Math.min(r.betrag_ct, bezahlt); bezahlt -= r.bezahlt_ct; r.offen = r.faellig <= stichtag && r.bezahlt_ct < r.betrag_ct; }
    return {
      plan: p, raten, getilgt_ct: getilgt, rest_ct: p.betrag_ct - getilgt, soll_bis_heute_ct: soll,
      verzug_ct: Math.max(0, soll - getilgt), neue_rueckstaende_ct: neu,
      erfuellt: getilgt >= p.betrag_ct, naechste: raten.find((r) => r.bezahlt_ct < r.betrag_ct) ?? null,
    };
  }

  function verbrauch(zaehlerId, von, bis) {
    const z = get('SELECT * FROM zaehler WHERE id = ?', zaehlerId);
    const st = all('SELECT datum, stand FROM zaehlerstaende WHERE zaehler_id = ? ORDER BY datum', zaehlerId);
    // Linear interpolation between readings; outside the readings the nearest one is used.
    const standAm = (d) => {
      if (!st.length) return null;
      if (d <= st[0].datum) return st[0].stand;
      for (let i = 1; i < st.length; i++) {
        if (d <= st[i].datum) {
          const a = st[i - 1], b = st[i];
          const t = tageZwischen(a.datum, d) / Math.max(1, tageZwischen(a.datum, b.datum));
          return a.stand + (b.stand - a.stand) * t;
        }
      }
      return st[st.length - 1].stand;
    };
    const a = standAm(von), b = standAm(bis);
    if (a == null || b == null) return 0;
    return Math.max(0, (b - a) * (z.faktor ?? 1));
  }

  // The charges of all contracts of an object for some months, as the booking would make them (nothing is written).
  function sollVorschau(objektId, vonMonat, bisMonat, typen) {
    const zeilen = [];
    for (const typ of typen) {
      const vertraege = all(`SELECT v.*, e.bezeichnung AS einheit, ${PERSON_NAME} AS name FROM ${vertragTabelle(typ)} v
        JOIN einheiten e ON e.id = v.einheit_id JOIN personen p ON p.id = v.person_id WHERE e.objekt_id = ?`, objektId);
      for (const v of vertraege)
        for (const monat of monatsliste(vonMonat, bisMonat)) zeilen.push(...sollZeilenVertrag(typ, v, monat));
    }
    for (const z of zeilen) z.abweichend = z.vorhanden && z.vorhanden_ct !== z.betrag_ct;
    // Months in a closed (locked) period are not charged automatically any more.
    const gesperrt = gesperrtBis();
    for (const z of zeilen) if (z.datum <= gesperrt) z.vorhanden = true;
    return zeilen;
  }

  return {
    syncKonten,
    ustKontenAnlegen,
    periode,
    periodeAm,
    erstePeriode,
    letztePeriode,
    doppelteMiete,
    mietbeginnInfo,
    monateOhneMiete,
    fehlendeMietmonate,
    umstellungMonatlich,
    kontoVon,
    buchenIntern: (b) => buchen(b, true),
    saldoBis: (kontoId, bis) => saldo(kontoId, bis),
    betraege,
    sollAbgleich,
    verbrauch,
    offenePostenKonto,

    konten: (objektId, klasse) => all(`SELECT k.*,
        coalesce((SELECT sum(betrag_ct) FROM buchungen WHERE soll_id = k.id), 0) -
        coalesce((SELECT sum(betrag_ct) FROM buchungen WHERE haben_id = k.id), 0) AS saldo_ct,
        (SELECT count(*) FROM buchungen WHERE soll_id = k.id OR haben_id = k.id) AS anzahl
      FROM konten k WHERE k.objekt_id = ? ${klasse ? 'AND k.klasse = ?' : ''} ORDER BY k.nr`, ...(klasse ? [objektId, klasse] : [objektId])),

    kontoLoeschen: (id) => {
      if (get('SELECT count(*) AS n FROM buchungen WHERE soll_id = ?1 OR haben_id = ?1', id).n)
        throw new Error('Auf diesem Konto gibt es Buchungen. Setze es stattdessen auf „inaktiv“.');
      if (get('SELECT vertrag_id FROM konten WHERE id = ?', id)?.vertrag_id)
        throw new Error('Personenkonten werden automatisch mit dem Vertrag verwaltet.');
      db.prepare('DELETE FROM konten WHERE id = ?').run(id);
    },

    buchen,

    buchungen: (objektId, { von = '0000-01-01', bis = '9999-12-31', konto_id = null, suche = '' } = {}) => all(`${BUCHUNG_SQL}
      WHERE b.objekt_id = ? AND b.datum BETWEEN ? AND ? ${konto_id ? 'AND (b.soll_id = ? OR b.haben_id = ?)' : ''}
      ${suche ? "AND (b.text LIKE ? OR b.beleg LIKE ? OR b.journal_nr LIKE ? OR s.bezeichnung LIKE ? OR h.bezeichnung LIKE ?)" : ''}
      ORDER BY b.datum DESC, b.id DESC LIMIT 2000`,
    objektId, von, bis, ...(konto_id ? [konto_id, konto_id] : []), ...(suche ? Array(5).fill(`%${suche}%`) : [])),

    // Reverses a posting (and its whole split group) with counter-postings dated today; the original stays.
    buchungStornieren: stornieren,
    gesperrtBis,

    // Assigns a posting (with its whole split group) to a unit, or removes the assignment (einheitId null).
    buchungEinheitSetzen: (id, einheitId) => tx(() => {
      const b = get('SELECT id, gruppe, objekt_id FROM buchungen WHERE id = ?', id);
      if (!b) throw new Error('Buchung nicht gefunden');
      if (einheitId && !get('SELECT 1 FROM einheiten WHERE id = ? AND objekt_id = ?', einheitId, b.objekt_id)) throw new Error('Die Einheit gehört nicht zu diesem Objekt.');
      if (b.gruppe) db.prepare('UPDATE buchungen SET einheit_id = ? WHERE gruppe = ?').run(einheitId || null, b.gruppe);
      else db.prepare('UPDATE buchungen SET einheit_id = ? WHERE id = ?').run(einheitId || null, id);
      if (get('SELECT 1 FROM buchung_pruefung WHERE buchung_id = ?', b.gruppe ?? id)) pruefungOeffnen(b.gruppe ?? id);
    }),

    // What waits for a check, oldest first: one entry per booking with its postings.
    buchungenPruefliste: (objektId) => all(`SELECT b.id, b.datum, b.beleg, b.text, b.art, b.journal_nr, p.erfasst_von IS ? AS eigene,
        (SELECT name FROM benutzer WHERE id = p.erfasst_von) AS erfasst_name FROM ${UNGEPRUEFT} AND b.objekt_id = ? ORDER BY b.datum, b.id`,
    kontext('benutzer') == null ? null : Number(kontext('benutzer')), objektId).map((b) => {
      const teile = all(`${BUCHUNG_SQL} WHERE coalesce(b.gruppe, b.id) = ? ORDER BY b.id`, b.id);
      return { ...b, eigene: !!b.eigene, teile, dok_id: teile[0].dok_id, dok_datei: teile[0].dok_datei, betrag_ct: teile.reduce((s, t) => s + t.betrag_ct, 0) };
    }),
    buchungenUngeprueft: (bis = '9999-12-31') => get(`SELECT count(*) AS n FROM ${UNGEPRUEFT} AND b.datum <= ? AND ${welt.objektSql('b.objekt_id')}`, bis).n,
    // Confirms bookings (any posting stands for its whole split booking) and logs who did; returns how many were open.
    buchungenPruefen: (ids) => tx(() => {
      if (kontext('quelle') === 'claude') throw new Error('Buchungen prüft ein Mensch, nicht Claude.');
      const wer = kontext('benutzer') == null ? null : Number(kontext('benutzer'));
      const koepfe = new Set((ids ?? []).map((id) => get('SELECT coalesce(gruppe, id) AS k FROM buchungen WHERE id = ?', Number(id))?.k).filter(Boolean));
      let n = 0;
      for (const id of koepfe) {
        if (!db.prepare(`UPDATE buchung_pruefung SET geprueft_am = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), geprueft_von = ?1, selbst = erfasst_von IS ?1
          WHERE buchung_id = ?2 AND geprueft_am IS NULL`).run(wer, id).changes) continue;
        const { selbst } = get('SELECT selbst FROM buchung_pruefung WHERE buchung_id = ?', id);
        db.prepare(`INSERT INTO protokoll (quelle, geraet, benutzer, tabelle, datensatz, aktion, neu) VALUES (?, ?, ?, 'buchungen', ?, 'geprüft', ?)`)
          .run(kontext('quelle') ?? 'app', kontext('geraet'), wer, id, JSON.stringify({ selbst_geprueft: selbst }));
        n++;
      }
      return n;
    }),

    buchungLoeschen: (id) => tx(() => {
      const b = get('SELECT gruppe FROM buchungen WHERE id = ?', id);
      if (b?.gruppe) db.prepare('DELETE FROM buchungen WHERE gruppe = ?').run(b.gruppe);
      else db.prepare('DELETE FROM buchungen WHERE id = ?').run(id);
    }),

    kontoauszug: (kontoId, von, bis) => {
      const anfang = saldo(kontoId, prevDay(von));
      let lauf = anfang;
      const zeilen = all(`${BUCHUNG_SQL} WHERE (b.soll_id = ?1 OR b.haben_id = ?1) AND b.datum BETWEEN ?2 AND ?3
        ORDER BY b.datum, b.id`, kontoId, von, bis).map((b) => {
        const soll = b.soll_id === kontoId ? b.betrag_ct : 0;
        const haben = b.haben_id === kontoId ? b.betrag_ct : 0;
        lauf += soll - haben;
        return { ...b, soll_ct: soll, haben_ct: haben, saldo_ct: lauf, gegen_id: b.soll_id === kontoId ? b.haben_id : b.soll_id,
          zugeordnet: haben ? get('SELECT count(*) AS n FROM zahlung_zuordnung WHERE zahlung_id = ?', b.id).n : 0,
          gegen: b.soll_id === kontoId ? `${b.haben_nr} ${b.haben_bez}` : `${b.soll_nr} ${b.soll_bez}` };
      });
      return { konto: get('SELECT * FROM konten WHERE id = ?', kontoId), anfang_ct: anfang, zeilen, ende_ct: lauf };
    },

    saldenliste: (objektId, von, bis) => all(`SELECT k.id, k.nr, k.bezeichnung, k.klasse,
        coalesce((SELECT sum(betrag_ct) FROM buchungen WHERE soll_id = k.id AND datum < ?2), 0) -
        coalesce((SELECT sum(betrag_ct) FROM buchungen WHERE haben_id = k.id AND datum < ?2), 0) AS anfang_ct,
        coalesce((SELECT sum(betrag_ct) FROM buchungen WHERE soll_id = k.id AND datum BETWEEN ?2 AND ?3), 0) AS soll_ct,
        coalesce((SELECT sum(betrag_ct) FROM buchungen WHERE haben_id = k.id AND datum BETWEEN ?2 AND ?3), 0) AS haben_ct
      FROM konten k WHERE k.objekt_id = ?1 ORDER BY k.nr`, objektId, von, bis)
      .map((k) => ({ ...k, ende_ct: k.anfang_ct + k.soll_ct - k.haben_ct }))
      .filter((k) => k.anfang_ct || k.soll_ct || k.haben_ct),

    // Generates monthly charges for all contracts of an object; existing charges are not duplicated.
    // A line whose booked amount differs from the contract is marked `abweichend` (see sollAbgleich).
    // The charges are worked out inside the transaction that books them: what is already booked cannot change in between.
    sollstellung: (objektId, vonMonat, bisMonat, nurVorschau = false, typen = ['miete', 'weg']) => (nurVorschau ? (f) => f() : tx)(() => {
      const zeilen = sollVorschau(objektId, vonMonat, bisMonat, typen);
      if (!nurVorschau) for (const z of zeilen.filter((z) => !z.vorhanden)) sollEinfuegen(objektId, z);
      return zeilen;
    }),

    // Trial run before the charges are booked: what would be booked, the total against the month before, and what
    // looks odd – an amount that changes against the month before, a contract that starts or ends, a current
    // contract that would get no charge at all, or an amount of zero or less.
    sollProbelauf: (objektId, vonMonat, bisMonat, typen = ['miete', 'weg']) => {
      const zeilen = sollVorschau(objektId, vonMonat, bisMonat, typen);
      const neu = zeilen.filter((z) => !z.vorhanden);
      const eur = (ct) => `${(ct / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
      const auffaellig = [];
      const gruppen = new Map();
      for (const z of neu) {
        const key = `${z.typ}:${z.vertrag_id}:${z.monat}`;
        if (!gruppen.has(key)) gruppen.set(key, { ...z, summe: 0 });
        gruppen.get(key).summe += z.betrag_ct;
        if (z.betrag_ct <= 0) auffaellig.push({ stufe: 'rot', vertrag_id: z.vertrag_id, typ: z.typ, monat: z.monat, text: `${z.name}: ${z.posten} über ${eur(z.betrag_ct)}` });
      }
      for (const g of gruppen.values()) {
        const vor = monatPlus(g.monat, -1);
        const vorher = get(`SELECT coalesce(sum(betrag_ct), 0) AS s FROM buchungen WHERE art = 'soll' AND soll_id = ? AND monat = ?`, g.konto_id, vor).s;
        const v = get(`SELECT beginn, ende FROM ${vertragTabelle(g.typ)} WHERE id = ?`, g.vertrag_id);
        if (v.beginn?.slice(0, 7) === g.monat) auffaellig.push({ stufe: 'info', vertrag_id: g.vertrag_id, typ: g.typ, monat: g.monat, text: `${g.name}: Einzug im ${g.monat.slice(5)}/${g.monat.slice(0, 4)} – erste Forderung ${eur(g.summe)}` });
        else if (vorher && vorher !== g.summe) auffaellig.push({ stufe: 'gelb', vertrag_id: g.vertrag_id, typ: g.typ, monat: g.monat, text: `${g.name}: ${eur(vorher)} im Vormonat, jetzt ${eur(g.summe)}` });
        if (v.ende && v.ende.slice(0, 7) === g.monat) auffaellig.push({ stufe: 'info', vertrag_id: g.vertrag_id, typ: g.typ, monat: g.monat, text: `${g.name}: Vertrag endet am ${v.ende.split('-').reverse().join('.')} – letzte Forderung` });
      }
      // Current contracts that would get nothing in a month (no amounts entered).
      for (const typ of typen) {
        for (const monat of monatsliste(vonMonat, bisMonat)) {
          // The month of moving in may rightly have no charge (first charge in the following month).
          for (const v of all(`SELECT v.id, ${PERSON_NAME} AS name FROM ${vertragTabelle(typ)} v JOIN einheiten e ON e.id = v.einheit_id JOIN personen p ON p.id = v.person_id
              WHERE e.objekt_id = ? AND v.beginn < ? AND (v.ende IS NULL OR v.ende = '' OR v.ende >= ?)`, objektId, `${monat}-01`, `${monat}-01`)) {
            if (!zeilen.some((z) => z.typ === typ && z.vertrag_id === v.id && z.monat === monat))
              auffaellig.push({ stufe: 'rot', vertrag_id: v.id, typ, monat, text: `${v.name}: keine Forderung für ${monat.slice(5)}/${monat.slice(0, 4)} – Beträge im Vertrag fehlen?` });
          }
        }
      }
      const summe = neu.reduce((x, z) => x + z.betrag_ct, 0);
      const vorMonat = monatPlus(vonMonat, -1);
      const vormonat = get(`SELECT coalesce(sum(b.betrag_ct), 0) AS s FROM buchungen b JOIN konten k ON k.id = b.soll_id
        WHERE k.objekt_id = ? AND k.klasse = 'person' AND k.vertrag_typ IN (${typen.map(() => '?').join(',')}) AND b.art = 'soll' AND b.monat = ?`, objektId, ...typen, vorMonat).s;
      const rang = { rot: 0, gelb: 1, info: 2 };
      auffaellig.sort((a, b) => rang[a.stufe] - rang[b.stufe] || a.monat.localeCompare(b.monat));
      return { anzahl: neu.length, summe_ct: summe, vertraege: new Set(neu.map((z) => `${z.typ}:${z.vertrag_id}`)).size,
        monate: monatsliste(vonMonat, bisMonat).length, vormonat_ct: vormonat, abweichend: zeilen.filter((z) => z.abweichend).length, auffaellig };
    },

    sollAbgleich: (typ, vertragId, opt) => sollAbgleich(typ, vertragId, opt),
    sollAutomatisch,
    naechsteFaelligkeit,

    // State of a contract account for the payment form: overdue, due today, credit and the next charge.
    kontoStatus: (kontoId, stichtag = ortszeit.heute()) => {
      const k = get('SELECT * FROM konten WHERE id = ?', kontoId);
      if (!k?.vertrag_id) return null;
      const op = offenePostenKonto(kontoId, stichtag);
      const v = get(`SELECT beginn, ende FROM ${vertragTabelle(k.vertrag_typ)} WHERE id = ?`, k.vertrag_id);
      const ueberfaellig = op.offen.filter((o) => o.verzug >= 1);
      return {
        typ: k.vertrag_typ, vertrag_id: k.vertrag_id, beginn: v?.beginn ?? null, ende: v?.ende ?? null,
        ueberfaellig_ct: Math.max(0, ueberfaellig.reduce((s, o) => s + o.offen_ct, 0) - op.guthaben_ct),
        offene_monate: ueberfaellig.map((o) => o.text),
        heute_faellig_ct: op.offen.filter((o) => o.verzug < 1).reduce((s, o) => s + o.offen_ct, 0),
        guthaben_ct: op.guthaben_ct,
        saldo_ct: op.summe_ct,
        naechste: naechsteFaelligkeit(k.vertrag_typ, k.vertrag_id, stichtag),
      };
    },

    offenePosten: (objektId, stichtag = ortszeit.heute(), typ = null) => {
      const konten = all(`SELECT k.*, (SELECT max(stufe) FROM mahnungen m WHERE m.konto_id = k.id) AS mahnstufe,
          (SELECT max(datum) FROM mahnungen m WHERE m.konto_id = k.id) AS letzte_mahnung,
          (SELECT frist FROM mahnungen m WHERE m.konto_id = k.id ORDER BY datum DESC, id DESC LIMIT 1) AS mahn_frist,
          (SELECT dokument_id FROM mahnungen m WHERE m.konto_id = k.id ORDER BY datum DESC, id DESC LIMIT 1) AS mahn_dokument_id,
          (SELECT id FROM mahnungen m WHERE m.konto_id = k.id ORDER BY datum DESC, id DESC LIMIT 1) AS mahnung_id,
          (SELECT count(*) FROM ratenplaene r WHERE r.konto_id = k.id AND coalesce(r.status, 'aktiv') = 'aktiv') AS ratenplan
        FROM konten k WHERE k.objekt_id = ? AND k.klasse = 'person' AND (?2 IS NULL OR k.vertrag_typ = ?2) ORDER BY k.nr`, objektId, typ);
      return konten.map((k) => {
        const op = offenePostenKonto(k.id, stichtag);
        const v = get(`SELECT v.*, p.* , v.id AS vertrag_id FROM ${vertragTabelle(k.vertrag_typ)} v JOIN personen p ON p.id = v.person_id WHERE v.id = ?`, k.vertrag_id);
        // A reminder counts for the next stage only if something it asked for is still open: arrears settled since then do
        // not make the first reminder of new ones a „Letzte Mahnung“. Fees of reminders do not count as reminded.
        const aeltester = op.offen.filter((x) => !x.teile.some((t) => t.kategorie === 'mahngebuehr')).map((x) => x.datum).sort()[0];
        k.mahnstufe_offen = aeltester ? get('SELECT max(stufe) AS s FROM mahnungen WHERE konto_id = ? AND datum >= ?', k.id, aeltester).s : null;
        return { konto: k, person: v, ...op, vorrat: mahnVorrat(k, stichtag), zwei_mieten: k.vertrag_typ === 'miete' ? zweiMieten(k.vertrag_id, op, stichtag) : null, zinsen: op.offen.length ? verzugszinsen(k.id, stichtag) : null };
      }).filter((x) => x.summe_ct !== 0 || x.offen.length);
    },

    // ---------- Instalment agreements ----------
    // The plan covers the arrears on the day it was agreed. Payments settle the oldest months first, so what is
    // still open of the months due up to that day is what remains of the plan.
    ratenplanAnlegen: ({ konto_id, datum, betrag_ct, rate_ct, erste_rate, notiz = null }) => {
      if (!(rate_ct > 0) || !(betrag_ct > 0)) throw new Error('Bitte Rückstand und Ratenhöhe angeben.');
      return Number(db.prepare(`INSERT INTO ratenplaene (konto_id, datum, betrag_ct, rate_ct, erste_rate, notiz) VALUES (?, ?, ?, ?, ?, ?)`)
        .run(konto_id, datum, betrag_ct, rate_ct, erste_rate, notiz).lastInsertRowid);
    },
    ratenplanSetzen: (id, felder) => {
      const erlaubt = ['status', 'notiz', 'dokument_id'];
      const keys = Object.keys(felder).filter((k) => erlaubt.includes(k));
      if (keys.length) db.prepare(`UPDATE ratenplaene SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => felder[k]), id);
    },
    ratenplanStand: (id, stichtag = ortszeit.heute()) => ratenplanStand(id, stichtag),

    // Records a reminder; a fee becomes a charge on the contract account.
    mahnen: ({ konto_id, stufe, gebuehr_ct = 0, frist, datum, offen_ct, dokument_id = null }) => tx(() => {
      const k = get('SELECT * FROM konten WHERE id = ?', konto_id);
      const ertrag = gebuehr_ct > 0 ? kontoKat(k.objekt_id, 'mahngebuehr') : null;
      const buchung = ertrag ? Number(db.prepare(`INSERT INTO buchungen (objekt_id, datum, text, betrag_ct, soll_id, haben_id, art)
        VALUES (?, ?, ?, ?, ?, ?, 'mahngebuehr')`).run(k.objekt_id, datum, `Gebühr ${MAHNSTUFEN[Math.min(stufe, 3)]}`, gebuehr_ct, k.id, ertrag.id).lastInsertRowid) : null;
      return Number(db.prepare('INSERT INTO mahnungen (konto_id, datum, stufe, offen_ct, gebuehr_ct, frist, dokument_id, gebuehr_buchung_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(konto_id, datum, stufe, offen_ct, gebuehr_ct, frist ?? null, dokument_id, buchung).lastInsertRowid);
    }),

    // Takes back the last reminder of an account (made by mistake, never sent): its fee is cancelled, its letter goes to the bin.
    mahnungZuruecknehmen: (kontoId, id) => tx(() => {
      const m = get('SELECT * FROM mahnungen WHERE konto_id = ? ORDER BY datum DESC, id DESC LIMIT 1', kontoId);
      if (!m || m.id !== Number(id)) throw new Error('Zurücknehmen lässt sich nur die letzte Mahnung.');
      if (m.gebuehr_ct > 0 && !m.gebuehr_buchung_id) throw new Error('Diese Mahnung ist älter als diese Funktion. Bitte storniere ihre Gebühr unter Buchungen.');
      if (m.gebuehr_buchung_id && !get('SELECT 1 FROM buchungen WHERE storno_von = ?', m.gebuehr_buchung_id)) stornieren(m.gebuehr_buchung_id);
      db.prepare('DELETE FROM mahnungen WHERE id = ?').run(m.id);
      return m.dokument_id;
    }),

    mahnungen: (kontoId) => all('SELECT * FROM mahnungen WHERE konto_id = ? ORDER BY datum DESC', kontoId),

    zweiMieten: (vertragId, op, t) => zweiMieten(vertragId, op, t),
    verzugszinsen: (kontoId, stichtag) => verzugszinsen(kontoId, stichtag),
    basiszinsen: () => ({ tabelle: bz.tabelle(eigeneBasiszinsen()).map(([ab, satz]) => ({ ab, satz })), eigene: eigeneBasiszinsen(), fehlt: bz.fehltAktuell(ortszeit.heute(), eigeneBasiszinsen()) }),
    // What a payment was meant for (§ 366 Abs. 1 BGB): [{ posten_id, betrag_ct }] replaces the earlier purpose; an
    // empty list returns the payment to the statutory order.
    zahlungZuordnen: (zahlungId, liste = []) => tx(() => zahlungZuordnen(zahlungId, liste)),
    zahlungZuordnung: (zahlungId) => {
      const z = get(`SELECT b.*, k.id AS konto_id FROM buchungen b JOIN konten k ON k.id = b.haben_id AND k.klasse = 'person' WHERE b.id = ?`, zahlungId);
      if (!z) return null;
      return { zahlung: z, posten: all(`SELECT b.id, b.datum, b.monat, b.text, b.betrag_ct, z.betrag_ct AS zugeordnet_ct FROM buchungen b
          LEFT JOIN zahlung_zuordnung z ON z.posten_id = b.id AND z.zahlung_id = ?2 JOIN konten g ON g.id = b.haben_id
        WHERE b.soll_id = ?1 AND g.klasse <> 'geld' ORDER BY b.datum DESC, b.id DESC LIMIT 60`, z.konto_id, zahlungId) };
    },

    // Dunning work list: an account can be with the lawyer, set aside until a day, or get a later payment date. Such
    // accounts stay out of the dunning run and out of the cockpit's arrears hints until that day (the lawyer: until
    // the status is cleared).
    mahnStatusSetzen: (kontoId, { status = null, bis = null, notiz = null } = {}) => {
      if (status && !['anwalt', 'zurueckgestellt', 'zahlungsziel'].includes(status)) throw new Error('Unbekannter Mahnstatus.');
      if ((status === 'zurueckgestellt' || status === 'zahlungsziel') && !bis) throw new Error('Bitte das Datum angeben, bis wann.');
      const k = get('SELECT id FROM konten WHERE id = ? AND klasse = ?', kontoId, 'person');
      if (!k) throw new Error('Das Konto gibt es nicht.');
      db.prepare('UPDATE konten SET mahn_status = ?, mahn_bis = ?, mahn_notiz = ? WHERE id = ?').run(status, status === 'anwalt' ? null : bis, status ? notiz : null, kontoId);
    },

    anpassungen: (typ, vertragId) => all('SELECT * FROM anpassungen WHERE vertrag_typ = ? AND vertrag_id = ? ORDER BY gueltig_ab', typ, vertragId),

    zaehler: (objektId) => all(`SELECT z.*, e.nr AS einheit_nr, e.bezeichnung AS einheit_bez,
        (SELECT stand FROM zaehlerstaende s WHERE s.zaehler_id = z.id ORDER BY datum DESC LIMIT 1) AS letzter_stand,
        (SELECT datum FROM zaehlerstaende s WHERE s.zaehler_id = z.id ORDER BY datum DESC LIMIT 1) AS letztes_datum
      FROM zaehler z LEFT JOIN einheiten e ON e.id = z.einheit_id WHERE z.objekt_id = ? ORDER BY z.art, e.nr, z.nummer`, objektId),

    zaehlerstaende: (zaehlerId) => all('SELECT * FROM zaehlerstaende WHERE zaehler_id = ? ORDER BY datum DESC', zaehlerId),

    // Saves many readings at once (reading day for the whole house); fotos: meter id → document of the photo taken.
    ablesung: (datum, werte, fotos = {}) => tx(() => {
      const st = db.prepare(`INSERT INTO zaehlerstaende (zaehler_id, datum, stand, dokument_id) VALUES (?, ?, ?, ?)
        ON CONFLICT (zaehler_id, datum) DO UPDATE SET stand = excluded.stand, dokument_id = coalesce(excluded.dokument_id, dokument_id)`);
      for (const [id, stand] of Object.entries(werte)) if (stand != null && stand !== '') st.run(Number(id), datum, Number(stand), fotos[id] ?? null);
    }),

    // Suggests a counter account for each bank transaction: returned debits, open invoices, learned rules, then the payer's IBAN.
    schonGebucht,
    rechnungGebucht,

    bankVorschlaege: (objektId, umsaetze) => {
      const regeln = all('SELECT * FROM bankregeln WHERE objekt_id = ? ORDER BY length(muster) DESC', objektId);
      const personKonten = all(`SELECT k.id, k.vertrag_typ, k.vertrag_id, k.bezeichnung, p.iban, p.nachname, v.ende FROM konten k
        JOIN (SELECT 'miete' AS t, id, person_id, ende FROM mietverhaeltnisse UNION ALL SELECT 'weg', id, person_id, ende FROM eigentum) v
          ON v.t = k.vertrag_typ AND v.id = k.vertrag_id
        JOIN personen p ON p.id = v.person_id WHERE k.objekt_id = ? ORDER BY (v.ende IS NULL OR v.ende = '') DESC`, objektId);
      // Open invoices of this object (documents) and of projects linked to it.
      const rechnungen = all(`SELECT id, titel, absender, betrag_ct, iban, rechnungsnr, vorgang_id FROM dokumente
        WHERE objekt_id = ? AND typ = 'Rechnung' AND (buchung_id IS NULL OR NOT ${GILT('buchung_id')}) AND betrag_ct > 0 AND status <> 'papierkorb'`, objektId);
      const projektRechnungen = all(`SELECT pp.id, pp.titel, pp.firma, pp.betrag_ct, p.kosten_konto_id, p.titel AS projekt FROM projektposten pp
        JOIN projekte p ON p.id = pp.projekt_id WHERE p.objekt_id = ? AND pp.art = 'rechnung' AND pp.buchung_id IS NULL AND pp.status <> 'bezahlt'`, objektId);
      // Bookings made by hand on a bank account that no statement has shown yet (F-113): a line that fits one confirms it
      // instead of booking the payment again. A split counts as one payment.
      const vonHand = all(`SELECT coalesce(b.gruppe, b.id) AS id, min(b.datum) AS datum, sum(CASE WHEN g.klasse = 'geld' THEN b.betrag_ct ELSE -b.betrag_ct END) AS betrag_ct,
          group_concat(DISTINCT CASE WHEN g.klasse = 'geld' THEN h.id ELSE g.id END) AS gegen, max(b.text) AS text, d.id AS dokument_id,
          coalesce(d.absender, (SELECT pp.firma FROM projektposten pp WHERE pp.buchung_id = coalesce(b.gruppe, b.id) LIMIT 1)) AS absender, d.rechnungsnr, d.iban
        FROM buchungen b JOIN konten g ON g.id = b.soll_id JOIN konten h ON h.id = b.haben_id LEFT JOIN dokumente d ON d.buchung_id = coalesce(b.gruppe, b.id) AND d.status <> 'papierkorb'
        WHERE b.objekt_id = ? AND b.art NOT IN ('bank', 'storno') AND (g.klasse = 'geld') <> (h.klasse = 'geld')
          AND CASE WHEN g.klasse = 'geld' THEN g.kategorie ELSE h.kategorie END IS NOT 'kasse' AND ${ZAHLWEG('coalesce(b.gruppe, b.id)')} = 'hand'
        GROUP BY coalesce(b.gruppe, b.id), d.id`, objektId);
      const bestaetigtSchon = new Set();
      // Who pays for whom: the payers kept with an account, and the rules learned by name before there were payers (E-26).
      const personIds = new Set(personKonten.map((k) => k.id));
      const personRegeln = regeln.filter((x) => personIds.has(x.konto_id));
      const zahler = [...all('SELECT z.* FROM zahler z JOIN konten k ON k.id = z.konto_id WHERE k.objekt_id = ?', objektId),
        ...personRegeln.map((x) => ({ konto_id: x.konto_id, iban: null, name: x.muster, kennung: null }))];
      const norm = (s) => (s ?? '').replace(/\s/g, '').toUpperCase();
      // The bank's charge for a returned debit is a cost of its own, not another returned debit.
      const RUECKGEBUEHR = /(entgelt|geb(ü|ue)hr|spesen|kosten|preis).{0,40}(r(ü|ue)ck|retoure)|(r(ü|ue)ck|retoure).{0,40}(entgelt|geb(ü|ue)hr|spesen|preis)/i;
      const istRueckgebuehr = (u) => u.betrag_ct < 0 && u.betrag_ct >= -RUECKGEBUEHR_MAX && RUECKGEBUEHR.test(`${u.name} ${u.zweck}`);
      const RUECKLAST = /r(ü|ue|u)ck(lastschrift|buchung|ueberweisung|überweisung)|retoure|r-transaktion|(^|\W)(AC04|AC06|AM04|MD01|MD06|MS02|MS03)(\W|$)/i;
      // The same transaction from another source (CAMT file, then FinTS, MT940, CSV) carries another reference: a bank
      // booking of another source with the same amount and direction within two days is probably it. Each booking
      // matches one line only, so two equal payments on one day still need two bookings.
      const vergeben = new Set();
      const vergebenDauer = new Set();
      const quelle = (ref) => String(ref ?? '').split(':')[0];
      const QUELLEN = { camt: 'CAMT-Datei', mt940: 'MT940-Datei', csv: 'CSV-Datei', fints: 'Online-Abruf' };
      const aehnlich = (u) => all(`SELECT b.id, b.datum, b.import_ref FROM buchungen b JOIN konten g ON g.id = ${u.betrag_ct > 0 ? 'b.soll_id' : 'b.haben_id'}
          WHERE b.objekt_id = ? AND b.art = 'bank' AND g.klasse = 'geld' AND b.betrag_ct = ? AND b.import_ref IS NOT NULL
            AND b.datum BETWEEN date(?, '-2 days') AND date(?, '+2 days') ORDER BY abs(julianday(b.datum) - julianday(?))`,
        objektId, Math.abs(u.betrag_ct), u.datum, u.datum, u.datum).find((b) => quelle(b.import_ref) !== quelle(u.ref) && !vergeben.has(b.id));
      // Traffic light for each line: green = sure (IBAN or a learned rule and the amount fit, or a recognised invoice),
      // yellow = a proposal to check, red = nothing found or probably a duplicate. Only green lines are booked in one go.
      const ampel = (r, farbe, grund) => {
        if (r.doppelt) return { ...r, ampel: 'grau', grund: 'bereits gebucht' };
        if (r.vermutlich_doppelt) return { ...r, ampel: 'rot', grund: r.vermutlich_doppelt };
        return { ...r, ampel: farbe, grund };
      };
      const vorschlagen = ({ bestaetigt_id: _, ...u }) => {
        const doppelt = schonGebucht(u.ref);
        const gleich = doppelt ? null : aehnlich(u);
        if (gleich) vergeben.add(gleich.id);
        const text = `${u.name ?? ''} ${u.zweck ?? ''} ${u.iban ?? ''}`.toLowerCase();
        const r = { ...u, konto_id: null, doppelt, hinweis: null, ruecklast: false, dokument_id: null, projektposten_id: null,
          vermutlich_doppelt: gleich ? `Vermutlich schon gebucht: gleicher Betrag am ${gleich.datum.split('-').reverse().join('.')} aus ${QUELLEN[quelle(gleich.import_ref)] ?? 'einem anderen Import'}` : null };
        if (istRueckgebuehr(u)) {
          r.konto_id = kontoKat(objektId, 'bank', 'kosten')?.id ?? null;
          r.rueckgebuehr = true;
          return ampel(r, r.konto_id ? 'gelb' : 'rot', 'Bankgebühr für eine Rücklastschrift');
        }
        // A returned direct debit re-opens the tenant's or owner's charge: book it back onto their account.
        if (u.betrag_ct < 0 && RUECKLAST.test(`${u.name} ${u.zweck}`)) {
          const k = (u.iban && personKonten.find((p) => norm(p.iban) && norm(p.iban) === norm(u.iban))) ||
            personKonten.find((p) => zahlerModul.wortIn(`${u.name} ${u.zweck}`, p.nachname));
          r.ruecklast = true;
          r.konto_id = k?.id ?? null;
          r.hinweis = k ? `Rücklastschrift – wird ${k.bezeichnung} wieder belastet` : 'Rücklastschrift – Person bitte wählen';
          // The bank took its charge together with the payment: the payment goes back to the account, the charge is a cost.
          const mehr = k && !r.doppelt ? -u.betrag_ct - (get(`SELECT b.betrag_ct FROM buchungen b JOIN konten g ON g.id = b.soll_id WHERE b.haben_id = ?1 AND g.klasse = 'geld'
            AND b.datum BETWEEN date(?2, '-70 days') AND ?2 AND b.betrag_ct BETWEEN ?3 - ${RUECKGEBUEHR_MAX} AND ?3 ORDER BY b.betrag_ct = ?3 DESC, b.datum DESC LIMIT 1`, k.id, u.datum, -u.betrag_ct)?.betrag_ct ?? -u.betrag_ct) : 0;
          const bankkosten = mehr > 0 ? kontoKat(objektId, 'bank', 'kosten')?.id : null;
          if (bankkosten) {
            r.teile = [{ konto_id: k.id, betrag_ct: -u.betrag_ct - mehr }, { konto_id: bankkosten, betrag_ct: mehr }];
            r.gebuehr_ct = mehr;
          }
          return ampel(r, k ? 'gelb' : 'rot', 'Rücklastschrift – immer selbst prüfen');
        }
        let skonto = null;
        if (u.betrag_ct < 0) {
          const betrag = -u.betrag_ct;
          const re = rechnungen.find((d) => d.betrag_ct === betrag && ((d.iban && norm(d.iban) === norm(u.iban)) ||
            (d.rechnungsnr && text.includes(d.rechnungsnr.toLowerCase())) || (d.absender && text.includes(d.absender.toLowerCase().split(' ')[0]))))
            // Less than the invoice by up to 5 % with its number in the purpose: a cash discount (F-116).
            ?? (skonto = rechnungen.find((d) => betrag < d.betrag_ct && betrag >= d.betrag_ct * 0.95 && d.rechnungsnr?.length > 2 && text.includes(d.rechnungsnr.toLowerCase())));
          if (re) {
            r.dokument_id = re.id;
            r.konto_id = get(`SELECT b.soll_id FROM dokumente d JOIN buchungen b ON b.id = d.buchung_id
              WHERE d.objekt_id = ? AND d.absender = ? ORDER BY d.id DESC LIMIT 1`, objektId, re.absender)?.soll_id ?? null;
            r.hinweis = `Rechnung erkannt: ${re.absender ?? re.titel}${re.rechnungsnr ? ` (${re.rechnungsnr})` : ''}${skonto ? ` – ${((re.betrag_ct - betrag) / 100).toFixed(2).replace('.', ',')} € weniger gezahlt (Skonto?)` : ''}${r.konto_id ? '' : ' – Kostenart wählen'}`;
          } else {
            const pr = projektRechnungen.find((x) => x.betrag_ct === betrag && (!x.firma || text.includes(x.firma.toLowerCase().split(' ')[0])));
            if (pr) {
              r.projektposten_id = pr.id;
              r.konto_id = pr.kosten_konto_id;
              r.hinweis = `Projektrechnung erkannt: ${pr.projekt} – ${pr.firma ?? ''} ${pr.titel}`;
            }
          }
        }
        // A rule may name a cost or income account; rules that name a person count as payers (above), except a learned split.
        const aufgeteilt = personRegeln.find((x) => x.aufteilung && text.includes(x.muster.toLowerCase()) && !zahlerModul.istSammelzahler(u.name)
          && !personKonten.some((k) => k.id !== x.konto_id && !x.aufteilung.includes(`"konto_id":${k.id},`) && zahlerModul.wortIn(u.zweck, k.nachname)));
        const regel = aufgeteilt ?? regeln.find((x) => !personIds.has(x.konto_id) && text.includes(x.muster.toLowerCase()));
        // An expected recurring expense: same amount within ten days of its day; sure when the payee fits too.
        if (u.betrag_ct < 0 && !r.dokument_id && !r.projektposten_id) {
          const d = all(`SELECT d.*, p.iban, p.nachname, p.firma FROM dauerausgaben d LEFT JOIN personen p ON p.id = d.person_id
            WHERE d.objekt_id = ? AND d.aktiv = 1 AND d.buchen = 0 AND d.betrag_ct = ? AND abs(julianday(d.naechste) - julianday(?)) <= 10`, objektId, -u.betrag_ct, u.datum)
            .find((x) => !vergebenDauer.has(x.id));
          if (d) {
            vergebenDauer.add(d.id);
            r.konto_id = d.kosten_konto_id;
            r.dauerausgabe_id = d.id;
            r.hinweis = `Erwartete Ausgabe: ${d.bezeichnung} (fällig ${d.naechste.split('-').reverse().join('.')})`;
            const empf = (d.iban && u.iban && norm(d.iban) === norm(u.iban)) || [d.firma, d.nachname, d.bezeichnung].some((n) => n && text.includes(String(n).toLowerCase().split(' ')[0]));
            return ampel(r, empf ? 'gruen' : 'gelb', empf ? 'Wiederkehrende Ausgabe: Betrag, Tag und Empfänger passen' : 'Betrag und Tag passen zu einer wiederkehrenden Ausgabe – Empfänger prüfen');
          }
        }
        if (r.dokument_id || r.projektposten_id) {
          r.konto_id ??= regel?.konto_id ?? null;
          if (skonto) return ampel(r, 'gelb', 'Rechnung erkannt, Betrag weicht ab – Skonto?');
          return ampel(r, r.konto_id ? 'gruen' : 'gelb', r.konto_id ? 'Rechnung mit Betrag erkannt' : 'Rechnung erkannt, Kostenart fehlt');
        }
        const wahl = zahlerModul.bestimmen(u, personKonten, u.betrag_ct > 0 ? zahler : []);
        const perName = !wahl && u.betrag_ct > 0 ? personKonten.find((k) => zahlerModul.wortIn(u.zweck, k.nachname)) ?? personKonten.find((k) => zahlerModul.wortIn(u.name, k.nachname)) : null;
        const monatVon = (x) => { const b = betraege(x.vertrag_typ, x.vertrag_id, u.datum);
          return x.vertrag_typ === 'weg' ? (b.hausgeld_ct ?? 0) + (b.ruecklage_ct ?? 0) : (b.kaltmiete_ct ?? 0) + (b.bk_vz_ct ?? 0) + (b.hk_vz_ct ?? 0) + (b.sonstiges_ct ?? 0); };
        // Learned for another account (a deposit, say), but the payer is a known tenant whose rent this is: the rent wins.
        const mieter = wahl?.konto_id ? personKonten.find((k) => k.id === wahl.konto_id) : null;
        const istMiete = mieter && u.betrag_ct > 0 && u.betrag_ct === monatVon(mieter);
        r.konto_id = (istMiete && !regel?.aufteilung ? mieter.id : null) ?? regel?.konto_id ?? wahl?.konto_id ?? perName?.id ?? null;
        if (!r.konto_id) return ampel(r, 'rot', wahl?.grund ?? 'Kein Gegenkonto erkannt');
        // A learned split (bank rule): applied when the amount is the same as then.
        if (regel?.aufteilung) {
          let t = []; try { t = JSON.parse(regel.aufteilung); } catch { t = []; }
          if (t.length > 1 && t.reduce((s, x) => s + x.betrag_ct, 0) === Math.abs(u.betrag_ct)) {
            r.teile = t;
            return ampel(r, 'gruen', `Gelernte Aufteilung „${regel.muster}“ auf ${t.length} Konten`);
          }
        }
        // One transfer for several current contracts of the same payer (flat and garage, two flats): split when it is
        // exactly their monthly amounts together.
        if (u.betrag_ct > 0 && u.iban && !regel && wahl?.wer === 'IBAN' && wahl.sicher) {
          const alle = personKonten.filter((x) => norm(x.iban) && norm(x.iban) === norm(u.iban) && (!x.ende || x.ende >= u.datum));
          const teile = alle.map((x) => ({ konto_id: x.id, betrag_ct: monatVon(x) })).filter((x) => x.betrag_ct > 0);
          if (teile.length > 1 && teile.reduce((s, x) => s + x.betrag_ct, 0) === u.betrag_ct) {
            r.teile = teile;
            r.konto_id = teile[0].konto_id;
            r.hinweis = `Aufgeteilt: ${alle.filter((x) => teile.some((t) => t.konto_id === x.id)).map((x) => x.bezeichnung).join(' + ')}`;
            return ampel(r, 'gruen', `IBAN passt, Betrag = Monatsbeträge von ${teile.length} Verträgen`);
          }
        }
        const k = personKonten.find((x) => x.id === r.konto_id);
        if (!k) return ampel(r, mieter ? 'gelb' : 'gruen', mieter ? `Gelernt für ein anderes Konto („${regel.muster}“), der Absender zahlt aber auch für ${mieter.bezeichnung} – bitte prüfen` : `Gelernte Zuordnung „${regel.muster}“`);
        // A tenant's or owner's payment is sure when it matches what they owe: the monthly amount or the open amount.
        const b = betraege(k.vertrag_typ, k.vertrag_id, u.datum);
        const monat = k.vertrag_typ === 'weg' ? (b.hausgeld_ct ?? 0) + (b.ruecklage_ct ?? 0) : (b.kaltmiete_ct ?? 0) + (b.bk_vz_ct ?? 0) + (b.hk_vz_ct ?? 0) + (b.sonstiges_ct ?? 0);
        const op = offenePostenKonto(k.id, u.datum);
        const offen = Math.max(0, op.summe_ct);
        // A stated purpose (§ 366 Abs. 1 BGB): the operating-cost back payment of a year, or a named month.
        const zweckText = `${u.zweck ?? ''}`.toLowerCase();
        const jahr = zweckText.match(/\b(20\d\d)\b/)?.[1];
        const monatsAngabe = zweckText.match(/\b(0?[1-9]|1[0-2])[./](20\d\d)\b/);
        let ziel = null;
        if (jahr && /nachzahl|abrechnung|nebenkosten|betriebskosten|\bnk\b|\bbk\b|hausgeld.?abrechnung|abrechnungsspitze/.test(zweckText))
          ziel = op.offen.find((o) => !o.monat && o.text.includes(jahr) && /Nachzahlung|Abrechnung/.test(o.text));
        else if (monatsAngabe) ziel = op.offen.find((o) => o.monat === `${monatsAngabe[2]}-${monatsAngabe[1].padStart(2, '0')}`);
        if (ziel && u.betrag_ct > 0) {
          r.zuordnung = [{ posten_id: ziel.id, betrag_ct: Math.min(u.betrag_ct, ziel.offen_ct) }];
          r.hinweis = `Zweck laut Überweisung: ${ziel.text} – wird zuerst damit verrechnet (§ 366 BGB)`;
        }
        const passt = u.betrag_ct > 0 && (u.betrag_ct === monat || u.betrag_ct === offen || (ziel && u.betrag_ct === ziel.offen_ct));
        const gewaehlt = wahl?.konto_id === k.id ? wahl : null;
        const wer = gewaehlt ? gewaehlt.wer : regel?.konto_id === k.id ? 'gelernte Zuordnung' : 'Name';
        if (gewaehlt && !gewaehlt.sicher) return ampel(r, 'gelb', gewaehlt.grund);
        if (wer !== 'Name' && passt) return ampel(r, 'gruen', `${wer} und Betrag passen`);
        return ampel(r, 'gelb', wer === 'Name' ? 'Nur über den Namen erkannt – bitte prüfen' : `${wer} passt, Betrag weicht ab (fällig ${(monat / 100).toFixed(2).replace('.', ',')} €)`);
      };
      // Booked by hand already? The same amount and direction, near its day, and the invoice or the other account fits.
      const vonHandBestaetigen = (r) => {
        if (r.doppelt || r.vermutlich_doppelt || r.ruecklast) return r;
        const text = `${r.name ?? ''} ${r.zweck ?? ''}`.toLowerCase();
        const nr = (x) => !!x?.rechnungsnr && x.rechnungsnr.length > 2 && text.includes(x.rechnungsnr.toLowerCase());
        if (r.dokument_id && nr(rechnungen.find((d) => d.id === r.dokument_id))) return r;
        const kandidaten = vonHand.filter((b) => b.betrag_ct === r.betrag_ct && !bestaetigtSchon.has(b.id)).map((b) => {
          const tage = tageZwischen(b.datum, r.datum);
          const wort = String(b.absender ?? '').toLowerCase().split(' ')[0];
          const rechnung = nr(b) || (b.iban && r.iban && norm(b.iban) === norm(r.iban)) || (wort.length > 2 && text.includes(wort));
          const name = String(r.name ?? '').toLowerCase().split(/[ ,]/)[0];
          const wie = rechnung && tage >= -10 && tage <= 60 ? 'rechnung' : Math.abs(tage) > 10 ? null
            : r.konto_id && !r.teile && b.gegen === String(r.konto_id) ? 'konto' : name.length > 3 && String(b.text ?? '').toLowerCase().includes(name) ? 'name' : null;
          return { b, wie, rang: (nr(b) ? 0 : 1000) + ({ rechnung: 0, konto: 100, name: 200 }[wie] ?? 0) + Math.abs(tage) };
        }).filter((x) => x.wie).sort((x, y) => x.rang - y.rang);
        if (!kandidaten.length) return r;
        const { b, wie } = kandidaten[0];
        bestaetigtSchon.add(b.id);
        const am = b.datum.split('-').reverse().join('.');
        const jahr = b.datum.slice(0, 4) !== r.datum.slice(0, 4);
        const { zuordnung, teile, dauerausgabe_id, ...rest } = r;
        return { ...rest, konto_id: Number(b.gegen.split(',')[0]), dokument_id: null, projektposten_id: null, bestaetigt_id: b.id,
          hinweis: `Schon von Hand gebucht am ${am} – wird bestätigt, nicht noch einmal gebucht${jahr ? '. Gezahlt wurde in einem anderen Jahr: Datum der Buchung prüfen' : ''}`,
          ampel: jahr || wie === 'name' ? 'gelb' : 'gruen', grund: jahr ? 'Buchung und Zahlung liegen in verschiedenen Jahren' : `Buchung vom ${am} über denselben Betrag` };
      };
      const zeilen = umsaetze.map((u) => vonHandBestaetigen(vorschlagen(u)));
      // The bank's charge as a line of its own belongs to the returned debit of the same days (one each).
      const gebuehren = zeilen.filter((x) => x.rueckgebuehr && !x.doppelt);
      for (const x of zeilen) if (x.ruecklast && !x.gebuehr_ct && !x.doppelt) {
        const i = gebuehren.findIndex((g) => Math.abs(tageZwischen(x.datum, g.datum)) <= 3);
        if (i >= 0) x.gebuehr_ct = -gebuehren.splice(i, 1)[0].betrag_ct;
      }
      return zeilen;
    },

    bankBuchen: (objektId, geldKontoId, zeilen, lernen) => tx(() => {
      let n = 0;
      for (const z of zeilen) {
        if (schonGebucht(z.ref)) continue;
        // Booked by hand before: the statement confirms that booking (F-113).
        if (z.bestaetigt_id) {
          const b = get(`SELECT b.id, b.objekt_id, sum(CASE WHEN x.soll_id = ?2 THEN x.betrag_ct WHEN x.haben_id = ?2 THEN -x.betrag_ct ELSE 0 END) AS betrag_ct, ${ZAHLWEG('b.id')} AS zahlweg
            FROM buchungen b JOIN buchungen x ON coalesce(x.gruppe, x.id) = b.id WHERE b.id = ?1 GROUP BY b.id`, z.bestaetigt_id, geldKontoId);
          const zeile = `„${[z.name, z.zweck].filter(Boolean).join(' – ').slice(0, 40)}“`;
          if (!b || b.objekt_id !== Number(objektId) || b.zahlweg !== 'hand') throw new Error(`Die Buchung zu ${zeile} gibt es so nicht mehr. Bitte die Vorschläge neu laden.`);
          if (b.betrag_ct !== z.betrag_ct) throw new Error(`Die von Hand gebuchte Zahlung zu ${zeile} hat einen anderen Betrag oder läuft über ein anderes Geldkonto. Bitte dort prüfen.`);
          db.prepare('INSERT INTO bankbelege (buchung_id, ref, datum) VALUES (?, ?, ?) ON CONFLICT (ref) DO UPDATE SET buchung_id = excluded.buchung_id, datum = excluded.datum').run(b.id, z.ref, z.datum);
          db.prepare('DELETE FROM bank_umsaetze WHERE ref = ?').run(z.ref);
          n++;
          continue;
        }
        if (!z.konto_id) continue;
        const ein = z.betrag_ct > 0;
        const text = `${z.ruecklast ? 'Rücklastschrift: ' : ''}${[z.name, z.zweck].filter(Boolean).join(' – ')}`.slice(0, 300);
        // Split over several accounts (contracts or cost types): one booking with a posting per part.
        const teile = (z.teile ?? []).map((t) => ({ konto_id: Number(t.konto_id), betrag_ct: Math.round(Number(t.betrag_ct)) })).filter((t) => t.konto_id && t.betrag_ct > 0);
        if (teile.length > 1 && teile.reduce((s, t) => s + t.betrag_ct, 0) !== Math.abs(z.betrag_ct)) throw new Error(`Die Aufteilung von „${text.slice(0, 40)}“ ergibt nicht den Betrag der Zahlung.`);
        const id = teile.length > 1
          ? buchen({ objekt_id: objektId, datum: z.datum, text, art: 'bank', import_ref: z.ref,
            positionen: teile.map((t) => (ein ? { soll_id: geldKontoId, haben_id: t.konto_id, betrag_ct: t.betrag_ct } : { soll_id: t.konto_id, haben_id: geldKontoId, betrag_ct: t.betrag_ct })) }, true)
          // A recognised invoice: with its number, unit, labour share (§ 35a) and input tax, as when booked from the invoice (F-115).
          : z.beleg ? buchen({ objekt_id: objektId, datum: z.datum, text, art: 'bank', import_ref: z.ref, beleg: z.beleg.nr, einheit_id: z.beleg.einheit_id,
            positionen: z.beleg.positionen.map((p) => ({ soll_id: p.konto_id, haben_id: geldKontoId, betrag_ct: p.betrag_ct, p35a_ct: p.p35a_ct })) }, true)
          : Number(db.prepare(`INSERT INTO buchungen (objekt_id, datum, text, betrag_ct, soll_id, haben_id, art, import_ref)
          VALUES (?, ?, ?, ?, ?, ?, 'bank', ?)`).run(objektId, z.datum, text,
          Math.abs(z.betrag_ct), ein ? geldKontoId : z.konto_id, ein ? z.konto_id : geldKontoId, z.ref).lastInsertRowid);
        if (teile.length < 2 && !z.beleg) pruefungOeffnen(id);
        n++;
        db.prepare('DELETE FROM bank_umsaetze WHERE ref = ?').run(z.ref);
        // Passed on only when asked for: a claim like a dunning fee, so it counts neither as rent nor for interest.
        if (z.ruecklast && z.gebuehr_an && z.gebuehr_ct > 0) {
          const ertrag = kontoKat(objektId, 'mahngebuehr');
          if (z.gebuehr_ct > RUECKGEBUEHR_MAX) throw new Error('Die Gebühr der Rücklastschrift ist zu hoch – bitte prüfen.');
          if (ertrag && get(`SELECT 1 FROM konten WHERE id = ? AND klasse = 'person'`, z.konto_id)) db.prepare(`INSERT INTO buchungen (objekt_id, datum, text, betrag_ct, soll_id, haben_id, art)
            VALUES (?, ?, 'Bankgebühr Rücklastschrift', ?, ?, ?, 'mahngebuehr')`).run(objektId, z.datum, Math.round(z.gebuehr_ct), z.konto_id, ertrag.id);
        }
        if (ein && z.zuordnung?.length && teile.length < 2) zahlungZuordnen(id, z.zuordnung);
        // A recurring expense paid: linked, and its next day moves on.
        if (z.dauerausgabe_id) {
          const d = get('SELECT * FROM dauerausgaben WHERE id = ? AND objekt_id = ?', z.dauerausgabe_id, objektId);
          if (d) {
            db.prepare('UPDATE buchungen SET dauerausgabe_id = ? WHERE id = ?').run(d.id, id);
            if (z.datum >= new Date(Date.parse(d.naechste) - 10 * 864e5).toISOString().slice(0, 10)) db.prepare('UPDATE dauerausgaben SET naechste = ? WHERE id = ?').run(dauerWeiter(d.naechste, d.intervall_monate, d.tag), d.id);
          }
        }
        if (z.dokument_id || z.projektposten_id) rechnungGebucht(id, z.datum, z);
        // A returned debit gets a case so the follow-up (contact, fee, new debit) is not forgotten.
        if (z.ruecklast) db.prepare(`INSERT INTO vorgaenge (objekt_id, titel, kategorie, status, prioritaet, faellig, beschreibung)
          VALUES (?, ?, 'Mieteranfrage', 'offen', 1, date('now', 'localtime', '+3 days'), ?)`).run(objektId,
          `Rücklastschrift ${get('SELECT bezeichnung FROM konten WHERE id = ?', z.konto_id)?.bezeichnung ?? ''}`,
          `Rücklastschrift über ${(Math.abs(z.betrag_ct) / 100).toFixed(2).replace('.', ',')} € am ${z.datum}. ${z.zweck ?? ''}\nBitte Kontakt aufnehmen; Bankgebühren können weiterberechnet werden.`);
        const person = teile.length < 2 && ein ? get(`SELECT k.id, p.iban FROM konten k JOIN (SELECT 'miete' AS t, id, person_id FROM mietverhaeltnisse UNION ALL SELECT 'weg', id, person_id FROM eigentum) v
          ON v.t = k.vertrag_typ AND v.id = k.vertrag_id JOIN personen p ON p.id = v.person_id WHERE k.id = ?`, z.konto_id) : null;
        const gleicheIban = person?.iban && z.iban && person.iban.replace(/\s/g, '').toUpperCase() === z.iban.replace(/\s/g, '').toUpperCase();
        if (lernen && z.muster && person && !gleicheIban) zahlerModul.merken({ db, all }, person.id, z);
        else if (lernen && z.muster && !person && !z.ruecklast && !z.dokument_id) db.prepare(`INSERT INTO bankregeln (objekt_id, muster, konto_id, aufteilung) VALUES (?, ?, ?, ?)
          ON CONFLICT (objekt_id, muster) DO UPDATE SET konto_id = excluded.konto_id, aufteilung = excluded.aufteilung`).run(objektId, z.muster, teile[0]?.konto_id ?? z.konto_id, teile.length > 1 ? JSON.stringify(teile) : null);
      }
      return n;
    }),

    bankregeln: (objektId) => all(`SELECT r.*, k.nr, k.bezeichnung FROM bankregeln r JOIN konten k ON k.id = r.konto_id
      WHERE r.objekt_id = ? ORDER BY r.muster`, objektId),

    // Direct-debit candidates: open charges of contracts that pay by SEPA mandate.
    lastschriften: (objektId, stichtag, typen = ['miete', 'weg']) => {
      const out = [];
      for (const typ of typen) {
        for (const v of all(`SELECT v.*, p.vorname, p.nachname, p.firma, p.iban, p.bic, p.kontoinhaber, e.bezeichnung AS einheit
          FROM ${vertragTabelle(typ)} v JOIN personen p ON p.id = v.person_id JOIN einheiten e ON e.id = v.einheit_id
          WHERE e.objekt_id = ? AND v.lastschrift = 1 AND ${aktuell('v')}`, objektId)) {
          const k = kontoVon(typ, v.id);
          if (!k) continue;
          const op = offenePostenKonto(k.id, stichtag);
          if (op.summe_ct > 0) out.push({ typ, vertrag: v, konto_id: k.id, betrag_ct: op.summe_ct });
        }
      }
      return out;
    },
  };
};

function prevDay(iso) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

module.exports.STANDARDKONTEN = STANDARDKONTEN;
module.exports.USTKONTEN = USTKONTEN;
module.exports.tageImMonat = tageImMonat;
module.exports.tageZwischen = tageZwischen;
module.exports.monatsliste = monatsliste;
module.exports.selbstSql = selbstSql;
module.exports.nkFaellig = nkFaellig;
module.exports.nkFrist = nkFrist;
module.exports.nkEinwandBis = nkEinwandBis;
module.exports.nkOhneZugang = nkOhneZugang;
module.exports.einheitVonSql = einheitVonSql;
