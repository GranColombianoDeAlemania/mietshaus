// Hand-over protocols and the tenant change assistant.
const STANDARDRAEUME = ['Flur / Diele', 'Wohnzimmer', 'Schlafzimmer', 'Kinderzimmer', 'Küche', 'Bad', 'Gäste-WC', 'Balkon / Terrasse', 'Keller', 'Fenster & Türen'];

const kalender = require('./kalender.cjs');
const ortszeit = require('./zeit.cjs');
const { datumDe } = require('./zeit.cjs');
const { UEBERWEISUNG_AM } = require('./zahlweg.cjs');
const minusTage = (iso, n) => new Date(Date.parse(iso) - n * 864e5).toISOString().slice(0, 10);

// Statutory notice for a tenant (§ 573c BGB): notice received by the 3rd working day of a month ends the
// tenancy at the end of the month after next (Saturdays count unless the 3rd working day is a Saturday, BGH).
function mieterKuendigungsende(eingang, land = null) {
  return kalender.ordentlicheKuendigung({ zugang: eingang, durch: 'mieter', land }).zum;
}

const plusTage = (iso, n) => minusTage(iso, -n);

// The one list of a tenant change (E-27). What the app can see for itself ticks itself; the rest is ticked by hand.
const TITEL = {
  kuendigung: 'Kündigung erfassen und bestätigen', termin: 'Übergabetermin vereinbaren', vorabnahme: 'Vorabbesichtigung (Schönheitsreparaturen, Mängel)',
  uebergabe: 'Auszugsübergabe mit Protokoll und Zählerständen', kaution: 'Kaution abrechnen', nachmieter: 'Nachmieter finden, Mietvertrag',
  einzug: 'Einzugsübergabe Nachmieter', meldung: 'Wohnungsgeberbestätigung für den Nachmieter',
};
const SCHRITTE = Object.keys(TITEL);

