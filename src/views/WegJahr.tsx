// The year of an owners' association (E-30): where it stands, the way of a statement or plan to its resolution and
// booking, the dispatch list per owner, and circular resolutions. The app files and notes; it sends nothing itself.
import { useEffect, useState } from 'react';
import * as I from 'lucide-react';
import { call, datum, euro, fehler, heute, zahl, type Row } from '../api';
import { Merkfeld } from '../Merkfeld';
import { useLoad } from '../useLoad';
import { Dialog } from '../ui';
import { FormDialog, type Field } from '../Form';
import { L, mitLinks, useNavi } from '../navi';
import { bestaetigen, hinweis } from '../frage';
import { ABSTIMMUNG, paketeAblegen, paketeDrucken, type SendungArt } from '../wegDocs';
import { AlsNaechstes, Punkt, STAND_WORT, Wer } from '../Ablauf';
import { aktionSetzen } from '../aktion';

const WEGE: [string, string][] = [['post', 'per Post'], ['email', 'per E-Mail'], ['hand', 'persönlich übergeben']];
const tun = async (tat: () => Promise<unknown>) => { try { await tat(); } catch (e) { fehler(e); } };

// Saves a statement or plan: a draft of the same period is updated; next to a fixed version a correction is made (E-30).
export async function wegSichern(objekt: Row, typ: 'weg' | 'wipl', von: string, bis: string, daten: Row, liste: Row[]): Promise<number | null> {
  const gleiche = liste.filter((g) => g.von === von && g.bis === bis && !g.ersetzt_durch);
  const da = gleiche.find((g) => g.gebucht && !g.storniert) ?? gleiche[0];
  const s = da ? await call<Row>('wegStand', da.id) : null;
  const ziel = !s ? { id: null, ersetzt_id: null } : s.korrektur_entwurf ? { id: s.korrektur_entwurf, ersetzt_id: s.id }
    : !s.fest ? { id: s.id, ersetzt_id: s.ersetzt_id ?? null } : { id: null, ersetzt_id: s.id };
  if (s?.fest && !s.korrektur_entwurf && !await bestaetigen(`Für diesen Zeitraum gibt es schon eine feste Fassung (${s.name}). Gespeichert wird eine Korrektur. Die alte Fassung bleibt lesbar. Gebucht wird erst nach einem neuen Beschluss.`, { titel: 'Als Korrektur speichern?', ja: 'Korrektur speichern' })) return null;
  return call<number>('wegSpeichern', objekt.id, { ...ziel, typ, von, bis, daten });
}

// Another page asks to open a saved statement or plan.
export const wegOeffnen = (navi: ReturnType<typeof useNavi>, objektId: number, typ: string, id: number) => {
  sessionStorage.setItem('wegOeffnen', String(id));
  navi.zu({ seite: typ === 'weg' ? 'wegabr' : 'wipl', objektId, modus: 'weg' });
};
export const wegOeffnenWunsch = () => { const id = Number(sessionStorage.getItem('wegOeffnen')); sessionStorage.removeItem('wegOeffnen'); return id || null; };

export const versammlungOeffnen = (navi: ReturnType<typeof useNavi>, objektId: number, id: number, schritt = 'tops') => {
  sessionStorage.setItem('versammlungOeffnen', JSON.stringify({ id, schritt }));
  navi.zu({ seite: 'versammlungen', objektId, modus: 'weg' });
  window.dispatchEvent(new Event('versammlungOeffnen'));
};

