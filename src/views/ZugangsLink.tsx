// What a Verwalter hands to a person: the invitation of a new one (link, QR code, message, guide) and the code with which
// somebody gets back in (E-22). Also the emergency codes everybody makes for themselves.
import { useEffect, useState } from 'react';
import { call, fehler, type Row } from '../api';
import { alsPdf, bericht, esc } from '../dokument';
import { anleitungHtml, codeLink, einladungsLink, nachricht, verbindenLink, type Einladung } from '../einladung';
import { girocodeSvg } from '../girocode';
import { kopieren } from '../kopieren';
import { bestaetigen } from '../frage';

const amGeraet = (adresse: string) => /^https?:\/\/(localhost|127\.|\[::1\])/.test(adresse);
const NurHier = ({ adresse }: { adresse: string }) => (amGeraet(adresse)
  ? <p className="klein fehlertext">Link und QR-Code funktionieren nur auf diesem Gerät. Öffne Mietshaus über die Server-Adresse und erstelle sie dort neu.</p> : null);
const zeitpunkt = (iso: string) => new Date(iso).toLocaleString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

// The drawing comes from our own generator: only squares, no text of anybody's.
const QrCode = ({ inhalt, titel }: { inhalt: string; titel: string }) => <div className="qr-code" role="img" aria-label={titel} dangerouslySetInnerHTML={{ __html: girocodeSvg(inhalt) }} />;

function KopierKnopf(props: { text: string; label: string; primaer?: boolean; kopiert?: boolean }) {
  const [stand, setStand] = useState<'' | 'ja' | 'nein'>(props.kopiert ? 'ja' : '');
  return <button type="button" className={props.primaer ? 'primary' : undefined} onClick={async () => setStand(await kopieren(props.text) ? 'ja' : 'nein')}>
    {stand === 'ja' ? '✓ Kopiert' : stand === 'nein' ? 'Kopieren ging nicht – bitte markieren' : props.label}</button>;
}

export type Zugangscode = { login: string; code: string; bis: string; name: string; adresse: string };

// „Passwort zurücksetzen“: the code large enough to read out over the phone, and a QR code to scan on the spot.
export function CodePanel(props: { c: Zugangscode; eigener: boolean; schliessen: () => void }) {
  const { c } = props;
  return (
    <div className="panel zugang-panel">
      <div className="kz-zeile"><b>Neuer Zugang für {c.name}</b><button className="link" onClick={props.schliessen}>Schließen</button></div>
      <div className="zugang-teile">
        <div>
          <p className="zugangscode" aria-label={`Code ${c.code.split('').join(' ')}`}>{c.code}</p>
          <p className="klein">Benutzername: <b>{c.login}</b><br />Gilt einmal, bis {zeitpunkt(c.bis)}.</p>
          <ol className="klein">
            <li>{props.eigener ? 'Melde dich ab oder nimm ein anderes Gerät.' : `Gib ${c.name} den Code, am besten persönlich oder am Telefon.`}</li>
            <li>Auf der Anmeldeseite: <b>Passwort vergessen?</b> → <b>Ich habe einen Code</b>. Oder den QR-Code scannen.</li>
          </ol>
        </div>
        <QrCode inhalt={codeLink(c.adresse, c.login, c.code)} titel={`QR-Code für den neuen Zugang von ${c.name}`} />
      </div>
      <NurHier adresse={c.adresse} />
      <div className="buttons"><span className="klein hinweis">Das bisherige Passwort gilt, bis ein neues gesetzt ist.</span><span className="spacer" /><KopierKnopf text={c.code} label="Code kopieren" primaer /></div>
    </div>
  );
}

