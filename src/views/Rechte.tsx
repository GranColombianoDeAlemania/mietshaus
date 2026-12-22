// Role, areas and world of a user (E-14): the fields, used when inviting (E-22) and when changing an existing user.
import { useState } from 'react';
import { call, fehler, type Row } from '../api';
import { BEREICHE, ROLLEN, sichtbareBereiche, type Bereich } from '../rollen';

export type Rechte = { rolle: string; bereiche: Partial<Record<Bereich, boolean>>; welten: string | null };

// The template ticks its areas; a tick changed by hand is kept as the user's own switch, so a later change of the
// template still applies to the rest.
export function RechteFelder(props: { wert: Rechte; setzen: (r: Rechte) => void }) {
  const { rolle, bereiche: eigene, welten } = props.wert;
  const sichtbar = sichtbareBereiche({ rolle, bereiche: eigene });
  const vorlage = new Set(ROLLEN[rolle]?.bereiche ?? []);
  const umschalten = (k: Bereich, an: boolean) => {
    const neu = { ...eigene };
    // Back to what the template says: no own switch any more.
    if (an === vorlage.has(k)) delete neu[k]; else neu[k] = an;
    props.setzen({ ...props.wert, bereiche: neu });
  };
  return (
    <>
      <div className="maske">
        <label>Rolle<select className="rollen-wahl" value={rolle} onChange={(e) => props.setzen({ ...props.wert, rolle: e.target.value, bereiche: {} })}>
          {Object.entries(ROLLEN).map(([k, r]) => <option key={k} value={k}>{r.name}</option>)}
        </select></label>
        <label>Welt<select value={welten ?? ''} onChange={(e) => props.setzen({ ...props.wert, welten: e.target.value || null })}>
          <option value="">Privat und WEG</option><option value="privat">nur Privat</option><option value="weg">nur WEG</option>
        </select></label>
      </div>
      <fieldset className="bereiche-wahl">
        <legend>Sichtbare Bereiche</legend>
        {BEREICHE.map(([k, name, was]) => (
          <label key={k} className="check"><input type="checkbox" checked={sichtbar.has(k)} onChange={(e) => umschalten(k, e.target.checked)} />
            <span>{name}{k in eigene && <span className="chip klein">{eigene[k] ? 'zusätzlich' : 'abgewählt'}</span>}<br /><span className="hinweis klein">{was}</span></span></label>
        ))}
        <p className="hinweis klein">Immer sichtbar: Cockpit, Aufgaben, Status, Ideen & Fehler und die Einstellungen (eigener Zugang, Passkeys, Abmelden).</p>
      </fieldset>
    </>
  );
}

const Erklaerung = () => (
  <p className="hinweis klein"><b>Bereiche</b> blendet die App nur aus. Wer einen Bereich nicht sieht, erreicht dieselben Daten noch über Claude oder Verknüpfungen.
    <br /><b>Welt</b> sperrt der Server: Bei „nur Privat“ zeigt und ändert der Zugang nichts aus der WEG – keine Häuser, Konten, Verträge, Projekte, Finanzen oder Dokumente.</p>
);

export function RechteBearbeiten(props: { b: Row; fertig: (text?: string) => void }) {
  const [wert, setWert] = useState<Rechte>({ rolle: props.b.rolle ?? 'voll', bereiche: props.b.bereiche ?? {}, welten: props.b.welten ?? null });
  return (
    <div className="panel">
      <b>Rolle und Bereiche für {props.b.name}</b>
      <Erklaerung />
      <RechteFelder wert={wert} setzen={setWert} />
      <div className="buttons"><span className="spacer" />
        <button onClick={() => props.fertig()}>Abbrechen</button>
        <button className="primary" onClick={async () => {
          try { await call('benutzerAendern', props.b.id, wert); props.fertig('Rolle gespeichert. Sie gilt nach dem nächsten Laden der Seite des Benutzers.'); } catch (err) { fehler(err); }
        }}>Speichern</button>
      </div>
    </div>
  );
}

export { Erklaerung as RechteErklaerung };
