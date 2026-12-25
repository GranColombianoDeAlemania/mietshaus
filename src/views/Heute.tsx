// The phone's start page (E-36): four things done on the way, and only what is due today or overdue.
import { useState, type ReactNode } from 'react';
import * as I from 'lucide-react';
import { call, datum, heute, type Row } from '../api';
import { useLoad } from '../useLoad';
import { L, useNavi, type Ziel } from '../navi';
import { Glocke } from '../Glocke';

export function Heute(props: { objekte: Row[]; bald: Row[]; vorgaenge: Row[]; pflichten: Row[]; dringend: number; children: ReactNode }) {
  const navi = useNavi();
  const [mehr, setMehr] = useState(false);
  const [postfach] = useLoad<number>(() => call<number>('postfachAnzahl'), []);
  const tag = heute();
  const meine = new Set(props.objekte.map((o) => o.id));
  const eintraege: { key: string; titel: string; ziel?: Ziel; am: string; wo?: string; Icon: I.LucideIcon }[] = [
    ...props.vorgaenge.filter((v) => v.faellig && v.faellig <= tag && (!v.objekt_id || meine.has(v.objekt_id)))
      .map((v) => ({ key: `v${v.id}`, titel: v.titel, ziel: { vorgang: v.id, objektId: v.objekt_id }, am: v.faellig, wo: v.objekt, Icon: I.ListChecks })),
    ...props.bald.filter((t) => t.art !== 'vorgang' && t.datum <= tag)
      .map((t, i) => ({ key: `t${i}`, titel: `${t.uhrzeit ? `${t.uhrzeit} ` : ''}${t.titel}`, ziel: t.ziel ?? undefined, am: t.datum, wo: t.objekt, Icon: I.CalendarDays })),
    ...props.pflichten.filter((p) => p.naechste && p.naechste <= tag)
      .map((p) => ({ key: `p${p.id}`, titel: p.titel, ziel: { seite: 'pflichten', objektId: p.objekt_id }, am: p.naechste, wo: p.objekt, Icon: I.ClipboardCheck })),
  ].sort((a, b) => a.am.localeCompare(b.am));
  const knopf = (label: string, Icon: I.LucideIcon, tun: () => void) => <button className="heute-knopf" onClick={tun}><Icon size={26} aria-hidden="true" /><span>{label}</span></button>;

  return (
    <section className="heute">
      <h1>Heute</h1>
      <p className="hinweis heute-tag">{new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      <div className="heute-neues">
        <button onClick={() => navi.zu({ seite: 'postfach' })}><I.Inbox size={18} aria-hidden="true" /> Postfach{!!postfach && <b className="zaehler">{postfach}</b>}</button>
        <Glocke klein />
      </div>
      <div className="heute-knoepfe">
        {knopf('Foto oder Beleg', I.Camera, () => window.dispatchEvent(new Event('hv-foto')))}
        {knopf('Neue Aufgabe', I.ListPlus, () => navi.zu({ seite: 'aufgaben', aktion: 'neue-aufgabe' }))}
        {knopf('Zähler ablesen', I.Gauge, () => navi.zu({ seite: 'zaehler', aktion: 'zaehler-ablesen' }))}
        {knopf('Übergabe', I.KeyRound, () => navi.zu({ seite: 'uebergabe', aktion: 'neue-uebergabe' }))}
      </div>
      <h3>Heute fällig{eintraege.length ? ` (${eintraege.length})` : ''}</h3>
      {!eintraege.length && <p className="hinweis">Heute ist nichts fällig.</p>}
      <ul className="heute-liste">
        {eintraege.map(({ key, titel, ziel, am, wo, Icon }) => (
          <li key={key}><Icon size={17} aria-hidden="true" />
            <div>{ziel ? <L zu={ziel}>{titel}</L> : titel}
              <div className={`klein ${am < tag ? 'fehlertext' : 'hinweis'}`}>{am < tag ? `seit ${datum(am)}` : 'heute'}{wo ? ` · ${wo}` : ''}</div></div></li>
        ))}
      </ul>
      <button className="heute-mehr" aria-expanded={mehr} onClick={() => setMehr(!mehr)}>
        {mehr ? 'Weniger anzeigen' : `Mehr anzeigen${props.dringend ? ` (${props.dringend} ${props.dringend === 1 ? 'dringender Hinweis' : 'dringende Hinweise'})` : ''}`}</button>
      {mehr && props.children}
    </section>
  );
}
