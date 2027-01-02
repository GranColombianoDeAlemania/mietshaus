// The original of a document, beside the form: enlarge, turn, move – and the place a value was read from, marked while
// the pointer is over its field. PDF, photo, scan, text and e-invoice.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import * as I from 'lucide-react';
import { ladePdfJs, pdfOptionen } from './pdfbau';
import { kaesten, type Fundstelle, type Kasten, type Stueck } from './fundstelle';

const MIN = 0.5, MAX = 8;
// A canvas beyond this stays empty on iPhones; sharper is not possible there anyway.
const MAX_PIXEL = 16_000_000;
const klemme = (z: number) => Math.min(MAX, Math.max(MIN, z));

export const istBild = (datei: string) => /\.(png|jpe?g|gif|webp|bmp|tiff?)$/i.test(datei);
export const dokUrl = (datei: string) => `/dateien/dokument/${encodeURIComponent(datei)}`;
export const istOffice = (datei: string) => /\.(docx?|docm|xlsx?|xlsm|odt|ott|sxw|ods|sxc|rtf)$/i.test(datei);
const istText = (datei: string) => /\.(txt|csv|md|eml|json|xml)$/i.test(datei);

type Zeile = { s: number; t: string; x: number; y: number; b: number; h: number };
// url: the content, when it is not in the archive (yet)
// lesetext: what was read from a file the browser cannot show itself (Word, Excel); start: a page to open, turned
type Props = { datei: string; url?: string; lesetext?: string | null; start?: { seite: number; drehung: number } | null; layout?: Zeile[] | null; marke?: Fundstelle | null; gross?: boolean; onGross?: (an: boolean) => void; ansicht?: ReactNode };

// One page: its box in the chosen size and direction; the content is laid out unturned and turned as a whole, so the
// marks fit in every direction.
function Seite(props: { breite: number; verhaeltnis: number; drehung: number; marken: Kasten[]; children: ReactNode }) {
  const quer = props.drehung % 180 !== 0;
  const b = props.breite, h = quer ? b * props.verhaeltnis : b / props.verhaeltnis;
  const innenB = quer ? h : b, innenH = quer ? b : h;
  return (
    <div className="orig-seite" style={{ width: b, height: h }}>
      <div className="orig-innen" style={{ width: innenB, height: innenH, transform: `translate(-50%, -50%) rotate(${props.drehung}deg)` }}>
        {props.children}
        {props.marken.map((k, i) => <span key={i} className="orig-marke" style={{ left: `${k.x * 100}%`, top: `${k.y * 100}%`, width: `${k.b * 100}%`, height: `${k.h * 100}%` }} />)}
      </div>
    </div>
  );
}

// Which place to mark for a form: the one under the pointer, else that of the field being edited. Only clicking into a
// field moves the original; following every movement of the mouse made it jump back and forth.
export function useMarke() {
  const [schwebt, setSchwebt] = useState<Fundstelle | null>(null);
  const [fokus, setFokus] = useState<Fundstelle | null>(null);
  const an = (s: Fundstelle | null) => (s?.wort ? s : null);
  const holen = (s: Fundstelle | null) => { setSchwebt(null); setFokus(an(s) && { ...s!, holen: true }); };
  return { marke: schwebt ?? fokus, holen, bei: (s: Fundstelle | null) => ({ onMouseEnter: () => setSchwebt(an(s)), onMouseLeave: () => setSchwebt(null), onFocus: () => holen(s), onBlur: () => setFokus(null) }) };
}

