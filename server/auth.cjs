// Users, passwords and sessions of the Mietshaus server. Passwords are stored as scrypt hashes; a session is a random
// token in an HttpOnly cookie, of which only the SHA-256 is kept in the database. Claude gets a token of its own per user.
const crypto = require('node:crypto');
const { passwortPruefen, code, gruppen, codeNormal } = require('./passwort.cjs');

const SITZUNG_TAGE = 30;
const EINLADUNG_TAGE = 14;
// A link asked for with „Passwort vergessen?“ (sent by e-mail) holds for two hours only.
const VERGESSEN_STUNDEN = 2;
// The short code a Verwalter reads out or shows (E-22): a day, and five wrong tries end it.
const CODE_STUNDEN = 24;
const CODE_VERSUCHE = 5;
const NOTFALLCODES = 8;
// A user invited but not yet active has no password: nobody can log in with it.
const KEIN_PASSWORT = '!';
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const jetzt = () => new Date().toISOString();

function hashen(passwort) {
  const salz = crypto.randomBytes(16);
  const h = crypto.scryptSync(passwort, salz, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return `scrypt$15$${salz.toString('base64')}$${h.toString('base64')}`;
}

function passt(passwort, gespeichert) {
  const [art, n, salz, hash] = String(gespeichert ?? '').split('$');
  if (art !== 'scrypt') return false;
  const soll = Buffer.from(hash, 'base64');
  const ist = crypto.scryptSync(passwort, Buffer.from(salz, 'base64'), soll.length, { N: 2 ** Number(n), r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return crypto.timingSafeEqual(soll, ist);
}

// Too many wrong passwords from one address: wait a while (5 tries, then 1 minute, doubling up to an hour).
function bremse() {
  const fehl = new Map();
  return {
    gesperrt: (ip) => { const f = fehl.get(ip); return f && f.bis > Date.now() ? Math.ceil((f.bis - Date.now()) / 1000) : 0; },
    fehler: (ip) => {
      const f = fehl.get(ip) ?? { n: 0, bis: 0 };
      f.n++;
      if (f.n >= 5) f.bis = Date.now() + Math.min(3600_000, 60_000 * 2 ** (f.n - 5));
      fehl.set(ip, f);
    },
    erfolg: (ip) => fehl.delete(ip),
  };
}

const jsonOder = (t, ersatz) => { try { const v = JSON.parse(t ?? 'null'); return v && typeof v === 'object' && !Array.isArray(v) ? v : ersatz; } catch { return ersatz; } };
const ROLLEN = new Set(['voll', 'mitarbeiter', 'buchhaltung', 'hausmeister']);
const SCHRITTE = new Set(['passkey', 'mitteilungen', 'email', 'notfallcodes', 'rolle', 'weg']);
const BEREICHE = new Set(['dokumente', 'stammdaten', 'buchhaltung', 'abrechnung', 'verwaltung', 'kommunikation', 'projekte', 'finanzen', 'system']);

module.exports = function auth(rawDb) {
  const db = () => rawDb();
  const pruefePasswort = passwortPruefen;
  // A new password ends whatever else could set one: open link, code and request (F-047). The emergency codes stay.
  const PASSWORT_SETZEN = `UPDATE benutzer SET passwort_hash = ?, einladung_hash = NULL, einladung_bis = NULL, passwort_anfrage = NULL,
    code_hash = NULL, code_bis = NULL, code_versuche = 0 WHERE id = ?`;
  const notfallListe = (b) => { try { const l = JSON.parse(b.notfallcodes ?? '[]'); return Array.isArray(l) ? l : []; } catch { return []; } };
  const oeffentlich = (b) => b && { id: b.id, login: b.login, name: b.name, aktiv: !!b.aktiv, verwalter: !!b.verwalter, claude: !!b.claude_token_hash, erstellt: b.erstellt,
    eingeladen: b.passwort_hash === KEIN_PASSWORT, einladung_bis: b.einladung_bis ?? null, email: b.email ?? null, passwort_anfrage: b.passwort_anfrage ?? null, notfallcodes: notfallListe(b).length, erste_schritte: jsonOder(b.erste_schritte, {}),
    rolle: b.rolle ?? 'voll', bereiche: jsonOder(b.bereiche, {}), welten: b.welten === 'privat' || b.welten === 'weg' ? b.welten : null };
  const anzahl = () => db().prepare('SELECT count(*) AS n FROM benutzer').get().n;
  // At least one active Verwalter stays, else nobody could manage the users any more.
  const letzterVerwalter = (id) => !!db().prepare('SELECT verwalter FROM benutzer WHERE id = ? AND aktiv = 1').get(id)?.verwalter
    && db().prepare('SELECT count(*) AS n FROM benutzer WHERE verwalter = 1 AND aktiv = 1 AND id <> ?').get(id).n === 0;
  const pruefeEmail = (email) => {
    const e = String(email ?? '').trim();
    if (e && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new Error('Bitte eine gültige E-Mail-Adresse angeben.');
    return e || null;
  };
  const sauber = (bereiche) => {
    const b = bereiche && typeof bereiche === 'object' && !Array.isArray(bereiche) ? bereiche : {};
    const o = Object.fromEntries(Object.entries(b).filter(([k, v]) => BEREICHE.has(k) && typeof v === 'boolean'));
    return Object.keys(o).length ? JSON.stringify(o) : null;
  };
  const pruefeRolle = (rolle) => { if (!ROLLEN.has(rolle)) throw new Error('Unbekannte Rolle.'); };
  const pruefeWelt = (welten) => { if (welten !== null && welten !== 'privat' && welten !== 'weg') throw new Error('Welt ist „privat“, „weg“ oder beide.'); };
  const einladung = (id, stunden = EINLADUNG_TAGE * 24) => {
    const token = crypto.randomBytes(24).toString('base64url');
    const bis = new Date(Date.now() + stunden * 3600e3).toISOString();
    // A new link answers an open request for a new password.
    db().prepare('UPDATE benutzer SET einladung_hash = ?, einladung_bis = ?, passwort_anfrage = NULL WHERE id = ?').run(sha(token), bis, id);
    return { token, bis };
  };

  return {
    anzahl,
    benutzer: (id) => oeffentlich(db().prepare('SELECT * FROM benutzer WHERE id = ? AND aktiv = 1').get(id)),
    liste: () => db().prepare('SELECT * FROM benutzer ORDER BY name').all().map(oeffentlich),
    anlegen: ({ login, name, passwort }) => {
      if (!/^[a-z0-9._-]{2,40}$/i.test(login ?? '')) throw new Error('Der Login darf nur Buchstaben, Ziffern, Punkt, Minus und Unterstrich enthalten (2–40 Zeichen).');
      pruefePasswort(passwort, [login, name]);
      if (db().prepare('SELECT 1 FROM benutzer WHERE login = ?').get(login)) throw new Error('Diesen Login gibt es schon.');
      // The first user (who sets up the server) is the Verwalter.
      const r = db().prepare('INSERT INTO benutzer (login, name, passwort_hash, verwalter) VALUES (?, ?, ?, ?)').run(login, (name || login).trim(), hashen(passwort), anzahl() === 0 ? 1 : 0);
      return Number(r.lastInsertRowid);
    },
    aendern: (id, { name, passwort, aktiv, verwalter, rolle, bereiche, welten }) => {
      // Role, own switches and world (E-14); checked here so nothing odd lands in the table.
      if (rolle !== undefined) {
        pruefeRolle(rolle);
        db().prepare('UPDATE benutzer SET rolle = ? WHERE id = ?').run(rolle, id);
      }
      if (bereiche !== undefined) {
        db().prepare('UPDATE benutzer SET bereiche = ? WHERE id = ?').run(sauber(bereiche), id);
      }
      if (welten !== undefined) {
        pruefeWelt(welten);
        db().prepare('UPDATE benutzer SET welten = ? WHERE id = ?').run(welten, id);
      }
      if (verwalter !== undefined) {
        if (!verwalter && letzterVerwalter(id)) throw new Error('Mindestens ein aktiver Verwalter muss bleiben.');
        db().prepare('UPDATE benutzer SET verwalter = ? WHERE id = ?').run(verwalter ? 1 : 0, id);
      }
      if (passwort !== undefined) {
        const b = db().prepare('SELECT login, name FROM benutzer WHERE id = ?').get(id);
        pruefePasswort(passwort, [b?.login, b?.name]);
        // A password set by the Verwalter ends an open link and request like the user's own change does (F-047): an old
        // invitation or „Passwort vergessen?“ e-mail must not set another password afterwards.
        db().prepare(PASSWORT_SETZEN).run(hashen(passwort), id);
        db().prepare('DELETE FROM sitzungen WHERE benutzer_id = ?').run(id);
      }
      if (name !== undefined) db().prepare('UPDATE benutzer SET name = ? WHERE id = ?').run(String(name).trim(), id);
      if (aktiv !== undefined) {
        if (!aktiv && db().prepare('SELECT count(*) AS n FROM benutzer WHERE aktiv = 1 AND id <> ?').get(id).n === 0)
          throw new Error('Mindestens ein Benutzer muss aktiv bleiben.');
        if (!aktiv && letzterVerwalter(id)) throw new Error('Mindestens ein aktiver Verwalter muss bleiben.');
        db().prepare('UPDATE benutzer SET aktiv = ? WHERE id = ?').run(aktiv ? 1 : 0, id);
        if (!aktiv) db().prepare('DELETE FROM sitzungen WHERE benutzer_id = ?').run(id);
      }
    },
    // Changing one's own password needs the current one; the other sessions of the user end, this one stays.
    passwortAendern: (id, alt, neu, eigenesToken = null) => {
      const b = db().prepare('SELECT * FROM benutzer WHERE id = ? AND aktiv = 1').get(id);
      if (!b || !passt(String(alt ?? ''), b.passwort_hash)) throw new Error('Das bisherige Passwort stimmt nicht.');
      pruefePasswort(neu, [b.login, b.name]);
      if (passt(neu, b.passwort_hash)) throw new Error('Das neue Passwort ist dasselbe wie das bisherige.');
      db().prepare(PASSWORT_SETZEN).run(hashen(neu), id);
      db().prepare('DELETE FROM sitzungen WHERE benutzer_id = ? AND token_hash IS NOT ?').run(id, eigenesToken ? sha(String(eigenesToken)) : null);
    },
    // E-mail address for „Passwort vergessen?“ links; empty removes it.
    emailSetzen: (id, email) => {
      db().prepare('UPDATE benutzer SET email = ? WHERE id = ?').run(pruefeEmail(email), id);
    },
    // „Passwort vergessen?“: the active user of this login (or null), the request noted. With mitLink a two-hour link
    // for the e-mail; without, the Verwalter are told and send a link themselves.
    vergessen: (login, mitLink) => {
      const b = db().prepare('SELECT * FROM benutzer WHERE login = ? AND aktiv = 1').get(String(login ?? '').trim());
      if (!b) return null;
      if (mitLink && b.email) return { benutzer: oeffentlich(b), email: b.email, ...einladung(b.id, VERGESSEN_STUNDEN) };
      db().prepare('UPDATE benutzer SET passwort_anfrage = ? WHERE id = ?').run(jetzt(), b.id);
      return { benutzer: oeffentlich(b), email: b.email ?? null };
    },
    verwalterIds: () => db().prepare('SELECT id FROM benutzer WHERE verwalter = 1 AND aktiv = 1').all().map((x) => x.id),
    // Returns the user for a correct login and password, else null.
    anmelden: (login, passwort) => {
      const b = db().prepare('SELECT * FROM benutzer WHERE login = ? AND aktiv = 1').get(String(login ?? ''));
      if (!b) { hashen('gleich lange rechnen'); return null; }
      return passt(String(passwort ?? ''), b.passwort_hash) ? oeffentlich(b) : null;
    },
    sitzungAnlegen: (benutzerId, geraet) => {
      const token = crypto.randomBytes(32).toString('base64url');
      db().prepare('INSERT INTO sitzungen (token_hash, benutzer_id, erstellt, zuletzt, geraet) VALUES (?, ?, ?, ?, ?)').run(sha(token), benutzerId, jetzt(), jetzt(), geraet ?? null);
      return token;
    },
    sitzungBeenden: (token) => db().prepare('DELETE FROM sitzungen WHERE token_hash = ?').run(sha(String(token ?? ''))),
    // The user behind a session token (sliding expiry of 30 days), or null.
    sitzung: (token) => {
      if (!token) return null;
      const grenze = new Date(Date.now() - SITZUNG_TAGE * 864e5).toISOString();
      const s = db().prepare(`SELECT b.* FROM sitzungen s JOIN benutzer b ON b.id = s.benutzer_id WHERE s.token_hash = ? AND s.zuletzt >= ? AND b.aktiv = 1`).get(sha(token), grenze);
      if (!s) return null;
      db().prepare('UPDATE sitzungen SET zuletzt = ? WHERE token_hash = ?').run(jetzt(), sha(token));
      return oeffentlich(s);
    },
    // A new Claude token for a user (shown once); the old one stops working.
    claudeToken: (benutzerId) => {
      const token = `mh_${crypto.randomBytes(32).toString('base64url')}`;
      db().prepare('UPDATE benutzer SET claude_token_hash = ? WHERE id = ?').run(sha(token), benutzerId);
      return token;
    },
    claudeBenutzer: (token) => {
      if (!token) return null;
      return oeffentlich(db().prepare('SELECT * FROM benutzer WHERE claude_token_hash = ? AND aktiv = 1').get(sha(token)));
    },
    // A new calendar link for a user (shown once); the old one stops working.
    kalenderToken: (benutzerId) => {
      const token = crypto.randomBytes(24).toString('base64url');
      db().prepare('UPDATE benutzer SET kalender_token_hash = ? WHERE id = ?').run(sha(token), benutzerId);
      return token;
    },
    kalenderBenutzer: (token) => (token ? oeffentlich(db().prepare('SELECT * FROM benutzer WHERE kalender_token_hash = ? AND aktiv = 1').get(sha(String(token)))) : null),
    // Invites a new person: a user without password plus a one-time link, with e-mail, role, areas and world right away
    // (E-22). Everything is checked before the user is created. Returns { id, token, bis }.
    einladen: ({ login, name, email = null, rolle = 'voll', bereiche = null, welten = null }) => {
      if (!/^[a-z0-9._-]{2,40}$/i.test(login ?? '')) throw new Error('Der Benutzername darf nur Buchstaben, Ziffern, Punkt, Minus und Unterstrich enthalten (2–40 Zeichen).');
      if (db().prepare('SELECT 1 FROM benutzer WHERE login = ?').get(login)) throw new Error('Diesen Benutzernamen gibt es schon.');
      pruefeRolle(rolle); pruefeWelt(welten);
      const adresse = pruefeEmail(email);
      const id = Number(db().prepare('INSERT INTO benutzer (login, name, passwort_hash, email, rolle, bereiche, welten) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(login, (name || login).trim(), KEIN_PASSWORT, adresse, rolle, sauber(bereiche), welten).lastInsertRowid);
      return { id, ...einladung(id) };
    },
    // A new link for an existing user (lost invitation, forgotten password). The old link stops working.
    einladungErneuern: (id) => {
      if (!db().prepare('SELECT 1 FROM benutzer WHERE id = ?').get(id)) throw new Error('Benutzer nicht gefunden.');
      return einladung(id);
    },
    einladungPruefen: (token) => {
      const b = db().prepare('SELECT * FROM benutzer WHERE einladung_hash = ? AND einladung_bis >= ? AND aktiv = 1').get(sha(String(token ?? '')), jetzt());
      return b ? { login: b.login, name: b.name, neu: b.passwort_hash === KEIN_PASSWORT } : null;
    },
    // Sets the password with the link; the link is used up and other sessions of the user end. Returns the user.
    einladungEinloesen: (token, passwort) => {
      pruefePasswort(passwort);
      const b = db().prepare('SELECT * FROM benutzer WHERE einladung_hash = ? AND einladung_bis >= ? AND aktiv = 1').get(sha(String(token ?? '')), jetzt());
      if (b) pruefePasswort(passwort, [b.login, b.name]);
      if (!b) throw new Error('Diese Einladung ist abgelaufen oder wurde schon benutzt. Bitte eine neue anfordern.');
      db().prepare(PASSWORT_SETZEN).run(hashen(passwort), b.id);
      db().prepare('DELETE FROM sitzungen WHERE benutzer_id = ?').run(b.id);
      return oeffentlich(b);
    },
    // A short code with which the person sets a new password on the login page. It answers an open request and ends the
    // last link and code. Only its scrypt hash is kept: 40 bits are too few for a plain hash.
    zugangscode: (id) => {
      const b = db().prepare('SELECT * FROM benutzer WHERE id = ?').get(id);
      if (!b) throw new Error('Benutzer nicht gefunden.');
      if (!b.aktiv) throw new Error('Dieser Zugang ist gesperrt. Bitte zuerst entsperren.');
      const c = code(8), bis = new Date(Date.now() + CODE_STUNDEN * 3600e3).toISOString();
      db().prepare(`UPDATE benutzer SET code_hash = ?, code_bis = ?, code_versuche = 0, passwort_anfrage = NULL,
        einladung_hash = NULL, einladung_bis = NULL WHERE id = ?`).run(hashen(c), bis, id);
      return { login: b.login, code: gruppen(c), bis };
    },
    // A new set of emergency codes (shown once); the old set stops working. 80 bits each, so a plain hash is enough.
    notfallcodes: (id) => {
      const codes = Array.from({ length: NOTFALLCODES }, () => code(16));
      db().prepare('UPDATE benutzer SET notfallcodes = ? WHERE id = ?').run(JSON.stringify(codes.map(sha)), id);
      return { codes: codes.map(gruppen) };
    },
    // Sets a new password with login and code (from the Verwalter, or an emergency code). Wrong login, wrong and expired
    // code give the same answer after the same work. The password is checked last, so that a code survives a password
    // that is too short. Returns { benutzer, notfall, uebrig }.
    mitCodeSetzen: (login, eingabe, passwort) => {
      const b = db().prepare('SELECT * FROM benutzer WHERE lower(login) = lower(?) AND aktiv = 1').get(String(login ?? '').trim());
      const c = codeNormal(eingabe);
      const gueltig = !!b?.code_hash && b.code_bis >= jetzt() && b.code_versuche < CODE_VERSUCHE;
      const kurz = gueltig ? passt(c, b.code_hash) : (hashen(c), false);
      const liste = b ? notfallListe(b) : [];
      const notfall = !kurz && c.length === 16 && liste.includes(sha(c));
      if (!kurz && !notfall) {
        if (gueltig) db().prepare('UPDATE benutzer SET code_versuche = code_versuche + 1 WHERE id = ?').run(b.id);
        throw Object.assign(new Error('Benutzername oder Code stimmt nicht, oder der Code ist abgelaufen.'), { falscherCode: true });
      }
      pruefePasswort(passwort, [b.login, b.name]);
      const uebrig = notfall ? liste.filter((h) => h !== sha(c)) : liste;
      if (notfall) db().prepare('UPDATE benutzer SET notfallcodes = ? WHERE id = ?').run(JSON.stringify(uebrig), b.id);
      db().prepare(PASSWORT_SETZEN).run(hashen(passwort), b.id);
      db().prepare('DELETE FROM sitzungen WHERE benutzer_id = ?').run(b.id);
      return { benutzer: oeffentlich(b), notfall, uebrig: uebrig.length };
    },
    // First steps after an invitation: what the person ticked off by hand; „weg“ hides the list.
    schrittErledigt: (id, schritt, fertig) => {
      if (!SCHRITTE.has(schritt)) throw new Error('Unbekannter Schritt.');
      const stand = jsonOder(db().prepare('SELECT erste_schritte FROM benutzer WHERE id = ?').get(id)?.erste_schritte, {});
      if (fertig) stand[schritt] = true; else delete stand[schritt];
      db().prepare('UPDATE benutzer SET erste_schritte = ? WHERE id = ?').run(JSON.stringify(stand), id);
      return stand;
    },
    // Signed-in devices: an id (start of the token hash), user, device (browser) and last use. With a user id only theirs
    // (everyone but a Verwalter sees and ends only their own).
    sitzungen: (eigenesToken, nurBenutzer = null) => db().prepare(`SELECT substr(s.token_hash, 1, 16) AS id, s.token_hash = ?1 AS eigene, s.erstellt, s.zuletzt, s.geraet, b.name
        FROM sitzungen s JOIN benutzer b ON b.id = s.benutzer_id WHERE ?2 IS NULL OR s.benutzer_id = ?2 ORDER BY s.zuletzt DESC`)
      .all(sha(String(eigenesToken ?? '')), nurBenutzer).map((x) => ({ ...x, eigene: !!x.eigene })),
    sitzungBeendenId: (id, nurBenutzer = null) => db().prepare(`DELETE FROM sitzungen WHERE substr(token_hash, 1, 16) = ?1 AND (?2 IS NULL OR benutzer_id = ?2)`).run(String(id), nurBenutzer),
    bremse: bremse(),
  };
};
module.exports.sha = sha;
