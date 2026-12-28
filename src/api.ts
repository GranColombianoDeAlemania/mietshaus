import { hinweis } from './frage';
import { fehlerMerken } from './diagnose';
import type { DbFn } from './dbtypen';
import { aktuelleWelt } from './welt';
export type Modus = 'miete' | 'weg' | 'projekt' | 'finanz';
export type Row = Record<string, any>;

type DateiFilter = { name: string; extensions: string[] };

// An uploaded file; offline it has a provisional number and a preview from the device until it is sent.
export type Hochgeladen = { id: number; doppelt: boolean; name: string; datei?: string | null; vorschau?: string; offline?: boolean };

declare global {
  interface Window {
    hv: {
      plattform: string;
      zoom: (faktor: number) => void;
      call: (fn: string, ...args: unknown[]) => Promise<any>;
      pdf: (html: string, name: string) => Promise<string | null>;
      steuerpaket: (objektId: number, jahr: number, html: string) => Promise<{ datei: string; belege: number; buchungen: number } | null>;
      belegmappe: (abrechnungId: number) => Promise<{ datei: string; belege: number; fehlend: number } | null>;
      pdfAblegen: (html: string, name: string, meta: Row) => Promise<{ id: number; datei: string }>;
      speichern: (inhalt: string, name: string, filter?: DateiFilter) => Promise<string | null>;
      oeffnen: (filter?: DateiFilter) => Promise<{ name: string; base64: string } | null>;
      sicherung: () => Promise<string | null>;
      wiederherstellen: () => Promise<{ datei: string; stand: string; vorher: string } | null>;
      sicherungsOrdnerOeffnen: () => Promise<string>;
      dokumentAblegen: () => Promise<{ name: string; datei: string; groesse: number }[]>;
      dokumentOeffnen: (datei: string) => Promise<string>;
      dokumentLoeschen: (id: number | number[]) => Promise<void>;
      // dokument: several files may become one document of several pages (the user is asked).
      // ordner: a whole folder, each file on its own.
      importieren: (files: FileList | File[], opt?: Row, art?: { dokument?: boolean; ordner?: boolean }) => Promise<Hochgeladen[]>;
      dateienImportieren: (opt?: Row, art?: { dokument?: boolean; ordner?: boolean }) => Promise<Hochgeladen[]>;
      // On a phone the camera opens at once; on a computer it is a picker for images.
      fotoAufnehmen: (opt?: Row, art?: { video?: boolean; mediathek?: boolean }) => Promise<Hochgeladen[]>;
      fotoMitStandort: () => Promise<(Hochgeladen & { objekt?: string })[]>;
      // Photo of a meter: filed, and the digits read as proposals (null when no photo was taken).
      zaehlerFoto: (zaehlerId: number) => Promise<{ dokument_id: number; datei: string; kandidaten: number[]; letzter: number | null } | null>;
      neuAnalysieren: (id: number) => Promise<void>;
      bei: (kanal: string, fn: (...a: any[]) => void) => () => void;
      extern: (url: string) => Promise<void>;
      info: () => Promise<{ modus?: 'server' | 'lokal'; dbFile: string; dokumente: string; version: string; sicherungen: string; geraet: string | null;
        stand: { zeit: string | null; geraet_name: string | null }; letzte_auto_sicherung: string | null; eingangsordner_fest?: boolean; eingangsordner?: string | null }>;
      eingangsordnerWaehlen: () => Promise<string | null>;
      eingangsordnerAus: () => Promise<void>;
      mailSpeichern: (cfg: Row, pw?: string) => Promise<{ verschluesselt: boolean }>;
      mailTesten: () => Promise<string>;
      mailAbrufen: () => Promise<{ neu: number; mails: number }>;
      claudeStatus: () => Promise<{ datei: string; installiert: boolean; verbunden: boolean; eintrag: Row }>;
      claudeVerbinden: () => Promise<{ datei: string; installiert: boolean; verbunden: boolean; eintrag: Row }>;
      kontextmenue: (eintraege: ({ id: string; label: string; enabled?: boolean } | '-')[]) => Promise<string | null>;
    };
  }
}

export const call = <T = any>(fn: DbFn, ...args: unknown[]): Promise<T> => window.hv.call(fn, ...args);
// The houses of the world being worked in (mixed ones in both), for choosing a house.
export const objekteDerWelt = (): Promise<Row[]> => call('objekte', aktuelleWelt() === 'weg' ? 'weg' : 'miete');

const eur = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const num = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 4 });
const num2 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// `|| 0` turns -0 into 0 so nothing prints as "-0,00".
export const euro = (ct: number | null | undefined) => eur.format((ct ?? 0) / 100 || 0);
export const betrag = (ct: number | null | undefined) => num2.format((ct ?? 0) / 100 || 0);
export const zahl = (n: number | null | undefined) => (n == null ? '' : num.format(n));

export const datum = (iso: string | null | undefined) => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
};

// Calendar dates in local time: toISOString() gives the UTC date, which in Germany lags until 1 or 2 a.m.
const zwei = (n: number) => String(n).padStart(2, '0');
export const lokalDatum = (d = new Date()) => `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`;
export const heute = () => lokalDatum();
export const monatJetzt = () => heute().slice(0, 7);
export const inTagen = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return lokalDatum(d);
};
// Local date and time without offset (ISO 20022 ISODateTime).
export const lokalZeit = (d = new Date()) => `${lokalDatum(d)}T${zwei(d.getHours())}:${zwei(d.getMinutes())}:${zwei(d.getSeconds())}`;
export const diesesJahr = () => new Date().getFullYear();

