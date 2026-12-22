// The guide inside an invitation package: one HTML file the invited person opens – personal, with every step and the
// links for Tailscale, Mietshaus and the one-time invitation. Works for Mac (app in the package) and iPhone / browser.
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export type Einladung = { name: string; login: string; adresse: string; token: string; bis: string; von: string; mitApp: boolean };

export const einladungsLink = (e: Einladung) => `${e.adresse}/?einladung=${encodeURIComponent(e.token)}`;
export const verbindenLink = (e: Einladung) => `mietshaus://verbinden?adresse=${encodeURIComponent(e.adresse)}&einladung=${encodeURIComponent(e.token)}`;


// The address behind the QR code of „Passwort zurücksetzen“: name and code after the #, which browsers never send to a
// server or keep in its logs.
export const codeLink = (adresse: string, login: string, code: string) => `${adresse}/#zugang=${encodeURIComponent(login)}:${encodeURIComponent(code)}`;
export function codeAusAdresse(hash: string): { login: string; code: string } | null {
  const m = /^#zugang=([^:]+):([^:]+)$/.exec(hash);
  try { return m ? { login: decodeURIComponent(m[1]), code: decodeURIComponent(m[2]) } : null; } catch { return null; }
}

// A user name from a name: „Jörg Müller-Lüdenscheidt“ → „joerg“, or „joerg.m“ when that is taken.
export function benutzernameVorschlag(name: string, vergeben: string[]): string {
  const teile = name.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[^a-z0-9\s-]/g, '').trim().split(/[\s-]+/).filter(Boolean);
  if (!teile.length) return '';
  const besetzt = new Set(vergeben.map((v) => v.toLowerCase()));
  const letzte = teile.length > 1 ? teile[teile.length - 1] : '';
  const wahl = [teile[0], ...(letzte ? [`${teile[0]}.${letzte[0]}`, `${teile[0]}.${letzte}`] : [])].map((x) => x.slice(0, 40)).filter((x) => x.length > 1);
  const frei = wahl.find((x) => !besetzt.has(x));
  if (frei) return frei;
  const stamm = (wahl[0] ?? `${teile[0]}1`).slice(0, 36);
  for (let n = 2; ; n++) if (!besetzt.has(`${stamm}${n}`)) return `${stamm}${n}`;
}

const TAILSCALE = 'https://tailscale.com/download';
const tag = (iso: string) => new Date(iso).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });

// The whole invitation as a message to paste into a chat or send by e-mail: three steps, one link.
export const nachricht = (e: Einladung) => `Hallo ${e.name},

hier ist dein Zugang zu Mietshaus, unserer Hausverwaltung. Drei Schritte:

1. Tailscale installieren (sichere Verbindung zu unserem Server): ${TAILSCALE}
2. Tailscale öffnen und mit dem Konto anmelden, für das du die Einladung von Tailscale bekommen hast.
3. Diesen Link öffnen und ein Passwort festlegen: ${einladungsLink(e)}

Der Link gilt einmal und bis ${tag(e.bis)}. Dein Benutzername ist ${e.login}.

Am iPhone danach in Safari auf „Teilen“ → „Zum Home-Bildschirm“ tippen, dann öffnest du Mietshaus wie eine App.
Lädt die Seite nicht, ist meist Tailscale nicht verbunden oder ein anderes VPN aktiv.

Viele Grüße
${e.von}`;

