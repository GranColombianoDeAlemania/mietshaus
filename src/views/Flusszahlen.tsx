// Figures above the task board (E-16): how fast tasks get done, which one waits longest, and – unless switched off in
// the display settings – a quiet weekly goal and the run of weeks without an overdue task. No points, no rankings.
import { call, type Row } from '../api';
import { useLoad } from '../useLoad';
import { anzeige, useSpielerisch } from '../anzeige';

const zahl = (n: number) => String(n).replace('.', ',');
// „Ø 1 Tag“, „Ø 5,7 Tage“; „seit heute“, „seit 1 Tag“, „seit 26 Tagen“.
const dauer = (n: number) => `${zahl(n)} ${n === 1 ? 'Tag' : 'Tage'}`;
const seit = (n: number) => (n === 0 ? 'seit heute' : `seit ${zahl(n)} ${n === 1 ? 'Tag' : 'Tagen'}`);

export function Flusszahlen(props: { stand: unknown; oeffnen: (id: number) => void }) {
  const [k] = useLoad<Row>(() => call('aufgabenKennzahlen', {}), [props.stand]);
  useSpielerisch();
  if (!k) return null;
  const spiel = anzeige.spielerisch(), ziel = anzeige.wochenziel();
  const geschafft = Math.min(k.woche_erledigt, ziel);
  return (
    <div className="flusszahlen" aria-label="Kennzahlen der Aufgaben">
      <span title="Durchschnitt von der Anlage bis „erledigt“, Aufgaben der letzten 90 Tage ohne Einkäufe">
        Durchlaufzeit <b>{k.durchlauf_tage == null ? '–' : `Ø ${dauer(k.durchlauf_tage)}`}</b>
        {!!k.durchlauf_n && <span className="hinweis"> ({k.durchlauf_n} erledigt)</span>}
      </span>
      {k.aelteste && (
        <span>Älteste offene: <button type="button" className="link" onClick={() => props.oeffnen(k.aelteste.id)}>{k.aelteste.titel}</button>
          <span className="hinweis"> {seit(k.aelteste.tage)}</span></span>
      )}
      {spiel && (
        <span className="wochenziel" title="Ziel je Woche – in den Einstellungen unter Darstellung änderbar oder abschaltbar">
          Diese Woche <b>{k.woche_erledigt} von {ziel}</b>
          <span className="fortschritt" role="img" aria-label={`${k.woche_erledigt} von ${ziel} erledigt`}><span style={{ width: `${geschafft / ziel * 100}%` }} /></span>
        </span>
      )}
      {spiel && k.serie_wochen > 0 && (
        <span title="Ganze Wochen in Folge, an deren Ende keine Aufgabe überfällig war">
          <b>{k.serie_wochen} {k.serie_wochen === 1 ? 'Woche' : 'Wochen'}</b> ohne Überfälliges
        </span>
      )}
    </div>
  );
}