// Draws a PDF page once it comes near the visible part, again after enlarging (the old picture stays until then).
function PdfSeite(props: { pdf: PDFDocumentProxy; nr: number; breite: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [nah, setNah] = useState(false);
  useEffect(() => {
    const w = new IntersectionObserver((e) => setNah(e[0].isIntersecting), { rootMargin: '600px' });
    w.observe(ref.current!);
    return () => w.disconnect();
  }, []);
  useEffect(() => {
    if (!nah || !props.breite) return;
    let weg = false, aufgabe: { cancel: () => void } | null = null;
    const t = setTimeout(async () => {
      try {
        const page = await props.pdf.getPage(props.nr);
        const v0 = page.getViewport({ scale: 1 });
        const dichte = Math.min(window.devicePixelRatio || 1, 3);
        const scale = Math.min(props.breite * dichte / v0.width, Math.sqrt(MAX_PIXEL / (v0.width * v0.height)));
        const v = page.getViewport({ scale });
        const c = document.createElement('canvas');
        c.width = Math.round(v.width); c.height = Math.round(v.height);
        if (weg) return;
        const r = page.render({ canvas: c, viewport: v });
        aufgabe = r;
        await r.promise;
        const ziel = ref.current;
        if (weg || !ziel) return;
        ziel.width = c.width; ziel.height = c.height;
        ziel.getContext('2d')!.drawImage(c, 0, 0);
      } catch { /* cancelled by the next size, or the page cannot be drawn */ }
    }, 150);
    return () => { weg = true; clearTimeout(t); aufgabe?.cancel(); };
  }, [nah, props.breite, props.pdf, props.nr]);
  return <canvas ref={ref} />;
}

export function Original(props: Props) {
  const { datei, marke } = props;
  const quelle = props.url ?? dokUrl(datei);
  const feld = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [drehung, setDrehung] = useState(0);
  const [platz, setPlatz] = useState(0);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [masse, setMasse] = useState<number[]>([]); // width / height per page
  const [text, setText] = useState<string | null>(null);
  const [kaputt, setKaputt] = useState(false);
  const [stelle, setStelle] = useState<{ seite: number; kaesten: Kasten[]; marke: Fundstelle } | null>(null);
  const [ausserhalb, setAusserhalb] = useState<'oben' | 'unten' | null>(null);
  const [seite, setSeite] = useState(1);
  const bild = istBild(datei), istPdf = /\.pdf$/i.test(datei), video = /\.(mp4|m4v|mov|webm)$/i.test(datei);
  const gelesen = !props.ansicht && istOffice(datei) && props.lesetext ? props.lesetext : null;
  const schrift = !props.ansicht && (istText(datei) || !!gelesen);
  const brief = /\.html?$/i.test(datei);

  // ---- loading ----
  useEffect(() => {
    let weg = false, aufgabe: { destroy: () => Promise<void> } | null = null;
    setPdf(null); setMasse([]); setText(null); setKaputt(false); setZoom(1); setDrehung(0); setSeite(1);
    if (istPdf) (async () => {
      try {
        const { getDocument } = await ladePdfJs();
        if (weg) return;
        const a = getDocument({ url: quelle, ...pdfOptionen() });
        aufgabe = a;
        const p = await a.promise;
        const m: number[] = [];
        for (let i = 1; i <= p.numPages; i++) { const v = (await p.getPage(i)).getViewport({ scale: 1 }); m.push(v.width / v.height); }
        if (!weg) { setMasse(m); setPdf(p); }
      } catch { if (!weg) setKaputt(true); }
    })();
    if (schrift && !gelesen) fetch(quelle).then((r) => (r.ok ? r.text() : Promise.reject(new Error()))).then((t) => { if (!weg) setText(t.slice(0, 500_000)); }, () => { if (!weg) setKaputt(true); });
    return () => { weg = true; void aufgabe?.destroy(); };
  }, [datei, quelle]);

  useEffect(() => {
    const el = feld.current;
    if (!el) return;
    const w = new ResizeObserver(() => setPlatz(el.clientWidth - 16));
    w.observe(el);
    return () => w.disconnect();
  }, []);

  // ---- enlarging: the point under the pointer (or the middle) stays where it is ----
  const anker = useRef<{ x: number; y: number; f: number } | null>(null);
  const zoomJetzt = useRef(1);
  zoomJetzt.current = zoom;
  const vergroessern = useCallback((neu: number, cx?: number, cy?: number) => {
    const el = feld.current;
    const z = klemme(neu);
    if (!el || z === zoomJetzt.current) return;
    const r = el.getBoundingClientRect();
    const x = cx == null ? el.clientWidth / 2 : cx - r.left, y = cy == null ? el.clientHeight / 2 : cy - r.top;
    const f = (anker.current?.f ?? 1) * (z / zoomJetzt.current);
    anker.current = { x, y, f };
    zoomJetzt.current = z;
    setZoom(z);
  }, []);
  useLayoutEffect(() => {
    const el = feld.current, a = anker.current;
    if (!el || !a) return;
    anker.current = null;
    el.scrollLeft = (el.scrollLeft + a.x) * a.f - a.x;
    el.scrollTop = (el.scrollTop + a.y) * a.f - a.y;
  }, [zoom]);

  // Ctrl/Cmd + wheel, pinching on the trackpad (arrives as ctrl + wheel; Safari: gesture events) and with two fingers.
  useEffect(() => {
    const el = feld.current;
    if (!el) return;
    const rad = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      vergroessern(zoomJetzt.current * Math.exp(-Math.max(-50, Math.min(50, e.deltaY)) * 0.01), e.clientX, e.clientY);
    };
    let start = 0, vorher = 1;
    const weite = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const an = (e: TouchEvent) => { if (e.touches.length === 2) { start = weite(e.touches); vorher = zoomJetzt.current; } };
    const zug = (e: TouchEvent) => {
      if (e.touches.length !== 2 || !start) return;
      e.preventDefault();
      vergroessern(vorher * weite(e.touches) / start, (e.touches[0].clientX + e.touches[1].clientX) / 2, (e.touches[0].clientY + e.touches[1].clientY) / 2);
    };
    const aus = () => { start = 0; };
    type Geste = Event & { scale: number; clientX: number; clientY: number };
    const maus = matchMedia('(pointer: fine)').matches;
    const gStart = (e: Event) => { e.preventDefault(); vorher = zoomJetzt.current; };
    const gZug = (e: Event) => { e.preventDefault(); const g = e as Geste; vergroessern(vorher * g.scale, g.clientX, g.clientY); };
    el.addEventListener('wheel', rad, { passive: false });
    el.addEventListener('touchstart', an, { passive: true });
    el.addEventListener('touchmove', zug, { passive: false });
    el.addEventListener('touchend', aus);
    if (maus) { el.addEventListener('gesturestart', gStart); el.addEventListener('gesturechange', gZug); }
    return () => {
      el.removeEventListener('wheel', rad); el.removeEventListener('touchstart', an); el.removeEventListener('touchmove', zug); el.removeEventListener('touchend', aus);
      el.removeEventListener('gesturestart', gStart); el.removeEventListener('gesturechange', gZug);
    };
  }, [vergroessern]);

  // ---- the marked place ----
  useEffect(() => {
    if (!marke?.wort || schrift) { setStelle(null); return; }
    let weg = false;
    const nr = marke.seite ?? 1;
    (async () => {
      const zeilen = (props.layout ?? []).filter((z) => z.s === nr);
      let stuecke: Stueck[] = zeilen;
      if (!zeilen.length && pdf && nr <= pdf.numPages) {
        const page = await pdf.getPage(nr);
        const v = page.getViewport({ scale: 1 });
        const { Util } = await ladePdfJs();
        stuecke = (await page.getTextContent()).items.flatMap((x) => {
          if (!('str' in x) || !x.str.trim()) return [];
          const m = Util.transform(v.transform, x.transform) as number[];
          const h = Math.hypot(m[2], m[3]);
          return [{ t: x.str, x: m[4] / v.width, y: (m[5] - h) / v.height, b: x.width / v.width, h: (h * 1.15) / v.height }];
        });
        // What was filled into a form is not part of the page's text.
        for (const a of await page.getAnnotations()) {
          if (typeof a.fieldValue !== 'string' || !a.fieldValue.trim()) continue;
          const [x1, y1] = v.convertToViewportPoint(a.rect[0], a.rect[1]) as number[], [x2, y2] = v.convertToViewportPoint(a.rect[2], a.rect[3]) as number[];
          stuecke.push({ t: a.fieldValue, x: Math.min(x1, x2) / v.width, y: Math.min(y1, y2) / v.height, b: Math.abs(x2 - x1) / v.width, h: Math.abs(y2 - y1) / v.height });
        }
      }
      const k = kaesten(stuecke, marke);
      if (!weg) setStelle(k.length ? { seite: nr, kaesten: k, marke } : null);
    })().catch(() => { if (!weg) setStelle(null); });
    return () => { weg = true; };
  }, [marke, pdf, props.layout, schrift]);
  // A field clicked into brings its place into view, once and within the original only. Pointing at a field never moves
  // the original; a place out of view is announced.
  const geholt = useRef<Fundstelle | null>(null);
  useEffect(() => {
    setAusserhalb(null);
    const el = feld.current, m = el?.querySelector('.orig-marke, mark');
    if (!el || !m || !marke || (!schrift && stelle?.marke !== marke)) return;
    const a = el.getBoundingClientRect(), b = m.getBoundingClientRect();
    const quer = b.left >= a.left && b.right <= a.right;
    if (b.top >= a.top + 20 && b.bottom <= a.bottom - 20 && quer) { geholt.current = marke; return; }
    if (!marke.holen) { setAusserhalb(b.top < a.top + 20 ? 'oben' : 'unten'); return; }
    if (geholt.current === marke) return;
    geholt.current = marke;
    el.scrollTo({ top: el.scrollTop + b.top - a.top - el.clientHeight / 2, left: quer ? el.scrollLeft : el.scrollLeft + b.left - a.left - el.clientWidth / 3,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [stelle, marke, text, schrift]);

  // Esc leaves the large view (a window around it stays open).
  const { gross, onGross } = props;
  useEffect(() => {
    if (!gross) return;
    const taste = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onGross?.(false); } };
    window.addEventListener('keydown', taste, true);
    return () => window.removeEventListener('keydown', taste, true);
  }, [gross, onGross]);

  // Moving with the mouse held down.
  const zieht = useRef<{ x: number; y: number; l: number; t: number } | null>(null);
  const ziehen = {
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType !== 'mouse' || e.button !== 0 || schrift) return;
      const el = feld.current!;
      if (e.clientX > el.getBoundingClientRect().left + el.clientWidth || e.clientY > el.getBoundingClientRect().top + el.clientHeight) return; // the scroll bar
      zieht.current = { x: e.clientX, y: e.clientY, l: el.scrollLeft, t: el.scrollTop };
      el.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent) => { const z = zieht.current, el = feld.current; if (z && el) { el.scrollLeft = z.l - (e.clientX - z.x); el.scrollTop = z.t - (e.clientY - z.y); } },
    onPointerUp: () => { zieht.current = null; },
    onPointerCancel: () => { zieht.current = null; },
  };
  const tasten = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === '+' || e.key === '=') vergroessern(zoom * 1.25);
    else if (e.key === '-') vergroessern(zoom / 1.25);
    else if (e.key === '0') vergroessern(1);
    else return;
    e.preventDefault();
  };
  const geblaettert = () => {
    const el = feld.current;
    if (!el || masse.length < 2) return;
    const mitte = el.getBoundingClientRect().top + el.clientHeight / 3;
    const nr = [...el.querySelectorAll('.orig-seite')].findIndex((s) => s.getBoundingClientRect().bottom > mitte) + 1;
    if (nr) setSeite(nr);
  };
  const zuSeite = (nr: number) => {
    const el = feld.current, s = el?.querySelectorAll('.orig-seite')[nr - 1];
    if (el && s) { el.scrollTop += s.getBoundingClientRect().top - el.getBoundingClientRect().top - 8; setSeite(nr); }
  };

  // A page asked for from outside: turned first, then brought into view, once.
  const { start } = props;
  const gestartet = useRef<typeof start>(null);
  useEffect(() => { if (start) setDrehung(start.drehung); }, [start, pdf]);
  useLayoutEffect(() => {
    if (!start || gestartet.current === start || !pdf || !platz || drehung !== start.drehung) return;
    gestartet.current = start;
    zuSeite(start.seite);
  });

  const breite = Math.max(0, platz) * zoom;
  const markenAuf = (nr: number) => (stelle?.seite === nr ? stelle.kaesten : []);
  let inhalt: ReactNode;
  const oeffnen = <button onClick={() => window.hv.dokumentOeffnen(datei)}>Mit Standardprogramm öffnen</button>;
  const zoombar = !props.ansicht && !video && !kaputt && (bild || istPdf || schrift || brief);
  if (props.ansicht) inhalt = props.ansicht;
  else if (kaputt) inhalt = <div className="orig-leer"><p>Die Datei lässt sich hier nicht anzeigen.</p>{oeffnen}</div>;
  else if (bild) inhalt = (
    <Seite breite={breite} verhaeltnis={masse[0] ?? 0.71} drehung={drehung} marken={markenAuf(1)}>
      <img src={quelle} alt="Original des Dokuments" draggable={false} onError={() => setKaputt(true)}
        onLoad={(e) => setMasse([e.currentTarget.naturalWidth / e.currentTarget.naturalHeight || 1])} />
    </Seite>
  );
  else if (istPdf) inhalt = pdf ? masse.map((m, i) => (
    <Seite key={i} breite={breite} verhaeltnis={m} drehung={drehung} marken={markenAuf(i + 1)}>
      <PdfSeite pdf={pdf} nr={i + 1} breite={drehung % 180 ? breite * m : breite} />
    </Seite>
  )) : <p className="orig-leer hinweis">Original wird geladen…</p>;
  else if (schrift) inhalt = <pre className="orig-text" style={{ fontSize: `${zoom}em` }}>{gelesen && <span className="klein hinweis orig-gelesen">Nur der Text der Datei, ohne Gestaltung. {oeffnen}</span>}{mitMarke(gelesen ?? text ?? '', marke)}</pre>;
  else if (video) inhalt = <video src={quelle} controls playsInline preload="metadata" style={{ maxWidth: '100%', maxHeight: '100%' }} />;
  // Letters written here are HTML; one from outside must not run anything (sandbox without permissions).
  else if (brief) inhalt = <iframe className="orig-rahmen" sandbox="" src={quelle} title="Original des Dokuments" style={{ zoom, width: `${100 / zoom}%`, height: `${100 / zoom}%` }} />;
  else inhalt = <div className="orig-leer"><p>Keine Vorschau für diesen Dateityp.</p>{oeffnen}</div>;

  return (
    <div className="vorschau original">
      <div className="orig-leiste" role="toolbar" aria-label="Original">
        {zoombar && <>
          <button type="button" className="icon" title="Verkleinern (−)" aria-label="Verkleinern" disabled={zoom <= MIN} onClick={() => vergroessern(zoom / 1.25)}><I.ZoomOut size={16} /></button>
          <button type="button" className="link orig-prozent" title="An die Breite anpassen (0)" aria-label={`Vergrößerung ${Math.round(zoom * 100)} %, an die Breite anpassen`} onClick={() => vergroessern(1)}>{Math.round(zoom * 100)} %</button>
          <button type="button" className="icon" title="Vergrößern (+), auch mit zwei Fingern oder Strg/Cmd + Mausrad" aria-label="Vergrößern" disabled={zoom >= MAX} onClick={() => vergroessern(zoom * 1.25)}><I.ZoomIn size={16} /></button>
          {!schrift && !brief && <button type="button" className="icon" title="Drehen" aria-label="Drehen" onClick={() => setDrehung((drehung + 90) % 360)}><I.RotateCw size={16} /></button>}
        </>}
        {masse.length > 1 && <span className="orig-blaettern">
          <button type="button" className="icon" aria-label="Vorige Seite" disabled={seite <= 1} onClick={() => zuSeite(seite - 1)}><I.ChevronUp size={16} /></button>
          <span className="klein">Seite {seite} von {masse.length}</span>
          <button type="button" className="icon" aria-label="Nächste Seite" disabled={seite >= masse.length} onClick={() => zuSeite(seite + 1)}><I.ChevronDown size={16} /></button>
        </span>}
        <span className="spacer" />
        {onGross && <button type="button" className="icon" aria-pressed={!!gross} title={gross ? 'Wieder klein (Esc)' : 'Original und Formular im ganzen Fenster'} onClick={() => onGross(!gross)}>
          {gross ? <I.Minimize2 size={16} /> : <I.Maximize2 size={16} />} {gross ? 'Klein' : 'Groß'}</button>}
      </div>
      <div ref={feld} className={`orig-feld${schrift || props.ansicht ? '' : ' ziehbar'}`} tabIndex={0} role="region" aria-label="Original des Dokuments" onKeyDown={tasten} onScroll={geblaettert} {...ziehen}
        onDoubleClick={(e) => { if (zoombar && !schrift) vergroessern(zoom > 1.05 ? 1 : 2.5, e.clientX, e.clientY); }}>
        {inhalt}
      </div>
      {ausserhalb && <p className={`orig-ausserhalb ${ausserhalb}`}>{ausserhalb === 'oben' ? <I.ArrowUp size={14} /> : <I.ArrowDown size={14} />} Steht weiter {ausserhalb}. Ins Feld klicken, um dorthin zu springen.</p>}
    </div>
  );
}

// The text of a mail or text file with the words marked, within their line.
function mitMarke(text: string, marke?: Fundstelle | null): ReactNode {
  if (!marke?.wort) return text;
  const klein = text.toLowerCase(), wort = marke.wort.toLowerCase();
  const z = marke.zeile ? klein.indexOf(marke.zeile.toLowerCase()) : -1;
  const i = klein.indexOf(wort, Math.max(0, z));
  return i < 0 ? text : <>{text.slice(0, i)}<mark>{text.slice(i, i + wort.length)}</mark>{text.slice(i + wort.length)}</>;
}
