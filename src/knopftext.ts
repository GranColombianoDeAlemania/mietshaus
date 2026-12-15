// The yes button of a question names what happens ("Löschen", "Buchen") instead of "OK" (F-076).
// German questions end in the verb: "Buchung löschen?" → "Löschen". If the first question has no
// infinitive right before its "?" (e.g. a closing bracket), the button stays "OK".
export function knopfAus(frage: string): string {
  const verb = /([a-zäöüß]+(?:en|ern|eln))\?/.exec(frage.split('?')[0] + '?')?.[1];
  return verb ? verb[0].toUpperCase() + verb.slice(1) : 'OK';
}
