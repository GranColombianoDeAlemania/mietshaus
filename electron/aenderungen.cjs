// Who changed what: the change stamp (time, device, user) on every record, the request context the triggers read
// (temp.kontext) and the change log (protokoll). All triggers are temporary, i.e. per connection; open() in db.cjs
// switches them on.

// Tables without change time: the log itself, settings of this installation and page state.
const AENDERUNG_AUSGENOMMEN = new Set(['protokoll', 'einstellungen', 'hinweis_status', 'checkliste', 'geraete', 'benutzer', 'sitzungen', 'push_abos', 'passkeys', 'mitteilungen', 'vorgangsschluessel', 'rueckmeldungen']);
const UTC_JETZT = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;

// Ordinary tables holding user data; with vorMigration the columns need not exist yet.
function aenderungsTabellen(db, vorMigration = false) {
  return db.prepare(`SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).all()
    .filter((t) => !/^CREATE VIRTUAL/i.test(t.sql) && !/WITHOUT ROWID/i.test(t.sql) && !/_fts(_\w+)?$/.test(t.name) && !AENDERUNG_AUSGENOMMEN.has(t.name))
    .map((t) => t.name)
    .filter((t) => vorMigration || db.prepare(`PRAGMA table_info(${t})`).all().some((c) => c.name === 'geaendert_am'));
}

// Who is changing data right now: source (app or Claude), device and user. A temporary table of this connection, read by
// the triggers; the server sets it before every request (kontextSetzen), the Mac app and the MCP server once.
const KONTEXT = (k) => `(SELECT wert FROM temp.kontext WHERE schluessel = '${k}')`;
// A user kept to one world (E-14, server/server.cjs): the house kinds of that world, as an SQL condition on a kind column.
const BEGRENZT = `(SELECT wert FROM temp.kontext WHERE schluessel = 'begrenzt')`;
const BEGRENZT_OBJEKT = (art) => `(${BEGRENZT} IS NULL OR ${art} IN ('gemischt', CASE ${BEGRENZT} WHEN 'weg' THEN 'weg' ELSE 'miete' END))`;

function kontextSetzen(db, werte) {
  const st = db.prepare('INSERT INTO temp.kontext (schluessel, wert) VALUES (?, ?) ON CONFLICT (schluessel) DO UPDATE SET wert = excluded.wert');
  for (const [k, v] of Object.entries(werte)) st.run(k, v == null ? null : String(v));
}

// Stamps every insert and change with time, device and user. Like the log these are temporary triggers of this
// connection; the inner UPDATE leaves the logged columns alone, so it adds no second log entry.
function aenderungenAktivieren(db) {
  const benutzerSpalte = (t) => db.prepare(`PRAGMA table_info(${t})`).all().some((c) => c.name === 'geaendert_benutzer');
  for (const t of aenderungsTabellen(db)) {
    const b = benutzerSpalte(t) ? `, geaendert_benutzer = ${KONTEXT('benutzer')}` : '';
    const setzen = `geaendert_am = ${UTC_JETZT}, geaendert_von = ${KONTEXT('geraet')}${b}`;
    db.exec(`
      CREATE TEMP TRIGGER IF NOT EXISTS stand_${t}_i AFTER INSERT ON main.${t} WHEN NEW.geaendert_am IS NULL BEGIN
        UPDATE main.${t} SET ${setzen} WHERE rowid = NEW.rowid; END;
      CREATE TEMP TRIGGER IF NOT EXISTS stand_${t}_u AFTER UPDATE ON main.${t} WHEN NEW.geaendert_am IS OLD.geaendert_am BEGIN
        UPDATE main.${t} SET ${setzen} WHERE rowid = NEW.rowid; END;`);
  }
}

// Newest change of a database (also of a backup): time (UTC), device, data set and schema version.
// Deletions and changes from before 0.9.1 are only found in the change log, which is kept in local time.
function datenStand(db) {
  const hat = (t) => !!db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(t);
  const einstellung = (k) => (hat('einstellungen') ? db.prepare('SELECT wert FROM einstellungen WHERE schluessel = ?').get(k)?.wert ?? null : null);
  let neu = { zeit: null, geraet: null };
  const nimm = (r) => { if (r?.zeit && (!neu.zeit || r.zeit > neu.zeit)) neu = { zeit: r.zeit, geraet: r.geraet ?? null }; };
  for (const t of aenderungsTabellen(db)) nimm(db.prepare(`SELECT geaendert_am AS zeit, geaendert_von AS geraet FROM ${t} WHERE geaendert_am IS NOT NULL ORDER BY geaendert_am DESC LIMIT 1`).get());
  if (hat('protokoll')) {
    const mitGeraet = db.prepare('PRAGMA table_info(protokoll)').all().some((c) => c.name === 'geraet');
    nimm(db.prepare(`SELECT strftime('%Y-%m-%dT%H:%M:%fZ', zeit, 'utc') AS zeit, ${mitGeraet ? 'geraet' : 'NULL'} AS geraet FROM protokoll ORDER BY id DESC LIMIT 1`).get());
  }
  const name = neu.geraet && hat('geraete') ? db.prepare('SELECT name FROM geraete WHERE id = ?').get(neu.geraet)?.name : null;
  return {
    zeit: neu.zeit, geraet: neu.geraet, geraet_name: name ?? neu.geraet,
    datenbank_id: einstellung('datenbank_id'), version: db.prepare('PRAGMA user_version').get().user_version,
    sicherung_erstellt: einstellung('sicherung_erstellt'), sicherung_geraet: einstellung('sicherung_geraet'),
  };
}

// Tables whose changes are logged, and columns left out of the log (large or derived).
const PROTOKOLLIERT = ['interessenten', 'uebergaben', 'objekte', 'einheiten', 'personen', 'mietverhaeltnisse', 'eigentum', 'konten', 'buchungen', 'anpassungen',
  'kautionen', 'kautionsbewegungen', 'kautionsabrechnungen', 'dokumente', 'darlehen', 'beschluesse', 'projekte', 'projektposten', 'zaehlerstaende', 'mahnungen', 'abrechnungen',
  'ratenplaene', 'erhaltungsverteilung', 'selbstnutzung', 'pflichten', 'pflicht_erledigt', 'inventar', 'begehungen', 'dauerausgaben', 'zusatzfelder', 'notizen',
  'vertrag_einheiten', 'zahler', 'bankbelege', 'vorgangsposten', 'schadenfaelle', 'abrechnungsbriefe',
  'versammlungen', 'tops', 'top_stimmverbote', 'umlaufbeschluesse', 'umlauf_stimmen', 'wegversand',
  // Meters: their readings are the basis of the heating cost statement (§ 6 HeizkostenV); a deleted meter can come back
  // with its readings (F-035, owner's decision E-13).
  'zaehler'];
// The change stamp (time, device, user) is not logged: who changed what is in the log's own columns, and the stamp
// written right after every insert or change would otherwise add a second entry on the server (F-021).
const NICHT_PROTOKOLLIEREN = new Set(['journal_nr', 'daten', 'erfasst', 'unterschrift_mieter', 'unterschrift_vermieter', 'erechnung', 'geaendert_am', 'geaendert_von', 'geaendert_benutzer']);
// The recognised text of a document is large; the text of a booking or a dunning letter belongs in the log.
const nichtProtokollieren = (tabelle, spalte) => NICHT_PROTOKOLLIEREN.has(spalte) || (tabelle === 'dokumente' && ['text', 'layout', 'gelesen', 'mail'].includes(spalte));

// Temporary triggers belong to this connection only; source, device and user come from temp.kontext.
function protokollAktivieren(db) {
  const q = KONTEXT('quelle'), g = KONTEXT('geraet'), b = KONTEXT('benutzer');
  for (const t of PROTOKOLLIERT) {
    const spalten = db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name).filter((c) => !nichtProtokollieren(t, c));
    const json = (alias) => `json_object(${spalten.map((c) => `'${c}', ${alias}.${c}`).join(', ')})`;
    db.exec(`
      CREATE TEMP TRIGGER IF NOT EXISTS log_${t}_i AFTER INSERT ON main.${t} BEGIN
        INSERT INTO main.protokoll (quelle, geraet, benutzer, tabelle, datensatz, aktion, neu) VALUES (${q}, ${g}, ${b}, '${t}', NEW.id, 'angelegt', ${json('NEW')}); END;
      CREATE TEMP TRIGGER IF NOT EXISTS log_${t}_u AFTER UPDATE ON main.${t} WHEN ${json('OLD')} IS NOT ${json('NEW')} BEGIN
        INSERT INTO main.protokoll (quelle, geraet, benutzer, tabelle, datensatz, aktion, alt, neu) VALUES (${q}, ${g}, ${b}, '${t}', NEW.id, 'geändert', ${json('OLD')}, ${json('NEW')}); END;
      CREATE TEMP TRIGGER IF NOT EXISTS log_${t}_d AFTER DELETE ON main.${t} BEGIN
        INSERT INTO main.protokoll (quelle, geraet, benutzer, tabelle, datensatz, aktion, alt) VALUES (${q}, ${g}, ${b}, '${t}', OLD.id, 'gelöscht', ${json('OLD')}); END;`);
  }
}

module.exports = { AENDERUNG_AUSGENOMMEN, UTC_JETZT, aenderungsTabellen, KONTEXT, BEGRENZT, BEGRENZT_OBJEKT, kontextSetzen, aenderungenAktivieren, datenStand, PROTOKOLLIERT, NICHT_PROTOKOLLIEREN, nichtProtokollieren, protokollAktivieren };
