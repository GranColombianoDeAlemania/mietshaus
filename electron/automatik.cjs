// Automation and checks: runs routine work by itself (monthly charges) and reports what needs a decision
// or is missing. Each hint has a stable key so it can be snoozed or marked as done.
const { tageZwischen, selbstSql, nkFaellig, nkOhneZugang } = require('./buchhaltung.cjs');
const ortszeit = require('./zeit.cjs');
const { verjaehrungDroht } = require('./verjaehrung.cjs');
const { NICHT_ZAEHLEND } = require('./verwaltung.cjs');
const wegStand = require('./wegjahr.cjs').stand;

const heute = () => ortszeit.heute();
const plusTage = (iso, n) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
const plusMonate = (iso, n) => {
  const d = new Date(iso.slice(0, 7) + '-01T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
};
// Day-exact months: 20.08. + 15 months = 20.11.; the 31st becomes the last day of a shorter month.
const plusMonateTag = (iso, n) => {
  const d = new Date(iso + 'T00:00:00Z');
  const z = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
  z.setUTCDate(Math.min(d.getUTCDate(), new Date(Date.UTC(z.getUTCFullYear(), z.getUTCMonth() + 1, 0)).getUTCDate()));
  return z.toISOString().slice(0, 10);
};
const euro = (ct) => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format((ct ?? 0) / 100);
const { datumDe } = require('./zeit.cjs');

module.exports = function automatik({ db, all, get, tx, PERSON_NAME, bh, ab, vw, kz, pf, dl, da, vj, ka, en, einstellungen }) {
  const einst = () => einstellungen();

  // Monthly charges up to the current month for all objects. Starts with the month automation was switched on,
  // so older months are never filled in behind the user's back.
  function sollstellungAutomatisch() {
    const e = einst();
    if (e.auto_soll === '0') return { erzeugt: 0 };
    const monat = heute().slice(0, 7);
    let ab_monat = e.auto_soll_ab;
    if (!ab_monat) {
      ab_monat = monat;
      db.prepare(`INSERT INTO einstellungen (schluessel, wert) VALUES ('auto_soll_ab', ?) ON CONFLICT (schluessel) DO NOTHING`).run(ab_monat);
    }
    let erzeugt = 0;
    for (const o of all('SELECT id FROM objekte WHERE archiviert IS NULL')) {
      const neu = bh.sollstellung(o.id, ab_monat, monat, true).filter((z) => !z.vorhanden);
      if (neu.length) {
        bh.sollstellung(o.id, ab_monat, monat, false);
        erzeugt += neu.length;
      }
    }
    return { erzeugt, ab_monat };
  }

  // People and applicants: a deletion can be undone from the change log for 30 days; then their entries in the log are
  // blanked (GDPR, Art. 17). Returns the number of entries blanked.
  function protokollAnonymisieren(tage = 30, t = heute()) {
    let n = 0;
    for (const tab of ['personen', 'interessenten']) {
      n += db.prepare(`UPDATE protokoll SET alt = CASE WHEN alt IS NULL THEN NULL ELSE '{"anonymisiert":1}' END,
          neu = CASE WHEN neu IS NULL THEN NULL ELSE '{"anonymisiert":1}' END
        WHERE tabelle = ?1 AND (coalesce(alt, '') NOT IN ('', '{"anonymisiert":1}') OR coalesce(neu, '') NOT IN ('', '{"anonymisiert":1}'))
          AND datensatz IN (SELECT datensatz FROM protokoll WHERE tabelle = ?1 AND aktion = 'gelöscht' AND date(zeit) <= date(?2, '-' || ?3 || ' days'))
          AND datensatz NOT IN (SELECT id FROM ${tab})`).run(tab, t, tage).changes;
    }
    return n;
  }

  function lauf() {
    const r = sollstellungAutomatisch();
    // Duties of the houses: a case once the lead time of the next date has begun.
    try { r.pflichten = pf ? pf.pflichtVorgaenge() : 0; } catch (e) { console.error('Pflichten', e); }
    // Tasks for missing master data are done once the entry is there (E-38).
    try { r.einrichtung = en ? en.einrichtungAbgleichen() : 0; } catch (e) { console.error('Fehlende Angaben', e); }
    // Recurring expenses paid by direct debit without a bank statement in the program: booked on their day.
    try { r.dauerausgaben = da ? da.dauerausgabenBuchen() : 0; } catch (e) { console.error('Dauerausgaben', e); }
    // Applicants turned down are deleted six months later, as the self-disclosure promises (GDPR, Art. 5 and 17).
    try { r.interessenten_geloescht = db.prepare(`DELETE FROM interessenten WHERE status = 'absage' AND abgesagt_am IS NOT NULL AND abgesagt_am <= date(?, '-6 months')`).run(ortszeit.heute()).changes; }
    catch (e) { console.error('Interessenten löschen', e); }
    try { r.protokoll_anonymisiert = protokollAnonymisieren(); } catch (e) { console.error('Protokoll anonymisieren', e); }
    db.prepare(`INSERT INTO einstellungen (schluessel, wert) VALUES ('auto_letzter_lauf', ?) ON CONFLICT (schluessel) DO UPDATE SET wert = excluded.wert`)
      .run(new Date().toISOString());
    return r;
  }

  // ---------- checks ----------
  // stufe: 'rot' (handeln), 'orange' (bald / prüfen), 'gelb' (Chance / Info). ziel: page to open in the app.
  function hinweise({ alle = false } = {}) {
    const h = [];
    const add = (x) => h.push(x);
    const t = heute();
    const jahr = Number(t.slice(0, 4));
    const monat = Number(t.slice(5, 7));
    const objekte = all('SELECT * FROM objekte WHERE archiviert IS NULL ORDER BY bezeichnung');
    const e = einst();

    // A new half-year without its base rate (1 January / 1 July): default interest in reminders would use the old one.
    try {
      const eigene = JSON.parse(e.basiszins_eigene ?? '[]');
      if (require('./basiszins.cjs').fehltAktuell(t, eigene) && objekte.length)
        add({ schluessel: `basiszins:${t.slice(0, 4)}-${t.slice(5, 7) >= '07' ? '2' : '1'}`, stufe: 'gelb', kategorie: 'Buchhaltung', ziel: 'einstellungen',
          text: 'Neuer Basiszinssatz der Bundesbank für dieses Halbjahr noch nicht eingetragen (Einstellungen → Basiszinssatz) – nötig für Verzugszinsen in Mahnungen.' });
    } catch { /* a damaged setting only hides the hint */ }

    // A recurring expense to be booked by itself whose day has passed unbooked (F-061).
    if (da) for (const d of da.dauerausgabenHaengend(t))
      add({ schluessel: `dauer-fehler:${d.id}:${d.naechste}`, stufe: 'orange', kategorie: 'Finanzen', objekt_id: d.objekt_id, objekt: d.objekt, ziel: 'dauerausgaben', dauerhaft: true,
        text: `Dauerausgabe „${d.bezeichnung}“ (${euro(d.betrag_ct)}) vom ${datumDe(d.naechste)} konnte nicht automatisch gebucht werden – liegt der Tag in einem festgeschriebenen Zeitraum oder fehlt ein Geldkonto?` });

    // An expected recurring expense not found in the bank two weeks after its day.
    if (da) for (const d of da.dauerausgabenAusstehend(t))
      add({ schluessel: `dauer:${d.id}:${d.naechste}`, stufe: 'gelb', kategorie: 'Finanzen', objekt_id: d.objekt_id, objekt: d.objekt, ziel: 'dauerausgaben',
        text: `Erwartete Ausgabe „${d.bezeichnung}“ (${euro(d.betrag_ct)}) vom ${datumDe(d.naechste)} nicht im Kontoauszug gefunden – bezahlt, geändert oder beendet?` });

    // Backups: none for three days although automatic, or the monthly restore test failed.
    if (e.auto_sicherung !== '0' && e.letzte_auto_sicherung && Date.now() - new Date(e.letzte_auto_sicherung).getTime() > 3 * 864e5)
      add({ schluessel: 'sicherung:alt', stufe: 'rot', kategorie: 'Sicherung', dauerhaft: true, ziel: 'status',
        text: `Seit ${Math.floor((Date.now() - new Date(e.letzte_auto_sicherung).getTime()) / 864e5)} Tagen keine automatische Sicherung – siehe Status.` });
    try {
      const t = JSON.parse(e.sicherungstest ?? 'null');
      if (t && !t.ok) add({ schluessel: 'sicherung:test', stufe: 'rot', kategorie: 'Sicherung', dauerhaft: true, ziel: 'status', text: `Der Test der Sicherung ist fehlgeschlagen: ${t.fehler}` });
    } catch {}
    if (!e.verwalter_name) add({ schluessel: 'stamm:verwalter', stufe: 'orange', kategorie: 'Stammdaten', text: 'Verwalterdaten fehlen – sie stehen als Absender auf allen Briefen.', ziel: 'einstellungen' });

    const vorschlaege = get(`SELECT count(*) AS n FROM vorschlaege WHERE status = 'offen'`).n;
    if (vorschlaege) add({ schluessel: 'claude:vorschlaege', stufe: 'orange', kategorie: 'Claude', dauerhaft: true, ziel: 'vorschlaege',
      text: `${vorschlaege} ${vorschlaege === 1 ? 'Vorschlag' : 'Vorschläge'} von Claude ${vorschlaege === 1 ? 'wartet' : 'warten'} auf deine Freigabe (zum Beispiel Ablage, Verträge oder Buchungen).` });
    const postfach = get(`SELECT count(*) AS n FROM dokumente WHERE status = 'postfach'`).n;
    if (postfach) add({ schluessel: 'dok:postfach', stufe: 'orange', kategorie: 'Dokumente', text: `${postfach} Dokument(e) im Postfach warten auf Ablage.`, ziel: 'postfach', dauerhaft: true });
    const fehler = get(`SELECT count(*) AS n FROM dokumente WHERE analyse LIKE 'fehler%' AND status <> 'papierkorb'`).n;
    if (fehler) add({ schluessel: 'dok:fehler', stufe: 'gelb', kategorie: 'Dokumente', text: `${fehler} Dokument(e) konnten nicht gelesen werden.`, ziel: 'archiv' });

    // Once after version 0.8: months that had been charged by day are now full months.
    try {
      const u = JSON.parse(e.umstellung_monatlich ?? 'null');
      const umgebucht = (u?.monate ?? []).filter((x) => x.gebucht);
      const gesperrt = (u?.monate ?? []).filter((x) => !x.gebucht);
      const monatDe = (m) => `${m.slice(5, 7)}/${m.slice(0, 4)}`;
      if (umgebucht.length) add({ schluessel: 'umstellung:monatlich', stufe: 'gelb', kategorie: 'Buchhaltung', ziel: 'soll',
        text: `Miete und Hausgeld sind jetzt immer volle Monatsbeträge. Umgebucht: ${umgebucht.slice(0, 3).map((x) => `${x.name} ${monatDe(x.monat)} ${euro(x.alt_ct)} → ${euro(x.neu_ct)}`).join('; ')}`
          + `${umgebucht.length > 3 ? ` und ${umgebucht.length - 3} weitere` : ''}.`
          + (gesperrt.length ? ` ${gesperrt.length} Monat(e) in festgeschriebenen Zeiträumen oder von Hand storniert sind unverändert.` : '') });
    } catch { /* no conversion recorded */ }

    for (const r of all(`SELECT d.id, d.titel, d.absender, d.betrag_ct, d.faellig, d.objekt_id, o.bezeichnung AS objekt FROM dokumente d
        LEFT JOIN objekte o ON o.id = d.objekt_id WHERE d.typ = 'Rechnung' AND d.buchung_id IS NULL AND d.faellig IS NOT NULL AND d.faellig <= ? AND d.status <> 'papierkorb'
        -- The same invoice stored twice (e.g. PDF and photo) is reported once.
        AND NOT EXISTS (SELECT 1 FROM dokumente x WHERE x.id < d.id AND x.status <> 'papierkorb' AND x.rechnungsnr = d.rechnungsnr AND coalesce(x.betrag_ct, -1) = coalesce(d.betrag_ct, -1)
          AND coalesce(x.absender, '') = coalesce(d.absender, ''))`, plusTage(t, 7))) {
      add({ schluessel: `re:${r.id}`, stufe: r.faellig < t ? 'rot' : 'orange', kategorie: 'Rechnungen', objekt_id: r.objekt_id, objekt: r.objekt,
        text: `Rechnung ${r.absender ?? r.titel} über ${euro(r.betrag_ct)} ${r.faellig < t ? 'überfällig seit' : 'fällig am'} ${datumDe(r.faellig)}.`, ziel: 'rechnungen',
        links: [{ text: `Rechnung ${r.absender ?? r.titel}`, ziel: { dokument: r.id } }] });
    }

    for (const o of objekte) {
      const miete = o.art !== 'weg', weg = o.art !== 'miete';
      const ziel = (s) => ({ objekt_id: o.id, objekt: o.bezeichnung, ziel: s });

      // Arrears: monthly charges not (fully) paid by their due date.
      for (const k of all(`SELECT * FROM konten WHERE objekt_id = ? AND klasse = 'person'`, o.id)) {
        const op = bh.offenePostenKonto(k.id, t);
        // Only what was not paid by its due date counts; something due today is not yet late.
        const ueberfaellig = op.offen.filter((x) => x.verzug >= 1);
        const betrag = Math.max(0, ueberfaellig.reduce((s, x) => s + x.offen_ct, 0) - op.guthaben_ct);
        if (!betrag) continue;
        // Arrears that lapse at the end of this year (E-24) – also when set aside or on a plan, only not with the lawyer.
        const droht = k.mahn_status === 'anwalt' ? null : verjaehrungDroht(op, t);
        if (droht) add({ modus: k.vertrag_typ, schluessel: `verj:${k.id}:${t.slice(0, 7)}`, stufe: monat === 12 ? 'rot' : 'orange', kategorie: k.vertrag_typ === 'weg' ? 'Hausgeld' : 'Miete',
          text: `Verjährung droht bei ${k.bezeichnung}: ${euro(droht.betrag_ct)} aus ${droht.jahr} verjähren spätestens mit Ablauf des ${datumDe(droht.am)} (§§ 195, 199 BGB). Eine Mahnung stoppt das nicht – nötig sind ein Anerkenntnis, eine Klage oder ein zugestellter Mahnbescheid.`,
          ...ziel('op'), links: k.vertrag_id ? [{ text: k.bezeichnung, ziel: { vertrag: k.vertrag_id, typ: k.vertrag_typ } }] : [] });
        // With the lawyer, set aside or with a later payment date: no hint until that day.
        if (k.mahn_status === 'anwalt' || (k.mahn_status && k.mahn_bis && k.mahn_bis >= t)) continue;
        const alt = Math.max(...ueberfaellig.map((x) => x.verzug));
        const monate = ueberfaellig.map((x) => x.monat ? `${x.monat.slice(5)}/${x.monat.slice(2, 4)}${x.status === 'teilweise bezahlt' ? ' (teilw.)' : ''}` : x.text).join(', ');
        add({ modus: k.vertrag_typ, schluessel: `op:${k.id}:${t.slice(0, 7)}`, stufe: alt >= 14 ? 'rot' : 'orange', kategorie: k.vertrag_typ === 'weg' ? 'Hausgeld' : 'Miete',
          text: `Rückstand ${k.bezeichnung}: ${euro(betrag)} – offen: ${monate} (seit ${alt} Tagen).`, ...ziel('op'),
          links: k.vertrag_id ? [{ text: k.bezeichnung, ziel: { vertrag: k.vertrag_id, typ: k.vertrag_typ } }] : [] });
      }

      // Instalment agreements: a missed instalment, or the plan paid off.
      for (const r of all(`SELECT r.id, k.bezeichnung, k.vertrag_id, k.vertrag_typ FROM ratenplaene r JOIN konten k ON k.id = r.konto_id
          WHERE k.objekt_id = ? AND r.status = 'aktiv'`, o.id)) {
        const st = bh.ratenplanStand(r.id, t);
        const links = r.vertrag_id ? [{ text: r.bezeichnung, ziel: { vertrag: r.vertrag_id, typ: r.vertrag_typ } }] : [];
        if (st.erfuellt) add({ modus: r.vertrag_typ, schluessel: `rate-ok:${r.id}`, stufe: 'gelb', kategorie: 'Ratenzahlung', ...ziel('op'), links,
          text: `Ratenzahlung ${r.bezeichnung} ist vollständig bezahlt – Vereinbarung als erfüllt abschließen.` });
        else if (st.verzug_ct > 0) add({ modus: r.vertrag_typ, schluessel: `rate:${r.id}:${t.slice(0, 7)}`, stufe: 'rot', kategorie: 'Ratenzahlung', ...ziel('op'), links,
          text: `Ratenzahlung ${r.bezeichnung}: ${euro(st.verzug_ct)} der fälligen Raten fehlen.` });
      }

      // Returned direct debits in the last 30 days.
      for (const b of all(`SELECT b.datum, b.betrag_ct, k.bezeichnung, k.vertrag_id, k.vertrag_typ FROM buchungen b JOIN konten k ON k.id = b.soll_id
          WHERE b.objekt_id = ? AND k.klasse = 'person' AND b.art = 'bank' AND b.datum >= ? AND lower(coalesce(b.text,'')) GLOB '*r*cklastschrift*'`, o.id, plusTage(t, -30))) {
        add({ schluessel: `rl:${o.id}:${b.datum}:${b.betrag_ct}`, stufe: 'rot', kategorie: 'Bank', text: `Rücklastschrift ${b.bezeichnung} über ${euro(b.betrag_ct)} am ${datumDe(b.datum)}.`, ...ziel('op'),
          links: b.vertrag_id ? [{ text: b.bezeichnung, ziel: { vertrag: b.vertrag_id, typ: b.vertrag_typ } }] : [] });
      }

      // Service-charge statement: due 12 months after the end of the period (§ 556 Abs. 3 BGB), also for periods that are not calendar years.
      const nkf = miete ? nkFaellig(get, o.id, t) : null;
      if (nkf) {
        if (t >= nkf.nach_zwei_monaten) {
          add({ modus: 'miete', schluessel: `nk:${o.id}:${nkf.bis}`, stufe: t >= nkf.drei_monate_vorher ? 'rot' : 'orange', kategorie: 'Abrechnung', ...ziel('nk'),
            text: `Betriebskostenabrechnung ${nkf.name} (${datumDe(nkf.von)} – ${datumDe(nkf.bis)}) erstellen – Frist ${datumDe(nkf.frist)} (danach keine Nachforderung mehr).` });
          // Cost types that had postings in the period before but none in this one: an invoice may be missing.
          const vj = (iso) => `${Number(iso.slice(0, 4)) - 1}${iso.slice(4)}`;
          for (const k of all(`SELECT k.id, k.bezeichnung FROM konten k WHERE k.objekt_id = ? AND k.klasse = 'kosten' AND k.umlagefaehig = 1
              AND EXISTS (SELECT 1 FROM buchungen b WHERE b.soll_id = k.id AND b.datum BETWEEN ? AND ?)
              AND NOT EXISTS (SELECT 1 FROM buchungen b WHERE b.soll_id = k.id AND b.datum BETWEEN ? AND ?)`, o.id, vj(nkf.von), vj(nkf.bis), nkf.von, nkf.bis)) {
            add({ modus: 'miete', schluessel: `nkfehlt:${k.id}:${nkf.bis}`, stufe: 'orange', kategorie: 'Abrechnung', ...ziel('archiv'),
              text: `Für „${k.bezeichnung}“ fehlt im Zeitraum ${nkf.name} eine Rechnung (im Zeitraum davor war gebucht) – für die Betriebskostenabrechnung nachreichen.`,
              links: [{ text: k.bezeichnung, ziel: { konto: k.id } }] });
          }
        }
      }

      // Saved is not delivered: the deadline is about the day a statement reaches the tenant (E-29).
      for (const a of miete ? nkOhneZugang(all, o.id) : []) {
        const wer = a.vertraege.map((id) => get(`SELECT m.id, ${PERSON_NAME} AS name FROM mietverhaeltnisse m JOIN personen p ON p.id = m.person_id WHERE m.id = ?`, id)).filter(Boolean);
        const nah = t >= plusTage(a.frist, -92);
        add({ modus: 'miete', schluessel: `nkzugang:${a.id}`, stufe: nah && !a.ersetzt_id ? 'rot' : 'orange', kategorie: 'Abrechnung', ...ziel('nk'),
          text: `Betriebskostenabrechnung ${a.name}${a.ersetzt_id ? ' (Korrektur)' : ''}: ${a.gebucht ? 'Zugang noch nicht eingetragen' : 'noch nicht freigegeben'} bei ${wer.map((x) => x.name).join(', ')}.${a.ersetzt_id ? ''
            : t > a.frist ? ` Die Frist ist am ${datumDe(a.frist)} abgelaufen.` : ` Sie muss bis ${datumDe(a.frist)} beim Mieter sein.`}`,
          links: wer.map((x) => ({ text: x.name, ziel: { vertrag: x.id, typ: 'miete' } })) });
      }

      if (weg && get('SELECT count(*) AS n FROM eigentum g JOIN einheiten e ON e.id = g.einheit_id WHERE e.objekt_id = ?', o.id).n) {
        // Saved is not resolved: a draft is asked about until it is on the agenda, a resolved one until it is booked (F-130).
        const offen = (typ, j, name, seite, erledigt) => {
          const s = wegStand(get, o.id, typ, j);
          if (s === 'entwurf' && !get(`SELECT 1 FROM tops p JOIN versammlungen v ON v.id = p.versammlung_id JOIN abrechnungen a ON a.id = p.abrechnung_id WHERE a.objekt_id = ? AND a.typ = ? AND substr(a.von, 1, 4) = ? AND v.datum >= ?`, o.id, typ, String(j), t)
            && !get(`SELECT 1 FROM umlaufbeschluesse u JOIN abrechnungen a ON a.id = u.abrechnung_id WHERE a.objekt_id = ? AND a.typ = ? AND substr(a.von, 1, 4) = ? AND u.abgeschlossen_am IS NULL`, o.id, typ, String(j)))
            add({ modus: 'weg', schluessel: `${typ}beschluss:${o.id}:${j}`, stufe: 'orange', kategorie: 'Abrechnung', ...ziel(seite), text: `${name} ${j} ist gespeichert, aber noch nicht beschlossen. Setze sie auf die Tagesordnung.`.replace('Setze sie', typ === 'wipl' ? 'Setze ihn' : 'Setze sie') });
          if (s === 'beschlossen') add({ modus: 'weg', schluessel: `${typ}buchen:${o.id}:${j}`, stufe: 'orange', kategorie: 'Abrechnung', ...ziel(seite), text: `${name} ${j} ist beschlossen, aber noch nicht ${erledigt}.` });
          return s;
        };
        if (!(monat >= 3 ? offen('weg', jahr - 1, 'Jahresabrechnung', 'wegabr', 'gebucht') : 'früh')) {
          add({ modus: 'weg', schluessel: `weg:${o.id}:${jahr - 1}`, stufe: monat >= 7 ? 'rot' : 'orange', kategorie: 'Abrechnung', ...ziel('wegabr'),
            text: `Jahresabrechnung ${jahr - 1} für die Eigentümerversammlung erstellen.` });
        }
        if (!offen('wipl', jahr + 1, 'Wirtschaftsplan', 'wipl', 'übernommen') && monat >= 9) {
          add({ modus: 'weg', schluessel: `wipl:${o.id}:${jahr + 1}`, stufe: 'orange', kategorie: 'Abrechnung', ...ziel('wipl'), text: `Wirtschaftsplan ${jahr + 1} vorbereiten.` });
        }
        if (monat >= 6 && !get(`SELECT 1 FROM versammlungen WHERE objekt_id = ? AND substr(datum, 1, 4) = ?`, o.id, String(jahr))) {
          add({ modus: 'weg', schluessel: `vers:${o.id}:${jahr}`, stufe: monat >= 10 ? 'rot' : 'orange', kategorie: 'WEG', ...ziel('versammlungen'),
            text: `Für ${jahr} ist noch keine Eigentümerversammlung angelegt (mindestens einmal jährlich, Ladungsfrist 3 Wochen).` });
        }
        // The minutes are to be drawn up without delay (§ 24 Abs. 6 WEG): asked about a week after the votes.
        for (const v of all(`SELECT v.* FROM versammlungen v WHERE v.objekt_id = ? AND v.datum BETWEEN ? AND ? AND EXISTS (SELECT 1 FROM tops p WHERE p.versammlung_id = v.id AND p.ergebnis IS NOT NULL)
            AND NOT EXISTS (SELECT 1 FROM wegversand w WHERE w.versammlung_id = v.id AND w.art = 'protokoll')`, o.id, plusTage(t, -90), plusTage(t, -7)))
          add({ modus: 'weg', schluessel: `protokoll:${v.id}`, stufe: 'orange', kategorie: 'WEG', ...ziel('versammlungen'), text: `Protokoll der Versammlung am ${datumDe(v.datum)} erstellen und verschicken (§ 24 Abs. 6 WEG: unverzüglich).` });
        for (const u of all('SELECT * FROM umlaufbeschluesse WHERE objekt_id = ? AND abgeschlossen_am IS NULL AND frist < ?', o.id, t))
          add({ modus: 'weg', schluessel: `umlauf:${u.id}`, stufe: 'orange', kategorie: 'WEG', ...ziel('beschluesse'), text: `Umlaufbeschluss „${u.titel}“: Die Rückgabe war bis ${datumDe(u.frist)} erbeten. Halte das Ergebnis fest.` });
        // Three weeks between receipt of the invitation and the meeting (§ 24 Abs. 4 WEG): by post three days for delivery.
        const postlauf = (v) => (v.einladung_weg === 'post' || !v.einladung_weg ? 3 : 0);
        for (const v of all(`SELECT * FROM versammlungen WHERE objekt_id = ? AND datum BETWEEN ? AND ? AND (einladung_am IS NULL OR einladung_am = '')`, o.id, t, plusTage(t, 38))) {
          const spaetestens = plusTage(v.datum, -21 - postlauf(v));
          add({ modus: 'weg', schluessel: `einl:${v.id}`, stufe: t >= plusTage(spaetestens, -3) ? 'rot' : 'orange', kategorie: 'WEG', ...ziel('versammlungen'),
            text: `Einladung zur Versammlung am ${datumDe(v.datum)} verschicken – spätestens ${datumDe(spaetestens)}${postlauf(v) ? ' per Post (3 Tage Postlauf)' : ''}, damit sie drei Wochen vorher zugeht.` });
        }
        for (const v of all(`SELECT * FROM versammlungen WHERE objekt_id = ? AND datum >= ? AND einladung_am IS NOT NULL AND einladung_am <> ''`, o.id, t)) {
          if (plusTage(v.einladung_am, postlauf(v)) > plusTage(v.datum, -21))
            add({ modus: 'weg', schluessel: `einlspaet:${v.id}`, stufe: 'rot', kategorie: 'WEG', ...ziel('versammlungen'),
              text: `Ladungsfrist für die Versammlung am ${datumDe(v.datum)} nicht eingehalten: Einladung am ${datumDe(v.einladung_am)}${postlauf(v) ? ' per Post' : ''}, Zugang später als drei Wochen vorher. Beschlüsse wären anfechtbar (§ 24 Abs. 4 WEG) – Termin verschieben.` });
        }
      }

      // Buildings insurance: without the waiver of underinsurance a too low sum cuts every claim (Entschädigung = Schaden ×
      // Versicherungssumme / Versicherungswert, § 75 VVG) – check the sum every two years.
      for (const v of all(`SELECT * FROM versicherungen WHERE objekt_id = ? AND lower(art) LIKE '%gebäude%' AND coalesce(unterversicherungsverzicht, 0) = 0`, o.id)) {
        if (!v.summe_geprueft_am || v.summe_geprueft_am < plusTage(t, -730))
          add({ modus: miete ? 'miete' : 'weg', schluessel: `unterv:${v.id}`, stufe: 'gelb', kategorie: 'Versicherung', ...ziel('versicherungen'),
            text: `${v.art}: Versicherungssumme ${v.summe_geprueft_am ? 'seit über zwei Jahren' : 'noch nie'} geprüft und kein Unterversicherungsverzicht vermerkt – bei Unterversicherung wird jeder Schaden nur anteilig ersetzt.` });
      }

      if (miete) {
        for (const v of all(`SELECT m.*, e.bezeichnung AS einheit, ${PERSON_NAME} AS name FROM mietverhaeltnisse m JOIN einheiten e ON e.id = m.einheit_id
            JOIN personen p ON p.id = m.person_id WHERE e.objekt_id = ?1 AND m.beginn <= ?2 AND (m.ende IS NULL OR m.ende = '' OR m.ende >= ?2)`, o.id, t)) {
          const links = [{ text: v.name, ziel: { person: v.person_id } }, { text: v.einheit, ziel: { einheit: v.einheit_id } }];
          const modell = get('SELECT * FROM mietmodelle WHERE vertrag_id = ?', v.id);
          // Indexed rent: possible once 12 months have passed and the index has risen.
          if (modell?.art === 'index') {
            try {
              const r = vw.indexBerechnung(v.id);
              if (r.neue_miete_ct > r.alte_miete_ct) add({ modus: 'miete', schluessel: `idx:${v.id}:${r.neu_monat}`, stufe: 'gelb', kategorie: 'Chance', ...ziel('anpassung'), links,
                text: `Indexerhöhung möglich bei ${v.name} (${v.einheit}): +${euro(r.neue_miete_ct - r.alte_miete_ct)} pro Monat, frühestens ab ${datumDe(r.frueheste_wirkung)}.` });
            } catch (err) {
              add({ modus: 'miete', schluessel: `idxfehlt:${v.id}`, stufe: 'gelb', kategorie: 'Stammdaten', ...ziel('anpassung'), links, text: `Indexmiete ${v.name}: ${err.message}` });
            }
          } else if (!modell) {
            // § 558 Abs. 1 BGB: 15 months since the last increase; increases for modernisation or operating costs don't count.
            const letzte = get(`SELECT max(gueltig_ab) AS d FROM anpassungen WHERE vertrag_typ = 'miete' AND vertrag_id = ? AND kaltmiete_ct IS NOT NULL
              AND coalesce(grund, '') NOT IN ${NICHT_ZAEHLEND}`, v.id).d ?? v.beginn;
            if (plusMonateTag(letzte, 15) <= t) add({ modus: 'miete', schluessel: `mh:${v.id}:${jahr}`, stufe: 'gelb', kategorie: 'Chance', ...ziel('anpassung'), links,
              text: `Mieterhöhung prüfen bei ${v.name} (${v.einheit}): Miete seit ${datumDe(letzte)} unverändert.` });
          }
          // Deposit not fully paid three months after move-in.
          if (v.kaution_ct > 0 && plusMonate(v.beginn, 3) <= t) {
            const k = get('SELECT id FROM kautionen WHERE vertrag_id = ?', v.id);
            const ist = k ? get(`SELECT coalesce(sum(CASE WHEN art IN ('einzahlung','zinsen') THEN betrag_ct ELSE -betrag_ct END), 0) AS s FROM kautionsbewegungen WHERE kaution_id = ?`, k.id).s : 0;
            if (ist < v.kaution_ct) add({ modus: 'miete', schluessel: `kau:${v.id}`, stufe: 'orange', kategorie: 'Miete', ...ziel('kaution'), links,
              text: `Kaution ${v.name}: ${euro(ist)} von ${euro(v.kaution_ct)} erfasst.` });
          }
          if (v.ende && v.ende <= plusTage(t, 60)) add({ modus: 'miete', schluessel: `ende:${v.id}`, stufe: 'orange', kategorie: 'Miete', ...ziel('vertraege'), links,
            text: `Mietende ${v.name} (${v.einheit}) am ${datumDe(v.ende)}: Übergabe, Zählerstände, Kautionsabrechnung planen.` });
          if (v.lastschrift && (!get('SELECT iban FROM personen WHERE id = ?', v.person_id)?.iban || !v.sepa_mandat))
            add({ modus: 'miete', schluessel: `ls:${v.id}`, stufe: 'orange', kategorie: 'Bank', ...ziel('vertraege'), links, text: `Lastschrift bei ${v.name}: IBAN oder Mandatsreferenz fehlt.` });
        }
        // Claims for damage after moving out lapse six months after the flat came back (§ 548 BGB, E-24).
        for (const x of vj.rueckgabeFristen(o.id, t)) {
          const grund = [x.maengel.length ? `Mängel laut Protokoll: ${x.maengel.join(', ')}` : '', x.kaution_ct > 0 ? `Kaution ${euro(x.kaution_ct)} noch nicht abgerechnet` : ''].filter(Boolean).join('; ');
          add({ modus: 'miete', schluessel: `rueckgabe:${x.vertrag_id}`, stufe: x.frist <= plusTage(t, 14) ? 'rot' : 'orange', kategorie: 'Miete', ...ziel(x.kaution_ct > 0 ? 'kaution' : 'uebergabe'),
            links: [{ text: x.name, ziel: { vertrag: x.vertrag_id, typ: 'miete' } }],
            text: `Auszug ${x.name} (${x.einheit}): Ansprüche wegen Schäden an der Wohnung verjähren mit Ablauf des ${datumDe(x.frist)} (§ 548 BGB). ${grund}.${x.geschaetzt ? ' Gerechnet ab dem Vertragsende, weil kein abgeschlossenes Auszugsprotokoll vorliegt.' : ''}` });
        }
        // Deposits (E-27): a released payout not entered as paid, and a part kept back that can be settled by now.
        for (const x of ka.offeneAuszahlungen(o.id)) add({ modus: 'miete', schluessel: `kauaus:${x.id}`, stufe: 'orange', kategorie: 'Miete', ...ziel('kaution'),
          links: [{ text: x.name, ziel: { vertrag: x.vertrag_id, typ: 'miete' } }],
          text: `Kaution ${x.name} (${x.einheit}): ${euro(x.auszahlung_ct)} laut Abrechnung vom ${datumDe(x.datum)} sind noch nicht als überwiesen eingetragen.` });
        for (const x of ka.einbehalteFaellig(o.id, t)) add({ modus: 'miete', schluessel: `kaueinb:${x.vertrag_id}`, stufe: 'orange', kategorie: 'Miete', ...ziel('kaution'),
          links: [{ text: x.name, ziel: { vertrag: x.vertrag_id, typ: 'miete' } }],
          text: `Kaution ${x.name} (${x.einheit}): ${euro(x.stand_ct)} sind für Betriebskosten einbehalten. ${x.abgerechnet ? 'Die Abrechnung liegt vor' : 'Die Abrechnungsfrist ist vorbei'} – jetzt abrechnen.` });
        // Advance payments too low: last statement asked for a large back payment and nothing was adjusted since.
        const nk = get(`SELECT * FROM abrechnungen WHERE objekt_id = ? AND typ = 'nk' ORDER BY bis DESC, id DESC LIMIT 1`, o.id);
        if (nk) {
          const d = JSON.parse(nk.daten);
          for (const e2 of d.ergebnisse ?? []) {
            const vz = (e2.bk_vz_ct ?? 0) + (e2.hk_vz_ct ?? 0);
            if (!e2.segment?.vertrag || vz <= 0 || e2.ergebnis_ct <= vz * 0.15) continue;
            const angepasst = get(`SELECT 1 FROM anpassungen WHERE vertrag_typ = 'miete' AND vertrag_id = ? AND gueltig_ab > ? AND (bk_vz_ct IS NOT NULL OR hk_vz_ct IS NOT NULL)`, e2.segment.vertrag.id, nk.bis);
            if (!angepasst && !e2.segment.vertrag.ende) add({ modus: 'miete', schluessel: `vz:${e2.segment.vertrag.id}:${nk.bis}`, stufe: 'gelb', kategorie: 'Chance', ...ziel('nk'),
              links: [{ text: e2.segment.vertrag.name, ziel: { vertrag: e2.segment.vertrag.id, typ: 'miete' } }],
              text: `Vorauszahlungen ${e2.segment.vertrag.name} zu niedrig: Nachzahlung ${euro(e2.ergebnis_ct)} bei ${euro(vz)} Vorauszahlungen – anpassen.` });
          }
        }
        // A garage let with a flat is let (F-008).
        const leer = all(`SELECT e.id, e.bezeichnung, e.art FROM einheiten e WHERE e.objekt_id = ?1 AND NOT EXISTS (SELECT 1 FROM mietverhaeltnisse m
          WHERE (m.einheit_id = e.id OR m.id IN (SELECT vertrag_id FROM vertrag_einheiten WHERE einheit_id = e.id))
          AND m.beginn <= ?2 AND (m.ende IS NULL OR m.ende = '' OR m.ende >= ?2)) AND NOT EXISTS (SELECT 1 FROM eigentum g WHERE g.einheit_id = e.id AND g.selbstnutzer = 1
            AND g.beginn <= ?2 AND (g.ende IS NULL OR g.ende = '' OR g.ende >= ?2))
          AND NOT ${selbstSql('e', '?2')}`, o.id, t);
        if (leer.length) add({ modus: 'miete', schluessel: `leer:${o.id}:${t.slice(0, 7)}`, stufe: 'gelb', kategorie: 'Miete', ...ziel('vermietung'),
          text: `Leerstand: ${leer.map((x) => x.bezeichnung).join(', ')}.`, links: leer.map((x) => ({ text: x.bezeichnung, ziel: { einheit: x.id } })) });
        // A garage or parking space without a contract is vacancy; it can be let with a flat (owner's decision on F-008).
        for (const g of leer.filter((x) => ['Garage', 'Stellplatz'].includes(x.art)))
          add({ modus: 'miete', schluessel: `garage-ohne-vertrag:${g.id}`, stufe: 'gelb', kategorie: 'Miete', ...ziel('vermietung'),
            text: `${g.bezeichnung} (${o.bezeichnung}): ${g.art} ohne Vertrag – mit Wohnung verbinden?`, links: [{ text: g.bezeichnung, ziel: { einheit: g.id } }] });
      }

      // Interest rate fixation ends: look for follow-up financing in time (18 months ahead, urgent within 6).
      // With the balance at that day and what 2 points more interest would cost a year; an ended one (up to a year back) until a new rate is entered.
      for (const d of all(`SELECT * FROM darlehen WHERE objekt_id = ? AND zinsbindung_bis IS NOT NULL AND zinsbindung_bis BETWEEN ? AND ?`, o.id, plusMonate(t, -12), plusMonate(t, 18))) {
        const rest = dl?.tilgungsplan(d.id).rest_zinsbindung_ct ?? null;
        if (rest === 0) continue;
        const vorbei = d.zinsbindung_bis < t;
        const mehr = rest ? ` Restschuld dann ${euro(rest)}; 2 Prozentpunkte mehr Zins kosten rund ${euro(Math.round(rest * 0.02))} im Jahr.` : '';
        add({ schluessel: `zb:${d.id}:${d.zinsbindung_bis}`, stufe: vorbei || d.zinsbindung_bis <= plusMonate(t, 6) ? 'rot' : 'orange', kategorie: 'Finanzierung', objekt_id: o.id, objekt: o.bezeichnung, ziel: 'darlehen',
          text: vorbei ? `Zinsbindung Darlehen ${d.bank} ist am ${datumDe(d.zinsbindung_bis)} abgelaufen – neuen Zinssatz und neue Zinsbindung beim Darlehen eintragen.${mehr}`
            : `Zinsbindung Darlehen ${d.bank} endet am ${datumDe(d.zinsbindung_bis)} – Anschlussfinanzierung (z. B. Forward-Darlehen) prüfen.${mehr}` });
      }

      if (!o.iban) add({ schluessel: `stamm:iban:${o.id}`, stufe: 'gelb', kategorie: 'Stammdaten', ...ziel('objekte'), text: 'IBAN des Objektkontos fehlt (nötig für Briefe und SEPA).' });
      // Garages, parking spaces and cellars have no living area.
      const ohneFlaeche = get(`SELECT count(*) AS n FROM einheiten WHERE objekt_id = ? AND (wohnflaeche IS NULL OR wohnflaeche = 0)
        AND coalesce(art, 'Wohnung') NOT IN ('Garage', 'Stellplatz', 'Keller')`, o.id).n;
      if (ohneFlaeche) add({ schluessel: `stamm:flaeche:${o.id}`, stufe: 'gelb', kategorie: 'Stammdaten', ...ziel('einheiten'), text: `${ohneFlaeche} Einheit(en) ohne Wohnfläche – wichtig für die Kostenverteilung.` });

      for (const v of all(`SELECT * FROM versicherungen WHERE objekt_id = ? AND kuendbar_bis BETWEEN ? AND ?`, o.id, t, plusTage(t, 60))) {
        add({ schluessel: `vers:${v.id}:${v.kuendbar_bis}`, stufe: 'orange', kategorie: 'Verträge', ...ziel('versicherungen'),
          text: `${v.art} (${v.gesellschaft ?? ''}) bis ${datumDe(v.kuendbar_bis)} kündbar – Konditionen prüfen.` });
      }
    }

    // Consumption jumps against the year before: a leak, a faulty meter or a change of tenant?
    const zahl = (x) => x.toLocaleString('de-DE', { maximumFractionDigits: x < 100 ? 1 : 0 });
    for (const x of kz?.verbrauchSpruenge() ?? []) {
      add({ modus: x.objekt_art === 'weg' ? 'weg' : 'miete', schluessel: `verbrauch:${x.einheit_id}:${x.art}:${x.jahr}`, stufe: 'gelb', kategorie: 'Verbrauch',
        objekt_id: x.objekt_id, objekt: x.objekt, ziel: 'zaehler', links: [{ text: x.einheit_name, ziel: { einheit: x.einheit_id } }],
        text: `${x.label} ${x.einheit_name}: ${x.jahr} ${x.aenderung > 0 ? '+' : '−'}${Math.round(Math.abs(x.aenderung))} % gegenüber ${x.jahr - 1} (${zahl(x.vorjahr)} → ${zahl(x.wert)} ${x.einheit}) – Leck, defekter Zähler oder Mieterwechsel?` });
    }

    // Snoozed or done hints are hidden unless all are requested.
    const status = Object.fromEntries(all('SELECT * FROM hinweis_status').map((s) => [s.schluessel, s]));
    const ordnung = { rot: 0, orange: 1, gelb: 2 };
    return h.map((x) => ({ ...x, status: status[x.schluessel] }))
      .filter((x) => alle || x.dauerhaft || !x.status || (x.status.bis && x.status.bis < t))
      .sort((a, b) => ordnung[a.stufe] - ordnung[b.stufe]);
  }

  // Key figures for the overview.
  function kennzahlen(modus = 'miete') {
    const t = heute();
    const monat = t.slice(0, 7);
    const summe = (sql, ...p) => get(sql, ...p).s ?? 0;
    // Charges and receipts of this month, only for the contracts of the current mode.
    const soll = summe(`SELECT sum(b.betrag_ct) AS s FROM buchungen b JOIN konten k ON k.id = b.soll_id
      WHERE k.klasse = 'person' AND k.vertrag_typ = ? AND b.art = 'soll' AND b.monat = ?`, modus, monat);
    const ist = summe(`SELECT sum(b.betrag_ct) AS s FROM buchungen b JOIN konten k ON k.id = b.haben_id JOIN konten g ON g.id = b.soll_id
      WHERE k.klasse = 'person' AND k.vertrag_typ = ? AND g.klasse = 'geld' AND substr(b.datum, 1, 7) = ?`, modus, monat);
    const geld = summe(`SELECT sum(CASE WHEN k.id = b.soll_id THEN b.betrag_ct ELSE -b.betrag_ct END) AS s FROM buchungen b JOIN konten k ON k.id IN (b.soll_id, b.haben_id) WHERE k.klasse = 'geld'`);
    const einheiten = get('SELECT count(*) AS n FROM einheiten e JOIN objekte o ON o.id = e.objekt_id WHERE o.art <> \'weg\'').n;
    const vermietet = get(`SELECT count(DISTINCT m.einheit_id) AS n FROM mietverhaeltnisse m WHERE m.beginn <= ?1 AND (m.ende IS NULL OR m.ende = '' OR m.ende >= ?1)`, t).n;
    // Cash flow per month: bank inflows and outflows, transfers between own accounts left out.
    const verlauf = [];
    for (let i = 11; i >= 0; i--) {
      const m = plusMonate(`${monat}-01`, -i).slice(0, 7);
      verlauf.push({
        monat: m,
        ein_ct: summe(`SELECT sum(b.betrag_ct) AS s FROM buchungen b JOIN konten s ON s.id = b.soll_id JOIN konten h ON h.id = b.haben_id
          WHERE s.klasse = 'geld' AND h.klasse <> 'geld' AND substr(b.datum, 1, 7) = ?`, m),
        aus_ct: summe(`SELECT sum(b.betrag_ct) AS s FROM buchungen b JOIN konten s ON s.id = b.soll_id JOIN konten h ON h.id = b.haben_id
          WHERE h.klasse = 'geld' AND s.klasse <> 'geld' AND substr(b.datum, 1, 7) = ?`, m),
      });
    }
    return { monat, soll_ct: soll, ist_ct: ist, geld_ct: geld, einheiten, vermietet, verlauf };
  }

  // First steps after a fresh start: what is set up already and what is still missing.
  function ersteSchritte() {
    const e = einst();
    const n = (sql, ...p) => get(sql, ...p).n;
    const schritte = [
      { punkt: 'verwalter', text: 'Eigene Absenderdaten eintragen (stehen auf allen Briefen)', fertig: !!e.verwalter_name, ziel: { seite: 'einstellungen' } },
      { punkt: 'objekt', text: 'Erstes Haus anlegen', fertig: n('SELECT count(*) AS n FROM objekte') > 0, ziel: { seite: 'anlegen', aktion: 'anlegen' } },
      { punkt: 'einheiten', text: 'Einheiten mit Wohnfläche erfassen', fertig: n('SELECT count(*) AS n FROM einheiten') > 0 && !n(`SELECT count(*) AS n FROM einheiten WHERE (wohnflaeche IS NULL OR wohnflaeche = 0) AND coalesce(art, 'Wohnung') NOT IN ('Garage', 'Stellplatz', 'Keller')`), ziel: { seite: 'einheiten' } },
      { punkt: 'personen', text: 'Mieter und Eigentümer ins Adressbuch aufnehmen', fertig: n('SELECT count(*) AS n FROM personen') > 0, ziel: { seite: 'personen', aktion: 'neue-person' } },
      { punkt: 'vertraege', text: 'Mietverhältnisse bzw. Eigentum zuordnen', fertig: n('SELECT (SELECT count(*) FROM mietverhaeltnisse) + (SELECT count(*) FROM eigentum) AS n') > 0, ziel: { seite: 'vertraege' } },
      { punkt: 'iban', text: 'IBAN des Objektkontos hinterlegen', fertig: n('SELECT count(*) AS n FROM objekte') > 0 && !n(`SELECT count(*) AS n FROM objekte WHERE iban IS NULL OR iban = ''`), ziel: { seite: 'objekte' } },
      { punkt: 'soll', text: 'Monatliche Sollstellung prüfen (läuft automatisch)', fertig: n(`SELECT count(*) AS n FROM buchungen WHERE art = 'soll'`) > 0, ziel: { seite: 'soll' } },
      { punkt: 'bank', text: 'Ersten Kontoauszug importieren', fertig: n(`SELECT count(*) AS n FROM buchungen WHERE art = 'bank'`) > 0, ziel: { seite: 'bank' } },
      { punkt: 'sicherung', text: 'Eine Datensicherung anlegen', fertig: !!e.letzte_sicherung, ziel: { seite: 'einstellungen' } },
    ];
    const ausgeblendet = !!get(`SELECT 1 FROM checkliste WHERE liste = 'erste-schritte' AND punkt = 'ausgeblendet'`);
    return { schritte, fertig: schritte.every((x) => x.fertig), ausgeblendet };
  }

  // Year-end checklist for the year being closed. Points are ticked automatically when the data shows them done;
  // the others can be ticked by hand (table checkliste, list "jahreswechsel-<year>").
  // Read off, delivered, resolved or cancelled away from the program (E-31).
  const AUSSERHALB = ['zaehler', 'nk', 'wipl', 'versicherungen'];
  function jahreswechsel(jahr) {
    const e = einst();
    const n = (sql, ...p) => get(sql, ...p).n;
    const ende = `${jahr}-12-31`;
    const liste = `jahreswechsel-${jahr}`;
    const haken = new Set(all('SELECT punkt FROM checkliste WHERE liste = ?', liste).map((x) => x.punkt));
    const objekte = all('SELECT * FROM objekte WHERE archiviert IS NULL');
    const mietObjekte = objekte.filter((o) => o.art !== 'weg' && n(`SELECT count(*) AS n FROM mietverhaeltnisse m JOIN einheiten x ON x.id = m.einheit_id WHERE x.objekt_id = ? AND m.beginn <= ?`, o.id, ende));
    const wegObjekte = objekte.filter((o) => o.art !== 'miete' && n(`SELECT count(*) AS n FROM eigentum g JOIN einheiten x ON x.id = g.einheit_id WHERE x.objekt_id = ?`, o.id));
    const bankBis = objekte.every((o) => {
      const d = get(`SELECT max(b.datum) AS d FROM buchungen b JOIN konten k ON k.id IN (b.soll_id, b.haben_id) WHERE k.objekt_id = ? AND k.klasse = 'geld' AND b.art = 'bank'`, o.id).d;
      return !n(`SELECT count(*) AS n FROM konten WHERE objekt_id = ? AND klasse = 'person'`, o.id) || (d && d >= `${jahr}-12-20`);
    });
    const zaehlerOffen = n(`SELECT count(*) AS n FROM zaehler z WHERE (z.ausbau IS NULL OR z.ausbau = '' OR z.ausbau > ?1) AND (z.einbau IS NULL OR z.einbau = '' OR z.einbau <= ?1)
      AND NOT EXISTS (SELECT 1 FROM zaehlerstaende s WHERE s.zaehler_id = z.id AND abs(julianday(s.datum) - julianday(?1)) <= 14)`, ende);
    const punkte = [
      { punkt: 'kontoauszuege', text: `Alle Kontoauszüge bis 31.12.${jahr} importiert und gebucht`, auto: bankBis, ziel: { seite: 'bank' } },
      { punkt: 'postfach', text: 'Postfach abgearbeitet', auto: !n(`SELECT count(*) AS n FROM dokumente WHERE status = 'postfach'`), ziel: { seite: 'postfach' } },
      { punkt: 'rechnungen', text: `Alle Rechnungen aus ${jahr} gebucht`, auto: !n(`SELECT count(*) AS n FROM dokumente WHERE typ = 'Rechnung' AND buchung_id IS NULL AND status <> 'papierkorb' AND substr(coalesce(datum, erfasst), 1, 4) = ?`, String(jahr)), ziel: { seite: 'rechnungen' } },
      { punkt: 'zaehler', text: `Zählerstände zum 31.12.${jahr} abgelesen`, auto: zaehlerOffen === 0, hinweis: zaehlerOffen ? `${zaehlerOffen} Zähler ohne Stand` : null, ziel: { seite: 'zaehler' } },
      { punkt: 'rueckstaende', text: 'Offene Posten geprüft, Mahnungen verschickt', auto: false, ziel: { seite: 'op' } },
      ...(mietObjekte.length ? [{ punkt: 'nk', text: `Betriebskostenabrechnung ${jahr - 1} bis 31.12.${jahr} beim Mieter (Frist!)`,
        auto: mietObjekte.every((o) => get(`SELECT 1 FROM abrechnungen WHERE objekt_id = ? AND typ = 'nk' AND substr(von, 1, 4) = ?`, o.id, String(jahr - 1)) && !nkOhneZugang(all, o.id).some((a) => a.von.startsWith(String(jahr - 1)))), ziel: { seite: 'nk' } }] : []),
      ...(mietObjekte.length ? [{ punkt: 'anpassungen', text: `Mieterhöhungen und Indexanpassungen für ${jahr + 1} geprüft`, auto: false, ziel: { seite: 'anpassung' } }] : []),
      ...(wegObjekte.length ? [{ punkt: 'wipl', text: `Wirtschaftsplan ${jahr + 1} beschlossen`,
        auto: wegObjekte.every((o) => ['beschlossen', 'gebucht'].includes(wegStand(get, o.id, 'wipl', jahr + 1))), ziel: { seite: 'wipl', modus: 'weg' } }] : []),
      { punkt: 'versicherungen', text: 'Versicherungen und Verträge mit Kündigungsfrist zum Jahresende geprüft', auto: false, ziel: { seite: 'versicherungen' } },
      ...(n(`SELECT count(*) AS n FROM kautionen WHERE art = 'konto'`) ? [{ punkt: 'kautionszinsen', text: `Zinsen der Kautionskonten für ${jahr} gutgeschrieben`, auto: false, ziel: { seite: 'kaution' } }] : []),
      { punkt: 'steuer', text: `Steuerunterlagen ${jahr} für den Steuerberater erstellt`, auto: false, ziel: { seite: 'auswertung' } },
      { punkt: 'festschreibung', text: `Jahr ${jahr} festgeschrieben (nach allen Abrechnungen)`, auto: (e.festgeschrieben_bis ?? '') >= ende, ziel: { seite: 'einstellungen' } },
      { punkt: 'sicherung', text: 'Datensicherung angelegt', auto: (e.letzte_sicherung ?? '') >= `${jahr}-12-01`, ziel: { seite: 'einstellungen' } },
    ].map((x) => ({ ...x, wer: AUSSERHALB.includes(x.punkt) ? 'draussen' : 'du', erledigt: x.auto || haken.has(x.punkt), manuell: !x.auto && haken.has(x.punkt) }));
    return { jahr, punkte, fertig: punkte.filter((x) => x.erledigt).length, gesamt: punkte.length };
  }

  return {
    jahreswechsel,
    jahreswechselHaken: (jahr, punkt, an) => (an
      ? db.prepare('INSERT OR IGNORE INTO checkliste (liste, punkt) VALUES (?, ?)').run(`jahreswechsel-${jahr}`, punkt)
      : db.prepare('DELETE FROM checkliste WHERE liste = ? AND punkt = ?').run(`jahreswechsel-${jahr}`, punkt)),
    ersteSchritte,
    ersteSchritteAusblenden: () => db.prepare(`INSERT OR IGNORE INTO checkliste (liste, punkt) VALUES ('erste-schritte', 'ausgeblendet')`).run(),
    automatikLauf: lauf,
    protokollAnonymisieren,
    hinweise,
    kennzahlen,
    hinweisSetzen: (schluessel, status, tage) => db.prepare(`INSERT INTO hinweis_status (schluessel, status, bis) VALUES (?, ?, ?)
      ON CONFLICT (schluessel) DO UPDATE SET status = excluded.status, bis = excluded.bis`).run(schluessel, status, tage ? plusTage(heute(), tage) : null),
    hinweisZuruecksetzen: (schluessel) => db.prepare('DELETE FROM hinweis_status WHERE schluessel = ?').run(schluessel),
  };
};
