// Finds a value of the form in the original: the server names page, line and words (electron/fundstellen.cjs), here they
// become boxes on the page. The same way for the text of a PDF and for the lines read from a scan or photo.
// holen: bring the place into view (a field was clicked into); without it a place out of view is only announced.
export type Fundstelle = { seite?: number; zeile?: string; wort?: string; sicher: boolean; grund?: string; holen?: boolean };
// A piece of text with its place as shares of the page (0–1).
export type Stueck = { t: string; x: number; y: number; b: number; h: number };
export type Kasten = { x: number; y: number; b: number; h: number };

const glatt = (s: string) => s.toLowerCase().replace(/\s/g, '');

// Row by row as the eye reads: forms often store their labels first and what was filled in later.
function wieGesehen(stuecke: Stueck[]): Stueck[] {
  const reihen: { y: number; h: number; teile: Stueck[] }[] = [];
  for (const s of [...stuecke].sort((a, b) => a.y + a.h / 2 - b.y - b.h / 2)) {
    const y = s.y + s.h / 2, r = reihen[reihen.length - 1];
    if (r && Math.abs(r.y - y) < Math.min(r.h, s.h) * 0.5) r.teile.push(s); else reihen.push({ y, h: s.h, teile: [s] });
  }
  return reihen.flatMap((r) => r.teile.sort((a, b) => a.x - b.x));
}

// The pieces of one page in the order they are stored. The words are looked for within their line first (the same amount can stand
// in several lines), spaces never count: PDF and line reading set them differently.
export function kaesten(stuecke: Stueck[], ziel: Fundstelle, gereiht = false): Kasten[] {
  const wort = glatt(ziel.wort ?? '');
  if (!wort) return [];
  let text = '';
  const ort: [number, number][] = []; // per character: its piece and its place in there
  stuecke.forEach((s, i) => { const g = glatt(s.t); for (let k = 0; k < g.length; k++) ort.push([i, k]); text += g; });
  const zeile = glatt(ziel.zeile ?? '');
  const z = zeile ? text.indexOf(zeile) : -1;
  if (zeile && z < 0 && !gereiht) return kaesten(wieGesehen(stuecke), ziel, true);
  const inZeile = z >= 0 ? zeile.indexOf(wort) : -1;
  const von = inZeile >= 0 ? z + inZeile : text.indexOf(wort);
  if (von < 0) return [];
  const out: Kasten[] = [];
  for (let i = von; i < von + wort.length;) {
    const [nr, a] = ort[i];
    let bis = i;
    while (bis + 1 < von + wort.length && ort[bis + 1][0] === nr) bis++;
    const s = stuecke[nr], n = glatt(s.t).length;
    out.push({ x: s.x + s.b * (a / n), y: s.y, b: s.b * ((ort[bis][1] - a + 1) / n), h: s.h });
    i = bis + 1;
  }
  return out;
}
