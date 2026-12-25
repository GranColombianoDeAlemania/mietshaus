// Operating cost statement from draft to objection (E-29): save, release (book), letters per tenant with the day they
// arrived, correction in one step, objections on their task, and the receipts of a statement as one folder.
// Nothing is booked before the release, and nothing is sent here.
const ortszeit = require('./zeit.cjs');
const { tun } = require('./tun.cjs');
const { tagPruefen } = require('./eingaben.cjs');
const { nkFrist, nkEinwandBis } = require('./buchhaltung.cjs');

const euro = (ct) => `${(ct / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const tag = (iso) => iso.split('-').reverse().join('.');
const plusTage = (iso, n) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
const sauber = (x) => String(x ?? '').replace(/[\/\\:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 80);
// A flat fee without any heating settled: nothing to bill, no letter.
const bekommtBrief = (e) => !!e.segment?.vertrag && !(e.bk_art && e.bk_art !== 'vorauszahlung' && !e.umgelegt_ct && !e.hk_vz_ct);

module.exports = function nkversand({ db, all, get, tx, wl, bh, ab, PERSON_NAME }) {
  function laden(id) {
    const a = get(`SELECT * FROM abrechnungen WHERE id = ? AND typ = 'nk'`, id);
    if (!a) throw new Error('Diese Betriebskostenabrechnung gibt es nicht.');
    wl.zugriff('objekt', a.objekt_id);
    return { ...a, daten: JSON.parse(a.daten) };
  }
  const ersetztDurch = (id) => get('SELECT id FROM abrechnungen WHERE ersetzt_id = ? AND gebucht = 1', id)?.id ?? null;
  const vertraegeMitBrief = (daten) => [...new Set((daten.ergebnisse ?? []).filter(bekommtBrief).map((e) => e.segment.vertrag.id))]
    .filter((id) => get('SELECT 1 FROM mietverhaeltnisse WHERE id = ?', id));
  function briefeAnlegen(id, daten) {
    const vertraege = vertraegeMitBrief(daten);
    for (const v of vertraege) db.prepare('INSERT OR IGNORE INTO abrechnungsbriefe (abrechnung_id, vertrag_id) VALUES (?, ?)').run(id, v);
    // Only a draft can change whom it goes to.
    for (const b of all('SELECT id, vertrag_id FROM abrechnungsbriefe WHERE abrechnung_id = ?', id))
      if (!vertraege.includes(b.vertrag_id)) db.prepare('DELETE FROM abrechnungsbriefe WHERE id = ?').run(b.id);
  }
  // selbst: the correction being released (again); only another one stands in its way.
  function vorgaenger(id, objektId, von, bis, selbst = null) {
    const alt = laden(id);
    if (alt.objekt_id !== Number(objektId) || alt.von !== von || alt.bis !== bis) throw new Error('Eine Korrektur gilt für dasselbe Haus und denselben Zeitraum.');
    if (!alt.gebucht) throw new Error('Diese Abrechnung ist noch nicht freigegeben. Ändere den Entwurf, eine Korrektur ist nicht nötig.');
    if (![null, selbst].includes(ersetztDurch(id))) throw new Error('Diese Abrechnung ist schon durch eine Korrektur ersetzt. Korrigiere die neuere.');
    return alt;
  }
  const brutto = (daten, vertragId) => {
    const seine = (daten.ergebnisse ?? []).filter((e) => e.segment?.vertrag?.id === vertragId);
    return seine.length ? seine.reduce((s, e) => s + e.ergebnis_ct + (e.ust_ct ?? 0), 0) : null;
  };
  const einwandStand = (am, zugang) => (!am || !zugang ? null : am <= nkEinwandBis(zugang));
  const abrechnungKurz = (a) => ({ id: a.id, titel: a.titel, von: a.von, bis: a.bis, korrektur: !!a.ersetzt_id });

  // The contract a task is about, among those the statement settles.
  function vertragVon(v, daten) {
    const ids = vertraegeMitBrief(daten);
    const passt = (sql, ...x) => ids.find((id) => get(`SELECT 1 FROM mietverhaeltnisse WHERE id = ? AND ${sql}`, id, ...x));
    return (v.person_id && v.einheit_id && passt('einheit_id = ? AND (person_id = ? OR person2_id = ?)', v.einheit_id, v.person_id, v.person_id))
      || (v.person_id && passt('(person_id = ? OR person2_id = ?)', v.person_id, v.person_id))
      || (!v.person_id && v.einheit_id && passt('einheit_id = ?', v.einheit_id)) || null;
  }
  function vorgang(id) {
    wl.zugriff('vorgang', id);
    const v = get('SELECT * FROM vorgaenge WHERE id = ?', id);
    if (!v) throw new Error('Diese Aufgabe gibt es nicht mehr.');
    return v;
  }

  // From the draft to the end of the time for objections, and who has the next step (E-31). a: what nkVersand returns.
  function schritteVon(a, einwaende) {
    const frei = !!a.gebucht && !a.storniert, n = a.briefe.length, heute = ortszeit.heute();
    const da = a.briefe.filter((b) => b.dokument_id || b.zugang_am).length, zu = a.briefe.filter((b) => b.zugang_am).length;
    const teil = (x) => (!frei || !n ? 'offen' : x === n ? 'fertig' : x ? 'teil' : 'offen');
    const offen = einwaende.filter((e) => e.status !== 'erledigt').length;
    const bis = a.briefe.map((b) => b.einwand_bis).filter(Boolean).sort().at(-1) ?? null;
    const schritt = (schluessel, titel, stand, wer, x = {}) => ({ schluessel, titel, stand, wer, tun: tun('nk', { schluessel }), text: null, faellig: null, danach: null, ...x });
    // Statements from before the receipts were kept: nothing is known about their letters, so nothing is asked for.
    if (frei && !a.erfasst) return [schritt('entwurf', 'Entwurf', 'fertig', 'du'), schritt('freigabe', 'Freigabe', 'fertig', 'du'),
      schritt('briefe', 'Briefe', 'entfällt', 'du', { text: 'nicht erfasst' }), schritt('zugang', 'Zugang', 'entfällt', 'draussen', { text: 'nicht erfasst' }),
      schritt('einwaende', 'Einwände', offen ? 'teil' : 'entfällt', 'du', { text: offen ? `${offen} offen` : null })];
    const zugegangen = zu === n && n > 0;
    return [
      schritt('entwurf', 'Entwurf', 'fertig', 'du'),
      schritt('freigabe', 'Freigabe', frei ? 'fertig' : 'offen', 'du', { faellig: a.frist, danach: `Mietshaus bucht das Ergebnis auf ${n === 1 ? 'das Konto des Mieters' : `die Konten der ${n} Mieter`}. Verschickt wird nichts.` }),
      schritt('briefe', 'Briefe', !n && frei ? 'entfällt' : teil(da), 'du', { faellig: a.frist, text: frei && n ? `${da} von ${n} abgelegt` : null, danach: 'Mietshaus schreibt die Briefe und legt sie ab.' }),
      schritt('zugang', 'Zugang', !n && frei ? 'entfällt' : teil(zu), 'draussen', { faellig: a.frist, text: frei && n ? `${zu} von ${n} zugegangen` : null, danach: 'Stelle die Briefe zu und trage den Tag ein. Er zählt für die Frist.' }),
      schritt('einwaende', 'Einwände', !n && frei ? 'entfällt' : offen ? 'teil' : zugegangen && bis && bis < heute ? 'fertig' : 'offen', offen ? 'du' : 'wartet',
        { auf: offen ? null : 'Mieter', text: offen ? `${offen} offen` : bis ? `möglich bis ${tag(bis)}` : null }),
    ];
  }

  return {
    // What a new statement starts with: the period after the last one and its settings. Amounts and quantities stay empty.
    nkVorgabe: (objektId) => {
      wl.zugriff('objekt', objektId);
      const a = get(`SELECT titel, von, bis, daten FROM abrechnungen WHERE objekt_id = ? AND typ = 'nk' ORDER BY bis DESC, gebucht DESC, id DESC LIMIT 1`, objektId);
      if (!a) return null;
      const o = JSON.parse(a.daten).optionen ?? {};
      const von = plusTage(a.bis, 1);
      const bis = plusTage(`${Number(von.slice(0, 4)) + 1}${von.slice(4) === '-02-29' ? '-03-01' : von.slice(4)}`, -1);
      const weiter = bis < ortszeit.heute();
      return { aus: a.titel, von: weiter ? von : a.von, bis: weiter ? bis : a.bis, heizung: o.heizung ?? null, verbrauchsanteil: o.verbrauchsanteil ?? null, ww: { art: o.ww?.art ?? null, tw: o.ww?.tw ?? null } };
    },

    // Saves a draft; with id the same draft again, so a second click does not leave a second one (F-122).
    nkSpeichern: (objektId, x) => tx(() => {
      wl.zugriff('objekt', objektId);
      tagPruefen(x.von, 'Beginn'); tagPruefen(x.bis, 'Ende');
      if (!x.von || !x.bis || x.bis < x.von || !x.daten?.ergebnisse) throw new Error('Bitte die Abrechnung zuerst berechnen.');
      if (x.ersetzt_id) vorgaenger(x.ersetzt_id, objektId, x.von, x.bis);
      const titel = `Betriebskosten ${tag(x.von)} – ${tag(x.bis)}${x.ersetzt_id ? ' (Korrektur)' : ''}`;
      let id = x.id ?? null;
      if (id) {
        const alt = laden(id);
        if (alt.objekt_id !== Number(objektId)) throw new Error('Diese Abrechnung gehört zu einem anderen Haus.');
        if (alt.gebucht) throw new Error('Diese Abrechnung ist freigegeben und bleibt, wie sie verschickt wurde. Nimm „Korrigieren“.');
        db.prepare('UPDATE abrechnungen SET von = ?, bis = ?, titel = ?, daten = ?, ersetzt_id = ? WHERE id = ?').run(x.von, x.bis, titel, JSON.stringify(x.daten), x.ersetzt_id ?? null, id);
      } else {
        id = ab.abrechnungSpeichern(objektId, 'nk', x.von, x.bis, titel, x.daten);
        if (x.ersetzt_id) db.prepare('UPDATE abrechnungen SET ersetzt_id = ? WHERE id = ?').run(x.ersetzt_id, id);
      }
      briefeAnlegen(id, x.daten);
      return id;
    }),

    // The release: results go to the tenants' accounts. A correction first cancels the postings of the statement it replaces.
    nkFreigeben: (abrechnungId, datum = null) => tx(() => {
      const a = laden(abrechnungId);
      const am = datum || ortszeit.heute();
      tagPruefen(am, 'Buchungsdatum');
      if (a.gebucht && !ab.abrechnungStorniert(a)) throw new Error('Diese Abrechnung ist schon freigegeben.');
      if (ersetztDurch(a.id)) throw new Error('Diese Abrechnung ist durch eine Korrektur ersetzt.');
      const alteBuchungen = a.ersetzt_id ? ab.abrechnungBuchungen(vorgaenger(a.ersetzt_id, a.objekt_id, a.von, a.bis, a.id)).filter((b) => !b.storniert) : [];
      for (const b of alteBuchungen) bh.buchungStornieren(b.id, am);
      const neu = ab.ergebnisseBuchen(a.objekt_id, 'nk_ergebnis', am, `BK-Abrechnung ${a.von.slice(0, 4)}`, a.daten.ergebnisse.filter((e) => e.segment.vertrag)
        .map((e) => ({ konto_id: e.segment.konto_id, ergebnis_ct: e.ergebnis_ct, ust_ct: e.ust_ct, ust_satz: e.ust_satz })));
      // What a tenant paid on the old back payment counts for the new one.
      for (const b of alteBuchungen) {
        const ziel = neu.posten.find((p) => p.soll_id === b.soll_id && !p.ust && !/ USt /.test(b.text));
        if (ziel) db.prepare('UPDATE OR IGNORE zahlung_zuordnung SET posten_id = ? WHERE posten_id = ?').run(ziel.id, b.id);
      }
      db.prepare('UPDATE abrechnungen SET gebucht = 1, buchungen = ? WHERE id = ?').run(JSON.stringify(neu.posten.map((p) => p.id)), a.id);
      briefeAnlegen(a.id, a.daten);
      return { gebucht: neu.anzahl, storniert: alteBuchungen.length };
    }),

    // Where a statement stands per tenant: result, letter, arrival, objection.
    nkVersand: (abrechnungId) => {
      const a = laden(abrechnungId);
      const alt = a.ersetzt_id ? get('SELECT daten FROM abrechnungen WHERE id = ?', a.ersetzt_id) : null;
      const altDaten = alt ? JSON.parse(alt.daten) : null;
      const zeilen = new Map(all(`SELECT b.*, d.datei, d.status AS dok_status FROM abrechnungsbriefe b LEFT JOIN dokumente d ON d.id = b.dokument_id WHERE b.abrechnung_id = ?`, a.id).map((b) => [b.vertrag_id, b]));
      const einwaende = all('SELECT id, titel, status, einwand_am, person_id, einheit_id FROM vorgaenge WHERE abrechnung_id = ? ORDER BY id', a.id).map((v) => ({ ...v, vertrag_id: vertragVon(v, a.daten) }));
      const r = {
        ...abrechnungKurz(a), objekt_id: a.objekt_id, gebucht: a.gebucht, storniert: ab.abrechnungStorniert(a) ? 1 : 0, ersetzt_id: a.ersetzt_id, ersetzt_durch: ersetztDurch(a.id), frist: nkFrist(a.bis),
        // Statements from before the receipts were kept have no rows: nothing is reminded, but the day can be added.
        erfasst: zeilen.size > 0,
        briefe: vertraegeMitBrief(a.daten).map((id) => {
          const b = zeilen.get(id);
          const v = get(`SELECT m.id, m.einheit_id, m.person_id, m.ust_satz, e.bezeichnung AS einheit, e.art, ${PERSON_NAME} AS name FROM mietverhaeltnisse m
            JOIN einheiten e ON e.id = m.einheit_id JOIN personen p ON p.id = m.person_id WHERE m.id = ?`, id);
          return { vertrag_id: id, name: v.name, einheit: v.einheit, einheit_id: v.einheit_id, person_id: v.person_id, gewerbe: v.art === 'Gewerbe',
            ergebnis_ct: brutto(a.daten, id), vorher_ct: altDaten ? brutto(altDaten, id) : null,
            dokument_id: b?.dok_status && b.dok_status !== 'papierkorb' ? b.dokument_id : null, datei: b?.dok_status && b.dok_status !== 'papierkorb' ? b.datei : null,
            zugang_am: b?.zugang_am ?? null, zugang_weg: b?.zugang_weg ?? null, zugang_notiz: b?.zugang_notiz ?? null, einwand_bis: b?.zugang_am ? nkEinwandBis(b.zugang_am) : null,
            einwaende: einwaende.filter((x) => x.vertrag_id === id).map((x) => ({ id: x.id, titel: x.titel, status: x.status, am: x.einwand_am, rechtzeitig: einwandStand(x.einwand_am, b?.zugang_am) })) };
        }),
      };
      const schritte = schritteVon(r, einwaende);
      return { ...r, schritte, naechster: r.ersetzt_durch ? null : schritte.find((s) => !['fertig', 'entfällt'].includes(s.stand))?.schluessel ?? null };
    },

    // The filed letter of a tenant; a letter made again takes the place of the first one, which stays in the archive.
    nkBriefAblegen: (abrechnungId, vertragId, dokumentId) => tx(() => {
      const a = laden(abrechnungId);
      if (!a.gebucht) throw new Error('Bitte die Abrechnung zuerst freigeben.');
      if (!vertraegeMitBrief(a.daten).includes(Number(vertragId))) throw new Error('Dieser Mieter gehört nicht zu dieser Abrechnung.');
      wl.gleich(['objekt', a.objekt_id], ['dokument', dokumentId]);
      if (get('SELECT objekt_id FROM dokumente WHERE id = ?', dokumentId)?.objekt_id !== a.objekt_id) throw new Error('Dieses Dokument gehört zu einem anderen Haus.');
      db.prepare('INSERT INTO abrechnungsbriefe (abrechnung_id, vertrag_id, dokument_id) VALUES (?, ?, ?) ON CONFLICT (abrechnung_id, vertrag_id) DO UPDATE SET dokument_id = excluded.dokument_id')
        .run(a.id, vertragId, dokumentId);
    }),

    // When and how the statement reached these tenants; without a day the entry is taken back.
    nkZugang: (abrechnungId, vertraege, x = {}) => tx(() => {
      const a = laden(abrechnungId);
      if (!a.gebucht) throw new Error('Bitte die Abrechnung zuerst freigeben. Der Zugang gehört zu der Fassung, die der Mieter bekommen hat.');
      const am = x.am || null;
      tagPruefen(am, 'Zugang');
      if (am && am > ortszeit.heute()) throw new Error('Der Zugang kann nicht in der Zukunft liegen.');
      if (am && am <= a.bis) throw new Error(`Der Zugang kann nicht vor dem Ende des Zeitraums (${tag(a.bis)}) liegen.`);
      const erlaubt = vertraegeMitBrief(a.daten);
      const ids = (vertraege ?? []).map(Number);
      if (!ids.length || ids.some((id) => !erlaubt.includes(id))) throw new Error('Bitte die Mieter dieser Abrechnung auswählen.');
      for (const id of ids) db.prepare(`INSERT INTO abrechnungsbriefe (abrechnung_id, vertrag_id, zugang_am, zugang_weg, zugang_notiz) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (abrechnung_id, vertrag_id) DO UPDATE SET zugang_am = excluded.zugang_am, zugang_weg = excluded.zugang_weg, zugang_notiz = excluded.zugang_notiz`)
        .run(a.id, id, am, am ? String(x.weg ?? '').trim() || null : null, am ? String(x.notiz ?? '').trim() || null : null);
      return ids.length;
    }),

    // A task for an objection that did not come through the inbox (by phone, by hand).
    nkEinwandAnlegen: (abrechnungId, vertragId, x = {}) => tx(() => {
      const a = laden(abrechnungId);
      if (!a.gebucht) throw new Error('Diese Abrechnung ist noch nicht freigegeben.');
      if (!vertraegeMitBrief(a.daten).includes(Number(vertragId))) throw new Error('Dieser Mieter gehört nicht zu dieser Abrechnung.');
      const am = x.am || ortszeit.heute();
      tagPruefen(am, 'Eingang');
      const v = get(`SELECT m.einheit_id, m.person_id, ${PERSON_NAME} AS name FROM mietverhaeltnisse m JOIN personen p ON p.id = m.person_id WHERE m.id = ?`, vertragId);
      return Number(db.prepare(`INSERT INTO vorgaenge (objekt_id, einheit_id, person_id, titel, kategorie, prioritaet, beschreibung, abrechnung_id, einwand_am) VALUES (?, ?, ?, ?, 'Mieteranfrage', 2, ?, ?, ?)`)
        .run(a.objekt_id, v.einheit_id, v.person_id, `Einwand gegen die Betriebskostenabrechnung ${a.von.slice(0, 4)} – ${v.name}`, String(x.text ?? '').trim() || null, a.id, am).lastInsertRowid);
    }),

    // Links a task with the statement the objection is about; null takes the link away.
    nkEinwandZuordnen: (vorgangId, abrechnungId, am = null) => tx(() => {
      const v = vorgang(vorgangId);
      if (!abrechnungId) { db.prepare('UPDATE vorgaenge SET abrechnung_id = NULL, einwand_am = NULL WHERE id = ?').run(v.id); return; }
      const a = laden(abrechnungId);
      if (a.objekt_id !== v.objekt_id) throw new Error('Diese Abrechnung gehört zu einem anderen Haus als die Aufgabe.');
      if (!a.gebucht) throw new Error('Diese Abrechnung ist noch nicht freigegeben.');
      tagPruefen(am, 'Eingang');
      if (am && am > ortszeit.heute()) throw new Error('Der Eingang kann nicht in der Zukunft liegen.');
      const schreiben = get(`SELECT substr(erfasst, 1, 10) AS am FROM dokumente WHERE vorgang_id = ? AND status <> 'papierkorb' AND coalesce(typ, '') <> 'Brief' ORDER BY id LIMIT 1`, v.id)?.am;
      db.prepare('UPDATE vorgaenge SET abrechnung_id = ?, einwand_am = ? WHERE id = ?').run(a.id, am || v.einwand_am || schreiben || String(v.erstellt ?? ortszeit.heute()).slice(0, 10), v.id);
    }),

    // The objection on its task; null when the task has nothing to do with a statement.
    nkEinwand: (vorgangId) => {
      const v = vorgang(vorgangId);
      const doks = all(`SELECT typ, datum FROM dokumente WHERE vorgang_id = ? AND status <> 'papierkorb' ORDER BY id`, v.id);
      const thema = v.abrechnung_id || doks.some((d) => ['Widerspruch', 'Belegeinsicht'].includes(d.typ))
        || (v.kategorie === 'Mieteranfrage' && /betriebskosten|nebenkosten|heizkosten|abrechnung/i.test(`${v.titel} ${v.beschreibung ?? ''}`));
      if (!thema || !v.objekt_id) return null;
      const auswahl = all(`SELECT id, titel, von, bis, ersetzt_id, daten FROM abrechnungen WHERE objekt_id = ? AND typ = 'nk' AND gebucht = 1 ORDER BY bis DESC, id DESC LIMIT 12`, v.objekt_id)
        .map((a) => ({ ...abrechnungKurz(a), vertrag_id: vertragVon(v, JSON.parse(a.daten)) })).filter((a) => a.vertrag_id || a.id === v.abrechnung_id);
      if (!auswahl.length) return null;
      if (!v.abrechnung_id) return { vorgang_id: v.id, abrechnung: null, auswahl };
      const a = laden(v.abrechnung_id);
      const vertragId = vertragVon(v, a.daten);
      const zugang = vertragId ? get('SELECT zugang_am FROM abrechnungsbriefe WHERE abrechnung_id = ? AND vertrag_id = ?', a.id, vertragId)?.zugang_am ?? null : null;
      const neu = ersetztDurch(a.id);
      const neuDaten = neu ? JSON.parse(get('SELECT daten FROM abrechnungen WHERE id = ?', neu).daten) : null;
      const vertrag = vertragId ? get('SELECT id, person_id, ende FROM mietverhaeltnisse WHERE id = ?', vertragId) : null;
      const alt_ct = vertragId ? brutto(a.daten, vertragId) : null, neu_ct = neuDaten && vertragId ? brutto(neuDaten, vertragId) : null;
      const text = (ct) => (ct > 0 ? `Nachzahlung ${euro(ct)}` : ct < 0 ? `Guthaben ${euro(-ct)}` : 'kein offener Betrag');
      return {
        vorgang_id: v.id, auswahl, abrechnung: abrechnungKurz(a), objekt_id: a.objekt_id, vertrag_id: vertragId,
        einwand_am: v.einwand_am, zugang_am: zugang, einwand_bis: zugang ? nkEinwandBis(zugang) : null, rechtzeitig: einwandStand(v.einwand_am, zugang),
        ergebnis_ct: alt_ct, korrektur: neu ? { id: neu, ergebnis_ct: neu_ct } : null,
        // The reply letter: to the contract while it runs, else to the person.
        brief: vertrag ? { an: !vertrag.ende || vertrag.ende >= ortszeit.heute() ? `m${vertrag.id}` : `p${vertrag.person_id}`, titel: 'Antwort auf Einwendungen zur Betriebskostenabrechnung',
          datum: doks.find((d) => d.datum && d.typ !== 'Brief')?.datum ?? v.einwand_am,
          werte: { Jahr: a.von.slice(0, 4), 'Datum des Schreibens': tag(doks.find((d) => d.datum && d.typ !== 'Brief')?.datum ?? v.einwand_am),
            ...(neu && neu_ct != null ? { 'Abrechnung bleibt bestehen': `Wir haben die Abrechnung korrigiert. Bisher: ${text(alt_ct)}. Neu: ${text(neu_ct)}.` } : {}) } } : null,
      };
    },

    // The receipts behind a statement, by kind of cost (§ 556 Abs. 4 BGB); bookings without one are named.
    belegmappeDaten: (abrechnungId) => {
      const a = laden(abrechnungId);
      const belege = [], fehlend = [];
      for (const k of all(`SELECT id, bezeichnung FROM konten WHERE objekt_id = ? AND klasse = 'kosten' AND umlagefaehig = 1 ORDER BY nr`, a.objekt_id)) {
        const gesehen = new Set();
        for (const b of all(`SELECT b.id, b.gruppe, b.datum, b.text, CASE WHEN b.soll_id = ?1 THEN b.betrag_ct ELSE -b.betrag_ct END AS ct FROM buchungen b
            WHERE (b.soll_id = ?1 OR b.haben_id = ?1) AND b.datum BETWEEN ?2 AND ?3 AND b.storno_von IS NULL AND NOT EXISTS (SELECT 1 FROM buchungen s WHERE s.storno_von = b.id) ORDER BY b.datum, b.id`, k.id, a.von, a.bis)) {
          const doks = all(`SELECT id, datei, titel, absender, datum, betrag_ct FROM dokumente WHERE buchung_id IN (?, ?) AND status <> 'papierkorb' ORDER BY id`, b.id, b.gruppe ?? b.id);
          if (!doks.length) { fehlend.push({ kostenart: k.bezeichnung, datum: b.datum, text: b.text ?? '', betrag_ct: b.ct, buchung_id: b.id }); continue; }
          for (const d of doks) {
            if (gesehen.has(d.id)) continue;
            gesehen.add(d.id);
            const punkt = d.datei.lastIndexOf('.'), endung = punkt > 0 ? d.datei.slice(punkt) : '';
            // Two alike get a number in the archive (electron/zip.cjs).
            const name = `${sauber(k.bezeichnung) || 'Kosten'}/${sauber(`${d.datum ?? b.datum} ${d.absender || d.titel}${d.betrag_ct ? ` ${euro(d.betrag_ct).replace(/\s€/, ' EUR')}` : ''}`)}${endung}`;
            belege.push({ datei: d.datei, name, kostenart: k.bezeichnung });
          }
        }
      }
      const o = get('SELECT bezeichnung FROM objekte WHERE id = ?', a.objekt_id);
      return { objekt: o.bezeichnung, titel: a.titel, von: a.von, bis: a.bis, belege, fehlend,
        gewerbe: vertraegeMitBrief(a.daten).some((id) => get(`SELECT 1 FROM mietverhaeltnisse m JOIN einheiten e ON e.id = m.einheit_id WHERE m.id = ? AND e.art = 'Gewerbe'`, id)) };
    },
  };
};
// The list that goes into the folder; nicht_gefunden: names whose file is not on the disk.
module.exports.liesmich = (d, nichtGefunden = []) => [`Belege zur Betriebskostenabrechnung ${tag(d.von)} – ${tag(d.bis)}`, d.objekt, '',
  `${d.belege.length - nichtGefunden.length} Belege, sortiert nach Kostenart.`,
  ...(d.fehlend.length ? ['', 'Ohne Beleg gebucht:', ...d.fehlend.map((f) => `- ${f.kostenart}, ${tag(f.datum)}, ${euro(f.betrag_ct)}${f.text ? `: ${f.text}` : ''}`)] : []),
  ...(nichtGefunden.length ? ['', 'Datei nicht gefunden:', ...nichtGefunden.map((n) => `- ${n}`)] : []), ''].join('\r\n');
