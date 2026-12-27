// The draft of the assistant for new houses and units (E-38): what is typed, how values out of a document get into it,
// and how it becomes the one call that saves everything (electron/anlegen.cjs). Amounts and numbers stay text until then.
import { datum, heute, parseCent, parseZahl, type Modus, type Row } from './api';

export type Einheit = Row & { key: number };
export type Entwurf = {
  schritt: number; objekt_id: number | null; bestand: boolean | null; art: string; haus: Row; stichtag: string; kontostand: string; ruecklage: string;
  einheiten: Einheit[]; zaehler: Row[]; versicherungen: Row[]; darlehen: Row[]; dokumente: { id: number; titel: string; art: string; einheit: number | null }[]; aufgaben: boolean; nr: number;
};

const SPEICHER = 'anlegen';
export const jahresbeginn = () => `${heute().slice(0, 4)}-01-01`;
export const neueEinheit = (key: number, modus: string, werte: Row = {}): Einheit =>
  ({ key, bezeichnung: '', art: 'Wohnung', nutzung: modus === 'weg' ? 'eigentuemer' : 'mieter', ...werte });
export function neuerEntwurf(modus: Modus, objektId: number | null = null): Entwurf {
  const art = modus === 'weg' ? 'weg' : 'miete';
  return { schritt: 0, objekt_id: objektId, bestand: null, art, haus: {}, stichtag: jahresbeginn(), kontostand: '', ruecklage: '', einheiten: [neueEinheit(1, art)], zaehler: [], versicherungen: [], darlehen: [], dokumente: [], aufgaben: true, nr: 2 };
}
// Kept in this tab only, so that a look at another page or a reload loses nothing; gone with the tab and when signing out.
export function entwurfLaden(): Entwurf | null {
  try { const e = JSON.parse(sessionStorage.getItem(SPEICHER) ?? 'null'); return e?.einheiten && e?.haus ? e : null; } catch { return null; }
}
export const entwurfMerken = (e: Entwurf | null) => { try { if (e) sessionStorage.setItem(SPEICHER, JSON.stringify(e)); else sessionStorage.removeItem(SPEICHER); } catch {} };
export const einheitLeer = (u: Row) => !['bezeichnung', 'name', 'wohnflaeche', 'mea', 'kaltmiete', 'hausgeld', 'beginn'].some((k) => String(u[k] ?? '').trim());
export const entwurfBegonnen = (e: Entwurf | null) => !!e && (e.bestand != null || e.dokumente.length > 0 || Object.values(e.haus).some(Boolean) || e.einheiten.some((u) => !einheitLeer(u)));

// ---------- people ----------
const FIRMA = /\b(?:gmbh|mbh|ag|kg|ug|ohg|gbr|e\.?\s?v\.?|e\.?\s?k\.?)(?![\wäöü])/i;
// „Mia Muster“, „Muster, Mia“, „Frau Mia Muster“ or „Muster GmbH“.
export function personAusName(text: string): Row | null {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  const a = /^(Herrn?|Frau|Firma)\s+/i.exec(t);
  const anrede = a ? (/^herr/i.test(a[1]) ? 'Herr' : /^frau/i.test(a[1]) ? 'Frau' : 'Firma') : null;
  const n = a ? t.slice(a[0].length) : t;
  if (anrede === 'Firma' || FIRMA.test(n)) return { anrede: 'Firma', firma: n };
  const titel = /^((?:(?:Dr|Prof)\.\s*)+)/i.exec(n)?.[1].trim();
  const rest = titel ? n.slice(titel.length).trim() : n;
  const mit = { ...(anrede ? { anrede } : {}), ...(titel ? { titel } : {}) };
  if (rest.includes(',')) { const [nach, vor] = rest.split(','); return { ...mit, vorname: vor.trim(), nachname: nach.trim() }; }
  const w = rest.split(' ');
  const vonPos = w.findIndex((x, i) => i > 0 && /^(?:von|zu|de|van)$/i.test(x));
  const ab = vonPos > 0 ? vonPos : w.length - 1;
  return { ...mit, vorname: w.slice(0, ab).join(' '), nachname: w.slice(ab).join(' ') };
}
export const nameAusPerson = (p: Row | null | undefined) => (p ? [p.anrede === 'Firma' ? null : p.anrede, p.titel, p.vorname, p.nachname, p.firma].filter(Boolean).join(' ') : '');

