// „Alles neu lesen“ (E-48): papers already read are read once more, e.g. after an update that reads better. They wait in
// a queue of their own, so new post always goes first and every paper stays readable and searchable until its turn.
// Inbox: as with „Neu lesen“, what Mietshaus had filled in is read afresh, what the user entered stays.
// Filed: only the text is renewed; missing or differing values are kept as findings and taken over by a click.
const SCHLUESSEL = 'neu_lesen';
const FELDER = { betrag_ct: 'Betrag', datum: 'Datum', faellig: 'Fällig am', rechnungsnr: 'Rechnungs-/Aktenzeichen', iban: 'IBAN', absender: 'Absender', typ: 'Art' };
// Written differently on every letter: only said when nothing is there yet.
const NUR_FEHLEND = new Set(['absender', 'typ']);
const GELESEN = ['betrag_ct', 'datum', 'faellig', 'rechnungsnr', 'iban', 'absender', 'steller', 'steuer', 'positionen', 'netto_ct', 'ust_ct', 'lohn_ct', 'gelesen'];
const json = (x) => { try { return JSON.parse(x ?? 'null'); } catch { return null; } };
const glatt = (x) => String(x ?? '').replace(/\s/g, '').toLowerCase();
const lesbar = (t) => (String(t ?? '').match(/[\p{L}\d]/gu) ?? []).length >= 10;

