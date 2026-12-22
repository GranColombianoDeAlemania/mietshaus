// Start screen of the server: set up the first user, or log in. The Mac app in local mode never sees it.
import { useEffect, useState, type ReactNode } from 'react';
import { anmelden, einrichten, passkeyAnmelden, passkeyMoeglich, passwortVergessen, status, zugangZuruecksetzen } from '../bruecke';
import { codeAusAdresse } from '../einladung';
import { PasswortFeld } from './PasswortFeld';

type Status = Awaited<ReturnType<typeof status>>;

export function Start(props: { children: (s: Status) => ReactNode }) {
  const [s, setS] = useState<Status | null>(null);
  const [fehler, setFehler] = useState('');
  const laden = () => status().then(setS, () => setFehler('Der Mietshaus-Server ist nicht erreichbar. Läuft er, und ist Tailscale verbunden?'));
  useEffect(() => {
    laden();
    const ab = () => laden();
    window.addEventListener('hv-abgemeldet', ab);
    return () => window.removeEventListener('hv-abgemeldet', ab);
  }, []);
  if (fehler) return <Rahmen><p className="fehlertext">{fehler}</p><button onClick={() => { setFehler(''); laden(); }}>Erneut versuchen</button></Rahmen>;
  if (!s) return null;
  // An invitation link (…/?einladung=…) opens the page to set the password, also when someone is still logged in.
  const einladung = new URLSearchParams(location.search).get('einladung');
  if (einladung && s.modus === 'server') return <EinladungAnnehmen token={einladung} fertig={() => { history.replaceState(null, '', '/'); laden(); }} />;
  // The QR code of „Passwort zurücksetzen“ (…/#zugang=…) opens the form with name and code filled in.
  const code = s.modus === 'server' ? codeAusAdresse(location.hash) : null;
  if (s.angemeldet && !code) return <>{props.children(s)}</>;
  return <Anmelden einrichtung={s.einrichtung} code={code} fertig={() => { if (code) history.replaceState(null, '', '/'); laden(); }} />;
}

function Rahmen(props: { children: ReactNode }) {
  return (
    <div className="anmelden">
      <form className="panel" onSubmit={(e) => e.preventDefault()}>
        <div className="marke"><img src="/logo.svg" alt="" width={44} height={44} /><span>Mietshaus</span></div>
        {props.children}
      </form>
    </div>
  );
}