// ---------- taking over ----------
export const ctText = (ct: unknown) => (typeof ct !== 'number' ? '' : (ct / 100).toFixed(2).replace('.', ','));
export const zahlText = (n: unknown) => (n == null || n === '' ? '' : String(n).replace('.', ','));
const flach = (s: unknown) => String(s ?? '').toLowerCase().replace(/stra(?:ß|ss)e|str\./g, 'str').replace(/obergescho(?:ss|ß)/g, 'og').replace(/erdgescho(?:ss|ß)/g, 'eg').replace(/dachgescho(?:ss|ß)/g, 'dg').replace(/[^a-z0-9äöü]/g, '');
export const gleicheAnschrift = (a: Row, b: Row) => !!flach(a.strasse) && flach(a.strasse) === flach(b.strasse) && (!a.plz || !b.plz || a.plz === b.plz);
export const gleicheEinheit = (a: unknown, b: unknown) => !!flach(a) && flach(a) === flach(b);

const setze = (ziel: Row, werte: Row) => { for (const [k, v] of Object.entries(werte)) if (v != null && String(v).trim() !== '') ziel[k] = v; return ziel; };
const ergaenze = (ziel: Row, werte: Row) => { for (const [k, v] of Object.entries(werte)) if (!String(ziel[k] ?? '').trim() && v != null && String(v).trim() !== '') ziel[k] = v; return ziel; };

// The first due date of a running loan on or after the cut-off date, and what is still owed then by its schedule.
export function restschuld(betrag: number | null, zins: number | null, rate: number | null, tilgung: number | null, erste: string, stichtag: string) {
  if (!betrag || zins == null || !erste || erste >= stichtag) return null;
  const r = rate || (tilgung ? Math.round(betrag * (zins + tilgung) / 100 / 12) : 0);
  if (!r) return null;
  const monate = (Number(stichtag.slice(0, 4)) - Number(erste.slice(0, 4))) * 12 + Number(stichtag.slice(5, 7)) - Number(erste.slice(5, 7));
  let rest = betrag;
  for (let i = 0; i < monate && rest > 0; i++) rest -= Math.max(0, Math.min(rest, r - Math.round(rest * zins / 100 / 12)));
  return { rest_ct: rest, erste_rate: `${stichtag.slice(0, 7)}-${String(Math.min(Number(erste.slice(8)), new Date(Number(stichtag.slice(0, 4)), Number(stichtag.slice(5, 7)), 0).getDate())).padStart(2, '0')}` };
}

// w: the checked values of a document as text. ziel: the row (key) a lease belongs to, null for a new one.
export function uebernehmen(e0: Entwurf, dok: { id: number; titel: string }, art: string, w: Row, ziel: number | null, einheiten: Row[] = []): Entwurf {
  const e: Entwurf = JSON.parse(JSON.stringify(e0));
  let einheit: number | null = null;
  const anschrift = { strasse: w.strasse, plz: w.plz, ort: w.ort };
  const zeile = (key: number | null, name: unknown) => {
    const da = e.einheiten.find((u) => (key != null ? u.key === key : gleicheEinheit(u.bezeichnung, name))) ?? e.einheiten.find((u) => key == null && einheitLeer(u));
    if (da) return da;
    const neu = neueEinheit(e.nr++, e.art);
    e.einheiten.push(neu);
    return neu;
  };
  if (art === 'mietvertrag') {
    const u = zeile(ziel, w.bezeichnung);
    const { strasse, plz, ort, ...werte } = w;
    setze(u, { ...werte, nutzung: 'mieter' });
    einheit = u.key;
    ergaenze(e.haus, anschrift);
  } else if (art === 'kauf') {
    setze(e.haus, w);
    if (w.kaufdatum && e.bestand && w.kaufdatum > e.stichtag && w.kaufdatum <= heute()) e.stichtag = monatsersterNach(w.kaufdatum);
  } else if (art === 'versicherung') {
    e.versicherungen.push(Object.fromEntries(['art', 'gesellschaft', 'police', 'beitrag', 'faellig', 'ablauf'].map((k) => [k, w[k] ?? ''])));
    ergaenze(e.haus, { ...anschrift, baujahr: w.baujahr });
  } else if (art === 'darlehen') {
    e.darlehen.push(Object.fromEntries(['bank', 'vertragsnr', 'betrag', 'zinssatz', 'rate', 'tilgung_satz', 'erste_rate', 'zinsbindung_bis'].map((k) => [k, w[k] ?? ''])));
  } else if (art === 'weg') {
    for (const x of einheiten) { const u = zeile(null, x.bezeichnung); setze(u, { bezeichnung: x.bezeichnung, mea: zahlText(x.mea), wohnflaeche: zahlText(x.wohnflaeche), hausgeld: ctText(x.hausgeld_ct), ruecklage: ctText(x.ruecklage_ct), ...(/garage/i.test(x.bezeichnung) ? { art: 'Garage' } : /stellplatz/i.test(x.bezeichnung) ? { art: 'Stellplatz' } : {}) }); }
    if (w.bezeichnung) { const u = zeile(ziel, w.bezeichnung); setze(u, { bezeichnung: w.bezeichnung, mea: w.mea, hausgeld: w.hausgeld, ruecklage: w.ruecklage }); einheit = u.key; }
    ergaenze(e.haus, { ...anschrift, verwalter_bestellt_ab: w.verwalter_bestellt_ab, verwalter_bestellt_bis: w.verwalter_bestellt_bis });
    if (w.ruecklage_stand && !e.ruecklage) e.ruecklage = w.ruecklage_stand;
  }
  e.dokumente = [...e.dokumente.filter((d) => d.id !== dok.id), { id: dok.id, titel: dok.titel, art, einheit }];
  return e;
}
export function monatsersterNach(iso: string) {
  if (iso.endsWith('-01')) return iso;
  const [j, m] = iso.split('-').map(Number);
  return m === 12 ? `${j + 1}-01-01` : `${j}-${String(m + 1).padStart(2, '0')}-01`;
}

