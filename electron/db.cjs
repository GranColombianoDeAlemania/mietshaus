// Local SQLite database: schema migrations and a small whitelisted CRUD layer.
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const buchhaltung = require('./buchhaltung.cjs');
const ortszeit = require('./zeit.cjs');
const { selbstSql } = buchhaltung;
const abrechnung = require('./abrechnung.cjs');
const verwaltung = require('./verwaltung.cjs');
const archiv = require('./archiv.cjs');
const automatik = require('./automatik.cjs');
const projekte = require('./projekte.cjs');
const auswertung = require('./auswertung.cjs');
const akten = require('./akten.cjs');
const darlehen = require('./darlehen.cjs');
const mieterwechsel = require('./mieterwechsel.cjs');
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
const { AKTIONEN } = require('./claudeAktionen.cjs');
const kennzahlen = require('./kennzahlen.cjs');
const weltModul = require('./welt.cjs');

const MIGRATIONS = [
  `
  CREATE TABLE objekte (
    id INTEGER PRIMARY KEY,
    bezeichnung TEXT NOT NULL,
    art TEXT NOT NULL CHECK (art IN ('miete','weg','gemischt')),
    strasse TEXT, plz TEXT, ort TEXT,
    baujahr INTEGER,
    wj_beginn TEXT NOT NULL DEFAULT '01-01',
    iban TEXT, bic TEXT, bank TEXT,
    ruecklage_iban TEXT,
    sepa_glaeubiger_id TEXT,
    hausmeister TEXT,
    notiz TEXT,
    erstellt TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE einheiten (
    id INTEGER PRIMARY KEY,
    objekt_id INTEGER NOT NULL REFERENCES objekte(id) ON DELETE CASCADE,
    nr INTEGER NOT NULL,
    bezeichnung TEXT NOT NULL,
    art TEXT NOT NULL DEFAULT 'Wohnung',
    lage TEXT,
    wohnflaeche REAL,
    zimmer REAL,
    mea REAL,
    notiz TEXT,
    UNIQUE (objekt_id, nr)
  );
  CREATE TABLE personen (
    id INTEGER PRIMARY KEY,
    anrede TEXT, titel TEXT, vorname TEXT, nachname TEXT, firma TEXT,
    strasse TEXT, plz TEXT, ort TEXT, land TEXT DEFAULT 'Deutschland',
    telefon TEXT, mobil TEXT, email TEXT,
    iban TEXT, bic TEXT, kontoinhaber TEXT,
    geburtsdatum TEXT,
    notiz TEXT
  );
  CREATE TABLE mietverhaeltnisse (
    id INTEGER PRIMARY KEY,
    einheit_id INTEGER NOT NULL REFERENCES einheiten(id) ON DELETE CASCADE,
    person_id INTEGER NOT NULL REFERENCES personen(id),
    person2_id INTEGER REFERENCES personen(id),
    beginn TEXT NOT NULL,
    ende TEXT,
    kaltmiete_ct INTEGER NOT NULL DEFAULT 0,
    bk_vz_ct INTEGER NOT NULL DEFAULT 0,
    hk_vz_ct INTEGER NOT NULL DEFAULT 0,
    sonstiges_ct INTEGER NOT NULL DEFAULT 0,
    kaution_ct INTEGER NOT NULL DEFAULT 0,
    personen_anzahl REAL NOT NULL DEFAULT 1,
    faelligkeitstag INTEGER NOT NULL DEFAULT 3,
    lastschrift INTEGER NOT NULL DEFAULT 0,
    sepa_mandat TEXT,
    notiz TEXT
  );
  CREATE TABLE eigentum (
    id INTEGER PRIMARY KEY,
    einheit_id INTEGER NOT NULL REFERENCES einheiten(id) ON DELETE CASCADE,
    person_id INTEGER NOT NULL REFERENCES personen(id),
    person2_id INTEGER REFERENCES personen(id),
    beginn TEXT NOT NULL,
    ende TEXT,
    hausgeld_ct INTEGER NOT NULL DEFAULT 0,
    ruecklage_ct INTEGER NOT NULL DEFAULT 0,
    selbstnutzer INTEGER NOT NULL DEFAULT 0,
    faelligkeitstag INTEGER NOT NULL DEFAULT 1,
    lastschrift INTEGER NOT NULL DEFAULT 0,
    sepa_mandat TEXT,
    notiz TEXT
  );
  CREATE TABLE umlageschluessel (
    id INTEGER PRIMARY KEY,
    objekt_id INTEGER NOT NULL REFERENCES objekte(id) ON DELETE CASCADE,
    bezeichnung TEXT NOT NULL,
    einheit TEXT,
    typ TEXT NOT NULL CHECK (typ IN ('flaeche','mea','einheiten','personen','manuell'))
  );
  CREATE TABLE schluesselwerte (
    schluessel_id INTEGER NOT NULL REFERENCES umlageschluessel(id) ON DELETE CASCADE,
    einheit_id INTEGER NOT NULL REFERENCES einheiten(id) ON DELETE CASCADE,
    wert REAL NOT NULL DEFAULT 0,
    PRIMARY KEY (schluessel_id, einheit_id)
  );
  `,
  `
  CREATE TABLE konten (
    id INTEGER PRIMARY KEY,
    objekt_id INTEGER NOT NULL REFERENCES objekte(id) ON DELETE CASCADE,
    nr INTEGER NOT NULL,
    bezeichnung TEXT NOT NULL,
    klasse TEXT NOT NULL CHECK (klasse IN ('geld','kosten','einnahme','ruecklage','person')),
    kategorie TEXT,
    umlagefaehig INTEGER NOT NULL DEFAULT 0,
    heizkosten INTEGER NOT NULL DEFAULT 0,
    schluessel_id INTEGER REFERENCES umlageschluessel(id) ON DELETE SET NULL,
    weg_schluessel_id INTEGER REFERENCES umlageschluessel(id) ON DELETE SET NULL,
    aus_ruecklage INTEGER NOT NULL DEFAULT 0,
    p35a TEXT,
    iban TEXT,
    vertrag_typ TEXT CHECK (vertrag_typ IN ('miete','weg')),
    vertrag_id INTEGER,
    inaktiv INTEGER NOT NULL DEFAULT 0,
    UNIQUE (objekt_id, nr)
  );
  CREATE UNIQUE INDEX konten_vertrag ON konten (vertrag_typ, vertrag_id) WHERE vertrag_id IS NOT NULL;

  CREATE TABLE buchungen (
    id INTEGER PRIMARY KEY,
    objekt_id INTEGER NOT NULL REFERENCES objekte(id) ON DELETE CASCADE,
    datum TEXT NOT NULL,
    beleg TEXT,
    text TEXT,
    betrag_ct INTEGER NOT NULL CHECK (betrag_ct > 0),
    soll_id INTEGER NOT NULL REFERENCES konten(id),
    haben_id INTEGER NOT NULL REFERENCES konten(id),
    art TEXT NOT NULL DEFAULT 'manuell',
    monat TEXT,
    gruppe INTEGER,
    import_ref TEXT UNIQUE,
    erfasst TEXT NOT NULL DEFAULT (datetime('now')),
    CHECK (soll_id <> haben_id)
  );
  CREATE INDEX buchungen_datum ON buchungen (objekt_id, datum);
  CREATE INDEX buchungen_soll ON buchungen (soll_id);
  CREATE INDEX buchungen_haben ON buchungen (haben_id);

  -- Amount changes over time (stepped/indexed rent, new advance payments, new house money).
  CREATE TABLE anpassungen (
    id INTEGER PRIMARY KEY,
    vertrag_typ TEXT NOT NULL CHECK (vertrag_typ IN ('miete','weg')),
    vertrag_id INTEGER NOT NULL,
    gueltig_ab TEXT NOT NULL,
    grund TEXT NOT NULL DEFAULT 'manuell',
    kaltmiete_ct INTEGER, bk_vz_ct INTEGER, hk_vz_ct INTEGER, sonstiges_ct INTEGER,
    hausgeld_ct INTEGER, ruecklage_ct INTEGER,
    notiz TEXT,
    UNIQUE (vertrag_typ, vertrag_id, gueltig_ab)
  );

  CREATE TABLE zaehler (
    id INTEGER PRIMARY KEY,
    objekt_id INTEGER NOT NULL REFERENCES objekte(id) ON DELETE CASCADE,
    einheit_id INTEGER REFERENCES einheiten(id) ON DELETE CASCADE,
    art TEXT NOT NULL,
    nummer TEXT,
    ort TEXT,
    einheit TEXT,
    faktor REAL NOT NULL DEFAULT 1,
    einbau TEXT, ausbau TEXT, eichung_bis TEXT,
    notiz TEXT
  );
  CREATE TABLE zaehlerstaende (
    id INTEGER PRIMARY KEY,
    zaehler_id INTEGER NOT NULL REFERENCES zaehler(id) ON DELETE CASCADE,
    datum TEXT NOT NULL,
    stand REAL NOT NULL,
    notiz TEXT,
    UNIQUE (zaehler_id, datum)
  );

  CREATE TABLE mahnungen (
    id INTEGER PRIMARY KEY,
    konto_id INTEGER NOT NULL REFERENCES konten(id) ON DELETE CASCADE,
    datum TEXT NOT NULL,
    stufe INTEGER NOT NULL,
    offen_ct INTEGER NOT NULL,
    gebuehr_ct INTEGER NOT NULL DEFAULT 0,
    frist TEXT
  );

  CREATE TABLE bankregeln (
    id INTEGER PRIMARY KEY,
    objekt_id INTEGER NOT NULL REFERENCES objekte(id) ON DELETE CASCADE,
    muster TEXT NOT NULL,
    konto_id INTEGER NOT NULL REFERENCES konten(id) ON DELETE CASCADE,
    UNIQUE (objekt_id, muster)
  );

  -- Allocation keys may now come from meter consumption.
  CREATE TABLE umlageschluessel_neu (
    id INTEGER PRIMARY KEY,
    objekt_id INTEGER NOT NULL REFERENCES objekte(id) ON DELETE CASCADE,
    bezeichnung TEXT NOT NULL,
    einheit TEXT,
    typ TEXT NOT NULL CHECK (typ IN ('flaeche','mea','einheiten','personen','manuell','zaehler')),
    zaehler_art TEXT
  );
  INSERT INTO umlageschluessel_neu (id, objekt_id, bezeichnung, einheit, typ)
    SELECT id, objekt_id, bezeichnung, einheit, typ FROM umlageschluessel;
  DROP TABLE umlageschluessel;
  ALTER TABLE umlageschluessel_neu RENAME TO umlageschluessel;

  -- Which standard account groups ('miete', 'weg') were already created for the object.
  ALTER TABLE objekte ADD COLUMN kontenplan TEXT NOT NULL DEFAULT '';

  CREATE TABLE einstellungen (schluessel TEXT PRIMARY KEY, wert TEXT);
  `,
  `
  -- Saved statements and budget plans, kept as a snapshot for reprinting.
  CREATE TABLE abrechnungen (
    id INTEGER PRIMARY KEY,
    objekt_id INTEGER NOT NULL REFERENCES objekte(id) ON DELETE CASCADE,
    typ TEXT NOT NULL,
    von TEXT, bis TEXT,
    titel TEXT,
    daten TEXT NOT NULL,
    gebucht INTEGER NOT NULL DEFAULT 0,
    erstellt TEXT NOT NULL DEFAULT (datetime('now'))
  );
  `,
  `
  -- Phase 8: tenancy extras.
  CREATE TABLE kautionen (
    id INTEGER PRIMARY KEY,
    vertrag_id INTEGER NOT NULL UNIQUE REFERENCES mietverhaeltnisse(id) ON DELETE CASCADE,
    art TEXT NOT NULL DEFAULT 'konto',
    bank TEXT, iban TEXT, zinssatz REAL,
    notiz TEXT
  );
  CREATE TABLE kautionsbewegungen (
    id INTEGER PRIMARY KEY,
    kaution_id INTEGER NOT NULL REFERENCES kautionen(id) ON DELETE CASCADE,
    datum TEXT NOT NULL,
    art TEXT NOT NULL,
    betrag_ct INTEGER NOT NULL,
    text TEXT
  );
  CREATE TABLE indexwerte (monat TEXT PRIMARY KEY, wert REAL NOT NULL);
  CREATE TABLE mietmodelle (
    vertrag_id INTEGER PRIMARY KEY REFERENCES mietverhaeltnisse(id) ON DELETE CASCADE,
    art TEXT NOT NULL CHECK (art IN ('index','staffel')),
    basis_monat TEXT,
    mindestabstand_monate INTEGER NOT NULL DEFAULT 12
  );
  CREATE TABLE schluessel (
    id INTEGER PRIMARY KEY,
    objekt_id INTEGER NOT NULL REFERENCES objekte(id) ON DELETE CASCADE,
    bezeichnung TEXT NOT NULL,
    nummer TEXT,
    anzahl INTEGER NOT NULL DEFAULT 1,
    notiz TEXT
  );
  CREATE TABLE schluesselausgaben (
    id INTEGER PRIMARY KEY,
    schluessel_id INTEGER NOT NULL REFERENCES schluessel(id) ON DELETE CASCADE,
    person_id INTEGER NOT NULL REFERENCES personen(id),
    anzahl INTEGER NOT NULL DEFAULT 1,
    ausgabe TEXT NOT NULL,
    rueckgabe TEXT,
    notiz TEXT
  );
  CREATE TABLE versicherungen (
    id INTEGER PRIMARY KEY,
    objekt_id INTEGER NOT NULL REFERENCES objekte(id) ON DELETE CASCADE,
    art TEXT NOT NULL,
    gesellschaft TEXT, police TEXT,
    beitrag_ct INTEGER, faellig TEXT, kuendbar_bis TEXT, ablauf TEXT,
    notiz TEXT
  );

  -- Phase 9: owners' association.
  CREATE TABLE versammlungen (
    id INTEGER PRIMARY KEY,
    objekt_id INTEGER NOT NULL REFERENCES objekte(id) ON DELETE CASCADE,
    datum TEXT NOT NULL, uhrzeit TEXT, ort TEXT,
    art TEXT NOT NULL DEFAULT 'ordentlich',
    einladung_am TEXT,
    leitung TEXT, protokoll TEXT,
    notiz TEXT
  );
  CREATE TABLE tops (
    id INTEGER PRIMARY KEY,
    versammlung_id INTEGER NOT NULL REFERENCES versammlungen(id) ON DELETE CASCADE,
    nr INTEGER NOT NULL,
    titel TEXT NOT NULL,
    erlaeuterung TEXT,
    beschlussvorschlag TEXT,
    abstimmungsart TEXT NOT NULL DEFAULT 'kopf',
    ja REAL, nein REAL, enthaltung REAL,
    ergebnis TEXT,
    beschluss_id INTEGER REFERENCES beschluesse(id) ON DELETE SET NULL
  );
  CREATE TABLE beschluesse (
    id INTEGER PRIMARY KEY,
    objekt_id INTEGER NOT NULL REFERENCES objekte(id) ON DELETE CASCADE,
    nr INTEGER NOT NULL,
    datum TEXT NOT NULL,
    art TEXT NOT NULL DEFAULT 'versammlung',
    titel TEXT NOT NULL,
    text TEXT,
    ergebnis TEXT,
    status TEXT NOT NULL DEFAULT 'gueltig',
    vermerk TEXT,
    UNIQUE (objekt_id, nr)
  );
  CREATE TABLE rollen (
    id INTEGER PRIMARY KEY,
    objekt_id INTEGER NOT NULL REFERENCES objekte(id) ON DELETE CASCADE,
    person_id INTEGER NOT NULL REFERENCES personen(id),
    rolle TEXT NOT NULL,
    von TEXT, bis TEXT,
    notiz TEXT
  );

  -- Phase 10/11: documents, templates, cases and appointments.
  CREATE TABLE vorlagen (
    id INTEGER PRIMARY KEY,
    titel TEXT NOT NULL,
    kategorie TEXT,
    betreff TEXT,
    text TEXT
  );
  CREATE TABLE dokumente (
    id INTEGER PRIMARY KEY,
    objekt_id INTEGER REFERENCES objekte(id) ON DELETE CASCADE,
    person_id INTEGER REFERENCES personen(id) ON DELETE SET NULL,
    einheit_id INTEGER REFERENCES einheiten(id) ON DELETE SET NULL,
    titel TEXT NOT NULL,
    kategorie TEXT,
    datum TEXT,
    datei TEXT NOT NULL,
    name TEXT,
    groesse INTEGER,
    notiz TEXT
  );
  CREATE TABLE vorgaenge (
    id INTEGER PRIMARY KEY,
    objekt_id INTEGER REFERENCES objekte(id) ON DELETE CASCADE,
    person_id INTEGER REFERENCES personen(id) ON DELETE SET NULL,
    einheit_id INTEGER REFERENCES einheiten(id) ON DELETE SET NULL,
    titel TEXT NOT NULL,
    kategorie TEXT,
    status TEXT NOT NULL DEFAULT 'offen',
    prioritaet INTEGER NOT NULL DEFAULT 2,
    faellig TEXT,
    beschreibung TEXT,
    erstellt TEXT NOT NULL DEFAULT (date('now'))
  );
  CREATE TABLE vorgangseintraege (
    id INTEGER PRIMARY KEY,
    vorgang_id INTEGER NOT NULL REFERENCES vorgaenge(id) ON DELETE CASCADE,
    datum TEXT NOT NULL,
    art TEXT NOT NULL DEFAULT 'notiz',
    text TEXT NOT NULL
  );
  CREATE TABLE termine (
    id INTEGER PRIMARY KEY,
    objekt_id INTEGER REFERENCES objekte(id) ON DELETE CASCADE,
    person_id INTEGER REFERENCES personen(id) ON DELETE SET NULL,
    vorgang_id INTEGER REFERENCES vorgaenge(id) ON DELETE SET NULL,
    titel TEXT NOT NULL,
    datum TEXT NOT NULL,
    uhrzeit TEXT, dauer_min INTEGER,
    ort TEXT,
    erledigt INTEGER NOT NULL DEFAULT 0,
    notiz TEXT
  );
  `,
  `
  -- Document archive: inbox status, recognised text and extracted fields.
  ALTER TABLE dokumente ADD COLUMN status TEXT NOT NULL DEFAULT 'abgelegt';
  ALTER TABLE dokumente ADD COLUMN typ TEXT;
  ALTER TABLE dokumente ADD COLUMN text TEXT;
  ALTER TABLE dokumente ADD COLUMN sha256 TEXT;
  ALTER TABLE dokumente ADD COLUMN seiten INTEGER;
  ALTER TABLE dokumente ADD COLUMN ocr INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE dokumente ADD COLUMN betrag_ct INTEGER;
  ALTER TABLE dokumente ADD COLUMN absender TEXT;
  ALTER TABLE dokumente ADD COLUMN rechnungsnr TEXT;
  ALTER TABLE dokumente ADD COLUMN iban TEXT;
  ALTER TABLE dokumente ADD COLUMN faellig TEXT;
  ALTER TABLE dokumente ADD COLUMN zusammenfassung TEXT;
  ALTER TABLE dokumente ADD COLUMN buchung_id INTEGER REFERENCES buchungen(id) ON DELETE SET NULL;
  ALTER TABLE dokumente ADD COLUMN quelle TEXT;
  ALTER TABLE dokumente ADD COLUMN erfasst TEXT;
  ALTER TABLE dokumente ADD COLUMN analyse TEXT NOT NULL DEFAULT 'offen';
  UPDATE dokumente SET erfasst = coalesce(datum, date('now'));
  CREATE INDEX dokumente_status ON dokumente (status);
  CREATE INDEX dokumente_sha ON dokumente (sha256);
  -- Search index over normalised text (umlauts folded), rowid = dokumente.id.
  CREATE VIRTUAL TABLE dokumente_fts USING fts5(titel, inhalt, tokenize = 'unicode61 remove_diacritics 2');
  `,
  `
  -- Hints the user snoozed (bis = date) or marked as done.
  CREATE TABLE hinweis_status (schluessel TEXT PRIMARY KEY, status TEXT NOT NULL, bis TEXT, gesetzt TEXT NOT NULL DEFAULT (datetime('now')));
  `,
  `
  -- Projects: standalone or linked to an object (then invoices can be booked in its ledger).
  CREATE TABLE projekte (
    id INTEGER PRIMARY KEY,
    titel TEXT NOT NULL,
    beschreibung TEXT,
    status TEXT NOT NULL DEFAULT 'planung',
    objekt_id INTEGER REFERENCES objekte(id) ON DELETE SET NULL,
    einheit_id INTEGER REFERENCES einheiten(id) ON DELETE SET NULL,
    kosten_konto_id INTEGER REFERENCES konten(id) ON DELETE SET NULL,
    budget_ct INTEGER,
    beginn TEXT, ende TEXT,
    notiz TEXT,
    erstellt TEXT NOT NULL DEFAULT (date('now'))
  );
  CREATE TABLE projektaufgaben (
    id INTEGER PRIMARY KEY,
    projekt_id INTEGER NOT NULL REFERENCES projekte(id) ON DELETE CASCADE,
    titel TEXT NOT NULL,
    gewerk TEXT,
    beginn TEXT NOT NULL,
    ende TEXT NOT NULL,
    fortschritt INTEGER NOT NULL DEFAULT 0,
    nach_id INTEGER REFERENCES projektaufgaben(id) ON DELETE SET NULL,
    person_id INTEGER REFERENCES personen(id) ON DELETE SET NULL,
    meilenstein INTEGER NOT NULL DEFAULT 0,
    sort INTEGER NOT NULL DEFAULT 0,
    notiz TEXT
  );
  CREATE TABLE projektposten (
    id INTEGER PRIMARY KEY,
    projekt_id INTEGER NOT NULL REFERENCES projekte(id) ON DELETE CASCADE,
    art TEXT NOT NULL CHECK (art IN ('angebot','auftrag','rechnung','sonstiges')),
    datum TEXT,
    firma TEXT,
    person_id INTEGER REFERENCES personen(id) ON DELETE SET NULL,
    titel TEXT NOT NULL,
    betrag_ct INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'offen',
    bezahlt_am TEXT,
    faellig TEXT,
    aufgabe_id INTEGER REFERENCES projektaufgaben(id) ON DELETE SET NULL,
    dokument_id INTEGER REFERENCES dokumente(id) ON DELETE SET NULL,
    buchung_id INTEGER REFERENCES buchungen(id) ON DELETE SET NULL,
    notiz TEXT
  );
  ALTER TABLE dokumente ADD COLUMN projekt_id INTEGER REFERENCES projekte(id) ON DELETE SET NULL;
  ALTER TABLE vorgaenge ADD COLUMN projekt_id INTEGER REFERENCES projekte(id) ON DELETE CASCADE;
  ALTER TABLE termine ADD COLUMN projekt_id INTEGER REFERENCES projekte(id) ON DELETE CASCADE;
  `,
  `
  -- Purchase data for yield and depreciation, and manual tax inputs per object and year.
  ALTER TABLE objekte ADD COLUMN kaufpreis_ct INTEGER;
  ALTER TABLE objekte ADD COLUMN kaufnebenkosten_ct INTEGER;
  ALTER TABLE objekte ADD COLUMN kaufdatum TEXT;
  ALTER TABLE objekte ADD COLUMN gebaeudeanteil REAL;
  ALTER TABLE objekte ADD COLUMN afa_satz REAL;
  CREATE TABLE steuerangaben (
    objekt_id INTEGER NOT NULL REFERENCES objekte(id) ON DELETE CASCADE,
    jahr INTEGER NOT NULL,
    schuldzinsen_ct INTEGER, geldbeschaffung_ct INTEGER, fahrtkosten_ct INTEGER, sonstige_ct INTEGER,
    ruecklage_hausgeld_ct INTEGER,
    notiz TEXT,
    PRIMARY KEY (objekt_id, jahr)
  );
  `,
  `
  ALTER TABLE objekte ADD COLUMN titelbild_id INTEGER REFERENCES dokumente(id) ON DELETE SET NULL;
  `,
  `
  -- Loans: a new account class 'darlehen' (liability) and the loan master data.
  CREATE TABLE konten_neu (
    id INTEGER PRIMARY KEY,
    objekt_id INTEGER NOT NULL REFERENCES objekte(id) ON DELETE CASCADE,
    nr INTEGER NOT NULL,
    bezeichnung TEXT NOT NULL,
    klasse TEXT NOT NULL CHECK (klasse IN ('geld','kosten','einnahme','ruecklage','person','darlehen')),
    kategorie TEXT,
    umlagefaehig INTEGER NOT NULL DEFAULT 0,
    heizkosten INTEGER NOT NULL DEFAULT 0,
    schluessel_id INTEGER REFERENCES umlageschluessel(id) ON DELETE SET NULL,
    weg_schluessel_id INTEGER REFERENCES umlageschluessel(id) ON DELETE SET NULL,
    aus_ruecklage INTEGER NOT NULL DEFAULT 0,
    p35a TEXT,
    iban TEXT,
    vertrag_typ TEXT CHECK (vertrag_typ IN ('miete','weg')),
    vertrag_id INTEGER,
    inaktiv INTEGER NOT NULL DEFAULT 0,
    UNIQUE (objekt_id, nr)
  );
  INSERT INTO konten_neu SELECT id, objekt_id, nr, bezeichnung, klasse, kategorie, umlagefaehig, heizkosten, schluessel_id, weg_schluessel_id,
    aus_ruecklage, p35a, iban, vertrag_typ, vertrag_id, inaktiv FROM konten;
  DROP TABLE konten;
  ALTER TABLE konten_neu RENAME TO konten;
  CREATE UNIQUE INDEX konten_vertrag ON konten (vertrag_typ, vertrag_id) WHERE vertrag_id IS NOT NULL;

  CREATE TABLE darlehen (
    id INTEGER PRIMARY KEY,
    objekt_id INTEGER NOT NULL REFERENCES objekte(id) ON DELETE CASCADE,
    bank TEXT NOT NULL,
    vertragsnr TEXT,
    betrag_ct INTEGER NOT NULL,
    auszahlung TEXT,
    zinssatz REAL NOT NULL,
    tilgung_satz REAL,
    rate_ct INTEGER,
    erste_rate TEXT NOT NULL,
    zinsbindung_bis TEXT,
    sondertilgung_ct INTEGER,
    konto_id INTEGER REFERENCES konten(id) ON DELETE SET NULL,
    notiz TEXT
  );
  `,
  `
  -- Change log (GoBD): every insert, change and deletion of important records with time and source.
  CREATE TABLE protokoll (
    id INTEGER PRIMARY KEY,
    zeit TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%S', 'now', 'localtime')),
    quelle TEXT NOT NULL,
    tabelle TEXT NOT NULL,
    datensatz INTEGER,
    aktion TEXT NOT NULL,
    alt TEXT,
    neu TEXT
  );
  CREATE INDEX protokoll_tabelle ON protokoll (tabelle, datensatz);
  CREATE INDEX protokoll_zeit ON protokoll (zeit);
  ALTER TABLE buchungen ADD COLUMN storno_von INTEGER REFERENCES buchungen(id);

  -- Closed periods: postings dated on or before the lock date can no longer be changed or deleted.
  CREATE TRIGGER buchungen_festschreibung_update BEFORE UPDATE ON buchungen
    WHEN OLD.datum <= coalesce((SELECT wert FROM einstellungen WHERE schluessel = 'festgeschrieben_bis'), '0000-00-00')
  BEGIN SELECT RAISE(ABORT, 'Diese Buchung liegt in einem festgeschriebenen Zeitraum und kann nur storniert werden.'); END;
  CREATE TRIGGER buchungen_festschreibung_delete BEFORE DELETE ON buchungen
    WHEN OLD.datum <= coalesce((SELECT wert FROM einstellungen WHERE schluessel = 'festgeschrieben_bis'), '0000-00-00')
  BEGIN SELECT RAISE(ABORT, 'Diese Buchung liegt in einem festgeschriebenen Zeitraum und kann nur storniert werden.'); END;
  CREATE TRIGGER buchungen_festschreibung_insert BEFORE INSERT ON buchungen
    WHEN NEW.datum <= coalesce((SELECT wert FROM einstellungen WHERE schluessel = 'festgeschrieben_bis'), '0000-00-00')
  BEGIN SELECT RAISE(ABORT, 'Das Buchungsdatum liegt in einem festgeschriebenen Zeitraum. Bitte ein späteres Datum wählen.'); END;
  `,
  `
  -- Hand-over protocols (move-in / move-out) and the tenant change checklist.
  CREATE TABLE uebergaben (
    id INTEGER PRIMARY KEY,
    einheit_id INTEGER NOT NULL REFERENCES einheiten(id) ON DELETE CASCADE,
    vertrag_id INTEGER REFERENCES mietverhaeltnisse(id) ON DELETE SET NULL,
    art TEXT NOT NULL CHECK (art IN ('einzug','auszug')),
    datum TEXT NOT NULL,
    teilnehmer TEXT,
    raeume TEXT NOT NULL DEFAULT '[]',
    zaehler TEXT NOT NULL DEFAULT '[]',
    schluessel TEXT NOT NULL DEFAULT '[]',
    notiz TEXT,
    unterschrift_mieter TEXT,
    unterschrift_vermieter TEXT,
    abgeschlossen INTEGER NOT NULL DEFAULT 0,
    dokument_id INTEGER REFERENCES dokumente(id) ON DELETE SET NULL
  );
  CREATE TABLE mieterwechsel (
    vertrag_id INTEGER PRIMARY KEY REFERENCES mietverhaeltnisse(id) ON DELETE CASCADE,
    kuendigung_eingang TEXT,
    kuendigung_durch TEXT,
    schritte TEXT NOT NULL DEFAULT '{}',
    notiz TEXT
  );
  `,
  `
  -- Letting: offer per vacant unit and interested parties.
  CREATE TABLE angebote (
    einheit_id INTEGER PRIMARY KEY REFERENCES einheiten(id) ON DELETE CASCADE,
    kaltmiete_ct INTEGER, bk_vz_ct INTEGER, hk_vz_ct INTEGER, kaution_ct INTEGER,
    frei_ab TEXT, titel TEXT, beschreibung TEXT, ausstattung TEXT, energie TEXT,
    aktiv INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE interessenten (
    id INTEGER PRIMARY KEY,
    einheit_id INTEGER NOT NULL REFERENCES einheiten(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    email TEXT, telefon TEXT,
    status TEXT NOT NULL DEFAULT 'neu',
    besichtigung TEXT,
    personen INTEGER, einkommen_ct INTEGER, beruf TEXT,
    haustiere TEXT, einzug_wunsch TEXT,
    selbstauskunft INTEGER NOT NULL DEFAULT 0, bonitaet INTEGER NOT NULL DEFAULT 0,
    bewertung INTEGER,
    quelle TEXT, notiz TEXT,
    person_id INTEGER REFERENCES personen(id) ON DELETE SET NULL,
    erstellt TEXT NOT NULL DEFAULT (date('now'))
  );
  `,
  `
  -- How the month of moving in / out is charged: by day, as a full month, or (moving in) from the next month on.
  ALTER TABLE mietverhaeltnisse ADD COLUMN teilmonat_beginn TEXT NOT NULL DEFAULT 'anteilig';
  ALTER TABLE mietverhaeltnisse ADD COLUMN teilmonat_ende TEXT NOT NULL DEFAULT 'anteilig';
  ALTER TABLE eigentum ADD COLUMN teilmonat_beginn TEXT NOT NULL DEFAULT 'anteilig';
  ALTER TABLE eigentum ADD COLUMN teilmonat_ende TEXT NOT NULL DEFAULT 'anteilig';
  -- Commercial lettings with the option to charge VAT (§ 9 UStG): rate in percent, amounts stay net.
  ALTER TABLE mietverhaeltnisse ADD COLUMN ust_satz REAL NOT NULL DEFAULT 0;

  -- Instalment agreements for arrears.
  CREATE TABLE ratenplaene (
    id INTEGER PRIMARY KEY,
    konto_id INTEGER NOT NULL REFERENCES konten(id) ON DELETE CASCADE,
    datum TEXT NOT NULL,
    betrag_ct INTEGER NOT NULL,
    rate_ct INTEGER NOT NULL,
    erste_rate TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'aktiv',
    notiz TEXT,
    dokument_id INTEGER REFERENCES dokumente(id) ON DELETE SET NULL
  );

  -- Notice of termination, recorded with the tenant change.
  ALTER TABLE mieterwechsel ADD COLUMN kuendigung_art TEXT;
  ALTER TABLE mieterwechsel ADD COLUMN kuendigung_zum TEXT;
  ALTER TABLE mieterwechsel ADD COLUMN dokument_id INTEGER REFERENCES dokumente(id) ON DELETE SET NULL;

  -- Larger maintenance costs spread over 2 to 5 years for income tax (§ 82b EStDV).
  CREATE TABLE erhaltungsverteilung (
    id INTEGER PRIMARY KEY,
    objekt_id INTEGER NOT NULL REFERENCES objekte(id) ON DELETE CASCADE,
    jahr INTEGER NOT NULL,
    betrag_ct INTEGER NOT NULL,
    jahre INTEGER NOT NULL CHECK (jahre BETWEEN 2 AND 5),
    text TEXT
  );

  -- Ticked checklist items (first steps, year-end).
  CREATE TABLE checkliste (
    liste TEXT NOT NULL,
    punkt TEXT NOT NULL,
    erledigt TEXT NOT NULL DEFAULT (date('now')),
    PRIMARY KEY (liste, punkt)
  );

  -- E-invoices: the data read from the XML; net amount and VAT for input tax.
  ALTER TABLE dokumente ADD COLUMN erechnung TEXT;
  ALTER TABLE dokumente ADD COLUMN netto_ct INTEGER;
  ALTER TABLE dokumente ADD COLUMN ust_ct INTEGER;

  -- VAT accounts need their own class.
  CREATE TABLE konten_neu (
    id INTEGER PRIMARY KEY,
    objekt_id INTEGER NOT NULL REFERENCES objekte(id) ON DELETE CASCADE,
    nr INTEGER NOT NULL,
    bezeichnung TEXT NOT NULL,
    klasse TEXT NOT NULL CHECK (klasse IN ('geld','kosten','einnahme','ruecklage','person','darlehen','steuer')),
    kategorie TEXT,
    umlagefaehig INTEGER NOT NULL DEFAULT 0,
    heizkosten INTEGER NOT NULL DEFAULT 0,
    schluessel_id INTEGER REFERENCES umlageschluessel(id) ON DELETE SET NULL,
    weg_schluessel_id INTEGER REFERENCES umlageschluessel(id) ON DELETE SET NULL,
    aus_ruecklage INTEGER NOT NULL DEFAULT 0,
    p35a TEXT,
    iban TEXT,
    vertrag_typ TEXT CHECK (vertrag_typ IN ('miete','weg')),
    vertrag_id INTEGER,
    inaktiv INTEGER NOT NULL DEFAULT 0,
    UNIQUE (objekt_id, nr)
  );
  INSERT INTO konten_neu SELECT id, objekt_id, nr, bezeichnung, klasse, kategorie, umlagefaehig, heizkosten, schluessel_id, weg_schluessel_id,
    aus_ruecklage, p35a, iban, vertrag_typ, vertrag_id, inaktiv FROM konten;
  DROP TABLE konten;
  ALTER TABLE konten_neu RENAME TO konten;
  CREATE UNIQUE INDEX konten_vertrag ON konten (vertrag_typ, vertrag_id) WHERE vertrag_id IS NOT NULL;
  `,
  `
  -- Share of input tax that may be deducted (mixed houses: commercial share), in percent.
  ALTER TABLE objekte ADD COLUMN vorsteuer_quote REAL;
  `,
  `
  -- Cap for rent increases under § 558 BGB in percent: 20, or 15 where a state ordinance applies.
  ALTER TABLE objekte ADD COLUMN kappungsgrenze INTEGER;
  `,
  `
  -- Units the landlord lives in: periods with the size of the household. Such a unit is not vacant; in the
  -- service-charge statement it bears its own share, and for income tax only the rented part counts.
  CREATE TABLE selbstnutzung (
    id INTEGER PRIMARY KEY,
    einheit_id INTEGER NOT NULL REFERENCES einheiten(id) ON DELETE CASCADE,
    beginn TEXT NOT NULL,
    ende TEXT,
    personen REAL NOT NULL DEFAULT 1,
    notiz TEXT
  );
  CREATE INDEX selbstnutzung_einheit ON selbstnutzung (einheit_id);
  -- Costs that concern one unit (repairs, renovation): kept fully for a rented unit, not at all for the own one.
  ALTER TABLE buchungen ADD COLUMN einheit_id INTEGER REFERENCES einheiten(id) ON DELETE SET NULL;
  -- Local comparative rent and rent index range per m² (cents), per object and optionally per unit.
  ALTER TABLE objekte ADD COLUMN vergleichsmiete_ct INTEGER;
  ALTER TABLE objekte ADD COLUMN mietspiegel_von_ct INTEGER;
  ALTER TABLE objekte ADD COLUMN mietspiegel_bis_ct INTEGER;
  ALTER TABLE einheiten ADD COLUMN vergleichsmiete_ct INTEGER;
  ALTER TABLE einheiten ADD COLUMN mietspiegel_von_ct INTEGER;
  ALTER TABLE einheiten ADD COLUMN mietspiegel_bis_ct INTEGER;
  -- Deductible share of loan interest in percent when it differs from the rented share of the area.
  ALTER TABLE steuerangaben ADD COLUMN zins_anteil REAL;
  `,
  `
  -- Rent and house money are monthly amounts: a month of moving in or out is charged in full (or, moving in, from the
  -- next month on), never by day. The months booked by day before are rebooked once by the app (umstellungMonatlich).
  UPDATE mietverhaeltnisse SET teilmonat_beginn = 'voll' WHERE teilmonat_beginn NOT IN ('voll', 'folgemonat');
  UPDATE mietverhaeltnisse SET teilmonat_ende = 'voll';
  UPDATE eigentum SET teilmonat_beginn = 'voll' WHERE teilmonat_beginn NOT IN ('voll', 'folgemonat');
  UPDATE eigentum SET teilmonat_ende = 'voll';
  -- Rent month: the calendar month ('erster') or from the day of moving in to the day before it next month ('einzug').
  ALTER TABLE mietverhaeltnisse ADD COLUMN mietmonat_ab TEXT NOT NULL DEFAULT 'erster';
  -- Service-charge statement of the tenancy: by the rent months it is charged for ('mietmonate'), or by the days
  -- from moving in to moving out ('wohntage').
  ALTER TABLE mietverhaeltnisse ADD COLUMN bk_abrechnung TEXT NOT NULL DEFAULT 'mietmonate';
  -- Operating costs: advance payment settled every year ('vorauszahlung'), flat fee without statement ('pauschale')
  -- or included in the rent ('inklusiv').
  ALTER TABLE mietverhaeltnisse ADD COLUMN bk_art TEXT NOT NULL DEFAULT 'vorauszahlung';
  `,
  `
  -- Only where a tenancy says so: the month of moving in charged for its days from the move-in day
  -- (teilmonat_beginn 'teilbetrag', optionally with an agreed amount) and the month of moving out up to the move-out
  -- day (teilmonat_ende 'teilbetrag'). Agreed amount in cents, without VAT; empty means by days.
  ALTER TABLE mietverhaeltnisse ADD COLUMN teilbetrag_beginn_ct INTEGER;
  `,
  // Version 0.9.1: every record carries the time (UTC) and device of its last change, so copies of several users can
  // later be merged record by record, keeping the newest change. The data set gets an id, so backups can be matched
  // to it. Tables created by later migrations need the two columns as well (see AENDERUNG_AUSGENOMMEN).
  (db) => {
    // Claude's proposals for bookings, contracts and bank details, waiting for the user's approval (claudeAktionen.cjs).
    db.exec(`CREATE TABLE vorschlaege (
      id INTEGER PRIMARY KEY,
      erstellt TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      werkzeug TEXT NOT NULL,
      argumente TEXT NOT NULL,
      beschreibung TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'offen' CHECK (status IN ('offen', 'uebernommen', 'verworfen')),
      ergebnis TEXT,
      erledigt TEXT
    );`);
    for (const t of aenderungsTabellen(db, true)) db.exec(`ALTER TABLE ${t} ADD COLUMN geaendert_am TEXT; ALTER TABLE ${t} ADD COLUMN geaendert_von TEXT;`);
    db.exec(`
      CREATE TABLE geraete (id TEXT PRIMARY KEY, name TEXT NOT NULL, zuletzt TEXT);
      ALTER TABLE protokoll ADD COLUMN geraet TEXT;
      INSERT INTO einstellungen (schluessel, wert) VALUES ('datenbank_id', lower(hex(randomblob(16)))) ON CONFLICT (schluessel) DO NOTHING;`);
  },
  // Version 0.10: users of the server (2–3 people with the same rights) and their sessions; every record and log entry
  // names the user of its last change. Neither table is reachable through the generic save/get/liste (not in TABLES).
  (db) => {
    for (const t of aenderungsTabellen(db)) db.exec(`ALTER TABLE ${t} ADD COLUMN geaendert_benutzer INTEGER`);
    db.exec(`
      ALTER TABLE protokoll ADD COLUMN benutzer INTEGER;
      CREATE TABLE benutzer (
        id INTEGER PRIMARY KEY,
        login TEXT NOT NULL UNIQUE COLLATE NOCASE,
        name TEXT NOT NULL,
        passwort_hash TEXT NOT NULL,
        aktiv INTEGER NOT NULL DEFAULT 1,
        claude_token_hash TEXT,
        erstellt TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
      CREATE TABLE sitzungen (
        token_hash TEXT PRIMARY KEY,
        benutzer_id INTEGER NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,
        erstellt TEXT NOT NULL,
        zuletzt TEXT NOT NULL,
        geraet TEXT
      );`);
  },
  // Cases can be assigned to a user of the server (no foreign key: users exist only there).
  `ALTER TABLE vorgaenge ADD COLUMN zustaendig INTEGER;`,
  // Push notifications: one subscription per device and user (Web Push), with the kinds of notes it wants.
  `CREATE TABLE push_abos (
    id INTEGER PRIMARY KEY,
    benutzer_id INTEGER REFERENCES benutzer(id) ON DELETE CASCADE,
    endpoint TEXT NOT NULL UNIQUE,
    schluessel TEXT NOT NULL,
    arten TEXT NOT NULL DEFAULT 'postfach,aufgaben,morgen,sicherung',
    geraet TEXT,
    erstellt TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );`,
  // Passkeys (Touch ID, Face ID, security keys) as a login without password: the public key per device and user.
  `CREATE TABLE passkeys (
    id TEXT PRIMARY KEY,
    benutzer_id INTEGER NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,
    oeffentlich TEXT NOT NULL,
    zaehler INTEGER NOT NULL DEFAULT 0,
    transporte TEXT,
    name TEXT,
    erstellt TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    zuletzt TEXT
  );`,
  // Invitations: a one-time link (hash kept) with which a new user sets the password; also to reset a forgotten one.
  `ALTER TABLE benutzer ADD COLUMN einladung_hash TEXT;
   ALTER TABLE benutzer ADD COLUMN einladung_bis TEXT;`,
  // Calendar subscription (iPhone, Mac): a secret link per user, of which only the hash is kept.
  `ALTER TABLE benutzer ADD COLUMN kalender_token_hash TEXT;`,
  // Photos at a case (damage) and the photo behind a meter reading (proof for the statement).
  `ALTER TABLE dokumente ADD COLUMN vorgang_id INTEGER REFERENCES vorgaenge(id) ON DELETE SET NULL;
   ALTER TABLE zaehlerstaende ADD COLUMN dokument_id INTEGER REFERENCES dokumente(id) ON DELETE SET NULL;`,
  // Notifications about the server itself: whoever gets the backup problems gets these too.
  `UPDATE push_abos SET arten = arten || ',server' WHERE (',' || arten || ',') LIKE '%,sicherung,%';`,
  // Invoices in detail: who sent it (letterhead and imprint), VAT per rate, the line items and the labour share (§ 35a);
  // the labour share of a posting; tax ids of contacts; a recycle bin for documents (status 'papierkorb', 30 days).
  `ALTER TABLE dokumente ADD COLUMN steller TEXT;
   ALTER TABLE dokumente ADD COLUMN steuer TEXT;
   ALTER TABLE dokumente ADD COLUMN positionen TEXT;
   ALTER TABLE dokumente ADD COLUMN lohn_ct INTEGER;
   ALTER TABLE dokumente ADD COLUMN geloescht TEXT;
   ALTER TABLE dokumente ADD COLUMN geloescht_aus TEXT;
   ALTER TABLE buchungen ADD COLUMN p35a_ct INTEGER;
   ALTER TABLE personen ADD COLUMN ust_id TEXT;
   ALTER TABLE personen ADD COLUMN steuernr TEXT;
   ALTER TABLE personen ADD COLUMN web TEXT;
   UPDATE dokumente SET analyse = 'offen' WHERE status = 'postfach' OR erechnung IS NOT NULL;`,
  // The notification bell: notifications per user with their target and when they were read.
  `CREATE TABLE mitteilungen (
    id INTEGER PRIMARY KEY,
    benutzer_id INTEGER REFERENCES benutzer(id) ON DELETE CASCADE,
    art TEXT NOT NULL,
    titel TEXT NOT NULL,
    text TEXT,
    ziel TEXT,
    erstellt TEXT NOT NULL,
    gelesen TEXT
  );
  CREATE INDEX mitteilungen_benutzer ON mitteilungen (benutzer_id, gelesen);`,
  // Tasks: who wrote an entry (comments, status changes), the day of the last reminder; the new notification kinds
  // go to whoever already gets assigned cases.
  `ALTER TABLE vorgangseintraege ADD COLUMN von TEXT;
   ALTER TABLE vorgaenge ADD COLUMN erinnert TEXT;
   UPDATE push_abos SET arten = arten || ',faellig,kommentar' WHERE (',' || arten || ',') LIKE '%,aufgaben,%';`,
  // Where a house is (saved on the spot from a phone): photos taken there find their house.
  `ALTER TABLE objekte ADD COLUMN breite REAL;
   ALTER TABLE objekte ADD COLUMN laenge REAL;`,
  // SEPA files created (direct debits, transfers) with what went into them: until the money shows up on the statement,
  // the same items are not offered again by default – a second file would collect or pay twice.
  `CREATE TABLE sepa_dateien (
    id INTEGER PRIMARY KEY,
    objekt_id INTEGER REFERENCES objekte(id) ON DELETE CASCADE,
    art TEXT NOT NULL CHECK (art IN ('lastschrift', 'ueberweisung')),
    faellig TEXT,
    posten TEXT NOT NULL,
    erstellt TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );
  CREATE INDEX sepa_dateien_objekt ON sepa_dateien (objekt_id, art, erstellt);`,
  // Duties of a house (smoke detectors, boiler service, legionella test …): chosen per house from a catalogue, with
  // their interval and next date; a case is opened ahead of time, and each completion keeps its proof.
  `CREATE TABLE pflichten (
    id INTEGER PRIMARY KEY,
    objekt_id INTEGER NOT NULL REFERENCES objekte(id) ON DELETE CASCADE,
    einheit_id INTEGER REFERENCES einheiten(id) ON DELETE SET NULL,
    art TEXT NOT NULL DEFAULT 'eigene',
    titel TEXT NOT NULL,
    intervall_monate INTEGER,
    naechste TEXT,
    vorlauf_tage INTEGER NOT NULL DEFAULT 30,
    firma_id INTEGER REFERENCES personen(id) ON DELETE SET NULL,
    kategorie TEXT,
    aktiv INTEGER NOT NULL DEFAULT 1,
    notiz TEXT,
    geaendert_am TEXT, geaendert_von TEXT, geaendert_benutzer INTEGER
  );
  CREATE INDEX pflichten_objekt ON pflichten (objekt_id);
  CREATE TABLE pflicht_erledigt (
    id INTEGER PRIMARY KEY,
    pflicht_id INTEGER NOT NULL REFERENCES pflichten(id) ON DELETE CASCADE,
    datum TEXT NOT NULL,
    dokument_id INTEGER REFERENCES dokumente(id) ON DELETE SET NULL,
    buchung_id INTEGER REFERENCES buchungen(id) ON DELETE SET NULL,
    notiz TEXT,
    von TEXT,
    geaendert_am TEXT, geaendert_von TEXT, geaendert_benutzer INTEGER
  );
  CREATE INDEX pflicht_erledigt_pflicht ON pflicht_erledigt (pflicht_id, datum);
  ALTER TABLE vorgaenge ADD COLUMN pflicht_id INTEGER REFERENCES pflichten(id) ON DELETE SET NULL;`,
  // Inventory of houses and units (fitted kitchens, appliances, building services): purchase, warranty, invoice; the
  // write-off of items bought for a rented unit goes into Anlage V.
  `CREATE TABLE inventar (
    id INTEGER PRIMARY KEY,
    objekt_id INTEGER NOT NULL REFERENCES objekte(id) ON DELETE CASCADE,
    einheit_id INTEGER REFERENCES einheiten(id) ON DELETE SET NULL,
    bezeichnung TEXT NOT NULL,
    kategorie TEXT,
    hersteller TEXT, modell TEXT, seriennr TEXT,
    kaufdatum TEXT,
    preis_ct INTEGER,
    garantie_bis TEXT,
    nutzungsdauer_jahre INTEGER,
    dokument_id INTEGER REFERENCES dokumente(id) ON DELETE SET NULL,
    buchung_id INTEGER REFERENCES buchungen(id) ON DELETE SET NULL,
    foto_id INTEGER REFERENCES dokumente(id) ON DELETE SET NULL,
    abgang_am TEXT,
    notiz TEXT,
    geaendert_am TEXT, geaendert_von TEXT, geaendert_benutzer INTEGER
  );
  CREATE INDEX inventar_objekt ON inventar (objekt_id, einheit_id);`,
  // Workflow templates (tenant change, damage, statement, new letting): steps with days before or after a key date;
  // started, they become a case with its steps as sub-cases.
  `CREATE TABLE ablaeufe (
    id INTEGER PRIMARY KEY,
    art TEXT NOT NULL DEFAULT 'eigene',
    titel TEXT NOT NULL,
    anlass TEXT,
    schritte TEXT NOT NULL DEFAULT '[]',
    geaendert_am TEXT, geaendert_von TEXT, geaendert_benutzer INTEGER
  );
  INSERT INTO ablaeufe (art, titel, anlass, schritte) VALUES ('mieterwechsel', 'Mieterwechsel', 'Auszug am', '[{"tage": -85, "titel": "Kündigung prüfen und schriftlich bestätigen"}, {"tage": -60, "titel": "Wohnung inserieren, Interessenten einladen"}, {"tage": -30, "titel": "Vorabnahme mit dem Mieter (Schönheitsreparaturen, Mängel)"}, {"tage": -7, "titel": "Übergabe vorbereiten: Protokoll, Zählerliste, Schlüsselliste"}, {"tage": 0, "titel": "Auszug: Übergabe mit Zählerständen und Schlüsseln"}, {"tage": 3, "titel": "Zählerstände an die Versorger melden"}, {"tage": 30, "titel": "Kaution abrechnen (Nebenkosten-Einbehalt prüfen)"}]');
  INSERT INTO ablaeufe (art, titel, anlass, schritte) VALUES ('schaden', 'Schadensfall', 'Gemeldet am', '[{"tage": 0, "titel": "Schaden aufnehmen: Fotos, Ursache, betroffene Einheiten"}, {"tage": 2, "titel": "Versicherung melden (Schadennummer notieren)"}, {"tage": 3, "titel": "Handwerker beauftragen"}, {"tage": 21, "titel": "Reparatur abnehmen"}, {"tage": 35, "titel": "Rechnung prüfen, buchen und bei der Versicherung einreichen"}]');
  INSERT INTO ablaeufe (art, titel, anlass, schritte) VALUES ('nk', 'Betriebskostenabrechnung', 'Abrechnungszeitraum endet am', '[{"tage": 0, "titel": "Zählerstände ablesen (Wasser, Wärme, Strom)"}, {"tage": 60, "titel": "Rechnungen des Zeitraums vollständig? Grundsteuer, Versicherung, Versorger"}, {"tage": 120, "titel": "Abrechnung erstellen und prüfen"}, {"tage": 150, "titel": "Abrechnung an die Mieter schicken (spätestens 12 Monate nach Ende)"}, {"tage": 185, "titel": "Nachzahlungen und Guthaben prüfen, Vorauszahlungen anpassen"}]');
  INSERT INTO ablaeufe (art, titel, anlass, schritte) VALUES ('neuvermietung', 'Neuvermietung', 'Einzug am', '[{"tage": -45, "titel": "Exposé und Inserat erstellen (Kennwerte des Energieausweises angeben)"}, {"tage": -30, "titel": "Besichtigungen"}, {"tage": -21, "titel": "Selbstauskunft und Bonität prüfen"}, {"tage": -14, "titel": "Mietvertrag unterschreiben"}, {"tage": -3, "titel": "Kaution und erste Miete eingegangen?"}, {"tage": 0, "titel": "Einzug: Übergabe mit Protokoll, Zählerständen und Schlüsseln"}, {"tage": 7, "titel": "Wohnungsgeberbestätigung ausstellen (binnen zwei Wochen nach Einzug)"}]');
  ALTER TABLE vorgaenge ADD COLUMN eltern_id INTEGER REFERENCES vorgaenge(id) ON DELETE CASCADE;
  CREATE INDEX vorgaenge_eltern ON vorgaenge (eltern_id);`,
  // How an item left: scrapped (its remaining book value is deducted) or sold (it is not).
  `ALTER TABLE inventar ADD COLUMN abgang_art TEXT;`,
  // Inspections of a house on the phone: areas with state, photos, notes, defects (cases) and duties to check.
  `CREATE TABLE begehungen (
    id INTEGER PRIMARY KEY,
    objekt_id INTEGER NOT NULL REFERENCES objekte(id) ON DELETE CASCADE,
    datum TEXT NOT NULL,
    teilnehmer TEXT,
    bereiche TEXT NOT NULL DEFAULT '[]',
    notiz TEXT,
    abgeschlossen INTEGER NOT NULL DEFAULT 0,
    dokument_id INTEGER REFERENCES dokumente(id) ON DELETE SET NULL,
    geaendert_am TEXT, geaendert_von TEXT, geaendert_benutzer INTEGER
  );
  CREATE INDEX begehungen_objekt ON begehungen (objekt_id, datum);`,
  // Local image search: keywords from the image model (found by the full-text search) and the image's vector, so new
  // words can be matched later without looking at the photo again.
  `ALTER TABLE dokumente ADD COLUMN stichworte TEXT;
   ALTER TABLE dokumente ADD COLUMN bildvektor TEXT;`,
  // Keys of changes already done (sent again after a broken connection or from a device that worked offline):
  // kept 60 days, so a change sent days later is still done only once – also after a restart of the server.
  `CREATE TABLE vorgangsschluessel (
    benutzer INTEGER NOT NULL DEFAULT 0,
    schluessel TEXT NOT NULL,
    zeit TEXT NOT NULL DEFAULT (datetime('now')),
    antwort TEXT,
    PRIMARY KEY (benutzer, schluessel)
  ) WITHOUT ROWID;`,
  // Shopping: a task of the category „Einkauf“ with quantity, shop and estimated price, optionally for a step of a
  // project's schedule (the material it needs).
  `ALTER TABLE vorgaenge ADD COLUMN menge TEXT;
   ALTER TABLE vorgaenge ADD COLUMN laden TEXT;
   ALTER TABLE vorgaenge ADD COLUMN preis_ct INTEGER;
   ALTER TABLE vorgaenge ADD COLUMN projektaufgabe_id INTEGER REFERENCES projektaufgaben(id) ON DELETE SET NULL;`,
  // Shopping: ticked off in the shop („in the cart“) but not paid yet – the receipt for everything in the cart is taken
  // once per shop (einkaufAbschliessen).
  `ALTER TABLE vorgaenge ADD COLUMN im_wagen INTEGER NOT NULL DEFAULT 0;`,
  // Private finances (mode „Finanzen“): every row belongs to one user (benutzer; 0 = the local mode without users).
  // The tables are not in TABLES, so the generic save/liste/get never reach them – only the fin… functions do, and the
  // server puts the signed-in user in front of their arguments (electron/finanzen.cjs).
  `CREATE TABLE fin_konten (
    id INTEGER PRIMARY KEY,
    benutzer INTEGER NOT NULL DEFAULT 0,
    name TEXT NOT NULL,
    art TEXT NOT NULL DEFAULT 'giro' CHECK (art IN ('giro','spar','bar','karte','depot','kredit','sonstig')),
    bank TEXT, iban TEXT,
    anfang_ct INTEGER NOT NULL DEFAULT 0,
    anfang_datum TEXT,
    archiviert INTEGER NOT NULL DEFAULT 0,
    sort INTEGER NOT NULL DEFAULT 0,
    geaendert_am TEXT, geaendert_von TEXT, geaendert_benutzer INTEGER
  );
  CREATE INDEX fin_konten_b ON fin_konten (benutzer);
  CREATE TABLE fin_kategorien (
    id INTEGER PRIMARY KEY,
    benutzer INTEGER NOT NULL DEFAULT 0,
    name TEXT NOT NULL,
    art TEXT NOT NULL CHECK (art IN ('einnahme','ausgabe')),
    eltern_id INTEGER REFERENCES fin_kategorien(id) ON DELETE SET NULL,
    fix INTEGER NOT NULL DEFAULT 0,
    steuer TEXT,
    archiviert INTEGER NOT NULL DEFAULT 0,
    geaendert_am TEXT, geaendert_von TEXT, geaendert_benutzer INTEGER
  );
  CREATE INDEX fin_kategorien_b ON fin_kategorien (benutzer);
  CREATE TABLE fin_dauer (
    id INTEGER PRIMARY KEY,
    benutzer INTEGER NOT NULL DEFAULT 0,
    konto_id INTEGER NOT NULL REFERENCES fin_konten(id) ON DELETE CASCADE,
    gegenkonto_id INTEGER REFERENCES fin_konten(id) ON DELETE SET NULL,
    empfaenger TEXT NOT NULL,
    zweck TEXT,
    betrag_ct INTEGER NOT NULL,
    kategorie_id INTEGER REFERENCES fin_kategorien(id) ON DELETE SET NULL,
    rhythmus_monate INTEGER NOT NULL DEFAULT 1,
    naechste TEXT NOT NULL,
    ende TEXT,
    kuendbar_bis TEXT,
    aktiv INTEGER NOT NULL DEFAULT 1,
    geaendert_am TEXT, geaendert_von TEXT, geaendert_benutzer INTEGER
  );
  CREATE INDEX fin_dauer_b ON fin_dauer (benutzer);
  CREATE TABLE fin_buchungen (
    id INTEGER PRIMARY KEY,
    benutzer INTEGER NOT NULL DEFAULT 0,
    konto_id INTEGER NOT NULL REFERENCES fin_konten(id) ON DELETE CASCADE,
    datum TEXT NOT NULL,
    betrag_ct INTEGER NOT NULL,
    empfaenger TEXT,
    zweck TEXT,
    kategorie_id INTEGER REFERENCES fin_kategorien(id) ON DELETE SET NULL,
    notiz TEXT,
    umbuchung_id INTEGER,
    dauer_id INTEGER REFERENCES fin_dauer(id) ON DELETE SET NULL,
    import_ref TEXT,
    ziel_art TEXT CHECK (ziel_art IN ('buchung','projektposten')),
    ziel_id INTEGER,
    richtung TEXT CHECK (richtung IN ('hin','her')),
    erfasst TEXT NOT NULL DEFAULT (datetime('now')),
    geaendert_am TEXT, geaendert_von TEXT, geaendert_benutzer INTEGER
  );
  CREATE INDEX fin_buchungen_k ON fin_buchungen (konto_id, datum);
  CREATE INDEX fin_buchungen_b ON fin_buchungen (benutzer, datum);
  CREATE UNIQUE INDEX fin_buchungen_ref ON fin_buchungen (konto_id, import_ref) WHERE import_ref IS NOT NULL;
  CREATE TABLE fin_budgets (
    benutzer INTEGER NOT NULL DEFAULT 0,
    kategorie_id INTEGER NOT NULL REFERENCES fin_kategorien(id) ON DELETE CASCADE,
    betrag_ct INTEGER NOT NULL,
    PRIMARY KEY (benutzer, kategorie_id)
  ) WITHOUT ROWID;
  CREATE TABLE fin_regeln (
    id INTEGER PRIMARY KEY,
    benutzer INTEGER NOT NULL DEFAULT 0,
    muster TEXT NOT NULL,
    kategorie_id INTEGER NOT NULL REFERENCES fin_kategorien(id) ON DELETE CASCADE,
    geaendert_am TEXT, geaendert_von TEXT, geaendert_benutzer INTEGER
  );
  CREATE INDEX fin_regeln_b ON fin_regeln (benutzer);`,
  // Private finances in depth: split bookings (parts of one movement with their own categories), expected movements and
  // the „new“ mark of imported ones, labels; account reconciliation, overdraft and minimum, loan terms; budgets per
  // month, quarter or year with sub-categories and the forecast; contract terms with renewal and notice period; rules
  // with conditions; securities of a depot with their price history.
  `ALTER TABLE fin_buchungen ADD COLUMN valuta TEXT;
   ALTER TABLE fin_buchungen ADD COLUMN split_von INTEGER REFERENCES fin_buchungen(id) ON DELETE CASCADE;
   ALTER TABLE fin_buchungen ADD COLUMN kennzeichen TEXT;
   ALTER TABLE fin_buchungen ADD COLUMN neu INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE fin_buchungen ADD COLUMN vorgemerkt INTEGER NOT NULL DEFAULT 0;
   CREATE INDEX fin_buchungen_split ON fin_buchungen (split_von) WHERE split_von IS NOT NULL;
   ALTER TABLE fin_konten ADD COLUMN gruppe TEXT;
   ALTER TABLE fin_konten ADD COLUMN dispo_ct INTEGER;
   ALTER TABLE fin_konten ADD COLUMN min_ct INTEGER;
   ALTER TABLE fin_konten ADD COLUMN bank_saldo_ct INTEGER;
   ALTER TABLE fin_konten ADD COLUMN bank_saldo_datum TEXT;
   ALTER TABLE fin_konten ADD COLUMN zins_prozent REAL;
   ALTER TABLE fin_konten ADD COLUMN rate_ct INTEGER;
   ALTER TABLE fin_konten ADD COLUMN zinsbindung_bis TEXT;
   ALTER TABLE fin_budgets ADD COLUMN intervall_monate INTEGER NOT NULL DEFAULT 1;
   ALTER TABLE fin_budgets ADD COLUMN mit_unter INTEGER NOT NULL DEFAULT 1;
   ALTER TABLE fin_budgets ADD COLUMN prognose INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE fin_dauer ADD COLUMN typ TEXT;
   ALTER TABLE fin_dauer ADD COLUMN vertragsnummer TEXT;
   ALTER TABLE fin_dauer ADD COLUMN kundennummer TEXT;
   ALTER TABLE fin_dauer ADD COLUMN beginn TEXT;
   ALTER TABLE fin_dauer ADD COLUMN laufzeit_bis TEXT;
   ALTER TABLE fin_dauer ADD COLUMN verlaengerung_monate INTEGER;
   ALTER TABLE fin_dauer ADD COLUMN kuendigungsfrist_tage INTEGER;
   ALTER TABLE fin_dauer ADD COLUMN gekuendigt_am TEXT;
   ALTER TABLE fin_dauer ADD COLUMN variabel INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE fin_dauer ADD COLUMN notiz TEXT;
   ALTER TABLE fin_regeln ADD COLUMN feld TEXT NOT NULL DEFAULT 'beide';
   ALTER TABLE fin_regeln ADD COLUMN betrag_von_ct INTEGER;
   ALTER TABLE fin_regeln ADD COLUMN betrag_bis_ct INTEGER;
   ALTER TABLE fin_regeln ADD COLUMN konto_id INTEGER REFERENCES fin_konten(id) ON DELETE CASCADE;
   ALTER TABLE fin_regeln ADD COLUMN kennzeichen TEXT;
   ALTER TABLE fin_regeln ADD COLUMN rang INTEGER NOT NULL DEFAULT 0;
   CREATE TABLE fin_wertpapiere (
     id INTEGER PRIMARY KEY,
     benutzer INTEGER NOT NULL DEFAULT 0,
     konto_id INTEGER NOT NULL REFERENCES fin_konten(id) ON DELETE CASCADE,
     name TEXT NOT NULL, isin TEXT,
     stueck REAL NOT NULL DEFAULT 0,
     einstand_ct INTEGER NOT NULL DEFAULT 0,
     kurs_ct INTEGER, kurs_datum TEXT,
     geaendert_am TEXT, geaendert_von TEXT, geaendert_benutzer INTEGER
   );
   CREATE INDEX fin_wertpapiere_b ON fin_wertpapiere (benutzer);
   CREATE TABLE fin_kurse (
     wertpapier_id INTEGER NOT NULL REFERENCES fin_wertpapiere(id) ON DELETE CASCADE,
     datum TEXT NOT NULL,
     kurs_ct INTEGER NOT NULL,
     PRIMARY KEY (wertpapier_id, datum)
   ) WITHOUT ROWID;`,
  // Several users in charge of a case: zustaendig stays the first one (old code and devices keep working), the others
  // are a JSON list of user ids here.
  `ALTER TABLE vorgaenge ADD COLUMN mit_zustaendig TEXT;`,
  // A Verwalter manages the users (invite, lock, password links); everyone else only their own account.
  // The first active user with a password (who set up the server) becomes the Verwalter.
  `ALTER TABLE benutzer ADD COLUMN verwalter INTEGER NOT NULL DEFAULT 0;
   UPDATE benutzer SET verwalter = 1 WHERE id = (SELECT id FROM benutzer WHERE aktiv = 1 ORDER BY passwort_hash = '!', id LIMIT 1);`,
  // The index month behind an indexed rent adjustment (base of the next one) in its own column instead of the note,
  // which stays free text. Existing adjustments take it from the note the app wrote („Index 2026-07: …“).
  (db) => {
    db.exec('ALTER TABLE anpassungen ADD COLUMN index_monat TEXT');
    const st = db.prepare('UPDATE anpassungen SET index_monat = ? WHERE id = ?');
    for (const a of db.prepare(`SELECT id, notiz FROM anpassungen WHERE grund = 'index' AND notiz IS NOT NULL`).all()) {
      const m = /Index (\d{4}-\d{2})/.exec(a.notiz)?.[1];
      if (m) st.run(m, a.id);
    }
  },
  // Jago: ideas and faults the users note in the app (with what was going on), to be worked on later.
  `CREATE TABLE rueckmeldungen (
    id INTEGER PRIMARY KEY,
    art TEXT NOT NULL CHECK (art IN ('fehler', 'idee')),
    text TEXT NOT NULL,
    seite TEXT,
    version TEXT,
    benutzer INTEGER,
    diagnose TEXT,
    status TEXT NOT NULL DEFAULT 'offen',
    notiz TEXT,
    erstellt TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    erledigt_am TEXT
  );`,
  // Two worlds (electron/welt.cjs): private and WEG. Projects and the finances carry theirs; everything there so far is
  // private, except projects of a WEG house.
  (db) => {
    for (const t of ['projekte', 'fin_konten', 'fin_kategorien', 'fin_dauer', 'fin_buchungen', 'fin_budgets', 'fin_regeln', 'fin_wertpapiere'])
      db.exec(`ALTER TABLE ${t} ADD COLUMN bereich TEXT NOT NULL DEFAULT 'privat' CHECK (bereich IN ('privat', 'weg'))`);
    db.exec(`UPDATE projekte SET bereich = 'weg' WHERE objekt_id IN (SELECT id FROM objekte WHERE art = 'weg')`);
    // A document without house and project (inbox) can be sorted to a world before it is filed.
    db.exec(`ALTER TABLE dokumente ADD COLUMN welt TEXT CHECK (welt IN ('privat', 'weg'))`);
    for (const t of ['fin_konten', 'fin_kategorien', 'fin_buchungen', 'fin_dauer', 'fin_regeln']) db.exec(`CREATE INDEX ${t}_w ON ${t} (benutzer, bereich)`);
  },
  // 0.29 (review against the literature): payee of a WEG for letters and direct debits, date of the SEPA mandate,
  // duties on a fixed date, and when an applicant was turned down (deleted after six months, GDPR).
  `ALTER TABLE objekte ADD COLUMN zahlung_empfaenger TEXT;
   ALTER TABLE mietverhaeltnisse ADD COLUMN sepa_mandat_datum TEXT;
   ALTER TABLE eigentum ADD COLUMN sepa_mandat_datum TEXT;
   ALTER TABLE pflichten ADD COLUMN fester_termin INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE interessenten ADD COLUMN abgesagt_am TEXT;
   UPDATE interessenten SET abgesagt_am = date('now') WHERE status = 'absage';
   CREATE TRIGGER interessenten_absage AFTER UPDATE OF status ON interessenten BEGIN
     UPDATE interessenten SET abgesagt_am = CASE WHEN NEW.status = 'absage' THEN coalesce(OLD.abgesagt_am, date('now')) ELSE NULL END WHERE id = NEW.id;
   END;
   CREATE TRIGGER interessenten_absage_neu AFTER INSERT ON interessenten WHEN NEW.status = 'absage' BEGIN
     UPDATE interessenten SET abgesagt_am = date('now') WHERE id = NEW.id;
   END;`,
  // 0.30: remote-readable meters (§ 5 HeizkostenV, retrofit by 31.12.2026); § 35a for lift and street cleaning where unset.
  `ALTER TABLE zaehler ADD COLUMN fernablesbar INTEGER NOT NULL DEFAULT 0;
   UPDATE konten SET p35a = 'handwerker' WHERE nr = 40400 AND kategorie = 'bk07' AND p35a IS NULL;
   UPDATE konten SET p35a = 'dienstleistung' WHERE nr = 40500 AND kategorie = 'bk08' AND p35a IS NULL;
   ALTER TABLE objekte ADD COLUMN mietpreisbremse INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE einheiten ADD COLUMN mpb_ausnahme TEXT;
   ALTER TABLE versammlungen ADD COLUMN ende TEXT;
   ALTER TABLE versammlungen ADD COLUMN einladung_weg TEXT NOT NULL DEFAULT 'post';
   ALTER TABLE versammlungen ADD COLUMN virtuell INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE tops ADD COLUMN mehrheit TEXT NOT NULL DEFAULT 'einfach';
   ALTER TABLE tops ADD COLUMN angelegt TEXT;
   CREATE TRIGGER tops_angelegt AFTER INSERT ON tops WHEN NEW.angelegt IS NULL BEGIN
     UPDATE tops SET angelegt = strftime('%Y-%m-%d', 'now', 'localtime') WHERE id = NEW.id;
   END;
   ALTER TABLE beschluesse ADD COLUMN ort TEXT;
   ALTER TABLE beschluesse ADD COLUMN gericht TEXT;
   CREATE TABLE top_stimmen (
     top_id INTEGER NOT NULL REFERENCES tops(id) ON DELETE CASCADE,
     person_id INTEGER NOT NULL REFERENCES personen(id) ON DELETE CASCADE,
     wahl TEXT NOT NULL CHECK (wahl IN ('ja', 'nein', 'enthaltung')),
     stimmen REAL NOT NULL DEFAULT 1, mea REAL NOT NULL DEFAULT 0,
     PRIMARY KEY (top_id, person_id)
   );
   ALTER TABLE versicherungen ADD COLUMN summe_ct INTEGER;
   ALTER TABLE versicherungen ADD COLUMN unterversicherungsverzicht INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE versicherungen ADD COLUMN selbstbehalt_ct INTEGER;
   ALTER TABLE versicherungen ADD COLUMN summe_geprueft_am TEXT;
   CREATE TABLE versammlung_anwesend (
     versammlung_id INTEGER NOT NULL REFERENCES versammlungen(id) ON DELETE CASCADE,
     person_id INTEGER NOT NULL REFERENCES personen(id) ON DELETE CASCADE,
     status TEXT NOT NULL CHECK (status IN ('anwesend', 'vertreten')),
     vertreter TEXT,
     PRIMARY KEY (versammlung_id, person_id)
   );
   ALTER TABLE konten ADD COLUMN mahn_status TEXT CHECK (mahn_status IN ('anwalt', 'zurueckgestellt', 'zahlungsziel'));
   ALTER TABLE konten ADD COLUMN mahn_bis TEXT;
   ALTER TABLE konten ADD COLUMN mahn_notiz TEXT;
   -- Damage case as agreed (f26): limit the damage, report, agree before hiring, tenants, invoices, advance, recourse.
   -- Only where the delivered template was not changed.
   UPDATE ablaeufe SET schritte = '[{"tage": 0, "titel": "Schaden begrenzen: Notmaßnahmen (Wasser/Strom abstellen, Notdienst), Fotos, Ursache, betroffene Einheiten", "hinweis": "Der Versicherte muss den Schaden so gering wie möglich halten (§ 82 VVG); die Kosten dafür ersetzt in der Regel der Versicherer (§ 83 VVG). Beschädigte Teile aufbewahren, bis der Versicherer sie gesehen hat."}, {"tage": 0, "titel": "Versicherer melden (Schadennummer notieren)", "hinweis": "Unverzüglich anzeigen (§ 30 VVG): was, wann, wo, vermutliche Ursache, Fotos. Die Schadennummer im Vorgang notieren."}, {"tage": 2, "titel": "Freigabe oder Gutachter mit dem Versicherer abstimmen – erst dann Handwerker beauftragen", "hinweis": "Vor der Reparatur klären, ob der Versicherer besichtigen oder einen Gutachter schicken will. Ohne Abstimmung beauftragte Arbeiten werden unter Umständen nicht oder nicht voll ersetzt."}, {"tage": 2, "titel": "Mieter informieren, Minderung prüfen", "hinweis": "Betroffene Mieter schriftlich informieren (Termine, Zugang zur Wohnung). Ist die Wohnung beeinträchtigt, ist die Miete kraft Gesetzes gemindert (§ 536 BGB); einen Mietausfall beim Versicherer mit anmelden, wenn er mitversichert ist."}, {"tage": 7, "titel": "Rechnungen laufend beim Versicherer einreichen", "hinweis": "Jede Rechnung (Notdienst, Trocknung, Reparatur) gleich weiterreichen und im Vorgang ablegen."}, {"tage": 30, "titel": "Abschlag beim Versicherer anfordern", "hinweis": "Steht die Leistungspflicht dem Grunde nach fest, kann einen Monat nach der Anzeige ein Abschlag in Höhe des Mindestbetrags verlangt werden (§ 14 Abs. 2 VVG)."}, {"tage": 40, "titel": "Regress und Kündigungsrecht prüfen", "hinweis": "Verursacher (Mieter, Handwerker, Nachbar) festhalten – Ersatzansprüche gehen auf den Versicherer über (§ 86 VVG). Nach einem Schadensfall können beide Seiten die Sachversicherung kündigen, spätestens einen Monat nach Abschluss der Verhandlungen über die Entschädigung (§ 92 VVG)."}]'
     WHERE art = 'schaden' AND schritte = '[{"tage": 0, "titel": "Schaden aufnehmen: Fotos, Ursache, betroffene Einheiten"}, {"tage": 2, "titel": "Versicherung melden (Schadennummer notieren)"}, {"tage": 3, "titel": "Handwerker beauftragen"}, {"tage": 21, "titel": "Reparatur abnehmen"}, {"tage": 35, "titel": "Rechnung prüfen, buchen und bei der Versicherung einreichen"}]';`,
  // 0.31: own e-mail address for password links, and when a user last asked for a new password.
  `ALTER TABLE benutzer ADD COLUMN email TEXT;
   ALTER TABLE benutzer ADD COLUMN passwort_anfrage TEXT;`,
  // 0.32: what a payment was meant for (§ 366 Abs. 1 BGB) – an amount of a payment posting for one charge posting.
  `CREATE TABLE zahlung_zuordnung (
     id INTEGER PRIMARY KEY,
     zahlung_id INTEGER NOT NULL REFERENCES buchungen(id) ON DELETE CASCADE,
     posten_id INTEGER NOT NULL REFERENCES buchungen(id) ON DELETE CASCADE,
     betrag_ct INTEGER NOT NULL CHECK (betrag_ct > 0),
     UNIQUE (zahlung_id, posten_id)
   );
   CREATE INDEX zahlung_zuordnung_posten ON zahlung_zuordnung (posten_id);
   -- A journal number for every posting (receipt principle): year of the posting date and a running number per house;
   -- the postings of one booking (gruppe) share it. Existing postings get theirs in the order they were entered.
   ALTER TABLE buchungen ADD COLUMN journal_nr TEXT;
   DROP TRIGGER IF EXISTS buchungen_festschreibung_update;
   UPDATE buchungen SET journal_nr = (SELECT substr(b.datum, 1, 4) || '-' || printf('%05d', (SELECT count(*) FROM buchungen x
       WHERE x.objekt_id = b.objekt_id AND substr(x.datum, 1, 4) = substr(b.datum, 1, 4) AND (x.gruppe IS NULL OR x.gruppe = x.id) AND x.id <= b.id))
     FROM buchungen b WHERE b.id = coalesce(buchungen.gruppe, buchungen.id));
   -- The recreated lock also refuses moving an open posting into the closed period (F-002).
   CREATE TRIGGER buchungen_festschreibung_update BEFORE UPDATE ON buchungen
     WHEN OLD.datum <= coalesce((SELECT wert FROM einstellungen WHERE schluessel = 'festgeschrieben_bis'), '0000-00-00')
       OR NEW.datum <= coalesce((SELECT wert FROM einstellungen WHERE schluessel = 'festgeschrieben_bis'), '0000-00-00')
   BEGIN SELECT RAISE(ABORT, 'Diese Buchung liegt in einem festgeschriebenen Zeitraum und kann nur storniert werden.'); END;
   CREATE INDEX buchungen_journal ON buchungen (objekt_id, journal_nr);
   CREATE TRIGGER buchungen_journal AFTER INSERT ON buchungen WHEN NEW.journal_nr IS NULL BEGIN
     UPDATE buchungen SET journal_nr = coalesce((SELECT g.journal_nr FROM buchungen g WHERE g.id = NEW.gruppe AND g.id <> NEW.id),
       substr(NEW.datum, 1, 4) || '-' || printf('%05d', coalesce((SELECT max(CAST(substr(x.journal_nr, 6) AS INTEGER)) FROM buchungen x
         WHERE x.objekt_id = NEW.objekt_id AND x.journal_nr LIKE substr(NEW.datum, 1, 4) || '-%'), 0) + 1))
     WHERE id = NEW.id;
   END;
   -- Recurring expenses (caretaker, maintenance contracts, property tax): expected on their day and matched in the bank
   -- import, or booked by themselves (direct debit without a bank statement).
   CREATE TABLE dauerausgaben (
     id INTEGER PRIMARY KEY,
     objekt_id INTEGER NOT NULL REFERENCES objekte(id) ON DELETE CASCADE,
     bezeichnung TEXT NOT NULL,
     kosten_konto_id INTEGER NOT NULL REFERENCES konten(id),
     geld_konto_id INTEGER REFERENCES konten(id),
     person_id INTEGER REFERENCES personen(id) ON DELETE SET NULL,
     einheit_id INTEGER REFERENCES einheiten(id) ON DELETE SET NULL,
     betrag_ct INTEGER NOT NULL CHECK (betrag_ct > 0),
     intervall_monate INTEGER NOT NULL DEFAULT 1,
     naechste TEXT NOT NULL,
     tag INTEGER,
     ende TEXT,
     buchen INTEGER NOT NULL DEFAULT 0,
     aktiv INTEGER NOT NULL DEFAULT 1,
     notiz TEXT,
     geaendert_am TEXT, geaendert_von TEXT, geaendert_benutzer INTEGER
   );
   ALTER TABLE buchungen ADD COLUMN dauerausgabe_id INTEGER REFERENCES dauerausgaben(id) ON DELETE SET NULL;
   -- A learned bank rule can split a payment over several accounts: [{konto_id, betrag_ct}], the rest to konto_id.
   ALTER TABLE bankregeln ADD COLUMN aufteilung TEXT;
   -- Notes in the history of a tenant, owner, unit, contract or house (with @mentions).
   CREATE TABLE notizen (
     id INTEGER PRIMARY KEY,
     ziel_typ TEXT NOT NULL CHECK (ziel_typ IN ('person', 'einheit', 'miete', 'weg', 'objekt')),
     ziel_id INTEGER NOT NULL,
     text TEXT NOT NULL,
     benutzer_id INTEGER REFERENCES benutzer(id) ON DELETE SET NULL,
     erstellt TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%S', 'now', 'localtime'))
   );
   CREATE INDEX notizen_ziel ON notizen (ziel_typ, ziel_id);
   -- Own fields for houses, units, people and contracts; the values as JSON in the record's column zusatz.
   CREATE TABLE zusatzfelder (
     id INTEGER PRIMARY KEY,
     tabelle TEXT NOT NULL CHECK (tabelle IN ('objekte', 'einheiten', 'personen', 'mietverhaeltnisse', 'eigentum')),
     schluessel TEXT NOT NULL,
     bezeichnung TEXT NOT NULL,
     typ TEXT NOT NULL DEFAULT 'text' CHECK (typ IN ('text', 'zahl', 'datum', 'ja_nein', 'auswahl')),
     optionen TEXT,
     reihenfolge INTEGER NOT NULL DEFAULT 0,
     UNIQUE (tabelle, schluessel)
   );
   ALTER TABLE objekte ADD COLUMN zusatz TEXT;
   ALTER TABLE einheiten ADD COLUMN zusatz TEXT;
   ALTER TABLE personen ADD COLUMN zusatz TEXT;
   ALTER TABLE mietverhaeltnisse ADD COLUMN zusatz TEXT;
   ALTER TABLE eigentum ADD COLUMN zusatz TEXT;`,
  // Nearly every balance, open-item and statement query asks per booking whether it was cancelled (storno_von = id).
  // Without this index each such check scanned all bookings – quadratic in the size of the books (F-044).
  `CREATE INDEX IF NOT EXISTS buchungen_storno ON buchungen (storno_von);`,
  // Journal, account statement and the per-unit evaluations look up the receipt and the project item of every booking;
  // without these indexes each lookup scanned all documents or project items (F-046).
  `CREATE INDEX IF NOT EXISTS dokumente_buchung ON dokumente (buchung_id);
   CREATE INDEX IF NOT EXISTS projektposten_buchung ON projektposten (buchung_id);`,
  // The hourly automation asks for every contract month whether its charge exists (art 'soll', tenant account, income
  // account, month). With only the index on soll_id each question read every booking of the tenant account – quadratic
  // in the months since automation began: 5.8 s per run at 250 contracts × 3 years (F-045). Only the lookup changes.
  `CREATE INDEX IF NOT EXISTS buchungen_soll_monat ON buchungen (soll_id, haben_id, monat) WHERE art = 'soll';`,
  // After the retention period (§ 147 AO: ten years from the end of the posting's year) the lock lets only the text of a
  // posting change – so a name can be removed (Art. 17 DSGVO); amount, date, accounts and numbers stay locked (owner's
  // decision on F-018).
  `DROP TRIGGER IF EXISTS buchungen_festschreibung_update;
   CREATE TRIGGER buchungen_festschreibung_update BEFORE UPDATE ON buchungen
     WHEN (OLD.datum <= coalesce((SELECT wert FROM einstellungen WHERE schluessel = 'festgeschrieben_bis'), '0000-00-00')
       OR NEW.datum <= coalesce((SELECT wert FROM einstellungen WHERE schluessel = 'festgeschrieben_bis'), '0000-00-00'))
       AND NOT (CAST(substr(OLD.datum, 1, 4) AS INTEGER) + 10 < CAST(strftime('%Y', 'now', 'localtime') AS INTEGER)
         AND NEW.objekt_id IS OLD.objekt_id AND NEW.datum IS OLD.datum AND NEW.beleg IS OLD.beleg AND NEW.betrag_ct IS OLD.betrag_ct AND NEW.soll_id IS OLD.soll_id AND NEW.haben_id IS OLD.haben_id AND NEW.art IS OLD.art AND NEW.monat IS OLD.monat AND NEW.gruppe IS OLD.gruppe AND NEW.import_ref IS OLD.import_ref AND NEW.erfasst IS OLD.erfasst AND NEW.storno_von IS OLD.storno_von AND NEW.einheit_id IS OLD.einheit_id AND NEW.p35a_ct IS OLD.p35a_ct AND NEW.journal_nr IS OLD.journal_nr AND NEW.dauerausgabe_id IS OLD.dauerausgabe_id)
   BEGIN SELECT RAISE(ABORT, 'Diese Buchung liegt in einem festgeschriebenen Zeitraum und kann nur storniert werden.'); END;`,
  // A garage or parking space stays a unit of its own but can be let with a flat, in the flat's tenancy: one contract,
  // one tenant account, its rent a line of its own (owner's decision on F-008). The garage counts as let while that
  // contract runs, and its share of a key by units goes to that contract.
  `CREATE TABLE IF NOT EXISTS vertrag_einheiten (
     id INTEGER PRIMARY KEY,
     vertrag_id INTEGER NOT NULL REFERENCES mietverhaeltnisse(id) ON DELETE CASCADE,
     einheit_id INTEGER NOT NULL REFERENCES einheiten(id) ON DELETE CASCADE,
     betrag_ct INTEGER NOT NULL DEFAULT 0,
     UNIQUE (vertrag_id, einheit_id));
   CREATE INDEX IF NOT EXISTS vertrag_einheiten_einheit ON vertrag_einheiten (einheit_id);`,
  // A house given up (sold, management ended) is archived instead of deleted: hidden from lists, cockpit and hints,
  // its books and documents kept for the retention period (owner's decision on the suggestion from F-027).
  `ALTER TABLE objekte ADD COLUMN archiviert TEXT;`,
  // Roles of the users (E-14): template, own switches per area (JSON), and the one world a user is kept to (NULL: both).
  `ALTER TABLE benutzer ADD COLUMN rolle TEXT;
   ALTER TABLE benutzer ADD COLUMN bereiche TEXT;
   ALTER TABLE benutzer ADD COLUMN welten TEXT;`,
  // Appointment of the WEG administrator (§ 26 Abs. 2 WEG, E-17): term and whether it is the first one after the WEG was founded.
  `ALTER TABLE objekte ADD COLUMN verwalter_bestellt_ab TEXT;
   ALTER TABLE objekte ADD COLUMN verwalter_bestellt_bis TEXT;
   ALTER TABLE objekte ADD COLUMN verwalter_erstbestellung INTEGER NOT NULL DEFAULT 0;`,
];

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

