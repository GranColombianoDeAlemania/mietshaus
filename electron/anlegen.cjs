// The assistant for new houses and units (E-38): saves a house with its units, tenants, opening balances, meters and
// contracts in one go, and keeps the list „Fehlt noch“ of what was left out. A house taken over with its history starts
// on a cut-off date (Stichtag): nothing is charged before it, arrears and balances come in as opening bookings. Where all
// payments of a contract since its start are at hand, that contract is charged from its start instead.
const ortszeit = require('./zeit.cjs');
const { datumDe } = require('./zeit.cjs');
const { stammdatenLesen, unterlagenArt } = require('./stammdatenlesen.cjs');
const { textAusLayout } = require('./textlage.cjs');
const { zeileSql, dokumentOhne } = require('./welt.cjs');

const vortag = (iso) => new Date(Date.parse(iso) - 864e5).toISOString().slice(0, 10);
const plusTage = (iso, n) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
const json = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const gefuellt = (x) => x != null && x !== '';
const WOHNEN = new Set(['Wohnung', 'Gewerbe']);

module.exports = function anlegen({ db, all, get, tx, wl, bh, alle }) {
  const gesperrtBis = () => get(`SELECT wert FROM einstellungen WHERE schluessel = 'festgeschrieben_bis'`)?.wert || '0000-00-00';
  const einrichtung = (objektId) => json(get('SELECT einrichtung FROM objekte WHERE id = ?', objektId)?.einrichtung);
  const merken = (objektId, x) => db.prepare('UPDATE objekte SET einrichtung = ? WHERE id = ?').run(JSON.stringify(x), objektId);

  // ---------- opening balances ----------
  // The other side of every opening booking; as in the usual charts it is a balance-sheet account, so income and costs of
  // the first year stay untouched.
  function vortragskonto(objektId) {
    const da = get(`SELECT id FROM konten WHERE objekt_id = ? AND kategorie = 'vortrag'`, objektId);
    if (da) return da.id;
    let nr = 90000;
    while (get('SELECT 1 FROM konten WHERE objekt_id = ? AND nr = ?', objektId, nr)) nr++;
    return Number(db.prepare(`INSERT INTO konten (objekt_id, nr, bezeichnung, klasse, kategorie) VALUES (?, ?, 'Saldenvorträge (Anfangsstände)', 'ruecklage', 'vortrag')`)
      .run(objektId, nr).lastInsertRowid);
  }
  // The evening before `ab`; if that day is locked, `ab` itself.
  function buchungstag(ab) {
    const sperre = gesperrtBis();
    if (ab <= sperre) throw new Error(`Die Bücher sind bis ${datumDe(sperre)} festgeschrieben. Wähle einen Beginn danach.`);
    return vortag(ab) > sperre ? vortag(ab) : ab;
  }
  const geldkonto = (objektId, kategorie) => get(`SELECT id FROM konten WHERE objekt_id = ? AND klasse = 'geld' AND kategorie = ? AND inaktiv = 0 ORDER BY nr LIMIT 1`, objektId, kategorie)?.id;
  function anfangBuchen(objektId, ab, sollId, betrag_ct, text, habenId = vortragskonto(objektId)) {
    return bh.buchenIntern({ objekt_id: objektId, datum: buchungstag(ab), beleg: 'AB', text, positionen: [{ soll_id: sollId, haben_id: habenId, betrag_ct }] });
  }
  const anfangGebucht = (kontoId) => !!kontoId && !!get(`SELECT 1 FROM buchungen b WHERE (b.soll_id = ?1 OR b.haben_id = ?1) AND b.beleg = 'AB' AND b.storno_von IS NULL
    AND NOT EXISTS (SELECT 1 FROM buchungen x WHERE x.storno_von = b.id)`, kontoId);

  function anfangsstand(objektId, art, ab, betrag_ct) {
    const konto = geldkonto(objektId, art);
    if (!konto) throw new Error('Dieses Haus hat kein passendes Konto.');
    if (anfangGebucht(konto)) throw new Error('Für dieses Konto ist schon ein Anfangsstand gebucht. Storniere ihn zuerst unter „Buchungen“.');
    // The money of the reserve belongs to the reserve itself (§ 19 Abs. 2 Nr. 4 WEG), not to the carried-forward balances.
    const reserve = art === 'ruecklage' ? get(`SELECT id FROM konten WHERE objekt_id = ? AND klasse = 'ruecklage' AND kategorie = 'ruecklage' ORDER BY nr LIMIT 1`, objektId)?.id : undefined;
    if (betrag_ct) return anfangBuchen(objektId, ab, konto, betrag_ct, art === 'ruecklage' ? 'Anfangsstand Erhaltungsrücklage' : 'Anfangsstand Hauskonto', reserve);
    return null;
  }

  // ---------- saving ----------
  function personFuer(p, neu) {
    if (!p) return null;
    if (p.id) return Number(p.id);
    if (![p.nachname, p.vorname, p.firma].some((x) => String(x ?? '').trim())) return null;
    // The same tenant in two rows (flat and garage) is one person.
    const key = [p.firma, p.nachname, p.vorname].map((x) => String(x ?? '').trim().toLowerCase()).join('|');
    if (!neu.has(key)) neu.set(key, alle().save('personen', p));
    return neu.get(key);
  }

  function vertragAnlegen(u, einheitId, x, neuePersonen, hinweise) {
    const weg = u.nutzung === 'eigentuemer';
    const typ = weg ? 'weg' : 'miete', tabelle = weg ? 'eigentum' : 'mietverhaeltnisse';
    const v = u.vertrag ?? {};
    const wer = `${u.bezeichnung}: `;
    const person = personFuer(u.person, neuePersonen);
    if (!person) throw new Error(`${wer}Bitte den ${weg ? 'Eigentümer' : 'Mieter'} eintragen oder die Nutzung ändern.`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.beginn ?? '')) throw new Error(`${wer}Bitte den Beginn eintragen.`);
    if (gefuellt(v.ende) && v.ende < v.beginn) throw new Error(`${wer}Das Ende liegt vor dem Beginn.`);
    // Charged from its start: a contract that starts on the cut-off date or later, and one whose payments are all at hand.
    let alles = !x.bestand || v.beginn >= x.stichtag || !!u.alles;
    if (alles && x.bestand && v.beginn < x.stichtag && v.beginn <= gesperrtBis()) {
      alles = false;
      hinweise.push(`${wer}Die Bücher sind bis ${datumDe(gesperrtBis())} festgeschrieben, deshalb wird erst ab dem ${datumDe(x.stichtag)} gebucht.`);
    }
    // The contract keeps the rent of its start, a rise since then is a change of its own (Kappungsgrenze, Sperrfrist).
    const e = !weg && gefuellt(u.erhoehung?.ab) ? u.erhoehung : null;
    if (e && (e.ab <= v.beginn || !(e.vorher_ct > 0))) throw new Error(`${wer}Zur letzten Mieterhöhung gehören ein Datum nach dem Beginn und die Miete davor.`);
    const id = alle().save(tabelle, {
      ...(weg ? { teilmonat_beginn: 'voll', teilmonat_ende: 'voll', faelligkeitstag: 1 } : { teilmonat_beginn: 'teilbetrag', teilmonat_ende: 'teilbetrag', mietmonat_ab: 'erster', bk_abrechnung: 'mietmonate', bk_art: 'vorauszahlung',
        faelligkeitstag: 0, personen_anzahl: 1 }),
      ...v, ...(e ? { kaltmiete_ct: e.vorher_ct } : {}), einheit_id: einheitId, person_id: person, person2_id: personFuer(u.person2, neuePersonen), soll_ab: alles ? null : x.stichtag });
    if (e) alle().save('anpassungen', { vertrag_typ: 'miete', vertrag_id: id, gueltig_ab: e.ab, grund: 'erhoehung', kaltmiete_ct: v.kaltmiete_ct, notiz: 'Bei der Übernahme eingetragen' });
    bh.sollAbgleich(typ, id, { nachholen: true });
    const konto = bh.kontoVon(typ, id);
    if (!alles && u.rueckstand_ct)
      anfangBuchen(x.objektId, x.stichtag, konto.id, u.rueckstand_ct, u.rueckstand_ct > 0 ? 'Rückstand bei Übernahme' : 'Guthaben bei Übernahme');
    if (!weg && u.kaution?.gezahlt_ct > 0) {
      const k = alle().kautionAnlegen(id);
      if (u.kaution.art) db.prepare('UPDATE kautionen SET art = ? WHERE id = ?').run(u.kaution.art, k);
      alle().save('kautionsbewegungen', { kaution_id: k, datum: u.kaution.datum || v.beginn, art: 'einzahlung', betrag_ct: u.kaution.gezahlt_ct, text: 'Bei der Übernahme eingetragen' });
    }
    return { id, typ, person_id: person, ab: alles ? v.beginn : x.stichtag };
  }

  // ---------- what is still missing ----------
  // A house that did not come through the assistant is checked as a whole when asked for (E-41).
  const GANZES_HAUS = { haus: true };
  // Each entry: what, what it is needed for, and where it is entered. felder: columns of the house a small form can take.
  function fehlend(objektId, s = einrichtung(objektId)) {
    if (!s) return [];
    const o = get('SELECT * FROM objekte WHERE id = ?', objektId);
    const t = ortszeit.heute(), miete = o.art !== 'weg', weg = o.art !== 'miete';
    const einheiten = all('SELECT * FROM einheiten WHERE objekt_id = ? ORDER BY nr', objektId).filter((e) => s.haus || (s.einheiten ?? []).includes(e.id));
    const ids = einheiten.map((e) => e.id);
    const vertraege = (tab) => (ids.length ? all(`SELECT v.*, e.bezeichnung AS einheit FROM ${tab} v JOIN einheiten e ON e.id = v.einheit_id
      WHERE v.einheit_id IN (${ids.join(',')}) AND (v.ende IS NULL OR v.ende = '' OR v.ende >= ?) ORDER BY e.nr`, t) : []);
    const mieter = vertraege('mietverhaeltnisse'), eigentuemer = vertraege('eigentum');
    const out = [];
    const add = (key, titel, wofuer, tage, x = {}) => { if (!(s.entfaellt ?? []).includes(key)) out.push({ key, titel, wofuer, tage, ...x }); };
    const zuEinheit = (l) => ({ links: l.map((e) => ({ text: e.bezeichnung, ziel: { einheit: e.id } })) });
    const zuVertrag = (l, typ = 'miete') => ({ links: l.map((v) => ({ text: v.einheit, ziel: { vertrag: v.id, typ } })) });
    const n = (sql, ...p) => get(sql, ...p).n;

    if (s.haus) {
      if (!gefuellt(o.strasse) || !gefuellt(o.plz) || !gefuellt(o.ort)) add('anschrift', 'Anschrift', 'Steht in jedem Brief und in jeder Abrechnung.', 7, { felder: ['strasse', 'plz', 'ort'] });
      if (!gefuellt(o.iban)) add('konto', 'Bankverbindung des Hauses', 'Für Kontoauszüge, Lastschriften und die Zahlungsangabe in Briefen.', 7, { felder: ['bank', 'iban', 'bic'] });
      if (s.bestand && !anfangGebucht(geldkonto(objektId, 'giro'))) add('kontostand', 'Kontostand zu Beginn', 'Sonst stimmt der Kontostand in Mietshaus nicht mit der Bank überein.', 14, { stand: 'giro', ab: s.kontostand_ab });
      if (weg && s.bestand && !anfangGebucht(geldkonto(objektId, 'ruecklage'))) add('ruecklage', 'Stand der Erhaltungsrücklage', 'Für Jahresabrechnung und Vermögensbericht.', 14, { stand: 'ruecklage', ab: s.kontostand_ab });
      if (!gefuellt(o.baujahr)) add('baujahr', 'Baujahr', 'Für Mietspiegel, Heizkosten und Abschreibung.', 30, { felder: ['baujahr'] });
      if (miete && !(o.kaufpreis_ct > 0 && gefuellt(o.kaufdatum) && o.gebaeudeanteil > 0)) add('kauf', 'Kaufpreis, Kaufdatum und Gebäudeanteil', 'Für Abschreibung (Anlage V) und Rendite.', 60, { felder: ['kaufpreis_ct', 'kaufnebenkosten_ct', 'kaufdatum', 'gebaeudeanteil', 'afa_satz'] });
      if (miete && s.bestand && !gefuellt(o.nk_abgerechnet_bis) && mieter.some((v) => v.soll_ab && v.bk_art === 'vorauszahlung') && !n(`SELECT count(*) AS n FROM abrechnungen WHERE objekt_id = ? AND typ = 'nk'`, objektId))
        add('nk', 'Bis wann sind die Betriebskosten abgerechnet?', 'Eine Nachzahlung verfällt zwölf Monate nach Ende des Zeitraums (§ 556 Abs. 3 BGB).', 7, { felder: ['nk_abgerechnet_bis'] });
      if (weg && !gefuellt(o.verwalter_bestellt_bis)) add('verwalter', 'Bestellung des Verwalters', 'Mietshaus erinnert vor dem Ablauf (§ 26 WEG).', 30, { felder: ['verwalter_bestellt_ab', 'verwalter_bestellt_bis'] });
      if (!n('SELECT count(*) AS n FROM versicherungen WHERE objekt_id = ?', objektId)) add('versicherung', 'Gebäudeversicherung', 'Für Fristen, Schäden und die Betriebskosten.', 30, { ziel: { seite: 'versicherungen', objektId } });
      if (einheiten.some((e) => WOHNEN.has(e.art)) && !n('SELECT count(*) AS n FROM zaehler WHERE objekt_id = ?', objektId))
        add('zaehler', 'Zähler mit Stand', 'Für die Abrechnung nach Verbrauch und die Übergabe.', 30, { ziel: { seite: 'zaehler', objektId } });
    }
    if (!einheiten.length) add('einheiten', 'Einheiten', 'Ohne Einheiten gibt es keine Mieter und keine Abrechnung.', 7, { ziel: { seite: 'einheiten', objektId } });
    const ohneFlaeche = einheiten.filter((e) => WOHNEN.has(e.art) && !(e.wohnflaeche > 0));
    if (ohneFlaeche.length) add('flaeche', 'Wohnfläche', 'Die meisten Betriebskosten werden nach Fläche verteilt.', 14, zuEinheit(ohneFlaeche));
    const ohneMea = weg ? einheiten.filter((e) => !(e.mea > 0)) : [];
    if (ohneMea.length) add('mea', 'Miteigentumsanteile', 'Nach ihnen werden die Kosten der WEG verteilt (§ 16 WEG).', 14, zuEinheit(ohneMea));
    const ohneMiete = mieter.filter((v) => !(v.kaltmiete_ct > 0) && !(v.sonstiges_ct > 0));
    if (ohneMiete.length) add('miete', 'Miete', 'Ohne Betrag wird keine Forderung gebucht.', 3, zuVertrag(ohneMiete));
    const ohneHausgeld = eigentuemer.filter((v) => !(v.hausgeld_ct > 0));
    if (ohneHausgeld.length) add('hausgeld', 'Hausgeld', 'Ohne Betrag wird keine Forderung gebucht.', 3, zuVertrag(ohneHausgeld, 'weg'));
    const ohneKaution = mieter.filter((v) => v.kaution_ct > 0 && !get('SELECT 1 FROM kautionen k JOIN kautionsbewegungen b ON b.kaution_id = k.id WHERE k.vertrag_id = ?', v.id));
    if (ohneKaution.length) add('kaution', 'Eingang der Kaution', 'Für Verzinsung und Rückzahlung beim Auszug.', 14, { ...zuVertrag(ohneKaution), ziel: { seite: 'kaution', objektId } });
    // A rise is barred for a year after the last one and capped over three (§ 558 BGB): only of interest once the tenancy is that old.
    const ohneErhoehung = mieter.filter((v) => v.soll_ab && v.beginn <= plusTage(t, -365) && !get(`SELECT 1 FROM anpassungen WHERE vertrag_typ = 'miete' AND vertrag_id = ? AND kaltmiete_ct IS NOT NULL`, v.id));
    if (ohneErhoehung.length) add('erhoehung', 'Letzte Mieterhöhung', 'Für Sperrfrist und Kappungsgrenze (§ 558 BGB). Gab es keine, wähle „Trifft nicht zu“.', 30, zuVertrag(ohneErhoehung));
    const ohneKontakt = [...mieter.map((v) => [v, 'miete']), ...eigentuemer.map((v) => [v, 'weg'])]
      .filter(([v]) => !get(`SELECT 1 FROM personen WHERE id = ? AND (coalesce(email, '') <> '' OR coalesce(telefon, '') <> '' OR coalesce(mobil, '') <> '')`, v.person_id));
    if (ohneKontakt.length) add('kontakt', 'E-Mail oder Telefon', 'Damit du Mieter und Eigentümer erreichst.', 30, { links: ohneKontakt.map(([v, typ]) => ({ text: v.einheit, ziel: { vertrag: v.id, typ } })) });
    const ohneVertrag = mieter.filter((v) => !get(`SELECT 1 FROM dokumente WHERE typ = 'Mietvertrag' AND status <> 'papierkorb' AND (einheit_id = ? OR person_id = ?)`, v.einheit_id, v.person_id));
    if (ohneVertrag.length) add('mietvertrag', 'Mietvertrag als Dokument', 'Zum Nachschlagen bei Kaution, Nebenkosten und Kündigung.', 30, zuVertrag(ohneVertrag));
    return out;
  }

  const aufgabeText = (objektId, f) => ({ titel: `${f.titel} nachtragen`, beschreibung: `${f.wofuer}${f.links?.length ? `\n\nBetrifft: ${f.links.map((l) => l.text).join(', ')}` : ''}\n\nEintragen: Steckbrief des Hauses, Liste „Fehlt noch“.` });
  function aufgabenAnlegen(objektId, keys, f = fehlend(objektId, einrichtung(objektId) ?? GANZES_HAUS)) {
    const s = einrichtung(objektId) ?? { ...GANZES_HAUS };
    if (!s) return 0;
    s.aufgaben ??= {};
    let neu = 0;
    for (const x of f.filter((y) => keys.includes(y.key) && !s.aufgaben[y.key])) {
      const { titel, beschreibung } = aufgabeText(objektId, x);
      s.aufgaben[x.key] = alle().save('vorgaenge', { objekt_id: objektId, titel, beschreibung, kategorie: 'Stammdaten', status: 'offen', prioritaet: 2, faellig: plusTage(ortszeit.heute(), x.tage),
        zustaendig: Number(get(`SELECT wert FROM temp.kontext WHERE schluessel = 'benutzer'`)?.wert) || null });
      neu++;
    }
    merken(objektId, s);
    return neu;
  }
  // A task is done as soon as its entry is there (or does not apply), whichever way it got there.
  function abgleich(objektId) {
    const s = einrichtung(objektId);
    const weg = Object.entries(s?.aufgaben ?? {});
    if (!weg.length) return 0;
    const offen = new Set(fehlend(objektId).map((f) => f.key));
    const fertig = weg.filter(([k]) => !offen.has(k));
    if (!fertig.length) return 0;
    return tx(() => {
      let n = 0;
      for (const [k, id] of fertig) {
        const v = get('SELECT status FROM vorgaenge WHERE id = ?', id);
        if (v && v.status !== 'erledigt') { alle().vorgangStatus(null, id, 'erledigt'); n++; }
        delete s.aufgaben[k];
      }
      merken(objektId, s);
      return n;
    });
  }
  const stand = (objektId, jedes = false) => {
    wl.zugriff('objekt', objektId);
    const s = einrichtung(objektId) ?? (jedes ? GANZES_HAUS : null);
    if (!s) return null;
    abgleich(objektId);
    const aufgaben = einrichtung(objektId)?.aufgaben ?? {};
    return { bestand: !!s.bestand, stichtag: s.stichtag ?? null, entfaellt: (s.entfaellt ?? []).length,
      offen: fehlend(objektId, s).map((f) => ({ ...f, aufgabe_id: aufgaben[f.key] ?? null })) };
  };

  return {
    // x: { objekt_id | objekt: {…}, bestand, stichtag, kontostand_ct, ruecklage_ct, einheiten: […], zaehler: […],
    //   versicherungen: […], darlehen: […], dokumente: [{ id, einheit }] }; units are referred to by their place in the list.
    anlegenSpeichern: (x) => tx(() => {
      const api = alle(), neuesHaus = !x.objekt_id, hinweise = [];
      const einheiten = x.einheiten ?? [];
      const bestand = !!x.bestand;
      if (bestand && !/^\d{4}-\d{2}-01$/.test(x.stichtag ?? '')) throw new Error('Bitte wählen, ab welchem Monat Mietshaus die Bücher führt.');
      if (bestand && x.stichtag > ortszeit.heute()) throw new Error('Der Stichtag liegt in der Zukunft. Wähle den laufenden Monat oder einen früheren.');
      if (bestand) buchungstag(x.stichtag);
      if (neuesHaus && !String(x.objekt?.bezeichnung ?? '').trim()) throw new Error('Bitte dem Haus einen Namen geben.');
      if (neuesHaus && !['miete', 'weg', 'gemischt'].includes(x.objekt.art)) throw new Error('Bitte die Verwaltungsart wählen.');
      const objektId = neuesHaus ? api.neuesObjekt({ wj_beginn: '01-01', ...x.objekt }) : Number(x.objekt_id);
      if (!neuesHaus) wl.zugriff('objekt', objektId);
      const haus = get('SELECT * FROM objekte WHERE id = ?', objektId);
      if (!haus) throw new Error('Haus nicht gefunden.');

      const neuePersonen = new Map(), ids = [], vertraege = [];
      let nr = get('SELECT coalesce(max(nr), 0) AS n FROM einheiten WHERE objekt_id = ?', objektId).n;
      for (const u of einheiten) {
        if (!String(u.bezeichnung ?? '').trim()) throw new Error('Jede Einheit braucht eine Bezeichnung, z. B. „EG links“.');
        const id = api.save('einheiten', { objekt_id: objektId, nr: ++nr, bezeichnung: u.bezeichnung.trim(), art: u.art || 'Wohnung', lage: u.lage || null, wohnflaeche: u.wohnflaeche ?? null, zimmer: u.zimmer ?? null, mea: u.mea ?? null });
        ids.push(id);
        if (u.nutzung === 'eigentuemer' && haus.art === 'miete') throw new Error(`${u.bezeichnung}: Ein Mietobjekt hat keine einzelnen Eigentümer.`);
        if (u.nutzung === 'mieter' && haus.art === 'weg') throw new Error(`${u.bezeichnung}: In einer WEG wird der Eigentümer eingetragen, nicht der Mieter.`);
        if (u.nutzung === 'eigen') api.save('selbstnutzung', { einheit_id: id, beginn: u.vertrag?.beginn || (bestand ? x.stichtag : ortszeit.heute()), personen: u.vertrag?.personen_anzahl ?? 1 });
        vertraege.push(['mieter', 'eigentuemer'].includes(u.nutzung) ? vertragAnlegen(u, id, { objektId, bestand, stichtag: x.stichtag }, neuePersonen, hinweise) : null);
      }

      // The bank balance has to be the one before the first booking: a contract charged from its start may lie before the cut-off date.
      const ab = bestand ? [x.stichtag, ...vertraege.filter(Boolean).map((v) => `${v.ab.slice(0, 7)}-01`)].sort()[0] : null;
      if (neuesHaus && bestand) {
        if (gefuellt(x.kontostand_ct)) anfangsstand(objektId, 'giro', ab, x.kontostand_ct);
        if (haus.art !== 'miete' && gefuellt(x.ruecklage_ct)) anfangsstand(objektId, 'ruecklage', ab, x.ruecklage_ct);
      }
      for (const z of x.zaehler ?? []) {
        const id = api.save('zaehler', { objekt_id: objektId, einheit_id: z.einheit == null ? null : ids[z.einheit] ?? null, art: z.art, nummer: z.nummer || null,
          einheit: { waerme: 'kWh', strom: 'kWh' }[z.art] ?? 'm³', faktor: 1 });
        if (gefuellt(z.stand)) api.save('zaehlerstaende', { zaehler_id: id, datum: bestand ? x.stichtag : ortszeit.heute(), stand: z.stand, notiz: 'Anfangsstand' });
      }
      for (const v of x.versicherungen ?? []) api.save('versicherungen', { ...v, objekt_id: objektId });
      for (const d of x.darlehen ?? []) api.darlehenSpeichern({ ...d, objekt_id: objektId });

      const alt = einrichtung(objektId);
      merken(objektId, neuesHaus ? { haus: true, bestand, stichtag: bestand ? x.stichtag : null, kontostand_ab: ab, einheiten: ids, entfaellt: gefuellt(x.kontostand_ct) && !x.kontostand_ct ? ['kontostand'] : [], aufgaben: {} }
        : { ...(alt ?? { haus: false, bestand, stichtag: bestand ? x.stichtag : null, entfaellt: [], aufgaben: {} }), einheiten: [...(alt?.einheiten ?? []), ...ids] });
      // The documents the values came from are filed with the house, the unit and the tenant.
      for (const d of x.dokumente ?? []) {
        const v = d.einheit == null ? null : vertraege[d.einheit];
        api.dokumentSpeichern({ id: d.id, objekt_id: objektId, einheit_id: d.einheit == null ? null : ids[d.einheit] ?? null, ...(v ? { person_id: v.person_id } : {}), ...(d.typ ? { typ: d.typ } : {}), status: 'abgelegt' });
      }
      if (x.aufgaben) { const offen = fehlend(objektId); aufgabenAnlegen(objektId, offen.map((f) => f.key), offen); }
      return { objekt_id: objektId, einheiten: ids, vertraege: vertraege.filter(Boolean).length, hinweise, offen: fehlend(objektId) };
    }),

    // The inbox as the assistant shows it: papers it can read values from first, the rest to choose by hand.
    anlegenUnterlagen: () => all(`SELECT d.id, d.titel, d.name, d.datei, d.typ, d.erfasst, d.analyse, d.text FROM dokumente d
      WHERE d.status = 'postfach' AND d.buchung_id IS NULL AND ${zeileSql('d', dokumentOhne('d'))} ORDER BY d.id DESC LIMIT 200`)
      .map(({ text, ...d }) => ({ ...d, art: unterlagenArt(text, d.typ), liest: ['offen', 'läuft'].includes(d.analyse), text: !!text })),
    dokumentAngaben: (dokumentId, art = null) => {
      wl.zugriff('dokument', dokumentId);
      const d = get('SELECT id, titel, datei, typ, text, layout FROM dokumente WHERE id = ?', dokumentId);
      if (!d) throw new Error('Dokument nicht gefunden.');
      const { text, ...rest } = d;
      return { ...rest, layout: json(d.layout), text: !!text, ...stammdatenLesen(textAusLayout(text, json(d.layout)), art, d.typ) };
    },
    einrichtungStand: (objektId, jedes = false) => stand(objektId, jedes),
    // Is everything there? Per house what is missing, which papers the archive has, and papers with a gap.
    vollstaendigkeit: (objektId = null) => { const haeuser = all(`SELECT id, bezeichnung FROM objekte o WHERE archiviert IS NULL AND (?1 IS NULL OR id = ?1) ORDER BY bezeichnung`, objektId)
      .filter((o) => !wl.aktuelle() || ['beide', wl.aktuelle()].includes(wl.von('objekt', o.id))).map((o) => ({ ...o, offen: stand(o.id, true).offen,
        unterlagen: Object.fromEntries(all(`SELECT coalesce(typ, 'ohne Art') AS typ, count(*) AS n FROM dokumente WHERE objekt_id = ? AND status = 'abgelegt' GROUP BY 1 ORDER BY 1`, o.id).map((d) => [d.typ, d.n])),
        unvollstaendig: all(`SELECT id, titel, notiz FROM dokumente WHERE objekt_id = ? AND status <> 'papierkorb' AND notiz LIKE '%Unvollständig: %'`, o.id) }));
      const ohneHaus = objektId ? [] : all(`SELECT id, titel, notiz FROM dokumente d WHERE objekt_id IS NULL AND status <> 'papierkorb' AND notiz LIKE '%Unvollständig: %' AND ${zeileSql('d', dokumentOhne('d'))}`);
      return ohneHaus.length ? [...haeuser, { id: null, bezeichnung: 'Ohne Haus', offen: [], unterlagen: {}, unvollstaendig: ohneHaus }] : haeuser;
    },
    einrichtungAufgaben: (objektId, keys) => tx(() => { wl.zugriff('objekt', objektId); return aufgabenAnlegen(objektId, keys); }),
    // „Trifft nicht zu“: the entry leaves the list and its task is closed; without a key everything left out comes back.
    einrichtungEntfaellt: (objektId, key) => tx(() => {
      wl.zugriff('objekt', objektId);
      const s = einrichtung(objektId) ?? { ...GANZES_HAUS };
      s.entfaellt = key ? [...new Set([...(s.entfaellt ?? []), key])] : [];
      merken(objektId, s);
      return stand(objektId);
    }),
    anfangsstandBuchen: (objektId, art, ab, betrag_ct) => tx(() => {
      wl.zugriff('objekt', objektId);
      if (!['giro', 'ruecklage'].includes(art)) throw new Error('Unbekanntes Konto.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(ab ?? '')) throw new Error('Bitte das Datum angeben.');
      if (!betrag_ct) { const s = einrichtung(objektId); if (s) { s.entfaellt = [...new Set([...(s.entfaellt ?? []), art === 'giro' ? 'kontostand' : 'ruecklage'])]; merken(objektId, s); } return null; }
      return anfangsstand(objektId, art, ab, betrag_ct);
    }),
    // For the hourly run: tasks whose entry has been made elsewhere.
    einrichtungAbgleichen: () => all(`SELECT id FROM objekte WHERE archiviert IS NULL AND einrichtung LIKE '%"aufgaben":{"%'`).reduce((n, o) => n + abgleich(o.id), 0),
  };
};
