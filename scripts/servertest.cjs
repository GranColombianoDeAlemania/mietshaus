// Test of the Mietshaus server over real HTTP: first user and login, two users whose changes carry their names, refused
// requests, live events, upload and analysis of an e-invoice, documents only for logged-in users, backup and restore in
// two steps, and the local mode with its token.
// Run: ELECTRON_RUN_AS_NODE=1 npx electron scripts/servertest.cjs
require('./uhr.cjs');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { starten } = require('../server/server.cjs');

let richtig = 0, falsch = 0;
const pruefe = (name, ok, info = '') => { if (ok) richtig++; else { falsch++; console.log('FALSCH', name, info); } };
const warte = (ms) => new Promise((r) => setTimeout(r, ms));

// A small client: keeps its cookie like a browser does.
function client(adresse) {
  let url = adresse;
  let keks = '';
  const anfrage = async (pfad, { methode = 'GET', json, roh, kopf = {} } = {}) => {
    const r = await fetch(url + pfad, { method: methode, redirect: 'manual',
      headers: { ...(keks ? { Cookie: keks } : {}), ...(methode === 'POST' ? { 'X-Mietshaus': '1' } : {}), ...(json ? { 'Content-Type': 'application/json' } : {}), ...kopf },
      body: json ? JSON.stringify(json) : roh });
    const neu = r.headers.get('set-cookie');
    if (neu) keks = neu.split(';')[0];
    return r;
  };
  return {
    anfrage,
    call: async (fn, ...args) => {
      const r = await anfrage('/api/call', { methode: 'POST', json: { fn, args } });
      const j = await r.json();
      if (!r.ok) throw Object.assign(new Error(j.fehler), { status: r.status });
      return j.wert;
    },
    keks: () => keks,
    url: (neu) => { url = neu; },
  };
}

