// Working without a connection: changes (and photos or files) that cannot reach the server are kept in this device's
// IndexedDB and sent later, in their order, each with its key – the server does every change only once (table
// vorgangsschluessel). New records get a provisional number (-1000001, -1000002 …); later changes that refer to it are
// rewritten to the real number when sending. Nothing is dropped silently: logging out keeps the entries, a conflict
// or an error waits for the user (send again, or discard after asking). A change that got stuck holds the changes after
// it, their order counts; a file that got stuck holds only what refers to it (F-152).
import { schreiben } from './speicher';
const DB = 'mietshaus-ausgang';
const VORLAEUFIG_AB = -1_000_000;

export type Eintrag = {
  nr?: number;
  benutzer: string | null;
  zeit: number;
  art: 'call' | 'upload';
  fn?: string;
  args?: unknown[];
  kopf?: Record<string, string>;
  schluessel: string;
  vorlaeufig?: number | null;
  blob?: Blob;
  name?: string;
  opt?: Record<string, unknown>;
  titel: string;
  status: 'wartet' | 'konflikt' | 'fehler';
  meldung?: string;
  konflikt?: boolean;
  bestaetigen?: string;
  versuche?: number;
};

// Calls that change data and may wait for the connection; everything else needs the server (or a kept answer).
const SCHREIBEND = new Set(['save', 'remove', 'dokumentSpeichern', 'dokumentZuordnen', 'vorgangStatus', 'vorgangKommentieren', 'aufgabeVerschieben',
  'hinweisSetzen', 'mitteilungGelesen', 'alleMitteilungenGelesen', 'ablesung', 'uebergabeSpeichern', 'begehungNeu', 'begehungSpeichern', 'begehungMangel',
  'begehungAbschliessen', 'pflichtenAnlegen', 'pflichtErledigen', 'ablaufStarten', 'buchen', 'belegBuchen', 'stapelAblegen', 'dokumenteZusammengefuegt', 'einkaufNeu', 'einkaufGekauft', 'einkaufWagen',
  'einkaufAbschliessen', 'rueckmeldungNeu']);
// Calls that create a record and answer with its number.
const neueNummer = (fn: string, args: unknown[]) => (fn === 'save' && !(args[1] as { id?: unknown } | undefined)?.id)
  || ['begehungNeu', 'begehungMangel', 'ablaufStarten', 'buchen', 'einkaufNeu'].includes(fn) || (fn === 'finBuchungSpeichern' && !(args[0] as { id?: unknown } | undefined)?.id);
// Private finances: saving a movement may wait for the connection as well.
export const schreibend = (fn: string) => SCHREIBEND.has(fn) || fn === 'finBuchungSpeichern' || fn === 'finKategorisieren';
export const istVorlaeufig = (x: unknown) => typeof x === 'number' && x <= VORLAEUFIG_AB;

const TABELLE: Record<string, string> = { vorgaenge: 'Aufgabe', termine: 'Termin', zaehlerstaende: 'Zählerstand', inventar: 'Inventar', pflichten: 'Pflicht',
  personen: 'Person', dokumente: 'Dokument', vorgangseintraege: 'Eintrag', begehungen: 'Begehung', buchungen: 'Buchung' };
