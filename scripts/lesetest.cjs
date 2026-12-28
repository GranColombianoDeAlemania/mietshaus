// Reading of files that arrive in the inbox: scanned PDFs in the picture formats scanners write (JBIG2, fax, JPEG 2000)
// and office files. Everything here is made up. Run: ELECTRON_RUN_AS_NODE=1 npx electron scripts/lesetest.cjs
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { zip } = require('../electron/zip.cjs');
const { pdfLesen, pdfSeitenZeichnen } = require('../electron/pdf.cjs');

let gut = 0, schlecht = 0;
const pruefe = (name, ist, soll = true) => {
  if (JSON.stringify(ist) === JSON.stringify(soll)) gut++;
  else { schlecht++; console.log(`FALSCH ${name}: ${JSON.stringify(ist)} statt ${JSON.stringify(soll)}`); }
};

// 192 × 96 dots, white with a black box from (64, 32) to (128, 64), written line by line as a fax does (T.6).
const FAX = (() => {
  const leer = '1', erste = '001' + '11011' + '00110101' + '0000001111' + '0000110111' + '1', gleich = '111', letzte = '0001' + '1';
  const bits = leer.repeat(32) + erste + gleich.repeat(31) + letzte + leer.repeat(31) + '000000000001'.repeat(2);
  return Buffer.from(bits.padEnd(Math.ceil(bits.length / 8) * 8, '0').match(/.{8}/g).map((b) => parseInt(b, 2)));
})();
const JBIG2 = (() => {
  const zahl = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
  const abschnitt = (nr, art, daten) => Buffer.concat([zahl(nr), Buffer.from([art, 0, 1]), zahl(daten.length), daten]);
  const seite = Buffer.concat([zahl(192), zahl(96), zahl(0), zahl(0), Buffer.from([0, 0, 0])]);
  const bild = Buffer.concat([zahl(192), zahl(96), zahl(0), zahl(0), Buffer.from([0]), Buffer.from([1]), FAX]);
  return Buffer.concat([abschnitt(0, 48, seite), abschnitt(1, 38, bild)]);
})();
const JPX = Buffer.from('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', 'base64');

function pdf(bild, angaben) {
  const teile = [Buffer.from('%PDF-1.7\n')], orte = [];
  let laenge = teile[0].length;
  const obj = (kopf, strom) => {
    const nr = orte.length + 1;
    const b = Buffer.concat([Buffer.from(`${nr} 0 obj\n${kopf}\n`), ...(strom ? [Buffer.from('stream\n'), strom, Buffer.from('\nendstream\n')] : []), Buffer.from('endobj\n')]);
    orte.push(laenge); laenge += b.length; teile.push(b);
  };
  const inhalt = Buffer.from('q 192 0 0 96 0 0 cm /B Do Q');
  obj('<< /Type /Catalog /Pages 2 0 R >>');
  obj('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 192 96] /Contents 4 0 R /Resources << /XObject << /B 5 0 R >> >> >>');
  obj(`<< /Length ${inhalt.length} >>`, inhalt);
  obj(`<< /Type /XObject /Subtype /Image /Width 192 /Height 96 ${angaben} /Length ${bild.length} >>`, bild);
  teile.push(Buffer.from(`xref\n0 ${orte.length + 1}\n0000000000 65535 f \n${orte.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${orte.length + 1} /Root 1 0 R >>\nstartxref\n${laenge}\n%%EOF`));
  return Buffer.concat(teile);
}
const EINBIT = '/ColorSpace /DeviceGray /BitsPerComponent 1';
const SCANS = {
  JBIG2: pdf(JBIG2, `${EINBIT} /Filter /JBIG2Decode`),
  Fax: pdf(FAX, `${EINBIT} /Filter /CCITTFaxDecode /DecodeParms << /K -1 /Columns 192 /Rows 96 >>`),
  'JPEG 2000': pdf(JPX, '/Filter /JPXDecode'),
};
// Dark in the box, white beside it.
async function kasten(png) {
  const { createCanvas, loadImage } = require('@napi-rs/canvas');
  const b = await loadImage(png), c = createCanvas(b.width, b.height), g = c.getContext('2d');
  g.drawImage(b, 0, 0);
  const hell = (x, y) => g.getImageData(Math.round(b.width * x), Math.round(b.height * y), 1, 1).data[0] > 128;
  return [hell(0.5, 0.5), hell(0.1, 0.5), hell(0.5, 0.1)];
}

