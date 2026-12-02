// Recurring expenses of a house (caretaker, maintenance contracts, property tax, insurance): each has an amount, a
// cost account, an interval and the next day. Expected ones are matched in the bank import (same amount, payee by
// IBAN or name, within ten days); those marked „buchen“ (a direct debit without a bank statement in the program) are
// booked on their day. A day kept as `tag` stops the 31st drifting to the 28th after February.
const ortszeit = require('./zeit.cjs');
const pad = (n) => String(n).padStart(2, '0');
const plusTage = (iso, n) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);

// The next day after `datum`: n months on, on day `tag` (or the month's last day).
function weiter(datum, monate, tag) {
  const [y, m] = datum.split('-').map(Number);
  const z = new Date(Date.UTC(y, m - 1 + Math.max(1, monate), 1));
  const letzter = new Date(Date.UTC(z.getUTCFullYear(), z.getUTCMonth() + 1, 0)).getUTCDate();
  return `${z.getUTCFullYear()}-${pad(z.getUTCMonth() + 1)}-${pad(Math.min(tag || Number(datum.slice(8, 10)), letzter))}`;
}

function modul({ db, all, get, tx, bh }) {
  const liste = (objektId) => all(`SELECT d.*, k.nr AS konto_nr, k.bezeichnung AS konto, trim(coalesce(p.firma, '') || ' ' || coalesce(p.nachname, '')) AS empfaenger,
      (SELECT max(b.datum) FROM buchungen b WHERE b.dauerausgabe_id = d.id) AS zuletzt
    FROM dauerausgaben d JOIN konten k ON k.id = d.kosten_konto_id LEFT JOIN personen p ON p.id = d.person_id
    WHERE (?1 IS NULL OR d.objekt_id = ?1) ORDER BY d.aktiv DESC, d.naechste`, objektId ?? null);

  // Books the due ones marked „buchen“, every missed date up to today (not past the end). Returns the number booked.
  // One that cannot be booked stays as it is and does not hold up the others, like the batch booking of invoices (F-061).
  function buchenFaellige(stichtag = ortszeit.heute()) {
    let n = 0;
    for (const d of all(`SELECT * FROM dauerausgaben WHERE aktiv = 1 AND buchen = 1 AND naechste <= ?`, stichtag)) {
      const geld = d.geld_konto_id ?? get(`SELECT id FROM konten WHERE objekt_id = ? AND klasse = 'geld' ORDER BY nr LIMIT 1`, d.objekt_id)?.id;
      if (!geld) continue;
      // A day inside the locked period is booked on the first open day, its text naming the day it was due (GoBD: a
      // late entry in an open period; owner's decision on F-061). If that day is still ahead, it waits.
      // Nothing locked (no setting, or an empty one) means no day is late.
      const fest = get(`SELECT wert FROM einstellungen WHERE schluessel = 'festgeschrieben_bis'`)?.wert;
      const gesperrt = /^\d{4}-\d{2}-\d{2}$/.test(fest ?? '') ? fest : '0000-00-00';
      const ersterOffener = gesperrt === '0000-00-00' ? '0000-00-01' : plusTage(gesperrt, 1);
      try {
        n += tx(() => {
          let datum = d.naechste;
          let k = 0;
          while (datum <= stichtag && (!d.ende || datum <= d.ende)) {
            const spaet = datum <= gesperrt;
            if (spaet && ersterOffener > stichtag) break;
            const id = bh.buchenIntern({ objekt_id: d.objekt_id, datum: spaet ? ersterOffener : datum,
              text: spaet ? `${d.bezeichnung} (fällig ${datum.split('-').reverse().join('.')})` : d.bezeichnung, art: 'dauer', einheit_id: d.einheit_id,
              positionen: [{ soll_id: d.kosten_konto_id, haben_id: geld, betrag_ct: d.betrag_ct }] });
            db.prepare('UPDATE buchungen SET dauerausgabe_id = ? WHERE id = ? OR gruppe = ?').run(d.id, id, id);
            datum = weiter(datum, d.intervall_monate, d.tag);
            k++;
          }
          db.prepare('UPDATE dauerausgaben SET naechste = ?, aktiv = CASE WHEN ende IS NOT NULL AND ? > ende THEN 0 ELSE aktiv END WHERE id = ?').run(datum, datum, d.id);
          return k;
        });
      } catch (e) { console.error(`Dauerausgabe ${d.id}:`, e?.message ?? e); }
    }
    return n;
  }

  // Expected ones not seen in the bank 14 days after their day (for the cockpit).
  const ausstehend = (stichtag = ortszeit.heute()) => all(`SELECT d.*, o.bezeichnung AS objekt FROM dauerausgaben d JOIN objekte o ON o.id = d.objekt_id
    WHERE d.aktiv = 1 AND d.buchen = 0 AND d.naechste <= ?`, plusTage(stichtag, -14));

  // Ones marked „buchen“ whose day has passed without being booked: the automatic booking failed (a locked period, no
  // money account) – shown in the cockpit, since the failure itself only reaches the server log (F-061).
  const haengend = (stichtag = ortszeit.heute()) => all(`SELECT d.*, o.bezeichnung AS objekt FROM dauerausgaben d JOIN objekte o ON o.id = d.objekt_id
    WHERE d.aktiv = 1 AND d.buchen = 1 AND d.naechste < ? AND (d.ende IS NULL OR d.naechste <= d.ende) ORDER BY d.naechste`, stichtag);

  // Expected payments in a period (cash forecast): [{ datum, ct, text, objekt_id, kosten_konto_id }].
  function erwartet(objektIds, von, bis) {
    const out = [];
    for (const d of all(`SELECT * FROM dauerausgaben WHERE aktiv = 1 AND objekt_id IN (${objektIds.map(Number).join(',') || -1})`)) {
      let datum = d.naechste;
      for (let i = 0; datum <= bis && i < 60 && (!d.ende || datum <= d.ende); i++) {
        if (datum > von) out.push({ datum, ct: d.betrag_ct, text: d.bezeichnung, objekt_id: d.objekt_id, kosten_konto_id: d.kosten_konto_id });
        datum = weiter(datum, d.intervall_monate, d.tag);
      }
    }
    return out;
  }

  return { dauerausgaben: liste, dauerausgabenBuchen: buchenFaellige, dauerausgabenAusstehend: ausstehend, dauerausgabenHaengend: haengend, dauerausgabenErwartet: erwartet };
}

module.exports = Object.assign(modul, { weiter });
