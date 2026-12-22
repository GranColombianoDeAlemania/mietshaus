// What may be written into an amount or a date column. SQLite takes any type in any column: „abc“ as a rent or the
// 30th of February would be stored and only show up later as a wrong sum or a missed deadline.

// Columns that hold a calendar day (YYYY-MM-DD). Not listed: change times, months, „01-01“ and other partial dates.
const TAGE = new Set(['datum', 'beginn', 'ende', 'gueltig_ab', 'einbau', 'ausbau', 'eichung_bis', 'geburtsdatum', 'kaufdatum', 'verwalter_bestellt_ab',
  'verwalter_bestellt_bis', 'sepa_mandat_datum', 'faellig', 'kuendbar_bis', 'zinsbindung_bis', 'frei_ab', 'garantie_bis', 'abgang_am', 'kuendigung_eingang']);
const UHRZEIT = new Set(['versammlungen.ende']); // the time a meeting ended

const leer = (w) => w === null || w === undefined || w === '';

function betragPruefen(wert, feld = 'Betrag') {
  if (leer(wert)) return;
  if (typeof wert === 'boolean' || typeof wert === 'object' || !Number.isSafeInteger(Number(wert)))
    throw new Error(`Kein gültiger Betrag (${feld}): „${String(wert).slice(0, 40)}“.`);
}

function tagPruefen(wert, feld = 'Datum') {
  if (leer(wert)) return;
  const zeit = /^\d{4}-\d{2}-\d{2}$/.test(wert) && typeof wert === 'string' ? Date.parse(`${wert}T00:00:00Z`) : NaN;
  if (Number.isNaN(zeit) || new Date(zeit).toISOString().slice(0, 10) !== wert)
    throw new Error(`Kein gültiges Datum (${feld}): „${String(wert).slice(0, 40)}“.`);
}

// `alt`: the stored row. An unchanged value is not checked, so a record with an old odd value stays editable.
function zeilePruefen(tabelle, zeile, spalten, alt = null) {
  for (const s of spalten) {
    if (alt && alt[s] === zeile[s]) continue;
    if (s.endsWith('_ct')) betragPruefen(zeile[s], s.slice(0, -3).replace(/_/g, ' '));
    else if (TAGE.has(s) && !UHRZEIT.has(`${tabelle}.${s}`)) tagPruefen(zeile[s], s.replace(/_/g, ' '));
  }
}

module.exports = { betragPruefen, tagPruefen, zeilePruefen };
