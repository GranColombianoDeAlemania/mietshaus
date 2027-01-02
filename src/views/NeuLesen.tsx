// „Alles neu lesen“ (db: neulesen.cjs): reads the papers of the inbox and the archive once more in the background, and
// shows for filed ones what is missing or was read differently. Nothing filed changes without a click (E-48).
import { useEffect, useState } from 'react';
import { call, datum, euro, fehler, zahl, type Row } from '../api';
import { bestaetigen } from '../frage';
import { Dialog } from '../ui';
import { useLoad } from '../useLoad';
import { DokumentDialog } from './Archiv';

const wert = (feld: string, x: string | number | null) => (x == null ? '–' : feld === 'betrag_ct' ? euro(Number(x)) : feld === 'datum' || feld === 'faellig' ? datum(String(x)) : String(x));
const unterlagen = (n: number) => `${zahl(n)} ${n === 1 ? 'Unterlage' : 'Unterlagen'}`;
const ZEILEN = 100;

// Rough, from the pace so far; nothing in the first minute.
function rest(s: Row) {
  const fertig = s.gesamt - s.offen, seit = Date.now() - Date.parse(s.gestartet);
  if (fertig < 5 || seit < 60_000) return '';
  const min = Math.ceil((seit / fertig) * s.offen / 60_000);
  return min < 60 ? `, noch etwa ${min} ${min === 1 ? 'Minute' : 'Minuten'}` : `, noch etwa ${zahl(Math.round(min / 60))} ${Math.round(min / 60) === 1 ? 'Stunde' : 'Stunden'}`;
}

