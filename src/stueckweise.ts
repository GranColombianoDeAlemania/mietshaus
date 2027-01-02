// Long lists appear piece by piece: the first rows at once, more as soon as one scrolls near the end. `grenze` is how
// many to draw, `marke` goes as ref on the row at that index (shortly before the end of what is drawn).
import { useEffect, useRef, useState } from 'react';

const STUECK = 150, VORHER = 30;

// neu: when one of these changes (another search, another house), the list starts from the top again.
export function useStueckweise(anzahl: number, neu: unknown[] = []) {
  const [grenze, setGrenze] = useState(STUECK);
  const zeile = useRef<Element | null>(null);
  const ref = useRef((el: Element | null) => { zeile.current = el; }).current;
  useEffect(() => { setGrenze(STUECK); }, [JSON.stringify(neu)]);
  const mehr = grenze < anzahl;
  useEffect(() => {
    if (!mehr) return;
    // Scroll events instead of an IntersectionObserver: that one stays silent when a jump to the end skips the row.
    // A hidden list (the phone shows list or paper) has no boxes and waits.
    const pruefen = () => {
      const el = zeile.current;
      if (el?.getClientRects().length && el.getBoundingClientRect().top < innerHeight) setGrenze((g) => (g === grenze ? g + STUECK : g));
    };
    // Rows that come from the server later than the limit rises: look again when they are there.
    const takt = setInterval(pruefen, 300);
    document.addEventListener('scroll', pruefen, { capture: true, passive: true });
    return () => { clearInterval(takt); document.removeEventListener('scroll', pruefen, { capture: true }); };
  }, [grenze, mehr]);
  return { grenze, marke: (i: number) => (mehr && i === grenze - VORHER ? ref : undefined) };
}
