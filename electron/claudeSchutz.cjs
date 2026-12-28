// What the user entered by hand stays (E-41): an accepted proposal only fills what is empty. A value that differs is shown
// beside the old one and replaces it only where the user ticks it.
const cent = (eur) => (eur == null ? null : Math.round(Number(eur) * 100));
const { datumDe } = require('./zeit.cjs');

const NAMEN = { anrede: 'Anrede', titel: 'Titel', vorname: 'Vorname', nachname: 'Nachname', firma: 'Firma', strasse: 'Straße', plz: 'PLZ', ort: 'Ort', telefon: 'Telefon', mobil: 'Mobil', email: 'E-Mail', iban: 'IBAN', bic: 'BIC',
  geburtsdatum: 'Geburtsdatum', notiz: 'Notiz', baujahr: 'Baujahr', bank: 'Bank', ruecklage_iban: 'IBAN Rücklage', kaufpreis_ct: 'Kaufpreis', kaufnebenkosten_ct: 'Kaufnebenkosten', kaufdatum: 'Kaufdatum', gebaeudeanteil: 'Gebäudeanteil (%)',
  lage: 'Lage', wohnflaeche: 'Fläche m²', zimmer: 'Zimmer', mea: 'Miteigentumsanteil', ende: 'Ende', kaltmiete_ct: 'Kaltmiete', bk_vz_ct: 'Betriebskosten', hk_vz_ct: 'Heizkosten', sonstiges_ct: 'Sonstiges', kaution_ct: 'Kaution',
  personen_anzahl: 'Personen', hausgeld_ct: 'Hausgeld', ruecklage_ct: 'davon Rücklage', typ: 'Art', objekt_id: 'Haus', einheit_id: 'Einheit', person_id: 'Person', projekt_id: 'Projekt', datum: 'Datum', faellig: 'Fällig', betrag_ct: 'Betrag',
  absender: 'Absender', rechnungsnr: 'Rechnungsnummer', zusammenfassung: 'Zusammenfassung', steller: 'Rechnungssteller', steuer: 'Mehrwertsteuer', positionen: 'Positionen', lohn_ct: 'Arbeitskosten' };
const leer = (feld, x) => x == null || x === '' || (feld.endsWith('_ct') && x === 0);
const vergleich = (feld, x) => (x && typeof x === 'object' ? JSON.stringify(x) : /iban|bic/.test(feld) ? String(x).replace(/\s/g, '').toUpperCase() : String(x).trim());

// ueberschreibbar(feld, wert): the old value did not come from the user.
function abweichungen(alt, neu, ueberschreibbar = () => false) {
  return Object.keys(neu).filter((k) => neu[k] !== undefined && !leer(k, alt?.[k]) && vergleich(k, alt[k]) !== vergleich(k, neu[k] ?? '') && !ueberschreibbar(k, alt[k]));
}
const ohne = (row, felder) => Object.fromEntries(Object.entries(row).filter(([k]) => !felder.includes(k)));
const zeigen = (feld, x, name) => (x == null || x === '' ? '–' : feld.endsWith('_id') ? name(feld, x) : typeof x === 'object' ? 'andere Angaben' : feld.endsWith('_ct') ? new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(x / 100)
  : /^\d{4}-\d{2}-\d{2}$/.test(x) ? datumDe(x) : String(x));

// kaltmiete_eur → kaltmiete_ct; what is not given stays out.
const spalten = (a) => Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined).map(([k, v]) => (k.endsWith('_eur') ? [k.replace(/_eur$/, '_ct'), cent(v)] : [k, v])));

module.exports = { NAMEN, abweichungen, ohne, zeigen, spalten, leer };
