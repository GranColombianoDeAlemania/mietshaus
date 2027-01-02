// Local SQLite database: opening (migrations, triggers) and the API – a small whitelisted CRUD layer plus the
// domain modules. Schema migrations: migrationen.cjs; change stamp, context and log: aenderungen.cjs; tables: tabellen.cjs.
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const buchhaltung = require('./buchhaltung.cjs');
const { zeilePruefen } = require('./eingaben.cjs');
const ortszeit = require('./zeit.cjs');
const { selbstSql } = buchhaltung;
const abrechnung = require('./abrechnung.cjs');
const verwaltung = require('./verwaltung.cjs');
const archiv = require('./archiv.cjs');
const belegluecken = require('./belegluecken.cjs');
const automatik = require('./automatik.cjs');
const projekte = require('./projekte.cjs');
const auswertung = require('./auswertung.cjs');
const akten = require('./akten.cjs');
const darlehen = require('./darlehen.cjs');
const mieterwechsel = require('./mieterwechsel.cjs');
const kautionModul = require('./kaution.cjs');
const schadenModul = require('./schaden.cjs');
const nkversand = require('./nkversand.cjs');
const wegjahr = require('./wegjahr.cjs');
const verjaehrung = require('./verjaehrung.cjs');
const mitteilungenModul = require('./mitteilungen.cjs');
const aufgabenModul = require('./aufgaben.cjs');
const pflichtenModul = require('./pflichten.cjs');
const dauerModul = require('./dauerausgaben.cjs');
const inventarModul = require('./inventar.cjs');
const finanzenModul = require('./finanzen.cjs');
const ablaeufeModul = require('./ablaeufe.cjs');
const begehungModul = require('./begehung.cjs');
const diktatModul = require('./diktat.cjs');
const jagoModul = require('./jago.cjs');
const pruefung = require('./pruefung.cjs');
const { AKTIONEN, dokumentAblegen, abweichungen } = require('./claudeAktionen.cjs');
const bezuege = require('./claudeBezuege.cjs');
const claudeSeiten = require('./claudeSeiten.cjs');
const { vergleich: vorschlagVergleichen, ZIEL: VERGLEICH_ZIEL } = require('./claudeVergleich.cjs');
const kennzahlen = require('./kennzahlen.cjs');
const weltModul = require('./welt.cjs');
const { MIGRATIONS } = require('./migrationen.cjs');
const { UTC_JETZT, BEGRENZT, BEGRENZT_OBJEKT, kontextSetzen, aenderungenAktivieren, datenStand, protokollAktivieren } = require('./aenderungen.cjs');
const { TABLES, PERSON_NAME } = require('./tabellen.cjs');

// A contract is current when it has started and not yet ended.
const aktuell = (a) => `${a}.beginn <= date('now', 'localtime') AND (${a}.ende IS NULL OR ${a}.ende = '' OR ${a}.ende >= date('now', 'localtime'))`;

// Backups live next to the database (automatic ones, before updates and before a restore).
const sicherungsOrdner = (file) => path.join(path.dirname(path.resolve(file)), 'sicherungen');

