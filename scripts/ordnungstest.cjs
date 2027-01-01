// Filing: how many of the invented papers get the right kind and the right house, after others were filed (E-44).
// ELECTRON_RUN_AS_NODE=1 npx electron scripts/ordnungstest.cjs
require('./uhr.cjs');
const { open, api } = require('../electron/db.cjs');
let gut = 0, schlecht = 0;
const pruefe = (name, ok, dazu = '') => { if (ok) gut++; else { schlecht++; console.log(`FALSCH ${name} ${dazu}`); } };
let saat = 11;
const z = () => (saat = (saat * 16807) % 2147483647) / 2147483647;
const eins = (l) => l[Math.floor(z() * l.length)];
const zahl = (n) => String(Math.floor(z() * 9 * 10 ** (n - 1)) + 10 ** (n - 1));
const euro = () => `${Math.floor(z() * 900) + 20},${String(Math.floor(z() * 100)).padStart(2, '0')}`;
const tag = () => `${String(1 + Math.floor(z() * 27)).padStart(2, '0')}.0${1 + Math.floor(z() * 9)}.202${3 + Math.floor(z() * 3)}`;

const raw = open(':memory:'), t = api(raw);
raw.prepare(`INSERT INTO einstellungen (schluessel, wert) VALUES ('verwalter_name', 'Vera Inhaberin') ON CONFLICT (schluessel) DO UPDATE SET wert = excluded.wert`).run();
const haus = ['Eichenhof 15', 'Lindenallee 24a', 'Ahornweg 7', 'Birkenstraße 11'].map((s, i) => ({ s, id: t.neuesObjekt({ bezeichnung: s, art: 'miete', strasse: s, plz: `1010${i}`, ort: 'Musterstadt' }) }));
for (const h of haus) h.id = h.id?.id ?? h.id;
const konto = haus.map(() => ({ strom: `20${zahl(8)}`, wasser: `WZ${zahl(8)}`, police: `GEB${zahl(7)}`, steuer: `51${zahl(8)}`, darlehen: `60${zahl(8)}` }));
const an = 'Vera Inhaberin\nEichenhof 15\n10100 Musterstadt';
// Kinds of paper as they come: headings that say little, the owner's address on top, the house only as a number or beside.
const arten = [
  ['Abrechnung', (h, k) => `Stadtwerke Musterstadt\n${an}\nIhre Jahresverbrauchsabrechnung Strom\nVertragskonto ${k.strom}\nVerbrauch ${zahl(4)} kWh Arbeitspreis Grundpreis Abschlag neu ${euro()} €\nRechnungsbetrag ${euro()} €\nvom ${tag()}`],
  ['Versicherung', (h, k) => `Muster Assekuranz AG\n${an}\nNachtrag zur Wohngebäudeversicherung\nPolice ${k.police}\nSturm Hagel Leitungswasser Feuer gleitender Neuwert Selbstbeteiligung\nIhre neue Beitragsrechnung ${euro()} EUR ab ${tag()}`],
  ['Bescheid', (h, k) => `Stadt Musterstadt Steueramt\n${an}\nFestsetzung der Grundbesitzabgaben\nKassenzeichen ${k.steuer}\nMessbetrag Hebesatz Straßenreinigung Niederschlagswasser Müllabfuhr\nzu zahlen ${euro()} € bis ${tag()}`],
  ['Vertrag', (h, k) => `Musterbank eG\n${an}\nJahreskontoauszug und Zinsbescheinigung zu Ihrer Baufinanzierung\nDarlehensnummer ${k.darlehen}\nSollzinssatz Tilgung Restschuld Zinsbindung Annuität ${euro()} EUR Stand ${tag()}`],
  ['Rechnung', (h) => `Heizungsbau ${eins(['Flamme', 'Kessel', 'Wärme'])} GmbH\n${an}\nWartung der Gastherme, Brennerdüse gereinigt, Abgasmessung\nMonteurstunden Anfahrt Kleinmaterial\nLeistungsort: ${h.s}\nGesamtbetrag ${euro()} € vom ${tag()}`],
  ['Rechnung', (h) => `Dachdeckerei ${eins(['Giebel', 'First', 'Traufe'])}\n${an}\nReparatur Dachrinne, Ziegel ersetzt laut unserem Angebot vom ${tag()}\nBauvorhaben ${h.s}\nGesellenstunden Material Entsorgung\nGesamtbetrag ${euro()} €`],
  ['Angebot', (h) => `Malerbetrieb ${eins(['Pinsel', 'Farbe', 'Rolle'])}\n${an}\nGern bieten wir Ihnen freibleibend an: Treppenhaus streichen, Untergrund spachteln, Latexfarbe\nObjekt: ${h.s}\nBindefrist bis ${tag()} Einheitspreis Menge Position\nSumme ${euro()} € zahlbar nach Rechnung`],
  ['Protokoll', (h) => `Übergabe der Wohnung\nMietobjekt: ${h.s}, ${eins(['EG links', '1. OG rechts', 'Dachgeschoss'])}\nVermieterin: Vera Inhaberin, Eichenhof 15\nZählerstände Strom Wasser abgelesen, Schlüssel ausgehändigt, Wände Böden Fenster ohne Mängel\n${tag()} Unterschrift`],
];
const papier = (i) => { const h = Math.floor(z() * haus.length), [typ, f] = arten[i % arten.length]; return { typ, objekt_id: haus[h].id, text: f(haus[h], konto[h]) }; };
const lies = (p) => { const { id } = t.dokumentNeu({ titel: 'Scan', name: `scan${zahl(6)}.pdf`, datei: `${zahl(9)}.pdf`, groesse: 1 }); t.analyseSpeichern(id, p.text, 1, true); return { id, d: t.dokument(id) }; };
const messen = (n) => { let typ = 0, ort = 0, falsch = 0; for (let i = 0; i < n; i++) { const p = papier(i), { id, d } = lies(p); if (d.typ === p.typ) typ++; if (d.objekt_id === p.objekt_id) ort++; else if (d.objekt_id != null) falsch++; t.dokumentLoeschen([id]); } return { typ: typ / n, haus: ort / n, falsch: falsch / n }; };
const p100 = (x) => `${Math.round(x * 100)} %`, zeile = (x) => `Art ${p100(x.typ)}, Haus ${p100(x.haus)}, falsches Haus ${p100(x.falsch)}`;

