// GiroCode (EPC QR code, EPC069-12 version 002) for letters that ask for money: the recipient scans it with the
// banking app and gets payee, IBAN, amount and reference filled in. Error correction M as the standard requires.
import qrcode from 'qrcode-generator';
import { esc } from './dokument';
import type { Absender } from './dokument';

qrcode.stringToBytes = (s: string) => [...new TextEncoder().encode(s)];

const euro = (ct: number) => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(ct / 100);
const nurZeichen = (s: string, max: number) => s.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// The standard allows at most 331 bytes of payload (UTF-8): umlauts take two bytes, so 70 + 140 characters can be too
// many. The reference is shortened first, then the name, by whole characters (F-039).
const MAX_BYTE = 331;
const bytes = (t: string) => new TextEncoder().encode(t).length;
const kuerzen = (t: string, n: number) => {
  const z = Array.from(t);
  while (z.length && bytes(z.join('')) > n) z.pop();
  return z.join('');
};

// The payload: one field per line, empty lines for unused fields (purpose code, structured reference).
export function epcDaten(o: { name: string; iban: string; bic?: string | null; betrag_ct: number; zweck: string }) {
  const felder = (name: string, zweck: string) => ['BCD', '002', '1', 'SCT', (o.bic ?? '').replace(/\s/g, '').toUpperCase(), name, o.iban.replace(/\s/g, '').toUpperCase(),
    `EUR${(o.betrag_ct / 100).toFixed(2)}`, '', '', zweck].join('\n');
  let name = nurZeichen(o.name, 70);
  let zweck = nurZeichen(o.zweck, 140);
  const ohneZweck = bytes(felder(name, ''));
  if (ohneZweck > MAX_BYTE) { name = kuerzen(name, bytes(name) - (ohneZweck - MAX_BYTE)); zweck = ''; }
  else zweck = kuerzen(zweck, MAX_BYTE - ohneZweck);
  return felder(name, zweck);
}

export function girocodeSvg(daten: string) {
  const q = qrcode(0, 'M');
  q.addData(daten, 'Byte');
  q.make();
  return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
}

// Block for a letter: the code with a short explanation. Empty when there is no account or nothing to pay; an amount
// above what the standard allows (999,999,999.99 €) gets no code either.
export function girocode(a: Absender, betrag_ct: number, zweck: string) {
  if (!a.iban || !(betrag_ct >= 1) || betrag_ct > 99999999999) return '';
  const name = a.kontoinhaber || a.name;
  const svg = girocodeSvg(epcDaten({ name, iban: a.iban, bic: a.bic, betrag_ct, zweck }));
  return `<div class="girocode">${svg}<div><b>Bequem bezahlen mit GiroCode</b><br>Mit der Banking-App scannen – Empfänger, IBAN, Betrag und
    Verwendungszweck sind dann schon ausgefüllt.<br>${esc(name)} · IBAN ${esc(a.iban)} · ${euro(betrag_ct)}<br>Verwendungszweck: ${esc(nurZeichen(zweck, 140))}</div></div>`;
}
