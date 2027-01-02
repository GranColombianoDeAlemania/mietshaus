// Mietshaus server: the one place that holds the database and the documents. It serves the user interface to browsers
// and to the Mac app, answers its calls over HTTP and runs the background work (monthly charges, daily backup, inbox
// folder, mail, document analysis). Runs in a container on the NAS (modus 'server', users log in) or embedded in the Mac
// app on 127.0.0.1 (modus 'lokal', a random token instead of a login). Only node:http, no framework.
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { gzip } = require('node:zlib');
const { open, api, datenStand, sicherungsOrdner, kontextSetzen } = require('../electron/db.cjs');
const analyse = require('../electron/analyse.cjs');
const eingang = require('../electron/eingang.cjs');
const sicherung = require('../electron/sicherung.cjs');
const { zip } = require('../electron/zip.cjs');
const { liesmich } = require('../electron/nkversand.cjs');
const ortszeit = require('../electron/zeit.cjs');
const { ics } = require('./ics.cjs');
const { kandidaten: zaehlerKandidaten } = require('../electron/zaehlerfoto.cjs');
const fintsModul = require('../electron/fints.cjs');
const { bildsuche, MODELL: BILDMODELL } = require('../electron/bildsuche.cjs');
const authModul = require('./auth.cjs');
const geheim = require('./geheim.cjs');
const versandModul = require('./versand.cjs');
const pushModul = require('./push.cjs');
const passkeyModul = require('./passkey.cjs');
const zustaendige = require('../electron/zustaendig.cjs');

const { VERSION, DESKTOP_SCHNITTSTELLE, vergleichen, neuesteVersion } = require('../electron/version.cjs');
const { neuerungenMitteilung } = require('../electron/neuerungen.cjs');
const TYPEN = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.pdf': 'application/pdf', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8', '.xml': 'application/xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.tif': 'image/tiff', '.tiff': 'image/tiff',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm' };
const SICHERHEIT = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'SAMEORIGIN', 'Cross-Origin-Opener-Policy': 'same-origin' };
// Archive files come from outside (e-mail intake, uploads). Those a browser could run script in open sandboxed:
// no script, no requests, not the app's origin. PDFs, pictures and videos stay as they are (the viewers need them so).
const SKRIPTFAEHIG = new Set(['.html', '.htm', '.xhtml', '.xml', '.svg', '.xsl', '.xslt']);
const ABGESCHOTTET = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:";
const MAX_UPLOAD = 300 * 1024 * 1024;
// Functions answered by the server itself, not by the database API.
const MEINE = new Set(['mitteilungen', 'mitteilungenUngelesen', 'mitteilungGelesen', 'alleMitteilungenGelesen', 'aufgabenListe', 'aufgabenKennzahlen', 'vorgangStatus', 'vorgangKommentieren']);
const NUR_SERVER = new Set(['bildsucheStatus', 'bildsucheEinschalten', 'bildsucheAusschalten', 'benutzerListe', 'benutzerAnlegen', 'benutzerAendern', 'claudeToken', 'meineAufgaben', 'passkeyListe', 'passkeyLoeschen', 'personEinladen', 'einladungErneuern', 'zugangscode', 'notfallcodes', 'einladungMailen', 'schrittErledigt', 'kalenderAbo', 'passwortAendern', 'emailSetzen']);

class Fehler extends Error { constructor(status, text) { super(text); this.status = status; } }
// Settings that decide where stored credentials go (mail and SMTP server, account, port, encryption) and where password
// links point to: only a Verwalter may change them – else anyone could point the server at their own host and receive
// the stored password when the connection is tested (F-011).
const ZUGANG_EINSTELLUNGEN = /^(mail|smtp)_(server|port|ssl|benutzer|passwort_server|passwort_enc|passwort_klar)$|^server_adresse$/;
const zugangGeaendert = (werte) => Object.keys(werte ?? {}).some((k) => ZUGANG_EINSTELLUNGEN.test(k));
const dbDatei = (daten) => path.join(daten, 'mietshaus.sqlite');

/**
 * @param {object} o
 * @param {'server'|'lokal'} o.modus
 * @param {string} o.daten        folder for database, documents, backups, key file
 * @param {string} [o.dbFile]     database file (default <daten>/mietshaus.sqlite)
 * @param {string} [o.dist]       built user interface (default ../dist)
 * @param {number} [o.port]       0 = any free port
 * @param {string} [o.host]
 * @param {string} [o.token]      lokal: the token the Mac app uses instead of a login
 * @param {{id:string,name:string}} o.geraet
 * @param {string} [o.tessdata]   OCR language files
 * @param {string} [o.eingang]    server: fixed inbox folder (e.g. /eingang in the container)
 * @param {{lesen:Function,setzen:Function,verschluesselt:boolean}} [o.passwort] mail password store (default: key file)
 * @param {Function} [o.mcp]      (req, res, db, { dokumente, aktualisiert }) handler for /mcp (server/mcp-http.cjs)
 */