// After inviting: one message with everything in it, the QR code for somebody standing next to you, the guide as a file.
export function EinladungFertig(props: { e: Einladung; id: number; email: string | null; kopiert: boolean; schliessen: () => void }) {
  const e = props.e;
  const [fortschritt, setFortschritt] = useState('');
  const [meldung, setMeldung] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  useEffect(() => window.hvDesktop?.bei('fortschritt', setFortschritt), []);
  return (
    <div className="panel zugang-panel">
      <div className="kz-zeile"><b>Einladung für {e.name}</b><button className="link" onClick={props.schliessen}>Schließen</button></div>
      <div className="zugang-teile">
        <ol className="klein">
          <li><b>In Tailscale einladen:</b> unter <i>Users → Invite users</i>{props.email ? <> die Adresse <b>{props.email}</b> eintragen.</> : ` die E-Mail-Adresse von ${e.name} eintragen.`}
            {' '}<button className="link" onClick={() => window.hv.extern('https://login.tailscale.com/admin/users')}>Tailscale öffnen</button></li>
          <li><b>Nachricht schicken.</b> {props.kopiert ? 'Sie ist schon kopiert: einfach einfügen.' : 'Unten kopieren und einfügen.'} Darin stehen die drei Schritte und der Link.
            Er gilt einmal und bis {new Date(e.bis).toLocaleDateString('de-DE')}.</li>
          <li>Sitzt {e.name} neben dir und Tailscale läuft schon, genügt der QR-Code.</li>
        </ol>
        <QrCode inhalt={einladungsLink(e)} titel={`QR-Code mit der Einladung für ${e.name}`} />
      </div>
      <details className="klein"><summary>Nachricht ansehen</summary><pre className="nachricht">{nachricht(e)}</pre></details>
      <NurHier adresse={e.adresse} />
      <div className="buttons">
        {fortschritt && <span className="hinweis">{fortschritt}</span>}{meldung && <span className="meldung" role="status">{meldung}</span>}<span className="spacer" />
        <button onClick={() => window.hv.speichern(anleitungHtml({ ...e, mitApp: false }), `Mietshaus-Einladung ${e.name}.html`, { name: 'HTML', extensions: ['html'] })}>Anleitung speichern</button>
        {window.hvDesktop && <button disabled={!!fortschritt} onClick={async () => {
          try {
            const p = await window.hvDesktop!.paketErstellen({ titel: e.name, anleitung: anleitungHtml({ ...e, mitApp: true }), link: verbindenLink(e) });
            if (p) setMeldung(`Paket gespeichert: ${p}`);
          } catch (err) { setFortschritt(''); fehler(err); }
        }}>Paket mit Mac-App speichern…</button>}
        {props.email && <button disabled={laeuft} onClick={async () => {
          setLaeuft(true);
          try { await call('einladungMailen', props.id, nachricht(e)); setMeldung(`E-Mail an ${props.email} verschickt.`); } catch (err) { fehler(err); } finally { setLaeuft(false); }
        }}>{laeuft ? 'Wird verschickt …' : 'Per E-Mail senden'}</button>}
        <KopierKnopf text={nachricht(e)} label="Nachricht kopieren" kopiert={props.kopiert} primaer />
      </div>
    </div>
  );
}

// Emergency codes: eight, shown once, each good once. With one of them a person gets back in without anybody's help.
export function Notfallcodes(props: { selbst: Row; neu: () => void }) {
  const [codes, setCodes] = useState<string[] | null>(null);
  const uebrig = Number(props.selbst.notfallcodes ?? 0);
  const erstellen = async () => {
    if (uebrig && !await bestaetigen('Neue Notfallcodes erstellen? Die bisherigen gelten dann nicht mehr.')) return;
    try { setCodes((await call<{ codes: string[] }>('notfallcodes')).codes); props.neu(); } catch (e) { fehler(e); }
  };
  const drucken = () => alsPdf([bericht('Mietshaus – Notfallcodes', `Benutzername: ${props.selbst.login} · erstellt am ${new Date().toLocaleDateString('de-DE')}`,
    `<p>Passwort vergessen? Auf der Anmeldeseite „Passwort vergessen?“ → „Ich habe einen Code“ wählen. Jeder Code gilt einmal.</p>
     <p style="font: 16px/2.1 ui-monospace, Menlo, monospace">${codes!.map((c) => `☐ ${esc(c)}`).join('<br>')}</p>
     <p>Bewahre das Blatt auf wie einen Schlüssel: Wer einen Code und deinen Benutzernamen hat, kommt in deinen Zugang.</p>`)], 'Mietshaus Notfallcodes').catch(fehler);
  return (
    <div className="panel">
      <b>Meine Notfallcodes</b>
      <p className="klein hinweis">Damit kommst du auch ohne Verwalter und ohne E-Mail wieder hinein, wenn du dein Passwort vergisst.
        {' '}{uebrig ? `Du hast noch ${uebrig} ${uebrig === 1 ? 'unbenutzten Code' : 'unbenutzte Codes'}.` : 'Du hast noch keine.'}</p>
      {codes && <>
        <ul className="notfallcodes">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
        <p className="klein"><b>Jetzt ausdrucken oder abschreiben.</b> Sie werden nur dieses eine Mal gezeigt. Nicht dort ablegen, wo auch dein Passwort steht.</p>
      </>}
      <div className="buttons"><span className="spacer" />
        {codes && <KopierKnopf text={codes.join('\n')} label="Kopieren" />}
        {codes && <button className="primary" onClick={drucken}>Als PDF zum Drucken</button>}
        {codes ? <button onClick={() => setCodes(null)}>Fertig</button> : <button onClick={erstellen}>{uebrig ? 'Neue Codes erstellen…' : 'Notfallcodes erstellen'}</button>}
      </div>
    </div>
  );
}