// Parses German input such as "1.234,56", "8.000" (dots between groups of three digits are thousands) or "1234.5" –
// and English thousands commas before a decimal point ("1,234.56"), an order German never uses (F-023).
// Every amount field goes through here (parseCent), so the same text is the same amount everywhere.
export const parseZahl = (s: string | number | null | undefined): number | null => {
  if (typeof s === 'number') return s;
  const t = (s ?? '').replace(/[\s€]/g, '');
  if (!t) return null;
  if (/^-?\d{1,3}(,\d{3})+\.\d+$/.test(t)) return Number(t.replace(/,/g, ''));
  const tausender = /^-?\d{1,3}(\.\d{3})+$/.test(t);
  const n = Number(t.includes(',') || tausender ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) ? n : null;
};
// Whole cents, rounded commercially (half away from zero) – x * 100 alone rounds "1,005" down to 100 by its binary error.
export const parseCent = (s: string | number | null | undefined) => {
  const n = parseZahl(s) ?? 0;
  return Math.sign(n) * Math.round(Number((Math.abs(n) * 100).toFixed(6))) || 0;
};

// Everybody in charge of a task: zustaendig (the first) and mit_zustaendig (JSON list of the others).
export function zustaendige(v: Row): number[] {
  let mehr: unknown = [];
  try { mehr = JSON.parse(v?.mit_zustaendig ?? '[]'); } catch { mehr = []; }
  const ids = [v?.zustaendig, ...(Array.isArray(mehr) ? mehr : [])].map(Number).filter((x) => Number.isInteger(x) && x > 0);
  return [...new Set(ids)];
}
// The two columns for a list of users in charge.
export const zustaendigFelder = (ids: number[]) => ({ zustaendig: ids[0] ?? null, mit_zustaendig: ids.length > 1 ? JSON.stringify(ids.slice(1)) : null });

export const personName = (p: Row) => {
  const name = [p.nachname, p.vorname].filter(Boolean).join(', ');
  return (name ? name + (p.firma ? ` (${p.firma})` : '') : p.firma) || '(ohne Namen)';
};

// Name as used in letters: "Dr. Anna Meier".
export const briefName = (p: Row) =>
  [p.titel, p.vorname, p.nachname].filter(Boolean).join(' ') || p.firma || '';

const eineAnrede = (p: Row) =>
  p.anrede === 'Herr' ? `Sehr geehrter Herr ${[p.titel, p.nachname].filter(Boolean).join(' ')},`
    : p.anrede === 'Frau' ? `Sehr geehrte Frau ${[p.titel, p.nachname].filter(Boolean).join(' ')},`
      : 'Sehr geehrte Damen und Herren,';
// A letter to a contract addresses every party of it (p.mit: the second tenant or owner).
export const anrede = (p: Row) => {
  const a = eineAnrede(p);
  if (!p.mit) return a;
  const b = eineAnrede(p.mit);
  return a === b ? a : `${a} ${b.charAt(0).toLowerCase()}${b.slice(1)}`;
};
// Due day 0 is the statutory third working day (§ 556b BGB).
export const faelligText = (tag: number | null | undefined) => (!tag ? 'bis zum 3. Werktag des Monats' : `am ${tag}. des Monats`);
// Names of all parties: "Max Muster und Erika Muster".
export const alleNamen = (p: Row) => [briefName(p) || p.firma, p.mit && (briefName(p.mit) || p.mit.firma)].filter(Boolean).join(' und ');

export const OBJEKT_ART: Record<string, string> = {
  miete: 'Mietobjekt',
  weg: 'WEG',
  gemischt: 'Miet/WEG gemischt',
};
export const OBJEKT_ART_HEISST: Record<string, string> = {
  miete: 'Vermietet, ohne Eigentümergemeinschaft, die du verwaltest. Mietshaus führt Mieter, Mieten und Betriebskosten.',
  weg: 'Die Wohnungen gehören verschiedenen Eigentümern, du verwaltest die Gemeinschaft. Mietshaus führt Hausgeld, Rücklage und Versammlungen.',
  gemischt: 'Beides im selben Haus: eine Eigentümergemeinschaft, in der auch vermietete Wohnungen verwaltet werden. Das Haus erscheint in der Mietverwaltung und in der WEG-Verwaltung.',
};

export const KLASSEN: Record<string, string> = {
  geld: 'Geldkonten',
  einnahme: 'Einnahmen',
  kosten: 'Kosten',
  ruecklage: 'Rücklagen',
  person: 'Mieter- und Eigentümerkonten',
  darlehen: 'Darlehen',
  steuer: 'Steuerkonten (Umsatzsteuer, Vorsteuer)',
};

export const kontoLabel = (k: Row) => `${k.nr} ${k.bezeichnung}`;

export const fehlerText = (e: any) => String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

// Every message shown is kept for Jago's notes (src/diagnose.ts).
export const fehler = (e: any) => { fehlerMerken(fehlerText(e)); return e?.still ? undefined : hinweis(fehlerText(e), 'Fehler'); };