function Anmelden(props: { einrichtung: boolean; code: { login: string; code: string } | null; fertig: () => void }) {
  const [login, setLogin] = useState(props.code?.login ?? '');
  const [name, setName] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [fehler, setFehler] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  const [vergessen, setVergessen] = useState(false);
  const [angefragt, setAngefragt] = useState(false);
  const [mitCode, setMitCode] = useState(!!props.code);
  const [meldung, setMeldung] = useState('');
  const anfragen = async () => {
    setFehler('');
    setLaeuft(true);
    try { await passwortVergessen(login.trim()); setAngefragt(true); } catch (e) { setFehler(String((e as Error).message)); } finally { setLaeuft(false); }
  };
  const los = async () => {
    setFehler('');
    if (props.einrichtung && pw !== pw2) return setFehler('Die Passwörter stimmen nicht überein.');
    setLaeuft(true);
    try {
      if (props.einrichtung) await einrichten(login.trim(), name.trim(), pw);
      else await anmelden(login.trim(), pw);
      props.fertig();
    } catch (e) { setFehler(String((e as Error).message)); } finally { setLaeuft(false); }
  };
  if (mitCode) return <CodeEinloesen login={login} code={props.code?.code ?? ''} zurueck={() => { setMitCode(false); setVergessen(!props.code); if (props.code) props.fertig(); }}
    fertig={(l) => { history.replaceState(null, '', '/'); setLogin(l); setPw(''); setMitCode(false); setVergessen(false); setMeldung('Dein neues Passwort gilt. Melde dich jetzt damit an.'); }} />;
  if (vergessen) return (
    <Rahmen>
      <h2>Passwort vergessen</h2>
      {angefragt ? <>
        <p className="hinweis">Anfrage verschickt. Ist bei deinem Zugang eine E-Mail-Adresse hinterlegt, kommt dorthin ein Link (zwei Stunden gültig) –
          sieh auch im Spam-Ordner nach. Sonst bekommen die Verwalter eine Nachricht und geben dir einen Code.</p>
        <button type="button" className="primary" onClick={() => { setMitCode(true); setAngefragt(false); }}>Code eingeben</button>
        <button type="button" className="link" onClick={() => { setVergessen(false); setAngefragt(false); }}>Zurück zur Anmeldung</button>
      </> : <>
        <button type="button" className="primary" onClick={() => { setMitCode(true); setFehler(''); }}>Ich habe einen Code</button>
        <p className="klein hinweis">Vom Verwalter oder von deiner Liste mit Notfallcodes.</p>
        <hr />
        <label>Kein Code? Benutzername<input autoComplete="username" autoCapitalize="none" value={login} onChange={(e) => setLogin(e.target.value)} /></label>
        <p className="klein hinweis">Mit hinterlegter E-Mail-Adresse kommt ein Link, sonst geht die Bitte an die Verwalter.</p>
        {fehler && <p className="fehlertext">{fehler}</p>}
        <button type="button" disabled={laeuft || !login.trim()} onClick={anfragen}>Hilfe anfordern</button>
        <button type="button" className="link" onClick={() => { setVergessen(false); setFehler(''); }}>Zurück zur Anmeldung</button>
        <details className="klein hinweis"><summary>Du bist der einzige Verwalter und hast weder E-Mail noch Notfallcode?</summary>
          Dann zeigt dieser Befehl auf dem NAS einen Code:
          <code> sudo /usr/local/bin/docker exec mietshaus node server/server.cjs zugangscode {login.trim() || '<benutzername>'}</code></details>
      </>}
    </Rahmen>
  );
  return (
    <Rahmen>
      <h2>{props.einrichtung ? 'Ersten Benutzer anlegen' : 'Anmelden'}</h2>
      {meldung && <p className="meldung" role="status">{meldung}</p>}
      {props.einrichtung && <p className="hinweis">Der Server ist neu. Lege den ersten Benutzer an; weitere Personen fügst du danach unter Einstellungen → Benutzer hinzu.</p>}
      <label>{props.einrichtung ? 'Benutzername wählen' : 'Benutzername'}
        <input autoFocus autoComplete="username" value={login} onChange={(e) => setLogin(e.target.value)} placeholder={props.einrichtung ? 'z. B. max' : ''} /></label>
      {props.einrichtung && <p className="klein hinweis">Damit meldest du dich künftig an – kurz, ohne Leerzeichen.</p>}
      {props.einrichtung && <label>Angezeigter Name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="z. B. Max Mustermann" /></label>}
      <PasswortFeld label="Passwort" wert={pw} setzen={setPw} neu={props.einrichtung} />
      {props.einrichtung && <label>Passwort wiederholen<input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></label>}
      {fehler && <p className="fehlertext">{fehler}</p>}
      <button type="submit" className="primary" disabled={laeuft || !login || !pw} onClick={los}>{props.einrichtung ? 'Anlegen und anmelden' : 'Anmelden'}</button>
      {!props.einrichtung && passkeyMoeglich() && (
        <button type="button" disabled={laeuft} onClick={async () => {
          setFehler('');
          setLaeuft(true);
          try { await passkeyAnmelden(); props.fertig(); } catch (e) {
            // Cancelling the system dialog is no error worth showing.
            if ((e as Error).name !== 'NotAllowedError') setFehler(String((e as Error).message));
          } finally { setLaeuft(false); }
        }}>Mit Passkey anmelden (Touch ID / Face ID)</button>
      )}
      {!props.einrichtung && <button type="button" className="link" onClick={() => { setVergessen(true); setFehler(''); }}>Passwort vergessen?</button>}
    </Rahmen>
  );
}

