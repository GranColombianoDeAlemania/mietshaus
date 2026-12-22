// „Dein Einstieg“ on the start page: a short list for somebody who was just invited (src/einstieg.ts).
import * as I from 'lucide-react';
import { call, fehler, type Row } from '../api';
import { passkeyMoeglich } from '../bruecke';
import { einstellungGruppeOeffnen } from '../einstellungsziele';
import { einstiegSchritte, type Schritt } from '../einstieg';
import { homeBildschirmNoetig, pushAbo, pushMoeglich } from '../mitteilungen';
import { useNavi } from '../navi';
import { useLoad } from '../useLoad';

async function laden() {
  const id = ((await window.hv.info()) as Row | null)?.benutzer?.id;
  const ich = id == null ? null : (await call<Row[]>('benutzerListe')).find((b) => b.id === id);
  if (!ich || ich.erste_schritte?.weg) return null;
  const [passkeys, abo] = await Promise.all([call<Row[]>('passkeyListe').catch(() => []), pushAbo().catch(() => null)]);
  return { name: String(ich.name), schritte: einstiegSchritte({ rolle: ich.rolle, verwalter: !!ich.verwalter, email: !!ich.email, notfallcodes: ich.notfallcodes ?? 0, passkeys: passkeys.length,
    push: !!abo, erledigt: ich.erste_schritte ?? {}, geraet: { passkey: passkeyMoeglich(), push: pushMoeglich() || homeBildschirmNoetig() } }) };
}

export function Einstieg() {
  // Local mode has no users, and offline there is nothing to set up: then the list simply stays away.
  const [stand, neu] = useLoad(() => laden().catch(() => null), []);
  const navi = useNavi();
  if (!stand) return null;
  const merken = async (id: string) => { try { await call('schrittErledigt', id, true); neu(); } catch (e) { fehler(e); } };
  const oeffnen = async (s: Schritt) => {
    if (s.id === 'rolle') await merken('rolle');
    if (s.gruppe) { einstellungGruppeOeffnen(s.gruppe); navi.zu({ seite: 'einstellungen' }); } else navi.zu({ seite: s.seite! });
  };
  const fertig = stand.schritte.filter((s) => s.fertig).length;
  const alles = fertig === stand.schritte.length;
  return (
    <div className="panel einstieg">
      <div className="panelkopf"><h3>Willkommen, {stand.name}!</h3><span className="klein hinweis">{fertig} von {stand.schritte.length} erledigt</span>
        <button className="link klein" onClick={() => merken('weg')}>{alles ? 'Fertig, ausblenden' : 'Nicht mehr zeigen'}</button></div>
      <ul className="checkliste">
        {stand.schritte.map((s) => (
          <li key={s.id} className={s.fertig ? 'fertig' : ''}>
            <span className="haken"><I.Check size={13} strokeWidth={3} aria-label={s.fertig ? 'erledigt' : 'offen'} /></span>
            <span className="text">{s.text}{!s.fertig && <><br /><span className="klein hinweis">{s.warum}</span></>}</span>
            {!s.fertig && <>
              <button className="klein" onClick={() => oeffnen(s)}>{s.knopf}</button>
              {s.id !== 'rolle' && <button className="link klein" aria-label={`${s.text}: überspringen`} onClick={() => merken(s.id)}>Überspringen</button>}
            </>}
          </li>
        ))}
      </ul>
    </div>
  );
}
