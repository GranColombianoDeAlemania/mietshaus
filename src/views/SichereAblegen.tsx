// „Sichere ablegen“ (db: sammelablage.cjs): papers of the inbox whose kind and house are beyond doubt, by house. What needs
// a look at a value is shown but not ticked. Nothing is filed without the click (E-49).
import { useEffect, useState } from 'react';
import { call, datum, euro, fehler, zahl, type Row } from '../api';
import { hinweis } from '../frage';
import { Dialog } from '../ui';
import { DokumentDialog } from './Archiv';

const unterlagen = (n: number) => `${zahl(n)} ${n === 1 ? 'Unterlage' : 'Unterlagen'}`;
const STUECK = 50;

export function SichereAblegen(props: { onClose: () => void }) {
  const [zeilen, setZeilen] = useState<Row[]>([]);
  const [geprueft, setGeprueft] = useState(0);
  const [fertig, setFertig] = useState(false);
  const [wahl, setWahl] = useState<Record<number, boolean>>({});
  const [zu, setZu] = useState<Record<number, boolean>>({});
  const [offen, setOffen] = useState<Row | null>(null);
  const [lauf, setLauf] = useState<{ n: number; von: number } | null>(null);
  useEffect(() => {
    let da = true;
    (async () => {
      try {
        for (let nach: number | null = 0; da && nach != null;) {
          const r: Row = await call<Row>('sichereAblagen', nach);
          if (!da) return;
          setZeilen((z) => [...z, ...r.zeilen]); setGeprueft((n) => n + r.geprueft);
          setWahl((w) => ({ ...w, ...Object.fromEntries(r.zeilen.map((x: Row) => [x.id, !x.pruefen.length])) }));
          nach = r.weiter;
        }
      } catch (e) { fehler(e); }
      if (da) setFertig(true);
    })();
    return () => { da = false; };
  }, []);
  const haeuser = [...new Map(zeilen.map((x) => [x.objekt_id as number, x.objekt as string]))].sort((a, b) => a[1].localeCompare(b[1], 'de'));
  const gewaehlt = zeilen.filter((x) => wahl[x.id]);
  const ablegen = async () => {
    const auftrag = gewaehlt.map((x) => ({ id: x.id, typ: x.typ, objekt_id: x.objekt_id })), weg: Row[] = [];
    let n = 0;
    setLauf({ n: 0, von: auftrag.length });
    try {
      // In small steps: a long list must not keep the server from everyone else.
      for (let i = 0; i < auftrag.length; i += STUECK) {
        const r = await call<Row>('sichereAblegen', auftrag.slice(i, i + STUECK));
        n += r.abgelegt.length; weg.push(...r.uebersprungen);
        const erledigt = new Set([...r.abgelegt, ...r.uebersprungen.map((x: Row) => x.id)]);
        setZeilen((z) => z.filter((x) => !erledigt.has(x.id)));
        setLauf({ n: Math.min(i + STUECK, auftrag.length), von: auftrag.length });
      }
      await hinweis(`${unterlagen(n)} abgelegt.${weg.length ? `\n\nIm Postfach geblieben:\n${weg.slice(0, 20).map((x) => `• ${x.titel ?? 'Unterlage'}: ${x.grund}`).join('\n')}${weg.length > 20 ? `\n… und ${zahl(weg.length - 20)} weitere` : ''}` : ''}`, 'Erledigt');
    } catch (e) { fehler(e); }
    setLauf(null);
    window.dispatchEvent(new Event('hv-daten'));
  };
  // Looked at (and perhaps corrected or filed) by itself: it leaves this list unless it is still as shown.
  const zurueck = async () => {
    const x = offen!;
    setOffen(null);
    const d = await call<Row>('dokument', x.id).catch(() => null);
    if (d?.status !== 'postfach' || d.typ !== x.typ || d.objekt_id !== x.objekt_id) setZeilen((z) => z.filter((y) => y.id !== x.id));
  };
  return (
    <Dialog titel="Sichere ablegen" onClose={props.onClose} breit klasse="sicher-fenster" aktionen={
      <button className="primary" disabled={!gewaehlt.length || !!lauf} onClick={ablegen}>{lauf ? `${zahl(lauf.n)} von ${zahl(lauf.von)} …` : gewaehlt.length ? `${unterlagen(gewaehlt.length)} ablegen` : 'Nichts ausgewählt'}</button>}>
      <p className="klein hinweis">Hier stehen nur Unterlagen, bei denen Art und Haus eindeutig sind. Sieh die Liste durch und nimm Häkchen weg, wo etwas nicht stimmt. Alles andere und Duplikate bleiben im Postfach. Rechnungen stehen danach unter „Rechnungen“ als offen, gebucht wird nichts.</p>
      <p role="status">{fertig ? `${unterlagen(geprueft)} mit Haus und Art geprüft, ${zeilen.length ? `${zahl(zeilen.length)} eindeutig` : 'keine davon eindeutig'}.` : `Prüft … ${zahl(geprueft)} Unterlagen, ${zahl(zeilen.length)} eindeutig.`}</p>
      {haeuser.map(([id, name]) => {
        const hier = zeilen.filter((x) => x.objekt_id === id), an = hier.filter((x) => wahl[x.id]).length;
        return (
          <details key={id} className="sicher-haus" open={!zu[id]} onToggle={(e) => { const o = e.currentTarget.open; setZu((z) => ({ ...z, [id]: !o })); }}>
            <summary><b>{name}</b> <span className="hinweis">{zahl(an)} von {zahl(hier.length)} ausgewählt</span></summary>
            {!zu[id] && <>
              <label className="check"><input type="checkbox" checked={an === hier.length} ref={(x) => { if (x) x.indeterminate = an > 0 && an < hier.length; }}
                onChange={(e) => setWahl((w) => ({ ...w, ...Object.fromEntries(hier.map((x) => [x.id, e.target.checked])) }))} /> Alle bei {name}</label>
              <ul className="sicher-liste">
                {hier.map((x) => (
                  <li key={x.id}>
                    <input type="checkbox" aria-label={`${x.titel} auswählen`} checked={!!wahl[x.id]} onChange={(e) => setWahl((w) => ({ ...w, [x.id]: e.target.checked }))} />
                    <div>
                      <button className="link links" onClick={() => setOffen(x)}><b>{x.titel}</b></button>
                      <div className="klein">{[x.typ, x.absender, x.betrag_ct != null && euro(x.betrag_ct), x.datum && datum(x.datum)].filter(Boolean).join(' · ')}</div>
                      <div className="klein hinweis">{x.grund}</div>
                      {!!x.pruefen.length && <div className="klein fehlertext">Bitte prüfen: {x.pruefen.join(', ')}</div>}
                    </div>
                  </li>
                ))}
              </ul>
            </>}
          </details>
        );
      })}
      {offen && <DokumentDialog id={offen.id} datei={offen.datei} onClose={zurueck} />}
    </Dialog>
  );
}
