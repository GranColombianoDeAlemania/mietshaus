// What went wrong with a mail server, in words that say what to do (F-143). The libraries answer „Command failed“ for a
// wrong password. e: error of imapflow or nodemailer; the server's own words follow in brackets, never the password.
function mailFehler(e, { host = '', ordner = '', wo = 'Dokumenteneingang' } = {}) {
  if (e?.mailFehler) return e;
  const roh = String(e?.message ?? e).trim();
  const antwort = e?.responseText ?? e?.response;
  const server = (typeof antwort === 'string' ? antwort : '').replace(/\s+/g, ' ').trim().replace(/^Error: Command failed$/, '').slice(0, 160);
  const text = (() => {
    if (e?.authenticationFailed || e?.code === 'EAUTH') return `Der Mailserver hat die Anmeldung abgelehnt. Bitte Benutzername und Passwort unter Einstellungen → ${wo} prüfen. Viele Anbieter verlangen ein eigenes App-Passwort.`;
    if (e?.serverResponseCode === 'NONEXISTENT' || /mailbox doesn.t exist|unknown mailbox/i.test(`${roh} ${server}`)) return `Den Ordner „${ordner}“ gibt es im Postfach nicht.`;
    if (e?.responseCode === 552 || /too large|exceeds.*size|size.*exceed/i.test(server)) return 'Die E-Mail ist dem Mailserver zu groß. Bitte weniger oder kleinere Anhänge senden.';
    if (e?.code === 'EENVELOPE' && /^MAIL/i.test(e.command ?? '')) return `Der Mailserver hat die Absenderadresse abgelehnt. Bitte den Absender unter Einstellungen → ${wo} prüfen: Meist muss er zum Benutzerkonto gehören.`;
    if (e?.code === 'EENVELOPE') return `Der Mailserver hat die Empfängeradresse abgelehnt${e.rejected?.length ? ` (${e.rejected.join(', ')})` : ''}. Die E-Mail wurde nicht gesendet.`;
    if (e?.code === 'ETLS') return `Der Mailserver „${host}“ hat die verschlüsselte Verbindung abgelehnt. Bitte Verschlüsselung und Port unter Einstellungen → ${wo} prüfen.`;
    if (/ENOTFOUND|EAI_AGAIN|EDNS/.test(`${e?.code} ${roh}`)) return `Der Mailserver „${host}“ wurde nicht gefunden. Bitte Schreibweise und Internetverbindung prüfen.`;
    if (/WRONG_VERSION_NUMBER|wrong version number|packet length too long/i.test(roh)) return `Verschlüsselung und Port passen beim Mailserver „${host}“ nicht zusammen. Bitte beides unter Einstellungen → ${wo} prüfen.`;
    if (/certificate|self.signed|CERT_/i.test(`${e?.code} ${roh}`)) return `Das Sicherheitszertifikat des Mailservers „${host}“ ist nicht gültig. Die Verbindung wurde abgebrochen.`;
    if (/ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|timed? ?out|CONNECT_TIMEOUT|Greeting never received/i.test(`${e?.code} ${roh}`)) return `Der Mailserver „${host}“ antwortet nicht. Bitte Server und Port prüfen.`;
    return null;
  })();
  if (!text) return roh === 'Command failed' && server ? Object.assign(new Error(`Der Mailserver meldet: ${server}`), { mailFehler: true, cause: e }) : e;
  return Object.assign(new Error(server ? `${text} Antwort des Servers: ${server}` : text), { mailFehler: true, cause: e });
}

module.exports = { mailFehler };
