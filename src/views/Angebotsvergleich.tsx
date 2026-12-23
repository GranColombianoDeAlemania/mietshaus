// Quotes of a project side by side (E-24): one table per step (or same title), the cheapest first. Accepting one makes the
// order. The comparison prints as a page for the owners.
import { betrag, call, datum, euro, fehler, zahl, type Row } from '../api';
import { bestaetigen } from '../frage';
import { alsPdf, bericht, esc, tabelle } from '../dokument';

const abstand = (x: Row) => (x.abstand_ct ? `+${euro(x.abstand_ct)} (${zahl(x.abstand_prozent)} %)` : 'günstigstes');

export function Angebotsvergleich(props: { projekt: Row; onBeleg: (d: Row) => void; onBearbeiten: (x: Row) => void; reload: () => void }) {
  const gruppen: Row[] = props.projekt.angebotsvergleich ?? [];
  if (!gruppen.length) return null;

  async function annehmen(g: Row, x: Row) {
    const andere = g.angebote.filter((y: Row) => y.id !== x.id && y.status === 'offen').map((y: Row) => `${y.firma || y.titel} (${euro(y.betrag_ct)})`);
    if (!await bestaetigen(`Angebot von ${x.firma || x.titel} über ${euro(x.betrag_ct)} annehmen? Daraus wird ein Auftrag im Projekt.`
      + (andere.length ? ` Abgelehnt werden: ${andere.join(', ')}.` : '') + ' Die Firmen werden dadurch nicht benachrichtigt.')) return;
    try { await call('angebotAnnehmen', x.id); props.reload(); } catch (e) { fehler(e); }
  }

  const drucken = () => alsPdf([bericht(`Angebotsvergleich ${props.projekt.titel}`, [props.projekt.objekt, 'Beträge brutto'].filter(Boolean).join(' · '),
    gruppen.map((g) => `<h2>${esc(g.titel)}</h2>${tabelle(['Firma', 'Angebot', 'vom', '#rBetrag', '#rAbstand', 'Anmerkung', 'Stand'],
      g.angebote.map((x: Row) => [esc(x.firma ?? '–'), esc(x.titel), datum(x.datum), `#r${euro(x.betrag_ct)}`, `#r${abstand(x)}`, esc(x.notiz ?? ''), esc(x.status)]))}`).join('')
      + '<p class="klein">Verglichen sind nur die Preise. Ob die Leistungen gleich sind, zeigen die Angebote selbst.</p>')], `Angebotsvergleich ${props.projekt.titel}`);

  return (
    <div className="panel angebotsvergleich">
      <div className="panelkopf"><h3>Angebote vergleichen</h3><button onClick={drucken}>Vergleich als PDF</button></div>
      <p className="hinweis klein">Zusammen stehen Angebote mit derselben Aufgabe, ohne Aufgabe die mit gleicher Bezeichnung. Verglichen wird nur der Preis, nicht der Umfang der Leistung.</p>
      {gruppen.map((g) => (
        <div key={g.schluessel}>
          <h4>{g.titel}</h4>
          <div className="scroll-x">
            <table>
              <thead><tr><th>Firma</th><th className="num">Betrag</th><th className="num">Abstand</th><th>Vom</th><th>Anmerkung</th><th>Stand</th><th /></tr></thead>
              <tbody>
                {g.angebote.map((x: Row) => (
                  <tr key={x.id} className={x.status === 'abgelehnt' ? 'inaktiv' : ''} onDoubleClick={() => props.onBearbeiten(x)}>
                    <td>{x.firma || '–'}<div className="klein hinweis">{x.titel}</div></td>
                    <td className="num"><b>{betrag(x.betrag_ct)}</b></td>
                    <td className="num">{x.abstand_ct ? abstand(x) : g.angebote.length > 1 ? <span className="chip gruen">günstigstes</span> : '–'}</td>
                    <td>{datum(x.datum)}</td><td className="klein">{x.notiz}</td><td>{x.status}</td>
                    <td className="aktionen">
                      {x.dokument_id && <button onClick={() => props.onBeleg({ id: x.dokument_id, datei: x.datei })}>Beleg</button>}
                      {!g.angenommen && <button onClick={() => annehmen(g, x)}>Annehmen</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
}
