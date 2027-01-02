// Something that floats above the page makes room: true while a button, link or field of the page lies under its place.
// It gives way at once and comes back a moment after the place is free, so that it does not flicker while scrolling.
import { useEffect, useState, type RefObject } from 'react';

const BEDIENBAR = 'button, a[href], input, select, textarea, summary, [role=button], [role=tab]';
const RUHE = 500;

export function useAusweichen(ref: RefObject<HTMLElement | null>, aktiv: boolean) {
  const [weg, setWeg] = useState(false);
  useEffect(() => {
    const main = document.querySelector('main');
    if (!aktiv || !main) { setWeg(false); return; }
    let bild = 0, zurueck = 0;
    const pruefen = () => {
      bild = 0;
      const el = ref.current;
      if (!el || !el.offsetWidth) return;
      // Its own place, wherever it is at the moment: offset values know nothing of the transform.
      const { offsetLeft: x, offsetTop: y, offsetWidth: b, offsetHeight: h } = el;
      const voll = [0.1, 0.3, 0.5, 0.7, 0.9].some((i) => [0.1, 0.3, 0.5, 0.7, 0.9].some((j) =>
        document.elementsFromPoint(x + b * i, y + h * j).some((e) => main.contains(e) && e.closest(BEDIENBAR))));
      clearTimeout(zurueck);
      if (voll) setWeg(true); else zurueck = window.setTimeout(() => setWeg(false), RUHE);
    };
    const bald = () => { bild ||= requestAnimationFrame(pruefen); };
    bald();
    const beobachter = new MutationObserver(bald);
    beobachter.observe(main, { childList: true, subtree: true });
    document.addEventListener('scroll', bald, { capture: true, passive: true });
    window.addEventListener('resize', bald);
    return () => { cancelAnimationFrame(bild); clearTimeout(zurueck); beobachter.disconnect(); document.removeEventListener('scroll', bald, { capture: true }); window.removeEventListener('resize', bald); };
  }, [aktiv]);
  return weg;
}
