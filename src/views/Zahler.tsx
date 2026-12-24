// Who else pays for an account: parents, an office, a guardian. Learned by the bank import or entered here.
import { useState } from 'react';
import { call, fehler, type Row } from '../api';
import { bestaetigen } from '../frage';
import { useLoad } from '../useLoad';
import { FormDialog } from '../Form';
import { ibanGueltig } from '../bankformate';

export function ZahlerListe(props: { kontoId: number }) {
  const [rows, reload] = useLoad<Row[]>(() => call('zahlerListe', props.kontoId), [props.kontoId]);
  const [edit, setEdit] = useState<Row | null>(null);
  if (!rows) return null;
  const loeschen = async (z: Row) => {
    if (!await bestaetigen(`„${z.name || z.iban}“ nicht mehr als Zahler vorschlagen? Gebuchte Zahlungen bleiben.`, { ja: 'Entfernen' })) return;
    try { await call('remove', 'zahler', z.id); reload(); } catch (e) { fehler(e); }
  };
  return (
    <div className="panel">
      <div className="panelkopf"><h3>Weitere Zahler</h3><span className="spacer" /><button className="link klein" onClick={() => setEdit({ konto_id: props.kontoId })}>Eintragen</button></div>
      {rows.length === 0 ? <p className="hinweis klein">Zahlt jemand anderes, z. B. Eltern oder Jobcenter? Der Kontoauszug merkt sich das nach der ersten Zuordnung selbst.</p> : (
        <ul className="liste">{rows.map((z) => (
          <li key={z.id}><span>{z.name || 'ohne Namen'}<div className="klein hinweis">{[z.iban, z.kennung && `Kennung ${z.kennung}`].filter(Boolean).join(' · ')}</div></span>
            <span><button className="link klein" onClick={() => setEdit(z)}>Ändern</button> <button className="link klein" onClick={() => loeschen(z)}>Entfernen</button></span></li>
        ))}</ul>
      )}
      {edit && <FormDialog title={edit.id ? 'Zahler ändern' : 'Zahler eintragen'} row={edit}
        fields={[{ key: 'name', label: 'Name auf dem Kontoauszug', required: true, wide: true }, { key: 'iban', label: 'IBAN' }, { key: 'kennung', label: 'Kennung im Verwendungszweck (z. B. Kundennummer)' }]}
        onSave={async (r) => {
          const iban = String(r.iban ?? '').replace(/\s/g, '').toUpperCase();
          if (iban && !ibanGueltig(iban)) throw new Error('Diese IBAN ist nicht gültig. Bitte prüfe die Ziffern.');
          return call('save', 'zahler', { ...r, iban: iban || null, kennung: String(r.kennung ?? '').trim().toUpperCase().replace(/\s+/g, ' ') || null });
        }} onClose={() => { setEdit(null); reload(); }} />}
    </div>
  );
}
