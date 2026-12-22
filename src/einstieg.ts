// The first steps of an invited person (E-22): which there are for this role and device, and which are done. What the app
// can see for itself counts by itself; the rest is ticked by hand.
export type Schritt = { id: string; text: string; warum: string; knopf: string; fertig: boolean; gruppe?: string; seite?: string };
export type EinstiegStand = {
  rolle: string | null; verwalter: boolean; email: boolean; notfallcodes: number; passkeys: number; push: boolean; erledigt: Record<string, boolean>;
  geraet: { passkey: boolean; push: boolean };
};

const ROLLENSCHRITT: Record<string, Pick<Schritt, 'text' | 'warum' | 'knopf' | 'seite'>> = {
  hausmeister: { text: 'Deine Aufgaben ansehen', warum: 'Hier steht, was im Haus zu tun ist. Fotos und Notizen kommen direkt an die Aufgabe.', knopf: 'Aufgaben öffnen', seite: 'aufgaben' },
  buchhaltung: { text: 'Buchungen ansehen', warum: 'Für übliche Fälle gibt es fertige Vorlagen. Unter „Zu prüfen“ wird später kontrolliert.', knopf: 'Buchungen öffnen', seite: 'buchen' },
  mitarbeiter: { text: 'Deine Aufgaben ansehen', warum: 'Hier steht, was dir zugewiesen ist und was bald fällig wird.', knopf: 'Aufgaben öffnen', seite: 'aufgaben' },
  voll: { text: 'Die Häuser ansehen', warum: 'Jedes Haus hat einen Steckbrief mit Einheiten, Mietern und Zahlen.', knopf: 'Objekte öffnen', seite: 'objekte' },
};

export function einstiegSchritte(s: EinstiegStand): Schritt[] {
  const rolle = ROLLENSCHRITT[s.verwalter ? 'voll' : s.rolle ?? 'voll'] ?? ROLLENSCHRITT.voll;
  const an = (id: string) => !!s.erledigt[id];
  return [
    { id: 'rolle', ...rolle, fertig: an('rolle') },
    ...(s.geraet.passkey || s.passkeys > 0 ? [{ id: 'passkey', text: 'Ohne Passwort anmelden', warum: 'Ein Passkey meldet dich mit Fingerabdruck oder Gesicht an.', knopf: 'Passkey einrichten', gruppe: 'benutzer', fertig: s.passkeys > 0 || an('passkey') }] : []),
    { id: 'notfallcodes', text: 'Notfallcodes ausdrucken', warum: 'Damit kommst du allein wieder hinein, wenn du dein Passwort vergisst.', knopf: 'Codes erstellen', gruppe: 'benutzer', fertig: s.notfallcodes > 0 || an('notfallcodes') },
    { id: 'email', text: 'E-Mail-Adresse hinterlegen', warum: 'Dorthin kommt ein Link, wenn du dein Passwort vergisst.', knopf: 'Adresse eintragen', gruppe: 'benutzer', fertig: s.email || an('email') },
    ...(s.geraet.push || s.push ? [{ id: 'mitteilungen', text: 'Mitteilungen einschalten', warum: 'Neue Aufgaben und Fristen kommen dann auf dieses Gerät.', knopf: 'Einschalten', gruppe: 'geraete', fertig: s.push || an('mitteilungen') }] : []),
  ];
}
