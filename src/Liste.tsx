// Generic list page: table of rows plus add/edit dialog, for the simpler record types.
import { useState, type ReactNode } from 'react';
import { call, type Row } from './api';
import { FormDialog, type Field } from './Form';
import { useLoad } from './useLoad';
import { Tabelle } from './Tabelle';

export type Spalte = [titel: string, wert: (r: Row) => ReactNode, klasse?: string];

export function Liste(props: {
  titel: string;
  table: string;
  laden?: () => Promise<Row[]>;
  filter?: Row;
  order?: string;
  spalten: Spalte[];
  fields: Field[] | ((r: Row) => Field[]);
  neu?: Row;
  neuLabel?: string;
  hinweis?: ReactNode;
  // Between the heading and the table.
  oben?: ReactNode;
  aktionen?: (r: Row, reload: () => void) => ReactNode;
  kopf?: (rows: Row[], reload: () => void) => ReactNode;
  zeilenKlasse?: (r: Row) => string;
}) {
  const [rows, reload] = useLoad<Row[]>(
    () => props.laden?.() ?? call('liste', props.table, props.filter ?? {}, props.order ?? 'id'),
    [props.table, JSON.stringify(props.filter ?? {})],
  );
  const [edit, setEdit] = useState<Row | null>(null);
  const [suche, setSuche] = useState('');
  return (
    <section>
      <div className="toolbar">
        <h1>{props.titel}</h1>
        <span className="spacer" />
        {(rows?.length ?? 0) > 12 && <input className="suche" placeholder="Filtern…" aria-label="Liste filtern" value={suche} onChange={(e) => setSuche(e.target.value)} />}
        {props.kopf?.(rows ?? [], reload)}
        <button className="primary" onClick={() => setEdit({ ...(props.filter ?? {}), ...(props.neu ?? {}) })}>{props.neuLabel ?? 'Neu'}</button>
      </div>
      {props.hinweis && <p className="hinweis klein">{props.hinweis}</p>}
      {props.oben}
      <Tabelle zeilen={rows} suche={suche} leer="Noch keine Einträge." onOeffnen={setEdit}
        zeilenProps={(r) => ({ className: props.zeilenKlasse?.(r) })}
        spalten={props.spalten.map(([t, f, k]) => ({ id: t, titel: t, wert: f, klasse: k,
          // Plain text and numbers sort; columns showing elements do not.
          sortWert: (r: Row) => { const x = f(r); return typeof x === 'string' || typeof x === 'number' ? x : null; } }))}
        aktionen={props.aktionen ? (r) => props.aktionen!(r, reload) : undefined} />
      {edit && (
        <FormDialog
          title={edit.id ? 'Bearbeiten' : props.neuLabel ?? 'Neu'}
          fields={props.fields}
          row={edit}
          onSave={(r) => call('save', props.table, { ...(props.filter ?? {}), ...r })}
          onDelete={() => call('remove', props.table, edit.id)}
          onClose={() => { setEdit(null); reload(); }}
        />
      )}
    </section>
  );
}
