const { extname } = require('node:path');
const ortszeit = require('./zeit.cjs');
const belege = require('./belege.cjs');
const brief = require('./briefart.cjs');
const felder = require('./felder.cjs');
const lernstelle = require('./lernstelle.cjs');
const { vomGeraet, titelVorschlag } = require('./titel.cjs');
const einordnung = require('./einordnung.cjs');
const ablauf = require('./ablauf.cjs');
const neulesen = require('./neulesen.cjs');
const sammelablage = require('./sammelablage.cjs');
const { fundstellen } = require('./fundstellen.cjs');
const { OFFICE } = require('./office.cjs');
const { ALT } = require('./altoffice.cjs');
const LESESTAND = 3;
const { stammdatenLesen } = require('./stammdatenlesen.cjs');
const { ZAHLWEG, AUSZUG_AM, UEBERWEISUNG_AM, GILT } = require('./zahlweg.cjs');
const { textAusLayout, wirr } = require('./textlage.cjs');
const { KW, objektSql, zeileSql, dokumentOhne, weltVonArt } = require('./welt.cjs');
// Documents of the world being worked in (electron/welt.cjs): by project, else house, else the world they were sorted to.
const IN_WELT = (a) => zeileSql(a, dokumentOhne(a));
// Document archive: inbox, recognised fields, full-text index and the global search.
// Used by the app and by the Claude Desktop connection (MCP), so it only touches the database.

// Folds umlauts and case so "Müller", "Mueller" and "muller" find each other.
const norm = (s) => String(s ?? '').toLowerCase()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .normalize('NFKD').replace(/[̀-ͯ]/g, '');

// Every search word must occur, each as a prefix: "heiz wart" finds "Heizungswartung" only if both are present.
const ftsAbfrage = (q) => norm(q).split(/[^a-z0-9@.]+/).filter((w) => w.length > 1).map((w) => `"${w.replace(/"/g, '')}"*`).join(' AND ');

const TYPEN = ['Rechnung', 'Gutschrift', 'Mahnung', 'Mietvertrag', 'Vertrag', 'Bescheid', 'Abrechnung', 'Kontoauszug', 'Angebot',
  'Protokoll', 'Schriftverkehr', ...brief.BRIEFARTEN, 'Zählerablesung', 'Versicherung', 'Plan / Grundriss', 'Genehmigung', 'Foto', 'Sonstiges'];
// Kept in the recycle bin until deleted by hand: contracts, notices of assessment and notices of termination.
const AUFBEWAHREN = ['Mietvertrag', 'Vertrag', 'Bescheid', 'Kündigung', 'Genehmigung'];

const betragAus = (s) => Math.round(Number(s.replace(/\./g, '').replace(',', '.')) * 100);

// Rule-based field extraction for when no AI is involved: amounts, dates, IBAN, invoice number, type.
// eigene: own names (manager) whose lines say nothing about the sender; brief: what kind of letter (briefart.cjs).
function felderErkennen(text, eigene = [], eigeneIbans = []) {
  const t = text.replace(/ /g, ' ');
  const f = {};
  const iban = [...t.matchAll(/\b([A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,3})?)\b/g)].map((m) => m[1].replace(/\s/g, '')).find((x) => !eigeneIbans.includes(x));
  if (iban) f.iban = iban;
  // Amounts and numbers by the words beside them (felder.cjs), labels above their values set beside them first.
  const zeilenB = felder.beschriftet(t), haupt = felder.hauptbetrag(zeilenB);
  if (haupt) { f.betrag_ct = haupt.ct; f.gesamt = ['zahlen', 'summe'].includes(haupt.rolle); }
  const art = brief.briefart(t, eigene);
  const istBrief = brief.BRIEFARTEN.includes(art?.art);
  f.datum = brief.briefdatum(zeilenB.join('\n')) ?? (istBrief ? undefined : brief.daten(t).find((x) => !x.zeitraum)?.iso);
  if (f.datum === undefined) delete f.datum;
  // A notice has no deadline of its own: the day it takes effect is noted apart (gelesen.zum).
  const frist = art?.art === 'Kündigung' ? null : brief.frist(zeilenB.join('\n'), f.datum ?? null, istBrief, art?.art !== 'Angebot');
  if (frist) f.faellig = frist.iso;
  // What a tenant writes names amounts, but none to be paid from here.
  if (brief.MIETERPOST.includes(art?.art) && haupt?.rolle !== 'summe') delete f.betrag_ct;
  f.brief = { ...(art ?? { art: null }), ...(frist && !frist.sicher ? { frist_wort: frist.wort } : {}), zum: brief.wirkung(t, art?.art) };
  const n = norm(t);
  // Papers without a clear heading: single words decide – but not in a letter written in the first person.
  const ich = /\bich\b/.test(n);
  f.typ = art?.art ?? (/mietvertrag/.test(n) && /mietsache|mietzeit|§/.test(n) ? 'Mietvertrag'
    : ich ? null
      : /mahnung|zahlungserinnerung/.test(n) ? 'Mahnung'
        : /gutschrift/.test(n) ? 'Gutschrift'
          : /bescheid|finanzamt|grundsteuer/.test(n) ? 'Bescheid'
            : /(?<!ab)rechnung|invoice/.test(n) ? 'Rechnung'
              : /angebot|kostenvoranschlag/.test(n) ? 'Angebot'
                : /abrechnung/.test(n) ? 'Abrechnung'
                  : /kontoauszug/.test(n) ? 'Kontoauszug'
                    : /protokoll|niederschrift/.test(n) ? 'Protokoll'
                      : /police|versicherungsschein/.test(n) ? 'Versicherung'
                        : null);
  const nummer = felder.rechnungsnummer(zeilenB, f.typ);
  if (nummer) f.rechnungsnr = nummer;
  // What does not add up, per field: shown beside it (fundstellen.cjs).
  const andere = haupt && RECHNUNGSTYPEN.includes(f.typ) ? felder.andereSumme(zeilenB, haupt.ct) : null;
  f.pruef = { ...(andere ? { betrag: `Netto und Steuer ergeben ${(andere / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 })} €` } : haupt?.rolle === 'guthaben' && f.betrag_ct ? { betrag: 'Ein Guthaben, kein Betrag zum Zahlen' } : {}) };
  // The sender is usually in the first non-empty lines.
  const zeilen = t.split(/\n/).map((z) => z.trim()).filter((z) => z.length > 2 && !/^\d+$/.test(z));
  if (zeilen.length) f.absender = zeilen.find((z) => /gmbh|ag\b|kg\b|e\.k\.|stadtwerke|werke|amt|versicherung|bank|gbr|ohg|ug\b/i.test(z)) ?? zeilen[0];
  if (f.absender) f.absender = f.absender.slice(0, 80);
  return f;
}

// A lease, a deed or a policy is no invoice: its largest amount is nothing to pay, its first line not the sender (F-154).
// Only what such a paper really says is taken, by its own rules; ohneSteller: no sender's letterhead is looked for.
const KEINE_UNTERLAGE = ['Rechnung', 'Gutschrift', 'Mahnung', 'Angebot', 'Abrechnung', 'Kontoauszug', 'Bescheid', 'Protokoll', ...brief.BRIEFARTEN];
function unterlageErkennen(text, f, gesetzt, layout) {
  // „Versicherungsschein“ alone in a line is the heading of one, whatever damages its text speaks of.
  if (!gesetzt && /^\s*versicherungs(?:schein|police)\s*$/im.test(text.slice(0, 1500))) f.typ = 'Versicherung';
  const typ = gesetzt ?? f.typ;
  if (KEINE_UNTERLAGE.includes(typ)) return false;
  const x = stammdatenLesen(textAusLayout(text, layout), null, typ), sicher = (k) => (x.felder[k]?.sicher ? x.felder[k].wert : undefined);
  const lesbar = { mietvertrag: {}, kauf: { betrag_ct: sicher('kaufpreis_ct') }, darlehen: { absender: sicher('bank'), rechnungsnr: sicher('vertragsnr') },
    versicherung: { absender: sicher('gesellschaft'), rechnungsnr: sicher('police'), betrag_ct: sicher('beitrag_ct'), faellig: sicher('faellig') } }[x.art];
  if (!lesbar) return false;
  // A bill for the premium says itself what is to be paid and when.
  const beitrag = x.art === 'versicherung' && /beitragsrechnung/i.test(text) && f.gesamt ? { betrag_ct: f.betrag_ct, ...(f.faellig ? { faellig: f.faellig } : {}) } : {};
  for (const k of ['betrag_ct', 'faellig', 'absender', 'rechnungsnr', 'iban']) delete f[k];
  Object.assign(f, Object.fromEntries(Object.entries(lesbar).filter(([, v]) => v !== undefined)), beitrag);
  f.typ ??= { mietvertrag: 'Mietvertrag', versicherung: 'Versicherung' }[x.art] ?? 'Vertrag';
  return true;
}

const json = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const RECHNUNGSTYPEN = ['Rechnung', 'Gutschrift', 'Mahnung', 'Angebot'];
// A company name without legal form and punctuation, for finding the same contact again ("Müller GmbH" = "Müller").
const kern = (s) => norm(s).replace(/\b(?:gmbh(?:\s*&\s*co\.?\s*kg)?|ug|ag|kg|ohg|gbr|e\.?\s?k\.?|e\.?\s?kfm\.?|e\.?\s?v\.?|mbh|partg(?:mbb)?|ltd\.?|se|haftungsbeschraenkt)(?![a-z])/g, '').replace(/[^a-z0-9]/g, '');
// SQL: document x is the same invoice as document d.
const GLEICHE_RECHNUNG = (x, d) => `${x}.id <> ${d}.id AND ${x}.status <> 'papierkorb' AND ${x}.rechnungsnr IS NOT NULL AND ${d}.rechnungsnr IS NOT NULL
  AND lower(replace(${x}.rechnungsnr, ' ', '')) = lower(replace(${d}.rechnungsnr, ' ', '')) AND coalesce(${x}.betrag_ct, -1) = coalesce(${d}.betrag_ct, -1)
  AND (${x}.datum IS NULL OR ${d}.datum IS NULL OR ${x}.datum = ${d}.datum)
  AND (coalesce(${x}.absender, '') = coalesce(${d}.absender, '') OR (${x}.person_id IS NOT NULL AND ${x}.person_id = ${d}.person_id)
    OR (json_extract(${x}.steller, '$.ust_id') IS NOT NULL AND json_extract(${x}.steller, '$.ust_id') = json_extract(${d}.steller, '$.ust_id')))`;
// SQL: document x is probably the same invoice as d although the exact match fails – no or a misread invoice number:
// same sender and amount, dated within seven days, and not two different invoice numbers.
const AEHNLICHE_RECHNUNG = (x, d) => `${x}.id <> ${d}.id AND ${x}.status <> 'papierkorb' AND ${x}.typ = ${d}.typ AND ${x}.betrag_ct IS NOT NULL AND ${x}.betrag_ct = ${d}.betrag_ct
  AND ${x}.datum IS NOT NULL AND ${d}.datum IS NOT NULL AND abs(julianday(${x}.datum) - julianday(${d}.datum)) <= 7
  AND NOT (${x}.rechnungsnr IS NOT NULL AND ${d}.rechnungsnr IS NOT NULL AND lower(replace(${x}.rechnungsnr, ' ', '')) <> lower(replace(${d}.rechnungsnr, ' ', '')))
  AND (lower(coalesce(${x}.absender, '#')) = lower(coalesce(${d}.absender, '##')) OR (${x}.person_id IS NOT NULL AND ${x}.person_id = ${d}.person_id)
    OR (json_extract(${x}.steller, '$.ust_id') IS NOT NULL AND json_extract(${x}.steller, '$.ust_id') = json_extract(${d}.steller, '$.ust_id')))`;
const PAPIERKORB_TAGE = 30;
const mitJson = (d) => d && { ...d, steller: json(d.steller), steuer: json(d.steuer), positionen: json(d.positionen), layout: json(d.layout), mail: json(d.mail), gelesen: json(d.gelesen) };