// The guide as a file: what everybody does first, then one short part per device, folded.
export function anleitungHtml(e: Einladung) {
  const knopf = (href: string, text: string) => `<a class="knopf" href="${esc(href)}">${esc(text)}</a>`;
  return `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Mietshaus – Einladung für ${esc(e.name)}</title>
<style>
  body { font: 16px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #1c2324; background: #f6efe7; margin: 0; padding: 24px; }
  main { max-width: 640px; margin: 0 auto; background: #fffaf4; border-radius: 18px; padding: 28px 30px; box-shadow: 0 8px 30px rgba(90, 42, 16, .12); }
  h1 { font-size: 26px; margin: 0 0 4px; } h2 { font-size: 18px; margin: 28px 0 8px; color: #a8420f; }
  .kopf { display: flex; gap: 14px; align-items: center; margin-bottom: 18px; } .kopf img { width: 64px; height: 64px; border-radius: 14px; }
  .knopf { display: inline-block; background: #b5491a; color: #fff; text-decoration: none; padding: 10px 16px; border-radius: 10px; font-weight: 600; margin: 4px 0; }
  .klein { font-size: 14px; color: #6b6058; } code { background: #f0e4d8; padding: 1px 6px; border-radius: 5px; }
  ol { padding-left: 22px; } li { margin: 6px 0; } details { border-top: 1px solid #ecdccd; padding: 10px 0; } summary { font-weight: 600; cursor: pointer; }
</style></head><body><main>
<div class="kopf"><img src="${e.mitApp ? 'logo.png' : `${esc(e.adresse)}/icon-192.png`}" alt="" onerror="this.remove()"><div>
  <h1>Hallo ${esc(e.name)}!</h1><div class="klein">${esc(e.von)} hat dich zu <b>Mietshaus</b> eingeladen, der Hausverwaltung.</div></div></div>
<p>Dein Benutzername: <code>${esc(e.login)}</code> · Die Einladung gilt bis <b>${tag(e.bis)}</b> und nur einmal.</p>

<h2>1. Verbindung einrichten</h2>
<ol>
  <li>Nimm die Einladung von <b>Tailscale</b> an, die du per E-Mail bekommst. Sie stellt die sichere Verbindung zu unserem Server her.</li>
  <li>Installiere Tailscale und melde dich mit demselben Konto an: ${knopf(TAILSCALE, 'Tailscale laden')}</li>
</ol>

<h2>2. Passwort festlegen</h2>
<p>${knopf(e.mitApp ? verbindenLink(e) : einladungsLink(e), e.mitApp ? 'Mit Mietshaus verbinden' : 'Einladung annehmen')}${e.mitApp ? '<br><span class="klein">Vorher die App einrichten, siehe „Mac“.</span>' : ''}</p>
<p class="klein">Nach dem Anmelden zeigt dir Mietshaus deine ersten Schritte.</p>

<h2>3. Dein Gerät</h2>
<details${e.mitApp ? ' open' : ''}><summary>Mac</summary>
${e.mitApp ? `<ol>
  <li>Ziehe <b>Mietshaus</b> aus diesem Ordner in den Ordner <b>Programme</b> und öffne es einmal.</li>
  <li>Warnt macOS vor einem nicht verifizierten Entwickler: <b>Systemeinstellungen → Datenschutz &amp; Sicherheit → „Trotzdem öffnen“</b>.</li>
  <li>Doppelklicke in diesem Ordner auf <b>„Mit Mietshaus verbinden“</b> und bestätige die Adresse <code>${esc(e.adresse)}</code>.</li>
</ol>` : '<p>Im Browser geht alles. In Safari legt <b>Ablage → Zum Dock hinzufügen</b> Mietshaus als eigenes Fenster an.</p>'}</details>
<details><summary>iPhone oder iPad</summary><ol>
  <li>Öffne <code>${esc(e.adresse)}</code> in Safari${e.mitApp ? ' und melde dich an, sobald dein Passwort festgelegt ist' : ''}.</li>
  <li>Tippe auf <b>Teilen → Zum Home-Bildschirm</b>. Von dort öffnest du Mietshaus wie eine App.</li></ol></details>
<details><summary>Windows, Android oder ein anderer Rechner</summary><p>Tailscale installieren, dann <code>${esc(e.adresse)}</code> im Browser öffnen.</p></details>

<h2>Hilfe</h2>
<p class="klein">Seite lädt nicht? Prüfe, ob Tailscale „Connected“ zeigt und kein anderes VPN läuft. Einladung abgelaufen? ${esc(e.von)} kann dir in Mietshaus jederzeit eine neue geben.</p>
</main></body></html>`;
}
