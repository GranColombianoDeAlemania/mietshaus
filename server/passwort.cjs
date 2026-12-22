// Rules for new passwords (NIST SP 800-63B: length and a blocklist, no rules about digits or symbols; E-22) and the codes
// that let somebody back in: a short one from the Verwalter and the emergency codes of one's own.
const crypto = require('node:crypto');

const MIN_ZEICHEN = 12;

// Words that make a password easy to guess when nothing but digits and symbols is added to them.
const HAEUFIG = new Set(['passwort', 'password', 'passwortpasswort', 'passwordpassword', 'meinpasswort', 'meinpasswortist', 'daspasswort', 'neuespasswort', 'geheim', 'geheimgeheim', 'geheimespasswort',
  'mietshaus', 'mietshausmietshaus', 'hausverwaltung', 'hausverwalter', 'verwaltung', 'verwalter', 'vermieter', 'willkommen', 'willkommenzuhause', 'welcome', 'hallo', 'hallohallo', 'hallowelt', 'administrator', 'admin', 'adminadmin',
  'qwertz', 'qwertzuiop', 'qwertzuiopasdfghjkl', 'qwertzqwertz', 'qwerty', 'qwertyuiop', 'qwertyqwerty', 'asdfghjkl', 'yxcvbnm', 'iloveyou', 'ichliebedich', 'ichliebedichsehr', 'schatz', 'schatzschatz', 'sommer', 'winter', 'fruehling', 'frühling', 'herbst',
  'letmein', 'changeme', 'changemechangeme', 'letmeinletmein', 'fussball', 'fußball', 'abcdefghijkl', 'deutschland', 'sonnenschein', 'sunshine', 'football', 'baseball', 'superman', 'princess', 'prinzessin']);
const REIHEN = ['0123456789012345678901234567890', 'abcdefghijklmnopqrstuvwxyz', 'qwertzuiopasdfghjklyxcvbnm', 'qwertyuiopasdfghjklzxcvbnm'];
const reihe = (p) => REIHEN.some((r) => r.includes(p) || [...r].reverse().join('').includes(p));
// „abcabcabcabc“, „aaaaaaaaaaaa“: one short piece repeated.
const wiederholt = (p) => { for (let n = 1; n <= 4; n++) if (p.length > n && p.slice(0, n).repeat(Math.ceil(p.length / n)).slice(0, p.length) === p) return true; return false; };

// Throws with a sentence for the user when a new password does not do. eigenes: login and name of the person.
function passwortPruefen(p, eigenes = []) {
  if (typeof p !== 'string' || [...p].length < MIN_ZEICHEN) throw new Error(`Das Passwort braucht mindestens ${MIN_ZEICHEN} Zeichen. Tipp: mehrere Wörter hintereinander.`);
  const klein = p.toLowerCase();
  const kern = klein.replace(/^[^a-zäöüß]+|[^a-zäöüß]+$/g, '');
  const namen = eigenes.flatMap((x) => String(x ?? '').toLowerCase().split(/\s+/).concat(String(x ?? '').toLowerCase().replace(/\s+/g, ''))).filter((x) => x.length > 1);
  if (HAEUFIG.has(kern) || namen.includes(kern) || namen.includes(klein) || reihe(klein) || (kern && kern.length >= 6 && reihe(kern)) || wiederholt(klein))
    throw new Error('Dieses Passwort ist leicht zu erraten. Nimm lieber mehrere Wörter, die nicht zusammengehören.');
}

// Letters and digits nobody mixes up (Crockford's Base32: no I, L, O, U).
const ZEICHEN = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const code = (n) => Array.from({ length: n }, () => ZEICHEN[crypto.randomInt(32)]).join('');
const gruppen = (c) => c.match(/.{1,4}/g).join('-');
// As typed: any case, spaces and dashes anywhere, O for 0, I or L for 1.
const codeNormal = (c) => String(c ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');

module.exports = { MIN_ZEICHEN, passwortPruefen, code, gruppen, codeNormal };