// geraet: { id, name } of this installation (see geraet.cjs); stamps changes for a later merge.
function open(file, quelle = 'app', geraet = null, { ohneUpdateSicherung = false } = {}) {
  const db = new DatabaseSync(file);
  // Foreign keys stay off while migrations rebuild tables, so cascades cannot fire.
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = OFF; PRAGMA busy_timeout = 5000;');
  const version = db.prepare('PRAGMA user_version').get().user_version;
  if (version > MIGRATIONS.length) {
    db.close();
    throw new Error(`Die Datenbank stammt aus einer neueren Mietshaus-Version (Schema ${version}, dieses Programm kennt ${MIGRATIONS.length}). Bitte Mietshaus aktualisieren.`);
  }
  // A copy of the old state before the schema is changed.
  if (version > 0 && version < MIGRATIONS.length && file !== ':memory:' && !ohneUpdateSicherung) {
    const ordner = sicherungsOrdner(file);
    fs.mkdirSync(ordner, { recursive: true });
    const ziel = path.join(ordner, `Mietshaus-vor-Update-Schema${version}-${ortszeit.lokalZeit().replace(/:/g, '-').replace('T', '_')}.sqlite`);
    if (!fs.existsSync(ziel)) db.prepare('VACUUM INTO ?').run(ziel);
  }
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN IMMEDIATE');
    try {
      // Another process (Claude, a second device) may have migrated meanwhile.
      if (db.prepare('PRAGMA user_version').get().user_version > v) { db.exec('ROLLBACK'); continue; }
      if (typeof MIGRATIONS[v] === 'function') MIGRATIONS[v](db);
      else db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  db.exec('PRAGMA foreign_keys = ON;');
  if (geraet?.id) {
    db.prepare(`INSERT INTO geraete (id, name, zuletzt) VALUES (?, ?, ${UTC_JETZT})
      ON CONFLICT (id) DO UPDATE SET name = excluded.name, zuletzt = excluded.zuletzt`).run(geraet.id, geraet.name ?? geraet.id);
  }
  db.exec('CREATE TEMP TABLE IF NOT EXISTS kontext (schluessel TEXT PRIMARY KEY, wert TEXT)');
  kontextSetzen(db, { quelle, geraet: geraet?.id ?? null, benutzer: null, welt: null, begrenzt: null });
  protokollAktivieren(db);
  aenderungenAktivieren(db);
  return db;
}

// A person whose contracts all ended more than ten years ago and who holds no current role (GDPR: may be anonymised).
const ALTDATEN_SQL = `(EXISTS (SELECT 1 FROM mietverhaeltnisse m WHERE p.id IN (m.person_id, m.person2_id) UNION SELECT 1 FROM eigentum g WHERE p.id IN (g.person_id, g.person2_id))
  AND NOT EXISTS (SELECT 1 FROM mietverhaeltnisse m WHERE p.id IN (m.person_id, m.person2_id) AND (m.ende IS NULL OR m.ende = '' OR m.ende > date('now', '-10 years')))
  AND NOT EXISTS (SELECT 1 FROM eigentum g WHERE p.id IN (g.person_id, g.person2_id) AND (g.ende IS NULL OR g.ende = '' OR g.ende > date('now', '-10 years')))
  AND NOT EXISTS (SELECT 1 FROM rollen r WHERE r.person_id = p.id AND (r.bis IS NULL OR r.bis = '' OR r.bis >= date('now'))))`;
function api(db) {
  // Prepared statements are kept and reused: the monthly charges and open items run the same queries many times.
  const cache = new Map();
  const stmt = (sql) => {
    let s = cache.get(sql);
    if (!s) {
      if (cache.size > 800) cache.clear();
      cache.set(sql, (s = db.prepare(sql)));
    }
    return s;
  };
  const all = (sql, ...p) => stmt(sql).all(...p);
  const get = (sql, ...p) => stmt(sql).get(...p);
  let tiefe = 0;
  const tx = (fn) => {
    // A transaction started inside another one runs as part of it. IMMEDIATE takes the write lock at once, so another
    // process (Claude's MCP server) cannot decide the same thing at the same time, e.g. that a month is not charged yet.
    if (tiefe) return fn();
    db.exec('BEGIN IMMEDIATE');
    tiefe++;
    try {
      const r = fn();
      db.exec('COMMIT');
      return r;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    } finally {
      tiefe--;
    }
  };

  // Contract settings: a month of moving in or out is charged in full unless a tenancy explicitly says 'teilbetrag'
  // ('anteilig' from older versions or other callers becomes the full month); a rent including operating costs has
  // no separate operating cost amount.
  function vertragNormalisieren(table, row) {
    if (table !== 'mietverhaeltnisse' && table !== 'eigentum') return row;
    const r = { ...row };
    const erlaubt = table === 'mietverhaeltnisse' ? ['folgemonat', 'teilbetrag'] : ['folgemonat'];
    if (!r.id || 'teilmonat_beginn' in r) r.teilmonat_beginn = erlaubt.includes(r.teilmonat_beginn) ? r.teilmonat_beginn : 'voll';
    if (!r.id || 'teilmonat_ende' in r) r.teilmonat_ende = table === 'mietverhaeltnisse' && r.teilmonat_ende === 'teilbetrag' ? 'teilbetrag' : 'voll';
    if (table === 'mietverhaeltnisse') {
      if ('mietmonat_ab' in r && r.mietmonat_ab !== 'einzug') r.mietmonat_ab = 'erster';
      if ('bk_abrechnung' in r && r.bk_abrechnung !== 'wohntage') r.bk_abrechnung = 'mietmonate';
      if ('bk_art' in r && !['pauschale', 'inklusiv'].includes(r.bk_art)) r.bk_art = 'vorauszahlung';
      if (r.bk_art === 'inklusiv') r.bk_vz_ct = 0;
    }
    return r;
  }

  function save(table, row0) {
    const cols = TABLES[table];
    if (!cols) throw new Error(`Unbekannte Tabelle: ${table}`);
    const row = vertragNormalisieren(table, row0);
    const keys = cols.filter((c) => c in row);
    zeilePruefen(table, row, keys, row.id ? get(`SELECT * FROM ${table} WHERE id = ?`, row.id) : null);
    const vals = keys.map((k) => (row[k] === '' || row[k] === undefined ? null : row[k]));
    if (row.id) {
      if (keys.length) db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...vals, row.id);
      return row.id;
    }
    const r = db.prepare(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...vals);
    return Number(r.lastInsertRowid);
  }

  function remove(table, id) {
    if (!TABLES[table]) throw new Error(`Unbekannte Tabelle: ${table}`);
    if (table === 'personen') {
      const used = get(`SELECT
        (SELECT count(*) FROM mietverhaeltnisse WHERE person_id = ?1 OR person2_id = ?1) +
        (SELECT count(*) FROM eigentum WHERE person_id = ?1 OR person2_id = ?1) AS n`, id).n;
      if (used) throw new Error('Diese Person ist noch einem Miet- oder Eigentumsverhältnis zugeordnet.');
      if (get('SELECT (SELECT count(*) FROM rollen WHERE person_id = ?1) + (SELECT count(*) FROM schluesselausgaben WHERE person_id = ?1) AS n', id).n)
        throw new Error('Diese Person hat noch eine Rolle im Objekt oder ausgegebene Schlüssel.');
    }
    try {
      db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id);
    } catch (e) {
      if (/FOREIGN KEY/.test(String(e.message))) throw new Error('Der Eintrag wird an anderer Stelle noch verwendet und kann nicht gelöscht werden.');
      throw e;
    }
  }

  // Two people – or one person on two devices – at work on the same record: a form sends back the change time it was
  // loaded with (geaendert_am). When another user, or the same user on another device (e.g. changes sent later from a
  // phone that was offline), has changed the record since, saving stops with a conflict the app shows – unless the user
  // chose to overwrite (kontext 'ueberschreiben'). One's own later changes on the same device and the local mode (no
  // users) never conflict.
  function konfliktPruefen(table, row) {
    if (!row?.id || !row.geaendert_am || !TABLES[table]) return;
    const kontext = (k) => get('SELECT wert FROM temp.kontext WHERE schluessel = ?', k)?.wert ?? null;
    if (kontext('ueberschreiben') === '1') return;
    const jetzt = get(`SELECT geaendert_am, geaendert_benutzer, geaendert_von FROM ${table} WHERE id = ?`, row.id);
    if (!jetzt?.geaendert_am || jetzt.geaendert_am <= row.geaendert_am || jetzt.geaendert_benutzer == null) return;
    const selbst = String(jetzt.geaendert_benutzer) === String(kontext('benutzer'));
    if (selbst && (!jetzt.geaendert_von || jetzt.geaendert_von === kontext('geraet'))) return;
    const geraet = selbst ? get('SELECT name FROM geraete WHERE id = ?', jetzt.geaendert_von)?.name : null;
    const wer = selbst ? `du auf ${geraet ? `„${geraet}“` : 'einem anderen Gerät'}` : get('SELECT name FROM benutzer WHERE id = ?', jetzt.geaendert_benutzer)?.name ?? 'Ein anderer Benutzer';
    const um = new Date(jetzt.geaendert_am).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    const e = new Error(selbst ? `Du hast diesen Eintrag ${geraet ? `auf „${geraet}“` : 'auf einem anderen Gerät'} um ${um} Uhr geändert, nachdem er hier geöffnet wurde.`
      : `${wer} hat diesen Eintrag um ${um} Uhr geändert, nachdem du ihn geöffnet hast.`);
    e.code = 'KONFLIKT';
    e.konflikt = { wer, wann: jetzt.geaendert_am };
    throw e;
  }

  // Plausibility questions (poka-yoke): only for the app's own requests (kontext 'rueckfrage', set by the server unless
  // the user has just confirmed – header X-Bestaetigt). Imports, automatic postings, tests and Claude are not asked.
  const kontextWert = (k) => get('SELECT wert FROM temp.kontext WHERE schluessel = ?', k)?.wert ?? null;
  function rueckfrage(text) {
    if (kontextWert('rueckfrage') !== '1') return;
    const e = new Error(text);
    e.code = 'RUECKFRAGE';
    e.bestaetigen = text;
    throw e;
  }
  const de = (d) => String(d ?? '').slice(0, 10).split('-').reverse().join('.');
  const tageBis = (d) => Math.round((Date.parse(`${String(d).slice(0, 10)}T12:00:00Z`) - Date.parse(`${ortszeit.heute()}T12:00:00Z`)) / 864e5);
  const plus = (d, n) => new Date(Date.parse(`${String(d).slice(0, 10)}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  function datumPruefen(datum) {
    if (!datum) return;
    const t = tageBis(datum);
    if (t < -400) rueckfrage(`Das Buchungsdatum ${de(datum)} liegt mehr als ein Jahr zurück. Ist das Jahr richtig?`);
    if (t > 60) rueckfrage(`Das Buchungsdatum ${de(datum)} liegt ${t} Tage in der Zukunft. Ist das richtig?`);
  }
  // A payment on a tenant's account long before the lease or long after it ended (a final statement still fits).
  function buchungPruefen(b) {
    datumPruefen(b.datum);
    const gesehen = new Set();
    for (const p of b.positionen ?? []) for (const kid of [p.soll_id, p.haben_id]) {
      const k = kid && !gesehen.has(kid) && get('SELECT vertrag_typ, vertrag_id FROM konten WHERE id = ?', kid);
      gesehen.add(kid);
      if (k?.vertrag_typ !== 'miete' || !b.datum) continue;
      const v = get('SELECT m.beginn, m.ende, e.bezeichnung FROM mietverhaeltnisse m JOIN einheiten e ON e.id = m.einheit_id WHERE m.id = ?', k.vertrag_id);
      if (v && (b.datum < plus(v.beginn, -31) || (v.ende && b.datum > plus(v.ende, 400))))
        rueckfrage(`Am ${de(b.datum)} gibt es für ${v.bezeichnung} keinen laufenden Mietvertrag (${de(v.beginn)} bis ${v.ende ? de(v.ende) : 'offen'}). Trotzdem auf dieses Mieterkonto buchen?`);
    }
  }
  // Money held for the tenant cannot go below nothing (F-105): a payout or set-off above the balance is refused.
  const abrechnungsBewegung = (alt) => {
    if (alt?.abrechnung_id) throw new Error('Diese Bewegung gehört zur Kautionsabrechnung und lässt sich nicht einzeln ändern. Nimm die Abrechnung zurück, solange sie nicht überwiesen ist.');
  };
  function kautionBestandPruefen(row) {
    const alt = row.id ? get('SELECT * FROM kautionsbewegungen WHERE id = ?', row.id) : null;
    abrechnungsBewegung(alt);
    const x = { ...alt, ...row };
    const wert = (b) => (!b ? 0 : ['einzahlung', 'zinsen'].includes(b.art) ? Number(b.betrag_ct) : -Number(b.betrag_ct));
    const stand = get(`SELECT coalesce(sum(CASE WHEN art IN ('einzahlung', 'zinsen') THEN betrag_ct ELSE -betrag_ct END), 0) AS s FROM kautionsbewegungen WHERE kaution_id = ?`, x.kaution_id).s;
    if (wert(x) < wert(alt) && stand - wert(alt) + wert(x) < 0)
      throw new Error(`Das wäre mehr, als da ist: Die Kaution hat einen Bestand von ${((stand - wert(alt)) / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' })}.`);
  }
  function zaehlerPruefen(zaehlerId, datum, stand) {
    if (stand == null || stand === '') return;
    const vorher = get('SELECT datum, stand FROM zaehlerstaende WHERE zaehler_id = ? AND datum < ? ORDER BY datum DESC LIMIT 1', zaehlerId, datum);
    if (vorher && Number(stand) < Number(vorher.stand)) {
      const z = get('SELECT nummer, art FROM zaehler WHERE id = ?', zaehlerId);
      rueckfrage(`Der Stand ${String(stand).replace('.', ',')} für Zähler ${z?.nummer ?? z?.art ?? zaehlerId} ist kleiner als der vom ${de(vorher.datum)} (${String(vorher.stand).replace('.', ',')}). `
        + 'Bei einem Zählertausch bitte einen neuen Zähler anlegen. Trotzdem speichern?');
    }
    // Against the same stretch of last year: less than half or more than twice the consumption is worth a second look.
    if (vorher && Number(stand) >= Number(vorher.stand)) {
      const minus1j = (d) => `${Number(d.slice(0, 4)) - 1}${d.slice(4)}`;
      if (get('SELECT 1 FROM zaehlerstaende WHERE zaehler_id = ? AND datum <= ?', zaehlerId, minus1j(vorher.datum))) {
        const z = get('SELECT nummer, art, faktor FROM zaehler WHERE id = ?', zaehlerId);
        const vj = bh.verbrauch(zaehlerId, minus1j(vorher.datum), minus1j(datum));
        const jetzt = (Number(stand) - Number(vorher.stand)) * (z?.faktor ?? 1);
        if (vj > 0 && (jetzt < vj * 0.5 || jetzt > vj * 2)) {
          const zahl = (x) => (Math.round(x * 10) / 10).toLocaleString('de-DE');
          rueckfrage(`Zähler ${z?.nummer ?? z?.art ?? zaehlerId}: seit ${de(vorher.datum)} ${zahl(jetzt)} verbraucht, im gleichen Zeitraum des Vorjahres ${zahl(vj)} – `
            + `${jetzt < vj * 0.5 ? 'weniger als die Hälfte' : 'mehr als doppelt so viel'}. Stand richtig abgelesen? Trotzdem speichern?`);
        }
      }
    }
  }
  // A changed bank account is the usual trick of fraudulent mails: ask once more, showing old and new.
  // A deposit above three months' cold rent is void in the excess (§ 551 BGB) – ask once more.
  function kautionPruefen(row) {
    if (!row || !('kaution_ct' in row || 'kaltmiete_ct' in row)) return;
    const alt = row.id ? get('SELECT kaution_ct, kaltmiete_ct, einheit_id FROM mietverhaeltnisse WHERE id = ?', row.id) : null;
    const kaution = row.kaution_ct ?? alt?.kaution_ct, miete = row.kaltmiete_ct ?? alt?.kaltmiete_ct;
    const art = get('SELECT art FROM einheiten WHERE id = ?', row.einheit_id ?? alt?.einheit_id)?.art ?? 'Wohnung';
    if (art === 'Wohnung' && kaution > 0 && miete > 0 && kaution > 3 * miete)
      rueckfrage(`Die Kaution (${(kaution / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' })}) ist höher als drei Nettokaltmieten (${(3 * miete / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' })}). `
        + 'Was darüber liegt, ist unwirksam und muss zurückgezahlt werden (§ 551 BGB). Trotzdem speichern?');
  }
  function ibanPruefen(row) {
    if (!row?.id || !('iban' in row)) return;
    const p = get(`SELECT iban, ${PERSON_NAME} AS name FROM personen p WHERE p.id = ?`, row.id);
    const norm = (x) => String(x ?? '').replace(/\s/g, '').toUpperCase();
    if (p?.iban && norm(p.iban) !== norm(row.iban))
      rueckfrage(`Bankverbindung von ${p.name} ändern?\nBisher: ${p.iban}\nNeu: ${row.iban || '(leer)'}\nKam die neue IBAN per E-Mail, bitte vorher telefonisch bestätigen lassen – geänderte Kontodaten sind ein häufiger Betrug.`);
  }

  // Object types visible in each mode: mixed houses appear in both.
  const artenFuer = (modus) => (modus === 'weg' ? ['weg', 'gemischt'] : ['miete', 'gemischt']);

  const wl = weltModul({ get });
  // World checks for the generic save/remove/get/liste (electron/welt.cjs): the record's own world for access, and its
  // links (house, unit, project, case …), which must all lie in one world.
  const WELT_VERWEISE = {
    projekte: [['objekt', 'objekt_id'], ['einheit', 'einheit_id'], ['konto', 'kosten_konto_id']],
    projektaufgaben: [['projekt', 'projekt_id']],
    projektposten: [['projekt', 'projekt_id'], ['dokument', 'dokument_id']],
    vorgaenge: [['objekt', 'objekt_id'], ['einheit', 'einheit_id'], ['projekt', 'projekt_id'], ['vorgang', 'eltern_id'], ['projektaufgabe', 'projektaufgabe_id']],
    vorgangseintraege: [['vorgang', 'vorgang_id']],
    termine: [['objekt', 'objekt_id'], ['projekt', 'projekt_id'], ['vorgang', 'vorgang_id']],
    dokumente: [['objekt', 'objekt_id'], ['einheit', 'einheit_id'], ['projekt', 'projekt_id'], ['vorgang', 'vorgang_id'], ['buchung', 'buchung_id']],
    // Everything else that hangs on a house, unit, account or booking (central check, owner's decision E-13): a link
    // into the other world is refused, and a record of the other world is not changed or deleted by its number.
    einheiten: [['objekt', 'objekt_id']],
    selbstnutzung: [['einheit', 'einheit_id']],
    mietverhaeltnisse: [['einheit', 'einheit_id']],
    eigentum: [['einheit', 'einheit_id']],
    vertrag_einheiten: [['einheit', 'einheit_id']],
    interessenten: [['einheit', 'einheit_id']],
    umlageschluessel: [['objekt', 'objekt_id']],
    konten: [['objekt', 'objekt_id']],
    zaehler: [['objekt', 'objekt_id'], ['einheit', 'einheit_id']],
    zahler: [['konto', 'konto_id']],
    bankregeln: [['objekt', 'objekt_id'], ['konto', 'konto_id']],
    buchungsvorlagen: [['objekt', 'objekt_id'], ['konto', 'geld_id'], ['einheit', 'einheit_id']],
    dauerausgaben: [['objekt', 'objekt_id'], ['einheit', 'einheit_id'], ['konto', 'kosten_konto_id'], ['konto', 'geld_konto_id']],
    schluessel: [['objekt', 'objekt_id']],
    versicherungen: [['objekt', 'objekt_id']],
    pflichten: [['objekt', 'objekt_id'], ['einheit', 'einheit_id']],
    inventar: [['objekt', 'objekt_id'], ['einheit', 'einheit_id'], ['dokument', 'dokument_id'], ['buchung', 'buchung_id']],
    versammlungen: [['objekt', 'objekt_id']],
    tops: [['versammlung', 'versammlung_id']],
    beschluesse: [['objekt', 'objekt_id']],
    rollen: [['objekt', 'objekt_id']],
    erhaltungsverteilung: [['objekt', 'objekt_id']],
    darlehen: [['objekt', 'objekt_id']],
  };
  const EIGENE_ART = { projekte: 'projekt', projektaufgaben: 'projektaufgabe', projektposten: 'projektposten', vorgaenge: 'vorgang', termine: 'termin', dokumente: 'dokument' };
  // A garage or parking space let with a flat (F-008): of the same house, not let on its own or with another flat at
  // the same time. `zeit` of a contract: its start and end ('' or null = open).
  const VERBINDBAR = ['Garage', 'Stellplatz'];
  const { datumDe } = require('./zeit.cjs');
  const ueberschneiden = (a, b) => a.beginn <= (b.ende || '9999-12-31') && b.beginn <= (a.ende || '9999-12-31');
  function verbundenPruefen(row) {
    const alt = row.id ? get('SELECT * FROM vertrag_einheiten WHERE id = ?', row.id) ?? {} : {};
    const x = { ...alt, ...row };
    const v = get('SELECT m.*, e.objekt_id FROM mietverhaeltnisse m JOIN einheiten e ON e.id = m.einheit_id WHERE m.id = ?', x.vertrag_id);
    const e = get('SELECT * FROM einheiten WHERE id = ?', x.einheit_id);
    if (!v) throw new Error('Mietvertrag nicht gefunden.');
    if (!e) throw new Error('Einheit nicht gefunden.');
    if (!VERBINDBAR.includes(e.art)) throw new Error(`${e.bezeichnung} ist keine Garage und kein Stellplatz – nur diese lassen sich mit einem Wohnungsvertrag verbinden.`);
    if (e.objekt_id !== v.objekt_id) throw new Error(`${e.bezeichnung} gehört zu einem anderen Haus.`);
    if (e.id === v.einheit_id) throw new Error('Das ist die Einheit des Vertrags selbst.');
    if (!(Number.isInteger(Number(x.betrag_ct)) && Number(x.betrag_ct) >= 0)) throw new Error('Bitte einen Betrag von 0 € oder mehr angeben.');
    const eigen = all('SELECT beginn, ende FROM mietverhaeltnisse WHERE einheit_id = ?', e.id).find((w) => ueberschneiden(w, v));
    if (eigen) throw new Error(`${e.bezeichnung} hat in dieser Zeit einen eigenen Mietvertrag (ab ${datumDe(eigen.beginn)}).`);
    const andere = all(`SELECT m.beginn, m.ende FROM vertrag_einheiten z JOIN mietverhaeltnisse m ON m.id = z.vertrag_id
      WHERE z.einheit_id = ? AND z.vertrag_id <> ?`, e.id, v.id).find((w) => ueberschneiden(w, v));
    if (andere) throw new Error(`${e.bezeichnung} ist in dieser Zeit schon mit einem anderen Vertrag verbunden.`);
  }
  // A contract of its own for a garage let with a flat at the same time.
  function eigenerVertragPruefen(row) {
    const alt = row.id ? get('SELECT * FROM mietverhaeltnisse WHERE id = ?', row.id) ?? {} : {};
    const x = { ...alt, ...row };
    if (!x.einheit_id || !x.beginn) return;
    const e = get('SELECT bezeichnung FROM einheiten WHERE id = ?', x.einheit_id);
    const mit = all(`SELECT m.beginn, m.ende FROM vertrag_einheiten z JOIN mietverhaeltnisse m ON m.id = z.vertrag_id WHERE z.einheit_id = ? AND m.id <> ?`, x.einheit_id, x.id ?? -1)
      .find((w) => ueberschneiden(w, x));
    if (mit) throw new Error(`${e?.bezeichnung ?? 'Diese Einheit'} ist in dieser Zeit mit dem Vertrag einer Wohnung verbunden (ab ${datumDe(mit.beginn)}).`);
  }

  function weltPruefen(table, row) {
    // A user kept to one world (E-14) changes no house of the other world.
    if (table === 'objekte' && row?.id) begrenztPruefen(row.id);
    const verweise = WELT_VERWEISE[table];
    if (!verweise || !row) return;
    if (row.id && EIGENE_ART[table]) wl.zugriff(EIGENE_ART[table], row.id);
    const alt = row.id ? get(`SELECT * FROM ${table} WHERE id = ?`, row.id) ?? {} : {};
    const teile = verweise.map(([art, spalte]) => [art, spalte in row ? row[spalte] : alt[spalte]]);
    // A new or changed link must point into the world being worked in.
    verweise.forEach(([art, spalte], i) => { if (teile[i][1] != null && teile[i][1] !== alt[spalte]) wl.zugriff(art, teile[i][1]); });
    // A record without a world of its own is reached through its links: not changed from the other world.
    if (row.id && !EIGENE_ART[table]) verweise.forEach(([art, spalte]) => { if (alt[spalte] != null) wl.zugriff(art, alt[spalte]); });
    if (table === 'projekte' && row.id) teile.push(['projekt', row.id]);
    wl.gleich(...teile);
  }
  // The same for a deleted record brought back from the change log (rueckgaengig): it does not exist yet, so its world
  // comes from its links and its own world column. Returns those world columns, which the form (TABLES) leaves out –
  // without them a WEG project came back as a private one (F-033).
  // A user kept to one world (E-14): every function taking a house, flat or project by its number checks that record's
  // world first, so the limit holds for the specialist functions too (an annual statement, a booking), not only for the
  // lists. The numbers are found by the parameter names, so a new function with `objektId` is covered without a list.
  // kontoId is a house account, except in the finances (fin…), where it is an account of the world's own money.
  const BEGRENZT_PARAM = { objektId: 'objekt', objekt_id: 'objekt', einheitId: 'einheit', projektId: 'projekt', dokumentId: 'dokument', vertragId: 'vertrag', kontoId: 'konto', abrechnungId: 'abrechnung', vorgangId: 'vorgang', versammlungId: 'versammlung', topId: 'top', umlaufId: 'umlauf' };
  const begrenztArt = (fn, param) => (param === 'kontoId' && fn.startsWith('fin') ? 'fin_konto' : BEGRENZT_PARAM[param]);
  const begrenztWelt = (art, id) => (art === 'abrechnung' ? wl.von('objekt', get('SELECT objekt_id FROM abrechnungen WHERE id = ?', id)?.objekt_id) : art === 'vertrag' ? wl.von('einheit', get('SELECT einheit_id FROM mietverhaeltnisse WHERE id = ?', id)?.einheit_id) : wl.von(art, id));
  const parameterNamen = (fn) => {
    const q = Function.prototype.toString.call(fn);
    const m = /^(?:async\s*)?(?:function\s*\w*\s*)?\(([^)]*)\)/.exec(q) ?? /^(?:async\s+)?(\w+)\s*=>/.exec(q);
    return m ? m[1].split(',').map((x) => /^\s*(\w+)/.exec(x)?.[1] ?? null) : [];
  };
  // Functions whose first number is a record of this table, whatever the parameter is called (F-127).
  const BEGRENZT_TABELLE = Object.fromEntries(Object.entries({
    konten: 'kontoLoeschen', ratenplaene: 'ratenplanSetzen ratenplanStand', zaehlerstaende: '',
    buchungen: 'doppelteStornieren buchungStornieren buchungenPruefen buchungLoeschen zahlungZuordnen zahlungZuordnung rechnungGebucht belegVerknuepfen belegNichtNoetig kautionZuBuchung',
    zaehler: 'verbrauch zaehlerstaende', kautionen: 'kautionsbewegungen kautionZinsVorschlag', schluessel: 'schluesselausgabenListe',
    dokumente: 'ablageStimmt bildStichworteSetzen dokumenteZusammenfuegbar dokumenteZusammengefuegt kontaktAusSteller kontaktSicherstellen dokumentDuplikat dokumentAehnlich analyseSpeichern analyseFehler analyseZuruecksetzen analyseBeginnen neuLesenErgebnis neuLesenFehler neuLesenVerworfen neuLesenBleibt dokumentZuordnen belegAufteilung belegBuchen rechnungWieBisher bekannteBuchen',
    pflichten: 'pflichtErledigen pflichtVerlauf', vorgaenge: 'ablaufSchritte', begehungen: 'begehung begehungMangel',
    uebergaben: 'uebergabe uebergabePruefen uebergabeBestaetigung uebergabeLoeschen uebergabeOeffnen', darlehen: 'tilgungsplan darlehenAuszahlungBuchen darlehenRateBuchen',
    kautionsabrechnungen: 'kautionBrief kautionAusgezahlt kautionZuruecknehmen', interessenten: 'zusage', projektposten: 'einkaufGekauft angebotAnnehmen',
    vorgangsposten: 'schadenAngebotAnnehmen schadenErledigt schadenPostenLoeschen', umlageschluessel: 'setzeWerte werteAusStammdaten', objekte: 'objektArchivieren',
  }).flatMap(([t, namen]) => namen.split(' ').filter(Boolean).map((n) => [n, t])));
  // Links in an object handed over ({ objekt_id, … }); vertrag_id is left out, it may be a tenancy or an ownership.
  const BEGRENZT_FELD = { objekt_id: 'objekt', einheit_id: 'einheit', projekt_id: 'projekt', konto_id: 'konto', dokument_id: 'dokument', vorgang_id: 'vorgang' };
  // The world of a row: that of the record itself where it has one, else of what it hangs on.
  const BEGRENZT_VERWEISE = {
    kautionen: [['mietverhaeltnisse', 'vertrag_id']], kautionsbewegungen: [['kautionen', 'kaution_id']], kautionsabrechnungen: [['kautionen', 'kaution_id']],
    schluesselausgaben: [['schluessel', 'schluessel_id']], uebergaben: [['einheit', 'einheit_id']], zaehlerstaende: [['zaehler', 'zaehler_id']],
    ratenplaene: [['konto', 'konto_id']], begehungen: [['objekt', 'objekt_id']], vorgangsposten: [['vorgang', 'vorgang_id']], buchungen: [['objekt', 'objekt_id']],
  };
  const begrenztVerweise = (table, row) => (table === 'anpassungen' ? [[row.vertrag_typ === 'weg' ? 'eigentum' : 'mietverhaeltnisse', 'vertrag_id']]
    : BEGRENZT_VERWEISE[table] ?? WELT_VERWEISE[table] ?? []);
  const istTabelle = (art) => art === 'zaehler' || art === 'schluessel' || art === 'eigentum' || art === 'mietverhaeltnisse' || art === 'kautionen';
  function zeileFremd(table, row, b, bekannt = new Map()) {
    const fremd = (w) => (w === 'privat' || w === 'weg') && w !== b;
    if (!row) return false;
    if (table === 'objekte') return fremd(weltModul.weltVonArt(row.art ?? (row.id ? get('SELECT art FROM objekte WHERE id = ?', row.id)?.art : null)));
    const teile = EIGENE_ART[table] && row.id ? [[EIGENE_ART[table], 'id']] : begrenztVerweise(table, row);
    return teile.some(([art, spalte]) => {
      if (row[spalte] == null || row[spalte] === '') return false;
      const key = `${art}:${row[spalte]}`;
      if (!bekannt.has(key)) bekannt.set(key, istTabelle(art) ? datensatzFremd(art, row[spalte], b, bekannt) : fremd(wl.von(art, row[spalte])));
      return bekannt.get(key);
    });
  }
  const datensatzFremd = (table, id, b, bekannt) => zeileFremd(table, get(`SELECT * FROM ${table} WHERE id = ?`, id), b, bekannt);
  // Functions that get the kind of a record and its number as their first two arguments.
  const BEGRENZT_ART_NUMMER = new Set(['kontoVon', 'notizSpeichern']);
  const BEGRENZT_ZIEL = { einheit: 'einheiten', miete: 'mietverhaeltnisse', weg: 'eigentum', objekt: 'objekte' };
  function begrenzungAnlegen(ziel) {
    const verboten = (b) => { throw new Error(`Dein Zugang gilt nur für die Welt ${weltModul.NAME[b]}.`); };
    const begrenzt = () => get(`SELECT ${BEGRENZT} AS w`)?.w;
    const { get: lesen, liste, save: sichern, remove, protokollDatensatz } = ziel;
    // The generic functions: a record of the other world is neither read, listed, changed nor deleted by its number.
    ziel.get = (table, id) => { const r = lesen(table, id), b = r && begrenzt(); if (b && zeileFremd(table, r, b)) verboten(b); return r; };
    ziel.liste = (table, ...rest) => { const r = liste(table, ...rest), b = begrenzt(), bekannt = new Map(); return b ? r.filter((x) => !zeileFremd(table, x, b, bekannt)) : r; };
    ziel.save = (table, row) => {
      const b = TABLES[table] && row && begrenzt();
      if (b && ((row.id && datensatzFremd(table, row.id, b)) || zeileFremd(table, { ...(row.id && table === 'anpassungen' ? get('SELECT * FROM anpassungen WHERE id = ?', row.id) : null), ...row }, b))) verboten(b);
      return sichern(table, row);
    };
    ziel.remove = (table, id) => { const b = TABLES[table] && begrenzt(); if (b && datensatzFremd(table, id, b)) verboten(b); return remove(table, id); };
    ziel.protokollDatensatz = (tabelle, id) => { const b = TABLES[tabelle] && begrenzt(); if (b && datensatzFremd(tabelle, id, b)) verboten(b); return protokollDatensatz(tabelle, id); };
    for (const [name, fn] of Object.entries(ziel)) {
      if (typeof fn !== 'function' || ['get', 'liste', 'save', 'remove', 'protokollDatensatz'].includes(name)) continue;
      const stellen = parameterNamen(fn).map((n, i) => [i, begrenztArt(name, n)]).filter(([, art]) => art);
      const tabelle = BEGRENZT_TABELLE[name];
      ziel[name] = function (...args) {
        const b = begrenzt();
        if (b) {
          for (const [i, art] of stellen) {
            const w = args[i] == null || args[i] === '' ? null : begrenztWelt(art, args[i]);
            if ((w === 'privat' || w === 'weg') && w !== b) verboten(b);
          }
          if (BEGRENZT_ART_NUMMER.has(name) && BEGRENZT_ZIEL[args[0]] && datensatzFremd(BEGRENZT_ZIEL[args[0]], args[1], b)) verboten(b);
          if (tabelle) for (const id of [args[0]].flat()) if (id != null && datensatzFremd(tabelle, id, b)) verboten(b);
          for (const x of args) if (x && typeof x === 'object' && !Array.isArray(x)) for (const [feld, art] of Object.entries(BEGRENZT_FELD)) {
            const w = x[feld] == null || x[feld] === '' ? null : wl.von(feld === 'konto_id' && name.startsWith('fin') ? 'fin_konto' : art, x[feld]);
            if ((w === 'privat' || w === 'weg') && w !== b) verboten(b);
          }
        }
        return fn.apply(this, args);
      };
      ziel[name].begrenzt = stellen.length;
    }
  }
  function begrenztPruefen(objektId) {
    const b = get(`SELECT ${BEGRENZT} AS w`)?.w;
    const w = b && weltModul.weltVonArt(get('SELECT art FROM objekte WHERE id = ?', objektId)?.art);
    if (w && w !== 'beide' && w !== b) throw new Error(`Dein Zugang gilt nur für die Welt ${weltModul.NAME[b]}.`);
  }
  function weltWiederherstellen(table, alt) {
    const teile = (WELT_VERWEISE[table] ?? []).map(([art, spalte]) => [art, alt[spalte] ?? null]);
    for (const [art, id] of teile) if (id != null) wl.zugriff(art, id);
    wl.gleich(...teile);
    const eigene = table === 'projekte' ? alt.bereich : table === 'dokumente' && alt.objekt_id == null && alt.projekt_id == null ? alt.welt : null;
    const jetzt = wl.aktuelle();
    if ((eigene === 'privat' || eigene === 'weg') && jetzt && eigene !== jetzt)
      throw new Error(`Dieser Eintrag gehört zur Welt ${weltModul.NAME[eigene]}. Wechsle oben links die Welt, um ihn wiederherzustellen.`);
    const gibt = (t, id) => id != null && !!get(`SELECT 1 FROM ${t} WHERE id = ?`, id);
    if (table === 'projekte') return ['bereich'].filter((k) => k in alt);
    if (table === 'dokumente') return ['welt', ...(gibt('projekte', alt.projekt_id) ? ['projekt_id'] : []), ...(gibt('vorgaenge', alt.vorgang_id) ? ['vorgang_id'] : [])].filter((k) => k in alt);
    return [];
  }
  // A world condition for liste() on these tables.
  const weltListe = (table) => ({
    projekte: `(${weltModul.KW} IS NULL OR bereich = ${weltModul.KW})`,
    projektaufgaben: weltModul.projektSql('projekt_id', '0'), projektposten: weltModul.projektSql('projekt_id', '0'),
    vorgaenge: weltModul.zeileSql(table), termine: weltModul.zeileSql(table), dokumente: weltModul.zeileSql(table, weltModul.dokumentOhne(table)),
  })[table];

  const bh = buchhaltung({ db, all, get, tx, save, aktuell, PERSON_NAME });
  bh.syncKonten();
  bh.umstellungMonatlich();
  const ab = abrechnung({ db, all, get, tx, PERSON_NAME, bh, rueckfrage });
  const vw = verwaltung({ db, all, get, tx, PERSON_NAME, bh, wl });
  const ar = archiv({ db, all, get, tx, PERSON_NAME, wl });
  const bl = belegluecken({ db, all, get, tx, bh, ar, wl, IN_WELT: (a) => weltModul.zeileSql(a, weltModul.dokumentOhne(a)), haeuser: (modus) => alles.objekte(modus) });
  const mt = mitteilungenModul({ db, all, get, tx });
  const af = aufgabenModul({ db, all, get, tx, PERSON_NAME, wl });
  const pf = pflichtenModul({ db, all, get, tx, PERSON_NAME });
  const da = dauerModul({ db, all, get, tx, bh });
  const za = require('./zahler.cjs')({ db, all, get, tx, alle: () => alles });
  const mo = require('./monat.cjs')({ all, get, bh, alle: () => alles });
  const iv = inventarModul({ db, all, get, tx });
  const al = ablaeufeModul({ db, all, get, tx });
  const bg = begehungModul({ db, all, get, tx, ablaufStarten: al.ablaufStarten, wl });
  const dk = diktatModul({ all });
  const jg = jagoModul({ db, all, get });

  // Master data changes can create or rename accounts.
  const SYNC = new Set(['objekte', 'einheiten', 'personen', 'mietverhaeltnisse', 'eigentum']);
  // Contract changes reach the monthly charges at once (see bh.sollAutomatisch).
  const vertragVon = (table, id) => (table === 'mietverhaeltnisse' ? { typ: 'miete', id } : table === 'eigentum' ? { typ: 'weg', id }
    : table === 'anpassungen' ? (({ vertrag_typ, vertrag_id }) => ({ typ: vertrag_typ, id: vertrag_id }))(get('SELECT vertrag_typ, vertrag_id FROM anpassungen WHERE id = ?', id) ?? {})
      : table === 'vertrag_einheiten' ? { typ: 'miete', id: get('SELECT vertrag_id FROM vertrag_einheiten WHERE id = ?', id)?.vertrag_id }
        : null);
  const sollNachziehen = (v) => { if (v?.typ && v.id) bh.sollAutomatisch(v.typ, v.id); };

  const basis = {
    einstellungen: () => Object.fromEntries(all('SELECT schluessel, wert FROM einstellungen').map((r) => [r.schluessel, r.wert])),
    setzeEinstellungen: (werte) => tx(() => {
      // The lock (GoBD) only moves forward: it cannot be taken back or removed (F-003).
      if (werte && 'festgeschrieben_bis' in werte) {
        const bisher = get(`SELECT wert FROM einstellungen WHERE schluessel = 'festgeschrieben_bis'`)?.wert || null;
        const neu = werte.festgeschrieben_bis ? String(werte.festgeschrieben_bis) : null;
        if (neu && !/^\d{4}-\d{2}-\d{2}$/.test(neu)) throw new Error('Bitte ein gültiges Datum für die Festschreibung angeben.');
        if (bisher && (!neu || neu < bisher)) throw new Error('Eine Festschreibung kann nicht zurückgenommen werden.');
      }
      const st = db.prepare(`INSERT INTO einstellungen (schluessel, wert) VALUES (?, ?)
        ON CONFLICT (schluessel) DO UPDATE SET wert = excluded.wert`);
      for (const [k, v] of Object.entries(werte)) st.run(k, v == null ? null : String(v));
    }),
    // A contract and its charges are saved together or not at all.
    save: (table, row) => tx(() => {
      if (!TABLES[table]) throw new Error(`Unbekannte Tabelle: ${table}`);
      weltPruefen(table, row);
      konfliktPruefen(table, row);
      if (table === 'personen') ibanPruefen(row);
      // A slip in the year („0027“) would hide a contract from every list, so it is refused by name.
      if (table === 'mietverhaeltnisse' || table === 'eigentum') for (const [k, name] of [['beginn', 'Beginn'], ['ende', 'Ende']])
        if (/^\d{4}-/.test(row[k] ?? '') && !/^(1[89]|20|21)/.test(row[k])) throw new Error(`${name}: Bitte das Datum mit vierstelligem Jahr angeben, z. B. 01.03.2027.`);
      if (table === 'mietverhaeltnisse') kautionPruefen(row);
      // Nothing agreed: rent is due by the 3rd working day (§ 556b Abs. 1 BGB) – as the contract form suggests – not on
      // calendar day 3 (the column's old default, F-006).
      if (table === 'mietverhaeltnisse' && !row.id && (row.faelligkeitstag == null || row.faelligkeitstag === '')) row = { ...row, faelligkeitstag: 0 };
      // Calibration period (MessEV Anhang B): cold water 6, hot water and heat meters 5, gas 8, electricity 8 years – to the
      // end of the year. Suggested when a meter gets its installation date and no calibration date is entered.
      if (table === 'zaehler' && row.einbau && !row.eichung_bis && !(row.id && get("SELECT eichung_bis FROM zaehler WHERE id = ? AND coalesce(eichung_bis, '') <> ''", row.id))) {
        const art = row.art ?? (row.id ? get('SELECT art FROM zaehler WHERE id = ?', row.id)?.art : null);
        const jahre = { kaltwasser: 6, warmwasser: 5, waerme: 5, gas: 8, strom: 8 }[art];
        if (jahre) row = { ...row, eichung_bis: `${Number(String(row.einbau).slice(0, 4)) + jahre}-12-31` };
      }
      if (table === 'kautionsbewegungen') kautionBestandPruefen(row);
      if (table === 'zaehlerstaende' && row?.zaehler_id) zaehlerPruefen(row.zaehler_id, row.datum, row.stand);
      // A contested or annulled resolution keeps its wording and announced result; only status, note and court change
      // (§ 24 Abs. 7 S. 3, § 44 WEG – owner's decision on F-028).
      if (table === 'vertrag_einheiten') verbundenPruefen(row);
      if (table === 'mietverhaeltnisse' && ('einheit_id' in row || 'beginn' in row || 'ende' in row)) eigenerVertragPruefen(row);
      if (table === 'beschluesse' && row.id) {
        const alt = get('SELECT nr, status, titel, text, ergebnis FROM beschluesse WHERE id = ?', row.id);
        if (alt && ['angefochten', 'aufgehoben'].includes(alt.status))
          for (const f of ['titel', 'text', 'ergebnis'])
            if (f in row && (row[f] ?? '') !== (alt[f] ?? ''))
              throw new Error(`Beschluss Nr. ${alt.nr} ist ${alt.status} – Wortlaut und Ergebnis bleiben unverändert. Ändern lassen sich Status, Vermerk und Gericht.`);
      }
      // A recurring expense keeps the day of its first date (the 31st stays the last day of shorter months).
      if (table === 'dauerausgaben' && row.naechste && (!row.id || 'naechste' in row)) row = { ...row, tag: Number(String(row.naechste).slice(8, 10)) };
      let id;
      try { id = save(table, row); } catch (e) {
        // A broken database rule reaches the user (and Claude) in plain German, not as SQLite text (F-070).
        const m = String(e?.message ?? '');
        const feld = (x) => x.split(',').map((c) => c.trim().split('.').pop().replace(/_id$/, '').replace(/_/g, ' ')).join(', ');
        const doppelt = /^UNIQUE constraint failed: (.*)$/.exec(m), leer = /^NOT NULL constraint failed: (.*)$/.exec(m);
        if (doppelt) throw new Error(`Einen Eintrag mit diesen Angaben (${feld(doppelt[1])}) gibt es schon.`);
        if (leer) throw new Error(`Eine Pflichtangabe fehlt: ${feld(leer[1])}.`);
        if (/^FOREIGN KEY constraint failed/.test(m)) throw new Error('Einen verknüpften Eintrag (z. B. Person, Haus oder Konto) gibt es nicht oder nicht mehr.');
        if (/^CHECK constraint failed/.test(m)) throw new Error('Eine Angabe hat einen ungültigen Wert.');
        throw e;
      }
      // A new project lies in the world of its house, else in the one being worked in.
      if (table === 'projekte' && !row.id) db.prepare('UPDATE projekte SET bereich = ? WHERE id = ?').run(wl.fuerNeu(row.objekt_id), id);
      if (SYNC.has(table)) bh.syncKonten();
      sollNachziehen(vertragVon(table, id));
      // A new tenant entered by hand ticks the step of the running change as well.
      if (table === 'mietverhaeltnisse') mw.wechselAbgleich(get('SELECT einheit_id FROM mietverhaeltnisse WHERE id = ?', id).einheit_id);
      return id;
    }),
    remove: (table, id) => {
      if (!TABLES[table]) throw new Error(`Unbekannte Tabelle: ${table}`);
      if (EIGENE_ART[table]) wl.zugriff(EIGENE_ART[table], id);
      else if (WELT_VERWEISE[table]) {
        const alt = get(`SELECT * FROM ${table} WHERE id = ?`, id) ?? {};
        for (const [art, spalte] of WELT_VERWEISE[table]) if (alt[spalte] != null) wl.zugriff(art, alt[spalte]);
      }
      if (table === 'kautionsbewegungen') abrechnungsBewegung(get('SELECT * FROM kautionsbewegungen WHERE id = ?', id));
      // Recorded deposit payments are the tenant's money held in trust (§ 551 Abs. 3 BGB): they keep the contract, its
      // unit and its house, as payments in the books do (F-031). A deposit only set up, without payments, does not.
      const kautionDran = { mietverhaeltnisse: 'k.vertrag_id = ?1', einheiten: 'k.vertrag_id IN (SELECT id FROM mietverhaeltnisse WHERE einheit_id = ?1)',
        objekte: 'k.vertrag_id IN (SELECT m.id FROM mietverhaeltnisse m JOIN einheiten e ON e.id = m.einheit_id WHERE e.objekt_id = ?1)' }[table];
      if (kautionDran && get(`SELECT count(*) AS n FROM kautionsbewegungen b JOIN kautionen k ON k.id = b.kaution_id WHERE ${kautionDran}`, id).n)
        throw new Error('Dazu sind Kautionszahlungen erfasst; sie müssen erhalten bleiben. Trage stattdessen ein Vertragsende ein und rechne die Kaution ab.');
      if (table === 'beschluesse') {
        // The counter keeps the number of a deleted entry, so it is never given again.
        const b = get('SELECT objekt_id, nr FROM beschluesse WHERE id = ?', id);
        if (b) db.prepare(`INSERT INTO einstellungen (schluessel, wert) VALUES (?, ?) ON CONFLICT (schluessel) DO UPDATE SET wert = max(CAST(wert AS INTEGER), CAST(excluded.wert AS INTEGER))`)
          .run(`beschluss_nr_${b.objekt_id}`, String(get('SELECT max(nr) AS n FROM beschluesse WHERE objekt_id = ?', b.objekt_id).n ?? b.nr));
      }
      if (table === 'anpassungen' || table === 'vertrag_einheiten') {
        const v = vertragVon(table, id);
        remove(table, id);
        sollNachziehen(v);
        return;
      }
      if (table === 'mietverhaeltnisse' || table === 'eigentum') {
        // A contract whose account only carries the automatic monthly charges (e.g. one entered by mistake) can be
        // deleted together with them; payments or other postings keep it.
        const typ = table === 'eigentum' ? 'weg' : 'miete';
        const k = bh.kontoVon(typ, id);
        if (k) {
          if (get(`SELECT count(*) AS n FROM buchungen WHERE (soll_id = ?1 OR haben_id = ?1) AND NOT (art = 'soll' AND monat IS NOT NULL AND soll_id = ?1)`, k.id).n)
            throw new Error('Zu diesem Vertrag gibt es Zahlungen oder andere Buchungen. Trage stattdessen ein Vertragsende ein.');
          if (get('SELECT (SELECT count(*) FROM mahnungen WHERE konto_id = ?1) + (SELECT count(*) FROM ratenplaene WHERE konto_id = ?1) AS n', k.id).n)
            throw new Error('Zu diesem Vertrag gibt es Mahnungen oder Ratenpläne. Trage stattdessen ein Vertragsende ein.');
          return tx(() => {
            db.prepare(`DELETE FROM buchungen WHERE soll_id = ? AND art = 'soll' AND monat IS NOT NULL`).run(k.id);
            db.prepare('DELETE FROM anpassungen WHERE vertrag_typ = ? AND vertrag_id = ?').run(typ, id);
            remove(table, id);
            bh.syncKonten();
          });
        }
      }
      if (table === 'einheiten' && get(`SELECT count(*) AS n FROM buchungen b JOIN konten k ON k.id IN (b.soll_id, b.haben_id)
          WHERE (k.vertrag_typ = 'miete' AND k.vertrag_id IN (SELECT id FROM mietverhaeltnisse WHERE einheit_id = ?1))
             OR (k.vertrag_typ = 'weg' AND k.vertrag_id IN (SELECT id FROM eigentum WHERE einheit_id = ?1))`, id).n)
        throw new Error('Für Verträge dieser Einheit gibt es Buchungen; die Einheit kann nicht gelöscht werden.');
      // The same for the whole house: its books stay (F-027). Only the automatic monthly charges of a house entered by
      // mistake go with it, as with a contract.
      if (table === 'objekte') {
        if (get(`SELECT count(*) AS n FROM buchungen WHERE objekt_id = ? AND NOT (art = 'soll' AND monat IS NOT NULL)`, id).n)
          throw new Error('Zu diesem Haus gibt es Zahlungen oder andere Buchungen; sie müssen erhalten bleiben. Das Haus kann deshalb nicht gelöscht werden – archiviere es stattdessen.');
        if (get(`SELECT (SELECT count(*) FROM mahnungen WHERE konto_id IN (SELECT id FROM konten WHERE objekt_id = ?1))
            + (SELECT count(*) FROM ratenplaene WHERE konto_id IN (SELECT id FROM konten WHERE objekt_id = ?1)) AS n`, id).n)
          throw new Error('Zu diesem Haus gibt es Mahnungen oder Ratenpläne; sie müssen erhalten bleiben. Das Haus kann deshalb nicht gelöscht werden.');
      }
      remove(table, id);
      if (SYNC.has(table)) bh.syncKonten();
    },
    // Lists a table, optionally filtered by whitelisted columns, e.g. liste('versicherungen', { objekt_id: 3 }).
    liste: (table, filter = {}, order = 'id') => {
      const cols = TABLES[table];
      if (!cols) throw new Error(`Unbekannte Tabelle: ${table}`);
      const keys = Object.keys(filter).filter((k) => cols.includes(k) || k === 'id');
      if (!/^[a-z_]+( DESC)?(, [a-z_]+( DESC)?)*$/.test(order)) throw new Error('Ungültige Sortierung');
      const bedingungen = [...keys.map((k) => `${k} = ?`), weltListe(table)].filter(Boolean);
      return all(`SELECT * FROM ${table} ${bedingungen.length ? 'WHERE ' + bedingungen.join(' AND ') : ''} ORDER BY ${order}`,
        ...keys.map((k) => filter[k]));
    },
    get: (table, id) => {
      if (!TABLES[table]) throw new Error(`Unbekannte Tabelle: ${table}`);
      if (EIGENE_ART[table]) wl.zugriff(EIGENE_ART[table], id);
      return get(`SELECT * FROM ${table} WHERE id = ?`, id);
    },

    // archiv: true lists only the archived houses (else they are left out).
    objekte: (modus, { archiv = false } = {}) => {
      const [a, b] = artenFuer(modus);
      return all(`SELECT o.*,
          (SELECT count(*) FROM einheiten e WHERE e.objekt_id = o.id) AS anzahl_einheiten,
          (SELECT round(sum(wohnflaeche), 2) FROM einheiten e WHERE e.objekt_id = o.id) AS flaeche
        FROM objekte o WHERE o.art IN (?, ?) AND (o.archiviert IS NOT NULL) = ? AND ${BEGRENZT_OBJEKT('o.art')} ORDER BY o.bezeichnung`, a, b, archiv ? 1 : 0);
    },
    // Archive a house (an = true) or bring it back. Only without running contracts: an archived house charges nothing
    // and shows in no list, so a running tenancy or ownership would be forgotten.
    objektArchivieren: (id, an = true) => tx(() => {
      const o = get('SELECT id, bezeichnung FROM objekte WHERE id = ?', id);
      if (!o) throw new Error('Haus nicht gefunden.');
      if (an) {
        const t = ortszeit.heute();
        const laufend = ['mietverhaeltnisse', 'eigentum'].reduce((n, tab) => n + get(`SELECT count(*) AS n FROM ${tab} v JOIN einheiten e ON e.id = v.einheit_id
          WHERE e.objekt_id = ?1 AND (v.ende IS NULL OR v.ende = '' OR v.ende >= ?2)`, id, t).n, 0);
        if (laufend) throw new Error(`${o.bezeichnung} hat noch ${laufend === 1 ? 'einen laufenden Vertrag' : `${laufend} laufende Verträge`}. Trage zuerst das Vertragsende ein.`);
      }
      db.prepare('UPDATE objekte SET archiviert = ? WHERE id = ?').run(an ? ortszeit.heute() : null, id);
      return an ? 'archiviert' : 'zurückgeholt';
    }),

    // Units with their current tenant and owner, so both modes can show the other side.
    einheiten: (objektId) => all(`SELECT e.*,
        (SELECT ${PERSON_NAME} FROM mietverhaeltnisse m JOIN personen p ON p.id = m.person_id
          WHERE m.einheit_id = e.id AND ${aktuell('m')} ORDER BY m.beginn DESC LIMIT 1) AS mieter,
        (SELECT m.person_id FROM mietverhaeltnisse m WHERE m.einheit_id = e.id AND ${aktuell('m')} ORDER BY m.beginn DESC LIMIT 1) AS mieter_id,
        (SELECT m.id FROM mietverhaeltnisse m WHERE m.einheit_id = e.id AND ${aktuell('m')} ORDER BY m.beginn DESC LIMIT 1) AS mietvertrag_id,
        (SELECT ${PERSON_NAME} FROM eigentum g JOIN personen p ON p.id = g.person_id
          WHERE g.einheit_id = e.id AND ${aktuell('g')} ORDER BY g.beginn DESC LIMIT 1) AS eigentuemer,
        (SELECT g.person_id FROM eigentum g WHERE g.einheit_id = e.id AND ${aktuell('g')} ORDER BY g.beginn DESC LIMIT 1) AS eigentuemer_id,
        (SELECT g.id FROM eigentum g WHERE g.einheit_id = e.id AND ${aktuell('g')} ORDER BY g.beginn DESC LIMIT 1) AS eigentum_id,
        CASE WHEN ${selbstSql('e', "date('now', 'localtime')")} OR coalesce((SELECT max(g.selbstnutzer) FROM eigentum g WHERE g.einheit_id = e.id AND ${aktuell('g')}), 0) = 1
          THEN 1 ELSE 0 END AS selbstgenutzt
      FROM einheiten e WHERE e.objekt_id = ? ORDER BY e.nr`, objektId),

    personen: () => all(`SELECT p.*, ${PERSON_NAME} AS name,
        (SELECT count(*) FROM mietverhaeltnisse m WHERE m.person_id = p.id OR m.person2_id = p.id) AS anz_miete,
        (SELECT count(*) FROM eigentum g WHERE g.person_id = p.id OR g.person2_id = p.id) AS anz_eigentum,
        ${ALTDATEN_SQL} AS anonymisierbar
      FROM personen p ORDER BY p.nachname, p.vorname, p.firma`),
    // GDPR, Art. 15: everything the app holds about one person, for a copy to hand over.
    // A note in the history of a person, unit, contract or house. @login mentions a user: they get it in the bell.
    notizSpeichern: (zielTyp, zielId, text) => tx(() => {
      const t = String(text ?? '').trim();
      if (!t) throw new Error('Bitte einen Text eingeben.');
      if (!['person', 'einheit', 'miete', 'weg', 'objekt'].includes(zielTyp)) throw new Error('Unbekanntes Ziel.');
      const von = Number(kontextWert('benutzer')) || null;
      // Local time like the change log, so notes and changes sort together in the history.
      const id = Number(db.prepare(`INSERT INTO notizen (ziel_typ, ziel_id, text, benutzer_id, erstellt) VALUES (?, ?, ?, ?, strftime('%Y-%m-%d %H:%M:%S', 'now', 'localtime'))`)
        .run(zielTyp, zielId, t.slice(0, 4000), von).lastInsertRowid);
      const ziel = zielTyp === 'miete' || zielTyp === 'weg' ? { vertrag: zielId, typ: zielTyp } : { [zielTyp]: zielId };
      const name = von ? get('SELECT name FROM benutzer WHERE id = ?', von)?.name : null;
      for (const login of new Set([...t.matchAll(/@([a-z0-9._-]{2,40})/gi)].map((m) => m[1].toLowerCase()))) {
        const b = get('SELECT id FROM benutzer WHERE login = ? AND aktiv = 1', login);
        if (b && b.id !== von) mt.mitteilungAnlegen({ art: 'kommentar', benutzer: b.id, titel: `${name ?? 'Jemand'} hat dich in einer Notiz erwähnt`, text: t.slice(0, 300), ziel });
      }
      return id;
    }),
    // Only the author deletes a note (or anyone in local mode).
    notizLoeschen: (id) => {
      const von = Number(kontextWert('benutzer')) || null;
      const n = get('SELECT * FROM notizen WHERE id = ?', id);
      if (!n) return 0;
      if (von && n.benutzer_id && n.benutzer_id !== von) throw new Error('Nur wer die Notiz geschrieben hat, kann sie löschen.');
      return db.prepare('DELETE FROM notizen WHERE id = ?').run(id).changes;
    },
    benutzerLogins: () => all('SELECT login, name FROM benutzer WHERE aktiv = 1 ORDER BY name'),
    personDatenauskunft: (personId) => {
      const p = get('SELECT * FROM personen WHERE id = ?', personId);
      if (!p) throw new Error('Diese Person gibt es nicht mehr.');
      const vertraege = [...all(`SELECT 'Mietvertrag' AS art, m.id, m.beginn, m.ende, e.bezeichnung AS einheit, o.bezeichnung AS objekt FROM mietverhaeltnisse m JOIN einheiten e ON e.id = m.einheit_id JOIN objekte o ON o.id = e.objekt_id WHERE ?1 IN (m.person_id, m.person2_id)`, personId),
        ...all(`SELECT 'Eigentum' AS art, g.id, g.beginn, g.ende, e.bezeichnung AS einheit, o.bezeichnung AS objekt FROM eigentum g JOIN einheiten e ON e.id = g.einheit_id JOIN objekte o ON o.id = e.objekt_id WHERE ?1 IN (g.person_id, g.person2_id)`, personId)];
      const konten = all(`SELECT k.id, k.bezeichnung FROM konten k WHERE k.klasse = 'person' AND ((k.vertrag_typ = 'miete' AND k.vertrag_id IN (SELECT id FROM mietverhaeltnisse WHERE ?1 IN (person_id, person2_id)))
        OR (k.vertrag_typ = 'weg' AND k.vertrag_id IN (SELECT id FROM eigentum WHERE ?1 IN (person_id, person2_id))))`, personId);
      const buchungen = konten.flatMap((k) => all(`SELECT b.datum, b.text, CASE WHEN b.soll_id = ? THEN b.betrag_ct ELSE -b.betrag_ct END AS betrag_ct FROM buchungen b WHERE ? IN (b.soll_id, b.haben_id) ORDER BY b.datum`, k.id, k.id));
      const dokumente = all(`SELECT titel, typ, datum FROM dokumente WHERE person_id = ? AND status <> 'papierkorb' ORDER BY datum`, personId);
      const interessent = all(`SELECT i.status, i.erstellt, i.personen, i.einkommen_ct, i.beruf, i.haustiere, e.bezeichnung AS einheit FROM interessenten i JOIN einheiten e ON e.id = i.einheit_id
        WHERE i.person_id = ?1 OR (lower(coalesce(i.email, '')) <> '' AND lower(i.email) = lower(coalesce(?2, '')))`, personId, p.email);
      const rollen = all('SELECT rolle, von, bis FROM rollen WHERE person_id = ?', personId);
      const vorgaenge = all('SELECT titel, status, faellig FROM vorgaenge WHERE person_id = ? ORDER BY faellig', personId);
      const notizenListe = all(`SELECT erstellt, text FROM notizen WHERE ziel_typ = 'person' AND ziel_id = ? ORDER BY id`, personId);
      return { person: p, vertraege, buchungen, dokumente, interessent, rollen, vorgaenge, notizen: notizenListe, erstellt: ortszeit.heute() };
    },
    // GDPR: a person whose tenancies and ownerships ended more than ten years ago (the longest retention of the records) can
    // be anonymised – name and contact data are blanked, the bookings keep their numbers.
    personAnonymisieren: (personId) => tx(() => {
      if (!get(`SELECT ${ALTDATEN_SQL} AS a FROM personen p WHERE p.id = ?`, personId)?.a) throw new Error('Das geht erst, wenn alle Verträge der Person seit über zehn Jahren beendet sind und sie keine Rolle mehr hat.');
      // Name parts as they stood, to remove them from posting texts below (F-018).
      const altePerson = get('SELECT vorname, nachname, firma FROM personen WHERE id = ?', personId) ?? {};
      db.prepare(`UPDATE personen SET anrede = NULL, titel = NULL, vorname = NULL, nachname = ?, firma = NULL, strasse = NULL, plz = NULL, ort = NULL, land = NULL, telefon = NULL, mobil = NULL,
        email = NULL, iban = NULL, bic = NULL, kontoinhaber = NULL, geburtsdatum = NULL, notiz = NULL, ust_id = NULL, steuernr = NULL, web = NULL, zusatz = NULL WHERE id = ?`).run(`Ehemalige Person Nr. ${personId}`, personId);
      db.prepare(`DELETE FROM notizen WHERE ziel_typ = 'person' AND ziel_id = ?`).run(personId);
      // Contact details also sit in free texts linked to the person (F-017): notes and own fields of their contracts (and
      // those contracts' change log), their cases with comments and their appointments.
      const anonym = `CASE WHEN alt IS NULL THEN NULL ELSE '{"anonymisiert":1}' END`;
      for (const tab of ['mietverhaeltnisse', 'eigentum']) {
        const ids = all(`SELECT id FROM ${tab} WHERE ? IN (person_id, person2_id)`, personId).map((x) => x.id);
        for (const id of ids) {
          db.prepare(`UPDATE ${tab} SET notiz = NULL, zusatz = NULL WHERE id = ?`).run(id);
          // The contract's account carries the name in its label („Altmieter, Otto – W1“).
          const typ = tab === 'eigentum' ? 'weg' : 'miete';
          for (const k of all(`SELECT k.id, e.bezeichnung AS einheit FROM konten k JOIN ${tab} v ON v.id = k.vertrag_id JOIN einheiten e ON e.id = v.einheit_id
              WHERE k.vertrag_typ = ? AND k.vertrag_id = ?`, typ, id)) {
            db.prepare('UPDATE konten SET bezeichnung = ? WHERE id = ?').run(`Ehemalige Person Nr. ${personId} – ${k.einheit}`, k.id);
            // Bank import texts carry the name („Otto Altmieter – Miete 03/2012“): it is replaced in every posting on the
            // contract's account. The postings are older than the retention period, so the lock allows the text (F-018).
            const teile = [altePerson.firma, altePerson.nachname, altePerson.vorname].filter((x) => x && String(x).trim().length >= 2);
            if (teile.length) {
              const ersetze = (t) => teile.reduce((a, n) => a.split(new RegExp(String(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')).join('…'), t ?? '');
              for (const b of all('SELECT id, text FROM buchungen WHERE (soll_id = ?1 OR haben_id = ?1) AND text IS NOT NULL', k.id)) {
                const neu = ersetze(b.text);
                if (neu !== b.text) db.prepare('UPDATE buchungen SET text = ? WHERE id = ?').run(neu, b.id);
              }
              db.prepare(`UPDATE protokoll SET alt = ${anonym}, neu = CASE WHEN neu IS NULL THEN NULL ELSE '{"anonymisiert":1}' END
                WHERE tabelle = 'buchungen' AND datensatz IN (SELECT id FROM buchungen WHERE soll_id = ?1 OR haben_id = ?1)`).run(k.id);
            }
            db.prepare(`UPDATE protokoll SET alt = ${anonym}, neu = CASE WHEN neu IS NULL THEN NULL ELSE '{"anonymisiert":1}' END WHERE tabelle = 'konten' AND datensatz = ?`).run(k.id);
          }
          db.prepare(`UPDATE protokoll SET alt = ${anonym}, neu = CASE WHEN neu IS NULL THEN NULL ELSE '{"anonymisiert":1}' END WHERE tabelle = ? AND datensatz = ?`).run(tab, id);
          db.prepare(`DELETE FROM notizen WHERE ziel_typ = ? AND ziel_id = ?`).run(tab === 'eigentum' ? 'weg' : 'miete', id);
        }
      }
      const vorgaenge = all('SELECT id FROM vorgaenge WHERE person_id = ?', personId).map((x) => x.id);
      for (const id of vorgaenge) {
        db.prepare(`UPDATE vorgaenge SET titel = 'Vorgang (anonymisiert)', beschreibung = NULL WHERE id = ?`).run(id);
        db.prepare('DELETE FROM vorgangseintraege WHERE vorgang_id = ?').run(id);
        for (const t of ['vorgangsposten', 'schadenfaelle']) db.prepare(`UPDATE ${t} SET notiz = NULL WHERE vorgang_id = ?`).run(id);
        db.prepare('UPDATE vorgangsposten SET titel = NULL WHERE vorgang_id = ?').run(id);
      }
      db.prepare(`UPDATE termine SET titel = 'Termin (anonymisiert)', notiz = NULL, ort = NULL WHERE person_id = ?`).run(personId);
      db.prepare(`UPDATE protokoll SET alt = CASE WHEN alt IS NULL THEN NULL ELSE '{"anonymisiert":1}' END, neu = CASE WHEN neu IS NULL THEN NULL ELSE '{"anonymisiert":1}' END WHERE tabelle = 'personen' AND datensatz = ?`).run(personId);
      return true;
    }),

    vertraege: (table, objektId) => {
      if (table !== 'mietverhaeltnisse' && table !== 'eigentum') throw new Error('Ungültige Vertragsart');
      const typ = table === 'eigentum' ? 'weg' : 'miete';
      const heute = ortszeit.heute();
      // The contract row keeps the amounts agreed at the start; akt_* are the amounts in force today (after adjustments).
      return all(`SELECT v.*, e.nr AS einheit_nr, e.bezeichnung AS einheit, ${PERSON_NAME} AS name,
          CASE WHEN ${aktuell('v')} THEN 1 ELSE 0 END AS aktuell
        FROM ${table} v JOIN einheiten e ON e.id = v.einheit_id JOIN personen p ON p.id = v.person_id
        WHERE e.objekt_id = ? ORDER BY e.nr, v.beginn DESC`, objektId).map((v) => {
        const b = bh.betraege(typ, v.id, v.ende && v.ende < heute ? v.ende : heute < v.beginn ? v.beginn : heute);
        const akt = Object.fromEntries(['kaltmiete_ct', 'bk_vz_ct', 'hk_vz_ct', 'sonstiges_ct', 'hausgeld_ct', 'ruecklage_ct'].map((k) => [`akt_${k}`, b[k] ?? 0]));
        const angepasst = Object.keys(akt).some((k) => akt[k] !== (v[k.slice(4)] ?? 0)) ? 1 : 0;
        const ust = typ === 'miete' && v.ust_satz > 0 ? Math.round((akt.akt_kaltmiete_ct + akt.akt_bk_vz_ct + akt.akt_hk_vz_ct + akt.akt_sonstiges_ct) * v.ust_satz / 100) : 0;
        // Balance: what is overdue (due date passed) less any credit.
        const k = bh.kontoVon(typ, v.id);
        const op = k ? bh.offenePostenKonto(k.id) : null;
        const ueberfaellig = op ? Math.max(0, op.offen.filter((x) => x.verzug >= 1).reduce((s, x) => s + x.offen_ct, 0) - op.guthaben_ct) : 0;
        return { ...v, ...akt, akt_ust_ct: ust, angepasst, zukuenftig: v.beginn > heute ? 1 : 0, konto_id: k?.id ?? null,
          saldo_ct: op?.summe_ct ?? 0, ueberfaellig_ct: ueberfaellig, offene_monate: op ? op.offen.filter((x) => x.verzug >= 1).map((x) => x.monat ?? x.datum) : [] };
      });
    },

    schluessel: (objektId) => {
      const keys = all('SELECT * FROM umlageschluessel WHERE objekt_id = ? ORDER BY id', objektId);
      const werte = all(`SELECT w.* FROM schluesselwerte w JOIN umlageschluessel s ON s.id = w.schluessel_id
        WHERE s.objekt_id = ?`, objektId);
      const einheiten = all('SELECT id, wohnflaeche, mea FROM einheiten WHERE objekt_id = ?', objektId);
      // Garages, parking spaces and cellars count no persons (F-005).
      const personen = Object.fromEntries(all(`SELECT e.id, CASE WHEN coalesce(e.art, 'Wohnung') IN ('Garage', 'Stellplatz', 'Keller') THEN 0
        ELSE coalesce((SELECT sum(m.personen_anzahl) FROM mietverhaeltnisse m WHERE m.einheit_id = e.id AND ${aktuell('m')}), 0) END AS n
        FROM einheiten e WHERE e.objekt_id = ?`, objektId).map((r) => [r.id, r.n]));
      // Automatic keys show the live values from the units (what the statements use); manual keys their stored values.
      const live = { flaeche: (e) => e.wohnflaeche ?? 0, mea: (e) => e.mea ?? 0, einheiten: () => 1, personen: (e) => personen[e.id] ?? 0 };
      return keys.map((k) => ({
        ...k,
        werte: live[k.typ] ? Object.fromEntries(einheiten.map((e) => [e.id, live[k.typ](e)]))
          : Object.fromEntries(werte.filter((w) => w.schluessel_id === k.id).map((w) => [w.einheit_id, w.wert])),
      }));
    },

    setzeWerte: (schluesselId, werte) => tx(() => {
      const st = db.prepare(`INSERT INTO schluesselwerte (schluessel_id, einheit_id, wert) VALUES (?, ?, ?)
        ON CONFLICT (schluessel_id, einheit_id) DO UPDATE SET wert = excluded.wert`);
      for (const [einheitId, wert] of Object.entries(werte)) st.run(schluesselId, Number(einheitId), Number(wert) || 0);
    }),

    // Fills a key's shares from master data according to its type.
    werteAusStammdaten: (schluesselId) => tx(() => {
      const k = get('SELECT * FROM umlageschluessel WHERE id = ?', schluesselId);
      if (!k || k.typ === 'manuell') return;
      const expr = {
        flaeche: 'coalesce(e.wohnflaeche, 0)',
        mea: 'coalesce(e.mea, 0)',
        einheiten: '1',
        personen: `CASE WHEN coalesce(e.art, 'Wohnung') IN ('Garage', 'Stellplatz', 'Keller') THEN 0 ELSE coalesce((SELECT sum(m.personen_anzahl) FROM mietverhaeltnisse m
          WHERE m.einheit_id = e.id AND ${aktuell('m')}), 0) END`,
      }[k.typ];
      // Meter-based keys are computed per statement period, not stored.
      if (!expr) return;
      db.prepare(`INSERT INTO schluesselwerte (schluessel_id, einheit_id, wert)
        SELECT ?, e.id, ${expr} FROM einheiten e WHERE e.objekt_id = ?
        ON CONFLICT (schluessel_id, einheit_id) DO UPDATE SET wert = excluded.wert`).run(k.id, k.objekt_id);
    }),

    // New objects get the standard keys every statement needs.
    neuesObjekt: (row) => tx(() => {
      const id = save('objekte', row);
      const st = db.prepare('INSERT INTO umlageschluessel (objekt_id, bezeichnung, einheit, typ) VALUES (?, ?, ?, ?)');
      st.run(id, 'Wohnfläche', 'm²', 'flaeche');
      st.run(id, 'Einheiten', 'Stk.', 'einheiten');
      if (row.art !== 'weg') st.run(id, 'Personen', 'Pers.', 'personen');
      if (row.art !== 'miete') st.run(id, 'Miteigentumsanteile', 'MEA', 'mea');
      bh.syncKonten();
      return id;
    }),

    uebersicht: (modus) => {
      const [a, b] = artenFuer(modus);
      const vt = modus === 'weg' ? 'eigentum' : 'mietverhaeltnisse';
      const r = get(`SELECT
        (SELECT count(*) FROM objekte WHERE art IN (?1, ?2)) AS objekte,
        (SELECT count(*) FROM einheiten e JOIN objekte o ON o.id = e.objekt_id WHERE o.art IN (?1, ?2)) AS einheiten,
        (SELECT count(*) FROM ${vt} v JOIN einheiten e ON e.id = v.einheit_id JOIN objekte o ON o.id = e.objekt_id
          WHERE o.art IN (?1, ?2) AND ${aktuell('v')}) AS vertraege,
        0 AS soll_monat_ct,
        (SELECT count(*) FROM einheiten e JOIN objekte o ON o.id = e.objekt_id WHERE o.art IN (?1, ?2)
          AND NOT EXISTS (SELECT 1 FROM ${vt} v WHERE v.einheit_id = e.id AND ${aktuell('v')}) AND NOT ${selbstSql('e', "date('now', 'localtime')")}) AS leer`, a, b);
      // Monthly amount due from the amounts in force today, including rent and advance payment adjustments.
      const heute = ortszeit.heute();
      const typ = modus === 'weg' ? 'weg' : 'miete';
      for (const v of all(`SELECT v.id FROM ${vt} v JOIN einheiten e ON e.id = v.einheit_id JOIN objekte o ON o.id = e.objekt_id
          WHERE o.art IN (?1, ?2) AND ${aktuell('v')}`, a, b)) {
        const x = bh.betraege(typ, v.id, heute);
        r.soll_monat_ct += typ === 'weg' ? x.hausgeld_ct ?? 0 : (x.kaltmiete_ct ?? 0) + (x.bk_vz_ct ?? 0) + (x.hk_vz_ct ?? 0) + (x.sonstiges_ct ?? 0);
      }
      return r;
    },
  };
  const pj = projekte({ db, all, get, tx, bh, wl });
  const fi = finanzenModul({ db, all, get, tx, bh, wl });
  const aw = auswertung({ db, all, get, tx, bh, ab });
  const ak = akten({ db, all, get, PERSON_NAME, bh });
  const dl = darlehen({ db, all, get, tx, bh });
  const mw = mieterwechsel({ db, all, get, tx, wl, bh, PERSON_NAME });
  const ka = kautionModul({ db, all, get, tx, wl, bh, vw, mw, PERSON_NAME });
  const sch = schadenModul({ db, all, get, tx, wl, PERSON_NAME });
  const nv = nkversand({ db, all, get, tx, wl, bh, ab, PERSON_NAME });
  const wj = wegjahr({ db, all, get, tx, wl, bh, ab, vw, PERSON_NAME, sollNachziehen });
  const vj = verjaehrung({ all, get, wl, PERSON_NAME });
  const kz = kennzahlen({ db, all, get, PERSON_NAME, bh, aw, ab, vw, dl, da, vj });
  const bekannt = require('./eingegeben.cjs')({ all, ...weltModul });
  const en = require('./anlegen.cjs')({ db, all, get, tx, wl, bh, alle: () => alles });
  const au = automatik({ db, all, get, tx, PERSON_NAME, bh, ab, vw, kz, pf, dl, da, vj, ka, en, einstellungen: basis.einstellungen });
  const dp = require('./doppelt.cjs')({ db, all, get, tx, wl, bh });
  const lf = require('./laufend.cjs')({ all, get, mw, sch, nv, wj });
  const pr = pruefung({ all, get, PERSON_NAME, bh, aw, dp, wl, einstellungen: basis.einstellungen });
  // Undoes one entry of the change log: a new record is removed, a change reversed, a deleted record comes back. Only
  // while the record still looks as that entry left it – a later change has to be undone first. A booking is cancelled
  // by a reversing entry (Storno), never deleted.
  // Data added since that hangs on a record (foreign key ON DELETE CASCADE or SET NULL): undoing the record's creation
  // would delete or detach it without a word – meters with their readings, units, documents (F-022).
  const ANHANG_NAMEN = { einheiten: 'Einheiten', konten: 'Konten', zaehler: 'Zähler', zaehlerstaende: 'Zählerstände', dokumente: 'Dokumente',
    projektposten: 'Projektposten', inventar: 'Inventar', vorgaenge: 'Vorgänge', vorgangsposten: 'Angebote und Aufträge', schadenfaelle: 'Versicherungsfälle', abrechnungsbriefe: 'Zugang von Abrechnungen', tops: 'Tagesordnungspunkte', top_stimmverbote: 'Stimmverbote', umlaufbeschluesse: 'Umlaufbeschlüsse', umlauf_stimmen: 'Antworten im Umlauf', wegversand: 'Versand an Eigentümer', termine: 'Termine', pflichten: 'Pflichten', begehungen: 'Begehungen',
    kautionsbewegungen: 'Kautionsbewegungen', umlageschluessel: 'Umlageschlüssel', versicherungen: 'Versicherungen', mietverhaeltnisse: 'Mietverträge', eigentum: 'Eigentum' };
  function anhaenge(tabelle, id) {
    const namen = new Set();
    for (const { name } of all(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`))
      for (const fk of all(`PRAGMA foreign_key_list(${name})`))
        if (fk.table === tabelle && /CASCADE|SET NULL/.test(fk.on_delete) && get(`SELECT 1 FROM ${name} WHERE ${fk.from} = ? LIMIT 1`, id))
          namen.add(ANHANG_NAMEN[name] ?? name);
    return [...namen];
  }
  function kautionsbuchungFragen(id) {
    const a = ka.kautionZuBuchung(id);
    if (a) rueckfrage(`Diese Buchung gehört zur Kautionsabrechnung vom ${datumDe(a.datum)}. Nimm besser die Abrechnung unter „Kautionen“ zurück, sonst passen Mieterkonto und Kaution nicht mehr zusammen. Trotzdem nur die Buchung stornieren?`);
  }
  function rueckgaengig(protokollId) {
    return tx(() => {
      const p = get('SELECT * FROM protokoll WHERE id = ?', protokollId);
      if (!p) throw new Error('Den Protokolleintrag gibt es nicht mehr.');
      const alt = p.alt ? JSON.parse(p.alt) : null;
      const neu = p.neu ? JSON.parse(p.neu) : null;
      if (alt?.anonymisiert || neu?.anonymisiert) throw new Error('Diese Daten wurden aus Datenschutzgründen gelöscht und lassen sich nicht wiederherstellen.');
      const jetzt = get(`SELECT * FROM ${p.tabelle} WHERE id = ?`, p.datensatz);
      const gleich = (a, b) => a === b || (a == null && b == null) || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 1e-9);
      if (p.tabelle === 'buchungen') {
        if (p.aktion !== 'angelegt') throw new Error('Bei Buchungen lässt sich nur eine neue Buchung zurücknehmen – durch eine Stornobuchung.');
        if (!jetzt) throw new Error('Die Buchung gibt es nicht mehr.');
        if (get('SELECT 1 FROM buchungen WHERE storno_von = ?', p.datensatz)) throw new Error('Die Buchung ist bereits storniert.');
        kautionsbuchungFragen(p.datensatz);
        bh.buchungStornieren(p.datensatz);
        return 'storniert';
      }
      if (!TABLES[p.tabelle]) throw new Error('Änderungen in diesem Bereich bitte dort zurücknehmen, wo sie gemacht wurden.');
      const spalten = TABLES[p.tabelle];
      // Only what a user can change counts as a later change: the change stamp (older entries still carry
      // geaendert_benutzer), the world of a project or the chart of accounts of a house are set by the program right
      // after saving (F-021).
      const unveraendert = (soll) => !!jetzt && Object.entries(soll ?? {}).every(([k, v]) => !spalten.includes(k) || !(k in jetzt) || gleich(jetzt[k], v));
      if (p.aktion === 'angelegt') {
        if (!jetzt) throw new Error('Der Datensatz ist bereits gelöscht.');
        if (!unveraendert(neu)) throw new Error('Der Datensatz wurde danach noch geändert. Bitte zuerst die spätere Änderung rückgängig machen.');
        const dran = anhaenge(p.tabelle, p.datensatz);
        if (dran.length) throw new Error(`Daran hängen inzwischen weitere Daten (${dran.join(', ')}), die Rückgängig mitlöschen würde. Bitte zuerst diese entfernen oder den Eintrag bewusst in seiner Ansicht löschen.`);
        basis.remove(p.tabelle, p.datensatz);
        return 'gelöscht';
      }
      if (p.aktion === 'geändert') {
        if (!jetzt) throw new Error('Der Datensatz wurde inzwischen gelöscht.');
        if (!unveraendert(neu)) throw new Error('Der Datensatz wurde danach noch einmal geändert. Bitte zuerst die spätere Änderung rückgängig machen.');
        const row = { id: p.datensatz };
        for (const k of spalten) if (k in (alt ?? {}) && !gleich(alt[k], neu?.[k])) row[k] = alt[k];
        // Nothing a user can change: do not report „zurückgesetzt“ for a change that is not taken back.
        if (Object.keys(row).length === 1) throw new Error('Diese Änderung hat das Programm selbst vorgenommen (z. B. Bereich oder Kontenplan); sie lässt sich nicht zurücknehmen.');
        basis.save(p.tabelle, row);
        return 'zurückgesetzt';
      }
      if (jetzt) throw new Error('Unter dieser Nummer gibt es schon wieder einen Datensatz.');
      // A document deleted for good: its file is gone (F-034). Documents come back from the trash until it is emptied.
      if (p.tabelle === 'dokumente' && alt?.status === 'papierkorb' && !get('SELECT 1 FROM dokumente WHERE datei = ?', alt.datei))
        throw new Error('Dieses Dokument wurde endgültig gelöscht, seine Datei gibt es nicht mehr. Gelöschte Dokumente lassen sich nur aus dem Papierkorb zurückholen, solange er nicht geleert ist.');
      // As undoing a creation or a change (through remove and save): not from the other world, and back into its own (F-033).
      const weltSpalten = weltWiederherstellen(p.tabelle, alt ?? {});
      const keys = ['id', ...spalten.filter((k) => k in (alt ?? {})), ...weltSpalten];
      db.prepare(`INSERT INTO ${p.tabelle} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...keys.map((k) => alt[k] ?? null));
      if (SYNC.has(p.tabelle)) bh.syncKonten();
      sollNachziehen(vertragVon(p.tabelle, p.datensatz));
      return 'wiederhergestellt';
    });
  }

  // Claude's proposals: run with the whole API (alles), so they do exactly what the MCP tool would have done.
  const vorschlagWelt = (werkzeug, a) => {
    const zahl = (x) => (typeof x === 'number' ? x : null);
    const dok = zahl(a.dokument_id) ?? (werkzeug === 'dokument_ablegen' ? zahl(a.id) : werkzeug === 'dokument_loeschen' ? a.ids?.[0] : werkzeug === 'seiten_ordnen' ? a.ergebnisse?.[0]?.seiten?.[0]?.dokument_id : null);
    if (werkzeug === 'objekt_anlegen') return weltModul.weltVonArt(a.art);
    return zahl(a.projekt_id) ? wl.von('projekt', a.projekt_id) : zahl(a.objekt_id) ? wl.von('objekt', a.objekt_id) : zahl(a.einheit_id) ? wl.von('einheit', a.einheit_id) : dok ? wl.von('dokument', dok) : null;
  };
  // The proposal is done; what it created is kept for those that build on it.
  const erledigen = (id, r) => {
    const { text, ids } = typeof r === 'string' ? { text: r } : r;
    db.prepare(`UPDATE vorschlaege SET status = 'uebernommen', ergebnis = ?, ergebnis_ids = ?, erledigt = ${UTC_JETZT} WHERE id = ?`).run(text, ids ? JSON.stringify(ids) : null, id);
    return text;
  };
  const offenerVorschlag = (id) => {
    const v = get('SELECT * FROM vorschlaege WHERE id = ?', id);
    if (!v || v.status !== 'offen') throw new Error('Dieser Vorschlag ist nicht mehr offen.');
    return v;
  };
  // The papers a proposal is about, as far as the world being worked in shows them.
  const vorschlagPapiere = (v, a) => [...new Set([a.quelle_dokument_id, a.dokument_id, ...(v.werkzeug === 'dokument_ablegen' ? [a.id] : v.werkzeug === 'dokument_loeschen' ? a.ids : v.werkzeug === 'seiten_ordnen' ? claudeSeiten.quellen(a) : [])])]
    .filter((x) => typeof x === 'number').map((d) => get('SELECT id, titel, datei, name, seiten FROM dokumente WHERE id = ?', d)).filter((d) => d && (!wl.aktuelle() || [null, undefined, 'beide', wl.aktuelle()].includes(wl.von('dokument', d.id))));
  const vorschlaege = {
    // Only the proposals of the world being worked in: by the house, project or document they are about (none: both).
    vorschlaege: (status = 'offen') => all(`SELECT * FROM vorschlaege WHERE ?1 IS NULL OR status = ?1 ORDER BY id DESC LIMIT CASE ?1 WHEN 'offen' THEN 5000 ELSE 200 END`, status).filter((v) => {
      const jetzt = wl.aktuelle();
      if (!jetzt) return true;
      let a = {};
      try { a = JSON.parse(v.argumente ?? '{}') ?? {}; } catch {}
      const w = vorschlagWelt(v.werkzeug, a);
      return !w || w === 'beide' || w === jetzt;
    }),
    policen: (objektId) => all('SELECT id, police FROM versicherungen WHERE objekt_id = ?', objektId),
    vorschlag: (id) => get('SELECT * FROM vorschlaege WHERE id = ?', id) ?? null,
    vorschlagAnlegen: (werkzeug, argumente, beschreibung) => {
      if (!AKTIONEN[werkzeug]) throw new Error(`Unbekannte Aktion: ${werkzeug}`);
      return Number(db.prepare('INSERT INTO vorschlaege (werkzeug, argumente, beschreibung) VALUES (?, ?, ?)')
        .run(werkzeug, JSON.stringify(argumente), beschreibung).lastInsertRowid);
    },
    // For the page where the user decides: what differs from entries made by hand, the papers it is about, and the
    // proposals that have to be accepted first.
    vorschlagAnsichten: (ids) => ids.map((id) => {
      const v = get('SELECT * FROM vorschlaege WHERE id = ?', id);
      if (!v) return { id, abweichungen: [], dokumente: [], wartet_auf: [] };
      const a = JSON.parse(v.argumente);
      let unterschiede = [], fehler = null;
      if (v.status === 'offen') try { unterschiede = abweichungen(alles, v.werkzeug, bezuege.aufloesen(alles, bezuege.ohneQuelle(a), { offenLassen: true })); } catch (e) { fehler = e.message; }
      return { id, fehler, abweichungen: unterschiede, wartet_auf: v.status === 'offen' ? bezuege.offene(alles, bezuege.ohneQuelle(a)) : [],
        dokumente: vorschlagPapiere(v, a) };
    }),
    // One proposal beside its papers (electron/claudeVergleich.cjs).
    vorschlagVergleich: (id) => {
      const v = get('SELECT * FROM vorschlaege WHERE id = ?', id);
      if (!v) throw new Error(`Vorschlag ${id} gibt es nicht.`);
      const a = bezuege.aufloesen(alles, JSON.parse(v.argumente), { offenLassen: true });
      const welt = vorschlagWelt(v.werkzeug, a), jetzt = wl.aktuelle();
      if (jetzt && welt && welt !== 'beide' && welt !== jetzt) throw new Error(`Vorschlag ${id} gehört zu einer anderen Welt.`);
      const dokumente = vorschlagPapiere(v, a), tabelle = v.status === 'offen' ? VERGLEICH_ZIEL[v.werkzeug]?.[0] : null;
      const person = (n) => get('SELECT vorname, nachname, firma FROM personen WHERE id = ?', n), haus = (n) => get('SELECT bezeichnung, strasse FROM objekte WHERE id = ?', n);
      const einheit = (n) => get('SELECT e.bezeichnung, o.bezeichnung AS haus, o.strasse FROM einheiten e JOIN objekte o ON o.id = e.objekt_id WHERE e.id = ?', n);
      const art = (feld) => (feld.startsWith('person') ? 'person' : feld.startsWith('objekt') ? 'objekt' : feld.startsWith('einheit') ? 'einheit' : null);
      const name = (feld, n) => {
        if (bezuege.istBezug(n)) { try { return bezuege.nameVon(alles, n, art(feld)); } catch { return n; } }
        const p = art(feld) === 'person' ? person(n) : null, e = art(feld) === 'einheit' ? einheit(n) : null;
        return (p ? [p.firma, [p.vorname, p.nachname].filter(Boolean).join(' ')].filter(Boolean).join(', ') : e ? `${e.bezeichnung} (${e.haus})` : art(feld) === 'objekt' ? haus(n)?.bezeichnung : feld === 'projekt_id' ? get('SELECT titel FROM projekte WHERE id = ?', n)?.titel : null) || `Nr. ${n}`;
      };
      const such = (feld, n) => (art(feld) === 'person' ? [person(n)?.nachname, person(n)?.firma] : art(feld) === 'objekt' ? [haus(n)?.strasse] : art(feld) === 'einheit' ? [einheit(n)?.bezeichnung] : []).filter(Boolean);
      const g = vorschlagVergleichen({ werkzeug: v.werkzeug, argumente: a, name, such, alt: tabelle ? get(`SELECT * FROM ${tabelle} WHERE id = ?`, a.id) : null,
        texte: dokumente.map((d) => ({ dokument_id: d.id, text: get('SELECT text FROM dokumente WHERE id = ?', d.id)?.text ?? '' })) });
      const z = g.ziel, vertrag = z?.vertrag ? get(`SELECT person_id, einheit_id FROM ${z.typ === 'weg' ? 'eigentum' : 'mietverhaeltnisse'} WHERE id = ?`, z.vertrag) : null;
      const zielname = !z ? null : z.vertrag ? vertrag && `${name('person_id', vertrag.person_id)}, ${name('einheit_id', vertrag.einheit_id)}`
        : z.person ? name('person_id', z.person) : z.einheit ? name('einheit_id', z.einheit) : name('objekt_id', z.objekt);
      return { dokumente, ...g, zielname };
    },
    vorschlagUebernehmen: (id, opt = {}) => tx(() => {
      const v = offenerVorschlag(id);
      return erledigen(id, AKTIONEN[v.werkzeug].ausfuehren(alles, bezuege.aufloesen(alles, bezuege.ohneQuelle(JSON.parse(v.argumente))), { ersetzen: opt.ersetzen ?? [] }));
    }),
    // Pages put in order: the app reads the plan, builds the PDFs and hands their numbers over.
    seitenplan: (id) => claudeSeiten.plan(alles, JSON.parse(offenerVorschlag(id).argumente)),
    seitenplanUebernehmen: (id, neueIds) => tx(() => {
      const a = bezuege.aufloesen(alles, JSON.parse(offenerVorschlag(id).argumente));
      const n = claudeSeiten.abschliessen(alles, a, neueIds.map(Number), dokumentAblegen);
      return erledigen(id, { text: `${n} Dokument${n === 1 ? '' : 'e'} geordnet und abgelegt.`, ids: Object.fromEntries(neueIds.map((x, i) => [i + 1, Number(x)])) });
    }),
    vorschlagVerwerfen: (id) => db.prepare(`UPDATE vorschlaege SET status = 'verworfen', erledigt = ${UTC_JETZT} WHERE id = ? AND status = 'offen'`).run(id),
  };

  // The booked invoices by sender, newest first: read once for all papers that are compared with them (F-169).
  function gebuchteRechnungen() {
    const je = new Map();
    for (const x of all(`SELECT x.id, x.typ, x.objekt_id, x.person_id, x.absender, json_extract(x.steller, '$.ust_id') AS ust, b.soll_id, b.haben_id
        FROM dokumente x JOIN buchungen b ON b.id = x.buchung_id WHERE x.status <> 'papierkorb' AND x.typ IN ('Rechnung', 'Gutschrift') ORDER BY x.id DESC`))
      for (const s of absenderVon(x.typ, x.person_id, x.ust, x.absender)) { if (!je.has(s)) je.set(s, []); je.get(s).push(x); }
    return je;
  }
  const absenderVon = (typ, person, ust, name) => Object.entries({ person, ust, name }).filter(([, wert]) => wert != null).map(([art, wert]) => JSON.stringify([typ, art, wert]));
  function wieBisher(d, gebucht) {
    if (!d || d.buchung_id || !['Rechnung', 'Gutschrift'].includes(d.typ) || !d.betrag_ct) return null;
    const frueher = new Map();
    for (const s of absenderVon(d.typ, d.person_id, d.steller?.ust_id, d.absender)) {
      let n = 0;
      for (const x of gebucht.get(s) ?? []) {
        if (d.objekt_id != null && x.objekt_id !== d.objekt_id) continue;
        frueher.set(x.id, x);
        if (++n === 12) break;
      }
    }
    // Expense and money account of a credit note are the other way round.
    const paare = [...frueher.values()].sort((a, b) => b.id - a.id).slice(0, 12)
      .map((f) => ({ objekt_id: f.objekt_id, kosten: d.typ === 'Gutschrift' ? f.haben_id : f.soll_id, geld: d.typ === 'Gutschrift' ? f.soll_id : f.haben_id }));
    const zaehl = new Map();
    for (const p of paare) { const k = `${p.objekt_id}:${p.kosten}:${p.geld}`; zaehl.set(k, { ...p, n: (zaehl.get(k)?.n ?? 0) + 1 }); }
    const best = [...zaehl.values()].sort((a, b) => b.n - a.n)[0];
    if (!best || best.n < 2) return null;
    const k = get('SELECT nr, bezeichnung FROM konten WHERE id = ?', best.kosten);
    const g = get('SELECT nr, bezeichnung FROM konten WHERE id = ?', best.geld);
    if (!k || !g) return null;
    return { objekt_id: best.objekt_id, kosten_konto_id: best.kosten, geld_konto_id: best.geld, anzahl: best.n,
      kosten: `${k.nr} ${k.bezeichnung}`, geld: `${g.nr} ${g.bezeichnung}` };
  }

  const alles = {
    ...bh, ...za, ...mo, ...en, ...bekannt, ...ab, ...vw, ...ar, ...bl, ...mt, ...af, ...pf, ...da, ...iv, ...fi, ...al, ...bg, ...dk, ...jg, ...au, ...pj, ...aw, ...ak, ...dl, ...mw, ...ka, ...sch, ...nv, ...wj, ...vj, ...dp, ...lf, ...pr, ...kz, ...basis, ...vorschlaege,
    protokollRueckgaengig: rueckgaengig,
    // The notice letter and the hand-over protocol (with the meters and keys of its lists) only from the unit's world (F-060).
    kuendigungDokument: (vertragId, dokumentId) => {
      wl.gleich(['einheit', get('SELECT einheit_id FROM mietverhaeltnisse WHERE id = ?', vertragId)?.einheit_id], ['dokument', dokumentId]);
      return mw.kuendigungDokument(vertragId, dokumentId);
    },
    uebergabeAbschliessen: (id, dokumentId) => {
      const u = get('SELECT einheit_id, zaehler, schluessel FROM uebergaben WHERE id = ?', id);
      const teile = [['einheit', u?.einheit_id], ['dokument', dokumentId]];
      for (const z of JSON.parse(u?.zaehler || '[]')) teile.push(['objekt', get('SELECT objekt_id FROM zaehler WHERE id = ?', z?.zaehler_id)?.objekt_id]);
      for (const k of JSON.parse(u?.schluessel || '[]')) teile.push(['objekt', get('SELECT objekt_id FROM schluessel WHERE id = ?', k?.schluessel_id)?.objekt_id]);
      wl.gleich(...teile);
      return mw.uebergabeAbschliessen(id, dokumentId);
    },
    // Its papers go to the trash, from where they can come back.
    uebergabeLoeschen: (id) => tx(() => {
      const { geblieben, dokumente } = mw.uebergabeLoeschen(id);
      if (dokumente.length) ar.dokumentLoeschen(dokumente);
      return { geblieben };
    }),
    buchungStornieren: (id, datum) => {
      kautionsbuchungFragen(id);
      return bh.buchungStornieren(id, datum);
    },
    // Asked before the protocol is made: a reading lower than the last one, or far from the usual use.
    uebergabePruefen: (id) => {
      mw.uebergabePruefen(id);
      const u = get('SELECT datum, zaehler FROM uebergaben WHERE id = ?', id);
      for (const z of JSON.parse(u.zaehler)) if (z.stand != null && z.stand !== '') zaehlerPruefen(z.zaehler_id, u.datum, Number(z.stand));
    },
    // Proof and booking of a duty only from its house's world: linking both worlds is refused always (F-060).
    pflichtErledigen: (id, o = {}) => {
      wl.gleich(['objekt', get('SELECT objekt_id FROM pflichten WHERE id = ?', id)?.objekt_id], ['dokument', o?.dokument_id], ['buchung', o?.buchung_id]);
      return pf.pflichtErledigen(id, o);
    },
    // A finished inspection also ticks off the duty „Hausbegehung“ of the house (if there is one).
    begehungAbschliessen: (id, dokumentId) => tx(() => {
      wl.gleich(['objekt', get('SELECT objekt_id FROM begehungen WHERE id = ?', id)?.objekt_id], ['dokument', dokumentId]); // F-060
      const r = bg.begehungAbschliessen(id, dokumentId);
      const b = get('SELECT objekt_id, datum FROM begehungen WHERE id = ?', id);
      const p = b && get(`SELECT id FROM pflichten WHERE objekt_id = ? AND art = 'begehung' AND aktiv = 1`, b.objekt_id);
      if (p) pf.pflichtErledigen(p.id, { datum: b.datum > ortszeit.heute() ? ortszeit.heute() : b.datum, notiz: 'Begehung abgeschlossen' });
      return r;
    }),
    buchen: (b, ohneTx) => { wl.zugriff('objekt', b?.objekt_id); buchungPruefen(b); return bh.buchen(b, ohneTx); },
    buchungenPruefliste: (objektId) => { wl.zugriff('objekt', objektId); return bh.buchungenPruefliste(objektId); },
    buchungenPruefen: (ids) => { for (const id of ids ?? []) wl.zugriff('buchung', id); return bh.buchungenPruefen(ids); },
    ablesung: (datum, werte, fotos) => {
      for (const [id, stand] of Object.entries(werte ?? {})) zaehlerPruefen(Number(id), datum, stand);
      // The photo of a reading only from the meter's world (F-060).
      for (const [id, dok] of Object.entries(fotos ?? {})) wl.gleich(['objekt', get('SELECT objekt_id FROM zaehler WHERE id = ?', Number(id))?.objekt_id], ['dokument', dok]);
      return bh.ablesung(datum, werte, fotos);
    },
    // Names behind the change columns of the records (geaendert_benutzer, geaendert_von), for "Zuletzt geändert von …".
    aenderungsNamen: () => ({
      benutzer: Object.fromEntries(all('SELECT id, name FROM benutzer').map((b) => [b.id, b.name])),
      geraete: Object.fromEntries(all('SELECT id, name FROM geraete').map((g) => [g.id, g.name])),
    }),
    // Object tiles carry a small house view (units by floor and their state).
    objektKacheln: (modus) => ak.objektKacheln(modus).map((o) => ({ ...o, haus: kz.hausansicht(o.id, modus === 'weg' ? 'weg' : 'miete') })),
    // Cockpit hints plus one pointing to the data check when it found errors.
    hinweise: (opt) => {
      const h = au.hinweise(opt);
      const fehler = pr.pruefbericht().punkte.filter((p) => p.stufe === 'fehler');
      if (fehler.length) h.unshift({ schluessel: 'pruefbericht', stufe: 'orange', kategorie: 'Prüfbericht', dauerhaft: true, ziel: 'pruefung',
        text: `Der Prüfbericht hat ${fehler.length} Fehler in den Daten gefunden, z. B.: ${fehler[0].text}` });
      // Only the world being worked in: a hint about a house or for one kind of management goes to that world, the
      // others (backup, inbox, server) to both.
      const welt = wl.aktuelle();
      if (!welt) return h;
      return h.filter((x) => {
        const w = x.modus === 'weg' ? 'weg' : x.modus === 'miete' ? 'privat' : x.objekt_id != null ? wl.von('objekt', x.objekt_id) : null;
        return !w || w === 'beide' || w === welt;
      });
    },
    // Mietpreisbremse (§§ 556d–556g BGB, extended to the end of 2029): in an area with the state ordinance a new tenancy may
    // ask at most 10 % above the local comparative rent – or the previous tenant's rent if that was higher (§ 556e). New
    // buildings first used after 1 October 2014 and the first letting after a comprehensive modernisation are exempt (§ 556f).
    // Whoever relies on the previous rent or an exception must tell the applicant before the contract (§ 556g Abs. 1a).
    mietpreisbremse: (einheitId, kaltmieteCt, stichtag = ortszeit.heute()) => {
      const e = get('SELECT e.*, o.mietpreisbremse FROM einheiten e JOIN objekte o ON o.id = e.objekt_id WHERE e.id = ?', einheitId);
      if (!e || !e.mietpreisbremse || (e.art ?? 'Wohnung') !== 'Wohnung') return { gilt: false };
      const vgl = aw.vergleichsmieteQm(einheitId, stichtag);
      const qm = e.wohnflaeche || 0;
      // Integer arithmetic (hundredths of a m², 110 %): in floating point 625 ct × 32.16 m² × 1.1 gave 22109.99… and a limit
      // 1 ct too low, so a rent of exactly 110 % counted as too high (F-057).
      const grenze = vgl?.ct && qm ? Math.floor(vgl.ct * Math.round(qm * 100) * 110 / 10000) : null;
      const vor = get(`SELECT id, ende FROM mietverhaeltnisse WHERE einheit_id = ? AND ende IS NOT NULL AND ende <> '' AND ende < ? ORDER BY ende DESC LIMIT 1`, einheitId, stichtag);
      const vormiete = vor ? bh.betraege('miete', vor.id, vor.ende).kaltmiete_ct : null;
      const ausnahme = e.mpb_ausnahme || null;
      const zulaessig = ausnahme ? null : grenze == null ? null : Math.max(grenze, vormiete ?? 0);
      const ok = ausnahme ? true : zulaessig == null ? null : kaltmieteCt <= zulaessig;
      const auskunft = ausnahme ? ausnahme : grenze != null && kaltmieteCt > grenze && ok ? 'vormiete' : null;
      return { gilt: true, vergleich_qm_ct: vgl?.ct ?? null, quelle: vgl?.quelle ?? null, qm, grenze_ct: grenze, vormiete_ct: vormiete, ausnahme, zulaessig_ct: zulaessig, ok, auskunft };
    },
    zusage: (interessentId, beginn) => {
      const r = mw.zusage(interessentId, beginn);
      bh.syncKonten();
      // Moving in during a month the previous tenant pays in full: the new tenancy is charged from the next month.
      const v = get('SELECT * FROM mietverhaeltnisse WHERE id = ?', r.vertrag_id);
      const info = bh.mietbeginnInfo('miete', v);
      if (info?.doppelt?.folgemonat) {
        save('mietverhaeltnisse', { id: v.id, teilmonat_beginn: 'folgemonat' });
        r.folgemonat = { name: info.doppelt.name, ende: info.doppelt.ende };
      }
      sollNachziehen({ typ: 'miete', id: r.vertrag_id });
      mw.wechselAbgleich(v.einheit_id);
      return r;
    },
    kuendigungErfassen: (x) => {
      // From a letter in the inbox: it must lie in the same world as the contract.
      if (x.dokument_id) { wl.zugriff('dokument', x.dokument_id); wl.gleich(['dokument', x.dokument_id], ['einheit', get('SELECT einheit_id FROM mietverhaeltnisse WHERE id = ?', x.vertrag_id)?.einheit_id]); }
      const r = mw.kuendigungErfassen(x);
      sollNachziehen({ typ: 'miete', id: x.vertrag_id });
      return r;
    },
    anpassungenAnwenden: (typ, gueltigAb, grund, liste) => {
      const n = ab.anpassungenAnwenden(typ, gueltigAb, grund, liste);
      for (const a of liste) sollNachziehen({ typ, id: a.vertrag_id });
      return n;
    },
    // How an invoice would be booked: input tax per VAT rate (only in houses with VAT-able letting, times the object's
    // deductible share; never guessed when the VAT is unknown) and the labour share for § 35a on the expense account.
    belegAufteilung: (dokId, { kosten_konto_id = null, betrag_ct = null, vorsteuer = true } = {}) => {
      const d = ar.dokument(dokId);
      if (!d) throw new Error('Dokument nicht gefunden');
      const betrag = betrag_ct ?? d.betrag_ct;
      if (!betrag) throw new Error('Kein Betrag bekannt.');
      const anteil = d.betrag_ct ? betrag / d.betrag_ct : 1;
      const vst = (satz) => get(`SELECT id FROM konten WHERE objekt_id = ? AND klasse = 'steuer' AND kategorie = ?`, d.objekt_id, satz === 7 ? 'vorsteuer7' : 'vorsteuer19')
        ?? get(`SELECT id FROM konten WHERE objekt_id = ? AND klasse = 'steuer' AND kategorie = 'vorsteuer19'`, d.objekt_id);
      const vorsteuerMoeglich = !!vst(19);
      const quote = get('SELECT vorsteuer_quote AS q FROM objekte WHERE id = ?', d.objekt_id)?.q ?? 100;
      const steuer = d.steuer ?? (d.ust_ct != null ? [{ satz: 19, netto_ct: (d.netto_ct ?? 0), ust_ct: d.ust_ct }] : null);
      const posten = vorsteuerMoeglich && vorsteuer && steuer ? steuer.filter((t) => t.satz > 0 && t.ust_ct > 0)
        .map((t) => ({ konto_id: vst(t.satz).id, satz: t.satz, ct: Math.round(t.ust_ct * anteil * quote / 100) })).filter((t) => t.ct > 0) : [];
      const abziehbar = posten.reduce((x, t) => x + t.ct, 0);
      const kosten = kosten_konto_id ? get('SELECT p35a FROM konten WHERE id = ?', kosten_konto_id) : null;
      const kostenCt = betrag - abziehbar;
      const p35a = kosten?.p35a && d.lohn_ct != null ? Math.min(kostenCt, Math.round(d.lohn_ct * anteil * kostenCt / betrag)) : null;
      return { betrag_ct: betrag, kosten_ct: kostenCt, vorsteuer: posten, abziehbar_ct: abziehbar, quote, vorsteuer_moeglich: vorsteuerMoeglich,
        ust_bekannt: !!steuer, steuer, p35a_ct: p35a, p35a_konto: kosten?.p35a ?? null, lohn_ct: d.lohn_ct ?? null };
    },
    // Books an invoice (expense against the money account, a credit note the other way) with the split above and links
    // the document to the posting. Used by the app and by Claude's action rechnung_buchen.
    belegBuchen: (dokId, { kosten_konto_id, geld_konto_id, datum = null, betrag_ct = null, vorsteuer = true, text = null, einheit_id = null }) => tx(() => {
      const d = ar.dokument(dokId);
      if (!d) throw new Error('Dokument nicht gefunden');
      if (!d.objekt_id) throw new Error('Bitte zuerst ein Objekt zuordnen.');
      // The invoice is booked in its own house (its world); a project's invoice must be the project's house.
      wl.gleich(['dokument', dokId], ['objekt', d.objekt_id], ['konto', kosten_konto_id], ['konto', geld_konto_id]);
      if (d.buchung_id && !d.buchung_storniert) throw new Error('Dieses Dokument ist bereits gebucht.');
      if (!kosten_konto_id || !geld_konto_id) throw new Error('Bitte Kostenart und Geldkonto wählen.');
      // A copy of an invoice that is filed or booked already is never booked a second time.
      const doppelt = ar.dokumentDuplikat(dokId, { abgelegt: true });
      if (doppelt) throw new Error(`Diese Rechnung ist schon ${doppelt.buchung_id ? 'gebucht' : 'abgelegt'} („${doppelt.titel}“) – gleiche Rechnungsnummer, gleicher Betrag, gleicher Absender. Sie wird nicht doppelt gebucht.`);
      // Probably the same invoice without (or with a misread) number: same sender and amount within a week.
      // … and more than the order (E-28). Both are asked in one question: the answer counts for the whole request.
      const abweichung = sch.rechnungAbweichung(dokId);
      const zuViel = abweichung ? `${abweichung.text} Trotzdem buchen?` : null;
      const aehnlich = ar.dokumentAehnlich(dokId);
      if (!aehnlich && zuViel) rueckfrage(zuViel);
      if (aehnlich) rueckfrage(`${zuViel ? `${zuViel}\n\n` : ''}Vermutlich doppelt: „${aehnlich.titel}“${aehnlich.datum ? ` vom ${aehnlich.datum.split('-').reverse().join('.')}` : ''} von ${aehnlich.absender ?? 'demselben Absender'} über ${(aehnlich.betrag_ct / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 })} € ist schon ${aehnlich.buchung_id ? 'gebucht' : 'abgelegt'}. Ist das wirklich eine zweite Rechnung?`);
      const a = alles.belegAufteilung(dokId, { kosten_konto_id, betrag_ct, vorsteuer });
      datumPruefen(datum ?? d.datum);
      // Far more than this sender ever charged: a misread amount (a comma lost) or a wrong invoice.
      const bisher = all(`SELECT x.betrag_ct FROM dokumente x WHERE x.id <> ? AND x.buchung_id IS NOT NULL AND x.status <> 'papierkorb'
        AND ((? IS NOT NULL AND x.person_id = ?) OR (? IS NOT NULL AND x.absender = ?))`, dokId, d.person_id ?? null, d.person_id ?? null, d.absender ?? null, d.absender ?? null).map((x) => x.betrag_ct);
      if (bisher.length >= 2 && a.betrag_ct > 5 * Math.max(...bisher))
        rueckfrage(`${d.absender ?? 'Dieser Absender'} hat bisher höchstens ${(Math.max(...bisher) / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 })} € berechnet, diese Rechnung lautet auf ${(a.betrag_ct / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 })} €. Ist der Betrag richtig gelesen?`);
      const gutschrift = d.typ === 'Gutschrift';
      const pos = [{ konto: kosten_konto_id, ct: a.kosten_ct, p35a_ct: a.p35a_ct }, ...a.vorsteuer.map((t) => ({ konto: t.konto_id, ct: t.ct }))];
      const id = bh.buchenIntern({ objekt_id: d.objekt_id, datum: datum ?? d.datum ?? ortszeit.heute(), beleg: d.rechnungsnr,
        text: (text ?? [d.absender, d.titel].filter(Boolean).join(' – ')).slice(0, 120), einheit_id: einheit_id ?? d.einheit_id ?? null,
        positionen: pos.map((p) => (gutschrift ? { soll_id: geld_konto_id, haben_id: p.konto, betrag_ct: p.ct, p35a_ct: p.p35a_ct }
          : { soll_id: p.konto, haben_id: geld_konto_id, betrag_ct: p.ct, p35a_ct: p.p35a_ct })) });
      bh.rechnungGebucht(id, datum ?? d.datum ?? ortszeit.heute(), { dokument_id: dokId });
      db.prepare(`UPDATE dokumente SET status = 'abgelegt' WHERE id = ?`).run(dokId);
      ar.kontaktSicherstellen(dokId);
      return id;
    }),
    // A sender whose invoices were booked at least twice the same way (same expense and money account, same house):
    // the proposal to book the next one alike. The sender is the contact, else the VAT id, else the sender's name.
    rechnungWieBisher: (dokId) => wieBisher(ar.dokument(dokId), gebuchteRechnungen()),
    // Invoices in the inbox that can be booked like before (not copies of filed ones).
    bekannteRechnungen: () => {
      const gebucht = gebuchteRechnungen();
      return all(`SELECT d.id FROM dokumente d WHERE d.status = 'postfach' AND d.typ IN ('Rechnung', 'Gutschrift') AND d.buchung_id IS NULL AND d.betrag_ct > 0 AND d.analyse = 'fertig'
          AND ${weltModul.zeileSql('d', weltModul.dokumentOhne('d'))} ORDER BY d.id`)
        .map((x) => { const d = ar.dokument(x.id); return { d, vorschlag: wieBisher(d, gebucht) }; })
        .filter((x) => x.vorschlag && !ar.dokumentDuplikat(x.d.id, { abgelegt: true }))
        .map(({ d, vorschlag }) => ({ id: d.id, titel: d.titel, absender: d.absender, betrag_ct: d.betrag_ct, datum: d.datum, ...vorschlag }));
    },
    // Books them all as proposed (each with its VAT and labour share, refusing copies); returns how many and which failed.
    bekannteBuchen: (ids) => {
      let n = 0;
      const fehler = [];
      for (const id of ids) {
        const v = alles.rechnungWieBisher(id);
        if (!v) { fehler.push({ id, grund: 'kein Vorschlag mehr' }); continue; }
        try {
          if (!ar.dokument(id).objekt_id) alles.dokumentSpeichern({ id, objekt_id: v.objekt_id });
          alles.belegBuchen(id, { kosten_konto_id: v.kosten_konto_id, geld_konto_id: v.geld_konto_id });
          n++;
        } catch (e) { fehler.push({ id, grund: e.message }); }
      }
      return { gebucht: n, fehler };
    },
    // The letter of a reminder: from the house's own world; taken back, it goes to the bin with it.
    mahnen: (x) => { begrenztPruefen(get('SELECT objekt_id FROM konten WHERE id = ?', x?.konto_id)?.objekt_id); wl.gleich(['konto', x?.konto_id], ['dokument', x?.dokument_id]); return bh.mahnen(x); },
    mahnungZuruecknehmen: (kontoId, id) => tx(() => { const d = bh.mahnungZuruecknehmen(kontoId, id); if (d) ar.dokumentLoeschen([d]); }),
    // Bank lines paid to a loan account are booked as instalments (interest + repayment).
    bankBuchen: (objektId, geldKontoId, zeilen, lernen) => {
      // A matched invoice or project invoice only from the house's own world (F-060).
      for (const z of zeilen ?? []) wl.gleich(['objekt', objektId], ['dokument', z?.dokument_id], ['projektposten', z?.projektposten_id]);
      // One cost account for a recognised invoice: split as when it is booked from the invoice (F-115).
      zeilen = (zeilen ?? []).map((z) => {
        if (!z.dokument_id || z.bestaetigt_id || z.betrag_ct >= 0 || z.teile?.length > 1 || get('SELECT klasse FROM konten WHERE id = ?', z.konto_id)?.klasse !== 'kosten') return { ...z, beleg: null };
        const d = ar.dokument(z.dokument_id), a = alles.belegAufteilung(z.dokument_id, { kosten_konto_id: z.konto_id, betrag_ct: -z.betrag_ct });
        return { ...z, beleg: { nr: d.rechnungsnr, einheit_id: d.einheit_id, positionen: [{ konto_id: z.konto_id, betrag_ct: a.kosten_ct, p35a_ct: a.p35a_ct }, ...a.vorsteuer.map((v) => ({ konto_id: v.konto_id, betrag_ct: v.ct }))] } };
      });
      const istDarlehen = (z) => !z.bestaetigt_id && z.konto_id && z.betrag_ct < 0 && dl.darlehenZuKonto(z.konto_id);
      let n = 0;
      for (const z of zeilen.filter(istDarlehen)) {
        if (bh.schonGebucht(z.ref)) continue;
        dl.darlehenRateBuchen(dl.darlehenZuKonto(z.konto_id).id, geldKontoId, z.datum, -z.betrag_ct, z.ref);
        n++;
      }
      return n + bh.bankBuchen(objektId, geldKontoId, zeilen.filter((z) => !istDarlehen(z)), lernen);
    },
    // SEPA files: posten = [{ schluessel, betrag_ct }] (person account or document); the items of the files since a date.
    sepaVermerken: (objektId, art, faellig, posten) => {
      db.prepare('INSERT INTO sepa_dateien (objekt_id, art, faellig, posten) VALUES (?, ?, ?, ?)').run(objektId, art, faellig ?? null, JSON.stringify(posten ?? []));
    },
    sepaVermerke: (objektId, art, seit) => {
      const out = {};
      for (const r of all('SELECT erstellt, faellig, posten FROM sepa_dateien WHERE objekt_id = ? AND art = ? AND erstellt >= ? ORDER BY erstellt', objektId, art, seit)) {
        for (const p of JSON.parse(r.posten)) out[p.schluessel] = { erstellt: r.erstellt, faellig: r.faellig, betrag_ct: p.betrag_ct };
      }
      return out;
    },
    // Changes made elsewhere (e.g. by Claude through the MCP connection) bump this number.
    datenVersion: () => db.prepare('PRAGMA data_version').get().data_version,
  };
  begrenzungAnlegen(alles);
  return alles;
}

module.exports = { open, api, datenStand, sicherungsOrdner, kontextSetzen, SCHEMA_VERSION: MIGRATIONS.length };
