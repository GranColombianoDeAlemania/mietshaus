import { useEffect, useState, type ReactNode } from 'react';
import { Auswahl, Fenster, FensterTitel } from './ui';
import { call, parseCent, parseZahl, type Row } from './api';
import { strasseTeilen, strasseVerbinden } from './adresse';
import { orteZurPlz } from './plz';
import { bestaetigen } from './frage';
import { Merkfeld, werteArt } from './Merkfeld';

export type Field = {
  key: string;
  label: string;
  // 'strasse': street and house number in two inputs, stored together in one column.
  // 'plz': a German postcode fills the place field named in `ort` (or offers its places).
  type?: 'text' | 'number' | 'money' | 'date' | 'select' | 'textarea' | 'check' | 'strasse' | 'plz';
  ort?: string;
  options?: [value: string | number, label: string][];
  required?: boolean;
  wide?: boolean;
  section?: string;
  // text: which values entered elsewhere are offered (Merkfeld), if the name of the field does not say it.
  werte?: string;
  // select: an entry at the end of the list that creates a missing record (e.g. a new tenant) without leaving the form.
  neu?: { label: string; onClick: (text: string) => void };
};

// Converts a stored row into editable strings; money is stored in cents and edited in euros.
function toForm(fields: Field[], row: Row): Row {
  const f: Row = {};
  for (const d of fields) {
    const v = row[d.key];
    if (d.type === 'check') f[d.key] = !!v;
    else if (d.type === 'money') f[d.key] = v == null ? '' : (v / 100).toFixed(2).replace('.', ',');
    else if (d.type === 'number') f[d.key] = v == null ? '' : String(v).replace('.', ',');
    else if (d.type === 'strasse') [f[d.key], f[`${d.key}_nr`]] = strasseTeilen(v);
    else f[d.key] = v ?? '';
  }
  return f;
}

function fromForm(fields: Field[], f: Row): Row {
  const r: Row = {};
  for (const d of fields) {
    const v = f[d.key] ?? '';
    if (d.type === 'check') r[d.key] = v ? 1 : 0;
    else if (d.type === 'money') r[d.key] = parseCent(v);
    else if (d.type === 'number') r[d.key] = parseZahl(v);
    else if (d.type === 'select') r[d.key] = v === '' ? null : isNaN(Number(v)) ? v : Number(v);
    else if (d.type === 'strasse') r[d.key] = strasseVerbinden(v, f[`${d.key}_nr`]);
    else r[d.key] = typeof v === 'string' ? v.trim() : v;
  }
  return r;
}

