// Copying to the clipboard. The text may still be on its way (a link the server is just making): Safari only allows
// copying within the click itself, so the promise is handed over at once instead of being awaited first. Returns
// whether it worked, so nobody is told „kopiert“ when it is not.
export async function kopieren(text: string | Promise<string>): Promise<boolean> {
  const inhalt = Promise.resolve(text);
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': inhalt.then((t) => new Blob([t], { type: 'text/plain' })) })]);
    return true;
  } catch { /* older browser or a page without https: the simple way */ }
  const t = await inhalt;
  try { await navigator.clipboard.writeText(t); return true; } catch { return ueberAuswahl(t); }
}

// The old way through a selection: also works on a page without https and where the browser denies the clipboard.
function ueberAuswahl(t: string): boolean {
  const feld = document.createElement('textarea');
  feld.value = t;
  feld.readOnly = true;
  feld.style.cssText = 'position: fixed; top: 0; opacity: 0; font-size: 16px';
  document.body.append(feld);
  feld.select();
  try { return document.execCommand('copy'); } catch { return false; } finally { feld.remove(); }
}
