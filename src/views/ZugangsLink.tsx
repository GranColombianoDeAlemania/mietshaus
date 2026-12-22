// The one-time link with which a user sets a password: shown in full, already copied, with a button to copy it again.
// For an existing user that is all (PasswortLink); a new person also gets the steps and the package (EinladungFertig).
import { useEffect, useState } from 'react';
import { fehler } from '../api';
import { anleitungHtml, einladungsLink, verbindenLink, type Einladung } from '../einladung';
import { kopieren } from '../kopieren';

const amGeraet = (adresse: string) => /^https?:\/\/(localhost|127\.|\[::1\])/.test(adresse);

function LinkFeld(props: { e: Einladung; kopiert: boolean }) {
  const link = einladungsLink(props.e);
  const [stand, setStand] = useState<'ja' | 'nein'>(props.kopiert ? 'ja' : 'nein');
  return (
    <>
      <div className="link-feld">
        <input readOnly value={link} aria-label={`Link für ${props.e.name}`} onFocus={(ev) => ev.target.select()} />
        <button type="button" className="primary" onClick={async () => setStand(await kopieren(link) ? 'ja' : 'nein')}>{stand === 'ja' ? 'Nochmal kopieren' : 'Link kopieren'}</button>
      </div>
      <p className="klein" role="status">{stand === 'ja' ? <b>✓ Link ist kopiert – einfach einfügen und verschicken.</b> : 'Noch nicht kopiert: auf „Link kopieren“ klicken oder den Link im Feld markieren.'}</p>
      {amGeraet(props.e.adresse) && <p className="klein fehlertext">Dieser Link funktioniert nur auf diesem Gerät. Öffne Mietshaus über die Server-Adresse und erstelle ihn dort neu.</p>}
    </>
  );
}

export function PasswortLink(props: { e: Einladung; kopiert: boolean; eigener: boolean; schliessen: () => void }) {
  const { e } = props;
  return (
    <div className="panel">
      <div className="kz-zeile"><b>Passwort-Link für {e.name}</b><button className="link" onClick={props.schliessen}>Schließen</button></div>
      <LinkFeld e={e} kopiert={props.kopiert} />
      <p className="klein hinweis">{props.eigener ? 'Öffne den Link und lege dein neues Passwort fest.' : `Schick diesen Link an ${e.name}. Beim Öffnen legt ${e.name} selbst ein neues Passwort fest.`}
        {' '}Er gilt einmal und bis {new Date(e.bis).toLocaleDateString('de-DE')}. Frühere Links gelten nicht mehr; das bisherige Passwort gilt, bis ein neues gesetzt ist.</p>
    </div>
  );
}

// After inviting: the link, the package (Mac app + guide + connect link) or the guide alone – and the Tailscale step.
export function EinladungFertig(props: { e: Einladung; kopiert: boolean; schliessen: () => void }) {
  const e = props.e;
  const [fortschritt, setFortschritt] = useState('');
  const [meldung, setMeldung] = useState('');
  useEffect(() => window.hvDesktop?.bei('fortschritt', setFortschritt), []);
  return (
    <div className="panel">
      <div className="kz-zeile"><b>Einladung für {e.name}</b><button className="link" onClick={props.schliessen}>Schließen</button></div>
      <ol className="klein">
        <li><b>In Tailscale einladen:</b> Auf login.tailscale.com unter <i>Users → Invite users</i> die E-Mail-Adresse von {e.name} eintragen.
          {' '}<button className="link" onClick={() => window.hv.extern('https://login.tailscale.com/admin/users')}>Tailscale öffnen</button></li>
        <li><b>Diesen Link verschicken</b> – oder unten die Anleitung{window.hvDesktop ? ' bzw. das Paket' : ''}, darin steckt derselbe Link. Er gilt einmal und bis {new Date(e.bis).toLocaleDateString('de-DE')}.</li>
      </ol>
      <LinkFeld e={e} kopiert={props.kopiert} />
      <div className="buttons">
        {fortschritt && <span className="hinweis">{fortschritt}</span>}{meldung && <span className="meldung">{meldung}</span>}<span className="spacer" />
        <button onClick={() => window.hv.speichern(anleitungHtml({ ...e, mitApp: false }), `Mietshaus-Einladung ${e.name}.html`, { name: 'HTML', extensions: ['html'] })}>Anleitung speichern</button>
        {window.hvDesktop && <button disabled={!!fortschritt} onClick={async () => {
          try {
            const p = await window.hvDesktop!.paketErstellen({ titel: e.name, anleitung: anleitungHtml({ ...e, mitApp: true }), link: verbindenLink(e) });
            if (p) setMeldung(`Paket gespeichert: ${p}`);
          } catch (err) { setFortschritt(''); fehler(err); }
        }}>Paket mit Mac-App speichern…</button>}
      </div>
    </div>
  );
}
