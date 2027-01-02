// Schema migrations of the local SQLite database, applied in order by open() in db.cjs. Never change or
// reorder an entry that has shipped – add a new one at the end. A function entry runs with the open database.
const { aenderungsTabellen } = require('./aenderungen.cjs');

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
  // Lean board (E-16, E-18): since when and for whom a task waits, and when it was done (lead time). Set by the database on
  // every status change, whichever way it comes; leaving a status clears its date. Tasks done before this have no date.
  `ALTER TABLE vorgaenge ADD COLUMN wartet_seit TEXT;
   ALTER TABLE vorgaenge ADD COLUMN wartet_auf TEXT;
   ALTER TABLE vorgaenge ADD COLUMN erledigt_am TEXT;
   UPDATE vorgaenge SET wartet_seit = date('now', 'localtime') WHERE status = 'wartet';
   CREATE TRIGGER vorgaenge_status_zeit AFTER UPDATE OF status ON vorgaenge WHEN NEW.status IS NOT OLD.status BEGIN
     UPDATE vorgaenge SET wartet_seit = CASE WHEN NEW.status = 'wartet' THEN date('now', 'localtime') END,
       wartet_auf = CASE WHEN NEW.status = 'wartet' THEN NEW.wartet_auf END,
       erledigt_am = CASE WHEN NEW.status = 'erledigt' THEN date('now', 'localtime') END WHERE id = NEW.id; END;
   CREATE TRIGGER vorgaenge_status_neu AFTER INSERT ON vorgaenge WHEN NEW.status IN ('wartet', 'erledigt') BEGIN
     UPDATE vorgaenge SET wartet_seit = CASE WHEN NEW.status = 'wartet' THEN date('now', 'localtime') END,
       erledigt_am = CASE WHEN NEW.status = 'erledigt' THEN date('now', 'localtime') END WHERE id = NEW.id; END;
   INSERT INTO einstellungen (schluessel, wert) VALUES ('lean_seit', date('now', 'localtime')) ON CONFLICT (schluessel) DO NOTHING;`,
  // Getting back in (E-22): a short code from the Verwalter (hash, end, wrong tries) and one's own emergency codes (JSON
  // list of hashes). The first steps after an invitation are kept per user; who is here already does not get the list.
  `ALTER TABLE benutzer ADD COLUMN code_hash TEXT;
   ALTER TABLE benutzer ADD COLUMN code_bis TEXT;
   ALTER TABLE benutzer ADD COLUMN code_versuche INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE benutzer ADD COLUMN notfallcodes TEXT;
   ALTER TABLE benutzer ADD COLUMN erste_schritte TEXT;
   UPDATE benutzer SET erste_schritte = '{"weg":true}' WHERE passwort_hash <> '!';`,
  // Bookings by hand, from the bank or a receipt count at once and wait for a check (E-22). Kept beside the booking, not in it:
  // a locked booking is never changed, but can still be checked. One row per booking (of a split one: its first posting);
  // bookings from before have none and need no check. selbst: checked by the person who entered it.
  `CREATE TABLE buchung_pruefung (
     buchung_id INTEGER PRIMARY KEY REFERENCES buchungen(id) ON DELETE CASCADE,
     erfasst_von INTEGER REFERENCES benutzer(id) ON DELETE SET NULL,
     geprueft_am TEXT,
     geprueft_von INTEGER REFERENCES benutzer(id) ON DELETE SET NULL,
     selbst INTEGER NOT NULL DEFAULT 0);
   CREATE INDEX buchung_pruefung_offen ON buchung_pruefung (buchung_id) WHERE geprueft_am IS NULL;
   CREATE TABLE buchungsvorlagen (
     id INTEGER PRIMARY KEY,
     objekt_id INTEGER NOT NULL REFERENCES objekte(id) ON DELETE CASCADE,
     titel TEXT NOT NULL,
     art TEXT NOT NULL CHECK (art IN ('einnahme', 'ausgabe', 'frei')),
     text TEXT,
     geld_id INTEGER REFERENCES konten(id) ON DELETE SET NULL,
     einheit_id INTEGER REFERENCES einheiten(id) ON DELETE SET NULL,
     positionen TEXT NOT NULL,
     geaendert_am TEXT, geaendert_von TEXT, geaendert_benutzer INTEGER);
   CREATE INDEX buchungsvorlagen_objekt ON buchungsvorlagen (objekt_id);`,
  // Inbox (E-25). gelesen: what the recognition said before anyone corrected it (learning, doubts); layout: lines of
  // scanned pages with their place (marking a value in the original); mail: sender, subject and text of the e-mail.
  `ALTER TABLE dokumente ADD COLUMN gelesen TEXT;
   ALTER TABLE dokumente ADD COLUMN layout TEXT;
   ALTER TABLE dokumente ADD COLUMN mail TEXT;`,
  // Monthly run (E-26). zahler: who else pays for an account (kennung: null none, '' changing, else what the purpose must
  // contain); bank_umsaetze: lines of a statement not booked yet; a reminder keeps its letter and the booking of its fee.
  `CREATE TABLE zahler (
     id INTEGER PRIMARY KEY,
     konto_id INTEGER NOT NULL REFERENCES konten(id) ON DELETE CASCADE,
     iban TEXT, name TEXT, kennung TEXT,
     geaendert_am TEXT, geaendert_von TEXT, geaendert_benutzer INTEGER);
   CREATE INDEX zahler_konto ON zahler (konto_id);
   CREATE TABLE bank_umsaetze (
     id INTEGER PRIMARY KEY,
     objekt_id INTEGER NOT NULL REFERENCES objekte(id) ON DELETE CASCADE,
     ref TEXT NOT NULL UNIQUE,
     datum TEXT NOT NULL,
     daten TEXT NOT NULL,
     verworfen INTEGER NOT NULL DEFAULT 0,
     geaendert_am TEXT, geaendert_von TEXT, geaendert_benutzer INTEGER);
   CREATE INDEX bank_umsaetze_objekt ON bank_umsaetze (objekt_id, verworfen);
   ALTER TABLE mahnungen ADD COLUMN dokument_id INTEGER REFERENCES dokumente(id) ON DELETE SET NULL;
   ALTER TABLE mahnungen ADD COLUMN gebuehr_buchung_id INTEGER REFERENCES buchungen(id) ON DELETE SET NULL;`,
  // Tenant change (E-27). A released settlement of a deposit (daten: what it consists of, buchungen: its postings; the
  // payout counts once ausgezahlt_am is set); the one task of a change and the date it was last set to; the confirmation
  // for the registration office made from a move-in protocol. Running changes keep the task made for them.
  `CREATE TABLE kautionsabrechnungen (
     id INTEGER PRIMARY KEY,
     kaution_id INTEGER NOT NULL REFERENCES kautionen(id) ON DELETE CASCADE,
     datum TEXT NOT NULL,
     daten TEXT NOT NULL,
     einbehalt_ct INTEGER NOT NULL DEFAULT 0,
     auszahlung_ct INTEGER NOT NULL DEFAULT 0,
     buchungen TEXT NOT NULL DEFAULT '[]',
     dokument_id INTEGER REFERENCES dokumente(id) ON DELETE SET NULL,
     ausgezahlt_am TEXT,
     geaendert_am TEXT, geaendert_von TEXT, geaendert_benutzer INTEGER);
   CREATE INDEX kautionsabrechnungen_kaution ON kautionsabrechnungen (kaution_id);
   ALTER TABLE kautionsbewegungen ADD COLUMN abrechnung_id INTEGER REFERENCES kautionsabrechnungen(id) ON DELETE SET NULL;
   ALTER TABLE uebergaben ADD COLUMN bestaetigung_dokument_id INTEGER REFERENCES dokumente(id) ON DELETE SET NULL;
   ALTER TABLE mieterwechsel ADD COLUMN vorgang_id INTEGER REFERENCES vorgaenge(id) ON DELETE SET NULL;
   ALTER TABLE mieterwechsel ADD COLUMN schritt_faellig TEXT;
   UPDATE mieterwechsel SET kuendigung_durch = 'aufhebung' WHERE kuendigung_durch = 'einvernehmlich';
   UPDATE mieterwechsel SET vorgang_id = (SELECT g.id FROM vorgaenge g JOIN mietverhaeltnisse m ON m.id = mieterwechsel.vertrag_id
     WHERE g.kategorie = 'Mieterwechsel' AND g.titel LIKE 'Mieterwechsel %' AND g.eltern_id IS NULL AND g.einheit_id = m.einheit_id AND g.person_id = m.person_id
     ORDER BY g.status = 'erledigt', g.id DESC LIMIT 1);`,
  // Damage flow (E-28). bankbelege: a booking made by hand, seen on a statement – kept apart, so a locked booking stays as
  // it is. vorgangsposten: quotes and orders of a task (its invoices are documents). schadenfaelle: the insurance side.
  `CREATE TABLE bankbelege (
     id INTEGER PRIMARY KEY,
     buchung_id INTEGER NOT NULL UNIQUE REFERENCES buchungen(id) ON DELETE CASCADE,
     ref TEXT NOT NULL UNIQUE,
     datum TEXT NOT NULL,
     geaendert_am TEXT, geaendert_von TEXT, geaendert_benutzer INTEGER);
   CREATE TABLE vorgangsposten (
     id INTEGER PRIMARY KEY,
     vorgang_id INTEGER NOT NULL REFERENCES vorgaenge(id) ON DELETE CASCADE,
     art TEXT NOT NULL CHECK (art IN ('angebot', 'auftrag')),
     status TEXT NOT NULL DEFAULT 'offen',
     datum TEXT NOT NULL,
     person_id INTEGER REFERENCES personen(id) ON DELETE SET NULL,
     firma TEXT, titel TEXT, betrag_ct INTEGER, erledigt_am TEXT, notiz TEXT,
     termin_id INTEGER REFERENCES termine(id) ON DELETE SET NULL,
     angebot_id INTEGER REFERENCES vorgangsposten(id) ON DELETE SET NULL,
     dokument_id INTEGER REFERENCES dokumente(id) ON DELETE SET NULL,
     geaendert_am TEXT, geaendert_von TEXT, geaendert_benutzer INTEGER);
   CREATE INDEX vorgangsposten_vorgang ON vorgangsposten (vorgang_id);
   CREATE TABLE schadenfaelle (
     id INTEGER PRIMARY KEY,
     vorgang_id INTEGER NOT NULL UNIQUE REFERENCES vorgaenge(id) ON DELETE CASCADE,
     versicherung_id INTEGER REFERENCES versicherungen(id) ON DELETE SET NULL,
     schadentag TEXT, gemeldet_am TEXT, schadennummer TEXT, eingereicht TEXT NOT NULL DEFAULT '[]',
     erstattet_ct INTEGER, erstattet_am TEXT, notiz TEXT,
     geaendert_am TEXT, geaendert_von TEXT, geaendert_benutzer INTEGER);
   ALTER TABLE objekte ADD COLUMN wertgrenze_ct INTEGER;
   ALTER TABLE personen ADD COLUMN freistellung_bis TEXT;`,
  // Operating costs (E-29): one row per tenant and statement – its letter, posting and when it arrived; which statement a
  // correction replaces, and its postings; the statement an objection is about and when the objection arrived.
  // Statements from before have no rows: whether they arrived is not known, so nothing is asked about them.
  `CREATE TABLE abrechnungsbriefe (
     id INTEGER PRIMARY KEY,
     abrechnung_id INTEGER NOT NULL REFERENCES abrechnungen(id) ON DELETE CASCADE,
     vertrag_id INTEGER NOT NULL REFERENCES mietverhaeltnisse(id) ON DELETE CASCADE,
     dokument_id INTEGER REFERENCES dokumente(id) ON DELETE SET NULL,
     zugang_am TEXT, zugang_weg TEXT, zugang_notiz TEXT,
     geaendert_am TEXT, geaendert_von TEXT, geaendert_benutzer INTEGER,
     UNIQUE (abrechnung_id, vertrag_id));
   CREATE INDEX abrechnungsbriefe_vertrag ON abrechnungsbriefe (vertrag_id);
   ALTER TABLE abrechnungen ADD COLUMN buchungen TEXT;
   ALTER TABLE abrechnungen ADD COLUMN ersetzt_id INTEGER REFERENCES abrechnungen(id) ON DELETE SET NULL;
   ALTER TABLE vorgaenge ADD COLUMN abrechnung_id INTEGER REFERENCES abrechnungen(id) ON DELETE SET NULL;
   ALTER TABLE vorgaenge ADD COLUMN einwand_am TEXT;
   CREATE INDEX vorgaenge_abrechnung ON vorgaenge (abrechnung_id);`,
  // The year of an owners' association (E-30): the resolution a statement or plan was adopted with, its item on the
  // agenda, owners barred from voting on an item (§ 25 Abs. 4 WEG), the resolution allowing meetings online, circular
  // resolutions with the answers, and what was sent to which owner. A plan was only ever saved when its house money was
  // applied, so the plans of before count as applied.
  `ALTER TABLE abrechnungen ADD COLUMN beschluss_id INTEGER REFERENCES beschluesse(id) ON DELETE SET NULL;
   UPDATE abrechnungen SET gebucht = 1 WHERE typ = 'wipl';
   ALTER TABLE tops ADD COLUMN abrechnung_id INTEGER REFERENCES abrechnungen(id) ON DELETE SET NULL;
   CREATE INDEX tops_abrechnung ON tops (abrechnung_id);
   ALTER TABLE versammlungen ADD COLUMN ermaechtigung_id INTEGER REFERENCES beschluesse(id) ON DELETE SET NULL;
   CREATE TABLE top_stimmverbote (
     id INTEGER PRIMARY KEY,
     top_id INTEGER NOT NULL REFERENCES tops(id) ON DELETE CASCADE,
     person_id INTEGER NOT NULL REFERENCES personen(id) ON DELETE CASCADE,
     grund TEXT,
     geaendert_am TEXT, geaendert_von TEXT, geaendert_benutzer INTEGER,
     UNIQUE (top_id, person_id));
   CREATE TABLE umlaufbeschluesse (
     id INTEGER PRIMARY KEY,
     objekt_id INTEGER NOT NULL REFERENCES objekte(id) ON DELETE CASCADE,
     titel TEXT NOT NULL, antrag TEXT NOT NULL, erlaeuterung TEXT,
     mehrheit TEXT NOT NULL DEFAULT 'alle' CHECK (mehrheit IN ('alle', 'einfach')),
     zulassung_id INTEGER REFERENCES beschluesse(id) ON DELETE SET NULL,
     abstimmungsart TEXT NOT NULL DEFAULT 'kopf',
     gestartet_am TEXT NOT NULL, frist TEXT, abgeschlossen_am TEXT, ergebnis TEXT,
     beschluss_id INTEGER REFERENCES beschluesse(id) ON DELETE SET NULL,
     abrechnung_id INTEGER REFERENCES abrechnungen(id) ON DELETE SET NULL,
     geaendert_am TEXT, geaendert_von TEXT, geaendert_benutzer INTEGER);
   CREATE INDEX umlaufbeschluesse_objekt ON umlaufbeschluesse (objekt_id);
   CREATE TABLE umlauf_stimmen (
     id INTEGER PRIMARY KEY,
     umlauf_id INTEGER NOT NULL REFERENCES umlaufbeschluesse(id) ON DELETE CASCADE,
     person_id INTEGER NOT NULL REFERENCES personen(id) ON DELETE CASCADE,
     wahl TEXT NOT NULL CHECK (wahl IN ('ja', 'nein', 'enthaltung')),
     eingang_am TEXT NOT NULL,
     geaendert_am TEXT, geaendert_von TEXT, geaendert_benutzer INTEGER,
     UNIQUE (umlauf_id, person_id));
   CREATE TABLE wegversand (
     id INTEGER PRIMARY KEY,
     art TEXT NOT NULL CHECK (art IN ('einladung', 'protokoll', 'abrechnung', 'umlauf', 'umlaufergebnis')),
     versammlung_id INTEGER REFERENCES versammlungen(id) ON DELETE CASCADE,
     abrechnung_id INTEGER REFERENCES abrechnungen(id) ON DELETE CASCADE,
     umlauf_id INTEGER REFERENCES umlaufbeschluesse(id) ON DELETE CASCADE,
     person_id INTEGER NOT NULL REFERENCES personen(id) ON DELETE CASCADE,
     dokument_id INTEGER REFERENCES dokumente(id) ON DELETE SET NULL,
     inhalt TEXT,
     versandt_am TEXT, weg TEXT, notiz TEXT,
     geaendert_am TEXT, geaendert_von TEXT, geaendert_benutzer INTEGER);
   CREATE INDEX wegversand_versammlung ON wegversand (versammlung_id, art);
   CREATE INDEX wegversand_abrechnung ON wegversand (abrechnung_id);
   CREATE INDEX wegversand_umlauf ON wegversand (umlauf_id);`,
  // Repairs the owners do themselves (E-33). selbst: null follows the house (a rented one: yes), 1 themselves, 0 a firm. Repairs
  // already under way with a firm keep every step. bildphase: a photo of the task before or after the work.
  // uebergaben.folgen: the rows a completed protocol wrote, with their state before, so that it can be taken back (E-34).
  `ALTER TABLE vorgaenge ADD COLUMN selbst INTEGER;
   ALTER TABLE vorgaenge ADD COLUMN selbst_wer TEXT;
   ALTER TABLE vorgaenge ADD COLUMN selbst_min INTEGER;
   ALTER TABLE vorgaenge ADD COLUMN selbst_termin_id INTEGER REFERENCES termine(id) ON DELETE SET NULL;
   ALTER TABLE uebergaben ADD COLUMN folgen TEXT;
   ALTER TABLE dokumente ADD COLUMN bildphase TEXT CHECK (bildphase IN ('vorher', 'nachher'));
   UPDATE vorgaenge SET selbst = 0 WHERE kategorie IN ('Schaden / Reparatur', 'mangel') AND (
     EXISTS (SELECT 1 FROM vorgangsposten p WHERE p.vorgang_id = vorgaenge.id)
     OR EXISTS (SELECT 1 FROM dokumente d WHERE d.vorgang_id = vorgaenge.id AND d.status <> 'papierkorb'
       AND (d.typ IN ('Rechnung', 'Gutschrift', 'Angebot') OR (d.typ = 'Brief' AND (d.titel LIKE 'Angebot anfordern%' OR d.titel LIKE 'Auftrag%')))));`,
  // Houses and units taken over with their history (E-38). soll_ab: nothing is charged before this day (the books start there);
  // nk_abgerechnet_bis: the service charges were settled up to this day before Mietshaus; einrichtung: JSON of the assistant
  // (electron/anlegen.cjs) with what does not apply and the tasks for what is still missing.
  `ALTER TABLE mietverhaeltnisse ADD COLUMN soll_ab TEXT;
   ALTER TABLE eigentum ADD COLUMN soll_ab TEXT;
   ALTER TABLE objekte ADD COLUMN nk_abgerechnet_bis TEXT;
   ALTER TABLE objekte ADD COLUMN einrichtung TEXT;`,
  // Proposals of Claude's can build on one another (E-40): the numbers of the records a proposal created, as JSON
  // { "": 12, "1": 34 } (electron/claudeBezuege.cjs).
  'ALTER TABLE vorschlaege ADD COLUMN ergebnis_ids TEXT;',
  // The same invoice and probable copies are looked up for every row of the lists (archiv.cjs: GLEICHE_RECHNUNG,
  // AEHNLICHE_RECHNUNG); without these each look-up read every document (F-169).
  `CREATE INDEX dokumente_rechnungsnr ON dokumente (lower(replace(rechnungsnr, ' ', '')));
   CREATE INDEX dokumente_betrag ON dokumente (betrag_ct);`,
];

module.exports = { MIGRATIONS };