// The year in one line: statement, invitation, meeting, resolution, booking, minutes.
export function WegBlick(props: { objekt: Row; jahr: number; stand?: unknown; onJahr?: (jahr: number) => void }) {
  const [b] = useLoad<Row>(() => call('wegBlick', props.objekt.id, props.jahr), [props.objekt.id, props.jahr, props.stand]);
  const navi = useNavi();
  if (!b) return null;
  const oeffnen = (s: Row) => (s.ziel.seite === 'versammlungen' && b.versammlung_id
    ? versammlungOeffnen(navi, props.objekt.id, b.versammlung_id, { einladung: 'einladung', protokoll: 'protokoll', beschluss: 'abstimmung' }[s.key as string] ?? 'daten') : navi.zu(s.ziel));
  const dran = b.schritte.find((s: Row) => s.key === b.naechster);
  return (
    <nav className="wegblick" aria-label={`WEG-Jahr ${props.jahr}`}>
      <div className="wegblick-kopf"><b>WEG-Jahr {props.jahr}</b>
        {props.onJahr && <><button className="link" onClick={() => props.onJahr!(props.jahr - 1)}>← {props.jahr - 1}</button><button className="link" onClick={() => props.onJahr!(props.jahr + 1)}>{props.jahr + 1} →</button></>}</div>
      <ol>{b.schritte.map((s: Row) => (
        <li key={s.key} className={`${s.stand === 'entfällt' ? 'weg-entfaellt' : `weg-${s.stand}`}${b.naechster === s.key ? ' weg-dran' : ''}`}>
          <button onClick={() => oeffnen(s)}>
            <Punkt stand={s.stand} jetzt={s === dran} />
            <span><b>{s.titel}</b><span className="sr-only"> {STAND_WORT[s.stand]}: </span><span className="klein">{s.text}</span>{(s.stand === 'offen' || s.stand === 'teil') && <Wer s={s} kurz />}</span>
          </button>
        </li>))}</ol>
      {dran && <AlsNaechstes s={dran} />}
    </nav>
  );
}

export function Pruefliste(props: { pruefung: Row }) {
  const p = props.pruefung;
  return (
    <div className="panel">
      <div className="panelkopf"><h3>Prüfung vor dem Versand</h3>
        <span className="chips">{p.fehler ? <span className="chip rot">{p.fehler} Fehler</span> : <span className="chip gruen">keine Fehler</span>}
          {p.warnungen ? <span className="chip gelb">{p.warnungen} zu prüfen</span> : null}</span></div>
      <ul className="hinweisliste">{p.punkte.map((x: Row, i: number) => (
        <li key={i} className={x.stufe === 'fehler' ? 'hinweis-rot' : x.stufe === 'warnung' ? 'hinweis-orange' : 'hinweis-gelb'}>
          <span className="punkt">{x.stufe === 'fehler' ? <I.CircleX size={15} /> : x.stufe === 'warnung' ? <I.TriangleAlert size={15} /> : <I.Info size={15} />}</span>
          <div className="inhalt"><div>{mitLinks(x.text, x.links)}</div>{x.hilfe && <div className="klein hinweis">{x.hilfe}</div>}</div>
        </li>))}</ul>
    </div>
  );
}

function BeschlussDialog(props: { s: Row; onClose: () => void; onFertig: () => void }) {
  const s = props.s;
  const [id, setId] = useState('');
  const [f, setF] = useState({ datum: '', art: 'versammlung', ort: '', text: s.wortlaut as string });
  const fertig = () => tun(async () => {
    await (id ? call('wegBeschlussVerknuepfen', s.id, Number(id)) : call('wegBeschlussEintragen', s.id, f));
    props.onFertig();
  });
  return (
    <Dialog titel={`Beschluss zu ${s.name}`} onClose={props.onClose} aktionen={<button className="primary" disabled={!id && !f.datum} onClick={fertig}>{id ? 'Verknüpfen' : 'Eintragen und verknüpfen'}</button>}>
      <p className="klein hinweis">Für Beschlüsse, die nicht über dieses Programm gefasst wurden. Der Beschluss muss angenommen sein.</p>
      {!!s.beschluesse.length && <label className="feld">Aus der Beschluss-Sammlung
        <select value={id} onChange={(e) => setId(e.target.value)}><option value="">Neu eintragen</option>
          {s.beschluesse.map((b: Row) => <option key={b.id} value={b.id}>Nr. {b.nr} · {datum(b.datum)} · {b.titel}</option>)}</select></label>}
      {!id && <div className="maske zwei">
        <label>Beschlossen am<input type="date" max={heute()} value={f.datum} onChange={(e) => setF({ ...f, datum: e.target.value })} /></label>
        <label>Art<select value={f.art} onChange={(e) => setF({ ...f, art: e.target.value })}><option value="versammlung">Versammlung</option><option value="umlauf">Umlaufbeschluss</option></select></label>
        <label className="breit">Ort<Merkfeld art="versammlungsort" value={f.ort ?? ''} onChange={(v) => setF({ ...f, ort: v })} /></label>
        <label className="breit">Wortlaut<textarea rows={8} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} /></label>
      </div>}
    </Dialog>
  );
}

