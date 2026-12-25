// Cockpit: the running flows in three groups (E-31) – what is for the user, what waits for somebody else, what Mietshaus did
// by itself. One click leads straight to the step. Nothing is ticked or booked from here.
import { useState } from 'react';
import { call, heute, type Modus, type Row } from '../api';
import { useLoad } from '../useLoad';
import { useNavi, type Ziel } from '../navi';
import { aktionSetzen } from '../aktion';
import { fristText, Grund, seitText, Wer } from '../Ablauf';
import { nkOeffnen } from './NkVersand';
import { umlaufOeffnen, versammlungOeffnen } from './WegJahr';

const ART: Record<string, string> = { wechsel: 'Mieterwechsel', schaden: 'Reparatur', nk: 'Betriebskosten', weg: 'WEG-Jahr', umlauf: 'Umlaufbeschluss', post: 'Post' };
const ZEILEN = 8;

function oeffnen(navi: ReturnType<typeof useNavi>, z: Row) {
  if (z.ablauf === 'wechsel') { aktionSetzen(`mieterwechsel:${z.id}`); navi.zu({ seite: 'uebergabe', objektId: z.objektId, modus: 'miete' }); }
  else if (z.ablauf === 'nk') nkOeffnen(navi, z.objektId, z.id);
  else if (z.ablauf === 'umlauf') umlaufOeffnen(navi, z.objektId, z.id);
  else if (z.ablauf === 'weg') {
    if (z.seite === 'versammlungen' && z.id) versammlungOeffnen(navi, z.objektId, z.id, { einladung: 'einladung', protokoll: 'protokoll', beschluss: 'abstimmung' }[z.schritt as string] ?? 'daten');
    else navi.zu({ seite: z.seite, objektId: z.objektId, modus: 'weg' });
  } else navi.zu(z as Ziel);
}

export function Ablaufliste(props: { modus: Modus }) {
  const [r] = useLoad<Row>(() => call('laufendeAblaeufe'), []);
  const [alle, setAlle] = useState<Record<string, boolean>>({});
  const navi = useNavi();
  if (!r) return null;
  // A house can be both rented and owned: each cockpit shows its own flows, repairs and post are in both.
  const meine = (xs: Row[]) => xs.filter((x) => !x.modus || x.modus === props.modus);
  const fuerDich = meine(r.fuer_dich), wartet = meine(r.wartet), erledigt = r.erledigt as Row[];
  if (!fuerDich.length && !wartet.length && !erledigt.length) return null;
  const gruppe = (key: string, titel: string, xs: Row[], leer: string) => (
    <section aria-label={titel}>
      <h4>{titel} <span className="hinweis">{xs.length}</span></h4>
      {!xs.length && <p className="klein hinweis">{leer}</p>}
      <ul className="ablaufliste">
        {(alle[key] ? xs : xs.slice(0, ZEILEN)).map((x, i) => {
          const zeit = x.wer === 'wartet' ? seitText(x.seit) : fristText(x.faellig);
          return (
            <li key={i}>
              <button onClick={() => oeffnen(navi, x.ziel)}>
                <span className="was"><b>{x.text}</b><span className="klein hinweis">{[x.name.startsWith(ART[x.art]) ? null : ART[x.art], x.art === 'post' ? null : x.name, x.objekt].filter(Boolean).join(' · ')}</span><Grund s={x} /></span>
                <span className="wann"><Wer s={x} />{zeit && <span className={`klein ${x.wer !== 'wartet' && x.faellig < heute() ? 'fehlertext' : 'hinweis'}`}>{zeit}</span>}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {xs.length > ZEILEN && <button className="link klein" onClick={() => setAlle({ ...alle, [key]: !alle[key] })}>{alle[key] ? 'Weniger zeigen' : `Alle ${xs.length} zeigen`}</button>}
    </section>
  );
  return (
    <div className="panel">
      <div className="panelkopf"><h3>Laufende Abläufe</h3></div>
      <div className="ablaufgruppen">
        {gruppe('du', 'Für dich', fuerDich, 'Nichts offen.')}
        {gruppe('wartet', 'Wartet auf andere', wartet, 'Du wartest auf niemanden.')}
      </div>
      {!!erledigt.length && (
        <details className="ablauf-erledigt">
          <summary>Von Mietshaus erledigt <span className="hinweis">{erledigt.length} in den letzten 7 Tagen</span></summary>
          <ul className="ablaufliste">{erledigt.map((x) => (
            <li key={x.art}><button onClick={() => oeffnen(navi, x.ziel)}><span className="was">{x.text}</span><span className="wann"><Wer s={{ wer: 'mietshaus' }} /><span className="klein">ansehen</span></span></button></li>))}</ul>
        </details>
      )}
    </div>
  );
}
