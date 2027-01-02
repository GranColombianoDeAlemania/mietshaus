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
// Filing the sure ones together (E-49): only what is beyond doubt is offered, each with its reason; nothing is filed by itself.
{
  const sichere = () => { const alle = []; let nach = 0; for (;;) { const r = t.sichereAblagen?.(nach, 25); if (!r) break; alle.push(...r.zeilen); if (!r.weiter) break; nach = r.weiter; } return alle; };
  const neue = Array.from({ length: 64 }, (_, i) => { const p = papier(i); return { ...p, id: lies(p).id }; });
  const t1 = Date.now(), da = sichere(), je = Math.round((Date.now() - t1) / 64), von = new Map(neue.map((p) => [p.id, p])), meine = da.filter((x) => von.has(x.id));
  const daneben = meine.filter((x) => x.typ !== von.get(x.id).typ || x.objekt_id !== von.get(x.id).objekt_id);
  console.log(`Sicher: ${meine.length} von 64, davon falsch: ${daneben.length} (${je} ms je Unterlage)`);
  pruefe('Sammeln: keine falsche darunter', meine.length > 0 && daneben.length === 0, JSON.stringify(daneben.map((x) => [x.typ, x.objekt, x.grund])));
  pruefe('Sammeln: die meisten sind dabei', meine.length >= 40, meine.length);
  pruefe('Sammeln: jede mit Grund', meine.every((x) => x.grund?.length > 10));
  pruefe('Sammeln: nichts von selbst abgelegt', neue.every((p) => t.dokument(p.id).status === 'postfach'));
  // Not sure: no house, a house against the evidence, a copy, a paper Claude has a proposal for, an unread one, a photo.
  const rechnung = (nr, h = haus[1], x = '') => `Kesselbau Nord GmbH\nRechnung Nr. ${nr}\nRechnungsdatum 14.03.2025\nLeistungsort: ${h.s}\nWartung der Gastherme${x}\nGesamtbetrag 119,00 €`;
  const ok = lies({ text: rechnung('S-1') }).id, kopie = lies({ text: rechnung('S-1') }).id, nurEigene = lies({ text: `Muster GmbH\n${an}\nRechnung Nr. S-3\nGesamtbetrag 50,00 €` }).id;
  const gegen = lies({ text: rechnung('S-4') }).id; t.dokumentSpeichern({ id: gegen, objekt_id: haus[2].id });
  const claude = lies({ text: rechnung('S-5') }).id; raw.prepare(`INSERT INTO vorschlaege (werkzeug, argumente, beschreibung, status) VALUES ('dokument_ablegen', ?, 'x', 'offen')`).run(JSON.stringify({ id: claude }));
  const ungelesen = t.dokumentNeu({ titel: 'u', name: 'u.pdf', datei: 'u.pdf', groesse: 1, typ: 'Rechnung', objekt_id: haus[1].id }).id;
  const foto = t.dokumentNeu({ titel: 'f', name: 'f.jpg', datei: 'f.jpg', groesse: 1, typ: 'Foto', objekt_id: haus[1].id }).id; t.analyseSpeichern(foto, '', 1, true);
  const ohneBetrag = lies({ text: rechnung('S-6').replace('\nGesamtbetrag 119,00 €', '') }).id;
  const r = new Map(sichere().map((x) => [x.id, x]));
  pruefe('Sammeln: eindeutige Rechnung dabei', r.get(ok)?.objekt_id === haus[1].id && !r.get(ok).pruefen.length, JSON.stringify(r.get(ok)));
  pruefe('Sammeln: Kopie, eigene Anschrift, Widerspruch, Vorschlag, Ungelesenes, Foto nicht', r.size > 0 && ![kopie, nurEigene, gegen, claude, ungelesen, foto].some((x) => r.has(x)), JSON.stringify([kopie, nurEigene, gegen, claude, ungelesen, foto].map((x) => r.has(x))));
  pruefe('Sammeln: fehlender Betrag wird gesagt', /Betrag/.test(r.get(ohneBetrag)?.pruefen.join() ?? ''), JSON.stringify(r.get(ohneBetrag)));
  // Filed by the click: only as shown. What was changed or filed meanwhile stays as it is.
  const wie = (id) => ({ id, typ: r.get(id)?.typ, objekt_id: r.get(id)?.objekt_id }), anders = meine[0].id;
  const auftrag = [wie(ok), { ...wie(anders) }, ...meine.slice(1, 11).map((x) => wie(x.id))];
  t.dokumentSpeichern({ id: anders, objekt_id: haus.find((h) => h.id !== meine[0].objekt_id).id });
  const e = t.sichereAblegen?.(auftrag);
  pruefe('Sammeln: abgelegt wie gezeigt', e?.abgelegt.length === 11 && t.dokument(ok).status === 'abgelegt' && t.dokument(ok).objekt_id === haus[1].id, JSON.stringify(e));
  pruefe('Sammeln: inzwischen Geändertes bleibt liegen', e?.uebersprungen.length === 1 && e.uebersprungen[0].id === anders && t.dokument(anders).status === 'postfach', JSON.stringify(e?.uebersprungen));
  t.dokumentSpeichern({ id: kopie, typ: 'Rechnung', objekt_id: haus[1].id });
  const k = t.sichereAblegen?.([{ id: kopie, typ: 'Rechnung', objekt_id: haus[1].id }]);
  pruefe('Sammeln: eine Kopie hält die anderen nicht auf', k?.abgelegt.length === 0 && /Duplikat/.test(k.uebersprungen[0]?.grund ?? ''), JSON.stringify(k));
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
// Paid costs without a paper (E-50): found, with the paper that fits by amount, day and firm; linked only by the click.
{
  const raw2 = open(':memory:'), u = api(raw2);
  const neuesHaus = (s, art = 'miete') => { const o = u.neuesObjekt({ bezeichnung: s, art, strasse: s, plz: '10100', ort: 'Musterstadt' }); return o?.id ?? o; };
  const h1 = neuesHaus('Ahornweg 7'), h2 = neuesHaus('Birkenstraße 11'), weg = neuesHaus('Seeweg 3', 'weg');
  const k = (h, wo) => raw2.prepare(`SELECT id FROM konten WHERE objekt_id = ? AND ${wo} ORDER BY id LIMIT 1`).get(h).id;
  const bank = k(h1, "klasse = 'geld'"), kosten = k(h1, "klasse = 'kosten'"), kosten2 = raw2.prepare("SELECT id FROM konten WHERE objekt_id = ? AND klasse = 'kosten' ORDER BY id LIMIT 1 OFFSET 1").get(h1).id, miete = k(h1, "klasse = 'einnahme'");
  const buche = (datum, text, ct, x = {}) => u.buchen({ objekt_id: h1, datum, text, beleg: x.beleg, positionen: x.pos ?? [{ soll_id: kosten, haben_id: bank, betrag_ct: ct }] });
  let n = 0;
  const papier2 = (x) => { const { id } = u.dokumentNeu({ titel: `P${++n}`, name: `p${n}.pdf`, datei: `p${n}.pdf`, groesse: 1 }); raw2.prepare("UPDATE dokumente SET analyse = 'fertig' WHERE id = ?").run(id); u.dokumentSpeichern({ id, typ: 'Rechnung', ...x }); return id; };
  const b = {
    firma: buche('2025-03-28', 'KESSELBAU NORD GMBH Wartung', 11900), nummer: buche('2025-04-10', 'Überweisung RE 2025/4711', 25000), betrag: buche('2025-05-05', 'Reparatur Dach', 33300),
    geteilt: buche('2025-06-10', 'Malerbetrieb Pinsel', null, { pos: [{ soll_id: kosten, haben_id: bank, betrag_ct: 10000 }, { soll_id: kosten2, haben_id: bank, betrag_ct: 5000 }] }),
    gebuehr: buche('2025-06-30', 'Kontoführung', 590), abschlagMai: buche('2025-05-15', 'Stadtwerke Musterstadt Abschlag', 8000), abschlagJuni: buche('2025-06-15', 'Stadtwerke Musterstadt Abschlag', 8000),
    storno: buche('2025-07-01', 'Irrtum', 700), belegt: buche('2025-07-02', 'Mit Beleg', 4400), miete: buche('2025-07-03', 'Miete Juli', 60000, { pos: [{ soll_id: bank, haben_id: miete, betrag_ct: 60000 }] }),
  };
  u.buchungStornieren(b.storno); papier2({ objekt_id: h1, betrag_ct: 4400, buchung_id: b.belegt, status: 'abgelegt' });
  const d = {
    firma: papier2({ objekt_id: h1, absender: 'Kesselbau Nord GmbH', betrag_ct: 11900, datum: '2025-03-14', status: 'abgelegt' }), fremd: papier2({ objekt_id: h2, absender: 'Kesselbau Nord GmbH', betrag_ct: 11900, datum: '2025-03-27', status: 'abgelegt' }),
    nummer: papier2({ absender: 'Holz & Co', rechnungsnr: '2025-4711', betrag_ct: 25000, datum: '2025-04-01' }), betrag: papier2({ objekt_id: h1, absender: 'First GmbH', betrag_ct: 33300, datum: '2025-04-20' }),
    alt: papier2({ objekt_id: h1, absender: 'First GmbH', betrag_ct: 33300, datum: '2023-04-20' }), geteilt: papier2({ objekt_id: h1, absender: 'Malerbetrieb Pinsel', betrag_ct: 15000, datum: '2025-06-01' }),
    angebot: papier2({ objekt_id: h1, absender: 'Malerbetrieb Pinsel', betrag_ct: 15000, datum: '2025-06-09', typ: 'Angebot' }),
    mai: papier2({ objekt_id: h1, absender: 'Stadtwerke Musterstadt', betrag_ct: 8000, datum: '2025-05-10' }), juni: papier2({ objekt_id: h1, absender: 'Stadtwerke Musterstadt', betrag_ct: 8000, datum: '2025-06-10' }),
  };
  const jahr = { von: '2025-01-01', bis: '2025-12-31' }, liste = () => new Map((u.buchungenOhneBeleg?.(h1, jahr) ?? []).map((x) => [x.id, x]));
  let l = liste();
  const v = (id) => l.get(id)?.vorschlag;
  pruefe('Ohne Beleg: genau die bezahlten Kosten ohne Unterlage', [...l.keys()].sort((x, y) => x - y).join() === [b.firma, b.nummer, b.betrag, b.geteilt, b.gebuehr, b.abschlagMai, b.abschlagJuni].sort((x, y) => x - y).join(), [...l.values()].map((x) => x.text).join());
  pruefe('Ohne Beleg: aufgeteilte Buchung als eine, mit ganzem Betrag', l.get(b.geteilt)?.betrag_ct === 15000);
  pruefe('Ohne Beleg: nach Firma und Nummer, aus dem eigenen Haus', v(b.firma)?.id === d.firma && v(b.firma).sicher && v(b.nummer)?.id === d.nummer && v(b.nummer).sicher, JSON.stringify([v(b.firma), v(b.nummer)]));
  pruefe('Ohne Beleg: Abschläge je Monat die nähere Rechnung', v(b.abschlagMai)?.id === d.mai && v(b.abschlagJuni)?.id === d.juni, JSON.stringify([v(b.abschlagMai), v(b.abschlagJuni)]));
  pruefe('Ohne Beleg: nur der Betrag passt, kein sicherer Vorschlag', v(b.betrag)?.id === d.betrag && v(b.betrag).sicher === false && /Nur Betrag/.test(v(b.betrag).grund), JSON.stringify(v(b.betrag)));
  pruefe('Ohne Beleg: Rechnung statt Angebot', v(b.geteilt)?.id === d.geteilt, JSON.stringify(v(b.geteilt)));
  pruefe('Ohne Beleg: nichts von selbst verknüpft', Object.values(d).every((id) => u.dokument(id).buchung_id == null));
  const wirft = (f) => { try { f(); return null; } catch (e) { return e.message; } };
  pruefe('Ohne Beleg: falsches Haus, schon vergebene Unterlage abgelehnt', /anderen Haus/.test(wirft(() => u.belegVerknuepfen?.(b.firma, d.fremd)) ?? ''));
  u.belegVerknuepfen?.(b.firma, d.firma); u.belegVerknuepfen?.(b.nummer, d.nummer); u.belegNichtNoetig?.(b.gebuehr);
  pruefe('Ohne Beleg: vergeben ist vergeben', /anderen Buchung/.test(wirft(() => u.belegVerknuepfen?.(b.betrag, d.firma)) ?? ''));
  const dn = u.dokument(d.nummer); l = liste();
  pruefe('Ohne Beleg: verknüpft und abgelegt', dn.buchung_id === b.nummer && dn.objekt_id === h1 && dn.status === 'abgelegt' && !l.has(b.firma) && !l.has(b.nummer), JSON.stringify([dn.buchung_id, dn.objekt_id, dn.status]));
  pruefe('Ohne Beleg: „kein Beleg nötig“ bleibt gemerkt und lässt sich zurücknehmen', l.get(b.gebuehr)?.nicht_noetig === true && (u.belegNichtNoetig?.(b.gebuehr, false), liste().get(b.gebuehr)?.nicht_noetig === false));
  // Only the own world.
  const wegBank = k(weg, "klasse = 'geld'"), wegKosten = k(weg, "klasse = 'kosten'");
  const wb = u.buchen({ objekt_id: weg, datum: '2025-03-28', text: 'Hausmeister', positionen: [{ soll_id: wegKosten, haben_id: wegBank, betrag_ct: 100 }] });
  pruefe('Ohne Beleg: je Haus', !liste().has(wb) && u.buchungenOhneBeleg?.(weg, jahr).length === 1);
  // All houses at once (E-52): each booking with its house; a paper without a house is offered to one booking only.
  const hb = k(h2, "klasse = 'geld'"), hk = k(h2, "klasse = 'kosten'");
  const zwei = u.buchen({ objekt_id: h2, datum: '2025-08-20', text: 'Gerüstbau Turm', positionen: [{ soll_id: hk, haben_id: hb, betrag_ct: 90900 }] });
  const eins = buche('2025-08-10', 'Gerüstbau Turm', 90900), frei = papier2({ absender: 'Gerüstbau Turm', betrag_ct: 90900, datum: '2025-08-09' });
  const alle = u.buchungenOhneBelegAlle?.('miete', jahr) ?? [], je = new Map(alle.map((x) => [x.id, x]));
  pruefe('Ohne Beleg, alle Häuser: jede Lücke mit ihrem Haus, ohne die WEG', je.get(eins)?.objekt === 'Ahornweg 7' && je.get(zwei)?.objekt_id === h2 && !je.has(wb)
    && alle.length === u.buchungenOhneBeleg(h1, jahr).length + u.buchungenOhneBeleg(h2, jahr).length, JSON.stringify(alle.map((x) => [x.objekt, x.text])));
  pruefe('Ohne Beleg, alle Häuser: Unterlage ohne Haus nur einer Buchung', je.get(eins)?.vorschlag?.id === frei && je.get(zwei)?.vorschlag == null, JSON.stringify([je.get(eins)?.vorschlag, je.get(zwei)?.vorschlag]));
  pruefe('Ohne Beleg, alle Häuser: Unterlage eines Hauses nie beim anderen', alle.every((x) => !x.vorschlag || [null, x.objekt_id].includes(u.dokument(x.vorschlag.id).objekt_id)));
  pruefe('Ohne Beleg, alle Häuser: die WEG für sich', u.buchungenOhneBelegAlle?.('weg', jahr).map((x) => x.id).join() === String(wb));
  raw2.close();
}
console.log(`Ordnungstest: ${gut} Prüfungen richtig, ${schlecht} falsch.`);
process.exit(schlecht ? 1 : 0);
