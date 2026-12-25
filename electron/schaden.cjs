// A repair as one run on its task (E-28): reported, quote, order, done, invoice, paid. Stored are only quotes, orders and
// the insurance side; invoices are documents of the task, payments their bookings – so every step follows from the data
// and none is ticked by hand twice. Nothing is booked, paid or sent here.
// In a rented house the owners do most of it themselves (E-33): then only reported, planned, done.
const ortszeit = require('./zeit.cjs');
const { tun } = require('./tun.cjs');
const { datumDe } = require('./zeit.cjs');
const { betragPruefen, tagPruefen } = require('./eingaben.cjs');
const { ZAHLWEG, AUSZUG_AM, UEBERWEISUNG_AM } = require('./zahlweg.cjs');

const ARTEN = ['Schaden / Reparatur', 'mangel'];
// § 48 EStG: no deduction while the payments to one contractor stay within these limits per calendar year. The higher one only
// for those who do nothing but let tax-free (§ 4 Nr. 12 Satz 1 UStG).
const BAUABZUG_VERMIETER = 1500000, BAUABZUG_SONST = 500000;
const euro = (ct) => `${(ct / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const du = (danach = null, x = {}) => ({ wer: 'du', danach, ...x });
const wartet = (auf, seit, x = {}) => ({ wer: 'wartet', auf, seit: seit || null, ...x });
const STUNDEN_MAX = 1000;
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9äöüß]/g, '');

module.exports = function schaden({ db, all, get, tx, wl, PERSON_NAME }) {
  const eintrag = (vorgangId, art, text) => db.prepare(`INSERT INTO vorgangseintraege (vorgang_id, datum, art, text, von)
    VALUES (?, ?, ?, ?, (SELECT name FROM benutzer WHERE id = (SELECT wert FROM temp.kontext WHERE schluessel = 'benutzer')))`).run(vorgangId, ortszeit.heute(), art, text);
  function vorgang(id) {
    wl.zugriff('vorgang', id);
    const v = get('SELECT * FROM vorgaenge WHERE id = ?', id);
    if (!v) throw new Error('Vorgang nicht gefunden');
    return v;
  }
  const posten = (id) => {
    const p = get('SELECT * FROM vorgangsposten WHERE id = ?', id);
    if (!p) throw new Error('Diesen Eintrag gibt es nicht mehr.');
    vorgang(p.vorgang_id);
    return p;
  };
  const postenVon = (vorgangId, art) => all(`SELECT v.*, coalesce(v.firma, ${PERSON_NAME}) AS firma_name, d.datei, d.titel AS dokument, t.datum AS termin_datum, t.uhrzeit AS termin_uhrzeit
    FROM vorgangsposten v LEFT JOIN personen p ON p.id = v.person_id LEFT JOIN dokumente d ON d.id = v.dokument_id LEFT JOIN termine t ON t.id = v.termin_id
    WHERE v.vorgang_id = ? AND v.art = ? ORDER BY v.id`, vorgangId, art);
  const rechnungenVon = (vorgangId) => all(`SELECT d.id, d.titel, d.typ, d.datum, d.faellig, d.betrag_ct, d.absender, d.person_id, d.rechnungsnr, d.iban, d.datei, d.status, d.buchung_id, d.objekt_id,
      ${ZAHLWEG('d.buchung_id')} AS zahlweg, ${AUSZUG_AM('d.buchung_id')} AS auszug_am, ${UEBERWEISUNG_AM('d.id')} AS ueberweisung_am,
      (SELECT datum FROM buchungen WHERE id = d.buchung_id) AS gebucht_am
    FROM dokumente d WHERE d.vorgang_id = ? AND d.typ IN ('Rechnung', 'Gutschrift') AND d.status <> 'papierkorb' ORDER BY coalesce(d.datum, d.erfasst), d.id`, vorgangId);
  const bezahlt = (r) => !!r.buchung_id && r.zahlweg !== 'offen';

  // Order against invoices, only while every order names an amount („nach Aufwand“ has nothing to compare with).
  function abweichung(auftraege, rechnungen) {
    if (!auftraege.length || !rechnungen.length || auftraege.some((a) => a.betrag_ct == null) || rechnungen.some((r) => r.betrag_ct == null)) return null;
    const auftrag_ct = auftraege.reduce((s, a) => s + a.betrag_ct, 0);
    const rechnung_ct = rechnungen.reduce((s, r) => s + (r.typ === 'Gutschrift' ? -r.betrag_ct : r.betrag_ct), 0);
    return { auftrag_ct, rechnung_ct, differenz_ct: rechnung_ct - auftrag_ct };
  }
  const abweichungText = (a) => `Beauftragt sind ${euro(a.auftrag_ct)}, berechnet ${euro(a.rechnung_ct)} – das sind ${euro(a.differenz_ct)} mehr. `
    + 'Beruht der Auftrag auf einem Kostenanschlag, muss die Firma eine wesentliche Überschreitung unverzüglich anzeigen (§ 649 BGB).';

  // Building work of one contractor in a calendar year: his invoices plus what is ordered in repairs but not billed yet. The
  // recipient is the owner with all houses, or one owners' association.
  function bauabzug(v, person_id, firma) {
    const o = get('SELECT id, art, vorsteuer_quote FROM objekte WHERE id = ?', v.objekt_id);
    if (!o || (!person_id && !firma)) return null;
    const p = person_id ? get(`SELECT p.*, ${PERSON_NAME} AS name FROM personen p WHERE p.id = ?`, person_id) : null;
    const namen = new Set([firma, p?.firma, p?.name].map(norm).filter(Boolean));
    const seine = (x) => (p && x.person_id === p.id) || namen.has(norm(x.absender ?? x.firma));
    const jahr = ortszeit.heute().slice(0, 4);
    const weg = o.art === 'weg';
    const inHaus = (a) => (weg ? `${a}.objekt_id = ${Number(o.id)}` : `EXISTS (SELECT 1 FROM objekte h WHERE h.id = ${a}.objekt_id AND h.art <> 'weg')`);
    const rechnungen = all(`SELECT d.vorgang_id, d.person_id, d.absender, d.betrag_ct, d.typ, substr(coalesce(d.datum, d.erfasst), 1, 4) AS jahr FROM dokumente d
      WHERE d.typ IN ('Rechnung', 'Gutschrift') AND d.status <> 'papierkorb' AND d.betrag_ct IS NOT NULL AND ${inHaus('d')}`).filter(seine);
    const summe = (l) => l.reduce((s, r) => s + (r.typ === 'Gutschrift' ? -r.betrag_ct : r.betrag_ct), 0);
    const auftraege = new Map();
    for (const a of all(`SELECT a.vorgang_id, a.person_id, a.firma, a.betrag_ct FROM vorgangsposten a JOIN vorgaenge x ON x.id = a.vorgang_id
      WHERE a.art = 'auftrag' AND a.betrag_ct IS NOT NULL AND substr(a.datum, 1, 4) = ? AND ${inHaus('x')}`, jahr).filter(seine)) auftraege.set(a.vorgang_id, (auftraege.get(a.vorgang_id) ?? 0) + a.betrag_ct);
    const offen = [...auftraege].reduce((s, [id, ct]) => s + Math.max(0, ct - summe(rechnungen.filter((r) => r.vorgang_id === id))), 0);
    const summe_ct = summe(rechnungen.filter((r) => r.jahr === jahr)) + offen;
    // At most two let flats: no deduction for work on them (§ 48 Abs. 1 Satz 2).
    if (!weg && get(`SELECT count(*) AS n FROM einheiten e JOIN objekte h ON h.id = e.objekt_id WHERE h.art <> 'weg' AND e.art = 'Wohnung'`).n <= 2) return null;
    const mitUst = weg || !!get(`SELECT 1 FROM konten k JOIN objekte h ON h.id = k.objekt_id WHERE h.art <> 'weg' AND k.klasse = 'steuer' LIMIT 1`);
    const grenze_ct = mitUst ? BAUABZUG_SONST : BAUABZUG_VERMIETER;
    if (summe_ct <= grenze_ct || (p?.freistellung_bis && p.freistellung_bis >= ortszeit.heute())) return null;
    return { summe_ct, grenze_ct, jahr, person_id: p?.id ?? null, abgelaufen: p?.freistellung_bis ?? null };
  }

  const briefeVon = (vorgangId) => all(`SELECT id, titel, datei, substr(erfasst, 1, 10) AS am FROM dokumente WHERE vorgang_id = ? AND typ = 'Brief' AND status <> 'papierkorb' ORDER BY id`, vorgangId);

  // The run of a repair, and who has the next step: the user, the firm or the bank (E-31).
  function schritteVon(v, { angebote, auftraege, rechnungen, briefe }) {
    const heute = ortszeit.heute();
    const echte = rechnungen.filter((r) => r.typ === 'Rechnung');
    const zu = v.status === 'erledigt';
    const alleBezahlt = echte.length > 0 && rechnungen.every(bezahlt);
    const nurHand = alleBezahlt && rechnungen.some((r) => r.zahlweg === 'hand');
    const fertigAm = auftraege.length && auftraege.every((a) => a.erledigt_am) ? auftraege.map((a) => a.erledigt_am).sort().at(-1) : null;
    // stand: fertig, hand (booked, not seen on a statement), offen, entfaellt (skipped: straight to the order, or an invoice without one).
    // The open one of several firms; two at once are „Firmen“.
    const firmaVon = (xs) => { const f = [...new Set(xs.map((x) => x.firma_name).filter(Boolean))]; return f.length === 1 ? f[0] : f.length ? 'Firmen' : 'Firma'; };
    const angefragt = briefe.filter((b) => /^Angebot anfordern/.test(b.titel ?? '')).at(-1);
    const laufend = auftraege.filter((a) => !a.erledigt_am);
    const termin = laufend.map((a) => a.termin_datum).filter(Boolean).sort();
    const offeneRechnungen = rechnungen.filter((r) => !bezahlt(r));
    const inDatei = offeneRechnungen.length && offeneRechnungen.every((r) => r.ueberweisung_am) ? offeneRechnungen.map((r) => r.ueberweisung_am).sort().at(-1) : null;
    const wer = {
      gemeldet: { wer: 'du' },
      angebot: angefragt ? wartet('Firma', angefragt.am, { danach: 'Kommt das Angebot, trage es hier ein.' }) : du('Den Brief an die Firma schreibt Mietshaus vor. Verschicken musst du ihn selbst.'),
      auftrag: du('Mietshaus hält den Auftrag fest und trägt einen Termin in den Kalender ein.'),
      erledigt: termin.length && termin.at(-1) < heute ? du('Trage ein, dass die Arbeit fertig ist.', { pruefen: true, grund: `Der Termin am ${datumDe(termin.at(-1))} ist vorbei` })
        : laufend.length ? wartet(firmaVon(laufend), laufend.map((a) => a.datum).filter(Boolean).sort()[0], { faellig: termin.at(-1) ?? null, danach: termin.length ? `Die Firma kommt am ${datumDe(termin.at(-1))}.` : null }) : du(),
      rechnung: auftraege.length ? wartet(firmaVon(auftraege), fertigAm, { danach: 'Kommt die Rechnung ins Postfach, schlägt Mietshaus diese Aufgabe vor.' }) : du(),
      bezahlt: inDatei ? wartet('Bank', inDatei, { danach: 'Der Kontoauszug bestätigt die Zahlung.' })
        : du('Mietshaus erstellt die Überweisungsdatei. Freigeben musst du sie bei der Bank.', { faellig: offeneRechnungen.map((r) => r.faellig).filter(Boolean).sort()[0] ?? null }),
    };
    // The task itself waits for somebody: that is what the user said last, so it counts for the next step.
    const naechsterWer = (s) => (v.status === 'wartet' ? wartet(v.wartet_auf || 'jemanden', v.wartet_seit, { faellig: wer[s].faellig ?? null }) : wer[s]);
    let ersterOffen = true;
    const schritt = (schluessel, name, stand, am = null) => {
      const dran = stand === 'offen' && ersterOffen;
      if (dran) ersterOffen = false;
      // Later steps show who will act, without saying that somebody is late already.
      const x = dran ? naechsterWer(schluessel) : ['erledigt', 'rechnung'].includes(schluessel) ? { wer: 'wartet', auf: firmaVon(auftraege) } : { wer: 'du' };
      return { schluessel, name, stand, am, ...x, tun: tun('schaden', { schluessel, ...x }),
        ...(stand === 'hand' ? { pruefen: true, grund: 'Von Hand gebucht, noch auf keinem Kontoauszug' } : stand === 'fertig' && schluessel === 'bezahlt' ? { grund: rechnungen.every((r) => r.zahlweg === 'konto') ? 'Auf dem Kontoauszug' : 'Gebucht' } : {}) };
    };
    return [
      schritt('gemeldet', 'gemeldet', 'fertig', String(v.erstellt ?? '').slice(0, 10) || null),
      schritt('angebot', 'Angebot', angebote.length ? 'fertig' : auftraege.length || echte.length ? 'entfaellt' : 'offen', angebote.at(-1)?.datum),
      schritt('auftrag', 'Auftrag', auftraege.length ? 'fertig' : echte.length ? 'entfaellt' : 'offen', auftraege.at(-1)?.datum),
      schritt('erledigt', 'erledigt', fertigAm || zu ? 'fertig' : !auftraege.length && echte.length ? 'entfaellt' : 'offen', fertigAm),
      schritt('rechnung', 'Rechnung', echte.length ? 'fertig' : 'offen', echte.at(-1)?.datum),
      schritt('bezahlt', 'bezahlt', nurHand ? 'hand' : alleBezahlt ? 'fertig' : 'offen', alleBezahlt ? rechnungen.map((r) => r.auszug_am ?? r.gebucht_am).sort().at(-1) : null),
    ];
  }
  // Who does it: what was chosen at the task, else the house – in a rented one the owners themselves. A quote or an order
  // means a firm.
  const hatPosten = (vorgangId) => !!get('SELECT 1 FROM vorgangsposten WHERE vorgang_id = ?', vorgangId);
  const machenSelbst = (v) => !hatPosten(v.id) && (v.selbst != null ? !!v.selbst : get('SELECT art FROM objekte WHERE id = ?', v.objekt_id)?.art === 'miete');
  const eigenerTermin = (v) => get('SELECT id, datum, uhrzeit FROM termine WHERE id = ?', v.selbst_termin_id) ?? null;

  // The short run of the owners' own work. Planning may be skipped.
  function schritteSelbst(v) {
    const zu = v.status === 'erledigt', termin = eigenerTermin(v);
    const schritt = (schluessel, stand, am, x) => {
      const wer = v.status === 'wartet' && stand === 'offen' ? wartet(v.wartet_auf || 'jemanden', v.wartet_seit, { faellig: x.faellig ?? null }) : x;
      return { schluessel, name: schluessel, stand, am: am ?? null, ...wer, tun: tun('schadenSelbst', { schluessel, ...wer }) };
    };
    return [
      schritt('gemeldet', 'fertig', String(v.erstellt ?? '').slice(0, 10) || null, du()),
      schritt('geplant', termin ? 'fertig' : zu ? 'entfaellt' : 'offen', termin?.datum, du('Ein Termin steht dann auch im Kalender. Ohne Termin geht es auch.')),
      schritt('erledigt', zu ? 'fertig' : 'offen', zu ? String(v.erledigt_am ?? '').slice(0, 10) || null : null, du(null, { faellig: termin?.datum ?? null })),
    ];
  }
  const ablaufVon = (v, teile = null) => (machenSelbst(v) ? schritteSelbst(v) : schritteVon(v, teile ?? teileVon(v.id)));

  // Over to a firm: the owners' own date leaves the calendar.
  function zurFirma(v) {
    if (v.selbst_termin_id) db.prepare('DELETE FROM termine WHERE id = ?').run(v.selbst_termin_id);
    db.prepare('UPDATE vorgaenge SET selbst = 0, selbst_termin_id = NULL WHERE id = ?').run(v.id);
  }
  const naechsterVon = (schritte) => schritte.find((s) => s.stand === 'offen')?.schluessel ?? null;
  const teileVon = (vorgangId) => ({ angebote: postenVon(vorgangId, 'angebot'), auftraege: postenVon(vorgangId, 'auftrag'), rechnungen: rechnungenVon(vorgangId), briefe: briefeVon(vorgangId) });

  function akte(vorgangId) {
    const v = vorgang(vorgangId);
    if (!ARTEN.includes(v.kategorie)) return null;
    const objekt = get('SELECT id, bezeichnung, art, wertgrenze_ct, iban FROM objekte WHERE id = ?', v.objekt_id) ?? null;
    const teile = teileVon(vorgangId);
    const { angebote, auftraege, rechnungen, briefe } = teile;
    const echte = rechnungen.filter((r) => r.typ === 'Rechnung');
    const zu = v.status === 'erledigt';
    const schritte = ablaufVon(v, teile), termin = eigenerTermin(v);
    const hinweise = [];
    const diff = abweichung(auftraege, rechnungen);
    if (diff?.differenz_ct > 0 && !zu) hinweise.push({ art: 'abweichung', text: abweichungText(diff) });
    const summeAuftrag = auftraege.reduce((s, a) => s + (a.betrag_ct ?? 0), 0);
    if (objekt?.art === 'weg' && objekt.wertgrenze_ct != null && summeAuftrag > objekt.wertgrenze_ct)
      hinweise.push({ art: 'wertgrenze', text: `Beauftragt sind ${euro(summeAuftrag)}. Ohne eigenen Beschluss darf die Verwaltung laut Eintrag am Haus bis ${euro(objekt.wertgrenze_ct)} beauftragen (§ 27 Abs. 2 WEG). Bitte prüfen, ob ein Beschluss nötig ist.` });
    const firmen = new Map([...auftraege.map((a) => [a.person_id, a.firma ?? a.firma_name]), ...echte.map((r) => [r.person_id, r.absender])].map(([id, f]) => [id ?? norm(f), [id, f]]));
    const gesehen = new Set();
    for (const [id, f] of firmen.values()) {
      const b = bauabzug(v, id, f);
      if (!b || gesehen.has(norm(f))) continue;
      gesehen.add(norm(f));
      hinweise.push({ art: 'bauabzug', person_id: b.person_id, text: `${f}: Rechnungen und offene Aufträge ${b.jahr} zusammen ${euro(b.summe_ct)}. Bei Bauleistungen über ${euro(b.grenze_ct)} im Jahr sind 15 % einzubehalten und ans Finanzamt der Firma abzuführen, `
        + `außer es liegt eine gültige Freistellungsbescheinigung vor (§ 48 EStG)${b.abgelaufen ? `; die hinterlegte galt bis ${b.abgelaufen.split('-').reverse().join('.')}` : ''}. Im Zweifel den Steuerberater fragen.` });
    }
    const fall = get(`SELECT f.*, v.art AS police_art, v.gesellschaft, v.police, v.selbstbehalt_ct FROM schadenfaelle f LEFT JOIN versicherungen v ON v.id = f.versicherung_id WHERE f.vorgang_id = ?`, vorgangId);
    if (fall) fall.eingereicht = JSON.parse(fall.eingereicht);
    if (fall && !fall.gemeldet_am) hinweise.push({ art: 'versicherung', text: 'Der Versicherung noch nicht gemeldet. Nach § 30 VVG ist der Versicherungsfall unverzüglich anzuzeigen, sobald man davon weiß.' });
    // Whom to inform: the tenant (or owner) of the unit today; the person of the task decides between several.
    const heute = ortszeit.heute();
    const bewohner = (typ) => get(`SELECT x.id, '${typ}' AS typ, x.person_id, ${PERSON_NAME} AS name FROM ${typ === 'miete' ? 'mietverhaeltnisse' : 'eigentum'} x JOIN einheiten e ON e.id = x.einheit_id JOIN personen p ON p.id = x.person_id
      WHERE ((?1 IS NOT NULL AND x.einheit_id = ?1) OR (?1 IS NULL AND x.person_id = ?2 AND e.objekt_id = ?3)) AND x.beginn <= ?4 AND (x.ende IS NULL OR x.ende >= ?4) ORDER BY x.person_id = ?2 DESC, x.id DESC LIMIT 1`,
    v.einheit_id, v.person_id, v.objekt_id, heute);
    return {
      vorgang_id: v.id, objekt, einheit: get('SELECT bezeichnung FROM einheiten WHERE id = ?', v.einheit_id)?.bezeichnung ?? null, beschreibung: v.beschreibung || v.titel, gemeldet: String(v.erstellt ?? '').slice(0, 10),
      selbst: machenSelbst(v), planung: { termin_datum: termin?.datum ?? null, termin_uhrzeit: termin?.uhrzeit ?? null, wer: v.selbst_wer ?? null, minuten: v.selbst_min ?? null },
      schritte, naechster: naechsterVon(schritte), angebote, auftraege, rechnungen, abweichung: diff, hinweise, fall,
      policen: v.objekt_id ? all('SELECT id, art, gesellschaft, police, selbstbehalt_ct FROM versicherungen WHERE objekt_id = ? ORDER BY art', v.objekt_id) : [],
      mieter: bewohner('miete') ?? bewohner('weg') ?? null,
      briefe,
      // Papers of the house that may belong here: quotes and invoices without a task, those of this contractor first.
      belege: v.objekt_id ? all(`SELECT id, titel, typ, absender, person_id, betrag_ct, datum FROM dokumente WHERE objekt_id = ? AND vorgang_id IS NULL AND typ IN ('Rechnung', 'Gutschrift', 'Angebot') AND status <> 'papierkorb'
        AND coalesce(datum, substr(erfasst, 1, 10)) >= date(?, '-60 days') ORDER BY coalesce(datum, erfasst) DESC LIMIT 60`, v.objekt_id, String(v.erstellt ?? heute).slice(0, 10))
        .map((d) => ({ ...d, passt: auftraege.concat(angebote).some((a) => (a.person_id && a.person_id === d.person_id) || (norm(d.absender) && norm(a.firma_name) === norm(d.absender))) }))
        .sort((a, b) => b.passt - a.passt) : [],
      angebotsbelege: all(`SELECT d.id, d.titel, d.absender, d.person_id, d.betrag_ct, d.datum FROM dokumente d WHERE d.vorgang_id = ? AND d.typ = 'Angebot' AND d.status <> 'papierkorb'
        AND NOT EXISTS (SELECT 1 FROM vorgangsposten x WHERE x.dokument_id = d.id)`, vorgangId),
    };
  }

  // The next step of every open repair of a house, for the list of running work (E-31).
  const offeneSchaeden = (objektId) => all(`SELECT * FROM vorgaenge WHERE objekt_id = ? AND kategorie IN (${ARTEN.map(() => '?').join(', ')}) AND status <> 'erledigt' ORDER BY id`, objektId, ...ARTEN)
    .map((v) => { const schritte = ablaufVon(v); return { vorgang: v, schritte, naechster: schritte.find((s) => s.schluessel === naechsterVon(schritte)) ?? null }; });

  return {
    offeneSchaeden,
    schadensakte: (vorgangId) => akte(vorgangId),

    // The owners do it themselves, or a firm (E-33). With a quote or an order it stays with the firm.
    schadenSelbst: (vorgangId, selbst) => tx(() => {
      const v = vorgang(vorgangId);
      if (!ARTEN.includes(v.kategorie)) throw new Error('Das gibt es nur bei Aufgaben der Art „Reparatur“.');
      if (selbst && hatPosten(v.id)) throw new Error('Hier gibt es schon ein Angebot oder einen Auftrag. Lösche das zuerst.');
      const vorher = machenSelbst(v);
      if (selbst) db.prepare('UPDATE vorgaenge SET selbst = 1 WHERE id = ?').run(v.id); else zurFirma(v);
      if (vorher !== !!selbst) eintrag(v.id, 'status', selbst ? 'Wir machen es selbst' : 'Eine Firma macht es');
    }),

    // Their own date, who does it and how long it took; only what is given changes. The time is a note, nothing is booked.
    schadenPlanung: (vorgangId, x) => tx(() => {
      const v = vorgang(vorgangId);
      if (!ARTEN.includes(v.kategorie) || !machenSelbst(v)) throw new Error('Diese Reparatur macht eine Firma. Stelle sie zuerst auf „Wir machen es selbst“.');
      if ('minuten' in x && x.minuten != null && !(Number.isInteger(x.minuten) && x.minuten >= 0 && x.minuten <= STUNDEN_MAX * 60)) throw new Error('Bitte die Stunden als Zahl von 0 bis 1.000 angeben.');
      const wer = 'wer' in x ? String(x.wer ?? '').trim().slice(0, 200) || null : v.selbst_wer;
      const alt = eigenerTermin(v);
      const datum = 'termin_datum' in x ? x.termin_datum || null : alt?.datum ?? null, uhrzeit = 'termin_uhrzeit' in x ? x.termin_uhrzeit || null : alt?.uhrzeit ?? null;
      const titel = `${wer ?? 'Reparatur'}: ${v.titel}`.slice(0, 200);
      let termin = alt?.id ?? null;
      if (datum) {
        tagPruefen(datum, 'Termin');
        if (termin) db.prepare('UPDATE termine SET datum = ?, uhrzeit = ?, titel = ? WHERE id = ?').run(datum, uhrzeit, titel, termin);
        else termin = Number(db.prepare('INSERT INTO termine (objekt_id, projekt_id, vorgang_id, titel, datum, uhrzeit) VALUES (?, ?, ?, ?, ?, ?)').run(v.objekt_id, v.projekt_id, v.id, titel, datum, uhrzeit).lastInsertRowid);
      } else if (termin) { db.prepare('DELETE FROM termine WHERE id = ?').run(termin); termin = null; }
      db.prepare('UPDATE vorgaenge SET selbst_wer = ?, selbst_min = ?, selbst_termin_id = ? WHERE id = ?').run(wer, 'minuten' in x ? x.minuten : v.selbst_min, termin, v.id);
    }),

    // More invoiced than ordered: the question before booking and before the transfer file; null when all is well.
    rechnungAbweichung: (dokumentId) => {
      wl.zugriff('dokument', dokumentId);
      const d = get('SELECT vorgang_id, typ, titel FROM dokumente WHERE id = ?', dokumentId);
      if (!d?.vorgang_id || d.typ !== 'Rechnung') return null;
      const a = abweichung(postenVon(d.vorgang_id, 'auftrag'), rechnungenVon(d.vorgang_id));
      return a?.differenz_ct > 0 ? { ...a, text: `„${d.titel}“ liegt über dem Auftrag. ${abweichungText(a)}` } : null;
    },

    // A quote or an order. termin/uhrzeit: when the craftsman comes, kept as an appointment in the calendar.
    schadenPosten: (vorgangId, x) => tx(() => {
      const v = vorgang(vorgangId);
      if (!ARTEN.includes(v.kategorie)) throw new Error('Angebote und Aufträge gibt es nur bei Aufgaben der Art „Reparatur“.');
      const alt = x.id ? posten(x.id) : null;
      if (alt && alt.vorgang_id !== v.id) throw new Error('Dieser Eintrag gehört zu einer anderen Aufgabe.');
      const art = alt?.art ?? x.art;
      if (!['angebot', 'auftrag'].includes(art)) throw new Error('Unbekannte Art.');
      const firma = String(x.firma ?? '').trim() || null;
      if (!firma && !x.person_id) throw new Error('Bitte die Firma angeben.');
      if (x.betrag_ct != null) { betragPruefen(x.betrag_ct); if (x.betrag_ct < 0) throw new Error('Bitte einen Betrag von 0 € oder mehr angeben.'); }
      if (art === 'angebot' && x.betrag_ct == null) throw new Error('Bitte den Betrag des Angebots angeben.');
      const datum = x.datum || ortszeit.heute();
      tagPruefen(datum, 'Datum');
      if (!alt) zurFirma(v);
      if (x.dokument_id) {
        wl.gleich(['vorgang', v.id], ['dokument', x.dokument_id]);
        db.prepare('UPDATE dokumente SET vorgang_id = ? WHERE id = ? AND vorgang_id IS NULL').run(v.id, x.dokument_id);
      }
      const name = firma ?? get(`SELECT ${PERSON_NAME} AS n FROM personen p WHERE p.id = ?`, x.person_id)?.n;
      let termin = alt?.termin_id && get('SELECT 1 FROM termine WHERE id = ?', alt.termin_id) ? alt.termin_id : null;
      if (x.termin_datum) {
        tagPruefen(x.termin_datum, 'Termin');
        const titel = `${name}: ${v.titel}`.slice(0, 200);
        if (termin) db.prepare('UPDATE termine SET datum = ?, uhrzeit = ?, titel = ? WHERE id = ?').run(x.termin_datum, x.termin_uhrzeit || null, titel, termin);
        else termin = Number(db.prepare('INSERT INTO termine (objekt_id, projekt_id, vorgang_id, titel, datum, uhrzeit) VALUES (?, ?, ?, ?, ?, ?)').run(v.objekt_id, v.projekt_id, v.id, titel, x.termin_datum, x.termin_uhrzeit || null).lastInsertRowid);
      } else if (termin) { db.prepare('DELETE FROM termine WHERE id = ?').run(termin); termin = null; }
      const werte = [datum, x.person_id || null, firma, String(x.titel ?? '').trim() || v.titel, x.betrag_ct ?? null, String(x.notiz ?? '').trim() || null, x.dokument_id ?? alt?.dokument_id ?? null, termin];
      if (alt) {
        db.prepare('UPDATE vorgangsposten SET datum = ?, person_id = ?, firma = ?, titel = ?, betrag_ct = ?, notiz = ?, dokument_id = ?, termin_id = ? WHERE id = ?').run(...werte, alt.id);
        return alt.id;
      }
      const id = Number(db.prepare(`INSERT INTO vorgangsposten (datum, person_id, firma, titel, betrag_ct, notiz, dokument_id, termin_id, vorgang_id, art, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'offen')`)
        .run(...werte, v.id, art).lastInsertRowid);
      if (art === 'auftrag') eintrag(v.id, 'auftrag', `Auftrag an ${name}${x.betrag_ct != null ? ` über ${euro(x.betrag_ct)}` : ' nach Aufwand'}`);
      return id;
    }),

    // Accepting a quote makes the order; the other open quotes are declined. The firms hear nothing by that.
    schadenAngebotAnnehmen: (id) => tx(() => {
      const a = posten(id);
      if (a.art !== 'angebot') throw new Error('Das ist kein Angebot (mehr).');
      if (get(`SELECT 1 FROM vorgangsposten WHERE vorgang_id = ? AND art = 'angebot' AND status = 'angenommen'`, a.vorgang_id)) throw new Error('Es ist schon ein Angebot angenommen. Lösche zuerst den Auftrag daraus.');
      const neu = Number(db.prepare(`INSERT INTO vorgangsposten (vorgang_id, art, status, datum, person_id, firma, titel, betrag_ct, notiz, angebot_id, dokument_id) VALUES (?, 'auftrag', 'offen', ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(a.vorgang_id, ortszeit.heute(), a.person_id, a.firma, a.titel, a.betrag_ct, a.notiz, a.id, a.dokument_id).lastInsertRowid);
      db.prepare(`UPDATE vorgangsposten SET status = CASE WHEN id = ?1 THEN 'angenommen' ELSE 'abgelehnt' END WHERE vorgang_id = ?2 AND art = 'angebot' AND (id = ?1 OR status = 'offen')`).run(a.id, a.vorgang_id);
      const name = a.firma ?? get(`SELECT ${PERSON_NAME} AS n FROM personen p WHERE p.id = ?`, a.person_id)?.n;
      eintrag(a.vorgang_id, 'auftrag', `Angebot von ${name} über ${euro(a.betrag_ct)} angenommen`);
      return neu;
    }),

    // Work done on this day; without a day it is open again.
    schadenErledigt: (id, datum = ortszeit.heute()) => tx(() => {
      const a = posten(id);
      if (a.art !== 'auftrag') throw new Error('Nur ein Auftrag kann erledigt sein.');
      if (datum) tagPruefen(datum, 'Datum');
      db.prepare('UPDATE vorgangsposten SET erledigt_am = ? WHERE id = ?').run(datum || null, id);
    }),

    // Deleting the order of an accepted quote opens the quotes again.
    schadenPostenLoeschen: (id) => tx(() => {
      const p = posten(id);
      if (p.art === 'angebot' && p.status === 'angenommen') throw new Error('Aus diesem Angebot ist ein Auftrag geworden. Lösche zuerst den Auftrag.');
      db.prepare('DELETE FROM vorgangsposten WHERE id = ?').run(id);
      if (p.termin_id) db.prepare('DELETE FROM termine WHERE id = ?').run(p.termin_id);
      if (p.angebot_id) db.prepare(`UPDATE vorgangsposten SET status = 'offen' WHERE vorgang_id = ? AND art = 'angebot'`).run(p.vorgang_id);
    }),

    // A document of the same house joins the task (dazu false: leaves it).
    schadenBeleg: (vorgangId, dokumentId, dazu = true) => tx(() => {
      const v = vorgang(vorgangId);
      wl.zugriff('dokument', dokumentId);
      wl.gleich(['vorgang', v.id], ['dokument', dokumentId]);
      const d = get('SELECT vorgang_id FROM dokumente WHERE id = ?', dokumentId);
      if (!d) throw new Error('Dokument nicht gefunden');
      if (dazu && d.vorgang_id && d.vorgang_id !== v.id) throw new Error('Dieses Dokument gehört schon zu einer anderen Aufgabe.');
      db.prepare('UPDATE dokumente SET vorgang_id = ? WHERE id = ?').run(dazu ? v.id : null, dokumentId);
    }),

    // Open repairs a document of this house may belong to; passt: the contractor of an order or quote there.
    schadenFuerDokument: (dokumentId, objektId = null) => {
      wl.zugriff('dokument', dokumentId);
      const d = get('SELECT objekt_id, person_id, absender, vorgang_id FROM dokumente WHERE id = ?', dokumentId);
      const haus = objektId || d?.objekt_id;
      if (!haus) return [];
      wl.zugriff('objekt', haus);
      return all(`SELECT v.id, v.titel, v.status FROM vorgaenge v WHERE v.objekt_id = ? AND ((v.kategorie IN (${ARTEN.map(() => '?').join(',')}) AND v.status <> 'erledigt') OR v.id = ?) ORDER BY v.id DESC`, haus, ...ARTEN, d.vorgang_id ?? null)
        .map((v) => ({ ...v, passt: all(`SELECT v.person_id, coalesce(v.firma, ${PERSON_NAME}) AS name FROM vorgangsposten v LEFT JOIN personen p ON p.id = v.person_id WHERE v.vorgang_id = ?`, v.id)
          .some((a) => (a.person_id && a.person_id === d.person_id) || (norm(d.absender) && norm(a.name) === norm(d.absender))) }))
        .sort((a, b) => b.passt - a.passt);
    },

    // The insurance side: null removes it. eingereicht: the invoices handed in. The reimbursement is only noted; it is booked
    // from the bank statement like any other payment.
    schadenVersicherung: (vorgangId, x) => tx(() => {
      const v = vorgang(vorgangId);
      if (!x) { db.prepare('DELETE FROM schadenfaelle WHERE vorgang_id = ?').run(v.id); return; }
      if (x.versicherung_id && get('SELECT objekt_id FROM versicherungen WHERE id = ?', x.versicherung_id)?.objekt_id !== v.objekt_id) throw new Error('Diese Versicherung gehört zu einem anderen Haus.');
      if (x.erstattet_ct != null) { betragPruefen(x.erstattet_ct); if (x.erstattet_ct < 0) throw new Error('Bitte einen Betrag von 0 € oder mehr angeben.'); }
      for (const [k, n] of [['schadentag', 'Schadentag'], ['gemeldet_am', 'Meldedatum'], ['erstattet_am', 'Datum der Erstattung']]) if (x[k]) tagPruefen(x[k], n);
      const alt = get('SELECT * FROM schadenfaelle WHERE vorgang_id = ?', v.id);
      const w = { ...(alt ? { ...alt, eingereicht: JSON.parse(alt.eingereicht) } : { eingereicht: [] }), ...x };
      const rechnungen = new Set(rechnungenVon(v.id).map((r) => r.id));
      db.prepare(`INSERT INTO schadenfaelle (vorgang_id, versicherung_id, schadentag, gemeldet_am, schadennummer, eingereicht, erstattet_ct, erstattet_am, notiz) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (vorgang_id) DO UPDATE SET versicherung_id = excluded.versicherung_id, schadentag = excluded.schadentag, gemeldet_am = excluded.gemeldet_am, schadennummer = excluded.schadennummer,
          eingereicht = excluded.eingereicht, erstattet_ct = excluded.erstattet_ct, erstattet_am = excluded.erstattet_am, notiz = excluded.notiz`)
        .run(v.id, w.versicherung_id || null, w.schadentag || null, w.gemeldet_am || null, String(w.schadennummer ?? '').trim() || null, JSON.stringify((w.eingereicht ?? []).filter((id) => rechnungen.has(id))),
          w.erstattet_ct ?? null, w.erstattet_am || null, String(w.notiz ?? '').trim() || null);
      if (w.gemeldet_am && !alt?.gemeldet_am) eintrag(v.id, 'notiz', `Der Versicherung gemeldet am ${w.gemeldet_am.split('-').reverse().join('.')}`);
    }),
  };
};
