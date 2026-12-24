// The month at a glance (E-26): per house whether the rent is charged, up to which day bank lines are booked, how many still
// wait, and who is due for a reminder. Nothing is written here.
const ortszeit = require('./zeit.cjs');
const { objektSql } = require('./welt.cjs');

const VERZUG_AB = 14; // days, as proposed on the page of open items

module.exports = function monat({ all, get, bh, alle }) {
  // Day of the last booked bank line of a house (null: none yet) and how many days ago.
  function bankStand(objektId, stichtag = ortszeit.heute()) {
    const bis = get(`SELECT max(b.datum) AS d FROM buchungen b WHERE b.objekt_id = ? AND b.art = 'bank' AND b.datum <= ?`, objektId, stichtag)?.d ?? null;
    return { bis, tage: bis ? Math.round((Date.parse(stichtag) - Date.parse(bis)) / 864e5) : null };
  }
  const haeuser = (typ) => all(`SELECT id, bezeichnung, art FROM objekte o WHERE archiviert IS NULL AND art IN (?, 'gemischt') AND ${objektSql('o.id')} ORDER BY bezeichnung`, typ);

  return {
    bankStand,
    // Open items of every house of this kind in the current world, each with its house and the state of its bank lines.
    offenePostenAlle: (typ, stichtag = ortszeit.heute()) => haeuser(typ).flatMap((o) => {
      const objekt = { ...get('SELECT * FROM objekte WHERE id = ?', o.id), bank: bankStand(o.id, stichtag) };
      return bh.offenePosten(o.id, stichtag, typ).map((r) => ({ ...r, objekt }));
    }),
    monatsStand: (typ, stichtag = ortszeit.heute()) => haeuser(typ).map((o) => {
      const m = stichtag.slice(0, 7);
      const soll = bh.sollstellung(o.id, m, m, true, [typ]);
      const op = bh.offenePosten(o.id, stichtag, typ).filter((r) => r.summe_ct > 0);
      const mahnen = op.filter((r) => r.vorrat.gruppe === 'mahnen' && r.offen.some((x) => x.verzug >= VERZUG_AB));
      return { objekt_id: o.id, objekt: o.bezeichnung, vertraege: new Set(soll.map((z) => z.vertrag_id)).size, soll_fehlt: soll.filter((z) => !z.vorhanden).length,
        bank: bankStand(o.id, stichtag), umsaetze_offen: alle().bankOffen(o.id).length,
        mahnen: mahnen.length, mahnen_ct: mahnen.reduce((s, r) => s + r.summe_ct, 0), zwei_mieten: op.filter((r) => r.zwei_mieten).length };
    }).filter((x) => x.vertraege || x.umsaetze_offen || x.mahnen),
  };
};
module.exports.VERZUG_AB = VERZUG_AB;
