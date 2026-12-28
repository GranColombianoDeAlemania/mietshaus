// One proposal of Claude's beside its paper (E-42): the original on one side, on the other every value with the page it
// stands on. Pointing at a value marks its place, clicking brings it into view; what is not found there is said.
import { useEffect, useState } from 'react';
import * as I from 'lucide-react';
import { call, type Row } from '../api';
import { DokLink } from '../DokLink';
import type { Fundstelle } from '../fundstelle';
import { L, type Ziel } from '../navi';
import { Original } from '../Original';
import { useLoad } from '../useLoad';

type Wert = { feld: string; name: string; gruppe: string | null; wert: string; bisher?: string | null; stand: 'gefunden' | 'teilweise' | 'fehlt' | 'frei'; dokument_id?: number; stelle?: Fundstelle };
type Vergleich = { werte: Wert[]; ziel: Ziel | null; zielname: string | null; ergaenzt: boolean; dokumente: Row[] };
type Start = { seite: number; drehung: number };
type Props = {
  v: Row; titel: string; nr: number; von: number; offen: boolean; laeuft: boolean; meldung: string;
  ersetzen: string[]; onErsetzen: (f: string[]) => void; onBlaettern: (schritt: number) => void; onZu: (id: number) => void;
  onVerwerfen: () => void; onUebernehmen: () => void; onClose: () => void;
};

export function VorschlagVergleich(props: Props) {
  const { v, offen } = props;
  const [g] = useLoad<Vergleich>(() => call('vorschlagVergleich', v.id), [v.id]);
  const [ansichten] = useLoad<Row[]>(() => call('vorschlagAnsichten', [v.id]), [v.id]);
  const a = ansichten?.find((x) => x.id === v.id), wartet: number[] = a?.wartet_auf ?? [];
  const [dokId, setDokId] = useState<number | null>(null);
  const [aktiv, setAktiv] = useState<{ i: number; stelle: Fundstelle } | null>(null);
  const [schwebt, setSchwebt] = useState<Fundstelle | null>(null);
  const [start, setStart] = useState<Start | null>(null);
  const [gross, setGross] = useState(false);
  const dok = g?.dokumente.find((d) => d.id === dokId) ?? g?.dokumente[0];
  const [d] = useLoad<Row | null>(async () => (dok ? call('dokument', dok.id) : null), [dok?.id]);
  useEffect(() => { document.querySelector<HTMLElement>('.vergleich h2')?.focus(); }, []);

  const zeigen = (w: Wert, i: number) => {
    if (!w.stelle) return;
    setStart(null); setSchwebt(null); setDokId(w.dokument_id!); setAktiv({ i, stelle: { ...w.stelle, holen: true } });
  };
  const seiteZeigen = (id: number, s: Start) => { setAktiv(null); setSchwebt(null); setDokId(id); setStart(s); };
  const args = JSON.parse(v.argumente);
  const mehrere = (g?.dokumente.length ?? 0) > 1;

  return (
    <div className="vergleich">
      <div className="toolbar">
        <button onClick={props.onClose}><I.ArrowLeft size={16} /> Zur Liste</button>
        <span className="spacer" />
        <button className="icon" aria-label="Voriger Vorschlag" disabled={props.nr <= 1} onClick={() => props.onBlaettern(-1)}><I.ChevronLeft size={16} /></button>
        <span className="klein">{props.nr} von {props.von}</span>
        <button className="icon" aria-label="Nächster Vorschlag" disabled={props.nr >= props.von} onClick={() => props.onBlaettern(1)}><I.ChevronRight size={16} /></button>
      </div>
      {props.meldung && <p className="meldung" role="status">{props.meldung}</p>}
      <div className={`postfach-detail${gross ? ' orig-gross' : ''}`}>
        {dok && d && d.id === dok.id ? <Original key={dok.id} datei={dok.datei} layout={d.layout} lesetext={d.text} marke={schwebt ?? aktiv?.stelle ?? null} start={start} gross={gross} onGross={setGross} />
          : <div className="vorschau original"><div className="orig-leer hinweis">{g && !dok ? 'Zu diesem Vorschlag hat Claude keine Unterlage genannt.' : 'Original wird geladen…'}</div></div>}
        <div className="dok-rechts panel">
          <div className="vergleich-inhalt">
            <h2 tabIndex={-1}>{props.titel} <span className="klein hinweis">Nr. {v.id}</span></h2>
            <p>{v.beschreibung}</p>
            {g?.ziel && <p className="klein">{g.ergaenzt ? 'Wird eingetragen bei' : 'Gehört zu'}: <L zu={g.ziel}>{g.zielname ?? 'Eintrag öffnen'}</L></p>}
            {mehrere && v.werkzeug !== 'seiten_ordnen' && <div className="vergleich-dateien" role="group" aria-label="Unterlagen">{g!.dokumente.map((x) => <button key={x.id} aria-pressed={x.id === dok?.id} onClick={() => seiteZeigen(x.id, { seite: 1, drehung: 0 })}>{x.titel}</button>)}</div>}
            {v.werkzeug === 'seiten_ordnen' && <SeitenFolge args={args} dokumente={g?.dokumente ?? []} aktiv={dok?.id === dokId ? start : null} dokId={dokId} onSeite={seiteZeigen} />}
            {!!g?.werte.length && <ul className="vergleich-werte">{g.werte.map((w, i) => (
              <li key={i}>
                {w.gruppe && w.gruppe !== g.werte[i - 1]?.gruppe && <h3>{w.gruppe}</h3>}
                {w.stelle ? (
                  <button type="button" className="vergleich-wert" aria-pressed={aktiv?.i === i} onClick={() => zeigen(w, i)}
                    onMouseEnter={() => setSchwebt(w.dokument_id === dok?.id ? w.stelle! : null)} onMouseLeave={() => setSchwebt(null)}><Zeile w={w} seiten={dok?.seiten} /></button>
                ) : <div className="vergleich-wert"><Zeile w={w} /></div>}
              </li>
            ))}</ul>}
            {offen && !!a?.abweichungen.length && <Abweichungen liste={a.abweichungen} gewaehlt={props.ersetzen} onChange={props.onErsetzen} />}
            {offen && a?.fehler && <p className="klein fehlertext">{a.fehler}</p>}
            {offen && wartet.length > 0 && <p className="klein hinweis">Baut auf {wartet.map((n, i) => <span key={n}>{i > 0 && ' und '}<button className="link" onClick={() => props.onZu(n)}>Nr. {n}</button></span>)} auf. Übernimm das zuerst.</p>}
            {dok && <p className="klein"><DokLink datei={dok.datei} titel={dok.titel}>Original einzeln öffnen</DokLink></p>}
          </div>
          {offen && <div className="buttons">
            <button onClick={props.onVerwerfen} disabled={props.laeuft}>Verwerfen</button>
            <button className="primary" onClick={props.onUebernehmen} disabled={props.laeuft || !a || wartet.length > 0}>{props.laeuft ? 'Übernimmt …' : 'Übernehmen'}</button>
          </div>}
        </div>
      </div>
    </div>
  );
}

