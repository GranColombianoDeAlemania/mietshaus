// Roles of the users (E-14): a template says which areas of the app a user sees; single areas can be switched on or off
// for one user beyond it. Areas are only shown or hidden (the owner's choice) – they are no wall around the data. The
// world (Privat, WEG) a user may work in is checked by the server (server/server.cjs, `kontext`).

export const BEREICHE = [
  ['dokumente', 'Dokumente', 'Postfach, Archiv, Rechnungen'],
  ['stammdaten', 'Stammdaten', 'Objekte, Einheiten, Mieter/Eigentümer, Zähler, Adressbuch'],
  ['buchhaltung', 'Buchhaltung', 'Buchungen, Konten, Sollstellung, Offene Posten, Bank'],
  ['abrechnung', 'Abrechnung', 'Betriebskosten, Jahresabrechnung, Wirtschaftsplan, Rendite & Steuer'],
  ['verwaltung', 'Verwaltung', 'Vermietung, Übergaben, Kautionen, Versammlungen, Begehungen, Pflichten'],
  ['kommunikation', 'Kommunikation', 'Briefe, Vorgänge, Kalender'],
  ['projekte', 'Projekte', 'der Reiter „Projekte“'],
  ['finanzen', 'Finanzen', 'der Reiter „Finanzen“'],
  ['system', 'System', 'Prüfbericht, Änderungsprotokoll, Export & Steuer'],
] as const;
export type Bereich = (typeof BEREICHE)[number][0];
const ALLE = BEREICHE.map(([b]) => b) as Bereich[];

export const ROLLEN: Record<string, { name: string; bereiche: Bereich[] }> = {
  voll: { name: 'Vollzugriff', bereiche: ALLE },
  mitarbeiter: { name: 'Mitarbeiter', bereiche: ALLE.filter((b) => b !== 'finanzen') },
  buchhaltung: { name: 'Buchhaltung', bereiche: ['dokumente', 'stammdaten', 'buchhaltung', 'abrechnung', 'system'] },
  hausmeister: { name: 'Hausmeister', bereiche: ['dokumente', 'verwaltung', 'kommunikation'] },
};

export type RollenBenutzer = { verwalter?: boolean; rolle?: string | null; bereiche?: Partial<Record<Bereich, boolean>> | null } | null | undefined;

// The areas a user sees: the template, then the user's own switches. A Verwalter always sees everything, so nobody can
// lock the management out by mistake; an unknown or missing role counts as full access (as before the roles).
export function sichtbareBereiche(b: RollenBenutzer): Set<Bereich> {
  if (!b || b.verwalter) return new Set(ALLE);
  const s = new Set<Bereich>((ROLLEN[b.rolle ?? 'voll'] ?? ROLLEN.voll).bereiche);
  for (const [k, an] of Object.entries(b.bereiche ?? {})) {
    if (!ALLE.includes(k as Bereich)) continue;
    if (an) s.add(k as Bereich); else s.delete(k as Bereich);
  }
  return s;
}

// The area of a page by its menu group and the modes it belongs to. Start pages, tasks, status, feedback and the
// settings (own access, passkeys, logging out) stay for everyone.
const GRUPPE: Record<string, Bereich | null> = {
  Start: null, Dokumente: 'dokumente', Stammdaten: 'stammdaten', Buchhaltung: 'buchhaltung', Abrechnung: 'abrechnung',
  Verwaltung: 'verwaltung', Kommunikation: 'kommunikation', Projekte: 'projekte', Finanzen: 'finanzen', System: 'system',
};
const IMMER = new Set(['aufgaben', 'status', 'rueckmeldungen', 'einstellungen', 'uebersicht', 'steckbrief']);
export function bereichVonSeite(s: { id: string; gruppe: string; modi?: string[] }): Bereich | null {
  if (IMMER.has(s.id)) return null;
  if (s.modi?.length === 1 && s.modi[0] === 'finanz') return 'finanzen';
  if (s.modi?.length === 1 && s.modi[0] === 'projekt') return 'projekte';
  return GRUPPE[s.gruppe] ?? null;
}
export const seiteErlaubt = (s: { id: string; gruppe: string; modi?: string[] }, sichtbar: Set<Bereich>) => {
  const b = bereichVonSeite(s);
  return b == null || sichtbar.has(b);
};
