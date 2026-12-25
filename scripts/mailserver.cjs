// Small mail servers for the tests, on 127.0.0.1 only: enough of IMAP and SMTP for the real libraries (imapflow, nodemailer).
const net = require('node:net');

// mails: [{ uid, envelope, struktur, teile: { '1': { mime, body } } }] – envelope and structure as the server would send them
function imapServer({ mails, passwort }) {
  return net.createServer((c) => {
    let puffer = '';
    c.on('error', () => {});
    c.write('* OK [CAPABILITY IMAP4rev1] Test bereit\r\n');
    c.on('data', (d) => {
      puffer += d.toString('latin1');
      for (let i; (i = puffer.indexOf('\r\n')) >= 0;) {
        const m = /^(\S+) (?:UID )?(\S+) ?(.*)$/.exec(puffer.slice(0, i));
        puffer = puffer.slice(i + 2);
        if (!m) continue;
        const [, marke, befehl, rest] = m;
        const fertig = (x = 'OK fertig') => c.write(`${marke} ${x}\r\n`);
        const inbox = /INBOX/i.test(rest);
        switch (befehl.toUpperCase()) {
          case 'CAPABILITY': c.write('* CAPABILITY IMAP4rev1\r\n'); fertig(); break;
          case 'LOGIN': fertig(rest.includes(passwort) ? undefined : 'NO [AUTHENTICATIONFAILED] Invalid credentials'); break;
          case 'LIST': case 'LSUB': c.write(/""\s*$/.test(rest) ? '* LIST (\\Noselect) "/" ""\r\n' : inbox || rest.includes('*') ? '* LIST () "/" "INBOX"\r\n' : ''); fertig(); break;
          case 'SELECT': case 'EXAMINE':
            if (!inbox) { fertig('NO [NONEXISTENT] Unknown Mailbox'); break; }
            c.write(`* FLAGS (\\Seen)\r\n* ${mails.length} EXISTS\r\n* 0 RECENT\r\n* OK [UIDVALIDITY 7] x\r\n* OK [UIDNEXT ${mails.at(-1).uid + 1}] x\r\n`);
            fertig('OK [READ-WRITE] ok'); break;
          case 'STATUS':
            if (!inbox) { fertig('NO [NONEXISTENT] Unknown Mailbox'); break; }
            c.write(`* STATUS "INBOX" (MESSAGES ${mails.length} UNSEEN ${mails.length})\r\n`); fertig(); break;
          case 'SEARCH': {
            // „n:*“ always contains the last message, also when its number is below n.
            const ab = Number(/UID (\d+):\*/.exec(rest)?.[1] ?? 0);
            c.write(`* SEARCH ${mails.map((x) => x.uid).filter((u) => u >= ab || u === mails.at(-1).uid).join(' ')}\r\n`); fertig(); break;
          }
          case 'FETCH': {
            const n = mails.findIndex((x) => x.uid === Number(rest.split(' ')[0]));
            if (n >= 0) {
              const mail = mails[n];
              c.write(`* ${n + 1} FETCH (UID ${mail.uid}${rest.includes('ENVELOPE') ? ` ENVELOPE ${mail.envelope}` : ''}${rest.includes('BODYSTRUCTURE') ? ` BODYSTRUCTURE ${mail.struktur}` : ''}`);
              for (const [, sek, von, lang] of rest.matchAll(/BODY(?:\.PEEK)?\[([^\]]*)\](?:<(\d+)\.(\d+)>)?/g)) {
                const teil = mail.teile[/^[\d.]*\d/.exec(sek)?.[0] ?? '1'];
                let x = Buffer.from(teil ? (/MIME|HEADER/.test(sek) ? teil.mime : teil.body) : '', 'latin1');
                if (von !== undefined) x = x.subarray(Number(von), Number(von) + Number(lang));
                c.write(` BODY[${sek}]${von !== undefined ? `<${von}>` : ''} {${x.length}}\r\n`); c.write(x);
              }
              c.write(')\r\n');
            }
            fertig(); break;
          }
          case 'LOGOUT': c.write('* BYE\r\n'); fertig(); c.end(); break;
          case 'NOOP': case 'CLOSE': case 'UNSELECT': fertig(); break;
          default: fertig('BAD unbekannt');
        }
      }
    });
  });
}

// antwort: { AUTH: '535 …', 'RCPT TO': '550 …' } answers of its own; empfangen collects the messages
function smtpServer({ antwort = {}, empfangen = [], faehig = [] } = {}) {
  return net.createServer((c) => {
    let puffer = '', daten = false;
    c.on('error', () => {});
    c.write('220 test ESMTP\r\n');
    c.on('data', (d) => {
      puffer += d.toString('utf8');
      if (daten) { if (puffer.includes('\r\n.\r\n')) { empfangen.push(puffer); puffer = ''; daten = false; c.write('250 OK\r\n'); } return; }
      for (let i; (i = puffer.indexOf('\r\n')) >= 0;) {
        const z = puffer.slice(0, i); puffer = puffer.slice(i + 2);
        const eigen = Object.entries(antwort).find(([k]) => z.toUpperCase().startsWith(k))?.[1];
        if (eigen) c.write(`${eigen}\r\n`);
        else if (/^EHLO/i.test(z)) c.write([...['test', ...faehig].map((x) => `250-${x}\r\n`), '250 OK\r\n'].join(''));
        else if (/^AUTH/i.test(z)) c.write('235 ok\r\n');
        else if (/^STARTTLS/i.test(z)) c.write('502 5.5.1 not supported\r\n');
        else if (/^DATA/i.test(z)) { daten = true; c.write('354 weiter\r\n'); }
        else if (/^QUIT/i.test(z)) c.end('221 bis bald\r\n');
        else c.write('250 OK\r\n');
      }
    });
  });
}

module.exports = { imapServer, smtpServer };