const ohne = messen(64);
for (let i = 0; i < 160; i++) { const p = papier(i), { id } = lies(p); t.stapelAblegen([id], { typ: p.typ, objekt_id: p.objekt_id }, true); }
const t0 = Date.now(), mit = messen(64), ms = Math.round((Date.now() - t0) / 64);
console.log(`Ohne Ablagen: ${zeile(ohne)}\nNach 160 Ablagen: ${zeile(mit)} (${ms} ms je Unterlage)`);
pruefe('Art nach dem Lernen', mit.typ >= 0.95, p100(mit.typ));
pruefe('Haus nach dem Lernen', mit.haus >= 0.9, p100(mit.haus));
pruefe('Kaum ein falsches Haus', mit.falsch <= 0.02, p100(mit.falsch));
pruefe('Auch ohne Ablagen kein Haus aus der Anschrift der Eigentümerin', ohne.falsch <= 0.05, p100(ohne.falsch));

// What it must not do.
const fremd = lies({ text: 'Einladung zum Sommerfest des Schützenvereins\nWir freuen uns auf Kuchen, Musik und gute Laune.\nBeginn um 15 Uhr auf der Festwiese.' }).d;
pruefe('Unbekanntes bleibt offen', fremd.typ == null && fremd.objekt_id == null, `${fremd.typ} ${fremd.objekt_id}`);
const { id: hand } = t.dokumentNeu({ titel: 'x', name: 'x.pdf', datei: 'hand.pdf', groesse: 1, typ: 'Schriftverkehr', objekt_id: haus[2].id });
t.analyseSpeichern(hand, arten[0][1](haus[1], konto[1]), 1, true);
pruefe('Handeingaben bleiben', t.dokument(hand).typ === 'Schriftverkehr' && t.dokument(hand).objekt_id === haus[2].id);
const neu = lies({ text: arten[0][1](haus[1], konto[1]) });
const g = t.dokumentFundstellen(neu.id);
pruefe('Der Grund steht dabei', /Unterlage/.test(g?.objekt_id?.grund ?? '') && g.objekt_id.sicher === false, JSON.stringify(g?.objekt_id));
const q = t.einordnungGuete?.();
pruefe('Selbstprüfung an den eigenen Ablagen', q?.anzahl === 150 && q.gelernt.typ >= 140 && q.gelernt.haus > q.regeln.haus && q.gelernt.falsches_haus <= 3, JSON.stringify(q));