async function starten(o) {
  const daten = path.resolve(o.daten);
  fs.mkdirSync(daten, { recursive: true });
  const dbFile = o.dbFile ?? dbDatei(daten);
  const dist = o.dist ?? path.join(__dirname, '..', 'dist');
  const dokumentOrdner = () => path.join(daten, 'dokumente');
  const vorschauOrdner = () => path.join(dokumentOrdner(), 'vorschau');
  // Background work (analysis, inbox, reminders, the calendar subscription) sees both worlds.
  const SYSTEM = { quelle: 'automatik', geraet: o.geraet?.id ?? null, benutzer: null, ueberschreiben: null, rueckfrage: null, welt: null, begrenzt: null };

  let raw = null, roh = null;
  // Tests hand over a prepared database (o.verbindung = { raw, api }); restoring a backup then is not possible.
  const oeffneDb = () => {
    if (o.verbindung) ({ raw, api: roh } = o.verbindung);
    else { raw = open(dbFile, 'app', o.geraet); roh = api(raw); }
  };
  oeffneDb();
  // Background work goes through this proxy: it marks its changes as the server's own (no user).
  const dbSystem = new Proxy({}, { get: (_t, k) => { kontextSetzen(raw, SYSTEM); return roh[k]; } });
  const auth = authModul(() => raw);
  const passkeys = passkeyModul(() => raw);
  const passwort = o.passwort ?? geheim(daten, () => dbSystem);
  const bank = fintsModul({ db: () => dbSystem, geheim: passwort });

  // ---------- events (Server-Sent Events) ----------
  const hoerer = new Set();
  const senden = (kanal, wert, ausser = null) => {
    const zeile = `event: ${kanal}\ndata: ${JSON.stringify(wert ?? null)}\n\n`;
    for (const h of hoerer) if (h.id !== ausser) h.res.write(zeile);
  };
  // Sign of life every 15 seconds with what the traffic light in the app shows: documents still being read, the
  // newest change and who made it.
  const puls = () => {
    const letzte = raw.prepare(`SELECT p.zeit, p.quelle, b.name FROM protokoll p LEFT JOIN benutzer b ON b.id = p.benutzer ORDER BY p.id DESC LIMIT 1`).get();
    return { zeit: new Date().toISOString(), version: VERSION, analyse: roh.analyseAusstehend(),
      letzte: letzte ? { zeit: letzte.zeit, wer: letzte.quelle === 'claude' ? `Claude${letzte.name ? ` für ${letzte.name}` : ''}` : letzte.name } : null };
  };
  const pulsSenden = () => { if (hoerer.size) senden('puls', puls()); };
  // The database is closed for a moment while a backup is restored, and for good when the server stops: the timers
  // then skip a beat instead of bringing the process down.
  const tPuls = setInterval(() => { try { pulsSenden(); } catch {} }, 15_000).unref();
  // Changes written by another process (Claude's MCP server in local mode) reach every window.
  let version = null;
  const tVersion = setInterval(() => {
    try {
      const v = raw.prepare('PRAGMA data_version').get().data_version;
      if (version != null && v !== version) senden('aktualisiert');
      version = v;
    } catch {}
  }, 2000).unref();
  const aenderungen = () => raw.prepare('SELECT total_changes() AS n').get().n;

  // ---------- background work ----------
  const ana = analyse({ db: dbSystem, dokumentOrdner, vorschauOrdner, tessdata: o.tessdata, cacheOrdner: path.join(daten, 'ocr-cache'),
    gleichzeitig: analyse.plaetzeHier(),
    onFertig: (id, nochmal) => { if (nochmal) return nachgelesen(); senden('dokumentAnalysiert', id); pulsSenden(); } });
  // „Alles neu lesen“ goes on for hours: windows hear of it every few seconds instead of with every paper.
  let sammel = null;
  function nachgelesen() {
    const m = dbSystem.neuLesenMeldung();
    if (m) benachrichtigen({ art: 'postfach', ziel: { seite: 'archiv' }, titel: 'Alles neu gelesen', text: `${m.gesamt} Unterlagen gelesen${m.funde ? `, ${m.funde} Angaben zum Ansehen (Archiv → „Alles neu lesen“)` : ''}${m.fehler ? `, ${m.fehler} ließen sich nicht lesen` : ''}.` });
    sammel ??= setTimeout(() => { sammel = null; senden('aktualisiert'); pulsSenden(); }, 5000).unref();
  }
  ana.warteschlange();
  const push = pushModul({ daten, raw: () => raw, senden });
  // Every notification also goes to the bell (db: mitteilungAnlegen), then out as push / desktop notification.
  const benachrichtigen = (n) => {
    try { dbSystem.mitteilungAnlegen(n); } catch (e) { console.error('Glocke', e); }
    return push.benachrichtigen(n).catch((e) => console.error('Benachrichtigung', e));
  };
  const ein = eingang({
    db: dbSystem,
    importieren: (pfade, opt) => {
      const r = ana.importieren(pfade, opt);
      senden('aktualisiert');
      const neu = r.filter((x) => !x.doppelt).length;
      if (neu) benachrichtigen({ art: 'postfach', ziel: { seite: 'postfach' }, titel: 'Neue Dokumente im Postfach', text: `${neu} ${neu === 1 ? 'neues Dokument' : 'neue Dokumente'} von ${opt?.quelle === 'email' ? 'E-Mail' : 'Eingangsordner'}.` });
      return r;
    },
    melden: (text) => senden('meldung', text),
    passwort,
  });
  const eingangsordner = () => o.eingang ?? dbSystem.einstellungen().eingangsordner ?? null;
  const versand = versandModul({ db: () => roh, passwort, dokumentOrdner, importieren: (p2, opt) => ana.importieren(p2, { ...opt, alsBenutzer: roh }) });
  ein.ordnerSetzen(eingangsordner());
  ein.mailPlanen();
  if (dbSystem.einstellungen().mail_aktiv === '1') setTimeout(() => ein.mailAbrufen().catch(() => {}), 20_000).unref();
  const automatik = () => { try { if (dbSystem.automatikLauf().erzeugt) senden('aktualisiert'); } catch (e) { console.error('Automatik', e); } };
  // Files of documents removed for good (recycle bin), with their page previews.
  const dateienEntfernen = (dateien) => {
    for (const d of dateien ?? []) {
      fs.rmSync(path.join(dokumentOrdner(), path.basename(d)), { force: true });
      const stamm = path.parse(path.basename(d)).name;
      try { for (const v of fs.readdirSync(vorschauOrdner())) if (v.startsWith(`${stamm}-`)) fs.rmSync(path.join(vorschauOrdner(), v), { force: true }); } catch {}
    }
  };
  // Documents in the recycle bin for more than 30 days go for good.
  // Tasks due tomorrow or overdue: a reminder to the person in charge, once a day each (from 7 o'clock).
  const erinnern = () => {
    if (new Date().getHours() < 7) return;
    try { for (const n of dbSystem.faelligeErinnerungen()) benachrichtigen(n); } catch (e) { console.error('Erinnerungen', e); }
  };
  const papierkorbLeeren = () => { try { const d = dbSystem.papierkorbLeeren(); dateienEntfernen(d); if (d.length) senden('aktualisiert'); } catch (e) { console.error('Papierkorb', e); } };
  const autoSicherung = () => {
    try {
      if (dbSystem.einstellungen().auto_sicherung === '0') return;
      if (sicherung.automatisch(raw, sicherungsOrdner(dbFile), o.geraet)) dbSystem.setzeEinstellungen({ letzte_auto_sicherung: new Date().toISOString() });
    } catch (e) {
      console.error('Automatische Sicherung', e);
      dbSystem.setzeEinstellungen({ letzter_sicherungsfehler: JSON.stringify({ zeit: new Date().toISOString(), fehler: String(e?.message ?? e) }) });
      senden('meldung', `Automatische Sicherung fehlgeschlagen: ${e?.message ?? e}`);
      benachrichtigen({ art: 'sicherung', ziel: { seite: 'status' }, titel: 'Sicherung fehlgeschlagen', text: String(e?.message ?? e).slice(0, 200) });
      return;
    }
    // Once a month the newest backup is restored on trial (into a temporary copy).
    try {
      const letzter = JSON.parse(dbSystem.einstellungen().sicherungstest ?? 'null');
      if (!letzter || Date.now() - new Date(letzter.zeit).getTime() > 30 * 864e5) sicherungTesten();
    } catch (e) { console.error('Sicherungstest', e); }
  };
  const sicherungTesten = () => {
    const r = sicherung.testen(sicherungsOrdner(dbFile));
    dbSystem.setzeEinstellungen({ sicherungstest: JSON.stringify(r) });
    if (!r.ok) {
      senden('meldung', `Sicherungstest fehlgeschlagen: ${r.fehler}`);
      benachrichtigen({ art: 'sicherung', ziel: { seite: 'status' }, titel: 'Sicherungstest fehlgeschlagen', text: String(r.fehler).slice(0, 200) });
    }
    return r;
  };
  // Folder sizes for the status page (documents can be many; this runs only when the page asks).
  const ordnerGroesse = (o2) => {
    let n = 0, b = 0;
    const gehe = (d) => { let e = []; try { e = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const x of e) { const p2 = path.join(d, x.name); if (x.isDirectory()) gehe(p2); else { n++; try { b += fs.statSync(p2).size; } catch {} } } };
    gehe(o2);
    return { anzahl: n, bytes: b };
  };
  // Is there a newer release? Asked once a day (server mode; the Mac app asks for itself). MIETSHAUS_UPDATE_PRUEFEN=0 stops it.
  let neueste = null;
  const updatePruefen = async () => {
    if (o.modus !== 'server' || process.env.MIETSHAUS_UPDATE_PRUEFEN === '0') return;
    const n = await neuesteVersion();
    if (n) neueste = vergleichen(n.version, VERSION) > 0 ? n : null;
  };
  // Morning overview from 7 o'clock, once a day, to every user who wants it: urgent points, today's appointments, own
  // cases due. Nothing is sent when there is nothing to do.
  const morgenUebersicht = async () => {
    if (o.modus !== 'server' || new Date().getHours() < 7) return;
    const heute = ortszeit.heute();
    if (dbSystem.einstellungen().push_morgen === heute) return;
    dbSystem.setzeEinstellungen({ push_morgen: heute });
    const dringend = dbSystem.hinweise().filter((h) => h.stufe === 'rot').length;
    const termine = dbSystem.termineListe(heute, heute).filter((t) => !t.erledigt).length;
    for (const b of raw.prepare(`SELECT DISTINCT b.id FROM benutzer b JOIN push_abos a ON a.benutzer_id = b.id WHERE b.aktiv = 1`).all()) {
      const faellig = dbSystem.meineAufgaben(b.id).filter((v) => v.faellig && v.faellig <= heute).length;
      const teile = [dringend && `${dringend} dringend`, termine && `${termine} ${termine === 1 ? 'Termin' : 'Termine'} heute`, faellig && `${faellig} ${faellig === 1 ? 'Aufgabe' : 'Aufgaben'} fällig`].filter(Boolean);
      if (teile.length) await benachrichtigen({ art: 'morgen', benutzer: b.id, titel: 'Guten Morgen – Mietshaus', text: `${teile.join(', ')}.` });
    }
  };
  // After an update, what is new (every mode). On the NAS also warnings about the server itself, at most once a day each:
  // little space left, no backup for two days. Returns the notifications sent (for the test).
  const serverWarnungen = async (platz = null) => {
    const e = dbSystem.einstellungen();
    const warnungen = [];
    // After an update (in every mode): what is new, for everybody's bell – from electron/neuerungen.cjs.
    if (e.letzte_version !== VERSION) {
      if (e.letzte_version) warnungen.push({ art: 'version', ...(neuerungenMitteilung(e.letzte_version, VERSION)
        ?? { titel: `Mietshaus ${VERSION} wurde installiert`, text: `Vorher lief ${e.letzte_version}. Was neu ist, steht unter Einstellungen → Status → „Was ist neu?“.` }) });
      dbSystem.setzeEinstellungen({ letzte_version: VERSION });
    }
    // The rest concerns the server on the NAS only.
    if (o.modus === 'server') {
      const heute = ortszeit.heute();
      const gesendet = JSON.parse(e.server_warnungen ?? '{}');
      const warnen = (art, titel, text) => { if (gesendet[art] !== heute) { gesendet[art] = heute; warnungen.push({ art, titel, text }); } };
      try {
        const p = platz ?? (() => { const s = fs.statfsSync(daten); return { frei: s.bavail * s.bsize, gesamt: s.blocks * s.bsize }; })();
        if (p.frei < 2 * 1024 ** 3 || p.frei < p.gesamt * 0.1)
          warnen('platz', 'Speicher auf der Synology wird knapp', `Noch ${(p.frei / 1024 ** 3).toLocaleString('de-DE', { maximumFractionDigits: 1 })} GB frei (${Math.round(p.frei / p.gesamt * 100)} %). Sicherungen und Dokumente brauchen Platz.`);
      } catch {}
      const letzte = e.letzte_auto_sicherung ? Date.parse(e.letzte_auto_sicherung) : null;
      if (e.auto_sicherung !== '0' && letzte && Date.now() - letzte > 2 * 864e5)
        warnen('sicherung', 'Keine Sicherung seit zwei Tagen', `Die letzte automatische Sicherung war am ${new Date(letzte).toLocaleString('de-DE')}. Bitte unter Einstellungen → Status nachsehen.`);
      dbSystem.setzeEinstellungen({ server_warnungen: JSON.stringify(gesendet) });
    }
    for (const w of warnungen) await benachrichtigen({ art: 'server', ziel: { seite: 'status' }, titel: w.titel, text: w.text });
    return warnungen;
  };
  automatik();
  papierkorbLeeren();
  const t1 = setTimeout(() => { autoSicherung(); updatePruefen(); morgenUebersicht(); erinnern(); serverWarnungen().catch((e) => console.error('Serverwarnungen', e)); }, 60_000);
  const schluesselAufraeumen = () => { try { raw.prepare(`DELETE FROM vorgangsschluessel WHERE zeit < datetime('now', '-60 days')`).run(); } catch (e) { console.error('Vorgangsschlüssel', e); } };
  const t2 = setInterval(() => { automatik(); papierkorbLeeren(); schluesselAufraeumen(); erinnern(); autoSicherung(); morgenUebersicht(); serverWarnungen().catch((e) => console.error('Serverwarnungen', e)); }, 3600_000);
  // Image search: while switched on, a few photos at a time get their keywords; the model is loaded once first.
  const bilder = bildsuche({ ordner: path.join(daten, 'modelle') });
  let bilderLaufen = false;
  const bilderTakt = async () => {
    if (bilderLaufen || dbSystem.einstellungen().bildsuche !== '1') return;
    if (!bilder.vorhanden()) { if (!bilder.ladestand()?.laeuft && !bilder.ladestand()?.fehler) bilder.herunterladen(); return; }
    bilderLaufen = true;
    try {
      for (const d of dbSystem.bilderOhneStichworte(3)) {
        try {
          const r = await bilder.auswerten(path.join(dokumentOrdner(), path.basename(d.datei)));
          dbSystem.bildStichworteSetzen(d.id, r.stichworte, r.vektor);
        } catch (e) {
          // A file that cannot be read gets an empty list, so it is not tried again and again.
          console.error('Bildsuche', d.datei, e?.message ?? e);
          dbSystem.bildStichworteSetzen(d.id, [], null);
        }
      }
    } finally { bilderLaufen = false; }
  };
  const tBilder = setInterval(() => { bilderTakt().catch((e) => console.error('Bildsuche', e)); }, 15_000);
  const t3 = setInterval(updatePruefen, 24 * 3600_000);

  // ---------- helpers ----------
  const json = (res, status, wert, kopf = {}) => {
    const text = JSON.stringify(wert ?? null), alle = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SICHERHEIT, ...kopf };
    // Long lists travel compressed: over the mobile network they are the larger part of the wait.
    if (text.length < 16_384 || !/\bgzip\b/.test(res.req.headers['accept-encoding'] ?? '')) { res.writeHead(status, alle); res.end(text); return; }
    gzip(text, { level: 4 }, (e, b) => { if (res.destroyed) return; res.writeHead(status, e ? alle : { ...alle, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' }); res.end(e ? text : b); });
  };
  const lesen = (req, max = MAX_UPLOAD) => new Promise((ok, nein) => {
    let teile = [];
    let n = 0;
    // Too large: the answer goes out at once and the rest is read and thrown away. Hanging up instead looks like a lost
    // connection to the sender, who then tries again and again (F-152).
    const zuGross = () => { teile = []; nein(new Fehler(413, `Die Datei ist zu groß (höchstens ${Math.round(max / 1024 / 1024)} MB).`)); };
    if (Number(req.headers['content-length']) > max) zuGross();
    req.on('data', (c) => { n += c.length; if (n > 5 * max) req.destroy(); else if (n > max) zuGross(); else teile.push(c); });
    req.on('end', () => ok(Buffer.concat(teile)));
    req.on('error', nein);
  });
  // A broken request is the sender's mistake (400), not a server fault.
  const objektAus = (text) => {
    let w;
    try { w = JSON.parse(text); } catch { throw new Fehler(400, 'Die Anfrage ist unvollständig oder beschädigt.'); }
    if (!w || typeof w !== 'object' || Array.isArray(w)) throw new Fehler(400, 'Die Anfrage hat ein unbekanntes Format.');
    return w;
  };
  const jsonLesen = async (req) => { const b = await lesen(req, 20 * 1024 * 1024); return b.length ? objektAus(b.toString('utf8')) : {}; };
  // A broken cookie of another program on the same host is left as it is instead of failing the request.
  const klartext = (t) => { try { return decodeURIComponent(t); } catch { return t; } };
  const cookies = (req) => Object.fromEntries((req.headers.cookie ?? '').split(';').map((c) => c.trim().split('=')).filter((x) => x[0]).map(([k, ...v]) => [k, klartext(v.join('='))]));
  const sicher = (req) => req.headers['x-forwarded-proto'] === 'https' || req.socket.encrypted;
  const cookie = (req, name, wert, tage) => `${name}=${encodeURIComponent(wert)}; Path=/; HttpOnly; SameSite=Strict${sicher(req) ? '; Secure' : ''}; Max-Age=${tage * 86400}`;
  const ip = (req) => req.socket.remoteAddress ?? '?';
  const tokenGleich = (a, b) => !!a && !!b && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

  // Who is asking: { benutzer } for a session, { lokal: true } for the Mac app's token, { claude } for a Claude token.
  // The address password links in e-mails point to: the one a Verwalter last logged in at (from the browser's Origin,
  // after a correct password or passkey) – not taken from whoever asks for a link.
  function adresseMerken(req, b) {
    const origin = String(req.headers.origin ?? '');
    if (b?.verwalter && /^https?:\/\/[a-z0-9.:[\]-]+$/i.test(origin) && dbSystem.einstellungen().server_adresse !== origin) dbSystem.setzeEinstellungen({ server_adresse: origin });
  }
  function wer(req) {
    const c = cookies(req);
    const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    if (o.modus === 'lokal' && (tokenGleich(c.mietshaus_lokal, o.token) || tokenGleich(bearer, o.token))) return { lokal: true, benutzer: null };
    if (o.modus === 'server') {
      const b = auth.sitzung(c.mietshaus);
      if (b) return { benutzer: b, token: c.mietshaus };
      const cb = bearer?.startsWith('mh_') ? auth.claudeBenutzer(bearer) : null;
      if (cb) return { benutzer: cb, claude: true };
    }
    return null;
  }
  const weltFuer = (b, kopf) => (b && !b.verwalter && (b.welten === 'privat' || b.welten === 'weg') ? b.welten
    : ['privat', 'weg'].includes(kopf) ? kopf : null);
  const kontext = (req, w, quelle = 'app') => kontextSetzen(raw, { quelle: w.claude ? 'claude' : quelle, geraet: String(req.headers['x-geraet'] ?? '').slice(0, 80) || o.geraet?.id || null,
    benutzer: w.benutzer?.id ?? null, ueberschreiben: req.headers['x-ueberschreiben'] === '1' ? '1' : null,
    // The world the user works in (electron/welt.cjs); none (Claude, a view of both) shows both.
    // A user kept to one world (E-14) works only in it, whatever the request asks for – also „beide“ and Claude.
    welt: weltFuer(w.benutzer, req.headers['x-welt']),
    // Set only for such a user: houses of the other world are left out of every house list and cannot be changed.
    begrenzt: weltFuer(w.benutzer, null),
    // Plausibility questions for the app's own requests, unless just confirmed.
    rueckfrage: req.headers['x-bestaetigt'] === '1' ? null : '1' });

  function statisch(req, res, pfad) {
    // Jago's little films: with byte ranges, which Safari needs to play a video.
    if (/^\/jago\/[a-z0-9-]+\.mp4$/.test(pfad)) return datei(req, res, path.join(dist, 'jago'), path.basename(pfad));
    let klar;
    try { klar = decodeURIComponent(pfad); } catch { throw new Fehler(400, 'Ungültige Adresse.'); }
    let ziel = path.join(dist, path.normalize(klar).replace(/^(\.\.[/\\])+/, ''));
    if (!ziel.startsWith(dist) || !fs.existsSync(ziel) || fs.statSync(ziel).isDirectory()) {
      // A missing file (logo, script) is a 404 – the page itself only for addresses inside the app.
      if (path.extname(pfad)) return json(res, 404, { fehler: 'Datei nicht gefunden.' });
      ziel = path.join(dist, 'index.html');
    }
    if (!fs.existsSync(ziel)) return json(res, 503, { fehler: 'Die Oberfläche ist nicht gebaut (npm run build).' });
    const ext = path.extname(ziel).toLowerCase();
    // Only the built files with a hash in their name (assets/) may be kept for long; sw.js, icons and the page are checked each time.
    const lange = ziel.startsWith(path.join(dist, 'assets') + path.sep);
    res.writeHead(200, { 'Content-Type': TYPEN[ext] ?? 'application/octet-stream', 'Cache-Control': lange ? 'public, max-age=31536000, immutable' : 'no-cache', ...SICHERHEIT });
    fs.createReadStream(ziel).pipe(res);
  }

  // A file of the archive. Byte ranges are answered too: Safari plays videos only from a server that does (206).
  function datei(req, res, ordner, name, herunterladen = null, benannt = null) {
    const p = path.join(ordner, path.basename(name));
    if (!fs.existsSync(p)) return json(res, 404, { fehler: 'Datei nicht gefunden.' });
    const groesse = fs.statSync(p).size;
    const ext = path.extname(p).toLowerCase();
    const kopf = { 'Content-Type': TYPEN[ext] ?? 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=3600', ...SICHERHEIT };
    if (SKRIPTFAEHIG.has(ext)) kopf['Content-Security-Policy'] = ABGESCHOTTET;
    if (herunterladen) kopf['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(herunterladen)}`;
    else if (benannt) kopf['Content-Disposition'] = `inline; filename*=UTF-8''${encodeURIComponent(benannt)}`;
    const b = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? '').trim());
    if (b && (b[1] || b[2])) {
      // "bytes=a-b", "bytes=a-" or the last n bytes "bytes=-n".
      let von = b[1] ? Number(b[1]) : Math.max(0, groesse - Number(b[2]));
      let bis = b[1] && b[2] ? Math.min(Number(b[2]), groesse - 1) : groesse - 1;
      if (!b[1]) { von = Math.max(0, groesse - Number(b[2])); bis = groesse - 1; }
      if (von >= groesse || von > bis) { res.writeHead(416, { 'Content-Range': `bytes */${groesse}`, ...SICHERHEIT }); return res.end(); }
      res.writeHead(206, { ...kopf, 'Content-Range': `bytes ${von}-${bis}/${groesse}`, 'Content-Length': bis - von + 1 });
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(p, { start: von, end: bis }).pipe(res);
    }
    res.writeHead(200, { ...kopf, 'Content-Length': groesse });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(p).pipe(res);
  }

  // A name every file system takes: no path, no control characters, at most 200 bytes („ü“ has two); the ending stays.
  const dateiname = (name) => {
    const n = path.basename(String(name || 'Datei')).replace(/[/\\:*?"<>|\u0000-\u001f\u007f]/g, '_');
    if (/^\.*$/.test(n)) return 'Datei';
    const ext = Buffer.byteLength(path.extname(n)) <= 20 ? path.extname(n) : '';
    const stamm = [...n.slice(0, n.length - ext.length)];
    while (Buffer.byteLength(stamm.join('') + ext) > 200) stamm.pop();
    return stamm.join('') + ext;
  };
  // Uploaded bytes into a temporary file that keeps the original name (the archive shows it).
  const temporaer = (name, inhalt) => {
    const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'mietshaus-up-'));
    const p = path.join(ordner, dateiname(name));
    fs.writeFileSync(p, inhalt);
    return { p, weg: () => fs.rmSync(ordner, { recursive: true, force: true }) };
  };

  // Backups uploaded for restoring wait here until the user decides (two steps: pruefen, einspielen).
  const wartend = new Map();
  const standText = (s) => ({ zeit: s.zeit, geraet: s.geraet_name ?? null });
  function sicherungPruefen(dateiPfad) {
    const gewaehlt = sicherung.pruefen(dateiPfad);
    const jetzt = datenStand(raw);
    const gleich = (s) => !s.datenbank_id || !jetzt.datenbank_id || s.datenbank_id === jetzt.datenbank_id;
    const neueste = sicherung.liste([sicherungsOrdner(dbFile), path.dirname(dateiPfad)], { ohne: [dbFile, dateiPfad] }).filter(gleich)[0];
    const kennung = crypto.randomUUID();
    wartend.set(kennung, dateiPfad);
    const neuere = neueste && neueste.zeit > gewaehlt.zeit ? neueste : null;
    if (neuere) wartend.set(`${kennung}:neueste`, neuere.datei);
    return { kennung, gewaehlt: { name: path.basename(dateiPfad), ...standText(gewaehlt) }, jetzt: standText(jetzt), anderer_bestand: !gleich(gewaehlt),
      aelter: !!(jetzt.zeit && gewaehlt.zeit < jetzt.zeit), neuere: neuere ? { name: path.basename(neuere.datei), ...standText(neuere) } : null };
  }

  // Errors of the business logic (e.g. "Diese Person ist noch … zugeordnet") are answers for the user, not server faults.
  // Network errors (e.g. mail server not reachable) come as AggregateError without a message of their own.
  const alsFehler = (e) => (e instanceof Fehler ? e
    : e?.code === 'KONFLIKT' ? Object.assign(new Fehler(409, e.message), { konflikt: e.konflikt })
      : e?.code === 'RUECKFRAGE' ? Object.assign(new Fehler(409, e.message), { bestaetigen: e.bestaetigen })
      : new Fehler(400, e?.message || e?.errors?.[0]?.message || e?.code || String(e)));
  const fachlich = (fn) => {
    try {
      const r = fn();
      return r instanceof Promise ? r.catch((e) => { throw alsFehler(e); }) : r;
    } catch (e) { throw alsFehler(e); }
  };

  // One call of the business logic for /api/call: returns the value and the extra response headers.
  async function aufrufen({ fn, args: argumente = [] }, req, w) {
    if (!Array.isArray(argumente)) throw new Fehler(400, 'Die Anfrage hat ein unbekanntes Format.');
    // The calendar marks the cases of the signed-in user (filter "nur meine").
    const args = fn === 'kalender' ? [argumente[0], argumente[1], w.benutzer?.id ?? null]
      // The bell shows only the signed-in user's notifications, and creating them is the server's business.
      // Private finances: every fin… function works on the signed-in user's rows only (electron/finanzen.cjs).
      : MEINE.has(fn) || /^fin[A-Z]/.test(String(fn)) ? [w.benutzer?.id ?? null, ...argumente]
      // Jago's ideas and faults: everyone their own, a Verwalter all (electron/jago.cjs).
        : /^rueckmeldung/.test(String(fn)) ? [w.benutzer ? { id: w.benutzer.id, verwalter: !!w.benutzer.verwalter } : null, ...argumente] : argumente;
    if (fn === 'mitteilungAnlegen') throw new Fehler(403, 'Nicht erlaubt.');
    if (fn === 'setzeEinstellungen' && o.modus === 'server' && !w.benutzer?.verwalter && zugangGeaendert(argumente[0]))
      throw new Fehler(403, 'Mail-Server, Zugangsdaten und die Adresse für Links in E-Mails darf nur ein Verwalter ändern.');
    // The resolution register is a record (§ 24 Abs. 7 WEG): only a Verwalter may delete an entry – also by undoing its
    // creation in the change log (F-020).
    if (o.modus === 'server' && !w.benutzer?.verwalter && ((fn === 'remove' && argumente[0] === 'beschluesse') || (fn === 'protokollRueckgaengig'
      && !!raw.prepare(`SELECT 1 FROM protokoll WHERE id = ? AND tabelle = 'beschluesse' AND aktion = 'angelegt'`).get(Number(argumente[0]) || 0))))
      throw new Fehler(403, 'Einträge der Beschluss-Sammlung darf nur ein Verwalter löschen. Sonst den Status auf „aufgehoben“ setzen.');
    // Deleting the house would take the whole register with it (F-027).
    if (o.modus === 'server' && !w.benutzer?.verwalter && fn === 'remove' && argumente[0] === 'objekte'
      && !!raw.prepare('SELECT 1 FROM beschluesse WHERE objekt_id = ?').get(Number(argumente[1]) || 0))
      throw new Fehler(403, 'Zu diesem Haus gibt es eine Beschluss-Sammlung; ein solches Haus darf nur ein Verwalter löschen.');
    // The server's own functions (e.g. „Meine Aufgaben“) see this request's user and world too.
    if (NUR_SERVER.has(fn)) { kontext(req, w); return [await fachlich(() => serverFunktion(fn, args, w)), {}]; }
    if (typeof fn !== 'string' || !Object.hasOwn(roh, fn) || typeof roh[fn] !== 'function') throw new Fehler(400, `Unbekannte Funktion: ${fn}`);
    // Setting the context writes to temp.kontext: counted before, every read would look like a change (and
    // other windows would reload, which made them reload each other).
    kontext(req, w);
    const vorher = aenderungen();
    // A case assigned to others: each newly assigned user (not the one assigning) gets a notification.
    const zuweisung = fn === 'save' && args[0] === 'vorgaenge' && args[1] && ('zustaendig' in args[1] || 'mit_zustaendig' in args[1])
      ? { alt: args[1].id ? zustaendige.alle(raw.prepare('SELECT zustaendig, mit_zustaendig FROM vorgaenge WHERE id = ?').get(args[1].id)) : [] } : null;
    let wert = await fachlich(() => roh[fn](...args));
    // A comment notifies everybody in charge.
    if (fn === 'vorgangKommentieren' && wert?.benachrichtigen) { for (const n of [wert.benachrichtigen].flat()) benachrichtigen(n); wert = true; }
    // Removed for good: the records are gone, their files go too.
    if (fn === 'dokumentEndgueltig' || fn === 'papierkorbLeeren') { dateienEntfernen(wert); wert = wert.length; }
    if (fn === 'neuLesenStarten' && wert) setImmediate(ana.warteschlange);
    if (zuweisung) {
      const id = args[1].id ?? wert;
      const v = raw.prepare('SELECT v.titel, v.faellig, v.objekt_id, v.zustaendig, v.mit_zustaendig, o.bezeichnung AS objekt FROM vorgaenge v LEFT JOIN objekte o ON o.id = v.objekt_id WHERE v.id = ?').get(id);
      const neu = v ? zustaendige.alle(v).filter((b) => !zuweisung.alt.includes(b)) : [];
      for (const b of neu.filter((x) => x !== w.benutzer?.id)) {
        benachrichtigen({ art: 'aufgaben', benutzer: b, ziel: { vorgang: id, objektId: v.objekt_id ?? null }, titel: `${w.benutzer?.name ?? 'Jemand'} hat dir einen Vorgang zugewiesen`,
          text: `${v.titel}${v.objekt ? ` · ${v.objekt}` : ''}${v.faellig ? ` · fällig ${v.faellig.split('-').reverse().join('.')}` : ''}` });
      }
      // The history of the task says who handed it to whom (others than the one assigning, as before).
      const namen = neu.filter((x) => x !== w.benutzer?.id).map((b) => raw.prepare('SELECT name FROM benutzer WHERE id = ?').get(b)?.name).filter(Boolean);
      if (namen.length) raw.prepare(`INSERT INTO vorgangseintraege (vorgang_id, datum, art, text, von) VALUES (?, ?, 'status', ?, ?)`)
        .run(id, ortszeit.heute(), `Zugewiesen an ${namen.join(', ')}`, w.benutzer?.name ?? null);
    }
    // Stored mail passwords (encrypted) stay on the server; the page only learns that one is set.
    if (fn === 'einstellungen') wert = Object.fromEntries(Object.entries(wert).map(([k, v]) => [k, /_passwort_(server|enc|klar)$/.test(k) && v ? 'gesetzt' : v]));
    const geaendert = aenderungen() !== vorher;
    if (geaendert) { senden('aktualisiert', null, req.headers['x-client'] ?? null); pulsSenden(); }
    // A call that changed nothing may be kept by the browser for reading without a connection.
    return [wert === undefined ? null : wert, geaendert ? {} : { 'X-Lesend': '1' }];
  }

  // A change sent again with the same key (the page retries after a broken connection, the user saves the same thing
  // again, or a device that worked offline sends its changes days later) is not done twice: a second request waits
  // for the first (in memory) or gets the stored answer (table vorgangsschluessel, kept 60 days, also across restarts).
  const laufend = new Map();
  async function einmal(schluessel, benutzer, ausfuehren) {
    if (typeof schluessel !== 'string' || !/^[\w-]{8,80}$/.test(schluessel)) return ausfuehren();
    const b = benutzer ?? 0;
    const k = `${b}:${schluessel}`;
    const lauf = laufend.get(k);
    if (lauf) { const [wert, kopf] = await lauf; return [wert, { ...kopf, 'X-Wiederholt': '1' }]; }
    const alt = raw.prepare('SELECT antwort FROM vorgangsschluessel WHERE benutzer = ? AND schluessel = ?').get(b, schluessel);
    if (alt) return [alt.antwort == null ? null : JSON.parse(alt.antwort), { 'X-Wiederholt': '1' }];
    const antwort = ausfuehren();
    laufend.set(k, antwort);
    try {
      const [wert, kopf] = await antwort;
      // Only changes are kept: a read sent again should see the current data.
      if (!kopf['X-Lesend']) {
        const j = JSON.stringify(wert ?? null);
        raw.prepare('INSERT OR REPLACE INTO vorgangsschluessel (benutzer, schluessel, antwort) VALUES (?, ?, ?)').run(b, schluessel, j.length <= 100_000 ? j : null);
      }
      return [wert, kopf];
    } finally { laufend.delete(k); }
  }

  // ---------- routes ----------
  async function bearbeiten(req, res) {
    const u = new URL(req.url, 'http://x');
    const p = u.pathname;
    const post = req.method === 'POST';
    // Calls that change something must carry this header: a foreign web page cannot send it without CORS, which is off.
    if (post && req.headers['x-mietshaus'] !== '1') throw new Fehler(403, 'Anfrage ohne Kennung abgelehnt.');

    if (p === '/api/status') {
      const w = wer(req);
      return json(res, 200, { modus: o.modus, version: VERSION, desktop_schnittstelle: DESKTOP_SCHNITTSTELLE, angemeldet: !!w, benutzer: w?.benutzer ?? null,
        einrichtung: o.modus === 'server' && auth.anzahl() === 0 });
    }
    // Calendar subscription: the secret link is the key (calendar apps send no cookie).
    const abo = /^\/kalender\/([A-Za-z0-9_-]{20,64})\.ics$/.exec(p);
    if (o.modus === 'server' && req.method === 'GET' && abo) {
      const b = auth.kalenderBenutzer(abo[1]);
      if (!b) throw new Fehler(404, 'Unbekannter Kalender.');
      const t = ortszeit.heute();
      const plus = (n) => new Date(Date.parse(`${t}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
      // One subscription for both worlds; the WEG entries say so.
      // A user kept to one world (E-14) gets only its dates.
      const nurWelt = weltFuer(b, null);
      const inhalt = ics(dbSystem.kalender(plus(-90), plus(365), b.id).filter((x) => !nurWelt || !x.welt || x.welt === nurWelt).map((x) => (x.welt === 'weg' ? { ...x, titel: `WEG · ${x.titel}` } : x)), { name: 'Mietshaus' });
      res.writeHead(200, { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': 'inline; filename="mietshaus.ics"', ...SICHERHEIT });
      return res.end(inhalt);
    }
    if (o.modus === 'lokal' && p === '/lokal') {
      // The Mac app opens /lokal?token=…: the token becomes a cookie and is gone from the address.
      if (!tokenGleich(u.searchParams.get('token') ?? '', o.token)) throw new Fehler(401, 'Falscher Schlüssel.');
      res.writeHead(302, { Location: '/', 'Set-Cookie': cookie(req, 'mietshaus_lokal', o.token, 3650), ...SICHERHEIT });
      return res.end();
    }
    if (o.modus === 'server' && post && p === '/api/einrichten') {
      if (auth.anzahl() > 0) throw new Fehler(409, 'Es gibt schon einen Benutzer.');
      const { login, name, passwort: pw } = await jsonLesen(req);
      // Checked again after the body arrived, right before the (synchronous) insert: a second set-up that started
      // meanwhile would otherwise also pass and get its own account and session (F-054).
      if (auth.anzahl() > 0) throw new Fehler(409, 'Es gibt schon einen Benutzer.');
      const id = fachlich(() => auth.anlegen({ login, name, passwort: pw }));
      return json(res, 200, { ok: true }, { 'Set-Cookie': cookie(req, 'mietshaus', auth.sitzungAnlegen(id, req.headers['user-agent']), 30) });
    }
    // „Passwort vergessen?“: with an own e-mail address (and e-mail sending set up) a two-hour link goes there;
    // otherwise the Verwalter are told and create a password link. The answer never says whether the login exists.
    if (o.modus === 'server' && post && p === '/api/passwort-vergessen') {
      const schluessel = `${ip(req)}|vergessen`;
      const warten = auth.bremse.gesperrt(schluessel);
      if (warten) throw new Fehler(429, `Zu viele Anfragen. Bitte in ${warten} Sekunden noch einmal.`);
      auth.bremse.fehler(schluessel); // every request counts: five, then a pause
      const { login } = await jsonLesen(req);
      const e = dbSystem.einstellungen();
      const mailGeht = !!(e.smtp_server && e.server_adresse);
      let r = auth.vergessen(login, mailGeht);
      if (r?.token) {
        try {
          await versand.systemMail({ an: r.email, betreff: 'Mietshaus: neues Passwort festlegen',
            text: `Hallo ${r.benutzer.name},\n\nfür deinen Mietshaus-Zugang (${r.benutzer.login}) wurde ein neues Passwort angefordert. Mit diesem Link legst du es fest – er gilt einmal und zwei Stunden lang:\n\n${e.server_adresse}/?einladung=${encodeURIComponent(r.token)}\n\nWarst du das nicht, ignoriere diese E-Mail; dein bisheriges Passwort bleibt gültig.` });
        } catch (err) {
          console.error('Passwort-Mail', err?.message ?? err);
          r = auth.vergessen(login, false);
        }
      }
      if (r && !r.token) for (const id of auth.verwalterIds()) benachrichtigen({ art: 'zugang', benutzer: id, titel: 'Passwort vergessen',
        text: `${r.benutzer.name} (${r.benutzer.login}) kommt nicht mehr hinein: Einstellungen → Benutzer → „Passwort zurücksetzen“.`, ziel: { seite: 'einstellungen' } });
      return json(res, 200, { ok: true });
    }
    if (o.modus === 'server' && post && p === '/api/anmelden') {
      const { login, passwort: pw } = await jsonLesen(req);
      // Wrong passwords slow down this login from this address only.
      const schluessel = `${ip(req)}|${String(login ?? '').toLowerCase()}`;
      const warten = auth.bremse.gesperrt(schluessel);
      if (warten) throw new Fehler(429, `Zu viele Versuche. Bitte in ${warten} Sekunden noch einmal.`);
      const b = auth.anmelden(login, pw);
      if (!b) { auth.bremse.fehler(schluessel); throw new Fehler(401, 'Login oder Passwort falsch.'); }
      auth.bremse.erfolg(schluessel);
      adresseMerken(req, b);
      return json(res, 200, { benutzer: b }, { 'Set-Cookie': cookie(req, 'mietshaus', auth.sitzungAnlegen(b.id, req.headers['user-agent']), 30) });
    }
    // Invitation: who is invited (shown on the page), then the password the person chooses.
    if (o.modus === 'server' && p === '/api/einladung') {
      const schluessel = `${ip(req)}|einladung`;
      const warten = auth.bremse.gesperrt(schluessel);
      if (warten) throw new Fehler(429, `Zu viele Versuche. Bitte in ${warten} Sekunden noch einmal.`);
      if (!post) {
        const info = auth.einladungPruefen(u.searchParams.get('token'));
        if (!info) { auth.bremse.fehler(schluessel); throw new Fehler(404, 'Diese Einladung ist abgelaufen oder wurde schon benutzt. Bitte eine neue anfordern.'); }
        return json(res, 200, info);
      }
      const { token, passwort: pw } = await jsonLesen(req);
      let b;
      try { b = auth.einladungEinloesen(token, pw); } catch (e) { if (/abgelaufen/.test(e.message)) auth.bremse.fehler(schluessel); throw new Fehler(400, e.message); }
      auth.bremse.erfolg(schluessel);
      return json(res, 200, { benutzer: b }, { 'Set-Cookie': cookie(req, 'mietshaus', auth.sitzungAnlegen(b.id, req.headers['user-agent']), 30) });
    }
    // A new password with a code (E-22): from the Verwalter or an emergency code. No session: the person signs in with the
    // new password (OWASP). They are told about it in the bell and, where possible, by e-mail (NIST 800-63B, 4.6).
    if (o.modus === 'server' && post && p === '/api/zugang-zuruecksetzen') {
      const { login, code, passwort: pw } = await jsonLesen(req);
      const schluessel = `${ip(req)}|zugang`;
      const warten = auth.bremse.gesperrt(schluessel);
      if (warten) throw new Fehler(429, `Zu viele Versuche. Bitte in ${warten} Sekunden noch einmal.`);
      let r;
      try { r = auth.mitCodeSetzen(login, code, pw); } catch (e) { if (e.falscherCode) auth.bremse.fehler(schluessel); throw new Fehler(400, e.message); }
      auth.bremse.erfolg(schluessel);
      auth.bremse.erfolg(`${ip(req)}|${r.benutzer.login.toLowerCase()}`);
      const wie = r.notfall ? `mit einem Notfallcode (noch ${r.uebrig} übrig)` : 'mit einem Code vom Verwalter';
      const text = `Dein Passwort wurde ${wie} zurückgesetzt. Warst du das nicht, sag sofort einem Verwalter Bescheid.`;
      benachrichtigen({ art: 'zugang', benutzer: r.benutzer.id, titel: 'Passwort zurückgesetzt', text, ziel: { seite: 'einstellungen' } });
      if (r.benutzer.email && dbSystem.einstellungen().smtp_server)
        versand.systemMail({ an: r.benutzer.email, betreff: 'Mietshaus: Passwort zurückgesetzt', text: `Hallo ${r.benutzer.name},\n\n${text}` }).catch((e) => console.error('Passwort-Mail', e?.message ?? e));
      return json(res, 200, { ok: true });
    }
    // Login with a passkey: options (challenge), then the signed answer of the device.
    if (o.modus === 'server' && post && p === '/api/passkey/anmelden/optionen') return json(res, 200, await passkeys.anmeldenOptionen(req));
    if (o.modus === 'server' && post && p === '/api/passkey/anmelden') {
      const { vorgang, antwort } = await jsonLesen(req);
      const schluessel = `${ip(req)}|passkey`;
      const warten = auth.bremse.gesperrt(schluessel);
      if (warten) throw new Fehler(429, `Zu viele Versuche. Bitte in ${warten} Sekunden noch einmal.`);
      let id;
      try { id = await passkeys.anmelden(req, vorgang, antwort); } catch (e) { auth.bremse.fehler(schluessel); throw new Fehler(401, e.message); }
      auth.bremse.erfolg(schluessel);
      const b = auth.benutzer(id);
      adresseMerken(req, b);
      return json(res, 200, { benutzer: b }, { 'Set-Cookie': cookie(req, 'mietshaus', auth.sitzungAnlegen(id, req.headers['user-agent']), 30) });
    }
    if (!p.startsWith('/api/') && !p.startsWith('/dateien/') && p !== '/mcp') return statisch(req, res, p);

    const w = wer(req);
    if (!w) throw new Fehler(401, 'Bitte anmelden.');
    if (p === '/mcp') {
      if (!o.mcp) throw new Fehler(404, 'Claude ist auf diesem Server nicht eingerichtet.');
      // Claude's tools run asynchronously: every access to the database marks the change as Claude's, for this user.
      const k = { quelle: 'claude', geraet: o.geraet?.id ?? null, benutzer: w.benutzer?.id ?? null, ueberschreiben: null, rueckfrage: null, welt: weltFuer(w.benutzer, null), begrenzt: weltFuer(w.benutzer, null) };
      const dbClaude = new Proxy({}, { get: (_t, n) => { kontextSetzen(raw, k); return roh[n]; } });
      return o.mcp(req, res, dbClaude, { dokumente: dokumentOrdner(), aktualisiert: () => senden('aktualisiert') });
    }
    if (w.claude) throw new Fehler(403, 'Ein Claude-Schlüssel gilt nur für /mcp.');

    if (post && p === '/api/abmelden') {
      if (w.token) auth.sitzungBeenden(w.token);
      return json(res, 200, { ok: true }, { 'Set-Cookie': cookie(req, 'mietshaus', '', 0) });
    }
    if (p === '/api/ereignisse') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no', ...SICHERHEIT });
      res.write(`event: puls\ndata: ${JSON.stringify(puls())}\n\n`);
      const h = { res, id: u.searchParams.get('client') };
      hoerer.add(h);
      req.on('close', () => hoerer.delete(h));
      return;
    }
    if (post && p === '/api/call') {
      const anfrage = await jsonLesen(req);
      const [wert, kopf] = await einmal(req.headers['x-vorgang'], w.benutzer?.id ?? null, () => aufrufen(anfrage, req, w));
      return json(res, 200, { wert }, kopf);
    }
    if (p === '/api/info') {
      const e = dbSystem.einstellungen();
      return json(res, 200, { modus: o.modus, dbFile: o.modus === 'lokal' ? dbFile : 'mietshaus.sqlite (Server)', dokumente: o.modus === 'lokal' ? dokumentOrdner() : 'dokumente (Server)',
        version: VERSION, sicherungen: o.modus === 'lokal' ? sicherungsOrdner(dbFile) : 'sicherungen (Server)', geraet: o.geraet?.name ?? null, stand: datenStand(raw),
        letzte_auto_sicherung: e.letzte_auto_sicherung ?? null, benutzer: w.benutzer, eingangsordner_fest: !!o.eingang, eingangsordner: eingangsordner(),
        mail_verschluesselt: passwort.verschluesselt, update: neueste && { version: neueste.version, url: neueste.url } });
    }
    // „Nach Updates suchen“ in the settings: asks GitHub at once instead of waiting for the daily check.
    if (post && p === '/api/update-pruefen') {
      if (o.modus !== 'server') return json(res, 200, { version: VERSION, update: null, lokal: true });
      if (process.env.MIETSHAUS_UPDATE_PRUEFEN === '0') return json(res, 200, { version: VERSION, update: null, aus: true });
      const n = await neuesteVersion().catch(() => null);
      if (!n) return json(res, 502, { fehler: 'GitHub ist gerade nicht erreichbar. Bitte später noch einmal versuchen.' });
      neueste = vergleichen(n.version, VERSION) > 0 ? n : null;
      return json(res, 200, { version: VERSION, update: neueste && { version: neueste.version, url: neueste.url } });
    }
    // Status page: version and update, space, backups and their test, devices signed in.
    if (p === '/api/systemstatus') {
      const e = dbSystem.einstellungen();
      const groesse = (f) => { try { return fs.statSync(f).size; } catch { return 0; } };
      let platz = null;
      try { const s = fs.statfsSync(daten); platz = { frei: s.bavail * s.bsize, gesamt: s.blocks * s.bsize }; } catch {}
      const sich = sicherung.liste([sicherungsOrdner(dbFile)], { ohne: [dbFile] });
      return json(res, 200, {
        modus: o.modus, version: VERSION, update: neueste && { version: neueste.version, url: neueste.url },
        datenbank: { bytes: groesse(dbFile) + groesse(`${dbFile}-wal`), stand: datenStand(raw) },
        dokumente: ordnerGroesse(dokumentOrdner()), analyse: roh.analyseAusstehend(), zweiErkennungen: analyse.mitPaddle(), platz,
        sicherung: { automatisch: e.auto_sicherung !== '0', letzte_auto: e.letzte_auto_sicherung ?? null, letzte_manuell: e.letzte_sicherung ?? null,
          anzahl: sich.length, bytes: sich.reduce((s2, x) => s2 + groesse(x.datei), 0), neueste: sich[0] ? { name: path.basename(sich[0].datei), zeit: sich[0].zeit } : null,
          test: JSON.parse(e.sicherungstest ?? 'null'), fehler: JSON.parse(e.letzter_sicherungsfehler ?? 'null') },
        sitzungen: o.modus === 'server' ? auth.sitzungen(w.token, w.benutzer?.verwalter ? null : w.benutzer?.id) : [],
      });
    }
    if (post && p === '/api/sicherungstest') return json(res, 200, sicherungTesten());
    if (post && p === '/api/passkey/registrieren/optionen') {
      if (!w.token) throw new Fehler(400, 'Passkeys gibt es nur auf dem Server.');
      return json(res, 200, await passkeys.registrierenOptionen(req, w.benutzer, w.token));
    }
    if (post && p === '/api/passkey/registrieren') {
      const { antwort, name } = await jsonLesen(req);
      return json(res, 200, await fachlich(() => passkeys.registrieren(req, w.benutzer, w.token, antwort, name)));
    }
    // ---------- notifications ----------
    if (p === '/api/push/schluessel') return json(res, 200, { schluessel: push.oeffentlich() });
    if (post && p === '/api/push/abo') {
      const { abo, arten } = await jsonLesen(req);
      fachlich(() => push.abonnieren(w.benutzer?.id ?? null, abo, arten, req.headers['user-agent']));
      return json(res, 200, { ok: true });
    }
    if (post && p === '/api/push/abmelden') { push.abbestellen((await jsonLesen(req)).endpoint); return json(res, 200, { ok: true }); }
    if (post && p === '/api/push/status') return json(res, 200, push.abo((await jsonLesen(req)).endpoint));
    if (post && p === '/api/push/test') {
      const n = await push.benachrichtigen({ art: 'test', benutzer: w.benutzer?.id ?? null, titel: 'Mietshaus', text: 'Benachrichtigungen funktionieren.' });
      return json(res, 200, { gesendet: n });
    }
    if (post && p === '/api/jetzt-sichern') {
      sicherung.automatisch(raw, sicherungsOrdner(dbFile), o.geraet, new Date(), true);
      dbSystem.setzeEinstellungen({ letzte_auto_sicherung: new Date().toISOString(), letzter_sicherungsfehler: null });
      return json(res, 200, { ok: true });
    }
    if (post && p === '/api/sitzung-beenden') {
      const { id } = await jsonLesen(req);
      auth.sitzungBeendenId(id, w.benutzer?.verwalter ? null : w.benutzer?.id);
      return json(res, 200, { ok: true });
    }
    if (p.startsWith('/dateien/dokument/')) {
      // ?titel=1: shown under its title, not under the random name it is stored with (F-142).
      const name = path.basename(p.slice('/dateien/dokument/'.length)), ext = path.extname(name);
      const titel = u.searchParams.has('titel') ? raw.prepare('SELECT coalesce(titel, name) AS t FROM dokumente WHERE datei = ?').get(name)?.t : null;
      return datei(req, res, dokumentOrdner(), name, u.searchParams.get('name'), titel ? dateiname(`${titel}${titel.toLowerCase().endsWith(ext.toLowerCase()) ? '' : ext}`.replaceAll('/', '_')) : null);
    }
    if (p.startsWith('/dateien/vorschau/')) return datei(req, res, vorschauOrdner(), p.slice('/dateien/vorschau/'.length));
    if (post && p === '/api/hochladen') {
      const { standort, ...opt } = objektAus(u.searchParams.get('opt') ?? '{}');
      const t = temporaer(u.searchParams.get('name'), await lesen(req));
      try {
        kontext(req, w);
        // A photo from the phone's camera button: the house nearby (if its location is saved), else the inbox.
        const o = !opt.objekt_id && standort && Number.isFinite(standort.lat) && Number.isFinite(standort.lon) ? roh.objektBeiStandort(standort.lat, standort.lon) : null;
        const r = ana.importieren([t.p], { ...opt, ...(o ? { objekt_id: o.id } : {}), quelle: opt.quelle ?? 'upload', alsBenutzer: roh });
        if (o) r.forEach((x) => { x.objekt = o.bezeichnung; });
        senden('aktualisiert', null, req.headers['x-client'] ?? null);
        pulsSenden();
        return json(res, 200, r);
      } finally { t.weg(); }
    }
    // iPhone photo (HEIC) for the page window of a browser that cannot show it: back as JPEG, nothing is stored.
    if (post && p === '/api/jpeg') {
      const t = temporaer('Bild.heic', await lesen(req));
      try {
        const jpeg = analyse.heicZuJpeg(t.p, null);
        if (!jpeg) throw new Fehler(415, 'Das Bild lässt sich nicht umwandeln.');
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': jpeg.length, 'Cache-Control': 'no-store' });
        return res.end(jpeg);
      } finally { t.weg(); }
    }
    // Bank access (FinTS): set up, fetch transactions, continue with TAN or approval. The PIN only passes through.
    if (post && p === '/api/fints') {
      const a = await jsonLesen(req);
      kontext(req, w);
      const objektId = Number(a.objektId);
      if (a.aktion === 'status') return json(res, 200, bank.status(objektId));
      if (a.aktion === 'einrichten') return json(res, 200, await fachlich(() => bank.einrichten({ ...a, objektId, objektIban: roh.get('objekte', objektId)?.iban })));
      if (a.aktion === 'abrufen') return json(res, 200, await fachlich(() => bank.abrufen({ ...a, objektId })));
      if (a.aktion === 'weiter') return json(res, 200, await fachlich(() => bank.weiter(a)));
      if (a.aktion === 'abbrechen') { bank.abbrechen(a.vorgang); return json(res, 200, { ok: true }); }
      if (a.aktion === 'entfernen') { bank.entfernen(objektId); return json(res, 200, { ok: true }); }
      throw new Fehler(400, 'Unbekannte Aktion.');
    }
    // Meter photo: filed with the meter's house and unit, then its digits are read; the reading dialog proposes them.
    if (post && p === '/api/zaehlerfoto') {
      const z = roh.get('zaehler', Number(u.searchParams.get('zaehler')));
      if (!z) throw new Fehler(404, 'Zähler nicht gefunden.');
      const t = temporaer(u.searchParams.get('name') || 'Zaehler.jpg', await lesen(req));
      try {
        kontext(req, w);
        const [r] = ana.importieren([t.p], { objekt_id: z.objekt_id, einheit_id: z.einheit_id, status: 'abgelegt', typ: 'Foto', alsBenutzer: roh });
        roh.dokumentSpeichern({ id: r.id, titel: `Zählerfoto ${z.nummer ?? z.art} ${ortszeit.heute().split('-').reverse().join('.')}`, typ: 'Foto', datum: ortszeit.heute() });
        const d = roh.dokument(r.id);
        const letzter = raw.prepare('SELECT stand FROM zaehlerstaende WHERE zaehler_id = ? ORDER BY datum DESC LIMIT 1').get(z.id)?.stand ?? null;
        let kandidaten = [];
        try { kandidaten = zaehlerKandidaten(await ana.ziffernLesen(fs.readFileSync(path.join(dokumentOrdner(), d.datei))), letzter); } catch (e) { console.error('Zählerfoto', e); }
        senden('aktualisiert', null, req.headers['x-client'] ?? null);
        return json(res, 200, { dokument_id: r.id, datei: d.datei, kandidaten, letzter });
      } finally { t.weg(); }
    }
    if (post && p === '/api/dokument-loeschen') {
      const { id } = await jsonLesen(req);
      kontext(req, w);
      // Into the recycle bin: the file stays for 30 days (Postfach → Papierkorb).
      roh.dokumentLoeschen(id);
      senden('aktualisiert', null, req.headers['x-client'] ?? null);
      return json(res, 200, { ok: true });
    }
    // Moving a Mac's data to the server: stored files under their archive names, never overwriting one.
    if (post && p === '/api/dokument-datei') {
      const name = String(u.searchParams.get('name') ?? '');
      const vorschau = u.searchParams.get('ordner') === 'vorschau';
      if (!/^[0-9a-f-]{36}(-\d+)?\.[a-z0-9]{1,5}$/i.test(name)) throw new Fehler(400, 'Ungültiger Dateiname.');
      const ziel = path.join(vorschau ? vorschauOrdner() : dokumentOrdner(), name);
      const inhalt = await lesen(req);
      if (fs.existsSync(ziel)) return json(res, 200, { vorhanden: true });
      fs.mkdirSync(path.dirname(ziel), { recursive: true });
      fs.writeFileSync(ziel, inhalt);
      return json(res, 200, { gespeichert: true });
    }
    if (post && p === '/api/neu-analysieren') {
      const { id } = await jsonLesen(req);
      ana.neuAnalysieren(id);
      return json(res, 200, { ok: true });
    }
    // A finished letter or protocol (PDF from the Mac app, HTML from a browser) filed in the archive.
    if (post && p === '/api/ablegen') {
      const meta = objektAus(u.searchParams.get('meta') ?? '{}');
      const name = u.searchParams.get('name') ?? 'Dokument.pdf';
      const t = temporaer(name, await lesen(req));
      try {
        kontext(req, w);
        const [r] = ana.importieren([t.p], { objekt_id: meta.objekt_id ?? null, einheit_id: meta.einheit_id ?? null, projekt_id: meta.projekt_id ?? null,
          typ: meta.typ ?? null, status: 'abgelegt', quelle: 'programm', alsBenutzer: roh });
        roh.dokumentSpeichern({ id: r.id, titel: meta.titel ?? name.replace(/\.(pdf|html?)$/i, ''), person_id: meta.person_id ?? null, datum: meta.datum ?? null, ...(meta.vorgang_id ? { vorgang_id: meta.vorgang_id } : {}) });
        senden('aktualisiert');
        return json(res, 200, { id: r.id, datei: roh.dokument(r.id).datei });
      } finally { t.weg(); }
    }
    if (post && p === '/api/steuerpaket') {
      const objektId = Number(u.searchParams.get('objekt')), jahr = Number(u.searchParams.get('jahr'));
      const anlage = await lesen(req);
      const html = /^text\/html/.test(req.headers['content-type'] ?? '');
      kontext(req, w); // after reading the body: another request may have set its user meanwhile (F-125)
      const d = fachlich(() => roh.steuerpaketDaten(objektId, jahr));
      const dateien = [
        { name: `Anlage V ${jahr}.${html ? 'html' : 'pdf'}`, daten: anlage },
        { name: `Journal ${jahr}.csv`, daten: d.journal }, { name: `Saldenliste ${jahr}.csv`, daten: d.salden }, { name: `Kontenblätter ${jahr}.csv`, daten: d.kontenblaetter },
      ];
      let fehlend = 0;
      for (const b of d.belege) {
        const q = path.join(dokumentOrdner(), path.basename(b.datei));
        if (fs.existsSync(q)) dateien.push({ name: b.name, daten: fs.readFileSync(q) }); else fehlend++;
      }
      dateien.push({ name: 'Liesmich.txt', daten: [`Steuerunterlagen ${d.objekt} – ${jahr}`, '',
        `Anlage V ${jahr}: Aufstellung der Einnahmen und Werbungskosten (Zufluss-/Abflussprinzip).`,
        'Journal: alle Buchungen des Jahres. Saldenliste: Stand aller Konten. Kontenblätter: jede Buchung je Konto.',
        `Belege: ${d.belege.length - fehlend} Dokumente (Rechnungen, Bescheide, Kontoauszüge und mit Buchungen verknüpfte Belege).`,
        'CSV-Dateien: Semikolon getrennt, Beträge mit Komma, UTF-8 – öffnen mit Excel oder Numbers.', '',
        `Erstellt am ${new Date().toLocaleDateString('de-DE')} mit Mietshaus.`].join('\r\n') });
      const inhalt = zip(dateien);
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': inhalt.length, 'X-Belege': String(d.belege.length - fehlend), 'X-Buchungen': String(d.anzahl_buchungen),
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(`Steuerunterlagen ${d.objekt} ${jahr}.zip`)}`, ...SICHERHEIT });
      return res.end(inhalt);
    }
    // The receipts of an operating cost statement, one folder per kind of cost (E-29). The user passes it on himself.
    if (p === '/api/belegmappe') {
      kontext(req, w);
      const d = fachlich(() => roh.belegmappeDaten(Number(u.searchParams.get('abrechnung'))));
      const dateien = [], ohneDatei = [];
      for (const b of d.belege) {
        const q = path.join(dokumentOrdner(), path.basename(b.datei));
        if (fs.existsSync(q)) dateien.push({ name: b.name, daten: fs.readFileSync(q) }); else ohneDatei.push(b.name);
      }
      dateien.push({ name: 'Übersicht.txt', daten: `\ufeff${liesmich(d, ohneDatei)}` });
      const inhalt = zip(dateien);
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': inhalt.length, 'X-Belege': String(d.belege.length - ohneDatei.length), 'X-Fehlend': String(d.fehlend.length + ohneDatei.length),
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(`Belege Betriebskosten ${d.objekt} ${d.von.slice(0, 4)}.zip`)}`, ...SICHERHEIT });
      return res.end(inhalt);
    }
    // ---------- backups ----------
    // The whole database goes out (all users with their password hashes, everyone's private finances) or is replaced:
    // only for a Verwalter, else restoring an older state would undo the roles.
    if (/^\/api\/sicherung(\/pruefen|\/einspielen)?$/.test(p) && o.modus === 'server' && !w.benutzer?.verwalter)
      throw new Fehler(403, 'Sicherungen herunterladen und einspielen darf nur ein Verwalter.');
    if (p === '/api/sicherung') {
      const name = `Mietshaus-Sicherung-${ortszeit.heute()}.sqlite`;
      const ziel = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mietshaus-sich-')), name);
      sicherung.schreiben(raw, ziel, o.geraet);
      kontext(req, w);
      roh.setzeEinstellungen({ letzte_sicherung: new Date().toISOString() });
      res.on('close', () => fs.rmSync(path.dirname(ziel), { recursive: true, force: true }));
      return datei(req, res, path.dirname(ziel), name, name);
    }
    if (p === '/api/sicherungen') {
      return json(res, 200, sicherung.liste([sicherungsOrdner(dbFile)], { ohne: [dbFile] }).slice(0, 60)
        .map((s) => ({ name: path.basename(s.datei), ...standText(s), groesse: fs.statSync(s.datei).size })));
    }
    if (post && p === '/api/sicherung/pruefen') {
      // Either an uploaded file or one of the server's own backups (?name=).
      const vorhanden = u.searchParams.get('name');
      if (vorhanden) {
        const q = path.join(sicherungsOrdner(dbFile), path.basename(vorhanden));
        if (!fs.existsSync(q)) throw new Fehler(404, 'Diese Sicherung gibt es nicht.');
        return json(res, 200, sicherungPruefen(q));
      }
      const ordner = path.join(sicherungsOrdner(dbFile), 'hochgeladen');
      fs.mkdirSync(ordner, { recursive: true });
      const q = path.join(ordner, `Hochgeladen-${ortszeit.lokalZeit().replace(/:/g, '-').replace('T', '_')}-${crypto.randomBytes(3).toString('hex')}.sqlite`);
      fs.writeFileSync(q, await lesen(req));
      try { return json(res, 200, sicherungPruefen(q)); } catch (e) { fs.rmSync(q, { force: true }); throw new Fehler(400, e.message); }
    }
    if (post && p === '/api/sicherung/einspielen') {
      const { kennung, neueste } = await jsonLesen(req);
      const q = wartend.get(neueste ? `${kennung}:neueste` : kennung);
      if (!q) throw new Fehler(410, 'Die Prüfung ist abgelaufen. Bitte die Sicherung noch einmal wählen.');
      sicherung.pruefen(q);
      const r = sicherung.einspielen({ quelle: q, dbFile, rawDb: raw, geraet: o.geraet, schliessen: () => raw.close(), oeffnen: oeffneDb });
      wartend.clear();
      senden('aktualisiert');
      return json(res, 200, { vorher: path.basename(r.vorher) });
    }
    // ---------- inbox: folder and mail ----------
    if (post && p === '/api/eingangsordner') {
      if (o.eingang) throw new Fehler(409, `Der Eingangsordner ist auf dem Server fest eingestellt (${o.eingang}).`);
      const { pfad } = await jsonLesen(req);
      if (pfad && !fs.existsSync(pfad)) throw new Fehler(400, `Den Ordner ${pfad} gibt es nicht.`);
      kontext(req, w);
      roh.setzeEinstellungen({ eingangsordner: pfad || null });
      ein.ordnerSetzen(pfad || null);
      return json(res, 200, { pfad: pfad || null });
    }
    if (post && p === '/api/mail/speichern') {
      const { cfg, pw } = await jsonLesen(req);
      if (o.modus === 'server' && !w.benutzer?.verwalter && (zugangGeaendert(cfg) || pw)) throw new Fehler(403, 'Mail-Server und Zugangsdaten darf nur ein Verwalter ändern.');
      kontext(req, w);
      roh.setzeEinstellungen(cfg ?? {});
      if (pw) passwort.setzen(pw);
      ein.mailPlanen();
      return json(res, 200, { verschluesselt: passwort.verschluesselt });
    }
    if (post && p === '/api/mail/testen') return json(res, 200, { text: await fachlich(() => ein.mailTesten()) });
    if (post && p === '/api/smtp/speichern') {
      const { cfg, pw } = await jsonLesen(req);
      if (o.modus === 'server' && !w.benutzer?.verwalter && (zugangGeaendert(cfg) || pw)) throw new Fehler(403, 'Mail-Server und Zugangsdaten darf nur ein Verwalter ändern.');
      kontext(req, w);
      roh.setzeEinstellungen(cfg ?? {});
      if (pw) passwort.setzen(pw, 'smtp');
      return json(res, 200, { ok: true });
    }
    if (post && p === '/api/smtp/testen') return json(res, 200, { text: await fachlich(() => versand.testen()) });
    if (post && p === '/api/mail/senden') {
      const m = await jsonLesen(req);
      kontext(req, w);
      const r = await fachlich(() => versand.senden(m, { vorAblage: () => kontext(req, w) }));
      senden('aktualisiert');
      return json(res, 200, r);
    }
    if (post && p === '/api/mail/abrufen') return json(res, 200, await fachlich(() => ein.mailAbrufen()));
    throw new Fehler(404, 'Unbekannte Adresse.');
  }

  // User management: a Verwalter manages all users; everyone else may change only their own name and password and get a
  // password link for themselves. Not possible in local mode.
  function serverFunktion(fn, args, w) {
    if (fn === 'meineAufgaben') return o.modus === 'server' ? roh.meineAufgaben(w.benutzer.id) : [];
    if (fn === 'bildsucheStatus') return { an: dbSystem.einstellungen().bildsuche === '1', modell: bilder.vorhanden(), laden: bilder.ladestand(), groesse: BILDMODELL.groesse, ...roh.bildsucheZaehlen() };
    if (fn === 'bildsucheEinschalten') { dbSystem.setzeEinstellungen({ bildsuche: '1' }); bilder.herunterladen(); return true; }
    if (fn === 'bildsucheAusschalten') { dbSystem.setzeEinstellungen({ bildsuche: '0' }); if (args[0]?.modellLoeschen) bilder.loeschen(); return true; }
    if (o.modus !== 'server') throw new Fehler(400, 'Benutzer gibt es nur auf dem Server.');
    // Allowed for a Verwalter, and for the user's own account where `eigenes` names it.
    const nurVerwalter = (eigenes = null) => {
      if (!w.benutzer?.verwalter && (eigenes === null || Number(eigenes) !== w.benutzer?.id)) throw new Fehler(403, 'Das darf nur ein Verwalter.');
    };
    if (fn === 'benutzerListe') return auth.liste();
    if (fn === 'benutzerAnlegen') { nurVerwalter(); return auth.anlegen(args[0] ?? {}); }
    if (fn === 'benutzerAendern') {
      const { name, passwort, aktiv, verwalter, rolle, bereiche, welten } = args[1] ?? {};
      // One's own password only with the current one (passwortAendern).
      if (passwort !== undefined && Number(args[0]) === w.benutzer?.id) throw new Fehler(400, 'Dein eigenes Passwort änderst du mit „Passwort ändern“ und dem bisherigen Passwort.');
      // Role, areas and world only by a Verwalter, also for the own account.
      const nurName = [aktiv, verwalter, passwort, rolle, bereiche, welten].every((x) => x === undefined);
      nurVerwalter(nurName ? args[0] : null);
      return auth.aendern(Number(args[0]), { name, passwort, aktiv, verwalter, rolle, bereiche, welten });
    }
    if (fn === 'passwortAendern') return auth.passwortAendern(w.benutzer.id, args[0], args[1], w.token);
    if (fn === 'emailSetzen') { nurVerwalter(args[0]); return auth.emailSetzen(Number(args[0]), args[1]); }
    if (fn === 'claudeToken') return auth.claudeToken(w.benutzer.id);
    if (fn === 'passkeyListe') return passkeys.liste(w.benutzer.id);
    if (fn === 'personEinladen') { nurVerwalter(); return auth.einladen(args[0] ?? {}); }
    if (fn === 'einladungErneuern') { nurVerwalter(args[0]); return auth.einladungErneuern(Number(args[0])); }
    if (fn === 'schrittErledigt') return auth.schrittErledigt(w.benutzer.id, args[0], !!args[1]);
    // The invitation by e-mail: only by a Verwalter and only to the address kept for that person.
    if (fn === 'einladungMailen') {
      nurVerwalter();
      const b = auth.benutzer(Number(args[0]));
      if (!b?.email) throw new Fehler(400, 'Für diese Person ist keine E-Mail-Adresse hinterlegt.');
      if (!dbSystem.einstellungen().smtp_server) throw new Fehler(400, 'Der E-Mail-Versand ist noch nicht eingerichtet (Einstellungen → E-Mail). Kopiere die Nachricht und verschicke sie selbst.');
      return versand.systemMail({ an: b.email, betreff: 'Einladung zu Mietshaus', text: String(args[1] ?? '').slice(0, 5000) }).then(() => true,
        (e) => { console.error('Einladung', e?.message ?? e); throw new Fehler(502, 'Die E-Mail konnte nicht verschickt werden. Kopiere die Nachricht und verschicke sie selbst.'); });
    }
    if (fn === 'zugangscode') { nurVerwalter(args[0]); return auth.zugangscode(Number(args[0])); }
    if (fn === 'notfallcodes') return auth.notfallcodes(w.benutzer.id);
    if (fn === 'passkeyLoeschen') return passkeys.loeschen(w.benutzer.id, args[0]);
    if (fn === 'kalenderAbo') return { token: auth.kalenderToken(w.benutzer.id) };
    throw new Fehler(400, `Unbekannte Funktion: ${fn}`);
  }

  const server = http.createServer((req, res) => {
    bearbeiten(req, res).catch((e) => {
      const status = e instanceof Fehler ? e.status : 500;
      if (status === 500) console.error(req.method, req.url, e);
      if (!res.headersSent) json(res, status, { fehler: String(e?.message ?? e), ...(e?.konflikt ? { konflikt: e.konflikt } : {}), ...(e?.bestaetigen ? { bestaetigen: e.bestaetigen } : {}) });
      else res.end();
    });
  });
  server.requestTimeout = 0; // large uploads and the event stream
  await new Promise((ok) => server.listen(o.port ?? 0, o.host ?? '127.0.0.1', ok));
  const adresse = server.address();
  return {
    url: `http://${adresse.address.includes(':') ? `[${adresse.address}]` : adresse.address}:${adresse.port}`,
    port: adresse.port,
    db: () => roh,
    raw: () => raw,
    dbSystem,
    auth,
    senden,
    serverWarnungen,
    dokumentOrdner,
    importieren: (pfade, opt) => { const r = ana.importieren(pfade, opt); senden('aktualisiert'); return r; },
    eingangsordnerSetzen: (pfad) => { dbSystem.setzeEinstellungen({ eingangsordner: pfad || null }); ein.ordnerSetzen(pfad || null); },
    beenden: async () => {
      clearTimeout(t1); clearInterval(t2); clearInterval(t3); clearInterval(tBilder); clearInterval(tPuls); clearInterval(tVersion);
      ein.ordnerSetzen(null);
      for (const h of hoerer) h.res.end();
      await new Promise((ok) => server.close(ok));
      server.closeAllConnections?.();
      await ana.beenden();
      raw.close();
    },
  };
}

module.exports = { starten, VERSION };

// Started directly (container): node server/server.cjs  – settings from the environment.
// Emergency, e.g. the only Verwalter forgot the password and has no passkey:
//   sudo /usr/local/bin/docker exec mietshaus node server/server.cjs zugangscode <login>
// prints a one-time code for the login page (as „Passwort zurücksetzen“ in the settings does); passwort-link <login>
// prints a one-time link instead.
if (require.main === module) {
  const daten = process.env.MIETSHAUS_DATEN ?? '/daten';
  // zugangscode <login>: the short code for the login page („Ich habe einen Code“), easier to type than the link.
  if (process.argv[2] === 'passwort-link' || process.argv[2] === 'zugangscode') {
    const db = open(dbDatei(daten));
    const b = db.prepare('SELECT id, name FROM benutzer WHERE login = ? AND aktiv = 1').get(String(process.argv[3] ?? ''));
    if (!b) { console.error('Kein aktiver Benutzer mit diesem Login.'); process.exit(1); }
    const zugang = authModul(() => db);
    if (process.argv[2] === 'zugangscode') {
      const { code, bis } = zugang.zugangscode(b.id);
      console.log(`Code für ${b.name}, gilt einmal bis ${new Date(bis).toLocaleString('de-DE', { timeZone: 'Europe/Berlin' })}: ${code}\nAuf der Anmeldeseite: „Passwort vergessen?“ → „Ich habe einen Code“.`);
      return void db.close();
    }
    const { token, bis } = zugang.einladungErneuern(b.id);
    console.log(`Link für ${b.name}, gilt einmal bis ${bis.slice(0, 10)}:\nhttps://<Adresse des Servers>/?einladung=${encodeURIComponent(token)}`);
    db.close();
  } else {
    const { geraet } = require('../electron/geraet.cjs');
    starten({
      modus: 'server', daten, port: Number(process.env.PORT ?? 8080), host: process.env.HOST ?? '0.0.0.0',
      geraet: geraet(daten), eingang: process.env.MIETSHAUS_EINGANG || undefined,
      mcp: require('./mcp-http.cjs').bearbeiten,
    }).then((s) => {
      console.log(`Mietshaus ${VERSION} läuft auf Port ${s.port}, Daten in ${daten}.`);
      const ende = () => s.beenden().finally(() => process.exit(0));
      process.on('SIGTERM', ende);
      process.on('SIGINT', ende);
    }).catch((e) => { console.error(e); process.exit(1); });
  }
}
