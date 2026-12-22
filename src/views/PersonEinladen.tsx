// Inviting a person in one go (E-22): name, e-mail, role, areas and world; the user name is suggested from the name.
import { useState } from 'react';
import { type Row } from '../api';
import { benutzernameVorschlag } from '../einladung';
import { ROLLEN } from '../rollen';
import { RechteErklaerung, RechteFelder, type Rechte } from './Rechte';

export type NeuePerson = Rechte & { login: string; name: string; email: string };
const LEER: NeuePerson = { login: '', name: '', email: '', rolle: 'mitarbeiter', bereiche: {}, welten: null };

export function PersonEinladen(props: { liste: Row[]; einladen: (p: NeuePerson) => Promise<boolean> }) {
  const [offen, setOffen] = useState(false);
  const [p, setP] = useState<NeuePerson>(LEER);
  // The suggestion follows the name until somebody types a user name of their own.
  const [eigenerLogin, setEigenerLogin] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  const login = eigenerLogin ? p.login : benutzernameVorschlag(p.name, props.liste.map((b) => b.login));
  if (!offen) return <div className="buttons"><span className="spacer" /><button className="primary" onClick={() => setOffen(true)}>Person einladen…</button></div>;
  const zu = () => { setOffen(false); setP(LEER); setEigenerLogin(false); };
  return (
    <form className="panel" onSubmit={async (e) => {
      e.preventDefault();
      if (laeuft) return;
      setLaeuft(true);
      try { if (await props.einladen({ ...p, login, name: p.name.trim() || login, email: p.email.trim() })) zu(); } finally { setLaeuft(false); }
    }}>
      <b>Person einladen</b>
      <div className="maske">
        <label>Name<input autoFocus required value={p.name} placeholder="z. B. Erika Mustermann" onChange={(e) => setP({ ...p, name: e.target.value })} /></label>
        <label>Benutzername<input required value={login} autoCapitalize="none" placeholder="z. B. erika" onChange={(e) => { setEigenerLogin(true); setP({ ...p, login: e.target.value.trim() }); }} /></label>
        <label>E-Mail (empfohlen)<input type="email" value={p.email} placeholder="für Einladung und „Passwort vergessen?“" onChange={(e) => setP({ ...p, email: e.target.value })} /></label>
      </div>
      <RechteFelder wert={p} setzen={(r) => setP({ ...p, ...r })} />
      <details className="klein"><summary>Was bedeuten Rolle, Bereiche und Welt?</summary><RechteErklaerung /></details>
      <div className="buttons"><span className="klein hinweis">{ROLLEN[p.rolle].name}. Rolle und Bereiche lassen sich jederzeit ändern.</span><span className="spacer" />
        <button type="button" onClick={zu}>Abbrechen</button>
        <button type="submit" className="primary" disabled={!login || laeuft}>{laeuft ? 'Einladung wird erstellt …' : 'Einladung erstellen'}</button>
      </div>
    </form>
  );
}