function titelVon(fn: string, args: unknown[]): string {
  const a = args as any[];
  if (fn === 'save') return `${TABELLE[a[0]] ?? a[0]}${a[1]?.titel ? ` „${a[1].titel}“` : ''} ${a[1]?.id ? 'geändert' : 'neu'}`;
  if (fn === 'remove') return `${TABELLE[a[0]] ?? a[0]} gelöscht`;
  return ({ vorgangStatus: 'Status einer Aufgabe', vorgangKommentieren: 'Kommentar', begehungSpeichern: 'Begehung', begehungNeu: 'Neue Begehung',
    begehungMangel: `Mangel „${a[2]?.text ?? ''}“`, begehungAbschliessen: 'Begehung abgeschlossen', ablesung: 'Zählerstände', pflichtErledigen: 'Pflicht erledigt',
    pflichtenAnlegen: 'Pflichten angelegt', dokumentSpeichern: 'Angaben zu einem Dokument', ablaufStarten: 'Ablauf gestartet', uebergabeSpeichern: 'Übergabeprotokoll',
    buchen: 'Buchung', belegBuchen: 'Beleg gebucht', einkaufNeu: `Einkauf „${a[1]?.titel ?? ''}“`, einkaufGekauft: 'Einkauf gekauft',
    einkaufWagen: 'Einkauf in den Wagen', finBuchungSpeichern: `Private Buchung „${a[0]?.empfaenger ?? ''}“`, finKategorisieren: 'Kategorie gesetzt', einkaufAbschliessen: `Kassenbon (${a[0]?.ids?.length ?? 0} Artikel)`, rueckmeldungNeu: a[0]?.art === 'fehler' ? 'Fehler gemeldet' : 'Idee festgehalten' } as Record<string, string>)[fn] ?? fn;
}

// ---------- storage ----------
let offen: Promise<IDBDatabase> | null = null;
function oeffnen() {
  offen ??= new Promise((ok, nein) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('eintraege', { keyPath: 'nr', autoIncrement: true });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => nein(r.error);
  });
  return offen;
}
async function vorgang<T>(modus: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const s = (await oeffnen()).transaction('eintraege', modus).objectStore('eintraege');
  return new Promise((ok, nein) => { const r = fn(s); r.onsuccess = () => ok(r.result); r.onerror = () => nein(r.error); });
}
const lesen = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };

// Provisional numbers and what they became: { "-1000001": { id: 42, datei: "…" } } – kept until nothing refers to them.
const ZUORDNUNG = 'ausgang_zuordnung';
const zuordnung = (): Record<string, { id: number; datei?: string | null }> => { try { return JSON.parse(lesen(ZUORDNUNG) ?? '{}'); } catch { return {}; } };
function zuordnen(vorl: number, id: number, datei?: string | null) { schreiben(ZUORDNUNG, JSON.stringify({ ...zuordnung(), [vorl]: { id, datei: datei ?? null } })); }
export function neueVorlaeufige() {
  const n = Math.min(Number(lesen('ausgang_naechste') ?? VORLAEUFIG_AB) - 1, VORLAEUFIG_AB - 1);
  schreiben('ausgang_naechste', String(n));
  return n;
}

// Replaces provisional numbers already known by the real ones – also inside objects ({ id, datei } of a photo).
export function umschreiben<T>(x: T, z = zuordnung()): T {
  if (istVorlaeufig(x)) return (z[String(x)]?.id ?? x) as T;
  if (Array.isArray(x)) return x.map((y) => umschreiben(y, z)) as T;
  if (x && typeof x === 'object' && !(x instanceof Blob)) {
    const o: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(x)) o[k] = umschreiben(v, z);
    const id = (x as Record<string, unknown>).id;
    if (istVorlaeufig(id) && z[String(id)] && 'datei' in o && !o.datei) o.datei = z[String(id)].datei ?? null;
    return o as T;
  }
  return x;
}

// The provisional numbers in x whose record is not on the server yet.
function offeneNummern(x: unknown, z = zuordnung()): number[] {
  if (istVorlaeufig(x)) return z[String(x)] ? [] : [x as number];
  if (!x || typeof x !== 'object' || x instanceof Blob) return [];
  return Object.values(x).flatMap((y) => offeneNummern(y, z));
}

// ---------- state ----------
let benutzer: () => string | null = () => null;
let anzahl = 0;
let aenderungen = 0; // how many of them are changes, not files
const beobachter = new Set<(n: number, liste: Eintrag[]) => void>();
async function melden() {
  const l = await liste();
  anzahl = l.length;
  aenderungen = l.filter((e) => e.art === 'call').length;
  for (const b of beobachter) b(anzahl, l);
}
export const wartend = () => anzahl;
// Whether a new change has to queue: behind waiting changes, or because it refers to something not yet on the server.
export const mussAnstehen = (args: unknown) => aenderungen > 0 || offeneNummern(args).length > 0;
export const brauchtAnderes = (args: unknown) => offeneNummern(args).length > 0;
export function beobachten(fn: (n: number, liste: Eintrag[]) => void) { beobachter.add(fn); melden(); return () => { beobachter.delete(fn); }; }

