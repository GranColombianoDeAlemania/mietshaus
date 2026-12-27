// The tables and columns the generic save/get/liste may touch, and the SQL for a person's display name.

// Columns the renderer may write, per table. Everything else is rejected.
// Without a prototype: a name like 'constructor' is no table (F-071).
const TABLES = Object.assign(Object.create(null), {
  objekte: ['bezeichnung', 'art', 'strasse', 'plz', 'ort', 'baujahr', 'wj_beginn', 'iban', 'bic', 'bank',
    'ruecklage_iban', 'sepa_glaeubiger_id', 'zahlung_empfaenger', 'hausmeister', 'notiz', 'kaufpreis_ct', 'kaufnebenkosten_ct', 'kaufdatum', 'gebaeudeanteil', 'afa_satz', 'titelbild_id', 'vorsteuer_quote', 'kappungsgrenze', 'breite', 'laenge',
    'vergleichsmiete_ct', 'mietspiegel_von_ct', 'mietspiegel_bis_ct', 'mietpreisbremse', 'zusatz',
    'verwalter_bestellt_ab', 'verwalter_bestellt_bis', 'verwalter_erstbestellung', 'wertgrenze_ct', 'nk_abgerechnet_bis'],
  einheiten: ['objekt_id', 'nr', 'bezeichnung', 'art', 'lage', 'wohnflaeche', 'zimmer', 'mea', 'notiz', 'vergleichsmiete_ct', 'mietspiegel_von_ct', 'mietspiegel_bis_ct', 'mpb_ausnahme', 'zusatz'],
  selbstnutzung: ['einheit_id', 'beginn', 'ende', 'personen', 'notiz'],
  personen: ['anrede', 'titel', 'vorname', 'nachname', 'firma', 'strasse', 'plz', 'ort', 'land', 'telefon',
    'mobil', 'email', 'iban', 'bic', 'kontoinhaber', 'geburtsdatum', 'notiz', 'ust_id', 'steuernr', 'freistellung_bis', 'web', 'zusatz'],
  mietverhaeltnisse: ['einheit_id', 'person_id', 'person2_id', 'beginn', 'ende', 'kaltmiete_ct', 'bk_vz_ct',
    'hk_vz_ct', 'sonstiges_ct', 'kaution_ct', 'personen_anzahl', 'faelligkeitstag', 'lastschrift', 'sepa_mandat', 'sepa_mandat_datum', 'notiz',
    'teilmonat_beginn', 'teilmonat_ende', 'ust_satz', 'mietmonat_ab', 'bk_abrechnung', 'bk_art', 'teilbetrag_beginn_ct', 'soll_ab', 'zusatz'],
  eigentum: ['einheit_id', 'person_id', 'person2_id', 'beginn', 'ende', 'hausgeld_ct', 'ruecklage_ct',
    'selbstnutzer', 'faelligkeitstag', 'lastschrift', 'sepa_mandat', 'sepa_mandat_datum', 'notiz', 'teilmonat_beginn', 'teilmonat_ende', 'soll_ab', 'zusatz'],
  umlageschluessel: ['objekt_id', 'bezeichnung', 'einheit', 'typ', 'zaehler_art'],
  konten: ['objekt_id', 'nr', 'bezeichnung', 'klasse', 'kategorie', 'umlagefaehig', 'heizkosten', 'schluessel_id',
    'weg_schluessel_id', 'aus_ruecklage', 'p35a', 'iban', 'inaktiv'],
  anpassungen: ['vertrag_typ', 'vertrag_id', 'gueltig_ab', 'grund', 'kaltmiete_ct', 'bk_vz_ct', 'hk_vz_ct',
    'sonstiges_ct', 'hausgeld_ct', 'ruecklage_ct', 'notiz', 'index_monat'],
  zaehler: ['objekt_id', 'einheit_id', 'art', 'nummer', 'ort', 'einheit', 'faktor', 'einbau', 'ausbau', 'eichung_bis', 'notiz', 'fernablesbar'],
  zaehlerstaende: ['zaehler_id', 'datum', 'stand', 'notiz', 'dokument_id'],
  buchungsvorlagen: ['objekt_id', 'titel', 'art', 'text', 'geld_id', 'einheit_id', 'positionen'],
  zahler: ['konto_id', 'iban', 'name', 'kennung'],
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
  versammlungen: ['objekt_id', 'datum', 'uhrzeit', 'ort', 'art', 'einladung_am', 'leitung', 'protokoll', 'notiz', 'ende', 'einladung_weg', 'virtuell', 'ermaechtigung_id'],
  tops: ['versammlung_id', 'nr', 'titel', 'erlaeuterung', 'beschlussvorschlag', 'abstimmungsart', 'ja', 'nein', 'enthaltung', 'ergebnis', 'beschluss_id', 'mehrheit'],
  beschluesse: ['objekt_id', 'nr', 'datum', 'art', 'titel', 'text', 'ergebnis', 'status', 'vermerk', 'ort', 'gericht'],
  rollen: ['objekt_id', 'person_id', 'rolle', 'von', 'bis', 'notiz'],
  vorlagen: ['titel', 'kategorie', 'betreff', 'text'],
  dokumente: ['objekt_id', 'person_id', 'einheit_id', 'titel', 'kategorie', 'datum', 'datei', 'name', 'groesse', 'notiz',
    'status', 'typ', 'betrag_ct', 'absender', 'rechnungsnr', 'iban', 'faellig', 'zusammenfassung', 'buchung_id', 'quelle', 'netto_ct', 'ust_ct',
    'steller', 'steuer', 'positionen', 'lohn_ct'],
  erhaltungsverteilung: ['objekt_id', 'jahr', 'betrag_ct', 'jahre', 'text'],
  vorgaenge: ['objekt_id', 'person_id', 'einheit_id', 'titel', 'kategorie', 'status', 'prioritaet', 'faellig', 'beschreibung', 'projekt_id', 'zustaendig', 'mit_zustaendig', 'pflicht_id', 'eltern_id', 'menge', 'laden', 'preis_ct', 'projektaufgabe_id', 'wartet_auf'],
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

module.exports = { TABLES, PERSON_NAME };
