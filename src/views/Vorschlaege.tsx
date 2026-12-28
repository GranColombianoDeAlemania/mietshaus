// Claude's proposals (E-40, E-41): nothing takes effect before the user accepts it, each with the paper it comes from. What
// the user entered stays unless ticked. The last tab shows what each house still lacks.
import { useState } from 'react';
import { call, fehler, type Row } from '../api';
import { CLAUDE_AUFTRAG } from '../claudeAuftrag';
import { DokLink } from '../DokLink';
import { L } from '../navi';
import { seitenplanUebernehmen } from '../seitenbau';
import { useLoad } from '../useLoad';
import { Tabs, falten } from '../ui';
import { FehltNoch } from './FehltNoch';
import { Abweichungen, VorschlagVergleich } from './VorschlagVergleich';

const WERKZEUG: Record<string, string> = {
  rechnung_buchen: 'Rechnung buchen', buchen: 'Buchung', person_anlegen: 'Neue Person', person_aendern: 'Person ergänzen', mietvertrag_anlegen: 'Neuer Mietvertrag', mietvertrag_ergaenzen: 'Mietvertrag ergänzen',
  eigentum_anlegen: 'Neues Eigentum', eigentum_ergaenzen: 'Eigentum ergänzen', vertrag_beenden: 'Vertragsende', weg_kosten_uebernehmen: 'WEG-Kosten umbuchen', dokument_ablegen: 'Dokument ablegen', dokument_loeschen: 'In den Papierkorb',
  seiten_ordnen: 'Seiten ordnen', objekt_anlegen: 'Neues Haus', haus_ergaenzen: 'Haus ergänzen', einheit_anlegen: 'Neue Einheit', einheit_ergaenzen: 'Einheit ergänzen', versicherung_anlegen: 'Versicherung', darlehen_anlegen: 'Darlehen',
  zaehler_anlegen: 'Neuer Zähler', zaehlerstand_erfassen: 'Zählerstand', vorgang_anlegen: 'Aufgabe', termin_anlegen: 'Termin', projekt_posten_anlegen: 'Projektkosten', projekt_aufgabe_anlegen: 'Projektaufgabe',
};
const JE_SEITE = 25;
const zeit = (iso: string | null) => (iso ? new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : '');
type Status = 'offen' | 'uebernommen' | 'verworfen';

export function Vorschlaege() {
  const [tab, setTab] = useState<Status | 'luecken'>('offen');
  return (
    <section>
      <div className="toolbar"><h1>Vorschläge von Claude</h1>
        <Tabs value={tab} onChange={setTab} tabs={[['offen', 'Offen'], ['uebernommen', 'Übernommen'], ['verworfen', 'Verworfen'], ['luecken', 'Was noch fehlt']]} />
      </div>
      {tab === 'luecken' ? <Vollstaendigkeit /> : <Liste key={tab} status={tab} />}
    </section>
  );
}

