// „Ohne Beleg“ (E-50): costs that were paid and have no paper behind them, each with the paper of the archive or the inbox
// that fits by amount, day and firm. Only suggested; the user links it with a click, or says that none is needed.
const { GILT } = require('./zahlweg.cjs');
const NIE_BELEG = ['Foto', 'Angebot', 'Mahnung', 'Mietvertrag', 'Kontoauszug'];
const VORHER = 150, NACHHER = 21; // days a bill may lie before and after its payment
const glatt = (s) => String(s ?? '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
const tage = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);
const RECHTSFORM = /^(gmbh|mbh|ohg|gbr|verwaltung|service|stadt|firma|herr|frau|haus|immobilien|deutschland|rechnung)$/;

// Why a paper belongs to a booking whose amount it has: its number or its firm stands in the text, else null.
function passt(d, text) {
  const t = glatt(text), eng = t.replace(/[^a-z0-9]/g, ''), nr = glatt(d.rechnungsnr).replace(/[^a-z0-9]/g, '');
  if (nr.length >= 4 && /\d{3}/.test(nr) && eng.includes(nr)) return 'nummer';
  const worte = new Set(t.match(/[a-z]{3,}/g) ?? []);
  const firma = (glatt(d.absender).match(/[a-z]{4,}/g) ?? []).filter((w) => !RECHTSFORM.test(w));
  return firma.length && firma.slice(0, 3).filter((w) => worte.has(w)).length >= Math.min(2, firma.length) ? 'firma' : null;
}

