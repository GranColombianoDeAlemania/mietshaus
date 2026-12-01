// Base rate of § 247 BGB (Deutsche Bundesbank, changes on 1 January and 1 July) and default interest of § 288 BGB:
// 5 points above it for consumers (tenants and owners of flats), 9 points between businesses (commercial letting).
// Interest runs day by day on 365 days a year; a period across a change of the base rate is split at that day.
// New rates are entered in the settings (basiszins_eigene: [{ ab: 'YYYY-MM-DD', satz: 1.52 }]) until the next update.
const BASISZINS = [
  ['2016-07-01', -0.88], ['2023-01-01', 1.62], ['2023-07-01', 3.12], ['2024-01-01', 3.62], ['2024-07-01', 3.37],
  ['2025-01-01', 2.27], ['2025-07-01', 1.27], ['2026-01-01', 1.27], ['2026-07-01', 1.52],
];
const plusTage = (iso, n) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
const tage = (von, bis) => Math.round((Date.parse(bis) - Date.parse(von)) / 864e5);

function tabelle(eigene = []) {
  const m = new Map(BASISZINS);
  for (const e of eigene ?? []) if (/^\d{4}-\d{2}-\d{2}$/.test(e?.ab ?? '') && Number.isFinite(Number(e.satz))) m.set(e.ab, Number(e.satz));
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

// The base rate on a day (null before the table starts).
function basiszinsAm(datum, eigene) {
  let satz = null;
  for (const [ab, s] of tabelle(eigene)) if (ab <= datum) satz = s;
  return satz;
}

// Is a rate missing for the current half-year (1 January / 1 July)? Then the settings ask for it.
function fehltAktuell(heute, eigene) {
  const halbjahr = `${heute.slice(0, 4)}-${heute.slice(5, 7) >= '07' ? '07' : '01'}-01`;
  return !tabelle(eigene).some(([ab]) => ab === halbjahr);
}

// Interest in cents on ct from day `ab` (first day of default) to day `bis` (inclusive), aufschlag points above the base rate.
function verzugszins(ct, ab, bis, aufschlag = 5, eigene = []) {
  if (!(ct > 0) || ab > bis) return { ct: 0, tage: 0, teile: [] };
  const t = tabelle(eigene);
  const teile = [];
  let von = ab;
  while (von <= bis) {
    const naechster = t.find(([d]) => d > von)?.[0];
    const ende = naechster && plusTage(naechster, -1) < bis ? plusTage(naechster, -1) : bis;
    const satz = Math.max(0, (basiszinsAm(von, eigene) ?? 0) + aufschlag);
    const n = tage(von, ende) + 1;
    teile.push({ von, bis: ende, tage: n, satz, ct: ct * satz / 100 * n / 365 });
    von = plusTage(ende, 1);
  }
  return { ct: Math.round(teile.reduce((s, x) => s + x.ct, 0)), tage: teile.reduce((s, x) => s + x.tage, 0), teile: teile.map((x) => ({ ...x, ct: Math.round(x.ct) })) };
}

module.exports = { BASISZINS, tabelle, basiszinsAm, fehltAktuell, verzugszins };
