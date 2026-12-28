// A text field that knows what was entered before (electron/eingegeben.cjs): typing searches, choosing fills it in. Anything
// new can still be typed freely.
import { useEffect, useRef, useState } from 'react';
import { call, type Row } from './api';
import { falten } from './ui';

// The kind of value by the name of the field; a form can name another kind with `werte`.
const ARTEN: Record<string, string> = {
  iban: 'iban', ruecklage_iban: 'iban', bic: 'bic', bank: 'bank', strasse: 'strasse', ort: 'ort', name: 'name', name2: 'name', kontoinhaber: 'name', teilnehmer: 'name',
  vorname: 'vorname', nachname: 'nachname', firma: 'firma', absender: 'absender', empfaenger: 'absender', email: 'email', telefon: 'telefon', mobil: 'telefon', web: 'web', ust_id: 'ust_id', steuernr: 'steuernr',
  gesellschaft: 'gesellschaft', lage: 'lage',
};
export const werteArt = (key: string): string | undefined => (Object.hasOwn(ARTEN, key) ? ARTEN[key] : undefined);

export function Merkfeld(props: {
  art: string; value: string; onChange: (v: string, dazu?: Row) => void; label?: string; platzhalter?: string; id?: string; autoFocus?: boolean; className?: string;
  // Further values to offer first, e.g. the places of a postcode.
  zuerst?: string[]; [k: `on${string}`]: any;
}) {
  // Opens on a click, while typing and with the arrow keys – not when a dialog puts the cursor here.
  const { art, value, onChange, label, platzhalter, zuerst, onFocus, onBlur, ...rest } = props;
  const [werte, setWerte] = useState<Row[] | null>(null);
  const [offen, setOffen] = useState(false);
  // The whole list shows until something is typed: a filled field would else offer only itself.
  const [getippt, setGetippt] = useState(false);
  const [markiert, setMarkiert] = useState(-1);
  const liste = useRef<HTMLDivElement>(null);
  useEffect(() => { liste.current?.querySelector('.markiert')?.scrollIntoView({ block: 'nearest' }); }, [markiert]);
  const eng = art === 'iban' || art === 'bic' ? (t: string) => falten(t).replace(/\s/g, '') : falten;
  const alle = [...(zuerst ?? []).map((wert) => ({ wert, text: 'zur Postleitzahl', dazu: {} }) as Row), ...(werte ?? []).filter((w) => !zuerst?.includes(w.wert))];
  const passt = (w: Row) => eng(w.wert).includes(eng(value)) || falten(value).split(/\s+/).filter(Boolean).every((x) => falten(`${w.wert} ${w.suche ?? w.text}`).includes(x));
  const treffer = (getippt && value.trim() ? alle.filter(passt) : alle).filter((w) => w.wert !== value).slice(0, 60);
  const zeigen = offen && treffer.length > 0;
  const waehlen = (w: Row) => { onChange(w.wert, w.dazu); setOffen(false); setMarkiert(-1); };
  const laden = () => { call<Row[]>('bekannteWerte', art).then(setWerte, () => setWerte([])); };
  return (
    <span className="kontowahl merkfeld">
      <input {...rest} aria-label={label} value={value} placeholder={platzhalter} role="combobox" aria-expanded={zeigen} aria-autocomplete="list" autoComplete="off"
        onFocus={(e) => { laden(); setGetippt(false); setMarkiert(-1); onFocus?.(e); }} onBlur={(e) => { setOffen(false); onBlur?.(e); }} onClick={() => setOffen(true)}
        onChange={(e) => { if (!werte) laden(); setGetippt(true); setOffen(true); setMarkiert(-1); onChange(e.target.value); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            if (!treffer.length) return;
            e.preventDefault(); setOffen(true);
            setMarkiert((m) => Math.max(-1, Math.min(treffer.length - 1, m + (e.key === 'ArrowDown' ? 1 : -1))));
          } else if (e.key === 'Enter' && zeigen && treffer[markiert]) { e.preventDefault(); waehlen(treffer[markiert]); }
          else if (e.key === 'Escape' && zeigen) { e.preventDefault(); e.stopPropagation(); setOffen(false); }
        }} />
      {zeigen && (
        <span className="kontowahl-liste" ref={liste} role="listbox" onMouseDown={(e) => e.preventDefault()}>
          {treffer.map((w, i) => (
            <span key={w.wert} role="option" aria-selected={false} className={`option${i === markiert ? ' markiert' : ''}`} onMouseEnter={() => setMarkiert(i)}
              onClick={(e) => { e.preventDefault(); waehlen(w); }}>{w.wert}{w.text && <span className="hinweis klein"> {w.text}</span>}</span>
          ))}
        </span>
      )}
    </span>
  );
}
