// After the release of an operating cost statement (E-29): the letter, the day it arrived and objections per tenant, and
// the strip of an objection on its task. The app files and notes; it sends nothing itself.
import { useState } from 'react';
import * as I from 'lucide-react';
import { call, datum, euro, fehler, heute, type Row } from '../api';
import { useLoad } from '../useLoad';
import { Dialog } from '../ui';
import { Kette, type KettenSchritt } from '../Ablauf';
import { L, useNavi } from '../navi';
import { hinweis } from '../frage';

const WEGE = ['Einwurf mit Zeuge', 'Persönlich übergeben', 'Bote', 'Einwurf-Einschreiben', 'Einschreiben mit Rückschein', 'Einfacher Brief', 'E-Mail'];
export const ergebnisText = (ct: number | null) => (ct == null ? '–' : ct > 0 ? `Nachz. ${euro(ct)}` : ct < 0 ? `Guth. ${euro(-ct)}` : euro(0));

// Opens a statement on its page, to look at or to correct.
export const nkOeffnen = (navi: ReturnType<typeof useNavi>, objektId: number, id: number, korrigieren = false) => {
  sessionStorage.setItem('nkOeffnen', JSON.stringify({ id, korrigieren }));
  navi.zu({ seite: 'nk', objektId, modus: 'miete' });
};

export async function belegmappe(id: number, gewerbe: boolean) {
  try {
    const r = await window.hv.belegmappe(id);
    if (r) await hinweis(`${r.belege} Belege nach Kostenart gespeichert.${r.fehlend ? ` ${r.fehlend} Buchungen haben keinen Beleg; sie stehen in der Übersicht.` : ''}`
      + `${gewerbe ? ' Gewerbemieter dürfen weiter die Originale verlangen: Die Bereitstellung in elektronischer Form nach § 556 Abs. 4 BGB gilt nur für Wohnraum.' : ''}`);
  } catch (e) { fehler(e); }
}

function EinwandDialog(props: { abrechnungId: number; b: Row; onClose: () => void; onFertig: (vorgangId: number) => void }) {
  const [am, setAm] = useState(heute());
  const [text, setText] = useState('');
  const anlegen = async () => { try { props.onFertig(await call('nkEinwandAnlegen', props.abrechnungId, props.b.vertrag_id, { am, text })); } catch (e) { fehler(e); } };
  return (
    <Dialog titel={`Einwand von ${props.b.name}`} onClose={props.onClose} aktionen={<button className="primary" disabled={!am} onClick={anlegen}>Aufgabe anlegen</button>}>
      <div className="maske zwei">
        <label>Eingegangen am<input type="date" value={am} max={heute()} onChange={(e) => setAm(e.target.value)} /></label>
        <label className="breit">Worum geht es?<textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} /></label>
      </div>
      <p className="klein hinweis">Kam der Einwand als Schreiben, leg es im Posteingang ab. Dort entsteht die Aufgabe mit dem Schreiben daran.</p>
    </Dialog>
  );
}