// Columns the renderer may write, per table. Everything else is rejected.
// Without a prototype: a name like 'constructor' is no table (F-071).
const TABLES = Object.assign(Object.create(null), {
  objekte: ['bezeichnung', 'art', 'strasse', 'plz', 'ort', 'baujahr', 'wj_beginn', 'iban', 'bic', 'bank',
    'ruecklage_iban', 'sepa_glaeubiger_id', 'zahlung_empfaenger', 'hausmeister', 'notiz', 'kaufpreis_ct', 'kaufnebenkosten_ct', 'kaufdatum', 'gebaeudeanteil', 'afa_satz', 'titelbild_id', 'vorsteuer_quote', 'kappungsgrenze', 'breite', 'laenge',
    'vergleichsmiete_ct', 'mietspiegel_von_ct', 'mietspiegel_bis_ct', 'mietpreisbremse', 'zusatz',
    'verwalter_bestellt_ab', 'verwalter_bestellt_bis', 'verwalter_erstbestellung'],
  einheiten: ['objekt_id', 'nr', 'bezeichnung', 'art', 'lage', 'wohnflaeche', 'zimmer', 'mea', 'notiz', 'vergleichsmiete_ct', 'mietspiegel_von_ct', 'mietspiegel_bis_ct', 'mpb_ausnahme', 'zusatz'],
  selbstnutzung: ['einheit_id', 'beginn', 'ende', 'personen', 'notiz'],
  personen: ['anrede', 'titel', 'vorname', 'nachname', 'firma', 'strasse', 'plz', 'ort', 'land', 'telefon',
    'mobil', 'email', 'iban', 'bic', 'kontoinhaber', 'geburtsdatum', 'notiz', 'ust_id', 'steuernr', 'web', 'zusatz'],
  mietverhaeltnisse: ['einheit_id', 'person_id', 'person2_id', 'beginn', 'ende', 'kaltmiete_ct', 'bk_vz_ct',
    'hk_vz_ct', 'sonstiges_ct', 'kaution_ct', 'personen_anzahl', 'faelligkeitstag', 'lastschrift', 'sepa_mandat', 'sepa_mandat_datum', 'notiz',
    'teilmonat_beginn', 'teilmonat_ende', 'ust_satz', 'mietmonat_ab', 'bk_abrechnung', 'bk_art', 'teilbetrag_beginn_ct', 'zusatz'],
  eigentum: ['einheit_id', 'person_id', 'person2_id', 'beginn', 'ende', 'hausgeld_ct', 'ruecklage_ct',
    'selbstnutzer', 'faelligkeitstag', 'lastschrift', 'sepa_mandat', 'sepa_mandat_datum', 'notiz', 'teilmonat_beginn', 'teilmonat_ende', 'zusatz'],
  umlageschluessel: ['objekt_id', 'bezeichnung', 'einheit', 'typ', 'zaehler_art'],
  konten: ['objekt_id', 'nr', 'bezeichnung', 'klasse', 'kategorie', 'umlagefaehig', 'heizkosten', 'schluessel_id',
    'weg_schluessel_id', 'aus_ruecklage', 'p35a', 'iban', 'inaktiv'],
  anpassungen: ['vertrag_typ', 'vertrag_id', 'gueltig_ab', 'grund', 'kaltmiete_ct', 'bk_vz_ct', 'hk_vz_ct',
    'sonstiges_ct', 'hausgeld_ct', 'ruecklage_ct', 'notiz', 'index_monat'],
  zaehler: ['objekt_id', 'einheit_id', 'art', 'nummer', 'ort', 'einheit', 'faktor', 'einbau', 'ausbau', 'eichung_bis', 'notiz', 'fernablesbar'],
  zaehlerstaende: ['zaehler_id', 'datum', 'stand', 'notiz', 'dokument_id'],
  bankregeln: ['objekt_id', 'muster', 'konto_id', 'aufteilung'],
  dauerausgaben: ['tag', 'objekt_id', 'bezeichnung', 'kosten_konto_id', 'geld_konto_id', 'person_id', 'einheit_id', 'betrag_ct', 'intervall_monate', 'naechste', 'ende', 'buchen', 'aktiv', 'notiz'],
  zusatzfelder: ['tabelle', 'schluessel', 'bezeichnung', 'typ', 'optionen', 'reihenfolge'],
  kautionen: ['vertrag_id', 'art', 'bank', 'iban', 'zinssatz', 'notiz'],
  kautionsbewegungen: ['kaution_id', 'datum', 'art', 'betrag_ct', 'text'],
  indexwerte: [],
  mietmodelle: [],
  schluessel: ['objekt_id', 'bezeichnung', 'nummer', 'anzahl', 'notiz'],
  schluesselausgaben: ['schluessel_id', 'person_id', 'anzahl', 'ausgabe', 'rueckgabe', 'notiz'],
  versicherungen: ['objekt_id', 'art', 'gesellschaft', 'police', 'beitrag_ct', 'faellig', 'kuendbar_bis', 'ablauf', 'notiz', 'summe_ct', 'unterversicherungsverzicht', 'selbstbehalt_ct', 'summe_geprueft_am'],
  pflichten: ['objekt_id', 'einheit_id', 'art', 'titel', 'intervall_monate', 'naechste', 'vorlauf_tage', 'firma_id', 'kategorie', 'aktiv', 'notiz', 'fester_termin'],
  ablaeufe: ['titel', 'anlass', 'schritte'],
  inventar: ['objekt_id', 'einheit_id', 'bezeichnung', 'kategorie', 'hersteller', 'modell', 'seriennr', 'kaufdatum', 'preis_ct', 'garantie_bis',
    'nutzungsdauer_jahre', 'dokument_id', 'buchung_id', 'foto_id', 'abgang_am', 'abgang_art', 'notiz'],
  versammlungen: ['objekt_id', 'datum', 'uhrzeit', 'ort', 'art', 'einladung_am', 'leitung', 'protokoll', 'notiz', 'ende', 'einladung_weg', 'virtuell'],
  tops: ['versammlung_id', 'nr', 'titel', 'erlaeuterung', 'beschlussvorschlag', 'abstimmungsart', 'ja', 'nein', 'enthaltung', 'ergebnis', 'beschluss_id', 'mehrheit'],
  beschluesse: ['objekt_id', 'nr', 'datum', 'art', 'titel', 'text', 'ergebnis', 'status', 'vermerk', 'ort', 'gericht'],
  rollen: ['objekt_id', 'person_id', 'rolle', 'von', 'bis', 'notiz'],
  vorlagen: ['titel', 'kategorie', 'betreff', 'text'],
  dokumente: ['objekt_id', 'person_id', 'einheit_id', 'titel', 'kategorie', 'datum', 'datei', 'name', 'groesse', 'notiz',
    'status', 'typ', 'betrag_ct', 'absender', 'rechnungsnr', 'iban', 'faellig', 'zusammenfassung', 'buchung_id', 'quelle', 'netto_ct', 'ust_ct',
    'steller', 'steuer', 'positionen', 'lohn_ct'],
  erhaltungsverteilung: ['objekt_id', 'jahr', 'betrag_ct', 'jahre', 'text'],
  vorgaenge: ['objekt_id', 'person_id', 'einheit_id', 'titel', 'kategorie', 'status', 'prioritaet', 'faellig', 'beschreibung', 'projekt_id', 'zustaendig', 'mit_zustaendig', 'pflicht_id', 'eltern_id', 'menge', 'laden', 'preis_ct', 'projektaufgabe_id'],
  vorgangseintraege: ['vorgang_id', 'datum', 'art', 'text', 'von'],
  termine: ['objekt_id', 'person_id', 'vorgang_id', 'titel', 'datum', 'uhrzeit', 'dauer_min', 'ort', 'erledigt', 'notiz', 'projekt_id'],
  projekte: ['titel', 'beschreibung', 'status', 'objekt_id', 'einheit_id', 'kosten_konto_id', 'budget_ct', 'beginn', 'ende', 'notiz'],
  projektaufgaben: ['projekt_id', 'titel', 'gewerk', 'beginn', 'ende', 'fortschritt', 'nach_id', 'person_id', 'meilenstein', 'sort', 'notiz'],
  uebergaben: ['einheit_id', 'vertrag_id', 'art', 'datum', 'teilnehmer', 'raeume', 'zaehler', 'schluessel', 'notiz', 'unterschrift_mieter', 'unterschrift_vermieter', 'abgeschlossen', 'dokument_id'],
  interessenten: ['einheit_id', 'name', 'email', 'telefon', 'status', 'besichtigung', 'personen', 'einkommen_ct', 'beruf', 'haustiere', 'einzug_wunsch',
    'selbstauskunft', 'bonitaet', 'bewertung', 'quelle', 'notiz', 'person_id'],
  darlehen: ['objekt_id', 'bank', 'vertragsnr', 'betrag_ct', 'auszahlung', 'zinssatz', 'tilgung_satz', 'rate_ct', 'erste_rate', 'zinsbindung_bis', 'sondertilgung_ct', 'notiz'],
  projektposten: ['projekt_id', 'art', 'datum', 'firma', 'person_id', 'titel', 'betrag_ct', 'status', 'bezahlt_am', 'faellig', 'aufgabe_id', 'dokument_id', 'notiz'],
  vertrag_einheiten: ['vertrag_id', 'einheit_id', 'betrag_ct'],
});