export async function liste(): Promise<Eintrag[]> {
  try { return (await vorgang('readonly', (s) => s.getAll())).filter((e: Eintrag) => e.benutzer === benutzer()); } catch { return []; }
}

// These store the whole record each time (it saves itself while typing), so a newer state makes the waiting one needless.
const GANZER_STAND = ['begehungSpeichern', 'uebergabeSpeichern'];

// Keeps a change for later; answers what the caller expects for now: a provisional number for a new record, else true.
export async function ablegen(e: Omit<Eintrag, 'zeit' | 'status' | 'titel' | 'benutzer' | 'vorlaeufig'> & { titel?: string }) {
  const vorlaeufig = e.art === 'upload' || neueNummer(e.fn!, e.args ?? []) ? neueVorlaeufige() : null;
  const eintrag: Eintrag = { ...e, benutzer: benutzer(), zeit: Date.now(), status: 'wartet', vorlaeufig, titel: e.titel ?? titelVon(e.fn!, e.args ?? []) };
  // Only the last entry is replaced, never one something else waits behind, and never while sending. The new one has its own
  // key: if the old one did reach the server, its key would make the server skip the newer state.
  const letzter = !laeuft && GANZER_STAND.includes(e.fn ?? '') ? (await liste()).sort((a, b) => b.nr! - a.nr!)[0] : undefined;
  const nummer = (x?: { args?: unknown[] }) => (x?.args?.[0] as { id?: number } | undefined)?.id;
  await vorgang('readwrite', (s) => s.add(eintrag));
  if (letzter?.fn === e.fn && letzter?.status === 'wartet' && nummer(letzter) === nummer(e)) await vorgang('readwrite', (s) => s.delete(letzter!.nr!));
  await melden();
  return vorlaeufig ?? true;
}

// The entry on its way to the server right now.
let unterwegs: number | null = null;
export const wirdUebertragen = (nr?: number) => unterwegs != null && unterwegs === nr;

export async function verwerfen(nr: number) { await vorgang('readwrite', (s) => s.delete(nr)); await melden(); }
// After a conflict or a question of the server: send once more, overwriting or confirmed. After an error: simply again.
export async function trotzdem(nr: number) {
  const e = await vorgang<Eintrag>('readonly', (s) => s.get(nr));
  if (!e) return;
  const kopf = { ...(e.kopf ?? {}), ...(e.konflikt ? { 'X-Ueberschreiben': '1' } : {}), ...(e.bestaetigen ? { 'X-Bestaetigt': '1' } : {}) };
  await vorgang('readwrite', (s) => s.put({ ...e, kopf, status: 'wartet', meldung: undefined, versuche: 0 }));
  await melden();
  senden();
}

// ---------- sending ----------
type Wege = {
  rufen: (fn: string, args: unknown[], kopf: Record<string, string>, schluessel: string) => Promise<unknown>;
  hochladen: (blob: Blob, name: string, opt: Record<string, unknown>, kopf?: Record<string, string>) => Promise<{ id: number; datei?: string | null }>;
  aktualisiert: () => void;
  // Whether the server answers at all: tells a file that does not get through from a missing connection.
  erreichbar: () => Promise<boolean>;
};
let wege: Wege | null = null;
let laeuft = false;

export function einrichten(w: Wege & { benutzer: () => string | null }) {
  wege = w;
  benutzer = w.benutzer;
  melden();
  window.addEventListener('online', () => senden());
  setInterval(() => { if (anzahl) senden(); }, 20_000);
}