const absatz = (t) => `<w:p><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
const OFFICE = {
  'brief.docx': zip([{ name: 'word/document.xml', daten: `<w:document><w:body>${absatz('Mietvertrag &amp; Anlage')}<w:tbl><w:tr><w:tc>${absatz('Kaltmiete')}</w:tc><w:tc>${absatz('650,00 €')}</w:tc></w:tr></w:tbl></w:body></w:document>` }]),
  'brief.odt': zip([{ name: 'content.xml', daten: '<office:text><text:p>Garagenmietvertrag</text:p><text:p>Miete<text:tab/>50,00<text:s text:c="2"/>€</text:p></office:text>' }]),
  'liste.xlsx': zip([
    { name: 'xl/workbook.xml', daten: '<workbook><sheets><sheet name="Kosten 2025" sheetId="1" r:id="rId1"/></sheets></workbook>' },
    { name: 'xl/_rels/workbook.xml.rels', daten: '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>' },
    { name: 'xl/sharedStrings.xml', daten: '<sst><si><t>Grundsteuer</t></si><si><r><t>Müll</t></r><r><t>abfuhr</t></r></si></sst>' },
    { name: 'xl/styles.xml', daten: '<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>' },
    { name: 'xl/worksheets/sheet1.xml', daten: '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>271.01</v></c><c r="C1" s="1"><v>45658</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><f>1+1</f><v>98.5</v></c></row></sheetData></worksheet>' }]),
  'liste.ods': zip([{ name: 'content.xml', daten: '<table:table table:name="Zähler"><table:table-row><table:table-cell><text:p>Wasser</text:p></table:table-cell><table:table-cell table:number-columns-repeated="3"/><table:table-cell><text:p>123,4</text:p></table:table-cell></table:table-row></table:table>' }]),
  'notiz.rtf': Buffer.from("{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\f0 K\\'fcndigung\\par zum 31.03.2027 \\u8364? 5\\par}", 'latin1'),
};

(async () => {
  for (const [name, daten] of Object.entries(SCANS)) {
    pruefe(`${name}: Seite für die Texterkennung`, await kasten((await pdfLesen(daten)).seiten[0].bild), [false, true, true]);
    pruefe(`${name}: Seitenbild für Claude`, await kasten((await pdfSeitenZeichnen(daten, [1]))[0].bild), [false, true, true]);
  }
  // A font that hides which letters it draws: the text layer is nonsense, so the page is read like a scan (F-162).
  const cmap = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap 1 begincodespacerange <00> <FF> endcodespacerange 1 beginbfrange <41> <5A> <0001> endbfrange endcmap end end';
  const schrift = (karte) => {
    const q = 'BT /F 12 Tf 5 40 Td (ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEFGHIJKLMNOPQRSTUVWXYZ) Tj ET';
    const teile = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 96] /Contents 4 0 R /Resources << /Font << /F 5 0 R >> >> >>',
      `<< /Length ${q.length} >>\nstream\n${q}\nendstream`, `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica${karte ? ' /ToUnicode 6 0 R' : ''} >>`, `<< /Length ${cmap.length} >>\nstream\n${cmap}\nendstream`];
    return Buffer.from(`%PDF-1.7\n${teile.map((t, i) => `${i + 1} 0 obj\n${t}\nendobj\n`).join('')}trailer\n<< /Size 7 /Root 1 0 R >>\n%%EOF`);
  };
  pruefe('Lesbarer Text bleibt Text', !(await pdfLesen(schrift(false))).seiten[0].bild);
  pruefe('Wirrer Text wird wie ein Scan gelesen', !!(await pdfLesen(schrift(true))).seiten[0].bild);
  const { officeText, OFFICE: ENDUNGEN } = require('../electron/office.cjs');
  const lies = (n, d = OFFICE[n]) => officeText(d, path.extname(n));
  pruefe('Word', lies('brief.docx'), 'Mietvertrag & Anlage\nKaltmiete\t650,00 €');
  pruefe('LibreOffice Text', lies('brief.odt'), 'Garagenmietvertrag\nMiete\t50,00  €');
  pruefe('Excel mit Datum', lies('liste.xlsx'), 'Kosten 2025\nGrundsteuer\t271,01\t01.01.2025\nMüllabfuhr\t98,5');
  pruefe('LibreOffice Tabelle', lies('liste.ods'), 'Zähler\nWasser\t123,4');
  pruefe('RTF', lies('notiz.rtf'), 'Kündigung\nzum 31.03.2027 € 5');
  pruefe('Alle Endungen bekannt', ['.docx', '.xlsx', '.odt', '.ott', '.ods', '.sxw', '.rtf'].every((e) => ENDUNGEN.has(e)));
  const wirft = (f) => { try { f(); return null; } catch (e) { return e.message; } };
  pruefe('Kaputte Datei: klare Meldung', wirft(() => lies('kaputt.docx', Buffer.from('kein Archiv'))), 'Die Datei ist beschädigt oder mit einem Kennwort geschützt.');
  pruefe('Riesiger Inhalt wird abgelehnt', /zu groß/.test(wirft(() => lies('bombe.docx', zip([{ name: 'word/document.xml', daten: Buffer.alloc(80_000_000, 32) }]))) ?? ''));

  // The whole way: a file into the archive, read, searchable.
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'mietshaus-lesetest-'));
  try {
    const { open, api } = require('../electron/db.cjs');
    const raw = open(path.join(ordner, 't.sqlite')), db = api(raw);
    let fertig;
    const alleFertig = new Promise((ok) => { fertig = ok; });
    const analyse = require('../electron/analyse.cjs')({ db, dokumentOrdner: () => path.join(ordner, 'dok'), vorschauOrdner: () => path.join(ordner, 'vor'), onFertig: () => { if (!db.analyseAusstehend()) fertig(); } });
    const pfade = Object.entries(OFFICE).map(([n, d]) => { const p = path.join(ordner, n); fs.writeFileSync(p, d); return p; });
    const ids = analyse.importieren(pfade).map((x) => x.id);
    await alleFertig;
    pruefe('Word im Postfach gelesen', db.dokument(ids[0]).text.includes('Kaltmiete'));
    pruefe('Word findet die Suche', db.dokumentListe({ q: 'Garagenmietvertrag' }).length, 1);
    // Papers an older version could not read are read again after the update; what the user entered stays.
    raw.prepare(`UPDATE dokumente SET text = '', titel = 'Mein Titel', betrag_ct = 12345 WHERE id = ?`).run(ids[0]);
    raw.exec(`DELETE FROM einstellungen WHERE schluessel = 'lesestand'`);
    pruefe('Nachlesen nach dem Update', db.nachlesen(), 1);
    pruefe('Nur einmal', db.nachlesen(), 0);
    const zweite = new Promise((ok) => { fertig = ok; });
    await analyse.warteschlange(); await zweite;
    const d = db.dokument(ids[0]);
    pruefe('Danach mit Text, Handeingaben unverändert', [d.text.includes('Kaltmiete'), d.titel, d.betrag_ct], [true, 'Mein Titel', 12345]);
    // Second round (F-162): nonsense text anywhere, and papers already filed – of those only the text, no guessed values.
    const setzen = (id, w) => raw.prepare(`UPDATE dokumente SET ${Object.keys(w).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(w), id);
    setzen(ids[0], { status: 'abgelegt', text: '', typ: null, betrag_ct: null });
    setzen(ids[1], { datei: 'x.pdf', text: '\u0001\u0002\u0003\u0004abcdefghijklmnop' });
    raw.exec(`UPDATE einstellungen SET wert = '1' WHERE schluessel = 'lesestand'`);
    pruefe('Zweites Nachlesen: Abgelegtes und Wirres', db.nachlesen(), 2);
    db.analyseSpeichern(ids[0], 'Rechnung Nr. 5 vom 01.03.2026\nGesamtbetrag 119,00 €\nZauberwort', 1, false);
    const ab = db.dokument(ids[0]);
    pruefe('Abgelegtes: nur der Text ist neu', [ab.text.includes('Zauberwort'), ab.typ, ab.betrag_ct, ab.titel, ab.status, ab.analyse], [true, null, null, 'Mein Titel', 'abgelegt', 'fertig']);
    pruefe('… und die Suche findet ihn', db.dokumentListe({ q: 'Zauberwort' }).length, 1);
    db.analyseSpeichern(ids[0], 'Rechnung Nr. 5 vom 01.03.2026\nGesamtbetrag 119,00 €', 1, false);
    pruefe('Von Hand „Neu lesen“ füllt wie bisher', db.dokument(ids[0]).betrag_ct, 11900);
    await analyse.beenden(); raw.close();
  } finally { fs.rmSync(ordner, { recursive: true, force: true }); }
  console.log(`Lesetest: ${gut} Prüfungen richtig, ${schlecht} falsch.`);
  process.exit(schlecht ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
