// Payments that stand in the books twice from before 0.39: booked by hand and once more from the bank statement (F-113), or
// a project's invoice booked at its paper and at the project (F-114). Pairs are only shown; one is cancelled on a click.
const { tageZwischen } = require('./buchhaltung.cjs');
const { ZAHLWEG, GILT } = require('./zahlweg.cjs');
const ortszeit = require('./zeit.cjs');

module.exports = function doppelt({ db, all, get, tx, wl, bh }) {
  // Every valid payment of a house over a bank account; a split counts as one. betrag_ct: + in, − out.
  const zahlungen = (objektId) => all(`SELECT x.* FROM (SELECT coalesce(b.gruppe, b.id) AS id, min(b.datum) AS datum, max(b.text) AS text, max(b.import_ref) AS ref,
      sum(CASE WHEN g.klasse = 'geld' THEN b.betrag_ct ELSE -b.betrag_ct END) AS betrag_ct, max(CASE WHEN g.klasse = 'geld' THEN g.id ELSE h.id END) AS geld_id,
      group_concat(DISTINCT CASE WHEN g.klasse = 'geld' THEN h.id ELSE g.id END) AS gegen, ${ZAHLWEG('coalesce(b.gruppe, b.id)')} AS zahlweg,
      EXISTS (SELECT 1 FROM bankbelege k WHERE k.buchung_id = coalesce(b.gruppe, b.id)) AS bestaetigt
    FROM buchungen b JOIN konten g ON g.id = b.soll_id JOIN konten h ON h.id = b.haben_id
    WHERE b.objekt_id = ? AND b.storno_von IS NULL AND b.art <> 'storno' AND (g.klasse = 'geld') <> (h.klasse = 'geld') GROUP BY coalesce(b.gruppe, b.id)) x
    WHERE x.zahlweg IN ('hand', 'konto') ORDER BY x.datum, x.id`, objektId);

  function doppelteBuchungen(objektId) {
    const alle = zahlungen(objektId);
    const nach = new Map(alle.map((z) => [z.id, z]));
    const paare = [], vergeben = new Set();
    const merken = (behalten, stornieren, x) => { vergeben.add(behalten.id); vergeben.add(stornieren.id); paare.push({ behalten, stornieren, ...x }); };
    // One invoice, two bookings: at the paper and at the project item. Two lines of the statement are two real payments.
    for (const p of all(`SELECT pp.id AS posten_id, pp.buchung_id AS projekt_buchung, d.buchung_id AS beleg_buchung, d.id AS dokument_id, d.titel
        FROM projektposten pp JOIN projekte p ON p.id = pp.projekt_id JOIN dokumente d ON d.id = pp.dokument_id
        WHERE p.objekt_id = ? AND pp.buchung_id <> d.buchung_id AND ${GILT('pp.buchung_id')} AND ${GILT('d.buchung_id')}`, objektId)) {
      const a = nach.get(p.beleg_buchung), b = nach.get(p.projekt_buchung);
      if (!a || !b || a.betrag_ct !== b.betrag_ct || (a.ref && b.ref) || vergeben.has(a.id) || vergeben.has(b.id)) continue;
      merken(a, b, { art: 'projekt', posten_id: p.posten_id, dokument_id: p.dokument_id });
    }
    const belegVon = (id) => get(`SELECT id, absender, rechnungsnr FROM dokumente WHERE buchung_id = ? AND status <> 'papierkorb' LIMIT 1`, id)
      ?? get(`SELECT d.id, coalesce(d.absender, pp.firma) AS absender, d.rechnungsnr FROM projektposten pp LEFT JOIN dokumente d ON d.id = pp.dokument_id WHERE pp.buchung_id = ? LIMIT 1`, id);
    // Same money account, same amount, and the invoice or the other account fits (the rules of bankVorschlaege).
    const vomAuszug = alle.filter((z) => z.ref);
    for (const h of alle.filter((z) => z.zahlweg === 'hand' && !vergeben.has(z.id))) {
      const beleg = belegVon(h.id);
      const wort = String(beleg?.absender ?? '').toLowerCase().split(' ')[0];
      const treffer = vomAuszug.filter((b) => !vergeben.has(b.id) && b.betrag_ct === h.betrag_ct && b.geld_id === h.geld_id).map((b) => {
        const tage = tageZwischen(h.datum, b.datum), text = String(b.text ?? '').toLowerCase();
        const seiner = belegVon(b.id);
        if (seiner?.id && beleg?.id && seiner.id !== beleg.id) return null; // each has an invoice of its own
        const nr = beleg?.rechnungsnr?.length > 2 && text.includes(beleg.rechnungsnr.toLowerCase());
        if ((nr || (wort.length > 2 && text.includes(wort))) && tage >= -10 && tage <= 60) return { b, rang: (nr ? 0 : 100) + Math.abs(tage), art: 'rechnung' };
        return Math.abs(tage) <= 10 && b.gegen === h.gegen ? { b, rang: 200 + Math.abs(tage), art: 'konto' } : null;
      }).filter(Boolean).sort((x, y) => x.rang - y.rang)[0];
      if (treffer) merken(h, treffer.b, { art: treffer.art, dokument_id: beleg?.id ?? null });
    }
    return paare;
  }

  return {
    doppelteBuchungen: (objektId) => { wl.zugriff('objekt', objektId); return doppelteBuchungen(objektId); },
    // Cancels the second one. The first keeps its paper, unit and labour share and takes over the line of the statement,
    // so the books end as if the statement had confirmed it.
    doppelteStornieren: (behaltenId, doppeltId) => tx(() => {
      const objektId = get('SELECT objekt_id FROM buchungen WHERE id = ?', doppeltId)?.objekt_id;
      const p = objektId == null ? null : (wl.zugriff('objekt', objektId), doppelteBuchungen(objektId).find((x) => x.behalten.id === Number(behaltenId) && x.stornieren.id === Number(doppeltId)));
      if (!p) throw new Error('Diese beiden Buchungen gelten nicht (mehr) als doppelt. Lade den Prüfbericht neu.');
      const gesperrt = p.stornieren.datum <= bh.gesperrtBis();
      const datum = gesperrt ? ortszeit.heute() : p.stornieren.datum;
      const beleg = p.stornieren.ref ? { ref: p.stornieren.ref, datum: p.stornieren.datum }
        : get('SELECT ref, datum FROM bankbelege WHERE buchung_id = ?', p.stornieren.id);
      bh.buchungStornieren(p.stornieren.id, datum);
      if (beleg && !p.behalten.ref && !p.behalten.bestaetigt) db.prepare('INSERT INTO bankbelege (buchung_id, ref, datum) VALUES (?, ?, ?) ON CONFLICT (ref) DO UPDATE SET buchung_id = excluded.buchung_id').run(p.behalten.id, beleg.ref, beleg.datum);
      db.prepare('UPDATE projektposten SET buchung_id = ? WHERE buchung_id = ?').run(p.behalten.id, p.stornieren.id);
      db.prepare('UPDATE dokumente SET buchung_id = ? WHERE buchung_id = ?').run(p.behalten.id, p.stornieren.id);
      return { storno_datum: datum };
    }),
  };
};
