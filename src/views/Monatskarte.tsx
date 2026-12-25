// The month at a glance in the cockpit: per house rent charged, bank lines up to when, lines still open, who to remind.
// Every point opens its page; nothing is booked here (electron/monat.cjs).
import { call, datum, euro, heute, type Modus, type Row } from '../api';
import { useLoad } from '../useLoad';
import { L } from '../navi';
import { Punkt, Wer } from '../Ablauf';

export const BANK_ALT = 7; // days after which the bank data counts as old
export const bankText = (b: Row | null | undefined) => (!b?.bis ? 'noch keine Umsätze gebucht' : `bis ${datum(b.bis)}`);
export const bankAlt = (b: Row | null | undefined) => !b?.bis || b.tage > BANK_ALT;

export function Monatskarte(props: { modus: Modus }) {
  const [rows] = useLoad<Row[]>(() => call('monatsStand', props.modus), [props.modus]);
  if (!rows?.length) return null;
  const weg = props.modus === 'weg';
  const monat = `${heute().slice(5, 7)}/${heute().slice(0, 4)}`;
  return (
    <div className="panel nur-gross">
      <div className="panelkopf"><h3>Dieser Monat ({monat})</h3>{rows.some((r) => r.soll_fehlt || bankAlt(r.bank) || r.umsaetze_offen || r.mahnen) && <span className="klein hinweis">Offenes: <Wer s={{ wer: 'du' }} /></span>}</div>
      <div className="scroll-x"><table className="kompakt">
        <thead><tr><th>Haus</th><th>{weg ? 'Hausgeld' : 'Miete'}</th><th>Kontoauszug</th><th>Umsätze</th><th>Mahnen</th></tr></thead>
        <tbody>{rows.map((r) => {
          const ziel = (seite: string) => ({ seite, objektId: r.objekt_id, modus: props.modus });
          return (
            <tr key={r.objekt_id}>
              <td><b>{r.objekt}</b></td>
              <td><Punkt stand={r.soll_fehlt ? 'offen' : 'fertig'} /> <L zu={ziel('soll')}>{r.soll_fehlt ? `${r.soll_fehlt === 1 ? '1 Forderung' : `${r.soll_fehlt} Forderungen`} noch nicht gebucht` : 'gebucht'}</L></td>
              <td><Punkt stand={bankAlt(r.bank) ? 'offen' : 'fertig'} /> <L zu={ziel('bank')}>{bankText(r.bank)}</L>{bankAlt(r.bank) && r.bank.bis && <span className="klein hinweis"> · vor {r.bank.tage} Tagen</span>}</td>
              <td><Punkt stand={r.umsaetze_offen ? 'offen' : 'fertig'} /> <L zu={ziel('bank')}>{r.umsaetze_offen ? `${r.umsaetze_offen} noch offen` : 'keine offen'}</L></td>
              <td><Punkt stand={r.mahnen ? 'offen' : 'fertig'} /> <L zu={ziel('op')}>{r.mahnen ? `${r.mahnen === 1 ? '1 Konto' : `${r.mahnen} Konten`}, ${euro(r.mahnen_ct)}` : 'niemand'}</L>
                {r.zwei_mieten > 0 && <div className="klein fehlertext">{r.zwei_mieten === 1 ? '1 Konto' : `${r.zwei_mieten} Konten`} mit zwei Monatsmieten Rückstand</div>}</td>
            </tr>
          );
        })}</tbody>
      </table></div>
    </div>
  );
}
