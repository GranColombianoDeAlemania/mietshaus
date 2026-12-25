// Limitation periods, so that no claim lapses unnoticed (E-24).
// – Rent, house money and back payments: three years from the end of the year they fell due (§§ 195, 199 Abs. 1 BGB).
// – Damage to the flat: six months from the day the landlord got it back (§ 548 Abs. 1 BGB).
// Both are the earliest day a claim can lapse: negotiations, a suit or a served payment order suspend the period (§§ 203,
// 204 BGB), an instalment or another acknowledgement starts it anew (§ 212 BGB). The app does not know of these, so it
// warns rather too early. Nothing is written off or taken out of the open items.
const ortszeit = require('./zeit.cjs');

const VORLAUF_MONAT = 10; // arrears: warn from October of the last year
const VORLAUF_TAGE = 60; // damage: warn two months ahead

const regelmaessig = (faellig) => `${Number(faellig.slice(0, 4)) + 3}-12-31`;

// The day with the same number six months later; missing there (31 August → February), the last day of that month (§ 188 BGB).
function rueckgabeFrist(rueckgabe) {
  const [j, m, t] = rueckgabe.slice(0, 10).split('-').map(Number);
  const letzter = new Date(Date.UTC(j, m + 6, 0)).getUTCDate();
  const ziel = new Date(Date.UTC(j, m - 1 + 6, Math.min(t, letzter)));
  return ziel.toISOString().slice(0, 10);
}

// What lapses at the end of the current year, from October on; op: the open items of an account (offenePostenKonto).
function verjaehrungDroht(op, stichtag) {
  const jahr = Number(stichtag.slice(0, 4));
  if (Number(stichtag.slice(5, 7)) < VORLAUF_MONAT) return null;
  const am = `${jahr}-12-31`;
  const posten = op.offen.filter((o) => o.verjaehrt_am === am);
  const betrag_ct = Math.min(posten.reduce((s, o) => s + o.offen_ct, 0), op.summe_ct);
  return betrag_ct > 0 ? { betrag_ct, am, jahr: jahr - 3, posten } : null;
}

module.exports = function verjaehrung({ all, get, wl, PERSON_NAME }) {
  // The flat came back on the day of the finished move-out protocol; without one, the end of the contract is assumed.
  function frist(v) {
    const fertig = get(`SELECT datum, raeume FROM uebergaben WHERE vertrag_id = ? AND art = 'auszug' AND abgeschlossen = 1 ORDER BY datum DESC, id DESC LIMIT 1`, v.id);
    const rueckgabe = fertig?.datum || v.ende;
    if (!rueckgabe) return null;
    const protokoll = fertig ?? get(`SELECT raeume FROM uebergaben WHERE vertrag_id = ? AND art = 'auszug' ORDER BY datum DESC, id DESC LIMIT 1`, v.id);
    let raeume = [];
    try { raeume = JSON.parse(protokoll?.raeume ?? '[]'); } catch { /* a damaged protocol only loses its list of rooms */ }
    const kaution_ct = get(`SELECT coalesce(sum(CASE WHEN b.art IN ('einzahlung', 'zinsen') THEN b.betrag_ct ELSE -b.betrag_ct END), 0) AS s
      FROM kautionsbewegungen b JOIN kautionen k ON k.id = b.kaution_id WHERE k.vertrag_id = ?
        AND NOT EXISTS (SELECT 1 FROM kautionsabrechnungen a WHERE a.kaution_id = k.id)`, v.id).s;
    const maengel = raeume.filter((r) => r.zustand === 'maengel');
    // Against money the landlord holds, a claim can still be set off after the period if it existed before its end (§ 215 BGB,
    // BGH VIII ZR 184/23). A guarantee or a pledged account is not decided there, so nothing is said about them (E-32).
    const ohneGeld = ['buergschaft', 'verpfaendung'].includes(get('SELECT art FROM kautionen WHERE vertrag_id = ?', v.id)?.art);
    const aufrechenbar_ct = ohneGeld ? 0 : Math.max(0, kaution_ct);
    // kaution_ct: a deposit not settled yet (what is kept back after a settlement has a note of its own).
    return { vertrag_id: v.id, objekt_id: v.objekt_id, einheit: v.einheit, name: v.name, rueckgabe, geschaetzt: !fertig, frist: rueckgabeFrist(rueckgabe),
      maengel: maengel.map((r) => r.name), maengel_text: maengel.map((r) => [r.name, String(r.bemerkung ?? '').trim()].filter(Boolean).join(': ')), kaution_ct, aufrechenbar_ct };
  }
  const VERTRAG = `SELECT m.id, m.ende, m.einheit_id, e.objekt_id, e.bezeichnung AS einheit, ${PERSON_NAME} AS name FROM mietverhaeltnisse m
    JOIN einheiten e ON e.id = m.einheit_id JOIN personen p ON p.id = m.person_id`;

  return {
    // One tenancy; null while the flat is still let without an end.
    rueckgabeFrist: (vertragId) => {
      const v = get(`${VERTRAG} WHERE m.id = ?`, vertragId);
      if (!v) return null;
      wl.zugriff('einheit', v.einheit_id);
      return frist(v);
    },
    // Tenancies of a house whose period ends within the next days and where something may be claimed: defects in the
    // protocol, or a deposit still held.
    rueckgabeFristen: (objektId, stichtag = ortszeit.heute(), tage = VORLAUF_TAGE) => {
      const bis = new Date(Date.parse(stichtag) + tage * 864e5).toISOString().slice(0, 10);
      return all(`${VERTRAG} WHERE e.objekt_id = ?1 AND ((m.ende <> '' AND m.ende BETWEEN date(?2, '-400 days') AND ?2)
          OR EXISTS (SELECT 1 FROM uebergaben u WHERE u.vertrag_id = m.id AND u.art = 'auszug' AND u.abgeschlossen = 1 AND u.datum BETWEEN date(?2, '-400 days') AND ?2))
        ORDER BY e.nr, m.id`, objektId, stichtag)
        .map(frist).filter((x) => x && x.rueckgabe <= stichtag && x.frist >= stichtag && x.frist <= bis && (x.maengel.length || x.kaution_ct > 0));
    },
  };
};
Object.assign(module.exports, { regelmaessig, rueckgabeFrist, verjaehrungDroht });
