// Open invoices as one transfer file from the house's account – from the invoice list and from a repair –, and how a booked
// payment is backed: seen on a statement, or booked by hand only (E-28). The file is never sent by the app itself.
import { call, datum, heute, inTagen, type Row } from './api';
import { painUeberweisung } from './bankformate';
import { bestaetigen, hinweis } from './frage';

export const istGebucht = (r: Row) => !!r.buchung_id && r.zahlweg !== 'offen';

// „vom Konto abgebucht am …“ or „von Hand gebucht …“; empty when there is nothing to say.
export function zahlText(r: Row): string {
  if (!istGebucht(r)) return r.ueberweisung_am ? `in Überweisungsdatei vom ${datum(r.ueberweisung_am)}` : '';
  if (r.zahlweg === 'konto') return `${r.typ === 'Gutschrift' ? 'auf dem Konto eingegangen' : 'vom Konto abgebucht'} am ${datum(r.auszug_am)}`;
  if (r.zahlweg === 'bar') return `bar bezahlt am ${datum(r.gebucht_am)}`;
  return r.zahlweg === 'hand' ? `von Hand gebucht am ${datum(r.gebucht_am)}, noch nicht auf dem Kontoauszug` : '';
}

export async function rechnungenUeberweisen(o: Row | null | undefined, rechnungen: Row[]): Promise<boolean> {
  if (!o) { await hinweis('Bitte zuerst oben das Haus wählen, von dessen Konto überwiesen wird.'); return false; }
  if (!o.iban) { await hinweis('Für Überweisungen bitte im Objekt die IBAN des Objektkontos hinterlegen.'); return false; }
  // An invoice already in a transfer file (not booked as paid yet) would be paid twice.
  const vermerke: Record<string, Row> = await call('sepaVermerke', o.id, 'ueberweisung', inTagen(-60));
  const schon = rechnungen.filter((r) => vermerke[`dokument:${r.id}`]);
  if (schon.length && !await bestaetigen(`${schon.length === 1 ? `„${schon[0].titel}“ ist` : `${schon.length} Rechnungen sind`} schon in einer Überweisungsdatei (${schon.map((r) => datum(vermerke[`dokument:${r.id}`].erstellt.slice(0, 10))).join(', ')}). Trotzdem noch einmal überweisen?`)) return false;
  // More than ordered: asked once more before the money goes.
  const mehr = (await Promise.all(rechnungen.map((r) => call<Row | null>('rechnungAbweichung', r.id)))).filter((x): x is Row => !!x);
  if (mehr.length && !await bestaetigen(`${mehr.map((x) => x.text).join('\n\n')}\n\nTrotzdem in die Überweisungsdatei?`, { titel: 'Rechnung über dem Auftrag', ja: 'Trotzdem überweisen' })) return false;
  const xml = painUeberweisung({ auftraggeber: o.bezeichnung, iban: o.iban, bic: o.bic, ausfuehrung: heute(),
    posten: rechnungen.map((r) => ({ name: r.absender ?? 'Empfänger', iban: r.iban, betrag_ct: r.betrag_ct, zweck: `Rechnung ${r.rechnungsnr ?? r.titel}`, e2e: `RE-${r.id}` })) });
  if (!await window.hv.speichern(xml, `Ueberweisungen ${o.bezeichnung} ${heute()}.xml`, { name: 'SEPA-XML', extensions: ['xml'] })) return false;
  await call('sepaVermerken', o.id, 'ueberweisung', heute(), rechnungen.map((r) => ({ schluessel: `dokument:${r.id}`, betrag_ct: r.betrag_ct })));
  return true;
}