// "Zuletzt geändert von Erika am 3. Nov., 14:20" from the change columns of a record; the names are loaded once.
let namen: Promise<{ benutzer: Record<string, string>; geraete: Record<string, string> }> | null = null;
export function Geaendert(props: { row: Row }) {
  const [wer, setWer] = useState<string | null>(null);
  const r = props.row;
  useEffect(() => {
    if (!r.geaendert_am) return;
    namen ??= call('aenderungsNamen').catch(() => ({ benutzer: {}, geraete: {} }));
    namen.then((n) => setWer((r.geaendert_benutzer != null && n.benutzer[r.geaendert_benutzer]) || (r.geaendert_von && n.geraete[r.geaendert_von]) || null));
  }, [r.geaendert_am, r.geaendert_benutzer, r.geaendert_von]);
  if (!r.id || !r.geaendert_am) return null;
  const wann = new Date(r.geaendert_am).toLocaleString('de-DE', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  return <span className="klein hinweis geaendert">Zuletzt geändert{wer ? ` von ${wer}` : ''} am {wann}</span>;
}

// ---------- own fields (Zusatzfelder) ----------
export type ZusatzTabelle = 'objekte' | 'einheiten' | 'personen' | 'mietverhaeltnisse' | 'eigentum';
const ZF = 'zf__';
const zusatzLesen = (row: Row): Row => { try { return JSON.parse(row?.zusatz ?? '{}') ?? {}; } catch { return {}; } };
const zusatzWerte = (row: Row): Row => Object.fromEntries(Object.entries(zusatzLesen(row)).map(([k, v]) => [ZF + k, v]));
function useZusatzfelder(tabelle?: ZusatzTabelle): Field[] {
  const [defs, setDefs] = useState<Row[]>([]);
  useEffect(() => {
    if (!tabelle) return;
    call<Row[]>('liste', 'zusatzfelder', { tabelle }, 'reihenfolge').then(setDefs, () => setDefs([]));
  }, [tabelle]);
  return defs.map((d) => ({
    key: ZF + d.schluessel, label: d.bezeichnung, section: 'Weitere Angaben',
    type: ({ zahl: 'number', datum: 'date', ja_nein: 'check', auswahl: 'select' } as Record<string, Field['type']>)[d.typ] ?? 'text',
    ...(d.typ === 'auswahl' ? { options: String(d.optionen ?? '').split(/[\n,;]/).map((x) => x.trim()).filter(Boolean).map((x) => [x, x] as [string, string]) } : {}),
  }));
}
// Moves the own fields of a form into the JSON column; values of fields no longer defined are kept.
function zusatzPacken(werte: Row, alt: Row, zf: Field[]): Row {
  if (!zf.length) return werte;
  const zusatz = { ...zusatzLesen(alt) };
  const rest: Row = {};
  for (const [k, v] of Object.entries(werte)) {
    if (!k.startsWith(ZF)) { rest[k] = v; continue; }
    if (v === '' || v == null || v === 0 && zf.find((x) => x.key === k)?.type === 'check') delete zusatz[k.slice(ZF.length)];
    else zusatz[k.slice(ZF.length)] = v;
  }
  return { ...rest, zusatz: Object.keys(zusatz).length ? JSON.stringify(zusatz) : null };
}
// The own fields of a record with their labels, for showing them on its page.
export function useZusatzAnzeige(tabelle: ZusatzTabelle, row: Row | null | undefined): [string, string][] {
  const zf = useZusatzfelder(tabelle);
  const w = zusatzLesen(row ?? {});
  return zf.filter((d) => w[d.key.slice(ZF.length)] !== undefined && w[d.key.slice(ZF.length)] !== '')
    .map((d) => { const v = w[d.key.slice(ZF.length)]; return [d.label, d.type === 'check' ? (v ? 'ja' : 'nein') : d.type === 'date' ? String(v).split('-').reverse().join('.') : String(v).replace(/^(-?\d+)\.(\d+)$/, '$1,$2')]; });
}

export function FormDialog(props: {
  title: string;
  // A function lets the visible fields depend on what is currently entered.
  fields: Field[] | ((current: Row) => Field[]);
  row: Row;
  onSave: (row: Row) => Promise<unknown>;
  onDelete?: () => Promise<unknown>;
  onClose: () => void;
  // Extra content below the fields; a function gets the values as currently entered (as text) and can set some.
  extra?: ReactNode | ((current: Row, setze: (werte: Row) => void) => ReactNode);
  // Own fields of this table (Settings → Zusatzfelder), shown as „Weitere Angaben“ and kept as JSON in `zusatz`.
  zusatz?: ZusatzTabelle;
}) {
  const zf = useZusatzfelder(props.zusatz);
  const row: Row = props.zusatz ? { ...props.row, ...zusatzWerte(props.row) } : props.row;
  const felderFuer = (r: Row) => [...(typeof props.fields === 'function' ? props.fields(r) : props.fields), ...zf];
  const [f0, setF] = useState(() => toForm(felderFuer(row), row));
  const [fehler, setFehler] = useState('');
  // Places offered for a postcode, by the key of the place field.
  const [orte, setOrte] = useState<Record<string, string[]>>({});
  // A field that appears later (e.g. once a date is entered) starts with the stored value.
  const fields = felderFuer({ ...row, ...f0 });
  const f: Row = { ...toForm(fields.filter((d) => !(d.key in f0)), row), ...f0 };

  const missing = fields.filter((d) => d.required && (f[d.key] === '' || f[d.key] == null));
  const falschesJahr = fields.filter((d) => d.type === 'date' && f[d.key] && !/^(1[89]|20|21)\d\d-/.test(f[d.key]));
  const namen = (l: Field[]) => l.map((d) => d.label.replace(/ \(.*/, '')).join(', ');
  const hindernis = [missing.length && `Es fehlt noch: ${namen(missing)}.`, falschesJahr.length && `Jahr bitte vierstellig: ${namen(falschesJahr)}.`].filter(Boolean).join(' ');

  // Saving only once at a time: a second click while the first is on its way would create the record twice.
  const [laeuft, setLaeuft] = useState(false);
  async function run(action: () => Promise<unknown>) {
    if (laeuft) return;
    setLaeuft(true);
    try {
      await action();
      props.onClose();
    } catch (e: any) {
      setFehler(String(e?.message ?? e).replace(/^Error invoking remote method 'db': (Error: )?/, ''));
    } finally {
      setLaeuft(false);
    }
  }

  let section: string | undefined;
  return (
    <Fenster onClose={props.onClose}>
      <form
        className="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          if (!hindernis) run(() => props.onSave(zusatzPacken({ ...(props.row.id ? { id: props.row.id } : {}), ...fromForm(fields, f) }, props.row, zf)));
        }}
      >
        <FensterTitel>{props.title}</FensterTitel>
        <div className="grid">
          {fields.flatMap((d) => {
            const out = [];
            if (d.section && d.section !== section) {
              section = d.section;
              out.push(<h3 key={'s' + d.key}>{d.section}</h3>);
            }
            const set = (v: unknown) => {
              setF({ ...f, [d.key]: v });
              if (d.type === 'plz' && d.ort) {
                const ort = d.ort;
                orteZurPlz(v).then((liste) => {
                  setOrte((o) => ({ ...o, [ort]: liste }));
                  if (liste.length === 1) setF((alt) => (String(alt[ort] ?? '').trim() ? alt : { ...alt, [ort]: liste[0] }));
                });
              }
            };
            // A chosen value brings what belongs to it (BIC and bank, postcode and place) into fields still empty.
            const uebernehmen = (werte: Row, dazu: Row = {}) => setF({ ...f, ...Object.fromEntries(Object.entries(dazu).filter(([k]) => fields.some((x) => x.key === k) && !String(f[k] ?? '').trim())), ...werte });
            const art = d.werte ?? (!d.type || d.type === 'text' ? werteArt(d.key) : undefined);
            const label = d.label + (d.required ? ' *' : '');
            let input;
            // Longer lists get a search; short ones (yes/no, a few kinds) stay a plain list.
            if (d.type === 'select' && (d.neu || d.options!.length > 6))
              input = <Auswahl value={f[d.key]} options={d.options!} onChange={set} pflicht={d.required} neu={d.neu} />;
            else if (d.type === 'select')
              input = (
                <select value={f[d.key] ?? ''} onChange={(e) => set(e.target.value)}>
                  <option value="" disabled={d.required}>{d.required ? '– bitte wählen –' : '–'}</option>
                  {d.options!.map(([v, l]) => (
                    <option key={v} value={v}>{l}</option>
                  ))}
                </select>
              );
            else if (d.type === 'strasse')
              input = (
                <span className="strasse-nr">
                  <Merkfeld art="strasse" label={d.label} value={f[d.key] ?? ''} onChange={(v, dazu) => {
                    if (!dazu) return set(v);
                    const [str, nr] = strasseTeilen(v);
                    uebernehmen({ [d.key]: str, [`${d.key}_nr`]: nr }, dazu);
                  }} />
                  <input aria-label="Hausnummer" placeholder="Nr." value={f[`${d.key}_nr`] ?? ''} onChange={(e) => setF({ ...f, [`${d.key}_nr`]: e.target.value })} />
                </span>
              );
            else if (d.type === 'textarea') input = <textarea rows={3} value={f[d.key] ?? ''} onChange={(e) => set(e.target.value)} />;
            else if (d.type === 'check')
              return [...out, (
                <label key={d.key} className="check">
                  <input type="checkbox" checked={!!f[d.key]} onChange={(e) => set(e.target.checked)} /> {d.label}
                </label>
              )];
            else if (art) input = <Merkfeld art={art} value={String(f[d.key] ?? '')} zuerst={orte[d.key]?.length > 1 ? orte[d.key] : undefined} onChange={(v, dazu) => uebernehmen({ [d.key]: v }, dazu)} />;
            else
              input = (
                <input
                  type={d.type === 'date' ? 'date' : 'text'}
                  inputMode={d.type === 'money' || d.type === 'number' ? 'decimal' : d.type === 'plz' ? 'numeric' : undefined}
                  className={d.type === 'money' || d.type === 'number' ? 'num' : undefined}
                  value={f[d.key] ?? ''}
                  onChange={(e) => set(e.target.value)}
                  list={orte[d.key]?.length > 1 ? `orte-${d.key}` : undefined}
                />
              );
            if (!art && orte[d.key]?.length > 1)
              input = <>{input}<datalist id={`orte-${d.key}`}>{orte[d.key].map((o) => <option key={o} value={o} />)}</datalist></>;
            return [...out, (
              <label key={d.key} className={d.wide || d.type === 'textarea' ? 'wide' : undefined}>
                <span>{label}{d.type === 'money' ? ' (€)' : d.type === 'strasse' ? ' und Hausnummer' : ''}</span>
                {input}
              </label>
            )];
          })}
        </div>
        {typeof props.extra === 'function' ? props.extra({ ...props.row, ...f }, (werte) => setF((alt) => ({ ...alt, ...werte }))) : props.extra}
        {fehler && <p className="fehler" role="alert">{fehler}</p>}
        {hindernis && <p className="klein hinweis form-fehlt">{hindernis}</p>}
        <div className="buttons">
          <Geaendert row={props.row} />
          {props.onDelete && props.row.id && (
            <button type="button" className="danger" onClick={async () => await bestaetigen('Diesen Eintrag löschen?') && run(props.onDelete!)}>
              Löschen
            </button>
          )}
          <span className="spacer" />
          <button type="button" onClick={props.onClose}>Abbrechen</button>
          <button type="submit" className="primary" disabled={!!hindernis || laeuft} title={hindernis}>
            Speichern
          </button>
        </div>
      </form>
    </Fenster>
  );
}