// A copied row: the same flat once more, with the next number, without its tenant.
export function kopie(u: Einheit, key: number): Einheit {
  const { name, person_id, name2, email, telefon, rueckstand, alles, erhoehung_ab, erhoehung_vorher, kaution_gezahlt, kaution_datum, ...rest } = u;
  return { ...rest, key, bezeichnung: /\d/.test(u.bezeichnung ?? '') ? String(u.bezeichnung).replace(/(\d+)(?!.*\d)/, (n) => String(Number(n) + 1)) : '' };
}

// ---------- checking and saving ----------
export const vertragDa = (u: Row) => u.nutzung === 'mieter' || u.nutzung === 'eigentuemer';
export const vorStichtag = (e: Entwurf, u: Row) => !!e.bestand && vertragDa(u) && !!u.beginn && u.beginn < e.stichtag;
// The first day anything is booked: the bank balance is that of the evening before.
export const buecherAb = (e: Entwurf) => [e.stichtag, ...e.einheiten.filter((u) => vorStichtag(e, u) && u.alles).map((u) => `${u.beginn.slice(0, 7)}-01`)].sort()[0];
export const genutzteEinheiten = (e: Entwurf) => e.einheiten.filter((u) => !einheitLeer(u));

// A line added and left empty is not saved.
export const ausgefuellt = (z: Row) => Object.values(z).some((v) => String(v ?? '').trim());
// What has to be there before saving, by step; everything else may stay open.
export function maengel(e: Entwurf): { schritt: number; text: string }[] {
  const out: { schritt: number; text: string }[] = [];
  if (e.bestand == null) out.push({ schritt: 0, text: 'Neu oder bereits bestehend?' });
  if (!e.objekt_id && !hausName(e)) out.push({ schritt: 1, text: 'Das Haus braucht einen Namen oder eine Straße.' });
  for (const [i, u] of e.einheiten.entries()) {
    if (einheitLeer(u)) continue;
    const wer = String(u.bezeichnung ?? '').trim() || `Zeile ${i + 1}`;
    if (!String(u.bezeichnung ?? '').trim()) out.push({ schritt: 2, text: `${wer}: Bezeichnung fehlt, z. B. „EG links“.` });
    if (vertragDa(u) && !String(u.name ?? '').trim()) out.push({ schritt: 2, text: `${wer}: ${u.nutzung === 'eigentuemer' ? 'Eigentümer' : 'Mieter'} fehlt. Oder wähle „${u.nutzung === 'eigentuemer' ? 'Noch offen' : 'Leer'}“.` });
    else if (vertragDa(u) && !u.beginn) out.push({ schritt: 2, text: `${wer}: Beginn fehlt.` });
    if (vorStichtag(e, u) && !!u.erhoehung_ab !== !!String(u.erhoehung_vorher ?? '').trim()) out.push({ schritt: 3, text: `${wer}: Zur letzten Mieterhöhung gehören Datum und Miete davor.` });
  }
  if (e.objekt_id && !genutzteEinheiten(e).length) out.push({ schritt: 2, text: 'Trage mindestens eine Einheit ein.' });
  for (const d of e.darlehen.filter(ausgefuellt)) if (!String(d.bank ?? '').trim() || !parseCent(d.betrag) || !d.erste_rate || parseZahl(d.zinssatz) == null) out.push({ schritt: 1, text: `Darlehen ${d.bank || ''}: Bank, Betrag, Zins und erste Rate werden gebraucht.`.replace('  ', ' ').replace(' :', ':') });
  for (const v of e.versicherungen.filter(ausgefuellt)) if (!String(v.art ?? '').trim()) out.push({ schritt: 1, text: 'Versicherung: Art fehlt, z. B. „Wohngebäude“.' });
  return out;
}
export const hausName = (e: Entwurf) => String(e.haus.bezeichnung ?? '').trim() || String(e.haus.strasse ?? '').trim();