// Reads the first byte: a folder, or a file moved or deleted since, cannot be read. Such a request fails like a missing
// connection and would be tried again for ever.
export async function lesbar(b: Blob) {
  try { await (b.slice ? b.slice(0, 1) : b).arrayBuffer?.(); return true; } catch { return false; }
}
const NICHT_LESBAR = 'Die Datei ist auf diesem Gerät nicht mehr lesbar. Wähle sie noch einmal aus.';
const VERSUCHE = 3;

// The next entry that may go: files as soon as what they refer to is there, changes in their order.
function naechster(l: Eintrag[], ausgelassen: Set<number>): { e: Eintrag; verwaist: boolean } | null {
  let gehalten = false;
  for (const e of l.sort((a, b) => a.nr! - b.nr!)) {
    const aenderung = e.art === 'call';
    if (aenderung && gehalten) continue;
    const fehlt = e.status === 'wartet' && !ausgelassen.has(e.nr!) ? offeneNummern(aenderung ? e.args : e.opt) : null;
    if (fehlt && !fehlt.length) return { e, verwaist: false };
    // What it refers to was discarded: it can never go.
    if (fehlt?.some((n) => !l.some((x) => x.vorlaeufig === n))) return { e, verwaist: true };
    if (aenderung) gehalten = true;
  }
  return null;
}

async function uebertragen(w: Wege, e: Eintrag) {
  if (e.art === 'upload') {
    if (!await lesbar(e.blob!)) throw new Error(NICHT_LESBAR);
    const r = await w.hochladen(e.blob!, e.name!, umschreiben(e.opt ?? {}), e.kopf);
    if (e.vorlaeufig) zuordnen(e.vorlaeufig, r.id, r.datei);
  } else {
    const wert = await w.rufen(e.fn!, umschreiben(e.args ?? []), e.kopf ?? {}, e.schluessel);
    if (e.vorlaeufig && typeof wert === 'number') zuordnen(e.vorlaeufig, wert);
  }
}

// Sends what waits, oldest first. Without a connection (or logged out) it stops and tries again later. A conflict or an
// error marks the entry. A file that does not get through although the server answers is left after a few tries.
export async function senden() {
  if (laeuft || !wege) return;
  laeuft = true;
  let gesendet = 0;
  const ausgelassen = new Set<number>();
  // Only while the entry still exists: it may have been discarded meanwhile.
  const vermerken = async (e: Eintrag, neu: Partial<Eintrag>) => {
    if (await vorgang('readonly', (s) => s.get(e.nr!))) await vorgang('readwrite', (s) => s.put({ ...e, ...neu }));
  };
  try {
    for (;;) {
      const n = naechster(await liste(), ausgelassen);
      if (!n) break;
      const { e } = n;
      if (n.verwaist) { await vermerken(e, { status: 'fehler', meldung: 'Gehört zu etwas, das verworfen wurde.' }); continue; }
      unterwegs = e.nr!;
      await melden();
      try {
        await uebertragen(wege, e);
        await vorgang('readwrite', (s) => s.delete(e.nr!));
        gesendet++;
      } catch (x: any) {
        if (x?.status === 401) break;
        if (x?.status === 0) {
          if (e.art !== 'upload' || !await wege.erreichbar()) break;
          const versuche = (e.versuche ?? 0) + 1;
          ausgelassen.add(e.nr!);
          await vermerken(e, versuche < VERSUCHE ? { versuche } : { versuche, status: 'fehler', meldung: 'Die Datei kommt nicht durch, obwohl der Server erreichbar ist. Versuche es später noch einmal.' });
          continue;
        }
        await vermerken(e, { status: x?.konflikt || x?.bestaetigen ? 'konflikt' : 'fehler', meldung: String(x?.message ?? x), konflikt: !!x?.konflikt, bestaetigen: x?.bestaetigen });
      }
    }
  } finally {
    laeuft = false;
    unterwegs = null;
    await melden();
    if (gesendet) wege.aktualisiert();
  }
}