// Words beside an address: the house itself, or whoever owns, buys or pays for it.
const HAUS_WORT = /mietobjekt|mietsache|mietraeume|\bobjekt|liegenschaft|grundstueck|grundbesitz|verbrauchsstelle|lieferstelle|abnahmestelle|messstelle|leistungsort|ausfuehrungsort|einbauort|einsatzort|bauvorhaben|\bbv\b|anwesen|gebaeude|belegen|gelegen|stellplatz|wohnung|versicherungsort|risikoort|arbeiten (?:in|im|am)/;
const INHABER_WORT = /vermieter|eigentuemer|kaeufer|verkaeufer|wohnhaft|auftraggeber|darlehensnehmer|versicherungsnehmer|rechnungsempfaenger|kunde\b/;

module.exports = function archiv({ db, all, get, tx, PERSON_NAME, wl }) {
  // Our own names and addresses (manager, objects, tenants and owners): never taken for the sender of a letter.
  function eigene() {
    const e = Object.fromEntries(all(`SELECT schluessel, wert FROM einstellungen WHERE schluessel LIKE 'verwalter_%'`).map((r) => [r.schluessel, r.wert]));
    const leute = all(`SELECT DISTINCT p.vorname, p.nachname, p.firma, p.strasse, p.plz, p.ort, p.email, p.iban FROM personen p
      WHERE p.id IN (SELECT person_id FROM mietverhaeltnisse UNION SELECT person2_id FROM mietverhaeltnisse UNION SELECT person_id FROM rollen)`);
    const objekte = all('SELECT bezeichnung, strasse, plz, ort, iban FROM objekte');
    return {
      namen: [e.verwalter_name, ...leute.flatMap((p) => [`${p.vorname ?? ''} ${p.nachname ?? ''}`.trim(), p.firma])].filter((x) => x && x.length > 3),
      adressen: [[e.verwalter_strasse, e.verwalter_plz, e.verwalter_ort], ...objekte.map((o) => [o.strasse, o.plz, o.ort]), ...leute.map((p) => [p.strasse, p.plz, p.ort])]
        .filter((a) => a[0]).map((a) => a.filter(Boolean).join(' ')),
      emails: [e.verwalter_email, ...leute.map((p) => p.email)].filter(Boolean),
      ibans: [e.verwalter_iban, ...objekte.map((o) => o.iban)].filter(Boolean),
      ust_ids: [e.verwalter_ustid].filter(Boolean),
      steuernummern: [e.verwalter_steuernr].filter(Boolean),
    };
  }

  // What was learnt about a sender before beats the guess from the text: the company name of the matching contact, else
  // the name on the newest filed document with the same VAT id, IBAN or e-mail (as corrected there).
  function gelernt(st, dokId) {
    if (!st) return st;
    const kontakt = kontaktFinden(st);
    const p = kontakt ? get('SELECT firma, strasse, plz, ort FROM personen WHERE id = ?', kontakt) : null;
    if (p?.firma) {
      const { name_unsicher, ...rest } = st;
      return { ...rest, name: p.firma, ...(!st.plz && p.plz ? { strasse: p.strasse, plz: p.plz, ort: p.ort } : {}) };
    }
    for (const [k, v] of [['ust_id', st.ust_id], ['iban', st.iban], ['email', st.email]]) {
      if (!v) continue;
      const frueher = get(`SELECT json_extract(steller, '$.name') AS name FROM dokumente WHERE id <> ? AND status = 'abgelegt' AND steller IS NOT NULL
        AND json_extract(steller, '$.${k}') = ? AND json_extract(steller, '$.name') IS NOT NULL ORDER BY coalesce(geaendert_am, '') DESC, id DESC LIMIT 1`, dokId, v);
      if (frueher?.name) {
        const { name_unsicher, ...rest } = st;
        return { ...rest, name: frueher.name };
      }
    }
    return st;
  }

  // The house within maxM metres of a position (its location saved once on the spot, "Standort hier speichern").
  function objektBeiStandort(lat, lon, maxM = 150, welt = null) {
    const r = (x) => (x * Math.PI) / 180;
    const abstand = (o) => 2 * 6371000 * Math.asin(Math.sqrt(Math.sin(r(o.breite - lat) / 2) ** 2 + Math.cos(r(lat)) * Math.cos(r(o.breite)) * Math.sin(r(o.laenge - lon) / 2) ** 2));
    // Only houses of the world being worked in: a photo near a house of the other world goes to the inbox. The analysis
    // runs in the background without a world, so there the document's own world is passed in (F-059).
    const nurWelt = welt === 'weg' ? `art IN ('weg', 'gemischt')` : welt === 'privat' ? `art IN ('miete', 'gemischt')` : objektSql('id');
    return all(`SELECT id, bezeichnung, breite, laenge FROM objekte WHERE breite IS NOT NULL AND laenge IS NOT NULL AND ${nurWelt}`)
      .map((o) => ({ ...o, m: abstand(o) })).filter((o) => o.m <= maxM).sort((a, b) => a.m - b.m)[0] ?? null;
  }

  // The contact behind a sender: by VAT id, IBAN, e-mail, then company name.
  function kontaktFinden(st) {
    if (!st) return null;
    const ohne = (x) => String(x ?? '').replace(/\s/g, '').toUpperCase();
    const p = (st.ust_id && get(`SELECT id FROM personen WHERE upper(replace(ust_id, ' ', '')) = ?`, ohne(st.ust_id)))
      || (st.iban && get(`SELECT id FROM personen WHERE upper(replace(iban, ' ', '')) = ?`, ohne(st.iban)))
      || (st.email && get('SELECT id FROM personen WHERE lower(email) = ?', String(st.email).toLowerCase()))
      || (st.name && kern(st.name).length >= 4 && all(`SELECT id, firma FROM personen WHERE firma IS NOT NULL AND firma <> ''`).find((x) => kern(x.firma) === kern(st.name)));
    return p?.id ?? null;
  }

  // A contact for the sender, found or created (never twice: VAT id, IBAN, e-mail and name are checked first).
  function kontaktAnlegen(dokId, st) {
    const id = kontaktFinden(st) ?? Number(db.prepare(`INSERT INTO personen (firma, nachname, strasse, plz, ort, telefon, email, iban, bic, ust_id, steuernr, web, notiz)
      VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(st.name, st.strasse ?? null, st.plz ?? null, st.ort ?? null, st.telefon ?? null, st.email ?? null,
      st.iban ?? null, st.bic ?? null, st.ust_id ?? null, st.steuernr ?? null, st.web ?? null,
      [st.register, st.inhaber && `Inhaber/Geschäftsführung: ${st.inhaber}`, st.bank && `Bank: ${st.bank}`].filter(Boolean).join('\n') || null).lastInsertRowid);
    db.prepare('UPDATE dokumente SET person_id = ? WHERE id = ?').run(id, dokId);
    indexieren(dokId);
    return id;
  }
  // Filing or booking an invoice makes its sender a contact, unless the document already belongs to a person.
  function kontaktSicherstellen(dokId) {
    const d = get('SELECT typ, person_id, steller FROM dokumente WHERE id = ?', dokId);
    const st = json(d?.steller);
    if (!d || d.person_id || !RECHNUNGSTYPEN.includes(d.typ) || !st?.name) return null;
    return kontaktAnlegen(dokId, st);
  }

  // The same invoice twice (a copy, photo and PDF, e-invoice and its PDF): same invoice number, amount and date (if
  // known) from the same sender (name, contact or VAT id). With abgelegt only a copy already filed or booked counts.
  function duplikat(id, { abgelegt = false } = {}) {
    return get(`SELECT x.id, x.titel, x.datum, x.status, x.buchung_id, (SELECT b.datum FROM buchungen b WHERE b.id = x.buchung_id) AS gebucht_am
      FROM dokumente d JOIN dokumente x ON ${GLEICHE_RECHNUNG('x', 'd')} WHERE d.id = ? ${abgelegt ? "AND (x.status = 'abgelegt' OR x.buchung_id IS NOT NULL)" : ''}
      ORDER BY x.buchung_id IS NOT NULL DESC, x.status = 'abgelegt' DESC, x.id LIMIT 1`, id) ?? null;
  }
  // A probable copy (see AEHNLICHE_RECHNUNG) that is filed or booked already: asked about before booking, never blocked.
  function aehnlich(id) {
    return get(`SELECT x.id, x.titel, x.datum, x.betrag_ct, x.absender, x.rechnungsnr, x.buchung_id FROM dokumente d JOIN dokumente x ON ${AEHNLICHE_RECHNUNG('x', 'd')}
      WHERE d.id = ? AND (x.status = 'abgelegt' OR x.buchung_id IS NOT NULL) AND NOT (${GLEICHE_RECHNUNG('x', 'd')}) ORDER BY x.buchung_id IS NOT NULL DESC, x.id LIMIT 1`, id) ?? null;
  }
  // The WHERE of a document list and its values, shared by the list and its count.
  function dokumentFilter({ q = '', status = null, objekt_id = null, projekt_id = null, typ = null, jahr = null }) {
    const fts = ftsAbfrage(q);
    const wo = `${status ? '1 = 1' : "d.status <> 'papierkorb'"} AND ${IN_WELT('d')} ${fts ? 'AND dokumente_fts MATCH ?' : ''} ${status ? 'AND d.status = ?' : ''} ${objekt_id ? 'AND d.objekt_id = ?' : ''} ${projekt_id ? 'AND d.projekt_id = ?' : ''}
      ${typ ? 'AND d.typ = ?' : ''} ${jahr ? "AND substr(coalesce(d.datum, d.erfasst), 1, 4) = ?" : ''}`;
    return { fts, wo, werte: [fts || null, status, objekt_id, projekt_id, typ, jahr ? String(jahr) : null].filter((x) => x != null) };
  }
  const mitDuplikat = (d) => d && { ...d, duplikat: d.status === 'papierkorb' ? null : duplikat(d.id) };
  function duplikatSperre(id) {
    const x = duplikat(id, { abgelegt: true });
    if (x) throw new Error(`Diese Rechnung gibt es schon: „${x.titel}“${x.datum ? ` vom ${x.datum.split('-').reverse().join('.')}` : ''}`
      + `${x.buchung_id ? `, gebucht am ${String(x.gebucht_am ?? '').split('-').reverse().join('.')}` : ', abgelegt'} – gleiche Rechnungsnummer, gleicher Betrag, gleicher Absender. `
      + 'Sie wird nicht doppelt abgelegt oder gebucht. Die Kopie bitte löschen; ist es keine Kopie, die Rechnungsnummer prüfen.');
  }

  const merken = (schluessel, wert) => db.prepare('INSERT INTO einstellungen (schluessel, wert) VALUES (?, ?) ON CONFLICT (schluessel) DO UPDATE SET wert = excluded.wert').run(schluessel, wert);
  function indexieren(id) {
    const d = get('SELECT * FROM dokumente WHERE id = ?', id);
    db.prepare('DELETE FROM dokumente_fts WHERE rowid = ?').run(id);
    if (!d || d.status === 'papierkorb') return;
    const objekt = d.objekt_id ? get('SELECT bezeichnung, strasse, ort FROM objekte WHERE id = ?', d.objekt_id) : null;
    const person = d.person_id ? get(`SELECT ${PERSON_NAME} AS n FROM personen p WHERE p.id = ?`, d.person_id)?.n : '';
    const steller = json(d.steller) ?? {};
    const posten = (json(d.positionen) ?? []).map((x) => x.text);
    const meta = [d.typ, d.kategorie, d.stichworte, d.absender, d.rechnungsnr, d.iban, d.name, d.notiz, d.zusammenfassung, person, ...Object.values(steller), ...posten,
      objekt && `${objekt.bezeichnung} ${objekt.strasse ?? ''} ${objekt.ort ?? ''}`, d.betrag_ct != null ? (d.betrag_ct / 100).toFixed(2).replace('.', ',') : ''].filter(Boolean).join(' ');
    db.prepare('INSERT INTO dokumente_fts (rowid, titel, inhalt) VALUES (?, ?, ?)').run(id, norm(d.titel), norm(`${meta}\n${d.text ?? ''}`));
  }

  // Manager and owners: where their address stands below their name, it is their home, not the house a paper is about.
  const inhaber = () => [get(`SELECT wert FROM einstellungen WHERE schluessel = 'verwalter_name'`)?.wert,
    ...all(`SELECT p.vorname, p.nachname, p.firma FROM personen p WHERE p.id IN (SELECT person_id FROM rollen)`).map((p) => [p.vorname, p.nachname].filter(Boolean).join(' ') || p.firma)]
    .filter((x) => x && x.length > 4).map(norm);

  // Guesses object, unit and person by looking for their names and addresses in the recognised text.
  // welt: only houses of that world – the document's own, as the analysis runs in the background without one (F-059).
  function zuordnungVorschlagen(text, welt = null) {
    const n = norm(text);
    const v = {};
    const nurWelt = welt === 'weg' ? `WHERE art IN ('weg', 'gemischt')` : welt === 'privat' ? `WHERE art IN ('miete', 'gemischt')` : '';
    // „Lindenstraße 5“ is not „Lindenstraße 50“.
    const muster = (x) => new RegExp(`${norm(x).replace(/str\.?\b/, 'str').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\d)`);
    const zeilen = String(text ?? '').split('\n').map(norm);
    const unsere = inhaber();
    // An address says which house it is about – or only where the landlord lives (E-44). The words around it tell.
    const gewicht = (o) => {
      const m = [o.strasse, o.bezeichnung].filter((s) => s && norm(s).length > 4).map(muster);
      if (!m.some((x) => x.test(n))) return null;
      let best = null;
      zeilen.forEach((z, k) => {
        if (!m.some((x) => x.test(z))) return;
        const davor = zeilen.slice(Math.max(0, k - 2), k).join('\n');
        const g = HAUS_WORT.test(z) ? 3 : INHABER_WORT.test(z) ? -2 : HAUS_WORT.test(zeilen[k - 1] ?? '') ? 2
          : INHABER_WORT.test(davor) || unsere.some((x) => davor.includes(x) || z.includes(x)) ? -1 : 0;
        best = Math.max(best ?? -9, g);
      });
      return best ?? 0;
    };
    const haeuser = all(`SELECT id, bezeichnung, strasse FROM objekte ${nurWelt}`).map((o) => ({ id: o.id, g: gewicht(o) })).filter((o) => o.g != null).sort((a, b) => b.g - a.g);
    // Only the landlord's own address: named as such, so numbers and filed papers may know better.
    if (haeuser[0]) { v.objekt_id = haeuser[0].id; v.gewicht = haeuser[0].g; }
    // Of several people named in the letter the first one: the sender stands on top. Never the manager.
    const ich = norm(get(`SELECT wert FROM einstellungen WHERE schluessel = 'verwalter_name'`)?.wert);
    const personen = all('SELECT id, vorname, nachname, firma, iban FROM personen')
      .filter((x) => !ich || norm(`${x.vorname ?? ''} ${x.nachname ?? ''}`).trim() !== ich);
    const stelle = (x) => n.search(new RegExp(`\\b${norm(x.nachname).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`));
    const p = personen.find((x) => x.iban && n.includes(norm(x.iban).replace(/\s/g, ''))) ??
      personen.filter((x) => x.nachname && x.nachname.length > 2 && stelle(x) >= 0 && (!x.vorname || n.includes(norm(x.vorname)))).sort((a, b) => stelle(a) - stelle(b))[0] ??
      personen.find((x) => x.firma && x.firma.length > 3 && n.includes(norm(x.firma)));
    if (p) v.person_id = p.id;
    return v;
  }

  // „Erika Altmann“ as she signs, not „Altmann, Erika“ as lists sort.
  const nameVon = (id) => { const p = get('SELECT vorname, nachname, firma FROM personen WHERE id = ?', id); return p && ([p.vorname, p.nachname].filter(Boolean).join(' ') || p.firma) || null; };

  // The unit a tenant (or owner) writes about: the only flat they have in that world around the day of the letter – and
  // only when the letter names no other house. Two flats: left open.
  function einheitVon(personId, objektId, tag, welt = null) {
    const nurWelt = welt === 'weg' ? `AND o.art IN ('weg', 'gemischt')` : welt === 'privat' ? `AND o.art IN ('miete', 'gemischt')` : '';
    const alle = all(`SELECT DISTINCT e.id, e.objekt_id, e.art FROM (SELECT einheit_id, person_id, person2_id, beginn, ende FROM mietverhaeltnisse
        UNION ALL SELECT einheit_id, person_id, person2_id, beginn, ende FROM eigentum) m
      JOIN einheiten e ON e.id = m.einheit_id JOIN objekte o ON o.id = e.objekt_id
      WHERE (m.person_id = ?1 OR m.person2_id = ?1) AND m.beginn <= ?2 AND (coalesce(m.ende, '') = '' OR m.ende >= date(?2, '-6 months')) ${nurWelt}`, personId, tag);
    const wohnungen = alle.length > 1 ? alle.filter((e) => e.art === 'Wohnung') : alle;
    return wohnungen.length === 1 && (!objektId || wohnungen[0].objekt_id === objektId) ? wohnungen[0] : null;
  }

  const ordnung = einordnung({ all });
  const lauf = ablauf({ all, wl, PERSON_NAME });
  const erlaubtIn = (welt) => (haus) => { const art = welt && get('SELECT art FROM objekte WHERE id = ?', haus)?.art; return !welt || art === 'gemischt' || (art === 'weg') === (welt === 'weg'); };

  // What the papers filed so far say about one like this (einordnung.cjs), written into f (kind) and z (house). A heading
  // that was recognised and an address named as the house stand; the landlord's own address alone says nothing.
  function ordnen(f, z, papier) {
    const roherTyp = f.typ ?? null, rohesHaus = z.objekt_id ?? null, warum = {}, gewicht = z.gewicht ?? -9;
    const wie = papier ? ordnung.vergleichen({ ...papier, erlaubt: erlaubtIn(papier.welt) }) : {};
    if (wie.typ && wie.typ.wert !== f.typ && (wie.typ.fest || !f.brief?.art)) {
      f.typ = wie.typ.wert;
      warum.typ = `Wie ${wie.typ.n} ähnliche abgelegte Unterlagen`;
    }
    const stamm = papier && gewicht < 2 ? stammnummer(papier.text, erlaubtIn(papier.welt)) : null;
    const ausNummer = stamm ?? (wie.nummer && gewicht < 2 ? wie.nummer : null);
    if (ausNummer) {
      z.objekt_id = ausNummer.objekt_id;
      if (rohesHaus !== z.objekt_id) warum.objekt_id = stamm ? `Die Nummer ist bei diesem Haus hinterlegt (${stamm.was})` : 'Dieselbe Vertrags-, Zähler- oder Aktennummer wie eine abgelegte Unterlage dieses Hauses';
    } else if (wie.objekt && gewicht < 0) {
      z.objekt_id = wie.objekt.wert;
      if (rohesHaus !== z.objekt_id) warum.objekt_id = `Wie ${wie.objekt.n} ähnliche abgelegte Unterlagen`;
    } else if (z.gewicht < 0) delete z.objekt_id;
    return { roherTyp, rohesHaus, warum, ausNummer };
  }

  // Which values of a document Mietshaus read by itself: they were empty before a reading and unchanged since (E-41).
  function selbstErkannt(id) {
    const d = get('SELECT * FROM dokumente WHERE id = ?', id);
    if (!d) return () => false;
    const gesetzt = JSON.parse(d.gelesen ?? '{}').gesetzt ?? {}, gelesen = new Map();
    for (const p of all(`SELECT alt, neu FROM protokoll WHERE tabelle = 'dokumente' AND datensatz = ? AND aktion = 'geändert' ORDER BY id`, id)) {
      const alt = JSON.parse(p.alt), neu = JSON.parse(p.neu);
      if (!(alt.analyse === 'läuft' || (alt.analyse !== 'fertig' && neu.analyse === 'fertig'))) continue;
      for (const k of Object.keys(neu)) if (alt[k] == null && neu[k] != null) gelesen.set(k, neu[k]);
    }
    return (k) => d[k] != null && (gelesen.get(k) === d[k] || gesetzt[k] === d[k]);
  }

  // SQL: document d is from this sender (name, contact, VAT id, IBAN or e-mail).
  function vomAbsender({ steller, absender, personId }) {
    const wer = [['ust_id', steller?.ust_id], ['iban', steller?.iban], ['email', steller?.email]].filter(([, v]) => v);
    return { sql: `(lower(d.absender) = lower(?) OR d.person_id = ? ${wer.map(([k]) => `OR json_extract(d.steller, '$.${k}') = ?`).join(' ')})`, werte: [absender ?? null, personId ?? null, ...wer.map(([, v]) => v)] };
  }

  // Amount, dates and number where the user found them in an earlier letter of this sender (lernstelle.cjs). A value that
  // Mietshaus had read itself is no correction, nor one the rules read by themselves by now.
  function ausStellen(id, text, wer, regeln) {
    const von = vomAbsender(wer), aus = {};
    const liste = all(`SELECT d.id, d.text, d.betrag_ct, d.datum, d.faellig, d.rechnungsnr FROM dokumente d WHERE d.id <> ? AND d.status = 'abgelegt' AND d.erechnung IS NULL
      AND length(coalesce(d.text, '')) >= 40 AND ${von.sql} ORDER BY d.id DESC LIMIT 5`, id, ...von.werte)
      .map((d) => ({ ...d, selbst: selbstErkannt(d.id) }));
    for (const k of lernstelle.FELDER) for (const d of liste) {
      if (d[k] == null || d.selbst(k) || (d.regel ??= regeln(d.text))[k] === d[k]) continue;
      const wert = lernstelle.wieKorrigiert(text, k, { text: d.text, wert: d[k] }, liste.filter((x) => x !== d).map((x) => ({ text: x.text, wert: x[k] })));
      if (wert != null) { aus[k] = wert; break; }
    }
    return aus;
  }

  // Does the bank account fit? Its check digits, and the account this sender has used so far.
  function ibanPruefen(id, iban, wer) {
    const zahl = [...iban.slice(4) + iban.slice(0, 4)].map((c) => parseInt(c, 36)).join('');
    if (BigInt(zahl) % 97n !== 1n) return 'Die Prüfziffer stimmt nicht';
    const von = vomAbsender({ ...wer, steller: { ...wer.steller, iban: null } });
    const bisher = [...(wer.personId ? all('SELECT iban FROM personen WHERE id = ? AND iban IS NOT NULL', wer.personId) : []),
      ...all(`SELECT d.iban FROM dokumente d WHERE d.id <> ? AND d.status = 'abgelegt' AND d.iban IS NOT NULL AND ${von.sql} ORDER BY d.id DESC LIMIT 20`, id, ...von.werte)].map((x) => x.iban.replace(/\s/g, '')).filter(Boolean);
    return bisher.length && !bisher.includes(iban) ? 'Andere IBAN als bisher bei diesem Absender' : null;
  }

  // The number of a policy, a loan or a meter in the master data: whose house (and flat) it is, when it is only one.
  function stammnummer(text, erlaubt) {
    const im = new Set(einordnung.nummern(text).keys());
    if (!im.size) return null;
    const treffer = all(`SELECT 'Versicherung' AS was, objekt_id, NULL AS einheit_id, police AS nr FROM versicherungen WHERE police IS NOT NULL
      UNION ALL SELECT 'Darlehen', objekt_id, NULL, vertragsnr FROM darlehen WHERE vertragsnr IS NOT NULL
      UNION ALL SELECT 'Zähler', objekt_id, einheit_id, nummer FROM zaehler WHERE nummer IS NOT NULL`).filter((x) => im.has(norm(x.nr).replace(/[^a-z0-9]/g, '')));
    return new Set(treffer.map((x) => x.objekt_id)).size === 1 && erlaubt(treffer[0].objekt_id)
      ? { ...treffer[0], einheit_id: new Set(treffer.map((x) => x.einheit_id)).size === 1 ? treffer[0].einheit_id : null } : null;
  }

  // Learning from corrections: this sender's filed letters for which the recognition said the same as now, and what
  // they were filed as. Only when they all agree, and never a house of the other world.
  function ausKorrekturen(id, feld, erkannt, { steller, absender, personId, welt }) {
    const von = vomAbsender({ steller, absender, personId });
    const r = all(`SELECT ${feld} AS wert FROM dokumente d WHERE d.id <> ? AND d.status = 'abgelegt' AND d.gelesen IS NOT NULL
        AND json_extract(d.gelesen, '$.${feld}') IS ? AND ${von.sql} ORDER BY d.id DESC LIMIT 5`, id, erkannt ?? null, ...von.werte);
    const wert = r[0]?.wert ?? null;
    if (wert == null || wert === (erkannt ?? null) || r.some((x) => x.wert !== wert)) return null;
    if (feld === 'objekt_id' && welt) { const art = get('SELECT art FROM objekte WHERE id = ?', wert)?.art; if (art !== 'gemischt' && (art === 'weg') !== (welt === 'weg')) return null; }
    return wert;
  }

  // Suggests the expense account from earlier invoices of the same sender; failing that, from a duty of the house
  // done by this firm (its cost type, e.g. boiler service → heating costs).
  function kontoVorschlag(objektId, absender, personId = null) {
    if (!objektId || (!absender && !personId)) return null;
    wl.zugriff('objekt', objektId);
    const r = absender ? get(`SELECT b.soll_id FROM dokumente d JOIN buchungen b ON b.id = d.buchung_id
      WHERE d.objekt_id = ? AND d.absender = ? ORDER BY d.id DESC LIMIT 1`, objektId, absender) : null;
    if (r) return r.soll_id;
    const pf = get(`SELECT f.kategorie FROM pflichten f JOIN personen p ON p.id = f.firma_id
      WHERE f.objekt_id = ?1 AND f.aktiv = 1 AND f.kategorie IS NOT NULL AND (p.id = ?2
        OR (?3 IS NOT NULL AND length(coalesce(p.firma, '')) > 3 AND instr(lower(?3), lower(p.firma)) > 0)
        OR (?3 IS NOT NULL AND length(coalesce(p.nachname, '')) > 3 AND instr(lower(?3), lower(p.nachname)) > 0))
      ORDER BY f.id LIMIT 1`, objektId, personId, absender || null);
    return pf ? get(`SELECT id FROM konten WHERE objekt_id = ? AND klasse = 'kosten' AND kategorie = ? AND coalesce(inaktiv, 0) = 0 ORDER BY nr LIMIT 1`, objektId, pf.kategorie)?.id ?? null : null;
  }

  // Recycle bin: a deleted document keeps its file for PAPIERKORB_TAGE days and can come back to where it was.
  function wiederherstellen(id) {
    db.prepare(`UPDATE dokumente SET status = coalesce(geloescht_aus, 'postfach'), geloescht = NULL, geloescht_aus = NULL WHERE id = ? AND status = 'papierkorb'`).run(id);
    indexieren(id);
  }
  // Every column that refers to a document, read from the schema, so new tables count by themselves.
  let verweise = null;
  const dokumentVerweise = () => (verweise ??= db.prepare(`SELECT m.name AS tabelle, f."from" AS spalte
    FROM sqlite_master m, pragma_foreign_key_list(m.name) f WHERE m.type = 'table' AND f."table" = 'dokumente'`).all());
  // These show the document as a picture; a merged PDF cannot stand in for it.
  const BILDVERWEISE = [['objekte', 'titelbild_id'], ['inventar', 'foto_id'], ['zaehlerstaende', 'dokument_id']];
  // What a merged document takes over from its pages, where it has nothing of its own.
  const UEBERNEHMEN = ['objekt_id', 'einheit_id', 'projekt_id', 'person_id', 'vorgang_id', 'buchung_id', 'typ', 'kategorie'];
  // The documents a merge takes over, in the given order. Refused for pages of different bookings and for pictures in use.
  function zusammenPruefen(ids, neuId = null) {
    const alte = all(`SELECT d.id, d.titel, d.status, ${UEBERNEHMEN.map((k) => `d.${k}`).join(', ')} FROM json_each(?) j JOIN dokumente d ON d.id = j.value
      WHERE d.status <> 'papierkorb' ORDER BY j.key`, JSON.stringify([ids].flat().map(Number).filter((id) => id && id !== neuId)));
    if (new Set(alte.map((d) => d.buchung_id).filter((b) => b != null)).size > 1) throw new Error('Die Dokumente gehören zu verschiedenen Buchungen und lassen sich nicht zusammenfügen.');
    for (const d of alte) wl.zugriff('dokument', d.id);
    wl.gleich(...alte.map((d) => ['dokument', d.id]), ['dokument', neuId]);
    for (const [tabelle, spalte] of BILDVERWEISE) {
      const r = get(`SELECT ${spalte} AS id FROM ${tabelle} WHERE ${spalte} IN (SELECT value FROM json_each(?)) LIMIT 1`, JSON.stringify(alte.map((d) => d.id)));
      if (r) throw new Error(`„${alte.find((d) => d.id === r.id).titel}“ ist als Bild in Gebrauch (Titelbild, Inventar- oder Zählerfoto) und lässt sich nicht in ein PDF zusammenfügen.`);
    }
    return alte;
  }

  // The links of a document (new values over the stored ones) must lie in one world, and a new or changed link in the
  // world being worked in; so must the document itself.
  const VERWEISE = [['objekt', 'objekt_id'], ['einheit', 'einheit_id'], ['projekt', 'projekt_id'], ['vorgang', 'vorgang_id'], ['buchung', 'buchung_id']];
  // Papers still named by a device get a proposal the form offers.
  const mitTitel = (d) => (d && d.typ !== 'Foto' && vomGeraet(d.titel, d.name) ? { ...d, titel_vorschlag: titelVorschlag(d) } : d);

  // A title Mietshaus made follows a corrected kind, sender or date; one written by hand never changes.
  function titelFolgt(id, vorher) {
    const d = get('SELECT titel, typ, absender, datum FROM dokumente WHERE id = ?', id);
    if (!d?.titel || d.titel !== vorher?.titel || d.titel !== titelVorschlag(vorher)) return;
    const neu = titelVorschlag(d);
    if (neu && neu !== d.titel) db.prepare('UPDATE dokumente SET titel = ? WHERE id = ?').run(neu, id);
  }

  function weltPruefen(id, werte = {}) {
    if (id) wl.zugriff('dokument', id);
    const alt = id ? get('SELECT objekt_id, einheit_id, projekt_id, vorgang_id, buchung_id FROM dokumente WHERE id = ?', id) ?? {} : {};
    const teile = VERWEISE.map(([art, k]) => [art, k in werte && werte[k] !== '' ? werte[k] : k in werte ? null : alt[k]]);
    VERWEISE.forEach(([art, k], i) => { if (teile[i][1] != null && teile[i][1] !== alt[k]) wl.zugriff(art, teile[i][1]); });
    wl.gleich(...teile);
  }

  // Removes records for good and returns their files, which the caller deletes (only from the recycle bin).
  function endgueltig(ids) {
    const dateien = [];
    for (const id of ids) {
      const d = get(`SELECT datei FROM dokumente WHERE id = ? AND status = 'papierkorb'`, id);
      if (!d) continue;
      db.prepare('DELETE FROM dokumente_fts WHERE rowid = ?').run(id);
      db.prepare('DELETE FROM dokumente WHERE id = ?').run(id);
      if (!get('SELECT 1 FROM dokumente WHERE datei = ?', d.datei)) dateien.push(d.datei);
    }
    return dateien;
  }

  const ar = {
    norm,
    felderErkennen,
    kontaktFinden,

    // Image search: photos still without keywords (newest first), saving the result, and how far it got.
    bilderOhneStichworte: (limit = 3) => all(`SELECT id, datei FROM dokumente WHERE status <> 'papierkorb' AND stichworte IS NULL
      AND (lower(datei) GLOB '*.jp*g' OR lower(datei) GLOB '*.png' OR lower(datei) GLOB '*.webp') ORDER BY id DESC LIMIT ?`, limit),
    bildStichworteSetzen: (id, stichworte, vektor = null) => {
      db.prepare('UPDATE dokumente SET stichworte = ?, bildvektor = ? WHERE id = ?').run((stichworte ?? []).join(', '), vektor, id);
      indexieren(id);
    },
    bildsucheZaehlen: () => get(`SELECT count(*) AS gesamt, sum(stichworte IS NOT NULL) AS fertig FROM dokumente WHERE status <> 'papierkorb'
      AND (lower(datei) GLOB '*.jp*g' OR lower(datei) GLOB '*.png' OR lower(datei) GLOB '*.webp')`),

    dokumentLoeschen: (ids) => tx(() => {
      const liste = [ids].flat().map(Number).filter(Boolean);
      for (const id of liste) wl.zugriff('dokument', id);
      const jetzt = new Date().toISOString();
      for (const id of liste) {
        db.prepare(`UPDATE dokumente SET geloescht_aus = status, status = 'papierkorb', geloescht = ? WHERE id = ? AND status <> 'papierkorb'`).run(jetzt, id);
        db.prepare('DELETE FROM dokumente_fts WHERE rowid = ?').run(id);
      }
      return liste.length;
    }),
    // Asked before the merged PDF is made, so a refused merge leaves no extra copy in the inbox.
    dokumenteZusammenfuegbar: (ids) => { zusammenPruefen(ids); return true; },
    // Several documents were put together as one PDF (the pages of one bill): the new document takes over where the old
    // ones belonged (house, unit, project, person, case, booking, type) and what referred to them (inventory, proof of a
    // duty, project item …); the old ones go to the bin (30 days to undo).
    dokumenteZusammengefuegt: (neuId, alteIds) => tx(() => {
      const neu = get(`SELECT * FROM dokumente WHERE id = ? AND status <> 'papierkorb'`, Number(neuId));
      if (!neu) throw new Error('Das zusammengefügte Dokument fehlt.');
      const alte = zusammenPruefen(alteIds, neu.id);
      const ids = JSON.stringify(alte.map((d) => d.id));
      for (const { tabelle, spalte } of dokumentVerweise())
        db.prepare(`UPDATE ${tabelle} SET ${spalte} = ? WHERE ${spalte} IN (SELECT value FROM json_each(?))`).run(neu.id, ids);
      const werte = {};
      for (const k of UEBERNEHMEN) if (neu[k] == null) { const v = alte.find((d) => d[k] != null)?.[k]; if (v != null) werte[k] = v; }
      if (alte.some((d) => d.status === 'abgelegt') || werte.buchung_id) werte.status = 'abgelegt';
      const keys = Object.keys(werte);
      if (keys.length) db.prepare(`UPDATE dokumente SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => werte[k]), neu.id);
      const jetzt = new Date().toISOString();
      for (const d of alte) {
        db.prepare(`UPDATE dokumente SET geloescht_aus = status, status = 'papierkorb', geloescht = ? WHERE id = ?`).run(jetzt, d.id);
        db.prepare('DELETE FROM dokumente_fts WHERE rowid = ?').run(d.id);
      }
      indexieren(neu.id);
      return { id: neu.id, entfernt: alte.length };
    }),
    dokumentWiederherstellen: (ids) => tx(() => { for (const id of [ids].flat()) { wl.zugriff('dokument', Number(id)); wiederherstellen(Number(id)); } }),
    dokumentEndgueltig: (ids) => tx(() => { for (const id of [ids].flat()) wl.zugriff('dokument', Number(id)); return endgueltig([ids].flat().map(Number)); }),
    papierkorb: () => all(`SELECT d.id, d.titel, d.typ, d.name, d.datei, d.absender, d.betrag_ct, d.geloescht, d.geloescht_aus, d.buchung_id, o.bezeichnung AS objekt
      FROM dokumente d LEFT JOIN objekte o ON o.id = d.objekt_id WHERE d.status = 'papierkorb' AND ${IN_WELT('d')} ORDER BY d.geloescht DESC`)
      .map((d) => ({ ...d, endgueltig_am: d.buchung_id || AUFBEWAHREN.includes(d.typ) ? null : new Date(Date.parse(d.geloescht) + PAPIERKORB_TAGE * 864e5).toISOString() })),
    papierkorbAnzahl: () => get(`SELECT count(*) AS n FROM dokumente d WHERE d.status = 'papierkorb' AND ${IN_WELT('d')}`).n,
    // Empties what has been in the bin longer than the days given; returns the files to delete. Booked receipts,
    // contracts and tax notices are kept (retention, § 147 AO) – only deleting them by hand removes them for good.
    papierkorbLeeren: (tage = PAPIERKORB_TAGE, jetzt = Date.now()) => tx(() => endgueltig(
      all(`SELECT id, geloescht FROM dokumente WHERE status = 'papierkorb' AND buchung_id IS NULL
        AND coalesce(typ, '') NOT IN (${AUFBEWAHREN.map((x) => `'${x}'`).join(', ')})`).filter((d) => !d.geloescht || Date.parse(d.geloescht) <= jetzt - tage * 864e5).map((d) => d.id))),

    // A contact from the sender of a document (company), linked to the document.
    kontaktAusSteller: (dokId) => tx(() => {
      const d = get('SELECT steller FROM dokumente WHERE id = ?', dokId);
      const st = json(d?.steller);
      if (!st?.name) throw new Error('Der Rechnungssteller hat noch keinen Namen.');
      return kontaktAnlegen(dokId, st);
    }),
    kontaktSicherstellen,
    objektBeiStandort,
    dokumentDuplikat: (id, opt) => duplikat(id, opt),
    dokumentAehnlich: (id) => aehnlich(id),
    dokumentTypen: () => TYPEN,
    // How well filing works on the user's own papers: the latest filed ones are read as if they were new, each without
    // itself, and compared with where the user put them. regeln: what the fixed rules alone would have said.
    einordnungGuete: (anzahl = 150) => {
      const ich = get(`SELECT wert FROM einstellungen WHERE schluessel = 'verwalter_name'`)?.wert;
      const liste = all(`SELECT id, typ, objekt_id, name, text FROM dokumente d WHERE status = 'abgelegt' AND typ IS NOT NULL AND typ <> 'Foto' AND erechnung IS NULL
        AND length(coalesce(text, '')) >= 40 AND ${IN_WELT('d')} ORDER BY id DESC LIMIT ?`, Math.min(300, Math.max(1, Number(anzahl) || 150)));
      const leer = () => ({ typ: 0, haus: 0, falsches_haus: 0 }), regeln = leer(), gelernt = leer();
      const zaehlen = (x, d, typ, haus) => { if (typ === d.typ) x.typ++; if (d.objekt_id != null && haus === d.objekt_id) x.haus++; else if (haus != null) x.falsches_haus++; };
      for (const d of liste) {
        const f = felderErkennen(d.text, ich ? [ich] : []), z = zuordnungVorschlagen(d.text);
        zaehlen(regeln, d, f.typ, z.objekt_id);
        ordnen(f, z, { id: d.id, text: d.text, name: d.name, welt: null });
        zaehlen(gelernt, d, f.typ, z.objekt_id);
      }
      return { anzahl: liste.length, mit_haus: liste.filter((d) => d.objekt_id != null).length, regeln, gelernt };
    },

    // Filed papers that look as if they belonged to another house, a few at a time (nach: the last id seen). Each is compared
    // with all others, without itself. Nothing is moved: the user decides, and „Stimmt so“ is kept for this house (E-45).
    ablagePruefen: (nach = 0, anzahl = 50) => {
      const liste = all(`SELECT d.id, d.titel, d.name, d.datei, d.typ, d.datum, d.absender, d.objekt_id, d.buchung_id, d.text, o.bezeichnung AS objekt, o.art
        FROM dokumente d JOIN objekte o ON o.id = d.objekt_id
        WHERE d.id > ? AND d.status = 'abgelegt' AND coalesce(d.typ, '') <> 'Foto' AND length(coalesce(d.text, '')) >= 40
          AND json_extract(d.gelesen, '$.ablage_ok') IS NOT d.objekt_id AND ${IN_WELT('d')} ORDER BY d.id LIMIT ?`, Number(nach) || 0, Math.min(100, Math.max(1, Number(anzahl) || 50)));
      const zeilen = [];
      for (const { text, name, art, ...d } of liste) {
        const welt = art === 'gemischt' ? null : art === 'weg' ? 'weg' : 'privat';
        const z = zuordnungVorschlagen(text, welt);
        if (z.objekt_id === d.objekt_id && z.gewicht >= 0) continue; // its own address is on the paper
        const wie = ordnung.vergleichen({ id: d.id, text, name, erlaubt: erlaubtIn(welt) });
        // One other paper with the same number is word against word: either of the two may be the wrong one.
        const nr = wie.nummer?.n >= 2 ? wie.nummer : ordnung.mehrheit({ id: d.id, text, erlaubt: erlaubtIn(welt) });
        const v = z.objekt_id && z.gewicht >= 2 ? { objekt_id: z.objekt_id, grund: 'Im Text steht die Anschrift dieses Hauses' }
          : nr ? { objekt_id: nr.objekt_id, grund: `Dieselbe Vertrags-, Zähler- oder Aktennummer wie ${nr.n} Unterlagen dieses Hauses` }
            : wie.objekt ? { objekt_id: wie.objekt.wert, grund: `Sieht aus wie ${wie.objekt.n} andere Unterlagen dieses Hauses` } : null;
        if (!v || v.objekt_id === d.objekt_id) continue;
        zeilen.push({ ...d, grund: v.grund, vorschlag: { objekt_id: v.objekt_id, objekt: get('SELECT bezeichnung FROM objekte WHERE id = ?', v.objekt_id).bezeichnung } });
      }
      return { zeilen, geprueft: liste.length, weiter: liste.length ? liste.at(-1).id : null };
    },
    // „Stimmt so“: not asked again as long as the paper stays with this house.
    ablageStimmt: (dokumentId) => {
      wl.zugriff('dokument', dokumentId);
      db.prepare(`UPDATE dokumente SET gelesen = json_set(coalesce(gelesen, '{}'), '$.ablage_ok', objekt_id) WHERE id = ?`).run(dokumentId);
      return dokumentId;
    },

    // Stores recognised text and fills empty fields from the rule-based extraction.
    // stellen: the lines of scanned pages with their place, for marking a value in the original; zweifel: numbers the two
    // readers of a scan did not agree on.
    analyseSpeichern: (id, text, seiten, ocr, er = null, layout = null, foto = null, stellen = null, zweifel = []) => tx(() => {
      let d = get('SELECT * FROM dokumente WHERE id = ?', id);
      const nurText = JSON.parse(get(`SELECT wert FROM einstellungen WHERE schluessel = 'nur_text'`)?.wert ?? '[]');
      if (nurText.includes(id)) {
        merken('nur_text', JSON.stringify(nurText.filter((x) => x !== id)));
        db.prepare(`UPDATE dokumente SET text = ?, seiten = ?, ocr = ?, layout = ?, analyse = 'fertig' WHERE id = ?`).run(text ?? '', seiten ?? null, ocr ? 1 : 0, stellen?.length ? JSON.stringify(stellen) : null, id);
        return indexieren(id);
      }
      // Read once more while still in the inbox: what the last reading had filled in and nobody changed is read afresh.
      const vorher = d?.status === 'postfach' ? json(d.gelesen)?.gesetzt : null;
      const selbst = vorher ? selbstErkannt(id) : null;
      const frisch = [...Object.entries(vorher ?? {}).filter(([k, v]) => v != null && d[k] === v).map(([k]) => k),
        ...(selbst ? ['betrag_ct', 'rechnungsnr', 'iban', 'netto_ct', 'ust_ct', 'steuer', 'positionen', 'lohn_ct'].filter((k) => !(k in vorher) && selbst(k)) : [])];
      if (frisch.length) {
        db.prepare(`UPDATE dokumente SET ${frisch.map((k) => `${k} = NULL`).join(', ')} WHERE id = ?`).run(id);
        d = { ...d, ...Object.fromEntries(frisch.map((k) => [k, null])) };
      }
      const eigen = eigene();
      const ich = get(`SELECT wert FROM einstellungen WHERE schluessel = 'verwalter_name'`)?.wert;
      const regeln = (x) => felderErkennen(x ?? '', ich ? [ich] : [], eigen.ibans.map((i) => i.replace(/\s/g, '')));
      const f = regeln(text);
      // An attachment that says nothing itself (a photo): the e-mail it came with does.
      const mail = json(d?.mail);
      const ausMail = !er && !f.typ && mail?.text ? felderErkennen(`${mail.betreff ?? ''}\n${mail.text}`, ich ? [ich] : []) : null;
      if (ausMail && brief.BRIEFARTEN.includes(ausMail.typ)) { f.typ = ausMail.typ; f.brief = { ...ausMail.brief, mail: true }; f.faellig ??= ausMail.faellig; }
      // The document's own world (else its case's): a house is only suggested from it, by position or by text (F-059).
      const dwRoh = d ? wl.von('dokument', id) ?? wl.von('vorgang', d.vorgang_id) : null;
      const dw = dwRoh === 'privat' || dwRoh === 'weg' ? dwRoh : null;
      // Photos: the day it was taken (not a date read in the picture), a title from it, the house from its position.
      if (foto && (d?.typ === 'Foto' || !d?.typ)) {
        if (foto.aufnahme) {
          f.datum = ortszeit.lokalDatum(new Date(foto.aufnahme));
          if (d && d.titel === d.name?.replace(/\.[^.]+$/, '') && (d.typ === 'Foto' || /^(img|dsc|photo|pxl|image)[_-]?\d/i.test(d.titel)))
            db.prepare('UPDATE dokumente SET titel = ? WHERE id = ?').run(`Foto vom ${new Date(foto.aufnahme).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' })}`, id);
        }
        if (foto.standort && !d?.objekt_id) {
          const o = objektBeiStandort(foto.standort.lat, foto.standort.lon, 150, dw);
          if (o) db.prepare('UPDATE dokumente SET objekt_id = ? WHERE id = ?').run(o.id, id);
        }
      }
      const z = zuordnungVorschlagen(text ?? '', dw);
      const { roherTyp, rohesHaus, warum, ausNummer } = ordnen(f, z, er || d?.typ === 'Foto' ? null : { id, text, name: d?.name, welt: dw });
      if (mail) {
        z.person_id ??= get('SELECT id FROM personen WHERE lower(email) = ?', String(mail.von ?? '').toLowerCase())?.id;
        const m = zuordnungVorschlagen(mail.text ?? '', dw);
        z.objekt_id ??= m.objekt_id;
        z.person_id ??= m.person_id;
      }
      const alsJson = (x) => (x == null ? null : JSON.stringify(x));
      let anStelle = {};
      // E-invoice data is exact: it replaces what was guessed from the text.
      let r = null;
      if (er) {
        r = belege.ausERechnung(er);
        db.prepare(`UPDATE dokumente SET erechnung = ?, typ = ?, betrag_ct = ?, netto_ct = ?, ust_ct = ?, datum = coalesce(?, datum), faellig = coalesce(?, faellig),
          absender = coalesce(?, absender), rechnungsnr = coalesce(?, rechnungsnr), iban = coalesce(?, iban),
          steller = ?, steuer = ?, positionen = ?, lohn_ct = coalesce(lohn_ct, ?) WHERE id = ?`)
          .run(JSON.stringify(er), er.gutschrift ? 'Gutschrift' : 'Rechnung', er.zahlbetrag_ct ?? er.brutto_ct ?? null, er.netto_ct ?? null, er.ust_ct ?? null,
            er.datum ?? null, er.faellig ?? null, er.verkaeufer?.name ?? null, er.nummer ?? null, er.iban ?? null,
            alsJson(r.steller), alsJson(r.steuer), alsJson(r.positionen), r.lohn_ct, id);
        if (d && (!d.titel || d.titel === d.name?.replace(/\.[^.]+$/, ''))) db.prepare('UPDATE dokumente SET titel = ? WHERE id = ?')
          .run(`${er.gutschrift ? 'Gutschrift' : 'Rechnung'} ${er.verkaeufer?.name ?? ''} ${er.nummer ?? ''}`.replace(/\s+/g, ' ').trim(), id);
      } else {
        // Sender from letterhead and imprint; for invoices also VAT, line items and the labour share.
        const unterlage = unterlageErkennen(text ?? '', f, d?.typ ?? null, stellen);
        const typ = d?.typ ?? f.typ;
        // A tenant's letter has a writer, not an invoice sender.
        const mieterpost = brief.MIETERPOST.includes(typ);
        const steller = mieterpost || unterlage ? null : gelernt(belege.stellerErkennen(text ?? '', eigen, layout), id);
        if (mieterpost && z.person_id) f.absender = nameVon(z.person_id) ?? f.absender;
        // Before the tax is worked out: it has to fit the amount.
        anStelle = ausStellen(id, text ?? '', { steller, absender: steller?.name ?? f.absender, personId: kontaktFinden(steller) ?? z.person_id ?? null }, regeln);
        // A period of payment counts from the date: it moves along when that was corrected.
        if (anStelle.datum && f.datum && f.faellig && !anStelle.faellig && f.brief?.frist_wort) f.faellig = new Date(Date.parse(f.faellig) + Date.parse(anStelle.datum) - Date.parse(f.datum)).toISOString().slice(0, 10);
        Object.assign(f, anStelle);
        const rechnung = ['Rechnung', 'Gutschrift', 'Angebot', 'Mahnung'].includes(typ);
        const brutto = d?.betrag_ct ?? f.betrag_ct ?? null;
        const steuer = rechnung ? belege.steuerErkennen(text ?? '', brutto) : null;
        const positionen = rechnung ? belege.positionenErkennen(text ?? '') : [];
        const netto = steuer ? steuer.reduce((x, t) => x + t.netto_ct, 0) : null;
        r = { steller, steuer, positionen: positionen.length ? positionen : null, lohn_ct: belege.lohnBerechnen(positionen, { brutto, netto }),
          netto_ct: netto, ust_ct: steuer ? steuer.reduce((x, t) => x + t.ust_ct, 0) : null };
        if (steller?.name) f.absender = steller.name;
        if (!f.iban && steller?.iban) f.iban = steller.iban;
        db.prepare(`UPDATE dokumente SET steller = coalesce(steller, ?), steuer = coalesce(steuer, ?), positionen = coalesce(positionen, ?),
          lohn_ct = coalesce(lohn_ct, ?), netto_ct = coalesce(netto_ct, ?), ust_ct = coalesce(ust_ct, ?) WHERE id = ?`)
          .run(alsJson(r.steller), alsJson(r.steuer), alsJson(r.positionen), r.lohn_ct, r.netto_ct, r.ust_ct, id);
      }
      const personId = kontaktFinden(r?.steller) ?? z.person_id ?? null;
      const tag = f.datum ?? d?.erfasst ?? ortszeit.heute();
      // What was read (gelesen), corrected by what this sender's letters were filed as before.
      const roh = { typ: er ? (er.gutschrift ? 'Gutschrift' : 'Rechnung') : (warum.typ ? roherTyp : f.typ) ?? null, objekt_id: (warum.objekt_id ? rohesHaus : z.objekt_id) ?? null };
      const wer = { steller: r?.steller, absender: f.absender, personId, welt: dw };
      const gelerntes = er ? {} : Object.fromEntries(['typ', 'objekt_id'].map((k) => [k, ausKorrekturen(id, k, roh[k], wer)]).filter(([, v]) => v != null));
      if (gelerntes.typ) { f.typ = gelerntes.typ; delete warum.typ; }
      const pruef = er ? {} : { ...f.pruef, ...(f.datum && f.datum > ortszeit.inTagen(7) ? { datum: 'Liegt in der Zukunft' } : {}) };
      const falscheIban = !er && f.iban && !d?.iban ? ibanPruefen(id, f.iban, wer) : null;
      if (falscheIban) pruef.iban = falscheIban;
      for (const k of Object.keys(anStelle)) delete pruef[k.replace('_ct', '')];
      if (gelerntes.objekt_id) { z.objekt_id = gelerntes.objekt_id; delete warum.objekt_id; }
      // Any letter in the first person counts, also one whose kind stayed open.
      const post = [...brief.MIETERPOST, 'Anwalt / Mieterverein'].includes(d?.typ ?? f.typ) || (!(d?.typ ?? f.typ) && /\b(?:ich|wir|mein\w*|mir|uns|unser\w*)\b/i.test(text ?? ''));
      const wohnung = post && personId && !d?.einheit_id ? einheitVon(d?.person_id ?? personId, d?.objekt_id ?? z.objekt_id, tag, dw) : null;
      if (wohnung) z.objekt_id ??= wohnung.objekt_id;
      const einheit = wohnung?.id ?? (ausNummer?.einheit_id && ausNummer.objekt_id === (d?.objekt_id ?? z.objekt_id) ? ausNummer.einheit_id : null);
      const neu = { typ: f.typ ?? null, datum: f.datum ?? null, faellig: f.faellig ?? null, objekt_id: z.objekt_id ?? null, einheit_id: einheit, person_id: personId, absender: f.absender ?? null,
        betrag_ct: f.betrag_ct ?? null, rechnungsnr: f.rechnungsnr ?? null, iban: f.iban ?? null };
      const gesetzt = Object.fromEntries(Object.entries(neu).filter(([k, v]) => v != null && d?.[k] == null));
      const { art, ...b } = f.brief ?? {};
      db.prepare(`UPDATE dokumente SET einheit_id = coalesce(einheit_id, ?), layout = ?, gelesen = json_patch(?, json_object('ablage_ok', json_extract(gelesen, '$.ablage_ok'), 'nachlese_ok', json_extract(gelesen, '$.nachlese_ok'))) WHERE id = ?`)
        .run(einheit, stellen?.length ? JSON.stringify(stellen) : null, JSON.stringify({ ...roh, ...b, gesetzt, gelernt: [...Object.keys(gelerntes), ...Object.keys(anStelle)], ...(Object.keys(pruef).length ? { pruef } : {}), ...(Object.keys(warum).length ? { warum } : {}), ...(zweifel.length ? { zweifel: zweifel.slice(0, 500) } : {}) }), id);
      db.prepare(`UPDATE dokumente SET text = ?, seiten = ?, ocr = ?, analyse = 'fertig',
        typ = coalesce(typ, ?), betrag_ct = coalesce(betrag_ct, ?), datum = coalesce(datum, ?), faellig = coalesce(faellig, ?),
        absender = coalesce(absender, ?), rechnungsnr = coalesce(rechnungsnr, ?), iban = coalesce(iban, ?),
        objekt_id = coalesce(objekt_id, ?), person_id = coalesce(person_id, ?), zusammenfassung = coalesce(zusammenfassung, ?) WHERE id = ?`)
        .run(text ?? '', seiten ?? null, ocr ? 1 : 0, f.typ ?? null, f.betrag_ct ?? null, f.datum ?? null, f.faellig ?? null,
          f.absender ?? null, f.rechnungsnr ?? null, f.iban ?? null, z.objekt_id ?? null, personId,
          belege.kurztext(r?.positionen), id);
      // Read afresh: a photo or an e-invoice got its own title above.
      const jetzt = get('SELECT titel, name, typ, absender, datum FROM dokumente WHERE id = ?', id);
      if (jetzt && !/^Foto vom /.test(jetzt.titel ?? '') && vomGeraet(jetzt.titel, jetzt.name)) db.prepare('UPDATE dokumente SET titel = ? WHERE id = ?')
        .run(titelVorschlag(jetzt) ?? jetzt.titel ?? jetzt.name ?? 'Dokument', id);
      indexieren(id);
    }),
    selbstErkannt,
    analyseFehler: (id, meldung) => db.prepare(`UPDATE dokumente SET analyse = ? WHERE id = ?`).run(`fehler: ${meldung}`.slice(0, 300), id),
    analyseZuruecksetzen: (id) => db.prepare(`UPDATE dokumente SET analyse = 'offen' WHERE id = ?`).run(id),
    // Once after an update that reads more than before (F-160, F-161): papers in the inbox with a page or a whole file that gave
    // no text are read again. What the user entered stays, as with „Neu lesen“.
    nachlesen: () => tx(() => {
      const stand = Number(get(`SELECT wert FROM einstellungen WHERE schluessel = 'lesestand'`)?.wert ?? 0);
      if (stand >= LESESTAND) return 0;
      const leer = (t) => (t.match(/\p{L}/gu) ?? []).length < 10;
      const ids = all(`SELECT id, datei, text, status FROM dokumente WHERE status IN ('postfach', 'abgelegt') AND analyse = 'fertig'`).filter((d) => {
        const ext = extname(d.datei ?? '').toLowerCase();
        if (stand >= 2) return ALT.has(ext) && !d.text; // the old .doc and .xls are new in round 3
        if (ext === '.pdf' && (d.text ?? '').split('\f').some(wirr)) return true;
        if (d.status === 'postfach' && stand >= 1) return ALT.has(ext) && !d.text; // done by the first round
        return ext === '.pdf' ? (d.text ?? '').split('\f').some(leer) : OFFICE.has(ext) && !d.text;
      });
      // Papers already filed get their text only: what the user confirmed is not added to by guesses.
      merken('nur_text', JSON.stringify(ids.filter((d) => d.status === 'abgelegt').map((d) => d.id)));
      for (const { id } of ids) db.prepare(`UPDATE dokumente SET analyse = 'offen' WHERE id = ?`).run(id);
      merken('lesestand', String(LESESTAND));
      return ids.length;
    }),
    zuAnalysieren: () => all(`SELECT id, datei, name FROM dokumente WHERE analyse = 'offen' ORDER BY id`),
    // While a document is being read it is 'läuft' (F-062). One still 'läuft' when the server starts was being read when
    // the process ended (e.g. out of memory): it becomes a failure instead of being read again and again.
    analyseBeginnen: (id) => db.prepare(`UPDATE dokumente SET analyse = 'läuft' WHERE id = ?`).run(id),
    analyseAbgebrochen: () => { ar.neuLesenAbgebrochen(); return db.prepare(`UPDATE dokumente SET analyse = 'fehler: Analyse abgebrochen – der Server wurde beim Lesen beendet (z. B. Speicher voll). „Neu lesen“ versucht es erneut.' WHERE analyse = 'läuft'`).run().changes; },
    analyseAusstehend: () => get(`SELECT count(*) AS n FROM dokumente WHERE analyse IN ('offen', 'läuft')`).n + ar.neuLesenWartend(),

    dokumentNeu: (row) => {
      const vorhanden = row.sha256 ? get('SELECT id, titel, status FROM dokumente WHERE sha256 = ?', row.sha256) : null;
      // The same file once more out of the recycle bin: it comes back instead of a second copy.
      if (vorhanden?.status === 'papierkorb') {
        wiederherstellen(vorhanden.id);
        return { id: vorhanden.id, doppelt: false, wiederhergestellt: true, titel: vorhanden.titel };
      }
      if (vorhanden) {
        // The copy may lie in the other world, where it cannot be seen from here: say so.
        const w = wl.von('dokument', vorhanden.id), jetzt = wl.aktuelle();
        return { id: vorhanden.id, doppelt: true, titel: vorhanden.titel, ...(jetzt && (w === 'privat' || w === 'weg') && w !== jetzt ? { welt: w } : {}) };
      }
      weltPruefen(null, row);
      // Added while working in a world (and nowhere else yet): it belongs to that world.
      const id = Number(db.prepare(`INSERT INTO dokumente (welt, objekt_id, einheit_id, projekt_id, person_id, buchung_id, vorgang_id, typ, titel, datei, name, groesse, sha256, status, quelle, erfasst, analyse)
        VALUES (${KW}, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, date('now', 'localtime'), 'offen')`).run(row.objekt_id ?? null, row.einheit_id ?? null, row.projekt_id ?? null,
        row.person_id ?? null, row.buchung_id ?? null, row.vorgang_id ?? null, row.typ ?? null, row.titel, row.datei, row.name, row.groesse, row.sha256 ?? null, row.status ?? 'postfach', row.quelle ?? 'upload').lastInsertRowid);
      indexieren(id);
      return { id, doppelt: false };
    },

    dokumentSpeichern: (row) => {
      const cols = ['objekt_id', 'projekt_id', 'person_id', 'einheit_id', 'titel', 'kategorie', 'datum', 'notiz', 'status', 'typ', 'betrag_ct',
        'absender', 'rechnungsnr', 'iban', 'faellig', 'zusammenfassung', 'buchung_id', 'netto_ct', 'ust_ct', 'vorgang_id',
        'steller', 'steuer', 'positionen', 'lohn_ct', 'mail', 'bildphase'];
      // Sender, VAT and items come as objects/lists and are kept as JSON; the VAT sums follow the rates.
      weltPruefen(row.id, row);
      if (row.bildphase && !['vorher', 'nachher'].includes(row.bildphase)) throw new Error('Ein Foto ist „vorher“ oder „nachher“.');
      const r = { ...row };
      // Filed means checked: the sender's name is no longer marked uncertain.
      if (row.status === 'abgelegt' && r.steller && typeof r.steller === 'object') { const { name_unsicher, ...rest } = r.steller; r.steller = rest; }
      for (const k of ['steller', 'steuer', 'positionen', 'mail']) {
        if (r[k] != null && typeof r[k] !== 'string') r[k] = (Array.isArray(r[k]) ? r[k].length : Object.values(r[k]).some((x) => x != null && x !== '')) ? JSON.stringify(r[k]) : null;
      }
      if ('steuer' in row && !('netto_ct' in row)) {
        const t = json(r.steuer);
        r.netto_ct = t ? t.reduce((x, y) => x + (Number(y.netto_ct) || 0), 0) : null;
        r.ust_ct = t ? t.reduce((x, y) => x + (Number(y.ust_ct) || 0), 0) : null;
      }
      // Filing: the other fields are stored first (a corrected invoice number counts), then a copy of a filed or booked
      // invoice is refused and the sender becomes a contact.
      const vorher = get('SELECT titel, typ, absender, datum FROM dokumente WHERE id = ?', row.id);
      const ablegen = r.status === 'abgelegt' && get('SELECT status FROM dokumente WHERE id = ?', row.id)?.status !== 'abgelegt';
      const keys = cols.filter((c) => c in r && !(ablegen && c === 'status'));
      if (keys.length) db.prepare(`UPDATE dokumente SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
        .run(...keys.map((k) => (r[k] === '' || r[k] === undefined ? null : r[k])), row.id);
      titelFolgt(row.id, vorher);
      if (ablegen) {
        duplikatSperre(row.id);
        db.prepare(`UPDATE dokumente SET status = 'abgelegt' WHERE id = ?`).run(row.id);
        kontaktSicherstellen(row.id);
      }
      indexieren(row.id);
      return row.id;
    },

    // Drag & drop of a filed or inbox document onto a person, unit, contract or posting.
    dokumentZuordnen: (id, ziel) => {
      const erlaubt = ['objekt_id', 'einheit_id', 'person_id', 'buchung_id', 'projekt_id', 'vorgang_id'];
      const werte = Object.fromEntries(Object.entries(ziel).filter(([k, v]) => erlaubt.includes(k) && v != null));
      const keys = Object.keys(werte);
      weltPruefen(id, werte);
      if (get('SELECT status FROM dokumente WHERE id = ?', id)?.status !== 'abgelegt') duplikatSperre(id);
      if (keys.length) db.prepare(`UPDATE dokumente SET ${keys.map((k) => `${k} = ?`).join(', ')}, status = 'abgelegt' WHERE id = ?`).run(...keys.map((k) => werte[k]), id);
      kontaktSicherstellen(id);
      indexieren(id);
    },

    dokument: (id) => wl.zugriff('dokument', id) ?? mitTitel(mitDuplikat(mitJson(get(`SELECT d.*, o.bezeichnung AS objekt, e.bezeichnung AS einheit, ${PERSON_NAME} AS person,
        (SELECT b.soll_id FROM buchungen b WHERE b.id = d.buchung_id) AS buchung_konto_id, (SELECT b.datum FROM buchungen b WHERE b.id = d.buchung_id) AS buchung_datum,
        EXISTS (SELECT 1 FROM buchungen b WHERE b.storno_von = d.buchung_id) AS buchung_storniert, ${ZAHLWEG('d.buchung_id')} AS zahlweg, ${AUSZUG_AM('d.buchung_id')} AS auszug_am, ${UEBERWEISUNG_AM('d.id')} AS ueberweisung_am
      FROM dokumente d LEFT JOIN objekte o ON o.id = d.objekt_id LEFT JOIN einheiten e ON e.id = d.einheit_id
      LEFT JOIN personen p ON p.id = d.person_id WHERE d.id = ?`, id)))),

    // Where the values of a document stand in its text, and which of them need a second look (electron/fundstellen.cjs).
    dokumentFundstellen: (dokumentId) => {
      wl.zugriff('dokument', dokumentId);
      const d = get(`SELECT d.*, o.strasse AS objekt_strasse, p.nachname, p.firma FROM dokumente d LEFT JOIN objekte o ON o.id = d.objekt_id
        LEFT JOIN personen p ON p.id = d.person_id WHERE d.id = ?`, dokumentId);
      return d?.analyse === 'fertig' ? fundstellen(d.text, d, json(d.gelesen)) : {};
    },

    // What usually comes next (E-25, E-44): only suggestions with everything filled in, carried out by the user's click.
    dokumentSchritte: (dokumentId, x = {}) => {
      wl.zugriff('dokument', dokumentId);
      // x: what the form shows right now, not stored yet.
      if (x.einheit_id) wl.zugriff('einheit', x.einheit_id);
      if (x.objekt_id) wl.zugriff('objekt', x.objekt_id);
      const d = { ...get('SELECT * FROM dokumente WHERE id = ?', dokumentId), ...Object.fromEntries(['typ', 'person_id', 'einheit_id', 'objekt_id', 'faellig'].filter((k) => k in x).map((k) => [k, x[k]])) };
      const art = d.typ;
      const g = json(d.gelesen), mail = json(d.mail);
      const text = [mail?.text, d.text].filter(Boolean).join('\n');
      const laufend = lauf.laufend(d, text), weiter = lauf.weiter(d, text);
      if (!brief.BRIEFARTEN.includes(art) && art !== 'Bescheid') return laufend.length || weiter || d.vorgang_id ? { laufend, weiter, kuendigung: null, vorgang: d.vorgang_id ? { id: d.vorgang_id } : null, brief: null, daten: [] } : null;
      const person = d.person_id ? get('SELECT * FROM personen WHERE id = ?', d.person_id) : null;
      const vertrag = person && d.einheit_id ? get(`SELECT id, einheit_id, ende FROM mietverhaeltnisse WHERE einheit_id = ? AND (person_id = ? OR person2_id = ?)
        ORDER BY beginn DESC LIMIT 1`, d.einheit_id, person.id, person.id) : null;
      const erfasst = vertrag && get('SELECT kuendigung_zum AS zum FROM mieterwechsel WHERE vertrag_id = ? AND kuendigung_zum IS NOT NULL', vertrag.id)?.zum;
      const eigentum = !vertrag && person && d.einheit_id ? get(`SELECT id FROM eigentum WHERE einheit_id = ? AND (person_id = ? OR person2_id = ?) ORDER BY beginn DESC LIMIT 1`, d.einheit_id, person.id, person.id) : null;
      const fremd = [...eigene().emails, ...all('SELECT strasse FROM objekte').map((o) => o.strasse).filter(Boolean),
        ...all(`SELECT wert FROM einstellungen WHERE schluessel = 'verwalter_strasse'`).map((x) => x.wert).filter(Boolean)];
      const tag = (iso) => iso?.split('-').reverse().join('.');
      return {
        laufend, weiter,
        kuendigung: art === 'Kündigung' && vertrag ? { vertrag_id: vertrag.id, erfasst: erfasst ?? null, zugang: d.erfasst?.slice(0, 10) ?? ortszeit.heute(), wunsch: brief.wirkung(text, art) ?? g?.zum ?? null } : null,
        vorgang: d.vorgang_id ? { id: d.vorgang_id } : {
          titel: [art, person ? nameVon(person.id) : d.absender].filter(Boolean).join(' – '),
          kategorie: { 'Mängelanzeige': 'Schaden / Reparatur', Schadenfall: 'Schaden / Reparatur', Widerspruch: 'Mieteranfrage', Anfrage: 'Mieteranfrage', Belegeinsicht: 'Mieteranfrage', Zahlungsproblem: 'Mieteranfrage' }[art] ?? 'Verwaltung',
          prioritaet: art === 'Anwalt / Mieterverein' ? 1 : 2, faellig: d.faellig ?? null },
        brief: vertrag || eigentum ? { an: vertrag ? `m${vertrag.id}` : `e${eigentum.id}`, objekt_id: d.objekt_id, datum: tag(d.datum) ?? null } : null,
        daten: art === 'Neue Kontaktdaten' && person ? brief.kontaktdaten(text, person, fremd) : [],
      };
    },
    // The case for a letter: house, flat, person and deadline from the document, the letter attached. Twice: the same case.
    vorgangAusDokument: (dokumentId, x = {}) => tx(() => {
      wl.zugriff('dokument', dokumentId);
      const d = get('SELECT * FROM dokumente WHERE id = ?', dokumentId);
      if (!d) throw new Error('Dokument nicht gefunden.');
      if (d.vorgang_id) return d.vorgang_id;
      const id = Number(db.prepare(`INSERT INTO vorgaenge (objekt_id, einheit_id, person_id, titel, kategorie, prioritaet, faellig, beschreibung) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(d.objekt_id, d.einheit_id, d.person_id, String(x.titel ?? '').trim() || d.titel, x.kategorie ?? 'Verwaltung', x.prioritaet === 1 ? 1 : 2, x.faellig || null,
          `Aus dem Schreiben „${d.titel}“${d.datum ? ` vom ${d.datum.split('-').reverse().join('.')}` : ''}.`).lastInsertRowid);
      db.prepare('UPDATE dokumente SET vorgang_id = ? WHERE id = ?').run(id, dokumentId);
      return id;
    }),

    // Archive listing with optional full-text search; matches come with a highlighted snippet.
    dokumentListe: ({ limit = 300, ...filter } = {}) => {
      const { fts, wo, werte } = dokumentFilter(filter);
      return all(`SELECT d.id, d.titel, d.typ, d.kategorie, d.datum, d.erfasst, d.status, d.analyse, d.name, d.datei, d.groesse, d.betrag_ct,
          d.absender, d.objekt_id, d.einheit_id, d.person_id, d.buchung_id, d.projekt_id, d.welt, d.ocr, d.seiten, o.bezeichnung AS objekt, e.bezeichnung AS einheit, ${PERSON_NAME} AS person,
          (SELECT min(x.id) FROM dokumente x WHERE ${GLEICHE_RECHNUNG('x', 'd')}) AS duplikat_von
          ${fts ? ", snippet(dokumente_fts, 1, '[', ']', ' … ', 12) AS treffer" : ''}
        FROM dokumente d ${fts ? 'JOIN dokumente_fts f ON f.rowid = d.id' : ''}
        LEFT JOIN objekte o ON o.id = d.objekt_id LEFT JOIN einheiten e ON e.id = d.einheit_id LEFT JOIN personen p ON p.id = d.person_id
        WHERE ${wo} ORDER BY ${fts ? 'rank' : "coalesce(d.datum, d.erfasst) DESC, d.id DESC"} LIMIT ?`, ...werte, limit);
    },
    // How many there are in all, however many the list shows (F-169).
    dokumentAnzahl: (filter = {}) => {
      const { fts, wo, werte } = dokumentFilter(filter);
      return get(`SELECT count(*) AS n FROM dokumente d ${fts ? 'JOIN dokumente_fts f ON f.rowid = d.id' : ''} WHERE ${wo}`, ...werte).n;
    },

    // Applies the same fields to several documents and optionally files them.
    stapelAblegen: (ids, felder, ablegen) => tx(() => {
      const erlaubt = ['objekt_id', 'einheit_id', 'projekt_id', 'person_id', 'typ', 'kategorie'];
      const keys = erlaubt.filter((k) => k in felder);
      for (const id of ids) weltPruefen(id, felder);
      // Copies of filed invoices – or the same invoice twice in the selection – are not filed: nothing changes then.
      if (ablegen) {
        const davor = new Set();
        const doppelt = ids.filter((id) => {
          const kopie = get(`SELECT status FROM dokumente WHERE id = ?`, id)?.status !== 'abgelegt' && (duplikat(id, { abgelegt: true }) || davor.has(duplikat(id)?.id));
          davor.add(id);
          return kopie;
        });
        if (doppelt.length) throw new Error(`${doppelt.length === 1 ? `„${get('SELECT titel FROM dokumente WHERE id = ?', doppelt[0]).titel}“ ist` : `${doppelt.length} Dokumente sind`} `
          + 'Duplikat(e) einer Rechnung, die es schon gibt (gleiche Nummer, gleicher Betrag, gleicher Absender). Bitte abwählen oder löschen.');
      }
      for (const id of ids) {
        const vorher = get('SELECT titel, typ, absender, datum FROM dokumente WHERE id = ?', id);
        if (keys.length) db.prepare(`UPDATE dokumente SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
          .run(...keys.map((k) => (felder[k] === '' ? null : felder[k])), id);
        titelFolgt(id, vorher);
        if (ablegen) { db.prepare(`UPDATE dokumente SET status = 'abgelegt' WHERE id = ?`).run(id); kontaktSicherstellen(id); }
        indexieren(id);
      }
      return ids.length;
    }),

    // Photos and documents linked to an object, a unit or a project (for the galleries). bildphase: only those before or after
    // a repair, 'ohne' the others.
    galerie: ({ objekt_id = null, einheit_id = null, projekt_id = null, person_id = null, vorgang_id = null, nur_bilder = false, bildphase = null } = {}) => all(`SELECT d.id, d.titel, d.typ, d.datum, d.erfasst,
        d.datei, d.name, d.einheit_id, d.status, d.bildphase, e.bezeichnung AS einheit FROM dokumente d LEFT JOIN einheiten e ON e.id = d.einheit_id
      WHERE (d.status = 'abgelegt' OR (?6 IS NOT NULL AND d.status = 'postfach')) AND ${IN_WELT('d')} AND (?1 IS NULL OR d.objekt_id = ?1) AND (?2 IS NULL OR d.einheit_id = ?2) AND (?3 IS NULL OR d.projekt_id = ?3)
        AND (?5 IS NULL OR d.person_id = ?5) AND (?6 IS NULL OR d.vorgang_id = ?6) AND (?7 IS NULL OR coalesce(d.bildphase, 'ohne') = ?7)
        AND (?4 = 0 OR lower(d.datei) GLOB '*.png' OR lower(d.datei) GLOB '*.jp*g' OR lower(d.datei) GLOB '*.webp' OR lower(d.datei) GLOB '*.gif'
          OR lower(d.datei) GLOB '*.mp4' OR lower(d.datei) GLOB '*.m4v' OR lower(d.datei) GLOB '*.mov' OR lower(d.datei) GLOB '*.webm')
      ORDER BY coalesce(d.datum, d.erfasst) DESC, d.id DESC`, objekt_id, einheit_id, projekt_id, nur_bilder ? 1 : 0, person_id, vorgang_id, bildphase),

    postfachAnzahl: () => get(`SELECT count(*) AS n FROM dokumente d WHERE d.status = 'postfach' AND ${IN_WELT('d')}`).n,
    // Inbox documents waiting in the other world only (shown as a hint, so nothing is overlooked).
    postfachAnderswo: () => get(`SELECT count(*) AS n FROM dokumente d WHERE d.status = 'postfach' AND NOT ${IN_WELT('d')}`).n,
    // Sorts a document without house and project to a world (button „Gehört zu“ in the inbox).
    dokumentWelt: (id, welt) => {
      if (!['privat', 'weg', null].includes(welt ?? null)) throw new Error('Unbekannte Welt.');
      wl.zugriff('dokument', id);
      const d = get('SELECT objekt_id, projekt_id FROM dokumente WHERE id = ?', id);
      if (!d) throw new Error('Dieses Dokument gibt es nicht (mehr).');
      if (d.objekt_id != null || d.projekt_id != null) throw new Error('Das Dokument ist schon einem Haus oder Projekt zugeordnet; seine Welt folgt daraus.');
      db.prepare('UPDATE dokumente SET welt = ? WHERE id = ?').run(welt ?? null, id);
    },

    kontoVorschlag,

    // Invoices with their booking and payment state. ueberweisbar: money we owe by it – never a credit note, and a reminder only when
    // its invoice is not here itself; else both would go into the transfer file (F-117).
    // offene: with a year, those not booked yet show as well, whatever year they are from (F-170).
    rechnungen: ({ objekt_id = null, jahr = null, offene = false } = {}) => all(`SELECT d.id, d.titel, d.datum, d.faellig, d.betrag_ct, d.absender, d.rechnungsnr,
        d.iban, d.buchung_id, d.datei, d.status, d.objekt_id, d.typ, d.vorgang_id, ${ZAHLWEG('d.buchung_id')} AS zahlweg, ${AUSZUG_AM('d.buchung_id')} AS auszug_am, ${UEBERWEISUNG_AM('d.id')} AS ueberweisung_am,
        d.typ = 'Rechnung' OR (d.typ = 'Mahnung' AND NOT EXISTS (SELECT 1 FROM dokumente x WHERE x.typ = 'Rechnung' AND x.status <> 'papierkorb'
          AND ((x.rechnungsnr IS NOT NULL AND lower(replace(x.rechnungsnr, ' ', '')) = lower(replace(d.rechnungsnr, ' ', '')))
            OR (x.betrag_ct = d.betrag_ct AND (x.absender = d.absender OR x.person_id = d.person_id))))) AS ueberweisbar,
        o.bezeichnung AS objekt, b.datum AS gebucht_am, k.id AS konto_id, k.bezeichnung AS konto, g.klasse AS gegen_klasse,
        (SELECT min(x.id) FROM dokumente x WHERE ${GLEICHE_RECHNUNG('x', 'd')}) AS duplikat_von,
        (SELECT min(x.id) FROM dokumente x WHERE ${AEHNLICHE_RECHNUNG('x', 'd')}) AS aehnlich_wie
      FROM dokumente d LEFT JOIN objekte o ON o.id = d.objekt_id LEFT JOIN buchungen b ON b.id = d.buchung_id
      LEFT JOIN konten k ON k.id = b.soll_id LEFT JOIN konten g ON g.id = b.haben_id
      WHERE d.typ IN ('Rechnung', 'Gutschrift', 'Mahnung') AND d.status <> 'papierkorb' AND ${IN_WELT('d')} AND (?1 IS NULL OR d.objekt_id = ?1)
        AND (?2 IS NULL OR substr(coalesce(d.datum, d.erfasst), 1, 4) = ?2 OR (?3 AND (d.buchung_id IS NULL OR NOT ${GILT('d.buchung_id')})))
      ORDER BY coalesce(d.datum, d.erfasst) DESC, d.id DESC`, objekt_id, jahr ? String(jahr) : null, offene ? 1 : 0),

    // One search over everything: documents (full text), people, objects, units, postings.
    suche: (q) => {
      const n = `%${norm(q)}%`;
      if (norm(q).length < 2) return { dokumente: [], personen: [], objekte: [], einheiten: [], buchungen: [] };
      const lower = (col) => `lower(replace(replace(replace(replace(coalesce(${col},''),'ä','ae'),'ö','oe'),'ü','ue'),'ß','ss'))`;
      const fts = ftsAbfrage(q);
      return {
        dokumente: fts ? all(`SELECT d.id, d.titel, d.typ, d.datum, d.datei, d.objekt_id, o.bezeichnung AS objekt, o.art AS objekt_art, d.welt,
            (SELECT bereich FROM projekte j WHERE j.id = d.projekt_id) AS projekt_welt,
            snippet(dokumente_fts, 1, '[', ']', ' … ', 10) AS treffer FROM dokumente_fts f JOIN dokumente d ON d.id = f.rowid
            LEFT JOIN objekte o ON o.id = d.objekt_id WHERE dokumente_fts MATCH ? ORDER BY rank LIMIT 20`, fts)
          .map(({ objekt_art, projekt_welt, ...d }) => ({ ...d, welt: projekt_welt ?? weltVonArt(objekt_art) ?? d.welt ?? null })) : [],
        personen: all(`SELECT p.id, ${PERSON_NAME} AS name, p.ort, p.telefon, p.email FROM personen p
          WHERE ${lower("p.vorname || ' ' || p.nachname || ' ' || coalesce(p.firma,'') || ' ' || coalesce(p.email,'') || ' ' || coalesce(p.iban,'')")} LIKE ? LIMIT 10`, n),
        objekte: all(`SELECT id, bezeichnung, art, ort FROM objekte WHERE ${lower("bezeichnung || ' ' || coalesce(strasse,'') || ' ' || coalesce(ort,'')")} LIKE ? LIMIT 10`, n)
          .map((o) => ({ ...o, welt: weltVonArt(o.art) })),
        einheiten: all(`SELECT e.id, e.bezeichnung, e.objekt_id, o.bezeichnung AS objekt, o.art FROM einheiten e JOIN objekte o ON o.id = e.objekt_id
          WHERE ${lower("e.bezeichnung || ' ' || coalesce(e.lage,'')")} LIKE ? LIMIT 10`, n).map((e) => ({ ...e, welt: weltVonArt(e.art) })),
        buchungen: all(`SELECT b.id, b.datum, b.text, b.beleg, b.betrag_ct, b.objekt_id, o.bezeichnung AS objekt, o.art FROM buchungen b
          JOIN objekte o ON o.id = b.objekt_id WHERE ${lower("coalesce(b.text,'') || ' ' || coalesce(b.beleg,'')")} LIKE ?
          ORDER BY b.datum DESC LIMIT 15`, n).map((b) => ({ ...b, welt: weltVonArt(b.art) })),
      };
    },

    indexNeuAufbauen: () => tx(() => {
      db.exec('DELETE FROM dokumente_fts');
      for (const { id } of all('SELECT id FROM dokumente')) indexieren(id);
    }),
  };
  return Object.assign(ar, neulesen({ db, all, get, tx, wl, ar, merken, indexieren, selbstErkannt, IN_WELT }),
    sammelablage({ all, get, tx, wl, ar, ordnung, zuordnungVorschlagen, stammnummer, erlaubtIn, duplikat, aehnlich, IN_WELT }));
};

module.exports.norm = norm;
module.exports.felderErkennen = felderErkennen;
