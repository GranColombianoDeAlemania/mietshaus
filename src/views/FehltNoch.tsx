// „Fehlt noch“ (E-38): what the assistant left open for a house, what each entry is for, and one click to where it goes.
import { useState } from 'react';
import * as I from 'lucide-react';
import { call, fehler, heute, type Row } from '../api';
import { FormDialog, type Field } from '../Form';
import { L, useNavi } from '../navi';
import { useLoad } from '../useLoad';

const HAUS: Record<string, Field> = {
  strasse: { key: 'strasse', label: 'Straße', type: 'strasse', wide: true }, plz: { key: 'plz', label: 'PLZ', type: 'plz', ort: 'ort' }, ort: { key: 'ort', label: 'Ort' }, bank: { key: 'bank', label: 'Bank' }, iban: { key: 'iban', label: 'IBAN' }, bic: { key: 'bic', label: 'BIC' },
  baujahr: { key: 'baujahr', label: 'Baujahr', type: 'number' }, kaufpreis_ct: { key: 'kaufpreis_ct', label: 'Kaufpreis', type: 'money' }, kaufnebenkosten_ct: { key: 'kaufnebenkosten_ct', label: 'Kaufnebenkosten', type: 'money' }, kaufdatum: { key: 'kaufdatum', label: 'Übergang Nutzen und Lasten', type: 'date' },
  gebaeudeanteil: { key: 'gebaeudeanteil', label: 'Gebäudeanteil am Kaufpreis (%)', type: 'number' }, afa_satz: { key: 'afa_satz', label: 'AfA-Satz (Gebäude, %)', type: 'number' }, nk_abgerechnet_bis: { key: 'nk_abgerechnet_bis', label: 'Betriebskosten abgerechnet bis', type: 'date' },
  verwalter_bestellt_ab: { key: 'verwalter_bestellt_ab', label: 'Verwalter bestellt ab', type: 'date' }, verwalter_bestellt_bis: { key: 'verwalter_bestellt_bis', label: 'Verwalter bestellt bis', type: 'date' },
};

export function FehltNoch(props: { objektId: number; immer?: boolean; onGeaendert?: () => void }) {
  const navi = useNavi();
  const [s, reload] = useLoad<Row | null>(() => call('einrichtungStand', props.objektId, !!props.immer), [props.objektId]);
  const [alle, setAlle] = useState(!!props.immer);
  const [edit, setEdit] = useState<{ f: Row; row: Row } | null>(null);
  if (!s || (!s.offen.length && !props.immer && !s.entfaellt)) return null;
  const neu = () => { reload(); props.onGeaendert?.(); };
  const tun = async (...a: Parameters<typeof call>) => { try { await call(...a); neu(); } catch (e) { fehler(e); } };
  const eintragen = async (f: Row) => {
    if (f.stand) setEdit({ f, row: { ab: f.ab ?? heute() } });
    else if (f.felder) try { setEdit({ f, row: await call('get', 'objekte', props.objektId) }); } catch (e) { fehler(e); }
    else navi.zu(f.ziel);
  };
  const ohneAufgabe = s.offen.filter((f: Row) => !f.aufgabe_id);
  if (!s.offen.length) return props.immer || s.entfaellt ? <div className="panel fehlt-noch"><div className="panelkopf"><h3>Fehlt noch</h3></div><p className="hinweis"><I.Check size={15} /> Alle Angaben sind da.{s.entfaellt > 0 && <> <button className="link" onClick={() => tun('einrichtungEntfaellt', props.objektId, null)}>Ausgeblendete zeigen ({s.entfaellt})</button></>}</p></div> : null;
  return (
    <div className="panel fehlt-noch">
      <div className="panelkopf"><h3>Fehlt noch ({s.offen.length})</h3>{ohneAufgabe.length > 0 && <button className="link" onClick={() => tun('einrichtungAufgaben', props.objektId, ohneAufgabe.map((f: Row) => f.key))}>Als Aufgaben mit Termin anlegen</button>}</div>
      <ul className="liste">{(alle ? s.offen : s.offen.slice(0, 4)).map((f: Row) => (
        <li key={f.key}>
          <span className="text"><b>{f.titel}</b><span className="klein hinweis">{f.wofuer}</span>
            {f.links?.length > 0 && <span className="klein fehlt-links">{f.links.slice(0, 8).map((l: Row, i: number) => <L key={i} zu={l.ziel}>{l.text}</L>)}{f.links.length > 8 && <span>und {f.links.length - 8} weitere</span>}</span>}</span>
          <span className="fehlt-knoepfe">
            {f.aufgabe_id && <L zu={{ vorgang: f.aufgabe_id, objektId: props.objektId }} className="klein">Aufgabe</L>}
            {(f.felder || f.stand || f.ziel) && <button onClick={() => eintragen(f)}>Eintragen</button>}
            <button className="link klein" onClick={() => tun('einrichtungEntfaellt', props.objektId, f.key)}>Trifft nicht zu</button>
          </span>
        </li>))}</ul>
      {!alle && s.offen.length > 4 && <div className="buttons"><button className="link" onClick={() => setAlle(true)}>Alle {s.offen.length} zeigen</button></div>}
      {s.entfaellt > 0 && <button className="link klein" onClick={() => tun('einrichtungEntfaellt', props.objektId, null)}>Ausgeblendete zeigen ({s.entfaellt})</button>}
      {edit && <FormDialog title={edit.f.titel} row={edit.row} onClose={() => { setEdit(null); neu(); }}
        fields={edit.f.stand ? [{ key: 'betrag', label: edit.f.stand === 'giro' ? 'Kontostand am Abend vor diesem Tag' : 'Rücklage am Abend vor diesem Tag', type: 'money', required: true }, { key: 'ab', label: 'Bücher beginnen am', type: 'date', required: true }] : edit.f.felder.map((k: string) => HAUS[k])}
        onSave={(r) => (edit.f.stand ? call('anfangsstandBuchen', props.objektId, edit.f.stand, r.ab, r.betrag) : call('save', 'objekte', { ...r, id: props.objektId }))} />}
    </div>
  );
}
