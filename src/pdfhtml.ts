// A letter or report (HTML from dokument.ts) as a real PDF, made in the browser: the phone has no print-to-PDF a page
// could use, and an HTML file cannot be passed on (its photos lie on the server). Each A4 page is a picture of the
// laid-out text; the words lie on it invisibly, so the PDF can be searched and its text copied.
import { pdfAusJpegs, type JpegSeite, type Wort } from './pdfbau';

const MM = 96 / 25.4;
// Page and margins as in dokument.ts (@page).
const BLATT = { breite: 210 * MM, hoehe: 297 * MM, oben: 12 * MM, links: 25 * MM, innenB: 167 * MM, innenH: 270 * MM };
const DICHTE = 2; // 192 dpi

type Kasten = { top: number; bottom: number };

// Where a page may end: never through a line, a table row, a picture or a signature; never right after a heading.
export function umbruch(start: number, ende: number, hoehe: number, fest: Kasten[]): number {
  if (ende - start <= hoehe + 0.5) return ende;
  let schnitt = start + hoehe;
  for (let weiter = true; weiter;) {
    weiter = false;
    for (const k of fest) if (k.top > start + 1 && k.top < schnitt - 0.5 && k.bottom > schnitt + 0.5 && k.bottom - k.top <= hoehe) { schnitt = k.top; weiter = true; }
  }
  return schnitt;
}

function festeKaesten(doc: Document): Kasten[] {
  const fest: Kasten[] = [];
  const nimm = (r: DOMRect) => { if (r.height) fest.push({ top: r.top, bottom: r.bottom }); };
  for (const el of doc.body.querySelectorAll<HTMLElement>('tr, img, svg, div, table')) {
    const s = doc.defaultView!.getComputedStyle(el);
    if (/^(tr|img|svg)$/i.test(el.tagName) || s.breakInside === 'avoid' || s.display === 'inline-block' || s.display === 'flex') nimm(el.getBoundingClientRect());
  }
  // A heading stays with what follows it.
  for (const h of doc.body.querySelectorAll('h1, h2')) {
    const r = h.getBoundingClientRect(), n = h.nextElementSibling?.getBoundingClientRect();
    fest.push({ top: r.top, bottom: n ? Math.min(n.bottom, n.top + 40) : r.bottom });
  }
  return fest;
}

function woerter(doc: Document, fest: Kasten[]): Wort[] {
  const alle: Wort[] = [], bereich = doc.createRange(), gang = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  for (let n = gang.nextNode(); n; n = gang.nextNode()) for (const m of (n.nodeValue ?? '').matchAll(/\S+/g)) {
    bereich.setStart(n, m.index); bereich.setEnd(n, m.index + m[0].length);
    const r = bereich.getClientRects()[0];
    if (!r?.width) continue;
    fest.push({ top: r.top, bottom: r.bottom });
    alle.push({ t: m[0], x: r.left, y: r.top, b: r.width, h: r.height });
  }
  return alle;
}

const bildLaden = (src: string) => new Promise<HTMLImageElement>((ja, nein) => { const b = new Image(); b.onload = () => ja(b); b.onerror = () => nein(new Error('Bild nicht lesbar')); b.src = src; });

export async function pdfAusHtml(html: string): Promise<Blob> {
  const rahmen = document.createElement('iframe');
  rahmen.setAttribute('aria-hidden', 'true');
  rahmen.style.cssText = `position:fixed;left:-10000px;top:0;border:0;width:${BLATT.innenB}px;height:${BLATT.innenH}px;visibility:hidden`;
  document.body.append(rahmen);
  try {
    const doc = rahmen.contentDocument!;
    doc.open(); doc.write(html); doc.close();
    const bilder = [...doc.images];
    await Promise.all(bilder.map((b) => (b.complete ? null : new Promise((r) => { b.onload = b.onerror = r; }))));
    // Pages follow each other without gaps; positions are read once, from the top of the frame.
    const seiten = [...doc.body.children].map((s) => s.getBoundingClientRect()).filter((r) => r.height > 1);
    const fest = festeKaesten(doc), text = woerter(doc, fest);
    const fotos = bilder.filter((b) => b.naturalWidth).map((b) => ({ b, r: b.getBoundingClientRect() }));
    const hoehe = doc.documentElement.scrollHeight;
    // The photos are drawn by themselves: inside the text picture the iPhone would leave them out.
    const leer = doc.body.cloneNode(true) as HTMLElement;
    leer.querySelectorAll('img').forEach((b, i) => { const r = bilder[i].getBoundingClientRect(); b.style.width = `${r.width}px`; b.style.height = `${r.height}px`; b.style.visibility = 'hidden'; b.removeAttribute('src'); });
    const stil = [...doc.querySelectorAll('style')].map((s) => s.textContent).join('\n').replace(/@page[^}]*}/g, '');
    const koerper = new XMLSerializer().serializeToString(leer);
    const fertig: JpegSeite[] = [];
    for (const s of seiten) for (let y = s.top; y < s.bottom - 1;) {
      const bis = umbruch(y, s.bottom, BLATT.innenH, fest);
      fertig.push(await blatt(koerper, stil, hoehe, y, bis, fotos, text));
      y = bis;
    }
    return pdfAusJpegs(fertig);
  } finally { rahmen.remove(); }
}

async function blatt(koerper: string, stil: string, hoehe: number, von: number, bis: number, fotos: { b: HTMLImageElement; r: DOMRect }[], text: Wort[]): Promise<JpegSeite> {
  const h = bis - von;
  // Without viewBox: Safari does not scale the text of a foreignObject with it. Enlarged only while drawing.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${BLATT.innenB}" height="${h}"><style>${stil.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</style>`
    + `<foreignObject x="0" y="${-von}" width="${BLATT.innenB}" height="${hoehe}">${koerper}</foreignObject></svg>`;
  const bild = await bildLaden(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  const c = document.createElement('canvas');
  c.width = Math.round(BLATT.breite * DICHTE); c.height = Math.round(BLATT.hoehe * DICHTE);
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.scale(DICHTE, DICHTE); g.translate(BLATT.links, BLATT.oben);
  g.drawImage(bild, 0, 0, BLATT.innenB, h);
  for (const { b, r } of fotos) if (r.top < bis && r.bottom > von) g.drawImage(b, r.left, r.top - von, r.width, r.height);
  const jpeg = await new Promise<Blob | null>((ja) => c.toBlob(ja, 'image/jpeg', 0.88));
  if (!jpeg) throw new Error('Die Seite ließ sich nicht zeichnen.');
  const woerterHier = text.filter((w) => w.y >= von - 0.5 && w.y < bis - 0.5)
    .map((w) => ({ t: w.t, x: (w.x + BLATT.links) / BLATT.breite, y: (w.y - von + BLATT.oben) / BLATT.hoehe, b: w.b / BLATT.breite, h: w.h / BLATT.hoehe }));
  return { jpeg: new Uint8Array(await jpeg.arrayBuffer()), breite: c.width, hoehe: c.height, woerter: woerterHier };
}