function Zeile({ w, seiten }: { w: Wert; seiten?: number | null }) {
  const seite = w.stelle?.seite && (seiten ?? 1) > 1 ? `Seite ${w.stelle.seite}` : 'zeigen';
  return <>
    <span className="hinweis klein">{w.name}</span>
    <b>{w.wert}</b>
    <span className={`klein vergleich-stand ${w.stand}`}>
      {w.stand === 'gefunden' ? <><I.Check size={14} /> {seite}</> : w.stand === 'teilweise' ? <><I.CircleHelp size={14} /> ungenau, {seite}</>
        : w.stand === 'fehlt' ? <><I.TriangleAlert size={14} /> nicht gefunden, bitte nachsehen</> : 'Einordnung von Claude'}</span>
    {w.bisher !== undefined && <span className="klein hinweis vergleich-bisher">{w.bisher == null ? 'bisher leer' : w.bisher === w.wert ? 'steht schon so da' : `bisher: ${w.bisher}`}</span>}
  </>;
}

export function Abweichungen(props: { liste: Row[]; gewaehlt: string[]; onChange: (f: string[]) => void }) {
  return (
    <div className="hinweisbox vorschlag-abweichung">
      <p><b>Weicht von deinen Einträgen ab.</b> Dein Eintrag bleibt, wenn du nichts anhakst.</p>
      {props.liste.map((x) => (
        <label key={x.feld} className="check"><input type="checkbox" checked={props.gewaehlt.includes(x.feld)}
          onChange={(e) => props.onChange(e.target.checked ? [...props.gewaehlt, x.feld] : props.gewaehlt.filter((f) => f !== x.feld))} />
          <span>{x.name}: <b>{x.alt}</b> durch <b>{x.neu}</b> ersetzen</span></label>
      ))}
    </div>
  );
}

// The pages in their new order; each opens as it will lie in the new document.
function SeitenFolge(props: { args: Row; dokumente: Row[]; aktiv: Start | null; dokId: number | null; onSeite: (id: number, s: Start) => void }) {
  const seite = (s: Row, i: number) => {
    const d = props.dokumente.find((x) => x.id === s.dokument_id), nr = s.seite ?? 1, drehung = ((s.drehen ?? 0) + 360) % 360;
    return <li key={i}>{d ? <button type="button" className="link" aria-pressed={props.dokId === d.id && props.aktiv?.seite === nr} onClick={() => props.onSeite(d.id, { seite: nr, drehung })}>{d.titel}, Seite {nr}</button> : `Dokument ${s.dokument_id}, Seite ${nr}`}
      {drehung ? `, wird um ${drehung}° gedreht` : ''}{s.grund ? ` (${s.grund})` : ''}</li>;
  };
  return (
    <div className="vergleich-seiten">
      {props.args.ergebnisse.map((e: Row, i: number) => <div key={i}><b>{e.titel}</b><ol>{e.seiten.map(seite)}</ol></div>)}
      {!!props.args.weglassen?.length && <div><b>Weggelassen</b><ul>{props.args.weglassen.map(seite)}</ul></div>}
      <p className="klein hinweis">Beim Übernehmen entstehen die neuen Dokumente. Die alten Dateien kommen in den Papierkorb.</p>
    </div>
  );
}