const geld = (s: unknown) => (String(s ?? '').trim() ? parseCent(s as string) : null);
const text = (s: unknown) => String(s ?? '').trim() || null;
export function alsAufruf(e: Entwurf): Row {
  const h = e.haus, units = genutzteEinheiten(e), platz = (key: unknown) => { const i = units.findIndex((u) => u.key === Number(key)); return i < 0 ? null : i; };
  const person = (name: string, id: unknown, mehr: Row = {}) => (id ? { id: Number(id) } : { ...personAusName(name), ...mehr });
  return {
    ...(e.objekt_id ? { objekt_id: e.objekt_id } : { objekt: { bezeichnung: hausName(e), art: e.art, strasse: text(h.strasse), plz: text(h.plz), ort: text(h.ort), baujahr: parseZahl(h.baujahr), bank: text(h.bank), iban: text(h.iban), bic: text(h.bic),
      ...(e.art !== 'weg' ? { kaufpreis_ct: geld(h.kaufpreis), kaufnebenkosten_ct: geld(h.kaufnebenkosten), kaufdatum: text(h.kaufdatum), gebaeudeanteil: parseZahl(h.gebaeudeanteil), nk_abgerechnet_bis: e.bestand ? text(h.nk_abgerechnet_bis) : null } : {}),
      ...(e.art !== 'miete' ? { verwalter_bestellt_ab: text(h.verwalter_bestellt_ab), verwalter_bestellt_bis: text(h.verwalter_bestellt_bis) } : {}) } }),
    bestand: !!e.bestand, stichtag: e.bestand ? e.stichtag : null, kontostand_ct: geld(e.kontostand), ruecklage_ct: geld(e.ruecklage), aufgaben: e.aufgaben,
    einheiten: units.map((u) => {
      const weg = u.nutzung === 'eigentuemer', vor = vorStichtag(e, u);
      return { bezeichnung: text(u.bezeichnung), art: u.art, wohnflaeche: parseZahl(u.wohnflaeche), zimmer: parseZahl(u.zimmer), mea: parseZahl(u.mea), nutzung: u.nutzung,
        ...(vertragDa(u) ? {
          person: person(u.name, u.person_id, { email: text(u.email), telefon: text(u.telefon) }), person2: text(u.name2) ? person(u.name2, null) : null,
          vertrag: { beginn: u.beginn, ende: text(u.ende), ...(weg ? { hausgeld_ct: geld(u.hausgeld) ?? 0, ruecklage_ct: geld(u.ruecklage) ?? 0 }
            : { kaltmiete_ct: geld(u.kaltmiete) ?? 0, bk_vz_ct: geld(u.bk) ?? 0, hk_vz_ct: geld(u.hk) ?? 0, sonstiges_ct: geld(u.sonstiges) ?? 0, kaution_ct: geld(u.kaution) ?? 0, personen_anzahl: parseZahl(u.personen) ?? 1 }) },
          ...(vor ? { alles: !!u.alles, rueckstand_ct: u.alles ? 0 : geld(u.rueckstand) ?? 0, erhoehung: !weg && u.erhoehung_ab ? { ab: u.erhoehung_ab, vorher_ct: geld(u.erhoehung_vorher) } : null } : {}),
          ...(!weg && geld(u.kaution_gezahlt) ? { kaution: { gezahlt_ct: geld(u.kaution_gezahlt), datum: text(u.kaution_datum) } } : {}),
        } : {}) };
    }),
    zaehler: e.zaehler.filter((z) => text(z.nummer) || text(z.stand)).map((z) => ({ einheit: platz(z.einheit), art: z.art, nummer: text(z.nummer), stand: parseZahl(z.stand) })),
    versicherungen: e.versicherungen.filter(ausgefuellt).map((v) => ({ art: text(v.art), gesellschaft: text(v.gesellschaft), police: text(v.police), beitrag_ct: geld(v.beitrag), faellig: text(v.faellig), ablauf: text(v.ablauf) })),
    darlehen: e.darlehen.filter(ausgefuellt).map((d) => ({ bank: text(d.bank), vertragsnr: text(d.vertragsnr), betrag_ct: geld(d.betrag), zinssatz: parseZahl(d.zinssatz), rate_ct: geld(d.rate), tilgung_satz: parseZahl(d.tilgung_satz), erste_rate: text(d.erste_rate), zinsbindung_bis: text(d.zinsbindung_bis) })),
    dokumente: e.dokumente.map((d) => ({ id: d.id, einheit: d.einheit == null ? null : platz(d.einheit), typ: ({ mietvertrag: 'Mietvertrag', kauf: 'Vertrag', darlehen: 'Vertrag', versicherung: 'Versicherung' } as Row)[d.art] })),
  };
}
export const vortagText = (iso: string) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() - 1); return datum(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`); };