// ar: the archive's own functions (archiv.cjs); IN_WELT: SQL, the paper belongs to the world the user works in.
module.exports = function neulesen({ db, all, get, tx, wl, ar, merken, indexieren, selbstErkannt, IN_WELT }) {
  const laden = () => ({ ids: [], arbeit: [], wieder: [], fehler: [], gesamt: 0, geaendert: 0, ...json(get('SELECT wert FROM einstellungen WHERE schluessel = ?', SCHLUESSEL)?.wert) });
  const sichern = (s) => {
    if (!s.ids.length && !s.arbeit.length && s.gesamt && !s.beendet) Object.assign(s, { beendet: new Date().toISOString(), melden: true });
    merken(SCHLUESSEL, JSON.stringify(s));
  };
  const ohne = (liste, id) => liste.filter((x) => x !== id);
  const LESBAR = `(d.analyse = 'fertig' OR d.analyse LIKE 'fehler%') AND coalesce(d.typ, '') <> 'Foto' AND coalesce(d.quelle, '') <> 'programm'`;
  const auswahl = (status) => all(`SELECT d.id FROM dokumente d WHERE d.status = ? AND ${LESBAR} AND ${IN_WELT('d')} ORDER BY d.id DESC`, status).map((d) => d.id);
  const gescheitert = (s, id, meldung) => { s.fehler = [...s.fehler.filter((x) => x.id !== id), { id, meldung: String(meldung).slice(0, 200) }].slice(-200); };

  const gelesenVon = (id) => json(get('SELECT gelesen FROM dokumente WHERE id = ?', id)?.gelesen) ?? {};
  const notieren = (id, g) => db.prepare('UPDATE dokumente SET gelesen = ? WHERE id = ?').run(JSON.stringify(g), id);
  function erledigt(id, feld, bleibt = null) {
    const g = gelesenVon(id), { [feld]: _, ...rest } = g.nachlese ?? {};
    notieren(id, { ...g, nachlese: rest, ...(bleibt != null ? { nachlese_ok: { ...g.nachlese_ok, [feld]: bleibt } } : {}) });
  }

  // What a filed paper would say if it came in today: read like new post and then undone.
  function probe(id, lesung) {
    db.exec('SAVEPOINT neulesen');
    try {
      db.prepare(`UPDATE dokumente SET status = 'postfach', analyse = 'läuft', ${GELESEN.map((k) => `${k} = NULL`).join(', ')} WHERE id = ?`).run(id);
      ar.analyseSpeichern(id, ...lesung);
      return { d: get('SELECT * FROM dokumente WHERE id = ?', id), stellen: ar.dokumentFundstellen(id) ?? {} };
    } finally { db.exec('ROLLBACK TO neulesen'); db.exec('RELEASE neulesen'); }
  }
  function vergleichen(alt, neu, stellen) {
    const selbst = selbstErkannt(alt.id), ok = gelesenVon(alt.id).nachlese_ok ?? {}, funde = {};
    for (const k of Object.keys(FELDER)) {
      const wert = neu[k];
      if (wert == null || glatt(ok[k]) === glatt(wert)) continue;
      if (k === 'faellig' && alt.buchung_id) continue; // booked: no deadline to watch any more
      if (alt[k] != null && (NUR_FEHLEND.has(k) || glatt(alt[k]) === glatt(wert) || !selbst(k))) continue;
      const s = stellen[k.replace('_ct', '')];
      funde[k] = { alt: alt[k] ?? null, neu: wert, ...(s && !s.sicher ? { grund: s.grund ?? 'Nicht eindeutig' } : {}) };
    }
    return funde;
  }

  function ergebnis(id, ...lesung) {
    const s = laden(), d = get('SELECT * FROM dokumente WHERE id = ?', id);
    s.arbeit = ohne(s.arbeit, id);
    if (d && ['postfach', 'abgelegt'].includes(d.status)) {
      const [text, seiten, ocr, , , , stellen] = lesung;
      // Never worse than before: an empty reading does not replace a text.
      if (!lesbar(text) && lesbar(d.text)) gescheitert(s, id, 'Diesmal wurde kein Text gefunden, der bisherige bleibt.');
      else if (d.status === 'postfach') {
        db.prepare(`UPDATE dokumente SET analyse = 'läuft' WHERE id = ?`).run(id); // the change log tells the reading from the user by it
        ar.analyseSpeichern(id, ...lesung);
        const neu = get('SELECT * FROM dokumente WHERE id = ?', id);
        if (Object.keys(FELDER).some((k) => neu[k] !== d[k])) s.geaendert++;
      } else {
        const neu = probe(id, lesung), funde = vergleichen(d, neu.d, neu.stellen);
        db.prepare(`UPDATE dokumente SET text = ?, seiten = ?, ocr = ?, layout = ?, analyse = 'fertig' WHERE id = ?`).run(text ?? '', seiten ?? null, ocr ? 1 : 0, stellen?.length ? JSON.stringify(stellen) : null, id);
        notieren(id, { ...gelesenVon(id), nachlese: funde });
        indexieren(id);
      }
    }
    sichern(s);
  }

  // Findings that still hold: the value has not been changed since.
  const funde = (nur = null) => all(`SELECT d.id, d.titel, d.datei, d.buchung_id, d.gelesen, ${Object.keys(FELDER).map((k) => `d.${k}`).join(', ')}, o.bezeichnung AS objekt FROM dokumente d LEFT JOIN objekte o ON o.id = d.objekt_id
    WHERE d.status = 'abgelegt' AND coalesce(json_extract(d.gelesen, '$.nachlese'), '{}') <> '{}' AND (? IS NULL OR d.id = ?) AND ${IN_WELT('d')} ORDER BY d.id DESC`, nur, nur)
    .flatMap((d) => Object.entries(json(d.gelesen).nachlese).filter(([k, x]) => FELDER[k] && (d[k] ?? null) === x.alt).map(([feld, x]) => ({
      id: d.id, titel: d.titel, datei: d.datei, objekt: d.objekt, gebucht: !!d.buchung_id, feld, name: FELDER[feld], ...x,
      // The amount of a posting is not changed by changing the paper.
      nur_ansehen: !!d.buchung_id && feld === 'betrag_ct' && x.alt != null })));

  return {
    neuLesenStand: () => {
      const s = laden(), titel = (id) => get(`SELECT d.titel, d.datei FROM dokumente d WHERE d.id = ? AND ${IN_WELT('d')}`, id);
      return { postfach: auswahl('postfach').length, abgelegt: auswahl('abgelegt').length, offen: s.ids.length + s.arbeit.length, gesamt: s.gesamt, geaendert: s.geaendert,
        gestartet: s.gestartet ?? null, beendet: s.beendet ?? null, angehalten: !!s.angehalten, fehler: s.fehler.map((x) => ({ ...x, ...titel(x.id) })).filter((x) => x.titel) };
    },
    // Newest first: they are the ones being worked on. Pressed again while running: only what is not waiting yet is added.
    neuLesenStarten: (was) => tx(() => {
      const ids = [...(was?.postfach ? auswahl('postfach') : []), ...(was?.abgelegt ? auswahl('abgelegt') : [])];
      const s = laden(), laeuft = s.ids.length + s.arbeit.length > 0;
      const neu = ids.filter((id) => !laeuft || (!s.ids.includes(id) && !s.arbeit.includes(id)));
      if (!neu.length) return 0;
      sichern(laeuft ? { ...s, ids: [...s.ids, ...neu], gesamt: s.gesamt + neu.length } : { ids: neu, arbeit: [], wieder: [], fehler: [], gesamt: neu.length, geaendert: 0, gestartet: new Date().toISOString() });
      return neu.length;
    }),
    neuLesenAnhalten: () => tx(() => { const s = laden(); if (s.ids.length) sichern({ ...s, ids: [], angehalten: true }); }),
    neuLesenNaechste: () => tx(() => {
      const s = laden();
      for (let d = null; s.ids.length;) {
        const id = s.ids.shift();
        d = get(`SELECT d.id, d.datei, d.name FROM dokumente d WHERE d.id = ? AND d.status IN ('postfach', 'abgelegt') AND ${LESBAR}`, id);
        if (d) s.arbeit.push(id);
        if (d || !s.ids.length) { sichern(s); if (d) return d; }
      }
      return null;
    }),
    neuLesenErgebnis: (id, ...lesung) => tx(() => ergebnis(id, ...lesung)),
    neuLesenFehler: (id, meldung) => tx(() => { const s = laden(); s.arbeit = ohne(s.arbeit, id); gescheitert(s, id, meldung); sichern(s); }),
    neuLesenVerworfen: (id) => tx(() => { const s = laden(); s.arbeit = ohne(s.arbeit, id); sichern(s); }),
    // Being read when the server stopped: tried once more at the end, the second time it is the paper's fault.
    neuLesenAbgebrochen: () => tx(() => {
      const s = laden();
      if (!s.arbeit.length) return;
      for (const id of s.arbeit) { if (s.wieder.includes(id)) gescheitert(s, id, 'Der Server wurde beim Lesen zweimal beendet (z. B. Speicher voll).'); else { s.wieder.push(id); if (!s.angehalten) s.ids.push(id); } }
      sichern({ ...s, arbeit: [] });
    }),
    neuLesenWartend: () => { const s = laden(); return s.ids.length + s.arbeit.length; },
    // Once when everything is done: what the notification says.
    neuLesenMeldung: () => tx(() => {
      const s = laden();
      if (!s.melden) return null;
      merken(SCHLUESSEL, JSON.stringify({ ...s, melden: false }));
      return s.angehalten ? null : { gesamt: s.gesamt, fehler: s.fehler.length, funde: funde().length };
    }),
    neuLesenFunde: () => funde(),
    neuLesenUebernehmen: (liste) => tx(() => {
      let n = 0;
      for (const { id, feld } of liste) {
        wl.zugriff('dokument', id);
        const x = funde(id).find((f) => f.feld === feld);
        if (x && !x.nur_ansehen) { ar.dokumentSpeichern({ id, [feld]: x.neu }); n++; }
        if (!x?.nur_ansehen) erledigt(id, feld);
      }
      return n;
    }),
    neuLesenBleibt: (dokumentId, feld) => tx(() => { wl.zugriff('dokument', dokumentId); erledigt(dokumentId, feld, gelesenVon(dokumentId).nachlese?.[feld]?.neu); }),
  };
};