// "Meier, Anna (Firma)"; a company without a contact person is just its name.
const PERSON_NAME = `CASE WHEN coalesce(p.nachname, '') = '' AND coalesce(p.vorname, '') = '' THEN coalesce(p.firma, '')
  ELSE trim(coalesce(nullif(p.nachname, ''), '') || coalesce(', ' || nullif(p.vorname, ''), '') ||
  CASE WHEN p.firma IS NOT NULL AND p.firma <> '' THEN ' (' || p.firma || ')' ELSE '' END) END`;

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

// Tables whose changes are logged, and columns left out of the log (large or derived).
const PROTOKOLLIERT = ['interessenten', 'uebergaben', 'objekte', 'einheiten', 'personen', 'mietverhaeltnisse', 'eigentum', 'konten', 'buchungen', 'anpassungen',
  'kautionen', 'kautionsbewegungen', 'dokumente', 'darlehen', 'beschluesse', 'projekte', 'projektposten', 'zaehlerstaende', 'mahnungen', 'abrechnungen',
  'ratenplaene', 'erhaltungsverteilung', 'selbstnutzung', 'pflichten', 'pflicht_erledigt', 'inventar', 'begehungen', 'dauerausgaben', 'zusatzfelder', 'notizen',
  'vertrag_einheiten',
  // Meters: their readings are the basis of the heating cost statement (§ 6 HeizkostenV); a deleted meter can come back
  // with its readings (F-035, owner's decision E-13).
  'zaehler'];