export function Versand(props: { id: number; stand: number; onBriefe: (nur: number[]) => Promise<void>; onAllePdf: () => void; onKorrigieren: () => void; onOeffnen: (id: number) => void; onGeaendert: () => void }) {
  const [v, laden] = useLoad<Row>(() => call('nkVersand', props.id), [props.id, props.stand]);
  const [gewaehlt, setGewaehlt] = useState<Record<number, boolean>>({});
  const [f, setF] = useState({ am: heute(), weg: WEGE[0], notiz: '' });
  const [einwand, setEinwand] = useState<Row | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const navi = useNavi();
  if (!v || v.id !== props.id) return null;
  const briefe: Row[] = v.briefe;
  // Without a tick of one's own: everybody whose arrival is still missing.
  const an = (b: Row) => gewaehlt[b.vertrag_id] ?? !b.zugang_am;
  const ziele = briefe.filter(an);
  const ohneBrief = briefe.filter((b) => !b.datei);
  const fehlt = briefe.filter((b) => !b.zugang_am).length;
  const gilt = !v.ersetzt_durch && !v.storniert;
  const tun = async (tat: () => Promise<unknown>) => { setLaeuft(true); try { await tat(); } catch (e) { fehler(e); } setLaeuft(false); laden(); props.onGeaendert(); };
  const eintragen = (am: string | null) => tun(async () => { await call('nkZugang', v.id, ziele.map((b) => b.vertrag_id), { ...f, am }); setGewaehlt({}); });
  return (
    <div className="panel">
      <div className="panelkopf"><h3>Versand und Zugang</h3>
        <span className="chips">
          {v.ersetzt_durch ? <span className="chip gelb">durch Korrektur ersetzt</span> : v.storniert ? <span className="chip rot">storniert</span>
            : fehlt ? <span className="chip gelb">Zugang fehlt bei {fehlt}</span> : <span className="chip gruen">alle zugegangen</span>}
          <span className="chip">Frist {datum(v.frist)}</span>
        </span></div>
      {gilt && <Kette name="Ablauf der Abrechnung" naechster={v.naechster} schritte={v.schritte.map((s: Row) => ({ ...s, key: s.schluessel })) as KettenSchritt[]} />}
      {!!v.ersetzt_durch && <p>Es gilt die Korrektur. <button className="link" onClick={() => props.onOeffnen(v.ersetzt_durch)}>Korrektur öffnen</button></p>}
      {!!v.storniert && !v.ersetzt_durch && <p>Die Buchungen dieser Abrechnung sind storniert. Die Mieterkonten enthalten das Ergebnis nicht. <button onClick={() => tun(() => call('nkFreigeben', v.id))}>Erneut buchen</button></p>}
      <table>
        <thead><tr><th><span className="sr-only">Auswahl</span></th><th>Mieter</th>{v.korrektur && <th className="num">Bisher</th>}<th className="num">Ergebnis</th><th>Brief</th><th>Zugang</th><th>Einwände bis</th><th /></tr></thead>
        <tbody>
          {briefe.map((b) => (
            <tr key={b.vertrag_id}>
              <td><input type="checkbox" aria-label={`${b.name} auswählen`} checked={an(b)} onChange={(e) => setGewaehlt({ ...gewaehlt, [b.vertrag_id]: e.target.checked })} /></td>
              <td><L zu={{ vertrag: b.vertrag_id, typ: 'miete' }}>{b.name}</L> <span className="klein hinweis">{b.einheit}</span></td>
              {v.korrektur && <td className="num">{ergebnisText(b.vorher_ct)}</td>}
              <td className="num"><b>{ergebnisText(b.ergebnis_ct)}</b></td>
              <td>{b.datei ? <button className="link" onClick={() => window.hv.dokumentOeffnen(b.datei)}>abgelegt</button> : <span className="hinweis">fehlt</span>}</td>
              <td>{b.zugang_am ? <>{datum(b.zugang_am)}{b.zugang_am > v.frist && !v.korrektur && <span className="chip rot">nach Fristablauf</span>}
                <div className="klein hinweis">{[b.zugang_weg, b.zugang_notiz].filter(Boolean).join(' · ')}</div></> : <span className="hinweis">nicht eingetragen</span>}</td>
              <td>{b.einwand_bis ? datum(b.einwand_bis) : '–'}
                {b.einwaende.map((x: Row) => <div key={x.id} className="klein"><L zu={{ vorgang: x.id, objektId: v.objekt_id }}>Einwand vom {datum(x.am)}</L>{x.rechtzeitig === false && ' (zu spät)'}{x.status === 'erledigt' && ' (erledigt)'}</div>)}</td>
              <td><button onClick={() => setEinwand(b)}>Einwand…</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="maske" style={{ marginTop: 12 }}>
        <label>Zugegangen am<input type="date" value={f.am} max={heute()} onChange={(e) => setF({ ...f, am: e.target.value })} /></label>
        <label>Weg<select value={f.weg} onChange={(e) => setF({ ...f, weg: e.target.value })}>{WEGE.map((w) => <option key={w}>{w}</option>)}</select></label>
        <label className="breit">Zeuge oder Notiz<input value={f.notiz} onChange={(e) => setF({ ...f, notiz: e.target.value })} placeholder="z. B. Name des Zeugen, Uhrzeit" /></label>
      </div>
      <p className="klein hinweis">Entscheidend ist, wann der Brief beim Mieter ankommt, nicht wann du ihn abschickst. Bestreitet er den Zugang, musst du ihn beweisen; die Aufgabe zur Post reicht dafür nicht (BGH VIII ZR 107/08).</p>
      <div className="buttons">
        {!!ohneBrief.length && <button className="primary" disabled={laeuft} onClick={() => tun(() => props.onBriefe(ohneBrief.map((b) => b.vertrag_id)))}>Briefe ablegen ({ohneBrief.length})</button>}
        <button onClick={props.onAllePdf}>Alle Briefe als PDF</button>
        <button onClick={() => belegmappe(v.id, briefe.some((b) => b.gewerbe))}>Belegmappe…</button>
        {gilt && <button onClick={props.onKorrigieren}>Korrigieren…</button>}
        <span className="spacer" />
        {ziele.some((b) => b.zugang_am) && <button disabled={laeuft} onClick={() => eintragen(null)}>Zugang löschen</button>}
        <button className={ohneBrief.length ? undefined : 'primary'} disabled={laeuft || !ziele.length || !f.am} onClick={() => eintragen(f.am)}>Zugang eintragen ({ziele.length})</button>
      </div>
      {einwand && <EinwandDialog abrechnungId={v.id} b={einwand} onClose={() => setEinwand(null)} onFertig={(id) => { setEinwand(null); navi.zu({ vorgang: id, objektId: v.objekt_id }); }} />}
    </div>
  );
}

// On the task of an objection: which statement, in time or not, and what comes next.
export function Einwand(props: { aufgabe: Row; onGeaendert: () => void; onNavigiert: () => void }) {
  const v = props.aufgabe;
  const navi = useNavi();
  const [e, laden] = useLoad<Row | null>(() => call('nkEinwand', v.id), [v.id, v.kategorie, v.status]);
  if (!e) return null;
  const zuordnen = async (id: number | null, am: string | null = null) => { try { await call('nkEinwandZuordnen', v.id, id, am); laden(); props.onGeaendert(); } catch (x) { fehler(x); } };
  const wahl = (
    <select aria-label="Abrechnung, um die es geht" value={e.abrechnung?.id ?? ''} onChange={(x) => zuordnen(Number(x.target.value) || null)}>
      <option value="">{e.abrechnung ? 'keine Abrechnung' : 'Abrechnung wählen…'}</option>
      {e.auswahl.map((a: Row) => <option key={a.id} value={a.id}>{a.titel}</option>)}
    </select>
  );
  if (!e.abrechnung) return (
    <section className="blatt-abschnitt" aria-label="Einwand gegen eine Abrechnung"><h3>Betriebskostenabrechnung</h3>
      <p className="klein hinweis">Geht es um eine Abrechnung? Wähle sie, dann siehst du die Frist und kannst direkt antworten.</p>{wahl}</section>
  );
  const oeffnen = (korrigieren = false) => { nkOeffnen(navi, e.objekt_id, e.korrektur?.id ?? e.abrechnung.id, korrigieren); props.onNavigiert(); };
  const antworten = () => {
    sessionStorage.setItem('briefAn', JSON.stringify([e.brief.an]));
    sessionStorage.setItem('briefVorlage', JSON.stringify({ titel: e.brief.titel, datum: null, werte: e.brief.werte, vorgang: { id: v.id, titel: v.titel, einheit_id: v.einheit_id ?? null } }));
    navi.zu({ seite: 'briefe', objektId: e.objekt_id, modus: 'miete' });
    props.onNavigiert();
  };
  return (
    <section className="blatt-abschnitt" aria-label="Einwand gegen die Abrechnung">
      <h3>Einwand gegen die Abrechnung {e.rechtzeitig === true ? <span className="chip gruen"><I.Check size={12} aria-hidden="true" /> in der Frist</span>
        : e.rechtzeitig === false ? <span className="chip rot">nach der Frist</span> : <span className="chip gelb">Zugang fehlt</span>}</h3>
      <div className="maske zwei">
        <label>Abrechnung{wahl}</label>
        <label>Einwand eingegangen am<input type="date" value={e.einwand_am ?? ''} max={heute()} onChange={(x) => x.target.value && zuordnen(e.abrechnung.id, x.target.value)} /></label>
      </div>
      <p className="klein">{e.zugang_am ? `Abrechnung zugegangen am ${datum(e.zugang_am)}, Einwände bis ${datum(e.einwand_bis)}.` : 'Wann die Abrechnung ankam, ist nicht eingetragen. Ohne Zugang läuft keine Einwendungsfrist, die du dem Mieter vorhalten könntest.'}
        {' '}Ergebnis: {ergebnisText(e.ergebnis_ct)}.{e.korrektur && <> Korrigiert auf <b>{ergebnisText(e.korrektur.ergebnis_ct)}</b>.</>}</p>
      {e.rechtzeitig === false && <p className="klein hinweis">Verspätete Einwände sind ausgeschlossen, außer der Mieter hat die Verspätung nicht zu vertreten (§ 556 Abs. 3 Satz 6 BGB). Einen echten Fehler darfst du trotzdem berichtigen.</p>}
      <div className="chips">
        <button className="primary" disabled={!e.brief} title={e.brief ? undefined : 'An der Aufgabe fehlt der Mieter'} onClick={antworten}>Antwort schreiben…</button>
        {!e.korrektur && <button onClick={() => oeffnen(true)}>Abrechnung korrigieren…</button>}
        <button onClick={() => oeffnen()}>{e.korrektur ? 'Korrektur ansehen' : 'Abrechnung ansehen'}</button>
        <button onClick={() => belegmappe(e.abrechnung.id, false)}>Belegmappe…</button>
      </div>
    </section>
  );
}