// The way of a saved statement or plan: agenda or circular letter, resolution, booking, correction.
export function BeschlussWeg(props: { id: number; objekt: Row; stand: number; onGeaendert: () => void; onKorrigieren: () => void; onOeffnen: (id: number) => void }) {
  const [s, laden] = useLoad<Row>(() => call('wegStand', props.id), [props.id, props.stand]);
  const [ziel, setZiel] = useState('');
  const [tag, setTag] = useState('');
  const [dialog, setDialog] = useState<'beschluss' | null>(null);
  const [umlauf, setUmlauf] = useState<number | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const navi = useNavi();
  if (!s || s.id !== props.id) return null;
  const weg = s.typ === 'weg';
  const machen = async (tat: () => Promise<unknown>) => { setLaeuft(true); await tun(tat); setLaeuft(false); laden(); props.onGeaendert(); };
  const wahl = ziel || (s.versammlungen[0] ? String(s.versammlungen[0].id) : 'neu');
  const gebucht = !!s.gebucht && !s.storniert, gilt = !!s.beschluss?.gilt;

  const aufTagesordnung = () => machen(async () => {
    const vid = wahl === 'neu' ? await call('save', 'versammlungen', { objekt_id: props.objekt.id, datum: tag, uhrzeit: '18:00', art: 'ordentlich', einladung_weg: 'post' }) : Number(wahl);
    await call('wegAufTagesordnung', s.id, vid);
    setZiel(''); setTag('');
  });
  const umlaufStarten = async () => {
    if (!await bestaetigen('Der Wortlaut mit den Beträgen kommt in einen Umlaufbeschluss. Danach legst du die Briefe an alle Eigentümer ab. Verschickt wird nichts. Diese Fassung bleibt dann, wie sie ist.', { titel: 'Ohne Versammlung beschließen?', ja: 'Umlauf starten' })) return;
    await machen(async () => setUmlauf(await call<number>('umlaufSpeichern', props.objekt.id, { abrechnung_id: s.id })));
  };
  const buchen = async () => {
    const zeilen = await call<Row[]>('wegBuchungsvorschau', s.id).catch((e) => { fehler(e); return null; });
    if (!zeilen) return;
    const liste = zeilen.map((z) => `${z.einheit}, ${z.name ?? 'kein Eigentümer'}: ${weg ? (z.betrag_ct > 0 ? `Nachzahlung ${euro(z.betrag_ct)}` : z.betrag_ct < 0 ? `Guthaben ${euro(-z.betrag_ct)}` : 'nichts zu buchen') : `${euro(z.betrag_ct)} monatlich`}`).join('\n');
    if (!await bestaetigen(`${weg ? `Gebucht wird zum Tag des Beschlusses (${datum(s.beschluss.datum)})${s.korrektur ? ', und zwar nur der Unterschied zur alten Fassung' : ''}:` : `Das neue Hausgeld gilt ab ${datum(s.ab)}:`}\n${liste}\nEingezogen oder verschickt wird nichts. Zurücknehmen geht danach nur mit einer Korrektur.`, { titel: weg ? 'Abrechnungsspitzen buchen?' : 'Hausgeld übernehmen?', ja: weg ? 'Buchen' : 'Übernehmen' })) return;
    await machen(() => call('wegFreigeben', s.id));
  };

  return (
    <div className="panel">
      <div className="panelkopf"><h3>Beschluss und {weg ? 'Buchung' : 'Übernahme'}</h3>
        <span className="chips">
          {s.ersetzt_durch ? <span className="chip gelb">durch Korrektur ersetzt</span> : s.storniert ? <span className="chip rot">storniert</span>
            : gebucht ? <span className="chip gruen">{weg ? 'gebucht' : 'übernommen'}</span> : gilt ? <span className="chip gelb">beschlossen, noch nicht {weg ? 'gebucht' : 'übernommen'}</span>
              : <span className="chip gelb">noch nicht beschlossen</span>}
          {s.beschluss?.status === 'angefochten' && <span className="chip rot">angefochten</span>}
        </span></div>
      {s.ersetzt_durch ? <p>Es gilt die Korrektur. <button className="link" onClick={() => props.onOeffnen(s.ersetzt_durch)}>Korrektur öffnen</button></p>
        : s.korrektur_entwurf ? <p>Eine Korrektur ist in Arbeit. <button className="link" onClick={() => props.onOeffnen(s.korrektur_entwurf)}>Korrektur öffnen</button></p> : null}
      {s.beschluss && <p>{gilt ? 'Beschlossen mit' : 'Verknüpft, aber nicht wirksam:'} <L zu={{ seite: 'beschluesse', objektId: props.objekt.id, modus: 'weg' }}>Nr. {s.beschluss.nr} vom {datum(s.beschluss.datum)}</L>{s.beschluss.art === 'umlauf' ? ' (Umlaufbeschluss)' : ''}.
        {!gebucht && <> <button className="link" onClick={() => machen(() => call('wegBeschlussVerknuepfen', s.id, null))}>Verknüpfung lösen</button></>}</p>}
      {!gebucht && !gilt && !s.korrektur_entwurf && (
        <>
          {s.top && !s.top.ergebnis && <p>Steht als TOP {s.top.nr} auf der Tagesordnung vom {datum(s.top.datum)}{s.top.eingeladen ? ', die Einladungen sind verschickt' : ''}. <button className="link" onClick={() => versammlungOeffnen(navi, props.objekt.id, s.top.versammlung_id)}>Versammlung öffnen</button></p>}
          {s.top?.wortlaut_alt && <p className="hinweisbox">Der Beschlussvorschlag dort weicht vom Vorschlag mit den Beträgen ab. <button onClick={() => machen(() => call('wegWortlautErneuern', s.top.id))}>Vorschlag neu einsetzen</button></p>}
          {s.top?.ergebnis === 'abgelehnt' && <p>Am {datum(s.top.datum)} abgelehnt.</p>}
          {s.umlauf && !s.umlauf.abgeschlossen_am && <p>Der Umlaufbeschluss läuft. <button className="link" onClick={() => setUmlauf(s.umlauf.id)}>Antworten eintragen</button></p>}
          {s.umlauf?.abgeschlossen_am && <p>Umlaufbeschluss vom {datum(s.umlauf.abgeschlossen_am)}: {s.umlauf.ergebnis}.</p>}
          {!(s.top && !s.top.ergebnis) && !(s.umlauf && !s.umlauf.abgeschlossen_am) && (
            <div className="toolbar">
              <label>Versammlung <select value={wahl} onChange={(e) => setZiel(e.target.value)}>
                {s.versammlungen.map((v: Row) => <option key={v.id} value={v.id}>{datum(v.datum)}{v.einladung_am ? ' (schon eingeladen)' : ''}</option>)}
                <option value="neu">Neuer Termin</option></select></label>
              {wahl === 'neu' && <label>am <input type="date" min={heute()} value={tag} onChange={(e) => setTag(e.target.value)} /></label>}
              <button className="primary" disabled={laeuft || (wahl === 'neu' && !tag)} onClick={async () => {
                if (s.versammlungen.find((v: Row) => String(v.id) === wahl)?.einladung_am && !await bestaetigen('Die Einladungen sind schon verschickt. Ein Beschluss über einen nicht angekündigten Punkt ist anfechtbar (§ 23 Abs. 2 WEG). Trotzdem aufnehmen?')) return;
                aufTagesordnung();
              }}>Auf die Tagesordnung</button>
              <span className="spacer" />
              <button disabled={laeuft} onClick={umlaufStarten}>Umlaufbeschluss…</button>
              <button disabled={laeuft} onClick={() => setDialog('beschluss')}>Schon beschlossen…</button>
            </div>)}
          <p className="klein hinweis">{weg ? 'Beschlossen werden nur Nachschüsse und Guthaben (§ 28 Abs. 2 WEG). Buchen kannst du erst danach.' : 'Beschlossen werden nur die Vorschüsse (§ 28 Abs. 1 WEG). Übernehmen kannst du sie erst danach.'}</p>
        </>
      )}
      <div className="buttons"><span className="spacer" />
        {s.fest && !s.ersetzt_durch && !s.korrektur_entwurf && <button onClick={props.onKorrigieren}>Korrigieren…</button>}
        {gebucht && !s.beschluss && <button onClick={() => setDialog('beschluss')}>Beschluss nachtragen…</button>}
        {gilt && !gebucht && !s.korrektur_entwurf && <button className="primary" disabled={laeuft} onClick={buchen}>{weg ? 'Abrechnungsspitzen buchen…' : 'Hausgeld übernehmen…'}</button>}
      </div>
      {dialog && <BeschlussDialog s={s} onClose={() => setDialog(null)} onFertig={() => { setDialog(null); laden(); props.onGeaendert(); }} />}
      {umlauf && <UmlaufDialog id={umlauf} objekt={props.objekt} onClose={() => { setUmlauf(null); laden(); props.onGeaendert(); }} />}
    </div>
  );
}

