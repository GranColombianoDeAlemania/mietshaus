// Text of office files without the program that made them: Word, Excel, LibreOffice/OpenOffice and RTF. The files are ZIP
// archives with XML inside; the old binary .doc and .xls are read by electron/altoffice.cjs.
const { unzip } = require('./zip.cjs');
const { ALT, istAlt, altWord, altExcel } = require('./altoffice.cjs');

const OFFICE = new Set(['.docx', '.docm', '.xlsx', '.xlsm', '.odt', '.ott', '.sxw', '.ods', '.sxc', '.rtf', ...ALT]);
const MAX_TEXT = 2_000_000;

const ZEICHEN = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const klar = (s) => s.replace(/&#x([0-9a-f]+);/gi, (g, n) => zeichen(parseInt(n, 16), g)).replace(/&#(\d+);/g, (g, n) => zeichen(+n, g)).replace(/&(\w+);/g, (g, n) => ZEICHEN[n] ?? g);
const zeichen = (n, sonst) => (n > 0 && n < 0x110000 ? String.fromCodePoint(n) : sonst);
const ohneTags = (x) => klar(x.replace(/<[^>]*>/g, ''));
const glatt = (t) => t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
const attribut = (tag, name) => { const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag); return m ? klar(m[1]) : null; };
const zahlDe = (s) => (/^-?\d+(\.\d+)?(E[+-]?\d+)?$/i.test(s) ? String(Math.round(Number(s) * 1e6) / 1e6).replace('.', ',') : s);

function word(datei) {
  return ['word/document.xml', 'word/footnotes.xml'].map((n) => datei(n)).filter(Boolean).map((x) => ohneTags(x.replace(/>\s+</g, '><')
    .replace(/<w:(delText|instrText)\b[^>]*>[\s\S]*?<\/w:\1>/g, '')
    // A cell's paragraphs stay on the line of its row.
    .replace(/<w:tc\b[\s\S]*?<\/w:tc>/g, (z) => `${z.replace(/<\/w:p><\/w:tc>$/, '').replace(/<\/w:p>/g, ' ')}\t`)
    .replace(/<w:tab\/>/g, '\t').replace(/<w:(br|cr)\b[^>]*>|<\/w:(p|tr)>/g, '\n'))).join('\n');
}

function libre(datei) {
  const x = (datei('content.xml') ?? '').replace(/<office:(annotation|automatic-styles|font-face-decls)\b[\s\S]*?<\/office:\1>/g, '');
  return ohneTags(x.replace(/<table:table\s[^>]*>/g, (t) => (/\btable:name=/.test(t) && !x.includes('<office:text') ? `${attribut(t, 'table:name')}\n` : ''))
    .replace(/<(table:(?:covered-)?table-cell)\b[^>]*>([\s\S]*?)<\/\1>/g, (_, __, z) => `${z.replace(/<\/text:p>\s*(?=<text:p)/g, ' ').replace(/<\/text:p>/g, '')}\t`)
    .replace(/<text:tab\s*\/>/g, '\t').replace(/<text:s\b([^>]*)\/>/g, (_, a) => ' '.repeat(Math.min(200, Number(attribut(a, 'text:c')) || 1)))
    .replace(/<text:line-break\s*\/>|<\/(text:p|text:h|table:table-row)>/g, '\n'));
}

// An amount is stored without its cents (1190) and shown with them (1.190,00 €): that, too, is the cell's format (F-166).
const GELD_FEST = new Set([2, 4, 5, 6, 7, 8, 39, 40, 41, 42, 43, 44]), EURO_FEST = new Set([5, 6, 7, 8, 42, 44]);
function zahlArt(n, code = '') {
  const c = code.split(';')[0], euro = EURO_FEST.has(n) || /€|EUR/.test(c), blank = c.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
  return n === 9 || n === 10 || /%/.test(blank) ? 'prozent' : euro ? 'euro' : GELD_FEST.has(n) || /0\.00(?!0)/.test(blank) ? 'geld' : null;
}
const zahlWie = (v, art) => (!art || !Number.isFinite(Number(v)) ? zahlDe(v) : art === 'prozent' ? `${zahlDe(String(Number(v) * 100))} %` : `${Number(v).toFixed(2).replace('.', ',')}${art === 'euro' ? ' €' : ''}`);

