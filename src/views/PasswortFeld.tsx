// A password field with „Anzeigen“ (NIST SP 800-63B: let people see what they type) and the rule for a new password.
import { useState } from 'react';

// As in server/passwort.cjs, which decides; testlauf compares the two.
export const MIN_ZEICHEN = 12;

export function PasswortFeld(props: { label: string; wert: string; setzen: (w: string) => void; neu?: boolean; autoFocus?: boolean }) {
  const [sichtbar, setSichtbar] = useState(false);
  const fehlt = MIN_ZEICHEN - [...props.wert].length;
  return (
    <>
      <label>{props.label}
        <span className="passwort-feld">
          <input type={sichtbar ? 'text' : 'password'} autoFocus={props.autoFocus} autoComplete={props.neu ? 'new-password' : 'current-password'}
            autoCapitalize="none" autoCorrect="off" spellCheck={false} value={props.wert} onChange={(e) => props.setzen(e.target.value)} />
          <button type="button" className="link klein" aria-pressed={sichtbar} aria-label={sichtbar ? 'Passwort verbergen' : 'Passwort anzeigen'} onClick={() => setSichtbar(!sichtbar)}>{sichtbar ? 'Verbergen' : 'Anzeigen'}</button>
        </span>
      </label>
      {props.neu && <p className="klein hinweis">{props.wert && fehlt > 0 ? `Noch ${fehlt} Zeichen.` : `Mindestens ${MIN_ZEICHEN} Zeichen. Tipp: drei oder vier Wörter, die nicht zusammengehören.`}</p>}
    </>
  );
}