const TITEL: Record<SendungArt, string> = { einladung: 'Einladung je Eigentümer', protokoll: 'Protokoll je Eigentümer', abrechnung: 'Versand je Eigentümer', umlauf: 'Briefe an alle Eigentümer', umlaufergebnis: 'Ergebnis mitteilen' };

// Who gets it: the package in their file, the day and way it went out.
export function Versandliste(props: { art: SendungArt; id: number; objekt: Row; stand?: unknown; hinweis?: string; onGeaendert?: () => void }) {
  const [v, laden] = useLoad<Row>(() => call('wegVersand', props.art, props.id), [props.art, props.id, props.stand]);
  const [gewaehlt, setGewaehlt] = useState<Record<number, boolean>>({});
  const [f, setF] = useState({ am: heute(), weg: 'post', notiz: '' });
  const [laeuft, setLaeuft] = useState(false);
  if (!v || v.id !== props.id || v.art !== props.art) return null;
  const liste: Row[] = v.empfaenger;
  const an = (e: Row) => gewaehlt[e.person_id] ?? !e.versandt_am;
  const ziele = liste.filter(an), ohne = liste.filter((e) => !e.datei || (e.veraltet && !e.versandt_am)), fehlt = liste.filter((e) => !e.versandt_am).length;
  const mitEinladung = liste.filter((e) => e.mit_einladung).length;
  const machen = async (tat: () => Promise<unknown>) => { setLaeuft(true); await tun(tat); setLaeuft(false); laden(); props.onGeaendert?.(); };
  const eintragen = (am: string | null) => machen(async () => { await call('wegVersandEintragen', props.art, props.id, ziele.map((e) => e.person_id), { ...f, am }); setGewaehlt({}); });
  if (!liste.length) return <p className="hinweis">Für diesen Tag ist kein Eigentümer eingetragen.</p>;
  return (
    <div className="panel">
      <div className="panelkopf"><h3>{TITEL[props.art]}</h3><span className="chips">
        {!fehlt ? <span className="chip gruen">an alle verschickt</span> : mitEinladung === liste.length ? <span className="chip gruen">lag der Einladung bei</span> : <span className="chip gelb">{fehlt} noch nicht verschickt</span>}</span></div>
      {props.hinweis && <p className="klein hinweis">{props.hinweis}</p>}
      <table>
        <thead><tr><th><span className="sr-only">Auswahl</span></th><th>Eigentümer</th><th>Unterlagen</th><th>Verschickt</th></tr></thead>
        <tbody>{liste.map((e) => (
          <tr key={e.person_id}>
            <td><input type="checkbox" aria-label={`${e.name} auswählen`} checked={an(e)} onChange={(x) => setGewaehlt({ ...gewaehlt, [e.person_id]: x.target.checked })} /></td>
            <td><L zu={{ person: e.person_id }}>{e.name}</L> <span className="klein hinweis">{e.einheiten.join(', ')}</span></td>
            <td>{e.datei ? <><button className="link" onClick={() => window.hv.dokumentOeffnen(e.datei)}>abgelegt</button>{e.veraltet && <div className="klein negativ">seitdem geändert</div>}</> : <span className="hinweis">fehlt</span>}</td>
            <td>{e.versandt_am ? <>{datum(e.versandt_am)}<div className="klein hinweis">{[WEGE.find(([k]) => k === e.weg)?.[1], e.notiz].filter(Boolean).join(' · ')}</div></>
              : e.mit_einladung ? <span className="hinweis">mit der Einladung am {datum(e.mit_einladung)}</span> : <span className="hinweis">nicht eingetragen</span>}</td>
          </tr>))}</tbody>
      </table>
      <div className="maske" style={{ marginTop: 12 }}>
        <label>Verschickt am<input type="date" value={f.am} max={heute()} onChange={(e) => setF({ ...f, am: e.target.value })} /></label>
        <label>Weg<select value={f.weg} onChange={(e) => setF({ ...f, weg: e.target.value })}>{WEGE.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="breit">Notiz<input value={f.notiz} onChange={(e) => setF({ ...f, notiz: e.target.value })} /></label>
      </div>
      <p className="klein hinweis">Mietshaus legt die Unterlagen ab und merkt sich den Versand. Verschicken musst du sie selbst.</p>
      <div className="buttons">
        <button className={ohne.length ? 'primary' : undefined} disabled={laeuft || (!ohne.length && !ziele.length)} onClick={() => machen(() => paketeAblegen(props.art, props.id, props.objekt, ohne.length ? ohne : ziele, heute()))}>
          {laeuft ? 'Einen Moment…' : ohne.length ? `Unterlagen ablegen (${ohne.length})` : `Neu ablegen (${ziele.length})`}</button>
        <button disabled={laeuft} onClick={() => tun(() => paketeDrucken(props.art, props.id, props.objekt, liste))}>Alle als PDF zum Drucken</button>
        <span className="spacer" />
        {ziele.some((e) => e.versandt_am) && <button disabled={laeuft} onClick={() => eintragen(null)}>Versand löschen</button>}
        <button className={ohne.length ? undefined : 'primary'} disabled={laeuft || !ziele.length || !f.am} onClick={() => eintragen(f.am)}>Versand eintragen ({ziele.length})</button>
      </div>
    </div>
  );
}

// The statement or plan by itself. A buyer of the plan year is no owner on the day of the meeting and gets no invitation,
// so whoever is left out is named here.
export function Einzelversand(props: { id: number; objekt: Row; stand: number; titel: string; onGeaendert: () => void }) {
  const [v] = useLoad<Row>(() => call('wegVersand', 'abrechnung', props.id), [props.id, props.stand]);
  const ohne = (v?.empfaenger ?? []).filter((e: Row) => !e.versandt_am && !e.mit_einladung);
  const teil = ohne.length > 0 && ohne.length < v!.empfaenger.length;
  return (
    <details className="block"><summary>{props.titel}{teil && <> <span className="chip gelb">fehlt noch: {ohne.map((e: Row) => e.name).join('; ')}</span></>}</summary>
      <Versandliste art="abrechnung" id={props.id} objekt={props.objekt} stand={props.stand} onGeaendert={props.onGeaendert}
        hinweis="Wer die Einladung bekommt, hat diese Unterlagen schon dabei, wenn sie auf der Tagesordnung verknüpft sind." /></details>
  );
}

// ---------- circular resolutions (§ 23 Abs. 3 WEG) ----------
const umlaufFelder = (beschluesse: Row[]) => (r: Row): Field[] => [
  { key: 'titel', label: 'Titel', required: true, wide: true }, { key: 'antrag', label: 'Antrag (Wortlaut des Beschlusses)', type: 'textarea', required: true }, { key: 'erlaeuterung', label: 'Erläuterung für die Eigentümer', type: 'textarea' },
  { key: 'mehrheit', label: 'Nötig ist', type: 'select', required: true, options: [['alle', 'die Zustimmung aller Eigentümer (§ 23 Abs. 3 Satz 1)'], ['einfach', 'die einfache Mehrheit, vorher so beschlossen (Satz 2)']] },
  ...(r.mehrheit === 'einfach' ? [{ key: 'zulassung_id', label: 'Beschluss, der das für diesen Gegenstand zulässt', type: 'select', required: true, options: beschluesse.map((b) => [b.id, `Nr. ${b.nr} · ${datum(b.datum)} · ${b.titel}`]) } as Field,
    { key: 'abstimmungsart', label: 'Stimmrecht', type: 'select', required: true, options: ABSTIMMUNG } as Field] : []),
  { key: 'gestartet_am', label: 'Beginn', type: 'date', required: true }, { key: 'frist', label: 'Rückgabe erbeten bis', type: 'date' },
];
const gefasste = (rows?: Row[]) => (rows ?? []).filter((b) => b.ergebnis === 'angenommen' && b.status !== 'aufgehoben');

function UmlaufDialog(props: { id: number; objekt: Row; onClose: () => void }) {
  const [u, laden] = useLoad<Row>(() => call('umlaufLaden', props.id), [props.id]);
  const [beschluesse] = useLoad<Row[]>(() => call('liste', 'beschluesse', { objekt_id: props.objekt.id }, 'nr DESC'), [props.objekt.id]);
  const [edit, setEdit] = useState(false);
  const [am, setAm] = useState(heute());
  if (!u) return null;
  const alle = u.mehrheit === 'alle', fertig = !!u.abgeschlossen_am;
  const abschliessen = async () => {
    const sicher = alle ? u.ja !== u.eigentuemer.length : u.offen > 0;
    if (!await bestaetigen(`${sicher ? (alle ? 'Es haben nicht alle zugestimmt. Der Beschluss kommt dann nicht zustande.' : `Von ${u.offen} Eigentümern fehlt die Antwort.`) + ' ' : ''}Mietshaus zählt die Antworten aus und trägt das Ergebnis in die Beschluss-Sammlung ein. Verschickt wird nichts.\nZurücknehmen geht nicht: Danach lässt sich keine Antwort mehr ändern.`, { titel: 'Ergebnis festhalten?', ja: 'Festhalten' })) return;
    await tun(async () => { const r = await call('umlaufAbschliessen', u.id); await hinweis(`Umlaufbeschluss ${r.ergebnis}.`); });
    laden();
  };
  return (
    <Dialog titel={`Umlaufbeschluss: ${u.titel}`} onClose={props.onClose} breit aktionen={fertig ? undefined : <>
      <button onClick={async () => { if (await bestaetigen('Der Umlauf und die eingetragenen Antworten werden gelöscht.', { titel: 'Umlauf abbrechen?', ja: 'Abbrechen und löschen' })) { await tun(() => call('umlaufAbbrechen', u.id)); props.onClose(); } }}>Umlauf abbrechen</button>
      <button className="primary" disabled={u.offen === u.eigentuemer.length} onClick={abschliessen}>Ergebnis festhalten</button></>}>
      <p style={{ whiteSpace: 'pre-line' }}>{u.antrag}</p>
      <p className="klein hinweis">{alle ? 'Nötig ist die Zustimmung aller Eigentümer in Textform.' : `Es reicht die einfache Mehrheit, zugelassen mit Beschluss Nr. ${u.zulassung?.nr ?? '?'} vom ${datum(u.zulassung?.datum)}.`}
        {' '}Beginn {datum(u.gestartet_am)}{u.frist ? `, Rückgabe bis ${datum(u.frist)}` : ''}. {!fertig && <button className="link" onClick={() => setEdit(true)}>Bearbeiten</button>}</p>
      {fertig && <p><span className={`chip ${u.ergebnis === 'angenommen' ? 'gruen' : 'rot'}`}>{u.ergebnis}</span> am {datum(u.abgeschlossen_am)}{u.beschluss_nr ? `, Nr. ${u.beschluss_nr} der Beschluss-Sammlung` : ''}</p>}
      <div className="panel">
        <div className="panelkopf"><h3>Antworten</h3><span className="chips"><span className="chip">Ja {zahl(u.ja)}</span><span className="chip">Nein {zahl(u.nein)}</span>{!alle && <span className="chip">Enthaltung {zahl(u.enthaltung)}</span>}{!!u.offen && <span className="chip gelb">{u.offen} offen</span>}</span></div>
        {!fertig && <div className="toolbar"><label>Eingegangen am <input type="date" value={am} min={u.gestartet_am} max={heute()} onChange={(e) => setAm(e.target.value)} /></label></div>}
        <table><thead><tr><th>Eigentümer</th><th>Einheiten</th><th>Antwort</th><th>Eingang</th></tr></thead>
          <tbody>{u.eigentuemer.map((e: Row) => (
            <tr key={e.person_id}><td>{e.name}</td><td className="klein">{e.einheiten.join(', ')}</td>
              <td><select aria-label={`Antwort ${e.name}`} disabled={fertig} value={e.wahl ?? ''} onChange={(x) => tun(() => call('umlaufStimme', u.id, e.person_id, { wahl: x.target.value || null, am })).then(laden)}>
                <option value="">keine Antwort</option><option value="ja">Ja</option><option value="nein">Nein</option><option value="enthaltung">Enthaltung</option></select></td>
              <td>{datum(e.eingang_am)}</td></tr>))}</tbody></table>
      </div>
      <Versandliste art={fertig ? 'umlaufergebnis' : 'umlauf'} id={u.id} objekt={props.objekt} stand={u} />
      {edit && <FormDialog title="Umlaufbeschluss" row={u} fields={umlaufFelder(gefasste(beschluesse))} onSave={(r) => call('umlaufSpeichern', props.objekt.id, { ...r, id: u.id })} onClose={() => { setEdit(false); laden(); }} />}
    </Dialog>
  );
}

// Opens a circular resolution from another page.
export const umlaufOeffnen = (navi: ReturnType<typeof useNavi>, objektId: number, id: number) => {
  aktionSetzen(`umlauf:${id}`);
  navi.zu({ seite: 'beschluesse', objektId, modus: 'weg' });
};

export function Umlaeufe(props: { objekt: Row; onGeaendert: () => void }) {
  const [liste, laden] = useLoad<Row[]>(() => call('umlaufListe', props.objekt.id), [props.objekt.id]);
  const [beschluesse] = useLoad<Row[]>(() => call('liste', 'beschluesse', { objekt_id: props.objekt.id }, 'nr DESC'), [props.objekt.id, liste]);
  const [neu, setNeu] = useState(false);
  const [offen, setOffen] = useState<number | null>(null);
  useEffect(() => {
    const id = Number(/^umlauf:(\d+)$/.exec(sessionStorage.getItem('aktion') ?? '')?.[1]);
    if (id) { sessionStorage.removeItem('aktion'); setOffen(id); }
  }, []);
  return (
    <div className="panel">
      <div className="panelkopf"><h3>Umlaufbeschlüsse</h3><button onClick={() => setNeu(true)}>Umlaufbeschluss starten</button></div>
      {!liste?.length ? <p className="klein hinweis">Beschluss ohne Versammlung: Antrag schreiben, Briefe an alle ablegen, Antworten eintragen. Das Ergebnis kommt von selbst in die Sammlung.</p>
        : <table><thead><tr><th>Titel</th><th>Beginn</th><th>Rückgabe bis</th><th>Stand</th><th /></tr></thead><tbody>{liste.map((u) => (
          <tr key={u.id}><td>{u.titel}</td><td>{datum(u.gestartet_am)}</td><td>{datum(u.frist)}</td>
            <td>{u.abgeschlossen_am ? <span className={`chip ${u.ergebnis === 'angenommen' ? 'gruen' : 'rot'}`}>{u.ergebnis}</span> : <span className="chip gelb">{u.anzahl - u.offen} von {u.anzahl} geantwortet</span>}{!u.abgeschlossen_am && u.dran && <> <Wer s={u.dran} /></>}</td>
            <td><button onClick={() => setOffen(u.id)}>Öffnen</button></td></tr>))}</tbody></table>}
      {neu && <FormDialog title="Umlaufbeschluss starten" row={{ mehrheit: 'alle', abstimmungsart: 'kopf', gestartet_am: heute() }} fields={umlaufFelder(gefasste(beschluesse))}
        onSave={async (r) => { setOffen(await call<number>('umlaufSpeichern', props.objekt.id, r)); }} onClose={() => { setNeu(false); laden(); }} />}
      {offen && <UmlaufDialog id={offen} objekt={props.objekt} onClose={() => { setOffen(null); laden(); props.onGeaendert(); }} />}
    </div>
  );
}

export function GespeicherteWeg(props: { liste?: Row[]; offen: number | null; onOpen: (id: number) => void }) {
  if (!props.liste?.length) return null;
  const status = (g: Row) => (g.ersetzt_durch ? 'durch Korrektur ersetzt' : g.storniert ? 'gebucht, danach storniert' : g.gebucht ? `${g.typ === 'weg' ? 'gebucht' : 'übernommen'}${g.beschluss ? `, Beschluss ${g.beschluss}` : ''}` : g.beschluss ? `beschlossen (${g.beschluss}), noch nicht ${g.typ === 'weg' ? 'gebucht' : 'übernommen'}` : 'nicht beschlossen');
  return (
    <div className="block">
      <h3>Gespeichert</h3>
      <table><thead><tr><th>Bezeichnung</th><th>Erstellt</th><th>Status</th><th /></tr></thead>
        <tbody>{props.liste.map((g) => (
          <tr key={g.id} className={g.ersetzt_durch ? 'inaktiv' : ''}><td>{g.titel}</td><td>{datum(g.erstellt.slice(0, 10))}</td><td>{status(g)}</td>
            <td>{props.offen === g.id ? <span className="hinweis">geöffnet</span> : <button aria-label={`${g.titel} öffnen`} onClick={() => props.onOpen(g.id)}>Öffnen</button>}</td></tr>))}</tbody></table>
    </div>
  );
}
