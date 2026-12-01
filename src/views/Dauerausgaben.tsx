// Recurring expenses of a house: expected on their day and matched in the bank import, or booked by themselves.
import { call, datum, euro, kontoLabel, personName, type Row } from '../api';
import { useLoad } from '../useLoad';
import { Liste } from '../Liste';

const INTERVALL: [number, string][] = [[1, 'monatlich'], [2, 'alle zwei Monate'], [3, 'vierteljährlich'], [6, 'halbjährlich'], [12, 'jährlich']];

export function Dauerausgaben(props: { objekt: Row }) {
  const [konten] = useLoad<Row[]>(() => call('konten', props.objekt.id), [props.objekt.id]);
  const [personen] = useLoad<Row[]>(() => call('personen'), []);
  if (!konten || !personen) return null;
  const kosten = konten.filter((k) => k.klasse === 'kosten' && !k.inaktiv).map((k) => [k.id, kontoLabel(k)] as [number, string]);
  const geld = konten.filter((k) => k.klasse === 'geld').map((k) => [k.id, kontoLabel(k)] as [number, string]);
  return (
    <Liste titel="Wiederkehrende Ausgaben" table="dauerausgaben" laden={() => call('dauerausgaben', props.objekt.id)} filter={{ objekt_id: props.objekt.id }}
      neu={{ intervall_monate: 1, aktiv: 1, buchen: 0, geld_konto_id: geld[0]?.[0] }} neuLabel="Neue Ausgabe"
      zeilenKlasse={(r) => (r.aktiv ? '' : 'inaktiv')}
      hinweis="Hausmeister, Wartungsverträge, Grundsteuer, Versicherungen: Die Ausgabe wird zu ihrem Termin erwartet. Im Kontoauszug-Import erkennt Mietshaus sie (gleicher Betrag, höchstens zehn Tage daneben) und schlägt die Kostenart vor; danach rückt der Termin weiter. Fehlt sie zwei Wochen nach dem Termin, meldet sich das Cockpit. „Selbst buchen“ nur für Lastschriften, deren Kontoauszug nicht in Mietshaus kommt."
      spalten={[['Ausgabe', (r) => <>{r.bezeichnung}{r.empfaenger ? <div className="klein">{r.empfaenger}</div> : null}</>],
        ['Kostenart', (r) => <span className="klein">{r.konto_nr} {r.konto}</span>],
        ['Betrag', (r) => euro(r.betrag_ct), 'num'],
        ['Turnus', (r) => INTERVALL.find(([m]) => m === r.intervall_monate)?.[1] ?? `alle ${r.intervall_monate} Monate`],
        ['Nächster Termin', (r) => (r.aktiv ? datum(r.naechste) : 'beendet')],
        ['Zuletzt bezahlt', (r) => datum(r.zuletzt)],
        ['Art', (r) => (r.buchen ? 'selbst buchen' : 'im Kontoauszug erwarten')]]}
      fields={[
        { key: 'bezeichnung', label: 'Bezeichnung (z. B. Hausmeister Müller)', required: true, wide: true },
        { key: 'kosten_konto_id', label: 'Kostenart', type: 'select', options: kosten, required: true },
        { key: 'betrag_ct', label: 'Betrag', type: 'money', required: true },
        { key: 'intervall_monate', label: 'Turnus', type: 'select', options: INTERVALL },
        { key: 'naechste', label: 'Nächster Termin', type: 'date', required: true },
        { key: 'ende', label: 'Endet am (leer = unbefristet)', type: 'date' },
        { key: 'person_id', label: 'Empfänger (Adressbuch)', type: 'select', options: personen.map((p) => [p.id, personName(p)] as [number, string]) },
        { key: 'geld_konto_id', label: 'Bankkonto', type: 'select', options: geld },
        { key: 'buchen', label: 'Selbst buchen (Lastschrift ohne Kontoauszug in Mietshaus)', type: 'check' },
        { key: 'aktiv', label: 'Aktiv', type: 'check' },
        { key: 'notiz', label: 'Notiz', type: 'textarea' },
      ]} />
  );
}
