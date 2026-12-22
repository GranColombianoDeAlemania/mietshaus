// Ready-made bookings (E-22): the usual cases by account number of the standard chart (electron/buchhaltung.cjs), so nobody
// needs to know debit and credit or ask Claude. A template only fills in the form; the amount and the booking stay with the user.
import type { Row } from './api';

// gegen: the account across from the bank (receipt, expense), 'person' = a tenant's or owner's account, picked in the form.
export type VorlagenPosition = { gegen?: number | 'person'; soll?: number; haben?: number; text?: string };
export type Buchungsvorlage = { titel: string; gruppe: string; nur?: 'miete' | 'weg'; art: 'einnahme' | 'ausgabe' | 'frei'; geld?: number; text: string; positionen: VorlagenPosition[]; hinweis?: string };

const HAUS = 'Laufende Hauskosten', MIETE = 'Miete und Mieter', WEG = 'WEG';
const kosten = (titel: string, gegen: number, text: string, hinweis?: string): Buchungsvorlage => ({ titel, gruppe: HAUS, art: 'ausgabe', text, positionen: [{ gegen }], hinweis });

export const BUCHUNGSVORLAGEN: Buchungsvorlage[] = [
  kosten('Grundsteuer', 40100, 'Grundsteuer {quartal}'),
  { titel: 'Wasser und Abwasser', gruppe: HAUS, art: 'ausgabe', text: 'Wasser und Abwasser {jahr}', positionen: [{ gegen: 40200, text: 'Wasser' }, { gegen: 40300, text: 'Abwasser' }], hinweis: 'Die beiden Beträge stehen getrennt auf der Rechnung.' },
  kosten('Niederschlagswasser', 40300, 'Niederschlagswasser {jahr}'),
  kosten('Heizung: Abschlag oder Brennstoff', 41000, 'Gas/Öl/Fernwärme {monat}'),
  kosten('Heizung: Wartung', 41000, 'Heizungswartung {jahr}', 'Nur Wartung und Betrieb. Reparaturen gehören auf „Instandhaltung“, weil Mieter sie nicht zahlen.'),
  kosten('Allgemeinstrom', 40900, 'Allgemeinstrom {monat}'),
  kosten('Müllabfuhr', 40600, 'Müllabfuhr {quartal}'),
  kosten('Straßenreinigung und Winterdienst', 40500, 'Straßenreinigung/Winterdienst {jahr}'),
  kosten('Treppenhausreinigung', 40700, 'Gebäudereinigung {monat}'),
  kosten('Gartenpflege', 40800, 'Gartenpflege {monat}'),
  kosten('Hauswart', 41400, 'Hauswart {monat}', 'Anteile für Reparaturen oder Verwaltung bitte mit „Aufteilen“ abtrennen; sie sind nicht umlagefähig.'),
  kosten('Aufzug', 40400, 'Aufzug: Wartung und Betrieb {quartal}', 'Bei einem Vollwartungsvertrag den Anteil für Reparaturen mit „Aufteilen“ auf „Instandhaltung“ buchen.'),
  kosten('Schornsteinfeger', 41200, 'Schornsteinfeger {jahr}'),
  kosten('Gebäude- und Haftpflichtversicherung', 41300, 'Versicherung {jahr}'),
  kosten('Kabelanschluss (nicht umlagefähig)', 41510, 'Kabelanschluss {monat}'),
  kosten('Reparatur', 45100, 'Reparatur: ', 'Betrifft die Reparatur nur eine Wohnung, wähle sie bei „Betrifft Einheit“.'),
  kosten('Hausverwaltung', 45000, 'Verwaltervergütung {monat}'),
  kosten('Bankgebühren', 45200, 'Kontoführung {quartal}'),
  { titel: 'Kleiner Einkauf aus der Kasse', gruppe: HAUS, art: 'ausgabe', geld: 1300, text: 'Material: ', positionen: [{ gegen: 45100 }] },
  { titel: 'Geld in die Kasse legen', gruppe: HAUS, art: 'frei', text: 'Barabhebung für die Kasse', positionen: [{ soll: 1300, haben: 1200 }] },
  { titel: 'Gutschrift: Wasser', gruppe: HAUS, art: 'frei', text: 'Gutschrift Wasser {jahr}', positionen: [{ soll: 1200, haben: 40200 }], hinweis: 'Eine Gutschrift mindert die Kosten. Sie wird deshalb auf dasselbe Kostenkonto gebucht wie die Rechnung.' },
  { titel: 'Gutschrift: Heizung', gruppe: HAUS, art: 'frei', text: 'Gutschrift Energie {jahr}', positionen: [{ soll: 1200, haben: 41000 }], hinweis: 'Eine Gutschrift mindert die Kosten. Sie wird deshalb auf dasselbe Kostenkonto gebucht wie die Rechnung.' },
  { titel: 'Gutschrift: Versicherung', gruppe: HAUS, art: 'frei', text: 'Beitragserstattung Versicherung {jahr}', positionen: [{ soll: 1200, haben: 41300 }], hinweis: 'Nur für erstattete Beiträge, nicht für Zahlungen zu einem Schaden.' },

  { titel: 'Miete eingegangen', gruppe: MIETE, nur: 'miete', art: 'einnahme', text: 'Miete {monat}', positionen: [{ gegen: 'person' }], hinweis: 'Den Mieter auswählen. Mietshaus verrechnet die Zahlung mit dem, was offen ist.' },
  { titel: 'Nachzahlung aus Nebenkostenabrechnung', gruppe: MIETE, nur: 'miete', art: 'einnahme', text: 'Nachzahlung Nebenkosten', positionen: [{ gegen: 'person' }], hinweis: 'Den Mieter auswählen. Die Forderung entsteht durch die gespeicherte Abrechnung.' },
  { titel: 'Guthaben an Mieter auszahlen', gruppe: MIETE, nur: 'miete', art: 'ausgabe', text: 'Auszahlung Guthaben', positionen: [{ gegen: 'person' }], hinweis: 'Den Mieter auswählen. Passt für Guthaben aus der Abrechnung und für zu viel gezahlte Miete.' },
  { titel: 'Rücklastschrift mit Bankgebühr', gruppe: MIETE, nur: 'miete', art: 'ausgabe', text: 'Rücklastschrift {monat}', positionen: [{ gegen: 'person', text: 'Rücklastschrift Miete' }, { gegen: 45200, text: 'Gebühr für Rücklastschrift' }], hinweis: 'Erste Zeile: Mieter und zurückgebuchte Miete, sie ist danach wieder offen. Zweite Zeile: Gebühr der Bank.' },
  { titel: 'Kaution auf dem Hauskonto eingegangen', gruppe: MIETE, nur: 'miete', art: 'einnahme', text: 'Kaution', positionen: [{ gegen: 60080 }], hinweis: 'Trage die Einzahlung auch unter „Kautionen“ ein. Die Kaution gehört getrennt vom eigenen Geld angelegt (§ 551 Abs. 3 BGB).' },
  { titel: 'Kaution auf das Kautionskonto weiterleiten', gruppe: MIETE, nur: 'miete', art: 'frei', text: 'Kaution an Kautionskonto', positionen: [{ soll: 60080, haben: 1200 }] },
  { titel: 'Zinsen erhalten', gruppe: MIETE, nur: 'miete', art: 'einnahme', text: 'Zinsen {jahr}', positionen: [{ gegen: 68900 }] },

  { titel: 'Hausgeld eingegangen', gruppe: WEG, nur: 'weg', art: 'einnahme', text: 'Hausgeld {monat}', positionen: [{ gegen: 'person' }], hinweis: 'Den Eigentümer auswählen. Mietshaus verrechnet die Zahlung mit dem, was offen ist.' },
  { titel: 'Sonderumlage eingegangen', gruppe: WEG, nur: 'weg', art: 'einnahme', text: 'Sonderumlage', positionen: [{ gegen: 'person' }], hinweis: 'Den Eigentümer auswählen. Die Forderung entsteht unter „Rücklagen“ → „Sonderumlage erheben“.' },
  { titel: 'Nachschuss aus Jahresabrechnung', gruppe: WEG, nur: 'weg', art: 'einnahme', text: 'Nachschuss Jahresabrechnung', positionen: [{ gegen: 'person' }], hinweis: 'Den Eigentümer auswählen. Die Forderung entsteht durch die beschlossene Abrechnung.' },
  { titel: 'Guthaben an Eigentümer auszahlen', gruppe: WEG, nur: 'weg', art: 'ausgabe', text: 'Auszahlung Guthaben', positionen: [{ gegen: 'person' }], hinweis: 'Den Eigentümer auswählen.' },
  { titel: 'Rücklage aufs Rücklagenkonto überweisen', gruppe: WEG, nur: 'weg', art: 'frei', text: 'Zuführung Rücklage {monat}', positionen: [{ soll: 1210, haben: 1200 }], hinweis: 'Überweisung zwischen den Konten der Gemeinschaft. Der Anteil der Eigentümer ist schon über das Hausgeld gebucht.' },
  { titel: 'Rücklage aufs Hauskonto holen', gruppe: WEG, nur: 'weg', art: 'frei', text: 'Entnahme Rücklagenkonto', positionen: [{ soll: 1200, haben: 1210 }], hinweis: 'Nur die Überweisung. Die Rechnung selbst mit „Reparatur aus der Rücklage“ buchen.' },
  { titel: 'Reparatur aus der Rücklage', gruppe: WEG, nur: 'weg', art: 'ausgabe', geld: 1210, text: 'Instandhaltung aus Rücklage: ', positionen: [{ gegen: 45400 }], hinweis: 'Nur mit Beschluss. Kosten einer Sonderumlage gehören auf das normale Kostenkonto.' },
  { titel: 'Zinsen auf dem Rücklagenkonto', gruppe: WEG, nur: 'weg', art: 'einnahme', geld: 1210, text: 'Zinsen Rücklagenkonto {jahr}', positionen: [{ gegen: 68900 }] },
  { titel: 'Rücklastschrift Hausgeld mit Bankgebühr', gruppe: WEG, nur: 'weg', art: 'ausgabe', text: 'Rücklastschrift {monat}', positionen: [{ gegen: 'person', text: 'Rücklastschrift Hausgeld' }, { gegen: 45200, text: 'Gebühr für Rücklastschrift' }], hinweis: 'Erste Zeile: Eigentümer und zurückgebuchter Betrag, er ist danach wieder offen. Zweite Zeile: Gebühr der Bank.' },
];

