// Learns from the papers the user has filed how new ones are to be filed (E-44). Nothing leaves this server and no model is
// loaded: a new paper is compared with every filed one (words weighted by how telling they are, TF-IDF), and the most
// similar ones vote on its kind. Contract, meter and file numbers say even more: one that has always belonged to one house
// belongs to it again. Too few or divided votes: no answer – an open field is better than a wrong one.
const MIN_ABLAGEN = 20, NACHBARN = 9, MAX_ZEICHEN = 20_000;
const FUELL = new Set('der die das und oder fuer von mit bei auf aus ist sind den dem des ein eine einer einem einen sie ihr ihre ihrer ihnen wir uns wird werden als auch nicht zum zur bis nach vor ueber unter durch sehr geehrte geehrter damen herren herr frau freundlichen gruessen'.split(' '));
const glatt = (s) => String(s ?? '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');

// Word → weight in this paper; the head of the first page and the file name count as words of their own.
function woerter(text, name) {
  const m = new Map();
  const dazu = (w, g) => m.set(w, (m.get(w) ?? 0) + g);
  const t = glatt(String(text ?? '').slice(0, MAX_ZEICHEN));
  for (const w of t.match(/[a-z]{3,}/g) ?? []) if (w.length < 30 && !FUELL.has(w)) dazu(w, 1);
  for (const w of t.slice(0, 500).match(/[a-z]{4,}/g) ?? []) if (!FUELL.has(w)) dazu(`k:${w}`, 1);
  for (const w of glatt(name).replace(/\.[a-z]+$/, '').match(/[a-z]{4,}/g) ?? []) dazu(`n:${w}`, 1);
  for (const [w, n] of m) m.set(w, 1 + Math.log(n));
  return m;
}

// Numbers that stand for one contract, meter or file. A customer number may cover several houses: it needs two papers.
const NUMMER = /(vertragskonto|vertrags?|zaehler|kassenzeichen|aktenzeichen|geschaeftszeichen|buchungszeichen|objekt|liegenschafts?|police|versicherungsschein|versicherungs|darlehens?|grundbuch|einheiten?|kunden)[a-z]*[ .:\-]*(?:nummer|nr|konto|no)?[ .:\-]*([a-z]{0,4}[ \-]?\d[\da-z .\/\-]{3,24})/g;
function nummern(text) {
  const aus = new Map();
  for (const [, wort, roh] of glatt(String(text ?? '').slice(0, MAX_ZEICHEN)).matchAll(NUMMER)) {
    // The number ends where a word, a date or an amount begins.
    const teil = roh.split(/ (?=[a-z]{2,}|\d{1,2}\.\d{1,2}\.)/)[0];
    if (/^\d{1,2}\.\d{1,2}\.\d{2,4}/.test(teil)) continue;
    const z = teil.replace(/[^a-z0-9]/g, '');
    if (z.replace(/\D/g, '').length >= 5) aus.set(z, wort === 'kunden' ? 2 : 1);
  }
  return aus;
}

