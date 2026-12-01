// What a payment was meant for (§ 366 Abs. 1 BGB): the tenant or owner may say which debt they pay – e.g. only the
// back payment of the statement. Without such a purpose payments settle the oldest debt (§ 366 Abs. 2 BGB).
import { useState } from 'react';
import { betrag, call, datum, euro, fehler, parseCent, type Row } from '../api';
import { useLoad } from '../useLoad';
import { Dialog } from '../ui';

const eingabe = (ct: number | null | undefined) => (ct ? (ct / 100).toFixed(2).replace('.', ',') : '');

export function Zahlungszweck(props: { zahlungId: number; onClose: (geaendert: boolean) => void }) {
  const [d] = useLoad<Row | null>(() => call('zahlungZuordnung', props.zahlungId), [props.zahlungId]);
  const [werte, setWerte] = useState<Record<number, string> | null>(null);
  if (!d) return null;
  const w = werte ?? Object.fromEntries(d.posten.filter((p: Row) => p.zugeordnet_ct).map((p: Row) => [p.id, eingabe(p.zugeordnet_ct)]));
  const summe = Object.values(w).reduce((s, x) => s + (parseCent(x) || 0), 0);
  const zuviel = summe > d.zahlung.betrag_ct;
  const speichern = async (liste: Row[]) => {
    try { await call('zahlungZuordnen', props.zahlungId, liste); props.onClose(true); } catch (e) { fehler(e); }
  };
  return (
    <Dialog titel="Zweck der Zahlung" breit onClose={() => props.onClose(false)} aktionen={<>
      <button onClick={() => speichern([])}>Keine Bestimmung (älteste Schuld zuerst)</button>
      <button className="primary" disabled={zuviel} onClick={() => speichern(Object.entries(w).map(([id, x]) => ({ posten_id: Number(id), betrag_ct: parseCent(x) || 0 })).filter((x) => x.betrag_ct > 0))}>Speichern</button>
    </>}>
      <p className="hinweis">Zahlung vom {datum(d.zahlung.datum)} über <b>{euro(d.zahlung.betrag_ct)}</b>{d.zahlung.text ? ` – ${d.zahlung.text}` : ''}.
        Hat die Person bestimmt, wofür sie zahlt (z. B. im Verwendungszweck „Nachzahlung 2025“), wird die Zahlung zuerst damit verrechnet (§ 366 Abs. 1 BGB).
        Der Rest und Zahlungen ohne Bestimmung gleichen wie bisher die laufende Miete und dann die älteste Forderung aus.</p>
      <table>
        <thead><tr><th>Fällig</th><th>Forderung</th><th className="num">Betrag</th><th className="num">dafür bestimmt</th></tr></thead>
        <tbody>{d.posten.map((p: Row) => (
          <tr key={p.id}><td>{datum(p.datum)}</td><td>{p.text}</td><td className="num">{betrag(p.betrag_ct)}
              {!w[p.id] && summe < d.zahlung.betrag_ct && <button className="link klein" onClick={() => setWerte({ ...w, [p.id]: eingabe(Math.min(p.betrag_ct, d.zahlung.betrag_ct - summe)) })}>dafür</button>}</td>
            <td className="num"><input className="num kurz" inputMode="decimal" aria-label={`Betrag für ${p.text}`} value={w[p.id] ?? ''}
              onChange={(e) => setWerte({ ...w, [p.id]: e.target.value })} /></td></tr>
        ))}</tbody>
        <tfoot><tr><td colSpan={3}>Bestimmt {zuviel ? '– mehr als gezahlt' : ''}</td><td className={`num ${zuviel ? 'negativ' : ''}`}><b>{euro(summe)}</b> von {euro(d.zahlung.betrag_ct)}</td></tr></tfoot>
      </table>
    </Dialog>
  );
}