// The change stamp (time, device, user) is not logged: who changed what is in the log's own columns, and the stamp
// written right after every insert or change would otherwise add a second entry on the server (F-021).
const NICHT_PROTOKOLLIEREN = new Set(['journal_nr', 'daten', 'erfasst', 'unterschrift_mieter', 'unterschrift_vermieter', 'erechnung', 'geaendert_am', 'geaendert_von', 'geaendert_benutzer']);
// The recognised text of a document is large; the text of a booking or a dunning letter belongs in the log.
const nichtProtokollieren = (tabelle, spalte) => NICHT_PROTOKOLLIEREN.has(spalte) || (tabelle === 'dokumente' && spalte === 'text');

// Temporary triggers belong to this connection only; source, device and user come from temp.kontext.
// A person whose contracts all ended more than ten years ago and who holds no current role (GDPR: may be anonymised).
const ALTDATEN_SQL = `(EXISTS (SELECT 1 FROM mietverhaeltnisse m WHERE p.id IN (m.person_id, m.person2_id) UNION SELECT 1 FROM eigentum g WHERE p.id IN (g.person_id, g.person2_id))
  AND NOT EXISTS (SELECT 1 FROM mietverhaeltnisse m WHERE p.id IN (m.person_id, m.person2_id) AND (m.ende IS NULL OR m.ende = '' OR m.ende > date('now', '-10 years')))
  AND NOT EXISTS (SELECT 1 FROM eigentum g WHERE p.id IN (g.person_id, g.person2_id) AND (g.ende IS NULL OR g.ende = '' OR g.ende > date('now', '-10 years')))
  AND NOT EXISTS (SELECT 1 FROM rollen r WHERE r.person_id = p.id AND (r.bis IS NULL OR r.bis = '' OR r.bis >= date('now'))))`;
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
    bankregeln: [['objekt', 'objekt_id'], ['konto', 'konto_id']],
    dauerausgaben: [['objekt', 'objekt_id'], ['einheit', 'einheit_id'], ['konto', 'kosten_konto_id'], ['konto', 'geld_konto_id']],
    schluessel: [['objekt', 'objekt_id']],
    versicherungen: [['objekt', 'objekt_id']],
    pflichten: [['objekt', 'objekt_id'], ['einheit', 'einheit_id']],
    inventar: [['objekt', 'objekt_id'], ['einheit', 'einheit_id'], ['dokument', 'dokument_id'], ['buchung', 'buchung_id']],
    versammlungen: [['objekt', 'objekt_id']],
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
  const BEGRENZT_PARAM = { objektId: 'objekt', objekt_id: 'objekt', einheitId: 'einheit', projektId: 'projekt', dokumentId: 'dokument', vertragId: 'vertrag', kontoId: 'konto' };
  const begrenztArt = (fn, param) => (param === 'kontoId' && fn.startsWith('fin') ? 'fin_konto' : BEGRENZT_PARAM[param]);
  const begrenztWelt = (art, id) => (art === 'vertrag' ? wl.von('einheit', get('SELECT einheit_id FROM mietverhaeltnisse WHERE id = ?', id)?.einheit_id) : wl.von(art, id));
  const parameterNamen = (fn) => {
    const q = Function.prototype.toString.call(fn);
    const m = /^(?:async\s*)?(?:function\s*\w*\s*)?\(([^)]*)\)/.exec(q) ?? /^(?:async\s+)?(\w+)\s*=>/.exec(q);
    return m ? m[1].split(',').map((x) => /^\s*(\w+)/.exec(x)?.[1] ?? null) : [];
  };
  function begrenzungAnlegen(ziel) {
    for (const [name, fn] of Object.entries(ziel)) {
      if (typeof fn !== 'function') continue;
      const stellen = parameterNamen(fn).map((n, i) => [i, begrenztArt(name, n)]).filter(([, art]) => art);
      if (!stellen.length) continue;
      ziel[name] = function (...args) {
        const b = get(`SELECT ${BEGRENZT} AS w`)?.w;
        if (b) for (const [i, art] of stellen) {
          const w = args[i] == null || args[i] === '' ? null : begrenztWelt(art, args[i]);
          if ((w === 'privat' || w === 'weg') && w !== b) throw new Error(`Dein Zugang gilt nur für die Welt ${weltModul.NAME[b]}.`);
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
  const vw = verwaltung({ db, all, get, tx, PERSON_NAME, bh });
  const ar = archiv({ db, all, get, tx, PERSON_NAME, wl });
  const mt = mitteilungenModul({ db, all, get, tx });
  const af = aufgabenModul({ db, all, get, tx, PERSON_NAME, wl });
  const pf = pflichtenModul({ db, all, get, tx, PERSON_NAME });
  const da = dauerModul({ db, all, get, tx, bh });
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
      return id;
    }),
    remove: (table, id) => {
      if (!TABLES[table]) throw new Error(`Unbekannte Tabelle: ${table}`);
      if (EIGENE_ART[table]) wl.zugriff(EIGENE_ART[table], id);
      else if (WELT_VERWEISE[table]) {
        const alt = get(`SELECT * FROM ${table} WHERE id = ?`, id) ?? {};
        for (const [art, spalte] of WELT_VERWEISE[table]) if (alt[spalte] != null) wl.zugriff(art, alt[spalte]);
      }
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
  const mw = mieterwechsel({ db, all, get, tx, PERSON_NAME });
  const kz = kennzahlen({ db, all, get, PERSON_NAME, bh, aw, ab, vw, dl, da });
  const au = automatik({ db, all, get, tx, PERSON_NAME, bh, ab, vw, kz, pf, dl, da, einstellungen: basis.einstellungen });
  const pr = pruefung({ all, get, PERSON_NAME, bh, aw, einstellungen: basis.einstellungen });
  // Undoes one entry of the change log: a new record is removed, a change reversed, a deleted record comes back. Only
  // while the record still looks as that entry left it – a later change has to be undone first. A booking is cancelled
  // by a reversing entry (Storno), never deleted.
  // Data added since that hangs on a record (foreign key ON DELETE CASCADE or SET NULL): undoing the record's creation
  // would delete or detach it without a word – meters with their readings, units, documents (F-022).
  const ANHANG_NAMEN = { einheiten: 'Einheiten', konten: 'Konten', zaehler: 'Zähler', zaehlerstaende: 'Zählerstände', dokumente: 'Dokumente',
    projektposten: 'Projektposten', inventar: 'Inventar', vorgaenge: 'Vorgänge', termine: 'Termine', pflichten: 'Pflichten', begehungen: 'Begehungen',
    kautionsbewegungen: 'Kautionsbewegungen', umlageschluessel: 'Umlageschlüssel', versicherungen: 'Versicherungen', mietverhaeltnisse: 'Mietverträge', eigentum: 'Eigentum' };
  function anhaenge(tabelle, id) {
    const namen = new Set();
    for (const { name } of all(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`))
      for (const fk of all(`PRAGMA foreign_key_list(${name})`))
        if (fk.table === tabelle && /CASCADE|SET NULL/.test(fk.on_delete) && get(`SELECT 1 FROM ${name} WHERE ${fk.from} = ? LIMIT 1`, id))
          namen.add(ANHANG_NAMEN[name] ?? name);
    return [...namen];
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
  const vorschlaege = {
    // Only the proposals of the world being worked in: by the house, project or document they are about (none: both).
    vorschlaege: (status = 'offen') => all(`SELECT * FROM vorschlaege WHERE ?1 IS NULL OR status = ?1 ORDER BY id DESC LIMIT 200`, status).filter((v) => {
      const jetzt = wl.aktuelle();
      if (!jetzt) return true;
      let a = {};
      try { a = JSON.parse(v.argumente ?? '{}') ?? {}; } catch {}
      const w = a.projekt_id != null ? wl.von('projekt', a.projekt_id) : a.objekt_id != null ? wl.von('objekt', a.objekt_id) : a.dokument_id != null ? wl.von('dokument', a.dokument_id) : null;
      return !w || w === 'beide' || w === jetzt;
    }),
    vorschlagAnlegen: (werkzeug, argumente, beschreibung) => {
      if (!AKTIONEN[werkzeug]) throw new Error(`Unbekannte Aktion: ${werkzeug}`);
      return Number(db.prepare('INSERT INTO vorschlaege (werkzeug, argumente, beschreibung) VALUES (?, ?, ?)')
        .run(werkzeug, JSON.stringify(argumente), beschreibung).lastInsertRowid);
    },
    vorschlagUebernehmen: (id) => tx(() => {
      const v = get('SELECT * FROM vorschlaege WHERE id = ?', id);
      if (!v || v.status !== 'offen') throw new Error('Dieser Vorschlag ist nicht mehr offen.');
      const ergebnis = AKTIONEN[v.werkzeug].ausfuehren(alles, JSON.parse(v.argumente));
      db.prepare(`UPDATE vorschlaege SET status = 'uebernommen', ergebnis = ?, erledigt = ${UTC_JETZT} WHERE id = ?`).run(ergebnis, id);
      return ergebnis;
    }),
    vorschlagVerwerfen: (id) => db.prepare(`UPDATE vorschlaege SET status = 'verworfen', erledigt = ${UTC_JETZT} WHERE id = ? AND status = 'offen'`).run(id),
  };

  const alles = {
    ...bh, ...ab, ...vw, ...ar, ...mt, ...af, ...pf, ...da, ...iv, ...fi, ...al, ...bg, ...dk, ...jg, ...au, ...pj, ...aw, ...ak, ...dl, ...mw, ...pr, ...kz, ...basis, ...vorschlaege,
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
      return r;
    },
    kuendigungErfassen: (x) => {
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
      if (d.buchung_id) throw new Error('Dieses Dokument ist bereits gebucht.');
      if (!kosten_konto_id || !geld_konto_id) throw new Error('Bitte Kostenart und Geldkonto wählen.');
      // A copy of an invoice that is filed or booked already is never booked a second time.
      const doppelt = ar.dokumentDuplikat(dokId, { abgelegt: true });
      if (doppelt) throw new Error(`Diese Rechnung ist schon ${doppelt.buchung_id ? 'gebucht' : 'abgelegt'} („${doppelt.titel}“) – gleiche Rechnungsnummer, gleicher Betrag, gleicher Absender. Sie wird nicht doppelt gebucht.`);
      // Probably the same invoice without (or with a misread) number: same sender and amount within a week.
      const aehnlich = ar.dokumentAehnlich(dokId);
      if (aehnlich) rueckfrage(`Vermutlich doppelt: „${aehnlich.titel}“${aehnlich.datum ? ` vom ${aehnlich.datum.split('-').reverse().join('.')}` : ''} von ${aehnlich.absender ?? 'demselben Absender'} über ${(aehnlich.betrag_ct / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 })} € ist schon ${aehnlich.buchung_id ? 'gebucht' : 'abgelegt'}. Ist das wirklich eine zweite Rechnung?`);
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
      db.prepare(`UPDATE dokumente SET buchung_id = ?, status = 'abgelegt' WHERE id = ?`).run(id, dokId);
      ar.kontaktSicherstellen(dokId);
      return id;
    }),
    // A sender whose invoices were booked at least twice the same way (same expense and money account, same house):
    // the proposal to book the next one alike. The sender is the contact, else the VAT id, else the sender's name.
    rechnungWieBisher: (dokId) => {
      const d = ar.dokument(dokId);
      if (!d || d.buchung_id || !['Rechnung', 'Gutschrift'].includes(d.typ) || !d.betrag_ct) return null;
      const ust = d.steller?.ust_id ?? null;
      const frueher = all(`SELECT x.objekt_id, b.soll_id, b.haben_id, x.typ FROM dokumente x JOIN buchungen b ON b.id = x.buchung_id
        WHERE x.id <> ? AND x.status <> 'papierkorb' AND x.typ = ? AND (?3 IS NULL OR x.objekt_id = ?3)
          AND ((?4 IS NOT NULL AND x.person_id = ?4) OR (?5 IS NOT NULL AND json_extract(x.steller, '$.ust_id') = ?5) OR (?6 IS NOT NULL AND x.absender = ?6))
        ORDER BY x.id DESC LIMIT 12`, dokId, d.typ, d.objekt_id ?? null, d.person_id ?? null, ust, d.absender ?? null);
      // Expense and money account of a credit note are the other way round.
      const paare = frueher.map((f) => ({ objekt_id: f.objekt_id, kosten: d.typ === 'Gutschrift' ? f.haben_id : f.soll_id, geld: d.typ === 'Gutschrift' ? f.soll_id : f.haben_id }));
      const zaehl = new Map();
      for (const p of paare) { const k = `${p.objekt_id}:${p.kosten}:${p.geld}`; zaehl.set(k, { ...p, n: (zaehl.get(k)?.n ?? 0) + 1 }); }
      const best = [...zaehl.values()].sort((a, b) => b.n - a.n)[0];
      if (!best || best.n < 2) return null;
      const k = get('SELECT nr, bezeichnung FROM konten WHERE id = ?', best.kosten);
      const g = get('SELECT nr, bezeichnung FROM konten WHERE id = ?', best.geld);
      if (!k || !g) return null;
      return { objekt_id: best.objekt_id, kosten_konto_id: best.kosten, geld_konto_id: best.geld, anzahl: best.n,
        kosten: `${k.nr} ${k.bezeichnung}`, geld: `${g.nr} ${g.bezeichnung}` };
    },
    // Invoices in the inbox that can be booked like before (not copies of filed ones).
    bekannteRechnungen: () => all(`SELECT id FROM dokumente WHERE status = 'postfach' AND typ IN ('Rechnung', 'Gutschrift') AND buchung_id IS NULL AND betrag_ct > 0 AND analyse = 'fertig'`)
      .map((x) => ({ id: x.id, vorschlag: alles.rechnungWieBisher(x.id) }))
      .filter((x) => x.vorschlag && !ar.dokumentDuplikat(x.id, { abgelegt: true }))
      .map((x) => { const d = ar.dokument(x.id); return { id: x.id, titel: d.titel, absender: d.absender, betrag_ct: d.betrag_ct, datum: d.datum, ...x.vorschlag }; }),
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
    // Bank lines paid to a loan account are booked as instalments (interest + repayment).
    bankBuchen: (objektId, geldKontoId, zeilen, lernen) => {
      // A matched invoice or project invoice only from the house's own world (F-060).
      for (const z of zeilen ?? []) wl.gleich(['objekt', objektId], ['dokument', z?.dokument_id], ['projektposten', z?.projektposten_id]);
      const istDarlehen = (z) => z.konto_id && z.betrag_ct < 0 && dl.darlehenZuKonto(z.konto_id);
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