module.exports = function einordnung({ all }) {
  const merk = new Map(); // id → { stand, w, nr, typ, objekt_id, einheit_id }
  let index = null, signatur = null, geprueft = null;

  // The index is only built anew when something was filed or changed, and then only changed papers are read again.
  function aufbauen() {
    // Nothing written since the last look, by this connection or another one: the next paper of a batch needs no new one.
    const stand = `${all('SELECT total_changes() AS n')[0].n}|${all('PRAGMA data_version')[0].data_version}`;
    if (index && stand === geprueft) return index;
    geprueft = stand;
    const liste = all(`SELECT id, coalesce(geaendert_am, '') || '|' || length(coalesce(text, '')) AS stand, typ, objekt_id, einheit_id FROM dokumente
      WHERE status = 'abgelegt' AND typ IS NOT NULL AND typ <> 'Foto' AND length(coalesce(text, '')) >= 40`);
    const neu = JSON.stringify(liste);
    if (index && neu === signatur) return index;
    signatur = neu;
    const da = new Set(liste.map((d) => d.id));
    for (const id of merk.keys()) if (!da.has(id)) merk.delete(id);
    const fehlt = liste.filter((d) => merk.get(d.id)?.stand !== d.stand).map((d) => d.id);
    for (let i = 0; i < fehlt.length; i += 200) {
      const teil = fehlt.slice(i, i + 200);
      for (const d of all(`SELECT id, substr(text, 1, ${MAX_ZEICHEN}) AS text, name FROM dokumente WHERE id IN (${teil.map(() => '?').join(',')})`, ...teil))
        merk.set(d.id, { w: woerter(d.text, d.name), nr: nummern(d.text) });
    }
    for (const d of liste) Object.assign(merk.get(d.id), d);
    const vor = new Map(), nr = new Map();
    for (const d of merk.values()) {
      for (const [w, g] of d.w) { if (!vor.has(w)) vor.set(w, []); vor.get(w).push([d.id, g]); }
      for (const n of d.nr.keys()) { if (!nr.has(n)) nr.set(n, []); nr.get(n).push(d.id); }
    }
    const idf = (w) => Math.log((1 + merk.size) / (1 + (vor.get(w)?.length ?? 0)));
    for (const d of merk.values()) { let s = 0; for (const [w, g] of d.w) s += (g * idf(w)) ** 2; d.norm = Math.sqrt(s) || 1; }
    index = { vor, nr, idf };
    return index;
  }

  // The most similar filed papers, best first (ohne: the paper itself).
  function nachbarn(w, ohne) {
    const { vor, idf } = index;
    const punkte = new Map();
    let eigen = 0;
    for (const [x, g] of w) {
      const i = idf(x);
      eigen += (g * i) ** 2;
      for (const [id, h] of vor.get(x) ?? []) if (id !== ohne) punkte.set(id, (punkte.get(id) ?? 0) + g * h * i * i);
    }
    eigen = Math.sqrt(eigen) || 1;
    return [...punkte].map(([id, p]) => ({ d: merk.get(id), wie: p / eigen / merk.get(id).norm })).sort((a, b) => b.wie - a.wie).slice(0, NACHBARN);
  }

  // What the neighbours say about one field: the winner, its share of the votes and how many agree.
  function wahl(liste, feld) {
    const stimmen = new Map();
    let summe = 0;
    for (const { d, wie } of liste) {
      const g = wie ** 2;
      summe += g;
      if (d[feld] == null) continue;
      const s = stimmen.get(d[feld]) ?? { wert: d[feld], g: 0, n: 0, wie: 0 };
      s.g += g; s.n++; s.wie = Math.max(s.wie, wie);
      stimmen.set(d[feld], s);
    }
    const s = [...stimmen.values()].sort((a, b) => b.g - a.g)[0];
    return s ? { wert: s.wert, anteil: s.g / summe, n: s.n, wie: s.wie } : null;
  }

  // For one paper: { typ?, objekt?, nummer? }. erlaubt: which houses may be named (the paper's own world).
  function vergleichen({ id = null, text, name, erlaubt = () => true }) {
    aufbauen();
    if (merk.size - (merk.has(id) ? 1 : 0) < MIN_ABLAGEN || String(text ?? '').trim().length < 40) return {};
    const aus = {};
    const liste = nachbarn(woerter(text, name), id);
    const typ = wahl(liste, 'typ');
    if (typ && typ.n >= 2 && typ.wie >= 0.2 && typ.anteil >= 0.6) aus.typ = { ...typ, fest: typ.anteil >= 0.8 && typ.wie >= 0.45 };
    const haus = wahl(liste, 'objekt_id');
    if (haus && haus.n >= 2 && haus.wie >= 0.35 && haus.anteil >= 0.8 && erlaubt(haus.wert)) aus.objekt = haus;
    // A number speaks when every filed paper carrying it lies with the same house.
    const nach = new Map();
    for (const [n, noetig] of nummern(text)) {
      const ds = (index.nr.get(n) ?? []).filter((x) => x !== id).map((x) => merk.get(x));
      const haeuser = new Set(ds.map((d) => d.objekt_id));
      if (ds.length < noetig || haeuser.size !== 1 || ds[0].objekt_id == null || !erlaubt(ds[0].objekt_id)) continue;
      const einheiten = new Set(ds.map((d) => d.einheit_id));
      nach.set(n, { objekt_id: ds[0].objekt_id, einheit_id: einheiten.size === 1 ? ds[0].einheit_id : null, n: ds.length });
    }
    const treffer = [...nach.values()];
    if (treffer.length && new Set(treffer.map((x) => x.objekt_id)).size === 1) {
      const e = new Set(treffer.map((x) => x.einheit_id).filter((x) => x != null));
      aus.nummer = { objekt_id: treffer[0].objekt_id, einheit_id: e.size === 1 ? [...e][0] : null, n: Math.max(...treffer.map((x) => x.n)) };
    }
    return aus;
  }
  // For papers already filed: the house where most of the others with the same number lie. Two wrong ones must not hide each
  // other, so a clear majority is enough here (three at least, three times the rest) – it only leads to a question.
  function mehrheit({ id, text, erlaubt = () => true }) {
    aufbauen();
    let best = null;
    for (const n of nummern(text).keys()) {
      const je = new Map();
      for (const x of index.nr.get(n) ?? []) { const h = x === id ? null : merk.get(x).objekt_id; if (h != null) je.set(h, (je.get(h) ?? 0) + 1); }
      const [erste, ...rest] = [...je].sort((a, b) => b[1] - a[1]);
      if (erste && erste[1] >= 3 && erste[1] >= 3 * rest.reduce((s, x) => s + x[1], 0) && erlaubt(erste[0]) && erste[1] > (best?.n ?? 0)) best = { objekt_id: erste[0], n: erste[1] };
    }
    return best;
  }
  return { vergleichen, mehrheit };
};
module.exports.nummern = nummern;