// The account a template names, if this house has it and it is in use.
export const kontoNr = (konten: Row[], nr: number) => konten.find((k) => Number(k.nr) === nr && !k.inaktiv);

// The templates that fit the house: of its kind, and with every account they name.
export function vorlagenFuer(konten: Row[], art: string) {
  return BUCHUNGSVORLAGEN.filter((v) => (!v.nur || art === 'gemischt' || v.nur === art)
    && [v.geld ?? 1200, ...v.positionen.flatMap((p) => [p.gegen, p.soll, p.haben])].every((n) => typeof n !== 'number' || !!kontoNr(konten, n)));
}

// {monat}, {quartal} and {jahr} from the booking date.
export function zeitraumText(text: string, datum: string) {
  const [j, m] = datum.split('-').map(Number);
  if (!j || !m) return text;
  const monat = new Date(j, m - 1, 1).toLocaleDateString('de-DE', { month: 'long' });
  return text.replace('{monat}', `${monat} ${j}`).replace('{quartal}', `${Math.ceil(m / 3)}. Quartal ${j}`).replace('{jahr}', String(j));
}

// Splits a total in the given ratio; the parts always add up to it. Without a ratio everything goes to the first part.
export function verteilen(gesamt: number, gewichte: number[]): number[] {
  const summe = gewichte.reduce((s, g) => s + g, 0);
  if (!summe) return gewichte.map((_, i) => (i ? 0 : gesamt));
  let bisher = 0, vergeben = 0;
  return gewichte.map((g) => {
    bisher += g;
    const teil = Math.round(gesamt * bisher / summe) - vergeben;
    vergeben += teil;
    return teil;
  });
}
