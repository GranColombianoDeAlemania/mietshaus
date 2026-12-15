// Keyboard for click-only elements (WCAG 2.1.1, F-072): table rows that open a record, sortable column heads and the
// house tiles react to a click but are no buttons. They become reachable with Tab, and Enter or Space clicks them.
// One mechanism for every page instead of a key handler at each of the ~25 places.
const AUSWAHL = '.klickbar:not(button):not(a), th.sortierbar, .objektkachel';

function markieren(wurzel: ParentNode) {
  for (const e of wurzel.querySelectorAll<HTMLElement>(AUSWAHL)) if (!e.hasAttribute('tabindex')) e.tabIndex = 0;
}

export function tastaturBruecke() {
  markieren(document);
  // The observer already collects all changes of one update into one call.
  new MutationObserver(() => markieren(document))
    .observe(document.body, { childList: true, subtree: true });
  document.addEventListener('keydown', (ev) => {
    const ziel = ev.target as HTMLElement | null;
    if (!ziel?.matches?.(AUSWAHL) || (ev.key !== 'Enter' && ev.key !== ' ')) return;
    ev.preventDefault();
    ziel.click();
  });
}