module.exports = function belegluecken({ db, all, get, tx, bh, ar, wl, IN_WELT, haeuser }) {
  // Read once for the whole list, not once per booking (F-169).
  const MIT_BELEG = (kopf) => `${kopf} IN (SELECT coalesce(bx.gruppe, bx.id) FROM dokumente d JOIN buchungen bx ON bx.id = d.buchung_id WHERE d.status <> 'papierkorb')`;
  // A number may be given again after a booking was deleted: its time of entry belongs to the mark.
  const merkmal = (b) => `beleg:${b.id}:${b.erfasst}`;
  const kopfVon = (id) => get('SELECT * FROM buchungen WHERE id = (SELECT coalesce(gruppe, id) FROM buchungen WHERE id = ?)', id);

  // Bookings that paid costs from a money account (or got them back), without the cancelled ones.
  function luecken(objektId, von, bis) {
    return all(`SELECT coalesce(b.gruppe, b.id) AS id, b.objekt_id, min(b.datum) AS datum, group_concat(DISTINCT b.text) AS text, max(b.beleg) AS beleg,
        sum(CASE WHEN h.klasse = 'geld' THEN b.betrag_ct WHEN s.klasse = 'geld' THEN -b.betrag_ct ELSE 0 END) AS betrag_ct,
        group_concat(DISTINCT CASE WHEN s.klasse = 'kosten' THEN s.bezeichnung WHEN h.klasse = 'kosten' THEN h.bezeichnung END) AS konten,
        (SELECT x.erfasst FROM buchungen x WHERE x.id = coalesce(b.gruppe, b.id)) AS erfasst
      FROM buchungen b JOIN konten s ON s.id = b.soll_id JOIN konten h ON h.id = b.haben_id
      WHERE b.objekt_id = ? AND b.datum BETWEEN ? AND ? AND b.art <> 'storno' AND b.storno_von IS NULL AND ${GILT('b.id')}
      GROUP BY coalesce(b.gruppe, b.id) HAVING konten IS NOT NULL AND betrag_ct <> 0 AND NOT ${MIT_BELEG('coalesce(b.gruppe, b.id)')}
      ORDER BY datum DESC, id DESC`, objektId, von, bis)
      .map((b) => ({ ...b, nicht_noetig: !!get('SELECT 1 FROM hinweis_status WHERE schluessel = ?', merkmal(b)) }));
  }

  // The best paper for each booking; a paper is suggested once, to the booking it fits best.
  function vorschlaege(buchungen) {
    const haus = JSON.stringify([...new Set(buchungen.map((b) => b.objekt_id))]);
    const offen = all(`SELECT d.id, d.titel, d.datei, d.typ, d.datum, d.faellig, d.absender, d.rechnungsnr, abs(d.betrag_ct) AS betrag_ct, d.status, d.objekt_id FROM dokumente d
      WHERE d.status IN ('postfach', 'abgelegt') AND d.betrag_ct <> 0 AND coalesce(d.typ, '') NOT IN (${NIE_BELEG.map(() => '?').join(',')}) AND coalesce(d.quelle, '') <> 'programm'
        AND (d.buchung_id IS NULL OR NOT ${GILT('d.buchung_id')}) AND (d.objekt_id IN (SELECT value FROM json_each(?)) OR (d.objekt_id IS NULL AND d.projekt_id IS NULL AND ${IN_WELT('d')}))`, ...NIE_BELEG, haus);
    const jeBetrag = new Map();
    for (const d of offen) { if (!jeBetrag.has(d.betrag_ct)) jeBetrag.set(d.betrag_ct, []); jeBetrag.get(d.betrag_ct).push(d); }
    const paare = [];
    for (const b of buchungen) for (const d of jeBetrag.get(Math.abs(b.betrag_ct)) ?? []) {
      if (d.objekt_id != null && d.objekt_id !== b.objekt_id) continue;
      const wie = passt(d, `${b.text ?? ''} ${b.beleg ?? ''}`), abstand = d.datum ? tage(b.datum, d.datum) : null;
      if (abstand == null ? !wie : abstand > VORHER || abstand < -NACHHER) continue;
      const fern = Math.min(...[d.faellig, d.datum].filter(Boolean).map((x) => Math.abs(tage(b.datum, x))), VORHER);
      paare.push({ b, d, wie, fern, punkte: (wie === 'nummer' ? 2000 : wie === 'firma' ? 1000 : 0) - fern });
    }
    const je = new Map(), vergeben = new Set(), jeBuchung = Map.groupBy(paare, (p) => p.b);
    for (const p of paare.sort((x, y) => y.punkte - x.punkte || x.b.id - y.b.id || x.d.id - y.d.id)) {
      if (je.has(p.b.id) || vergeben.has(p.d.id)) continue;
      // Another paper that fits just as well: word against word.
      const gleich = jeBuchung.get(p.b).some((x) => x !== p && !vergeben.has(x.d.id) && x.wie === p.wie && x.fern === p.fern);
      const { id, titel, datei, typ, datum, absender, status } = p.d;
      je.set(p.b.id, { id, titel, datei, typ, datum, absender, status, sicher: !!p.wie && !gleich,
        grund: gleich ? 'Es gibt mehrere passende Unterlagen' : p.wie === 'nummer' ? 'Betrag und Rechnungsnummer stimmen' : p.wie ? 'Betrag und Firma stimmen' : 'Nur Betrag und Zeitraum passen' });
      vergeben.add(p.d.id);
    }
    return je;
  }

  const mitVorschlag = (liste) => {
    const je = vorschlaege(liste.filter((b) => !b.nicht_noetig));
    return liste.map(({ erfasst, ...b }) => ({ ...b, vorschlag: je.get(b.id) ?? null }));
  };

  return {
    buchungenOhneBeleg: (objektId, { von = '0000-01-01', bis = '9999-12-31' } = {}) => mitVorschlag(luecken(objektId, von, bis)),
    // Every house of the area (rental or WEG) at once, house by house (E-52). The papers are given out together, so that
    // one without a house is not offered to two bookings.
    buchungenOhneBelegAlle: (modus, { von = '0000-01-01', bis = '9999-12-31' } = {}) =>
      mitVorschlag(haeuser(modus).flatMap((o) => luecken(o.id, von, bis).map((b) => ({ ...b, objekt: o.bezeichnung })))),
    // Links the paper and files it. The project item of the same invoice follows, as when it is booked from the paper.
    belegVerknuepfen: (buchungId, dokumentId) => tx(() => {
      wl.zugriff('dokument', dokumentId);
      const b = kopfVon(buchungId), d = get('SELECT objekt_id, buchung_id, status FROM dokumente WHERE id = ?', dokumentId);
      if (!b || !get(`SELECT 1 WHERE ${GILT('?')}`, b.id)) throw new Error('Diese Buchung gibt es nicht mehr, oder sie ist storniert.');
      if (!d || d.status === 'papierkorb') throw new Error('Diese Unterlage gibt es nicht mehr.');
      if (d.buchung_id && d.buchung_id !== b.id && get(`SELECT 1 WHERE ${GILT('?')}`, d.buchung_id)) throw new Error('Diese Unterlage gehört schon zu einer anderen Buchung.');
      if (d.objekt_id && d.objekt_id !== b.objekt_id) throw new Error('Diese Unterlage gehört zu einem anderen Haus.');
      ar.dokumentZuordnen(dokumentId, { buchung_id: b.id, objekt_id: b.objekt_id });
      bh.rechnungGebucht(b.id, b.datum, { dokument_id: dokumentId });
      return b.id;
    }),
    // Bank fees and the like: no paper is needed, or after all.
    belegNichtNoetig: (buchungId, ja = true) => {
      const b = kopfVon(buchungId);
      if (!b) return;
      db.prepare('DELETE FROM hinweis_status WHERE schluessel = ?').run(merkmal(b));
      if (ja) db.prepare(`INSERT INTO hinweis_status (schluessel, status) VALUES (?, 'erledigt')`).run(merkmal(b));
    },
  };
};
