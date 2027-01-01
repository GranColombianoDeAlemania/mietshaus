// Two readers of one page (E-46): PaddleOCR's lines count, Tesseract's text checks their numbers. A number the other did
// not read either way is noted (zweifel): a value taken from it needs a look (fundstellen.cjs).
const ZAHL = /\d(?:[\d.,:/-]*\d)?/g;
const GELD = /^\d{1,3}(?:\.?\d{3})*,\d{2}$/, TAG = /^\d{1,2}\.\d{1,2}\.(?:\d{4}|\d{2})$/;
// 2,040.00 or 60.86: an amount with the point where German has the comma.
const PUNKTGELD = /^\d{1,3}(?:[.,]?\d{3})*\.\d{2}$/;
const ziffern = (s) => s.replace(/\D/g, '');
const zahlen = (s) => s.match(ZAHL) ?? [];
const deutsch = (s) => `${s.slice(0, -3).replace(/,/g, '.')},${s.slice(-2)}`;

// zeilen: [{ text, … }] of the first reader; anderer: the whole text of the second.
function abgleich(zeilen, anderer) {
  const dort = new Map(), alle = ziffern(anderer), zweifel = new Set();
  for (const z of zahlen(anderer)) { const k = ziffern(z); dort.set(k, [...(dort.get(k) ?? []), z]); }
  const neu = zeilen.map((zeile) => ({ ...zeile, text: zeile.text.replace(ZAHL, (z, ort, text) => {
    const k = ziffern(z), gleich = dort.get(k);
    let wert = z;
    if (!GELD.test(z) && !TAG.test(z)) {
      // The same digits with the marks of an amount or a date; else an amount in front of its currency.
      wert = gleich?.find((x) => GELD.test(x) || TAG.test(x))
        ?? (PUNKTGELD.test(z) && /^\s*(?:€|EUR)/i.test(text.slice(ort + z.length)) ? deutsch(z) : z);
    }
    // Long numbers (IBAN, customer number) are split up differently: there the digits in a row are enough.
    if (k.length >= 3 && !gleich && !(k.length >= 8 && alle.includes(k))) zweifel.add(wert);
    return wert;
  }) }));
  return { zeilen: neu, zweifel: [...zweifel] };
}

module.exports = { abgleich, zahlen };
