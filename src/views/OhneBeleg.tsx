// „Ohne Beleg“ (db: belegluecken.cjs): paid costs without a paper, each with the one that fits – of one house or of all at
// once, house by house (E-52). Linked only by the click (E-50).
import { useState } from 'react';
import { betrag, call, datum, diesesJahr, euro, fehler, zahl, type Modus, type Row } from '../api';
import { bestaetigen } from '../frage';
import { L } from '../navi';
import { Zeitraum } from '../ui';
import { useLoad } from '../useLoad';
import { useStueckweise } from '../stueckweise';

// The list and its period, held by the page, whose tab shows the number.
export function useOhneBeleg(wo: { objektId: number } | { modus: Modus } | null) {
  // From last year on: that is the one the tax return and the statements are made for.
  const [von, setVon] = useState(`${diesesJahr() - 1}-01-01`);
  const [bis, setBis] = useState(`${diesesJahr()}-12-31`);
  const [rows, reload] = useLoad<Row[]>(async () => (!wo ? [] : 'objektId' in wo ? call('buchungenOhneBeleg', wo.objektId, { von, bis }) : call('buchungenOhneBelegAlle', wo.modus, { von, bis })),
    [wo, von, bis]);
  return { rows, reload, von, bis, setzeZeitraum: (a: string, b: string) => { setVon(a); setBis(b); }, titel: rows ? `Ohne Beleg (${zahl(rows.filter((b) => !b.nicht_noetig).length)})` : 'Ohne Beleg' };
}

export function OhneBeleg(props: { daten: ReturnType<typeof useOhneBeleg>; onChange?: () => void }) {
  const { rows, reload, von, bis, setzeZeitraum } = props.daten;
  const [alle, setAlle] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  const offen = (rows ?? []).filter((b) => !b.nicht_noetig), erledigt = (rows ?? []).length - offen.length;
  const sicher = offen.filter((b) => b.vorschlag?.sicher);
  const tun = async (f: () => Promise<unknown>) => { setLaeuft(true); try { await f(); } catch (e) { fehler(e); } setLaeuft(false); reload(); props.onChange?.(); };
  const verknuepfen = (b: Row) => call('belegVerknuepfen', b.id, b.vorschlag.id);
  const alleSicheren = async () => {
    const text = sicher.slice(0, 15).map((b) => `• ${b.objekt ? `${b.objekt}, ` : ''}${datum(b.datum)}, ${euro(Math.abs(b.betrag_ct))}: ${b.vorschlag.titel}`).join('\n');
    if (!await bestaetigen(`${sicher.length} Belege mit ihren Buchungen verknüpfen?\n\n${text}${sicher.length > 15 ? `\n… und ${zahl(sicher.length - 15)} weitere` : ''}`, { ja: 'Verknüpfen' })) return;
    await tun(async () => { for (const b of sicher) await verknuepfen(b); });
  };
  const datei = (b: Row) => tun(() => window.hv.dateienImportieren({ buchung_id: b.id, objekt_id: b.objekt_id, status: 'abgelegt' }, { dokument: true }));
  const gezeigt = alle ? rows ?? [] : offen;
  const { grenze, marke } = useStueckweise(gezeigt.length, [von, bis]);
  const jeHaus = new Map<string, { b: Row; i: number }[]>();
  gezeigt.slice(0, grenze).forEach((b, i) => { const haus = b.objekt ?? ''; jeHaus.set(haus, [...(jeHaus.get(haus) ?? []), { b, i }]); });
  return (
    <>
      <p className="hinweis">Bezahlte Kosten, zu denen keine Unterlage hinterlegt ist. Belege brauchst du für die Steuer und wenn Mieter die Abrechnung einsehen wollen.</p>
      <div className="toolbar">
        <Zeitraum von={von} bis={bis} onChange={setzeZeitraum} />
        {sicher.length > 1 && <button className="primary" disabled={laeuft} onClick={alleSicheren}>{zahl(sicher.length)} passende verknüpfen…</button>}
        <span className="spacer" />
        {erledigt > 0 && <label className="check"><input type="checkbox" checked={alle} onChange={(e) => setAlle(e.target.checked)} /> auch „kein Beleg nötig“ ({zahl(erledigt)})</label>}
      </div>
      {rows && !offen.length && <p className="leer">Zu allen bezahlten Kosten in diesem Zeitraum gibt es einen Beleg.</p>}
      {[...jeHaus].map(([haus, teil]) => <section key={haus} aria-label={haus || undefined}>
      {haus && <h2 className="hausblock-name">{haus} <span className="hinweis klein">{zahl(gezeigt.filter((b) => b.objekt === haus).length)}</span></h2>}
      <ul className="zu-pruefen ohne-beleg">
        {teil.map(({ b, i }) => (
          <li key={b.id} ref={marke(i)} data-ziel={`buchung:${b.id}`}>
            <div className="inhalt">
              <div className="kopf"><b>{b.text || 'ohne Text'}</b><b className="num">{betrag(b.betrag_ct)} €</b></div>
              <div className="klein hinweis">{datum(b.datum)} · {b.konten}{b.beleg ? ` · Beleg ${b.beleg} (nicht abgelegt)` : ''}</div>
              {b.vorschlag && <div className="klein">Passt dazu: <L zu={{ dokument: b.vorschlag.id, datei: b.vorschlag.datei }}>{b.vorschlag.titel}</L>{b.vorschlag.datum && !b.vorschlag.titel.includes(datum(b.vorschlag.datum)) ? ` vom ${datum(b.vorschlag.datum)}` : ''}{b.vorschlag.status === 'postfach' ? ', noch im Postfach' : ''}.
                {' '}<span className={b.vorschlag.sicher ? 'hinweis' : 'fehlertext'}>{b.vorschlag.grund}{b.vorschlag.sicher ? '.' : ', bitte ansehen.'}</span></div>}
            </div>
            <div className="knoepfe">
              {b.vorschlag && <button className={b.vorschlag.sicher ? 'primary' : ''} disabled={laeuft} onClick={() => tun(() => verknuepfen(b))}>Verknüpfen</button>}
              {!b.nicht_noetig && <button disabled={laeuft} onClick={() => datei(b)}>Datei wählen…</button>}
              <button disabled={laeuft} onClick={() => tun(() => call('belegNichtNoetig', b.id, !b.nicht_noetig))}>{b.nicht_noetig ? 'Doch nötig' : 'Kein Beleg nötig'}</button>
            </div>
          </li>
        ))}
      </ul>
      </section>)}
    </>
  );
}
