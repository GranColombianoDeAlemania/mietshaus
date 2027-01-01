// Test of Claude's proposals and of undoing changes: talks to the real MCP server (electron/mcp.cjs) over stdio like
// Claude Desktop does, accepts and rejects proposals through the app's API and undoes entries of the change log.
// Run: ELECTRON_RUN_AS_NODE=1 npx electron scripts/claudetest.cjs
require('./uhr.cjs');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const { open, api } = require('../electron/db.cjs');

let richtig = 0, falsch = 0;
const pruefe = (name, ok, info = '') => { if (ok) richtig++; else { falsch++; console.log('FALSCH', name, info); } };
const wirft = (name, fn, muster) => {
  try { fn(); pruefe(name, false, 'kein Fehler'); } catch (e) { pruefe(name, muster.test(String(e.message)), e.message); }
};

(async () => {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'mietshaus-claude-'));
  const dbFile = path.join(ordner, 'mietshaus.sqlite');
  const raw = open(dbFile, 'app', { id: 'pc', name: 'test@mac' });
  const db = api(raw);
  const o = db.neuesObjekt({ bezeichnung: 'Teststraße 1', art: 'miete', plz: '10115', ort: 'Berlin' });
  const e = db.save('einheiten', { objekt_id: o, nr: 1, bezeichnung: 'EG', wohnflaeche: 60 });
  const p = db.save('personen', { vorname: 'Eva', nachname: 'Muster', iban: 'DE02120300000000202051' });
  const kt = Object.fromEntries(db.konten(o).map((k) => [k.nr, k.id]));

  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(__dirname, '..', 'electron', 'mcp.cjs')],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', MIETSHAUS_DB: dbFile, MIETSHAUS_DATEN: ordner }, stderr: 'pipe' }));
  const rufe = async (name, args) => (await client.callTool({ name, arguments: args })).content[0].text;

  // ---------- 1. proposals instead of direct changes ----------
  const t1 = await rufe('buchen', { objekt_id: o, datum: '2026-10-01', text: 'Hausmeister Oktober',
    positionen: [{ soll_konto_id: kt[45100] ?? db.konten(o, 'kosten')[0].id, haben_konto_id: kt[1200], betrag_eur: 120.5 }] });
  pruefe('Buchung wird Vorschlag', /^Vorschlag \d+ angelegt/.test(t1), t1);
  pruefe('… noch nicht gebucht', !db.buchungen(o, '2026-01-01', '2026-12-31').some((b) => b.text === 'Hausmeister Oktober'));
  const t2 = await rufe('person_aendern', { id: p, iban: 'DE89370400440532013000' });
  pruefe('IBAN-Änderung wird Vorschlag', /Vorschlag \d+ angelegt.*DE02120300000000202051 → DE89370400440532013000/.test(t2), t2);
  pruefe('… IBAN unverändert', db.get('personen', p).iban === 'DE02120300000000202051');
  const t3 = await rufe('person_anlegen', { vorname: 'Kai', nachname: 'Neu' });
  // E-40 (2026-12-28): the owner wants every change of Claude's as a proposal first, also people and filing.
  pruefe('Person anlegen wird Vorschlag', /^Vorschlag \d+ angelegt/.test(t3) && !db.personen().some((x) => x.nachname === 'Neu'), t3);
  pruefe('Person nach dem Übernehmen da', /^Person angelegt/.test(db.vorschlagUebernehmen(Number(/\d+/.exec(t3)[0]))) && db.personen().some((x) => x.nachname === 'Neu'));

  const offen = db.vorschlaege('offen');
  pruefe('Zwei offene Vorschläge', offen.length === 2, offen.length);
  pruefe('Beschreibung nennt Konten und Betrag', /120,50\s€/.test(offen.find((v) => v.werkzeug === 'buchen')?.beschreibung ?? ''), offen[1]?.beschreibung);
  pruefe('Hinweis im Cockpit', db.hinweise().some((h) => h.schluessel === 'claude:vorschlaege'));

  const vBuchung = offen.find((v) => v.werkzeug === 'buchen').id;
  const vIban = offen.find((v) => v.werkzeug === 'person_aendern').id;
  const erg = db.vorschlagUebernehmen(vBuchung);
  pruefe('Übernehmen bucht', /^Gebucht \(Buchung \d+\)/.test(erg) && db.buchungen(o, '2026-01-01', '2026-12-31').some((b) => b.text === 'Hausmeister Oktober'), erg);
  wirft('Nicht zweimal übernehmen', () => db.vorschlagUebernehmen(vBuchung), /nicht mehr offen/);
  db.vorschlagVerwerfen(vIban);
  pruefe('Verwerfen ändert nichts', db.get('personen', p).iban === 'DE02120300000000202051' && db.vorschlaege('verworfen').length === 1);

  db.setzeEinstellungen({ claude_freigabe: '0' });
  const t4 = await rufe('person_aendern', { id: p, telefon: '030 1234' });
  pruefe('Ohne Freigabe direkt', /aktualisiert/.test(t4) && db.get('personen', p).telefon === '030 1234', t4);
  db.setzeEinstellungen({ claude_freigabe: '1' });
  const claudeEintrag = raw.prepare(`SELECT * FROM protokoll WHERE quelle = 'claude' AND tabelle = 'personen' AND aktion = 'geändert' ORDER BY id DESC LIMIT 1`).get();
  pruefe('Claude-Änderung im Protokoll mit Gerät', claudeEintrag?.geraet === (JSON.parse(fs.readFileSync(path.join(ordner, 'geraet.json'), 'utf8')).id));

  // Invoice details from the page image: sender, VAT, items, labour share; booking takes the labour share along.
  const dok = db.dokumentNeu({ titel: 'Scan', datei: 'scan.pdf', name: 'scan.pdf', groesse: 1, sha256: 'scan-1' }).id;
  const t7 = await rufe('dokument_ablegen', { id: dok, typ: 'Rechnung', objekt_id: o, betrag_eur: 238, datum: '2026-10-05',
    rechnungssteller: { name: 'Maler Weiß e.K.', plz: '10115', ort: 'Berlin', ust_id: 'DE987654321' },
    mwst: [{ satz: 19, netto_eur: 200, steuer_eur: 38 }],
    positionen: [{ text: 'Malerarbeiten Treppenhaus', menge: 4, einheit: 'Std', betrag_eur: 160, art: 'arbeit' }, { text: 'Farbe', betrag_eur: 40, art: 'material' }],
    arbeitskosten_eur: 190.4 });
  pruefe('dokument_ablegen: erst Vorschlag, das Dokument bleibt im Postfach', /^Vorschlag \d+ angelegt/.test(t7) && db.dokument(dok).status === 'postfach' && db.dokument(dok).absender == null, t7);
  // The invoice can be proposed for booking before the filing is accepted.
  const tFrueh = await rufe('rechnung_buchen', { dokument_id: dok, kosten_konto_id: kt[45100], text: 'früh' });
  pruefe('rechnung_buchen kennt die vorgeschlagene Ablage', /238,00\s€/.test(tFrueh) && /Teststraße 1/.test(tFrueh), tFrueh);
  wirft('… aber erst nach dem Ablegen', () => db.vorschlagUebernehmen(Number(/\d+/.exec(tFrueh)[0])), /ablegen/i);
  db.vorschlagVerwerfen(Number(/\d+/.exec(tFrueh)[0]));
  const e7 = db.vorschlagUebernehmen(Number(/\d+/.exec(t7)[0]));
  const gd = db.dokument(dok);
  pruefe('dokument_ablegen: Rechnungssteller, MwSt, Positionen, Arbeitsanteil', /abgelegt/.test(e7) && gd.status === 'abgelegt' && gd.absender === 'Maler Weiß e.K.' && gd.steller.ust_id === 'DE987654321'
    && gd.ust_ct === 3800 && gd.netto_ct === 20000 && gd.positionen.length === 2 && gd.lohn_ct === 19040, JSON.stringify(gd).slice(0, 300));
  await rufe('rechnung_buchen', { dokument_id: dok, kosten_konto_id: kt[45100] });
  const vRechnung = db.vorschlaege('offen').find((x) => x.werkzeug === 'rechnung_buchen');
  const ergR = db.vorschlagUebernehmen(vRechnung.id);
  const bR = raw.prepare('SELECT betrag_ct, p35a_ct FROM buchungen WHERE id = ?').get(db.dokument(dok).buchung_id);
  pruefe('rechnung_buchen: Arbeitsanteil an der Buchung', bR.betrag_ct === 23800 && bR.p35a_ct === 19040 && /Arbeitskosten/.test(ergR), `${JSON.stringify(bR)} ${ergR}`);
  // Tech debt (2026-12-15): the four proposals that change contracts or money were never carried out in a test.
  const uebernimm = async (werkzeug, args) => { const t = await rufe(werkzeug, args); const v = db.vorschlaege('offen').find((x) => x.werkzeug === werkzeug);
    return { t, b: v?.beschreibung ?? '', erg: v ? db.vorschlagUebernehmen(v.id) : null }; };
  const e2 = db.save('einheiten', { objekt_id: o, nr: 2, bezeichnung: 'OG', wohnflaeche: 70 });
  const mv = await uebernimm('mietvertrag_anlegen', { einheit_id: e2, person_id: p, beginn: '2027-01-01', kaltmiete_eur: 650.4, bk_vz_eur: 180, hk_vz_eur: 95.5, kaution_eur: 1951.2, personen_anzahl: 2 });
  const neuV = raw.prepare('SELECT * FROM mietverhaeltnisse WHERE einheit_id = ?').get(e2);
  pruefe('mietvertrag_anlegen: erst Vorschlag, dann Vertrag mit den Beträgen in Cent', /^Vorschlag \d+ angelegt/.test(mv.t) && /650,40\s€/.test(mv.b) && /Kaution 1\.951,20\s€/.test(mv.b)
    && [neuV?.kaltmiete_ct, neuV?.bk_vz_ct, neuV?.hk_vz_ct, neuV?.kaution_ct, neuV?.personen_anzahl, neuV?.beginn].join() === '65040,18000,9550,195120,2,2027-01-01', JSON.stringify(neuV));
  const vb = await uebernimm('vertrag_beenden', { art: 'miete', vertrag_id: neuV.id, ende: '2027-03-31' });
  pruefe('vertrag_beenden: Ende erst nach Freigabe gesetzt', /endet am 31\.03\.2027/.test(vb.b) && raw.prepare('SELECT ende FROM mietverhaeltnisse WHERE id = ?').get(neuV.id).ende === '2027-03-31', vb.b);
  const w = db.neuesObjekt({ bezeichnung: 'WEG Lindenhof', art: 'weg', plz: '10115', ort: 'Berlin' });
  const we = db.save('einheiten', { objekt_id: w, nr: 1, bezeichnung: 'WE 1', mea: 250 });
  const ei = await uebernimm('eigentum_anlegen', { einheit_id: we, person_id: p, beginn: '2027-01-01', hausgeld_eur: 312.5, ruecklage_eur: 60 });
  const neuE = raw.prepare('SELECT * FROM eigentum WHERE einheit_id = ?').get(we);
  pruefe('eigentum_anlegen: Hausgeld und Rücklage in Cent', /Hausgeld 312,50\s€/.test(ei.b) && [neuE?.hausgeld_ct, neuE?.ruecklage_ct, neuE?.selbstnutzer].join() === '31250,6000,0', JSON.stringify(neuE));
  const wk = await uebernimm('weg_kosten_uebernehmen', { objekt_id: o, jahr: 2026, positionen: [{ kosten_konto_id: kt[45100], betrag_eur: 410.25, text: 'Hausmeister (WEG)' }] });
  const bW = raw.prepare(`SELECT b.betrag_ct, b.datum, s.nr AS soll, h.kategorie AS haben FROM buchungen b JOIN konten s ON s.id = b.soll_id JOIN konten h ON h.id = b.haben_id WHERE b.art = 'umbuchung' AND b.objekt_id = ?`).get(o);
  pruefe('weg_kosten_uebernehmen: 410,25 € vom Hausgeld auf Hausmeister zum 31.12.', [bW?.betrag_ct, bW?.datum, bW?.soll, bW?.haben].join() === '41025,2026-12-31,45100,hausgeld_weg', `${JSON.stringify(bW)} ${wk.erg}`);
  const dok2 = db.dokumentNeu({ titel: 'Doppelt', datei: 'doppelt.pdf', name: 'doppelt.pdf', groesse: 1, sha256: 'scan-2' }).id;
  const t8 = await rufe('dokument_loeschen', { ids: [dok2] });
  pruefe('dokument_loeschen: erst Vorschlag', /^Vorschlag \d+ angelegt/.test(t8) && db.dokument(dok2).status === 'postfach', t8);
  const e8 = db.vorschlagUebernehmen(Number(/\d+/.exec(t8)[0]));
  pruefe('dokument_loeschen: in den Papierkorb', /Papierkorb/.test(e8) && db.dokument(dok2).status === 'papierkorb', e8);
  const t9 = await client.callTool({ name: 'dokument_loeschen', arguments: { ids: [dok] } });
  pruefe('dokument_loeschen: gebuchter Beleg bleibt', t9.isError && db.dokument(dok).status === 'abgelegt', JSON.stringify(t9.content));

  // ---------- 1b. papers in a muddle (E-40): pages joined, scans split, all of it as proposals ----------
  {
    const nr = (t) => { const n = Number(/Vorschlag (\d+)/.exec(t)?.[1]); if (!n) console.log('Kein Vorschlag:', t); return n; };
    const seite = (name, seiten = 1, extra = {}) => { const id = db.dokumentNeu({ titel: name, datei: name, name, groesse: 1, sha256: `mix-${name}` }).id;
      raw.prepare("UPDATE dokumente SET analyse = 'fertig', seiten = ?, text = ?, ocr = 1, erechnung = ? WHERE id = ?").run(seiten, `${name} Anfang`, extra.erechnung ?? null, id); return id; };
    const s2 = seite('IMG_2.jpg'), s1 = seite('IMG_1.jpg'), stapel = seite('Stapel.pdf', 4), einzel = seite('IMG_9.jpg'), erech = seite('erechnung.pdf', 1, { erechnung: '{}' });
    const post = JSON.parse(await rufe('postfach_liste', {}));
    const pStapel = post.dokumente.find((d) => d.id === stapel);
    pruefe('postfach_liste: Seitenzahl, Textanfang und Gesamtzahl', pStapel?.seiten === 4 && /Stapel\.pdf Anfang/.test(pStapel.anfang) && post.gesamt === post.dokumente.length, JSON.stringify(pStapel));
    const haus = await rufe('objekt_anlegen', { bezeichnung: 'Birkenweg 4', art: 'miete', strasse: 'Birkenweg 4', plz: '10115', ort: 'Berlin', einheiten: [{ bezeichnung: 'EG' }, { bezeichnung: 'OG', wohnflaeche: 71.5 }] });
    const pers = await rufe('person_anlegen', { vorname: 'Ida', nachname: 'Birke' });
    const plan = { ergebnisse: [
      { titel: 'Mietvertrag Birke', typ: 'Mietvertrag', objekt_id: `V${nr(haus)}`, einheit_id: `V${nr(haus)}.2`, person_id: `V${nr(pers)}`, datum: '2026-05-01', seiten: [{ dokument_id: s1 }, { dokument_id: s2, drehen: 90 }, { dokument_id: stapel, seite: 3 }] },
      { titel: 'Bauplan', typ: 'Plan / Grundriss', objekt_id: `V${nr(haus)}`, seiten: [{ dokument_id: stapel, seite: 1 }, { dokument_id: stapel, seite: 2 }] }],
      weglassen: [{ dokument_id: stapel, seite: 4, grund: 'leer' }] };
    const fehlt = await rufe('seiten_ordnen', { ergebnisse: plan.ergebnisse });
    pruefe('seiten_ordnen: keine Seite geht verloren', /Seite 4.*Stapel\.pdf/.test(fehlt), fehlt);
    const doppelt = await rufe('seiten_ordnen', { ergebnisse: [{ titel: 'x', seiten: [{ dokument_id: s1 }, { dokument_id: s1 }] }] });
    pruefe('seiten_ordnen: keine Seite doppelt', /doppelt/.test(doppelt), doppelt);
    pruefe('seiten_ordnen: Seite gibt es nicht', /nur 1 Seite/.test(await rufe('seiten_ordnen', { ergebnisse: [{ titel: 'x', seiten: [{ dokument_id: s1, seite: 2 }] }] })));
    pruefe('seiten_ordnen: E-Rechnung bleibt ganz', /E-Rechnung/.test(await rufe('seiten_ordnen', { ergebnisse: [{ titel: 'x', seiten: [{ dokument_id: erech }, { dokument_id: s1 }] }] })));
    pruefe('seiten_ordnen: gebuchter Beleg bleibt', /gebucht/i.test(await rufe('seiten_ordnen', { ergebnisse: [{ titel: 'x', seiten: [{ dokument_id: dok }, { dokument_id: s1 }] }] })));
    pruefe('Falscher Bezug wird abgelehnt', /kein/.test(await rufe('dokument_ablegen', { id: einzel, person_id: `V${nr(haus)}` })) && /gibt es nicht/.test(await rufe('dokument_ablegen', { id: einzel, person_id: 'V9999' })));
    const ord = await rufe('seiten_ordnen', plan);
    pruefe('seiten_ordnen: Vorschlag nennt beide Dokumente', /^Vorschlag \d+ angelegt/.test(ord) && /Mietvertrag Birke/.test(ord) && /Bauplan/.test(ord) && /Ida Birke/.test(ord) && /Birkenweg 4/.test(ord), ord);
    pruefe('Derselbe Vorschlag nicht zweimal', nr(await rufe('seiten_ordnen', plan)) === nr(ord));
    pruefe('Ein Dokument steckt nur in einem Vorschlag', /steckt schon/.test(await rufe('dokument_ablegen', { id: s1, typ: 'Foto' })));
    pruefe('postfach_liste zeigt, was schon vorgeschlagen ist', JSON.parse(await rufe('postfach_liste', {})).dokumente.find((d) => d.id === s1).offener_vorschlag === nr(ord));
    const mv2 = await rufe('mietvertrag_anlegen', { einheit_id: `V${nr(haus)}.2`, person_id: `V${nr(pers)}`, beginn: '2026-05-01', kaltmiete_eur: 700 });
    pruefe('Mietvertrag auf vorgeschlagene Wohnung und Person', /Ida Birke/.test(mv2) && /OG/.test(mv2), mv2);
    wirft('Reihenfolge: erst das Haus', () => db.vorschlagUebernehmen(nr(mv2)), new RegExp(`Vorschlag ${nr(haus)}`));
    db.vorschlagUebernehmen(nr(haus)); db.vorschlagUebernehmen(nr(pers)); db.vorschlagUebernehmen(nr(mv2));
    const og = raw.prepare("SELECT e.id, e.objekt_id, e.wohnflaeche FROM einheiten e JOIN objekte o ON o.id = e.objekt_id WHERE o.bezeichnung = 'Birkenweg 4' AND e.bezeichnung = 'OG'").get();
    const ida = db.personen().find((x) => x.nachname === 'Birke');
    pruefe('Mietvertrag hängt an neuer Wohnung und Person', og.wohnflaeche === 71.5 && raw.prepare('SELECT person_id FROM mietverhaeltnisse WHERE einheit_id = ?').get(og.id)?.person_id === ida.id);
    wirft('seiten_ordnen wird in der App gebaut', () => db.vorschlagUebernehmen(nr(ord)), /Seiten/);
    const bau = db.seitenplan(nr(ord));
    pruefe('Bauplan der Seiten: Reihenfolge, Drehung, Dateien', bau.ergebnisse[0].seiten.map((x) => `${x.datei}:${x.seite}:${x.drehen}`).join() === 'IMG_1.jpg:1:0,IMG_2.jpg:1:90,Stapel.pdf:3:0' && bau.ergebnisse.every((x) => x.ganz == null), JSON.stringify(bau));
    const n1 = db.dokumentNeu({ titel: 'neu1', datei: 'neu1.pdf', name: 'neu1.pdf', groesse: 1, sha256: 'neu1' }).id, n2 = db.dokumentNeu({ titel: 'neu2', datei: 'neu2.pdf', name: 'neu2.pdf', groesse: 1, sha256: 'neu2' }).id;
    wirft('Zahl der gebauten Dokumente muss stimmen', () => db.seitenplanUebernehmen(nr(ord), [n1]), /2/);
    db.seitenplanUebernehmen(nr(ord), [n1, n2]);
    const d1 = db.dokument(n1), d2 = db.dokument(n2);
    pruefe('Neue Dokumente richtig abgelegt', [d1.titel, d1.typ, d1.objekt_id, d1.einheit_id, d1.person_id, d1.datum, d1.status].join() === ['Mietvertrag Birke', 'Mietvertrag', og.objekt_id, og.id, ida.id, '2026-05-01', 'abgelegt'].join()
      && d2.typ === 'Plan / Grundriss' && d2.status === 'abgelegt' && d2.person_id == null, JSON.stringify([d1.titel, d2.titel]));
    pruefe('Alte Seiten im Papierkorb, nichts endgültig weg', [s1, s2, stapel].every((id) => db.dokument(id).status === 'papierkorb'));
    // One page out of a pile and the rest stays as it was: a whole file in its own order is not rebuilt.
    const ganz = seite('Ganz.pdf', 2), dazu = seite('Dazu.jpg');
    const o2 = await rufe('seiten_ordnen', { ergebnisse: [{ titel: 'Ganz', typ: 'Vertrag', seiten: [{ dokument_id: ganz, seite: 1 }, { dokument_id: ganz, seite: 2 }] }, { titel: 'Dazu', typ: 'Foto', seiten: [{ dokument_id: dazu }] }] });
    pruefe('Unveränderte Dateien werden nicht neu gebaut', db.seitenplan(nr(o2)).ergebnisse.map((x) => x.ganz).join() === [ganz, dazu].join());
    db.seitenplanUebernehmen(nr(o2), [ganz, dazu]);
    pruefe('… und bleiben erhalten', db.dokument(ganz).status === 'abgelegt' && db.dokument(ganz).titel === 'Ganz' && db.dokument(dazu).status === 'abgelegt');
    // A discarded proposal another one builds on.
    const pw = await rufe('person_anlegen', { nachname: 'Weg' }); const dw = await rufe('dokument_ablegen', { id: einzel, person_id: `V${nr(pw)}` });
    db.vorschlagVerwerfen(nr(pw));
    wirft('Baut auf verworfenem Vorschlag auf', () => db.vorschlagUebernehmen(nr(dw)), /verworfen/);
    const dw2 = await rufe('dokument_ablegen', { id: einzel, titel: 'Neu bestimmt' });
    pruefe('Neuer Ablagevorschlag ersetzt den alten', /ersetzt/.test(dw2) && db.vorschlaege('verworfen').some((v) => v.id === nr(dw)), dw2);
    db.vorschlagVerwerfen(nr(dw2));
    // Large phone photos reach Claude smaller (Claude Desktop refuses results over about 1 MB); every page can be asked for.
    const { createCanvas } = require('@napi-rs/canvas');
    const c = createCanvas(4000, 3000), g = c.getContext('2d'); for (let i = 0; i < 9000; i++) { g.fillStyle = `hsl(${i * 37 % 360} 80% 50%)`; g.fillRect(i * 71 % 4000, i * 131 % 3000, 60, 60); }
    fs.mkdirSync(path.join(ordner, 'dokumente', 'vorschau'), { recursive: true });
    fs.writeFileSync(path.join(ordner, 'dokumente', 'gross.jpg'), c.toBuffer('image/jpeg', 95));
    const gross = seite('gross.jpg');
    const bilder = (await client.callTool({ name: 'dokument_lesen', arguments: { id: gross } })).content.filter((x) => x.type === 'image');
    pruefe('Großes Foto kommt verkleinert', bilder.length === 1 && bilder[0].data.length < 900_000 && bilder[0].mimeType === 'image/jpeg', bilder[0]?.data.length);
    const lang = seite('lang.pdf', 12); raw.prepare('UPDATE dokumente SET text = ? WHERE id = ?').run(Array.from({ length: 12 }, (_, i) => `Text ${i + 1}`).join('\n\f\n'), lang);
    const k = createCanvas(40, 40); for (let i = 1; i <= 12; i++) fs.writeFileSync(path.join(ordner, 'dokumente', 'vorschau', `lang-${i}.png`), k.toBuffer('image/png'));
    const beschriftet = (r) => r.content.filter((x, i, l) => x.type === 'text' && l[i + 1]?.type === 'image').map((x) => x.text).join();
    pruefe('Seitenbilder in der richtigen Reihenfolge', beschriftet(await client.callTool({ name: 'dokument_lesen', arguments: { id: lang } })) === 'Seite 1:,Seite 2:,Seite 3:,Seite 4:,Seite 5:,Seite 6:');
    const teil = await client.callTool({ name: 'dokument_lesen', arguments: { id: lang, seiten: [10, 11] } });
    pruefe('Einzelne Seiten lesen', beschriftet(teil) === 'Seite 10:,Seite 11:' && /Seite 10 ===\\nText 10/.test(teil.content[0].text) && !/Text 9/.test(teil.content[0].text), teil.content[0].text.slice(-300));
    // ---------- what was entered by hand stays (E-41) ----------
    const hand = db.save('personen', { vorname: 'Uwe', nachname: 'Hand', telefon: '030 1', iban: 'DE02120300000000202051' });
    const pa = await rufe('person_aendern', { id: hand, telefon: '030 2', email: 'uwe@example.org', iban: 'DE89370400440532013000', quelle_dokument_id: lang });
    const ans = db.vorschlagAnsichten([nr(pa)])[0];
    pruefe('Abweichung von der Handeingabe wird gezeigt, mit Beleg', ans.abweichungen.map((x) => `${x.feld}:${x.alt}:${x.neu}`).join() === 'telefon:030 1:030 2,iban:DE02120300000000202051:DE89370400440532013000' && ans.dokumente[0]?.id === lang, JSON.stringify(ans));
    pruefe('Claude erfährt, was stehen bleibt', /Bleibt wie eingetragen.*Telefon/.test(pa), pa);
    db.vorschlagUebernehmen(nr(pa));
    const uwe = db.get('personen', hand);
    pruefe('Übernehmen ergänzt nur Leeres', [uwe.telefon, uwe.email, uwe.iban].join() === '030 1,uwe@example.org,DE02120300000000202051', JSON.stringify(uwe));
    const pb = await rufe('person_aendern', { id: hand, telefon: '030 2', mobil: '0170 1' });
    db.vorschlagUebernehmen(nr(pb), { ersetzen: ['telefon'] });
    pruefe('Ersetzt wird nur, was der Nutzer anhakt', [db.get('personen', hand).telefon, db.get('personen', hand).mobil].join() === '030 2,0170 1');
    const he = await rufe('haus_ergaenzen', { id: o, ort: 'Hamburg', baujahr: 1961, kaufpreis_eur: 250000.5 });
    db.vorschlagUebernehmen(nr(he));
    const h = db.get('objekte', o);
    pruefe('Haus: leere Felder gefüllt, Ort bleibt', [h.ort, h.baujahr, h.kaufpreis_ct].join() === 'Berlin,1961,25000050', JSON.stringify([h.ort, h.baujahr, h.kaufpreis_ct]));
    const mvid = raw.prepare('SELECT id FROM mietverhaeltnisse WHERE einheit_id = ?').get(og.id).id;
    db.vorschlagUebernehmen(nr(await rufe('mietvertrag_ergaenzen', { id: mvid, kaltmiete_eur: 999, bk_vz_eur: 120, kaution_eur: 2100 })));
    const mvn = db.get('mietverhaeltnisse', mvid);
    pruefe('Vertrag: 0 € gilt als leer, die Miete bleibt', [mvn.kaltmiete_ct, mvn.bk_vz_ct, mvn.kaution_ct].join() === '70000,12000,210000', JSON.stringify(mvn));
    pruefe('Kein zweiter Mietvertrag für dieselbe Person', /gibt es schon/.test(await rufe('mietvertrag_anlegen', { einheit_id: og.id, person_id: ida.id, beginn: '2026-05-01', kaltmiete_eur: 700 })));
    // On a document only what the user entered stays; what Mietshaus read by itself may be corrected.
    const re = db.dokumentNeu({ titel: 're', datei: 're.pdf', name: 're.pdf', groesse: 1, sha256: 're' }).id;
    db.analyseSpeichern(re, 'Rechnung Nr. 4711 vom 01.03.2026\nMaler Weiss GmbH\nGesamtbetrag 119,00 €', 1, false, null, null, null, null);
    db.dokumentSpeichern({ id: re, rechnungsnr: '4712' });
    const rv = await rufe('dokument_ablegen', { id: re, betrag_eur: 191, rechnungsnr: '9999', absender: 'Maler Weiß GmbH', titel: 'Malerrechnung', unvollstaendig: 'Seite 2 fehlt' });
    pruefe('Dokument: nur die Handeingabe weicht ab', db.vorschlagAnsichten([nr(rv)])[0].abweichungen.map((x) => x.feld).join() === 'rechnungsnr', JSON.stringify(db.vorschlagAnsichten([nr(rv)])[0].abweichungen));
    db.vorschlagUebernehmen(nr(rv));
    const dre = db.dokument(re);
    pruefe('Dokument: Erkanntes berichtigt, Handeingabe bleibt, Lücke vermerkt', [dre.betrag_ct, dre.rechnungsnr, dre.absender, dre.titel].join() === '19100,4712,Maler Weiß GmbH,Malerrechnung' && /Unvollständig: Seite 2 fehlt/.test(dre.notiz), JSON.stringify([dre.betrag_ct, dre.rechnungsnr, dre.absender, dre.titel, dre.notiz]));
    // ---------- a proposal beside its paper (E-42) ----------
    const papier = db.dokumentNeu({ titel: 'mv', datei: 'mv.pdf', name: 'mv.pdf', groesse: 1, sha256: 'mv-vergleich' }).id;
    db.analyseSpeichern(papier, 'Mietvertrag\nMieter: Uwe Hand, geboren am 7. März 1980\nE-Mail: uwe@example.net\n\f\nDie Grundmiete betraegt 1.050,00 EUR\nKaution 2.100 €\nZimmer: 3', 2, false, null, null, null, null);
    const vgl = db.vorschlagVergleich(nr(await rufe('person_aendern', { id: hand, geburtsdatum: '1980-03-07', email: 'uwe@example.net', mobil: '0170 999', quelle_dokument_id: papier })));
    const w = Object.fromEntries(vgl.werte.map((x) => [x.feld, x]));
    pruefe('Vergleich: Datum und E-Mail gefunden, mit Seite', [w.geburtsdatum.stand, w.geburtsdatum.stelle?.wort, w.geburtsdatum.stelle?.seite, w.email.stand].join() === 'gefunden,7. März 1980,1,gefunden', JSON.stringify(vgl.werte));
    pruefe('Vergleich: was nicht dasteht, wird gesagt', w.mobil.stand === 'fehlt' && !w.mobil.stelle, JSON.stringify(w.mobil));
    pruefe('Vergleich: bisheriger Wert und Ziel', w.email.bisher === 'uwe@example.org' && w.geburtsdatum.bisher === null && vgl.ziel?.person === hand && vgl.dokumente[0].id === papier, JSON.stringify([w.email, vgl.ziel]));
    const vg2 = Object.fromEntries(db.vorschlagVergleich(nr(await rufe('mietvertrag_ergaenzen', { id: mvid, kaution_eur: 2100, kaltmiete_eur: 1050, bk_vz_eur: 77, quelle_dokument_id: papier }))).werte.map((x) => [x.feld, x]));
    pruefe('Vergleich: Beträge, auch ohne Cent geschrieben, auf der richtigen Seite', [vg2.kaltmiete_eur.stelle?.seite, vg2.kaution_eur.stelle?.wort?.startsWith('2.100'), vg2.bk_vz_eur.stand].join() === '2,true,fehlt', JSON.stringify(vg2));
    // ---------- what the house still needs, and is everything complete? ----------
    const vs = await rufe('versicherung_anlegen', { objekt_id: og.objekt_id, art: 'Wohngebäude', gesellschaft: 'Beispiel AG', police: 'WG-1', beitrag_eur: 812.4 });
    const zl = await rufe('zaehler_anlegen', { objekt_id: og.objekt_id, einheit_id: og.id, art: 'strom', nummer: 'S-77', stand: 1200, datum: '2026-05-01' });
    const dl = await rufe('darlehen_anlegen', { objekt_id: og.objekt_id, bank: 'Beispielbank', betrag_eur: 100000, zinssatz: 3.1, tilgung_satz: 2, erste_rate: '2026-06-30' });
    const luecken = async () => JSON.parse(await rufe('vollstaendigkeit', { objekt_id: og.objekt_id }))[0];
    const vorherL = await luecken();
    for (const x of [vs, zl, dl]) db.vorschlagUebernehmen(nr(x));
    const nachherL = await luecken(), keys = (l) => l.fehlt.map((f) => f.angabe);
    pruefe('Vollständigkeit: Versicherung und Zähler fehlen nicht mehr', keys(vorherL).includes('Gebäudeversicherung') && keys(vorherL).includes('Zähler mit Stand') && !keys(nachherL).includes('Gebäudeversicherung') && !keys(nachherL).includes('Zähler mit Stand'), JSON.stringify(nachherL));
    pruefe('Vollständigkeit: Unterlagen im Archiv und Fehlendes', nachherL.unterlagen_im_archiv.Mietvertrag === 1 && keys(nachherL).includes('Wohnfläche'), JSON.stringify(nachherL));
    pruefe('Vollständigkeit: unvollständige Dokumente', JSON.parse(await rufe('vollstaendigkeit', {})).some((x) => (x.unvollstaendige_dokumente ?? []).some((d) => d.id === re)));
    pruefe('Darlehen und Zählerstand stehen im Programm', raw.prepare('SELECT betrag_ct FROM darlehen WHERE vertragsnr IS NULL AND objekt_id = ?').get(og.objekt_id)?.betrag_ct === 10000000 && raw.prepare("SELECT s.stand FROM zaehlerstaende s JOIN zaehler z ON z.id = s.zaehler_id WHERE z.nummer = 'S-77'").get()?.stand === 1200);
    pruefe('Dieselbe Police nicht zweimal', /gibt es schon/.test(await rufe('versicherung_anlegen', { objekt_id: og.objekt_id, art: 'Wohngebäude', police: 'WG-1' })));
    const termin = await rufe('termin_anlegen', { titel: 'Ablesung', datum: '2027-01-10' });
    pruefe('Auch Termine erst als Vorschlag', /^Vorschlag/.test(termin) && !raw.prepare("SELECT 1 FROM termine WHERE titel = 'Ablesung'").get());
    db.vorschlagUebernehmen(nr(termin)); pruefe('… danach im Kalender', !!raw.prepare("SELECT 1 FROM termine WHERE titel = 'Ablesung'").get());
  }
  await client.close();

  // ---------- 2. undo ----------
  db.protokollRueckgaengig(claudeEintrag.id);
  pruefe('Claude-Änderung rückgängig', db.get('personen', p).telefon == null);
  const buchungAngelegt = raw.prepare(`SELECT * FROM protokoll WHERE tabelle = 'buchungen' AND aktion = 'angelegt' ORDER BY id DESC LIMIT 1`).get();
  pruefe('Buchung wird storniert statt gelöscht', db.protokollRueckgaengig(buchungAngelegt.id) === 'storniert'
    && !!raw.prepare('SELECT 1 FROM buchungen WHERE storno_von = ?').get(buchungAngelegt.datensatz));
  wirft('Nicht zweimal stornieren', () => db.protokollRueckgaengig(buchungAngelegt.id), /bereits storniert/);

  const kai = db.personen().find((x) => x.nachname === 'Neu').id;
  const kaiAngelegt = raw.prepare(`SELECT id FROM protokoll WHERE tabelle = 'personen' AND datensatz = ? AND aktion = 'angelegt'`).get(kai).id;
  db.save('personen', { id: kai, ort: 'Hamburg' });
  wirft('Anlage nach späterer Änderung nicht zurücknehmen', () => db.protokollRueckgaengig(kaiAngelegt), /danach noch geändert/);
  const kaiGeaendert = raw.prepare(`SELECT id FROM protokoll WHERE tabelle = 'personen' AND datensatz = ? AND aktion = 'geändert' ORDER BY id DESC LIMIT 1`).get(kai).id;
  db.protokollRueckgaengig(kaiGeaendert);
  pruefe('Änderung zurückgenommen', db.get('personen', kai).ort == null);
  db.remove('personen', kai);
  const kaiGeloescht = raw.prepare(`SELECT id FROM protokoll WHERE tabelle = 'personen' AND datensatz = ? AND aktion = 'gelöscht'`).get(kai).id;
  pruefe('Gelöschte Person zurück', db.protokollRueckgaengig(kaiGeloescht) === 'wiederhergestellt' && db.get('personen', kai)?.nachname === 'Neu');

  // A contract undone after its change brings its charges back in line.
  db.setzeEinstellungen({ auto_soll_ab: '2026-01' });
  const v = db.save('mietverhaeltnisse', { einheit_id: e, person_id: p, beginn: '2026-01-01', kaltmiete_ct: 50000 });
  db.save('mietverhaeltnisse', { id: v, kaltmiete_ct: 60000 });
  const soll = () => raw.prepare(`SELECT betrag_ct FROM buchungen WHERE art = 'soll' AND monat = '2026-02' AND soll_id = ?`).all(db.kontoVon('miete', v).id)
    .reduce((s, b) => s + b.betrag_ct, 0);
  const vorher = soll();
  const vGeaendert = raw.prepare(`SELECT id FROM protokoll WHERE tabelle = 'mietverhaeltnisse' AND datensatz = ? AND aktion = 'geändert' ORDER BY id DESC LIMIT 1`).get(v).id;
  db.protokollRueckgaengig(vGeaendert);
  pruefe('Vertrag zurück, Forderungen folgen', db.get('mietverhaeltnisse', v).kaltmiete_ct === 50000 && soll() === vorher - 10000, `${vorher} → ${soll()}`);

  // The text of a booking is in the log now (it used to be left out like the text of a document).
  const b = raw.prepare(`SELECT neu FROM protokoll WHERE tabelle = 'buchungen' AND aktion = 'angelegt' ORDER BY id LIMIT 1`).get();
  pruefe('Buchungstext im Protokoll', 'text' in JSON.parse(b.neu));

  raw.close();

  // ---------- 3. through the Mietshaus server (forwarding with a Claude token) ----------
  {
    const { starten } = require('../server/server.cjs');
    const srv = await starten({ modus: 'server', daten: path.join(ordner, 'server'), port: 0, geraet: { id: 'nas', name: 'NAS' }, mcp: require('../server/mcp-http.cjs').bearbeiten });
    const kopf = { 'Content-Type': 'application/json', 'X-Mietshaus': '1' };
    const r = await fetch(`${srv.url}/api/einrichten`, { method: 'POST', headers: kopf, body: JSON.stringify({ login: 'eva', name: 'Eva', passwort: 'geheim-genug-1' }) });
    const keks = r.headers.get('set-cookie').split(';')[0];
    const ruf = async (fn, ...args) => (await (await fetch(`${srv.url}/api/call`, { method: 'POST', headers: { ...kopf, Cookie: keks }, body: JSON.stringify({ fn, args }) })).json()).wert;
    const so = await ruf('neuesObjekt', { bezeichnung: 'Serverstraße 2', art: 'miete' });
    const token = await ruf('claudeToken');
    pruefe('Claude-Token erzeugt', /^mh_/.test(token ?? ''));
    pruefe('Ohne Token kein /mcp', (await fetch(`${srv.url}/mcp`, { method: 'POST', headers: kopf, body: '{}' })).status === 401);
    pruefe('Token nicht für die übrige API', (await fetch(`${srv.url}/api/call`, { method: 'POST', headers: { ...kopf, Authorization: `Bearer ${token}` }, body: JSON.stringify({ fn: 'objekte', args: ['miete'] }) })).status === 403);
    const c2 = new Client({ name: 'test', version: '1.0.0' });
    await c2.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(__dirname, '..', 'electron', 'mcp.cjs')],
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', MIETSHAUS_SERVER: srv.url, MIETSHAUS_TOKEN: token }, stderr: 'pipe' }));
    const werkzeuge = (await c2.listTools()).tools.map((t) => t.name);
    pruefe('Weiterleitung kennt die Werkzeuge', werkzeuge.includes('postfach_liste') && werkzeuge.includes('rechnung_buchen'), werkzeuge.length);
    const liste = JSON.parse((await c2.callTool({ name: 'objekte_liste', arguments: {} })).content[0].text);
    pruefe('Claude liest über den Server', liste.some((x) => x.bezeichnung === 'Serverstraße 2'));
    const t5 = (await c2.callTool({ name: 'person_anlegen', arguments: { vorname: 'Lea', nachname: 'Server' } })).content[0].text;
    pruefe('Claude schlägt über den Server vor', /^Vorschlag \d+ angelegt/.test(t5), t5);
    const sraw = srv.raw();
    const uebernommen = await ruf('vorschlagUebernehmen', Number(/\d+/.exec(t5)[0]));
    pruefe('… und nach der Freigabe steht die Person da', /^Person angelegt/.test(uebernommen ?? ''), uebernommen);
    // With the approval switched off Claude still writes directly, in the user's name.
    await ruf('setzeEinstellungen', { claude_freigabe: '0' });
    await c2.callTool({ name: 'person_anlegen', arguments: { vorname: 'Lea', nachname: 'Direkt' } });
    await ruf('setzeEinstellungen', { claude_freigabe: '1' });
    const eintrag = sraw.prepare(`SELECT quelle, benutzer FROM protokoll WHERE tabelle = 'personen' ORDER BY id DESC LIMIT 1`).get();
    pruefe('… als Claude für Eva protokolliert', eintrag?.quelle === 'claude' && eintrag?.benutzer === 1, JSON.stringify(eintrag));
    const kt2 = Object.fromEntries((await ruf('konten', so)).map((k) => [k.nr, k.id]));
    const t6 = (await c2.callTool({ name: 'buchen', arguments: { objekt_id: so, datum: '2026-10-02', text: 'Test über Server',
      positionen: [{ soll_konto_id: (await ruf('konten', so, 'kosten'))[0].id, haben_konto_id: kt2[1200], betrag_eur: 10 }] } })).content[0].text;
    pruefe('Buchung über den Server wird Vorschlag', /^Vorschlag \d+ angelegt/.test(t6) && (await ruf('vorschlaege', 'offen')).length === 1, t6);
    await c2.close();
    await srv.beenden();
  }

  fs.rmSync(ordner, { recursive: true, force: true });
  console.log(`Claude- und Rückgängig-Test: ${richtig} Prüfungen richtig, ${falsch} falsch.`);
  process.exit(falsch ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