// A new password with a code: from the Verwalter (24 hours) or one of the own emergency codes. Afterwards the person
// signs in with it, so that the password manager keeps the new one and a typing mistake shows at once.
function CodeEinloesen(props: { login: string; code: string; zurueck: () => void; fertig: (login: string) => void }) {
  const [login, setLogin] = useState(props.login);
  const [code, setCode] = useState(props.code);
  const [pw, setPw] = useState('');
  const [fehler, setFehler] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  const los = async () => {
    setFehler('');
    setLaeuft(true);
    try { await zugangZuruecksetzen(login.trim(), code, pw); props.fertig(login.trim()); } catch (e) { setFehler(String((e as Error).message)); } finally { setLaeuft(false); }
  };
  return (
    <Rahmen>
      <h2>Neues Passwort mit Code</h2>
      <label>Benutzername<input autoFocus={!props.login} autoComplete="username" autoCapitalize="none" value={login} onChange={(e) => setLogin(e.target.value)} /></label>
      <label>Code<input className="code-eingabe" autoFocus={!!props.login && !props.code} autoComplete="one-time-code" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
        placeholder="z. B. K7MP-4XQT" value={code} onChange={(e) => setCode(e.target.value)} /></label>
      <p className="klein hinweis">Vom Verwalter oder ein Notfallcode. Groß- und Kleinschreibung und Striche sind egal.</p>
      <PasswortFeld label="Neues Passwort" wert={pw} setzen={setPw} neu autoFocus={!!props.code} />
      {fehler && <p className="fehlertext" role="alert">{fehler}</p>}
      <button type="submit" className="primary" disabled={laeuft || !login.trim() || !code.trim() || !pw} onClick={los}>Passwort speichern</button>
      <button type="button" className="link" onClick={props.zurueck}>Zurück</button>
    </Rahmen>
  );
}

// The invited person (or someone who forgot the password) chooses a password with the one-time link.
function EinladungAnnehmen(props: { token: string; fertig: () => void }) {
  const [info, setInfo] = useState<{ login: string; name: string; neu: boolean } | null>(null);
  const [fehler, setFehler] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  useEffect(() => {
    fetch(`/api/einladung?token=${encodeURIComponent(props.token)}`).then(async (r) => {
      const j = await r.json();
      if (r.ok) setInfo(j); else setFehler(j.fehler ?? 'Diese Einladung gilt nicht.');
    }, () => setFehler('Der Mietshaus-Server ist nicht erreichbar. Läuft Tailscale?'));
  }, [props.token]);
  const los = async () => {
    setFehler('');
    if (pw !== pw2) return setFehler('Die Passwörter stimmen nicht überein.');
    setLaeuft(true);
    try {
      const r = await fetch('/api/einladung', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Mietshaus': '1' }, body: JSON.stringify({ token: props.token, passwort: pw }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.fehler);
      props.fertig();
    } catch (e) { setFehler(String((e as Error).message)); } finally { setLaeuft(false); }
  };
  return (
    <Rahmen>
      {!info ? <>
        <h2>Einladung</h2>
        {fehler ? <p className="fehlertext">{fehler}</p> : <p className="hinweis">Einen Moment …</p>}
        {fehler && <button type="button" onClick={props.fertig}>Zur Anmeldung</button>}
      </> : <>
        <h2>{info.neu ? `Willkommen, ${info.name}!` : `Neues Passwort für ${info.name}`}</h2>
        <p className="hinweis">{info.neu ? 'Du wurdest zu Mietshaus eingeladen. Leg jetzt dein Passwort fest – danach bist du angemeldet.' : 'Leg ein neues Passwort fest.'}</p>
        <p className="klein">Dein Benutzername: <b>{info.login}</b></p>
        <PasswortFeld label="Passwort" wert={pw} setzen={setPw} neu autoFocus />
        <label>Passwort wiederholen<input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></label>
        {fehler && <p className="fehlertext">{fehler}</p>}
        <button type="submit" className="primary" disabled={laeuft || !pw} onClick={los}>Passwort festlegen und anmelden</button>
      </>}
    </Rahmen>
  );
}
