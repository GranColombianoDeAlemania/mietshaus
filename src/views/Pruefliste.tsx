// Bookings waiting for a check (E-22). They already count; here someone confirms them or cancels a wrong one.
import { useState } from 'react';
import { betrag, call, datum, fehler, type Row } from '../api';
import { bestaetigen } from '../frage';
import { L } from '../navi';

export function Pruefliste(props: { rows: Row[]; onChange: () => void }) {
  const [auswahl, setAuswahl] = useState<Record<number, boolean>>({});
  const [laeuft, setLaeuft] = useState(false);
  const gewaehlt = props.rows.filter((b) => auswahl[b.id]);
  const andere = props.rows.filter((b) => !b.eigene);

  async function pruefen(rows: Row[]) {
    if (laeuft) return;
    setLaeuft(true);
    try { await call('buchungenPruefen', rows.map((b) => b.id)); setAuswahl({}); } catch (e) { fehler(e); } finally { setLaeuft(false); props.onChange(); }
  }
  async function stornieren(b: Row) {
    if (!await bestaetigen('Buchung stornieren (Gegenbuchung mit heutigem Datum)?')) return;
    try { await call('buchungStornieren', b.id); } catch (e) { fehler(e); }
    props.onChange();
  }

  if (!props.rows.length) return <p className="leer">Alles geprüft. Neue Buchungen von Hand, aus Belegen und vom Kontoauszug erscheinen hier.</p>;
  return (
    <>
      <p className="hinweis">Diese Buchungen zählen schon. Prüfe Konto, Betrag und Beleg. Am besten prüft jemand anderes als die Person, die gebucht hat. Eigene kannst du auch bestätigen, dort steht dann „selbst geprüft“.</p>
      <div className="toolbar">
        <button className="primary" disabled={!gewaehlt.length || laeuft} onClick={() => pruefen(gewaehlt)}>{gewaehlt.length ? `${gewaehlt.length} als geprüft bestätigen` : 'Als geprüft bestätigen'}</button>
        {andere.length > 0 && <button onClick={() => setAuswahl(Object.fromEntries(andere.map((b) => [b.id, true])))}>Alle von anderen auswählen ({andere.length})</button>}
        {gewaehlt.length > 0 && <button onClick={() => setAuswahl({})}>Auswahl aufheben</button>}
      </div>
      <ul className="zu-pruefen">
        {props.rows.map((b) => (
          <li key={b.id} data-ziel={`buchung:${b.id}`}>
            <input type="checkbox" aria-label={`${b.text ?? 'Buchung'} vom ${datum(b.datum)} auswählen`} checked={!!auswahl[b.id]} onChange={(e) => setAuswahl({ ...auswahl, [b.id]: e.target.checked })} />
            <div className="inhalt">
              <div className="kopf"><b>{b.text || 'ohne Text'}</b><b className="num">{betrag(b.betrag_ct)} €</b></div>
              <div className="klein hinweis">{datum(b.datum)} · {b.journal_nr}{b.erfasst_name ? ` · gebucht von ${b.eigene ? 'dir' : b.erfasst_name}` : ''}{b.art === 'bank' ? ' · vom Kontoauszug' : ''}
                {' · '}{b.dok_id ? <L zu={{ dokument: b.dok_id, datei: b.dok_datei }}>Beleg {b.beleg ?? ''} öffnen</L> : b.beleg ? `Beleg ${b.beleg} (nicht abgelegt)` : 'kein Beleg'}</div>
              {b.teile.map((t: Row) => (
                <div key={t.id} className="klein">{t.soll_nr} {t.soll_bez} <span className="hinweis">an</span> {t.haben_nr} {t.haben_bez}{b.teile.length > 1 ? `: ${betrag(t.betrag_ct)} €` : ''}{t.einheit_bez ? ` · ${t.einheit_bez}` : ''}</div>
              ))}
            </div>
            <div className="knoepfe">
              <button disabled={laeuft} onClick={() => pruefen([b])}>Geprüft</button>
              <button disabled={laeuft} onClick={() => stornieren(b)}>Storno</button>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
