// Lists on the phone (E-36): a wide table becomes short rows – name and one value; a tap unfolds the rest of the row in
// place, with its buttons. Works on every table of the page and of dialogs, without each of them knowing about it: only
// data attributes are set, which React leaves alone. A heading can name its part itself with data-kurz="name|neben|wert".
import { useEffect } from 'react';
import { useSchmal } from './handy';

// Tables with a layout of their own for the phone, or that are a document.
const AUS = '.karten, .kompakt, .positionen, .beleg-tabelle, .fin-tabelle, .benutzer-tabelle, .original table, .erechnung table, .brief table, .kein-kurz';
const NAME = [/^(bezeichnung|titel|name|projekt|aufgabe|wertpapier|dokument|vorlage)/i, /^(mieter|eigentümer|empfänger|absender|firma)/i, /^text$/i, /^(forderung|vertrag|vorgang|kostenart|kategorie|einheit|aufwand)/i, /^(konto|bank|monat|jahr|datum)/i];
const NEBEN = [/^(fällig|datum|zeit$|auszug|beginn|stichtag|gültig ab)/i, /^(einheit|haus|objekt)/i];
const WERT = [/^(rückstand|monatlich|betrag|offen$|ergebnis|saldo|endsaldo|restschuld|letzter stand|bestand|wert|budget|guthaben|summe|hausgeld mtl)/i, /^(status|stand|antwort|fortschritt)/i, /^(mieter|eigentümer)/i];

type Rolle = 'name' | 'neben' | 'wert';
const text = (e: Element) => (e.textContent ?? '').replace(/\s+/g, ' ').trim();
const setze = (e: Element, k: string, v: string | null) => {
  if (v == null) { if (e.hasAttribute(k)) e.removeAttribute(k); } else if (e.getAttribute(k) !== v) e.setAttribute(k, v);
};

function rollen(koepfe: HTMLTableCellElement[]): Record<Rolle, number> {
  const titel = koepfe.map(text);
  const fest = (r: Rolle) => koepfe.findIndex((h) => h.dataset.kurz === r);
  const suche = (muster: RegExp[], ohne: number[]) => {
    for (const m of muster) { const i = titel.findIndex((t, j) => !ohne.includes(j) && m.test(t)); if (i >= 0) return i; }
    return -1;
  };
  let name = fest('name');
  if (name < 0) name = suche(NAME, []);
  if (name < 0) name = titel.findIndex(Boolean);
  let wert = fest('wert');
  if (wert < 0) wert = suche(WERT, [name]);
  if (wert < 0) wert = koepfe.reduce((l, h, i) => (i !== name && h.classList.contains('num') ? i : l), -1);
  if (wert < 0) wert = titel.reduce((l, t, i) => (i !== name && t ? i : l), -1);
  let neben = fest('neben');
  if (neben < 0) neben = suche(NEBEN, [name, wert]);
  return { name, neben, wert };
}

// A row that only leads somewhere (houses, contracts, protocols) goes there with one tap: unfolding would show nothing to do but "Öffnen".
const direkt = (tr: HTMLTableRowElement) => tr.closest('table')!.hasAttribute('data-direkt')
  || (tr.classList.contains('klickbar') && [...tr.querySelectorAll('td.aktionen button')].every((b) => text(b) === 'Öffnen'));

function tabelle(t: HTMLTableElement) {
  const koepfe = [...(t.tHead?.rows[t.tHead.rows.length - 1]?.cells ?? [])];
  // Up to three columns fit as they are.
  if (koepfe.length < 4 || t.matches(AUS)) { setze(t, 'data-kurzzeilen', null); return; }
  setze(t, 'data-kurzzeilen', '');
  const r = rollen(koepfe), titel = koepfe.map(text);
  for (const teil of [...t.tBodies, ...(t.tFoot ? [t.tFoot] : [])]) for (const tr of teil.rows) {
    const zellen = [...tr.cells];
    if (!zellen.length) continue; // spacer of a long list
    if (teil !== t.tFoot && zellen.length === 1) { setze(tr, 'data-zeile', 'ganz'); continue; }
    let spalte = 0, felder = false;
    for (const td of zellen) {
      const s = spalte; spalte += td.colSpan;
      const wahl = !titel[s] || titel[s] === 'Auswahl' ? td.querySelector('input[type=checkbox], input[type=radio]') : null;
      if (!wahl && td.querySelector('input, select, textarea')) felder = true;
      const leer = !text(td) && !td.querySelector('button, input, select, textarea, svg, img, a');
      setze(td, 'data-titel', td.classList.contains('aktionen') || td.colSpan > 1 ? null : titel[s] || null);
      setze(td, 'data-leer', leer ? '' : null);
      setze(td, 'data-kurz', wahl ? 'wahl' : s === r.name || (s < r.name && s + td.colSpan > r.name) ? 'name' : s === r.wert ? 'wert' : s === r.neben ? 'neben' : null);
    }
    if (teil === t.tFoot) setze(tr, 'data-zeile', 'summe');
    // Fields to fill in are never folded away.
    else if (felder) setze(tr, 'data-zeile', 'fest');
    else if (!['auf', 'zu'].includes(tr.dataset.zeile ?? '')) setze(tr, 'data-zeile', 'zu');
    if (teil !== t.tFoot) setze(tr, 'aria-expanded', felder || direkt(tr) ? null : tr.dataset.zeile === 'auf' ? 'true' : 'false');
  }
}

function tippen(e: MouseEvent) {
  const ziel = e.target as Element | null;
  const tr = ziel?.closest?.<HTMLTableRowElement>('tr[data-zeile]');
  if (!tr || ziel!.closest('td[data-kurz=wahl]')) return;
  if (tr.dataset.zeile === 'zu') {
    if (direkt(tr)) return;
    tr.dataset.zeile = 'auf';
  } else if (tr.dataset.zeile === 'auf' && ziel!.closest('td[data-kurz=name]') && !ziel!.closest('a, button')) tr.dataset.zeile = 'zu';
  else return;
  tr.setAttribute('aria-expanded', String(tr.dataset.zeile === 'auf'));
  e.preventDefault(); e.stopPropagation();
}

export function useKurzzeilen() {
  const schmal = useSchmal();
  useEffect(() => {
    if (!schmal) return;
    let geplant = 0;
    const alle = () => { geplant = 0; document.querySelectorAll<HTMLTableElement>('main table, .dialog table').forEach(tabelle); };
    const planen = () => { geplant ||= requestAnimationFrame(alle); };
    alle();
    const b = new MutationObserver(planen);
    b.observe(document.body, { childList: true, subtree: true, characterData: true });
    document.addEventListener('click', tippen, true);
    return () => {
      b.disconnect(); cancelAnimationFrame(geplant); document.removeEventListener('click', tippen, true);
      document.querySelectorAll('[data-kurzzeilen]').forEach((t) => {
        t.removeAttribute('data-kurzzeilen');
        t.querySelectorAll('td, tr').forEach((x) => { for (const k of ['data-zeile', 'data-kurz', 'data-leer', 'aria-expanded']) x.removeAttribute(k); });
      });
    };
  }, [schmal]);
}