function Liste({ status }: { status: Status }) {
  const [alle, reload] = useLoad<Row[]>(() => call('vorschlaege', status), [status]);
  const [zeigen, setZeigen] = useState(JE_SEITE);
  // A first pass over a full inbox leaves well over a thousand proposals: filtered by kind, searched by house or name.
  const [art, setArt] = useState('');
  const [suche, setSuche] = useState('');
  const worte = falten(suche).split(/\s+/).filter(Boolean);
  const passend = alle?.filter((v) => (!art || v.werkzeug === art) && worte.every((w) => falten(`${v.id} ${v.beschreibung}`).includes(w)));
  const arten = [...new Set((alle ?? []).map((v) => v.werkzeug as string))].map((w) => [w, alle!.filter((v) => v.werkzeug === w).length] as const);
  // Open ones oldest first: a house comes before the contracts in it.
  const reihe = passend && (status === 'offen' ? [...passend].reverse() : passend);
  const liste = reihe?.slice(0, zeigen);
  const [vergleich, setVergleich] = useState<number | null>(null);
  const [ansichten, ansichtenNeu] = useLoad<Row[]>(async () => (liste?.length ? call('vorschlagAnsichten', liste.map((v) => v.id)) : []), [liste?.map((v) => v.id).join()]);
  const [gewaehlt, setGewaehlt] = useState<Set<number>>(new Set());
  const [ersetzen, setErsetzen] = useState<Record<number, string[]>>({});
  const [meldung, setMeldung] = useState('');
  const [laeuft, setLaeuft] = useState<number | null>(null);
  const offen = status === 'offen';
  const ansicht = (id: number) => ansichten?.find((a) => a.id === id);
  const auswahl = liste?.filter((v) => gewaehlt.has(v.id)) ?? [];
  const waehlen = (id: number) => setGewaehlt((g) => { const n = new Set(g); if (!n.delete(id)) n.add(id); return n; });
  const neu = () => { reload(); ansichtenNeu(); };

  const uebernehmen = async (vs: Row[]) => {
    let n = 0, letztes = '', gut = false;
    try {
      for (const v of vs) {
        setLaeuft(v.id);
        letztes = v.werkzeug === 'seiten_ordnen' ? await seitenplanUebernehmen(v.id) : await call('vorschlagUebernehmen', v.id, { ersetzen: ersetzen[v.id] ?? [] });
        n++;
        setGewaehlt((g) => { const x = new Set(g); x.delete(v.id); return x; });
      }
      gut = true;
    } catch (e) { fehler(e); } finally {
      setLaeuft(null);
      if (n) setMeldung(n === 1 ? `Übernommen: ${letztes}` : `${n} Vorschläge übernommen.`);
      neu();
    }
    return gut;
  };
  const verwerfen = async (v: Row) => {
    setLaeuft(v.id);
    try { await call('vorschlagVerwerfen', v.id); setMeldung(`Vorschlag ${v.id} verworfen.`); neu(); return true; } catch (e) { fehler(e); return false; } finally { setLaeuft(null); }
  };
  // Beside the original one proposal follows the other; after the last one the list comes back.
  const stelle = reihe?.findIndex((v) => v.id === vergleich) ?? -1, offenes = stelle >= 0 ? reihe![stelle] : null;
  const danach = async (tun: Promise<boolean>) => {
    const weiter = reihe?.[stelle + 1]?.id ?? reihe?.[stelle - 1]?.id ?? null;
    if (await tun) setVergleich(weiter);
  };
  if (offenes) return (
    <VorschlagVergleich key={offenes.id} v={offenes} titel={WERKZEUG[offenes.werkzeug] ?? offenes.werkzeug} nr={stelle + 1} von={reihe!.length} offen={offen} laeuft={laeuft != null} meldung={meldung}
      ersetzen={ersetzen[offenes.id] ?? []} onErsetzen={(f) => setErsetzen({ ...ersetzen, [offenes.id]: f })} onClose={() => { setVergleich(null); setMeldung(''); }}
      onBlaettern={(n) => { setMeldung(''); setVergleich(reihe![stelle + n].id); }} onZu={(id) => { setArt(''); setSuche(''); setVergleich(id); }}
      onVerwerfen={() => danach(verwerfen(offenes))} onUebernehmen={() => danach(uebernehmen([offenes]))} />
  );
  return <>
    {offen && <p className="hinweis">Nichts davon gilt, bevor du es übernimmst. Was du selbst eingetragen hast, bleibt stehen; Abweichungen siehst du am Vorschlag. Übernommenes lässt sich im Änderungsprotokoll zurücknehmen.</p>}
    {offen && alle && <Auftrag offen={!alle.length} />}
    {meldung && <p className="meldung" role="status">{meldung}</p>}
    {liste && !liste.length && <div className="leerseite"><p>{art || suche ? 'Nichts passt zum Filter.' : offen ? 'Keine offenen Vorschläge.' : 'Keine Einträge.'}</p></div>}
    {(alle?.length ?? 0) > 10 && <div className="toolbar">
      <select aria-label="Art" value={art} onChange={(e) => { setArt(e.target.value); setGewaehlt(new Set()); }}><option value="">Alle Arten ({alle!.length})</option>{arten.map(([w, n]) => <option key={w} value={w}>{WERKZEUG[w] ?? w} ({n})</option>)}</select>
      <input className="suche" aria-label="Vorschläge durchsuchen" placeholder="Haus, Name oder Nummer suchen…" value={suche} onChange={(e) => { setSuche(e.target.value); setGewaehlt(new Set()); }} />
    </div>}
    {offen && !!liste?.length && <div className="toolbar vorschlag-auswahl">
      <label className="check"><input type="checkbox" checked={auswahl.length === liste.length} onChange={(e) => setGewaehlt(new Set(e.target.checked ? liste.map((v) => v.id) : []))} /> Alle {liste.length} gezeigten auswählen</label>
      <span className="spacer" />
      <button className="primary" disabled={!auswahl.length || laeuft != null} onClick={() => uebernehmen(auswahl)}>{laeuft != null && auswahl.length > 1 ? `Übernimmt Nr. ${laeuft} …` : `Ausgewählte übernehmen (${auswahl.length})`}</button>
    </div>}
    <ul className="vorschlagliste">
      {liste?.map((v) => {
        const a = ansicht(v.id), wartet: number[] = a?.wartet_auf ?? [], args = JSON.parse(v.argumente);
        return (
          <li key={v.id} className="panel" data-ziel={`vorschlag:${v.id}`}>
            <div className="kz-zeile">
              {offen ? <label className="check"><input type="checkbox" checked={gewaehlt.has(v.id)} onChange={() => waehlen(v.id)} /> <b>{WERKZEUG[v.werkzeug] ?? v.werkzeug}</b></label> : <b>{WERKZEUG[v.werkzeug] ?? v.werkzeug}</b>}
              <span className="klein hinweis">Nr. {v.id} · {zeit(v.erstellt)}</span></div>
            <p>{v.beschreibung}</p>
            {!!a?.dokumente.length && v.werkzeug !== 'seiten_ordnen' && <p className="klein vorschlag-belege"><span className="hinweis">Unterlage:</span> {a.dokumente.map((d: Row) => <DokLink key={d.id} datei={d.datei} titel={d.titel} />)}</p>}
            {v.werkzeug === 'seiten_ordnen' && <Seiten args={args} dokumente={a?.dokumente ?? []} />}
            {offen && !!a?.abweichungen.length && <Abweichungen liste={a.abweichungen} gewaehlt={ersetzen[v.id] ?? []} onChange={(f) => setErsetzen({ ...ersetzen, [v.id]: f })} />}
            {offen && a?.fehler && <p className="klein fehlertext">{a.fehler}</p>}
            {offen && wartet.length > 0 && <p className="klein hinweis">Baut auf Nr. {wartet.join(' und Nr. ')} auf. Übernimm das zuerst oder wähle beides aus.</p>}
            {v.ergebnis && <p className="klein hinweis">{v.ergebnis} ({zeit(v.erledigt)})</p>}
            {!offen && !!a?.dokumente.length && <div className="buttons"><button onClick={() => { setMeldung(''); setVergleich(v.id); }}>Mit Original vergleichen</button></div>}
            <details className="klein"><summary className="hinweis">Alle Angaben</summary><Angaben x={args} /></details>
            {offen && (
              <div className="buttons">
                {!!a?.dokumente.length && <button onClick={() => { setMeldung(''); setVergleich(v.id); }} disabled={laeuft != null}>Mit Original vergleichen</button>}
                <button onClick={() => verwerfen(v)} disabled={laeuft != null}>Verwerfen</button>
                <button className="primary" onClick={() => uebernehmen([v])} disabled={laeuft != null || wartet.length > 0}>{laeuft === v.id ? 'Übernimmt …' : 'Übernehmen'}</button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
    {!!passend && passend.length > zeigen && <div className="buttons"><button onClick={() => setZeigen(zeigen + JE_SEITE)}>Weitere zeigen ({passend.length - zeigen})</button></div>}
  </>;
}

// What to tell Claude: copied into a new chat, any number of times – each one goes on where the last one stopped.
function Auftrag({ offen }: { offen: boolean }) {
  const [kopiert, setKopiert] = useState(false);
  return (
    <details className="panel vorschlag-auftrag" open={offen}><summary><b>Claude das Postfach abarbeiten lassen</b></summary>
      <p className="hinweis">Diesen Text in einen neuen Chat in Claude einfügen. Bei vielen Dokumenten mehrmals: Ein neuer Chat macht dort weiter, wo der letzte aufgehört hat.</p>
      <textarea readOnly rows={8} aria-label="Text für Claude" value={CLAUDE_AUFTRAG} onFocus={(e) => e.target.select()} />
      <div className="buttons"><button onClick={() => navigator.clipboard.writeText(CLAUDE_AUFTRAG).then(() => setKopiert(true), fehler)}>{kopiert ? 'Kopiert' : 'Text kopieren'}</button></div>
    </details>
  );
}

// Which page goes where; every page opens its file, so the order can be checked.
function Seiten({ args, dokumente }: { args: Row; dokumente: Row[] }) {
  const seite = (s: Row, i: number) => {
    const d = dokumente.find((x) => x.id === s.dokument_id);
    return <li key={i}>{d ? <DokLink datei={d.datei} titel={d.titel} /> : `Dokument ${s.dokument_id}`}{(d?.seiten ?? 1) > 1 || s.seite > 1 ? `, Seite ${s.seite ?? 1}` : ''}{s.drehen ? `, um ${s.drehen}° gedreht` : ''}{s.grund ? ` (${s.grund})` : ''}</li>;
  };
  return (
    <div className="vorschlag-seiten klein">
      {args.ergebnisse.map((e: Row, i: number) => <div key={i}><b>{e.titel}</b><ol>{e.seiten.map(seite)}</ol></div>)}
      {!!args.weglassen?.length && <div><b>Weggelassen</b><ul>{args.weglassen.map(seite)}</ul></div>}
      <p className="hinweis">Beim Übernehmen entstehen die neuen Dokumente. Die alten Dateien kommen in den Papierkorb.</p>
    </div>
  );
}

const feldname = (k: string) => { const t = k.replace(/_(eur|id|ids)$/, '').replace(/_/g, ' '); return t[0].toUpperCase() + t.slice(1); };
function Angaben({ x }: { x: unknown }) {
  if (Array.isArray(x)) return <>{x.map((y, i) => <div key={i}><Angaben x={y} /></div>)}</>;
  if (x && typeof x === 'object') return <dl className="vorschlag-angaben">{Object.entries(x).filter(([, v]) => v != null).map(([k, v]) => <div key={k}><dt>{feldname(k)}</dt><dd><Angaben x={v} /></dd></div>)}</dl>;
  return <>{typeof x === 'boolean' ? (x ? 'ja' : 'nein') : typeof x === 'number' ? String(x).replace('.', ',') : String(x)}</>;
}

function Vollstaendigkeit() {
  const [haeuser] = useLoad<Row[]>(() => call('vollstaendigkeit'), []);
  if (!haeuser) return null;
  return <>
    <p className="hinweis">Was je Haus noch fehlt und welche Unterlagen im Archiv liegen. Offene Vorschläge zählen erst, wenn du sie übernommen hast.</p>
    {!haeuser.length && <div className="leerseite"><p>Es gibt noch kein Haus.</p></div>}
    {haeuser.map((h) => (
      <div key={h.id ?? 'ohne'} className="vorschlag-haus">
        <h2>{h.id ? <L zu={{ seite: 'steckbrief', objektId: h.id }}>{h.bezeichnung}</L> : h.bezeichnung}</h2>
        {h.id && <p className="klein hinweis">{Object.keys(h.unterlagen).length ? `Im Archiv: ${Object.entries(h.unterlagen).map(([t, n]) => `${t} (${n})`).join(', ')}` : 'Noch keine Unterlagen im Archiv.'}</p>}
        {!!h.unvollstaendig.length && <ul className="klein">{h.unvollstaendig.map((d: Row) => <li key={d.id}><L zu={{ dokument: d.id }}>{d.titel}</L>: {/Unvollständig: (.*)/.exec(d.notiz)?.[1]}</li>)}</ul>}
        {h.id && <FehltNoch objektId={h.id} immer />}
      </div>
    ))}
  </>;
}
