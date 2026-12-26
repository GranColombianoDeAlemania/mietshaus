// Start again from nothing (E-37), once and by hand: makes an empty data set out of a downloaded backup. Users, their
// passwords and the settings are taken along, everything else (houses, people, postings, tasks, documents …) is not.
// The backup itself is only read. The new file is put in with Einstellungen → Datensicherung → „Sicherung
// wiederherstellen“; the server saves its present state first, so there is a way back.
// Run: node scripts/leeren.cjs [backup.sqlite]   (without a file: the newest Mietshaus-Sicherung-*.sqlite in Downloads)
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { open } = require('../electron/db.cjs');
const sicherung = require('../electron/sicherung.cjs');

// Taken along. Everything not named here stays behind, also tables added later.
const BLEIBT = ['benutzer', 'sitzungen', 'passkeys', 'push_abos', 'geraete', 'vorlagen', 'ablaeufe', 'zusatzfelder', 'indexwerte', 'fin_kategorien', 'rueckmeldungen'];
// Settings that belong to the old data: its id, marks of runs and locks, and everything kept per house (…_12) – a new
// house gets number 1 again and must not inherit the bank access of the old one.
const ALTE_DATEN = /^(datenbank_id|lean_seit|umstellung_.*|festgeschrieben_bis|auto_soll_ab|auto_letzter_lauf|sicherung_erstellt|sicherung_geraet|sicherungstest|letzte_sicherung|letzte_auto_sicherung|letzter_sicherungsfehler)$|_\d+$/;

function leeren(quelle, ziel) {
  sicherung.pruefen(quelle);
  if (fs.existsSync(ziel)) throw new Error(`${ziel} gibt es schon. Bitte erst umbenennen oder löschen.`);
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'mietshaus-leeren-'));
  try {
    // A copy brought to the present schema, so both sides have the same columns.
    const alt = path.join(ordner, 'alt.sqlite'), neu = path.join(ordner, 'neu.sqlite');
    fs.copyFileSync(quelle, alt);
    open(alt, 'app', null, { ohneUpdateSicherung: true }).close();
    open(neu, 'app', null, { ohneUpdateSicherung: true }).close();
    const db = new DatabaseSync(neu, { enableForeignKeyConstraints: false });
    db.prepare('ATTACH ? AS alt').run(alt);
    db.exec('BEGIN');
    for (const t of BLEIBT) {
      const spalten = db.prepare(`PRAGMA main.table_info("${t}")`).all().map((s) => `"${s.name}"`).join(', ');
      db.exec(`DELETE FROM main."${t}"; INSERT INTO main."${t}" (${spalten}) SELECT ${spalten} FROM alt."${t}"`);
    }
    const setzen = db.prepare('INSERT INTO main.einstellungen (schluessel, wert) VALUES (?, ?) ON CONFLICT (schluessel) DO UPDATE SET wert = excluded.wert');
    for (const e of db.prepare('SELECT schluessel, wert FROM alt.einstellungen').all()) if (!ALTE_DATEN.test(e.schluessel)) setzen.run(e.schluessel, e.wert);
    db.exec('DELETE FROM main.protokoll');
    const fehlend = db.prepare('PRAGMA main.foreign_key_check').all();
    if (fehlend.length) throw new Error(`Verweise ins Leere: ${[...new Set(fehlend.map((f) => f.table))].join(', ')}`);
    db.exec('COMMIT');
    db.exec('DETACH alt');
    sicherung.schreiben(db, ziel, { name: 'Leerer Neustart' });
    const benutzer = db.prepare('SELECT count(*) AS n FROM benutzer').get().n;
    db.close();
    sicherung.pruefen(ziel);
    return { benutzer };
  } finally { fs.rmSync(ordner, { recursive: true, force: true }); }
}

function neuesteSicherung() {
  const ordner = path.join(os.homedir(), 'Downloads');
  const alle = fs.readdirSync(ordner).filter((n) => /^Mietshaus-Sicherung.*\.sqlite$/.test(n)).map((n) => path.join(ordner, n));
  if (!alle.length) throw new Error('In „Downloads“ liegt keine Mietshaus-Sicherung. Lade sie zuerst herunter: Einstellungen → Datensicherung → „Sicherung erstellen“.');
  return alle.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
}

module.exports = { leeren };

if (require.main === module) {
  try {
    const quelle = path.resolve(process.argv[2] ?? neuesteSicherung());
    const ziel = path.join(path.dirname(quelle), `Mietshaus-leer-${path.basename(quelle).replace(/^Mietshaus-Sicherung-?/, '')}`);
    const r = leeren(quelle, ziel);
    console.log(`Gelesen: ${quelle} (unverändert)\nFertig:  ${ziel}\n${r.benutzer} Benutzer übernommen, sonst leer. Jetzt in Mietshaus: Einstellungen → Datensicherung → „Sicherung wiederherstellen“ → „Datei hochladen“.`);
  } catch (e) { console.error(e.message); process.exit(1); }
}