// Excel stores days as numbers; whether a cell shows a date is a matter of its format.
const DATUM_FEST = (n) => (n >= 14 && n <= 17) || n === 22;
const zellArt = (n, code) => (DATUM_FEST(n) || /[dyj]/i.test((code ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')) ? 'datum' : zahlArt(n, code));
const tag = (n, ab1904) => new Date(Date.UTC(ab1904 ? 1904 : 1899, ab1904 ? 0 : 11, ab1904 ? 1 : 30) + Math.floor(n) * 864e5).toISOString().slice(0, 10).split('-').reverse().join('.');
const zelle = (v, art, ab1904) => (art !== 'datum' ? zahlWie(v, art) : Number(v) > 0 && Number(v) < 2_900_000 ? tag(Number(v), ab1904) : zahlDe(v));
const blattText = (name, reihen) => { const r = reihen.map((z) => z.filter((x) => x.trim()).join('\t')).filter(Boolean); return r.length ? [name, ...r].join('\n') : ''; };
const blaetterText = (b) => b.map(([name, reihen]) => blattText(name, reihen)).filter(Boolean).join('\n\n');
function excel(datei) {
  const texte = [...(datei('xl/sharedStrings.xml') ?? '').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)]
    .map((m) => [...m[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => klar(t[1])).join(''));
  const stil = datei('xl/styles.xml') ?? '';
  const eigene = new Map([...stil.matchAll(/<numFmt\s[^>]*>/g)].map((m) => [Number(attribut(m[0], 'numFmtId')), attribut(m[0], 'formatCode') ?? '']));
  const formate = [...(/<cellXfs\b[\s\S]*?<\/cellXfs>/.exec(stil)?.[0] ?? '').matchAll(/<xf\s[^>]*>/g)].map((m) => {
    const n = Number(attribut(m[0], 'numFmtId'));
    return zellArt(n, eigene.get(n));
  });
  const buch = datei('xl/workbook.xml') ?? '', ab1904 = /date1904="(1|true)"/.test(buch);
  const ziele = new Map([...(datei('xl/_rels/workbook.xml.rels') ?? '').matchAll(/<Relationship\s[^>]*>/g)].map((m) => [attribut(m[0], 'Id'), attribut(m[0], 'Target')]));
  return blaetterText([...buch.matchAll(/<sheet\s[^>]*>/g)].map((m) => {
    const ziel = ziele.get(attribut(m[0], 'r:id')) ?? '';
    const blatt = datei(ziel.startsWith('/') ? ziel.slice(1) : `xl/${ziel}`) ?? '';
    const reihen = [...blatt.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map((r) => [...r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map(([, a, z = '']) => {
      const art = attribut(a, 't'), v = klar(/<v\b[^>]*>([\s\S]*?)<\/v>/.exec(z)?.[1] ?? '');
      if (art === 's') return texte[Number(v)] ?? '';
      if (art === 'inlineStr') return ohneTags(z);
      if (art === 'b') return v === '1' ? 'ja' : 'nein';
      if (!v || art === 'str' || art === 'e' || art === 'd') return v;
      return zelle(v, formate[Number(attribut(a, 's') ?? 0)], ab1904);
    }));
    return [attribut(m[0], 'name'), reihen];
  }));
}

function rtf(daten) {
  const cp1252 = new TextDecoder('windows-1252');
  let aus = '', tief = 0, stumm = null, ersatz = 0;
  for (const m of daten.toString('latin1').matchAll(/\\'([0-9a-f]{2})|\\([a-z]+)(-?\d+)? ?|\\([^a-z])|([{}])|[\r\n]+|([^\\{}\r\n]+)/gi)) {
    const [, hex, wort, zahl, sonder, klammer, text] = m;
    if (klammer === '{') { tief++; continue; }
    if (klammer === '}') { tief--; if (stumm != null && tief < stumm) stumm = null; continue; }
    // Groups that are not part of the text: fonts, colours, pictures and everything marked as optional.
    if (stumm == null && (sonder === '*' || /^(fonttbl|colortbl|stylesheet|info|pict|header|footer|generator|themedata)$/.test(wort ?? ''))) stumm = tief;
    if (stumm != null) continue;
    if (wort === 'u') { aus += String.fromCharCode((Number(zahl) + 65536) % 65536); ersatz = 1; continue; }
    if (hex) { if (ersatz) ersatz = 0; else aus += cp1252.decode(Buffer.from(hex, 'hex')); continue; }
    if (text) { aus += cp1252.decode(Buffer.from(ersatz ? text.slice(1) : text, 'latin1')); ersatz = 0; continue; }
    if (wort === 'par' || wort === 'line' || wort === 'row') aus += '\n';
    else if (wort === 'tab' || wort === 'cell') aus += '\t';
    else if (sonder && /[\\{}]/.test(sonder)) aus += sonder;
    else if (sonder === '~') aus += ' ';
  }
  return aus;
}

function officeText(daten, ext) {
  let text;
  // What is inside counts, not the name: programs also save RTF as .doc.
  if (istAlt(daten)) {
    if (!ALT.has(ext)) throw new Error('Die Datei ist mit einem Kennwort geschützt.');
    text = ext === '.doc' ? altWord(daten) : blaetterText(altExcel(daten, (v, n, code, ab1904) => zelle(String(v), zellArt(n, code), ab1904)));
  } else if (ext === '.rtf' || daten.subarray(0, 5).toString('latin1') === '{\\rtf') text = rtf(daten);
  else {
    const datei = unzip(daten);
    text = /^\.doc/.test(ext) ? word(datei) : /^\.xls/.test(ext) ? excel(datei) : libre(datei);
  }
  return glatt(text).slice(0, MAX_TEXT);
}

module.exports = { OFFICE, officeText };