// Workflows: which running task or project a paper belongs to, and what comes next (E-44).
{
  const whg = t.save('einheiten', { objekt_id: haus[1].id, nr: 1, bezeichnung: 'EG links' }), whg2 = t.save('einheiten', { objekt_id: haus[1].id, nr: 2, bezeichnung: '1. OG rechts' });
  const mieter = t.save('personen', { vorname: 'Mia', nachname: 'Beispielfrau' });
  t.save('mietverhaeltnisse', { einheit_id: whg, person_id: mieter, beginn: '2020-01-01', kaltmiete_ct: 60000 });
  const neuV = (titel, x = {}) => t.save('vorgaenge', { titel, objekt_id: haus[1].id, kategorie: 'Schaden / Reparatur', status: 'offen', prioritaet: 2, ...x });
  const heizung = neuV('Heizung wird nicht warm', { einheit_id: whg, person_id: mieter }), dach = neuV('Dachrinne undicht'), zaun = neuV('Gartenzaun streichen', { objekt_id: haus[2].id });
  const alt = neuV('Heizung entlüften', { status: 'erledigt' });
  t.schadenPosten?.(heizung, { art: 'auftrag', firma: 'Kesselbau Nord GmbH', betrag_ct: 41650 });
  if (!raw.prepare('SELECT 1 FROM vorgangsposten').get()) raw.prepare("INSERT INTO vorgangsposten (vorgang_id, art, datum, status, firma, titel, betrag_ct) VALUES (?, 'auftrag', '2026-12-01', 'offen', 'Kesselbau Nord GmbH', 'Pumpe tauschen', 41650)").run(heizung);
  const bad = t.save('projekte', { titel: 'Badsanierung Dachgeschoss', objekt_id: haus[3].id, status: 'laufend' });
  raw.prepare("INSERT INTO projektposten (projekt_id, art, datum, firma, titel, betrag_ct, status) VALUES (?, 'angebot', '2026-01-10', 'Fliesen Muster GmbH', 'Fliesenarbeiten', 480000, 'offen')").run(bad);
  const doc = (typ, x, text) => { const { id } = t.dokumentNeu({ titel: 'Scan', name: 's.pdf', datei: `${zahl(9)}.pdf`, groesse: 1 }); t.analyseSpeichern(id, text, 1, true); t.dokumentSpeichern({ id, typ, objekt_id: null, einheit_id: null, person_id: null, ...x }); return id; };
  const zu = (id) => (t.dokumentSchritte(id)?.laufend ?? []).map((l) => `${l.art}${l.id}`);
  const faelle = [
    ['Rechnung der beauftragten Firma', doc('Rechnung', { objekt_id: haus[1].id, absender: 'Kesselbau Nord GmbH', betrag_ct: 41650 }, 'Kesselbau Nord GmbH\nUmwälzpumpe getauscht\nGesamtbetrag 416,50 €'), [`vorgang${heizung}`]],
    ['dieselbe Firma, Haus noch offen', doc('Rechnung', { absender: 'Kesselbau Nord GmbH' }, 'Kesselbau Nord GmbH\nMonteurstunden und Kleinteile berechnet'), [`vorgang${heizung}`]],
    ['Brief der Mieterin zum selben Mangel', doc('Mängelanzeige', { objekt_id: haus[1].id, einheit_id: whg, person_id: mieter }, 'Mia Beispielfrau\ndie Heizung in meiner Wohnung ist immer noch kalt.'), [`vorgang${heizung}`]],
    ['Brief der Mieterin zu etwas anderem', doc('Anfrage', { objekt_id: haus[1].id, einheit_id: whg, person_id: mieter }, 'Mia Beispielfrau\ndarf ich einen Hund halten? Ich freue mich auf Ihre Antwort.'), []],
    ['Angebot zum Projekt', doc('Angebot', { objekt_id: haus[3].id, absender: 'Fliesen Muster GmbH' }, 'Fliesen Muster GmbH\nNachtrag Bodenfliesen\nSumme 900,00 €'), [`projekt${bad}`]],
    ['Fremde Firma, gleiches Haus', doc('Rechnung', { objekt_id: haus[1].id, absender: 'Stadtwerke Musterstadt' }, 'Stadtwerke Musterstadt\nAbschlag Strom Allgemein 88,00 €'), []],
    ['Beauftragte Firma, aber anderes Haus', doc('Rechnung', { objekt_id: haus[2].id, absender: 'Kesselbau Nord GmbH' }, 'Kesselbau Nord GmbH\nThermostat ersetzt 60,00 €'), []],
    ['Andere Wohnung, gleiches Thema', doc('Mängelanzeige', { objekt_id: haus[1].id, einheit_id: whg2 }, 'die Heizung ist kalt'), []],
  ];
  for (const [name, id, soll] of faelle) pruefe(`Ablauf: ${name}`, JSON.stringify(zu(id)) === JSON.stringify(soll), `${zu(id)} statt ${soll}`);
  const erste = t.dokumentSchritte(faelle[1][1])?.laufend?.[0];
  pruefe('Ablauf: mit Grund und Haus des Vorgangs', /Kesselbau Nord/.test(erste?.grund ?? '') && erste.objekt_id === haus[1].id, JSON.stringify(erste));
  pruefe('Ablauf: nichts von selbst zugeordnet', faelle.every(([, id]) => t.dokument(id).vorgang_id == null && t.dokument(id).projekt_id == null));
  t.dokumentSpeichern({ id: faelle[0][1], vorgang_id: heizung });
  pruefe('Ablauf: schon zugeordnet, kein Vorschlag mehr', zu(faelle[0][1]).length === 0);
  const ziel = (typ, text = 'Unterlage ohne weitere Angaben', x = { objekt_id: haus[1].id }) => t.dokumentSchritte(doc(typ, x, text))?.weiter?.seite ?? null;
  const ziele = [ziel('Zählerablesung'), ziel('Versicherung'), ziel('Mietvertrag'), ziel('Protokoll', 'Übergabeprotokoll der Wohnung, Zählerstände und Schlüssel'), ziel('Vertrag', 'Darlehensvertrag mit Zinsbindung und Tilgung'), ziel('Zählerablesung', 'Unterlage', {}), ziel('Sonstiges')];
  pruefe('Ablauf: nächste Seite je Art, nur mit Haus', JSON.stringify(ziele) === JSON.stringify(['zaehler', 'versicherungen', 'vertraege', 'uebergabe', 'darlehen', null, null]), JSON.stringify(ziele));
}