module.exports = function mieterwechsel({ db, all, get, tx, wl, bh, PERSON_NAME }) {
  // The finished move-in protocol of the same tenancy.
  const einzugVon = (vertragId) => (vertragId ? parse(get(`SELECT * FROM uebergaben WHERE vertrag_id = ? AND art = 'einzug' AND abgeschlossen = 1 ORDER BY id DESC LIMIT 1`, vertragId)) : null);
  const parse = (u) => (u ? { ...u, raeume: JSON.parse(u.raeume), zaehler: JSON.parse(u.zaehler), schluessel: JSON.parse(u.schluessel) } : null);

  // ---------- the steps of a change ----------
  const nachfolger = (v) => get(`SELECT m.id, m.person_id, ${PERSON_NAME} AS name, m.beginn FROM mietverhaeltnisse m JOIN personen p ON p.id = m.person_id
    WHERE m.einheit_id = ? AND m.beginn > ? ORDER BY m.beginn LIMIT 1`, v.einheit_id, v.beginn) ?? null;
  const letzteKautionsabrechnung = (v) => get(`SELECT a.datum, a.auszahlung_ct, a.ausgezahlt_am, ${UEBERWEISUNG_AM('a.id', 'kaution')} AS ueberweisung_am FROM kautionsabrechnungen a JOIN kautionen k ON k.id = a.kaution_id
    WHERE k.vertrag_id = ? ORDER BY a.id DESC LIMIT 1`, v.id);
  // Settled: a released settlement whose payout is through, a deposit gone by single movements, or none agreed.
  function kautionFertig(v) {
    const k = get('SELECT id FROM kautionen WHERE vertrag_id = ?', v.id);
    const letzte = letzteKautionsabrechnung(v);
    if (letzte) return !letzte.auszahlung_ct || !!letzte.ausgezahlt_am;
    const b = k ? get(`SELECT count(*) AS n, coalesce(sum(CASE WHEN art IN ('einzahlung', 'zinsen') THEN betrag_ct ELSE -betrag_ct END), 0) AS s FROM kautionsbewegungen WHERE kaution_id = ?`, k.id) : { n: 0, s: 0 };
    return b.n ? b.s <= 0 : !v.kaution_ct;
  }
  function schritteVon(v, w) {
    const nach = nachfolger(v);
    const hand = JSON.parse(w?.schritte ?? '{}');
    const fertigesProtokoll = (vertragId, art) => get('SELECT * FROM uebergaben WHERE vertrag_id = ? AND art = ? AND abgeschlossen = 1 ORDER BY id DESC LIMIT 1', vertragId, art);
    const auszug = fertigesProtokoll(v.id, 'auszug'), einzug = nach && fertigesProtokoll(nach.id, 'einzug');
    const wohnung = (get('SELECT art FROM einheiten WHERE id = ?', v.einheit_id)?.art ?? 'Wohnung') === 'Wohnung';
    // Nobody moves in (own use, sale): „Nachmieter“ ticked by hand without a new contract.
    const niemand = !nach && !!hand.nachmieter;
    const termin = get(`SELECT datum FROM termine WHERE person_id = ? AND titel LIKE 'Wohnungsübergabe%' AND datum >= ? ORDER BY datum DESC LIMIT 1`, v.person_id, w?.kuendigung_eingang ?? v.beginn);
    const automatisch = {
      kuendigung: !!w?.kuendigung_zum,
      termin: !!auszug || !!termin,
      vorabnahme: !!auszug, uebergabe: !!auszug, kaution: kautionFertig(v), nachmieter: !!nach,
      einzug: !!einzug || niemand, meldung: !!einzug?.bestaetigung_dokument_id || niemand || !wohnung,
    };
    // Never due before the notice arrived (an agreed end within the month).
    const vor = (n) => (v.ende ? [minusTage(v.ende, n), w?.kuendigung_eingang ?? ''].sort().at(-1) : null);
    const faellig = { kuendigung: w?.kuendigung_eingang ?? null, termin: vor(30), vorabnahme: vor(30), uebergabe: v.ende || null, kaution: v.ende ? plusTage(v.ende, 30) : null,
      // § 19 Abs. 1 with § 17 Abs. 1 BMG: within two weeks after moving in.
      nachmieter: v.ende || null, einzug: nach?.beginn ?? null, meldung: nach ? plusTage(nach.beginn, 14) : null };
    // Who acts, what a tick rests on, and what Mietshaus does afterwards (E-31).
    const abrechnung = letzteKautionsabrechnung(v);
    const auszahlungOffen = !!abrechnung?.auszahlung_ct && !abrechnung.ausgezahlt_am;
    const auszugsprotokoll = auszug && `Auszugsprotokoll vom ${datumDe(auszug.datum)} abgeschlossen`;
    const keiner = 'Kein Nachmieter';
    const erkannt = {
      kuendigung: w?.kuendigung_zum && `Kündigung zum ${datumDe(w.kuendigung_zum)} erfasst`,
      termin: termin ? `Termin am ${datumDe(termin.datum)} im Kalender` : auszugsprotokoll,
      vorabnahme: auszugsprotokoll, uebergabe: auszugsprotokoll,
      kaution: abrechnung ? (abrechnung.ausgezahlt_am ? `Überwiesen am ${datumDe(abrechnung.ausgezahlt_am)}` : `Abgerechnet am ${datumDe(abrechnung.datum)}, nichts auszuzahlen`)
        : v.kaution_ct ? 'Die Kaution ist vollständig ausgezahlt oder verrechnet' : 'Keine Kaution vereinbart',
      nachmieter: nach && `Vertrag mit ${nach.name} ab ${datumDe(nach.beginn)}`,
      einzug: einzug ? `Einzugsprotokoll vom ${datumDe(einzug.datum)} abgeschlossen` : keiner,
      meldung: einzug?.bestaetigung_dokument_id ? 'Bestätigung liegt im Archiv' : niemand ? keiner : 'Keine Wohnung, also keine Bestätigung nötig',
    };
    const wer = { kuendigung: 'du', termin: 'draussen', vorabnahme: 'draussen', uebergabe: 'du', kaution: auszahlungOffen && abrechnung.ueberweisung_am ? 'wartet' : 'du', nachmieter: 'du', einzug: 'du',
      // Written with the finished move-in protocol; without one (ticked by hand) or if it is missing then, the user writes it.
      meldung: (einzug || hand.einzug) && !automatisch.meldung ? 'du' : 'mietshaus' };
    const danach = {
      uebergabe: 'Mietshaus übernimmt Zählerstände und Schlüssel und legt das Protokoll ab.',
      kaution: auszahlungOffen ? (abrechnung.ueberweisung_am ? 'Ist das Geld abgegangen, trage den Tag bei der Kaution ein.' : 'Mietshaus erstellt die Überweisungsdatei. Freigeben musst du sie bei der Bank.') : 'Mietshaus bucht die Verrechnung und legt die Abrechnung ab. Überweisen musst du selbst.',
      nachmieter: 'Mit der Zusage legt Mietshaus den Mietvertrag an.',
      einzug: 'Mietshaus übernimmt Zählerstände und Schlüssel, legt das Protokoll ab und schreibt die Wohnungsgeberbestätigung.',
      meldung: wer.meldung === 'mietshaus' ? 'Schreibt Mietshaus nach dem Einzugsprotokoll. Übergeben musst du sie selbst.' : null,
    };
    const vonHand = (k) => `abgehakt${/^\d{4}-\d{2}-\d{2}$/.test(hand[k]) ? ` am ${datumDe(hand[k])}` : ''}${hand[`${k}_von`] ? ` von ${hand[`${k}_von`]}` : ''}`;
    return SCHRITTE.map((k) => {
      const fertig = automatisch[k] || !!hand[k];
      return { schluessel: k, titel: TITEL[k], faellig: faellig[k], fertig, automatisch: automatisch[k], hand: hand[k] ?? null, wer: wer[k], ...(wer[k] === 'wartet' ? { auf: 'Bank', seit: abrechnung.ueberweisung_am } : {}),
        grund: automatisch[k] ? erkannt[k] : fertig ? vonHand(k) : null, danach: danach[k] ?? null };
    });
  }
  // The open step due first; one without a day comes last.
  const dran = (schritte) => schritte.filter((x) => !x.fertig).sort((a, b) => (a.faellig ?? '9999').localeCompare(b.faellig ?? '9999'))[0] ?? null;
  const naechste = (schritte) => schritte.filter((x) => !x.fertig && x.faellig).map((x) => x.faellig).sort()[0] ?? null;

  // The linked task follows the list: due with the next open step, done with the last one. Only a changed next date is
  // written, so a task somebody moved on the board stays where they put it.
  const WECHSEL_FERTIG = 'Alle Schritte des Mieterwechsels sind erledigt.';
  function wechselAbgleich(einheitId) {
    for (const w of all(`SELECT w.*, g.status FROM mieterwechsel w JOIN mietverhaeltnisse m ON m.id = w.vertrag_id JOIN vorgaenge g ON g.id = w.vorgang_id
        WHERE m.einheit_id = ? AND g.status <> 'erledigt'`, einheitId)) {
      const schritte = schritteVon(get('SELECT * FROM mietverhaeltnisse WHERE id = ?', w.vertrag_id), w);
      const am = naechste(schritte);
      if (schritte.every((x) => x.fertig)) {
        db.prepare(`UPDATE vorgaenge SET status = 'erledigt' WHERE id = ?`).run(w.vorgang_id);
        db.prepare(`INSERT INTO vorgangseintraege (vorgang_id, datum, art, text) VALUES (?, ?, 'status', ?)`).run(w.vorgang_id, ortszeit.heute(), WECHSEL_FERTIG);
      } else if (w.schritt_faellig && am && am !== w.schritt_faellig) db.prepare('UPDATE vorgaenge SET faellig = ? WHERE id = ?').run(am, w.vorgang_id);
      if (am !== w.schritt_faellig) db.prepare('UPDATE mieterwechsel SET schritt_faellig = ? WHERE vertrag_id = ?').run(am, w.vertrag_id);
    }
  }
  // What the last tenant paid at the end: the proposal for the next offer.
  function vormieter(einheitId) {
    const v = get(`SELECT m.id, m.ende, m.kaution_ct, ${PERSON_NAME} AS name FROM mietverhaeltnisse m JOIN personen p ON p.id = m.person_id
      WHERE m.einheit_id = ? ORDER BY m.beginn DESC LIMIT 1`, einheitId);
    if (!v) return null;
    const b = bh.betraege('miete', v.id, v.ende || ortszeit.heute());
    return { vertrag_id: v.id, name: v.name, ende: v.ende, kaltmiete_ct: b.kaltmiete_ct ?? 0, bk_vz_ct: b.bk_vz_ct ?? 0, hk_vz_ct: b.hk_vz_ct ?? 0, kaution_ct: v.kaution_ct ?? 0 };
  }
  const einheitVon = (vertragId) => get('SELECT einheit_id FROM mietverhaeltnisse WHERE id = ?', vertragId)?.einheit_id;

  // ---------- keys and meters of a protocol ----------
  // Keys of a house carry no flat. One that went only to people of one single other flat is that flat's own; the front
  // door key went to several, a new key to nobody – both stay on the list.
  function fremderSchluessel(schluesselId, einheitId) {
    const e = all(`SELECT DISTINCT m.einheit_id AS id FROM schluesselausgaben a JOIN mietverhaeltnisse m ON a.person_id IN (m.person_id, m.person2_id) WHERE a.schluessel_id = ?`, schluesselId).map((x) => x.id);
    return e.length === 1 && e[0] !== einheitId;
  }
  const schluesselDesHauses = (einheitId, personId) => all(`SELECT s.id AS schluessel_id, s.bezeichnung, s.nummer,
      coalesce((SELECT sum(a.anzahl) FROM schluesselausgaben a WHERE a.schluessel_id = s.id AND a.person_id = ? AND (a.rueckgabe IS NULL OR a.rueckgabe = '')), 0) AS bei_mieter
    FROM schluessel s JOIN einheiten e ON e.objekt_id = s.objekt_id WHERE e.id = ? ORDER BY s.bezeichnung`, personId ?? -1, einheitId);
  function protokollPruefen(u) {
    if (!u) throw new Error('Diese Übergabe gibt es nicht mehr.');
    if (u.abgeschlossen) throw new Error('Diese Übergabe ist schon abgeschlossen.');
    for (const z of u.zaehler) if (z.stand != null && z.stand !== '' && !(Number.isFinite(Number(z.stand)) && Number(z.stand) >= 0))
      throw new Error(`Der Zählerstand „${z.stand}“ für Zähler ${z.nummer || z.art} ist keine Zahl.`);
    for (const s of u.schluessel) if (!(Number.isInteger(Number(s.anzahl ?? 0)) && Number(s.anzahl ?? 0) >= 0)) throw new Error(`„${s.bezeichnung}“: Bitte eine ganze Anzahl Schlüssel angeben.`);
  }
  // Part of the keys back: the issue is split – the returned part gets the date, the rest stays issued.
  function schluesselZurueck(schluesselId, personId, anzahl, datum) {
    let n = anzahl;
    for (const a of all(`SELECT * FROM schluesselausgaben WHERE schluessel_id = ? AND person_id = ? AND (rueckgabe IS NULL OR rueckgabe = '') ORDER BY ausgabe, id`, schluesselId, personId)) {
      if (n <= 0) return;
      if (n >= a.anzahl) db.prepare('UPDATE schluesselausgaben SET rueckgabe = ? WHERE id = ?').run(datum, a.id);
      else {
        db.prepare('UPDATE schluesselausgaben SET anzahl = ? WHERE id = ?').run(a.anzahl - n, a.id);
        db.prepare('INSERT INTO schluesselausgaben (schluessel_id, person_id, anzahl, ausgabe, rueckgabe, notiz) VALUES (?, ?, ?, ?, ?, ?)').run(schluesselId, personId, n, a.ausgabe, datum, a.notiz);
      }
      n -= a.anzahl;
    }
  }

  // ---------- taking a completed protocol back (E-34) ----------
  const FOLGEN = { zaehlerstaende: ['stand', 'notiz', 'dokument_id'], schluesselausgaben: ['anzahl', 'ausgabe', 'rueckgabe', 'notiz'] };
  const nurFolgen = (tabelle, zeile) => zeile && Object.fromEntries(FOLGEN[tabelle].map((k) => [k, zeile[k] ?? null]));
  const gleicheZeile = (tabelle, a, b) => JSON.stringify(nurFolgen(tabelle, a)) === JSON.stringify(nurFolgen(tabelle, b));
  const personVon = (u) => (u.vertrag_id ? get('SELECT person_id FROM mietverhaeltnisse WHERE id = ?', u.vertrag_id)?.person_id : null) ?? null;

  // The rows completing may write: readings of that day and the tenant's keys.
  function beruehrt(u) {
    const zeilen = new Map();
    for (const z of u.zaehler) for (const x of all('SELECT * FROM zaehlerstaende WHERE zaehler_id = ? AND datum = ?', z.zaehler_id, u.datum)) zeilen.set(`zaehlerstaende:${x.id}`, x);
    for (const s of u.schluessel) for (const x of all('SELECT * FROM schluesselausgaben WHERE schluessel_id = ? AND person_id = ?', s.schluessel_id, personVon(u))) zeilen.set(`schluesselausgaben:${x.id}`, x);
    return zeilen;
  }
  function folgenAus(vorher, nachher) {
    return [...nachher].map(([k, neu]) => { const [tabelle, id] = k.split(':'), alt = vorher.get(k); return { tabelle, id: Number(id), alt: nurFolgen(tabelle, alt) ?? null, neu: nurFolgen(tabelle, neu) }; })
      .filter((f) => !f.alt || !gleicheZeile(f.tabelle, f.alt, f.neu));
  }
  // A protocol completed before that was noted down: its rows carry its day and its note.
  function folgenGesucht(u) {
    const notiz = `${u.art === 'einzug' ? 'Einzug' : 'Auszug'}sübergabe`, person = personVon(u), folgen = [];
    for (const z of u.zaehler) if (z.stand != null && z.stand !== '') {
      const x = get('SELECT * FROM zaehlerstaende WHERE zaehler_id = ? AND datum = ? AND notiz = ? AND stand = ?', z.zaehler_id, u.datum, notiz, Number(z.stand));
      // A reading of that day replaced then is in the change log.
      const alt = x && get(`SELECT alt FROM protokoll WHERE tabelle = 'zaehlerstaende' AND datensatz = ? AND aktion = 'geändert' AND json_extract(neu, '$.notiz') = ? AND json_extract(alt, '$.notiz') IS NOT ? ORDER BY id DESC LIMIT 1`, x.id, notiz, notiz)?.alt;
      if (x) folgen.push({ tabelle: 'zaehlerstaende', id: x.id, alt: alt ? nurFolgen('zaehlerstaende', JSON.parse(alt)) : null, neu: nurFolgen('zaehlerstaende', x) });
    }
    for (const s of u.schluessel) {
      let n = Number(s.anzahl ?? 0);
      const zeilen = u.art === 'einzug' ? all(`SELECT * FROM schluesselausgaben WHERE schluessel_id = ? AND person_id = ? AND ausgabe = ? AND notiz = ? AND anzahl = ? AND rueckgabe IS NULL LIMIT 1`, s.schluessel_id, person, u.datum, notiz, n)
        : all('SELECT * FROM schluesselausgaben WHERE schluessel_id = ? AND person_id = ? AND rueckgabe = ? ORDER BY id DESC', s.schluessel_id, person, u.datum);
      for (const x of zeilen) {
        if (n <= 0 || x.anzahl > n) continue;
        n -= x.anzahl;
        const neu = nurFolgen('schluesselausgaben', x);
        folgen.push({ tabelle: 'schluesselausgaben', id: x.id, alt: u.art === 'einzug' ? null : { ...neu, rueckgabe: null }, neu });
      }
    }
    return folgen;
  }
  // Puts every row back as it was. One changed since then stays; the answer says how many.
  function zuruecknehmen(u) {
    let geblieben = 0;
    for (const f of u.folgen ? JSON.parse(u.folgen) : folgenGesucht(u)) {
      const jetzt = get(`SELECT * FROM ${f.tabelle} WHERE id = ?`, f.id);
      if (!jetzt || !gleicheZeile(f.tabelle, jetzt, f.neu)) { geblieben += 1; continue; }
      if (!f.alt) db.prepare(`DELETE FROM ${f.tabelle} WHERE id = ?`).run(f.id);
      else db.prepare(`UPDATE ${f.tabelle} SET ${FOLGEN[f.tabelle].map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...FOLGEN[f.tabelle].map((k) => f.alt[k]), f.id);
    }
    return geblieben;
  }
  // A tenant change that had closed itself with this protocol is running again.
  function wechselWiederAuf(einheitId) {
    for (const w of all(`SELECT w.* FROM mieterwechsel w JOIN mietverhaeltnisse m ON m.id = w.vertrag_id JOIN vorgaenge g ON g.id = w.vorgang_id
        WHERE m.einheit_id = ? AND g.status = 'erledigt' AND EXISTS (SELECT 1 FROM vorgangseintraege x WHERE x.vorgang_id = g.id AND x.text = ?)`, einheitId, WECHSEL_FERTIG))
      if (!schritteVon(get('SELECT * FROM mietverhaeltnisse WHERE id = ?', w.vertrag_id), w).every((x) => x.fertig)) db.prepare(`UPDATE vorgaenge SET status = 'offen' WHERE id = ?`).run(w.vorgang_id);
    wechselAbgleich(einheitId);
  }
  function uebergabeZeile(id) {
    const u = parse(get('SELECT * FROM uebergaben WHERE id = ?', id));
    if (!u) throw new Error('Diese Übergabe gibt es nicht mehr.');
    wl.zugriff('einheit', u.einheit_id);
    return u;
  }

  const land = () => get(`SELECT wert FROM einstellungen WHERE schluessel = 'bundesland'`)?.wert || null;

  return {
    mieterKuendigungsende: (eingang) => mieterKuendigungsende(eingang, land()),

    // Notice assistant: when does the tenancy end, and what should the letter mention.
    kuendigungBerechnen: ({ vertrag_id, durch = 'mieter', art = 'ordentlich', zugang }) => {
      const v = get('SELECT * FROM mietverhaeltnisse WHERE id = ?', vertrag_id);
      if (!v) throw new Error('Vertrag nicht gefunden.');
      if (!zugang) throw new Error('Bitte das Datum angeben, an dem die Kündigung zugegangen ist.');
      const hinweise = [];
      if (art === 'fristlos') {
        hinweise.push('Eine fristlose Kündigung beendet das Mietverhältnis mit Zugang beim Mieter (§ 543 BGB); der Grund muss im Schreiben stehen (§ 569 Abs. 4 BGB).');
        if (durch === 'vermieter') hinweise.push('Bei Zahlungsverzug wird sie unwirksam, wenn der Mieter spätestens zwei Monate nach Zustellung der Räumungsklage alle Rückstände zahlt (Schonfrist, § 569 Abs. 3 Nr. 2 BGB). Lass eine fristlose Kündigung vorher rechtlich prüfen.');
        return { zum: zugang, art, durch, rechtzeitig: true, hinweise };
      }
      if (art === 'aufhebung') {
        hinweise.push('Beim Aufhebungsvertrag legt ihr das Ende gemeinsam fest; es gelten keine Kündigungsfristen. Beide unterschreiben.');
        return { zum: null, art, durch, rechtzeitig: true, hinweise };
      }
      // Business premises, garages and parking spaces: § 580a BGB instead of the rules for dwellings.
      const einheitArt = get('SELECT art FROM einheiten WHERE id = ?', v.einheit_id)?.art ?? 'Wohnung';
      if (einheitArt !== 'Wohnung' && einheitArt !== 'Sonstiges') {
        const gewerbe = einheitArt === 'Gewerbe';
        const r = kalender.kuendigung580a({ zugang, gewerbe, land: land() });
        hinweise.push(gewerbe
          ? `Gewerberaum: Kündigung bis zum 3. Werktag eines Quartals (${datumDe(r.karenz_bis)}) zum Ende des nächsten Quartals (§ 580a Abs. 2 BGB) – für beide Seiten gleich, ohne Begründung, ohne Widerspruchsrecht. Ein befristeter Vertrag oder eine andere Frist im Vertrag geht vor.`
          : `${einheitArt}: Kündigung bis zum 3. Werktag eines Monats (${datumDe(r.karenz_bis)}) zum Ende des übernächsten Monats (§ 580a Abs. 1 Nr. 3 BGB) – für beide Seiten gleich, ohne Begründung. Gehört der Platz zur Wohnung (ein Vertrag), gelten die Fristen der Wohnung.`);
        if (!r.rechtzeitig) hinweise.push(`Zugegangen nach dem ${datumDe(r.karenz_bis)}: Die Kündigung wirkt erst zum ${datumDe(r.zum)}.`);
        if (v.ende && v.ende < r.zum) hinweise.push(`Der Vertrag endet bereits am ${datumDe(v.ende)}.`);
        return { ...r, art, durch, hinweise, wohnraum: false };
      }
      // An end entered when the contract was made (no notice recorded yet) means a fixed term (§ 575 BGB).
      if (v.ende && v.ende > zugang && !get('SELECT 1 FROM mieterwechsel WHERE vertrag_id = ?', vertrag_id))
        hinweise.push(`Der Vertrag ist bis ${datumDe(v.ende)} befristet. Ordentlich kündbar ist er nur, wenn der Vertrag das vorsieht; sonst endet er zum vereinbarten Datum (oder durch außerordentliche Kündigung).`);
      const r = kalender.ordentlicheKuendigung({ zugang, durch, ueberlassung: v.beginn, land: land() });
      if (!r.rechtzeitig) hinweise.push(`Die Kündigung ist nach dem 3. Werktag (${datumDe(r.karenz_bis)}) zugegangen und wirkt deshalb erst zum ${datumDe(r.zum)}.`);
      else hinweise.push(`Zugegangen bis zum 3. Werktag (${datumDe(r.karenz_bis)}): Der laufende Monat zählt mit.`);
      if (durch === 'vermieter') {
        hinweise.push(`Kündigungsfrist für den Vermieter: ${r.frist_monate} Monate (${r.jahre} Jahre seit Überlassung, § 573c Abs. 1 BGB).`);
        hinweise.push('Der Vermieter braucht ein berechtigtes Interesse (§ 573 BGB), z. B. Eigenbedarf oder eine erhebliche Pflichtverletzung; die Gründe müssen im Schreiben stehen. Auf das Widerspruchsrecht des Mieters (§§ 574–574b BGB) soll hingewiesen werden.');
      } else hinweise.push('Für Mieter gilt immer eine Frist von drei Monaten, egal wie lange das Mietverhältnis besteht.');
      if (v.ende && v.ende < r.zum) hinweise.push(`Der Vertrag endet bereits am ${datumDe(v.ende)}.`);
      return { ...r, art, durch, hinweise, wohnraum: true };
    },

    // Records the notice: end of the tenancy, the tenant change entry and a case with the next steps.
    kuendigungErfassen: ({ vertrag_id, durch, art, zugang, zum, notiz = null, dokument_id = null }) => tx(() => {
      if (!zum) throw new Error('Bitte das Vertragsende angeben.');
      const v = get(`SELECT m.*, e.bezeichnung AS einheit, e.objekt_id, ${PERSON_NAME} AS name FROM mietverhaeltnisse m JOIN einheiten e ON e.id = m.einheit_id
        JOIN personen p ON p.id = m.person_id WHERE m.id = ?`, vertrag_id);
      if (!v) throw new Error('Vertrag nicht gefunden.');
      if (zum < v.beginn) throw new Error('Das Vertragsende liegt vor dem Beginn.');
      db.prepare(`INSERT INTO mieterwechsel (vertrag_id, kuendigung_eingang, kuendigung_durch, kuendigung_art, kuendigung_zum, notiz) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (vertrag_id) DO UPDATE SET kuendigung_eingang = excluded.kuendigung_eingang, kuendigung_durch = excluded.kuendigung_durch,
          kuendigung_art = excluded.kuendigung_art, kuendigung_zum = excluded.kuendigung_zum, notiz = coalesce(excluded.notiz, mieterwechsel.notiz)`)
        .run(vertrag_id, zugang ?? null, durch, art, zum, notiz);
      db.prepare('UPDATE mietverhaeltnisse SET ende = ? WHERE id = ?').run(zum, vertrag_id);
      // One task per change: recorded again (a corrected date), the same one is brought up to date.
      const w = get('SELECT w.*, (SELECT g.id FROM vorgaenge g WHERE g.id = w.vorgang_id) AS vorgang FROM mieterwechsel w WHERE w.vertrag_id = ?', vertrag_id);
      const am = naechste(schritteVon({ ...v, ende: zum }, w)) ?? zum;
      const titel = `Mieterwechsel ${v.einheit}: Auszug ${v.name} zum ${datumDe(zum)}`;
      let vorgang = w.vorgang;
      if (vorgang) db.prepare(`UPDATE vorgaenge SET titel = ?, faellig = ?, status = CASE WHEN status = 'erledigt' THEN 'offen' ELSE status END WHERE id = ?`).run(titel, am, vorgang);
      else vorgang = Number(db.prepare(`INSERT INTO vorgaenge (objekt_id, person_id, einheit_id, titel, kategorie, status, prioritaet, faellig, beschreibung)
        VALUES (?, ?, ?, ?, 'Mieterwechsel', 'offen', 1, ?, ?)`).run(v.objekt_id, v.person_id, v.einheit_id, titel, am,
        'Alle Schritte stehen unter „Übergaben“ im Mieterwechsel: Termin, Vorabbesichtigung, Übergabe, Kaution, Nachmieter, Einzug und Wohnungsgeberbestätigung. Was die Software selbst erkennt, hakt sie ab; ist alles erledigt, schließt sich diese Aufgabe.').lastInsertRowid);
      db.prepare('UPDATE mieterwechsel SET vorgang_id = ?, schritt_faellig = ? WHERE vertrag_id = ?').run(vorgang, am, vertrag_id);
      if (dokument_id) db.prepare('UPDATE dokumente SET vorgang_id = ? WHERE id = ? AND vorgang_id IS NULL').run(vorgang, dokument_id);
      return { vorgang_id: vorgang };
    }),
    kuendigungDokument: (vertragId, dokumentId) => db.prepare('UPDATE mieterwechsel SET dokument_id = ? WHERE vertrag_id = ?').run(dokumentId, vertragId),

    uebergabenListe: (objektId) => all(`SELECT u.id, u.art, u.datum, u.abgeschlossen, u.dokument_id, u.vertrag_id, m.person_id, e.bezeichnung AS einheit, e.id AS einheit_id,
        ${PERSON_NAME} AS name FROM uebergaben u JOIN einheiten e ON e.id = u.einheit_id
        LEFT JOIN mietverhaeltnisse m ON m.id = u.vertrag_id LEFT JOIN personen p ON p.id = m.person_id
      WHERE e.objekt_id = ? ORDER BY u.datum DESC`, objektId),

    // A new protocol is pre-filled: standard rooms, the unit's meters (with last reading) and keys issued to the tenant.
    uebergabeNeu: ({ einheit_id, vertrag_id, art, datum }) => {
      const zaehler = all(`SELECT z.id AS zaehler_id, z.art, z.nummer, z.einheit AS masseinheit,
          (SELECT stand FROM zaehlerstaende s WHERE s.zaehler_id = z.id ORDER BY datum DESC LIMIT 1) AS letzter
        FROM zaehler z WHERE z.einheit_id = ? AND (z.ausbau IS NULL OR z.ausbau = '')`, einheit_id).map((z) => ({ ...z, stand: null }));
      const v = vertrag_id ? get('SELECT * FROM mietverhaeltnisse WHERE id = ?', vertrag_id) : null;
      const schluessel = schluesselDesHauses(einheit_id, v?.person_id).filter((s) => (art === 'auszug' ? s.bei_mieter > 0 : !fremderSchluessel(s.schluessel_id, einheit_id)))
        .map((s) => ({ ...s, anzahl: art === 'auszug' ? s.bei_mieter : 0 }));
      // Moving out: the rooms of the move-in protocol, so both can be compared room by room.
      const namen = art === 'auszug' ? einzugVon(vertrag_id)?.raeume.map((x) => x.name) : null;
      const raeume = (namen?.length ? namen : STANDARDRAEUME).map((name) => ({ name, zustand: '', bemerkung: '', fotos: [] }));
      return Number(db.prepare(`INSERT INTO uebergaben (einheit_id, vertrag_id, art, datum, raeume, zaehler, schluessel) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(einheit_id, vertrag_id ?? null, art, datum, JSON.stringify(raeume), JSON.stringify(zaehler), JSON.stringify(schluessel)).lastInsertRowid);
    },

    uebergabe: (id) => {
      const u = parse(get('SELECT * FROM uebergaben WHERE id = ?', id));
      if (!u) return null;
      const e = get('SELECT e.*, o.bezeichnung AS objekt, o.strasse, o.plz, o.ort FROM einheiten e JOIN objekte o ON o.id = e.objekt_id WHERE e.id = ?', u.einheit_id);
      const v = u.vertrag_id ? get(`SELECT m.*, ${PERSON_NAME} AS name FROM mietverhaeltnisse m JOIN personen p ON p.id = m.person_id WHERE m.id = ?`, u.vertrag_id) : null;
      const da = new Set(u.schluessel.map((x) => x.schluessel_id));
      const einzug = u.art === 'auszug' ? einzugVon(u.vertrag_id) : null;
      return { ...u, einheit: e, vertrag: v, einzug: einzug && { datum: einzug.datum, dokument_id: einzug.dokument_id, raeume: einzug.raeume },
        // Keys of the house not on the list (another flat's own, or none recorded as issued): can be added.
        schluessel_weitere: u.abgeschlossen ? [] : schluesselDesHauses(u.einheit_id, v?.person_id).filter((x) => !da.has(x.schluessel_id)) };
    },

    uebergabeSpeichern: (u) => {
      db.prepare(`UPDATE uebergaben SET datum = ?, teilnehmer = ?, raeume = ?, zaehler = ?, schluessel = ?, notiz = ?, unterschrift_mieter = ?, unterschrift_vermieter = ?
        WHERE id = ? AND abgeschlossen = 0`).run(u.datum, u.teilnehmer ?? null, JSON.stringify(u.raeume), JSON.stringify(u.zaehler), JSON.stringify(u.schluessel),
        u.notiz ?? null, u.unterschrift_mieter ?? null, u.unterschrift_vermieter ?? null, u.id);
    },

    // Before the PDF is made and filed: is everything in order?
    uebergabePruefen: (id) => protokollPruefen(parse(get('SELECT * FROM uebergaben WHERE id = ?', id))),

    // Completes the protocol: meter readings and key hand-overs are recorded, the PDF is linked.
    uebergabeAbschliessen: (id, dokumentId) => tx(() => {
      const u = parse(get('SELECT * FROM uebergaben WHERE id = ?', id));
      protokollPruefen(u);
      const v = u.vertrag_id ? get('SELECT * FROM mietverhaeltnisse WHERE id = ?', u.vertrag_id) : null;
      const vorher = beruehrt(u);
      const st = db.prepare(`INSERT INTO zaehlerstaende (zaehler_id, datum, stand, notiz) VALUES (?, ?, ?, ?)
        ON CONFLICT (zaehler_id, datum) DO UPDATE SET stand = excluded.stand, notiz = excluded.notiz`);
      for (const z of u.zaehler) if (z.stand != null && z.stand !== '') st.run(z.zaehler_id, u.datum, Number(z.stand), `${u.art === 'einzug' ? 'Einzug' : 'Auszug'}sübergabe`);
      if (v) {
        for (const s of u.schluessel) {
          if (!s.anzahl) continue;
          if (u.art === 'einzug') db.prepare('INSERT INTO schluesselausgaben (schluessel_id, person_id, anzahl, ausgabe, notiz) VALUES (?, ?, ?, ?, ?)')
            .run(s.schluessel_id, v.person_id, s.anzahl, u.datum, 'Einzugsübergabe');
          else schluesselZurueck(s.schluessel_id, v.person_id, Number(s.anzahl), u.datum);
        }
      }
      db.prepare('UPDATE uebergaben SET abgeschlossen = 1, dokument_id = ?, folgen = ? WHERE id = ?').run(dokumentId ?? null, JSON.stringify(folgenAus(vorher, beruehrt(u))), id);
      wechselAbgleich(u.einheit_id);
    }),
    // Deleted, whether a draft or completed: what completing had written is taken back. dokumente: its papers, for the trash.
    uebergabeLoeschen: (id) => tx(() => {
      const u = uebergabeZeile(id);
      const geblieben = u.abgeschlossen ? zuruecknehmen(u) : 0;
      db.prepare('DELETE FROM uebergaben WHERE id = ?').run(u.id);
      wechselWiederAuf(u.einheit_id);
      return { geblieben, dokumente: [u.dokument_id, u.bestaetigung_dokument_id].filter(Boolean) };
    }),
    // Open again to correct it. Both sign anew; the papers signed before stay in the archive, marked as replaced.
    uebergabeOeffnen: (id) => tx(() => {
      const u = uebergabeZeile(id);
      if (!u.abgeschlossen) throw new Error('Diese Übergabe ist noch offen.');
      const geblieben = zuruecknehmen(u);
      for (const d of [u.dokument_id, u.bestaetigung_dokument_id]) if (d) db.prepare('UPDATE dokumente SET titel = titel || ? WHERE id = ?').run(` (ersetzt am ${datumDe(ortszeit.heute())})`, d);
      db.prepare(`UPDATE uebergaben SET abgeschlossen = 0, dokument_id = NULL, bestaetigung_dokument_id = NULL, folgen = NULL, unterschrift_mieter = NULL, unterschrift_vermieter = NULL WHERE id = ?`).run(u.id);
      wechselWiederAuf(u.einheit_id);
      return { geblieben };
    }),
    // The confirmation for the registration office (§ 19 BMG) made from a move-in protocol.
    uebergabeBestaetigung: (id, dokId) => tx(() => {
      const u = get('SELECT * FROM uebergaben WHERE id = ?', id);
      if (!u) throw new Error('Diese Übergabe gibt es nicht mehr.');
      wl.zugriff('einheit', u.einheit_id);
      wl.gleich(['einheit', u.einheit_id], ['dokument', dokId]);
      db.prepare('UPDATE uebergaben SET bestaetigung_dokument_id = ? WHERE id = ?').run(dokId, id);
      wechselAbgleich(u.einheit_id);
    }),

    mieterwechsel: (vertragId) => {
      const v = get(`SELECT m.*, e.bezeichnung AS einheit, e.objekt_id, ${PERSON_NAME} AS name FROM mietverhaeltnisse m JOIN einheiten e ON e.id = m.einheit_id
        JOIN personen p ON p.id = m.person_id WHERE m.id = ?`, vertragId);
      const w = get('SELECT * FROM mieterwechsel WHERE vertrag_id = ?', vertragId);
      const konto = get(`SELECT id FROM konten WHERE vertrag_typ = 'miete' AND vertrag_id = ?`, vertragId);
      if (!v) throw new Error('Vertrag nicht gefunden.');
      const nach = nachfolger(v), schritte = schritteVon(v, w);
      return {
        vertrag: v, wechsel: w ? { ...w, schritte: JSON.parse(w.schritte) } : null, konto_id: konto?.id ?? null, nachmieter: nach, schritte, naechster: dran(schritte)?.schluessel ?? null,
        uebergaben: all(`SELECT id, art, datum, abgeschlossen, dokument_id, bestaetigung_dokument_id FROM uebergaben WHERE (vertrag_id = ? AND art = 'auszug') OR (vertrag_id = ? AND art = 'einzug') ORDER BY id DESC`, vertragId, nach?.id ?? -1),
        kaution: get(`SELECT k.id, coalesce((SELECT sum(CASE WHEN art IN ('einzahlung','zinsen') THEN betrag_ct ELSE -betrag_ct END) FROM kautionsbewegungen b WHERE b.kaution_id = k.id), 0) AS bestand
          FROM kautionen k WHERE k.vertrag_id = ?`, vertragId),
      };
    },

    // Ticks a step by hand (or takes the tick back).
    mieterwechselSchritt: (vertragId, schritt, an = true) => tx(() => {
      wl.zugriff('einheit', einheitVon(vertragId));
      if (!SCHRITTE.includes(schritt)) throw new Error('Diesen Schritt gibt es nicht.');
      db.prepare('INSERT INTO mieterwechsel (vertrag_id) VALUES (?) ON CONFLICT (vertrag_id) DO NOTHING').run(vertragId);
      const x = JSON.parse(get('SELECT schritte FROM mieterwechsel WHERE vertrag_id = ?', vertragId).schritte);
      delete x[schritt]; delete x[`${schritt}_von`];
      if (an) {
        x[schritt] = ortszeit.heute();
        const von = get(`SELECT name FROM benutzer WHERE id = (SELECT wert FROM temp.kontext WHERE schluessel = 'benutzer')`)?.name;
        if (von) x[`${schritt}_von`] = von;
      }
      db.prepare('UPDATE mieterwechsel SET schritte = ? WHERE vertrag_id = ?').run(JSON.stringify(x), vertragId);
      wechselAbgleich(einheitVon(vertragId));
    }),
    mieterwechselTermin: (vertragId, datum, uhrzeit) => tx(() => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(datum ?? '')) throw new Error('Bitte den Tag der Übergabe angeben.');
      wl.zugriff('einheit', einheitVon(vertragId));
      const v = get(`SELECT m.*, e.bezeichnung AS einheit, e.objekt_id, ${PERSON_NAME} AS name FROM mietverhaeltnisse m JOIN einheiten e ON e.id = m.einheit_id
        JOIN personen p ON p.id = m.person_id WHERE m.id = ?`, vertragId);
      const id = Number(db.prepare('INSERT INTO termine (objekt_id, person_id, titel, datum, uhrzeit) VALUES (?, ?, ?, ?, ?)')
        .run(v.objekt_id, v.person_id, `Wohnungsübergabe ${v.einheit} (${v.name})`, datum, uhrzeit || null).lastInsertRowid);
      wechselAbgleich(v.einheit_id);
      return id;
    }),
    wechselAbgleich,
    // From the task on the board to its list of steps.
    vorgangWechsel: (vorgangId) => get(`SELECT w.vertrag_id, e.objekt_id FROM mieterwechsel w JOIN mietverhaeltnisse m ON m.id = w.vertrag_id JOIN einheiten e ON e.id = m.einheit_id
      WHERE w.vorgang_id = ?`, vorgangId) ?? null,
    mieterwechselSpeichern: (vertragId, w) => db.prepare(`INSERT INTO mieterwechsel (vertrag_id, kuendigung_eingang, kuendigung_durch, schritte, notiz) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (vertrag_id) DO UPDATE SET kuendigung_eingang = excluded.kuendigung_eingang, kuendigung_durch = excluded.kuendigung_durch,
        schritte = excluded.schritte, notiz = excluded.notiz`).run(vertragId, w.kuendigung_eingang ?? null, w.kuendigung_durch ?? null, JSON.stringify(w.schritte ?? {}), w.notiz ?? null),

    // Units that are vacant now or become vacant within 4 months, with their offer and interested parties.
    vermietung: (objektId) => {
      const t = ortszeit.heute();
      const in4 = ortszeit.inTagen(122);
      return all(`SELECT e.*, (SELECT max(m.ende) FROM mietverhaeltnisse m WHERE m.einheit_id = e.id AND m.ende IS NOT NULL AND m.ende <> '') AS letztes_ende,
          (SELECT count(*) FROM interessenten i WHERE i.einheit_id = e.id AND i.status NOT IN ('absage', 'vermietet')) AS interessenten
        FROM einheiten e WHERE e.objekt_id = ?1
          AND NOT EXISTS (SELECT 1 FROM mietverhaeltnisse m WHERE m.einheit_id = e.id AND m.beginn <= ?3 AND (m.ende IS NULL OR m.ende = '' OR m.ende > ?3))
          AND NOT EXISTS (SELECT 1 FROM eigentum g WHERE g.einheit_id = e.id AND g.selbstnutzer = 1 AND (g.ende IS NULL OR g.ende = '' OR g.ende >= ?2))
          AND NOT EXISTS (SELECT 1 FROM selbstnutzung s WHERE s.einheit_id = e.id AND s.beginn <= ?3 AND (s.ende IS NULL OR s.ende = '' OR s.ende > ?3))
        ORDER BY e.nr`, objektId, t, in4)
        .map((e) => ({ ...e, angebot: get('SELECT * FROM angebote WHERE einheit_id = ?', e.id) ?? null, vormieter: vormieter(e.id) }));
    },
    angebotSpeichern: (einheitId, a) => db.prepare(`INSERT INTO angebote (einheit_id, kaltmiete_ct, bk_vz_ct, hk_vz_ct, kaution_ct, frei_ab, titel, beschreibung, ausstattung, energie)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (einheit_id) DO UPDATE SET kaltmiete_ct = excluded.kaltmiete_ct, bk_vz_ct = excluded.bk_vz_ct,
      hk_vz_ct = excluded.hk_vz_ct, kaution_ct = excluded.kaution_ct, frei_ab = excluded.frei_ab, titel = excluded.titel, beschreibung = excluded.beschreibung,
      ausstattung = excluded.ausstattung, energie = excluded.energie, aktiv = 1`).run(einheitId, a.kaltmiete_ct ?? null, a.bk_vz_ct ?? null, a.hk_vz_ct ?? null,
      a.kaution_ct ?? null, a.frei_ab ?? null, a.titel ?? null, a.beschreibung ?? null, a.ausstattung ?? null, a.energie ?? null),
    interessentenListe: (einheitId) => all('SELECT * FROM interessenten WHERE einheit_id = ? ORDER BY bewertung DESC, id', einheitId),

    // Accepting an applicant: person and tenancy are created from the applicant and the offer.
    zusage: (interessentId, beginn) => tx(() => {
      const i = get('SELECT * FROM interessenten WHERE id = ?', interessentId);
      if (!i) throw new Error('Diesen Interessenten gibt es nicht mehr.');
      if (i.status === 'vermietet') throw new Error(`${i.name} ist schon zugesagt; Person und Mietverhältnis sind angelegt.`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(beginn ?? '')) throw new Error('Bitte den Mietbeginn angeben.');
      const a = get('SELECT * FROM angebote WHERE einheit_id = ?', i.einheit_id) ?? {};
      if (!a.kaltmiete_ct) throw new Error('Im Angebot fehlt die Kaltmiete. Trage sie ein, sonst entsteht ein Mietvertrag über 0 €.');
      // The new tenancy is open-ended: anyone still or later in the flat overlaps.
      const belegt = get(`SELECT ${PERSON_NAME} AS name, m.beginn, m.ende FROM mietverhaeltnisse m JOIN personen p ON p.id = m.person_id
        WHERE m.einheit_id = ? AND (m.ende IS NULL OR m.ende = '' OR m.ende >= ?) ORDER BY m.beginn DESC LIMIT 1`, i.einheit_id, beginn);
      if (belegt) throw new Error(`${belegt.name} hat die Wohnung ab ${datumDe(belegt.beginn)} ${belegt.ende ? `bis ${datumDe(belegt.ende)}` : 'ohne Vertragsende'} gemietet. Wähle einen späteren Beginn oder erfasse zuerst das Vertragsende.`);
      const teile = i.name.trim().split(/\s+/);
      const personId = i.person_id ?? Number(db.prepare('INSERT INTO personen (vorname, nachname, email, telefon) VALUES (?, ?, ?, ?)')
        .run(teile.length > 1 ? teile.slice(0, -1).join(' ') : null, teile.at(-1), i.email ?? null, i.telefon ?? null).lastInsertRowid);
      const vid = Number(db.prepare(`INSERT INTO mietverhaeltnisse (einheit_id, person_id, beginn, kaltmiete_ct, bk_vz_ct, hk_vz_ct, kaution_ct, personen_anzahl,
        teilmonat_beginn, teilmonat_ende) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'teilbetrag', 'teilbetrag')`).run(i.einheit_id, personId, beginn, a.kaltmiete_ct ?? 0, a.bk_vz_ct ?? 0, a.hk_vz_ct ?? 0, a.kaution_ct ?? 0, i.personen ?? 1).lastInsertRowid);
      db.prepare(`UPDATE interessenten SET status = 'vermietet', person_id = ? WHERE id = ?`).run(personId, interessentId);
      db.prepare(`UPDATE interessenten SET status = 'absage' WHERE einheit_id = ? AND id <> ? AND status NOT IN ('absage', 'vermietet')`).run(i.einheit_id, interessentId);
      db.prepare(`UPDATE angebote SET aktiv = 0 WHERE einheit_id = ?`).run(i.einheit_id);
      return { person_id: personId, vertrag_id: vid };
    }),

    // Changes not finished yet; one whose task was closed on the board counts as finished as well.
    laufendeWechsel: (objektId) => all(`SELECT w.*, m.ende, m.einheit_id, e.bezeichnung AS einheit, ${PERSON_NAME} AS name FROM mieterwechsel w
      JOIN mietverhaeltnisse m ON m.id = w.vertrag_id JOIN einheiten e ON e.id = m.einheit_id JOIN personen p ON p.id = m.person_id
      LEFT JOIN vorgaenge g ON g.id = w.vorgang_id
      WHERE e.objekt_id = ? AND coalesce(g.status, '') <> 'erledigt' ORDER BY m.ende`, objektId).map((w) => {
      const s = schritteVon(get('SELECT * FROM mietverhaeltnisse WHERE id = ?', w.vertrag_id), w);
      return { ...w, schritte: JSON.parse(w.schritte), erledigt: s.filter((x) => x.fertig).length, gesamt: s.length, naechster: dran(s) };
    }).filter((w) => w.erledigt < w.gesamt),
  };
};

module.exports.mieterKuendigungsende = mieterKuendigungsende;
