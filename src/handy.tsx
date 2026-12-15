import { useEffect, useRef, useState, type ReactNode } from 'react';

// The phone (E-15): only what is done on the way at the house – look up, note down, tick off. The rest stays one tap
// away behind „Alle Seiten“, and search and links still open every page.
export const HANDY_BREITE = '(max-width: 760px)';

// The pages of the short phone menu. Settings stay, for one's own access and signing out.
export const HANDY_KERN = new Set([
  'uebersicht', 'pcockpit', 'fcockpit', 'aufgaben', 'postfach', 'vorgaenge', 'kalender', 'personen',
  'objekte', 'einheiten', 'zaehler', 'begehungen', 'uebergabe', 'schluesselv',
  'projekte', 'zeitplan', 'pdok', 'einkauf', 'einstellungen',
]);

// Heavy pages: on the phone only to look at (a slip of the thumb must not book or settle a year).
export const NUR_LESEN_HANDY = new Set(['buchen', 'nk', 'wegabr', 'wipl']);

export function useSchmal() {
  const [schmal, setSchmal] = useState(() => typeof matchMedia === 'function' && matchMedia(HANDY_BREITE).matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const m = matchMedia(HANDY_BREITE);
    const auf = () => setSchmal(m.matches);
    m.addEventListener('change', auf);
    return () => m.removeEventListener('change', auf);
  }, []);
  return schmal;
}

// What stays usable on a read-only page: links, tabs, and the choices of the toolbar (year, house, period).
const frei = (x: Element) => x.matches('.link, [role=tab]') || (!!x.closest('.toolbar') && x.matches('select, input'));

// Locks every field and button of a page on the phone, also those that appear later (an opened form).
// Only the display: the same page is editable on a wide screen.
export function NurLesen(props: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const schmal = useSchmal();
  useEffect(() => {
    const el = ref.current;
    if (!el || !schmal) return;
    const sperren = () => el.querySelectorAll('button, input, select, textarea').forEach((x) => {
      if (frei(x) || (x as HTMLInputElement).disabled) return;
      (x as HTMLInputElement).disabled = true;
      x.setAttribute('data-nur-lesen', '');
    });
    sperren();
    const beobachter = new MutationObserver(sperren);
    beobachter.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
    return () => {
      beobachter.disconnect();
      el.querySelectorAll('[data-nur-lesen]').forEach((x) => { (x as HTMLInputElement).disabled = false; x.removeAttribute('data-nur-lesen'); });
    };
  }, [schmal]);
  return (
    <div ref={ref} className="nur-lesen">
      {schmal && <p className="hinweis klein nur-lesen-hinweis">Am Handy nur zum Ansehen. Bearbeiten geht am großen Bildschirm.</p>}
      {props.children}
    </div>
  );
}