// Filed in the wrong place (E-45): found among the right ones, with a reason, and never moved by itself.
{
  const pruefen = () => { const alle = []; let nach = 0; for (;;) { const r = t.ablagePruefen?.(nach, 25); if (!r) break; alle.push(...r.zeilen); if (!r.weiter) break; nach = r.weiter; } return alle; };
  const vorher = pruefen();
  pruefe('Ablage: richtig Abgelegtes wird kaum beanstandet', !!t.ablagePruefen && vorher.length <= 2, `${vorher.length} Fehlalarme`);
  const falsch = [];
  for (let i = 0; i < 10; i++) {
    const p = papier(i % 8), { id } = lies(p), h = haus.findIndex((x) => x.id === p.objekt_id), daneben = haus[(h + 1) % haus.length].id;
    t.stapelAblegen([id], { typ: p.typ, objekt_id: daneben }, true); falsch.push({ id, richtig: p.objekt_id, daneben });
  }
  const da = pruefen(), treffer = falsch.filter((x) => da.find((z) => z.id === x.id)?.vorschlag.objekt_id === x.richtig);
  console.log(`Falsch abgelegt: ${treffer.length} von ${falsch.length} gefunden, ${da.filter((z) => !falsch.some((x) => x.id === z.id)).length} Fehlalarme`);
  pruefe('Ablage: falsches Haus gefunden', treffer.length >= 9, treffer.length);
  pruefe('Ablage: jede Zeile mit Grund', da.length > 0 && da.every((z) => z.grund.length > 10));
  pruefe('Ablage: nichts von selbst verschoben', falsch.every((x) => t.dokument(x.id).objekt_id === x.daneben));
  const eine = treffer[0]?.id;
  if (eine) t.ablageStimmt(eine);
  pruefe('Ablage: „Stimmt so“ bleibt gemerkt', !!eine && !pruefen().some((z) => z.id === eine));
  if (eine) t.dokumentSpeichern({ id: eine, objekt_id: haus.find((h) => ![treffer[0].richtig, treffer[0].daneben].includes(h.id)).id });
  pruefe('Ablage: nach einer Änderung wird neu geprüft', !!eine && pruefen().some((z) => z.id === eine));
}
// Titles that say what it is (E-45).
{
  const titelVon = (name, x = {}) => { const { id } = t.dokumentNeu({ titel: name.replace(/\.[^.]+$/, ''), name, datei: `${zahl(9)}.pdf`, groesse: 1, ...x }); t.analyseSpeichern(id, 'Kesselbau Nord GmbH\nWerkstraße 1, 10999 Berlin\n\nRechnung Nr. K-9\nRechnungsdatum 14.03.2025\nGesamtbetrag 416,50 €', 1, true); return id; };
  const scan = titelVon('Scan_0047.pdf');
  pruefe('Titel: aus dem Inhalt statt „Scan_0047“', t.dokument(scan).titel === 'Rechnung Kesselbau Nord GmbH, 14.03.2025', t.dokument(scan).titel);
  pruefe('Titel: auch bei reinen Zahlen', /^Rechnung /.test(t.dokument(titelVon('20250314_101500.pdf')).titel));
  pruefe('Titel: ein sprechender Dateiname bleibt', t.dokument(titelVon('Heizung Keller Pumpe.pdf')).titel === 'Heizung Keller Pumpe');
  pruefe('Titel: von Hand geschrieben bleibt', t.dokument(titelVon('Scan_0048.pdf', { titel: 'Mein Titel' })).titel === 'Mein Titel');
  const d = t.dokument(scan);
  t.dokumentSpeichern({ id: scan, titel: d.titel, typ: 'Angebot', status: 'abgelegt' });
  pruefe('Titel: folgt der korrigierten Art beim Ablegen', t.dokument(scan).titel === 'Angebot Kesselbau Nord GmbH, 14.03.2025', t.dokument(scan).titel);
  t.dokumentSpeichern({ id: scan, titel: 'Pumpe', typ: 'Rechnung' });
  pruefe('Titel: nach Handeingabe nie überschrieben', t.dokument(scan).titel === 'Pumpe');
  const alt = t.dokumentNeu({ titel: 'IMG_1', name: 'IMG_1.pdf', datei: 'alt.pdf', groesse: 1, typ: 'Rechnung' }).id;
  t.analyseSpeichern(alt, 'Kesselbau Nord GmbH\nRechnung Nr. K-10\nRechnungsdatum 15.03.2025', 1, true); raw.prepare(`UPDATE dokumente SET titel = 'IMG_1' WHERE id = ?`).run(alt);
  pruefe('Titel: früher Gelesenes bekommt nur einen Vorschlag', t.dokument(alt).titel === 'IMG_1' && /^Rechnung .*15\.03\.2025$/.test(t.dokument(alt).titel_vorschlag ?? ''), t.dokument(alt).titel_vorschlag);
  const { vomGeraet } = require('../electron/titel.cjs');
  const geraet = ['Scan_0047', 'IMG_4711', '20250314', 'WhatsApp Image 2026-01-02 at 10.11.12'], mensch = ['2025 Grundsteuer', 'Dachausbau', 'Fassade', 'Dokumentation Heizung', 'Foto vom Dach'];
  pruefe('Titel: Gerätenamen von sprechenden unterschieden', geraet.every((x) => vomGeraet(x, `${x}.pdf`)) && !mensch.some((x) => vomGeraet(x, `${x}.pdf`)));
  const unklar = (() => { const { id } = t.dokumentNeu({ titel: 'Scan_0049', name: 'Scan_0049.pdf', datei: `${zahl(9)}.pdf`, groesse: 1 }); t.analyseSpeichern(id, 'Sommerfest mit Kuchen und Musik auf der Wiese', 1, true); return t.dokument(id).titel; })();
  pruefe('Titel: nichts erkannt, nichts erfunden', unklar === 'Scan_0049', unklar);
}
console.log(`Ordnungstest: ${gut} Prüfungen richtig, ${schlecht} falsch.`);
process.exit(schlecht ? 1 : 0);