export function NeuLesen(props: { onClose: () => void }) {
  const [s, ladeStand] = useLoad<Row>(() => call('neuLesenStand'), []);
  const [funde, ladeFunde] = useLoad<Row[]>(() => call('neuLesenFunde'), []);
  const [was, setWas] = useState({ postfach: true, abgelegt: true });
  const [offen, setOffen] = useState<Row | null>(null);
  const [arbeitet, setArbeitet] = useState(false);
  const laeuft = (s?.offen ?? 0) > 0;
  useEffect(() => {
    if (!laeuft) return;
    const t = setInterval(ladeStand, 3000);
    return () => { clearInterval(t); ladeFunde(); };
  }, [laeuft, ladeStand, ladeFunde]);
  const tun = async (f: () => Promise<unknown>) => { setArbeitet(true); try { await f(); } catch (e) { fehler(e); } setArbeitet(false); ladeStand(); ladeFunde(); };
  const anzahl = (was.postfach ? s?.postfach ?? 0 : 0) + (was.abgelegt ? s?.abgelegt ?? 0 : 0);
  // Taken over together: only what was empty and is beyond doubt.
  const klar = (funde ?? []).filter((x) => x.alt == null && !x.grund);
  const alleKlaren = async () => {
    if (await bestaetigen(`${klar.length} fehlende Angaben eintragen? Es werden nur leere Felder gefüllt, nichts wird überschrieben.`, { ja: 'Eintragen' }))
      await tun(() => call('neuLesenUebernehmen', klar.map((x) => ({ id: x.id, feld: x.feld }))));
  };
  return (
    <Dialog titel="Alles neu lesen" onClose={props.onClose} breit>
      <p className="klein hinweis">Mietshaus liest deine Unterlagen noch einmal mit der aktuellen Erkennung, auch Word und Excel (neue und alte Dateien). Im Postfach frischt es auf, was es selbst eingetragen hatte. Bei abgelegten zeigt es dir hier, was fehlt oder anders gelesen wurde. Was du selbst eingetragen hast, bleibt.</p>
      {s && !laeuft && (
        <div className="neulesen-start">
          <label className="check"><input type="checkbox" checked={was.postfach} onChange={(e) => setWas({ ...was, postfach: e.target.checked })} /> Postfach ({zahl(s.postfach)})</label>
          <label className="check"><input type="checkbox" checked={was.abgelegt} onChange={(e) => setWas({ ...was, abgelegt: e.target.checked })} /> Abgelegte ({zahl(s.abgelegt)})</label>
          <button className="primary" disabled={!anzahl || arbeitet} onClick={() => tun(() => call('neuLesenStarten', was))}>{anzahl ? `${unterlagen(anzahl)} neu lesen` : 'Nichts zu lesen'}</button>
        </div>
      )}
      {s && laeuft && (
        <div className="neulesen-start">
          <progress max={s.gesamt} value={s.gesamt - s.offen} aria-label="Fortschritt" />
          <span role="status">{zahl(s.gesamt - s.offen)} von {zahl(s.gesamt)} gelesen{rest(s)}</span>
          <button disabled={arbeitet} onClick={() => tun(() => call('neuLesenAnhalten'))}>Anhalten</button>
        </div>
      )}
      {laeuft && <p className="klein hinweis">Du kannst das Fenster schließen und weiterarbeiten. Neue Post wird zuerst gelesen. Am Ende kommt eine Mitteilung.</p>}
      {s && !laeuft && s.gestartet && <p role="status">{s.angehalten ? 'Zuletzt angehalten.' : `Zuletzt am ${datum(s.gestartet.slice(0, 10))}: ${unterlagen(s.gesamt)} gelesen.`}{s.geaendert ? ` Im Postfach ${s.geaendert === 1 ? 'hat sich eine Unterlage' : `haben sich ${unterlagen(s.geaendert)}`} geändert.` : ''}{funde?.length ? '' : ' Bei den abgelegten gibt es nichts anzusehen.'}</p>}
      {!!funde?.length && <>
        <div className="toolbar"><h3>{funde.length === 1 ? 'Eine Angabe' : `${zahl(funde.length)} Angaben`} zum Ansehen</h3><span className="spacer" />
          {klar.length > 1 && <button disabled={arbeitet} onClick={alleKlaren}>{zahl(klar.length)} fehlende eintragen…</button>}</div>
        <table className="liste">
          <thead><tr><th>Unterlage, Angabe</th><th>Eingetragen</th><th>Jetzt gelesen</th><th /></tr></thead>
          <tbody>
            {funde.slice(0, ZEILEN).map((x) => (
              <tr key={`${x.id}${x.feld}`}>
                <td><button className="link links" onClick={() => setOffen(x)}><b>{x.titel}</b></button><div className="klein hinweis"><b>{x.name}</b>{[x.objekt, x.gebucht && 'gebucht'].filter(Boolean).map((t) => ` · ${t}`).join('')}</div></td>
                <td>{wert(x.feld, x.alt)}</td>
                <td><b>{wert(x.feld, x.neu)}</b>{x.grund && <div className="klein hinweis">Bitte prüfen: {x.grund}</div>}{x.nur_ansehen && <div className="klein hinweis">Schon gebucht: bitte die Buchung prüfen.</div>}</td>
                <td><div className="buttons eng">
                  {!x.nur_ansehen && <button disabled={arbeitet} onClick={() => tun(() => call('neuLesenUebernehmen', [{ id: x.id, feld: x.feld }]))}>Übernehmen</button>}
                  <button disabled={arbeitet} onClick={() => tun(() => call('neuLesenBleibt', x.id, x.feld))}>Bleibt so</button>
                </div></td>
              </tr>
            ))}
          </tbody>
        </table>
        {funde.length > ZEILEN && <p className="klein hinweis">Die ersten {ZEILEN}. Weitere erscheinen, sobald du diese erledigt hast.</p>}
      </>}
      {!!s?.fehler?.length && (
        <details className="klein"><summary>{unterlagen(s.fehler.length)} ließen sich nicht neu lesen</summary>
          <ul>{s.fehler.map((x: Row) => <li key={x.id}><button className="link links" onClick={() => setOffen(x)}>{x.titel}</button>: {x.meldung}</li>)}</ul></details>
      )}
      {offen && <DokumentDialog id={offen.id} datei={offen.datei} onClose={() => { setOffen(null); ladeFunde(); }} />}
    </Dialog>
  );
}
