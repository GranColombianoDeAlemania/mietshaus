// Cockpit: what needs attention, what is coming up, opportunities, key figures and cash flow.
import { useState } from 'react';
import * as I from 'lucide-react';
import { call, datum, euro, heute, inTagen, type Modus, type Row } from '../api';
import { useLoad } from '../useLoad';
import { ObjektKacheln } from './Steckbrief';
import { L, mitLinks, useNavi } from '../navi';
import { Jahreswechsel, jahreswechselZeit } from './Jahreswechsel';
import { CockpitFruehwarnung, CockpitKpis, CockpitRadar, CockpitVorschau } from './Kennzahlen';
import { Kennzahl } from '../zeiger';
import { BelegFoto } from '../Foto';
import { SYMBOL } from '../icons';
import { Heute } from './Heute';
import { useSchmal } from '../handy';
import { Einstieg } from './Einstieg';
import { PflichtErledigen, PFLICHT_ZUSTAND } from './Pflichten';
import { Monatskarte } from './Monatskarte';
import { Ablaufliste } from './Ablaufliste';

const STUFE: Record<string, [string, string]> = { rot: ['●', 'Jetzt handeln'], orange: ['●', 'Bald / prüfen'], gelb: ['●', 'Chance / Hinweis'] };

export function Uebersicht(props: { modus: Modus; objekte: Row[]; oeffne: (seite: string, objektId?: number) => void }) {
  const [hinweise, reload] = useLoad<Row[]>(() => call('hinweise'), []);
  const [k] = useLoad<Row>(() => call('kennzahlen', props.modus), [props.modus]);
  const [c] = useLoad<Row>(() => call('cockpitKennzahlen', props.modus), [props.modus]);
  const [f] = useLoad<Row>(() => call('faelligkeiten', 7), []);
  const [vorgaenge] = useLoad<Row[]>(() => call('vorgaengeListe', null, true), []);
  // Cases assigned to the user who is logged in (server only).
  const [aufgaben] = useLoad<Row[]>(() => call<Row[]>('meineAufgaben').catch(() => []), []);
  const [start, ladeStart] = useLoad<Row>(() => call('ersteSchritte'), []);
  // Duties of the houses of this mode that are overdue, due within their lead time or without a date.
  const [pflichten, ladePflichten] = useLoad<Row[]>(() => call('pflichtenFaellig', props.objekte.map((o) => o.id)), [props.objekte.map((o) => o.id).join()]);
  const [erledigen, setErledigen] = useState<Row | null>(null);
  const [erledigteZeigen, setErledigteZeigen] = useState(false);
  const navi = useNavi();
  const schmal = useSchmal();
  const weg = props.modus === 'weg';
  if (!hinweise || !k || !c || !f) return null;

  // Hints of objects that belong to the other mode stay out of this cockpit.
  const sichtbar = new Set(props.objekte.map((o) => o.id));
  const meine = hinweise.filter((h) => (!h.objekt_id || sichtbar.has(h.objekt_id)) && (!h.modus || h.modus === props.modus));
  const handeln = meine.filter((h) => h.stufe !== 'gelb');
  const chancen = meine.filter((h) => h.stufe === 'gelb');
  const rot = handeln.filter((h) => h.stufe === 'rot').length;
  const offeneVorgaenge = (vorgaenge ?? []).filter((v) => v.faellig && v.faellig <= inTagen(7));
  const verlauf = <Kennzahl titel="Ein- und Auszahlungen der letzten 12 Monate" breite={weg ? 7 : 12}><Zahlungsverlauf verlauf={k.verlauf} /></Kennzahl>;

  const cockpit = (
    <section className="cockpit">
      <div className="toolbar"><h1>{weg ? 'WEG-Verwaltung' : 'Mietverwaltung'} – Cockpit</h1>
        {/* The cockpit sums up every house of this mode, whichever object is chosen at the top. */}
        <span className="hinweis klein">{props.objekte.length === 1 ? '1 Objekt' : `alle ${props.objekte.length} Objekte`}</span>
        <span className="spacer" /><BelegFoto /></div>
      <p className="kurzlage">
        {handeln.length === 0 ? 'Alles erledigt – nichts braucht gerade deine Aufmerksamkeit.'
          : `${handeln.length} ${handeln.length === 1 ? 'Punkt braucht' : 'Punkte brauchen'} deine Aufmerksamkeit${rot ? `, davon ${rot} dringend` : ''}.`}
        {chancen.length > 0 && ` ${chancen.length} ${chancen.length === 1 ? 'Chance' : 'Chancen'} erkannt.`}
        {f.termine.length + offeneVorgaenge.length > 0 && ` Diese Woche: ${f.termine.length} Termin(e), ${offeneVorgaenge.length} fällige Vorgänge.`}
      </p>

      <Einstieg />
      {start && !start.fertig && !start.ausgeblendet && (
        <div className="panel nur-gross">
          <div className="panelkopf"><h3>Erste Schritte</h3>
            <button className="link klein" onClick={async () => { await call('ersteSchritteAusblenden'); ladeStart(); }}>Ausblenden</button></div>
          <ul className="checkliste">
            {start.schritte.filter((x: Row) => erledigteZeigen || !x.fertig).map((x: Row) => (
              <li key={x.punkt} className={x.fertig ? 'fertig' : ''}>
                <span className="haken"><I.Check size={13} strokeWidth={3} /></span>
                <span className="text">{x.text}</span>
                {!x.fertig && <button className="klein" onClick={() => navi.zu(x.ziel)}>Jetzt erledigen</button>}
              </li>
            ))}
          </ul>
          {start.schritte.some((x: Row) => x.fertig) && (
            <button className="link klein" onClick={() => setErledigteZeigen(!erledigteZeigen)}>
              {erledigteZeigen ? 'Erledigte ausblenden' : `${start.schritte.filter((x: Row) => x.fertig).length} von ${start.schritte.length} erledigt – anzeigen`}
            </button>
          )}
        </div>
      )}

      {jahreswechselZeit() && (!start || start.fertig || start.ausgeblendet) && <div className="nur-gross"><Jahreswechsel kompakt /></div>}

      {/* Phone (E-15): what to do and what is due; figures and hints only on a wide screen. */}
      <div className="nur-gross"><CockpitKpis c={c} weg={weg} /></div>

      <Monatskarte modus={props.modus} />
      <Ablaufliste modus={props.modus} />

      <div className="cockpit-raster">
        <div className="panel">
          <div className="panelkopf"><h3>Zu erledigen</h3></div>
          {handeln.length === 0 && <p className="hinweis">Nichts offen.</p>}
          <ul className="hinweisliste">
            {handeln.map((h) => <Hinweis key={h.schluessel} h={h} oeffne={props.oeffne} reload={reload} />)}
          </ul>
        </div>
        <div>
          {!!aufgaben?.length && (
            <div className="panel">
              <div className="panelkopf"><h3>Meine Aufgaben</h3><span className="spacer" /><L zu={{ seite: 'aufgaben' }}>Zum Board</L></div>
              <ul className="hinweisliste">
                {aufgaben.map((v) => (
                  <li key={'m' + v.id}>
                    <span className="punkt"><I.UserCheck size={14} /></span>
                    <div className="inhalt"><L zu={{ vorgang: v.id, objektId: v.objekt_id }}>{v.titel}</L>
                      <div className="klein hinweis">{v.faellig ? `fällig ${datum(v.faellig)}` : 'ohne Frist'}{v.objekt ? ` · ${v.objekt}` : ''}</div></div>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="panel">
            <div className="panelkopf"><h3>Nächste 14 Tage</h3><L zu={{ seite: 'kalender' }} className="klein">Kalender</L></div>
            {c.bald.length === 0 && <p className="hinweis">Keine Termine, Fristen oder fälligen Vorgänge.</p>}
            <ul className="hinweisliste">
              {c.bald.slice(0, 12).map((t: Row, i: number) => {
                const Icon = { termin: I.CalendarDays, vorgang: I.ListChecks, frist: I.AlarmClock, projekt: I.HardHat, umzug: I.Truck }[t.art as string] ?? I.CalendarDays;
                return (
                  <li key={i} className={t.wichtig ? 'wichtig' : ''}>
                    <span className="punkt"><Icon size={14} /></span>
                    <div className="inhalt">{t.ziel ? <L zu={t.ziel}>{t.titel}</L> : t.titel}
                      <div className="klein hinweis">{datum(t.datum)}{t.uhrzeit ? ` ${t.uhrzeit}` : ''}{t.objekt ? ` · ${t.objekt}` : ''}</div></div>
                  </li>
                );
              })}
              {c.bald.length > 12 && <li><span className="punkt" /><div className="inhalt"><L zu={{ seite: 'kalender' }}>{c.bald.length - 12} weitere im Kalender</L></div></li>}
            </ul>
          </div>
          {!!pflichten?.length && (
            <div className="panel">
              <div className="panelkopf"><h3>Pflichten am Haus</h3></div>
              <ul className="hinweisliste">
                {pflichten.map((p) => (
                  <li key={'p' + p.id} className={p.zustand === 'ueberfaellig' ? 'wichtig' : ''}>
                    <span className="punkt"><I.ClipboardCheck size={14} /></span>
                    <div className="inhalt"><L zu={{ seite: 'pflichten', objektId: p.objekt_id }}>{p.titel}</L>
                      <div className="klein hinweis">{p.naechste ? `${p.naechste === heute() ? 'heute fällig' : PFLICHT_ZUSTAND[p.zustand]?.[0] ?? ''} · ${datum(p.naechste)}` : 'ohne Termin'} · {p.objekt}{p.einheit ? `, ${p.einheit}` : ''}</div></div>
                    {p.naechste && <button className="klein" onClick={() => setErledigen(p)}>Erledigt …</button>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {chancen.length > 0 && (
            <div className="panel nur-gross">
              <div className="panelkopf"><h3>Chancen & Hinweise</h3></div>
              <ul className="hinweisliste">{chancen.map((h) => <Hinweis key={h.schluessel} h={h} oeffne={props.oeffne} reload={reload} />)}</ul>
            </div>
          )}
        </div>
      </div>

      <div className="nur-gross">
        <CockpitVorschau c={c} />
        {!weg && <CockpitFruehwarnung c={c} />}
        <CockpitRadar c={c}>{weg ? verlauf : null}</CockpitRadar>
        <ObjektKacheln modus={props.modus} oeffne={props.oeffne} />
        {!weg && <div className="kz-raster">{verlauf}</div>}
      </div>
      {erledigen && <PflichtErledigen pflicht={erledigen} onClose={(ok) => { setErledigen(null); if (ok) ladePflichten(); }} />}
    </section>
  );
  return schmal ? <Heute objekte={props.objekte} bald={c.bald} vorgaenge={vorgaenge ?? []} pflichten={pflichten ?? []} dringend={rot}>{cockpit}</Heute> : cockpit;
}

function Hinweis(props: { h: Row; oeffne: (seite: string, objektId?: number) => void; reload: () => void }) {
  const h = props.h;
  const setzen = async (status: string, tage?: number) => { await call('hinweisSetzen', h.schluessel, status, tage); props.reload(); };
  return (
    <li className={`hinweis-${h.stufe}`}>
      <span className="punkt" title={STUFE[h.stufe][1]} aria-hidden="true">{STUFE[h.stufe][0]}</span><span className="sr-only">{STUFE[h.stufe][1]}: </span>
      <div className="inhalt">
        <div>{mitLinks(h.text, h.links)}</div>
        <div className="klein hinweis">{h.kategorie}{h.objekt ? <> · <L zu={{ objekt: h.objekt_id }}>{h.objekt}</L></> : ''}</div>
      </div>
      <div className="aktionen">
        {h.ziel && <button onClick={() => props.oeffne(h.ziel, h.objekt_id)}>Öffnen</button>}
        {!h.dauerhaft && <button title="30 Tage ausblenden" onClick={() => setzen('ignoriert', 30)}>Später</button>}
        {!h.dauerhaft && <button title="Als erledigt markieren" aria-label="Als erledigt markieren" onClick={() => setzen('erledigt')}><SYMBOL.erledigt size={15} /></button>}
      </div>
    </li>
  );
}

// Grouped bars per month: inflows (slot 1, graphite) and outflows (slot 2, orange); hover shows both values.
const FARBEN = { ein: 'var(--c1)', aus: 'var(--c2)' };
const MONATE = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

function Zahlungsverlauf(props: { verlauf: Row[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const [tabelle, setTabelle] = useState(false);
  const v = props.verlauf;
  const max = Math.max(1, ...v.flatMap((m) => [m.ein_ct, m.aus_ct]));
  // Axis maximum: four gridline steps of 1, 2, 2.5 or 5 × 10^n euros that just cover the largest bar.
  const roh = max / 4;
  const basis = 10 ** Math.floor(Math.log10(roh));
  const schritt = [1, 2, 2.5, 5, 10].map((f) => f * basis).find((x) => x >= roh)!;
  const oben = schritt * 4;
  const B = 1000, H = 170, L = 64, U = 24, T = 10;
  const breite = (B - L) / v.length;
  const balken = Math.min(10, (breite - 14) / 2);
  const y = (ct: number) => T + (H - T - U) * (1 - ct / oben);
  const kurz = (ct: number) => new Intl.NumberFormat('de-DE', { notation: 'compact', maximumFractionDigits: 1 }).format(ct / 100) + ' €';
  const leer = v.every((m) => !m.ein_ct && !m.aus_ct);

  if (leer) return <p className="hinweis">Noch keine Bankbuchungen – der Verlauf erscheint, sobald Zahlungen gebucht sind.</p>;
  return (
    <div className="diagramm">
      <div className="legende">
        <span><i style={{ background: FARBEN.ein }} /> Einzahlungen</span>
        <span><i style={{ background: FARBEN.aus }} /> Auszahlungen</span>
        <span className="spacer" />
        <button className="link" onClick={() => setTabelle(!tabelle)}>{tabelle ? 'Diagramm' : 'Tabelle'}</button>
      </div>
      {tabelle ? (
        <table>
          <thead><tr><th>Monat</th><th className="num">Einzahlungen</th><th className="num">Auszahlungen</th><th className="num">Saldo</th></tr></thead>
          <tbody>{v.map((m) => <tr key={m.monat}><td>{m.monat.slice(5)}/{m.monat.slice(0, 4)}</td><td className="num">{euro(m.ein_ct)}</td><td className="num">{euro(m.aus_ct)}</td><td className="num">{euro(m.ein_ct - m.aus_ct)}</td></tr>)}</tbody>
        </table>
      ) : (
        <svg viewBox={`0 0 ${B} ${H}`} role="img" aria-label="Ein- und Auszahlungen pro Monat" onMouseLeave={() => setHover(null)}>
          {[0, 0.25, 0.5, 0.75, 1].map((q) => (
            <g key={q}>
              <line x1={L} x2={B} y1={y(oben * q)} y2={y(oben * q)} style={{ stroke: q === 0 ? 'var(--achse)' : 'var(--raster)' }} strokeWidth={1} />
              <text x={L - 8} y={y(oben * q) + 4} textAnchor="end" fontSize={11} style={{ fill: 'var(--achsentext)' }}>{kurz(oben * q)}</text>
            </g>
          ))}
          {v.map((m, i) => {
            const x = L + i * breite + breite / 2;
            const bar = (ct: number, dx: number, farbe: string) => {
              const h = Math.max(0, y(0) - y(ct));
              if (!h) return null;
              // Rounded top, square base on the axis.
              const r = Math.min(4, h, balken / 2);
              const x0 = x + dx, x1 = x0 + balken, y0 = y(ct), yb = y(0);
              return <path d={`M${x0},${yb} V${y0 + r} Q${x0},${y0} ${x0 + r},${y0} H${x1 - r} Q${x1},${y0} ${x1},${y0 + r} V${yb} Z`} style={{ fill: farbe }} />;
            };
            return (
              <g key={m.monat} onMouseEnter={() => setHover(i)}>
                <rect x={L + i * breite} y={T} width={breite} height={H - T - U} fill={hover === i ? 'rgba(0,0,0,0.04)' : 'transparent'} />
                {bar(m.ein_ct, -balken - 1, FARBEN.ein)}
                {bar(m.aus_ct, 1, FARBEN.aus)}
                <text x={x} y={H - 8} textAnchor="middle" fontSize={11} style={{ fill: 'var(--achsentext)' }}>{MONATE[Number(m.monat.slice(5)) - 1]}</text>
              </g>
            );
          })}
        </svg>
      )}
      {hover != null && !tabelle && (
        <div className="tooltip" style={{ left: `${((L + hover * breite + breite / 2) / B) * 100}%` }}>
          <b>{MONATE[Number(v[hover].monat.slice(5)) - 1]} {v[hover].monat.slice(0, 4)}</b>
          <div><i style={{ background: FARBEN.ein }} /> Ein {euro(v[hover].ein_ct)}</div>
          <div><i style={{ background: FARBEN.aus }} /> Aus {euro(v[hover].aus_ct)}</div>
          <div className="klein">Saldo {euro(v[hover].ein_ct - v[hover].aus_ct)}</div>
        </div>
      )}
    </div>
  );
}
