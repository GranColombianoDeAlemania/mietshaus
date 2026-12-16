// Tasks across all houses (the cases, vorgaenge): the board with its columns, status changes and comments kept in the
// case's history, and the daily reminder of tasks due tomorrow or overdue.
const ortszeit = require('./zeit.cjs');
const { istZustaendigSql, namenSql, alle } = require('./zustaendig.cjs');
const { zeileSql } = require('./welt.cjs');

const STATUS = { offen: 'Offen', in_arbeit: 'In Arbeit', wartet: 'Wartet', erledigt: 'Erledigt' };

module.exports = function aufgaben({ db, all, get, tx, PERSON_NAME, wl }) {
  const name = (benutzerId) => (benutzerId ? get('SELECT name FROM benutzer WHERE id = ?', benutzerId)?.name : null) ?? null;
  const eintrag = (vorgangId, art, text, von) => db.prepare('INSERT INTO vorgangseintraege (vorgang_id, datum, art, text, von) VALUES (?, ?, ?, ?, ?)')
    .run(vorgangId, ortszeit.heute(), art, text, von);

  return {
    // The board: open tasks and those done in the last 14 days, with counts of comments and photos.
    aufgabenListe: (benutzerId, { nur_meine = false, objekt_id = null, zustaendig = null } = {}) => all(`SELECT v.*, ${PERSON_NAME} AS person,
        e.bezeichnung AS einheit, o.bezeichnung AS objekt, o.art AS objekt_art, ${namenSql('v')} AS zustaendig_name, pr.titel AS projekt,
        coalesce(pr.bereich, CASE o.art WHEN 'weg' THEN 'weg' WHEN 'miete' THEN 'privat' END) AS welt,
        (SELECT count(*) FROM vorgangseintraege x WHERE x.vorgang_id = v.id AND x.art NOT IN ('status')) AS eintraege,
        (SELECT count(*) FROM dokumente d WHERE d.vorgang_id = v.id AND d.status <> 'papierkorb') AS fotos,
        (SELECT count(*) FROM vorgaenge c WHERE c.eltern_id = v.id) AS schritte,
        (SELECT count(*) FROM vorgaenge c WHERE c.eltern_id = v.id AND c.status = 'erledigt') AS schritte_erledigt,
        (SELECT x.titel FROM vorgaenge x WHERE x.id = v.eltern_id) AS eltern_titel
      FROM vorgaenge v LEFT JOIN personen p ON p.id = v.person_id LEFT JOIN einheiten e ON e.id = v.einheit_id
      LEFT JOIN objekte o ON o.id = v.objekt_id LEFT JOIN projekte pr ON pr.id = v.projekt_id
      WHERE (v.status <> 'erledigt' OR coalesce(v.geaendert_am, v.erstellt) >= ?1)
        AND (?2 = 0 OR ${istZustaendigSql('v', '?3')}) AND (?4 IS NULL OR v.objekt_id = ?4) AND (?5 IS NULL OR ${istZustaendigSql('v', '?5')}) AND ${zeileSql('v')}
      ORDER BY v.prioritaet, coalesce(v.faellig, '9999'), v.id DESC`,
    new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10), nur_meine && benutzerId ? 1 : 0, benutzerId ?? null, objekt_id ?? null, zustaendig ?? null),

    // Figures above the board (E-16), without the shopping list and in the world of the request: average lead time of the
    // tasks done in the last 90 days, done this week (from Monday), the oldest open task, and the run of whole weeks back
    // from last week in which no task was overdue at the week's end (Sunday) – at most since the dates are kept (lean_seit).
    aufgabenKennzahlen: (benutzerId, { heute = ortszeit.heute() } = {}) => {
      const tag = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
      const tage = (von, bis) => Math.round((Date.parse(`${bis}T12:00:00Z`) - Date.parse(`${von}T12:00:00Z`)) / 864e5);
      const basis = `FROM vorgaenge v LEFT JOIN objekte o ON o.id = v.objekt_id LEFT JOIN projekte pr ON pr.id = v.projekt_id
        WHERE coalesce(v.kategorie, '') <> 'Einkauf' AND ${zeileSql('v')}`;
      const fertig = all(`SELECT substr(v.erstellt, 1, 10) AS erstellt, v.erledigt_am ${basis} AND v.status = 'erledigt' AND v.erledigt_am >= ? AND v.erledigt_am <= ?`, tag(heute, -90), heute);
      const montag = tag(heute, -((new Date(`${heute}T12:00:00Z`).getUTCDay() + 6) % 7));
      const alt = get(`SELECT v.id, v.titel, substr(v.erstellt, 1, 10) AS erstellt ${basis} AND v.status <> 'erledigt' ORDER BY v.erstellt, v.id LIMIT 1`);
      const seit = get(`SELECT wert FROM einstellungen WHERE schluessel = 'lean_seit'`)?.wert ?? heute;
      const ueberfaellig = db.prepare(`SELECT 1 ${basis} AND v.faellig IS NOT NULL AND v.faellig <> '' AND v.faellig < ?1 AND substr(v.erstellt, 1, 10) <= ?1
        AND (v.status <> 'erledigt' OR v.erledigt_am > ?1) LIMIT 1`);
      let serie = 0;
      for (let mo = tag(montag, -7); mo >= seit; mo = tag(mo, -7)) { if (ueberfaellig.get(tag(mo, 6))) break; serie++; }
      const summe = fertig.reduce((s, x) => s + tage(x.erstellt, x.erledigt_am), 0);
      return {
        durchlauf_tage: fertig.length ? Math.round(summe / fertig.length * 10) / 10 : null, durchlauf_n: fertig.length,
        woche_erledigt: fertig.filter((x) => x.erledigt_am >= montag).length,
        aelteste: alt ? { id: alt.id, titel: alt.titel, tage: tage(alt.erstellt, heute) } : null,
        serie_wochen: serie,
      };
    },

    // Moves a task to another column; the history says who and when.
    // wartetAuf: for whom it waits (craftsman, owner, tenant …), only with the status 'wartet'.
    vorgangStatus: (benutzerId, id, status, wartetAuf = null) => tx(() => {
      if (!STATUS[status]) throw new Error('Unbekannter Status.');
      wl.zugriff('vorgang', id);
      const v = get('SELECT status FROM vorgaenge WHERE id = ?', id);
      if (!v) throw new Error('Vorgang nicht gefunden');
      if (v.status === status) return false;
      db.prepare('UPDATE vorgaenge SET status = ?, wartet_auf = ? WHERE id = ?').run(status, status === 'wartet' ? (String(wartetAuf ?? '').trim() || null) : null, id);
      eintrag(id, 'status', `${STATUS[v.status] ?? v.status} → ${STATUS[status]}`, name(benutzerId));
      return true;
    }),

    // A comment; everybody in charge (except the writer) gets a notification.
    vorgangKommentieren: (benutzerId, id, text) => tx(() => {
      const t = String(text ?? '').trim();
      if (!t) throw new Error('Bitte einen Text eingeben.');
      wl.zugriff('vorgang', id);
      const v = get('SELECT id, titel, objekt_id, zustaendig, mit_zustaendig FROM vorgaenge WHERE id = ?', id);
      if (!v) throw new Error('Vorgang nicht gefunden');
      const von = name(benutzerId);
      eintrag(id, 'kommentar', t.slice(0, 4000), von);
      const an = alle(v).filter((b) => b !== benutzerId);
      return an.length
        ? { benachrichtigen: an.map((b) => ({ art: 'kommentar', benutzer: b, titel: `${von ?? 'Jemand'} hat „${v.titel}“ kommentiert`, text: t.slice(0, 160), ziel: { vorgang: v.id, objektId: v.objekt_id } })) }
        : {};
    }),

    // Due tomorrow or overdue, assigned and not reminded today: each one once a day (marked here).
    faelligeErinnerungen: (heute = ortszeit.heute()) => tx(() => {
      const morgen = new Date(Date.parse(`${heute}T12:00:00Z`) + 864e5).toISOString().slice(0, 10);
      const liste = all(`SELECT v.id, v.titel, v.faellig, v.objekt_id, v.zustaendig, v.mit_zustaendig, o.bezeichnung AS objekt FROM vorgaenge v LEFT JOIN objekte o ON o.id = v.objekt_id
        WHERE v.status <> 'erledigt' AND v.zustaendig IS NOT NULL AND v.faellig IS NOT NULL AND v.faellig <= ? AND coalesce(v.erinnert, '') <> ?`, morgen, heute);
      const st = db.prepare('UPDATE vorgaenge SET erinnert = ? WHERE id = ?');
      for (const v of liste) st.run(heute, v.id);
      // Each one in charge gets the reminder.
      return liste.flatMap((v) => alle(v).map((b) => ({ art: 'faellig', benutzer: b, ziel: { vorgang: v.id, objektId: v.objekt_id },
        titel: v.faellig < heute ? `Überfällig: ${v.titel}` : v.faellig === heute ? `Heute fällig: ${v.titel}` : `Morgen fällig: ${v.titel}`,
        text: [v.objekt, `fällig ${v.faellig.split('-').reverse().join('.')}`].filter(Boolean).join(' · ') })));
    }),
  };
};