(async () => {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'mietshaus-server-'));
  const s = await starten({ modus: 'server', daten: ordner, port: 0, geraet: { id: 'nas', name: 'NAS' } });
  const anna = client(s.url), ben = client(s.url), fremd = client(s.url);

  // ---------- 1. first user, login, refusals ----------
  pruefe('Einrichtung nötig', (await (await anna.anfrage('/api/status')).json()).einrichtung === true);
  pruefe('Ohne Anmeldung 401', (await fremd.anfrage('/api/call', { methode: 'POST', json: { fn: 'objekte', args: ['miete'] } })).status === 401);
  pruefe('Ohne Kennung 403', (await fetch(`${s.url}/api/call`, { method: 'POST', body: '{}' })).status === 403);
  pruefe('Zu kurzes Passwort abgelehnt', (await anna.anfrage('/api/einrichten', { methode: 'POST', json: { login: 'anna', passwort: 'kurz' } })).status === 400);
  // Two set-ups at the same time (F-054): this one has passed the check „no user yet“ while its body is still on the
  // way; when the body arrives after Anna's set-up, it must be refused like any later one.
  const wartend = (() => {
    const u = new URL('/api/einrichten', s.url);
    const body = JSON.stringify({ login: 'spaet', name: 'Späte Anfrage', passwort: 'geheim-genug-2' });
    const req = require('node:http').request({ hostname: u.hostname, port: u.port, path: u.pathname, method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Mietshaus': '1', 'Content-Length': Buffer.byteLength(body) } });
    const status = new Promise((ok, nein) => { req.on('response', (r) => { r.resume(); ok(r.statusCode); }); req.on('error', nein); });
    req.flushHeaders();
    return { senden: () => req.end(body), status };
  })();
  await warte(300);
  const r1 = await anna.anfrage('/api/einrichten', { methode: 'POST', json: { login: 'anna', name: 'Anna Meier', passwort: 'geheim-genug-1' } });
  pruefe('Erster Benutzer angelegt', r1.ok && /mietshaus=/.test(anna.keks()), r1.status);
  pruefe('Cookie ist HttpOnly und SameSite', /HttpOnly; SameSite=Strict/.test(r1.headers.get('set-cookie') ?? ''));
  wartend.senden();
  pruefe('Gleichzeitige zweite Einrichtung abgewiesen (F-054)', (await wartend.status) === 409);
  pruefe('Keine zweite Einrichtung', (await fremd.anfrage('/api/einrichten', { methode: 'POST', json: { login: 'x', passwort: 'geheim-genug-1' } })).status === 409);
  const benId = await anna.call('benutzerAnlegen', { login: 'ben', name: 'Ben Becker', passwort: 'auch-geheim-22' });
  pruefe('Zweiter Benutzer', benId > 0 && (await anna.call('benutzerListe')).length === 2);
  pruefe('Liste ohne Passwort-Hash', !JSON.stringify(await anna.call('benutzerListe')).includes('scrypt'));
  // „Nach Updates suchen“: asks the release source at once (here a stand-in for GitHub).
  {
    let tag = 'v99.0.0';
    const quelle = require('node:http').createServer((_q, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ tag_name: tag, html_url: 'https://example.invalid/r', assets: [] })); });
    await new Promise((ok) => quelle.listen(0, '127.0.0.1', ok));
    const vorher = process.env.MIETSHAUS_UPDATE_QUELLE, aus = process.env.MIETSHAUS_UPDATE_PRUEFEN;
    process.env.MIETSHAUS_UPDATE_QUELLE = `http://127.0.0.1:${quelle.address().port}/latest`;
    delete process.env.MIETSHAUS_UPDATE_PRUEFEN;
    const u1 = await (await anna.anfrage('/api/update-pruefen', { methode: 'POST', json: {} })).json();
    pruefe('Update-Suche: neuere Version gefunden', u1.update?.version === '99.0.0' && u1.version === require('../package.json').version, JSON.stringify(u1));
    pruefe('… und steht danach auch in /api/info', (await (await anna.anfrage('/api/info')).json()).update?.version === '99.0.0');
    tag = `v${require('../package.json').version}`;
    pruefe('Update-Suche: gleiche Version heißt aktuell', (await (await anna.anfrage('/api/update-pruefen', { methode: 'POST', json: {} })).json()).update === null);
    pruefe('Update-Suche nur angemeldet', (await fremd.anfrage('/api/update-pruefen', { methode: 'POST', json: {} })).status === 401);
    if (vorher === undefined) delete process.env.MIETSHAUS_UPDATE_QUELLE; else process.env.MIETSHAUS_UPDATE_QUELLE = vorher;
    if (aus !== undefined) process.env.MIETSHAUS_UPDATE_PRUEFEN = aus;
    quelle.close();
  }
  // Broken requests are the sender's mistake (400), never a server fault (500), and only the app's own functions can be called (F-082).
  for (const [name, roh] of [['abgeschnitten', '{"fn":'], ['null', 'null'], ['Zahl', '5'], ['Liste', '[]'], ['args Text', '{"fn":"objekte","args":"miete"}'], ['args null', '{"fn":"objekte","args":null}'],
    ['constructor', '{"fn":"constructor","args":[]}'], ['toString', '{"fn":"toString","args":[]}'], ['__proto__', '{"fn":"__proto__","args":[]}']]) {
    const r = await anna.anfrage('/api/call', { methode: 'POST', roh });
    pruefe(`F-082 kaputte Anfrage (${name}) wird 400`, r.status === 400, r.status);
  }
  for (const roh of ['null', '{']) pruefe(`F-082 Anmeldung mit ${roh} wird 400`, (await fremd.anfrage('/api/anmelden', { methode: 'POST', roh })).status === 400);
  // Cookies are shared by all programs on one host (other ports of the same NAS): a foreign broken one must not lock anybody out.
  pruefe('F-082 fremdes kaputtes Cookie stört nicht', (await fetch(`${s.url}/api/status`, { headers: { Cookie: 'fremd=%E0%A4%A; x=%' } })).status === 200);
  pruefe('F-082 kaputte Adresse wird 400', (await anna.anfrage('/%')).status === 400);
  pruefe('F-082 kaputte Angaben beim Hochladen werden 400', (await anna.anfrage('/api/hochladen?name=a.txt&opt=%7B', { methode: 'POST', roh: 'x' })).status === 400
    && (await anna.anfrage('/api/ablegen?name=a.txt&meta=%7B', { methode: 'POST', roh: 'x' })).status === 400);
  // F-152: too large is answered, not hung up on – else the sender takes it for a lost connection and tries for ever.
  const zuGross = await anna.anfrage('/api/call', { methode: 'POST', roh: Buffer.alloc(24 * 1024 * 1024, 32) }).then(async (r) => [r.status, (await r.json()).fehler], (e) => [0, String(e)]);
  pruefe('F-152 zu große Sendung wird mit 413 beantwortet', zuGross[0] === 413 && /höchstens 20 MB/.test(zuGross[1]), zuGross);
  // F-083: any file name can be uploaded; limits count bytes (Linux), „ü“ has two. The ending stays, no server path in the answer.
  const langerName = 'ü'.repeat(200) + '.pdf', hoch = [];
  for (const [i, name] of ['.', '..', 'a\u0000b\nc.pdf', langerName].entries()) {
    const a = await anna.anfrage(`/api/hochladen?name=${encodeURIComponent(name)}&opt=%7B%7D`, { methode: 'POST', roh: `Name ${i}` });
    hoch.push([a.status, (await a.json())[0]?.name]);
  }
  pruefe('F-083 ungewöhnliche Dateinamen beim Hochladen', JSON.stringify(hoch.slice(0, 3)) === JSON.stringify([[200, 'Datei'], [200, 'Datei'], [200, 'a_b_c.pdf']])
    && hoch[3][0] === 200 && /^ü+\.pdf$/.test(hoch[3][1]) && Buffer.byteLength(hoch[3][1]) <= 200);
  pruefe('Benutzer nicht über save/get erreichbar', await anna.call('get', 'benutzer', 1).then(() => false, (e) => /Unbekannte Tabelle/.test(e.message)));
  pruefe('Ben meldet sich an', (await ben.anfrage('/api/anmelden', { methode: 'POST', json: { login: 'BEN', passwort: 'auch-geheim-22' } })).ok);
  for (let i = 0; i < 5; i++) await fremd.anfrage('/api/anmelden', { methode: 'POST', json: { login: 'anna', passwort: 'falsch' } });
  pruefe('Nach 5 Fehlversuchen gesperrt', (await fremd.anfrage('/api/anmelden', { methode: 'POST', json: { login: 'anna', passwort: 'geheim-genug-1' } })).status === 429);
  pruefe('Andere Logins nicht gesperrt', (await client(s.url).anfrage('/api/anmelden', { methode: 'POST', json: { login: 'ben', passwort: 'auch-geheim-22' } })).ok);

  // ---------- 1d. roles: Anna set up the server and is the Verwalter; Ben may change only his own account ----------
  {
    const liste = await anna.call('benutzerListe');
    pruefe('Erster Benutzer ist Verwalter', liste.find((b) => b.login === 'anna')?.verwalter === true && liste.find((b) => b.login === 'ben')?.verwalter === false, JSON.stringify(liste));
    const verboten = (p) => p.then(() => false, (e) => e.status === 403);
    pruefe('Ben setzt kein Passwort für Anna', await verboten(ben.call('benutzerAendern', 1, { passwort: 'uebernommen-1234' })));
    pruefe('Ben sperrt niemanden, auch sich nicht', await verboten(ben.call('benutzerAendern', 1, { aktiv: false })) && await verboten(ben.call('benutzerAendern', benId, { aktiv: false })));
    pruefe('Ben macht sich nicht zum Verwalter', await verboten(ben.call('benutzerAendern', benId, { verwalter: true })));
    pruefe('Ben erstellt keinen Link für Anna', await verboten(ben.call('einladungErneuern', 1)));
    pruefe('Ben lädt niemanden ein', await verboten(ben.call('personEinladen', { login: 'mallory' })) && await verboten(ben.call('benutzerAnlegen', { login: 'mallory', passwort: 'mallory-passwort-1' })));
    // Jago: everyone notes ideas and faults; Ben sees his own, Anna as Verwalter all.
    const fb = await ben.call('rueckmeldungNeu', { art: 'fehler', text: 'Knopf reagiert nicht', seite: 'miete/postfach', diagnose: { geraet: 'Mac · Safari' } });
    await anna.call('rueckmeldungNeu', { art: 'idee', text: 'Dunkler Kalender' });
    pruefe('Jago: Ben sieht nur seine Rückmeldungen, Anna alle', (await ben.call('rueckmeldungen', {})).map((x) => x.text).join() === 'Knopf reagiert nicht'
      && (await anna.call('rueckmeldungen', {})).length === 2 && (await ben.call('rueckmeldungen', {}))[0].von === 'Ben Becker');
    pruefe('Jago: Ben ändert keine fremde Rückmeldung', await ben.call('rueckmeldungAendern', (await anna.call('rueckmeldungen', {})).find((x) => x.art === 'idee').id, { status: 'erledigt' })
      .then(() => false, (e) => /gibt es nicht/.test(e.message)));
    pruefe('Jago: Anna erledigt Bens Fehler, Hilfe antwortet', await anna.call('rueckmeldungAendern', fb, { status: 'erledigt' }).then(() => true, () => false)
      && (await ben.call('jagoHilfe', 'Passwort vergessen'))[0]?.titel === 'Passwort vergessen');
    pruefe('Ben ändert seinen eigenen Namen', await ben.call('benutzerAendern', benId, { name: 'Ben Becker' }).then(() => true, () => false));
    // F-011 (Testlauf): where stored credentials go is the Verwalter's business; other settings stay open to everyone.
    pruefe('Ben leitet den SMTP-Server nicht um', await verboten(ben.call('setzeEinstellungen', { smtp_server: 'smtp.boese.example' })));
    pruefe('Ben setzt keine Adresse für Passwort-Links', await verboten(ben.call('setzeEinstellungen', { server_adresse: 'https://boese.example' })));
    pruefe('Ben speichert keine Mail-Zugangsdaten', (await ben.anfrage('/api/smtp/speichern', { methode: 'POST', json: { cfg: { smtp_server: 'smtp.boese.example' } } })).status === 403);
    pruefe('Ben ändert andere Einstellungen weiter', await ben.call('setzeEinstellungen', { verwalter_telefon: '030 1' }).then(() => true, () => false));
    // A backup holds every account: restoring an older one would undo the roles, downloading it gives all password hashes.
    pruefe('Ben lädt keine Sicherung herunter und spielt keine ein', (await ben.anfrage('/api/sicherung')).status === 403
      && (await ben.anfrage('/api/sicherung/pruefen', { methode: 'POST', roh: 'x' })).status === 403
      && (await ben.anfrage('/api/sicherung/einspielen', { methode: 'POST', json: { kennung: 'x' } })).status === 403);
    pruefe('Letzter Verwalter bleibt Verwalter', await anna.call('benutzerAendern', 1, { verwalter: false }).then(() => false, (e) => /Mindestens ein aktiver Verwalter/.test(e.message)));
    await anna.call('benutzerAendern', benId, { verwalter: true });
    pruefe('Verwalter ernennt einen weiteren', (await ben.call('benutzerListe')).find((b) => b.id === benId)?.verwalter === true);
    await ben.call('benutzerAendern', benId, { verwalter: false });
    pruefe('… der das Recht wieder abgibt', (await anna.call('benutzerListe')).find((b) => b.id === benId)?.verwalter === false);
  }

  // ---------- 1a. static files: logo and icons are there, a missing file is no page ----------
  {
    const logo = await fremd.anfrage('/logo.svg');
    pruefe('Logo wird ausgeliefert', logo.ok && logo.headers.get('content-type') === 'image/svg+xml' && (await logo.text()).includes('<svg'));
    const sym = await fremd.anfrage('/symbole/postfach.svg');
    pruefe('Symbole werden ausgeliefert', sym.ok && sym.headers.get('content-type') === 'image/svg+xml' && (await sym.text()).includes('<svg'));
    pruefe('Manifest und Service-Worker da', (await fremd.anfrage('/manifest.webmanifest')).ok && (await fremd.anfrage('/sw.js')).ok);
    pruefe('Fehlende Datei 404', (await fremd.anfrage('/gibt-es-nicht.png')).status === 404);
    pruefe('Seitenadresse liefert die App', (await (await fremd.anfrage('/objekte')).text()).includes('<div id="root">'));
  }

  // ---------- 1c. calendar and its subscription ----------
  {
    const heute = require('../electron/zeit.cjs').heute(); // local date like the server (F-048)
    const morgen = require('../electron/zeit.cjs').inTagen(1);
    const oid = await anna.call('save', 'objekte', { bezeichnung: 'Kalenderhaus', art: 'miete' });
    await anna.call('save', 'termine', { titel: 'Heizungswartung', datum: morgen, uhrzeit: '9:30', dauer_min: 90, objekt_id: oid, ort: 'Keller' });
    await anna.call('save', 'vorgaenge', { titel: 'Dachrinne reinigen', objekt_id: oid, faellig: morgen, zustaendig: 1 });
    const k = await anna.call('kalender', heute, morgen);
    pruefe('Kalender mit Termin und Vorgang', k.some((x) => x.art === 'termin' && x.titel === 'Heizungswartung') && k.some((x) => x.art === 'vorgang' && x.meins), JSON.stringify(k));
    pruefe('Vorgang nicht bei Ben als seiner', (await ben.call('kalender', heute, morgen)).some((x) => x.art === 'vorgang' && !x.meins));
    pruefe('Ohne Abo-Link kein Kalender', (await fremd.anfrage('/kalender/abcdefghijklmnopqrstuvwxyz012345.ics')).status === 404);
    const { token } = await anna.call('kalenderAbo');
    const r = await fremd.anfrage(`/kalender/${token}.ics`);
    const text = await r.text();
    pruefe('Abo liefert iCalendar', r.ok && r.headers.get('content-type').startsWith('text/calendar') && text.startsWith('BEGIN:VCALENDAR') && text.includes('SUMMARY:Heizungswartung')
      && text.includes(`DTSTART;TZID=Europe/Berlin:${morgen.replaceAll('-', '')}T093000`) && text.includes('T110000') && text.includes('LOCATION:Keller\\, Kalenderhaus'), text.slice(0, 900));
    pruefe('Zeilen mit CRLF und höchstens 75 Bytes', text.split('\r\n').every((z) => Buffer.byteLength(z) <= 75));
    const { token: neu } = await anna.call('kalenderAbo');
    pruefe('Neuer Link sperrt den alten', (await fremd.anfrage(`/kalender/${token}.ics`)).status === 404 && (await fremd.anfrage(`/kalender/${neu}.ics`)).ok);
    const namen = await anna.call('aenderungsNamen');
    const t = (await anna.call('kalender', heute, morgen)).find((x) => x.termin_id);
    const termin = await anna.call('get', 'termine', t.termin_id);
    pruefe('Änderung mit Benutzername', namen.benutzer[termin.geaendert_benutzer] === 'Anna Meier', JSON.stringify([termin.geaendert_benutzer, namen]));
    await anna.call('remove', 'objekte', oid);
  }

  // ---------- 1b. invitations ----------
  {
    const e1 = await anna.call('personEinladen', { login: 'clara', name: 'Clara Neu' });
    pruefe('Einladung erstellt', e1.id > 0 && e1.token.length > 20 && new Date(e1.bis) > new Date());
    pruefe('Eingeladene kann sich noch nicht anmelden', (await fremd.anfrage('/api/anmelden', { methode: 'POST', json: { login: 'clara', passwort: '!' } })).status === 401);
    const info = await (await fremd.anfrage(`/api/einladung?token=${e1.token}`)).json();
    pruefe('Einladung zeigt Name und Benutzername', info.name === 'Clara Neu' && info.login === 'clara' && info.neu === true, JSON.stringify(info));
    const clara = client(s.url);
    const an = await clara.anfrage('/api/einladung', { methode: 'POST', json: { token: e1.token, passwort: 'claras-passwort-1' } });
    pruefe('Passwort festgelegt und angemeldet', an.ok && Array.isArray(await clara.call('objekte', 'miete')));
    pruefe('Einladung nur einmal', (await fremd.anfrage(`/api/einladung?token=${e1.token}`)).status === 404);
    pruefe('Danach normale Anmeldung', (await client(s.url).anfrage('/api/anmelden', { methode: 'POST', json: { login: 'clara', passwort: 'claras-passwort-1' } })).ok);
    const e2 = await anna.call('einladungErneuern', e1.id);
    const e3 = await anna.call('einladungErneuern', e1.id);
    pruefe('Neuer Link ersetzt den alten', (await fremd.anfrage(`/api/einladung?token=${e2.token}`)).status === 404 && (await (await fremd.anfrage(`/api/einladung?token=${e3.token}`)).json()).neu === false);
    pruefe('Zurückgesetzt: alte Sitzung beendet', (await clara.anfrage('/api/einladung', { methode: 'POST', json: { token: e3.token, passwort: 'neues-passwort-22' } })).ok);
    pruefe('Zu kurzes Passwort abgelehnt', (await fremd.anfrage('/api/einladung', { methode: 'POST', json: { token: 'x', passwort: 'kurz' } })).status === 400);

    // Changing one's own password needs the current one; other devices of the user are logged out, this one stays.
    const claraZwei = client(s.url);
    await claraZwei.anfrage('/api/anmelden', { methode: 'POST', json: { login: 'clara', passwort: 'neues-passwort-22' } });
    pruefe('Eigenes Passwort nicht ohne das bisherige', await clara.call('benutzerAendern', e1.id, { passwort: 'ohne-altes-12345' }).then(() => false, (e) => /bisherigen Passwort/.test(e.message)));
    pruefe('Falsches bisheriges Passwort abgelehnt', await clara.call('passwortAendern', 'falsch-falsch', 'ganz-neues-pw-33').then(() => false, (e) => /stimmt nicht/.test(e.message)));
    await clara.call('passwortAendern', 'neues-passwort-22', 'ganz-neues-pw-33');
    pruefe('Passwort geändert: dieses Gerät bleibt, das andere ist abgemeldet', Array.isArray(await clara.call('objekte', 'miete'))
      && (await claraZwei.anfrage('/api/call', { methode: 'POST', json: { fn: 'objekte', args: ['miete'] } })).status === 401);
    pruefe('Neues Passwort gilt', (await client(s.url).anfrage('/api/anmelden', { methode: 'POST', json: { login: 'clara', passwort: 'ganz-neues-pw-33' } })).ok);
    // E-mail for password links: own or by a Verwalter, not by others.
    pruefe('Ungültige E-Mail abgelehnt', await clara.call('emailSetzen', e1.id, 'keine-mail').then(() => false, (e) => /gültige/.test(e.message)));
    await clara.call('emailSetzen', e1.id, 'clara@example.de');
    pruefe('Ben setzt keine fremde E-Mail', await ben.call('emailSetzen', e1.id, 'ben@example.de').then(() => false, (e) => e.status === 403));
    // „Passwort vergessen?“ without e-mail sending: the Verwalter are asked; the answer is the same for unknown logins.
    const vergessen = (login) => fremd.anfrage('/api/passwort-vergessen', { methode: 'POST', json: { login } });
    const v1 = await vergessen('clara'), v2 = await vergessen('gibt-es-nicht');
    pruefe('Passwort vergessen: gleiche Antwort, ob es den Login gibt oder nicht', v1.status === 200 && v2.status === 200 && JSON.stringify(await v1.json()) === JSON.stringify(await v2.json()));
    const anfrage = () => anna.call('benutzerListe').then((l) => l.find((b) => b.login === 'clara').passwort_anfrage);
    pruefe('Bitte steht beim Benutzer (für den Verwalter)', !!await anfrage());
    // Sending fails (no mail server there): the Verwalter are asked instead, the link is not handed out.
    await anna.call('setzeEinstellungen', { smtp_server: '127.0.0.1', smtp_port: '1', smtp_ssl: 'kein', server_adresse: 'https://haus.example.ts.net' });
    await anna.call('einladungErneuern', e1.id);
    pruefe('Passwort-Link erledigt die Bitte', !await anfrage());
    pruefe('Mailversand scheitert: Bitte an die Verwalter', (await vergessen('clara')).status === 200 && !!await anfrage());
    await anna.call('setzeEinstellungen', { smtp_server: null, smtp_port: null, smtp_ssl: null });
    await vergessen('clara'); await vergessen('clara');
    pruefe('Passwort vergessen: nach fünf Anfragen Pause', (await vergessen('clara')).status === 429);
    // ---------- E-22: a short code from the Verwalter, emergency codes of one's own, 12 characters ----------
    {
      const benListe = () => anna.call('benutzerListe').then((l) => l.find((b) => b.login === 'clara'));
      const zurueck = (json, c = client(s.url)) => c.anfrage('/api/zugang-zuruecksetzen', { methode: 'POST', json });
      const anmelden = (passwort) => client(s.url).anfrage('/api/anmelden', { methode: 'POST', json: { login: 'clara', passwort } });
      const frei = () => { for (const k of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) for (const a of ['zugang', 'clara', 'vergessen']) s.auth.bremse.erfolg(`${k}|${a}`); };
      frei();
      pruefe('Ben erstellt keinen Zugangscode für Clara', await ben.call('zugangscode', e1.id).then(() => false, (e) => e.status === 403));
      const c1 = await anna.call('zugangscode', e1.id);
      pruefe('Zugangscode: 8 Zeichen ohne verwechselbare, höchstens 24 Stunden', /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/.test(c1.code)
        && Date.parse(c1.bis) > Date.now() + 23.9 * 3600e3 && Date.parse(c1.bis) <= Date.now() + 24 * 3600e3, JSON.stringify(c1));
      pruefe('Zugangscode erledigt die Bitte', !(await benListe()).passwort_anfrage);
      pruefe('Code steht nicht in der Datenbank', !JSON.stringify(s.raw().prepare('SELECT * FROM benutzer').all()).includes(c1.code.replace('-', '')) && !JSON.stringify(await anna.call('benutzerListe')).includes('scrypt'));
      const falsch = await zurueck({ login: 'clara', code: '0000-0000', passwort: 'mein-gartenhaus-7' });
      const unbekannt = await zurueck({ login: 'gibt-es-nicht', code: c1.code, passwort: 'mein-gartenhaus-7' });
      pruefe('Falscher Code und unbekannter Benutzername: gleiche Antwort', falsch.status === 400 && unbekannt.status === 400 && JSON.stringify(await falsch.json()) === JSON.stringify(await unbekannt.json()));
      frei();
      const kurz = await zurueck({ login: 'clara', code: c1.code, passwort: 'nur-elf-zei' });
      pruefe('Elf Zeichen sind zu wenig, der Code bleibt gültig', kurz.status === 400 && /12 Zeichen/.test((await kurz.json()).fehler));
      const haeufig = await zurueck({ login: 'clara', code: c1.code, passwort: 'Passwort12345' });
      pruefe('Häufiges Passwort abgelehnt', haeufig.status === 400 && /leicht zu erraten/.test((await haeufig.json()).fehler));
      const vorher = client(s.url);
      await vorher.anfrage('/api/anmelden', { methode: 'POST', json: { login: 'clara', passwort: 'ganz-neues-pw-33' } });
      const neu = client(s.url);
      // Typed as people type: small letters, spaces, O for 0.
      const ok = await zurueck({ login: ' Clara ', code: ` ${c1.code.toLowerCase().replace('-', ' ').replace(/0/g, 'o')} `, passwort: 'mein-gartenhaus-7' }, neu);
      pruefe('Passwort mit Code gesetzt, ohne automatisch anzumelden', ok.status === 200 && !ok.headers.get('set-cookie'), ok.status);
      pruefe('Alte Sitzung beendet', (await vorher.anfrage('/api/call', { methode: 'POST', json: { fn: 'objekte', args: ['miete'] } })).status === 401);
      pruefe('Neues Passwort gilt, das alte nicht', (await anmelden('mein-gartenhaus-7')).ok && (await anmelden('ganz-neues-pw-33')).status === 401);
      pruefe('Code nur einmal', (await zurueck({ login: 'clara', code: c1.code, passwort: 'noch-ein-anderes-8' })).status === 400);
      const clara2 = client(s.url);
      await clara2.anfrage('/api/anmelden', { methode: 'POST', json: { login: 'clara', passwort: 'mein-gartenhaus-7' } });
      pruefe('Mitteilung an die Person nach dem Zurücksetzen', (await clara2.call('mitteilungen')).some((m) => /Passwort/.test(m.titel) && /zurückgesetzt/.test(m.titel + m.text)));

      // Five wrong tries end the code, whatever address they come from.
      frei();
      const c2 = await anna.call('zugangscode', e1.id);
      for (let i = 0; i < 5; i++) { await zurueck({ login: 'clara', code: '0000-0000', passwort: 'mein-gartenhaus-8' }); frei(); }
      pruefe('Nach fünf falschen Versuchen gilt der Code nicht mehr', (await zurueck({ login: 'clara', code: c2.code, passwort: 'mein-gartenhaus-8' })).status === 400);
      frei();
      for (let i = 0; i < 5; i++) await zurueck({ login: 'clara', code: '0000-0000', passwort: 'mein-gartenhaus-8' });
      pruefe('Zu viele falsche Codes: Pause', (await zurueck({ login: 'clara', code: '0000-0000', passwort: 'mein-gartenhaus-8' })).status === 429);
      frei();
      const c3 = await anna.call('zugangscode', e1.id);
      s.raw().prepare('UPDATE benutzer SET code_bis = ? WHERE id = ?').run(new Date(Date.now() - 1000).toISOString(), e1.id);
      pruefe('Abgelaufener Code gilt nicht', (await zurueck({ login: 'clara', code: c3.code, passwort: 'mein-gartenhaus-8' })).status === 400);

      // Emergency codes: shown once, each good once, a new set replaces the old one.
      frei();
      pruefe('Keine Notfallcodes für andere', (await anna.call('notfallcodes')).codes.length === 8 && (await benListe()).notfallcodes === 0);
      const n1 = (await clara2.call('notfallcodes')).codes;
      pruefe('Acht verschiedene Notfallcodes zu 16 Zeichen', n1.length === 8 && new Set(n1).size === 8 && n1.every((c) => /^([0-9A-HJKMNP-TV-Z]{4}-){3}[0-9A-HJKMNP-TV-Z]{4}$/.test(c)));
      pruefe('Notfallcodes stehen nur als Hash in der Datenbank', !n1.some((c) => JSON.stringify(s.raw().prepare('SELECT * FROM benutzer').all()).includes(c.replaceAll('-', ''))) && (await benListe()).notfallcodes === 8);
      pruefe('Notfallcode setzt das Passwort', (await zurueck({ login: 'clara', code: n1[2], passwort: 'mein-gartenhaus-9' })).status === 200 && (await anmelden('mein-gartenhaus-9')).ok);
      pruefe('Notfallcode nur einmal, sieben bleiben', (await zurueck({ login: 'clara', code: n1[2], passwort: 'mein-gartenhaus-10' })).status === 400 && (await benListe()).notfallcodes === 7);
      const clara3 = client(s.url);
      await clara3.anfrage('/api/anmelden', { methode: 'POST', json: { login: 'clara', passwort: 'mein-gartenhaus-9' } });
      await clara3.call('notfallcodes');
      pruefe('Neuer Satz ersetzt den alten', (await zurueck({ login: 'clara', code: n1[3], passwort: 'mein-gartenhaus-10' })).status === 400);
      frei();
      // A locked user gets in with neither.
      const c4 = await anna.call('zugangscode', e1.id);
      await anna.call('benutzerAendern', e1.id, { aktiv: false });
      pruefe('Gesperrter Zugang: Code gilt nicht', (await zurueck({ login: 'clara', code: c4.code, passwort: 'mein-gartenhaus-10' })).status === 400);
      await anna.call('benutzerAendern', e1.id, { aktiv: true });
      // The own new password ends an open code.
      await clara3.anfrage('/api/anmelden', { methode: 'POST', json: { login: 'clara', passwort: 'mein-gartenhaus-9' } });
      const c5 = await anna.call('zugangscode', e1.id);
      await clara3.call('passwortAendern', 'mein-gartenhaus-9', 'mein-gartenhaus-11');
      pruefe('Eigene Änderung beendet einen offenen Code', (await zurueck({ login: 'clara', code: c5.code, passwort: 'mein-gartenhaus-12' })).status === 400);
      frei();
      pruefe('Bestehendes kürzeres Passwort gilt weiter', await (async () => {
        const alt = require('node:crypto').randomBytes(16);
        const h = require('node:crypto').scryptSync('zehn-zeich', alt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
        s.raw().prepare('UPDATE benutzer SET passwort_hash = ? WHERE id = ?').run(`scrypt$15$${alt.toString('base64')}$${h.toString('base64')}`, e1.id);
        return (await anmelden('zehn-zeich')).ok;
      })());
    }
    // ---------- E-22: inviting in one go, and the first steps afterwards ----------
    {
      pruefe('Einladen mit unbekannter Rolle legt niemanden an', await anna.call('personEinladen', { login: 'emil', name: 'Emil Test', rolle: 'chef' }).then(() => false, (e) => /Unbekannte Rolle/.test(e.message))
        && !(await anna.call('benutzerListe')).some((b) => b.login === 'emil'));
      pruefe('Einladen mit ungültiger E-Mail legt niemanden an', await anna.call('personEinladen', { login: 'emil', name: 'Emil Test', email: 'keine-mail' }).then(() => false, (e) => /gültige/.test(e.message))
        && !(await anna.call('benutzerListe')).some((b) => b.login === 'emil'));
      const e = await anna.call('personEinladen', { login: 'emil', name: 'Emil Test', email: 'emil@example.de', rolle: 'hausmeister', bereiche: { dokumente: true }, welten: 'privat' });
      const zeile = (await anna.call('benutzerListe')).find((b) => b.login === 'emil');
      pruefe('Rolle, Bereiche, Welt und E-Mail gleich beim Einladen', zeile.rolle === 'hausmeister' && zeile.bereiche.dokumente === true && zeile.welten === 'privat' && zeile.email === 'emil@example.de' && !zeile.verwalter, JSON.stringify(zeile));
      const emil = client(s.url);
      await emil.anfrage('/api/einladung', { methode: 'POST', json: { token: e.token, passwort: 'emils-blaue-leiter' } });
      const ich = async (c) => (await (await c.anfrage('/api/status')).json()).benutzer ?? (await c.call('benutzerListe')).find((b) => b.login === 'emil');
      pruefe('Neue Person sieht die ersten Schritte', !(await ich(emil)).erste_schritte?.weg);
      await emil.call('schrittErledigt', 'mitteilungen', true);
      pruefe('Schritt gemerkt', (await emil.call('benutzerListe')).find((b) => b.login === 'emil').erste_schritte.mitteilungen === true);
      pruefe('Unbekannter Schritt abgelehnt', await emil.call('schrittErledigt', '__proto__', true).then(() => false, () => true));
      await emil.call('schrittErledigt', 'weg', true);
      pruefe('Liste ausgeblendet, nur bei der eigenen Person', (await anna.call('benutzerListe')).find((b) => b.login === 'emil').erste_schritte.weg === true && !(await anna.call('benutzerListe')).find((b) => b.login === 'ben').erste_schritte.mitteilungen);
      pruefe('Einladung mailen darf nur ein Verwalter', await emil.call('einladungMailen', e.id, 'x').then(() => false, (x) => x.status === 403));
      pruefe('Einladung mailen ohne eingerichteten Versand: klare Meldung', await anna.call('einladungMailen', e.id, 'Hallo').then(() => false, (x) => /E-Mail-Versand/.test(x.message)));
      await anna.call('benutzerAendern', e.id, { aktiv: false });
    }
    // The address for links comes from a Verwalter's login (the browser's Origin), not from who asks.
    // (Anna's login is still slowed down by the wrong tries above, so Ben is Verwalter for a moment.)
    await client(s.url).anfrage('/api/anmelden', { methode: 'POST', json: { login: 'ben', passwort: 'auch-geheim-22' }, kopf: { Origin: 'https://boese.example' } });
    pruefe('Login ohne Verwalter-Recht ändert die Link-Adresse nicht', (await anna.call('einstellungen')).server_adresse === 'https://haus.example.ts.net');
    await anna.call('benutzerAendern', benId, { verwalter: true });
    await client(s.url).anfrage('/api/anmelden', { methode: 'POST', json: { login: 'ben', passwort: 'auch-geheim-22' }, kopf: { Origin: 'https://mietshaus.example.ts.net' } });
    await anna.call('benutzerAendern', benId, { verwalter: false });
    pruefe('Link-Adresse vom Login des Verwalters', (await anna.call('einstellungen')).server_adresse === 'https://mietshaus.example.ts.net');
    await anna.call('benutzerAendern', e1.id, { aktiv: false });
  }

  // ---------- 2. changes carry the user ----------
  const o = await anna.call('neuesObjekt', { bezeichnung: 'Teststraße 1', art: 'miete', plz: '10115', ort: 'Berlin' });
  await ben.call('save', 'objekte', { id: o, notiz: 'von Ben' });
  const raw = s.raw();
  const zeile = raw.prepare('SELECT geaendert_benutzer, geaendert_von FROM objekte WHERE id = ?').get(o);
  pruefe('Datensatz nennt Ben', zeile.geaendert_benutzer === benId, JSON.stringify(zeile));
  const prot = raw.prepare(`SELECT benutzer, aktion FROM protokoll WHERE tabelle = 'objekte' AND datensatz = ? ORDER BY id`).all(o);
  pruefe('Protokoll: Anna legt an, Ben ändert', prot[0]?.benutzer === 1 && prot.at(-1)?.benutzer === benId && prot.at(-1)?.aktion === 'geändert', JSON.stringify(prot));
  // F-021 (Testlauf): the change stamp written after every save is no second change in the log.
  pruefe('F-021 kein Protokolleintrag nur für den Änderungsstempel', raw.prepare(`SELECT count(*) AS n FROM protokoll WHERE alt LIKE '%geaendert_benutzer%' OR neu LIKE '%geaendert_benutzer%'`).get().n === 0
    && prot.slice(-2).map((x) => `${x.benutzer}:${x.aktion}`).join() === `1:geändert,${benId}:geändert`, JSON.stringify(prot));
  {
    const pb = raw.prepare(`SELECT id FROM protokoll WHERE tabelle = 'objekte' AND datensatz = ? AND aktion = 'geändert' ORDER BY id DESC`).get(o).id;
    const zurueck = await ben.call('protokollRueckgaengig', pb).then(() => '', (e) => e.message);
    pruefe('F-021 Ben nimmt seine Änderung an Annas Haus zurück', !zurueck && raw.prepare('SELECT notiz FROM objekte WHERE id = ?').get(o).notiz == null, zurueck);
    await ben.call('save', 'objekte', { id: o, notiz: 'von Ben' });
  }
  // F-020 (Testlauf): only a Verwalter deletes an entry of the resolution register (§ 24 Abs. 7 WEG) – also not by
  // undoing its creation in the change log.
  {
    const bs = await anna.call('save', 'beschluesse', { objekt_id: o, nr: 1, datum: '2026-05-04', art: 'Versammlung', titel: 'Testbeschluss Fassade', ergebnis: 'angenommen', status: 'gültig' });
    const nein = (p) => p.then(() => false, (e) => e.status === 403);
    pruefe('Ben löscht keinen Beschluss', await nein(ben.call('remove', 'beschluesse', bs)));
    const pe = (await ben.call('protokoll', { tabelle: 'beschluesse' })).find((x) => x.datensatz === bs && x.aktion === 'angelegt');
    pruefe('F-020 Ben löscht keinen Beschluss über „Rückgängig“', !!pe && await nein(ben.call('protokollRueckgaengig', pe.id)) && !!raw.prepare('SELECT 1 FROM beschluesse WHERE id = ?').get(bs));
    pruefe('F-027 Ben löscht kein Haus samt Beschluss-Sammlung', await nein(ben.call('remove', 'objekte', o)) && !!raw.prepare('SELECT 1 FROM beschluesse WHERE id = ?').get(bs));
    const annaDarf = await anna.call('protokollRueckgaengig', pe?.id).then(() => '', (e) => e.message);
    pruefe('F-020/F-021 Anna (Verwalter) nimmt die Neuanlage zurück', !annaDarf && !raw.prepare('SELECT 1 FROM beschluesse WHERE id = ?').get(bs), annaDarf);
  }
  // ---------- 2b. both edit the same record ----------
  const geladen = await anna.call('get', 'objekte', o);
  await ben.call('save', 'objekte', { ...(await ben.call('get', 'objekte', o)), notiz: 'Ben war schneller' });
  const konflikt = await anna.anfrage('/api/call', { methode: 'POST', json: { fn: 'save', args: ['objekte', { ...geladen, notiz: 'Anna alt' }] } });
  const kj = await konflikt.json();
  pruefe('Gleichzeitig geändert: 409 mit Namen', konflikt.status === 409 && kj.konflikt?.wer === 'Ben Becker' && /Ben Becker hat diesen Eintrag/.test(kj.fehler), JSON.stringify(kj));
  pruefe('… nichts überschrieben', (await anna.call('get', 'objekte', o)).notiz === 'Ben war schneller');
  const ueber = await anna.anfrage('/api/call', { methode: 'POST', json: { fn: 'save', args: ['objekte', { ...geladen, notiz: 'Anna bewusst' }] }, kopf: { 'X-Ueberschreiben': '1' } });
  pruefe('Bewusst überschreiben geht', ueber.ok && (await anna.call('get', 'objekte', o)).notiz === 'Anna bewusst');
  const alt = await anna.call('get', 'objekte', o);
  await anna.call('save', 'objekte', { ...alt, notiz: 'Anna 1' });
  pruefe('Eigene spätere Änderung ist kein Konflikt', await anna.call('save', 'objekte', { ...alt, notiz: 'Anna 2' }).then(() => true, () => false));
  pruefe('Teilweise Speicherung ohne Stand prüft nicht', await ben.call('save', 'objekte', { id: o, notiz: 'von Ben' }).then(() => true, () => false));

  pruefe('Unbekannte Funktion abgelehnt', await anna.call('gibtEsNicht').then(() => false, (e) => e.status === 400));

  // Long answers travel compressed, short ones and clients without gzip get plain text; the content is the same (F-169).
  const notizVorher = (await anna.call('get', 'objekte', o)).notiz;
  await anna.call('save', 'objekte', { id: o, notiz: 'Lange Notiz – '.repeat(2000) });
  const lang = (fn, kodierung) => anna.anfrage('/api/call', { methode: 'POST', json: { fn, args: [] }, kopf: { 'Accept-Encoding': kodierung } });
  const [klein, gross, ohne] = [await lang('postfachAnzahl', 'gzip'), await lang('objekte', 'gzip'), await lang('objekte', 'identity')];
  const [textGross, textOhne] = [await gross.text(), await ohne.text()];
  pruefe('F-169 lange Antwort komprimiert, kurze nicht', textOhne.length > 16_384 && gross.headers.get('content-encoding') === 'gzip' && !klein.headers.get('content-encoding') && !ohne.headers.get('content-encoding'),
    JSON.stringify([textOhne.length, gross.headers.get('content-encoding'), klein.headers.get('content-encoding')]));
  pruefe('F-169 komprimiert und unkomprimiert gleicher Inhalt', textGross === textOhne && gross.headers.get('cache-control') === 'no-store');
  await anna.call('save', 'objekte', { id: o, notiz: notizVorher });

  // ---------- 3. events ----------
  const ereignisse = [];
  const strom = await fetch(`${s.url}/api/ereignisse?client=ben-1`, { headers: { Cookie: ben.keks() } });
  (async () => { const d = new TextDecoder(); for await (const c of strom.body) ereignisse.push(d.decode(c)); })().catch(() => {});
  await warte(100);
  await anna.call('save', 'objekte', { id: o, notiz: 'von Anna' });
  await warte(200);
  pruefe('Ben erfährt von Annas Änderung', ereignisse.join('').includes('event: aktualisiert'), ereignisse.join('|'));

  // ---------- 4. upload, analysis, documents ----------
  const { zugferdPdf } = require('./testdaten/zugferd-pdf.cjs');
  const pdf = zugferdPdf(fs.readFileSync(path.join(__dirname, 'testdaten', 'erechnung-cii.xml'), 'utf8'), ['Sanitaer Krueger GmbH', 'Rechnung RE-2026-0815', 'Gesamt 378,90 EUR']);
  const up = await (await anna.anfrage(`/api/hochladen?name=${encodeURIComponent('Rechnung Krüger.pdf')}&opt=${encodeURIComponent('{}')}`, { methode: 'POST', roh: pdf })).json();
  pruefe('Hochgeladen', up[0]?.id > 0 && up[0].name === 'Rechnung Krüger.pdf', JSON.stringify(up));
  let dok;
  for (let i = 0; i < 60 && (dok = await anna.call('dokument', up[0].id))?.analyse !== 'fertig'; i++) await warte(250);
  pruefe('E-Rechnung gelesen', dok.analyse === 'fertig' && dok.betrag_ct === 37890, `${dok.analyse} ${dok.betrag_ct}`);
  pruefe('Ereignis dokumentAnalysiert', ereignisse.join('').includes('event: dokumentAnalysiert'));
  pruefe('Dokument für Angemeldete', (await anna.anfrage(`/dateien/dokument/${dok.datei}`)).headers.get('content-type') === 'application/pdf');
  // Opened with a program or in a tab, a document carries its title instead of the name it is stored under (F-142).
  {
    const id = (await anna.call('dokumentListe', { q: '' })).find((d) => d.datei === dok.datei).id, vorher = (await anna.call('dokument', id)).titel;
    await anna.call('dokumentSpeichern', { id, titel: 'Brief: Müller/Süd' });
    const kopf = async (rest) => (await anna.anfrage(`/dateien/dokument/${dok.datei}${rest}`)).headers.get('content-disposition');
    const mit = await kopf('?titel=1'), ohne = await kopf('');
    await anna.call('dokumentSpeichern', { id, titel: vorher });
    pruefe('Dokument öffnen: Titel als Dateiname, Endung der Datei', decodeURIComponent(mit ?? '') === "inline; filename*=UTF-8''Brief_ Müller_Süd.pdf" && ohne === null, mit);
  }
  pruefe('Dokument nicht für Fremde', (await fremd.anfrage(`/dateien/dokument/${dok.datei}`)).status === 401);
  pruefe('Kein Pfad aus dem Ordner heraus', (await anna.anfrage('/dateien/dokument/..%2F..%2Fmietshaus.sqlite')).status === 404);
  {
    // An XML file from the e-mail intake must not run script with the app's login: it opens sandboxed.
    const xml = await (await anna.anfrage('/api/hochladen?name=skript.xml&opt=%7B%7D', { methode: 'POST',
      roh: '<?xml version="1.0"?><a xmlns:h="http://www.w3.org/1999/xhtml"><h:script>alert(1)</h:script></a>' })).json();
    const r = await anna.anfrage(`/dateien/dokument/${(await anna.call('dokument', xml[0].id)).datei}`);
    pruefe('XML-Dokument abgeschottet (sandbox)', r.ok && /^sandbox;.*default-src 'none'/.test(r.headers.get('content-security-policy') ?? ''), String(r.headers.get('content-security-policy')));
    pruefe('PDF bleibt ohne Sandbox (Vorschau)', !(await anna.anfrage(`/dateien/dokument/${dok.datei}`)).headers.get('content-security-policy'));
    await anna.anfrage('/api/dokument-loeschen', { methode: 'POST', json: { id: xml[0].id } });
  }

  // ---------- 4a. photographed receipt: OCR finds the amount ----------
  {
    const foto = await (await anna.anfrage('/api/hochladen?name=beleg.png&opt=%7B%7D', { methode: 'POST', roh: fs.readFileSync(path.join(__dirname, 'testdaten', 'beleg.png')) })).json();
    let d;
    for (let i = 0; i < 240 && (d = await anna.call('dokument', foto[0].id))?.analyse !== 'fertig'; i++) await warte(250);
    pruefe('Beleg-Foto gelesen', d.analyse === 'fertig' && d.betrag_ct === 4890 && d.ocr === 1, `${d.analyse} ${d.betrag_ct} ${d.ocr}`);
  }

  // ---------- 4a''. invoice photo: sender with imprint, VAT, line items, labour share; then into the recycle bin ----------
  {
    const foto = await (await anna.anfrage('/api/hochladen?name=rechnung.png&opt=%7B%7D', { methode: 'POST', roh: fs.readFileSync(path.join(__dirname, 'testdaten', 'rechnung.png')) })).json();
    let d;
    for (let i = 0; i < 240 && (d = await anna.call('dokument', foto[0].id))?.analyse !== 'fertig'; i++) await warte(250);
    pruefe('Rechnung: Absender und Impressum', d.absender === 'Müller Haustechnik GmbH' && d.steller?.ust_id === 'DE123456789' && d.steller?.plz === '80939'
      && /HRB 123456/.test(d.steller?.register ?? ''), JSON.stringify(d.steller));
    pruefe('Rechnung: Betrag und MwSt', d.betrag_ct === 25466 && d.ust_ct === 4066 && d.netto_ct === 21400, `${d.betrag_ct} ${d.netto_ct} ${d.ust_ct}`);
    pruefe('Rechnung: Positionen mit Arbeitszeit', d.positionen?.length === 4 && d.positionen.some((p) => p.art === 'arbeit' && p.betrag_ct === 8700), JSON.stringify(d.positionen));
    pruefe('Rechnung: Arbeits- und Fahrtkosten brutto', d.lohn_ct === 13328, String(d.lohn_ct));
    pruefe('Rechnung: Positionen in der Suche', (await anna.call('suche', 'Dichtungssatz')).dokumente.some((x) => x.id === d.id));
    const datei = path.join(ordner, 'dokumente', d.datei);
    await anna.anfrage('/api/dokument-loeschen', { methode: 'POST', json: { id: d.id } });
    pruefe('Papierkorb: aus dem Postfach, Datei bleibt', !(await anna.call('dokumentListe', { status: 'postfach' })).some((x) => x.id === d.id) && fs.existsSync(datei)
      && (await anna.call('papierkorb')).some((x) => x.id === d.id));
    await anna.call('dokumentWiederherstellen', [d.id]);
    pruefe('Papierkorb: wiederhergestellt', (await anna.call('dokument', d.id)).status === 'postfach');
    await anna.anfrage('/api/dokument-loeschen', { methode: 'POST', json: { id: [d.id] } });
    pruefe('Papierkorb: endgültig gelöscht samt Datei', await anna.call('dokumentEndgueltig', [d.id]) === 1 && !fs.existsSync(datei) && !(await anna.call('dokument', d.id)));
  }

  // ---------- 4a'''. a bill over two pages: two photos become one PDF (src/pdfbau.ts), read as one document ----------
  {
    // The page builder of the interface, run here as a module (the package is CommonJS).
    const tmp = path.join(os.tmpdir(), `pdfbau-${process.pid}.mts`);
    fs.writeFileSync(tmp, fs.readFileSync(path.join(__dirname, '..', 'src', 'pdfbau.ts'), 'utf8'));
    const { pdfAusJpegs } = await import(require('node:url').pathToFileURL(tmp).href);
    fs.rmSync(tmp, { force: true });
    const { createCanvas, loadImage } = require('@napi-rs/canvas');
    const bild = await loadImage(fs.readFileSync(path.join(__dirname, 'testdaten', 'rechnung.png')));
    // Top half (sender) and bottom half (amounts) as two pages.
    const haelfte = (oben) => {
      const h = Math.ceil(bild.height / 2) + 20;
      const c = createCanvas(bild.width, h);
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, h);
      g.drawImage(bild, 0, oben ? 0 : -(bild.height - h));
      return { jpeg: new Uint8Array(c.toBuffer('image/jpeg', 92)), breite: c.width, hoehe: h };
    };
    const blob = pdfAusJpegs([haelfte(true), haelfte(false)]);
    const roh = Buffer.from(await blob.arrayBuffer());
    pruefe('Zwei Seiten: gültige PDF', roh.subarray(0, 8).toString() === '%PDF-1.4' && /\/Count 2/.test(roh.toString('latin1')) && roh.toString('latin1').trimEnd().endsWith('%%EOF'));
    const up2 = await (await anna.anfrage(`/api/hochladen?name=${encodeURIComponent('Beleg (2 Seiten).pdf')}&opt=${encodeURIComponent(JSON.stringify({ status: 'postfach', typ: 'Rechnung' }))}`, { methode: 'POST', roh })).json();
    let d;
    for (let i = 0; i < 400 && (d = await anna.call('dokument', up2[0].id))?.analyse !== 'fertig'; i++) await warte(250);
    pruefe('Zwei Seiten: ein Dokument, beide gelesen (Absender oben, Betrag unten)', d.seiten === 2 && d.ocr === 1 && d.absender === 'Müller Haustechnik GmbH' && d.betrag_ct === 25466,
      `${d.analyse} ${d.seiten} ${d.absender} ${d.betrag_ct}`);
    // The two pages uploaded separately before, put together afterwards in the inbox.
    const einzeln = [];
    for (const [i, s] of [haelfte(true), haelfte(false)].entries()) {
      einzeln.push((await (await anna.anfrage(`/api/hochladen?name=seite${i + 1}.jpg&opt=%7B%7D`, { methode: 'POST', roh: Buffer.from(s.jpeg) })).json())[0].id);
    }
    const zus = await anna.call('dokumenteZusammengefuegt', up2[0].id, einzeln);
    pruefe('Zusammenfügen: Seiten im Papierkorb', zus.entfernt === 2 && (await anna.call('dokument', einzeln[0])).status === 'papierkorb');
    pruefe('HEIC-Umwandlung lehnt Unlesbares ab', (await anna.anfrage('/api/jpeg', { methode: 'POST', roh: Buffer.from('kein bild') })).status === 415);
    pruefe('HEIC-Umwandlung nicht für Fremde', (await fremd.anfrage('/api/jpeg', { methode: 'POST', roh: Buffer.from('x') })).status === 401);
    await anna.call('dokumentLoeschen', [up2[0].id]);
  }

  // ---------- 4a'. meter photo: digits proposed, photo kept with the reading ----------
  {
    const oid = await anna.call('save', 'objekte', { bezeichnung: 'Zählerhaus', art: 'miete' });
    const zid = await anna.call('save', 'zaehler', { objekt_id: oid, art: 'kaltwasser', nummer: '19-445566' });
    await anna.call('ablesung', '2025-12-31', { [zid]: 4790.4 });
    const r = await (await anna.anfrage(`/api/zaehlerfoto?zaehler=${zid}&name=zaehler.png`, { methode: 'POST', roh: fs.readFileSync(path.join(__dirname, 'testdaten', 'zaehler.png')) })).json();
    pruefe('Zählerfoto: Stand vorgeschlagen', r.kandidaten?.[0] === 4821.7 && r.letzter === 4790.4, JSON.stringify(r));
    const d = await anna.call('dokument', r.dokument_id);
    pruefe('Zählerfoto im Archiv beim Objekt', d.objekt_id === oid && d.typ === 'Foto' && d.status === 'abgelegt', JSON.stringify(d).slice(0, 200));
    await anna.call('ablesung', '2026-11-01', { [zid]: 4821.7 }, { [zid]: r.dokument_id });
    pruefe('Foto hängt am Stand', (await anna.call('zaehlerstaende', zid)).find((s) => s.datum === '2026-11-01')?.dokument_id === r.dokument_id);
    pruefe('Fremder Zähler 404', (await anna.anfrage('/api/zaehlerfoto?zaehler=999999&name=x.png', { methode: 'POST', roh: Buffer.from('x') })).status === 404);
    await anna.call('remove', 'objekte', oid);
  }

  // ---------- 4a'''. 0.17: plausibility question (409 → confirmed), the bell, photos filed at once ----------
  {
    const oid = await anna.call('save', 'objekte', { bezeichnung: 'Prüfhaus', art: 'miete', breite: 52.52, laenge: 13.405 });
    const pid = await anna.call('save', 'personen', { nachname: 'Konto', iban: 'DE02120300000000202051' });
    const r = await anna.anfrage('/api/call', { methode: 'POST', json: { fn: 'save', args: ['personen', { id: pid, iban: 'DE89370400440532013000' }] } });
    const j = await r.json();
    pruefe('IBAN-Änderung: 409 mit Rückfrage', r.status === 409 && /Bankverbindung/.test(j.bestaetigen ?? '') && (await anna.call('get', 'personen', pid)).iban === 'DE02120300000000202051', JSON.stringify(j));
    const r2 = await anna.anfrage('/api/call', { methode: 'POST', json: { fn: 'save', args: ['personen', { id: pid, iban: 'DE89370400440532013000' }] }, kopf: { 'X-Bestaetigt': '1' } });
    pruefe('Bestätigt: gespeichert', r2.ok && (await anna.call('get', 'personen', pid)).iban === 'DE89370400440532013000');
    const vorher = await anna.call('mitteilungenUngelesen');
    pruefe('Glocke: Mitteilungen anlegen nur der Server', await anna.call('mitteilungAnlegen', { art: 'server', titel: 'x' }).then(() => false, (e) => e.status === 403));
    pruefe('Glocke: eigener Zähler', typeof vorher === 'number' && Array.isArray(await anna.call('mitteilungen')));
    // „Alles neu lesen“ (E-48): started by a call, done in the background, the bell says so once.
    const warteBis = async (f) => { for (let i = 0; i < 100; i++) { if (await f()) return true; await new Promise((ok) => setTimeout(ok, 100)); } return false; };
    const brief = async (nr, betrag) => (await (await anna.anfrage(`/api/hochladen?name=neu${nr}.txt&opt=${encodeURIComponent(JSON.stringify({ objekt_id: oid }))}`, { methode: 'POST', roh: `Malerbetrieb Pinsel GmbH\nRechnung\nRechnungsnummer: NL-${nr}\nDatum: 14.03.2025\nRechnungsbetrag ${betrag} €` })).json())[0].id;
    const n1 = await brief(1, '119,00');
    await warteBis(async () => (await anna.call('dokument', n1)).analyse === 'fertig');
    await anna.call('dokumentSpeichern', { id: n1, betrag_ct: null, status: 'abgelegt', typ: 'Rechnung' });
    await anna.call('neuLesenStarten', { abgelegt: true, postfach: true });
    const durch = await warteBis(async () => (await anna.call('neuLesenStand')).offen === 0);
    const fund = (await anna.call('neuLesenFunde')).filter((x) => x.id === n1);
    pruefe('Alles neu lesen: läuft im Hintergrund, zeigt Fehlendes', durch && fund.length === 1 && fund[0].neu === 11900 && (await anna.call('dokument', n1)).betrag_ct === null, JSON.stringify([durch, fund]));
    pruefe('Alles neu lesen: eine Mitteilung', (await anna.call('mitteilungen')).filter((m) => m.titel === 'Alles neu gelesen').length === 1);
    const bild = fs.readFileSync(path.join(__dirname, 'testdaten', 'zaehler.png'));
    const f1 = await (await anna.anfrage(`/api/hochladen?name=keller.png&opt=${encodeURIComponent(JSON.stringify({ objekt_id: oid }))}`, { methode: 'POST', roh: bild })).json();
    const d1 = await anna.call('dokument', f1[0].id);
    pruefe('Foto beim Objekt: sofort abgelegt', d1.status === 'abgelegt' && d1.typ === 'Foto' && d1.objekt_id === oid, JSON.stringify(d1).slice(0, 160));
    const f2 = await (await anna.anfrage(`/api/hochladen?name=hof.png&opt=${encodeURIComponent(JSON.stringify({ standort: { lat: 52.5201, lon: 13.4049 } }))}`, { methode: 'POST', roh: Buffer.concat([bild, Buffer.from('2')]) })).json();
    pruefe('Foto mit Standort: beim nahen Objekt abgelegt', f2[0].objekt === 'Prüfhaus' && (await anna.call('dokument', f2[0].id)).status === 'abgelegt', JSON.stringify(f2));
    const f3 = await (await anna.anfrage(`/api/hochladen?name=weit.png&opt=${encodeURIComponent(JSON.stringify({ standort: { lat: 48.1, lon: 11.5 } }))}`, { methode: 'POST', roh: Buffer.concat([bild, Buffer.from('3')]) })).json();
    pruefe('Foto weit weg: Postfach', !f3[0].objekt && (await anna.call('dokument', f3[0].id)).status === 'postfach');
    for (const f of [f1, f2, f3]) await anna.anfrage('/api/dokument-loeschen', { methode: 'POST', json: { id: f[0].id } });
    await anna.call('dokumentEndgueltig', [f1[0].id, f2[0].id, f3[0].id]);
    await anna.call('remove', 'objekte', oid);
    await anna.call('remove', 'personen', pid);
  }

  // ---------- 4b. moving files of a Mac ----------
  const name = '0123abcd-0000-4000-8000-000000000001.pdf';
  pruefe('Dokumentdatei übertragen', (await (await anna.anfrage(`/api/dokument-datei?name=${name}`, { methode: 'POST', roh: Buffer.from('%PDF-1') })).json()).gespeichert === true);
  pruefe('… wird nicht überschrieben', (await (await anna.anfrage(`/api/dokument-datei?name=${name}`, { methode: 'POST', roh: Buffer.from('anders') })).json()).vorhanden === true);
  pruefe('… kein fremder Dateiname', (await anna.anfrage('/api/dokument-datei?name=..%2Fmietshaus.sqlite', { methode: 'POST', roh: Buffer.from('x') })).status === 400);

  // ---------- 4c. sending a mail ----------
  // A tiny SMTP server that accepts everything and keeps the message.
  const empfangen = [];
  let smtpWarten = 0;
  const smtp = require('node:net').createServer((sock) => {
    let daten = false, puffer = '';
    sock.write('220 test ESMTP\r\n');
    sock.on('data', (c) => {
      puffer += c.toString('utf8');
      if (daten) { if (puffer.includes('\r\n.\r\n')) { empfangen.push(puffer); puffer = ''; daten = false; setTimeout(() => sock.write('250 OK\r\n'), smtpWarten); } return; }
      for (;;) {
        const i = puffer.indexOf('\r\n'); if (i < 0) break;
        const z = puffer.slice(0, i); puffer = puffer.slice(i + 2);
        if (/^(EHLO|HELO)/i.test(z)) sock.write('250-test\r\n250 OK\r\n');
        else if (/^DATA/i.test(z)) { daten = true; sock.write('354 weiter\r\n'); }
        else if (/^QUIT/i.test(z)) { sock.end('221 tschuess\r\n'); }
        else sock.write('250 OK\r\n');
      }
    });
  });
  await new Promise((ok) => smtp.listen(0, '127.0.0.1', ok));
  const kunde = await anna.call('save', 'personen', { vorname: 'Mia', nachname: 'Mieterin', email: 'mia@example.org' });
  await anna.anfrage('/api/smtp/speichern', { methode: 'POST', json: { cfg: { smtp_server: '127.0.0.1', smtp_port: String(smtp.address().port), smtp_ssl: 'kein', smtp_absender: 'Verwaltung <info@example.org>' } } });
  const gesendet = await (await anna.anfrage('/api/mail/senden', { methode: 'POST', json: { an: 'mia@example.org', betreff: 'Ihre Rechnung', text: 'Guten Tag,\nanbei die Rechnung.',
    dokumente: [up[0].id], ablage: { person_id: kunde } } })).json();
  pruefe('E-Mail gesendet', gesendet.gesendet === true && empfangen.length === 1, JSON.stringify(gesendet));
  pruefe('… mit Betreff und Anhang', /Subject: Ihre Rechnung/.test(empfangen[0] ?? '') && /filename\*?[0-9]*\*?=[^\n]*pdf/i.test(empfangen[0] ?? ''), (empfangen[0] ?? '').match(/.*filename.*/gi)?.join(' | '));
  const abgelegt = await anna.call('dokument', gesendet.dokument_id);
  pruefe('… im Archiv bei der Person', abgelegt?.typ === 'E-Mail' && abgelegt.person_id === kunde && /\.eml$/.test(abgelegt.datei), JSON.stringify(abgelegt && { typ: abgelegt.typ, person: abgelegt.person_id, datei: abgelegt.datei }));
  // The sent mail is filed after waiting for the mail server; another user's request meanwhile must not lend it its
  // user, device or world (F-055).
  {
    smtpWarten = 400;
    const unterwegs = anna.anfrage('/api/mail/senden', { methode: 'POST', kopf: { 'X-Welt': 'privat', 'X-Geraet': 'annas-mac' }, json: { an: 'mia@example.org', betreff: 'Kontext', text: 'Hallo' } });
    await warte(150);
    await ben.anfrage('/api/call', { methode: 'POST', kopf: { 'X-Welt': 'weg', 'X-Geraet': 'bens-handy' }, json: { fn: 'objekte', args: ['miete'] } });
    const k = await (await unterwegs).json();
    smtpWarten = 0;
    const annaId = raw.prepare("SELECT id FROM benutzer WHERE login = 'anna'").get().id;
    const welt = raw.prepare('SELECT welt FROM dokumente WHERE id = ?').get(k.dokument_id)?.welt;
    // The log, not the stamp on the document: the text recognition reads the new mail in the background and may have
    // stamped it as the program before this line runs (that made the check fail now and then).
    const log = raw.prepare(`SELECT aktion, quelle, benutzer, geraet, neu FROM protokoll WHERE tabelle = 'dokumente' AND datensatz = ?1
      AND id > coalesce((SELECT max(id) FROM protokoll WHERE tabelle = 'dokumente' AND datensatz = ?1 AND aktion = 'gelöscht'), 0) ORDER BY id`).all(k.dokument_id); // a deleted document's number is given again
    const vonAnna = (x) => x.benutzer === annaId && x.geraet === 'annas-mac';
    const ablage = log.filter((x) => x.aktion === 'angelegt' || /"titel":"E-Mail: Kontext"/.test(x.neu ?? '') && x.quelle === 'app');
    pruefe('Gesendete Mail behält Absender, Gerät und Welt (F-055)', welt === 'privat' && log[0]?.aktion === 'angelegt' && ablage.length >= 2 && ablage.every(vonAnna)
      && log.every((x) => vonAnna(x) || (x.benutzer === null && x.quelle !== 'app')), JSON.stringify({ welt, annaId, log: log.map(({ neu, ...x }) => x) }));
  }
  pruefe('Ungültige Adresse abgelehnt', (await anna.anfrage('/api/mail/senden', { methode: 'POST', json: { an: 'kein-mail', betreff: 'x' } })).status === 400);
  smtp.close();

  // ---------- 5. backup and restore ----------
  const sich = Buffer.from(await (await anna.anfrage('/api/sicherung')).arrayBuffer());
  pruefe('Sicherung heruntergeladen', sich.subarray(0, 15).toString() === 'SQLite format 3', sich.length);
  await warte(5);
  await anna.call('save', 'objekte', { id: o, notiz: 'nach der Sicherung' });
  const pr = await (await anna.anfrage('/api/sicherung/pruefen', { methode: 'POST', roh: sich })).json();
  pruefe('Prüfung: älter als der Bestand', pr.aelter === true && !pr.anderer_bestand && !!pr.kennung, JSON.stringify(pr));
  pruefe('Kaputte Sicherung abgelehnt', (await anna.anfrage('/api/sicherung/pruefen', { methode: 'POST', roh: Buffer.from('kein sqlite') })).status === 400);
  const ein = await anna.anfrage('/api/sicherung/einspielen', { methode: 'POST', json: { kennung: pr.kennung } });
  pruefe('Eingespielt', ein.ok && (await anna.call('get', 'objekte', o)).notiz === 'von Anna', await ein.text());
  pruefe('Sitzung bleibt nach Wiederherstellung gültig', (await ben.call('objekte', 'miete')).length === 1);
  pruefe('Server-Sicherungen auflisten', (await (await anna.anfrage('/api/sicherungen')).json()).some((x) => /vor-Wiederherstellung/.test(x.name)));

  // ---------- 5a. assigned cases ----------
  await anna.call('save', 'vorgaenge', { objekt_id: o, titel: 'Heizung prüfen', status: 'offen', prioritaet: 1, zustaendig: benId });
  await anna.call('save', 'vorgaenge', { objekt_id: o, titel: 'Für Anna', status: 'offen', prioritaet: 2, zustaendig: 1 });
  const bensAufgaben = await ben.call('meineAufgaben');
  pruefe('Meine Aufgaben: nur die eigenen', bensAufgaben.length === 1 && bensAufgaben[0].titel === 'Heizung prüfen', JSON.stringify(bensAufgaben));
  pruefe('Liste nennt den Zuständigen', (await anna.call('vorgaengeListe', o, true)).find((v) => v.titel === 'Heizung prüfen')?.zustaendig_name === 'Ben Becker');
  // Several in charge: Anna first, Ben as a further one.
  {
    const bensMitteilungen = (await ben.call('mitteilungen')).length;
    const zwei = await anna.call('save', 'vorgaenge', { objekt_id: o, titel: 'Treppenhaus streichen', status: 'offen', prioritaet: 2, zustaendig: 1, mit_zustaendig: JSON.stringify([benId]) });
    pruefe('Mehrere Zuständige: Ben sieht sie unter Meine Aufgaben', (await ben.call('meineAufgaben')).some((v) => v.id === zwei));
    pruefe('… Anna auch', (await anna.call('meineAufgaben')).some((v) => v.id === zwei));
    pruefe('… im Board unter „Meine“ bei beiden', (await ben.call('aufgabenListe', { nur_meine: true })).some((v) => v.id === zwei)
      && (await anna.call('aufgabenListe', { nur_meine: true })).some((v) => v.id === zwei));
    const namen = (await anna.call('aufgabenListe', {})).find((v) => v.id === zwei)?.zustaendig_name ?? '';
    pruefe('… die Liste nennt beide, die erste zuerst', namen.endsWith(', Ben Becker') && namen.split(', ').length === 2, namen);
    pruefe('… Ben bekommt die Zuweisung als Mitteilung', (await ben.call('mitteilungen')).length === bensMitteilungen + 1);
    const verlauf = await anna.call('liste', 'vorgangseintraege', { vorgang_id: zwei }, 'datum, id');
    pruefe('… der Verlauf nennt die Zuweisung', verlauf.some((x) => x.text === 'Zugewiesen an Ben Becker'), JSON.stringify(verlauf));
    const annasMitteilungen = (await anna.call('mitteilungen')).length;
    await ben.call('vorgangKommentieren', zwei, 'Farbe ist gekauft');
    pruefe('… Bens Kommentar meldet sich bei Anna', (await anna.call('mitteilungen')).length === annasMitteilungen + 1);
    // Ben taken off again: nobody new, no notification.
    await anna.call('save', 'vorgaenge', { id: zwei, zustaendig: 1, mit_zustaendig: null });
    pruefe('… wieder entfernt: nicht mehr unter Bens Aufgaben', !(await ben.call('meineAufgaben')).some((v) => v.id === zwei));
    await anna.call('remove', 'vorgaenge', zwei);
  }

  // ---------- 5a2. notifications (Web Push to a stand-in push service over HTTPS) ----------
  {
    const crypto = require('node:crypto');
    const { execFileSync } = require('node:child_process');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mh-push-'));
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', path.join(tmp, 'k.pem'), '-out', path.join(tmp, 'c.pem'), '-days', '1', '-subj', '/CN=localhost'], { stdio: 'ignore' });
    const pushes = [];
    const dienst = require('node:https').createServer({ key: fs.readFileSync(path.join(tmp, 'k.pem')), cert: fs.readFileSync(path.join(tmp, 'c.pem')) }, (req, res) => {
      const t = []; req.on('data', (c) => t.push(c)); req.on('end', () => { pushes.push({ pfad: req.url, kodierung: req.headers['content-encoding'], vapid: /^vapid /.test(req.headers.authorization ?? '') }); res.writeHead(201); res.end(); });
    });
    await new Promise((ok) => dienst.listen(0, '127.0.0.1', ok));
    process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
    const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
    const abo = (name) => ({ endpoint: `https://127.0.0.1:${dienst.address().port}/push/${name}`, keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } });
    pruefe('VAPID-Schlüssel', (await (await ben.anfrage('/api/push/schluessel')).json()).schluessel?.length > 80);
    await ben.anfrage('/api/push/abo', { methode: 'POST', json: { abo: abo('ben'), arten: ['aufgaben'] } });
    await anna.anfrage('/api/push/abo', { methode: 'POST', json: { abo: abo('anna'), arten: ['postfach'] } });
    await anna.call('save', 'vorgaenge', { objekt_id: o, titel: 'Dachrinne reinigen', status: 'offen', prioritaet: 2, zustaendig: benId });
    await warte(400);
    pruefe('Zuweisung: Push an Ben', pushes.some((x) => x.pfad === '/push/ben' && x.kodierung === 'aes128gcm' && x.vapid), JSON.stringify(pushes));
    pruefe('… nicht an Anna', !pushes.some((x) => x.pfad === '/push/anna'));
    pruefe('… und als Ereignis für offene Fenster', ereignisse.join('').includes('event: benachrichtigung'));
    const vorher = pushes.length;
    pruefe('Test-Push', (await (await anna.anfrage('/api/push/test', { methode: 'POST', json: {} })).json()).gesendet === 1 && pushes.length === vorher + 1);
    await anna.anfrage('/api/push/abmelden', { methode: 'POST', json: { endpoint: abo('anna').endpoint } });
    pruefe('Abgemeldet: kein Push mehr', (await (await anna.anfrage('/api/push/test', { methode: 'POST', json: {} })).json()).gesendet === 0);
    delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
    dienst.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  // ---------- 5a3. passkeys (software authenticator) ----------
  {
    const { authenticator } = require('./authenticator.cjs');
    const geraet = authenticator();
    const optReg = await (await anna.anfrage('/api/passkey/registrieren/optionen', { methode: 'POST', json: {} })).json();
    pruefe('Passkey: Optionen', optReg.rp?.id === '127.0.0.1' && optReg.authenticatorSelection?.residentKey === 'required', JSON.stringify(optReg.rp));
    const reg = await anna.anfrage('/api/passkey/registrieren', { methode: 'POST', json: { antwort: geraet.registrieren(optReg, s.url), name: 'Testgerät' } });
    pruefe('Passkey registriert', reg.ok && (await anna.call('passkeyListe')).length === 1, await reg.text());
    const fremdGeraet = client(s.url);
    const optAnm = await (await fremdGeraet.anfrage('/api/passkey/anmelden/optionen', { methode: 'POST', json: {} })).json();
    const anm = await fremdGeraet.anfrage('/api/passkey/anmelden', { methode: 'POST', json: { vorgang: optAnm.vorgang, antwort: geraet.anmelden(optAnm.optionen, s.url) } });
    pruefe('Mit Passkey angemeldet', anm.ok && (await anm.json()).benutzer?.login === 'anna' && Array.isArray(await fremdGeraet.call('objekte', 'miete')));
    const optAlt = await (await fremd.anfrage('/api/passkey/anmelden/optionen', { methode: 'POST', json: {} })).json();
    const falsch = geraet.anmelden({ ...optAlt.optionen, challenge: 'ZmFsc2NoZXMtcmFldHNlbA' }, s.url);
    pruefe('Falsche Challenge abgelehnt', (await fremd.anfrage('/api/passkey/anmelden', { methode: 'POST', json: { vorgang: optAlt.vorgang, antwort: falsch } })).status === 401);
    pruefe('Vorgang nur einmal', (await fremd.anfrage('/api/passkey/anmelden', { methode: 'POST', json: { vorgang: optAnm.vorgang, antwort: geraet.anmelden(optAnm.optionen, s.url) } })).status === 401);
    await anna.call('passkeyLoeschen', (await anna.call('passkeyListe'))[0].id);
    const opt3 = await (await fremd.anfrage('/api/passkey/anmelden/optionen', { methode: 'POST', json: {} })).json();
    pruefe('Entfernter Passkey gilt nicht mehr', (await fremd.anfrage('/api/passkey/anmelden', { methode: 'POST', json: { vorgang: opt3.vorgang, antwort: geraet.anmelden(opt3.optionen, s.url) } })).status === 401);
  }

  // ---------- 5'. answers kept for reading without a connection ----------
  {
    const lesend = await anna.anfrage('/api/call', { methode: 'POST', json: { fn: 'objekte', args: ['miete'] } });
    const schreibend = await anna.anfrage('/api/call', { methode: 'POST', json: { fn: 'save', args: ['objekte', { id: o, notiz: 'offline-test' }] } });
    pruefe('Lesender Aufruf als lesend markiert', lesend.headers.get('x-lesend') === '1' && schreibend.ok && schreibend.headers.get('x-lesend') === null);
    // Reading sends no "aktualisiert" to the other windows (they would reload each other without end).
    await warte(300);
    const vorherZahl = ereignisse.join('').split('event: aktualisiert').length;
    await anna.call('objekte', 'miete');
    await warte(200);
    pruefe('Lesen löst kein Aktualisieren aus', ereignisse.join('').split('event: aktualisiert').length === vorherZahl);
  }

  // ---------- 5''. a change sent twice with the same key is done once ----------
  {
    const senden = (schluessel, nutzer = anna) => nutzer.anfrage('/api/call', { methode: 'POST', kopf: { 'X-Vorgang': schluessel },
      json: { fn: 'save', args: ['termine', { titel: 'Doppelt?', datum: '2026-12-01', objekt_id: o }] } });
    const zaehlen = async () => (await anna.call('liste', 'termine')).filter((x) => x.titel === 'Doppelt?').length;
    const [a, b] = await Promise.all([senden('schluessel-eins-123'), senden('schluessel-eins-123')]);
    const c = await senden('schluessel-eins-123');
    const ids = [(await a.json()).wert, (await b.json()).wert, (await c.json()).wert];
    pruefe('Gleicher Schlüssel: einmal angelegt', await zaehlen() === 1 && ids.every((x) => x === ids[0]), JSON.stringify(ids));
    pruefe('Gleicher Schlüssel: Wiederholung markiert', c.headers.get('x-wiederholt') === '1');
    await senden('schluessel-zwei-456');
    pruefe('Neuer Schlüssel: neu angelegt', await zaehlen() === 2);
    // Keys belong to the user: another user's key never returns this answer.
    const vonBen = await senden('schluessel-eins-123', ben);
    pruefe('Schlüssel je Benutzer', vonBen.headers.get('x-wiederholt') === null && await zaehlen() === 3);
    const r1 = await anna.anfrage('/api/call', { methode: 'POST', kopf: { 'X-Vorgang': 'lesen-schluessel-1' }, json: { fn: 'objekte', args: ['miete'] } });
    const r2 = await anna.anfrage('/api/call', { methode: 'POST', kopf: { 'X-Vorgang': 'lesen-schluessel-1' }, json: { fn: 'objekte', args: ['miete'] } });
    pruefe('Lesen wird nicht aufbewahrt', r1.ok && r2.headers.get('x-wiederholt') === null);
  }

  // ---------- private finances: the server puts the signed-in user in front, nobody reaches another user's money ----------
  {
    const k = await anna.call('finKontoSpeichern', { name: 'Annas Giro', anfang_ct: 12300 });
    const bu = await anna.call('finBuchungSpeichern', { konto_id: k, datum: '2026-11-01', betrag_ct: -500, empfaenger: 'Bäcker' });
    pruefe('Finanzen: Anna sieht ihr Konto', (await anna.call('finKonten')).map((x) => x.saldo_ct).join() === '11800');
    pruefe('Finanzen: Ben sieht nichts davon', (await ben.call('finKonten')).length === 0 && (await ben.call('finBuchungen')).length === 0 && (await ben.call('finUebersicht')).vermoegen_ct === 0);
    pruefe('Finanzen: Ben kann Annas Buchung nicht löschen', await ben.call('finBuchungLoeschen', bu).then(() => false, (e) => /gibt es nicht/.test(e.message)));
    pruefe('Finanzen: Ben kann nicht auf Annas Konto buchen', await ben.call('finBuchungSpeichern', { konto_id: k, datum: '2026-11-01', betrag_ct: 1 }).then(() => false, (e) => /gibt es nicht/.test(e.message)));
    pruefe('Finanzen: ein mitgeschickter Benutzer wird nicht als Benutzer genommen', await ben.call('finKonten', 1).then((l) => l.length === 0, () => true));
    pruefe('Finanzen: nicht über die allgemeine Liste lesbar', await ben.call('liste', 'fin_buchungen').then(() => false, (e) => /Unbekannte Tabelle/.test(e.message)));
  }

  // ---------- two worlds (privat / WEG): what is made in one is not seen in the other, and nothing links across ----------
  {
    const inWelt = (welt) => async (fn, ...args) => {
      const r = await anna.anfrage('/api/call', { methode: 'POST', kopf: welt ? { 'X-Welt': welt } : {}, json: { fn, args } });
      const j = await r.json();
      if (!r.ok) throw new Error(j.fehler);
      return j.wert;
    };
    const privat = inWelt('privat'), weg = inWelt('weg'), beide = inWelt(null);
    const abgelehnt = (p, muster) => p.then(() => false, (e) => muster.test(e.message));
    const wegHaus = await weg('neuesObjekt', { bezeichnung: 'WEG Lindenhof', art: 'weg', plz: '10117', ort: 'Berlin' });

    // Finances: own accounts and categories per world.
    const gk = await weg('finKontoSpeichern', { name: 'Geschäftskonto', anfang_ct: 50000 });
    pruefe('Welt: WEG-Konto nur in der WEG-Welt', (await weg('finKonten')).some((k) => k.id === gk) && !(await privat('finKonten')).some((k) => k.id === gk));
    pruefe('Welt: WEG-Finanzen haben Geschäftskategorien', (await weg('finKategorien')).some((c) => c.name === 'Verwaltervergütung') && !(await privat('finKategorien')).some((c) => c.name === 'Verwaltervergütung'));
    pruefe('Welt: privat nicht auf das WEG-Konto buchen', await abgelehnt(privat('finBuchungSpeichern', { konto_id: gk, datum: '2026-11-02', betrag_ct: -100 }), /gibt es nicht/));
    const pb = await privat('finBuchungSpeichern', { konto_id: (await privat('finKonten'))[0].id, datum: '2026-11-03', betrag_ct: -2500, empfaenger: 'Baumarkt' });

    // Projects: a project of the WEG world stays there.
    const wp = await weg('save', 'projekte', { titel: 'Büroumbau', status: 'laufend' });
    await privat('save', 'projekte', { titel: 'Gartenhaus', status: 'planung' });
    pruefe('Welt: neues Projekt in der WEG-Welt', (await weg('projektListe')).some((p) => p.id === wp && p.bereich === 'weg') && !(await privat('projektListe')).some((p) => p.id === wp));
    pruefe('Welt: Projekt der anderen Welt nicht zu öffnen', await abgelehnt(privat('projekt', wp), /Welt WEG/));
    pruefe('Welt: ohne Welt (Claude) beide sichtbar', (await beide('projektListe')).some((p) => p.id === wp) && (await beide('projektListe')).some((p) => p.bereich === 'privat'));
    pruefe('Welt: private Ausgabe nicht an ein WEG-Projekt übergeben', await abgelehnt(privat('finUebergeben', pb, { ziel: 'projekt', projekt_id: wp }), /Welt WEG|gibt es nicht/));
    pruefe('Welt: Vorgang mit Miethaus und WEG-Projekt abgelehnt', await abgelehnt(beide('save', 'vorgaenge', { titel: 'Gemischt', objekt_id: o, projekt_id: wp }), /beiden Welten/));
    pruefe('Welt: in der Miet-Welt kein Vorgang am WEG-Haus', await abgelehnt(privat('save', 'vorgaenge', { titel: 'Falsch', objekt_id: wegHaus }), /Welt WEG/));
    const va = await privat('save', 'vorgaenge', { titel: 'Heizung prüfen', objekt_id: o });
    const vb = await weg('save', 'vorgaenge', { titel: 'Beirat einladen', objekt_id: wegHaus });
    const ids = async (f) => (await f('aufgabenListe', {})).map((v) => v.id);
    pruefe('Welt: Aufgaben je Welt, ohne Welt alle', (await ids(privat)).includes(va) && !(await ids(privat)).includes(vb) && (await ids(weg)).includes(vb) && !(await ids(weg)).includes(va)
      && (await ids(beide)).includes(va) && (await ids(beide)).includes(vb));
    pruefe('Welt: Aufgabe trägt ihre Welt', (await beide('aufgabenListe', {})).find((v) => v.id === vb)?.welt === 'weg');

    // Inbox: an unassigned document is in both worlds until sorted.
    const up = await (await anna.anfrage(`/api/hochladen?name=welt.txt&opt=${encodeURIComponent(JSON.stringify({ status: 'postfach' }))}`, { methode: 'POST', roh: Buffer.from('Brief ohne Haus ' + Date.now()) })).json();
    const doc = up[0].id;
    const imPostfach = async (f) => (await f('dokumentListe', { status: 'postfach' })).some((d) => d.id === doc);
    pruefe('Welt: unzugeordnetes Dokument in beiden Postfächern', await imPostfach(privat) && await imPostfach(weg));
    await privat('dokumentWelt', doc, 'weg');
    pruefe('Welt: nach „Gehört zu WEG“ nur noch dort', !(await imPostfach(privat)) && await imPostfach(weg) && (await privat('postfachAnderswo')) >= 1);
    pruefe('Welt: Dokument der WEG-Welt nicht dem Miethaus zuordnen', await abgelehnt(weg('dokumentSpeichern', { id: doc, objekt_id: o }), /Welt Privat|beiden Welten/));

    // Invoices: never booked onto another house's (another world's) accounts.
    const inv = await (await anna.anfrage(`/api/hochladen?name=rechnung-welt.txt&opt=${encodeURIComponent(JSON.stringify({ objekt_id: o, status: 'postfach', typ: 'Rechnung' }))}`, { methode: 'POST', roh: Buffer.from('Rechnung Welt ' + Date.now()) })).json();
    const kosten = (await privat('konten', o)).find((k) => k.klasse === 'kosten');
    const wegGeld = (await weg('konten', wegHaus)).find((k) => k.klasse === 'geld');
    pruefe('Welt: Miet-Rechnung nicht über ein WEG-Konto buchen', await abgelehnt(privat('belegBuchen', inv[0].id, { kosten_konto_id: kosten.id, geld_konto_id: wegGeld.id, betrag_ct: 1000 }), /beiden Welten|Welt WEG|nicht zu diesem Haus/));
    pruefe('Welt: keine Buchung mit Konten zweier Häuser', await abgelehnt(beide('buchen', { objekt_id: o, datum: '2026-11-04', text: 'quer', positionen: [{ soll_id: kosten.id, haben_id: wegGeld.id, betrag_ct: 100 }] }), /nicht zu diesem Haus/));

    // Claude's proposals and the server's own functions follow the world of the request.
    const vw = await beide('vorschlagAnlegen', 'buchen', { objekt_id: wegHaus, datum: '2026-11-05', text: 'Test', positionen: [] }, 'Buchung am Lindenhof');
    pruefe('Welt: Claude-Vorschlag nur in seiner Welt', (await weg('vorschlaege', 'offen')).some((v) => v.id === vw) && !(await privat('vorschlaege', 'offen')).some((v) => v.id === vw));
    await weg('aufgabenListe', {});
    pruefe('Welt: Serverfunktion mit der Welt der Anfrage', Array.isArray(await privat('meineAufgaben')));

    // Moving: a project without a house can change worlds, an account too (with its movements).
    await weg('projektWelt', wp, 'privat');
    pruefe('Welt: Projekt verschoben', (await privat('projektListe')).some((p) => p.id === wp) && !(await weg('projektListe')).some((p) => p.id === wp));
    await weg('finKontoWelt', gk, 'privat');
    pruefe('Welt: Konto verschoben', (await privat('finKonten')).some((k) => k.id === gk) && !(await weg('finKonten')).some((k) => k.id === gk));
    pruefe('Welt: Kalender nur der eigenen Welt', !(await privat('kalender', '2026-01-01', '2027-12-31')).some((x) => x.welt === 'weg'));
  }

  // ---------- a receipt sent twice (connection lost while paying) is booked once ----------
  {
    const pr = await anna.call('save', 'projekte', { titel: 'Bon-Test', status: 'laufend' });
    const art = [await anna.call('einkaufNeu', pr, { titel: 'Silikon', laden: 'Bauhaus', preis_ct: 900 }), await anna.call('einkaufNeu', pr, { titel: 'Fliesen', laden: 'Bauhaus', preis_ct: 5000 })];
    await anna.call('einkaufWagen', art[0], true);
    const bon = () => anna.anfrage('/api/call', { methode: 'POST', kopf: { 'X-Vorgang': 'bon-schluessel-1' },
      json: { fn: 'einkaufAbschliessen', args: [{ ids: art, betrag_ct: 5900 }] } });
    const [x, y] = await Promise.all([bon(), bon()]);
    const posten = (await anna.call('projekt', pr)).posten;
    pruefe('Kassenbon doppelt gesendet: eine Rechnung', x.ok && y.ok && posten.length === 1 && posten[0].betrag_ct === 5900, JSON.stringify(posten.map((p) => p.betrag_ct)));
    pruefe('Kassenbon: Artikel erledigt, Liste leer', (await anna.call('einkaufsliste', pr)).offen === 0);
  }

  // ---------- one user on two devices: a stale change from the other device is a conflict ----------
  {
    const auf = (geraet, row) => anna.anfrage('/api/call', { methode: 'POST', kopf: { 'X-Geraet': geraet }, json: { fn: 'save', args: ['objekte', row] } });
    await auf('geraet-mac', { id: o, notiz: 'vom Mac' });
    const alt = await anna.call('get', 'objekte', o);
    await warte(5);
    await auf('geraet-mac', { id: o, notiz: 'noch einmal vom Mac', geaendert_am: alt.geaendert_am });
    const vomHandy = await auf('geraet-handy', { id: o, notiz: 'vom Handy (alter Stand)', geaendert_am: alt.geaendert_am });
    pruefe('Zwei Geräte: alter Stand vom anderen Gerät ist ein Konflikt', vomHandy.status === 409 && /anderen Gerät|Du hast/.test((await vomHandy.json()).fehler));
    const gleich = await auf('geraet-mac', { id: o, notiz: 'Mac überschreibt sich selbst', geaendert_am: alt.geaendert_am });
    pruefe('Zwei Geräte: dasselbe Gerät überschreibt sich ohne Rückfrage', gleich.ok);
  }

  // ---------- 5''''. a broken photo does not stop the server ----------
  {
    const kaputt = Buffer.from([255, 216, 255, 224, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 255, 217]);
    const r = await anna.anfrage('/api/hochladen?name=kaputt.jpg&opt=%7B%7D', { methode: 'POST', roh: kaputt });
    const [d] = await r.json();
    let analyse = null;
    const fertig = (a) => a === 'fertig' || /^fehler/.test(a ?? '');
    for (let i = 0; i < 40 && !fertig(analyse); i++) { await warte(250); analyse = (await anna.call('dokument', d.id)).analyse; }
    pruefe('Kaputtes Foto: Server läuft weiter, Dokument als fehlerhaft markiert', Array.isArray(await anna.call('objekte', 'miete')) && fertig(analyse), analyse);
  }

  // ---------- 5'''. duties, inventory and workflows over the server ----------
  {
    const heute = require('../electron/zeit.cjs').heute(); // local date like the server (F-048)
    const [pid] = await anna.call('pflichtenAnlegen', o, [{ art: 'rauchmelder', naechste: heute }]);
    await anna.call('automatikLauf');
    await anna.call('automatikLauf');
    const offen = (await anna.call('aufgabenListe', {})).filter((v) => v.pflicht_id === pid && v.status !== 'erledigt');
    pruefe('Pflicht: ein Vorgang, auch nach zwei Automatik-Läufen', offen.length === 1);
    const up = await anna.anfrage(`/api/hochladen?name=rauchmelder.txt&opt=${encodeURIComponent(JSON.stringify({ objekt_id: o, status: 'abgelegt', typ: 'Protokoll' }))}`, { methode: 'POST', roh: Buffer.from('Protokoll Rauchmelder') });
    const dok = up.ok ? (await up.json())?.[0] : null;
    const r = await anna.call('pflichtErledigen', pid, { datum: heute, dokument_id: dok?.id ?? null });
    const verlauf = await anna.call('pflichtVerlauf', pid);
    pruefe('Pflicht erledigt: nächster Termin, Vorgang zu, Nachweis im Verlauf', r.naechste > heute && verlauf.length === 1 && (!dok || verlauf[0].dokument_id === dok.id)
      && (await anna.call('aufgabenListe', {})).find((v) => v.id === offen[0].id).status === 'erledigt', JSON.stringify({ r, verlauf, up: up.status }));
    const mw = (await anna.call('ablaeufe')).find((x) => x.art === 'schaden');
    const haupt = await anna.call('ablaufStarten', mw.id, { objekt_id: o, stichtag: heute });
    pruefe('Ablauf über den Server: Schritte als Unteraufgaben', (await anna.call('ablaufSchritte', haupt)).length === mw.schritte.length);
    await anna.call('save', 'inventar', { objekt_id: o, bezeichnung: 'Heizungspumpe', kaufdatum: heute, preis_ct: 45000 });
    pruefe('Inventar über den Server', (await anna.call('inventar', o)).some((x) => x.bezeichnung === 'Heizungspumpe' && x.gwg));
  }

  // ---------- 5a. warnings about the server ----------
  {
    // A test machine whose own disk is nearly full has had today's real warning already: start with none sent.
    s.dbSystem.setzeEinstellungen({ server_warnungen: null });
    const w1 = await s.serverWarnungen({ frei: 1.5 * 1024 ** 3, gesamt: 1000 * 1024 ** 3 });
    pruefe('Warnung bei wenig Speicher', w1.some((w) => w.art === 'platz' && /1,5 GB/.test(w.text)), JSON.stringify(w1));
    pruefe('Nur einmal am Tag', !(await s.serverWarnungen({ frei: 1, gesamt: 100 })).some((w) => w.art === 'platz'));
    pruefe('Genug Platz: keine Warnung', !(await s.serverWarnungen({ frei: 500 * 1024 ** 3, gesamt: 1000 * 1024 ** 3 })).length);
    s.dbSystem.setzeEinstellungen({ letzte_version: '0.0.1', server_warnungen: '{}' });
    // After an update the bell carries what is new (electron/neuerungen.cjs), newest version first.
    const { VERSION } = require('../electron/version.cjs');
    const { NEUERUNGEN } = require('../electron/neuerungen.cjs');
    const vw = (await s.serverWarnungen({ frei: 500 * 1024 ** 3, gesamt: 1000 * 1024 ** 3 })).find((w) => w.art === 'version');
    pruefe('Neue Version gemeldet, mit den Neuerungen', vw?.titel === `Neu in Mietshaus ${VERSION}` && vw.text.startsWith(`• ${NEUERUNGEN[0].punkte[0]}`));
    pruefe('Neuerungen stehen in der Glocke jedes aktiven Benutzers', s.raw().prepare('SELECT count(*) AS n FROM mitteilungen WHERE titel = ?').get(`Neu in Mietshaus ${VERSION}`).n
      === s.raw().prepare('SELECT count(*) AS n FROM benutzer WHERE aktiv = 1').get().n);
    pruefe('Neue Version nur einmal gemeldet', !(await s.serverWarnungen({ frei: 500 * 1024 ** 3, gesamt: 1000 * 1024 ** 3 })).some((w) => w.art === 'version'));
  }

  // E-28: a letter written from a task is filed with that task.
  {
    const aufgabe = await anna.call('save', 'vorgaenge', { titel: 'Rohr', kategorie: 'Schaden / Reparatur', objekt_id: o, status: 'offen', prioritaet: 2 });
    const a = await anna.anfrage(`/api/ablegen?name=brief.html&meta=${encodeURIComponent(JSON.stringify({ objekt_id: o, vorgang_id: aufgabe, typ: 'Brief', titel: 'Auftrag' }))}`, { methode: 'POST', roh: '<p>x</p>' });
    pruefe('E-28 Brief liegt bei der Aufgabe', a.status === 200 && (await anna.call('schadensakte', aufgabe))?.briefe?.[0]?.titel === 'Auftrag');
  }

  // ---------- 5b. status page ----------
  pruefe('Jetzt sichern', (await anna.anfrage('/api/jetzt-sichern', { methode: 'POST', json: {} })).ok);
  const test = await (await anna.anfrage('/api/sicherungstest', { methode: 'POST', json: {} })).json();
  pruefe('Sicherungstest: wiederherstellbar', test.ok === true && test.zahlen?.objekte === 2, JSON.stringify(test)); // the rented house and the WEG house
  const st = await (await anna.anfrage('/api/systemstatus')).json();
  pruefe('Status: Version, Platz, Sicherung', st.version && st.platz?.frei > 0 && st.sicherung.anzahl >= 1 && st.sicherung.test?.ok, JSON.stringify(st).slice(0, 300));
  pruefe('Status: Geräte mit eigenem markiert', st.sitzungen.length >= 2 && st.sitzungen.filter((x) => x.eigene).length === 1);
  const benSt = await (await ben.anfrage('/api/systemstatus')).json();
  pruefe('Ben sieht nur seine eigenen Geräte', benSt.sitzungen.length >= 1 && benSt.sitzungen.every((x) => x.name === 'Ben Becker'), JSON.stringify(benSt.sitzungen));
  await ben.anfrage('/api/sitzung-beenden', { methode: 'POST', json: { id: st.sitzungen.find((x) => x.eigene).id } });
  pruefe('Ben meldet Anna nicht ab', await anna.call('objekte', 'miete').then(() => true, () => false));
  const benSitzung = st.sitzungen.find((x) => !x.eigene && x.name === 'Ben Becker');
  await anna.anfrage('/api/sitzung-beenden', { methode: 'POST', json: { id: benSitzung.id } });
  pruefe('Gerät abgemeldet', await ben.call('objekte', 'miete').then(() => false, (e) => e.status === 401));
  await ben.anfrage('/api/anmelden', { methode: 'POST', json: { login: 'ben', passwort: 'auch-geheim-22' } });

  // ---------- 5c. The whole way of a tenancy over the server (Testlauf R2-E, made-up data) ----------
  // Notice → hand-over → statement 2025 → booking → payments → deposit, called as the views do. Expected values by hand.
  {
    const c = (fn, ...a) => anna.call(fn, ...a);
    await c('setzeEinstellungen', { bundesland: 'BE', auto_soll_ab: '2024-01' });
    const ob = await c('neuesObjekt', { bezeichnung: 'Ablaufhaus', art: 'miete', strasse: 'Ablaufweg 1', plz: '10115', ort: 'Berlin' });
    const ko = await c('konten', ob);
    const bank = ko.find((k) => k.klasse === 'geld').id, kat = (k) => ko.find((x) => x.kategorie === k)?.id;
    const e = await c('save', 'einheiten', { objekt_id: ob, nr: 1, bezeichnung: 'W1', art: 'Wohnung', wohnflaeche: 60 });
    const p = await c('save', 'personen', { anrede: 'Frau', vorname: 'Erika', nachname: 'Ablauf' });
    const v = await c('save', 'mietverhaeltnisse', { einheit_id: e, person_id: p, beginn: '2024-01-01', kaltmiete_ct: 60000, bk_vz_ct: 15000 });
    const flaeche = (await c('schluessel', ob)).find((k) => k.typ === 'flaeche').id;
    await c('save', 'konten', { id: kat('bk01'), schluessel_id: flaeche, umlagefaehig: 1 });
    // A posting more than a year back asks first (409); confirmed (X-Bestaetigt), as in the app, it is booked.
    const grundsteuer = (kopf) => anna.anfrage('/api/call', { methode: 'POST', kopf, json: { fn: 'buchen', args: [{ objekt_id: ob, datum: '2025-05-05', text: 'Grundsteuer 2025',
      positionen: [{ soll_id: kat('bk01'), haben_id: bank, betrag_ct: 210000 }] }] } });
    const g1 = await grundsteuer({}), g2 = await grundsteuer({ 'X-Bestaetigt': '1' });
    pruefe('Ablauf: Buchung über ein Jahr zurück erst nach Rückfrage', g1.status === 409 && /mehr als ein Jahr/.test((await g1.json()).fehler) && g2.ok, `${g1.status} ${g2.status}`);
    const k = await c('kautionAnlegen', v);
    await c('save', 'kautionsbewegungen', { kaution_id: k, datum: '2024-01-05', art: 'einzahlung', betrag_ct: 180000, text: 'Kaution' });
    // § 573c Abs. 1 S. 1 BGB: received Monday 02.03.2026, within the first three working days (Mon 2, Tue 3, Wed 4) → end of May.
    const kb = await c('kuendigungBerechnen', { vertrag_id: v, durch: 'mieter', art: 'ordentlich', zugang: '2026-03-02' });
    pruefe('Ablauf: Kündigung des Mieters vom 02.03.2026 wirkt zum 31.05.2026 (§ 573c Abs. 1 BGB)', kb.zum === '2026-05-31' && kb.rechtzeitig === true && kb.karenz_bis === '2026-03-04',
      JSON.stringify([kb.zum, kb.rechtzeitig, kb.karenz_bis]));
    const erfassen = () => anna.anfrage('/api/call', { methode: 'POST', kopf: { 'X-Vorgang': 'ablauf-kuendigung-1' },
      json: { fn: 'kuendigungErfassen', args: [{ vertrag_id: v, durch: 'mieter', art: 'ordentlich', zugang: '2026-03-02', zum: kb.zum }] } });
    const k1 = await (await erfassen()).json(), zweit = await erfassen();
    const mw = (await c('liste', 'vorgaenge')).filter((x) => x.kategorie === 'Mieterwechsel' && x.objekt_id === ob);
    pruefe('Ablauf: Kündigung erfasst – Vertragsende, ein Vorgang 30 Tage vorher fällig, der doppelte Klick legt nichts doppelt an',
      (await c('get', 'mietverhaeltnisse', v)).ende === '2026-05-31' && mw.length === 1 && mw[0].faellig === '2026-05-01' && mw[0].id === k1.wert?.vorgang_id
      && zweit.headers.get('x-wiederholt') === '1', JSON.stringify(mw.map((x) => [x.id, x.faellig])));
    const mk = (await c('mieterwechsel', v)).konto_id;
    const monate = (await c('offenePostenKonto', mk)).offen.filter((x) => x.monat);
    pruefe('Ablauf: Monatssoll genau 01/2024 bis 05/2026 (29 × 750 €), nach dem Auszug keins',
      monate.length === 29 && monate.reduce((s, x) => s + x.soll_ct, 0) === 2175000 && monate.every((x) => x.monat <= '2026-05'), JSON.stringify([monate.length, monate.at(-1)?.monat]));
    const u = await c('uebergabeNeu', { einheit_id: e, vertrag_id: v, art: 'auszug', datum: '2026-05-31' });
    await c('uebergabeAbschliessen', u, null);
    pruefe('Ablauf: Auszugsübergabe abgeschlossen', (await c('uebergabe', u)).abgeschlossen === 1);
    // Statement 2025: land tax 2,100 € by area, W1 is the only flat (60 of 60 m²) → 2,100 €; advance payments charged
    // 12 × 150 € = 1,800 € → back payment 300 €.
    const nk = await c('nkAbrechnung', ob, '2025-01-01', '2025-12-31', { heizung: 'ohne' });
    const erg = nk.ergebnisse.filter((x) => x.segment.vertrag?.id === v).map((x) => [x.kosten_ct, x.bk_vz_ct, x.ergebnis_ct]);
    pruefe('Ablauf: NK 2025 = 2.100 € Kosten − 1.800 € Vorauszahlungen = 300 € Nachzahlung', JSON.stringify(erg) === '[[210000,180000,30000]]', JSON.stringify(erg));
    const liste = [{ konto_id: mk, ergebnis_ct: 30000 }];
    await c('abrechnungBuchen', ob, 'nk_ergebnis', '2026-04-15', 'BK-Abrechnung 2025', liste);
    pruefe('Ablauf: Abrechnung nur einmal buchbar (F-026)', await c('abrechnungBuchen', ob, 'nk_ergebnis', '2026-04-20', 'BK-Abrechnung 2025', liste).then(() => false, (x) => /schon gebucht/.test(x.message)));
    // All 29 monthly charges paid at once: what stays open is exactly the back payment.
    await c('buchen', { objekt_id: ob, datum: '2026-06-10', text: 'Zahlung Mieten', positionen: [{ soll_id: bank, haben_id: mk, betrag_ct: 2175000 }] });
    const offen = async () => (await c('offenePostenKonto', mk)).offen.reduce((s, x) => s + x.offen_ct, 0);
    const o1 = await offen();
    pruefe('Ablauf: nach Zahlung aller Mieten offen genau die Nachzahlung von 300 €', o1 === 30000, o1);
    // The receipts of a statement as an archive: the booking of the land tax has no receipt and is named (E-29).
    const entwurf = await c('nkSpeichern', ob, { von: '2025-01-01', bis: '2025-12-31', daten: nk });
    const mappe = await anna.anfrage(`/api/belegmappe?abrechnung=${entwurf}`);
    const zipDaten = Buffer.from(await mappe.arrayBuffer());
    pruefe('E-29 Belegmappe: Archiv mit Übersicht, Buchung ohne Beleg gezählt', mappe.status === 200 && zipDaten.subarray(0, 2).toString() === 'PK' && zipDaten.includes('Übersicht.txt') && Number(mappe.headers.get('x-fehlend')) >= 1,
      JSON.stringify([mappe.status, mappe.headers.get('x-belege'), mappe.headers.get('x-fehlend')]));
    pruefe('E-29 Belegmappe: unbekannte Abrechnung wird abgelehnt', (await anna.anfrage('/api/belegmappe?abrechnung=999999')).status >= 400);
    // Deposit 1,800 €: 300 € kept for the back payment, 1,500 € paid out; the 300 € reach the house account from the
    // deposit account and settle the claim.
    const b0 = (await c('mieterwechsel', v)).kaution?.bestand;
    await c('save', 'kautionsbewegungen', { kaution_id: k, datum: '2026-06-15', art: 'verrechnung', betrag_ct: 30000, text: 'BK-Nachzahlung 2025' });
    await c('save', 'kautionsbewegungen', { kaution_id: k, datum: '2026-06-15', art: 'auszahlung', betrag_ct: 150000, text: 'Rest an die Mieterin' });
    await c('buchen', { objekt_id: ob, datum: '2026-06-16', text: 'Einbehalt aus der Kaution', positionen: [{ soll_id: bank, haben_id: mk, betrag_ct: 30000 }] });
    const b1 = (await c('mieterwechsel', v)).kaution?.bestand, o2 = await offen();
    pruefe('Ablauf: Kaution 1.800 € aufgelöst (Bestand 0), Mieterkonto ausgeglichen', b0 === 180000 && b1 === 0 && o2 === 0, JSON.stringify([b0, b1, o2]));
  }

  // ---------- 6. logout, password change ----------
  await ben.anfrage('/api/abmelden', { methode: 'POST' });
  pruefe('Nach Abmelden 401', await ben.call('objekte', 'miete').then(() => false, (e) => e.status === 401));
  // ---------- Runde 2 · WEG-Ablauf komplett über den Server (E-13), in der Welt WEG, mit Handwerten ----------
  // Two units, MEA 600/400. Plan 2026: insurance 1,200 €, reserve 600 € → W1 720 + 360 €, W2 480 + 240 € a year;
  // monthly W1 60 + 30 = 90 €, W2 40 + 20 = 60 €. Actual insurance 1,300 €: W1 780 €, W2 520 €; house money without
  // reserve charged 12 × 60 = 720 € and 12 × 40 = 480 € → back payment W1 60 €, W2 40 €. Special levy 1,000.01 € by MEA:
  // 600.006 → 600.01 €, 400.004 → 400.00 € (largest remainder).
  {
    const weg = async (fn, ...args) => {
      const r = await anna.anfrage('/api/call', { methode: 'POST', kopf: { 'X-Welt': 'weg' }, json: { fn, args } });
      const j = await r.json();
      if (!r.ok) throw Object.assign(new Error(j.fehler), { status: r.status, bestaetigen: j.bestaetigen });
      return j.wert;
    };
    const ob = await weg('neuesObjekt', { bezeichnung: 'WEG Ablaufweg 3', art: 'weg', strasse: 'Ablaufweg 3', plz: '10115', ort: 'Berlin' });
    const kt = await weg('konten', ob);
    const vers = kt.find((k) => k.klasse === 'kosten' && k.kategorie === 'bk13' && !k.aus_ruecklage).id;
    const bank = kt.find((k) => k.klasse === 'geld' && k.kategorie !== 'ruecklage').id;
    const mea = (await weg('schluessel', ob)).find((k) => k.typ === 'mea').id;
    const ein = [];
    for (const [nr, m] of [[1, 600], [2, 400]]) ein.push(await weg('save', 'einheiten', { objekt_id: ob, nr, bezeichnung: `W${nr}`, art: 'Wohnung', wohnflaeche: m / 10, mea: m }));
    const eig = [];
    for (const [i, n] of [[0, 'Erstweg'], [1, 'Zweitweg']].values())
      eig.push(await weg('save', 'eigentum', { einheit_id: ein[i], person_id: await weg('save', 'personen', { anrede: 'Frau', vorname: 'W', nachname: n }), beginn: '2025-01-01', hausgeld_ct: 0, ruecklage_ct: 0, faelligkeitstag: 1 }));
    const plan = await weg('wirtschaftsplanBerechnen', ob, 2026, [{ konto_id: vers, betrag_ct: 120000 }], 60000, null, { rundung: 100 });
    pruefe('WEG: Wirtschaftsplan 90 € / 60 € im Monat (davon Rücklage 30 € / 20 €)', JSON.stringify(plan.zeilen.map((z) => [z.monat_hausgeld_ct, z.monat_ruecklage_ct])) === JSON.stringify([[9000, 3000], [6000, 2000]]),
      JSON.stringify(plan.zeilen.map((z) => [z.monat_hausgeld_ct, z.monat_ruecklage_ct])));
    const nr = await weg('naechsteBeschlussNr', ob);
    await weg('save', 'beschluesse', { objekt_id: ob, nr, datum: '2025-12-10', titel: 'Wirtschaftsplan 2026', ergebnis: 'angenommen' });
    await weg('anpassungenAnwenden', 'weg', '2026-01-01', 'wirtschaftsplan', plan.zeilen.map((z) => ({ vertrag_id: z.eigentum.id, hausgeld_ct: z.monat_hausgeld_ct, ruecklage_ct: z.monat_ruecklage_ct })));
    await weg('sollstellung', ob, '2026-01', '2026-12');
    const k1 = (await weg('kontoVon', 'weg', eig[0])).id, k2 = (await weg('kontoVon', 'weg', eig[1])).id;
    const sollJahr = async (k) => (await weg('kontoauszug', k, '2026-01-01', '2026-12-31')).zeilen.filter((z) => z.art === 'soll').reduce((s, z) => s + (z.soll_ct ?? z.betrag_ct ?? 0), 0);
    pruefe('WEG: Hausgeld-Soll 2026 je Konto 12 × 90 € = 1.080 € und 12 × 60 € = 720 €', (await sollJahr(k1)) === 108000 && (await sollJahr(k2)) === 72000, `${await sollJahr(k1)} ${await sollJahr(k2)}`);
    await weg('buchen', { objekt_id: ob, datum: '2026-03-02', text: 'Gebäudeversicherung 2026', positionen: [{ soll_id: vers, haben_id: bank, betrag_ct: 130000 }] });
    const a = await weg('wegAbrechnung', ob, '2026-01-01', '2026-12-31');
    const erg = a.ergebnisse.map((e) => [e.kosten_ct, e.hausgeld_soll_ct, e.ergebnis_ct]);
    pruefe('WEG: Jahresabrechnung 780/720 → 60 €, 520/480 → 40 € Nachzahlung', JSON.stringify(erg) === JSON.stringify([[78000, 72000, 6000], [52000, 48000, 4000]]), JSON.stringify(erg));
    const liste = a.ergebnisse.map((e) => ({ konto_id: e.segment.konto_id, ergebnis_ct: e.ergebnis_ct }));
    pruefe('WEG: Abrechnung gebucht (2 Konten)', (await weg('abrechnungBuchen', ob, 'weg_ergebnis', '2027-01-20', 'Jahresabrechnung 2026', liste)) === 2);
    pruefe('WEG: zweites Buchen abgelehnt (F-026)', await weg('abrechnungBuchen', ob, 'weg_ergebnis', '2027-01-21', 'Jahresabrechnung 2026', liste).then(() => false, (e) => /schon gebucht/.test(e.message)));
    await weg('save', 'beschluesse', { objekt_id: ob, nr: await weg('naechsteBeschlussNr', ob), datum: '2027-01-25', titel: 'Sonderumlage Dach 1.000,01 €', ergebnis: 'angenommen' });
    const su = await weg('sonderumlage', ob, { betrag_ct: 100001, schluessel_id: mea, datum: '2027-02-01', text: 'Sonderumlage Dach' });
    pruefe('WEG: Sonderumlage nach MEA 600,01 € / 400,00 €', JSON.stringify(su.map((x) => x.betrag_ct)) === JSON.stringify([60001, 40000]), JSON.stringify(su));
    const nochmal = await weg('sonderumlage', ob, { betrag_ct: 100001, schluessel_id: mea, datum: '2027-02-01', text: 'Sonderumlage Dach' }).then(() => 'gebucht', (e) => e.status);
    pruefe('WEG: zweite gleiche Sonderumlage fragt nach (409, F-030)', nochmal === 409, nochmal);
    const regs = await weg('liste', 'beschluesse', { objekt_id: ob }, 'nr');
    pruefe('WEG: Beschlusssammlung fortlaufend 1, 2', JSON.stringify(regs.map((b) => b.nr)) === JSON.stringify([1, 2]), JSON.stringify(regs.map((b) => b.nr)));
    // The WEG house is not reached from the private world.
    const privat = await anna.anfrage('/api/call', { methode: 'POST', kopf: { 'X-Welt': 'privat' }, json: { fn: 'save', args: ['einheiten', { id: ein[0], bezeichnung: 'x' }] } });
    pruefe('WEG: aus der Welt Privat nicht zu ändern', privat.status >= 400, privat.status);
  }

  // ---------- E-14 · Rollen: Vorlage, eigene Bereiche, eine Welt (vom Server geprüft) ----------
  {
    // A fresh session for Ben (earlier steps end his old one).
    const ben = client(s.url);
    await ben.anfrage('/api/anmelden', { methode: 'POST', json: { login: 'ben', passwort: 'auch-geheim-22' } });
    const verboten = (p) => p.then(() => false, (e) => e.status === 403);
    const mit = async (c, welt, fn, ...args) => {
      const r = await c.anfrage('/api/call', { methode: 'POST', kopf: welt ? { 'X-Welt': welt } : {}, json: { fn, args } });
      const j = await r.json();
      if (!r.ok) throw Object.assign(new Error(j.fehler), { status: r.status });
      return j.wert;
    };
    // E-22: Anna books, Ben checks; the server tells who is who.
    {
      const haus = await mit(anna, 'privat', 'neuesObjekt', { bezeichnung: 'Prüfweg 1', art: 'miete', strasse: 'Prüfweg 1', plz: '10115', ort: 'Berlin' });
      const kt = await mit(anna, 'privat', 'konten', haus), nr = (n) => kt.find((k) => Number(k.nr) === n).id;
      const neu = (wer) => mit(wer, 'privat', 'buchen', { objekt_id: haus, datum: '2026-05-01', text: 'Grundsteuer', positionen: [{ soll_id: nr(40100), haben_id: nr(1200), betrag_ct: 5000 }] });
      const vonAnna = await neu(anna), vonBen = await neu(ben);
      pruefe('E-22 Prüfliste zeigt jedem, was er selbst gebucht hat', JSON.stringify((await mit(ben, 'privat', 'buchungenPruefliste', haus)).map((b) => b.eigene)) === '[false,true]');
      await mit(ben, 'privat', 'buchungenPruefen', [vonAnna, vonBen]);
      const stand = (await mit(anna, 'privat', 'buchungen', haus)).sort((a, b) => a.id - b.id).map((b) => b.pruefung);
      pruefe('E-22 Fremde Buchung „geprüft“, eigene „selbst geprüft“', JSON.stringify(stand) === '["geprueft","selbst"]', JSON.stringify(stand));
    }
    const wegHaus = await mit(anna, 'weg', 'neuesObjekt', { bezeichnung: 'WEG Rollenweg 1', art: 'weg', strasse: 'Rollenweg 1', plz: '10115', ort: 'Berlin' });
    const sieht = async (welt) => (await mit(ben, welt, 'objekte', 'weg')).some((x) => x.id === wegHaus);
    pruefe('E-14 Ohne Begrenzung sieht Ben das WEG-Haus', await sieht('weg'));
    pruefe('E-14 Ben setzt sich keine Rolle und keine Welt', await verboten(ben.call('benutzerAendern', benId, { rolle: 'voll' })) && await verboten(ben.call('benutzerAendern', benId, { welten: null })));
    await anna.call('benutzerAendern', benId, { rolle: 'hausmeister', bereiche: { stammdaten: true, kommunikation: false, quatsch: true }, welten: 'privat' });
    const eintrag = (await anna.call('benutzerListe')).find((b) => b.id === benId);
    pruefe('E-14 Rolle, eigene Bereiche (Unbekanntes verworfen) und Welt gespeichert', JSON.stringify([eintrag.rolle, eintrag.bereiche, eintrag.welten]) === JSON.stringify(['hausmeister', { stammdaten: true, kommunikation: false }, 'privat']), JSON.stringify(eintrag));
    pruefe('E-14 Unbekannte Rolle abgelehnt', await anna.call('benutzerAendern', benId, { rolle: 'chef' }).then(() => false, () => true));
    // Kept to Privat: neither the WEG world, „beide“ nor no header shows the WEG house.
    pruefe('E-14 Nur Privat: WEG-Haus weder mit X-Welt weg noch beide noch ohne Kopf', !(await sieht('weg')) && !(await sieht('beide')) && !(await sieht(null)));
    pruefe('E-14 Nur Privat: WEG-Haus nicht änderbar', await mit(ben, 'weg', 'save', 'objekte', { id: wegHaus, notiz: 'x' }).then(() => false, (e) => e.status >= 400));
    // The specialist functions too (security skill: a limit with a hole is worse than none, because it is believed).
    const fach = await Promise.all([['einheiten', wegHaus], ['konten', wegHaus], ['buchungen', wegHaus], ['offenePosten', wegHaus]].map(([fn, ...args]) => mit(ben, 'privat', fn, ...args).then(() => fn, (e) => (e.status >= 400 ? null : fn))));
    pruefe('E-14 Nur Privat: Fachfunktionen mit WEG-Hausnummer abgelehnt', fach.every((x) => x === null), JSON.stringify(fach));
    const wegKonto = (await mit(anna, 'weg', 'konten', wegHaus))[0]?.id;
    pruefe('E-14 Nur Privat: Kontoauszug eines WEG-Kontos abgelehnt', wegKonto > 0 && await mit(ben, 'privat', 'kontoauszug', wegKonto, '2026-01-01', '2026-12-31').then(() => false, (e) => e.status >= 400), String(wegKonto));
    // The two archives to download check the user of this request, not the one of the request before (F-125).
    const paket = async (wer, haus) => { await anna.call('objekte', 'miete'); return (await wer.anfrage(`/api/steuerpaket?objekt=${haus}&jahr=2026`, { methode: 'POST', kopf: { 'Content-Type': 'text/html' }, roh: '<p>Anlage</p>' })).status; };
    const pakete = [await paket(ben, wegHaus), await paket(ben, o)];
    pruefe('F-125 Nur Privat: Steuerpaket des WEG-Hauses abgelehnt, des eigenen erlaubt', pakete[0] >= 400 && pakete[1] === 200, JSON.stringify(pakete));
    // By the number of a record, without a house number (F-127).
    const wegEinheit = await mit(anna, 'weg', 'save', 'einheiten', { objekt_id: wegHaus, nr: 77, bezeichnung: 'F-127', art: 'Wohnung', mea: 1 });
    const wegVertrag = await mit(anna, 'weg', 'save', 'eigentum', { einheit_id: wegEinheit, person_id: await mit(anna, 'weg', 'save', 'personen', { nachname: 'Testeigner' }), beginn: '2026-01-01' });
    const nummer = await Promise.all([['get', 'objekte', wegHaus], ['get', 'konten', wegKonto], ['kontoLoeschen', wegKonto], ['protokollDatensatz', 'objekte', wegHaus], ['kontoVon', 'weg', wegVertrag], ['notizSpeichern', 'einheit', wegEinheit, 'x'], ['notizSpeichern', 'weg', wegVertrag, 'x']].map(([fn, ...args]) => mit(ben, 'privat', fn, ...args).then(() => fn, () => null)));
    pruefe('F-127 Nur Privat: WEG-Datensätze auch über ihre Nummer gesperrt', nummer.every((x) => x === null), JSON.stringify(nummer));
    // The collective filing and the bookings without a paper (E-49, E-50).
    const wk = await mit(anna, 'weg', 'konten', wegHaus), wkVon = (k) => wk.find((x) => x.klasse === k).id;
    const wegBuchung = await mit(anna, 'weg', 'buchen', { objekt_id: wegHaus, datum: '2026-05-02', text: 'Hausmeister', positionen: [{ soll_id: wkVon('kosten'), haben_id: wkVon('geld'), betrag_ct: 100 }] });
    const wegPapier = await mit(anna, 'weg', 'dokumentNeu', { titel: 'WEG-Papier', name: 'w.pdf', datei: 'w.pdf', groesse: 1, objekt_id: wegHaus, typ: 'Rechnung' }).then((r) => r.id);
    const neuere = await Promise.all([['buchungenOhneBeleg', wegHaus], ['belegNichtNoetig', wegBuchung], ['belegVerknuepfen', wegBuchung, wegPapier], ['sichereAblegen', [{ id: wegPapier, typ: 'Rechnung', objekt_id: wegHaus }]]].map(([fn, ...args]) => mit(ben, 'privat', fn, ...args).then(() => fn, () => null)));
    pruefe('E-49/E-50 Nur Privat: WEG-Unterlagen und -Buchungen gesperrt', wegBuchung > 0 && wegPapier > 0 && neuere.every((x) => x === null), JSON.stringify(neuere));
    pruefe('E-50 … für Anna erlaubt', (await mit(anna, 'weg', 'buchungenOhneBeleg', wegHaus)).length === 1);
    pruefe('F-127 Nur Privat: Listen ohne WEG-Einträge', !(await mit(ben, 'privat', 'liste', 'konten')).some((k) => k.objekt_id === wegHaus));
    pruefe('E-14 … mit eigener Hausnummer erlaubt', await mit(ben, 'privat', 'einheiten', o).then(() => true, (e) => e.message));
    pruefe('E-14 Der Verwalter sieht weiter beide Welten', (await mit(anna, 'weg', 'objekte', 'weg')).some((x) => x.id === wegHaus));
    await anna.call('benutzerAendern', benId, { rolle: 'voll', bereiche: {}, welten: null });
    pruefe('E-14 Begrenzung aufgehoben: Ben sieht das WEG-Haus wieder', await sieht('weg'));
  }

  await anna.call('benutzerAendern', benId, { aktiv: false });
  pruefe('Deaktivierter Benutzer kann sich nicht anmelden', (await ben.anfrage('/api/anmelden', { methode: 'POST', json: { login: 'ben', passwort: 'auch-geheim-22' } })).status === 401);
  pruefe('Letzter aktiver Benutzer bleibt', await anna.call('benutzerAendern', 1, { aktiv: false }).then(() => false, (e) => /Mindestens ein Benutzer/.test(e.message)));
  await s.beenden();

  // The key of a change outlives a restart of the server: a device that worked offline may send its changes days later.
  {
    const s2 = await starten({ modus: 'server', daten: ordner, port: 0, geraet: { id: 'nas', name: 'NAS' } });
    anna.url(s2.url);
    const nach = await anna.anfrage('/api/call', { methode: 'POST', kopf: { 'X-Vorgang': 'schluessel-eins-123' },
      json: { fn: 'save', args: ['termine', { titel: 'Doppelt?', datum: '2026-12-01', objekt_id: o }] } });
    pruefe('Nach dem Neustart: gleicher Schlüssel legt nichts doppelt an', nach.ok && nach.headers.get('x-wiederholt') === '1'
      && (await anna.call('liste', 'termine')).filter((x) => x.titel === 'Doppelt?').length === 3, nach.status);
    await s2.beenden();
  }

  // ---------- 7. local mode ----------
  const lokal = await starten({ modus: 'lokal', daten: path.join(ordner, 'lokal'), port: 0, token: 'x'.repeat(43), geraet: { id: 'mac', name: 'mac' } });
  const mac = client(lokal.url);
  pruefe('Lokal: falscher Schlüssel', (await mac.anfrage(`/lokal?token=${'y'.repeat(43)}`)).status === 401);
  const weiter = await mac.anfrage(`/lokal?token=${'x'.repeat(43)}`);
  pruefe('Lokal: Schlüssel wird Cookie', weiter.status === 302 && weiter.headers.get('location') === '/');
  pruefe('Lokal: Aufruf klappt', Array.isArray(await mac.call('objekte', 'miete')));
  pruefe('Lokal: keine Benutzerverwaltung', await mac.call('benutzerListe').then(() => false, (e) => e.status === 400));
  await lokal.beenden();

  fs.rmSync(ordner, { recursive: true, force: true });
  console.log(`Servertest: ${richtig} Prüfungen richtig, ${falsch} falsch.`);
  process.exit(falsch ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
