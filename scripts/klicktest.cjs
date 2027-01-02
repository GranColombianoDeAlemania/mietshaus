// Click test with the sample house of the calculation test: opens every page in every mode, clicks the buttons there,
// opens and closes dialogs, writes the important letters and files and checks their content
// (PDF text, SEPA XML against the ISO 20022 schemas, ZIP, CSV).
// Run: npm run build && npx electron scripts/klicktest.cjs <outdir>   (XSD=<folder with pain.*.xsd> for the schema check)
const { imFenster } = require('./uhr.cjs');
const { app } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { harness } = require('./harness.cjs');
const { umfang } = require('./klickauswahl.cjs');
const { unterschriftPruefen } = require('./beruehrung.cjs');
const U = umfang();

const out = path.resolve(process.argv[process.argv.length - 1]);
const { db, raw, o, w, V } = require('./rechentest.cjs');
const DATEIEN = path.join(out, 'dateien');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(DATEIEN, { recursive: true });
app.setPath('userData', path.join(out, 'profil')); // parts running side by side must not share localStorage

// scripts/klicklauf.cjs runs the test in parts side by side: KLICK_ORT names the areas of the page round (only these are
// clicked, then the files they made are checked); KLICK=0 leaves the page round out. Without either everything runs.
const ORTE = ['miete', 'projekt', 'finanz', 'weg', 'weg-projekt', 'weg-finanz'];
const TEIL = process.env.KLICK_ORT ? process.env.KLICK_ORT.split(',') : null;
if (TEIL?.some((x) => !ORTE.includes(x))) { console.log(`FEHLER Unbekannter Bereich in KLICK_ORT: ${process.env.KLICK_ORT}`); process.exit(1); }

// Sample data for SEPA and letters.
db.save('objekte', { id: o, iban: 'DE02120300000000202051', bic: 'BYLADEM1001', sepa_glaeubiger_id: 'DE98ZZZ09999999999', bank: 'Testbank' });
db.save('personen', { id: db.get('mietverhaeltnisse', V.v1.id).person_id, iban: 'DE89370400440532013000' });
db.save('mietverhaeltnisse', { id: V.v1.id, lastschrift: 1, sepa_mandat: 'M-001' });
db.save('mietverhaeltnisse', { id: V.v2.id, person2_id: db.save('personen', { anrede: 'Frau', vorname: 'Mia', nachname: 'Becker' }) });

let fehlerZahl = 0;
const meldeFehler = (...t) => { fehlerZahl++; console.log('FEHLER', ...t); };
let menueAntwort = null; // answer of the next native menu

const sauber = (n) => n.replace(/[^\wäöüÄÖÜß.-]+/g, '_');

app.commandLine.appendSwitch('lang', 'de-DE');
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  // The app's window onto an embedded server with the sample data; files land in the output folder instead of a dialog.
  const { win } = await harness({ db, raw, out, ueberschreiben: {
    speichern: (inhalt, name) => { fs.writeFileSync(path.join(DATEIEN, sauber(name)), typeof inhalt === 'string' ? inhalt : Buffer.from(inhalt)); return name; },
    kontextmenue: (eintraege) => { const a = menueAntwort; menueAntwort = null; return a && eintraege.some((x) => x.id === a) ? a : null; },
    // Letters filed in the archive and then opened: a copy goes to the output folder for the content checks.
    dateiOeffnen: (_url, name) => {
      const datei = path.basename(name);
      const titel = db.dokumentListe({ q: '' }).find((d) => d.datei === datei)?.titel ?? datei;
      fs.copyFileSync(path.join(out, 'dokumente', datei), path.join(DATEIEN, sauber(`${titel}${path.extname(datei)}`)));
      return name;
    },
    extern: () => {},
    ordnerWaehlen: () => null,
  } });
  win.webContents.on('console-message', (e) => {
    if (e.level === 'error' || e.level === 3) meldeFehler('Renderer:', e.message, e.sourceId?.split('/').pop(), e.lineNumber);
    else if (/^ALERT:/.test(e.message)) console.log('  Meldung:', e.message.slice(7, 220));
  });
  win.webContents.on('render-process-gone', (_e, d) => meldeFehler('Renderer abgestürzt:', d.reason));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const js = (s) => win.webContents.executeJavaScript(s).catch((e) => { meldeFehler('Skript:', s.slice(0, 120), e.message); return null; });
  const stubs = `window.confirm = () => true; window.alert = (m) => console.log('ALERT: ' + m); window.prompt = () => null;
    window.hvTest = { bestaetigen: () => true, hinweis: (m) => console.log('ALERT: ' + m) }; true`;
  await imFenster(win);
  await js(`localStorage.clear(); localStorage.setItem('thema', 'hell')`);
  await win.reload(); await wait(800); await js(stubs);
  const zu = async (ziel) => { await js(`window.dispatchEvent(new CustomEvent('hv-zu', { detail: ${JSON.stringify(ziel)} }))`); await wait(500); };
  const titel = () => js(`document.querySelector('main h1')?.textContent ?? ''`);
  const klick = (text, im = 'document') => js(`(() => { const r = ${im}; if (!r) return false; const b = [...r.querySelectorAll('button')].find((b) => b.textContent.trim() === ${JSON.stringify(text)} && !b.disabled); b?.click(); return !!b; })()`);
  const dialogZu = () => js(`(() => { const o = [...document.querySelectorAll('.overlay')].pop(); if (!o) return false;
    const b = [...o.querySelectorAll('button')].reverse().find((b) => /^(Schließen|Abbrechen)$/.test(b.textContent.trim())); if (b) b.click();
    else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; })()`);
  const eingabe = (sel, wert) => js(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); if (!i) return false;
    const proto = i.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : i.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(i, ${JSON.stringify(wert)}); i.dispatchEvent(new Event(i.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); return true; })()`);
  // Screenshots are only for looking at: a failed capture (a GPU hiccup) is tried once more, then noted and skipped.
  const shot = async (name) => {
    await wait(300);
    for (let i = 0; i < 2; i++) {
      try { fs.writeFileSync(path.join(out, name + '.png'), (await win.webContents.capturePage()).toPNG()); return; } catch (e) {
        if (i) console.log(`Bildschirmfoto ${name} fehlgeschlagen: ${e.message}`); else await wait(1500);
      }
    }
  };

  // A page never scrolls sideways as a whole; wide tables scroll on their own (F-085). Says by how much, and what sticks out.
  const zuBreit = () => js(`(() => { const m = document.querySelector('main'), d = m ? m.scrollWidth - m.clientWidth : 0; if (d <= 2) return null;
    const rand = m.getBoundingClientRect().left + m.clientWidth, e = [...m.querySelectorAll('*')].find((x) => x.offsetParent && x.getBoundingClientRect().right > rand + 1);
    return d + ' px' + (e ? ' (' + e.tagName.toLowerCase() + (e.getAttribute('class') ? '.' + e.getAttribute('class').split(' ')[0] : '') + ')' : ''); })()`);
  // The same for an open dialog in the width of a phone (F-146): what sticks out and does not lie in a box that scrolls on its own.
  const dialogZuBreit = async () => {
    const [breit, hoch] = win.getContentSize();
    win.setContentSize(375, 812); await wait(300);
    const zuViel = await js(`(() => { const o = [...document.querySelectorAll('.overlay')].pop(); if (!o) return null;
      const rand = o.getBoundingClientRect().left + o.clientWidth, rollt = (x) => { for (let p = x.parentElement; p && p !== o; p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible') return true; return false; };
      const e = [...o.querySelectorAll('*')].filter((x) => x.getClientRects().length && x.getBoundingClientRect().right > rand + 1 && !rollt(x)).pop();
      return e ? Math.round(e.getBoundingClientRect().right - rand) + ' px (' + e.tagName.toLowerCase() + (e.getAttribute('class') ? '.' + e.getAttribute('class').split(' ')[0] : '') + ' „' + e.textContent.trim().slice(0, 30) + '“)' : null; })()`);
    win.setContentSize(breit, hoch); await wait(200);
    return zuViel;
  };
  const ohneHaus = (m) => m === 'projekt' || m === 'finanz';
  console.log(`Umfang: ${U.voll ? 'voll' : 'Auswahl'} (${U.grund})${U.voll ? '' : `; Klicks auf: ${[...U.seiten].join(', ') || 'keiner Seite'}, alle übrigen Seiten nur geöffnet`}`);
  // ---------- 1. Every page, every button (in a selection: every page opened, buttons only on changed pages) ----------
  // Buttons that would remove the sample data needed later are left out.
  // Also moving records to the other world (Privat / WEG) and sorting inbox documents to one.
  const NICHT = /löschen|entfernen|storn|zurücksetzen|wiederherstellen|sicherung|festschreib|ausblenden|verbinden|abrufen|eingangsordner|beenden|kündigung|abschließen|^nach (privat|weg)$|^(privat|weg)$/i;
  let seitenZahl = 0, knopfZahl = 0, dialogZahl = 0;
  // Both worlds: Privat (rental houses, projects, finances) and WEG (owners' associations, their projects, business finances).
  for (const [ort, objektId, welt] of process.env.KLICK === '0' ? [] : [['miete', o, 'privat'], ['projekt', null, 'privat'], ['finanz', null, 'privat'], ['weg', w, 'weg'], ['projekt', null, 'weg'], ['finanz', null, 'weg']]) {
    const modus = ohneHaus(ort) && welt === 'weg' ? `weg-${ort}` : ort;
    if (TEIL && !TEIL.includes(modus)) continue;
    console.log(`Bereich: ${modus}`);
    await zu({ seite: ort === 'projekt' ? 'pcockpit' : ort === 'finanz' ? 'fcockpit' : 'uebersicht', modus: ort, welt, ...(objektId ? { objektId } : {}) });
    if (await js(`document.documentElement.dataset.welt`) !== welt) meldeFehler(`Welt nicht gewechselt: ${modus}`);
    // The click round may have chosen "Schlicht" or glass "Aus" in the settings: back to the defaults for each mode.
    await js(`localStorage.removeItem('symbole'); localStorage.removeItem('glas'); Object.assign(document.documentElement.dataset, { symbole: 'illustriert', glas: 'an' }); window.dispatchEvent(new Event('hv-anzeige'))`);
    // Every illustrated symbol (sidebar, modes, cockpit tiles) loads.
    await wait(700);
    const kaputt = await js(`[...document.querySelectorAll('img.bild')].filter((i) => !i.complete || !i.naturalWidth).map((i) => i.getAttribute('src'))`);
    if (kaputt?.length) meldeFehler(`Symbole fehlen (${modus}): ${kaputt.join(', ')}`);
    if (!(await js(`document.querySelectorAll('nav img.bild').length`))) meldeFehler(`Keine Symbole in der Seitenleiste (${modus})`);
    const eintraege = await js(`[...document.querySelectorAll('nav .eintrag:not(.kind)')].map((b) => b.textContent.trim())`);
    const seitenIds = await js(`[...document.querySelectorAll('nav .eintrag:not(.kind)')].map((b) => b.dataset.seite ?? '')`);
    for (const [ei, eintrag] of (eintraege ?? []).entries()) {
      // Click by page id: the sidebar can change while the round runs, so a position may point at a different entry.
      const sel = seitenIds?.[ei] ? `nav .eintrag:not(.kind)[data-seite="${seitenIds[ei]}"]` : null;
      const hin = async () => { await js(sel ? `document.querySelector('${sel}')?.click()` : `document.querySelectorAll('nav .eintrag:not(.kind)')[${ei}]?.click()`); await wait(450); await js(stubs); };
      await hin();
      // Lazy pages may still show the previous heading: give the new one up to 3 s to appear.
      const passt = (t) => t && (t.startsWith(eintrag) || t.endsWith(` – ${eintrag}`));
      let h1 = await titel();
      for (let n = 0; n < 15 && h1 && !passt(h1); n++) { await wait(200); h1 = await titel(); }
      seitenZahl++;
      if (!h1 && !(await js(`!!document.querySelector('main .leerzustand')`))) meldeFehler(`Seite ohne Überschrift: ${modus} / ${eintrag}`);
      // The sidebar and the page use the same word (F-075): the heading starts with the entry's label.
      if (h1 && !passt(h1))
        meldeFehler(`Seitenleiste „${eintrag}“, Überschrift „${h1}“: ${modus}`);
      const breite = await zuBreit();
      if (breite) meldeFehler(`Seite zu breit: ${modus} / ${eintrag}: ${breite}`);
      // Every visible form field has a name a screen reader can say (WCAG 1.3.1 / 4.1.2, F-068).
      const namenlos = await js(`[...document.querySelectorAll('main input:not([type=hidden]):not([type=checkbox]):not([type=radio]), main select, main textarea')]
        .filter((e) => e.offsetParent !== null && !e.closest('.overlay') && !(e.labels && e.labels.length) && !e.getAttribute('aria-label') && !e.getAttribute('aria-labelledby') && !e.getAttribute('title'))
        .map((e) => e.placeholder || e.type || e.tagName.toLowerCase())`);
      if (namenlos?.length) meldeFehler(`Feld ohne Namen für Screenreader: ${modus} / ${eintrag}: ${namenlos.join(' | ')}`);
      // Whatever reacts to a click can also be reached with Tab (WCAG 2.1.1, F-072).
      const nurMaus = await js(`[...document.querySelectorAll('main *, nav *')].filter((e) => { const k = Object.keys(e).find((x) => x.startsWith('__reactProps'));
          return k && typeof e[k]?.onClick === 'function' && !e.matches('button, a[href], input, select, textarea, summary, label, td.aktionen') && e.tabIndex < 0 && !e.closest('button, a[href], label, .overlay'); })
        .map((e) => e.tagName.toLowerCase() + (e.className ? '.' + String(e.className).split(' ')[0] : ''))`);
      if (nurMaus?.length) meldeFehler(`Nur mit der Maus erreichbar: ${modus} / ${eintrag}: ${[...new Set(nurMaus)].join(', ')}`);
      // A coloured dot with a character in it is hidden from screen readers; the level is said in words (WCAG 1.1.1, F-073).
      const punkte = await js(`[...document.querySelectorAll('main span.punkt')].filter((e) => e.textContent.trim() && e.getAttribute('aria-hidden') !== 'true').length`);
      if (punkte) meldeFehler(`Statuspunkt wird als Zeichen vorgelesen: ${modus} / ${eintrag} (${punkte}×)`);
      if (!U.voll && !U.seiten.has(seitenIds?.[ei])) continue;
      await shot(`seite-${modus}-${String(ei).padStart(2, '0')}`);
      const knoepfe = await js(`[...document.querySelectorAll('main button')].filter((b) => !b.closest('.overlay')).map((b) => b.textContent.trim() || b.title || '')`);
      for (let i = 0; i < Math.min(knoepfe?.length ?? 0, 45); i++) {
        const t = knoepfe[i];
        if (NICHT.test(t)) continue;
        const ok = await js(`(() => { const b = [...document.querySelectorAll('main button')].filter((b) => !b.closest('.overlay'))[${i}];
          if (!b || b.disabled || (b.textContent.trim() || b.title || '') !== ${JSON.stringify(t)}) return false; b.click(); return true; })()`);
        if (!ok) continue;
        knopfZahl++;
        await wait(350);
        const d = await js(`document.querySelector('.overlay h2')?.textContent ?? null`);
        if (d) {
          dialogZahl++;
          const zuViel = await dialogZuBreit();
          if (zuViel) meldeFehler(`Dialog zu breit für das Handy: ${modus} / ${eintrag} / ${d}: ${zuViel}`);
          await dialogZu(); await wait(250); await dialogZu(); await wait(150);
        }
        if ((await titel()) !== h1) await hin();
      }
    }
  }
  console.log(`Klickrunde: ${seitenZahl} Seiten, ${knopfZahl} Knöpfe, ${dialogZahl} Dialoge.`);
  // Display settings: "schlicht" shows line icons instead of the drawings, glass can be switched off and on.
  await js(`document.documentElement.dataset.symbole = 'schlicht'; window.dispatchEvent(new Event('hv-anzeige'))`); await wait(400);
  if (await js(`document.querySelectorAll('nav img.bild').length`)) meldeFehler('Symbole „schlicht“ zeigt noch Zeichnungen');
  if (!(await js(`document.querySelectorAll('nav .eintrag svg').length`))) meldeFehler('Symbole „schlicht“ zeigt keine Linien-Symbole');
  await js(`document.documentElement.dataset.symbole = 'illustriert'; document.documentElement.dataset.glas = 'aus'; window.dispatchEvent(new Event('hv-anzeige'))`); await wait(300);
  await shot('ohne-glas');
  await js(`document.documentElement.dataset.glas = 'an'; window.dispatchEvent(new Event('hv-anzeige'))`); await wait(300);

  rest: {
  if (TEIL) break rest;
  // ---------- 1b. Phone (E-15), only in the full round: the short menu, every page in it, read-only pages locked ----------
  if (U.voll) {
    const [breit, hoch] = win.getContentSize();
    win.setContentSize(375, 812); await wait(600);
    await zu({ seite: 'uebersicht', modus: 'miete', welt: 'privat', objektId: o });
    const kurz = await js(`[...document.querySelectorAll('.seitenleiste nav .eintrag:not(.kind)')].filter((b) => b.offsetParent).map((b) => b.dataset.seite ?? '')`) ?? [];
    if (!kurz.length || kurz.length > 20) meldeFehler(`Handy-Menü nicht kurz: ${kurz.length} Einträge`);
    for (const id of kurz.filter(Boolean)) {
      await zu({ seite: id, modus: 'miete', objektId: o }); await js(stubs);
      if (!(await titel()) && !(await js(`!!document.querySelector('main .leerzustand')`))) meldeFehler(`Handy: Seite ohne Überschrift: ${id}`);
    }
    if (await js(`[...document.querySelectorAll('.cockpit .nur-gross')].some((e) => e.offsetParent)`)) meldeFehler('Handy: Cockpit zeigt Kennzahlen');
    for (const [id, modus, objektId] of [['buchen', 'miete', o], ['nk', 'miete', o], ['wegabr', 'weg', w], ['wipl', 'weg', w]]) {
      await zu({ seite: id, modus, welt: modus === 'weg' ? 'weg' : 'privat', objektId }); await wait(400);
      const frei = await js(`(() => { const el = document.querySelector('main .nur-lesen'); if (!el) return null;
        return [...el.querySelectorAll('button:not(:disabled), textarea:not(:disabled), input:not(:disabled), select:not(:disabled)')]
          .filter((x) => !x.matches('.link, [role=tab]') && !(x.closest('.toolbar') && x.matches('select, input'))).map((x) => x.textContent.trim() || x.tagName); })()`);
      if (frei === null) meldeFehler(`Handy: ${id} nicht als nur-lesen markiert`);
      else if (frei.length) meldeFehler(`Handy: ${id} lässt bearbeiten: ${frei.slice(0, 5).join(', ')}`);
      await shot(`handy-${id}`);
    }
    // Every page of both worlds, also those behind "Alle Seiten": search and links open them on the phone too.
    let gemessen = 0;
    for (const [modus, objektId, welt] of [['miete', o, 'privat'], ['projekt', null, 'privat'], ['finanz', null, 'privat'], ['weg', w, 'weg']]) {
      await zu({ seite: modus === 'projekt' ? 'pcockpit' : modus === 'finanz' ? 'fcockpit' : 'uebersicht', modus, welt, ...(objektId ? { objektId } : {}) });
      for (const id of await js(`[...document.querySelectorAll('nav .eintrag:not(.kind)')].map((b) => b.dataset.seite ?? '').filter(Boolean)`) ?? []) {
        await zu({ seite: id, modus, welt, ...(objektId ? { objektId } : {}) }); gemessen++;
        const breite = await zuBreit();
        if (breite) meldeFehler(`Handy: Seite zu breit: ${modus} / ${id}: ${breite}`);
      }
    }
    console.log(`Handy-Runde: ${kurz.length} Menüseiten, 4 Seiten nur zum Ansehen, ${gemessen} Seiten auf Breite gemessen.`);
    win.setContentSize(breit, hoch); await wait(600);
    await zu({ seite: 'uebersicht', modus: 'miete', welt: 'privat', objektId: o });
  }

  // ---------- 1c. Signing with a finger (F-145) ----------
  await unterschriftPruefen({ win, js, wait, zu, db, objekt: o, vertrag: V.v1.id, meldeFehler, shot }).catch((e) => meldeFehler('Unterschrift abgebrochen:', e.message));
  await js(stubs);

  // ---------- 2. Detail pages ----------
  for (const z of [{ person: db.get('mietverhaeltnisse', V.v1.id).person_id }, { einheit: db.get('mietverhaeltnisse', V.v3b.id).einheit_id }, { vertrag: V.v2.id, typ: 'miete' },
    { vertrag: db.vertraege('eigentum', w)[0].id, typ: 'weg' }, { konto: db.kontoVon('miete', V.v1.id).id }]) {
    await zu(z);
    const h1 = await titel();
    if (!h1) meldeFehler('Detailseite ohne Überschrift', JSON.stringify(z));
    const reiter = await js(`document.querySelectorAll('main .reiter button').length`);
    for (let i = 0; i < reiter; i++) { await js(`document.querySelectorAll('main .reiter button')[${i}].click()`); await wait(300); }
    await shot(`detail-${Object.keys(z)[0]}`);
  }

  // ---------- 3. Letters and files ----------
  // Model letters: every built-in letter that a rented house and a WEG offer, written to all tenants or owners, with its
  // [gaps] filled in the fields above the text. Each one has to end in a PDF.
  const briefe = new Set();
  for (const [modus, objektId] of [['miete', o], ['weg', w]]) {
    await zu({ seite: 'briefe', modus, objektId }); await wait(300);
    for (const t of await js(`[...document.querySelectorAll('main .maske select option')].map((x) => x.value).filter(Boolean)`)) {
      if (briefe.has(t)) continue;
      briefe.add(t);
      await eingabe('main .maske select', t); await wait(80);
      const felder = await js(`document.querySelectorAll('main .luecken input, main .luecken textarea').length`);
      for (let i = 0; i < felder; i++) {
        await js(`(() => { const f = document.querySelectorAll('main .luecken input, main .luecken textarea')[${i}];
          Object.getOwnPropertyDescriptor(f.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value').set.call(f, f.type === 'date' ? '2026-12-01' : 'Angabe ${i + 1}');
          f.dispatchEvent(new Event('input', { bubbles: true })); })()`); await wait(15);
      }
      await js(`(() => { const i = [...document.querySelectorAll('main label.check')].find((l) => /Alle (Mieter|Eigentümer)/.test(l.textContent))?.querySelector('input'); if (i && !i.checked) i.click(); })()`); await wait(60);
      const vorher = fs.readdirSync(DATEIEN).length;
      await js(`[...document.querySelectorAll('main button')].find((b) => /als PDF$/.test(b.textContent.trim()) && !b.disabled)?.click()`);
      let da = false;
      for (let i = 0; i < 60 && !da; i++) { await wait(100); da = fs.readdirSync(DATEIEN).length > vorher; }
      if (!da) meldeFehler(`Musterbrief „${t}“: kein PDF`);
    }
  }
  console.log(`Musterbriefe: ${briefe.size}`);
  if (briefe.size < 45) meldeFehler(`Nur ${briefe.size} Musterbriefe angeboten`);
  await wait(500);
  // Certificates from the contract page (native menu answered by the test).
  for (const t of ['Mietbescheinigung', 'Mietschuldenfreiheitsbescheinigung', 'Wohnungsgeberbestätigung (§ 19 BMG)']) {
    await zu({ vertrag: V.v2.id, typ: 'miete' });
    menueAntwort = t;
    await js(`[...document.querySelectorAll('main button')].find((b) => b.textContent.trim() === 'Brief')?.click()`); await wait(1800);
  }
  // Rent adjustment letters (increase, graduated, indexed).
  for (const k of ['v1', 'v2', 'v4']) {
    await zu({ seite: 'anpassung', modus: 'miete', objektId: o });
    await js(`[...document.querySelectorAll('main tr')].find((t) => t.textContent.includes(${JSON.stringify(db.get('personen', db.get('mietverhaeltnisse', V[k].id).person_id).nachname)}))?.querySelector('td.aktionen button')?.click()`); await wait(600);
    await js(`[...document.querySelectorAll('.overlay tbody tr')].pop()?.querySelector('td.aktionen button')?.click()`); await wait(800);
    if (!(await js(`!!document.querySelector('.overlay .pruefliste, .overlay .maske')`))) meldeFehler(`Briefdialog ${k} nicht geöffnet`);
    if (k === 'v1') {
      await eingabe('.overlay input[placeholder^="z. B. Mietspiegel"]', 'Berliner Mietspiegel 2026');
      await eingabe('.overlay input[placeholder^="z. B. Baujahr"]', 'Feld H 3: Altbau bis 1918, 60–90 m², mittlere Lage');
      const felder = await js(`[...document.querySelectorAll('.overlay label')].map((l) => l.textContent)`);
      for (const [label, wert] of [['Spanne von', '7,10'], ['Mittelwert', '9,80'], ['Spanne bis', '12,10']]) {
        const i = felder?.findIndex((x) => x.startsWith(label));
        if (i >= 0) await js(`(() => { const inp = document.querySelectorAll('.overlay label')[${i}].querySelector('input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(inp, ${JSON.stringify(wert)}); inp.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      }
      await wait(300);
    }
    // With today's receipt the dates of the older adjustments are too early: the letter must be blocked, then the real receipt date is set.
    const zugang = { v1: '2025-04-20', v4: '2026-08-20' }[k];
    if (zugang) {
      await wait(400);
      if (!(await js(`[...document.querySelectorAll('.overlay button')].find((b) => b.textContent.trim() === 'Brief erstellen und ablegen')?.disabled`)))
        meldeFehler(`Brief ${k}: zu frühes Datum wird nicht blockiert`);
      await eingabe('.overlay input[type=date]', zugang); await wait(600);
    }
    const pruef = await js(`[...document.querySelectorAll('.overlay .pruefliste li')].map((l) => l.className + ': ' + l.textContent)`);
    console.log(`Brief ${k}:`, (pruef ?? []).map((x) => x.slice(0, 110)).join('\n   '));
    await shot(`brief-anpassung-${k}`);
    await klick('Brief erstellen und ablegen', "[...document.querySelectorAll('.overlay')].pop()"); await wait(2000);
    await dialogZu(); await wait(200); await dialogZu();
  }
  // Service-charge statement 2025, owners' statement, budget plan.
  await zu({ seite: 'nk', modus: 'miete', objektId: o });
  // Guided steps: fuel and CO2 is the third step (after period and hot water), then on to „Berechnen“.
  await klick('3 Brennstoff & CO₂'); await wait(300);
  const nkFelder = await js(`[...document.querySelectorAll('main .maske label')].map((l) => l.textContent)`);
  for (const [label, wert] of [['CO₂-Ausstoß', '18000'], ['CO₂-Kosten', '990,00']]) {
    const i = nkFelder?.findIndex((x) => x.startsWith(label));
    if (i >= 0) await js(`(() => { const inp = document.querySelectorAll('main .maske label')[${i}].querySelector('input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(inp, ${JSON.stringify(wert)}); inp.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  }
  await klick('Weiter'); await wait(300);
  await klick('Berechnen'); await wait(800); await shot('nk-2025');
  await klick('Abrechnungen als PDF'); await wait(3500);
  await zu({ seite: 'wegabr', modus: 'weg', objektId: w });
  await klick('Berechnen'); await wait(800);
  await klick('Abrechnung als PDF'); await wait(3000);
  // Dunning run.
  await zu({ seite: 'op', modus: 'miete', objektId: o });
  await js(`[...document.querySelectorAll('main button')].find((b) => /^Mahnlauf/.test(b.textContent.trim()))?.click()`); await wait(600);
  await js(`[...document.querySelectorAll('.overlay button')].find((b) => /erstellen/i.test(b.textContent) && !b.disabled)?.click()`); await wait(3000);
  await dialogZu();
  // SEPA direct debit.
  await zu({ seite: 'bank', modus: 'miete', objektId: o });
  await klick('SEPA-Lastschrift'); await wait(500);
  await js(`[...document.querySelectorAll('main button')].find((b) => /^SEPA-Datei erstellen/.test(b.textContent.trim()) && !b.disabled)?.click()`); await wait(800);
  // Tax adviser package (ZIP) from the tax guard.
  await zu({ seite: 'auswertung', modus: 'miete', objektId: o });
  await js(`[...document.querySelectorAll('main .tabs button')].find((b) => b.textContent.trim() === 'Steuer-Wächter')?.click()`); await wait(500);
  await klick('Paket erstellen …'); await wait(1500);
  // DATEV and tax adviser package.
  await zu({ seite: 'export', modus: 'miete', objektId: o });
  const exporte = await js(`document.querySelectorAll('main td.aktionen button').length`);
  for (let i = 0; i < exporte; i++) { await js(`document.querySelectorAll('main td.aktionen button')[${i}].click()`); await wait(1200); }

  // ---------- 3b. Booking templates and the check (E-22) ----------
  // Every template the rented house and the WEG offer is chosen in the form, the open account picked, and booked; then all
  // of it is confirmed under „Zu prüfen“. A template saved from the form comes back with its split.
  const angeboten = new Set();
  for (const [modus, objektId] of [['miete', o], ['weg', w]]) {
    await zu({ seite: 'buchen', modus, objektId }); await wait(300);
    await klick('Neue Buchung'); await wait(300);
    for (const t of await js(`[...document.querySelectorAll('main .maske select')][0].querySelectorAll('option').length ? [...document.querySelector('main .maske select').options].map((x) => x.value).filter(Boolean) : []`)) {
      angeboten.add(t);
      await eingabe('main .maske select', t); await wait(80);
      // An account the template leaves open (tenant, owner): the first one offered.
      await js(`(async () => { for (const i of document.querySelectorAll('main .positionen .kontowahl input')) if (!i.value) {
        i.dispatchEvent(new FocusEvent('focusin', { bubbles: true })); await new Promise((r) => setTimeout(r, 40));
        i.closest('.kontowahl').querySelector('[role=option]')?.click(); await new Promise((r) => setTimeout(r, 40)); } })()`);
      const zeilen = await js(`document.querySelectorAll('main .positionen tbody input.num').length`);
      for (let i = 0; i < zeilen; i++) await js(`(() => { const f = document.querySelectorAll('main .positionen tbody input.num')[${i}];
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(f, '${i + 1},00'); f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      const vorher = db.buchungenPruefliste(objektId).length;
      await wait(40); await klick('Buchen', `document.querySelector('main .panel')`);
      let da = false;
      for (let i = 0; i < 30 && !da; i++) { await wait(60); da = db.buchungenPruefliste(objektId).length === vorher + 1; }
      if (!da) meldeFehler(`Buchungsvorlage „${t}“: nicht gebucht – ${await js(`document.querySelector('main .panel .meldung')?.textContent ?? ''`)}`);
    }
    if (modus === 'miete') {
      await eingabe('main .maske select', 'Wasser und Abwasser'); await wait(100);
      for (const [i, x] of ['60,00', '40,00'].entries()) await js(`(() => { const f = document.querySelectorAll('main .positionen tbody input.num')[${i}];
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(f, '${x}'); f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await klick('Als Vorlage speichern…'); await wait(300);
      await eingabe('.overlay input', 'Stadtwerke Test'); await wait(100);
      await js(`[...document.querySelectorAll('.overlay button')].find((b) => /^Speichern$/.test(b.textContent.trim()))?.click()`); await wait(500);
      const eigene = db.liste('buchungsvorlagen', { objekt_id: objektId }, 'titel')[0];
      if (eigene?.titel !== 'Stadtwerke Test') meldeFehler('Eigene Buchungsvorlage nicht gespeichert');
      await eingabe('main .maske select', ''); await wait(80);
      await eingabe('main .maske select', `e${eigene?.id}`); await wait(150);
      await js(`(() => { const f = [...document.querySelectorAll('main .maske label')].find((l) => /^Gesamtbetrag/.test(l.textContent))?.querySelector('input'); if (!f) return;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(f, '50,00'); f.dispatchEvent(new Event('input', { bubbles: true })); })()`); await wait(150);
      const teile = await js(`[...document.querySelectorAll('main .positionen tbody input.num')].map((x) => x.value).join(' ')`);
      if (teile !== '30,00 20,00') meldeFehler(`Eigene Vorlage teilt 50,00 falsch auf: ${teile}`);
      await shot('buchungsvorlage');
    }
    await klick('Schließen', `document.querySelector('main .panel')`); await wait(150);
    await js(`[...document.querySelectorAll('main .tabs button')].find((b) => /^Zu prüfen/.test(b.textContent))?.click()`); await wait(300);
    await shot(`zu-pruefen-${modus}`);
    await js(`document.querySelectorAll('main .zu-pruefen input[type=checkbox]').forEach((c) => c.click())`); await wait(200);
    await js(`[...document.querySelectorAll('main button')].find((b) => /als geprüft bestätigen$/.test(b.textContent.trim()) && !b.disabled)?.click()`); await wait(700);
    if (db.buchungenPruefliste(objektId).length) meldeFehler(`Zu prüfen (${modus}): ${db.buchungenPruefliste(objektId).length} Buchungen nicht bestätigt`);
  }
  console.log(`Buchungsvorlagen: ${angeboten.size}`);
  if (angeboten.size < 36) meldeFehler(`Nur ${angeboten.size} Buchungsvorlagen angeboten`);

  // ---------- 4. Dark mode, narrow window ----------
  await js(`document.documentElement.dataset.thema = 'dunkel'`);
  for (const z of [{ seite: 'uebersicht', modus: 'miete' }, { vertrag: V.v1.id, typ: 'miete' }, { seite: 'buchen', modus: 'miete', objektId: o }]) { await zu(z); await shot(`dunkel-${z.seite ?? 'vertrag'}`); }
  await js(`document.documentElement.dataset.thema = 'hell'`);
  win.setSize(900, 800); await wait(400);
  for (const z of [{ seite: 'uebersicht', modus: 'miete' }, { seite: 'op', modus: 'miete', objektId: o }, { person: db.get('mietverhaeltnisse', V.v1.id).person_id }]) {
    await zu(z);
    const breit = await js(`document.querySelector('main').scrollWidth > document.querySelector('main').clientWidth + 2`);
    if (breit) console.log('  Hinweis: waagerechtes Scrollen bei schmalem Fenster auf', z.seite ?? Object.keys(z)[0]);
    await shot(`schmal-${z.seite ?? Object.keys(z)[0]}`);
  }

  console.log('Bereich: rest');
  }

  // ---------- 5. Content of the generated files ----------
  const pdfjs = await import(pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')).href);
  const text = async (datei) => {
    const task = pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(datei)), verbosity: 0 });
    const doc = await task.promise;
    let t = '';
    for (let i = 1; i <= doc.numPages; i++) t += (await (await doc.getPage(i)).getTextContent()).items.map((x) => x.str).join(' ') + '\n';
    await task.destroy();
    return t;
  };
  const dateien = fs.readdirSync(DATEIEN);
  const pdfs = dateien.filter((f) => f.endsWith('.pdf'));
  console.log(`Dateien: ${dateien.length} (${pdfs.length} PDF)`);
  const inhalt = {};
  for (const f of pdfs) {
    let t = '';
    try { t = await text(path.join(DATEIEN, f)); } catch (e) { meldeFehler(`PDF ${f} nicht lesbar:`, e.message); continue; }
    inhalt[f] = t;
    const kaputt = t.match(/undefined|NaN|\[object|Invalid Date|null\b|\{[a-z_]+\}/);
    if (kaputt) meldeFehler(`PDF ${f}: enthält „${kaputt[0]}“ – …${t.slice(Math.max(0, kaputt.index - 60), kaputt.index + 40).replace(/\s+/g, ' ')}…`);
    const luecke = t.match(/\[(?:Datum|Beschreibung|Betrag|Uhrzeit|Grund)[^\]]*\]/);
    if (luecke) meldeFehler(`PDF ${f}: Lücke ${luecke[0]} steht noch im Brief`);
    if (t.replace(/\s/g, '').length < 80) meldeFehler(`PDF ${f}: fast leer`);
  }
  const finde = (re) => Object.entries(inhalt).find(([f]) => re.test(f));
  const erwarte = (re, muster, name) => {
    const d = finde(re);
    if (!d) return meldeFehler(`PDF fehlt: ${name}`);
    for (const m of muster) if (!m.test(d[1].replace(/\s+/g, ' '))) meldeFehler(`PDF ${d[0]}: „${m.source}“ fehlt`);
  };
  if (!TEIL) {
    erwarte(/Mieterhöhungsverlangen/i, [/§ 558 BGB/, /Berliner Mietspiegel 2026/, /Kappungsgrenze/, /Zustimmung zur Mieterhöhung/, /§ 561 BGB/], 'Mieterhöhungsverlangen');
    erwarte(/Indexmiete/i, [/§ 557b/, /VPI/, /121,7/, /124,5/], 'Indexanpassung');
    erwarte(/Mietstaffel/i, [/§ 557a/, /630,00/], 'Staffel');
    erwarte(/Mietbescheinigung/i, [/Jonas Becker und Mia Becker/, /Unterschrift/], 'Mietbescheinigung');
    erwarte(/Wohnungsgeber/i, [/§ 19/, /Einzug/, /50\.000/], 'Wohnungsgeberbestätigung');
    erwarte(/^Betriebskostenabrechnung/i, [/Grundsteuer/, /CO₂|CO2/], 'Betriebskostenabrechnung');
  }
  // ---------- All houses first (E-35), and the phone (E-35): with a second house, so at the very end ----------
  if (!TEIL) {
    // A paper put to a running task keeps it when it is filed (F-163), and the invoice of its contractor is offered it (E-44).
    {
      const vk = db.save('vorgaenge', { titel: 'Pumpe im Keller', objekt_id: o, kategorie: 'Schaden / Reparatur', status: 'offen', prioritaet: 2 });
      db.schadenPosten(vk, { art: 'auftrag', firma: 'Kesselbau Nord GmbH', titel: 'Pumpe', betrag_ct: 41650, datum: '2026-12-01' });
      const papier = (titel, typ, text, x = {}) => { const { id } = db.dokumentNeu({ titel, name: `${titel}.pdf`, datei: `${titel}.pdf`, groesse: 1, sha256: titel }); db.analyseSpeichern(id, text, 1, false); db.dokumentSpeichern({ id, titel, typ, objekt_id: o, ...x }); return id; };
      const re = papier('Kesselrechnung', 'Rechnung', 'Kesselbau Nord GmbH\nRechnung Nr. K-77\nGesamtbetrag 416,50 €', { absender: 'Kesselbau Nord GmbH' }), br = papier('Gartenbrief', 'Anfrage', 'ich habe eine Frage zur Gartennutzung.');
      await win.reload(); await wait(1200); await js(stubs);
      for (const [titel, id, knopf] of [['Kesselrechnung', re, 'Zuordnen'], ['Gartenbrief', br, 'Vorgang anlegen']]) {
        await zu({ seite: 'postfach', welt: 'privat' }); await wait(500);
        const druecke = (t) => js(`(() => { const b = [...document.querySelectorAll('.dokformular button')].find((x) => x.textContent.trim().startsWith(${JSON.stringify(t)})); b?.click(); return !!b; })()`);
        await js(`(() => { const e = [...document.querySelectorAll('.postfach-korb *')].find((x) => !x.children.length && x.textContent.trim() === ${JSON.stringify(titel)}); (e?.closest('button, li, [role=button]') ?? e)?.click(); })()`); await wait(900);
        const da = await druecke(knopf); await wait(900);
        // The button names kind and house, and stays in view however long the form is (E-45).
        const ziel = await js(`(() => { const z = document.querySelector('.dokformular .knopf-ziel'); const r = z?.getBoundingClientRect(); return { text: z?.textContent ?? null, da: !!r && r.bottom <= innerHeight && r.top >= 0 }; })()`);
        if (!ziel.text?.includes(' · ') || ziel.text.includes('ohne') || !ziel.da) meldeFehler('Postfach: Knopf zum Ablegen ohne Ziel oder nicht zu sehen', JSON.stringify(ziel));
        const abgelegt = await druecke('Ablegen und weiter'); await wait(900);
        const d = db.dokument(id);
        if (!da || !abgelegt || d.status !== 'abgelegt' || !d.vorgang_id || (id === re && d.vorgang_id !== vk)) meldeFehler(`Postfach: ${titel} verliert den Vorgang beim Ablegen`, JSON.stringify([da, abgelegt, d.status, d.vorgang_id]));
        if (d.vorgang_id) db.save('vorgaenge', { id: d.vorgang_id, status: 'erledigt' });
      }
    }
    const h2 = db.neuesObjekt({ bezeichnung: 'Zweithaus Birkenweg', art: 'miete', strasse: 'Birkenweg 2', plz: '10115', ort: 'Berlin' });
    // A paper filed with the wrong house is found in the archive and moved only by the click (E-45).
    {
      const papier = (i, haus, nr) => { const { id } = db.dokumentNeu({ titel: `Ablage ${i}`, name: `Ablage ${i}.pdf`, datei: `ablage${i}.pdf`, groesse: 1, sha256: `ablage${i}` });
        db.analyseSpeichern(id, `Stadtwerke Musterstadt\nVerbrauchsabrechnung Strom\nVertragskonto ${nr}\nVerbrauch ${1000 + i} kWh Arbeitspreis Grundpreis Abschlag`, 1, false);
        db.dokumentSpeichern({ id, titel: `Ablage ${i}`, typ: 'Abrechnung', objekt_id: haus, status: 'abgelegt' }); return id; };
      for (let i = 0; i < 24; i++) papier(i, i % 2 ? o : h2, i % 2 ? '2011112222' : '2033334444');
      const daneben = papier(99, h2, '2011112222');
      await win.reload(); await wait(1200); await js(stubs);
      await zu({ seite: 'archiv', welt: 'privat' }); await wait(600);
      const klick = (t, wo = '') => js(`(() => { const b = [...document.querySelectorAll('${wo} button')].find((x) => x.textContent.trim().startsWith(${JSON.stringify(t)})); b?.click(); return !!b; })()`);
      await klick('Ablage prüfen', 'main'); await wait(1500);
      const zeile = await js(`[...document.querySelectorAll('[role=dialog] tbody tr')].map((x) => x.textContent).filter((x) => x.includes('Ablage 99')).length`);
      const vorher = db.dokument(daneben).objekt_id;
      await js(`[...document.querySelectorAll('[role=dialog] tbody tr')].find((x) => x.textContent.includes('Ablage 99'))?.querySelector('td:last-child button')?.click()`); await wait(700);
      if (zeile !== 1 || vorher !== h2 || db.dokument(daneben).objekt_id !== o) meldeFehler('Archiv: falsch Abgelegtes', JSON.stringify([zeile, vorher, db.dokument(daneben).objekt_id, o]));
      await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await wait(300);
      // „Alles neu lesen“ (E-48): a finding is shown with both values and taken over by the click.
      const fund = papier(98, o, '2011112222');
      db.neuLesenStarten({ abgelegt: true }); db.neuLesenAnhalten();
      db.neuLesenErgebnis(fund, `${db.dokument(fund).text}\nRechnungsbetrag 77,10 €`, 1, false);
      await klick('Alles neu lesen', 'main'); await wait(900);
      const neu = await js(`[...document.querySelectorAll('[role=dialog] tbody tr')].map((x) => x.textContent).find((x) => x.includes('Ablage 98') && x.includes('77,10'))`);
      await js(`[...document.querySelectorAll('[role=dialog] tbody tr')].find((x) => x.textContent.includes('77,10'))?.querySelector('td:last-child button')?.click()`); await wait(900);
      if (!neu || db.dokument(fund).betrag_ct !== 7710) meldeFehler('Archiv: Alles neu lesen', JSON.stringify([neu, db.dokument(fund).betrag_ct]));
      await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await wait(300);
    }
    // „Sichere ablegen“ (E-49) and „Ohne Beleg“ (E-50): offered with a reason, done only by the click.
    {
      const klick = (t, wo = '') => js(`(() => { const b = [...document.querySelectorAll('${wo} button')].find((x) => x.textContent.trim().startsWith(${JSON.stringify(t)})); b?.click(); return !!b; })()`);
      const neu = (n, text, x = {}) => { const { id } = db.dokumentNeu({ titel: n, name: `${n}.pdf`, datei: `${n}.pdf`, groesse: 1, sha256: n }); db.analyseSpeichern(id, text, 1, true); if (Object.keys(x).length) db.dokumentSpeichern({ id, ...x }); return id; };
      const kessel = (nr, ort) => `Kesselbau Nord GmbH\nRechnung Nr. ${nr}\nRechnungsdatum 14.03.2025\nLeistungsort: ${ort}\nWartung der Gastherme\nGesamtbetrag 119,00 €`;
      const sicher = neu('Sammel 1', kessel('S-1', 'Birkenweg 2, 10115 Berlin')), anderes = neu('Sammel 2', kessel('S-2', 'Birkenweg 2, 10115 Berlin')), unsicher = neu('Sammel 3', 'Einladung zum Sommerfest');
      await zu({ seite: 'postfach', welt: 'privat' }); await wait(600);
      await klick('Sichere ablegen', 'main'); await wait(1500);
      const st = await js(`({ text: document.querySelector('[role=dialog]')?.innerText ?? '', da: [...document.querySelectorAll('[role=dialog] .sicher-liste li')].length })`);
      const haken = await js(`(() => { const li = [...document.querySelectorAll('[role=dialog] .sicher-liste li')].find((x) => x.textContent.includes('S-2') || x.querySelector('input')?.getAttribute('aria-label')?.includes(${JSON.stringify(db.dokument(anderes).titel)})); if (!li) return false; li.querySelector('input').click(); return true; })()`);
      await wait(200);
      const vorher = [sicher, anderes, unsicher].map((id) => db.dokument(id).status).join();
      await js(`document.querySelector('[role=dialog] button.primary')?.click()`); await wait(900);
      const nachher = [sicher, anderes].filter((id) => db.dokument(id).status === 'abgelegt' && db.dokument(id).objekt_id === h2).length;
      if (!haken || vorher !== 'postfach,postfach,postfach' || nachher !== 1 || db.dokument(unsicher).status !== 'postfach') meldeFehler('Postfach: Sichere ablegen', JSON.stringify([haken, vorher, nachher, st]).slice(0, 500));
      await js(`(() => { const d = [...document.querySelectorAll('[role=dialog], [role=alertdialog]')].at(-1); [...(d?.querySelectorAll('button') ?? [])].find((x) => /^(OK|Ok|Schließen|Verstanden)$/.test(x.textContent.trim()))?.click(); })()`); await wait(300);
      await js(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await wait(300);
      const konto = (k) => db.konten(h2).find((x) => x.klasse === k).id, vor = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
      const b = db.buchen({ objekt_id: h2, datum: vor(20), text: 'KESSELBAU NORD GMBH Klicktest', positionen: [{ soll_id: konto('kosten'), haben_id: konto('geld'), betrag_ct: 45600 }] });
      const beleg = neu('Belegluecke', 'Kesselbau Nord GmbH', { typ: 'Rechnung', objekt_id: h2, absender: 'Kesselbau Nord GmbH', betrag_ct: 45600, datum: vor(34), status: 'abgelegt' });
      await zu({ seite: 'buchen', modus: 'miete', welt: 'privat', objektId: h2 }); await wait(700);
      await klick('Ohne Beleg', 'main'); await wait(700);
      const zeile = await js(`[...document.querySelectorAll('.ohne-beleg li')].map((x) => x.innerText).find((x) => x.includes('Klicktest')) ?? ''`);
      const frei = db.dokument(beleg).buchung_id;
      await js(`[...([...document.querySelectorAll('.ohne-beleg li')].find((x) => x.innerText.includes('Klicktest'))?.querySelectorAll('button') ?? [])].find((x) => x.textContent === 'Verknüpfen')?.click()`); await wait(700);
      const weg = await js(`![...document.querySelectorAll('.ohne-beleg li')].some((x) => x.innerText.includes('Klicktest'))`);
      if (!/Passt dazu/.test(zeile) || frei != null || db.dokument(beleg).buchung_id !== b || !weg) meldeFehler('Buchungen: Ohne Beleg', JSON.stringify([zeile, frei, db.dokument(beleg).buchung_id, b, weg]).slice(0, 500));
      // For all houses in one list, with the number in the tab and the house as heading (E-52).
      db.buchen({ objekt_id: h2, datum: vor(18), text: 'Lücke Zwei Klicktest', positionen: [{ soll_id: konto('kosten'), haben_id: konto('geld'), betrag_ct: 12300 }] });
      await zu({ seite: 'buchen', modus: 'miete', welt: 'privat', objektId: null }); await wait(900);
      const reiter = await js(`[...document.querySelectorAll('main .tabs button')].map((x) => x.textContent).find((x) => x.startsWith('Ohne Beleg')) ?? ''`);
      await klick('Ohne Beleg', 'main'); await wait(700);
      const unter = await js(`(() => { const li = [...document.querySelectorAll('.ohne-beleg li')].find((x) => x.innerText.includes('Lücke Zwei')); return [li?.closest('section').querySelector('h2')?.textContent ?? '', document.querySelectorAll('.ohne-beleg li').length]; })()`);
      if (!unter[0].startsWith(db.get('objekte', h2).bezeichnung) || reiter !== `Ohne Beleg (${unter[1]})`) meldeFehler('Buchungen: Ohne Beleg für alle Häuser', JSON.stringify([reiter, unter]));
      // An open invoice of last year shows with this year chosen (F-170).
      const altRechnung = neu('Vorjahresrechnung', 'Malerbetrieb Pinsel', { typ: 'Rechnung', objekt_id: h2, absender: 'Malerbetrieb Pinsel', betrag_ct: 9900, datum: `${new Date().getFullYear() - 1}-01-15`, status: 'abgelegt' });
      await zu({ seite: 'rechnungen', modus: 'miete', welt: 'privat' }); await wait(700);
      if (!await js(`document.querySelector('main table').innerText.includes('Malerbetrieb Pinsel')`)) meldeFehler('Rechnungen: offene aus dem Vorjahr fehlt');
      // Jago makes room for a button under him and comes back (not on the phone, where he is in the header).
      const jago = `(document.querySelector('.jago-schwebend')?.classList.contains('am-rand') ?? null)`;
      await js(`document.querySelector('main').insertAdjacentHTML('beforeend', '<button id="unter-jago" style="position:fixed;right:40px;bottom:40px">x</button>')`); await wait(500);
      const gewichen = await js(jago);
      await js(`document.getElementById('unter-jago').remove()`); await wait(1200);
      if (!gewichen || await js(jago)) meldeFehler('Jago weicht Knöpfen nicht aus', JSON.stringify([gewichen, await js(jago)]));
      // Hidden texts far down the page must not make the whole window scroll (F-172).
      const hoehe = await js(`(() => { const m = document.querySelector('main'); m.insertAdjacentHTML('beforeend', '<div id="tief" style="height:4000px"></div><span class="sr-only" id="tief2">x</span>');
        const d = document.scrollingElement, h = [d.scrollHeight, innerHeight]; document.getElementById('tief').remove(); document.getElementById('tief2').remove(); return h; })()`);
      if (hoehe[0] > hoehe[1]) meldeFehler('Fenster rollt neben dem Inhalt', JSON.stringify(hoehe));
      // More papers than one piece of the list: all are counted and come while scrolling (F-169).
      const viele = Array.from({ length: 320 }, (_, i) => neu(`Menge ${i}`, 'x'));
      await zu({ seite: 'postfach', welt: 'privat' }); await wait(1200);
      const stand = `[Number(document.querySelector('.postfach .toolbar .hinweis').textContent.replace(/\\D/g, '')), document.querySelectorAll('.postfach-korb li.eintrag').length]`;
      const [warten, zuerst] = await js(stand);
      for (let i = 0; i < 4; i++) { await js(`(() => { const k = document.querySelector('.korb-liste'); k.scrollTop = k.scrollHeight; })()`); await wait(500); }
      const [, zuletzt] = await js(stand);
      if (warten !== db.postfachAnzahl() || warten <= 300 || zuerst >= zuletzt || zuletzt !== warten) meldeFehler('Postfach: lange Liste', JSON.stringify([warten, db.postfachAnzahl(), zuerst, zuletzt]));
      db.dokumentLoeschen([...viele, altRechnung]); db.dokumentEndgueltig([...viele, altRechnung]);
    }
    const v1 = db.save('vorgaenge', { titel: 'Licht im ersten Haus', objekt_id: o, status: 'offen', prioritaet: 2 });
    const v2 = db.save('vorgaenge', { titel: 'Licht im zweiten Haus', objekt_id: h2, status: 'offen', prioritaet: 2 });
    void v1;
    await win.reload(); await wait(1200); await js(stubs);
    await zu({ seite: 'uebersicht', modus: 'miete', welt: 'privat' });
    const menue = async (id) => { await js(`document.querySelector('nav .eintrag[data-seite="${id}"]').click()`); await wait(700); };
    const stand = () => js(`({ wahl: document.querySelector('.seiten-hauswahl input')?.value, haeuser: document.querySelectorAll('.hausblock').length, text: document.querySelector('main').innerText })`);
    const pruefe = (name, ok, x) => { if (!ok) meldeFehler(`Alle Häuser: ${name}`, JSON.stringify(x)?.slice(0, 200)); };
    await menue('vorgaenge');
    let st = await stand();
    pruefe('Menü zeigt nicht alle', st.wahl === 'Alle Häuser' && st.haeuser === 2 && /ersten Haus/.test(st.text) && /zweiten Haus/.test(st.text), st);
    // A hidden window gets no focus event of its own.
    await js(`(() => { const i = document.querySelector('.seiten-hauswahl input'); i.dispatchEvent(new FocusEvent('focusin', { bubbles: true })); i.focus(); })()`); await wait(300);
    await js(`[...document.querySelectorAll('.seiten-hauswahl .option')].find((x) => /Zweithaus/.test(x.textContent))?.click()`); await wait(700);
    st = await stand();
    pruefe('Auswahl filtert nicht', st.haeuser === 0 && !/ersten Haus/.test(st.text) && /zweiten Haus/.test(st.text), st);
    await menue('einheiten');
    pruefe('nächste Seite behält das Haus', (await stand()).wahl === 'Alle Häuser', await stand());
    await zu({ vorgang: v2 }); await wait(900);
    pruefe('Link auf einen Vorgang landet im falschen Haus', /Zweithaus/.test((await stand()).wahl), await stand());
    await dialogZu(); await zu({ seite: 'uebersicht' }); await zu({ seite: 'buchen', aktion: 'neue-buchung' });
    pruefe('Neue Buchung fragt nicht nach dem Haus', await js(`/Für welches Haus/.test(document.body.innerText)`), '');
    await js(`[...document.querySelectorAll('[role=dialog] button')].find((b) => /Zweithaus/.test(b.textContent))?.click()`); await wait(700);
    pruefe('Neue Buchung im falschen Haus', /Zweithaus/.test((await stand()).wahl), await stand());
    const [breit, hoch] = win.getContentSize();
    win.setContentSize(375, 812); await wait(400);
    await zu({ objekt: o }); await wait(500);
    const kopf = await js(`document.querySelector('.detailtext h1').getBoundingClientRect().height`);
    if (kopf > 100) meldeFehler(`Handy: Name des Hauses läuft über ${Math.round(kopf)} px Höhe`);
    await zu({ seite: 'zaehler', objektId: o }); await klick('Ablesung erfassen'); await wait(500);
    const feld = await js(`(() => { const r = document.querySelector('.overlay input.zelle')?.getBoundingClientRect(); return r ? Math.round(innerWidth - r.right) : null; })()`);
    if (feld == null || feld < 0) meldeFehler(`Handy: Feld für den neuen Zählerstand außerhalb des Bildes (${feld})`);
    await shot('handy-ablesung'); await dialogZu();
    // The phone app (E-36): „Heute“, the bar, Jago in the header, lists as short rows that unfold.
    const leiste = async (t) => { await js(`[...document.querySelectorAll('.handyleiste button')].find((b) => b.textContent.includes(${JSON.stringify(t)}))?.click()`); await wait(800); };
    await leiste('Heute');
    if (!(await js(`document.querySelectorAll('.heute .heute-knopf').length === 4 && !document.querySelector('.heute .cockpit')`))) meldeFehler('Handy: Seite „Heute“ fehlt oder ist überladen');
    await shot('handy-heute');
    await js(`document.querySelector('.heute-mehr')?.click()`); await wait(300);
    if (!(await js(`!!document.querySelector('.heute .cockpit')`))) meldeFehler('Handy: „Mehr anzeigen“ zeigt das Cockpit nicht');
    await leiste('Häuser');
    if ((await js(`document.querySelectorAll('main tr[data-zeile="zu"]').length`)) !== 2) meldeFehler('Handy: Häuser nicht als kurze Zeilen');
    await js(`document.querySelector('main tr[data-zeile] td').click()`); await wait(800);
    if (!(await js(`!!document.querySelector('main .detailkopf')`))) meldeFehler('Handy: Tipp auf ein Haus öffnet es nicht');
    await zu({ seite: 'personen' });
    await js(`document.querySelector('main tr[data-zeile="zu"] td[data-kurz="name"]').click()`); await wait(300);
    if (!(await js(`!!document.querySelector('main tr[data-zeile="auf"] td.aktionen button')?.offsetParent`))) meldeFehler('Handy: Zeile klappt nicht auf');
    const breiteTabellen = await js(`[...document.querySelectorAll('main table')].filter((t) => t.scrollWidth > t.clientWidth + 2).length`);
    if (breiteTabellen) meldeFehler('Handy: Liste muss seitlich geschoben werden');
    if (await js(`!!document.querySelector('.jago-schwebend')?.offsetParent || !document.querySelector('.kopf-jago')?.offsetParent`)) meldeFehler('Handy: Jago nicht in der Kopfleiste');
    win.setContentSize(breit, hoch); await wait(500);
    if (await js(`!!document.querySelector('[data-zeile], [data-kurzzeilen]')`)) meldeFehler('Kurze Zeilen bleiben am großen Bildschirm');
  }
  // SEPA XML against the ISO 20022 schema.
  for (const f of dateien.filter((x) => x.endsWith('.xml'))) {
    const art = /<Document xmlns="urn:iso:std:iso:20022:tech:xsd:(pain\.\d{3}\.\d{3}\.\d{2})"/.exec(fs.readFileSync(path.join(DATEIEN, f), 'utf8'))?.[1];
    const xsd = process.env.XSD && art && path.join(process.env.XSD, `${art}.xsd`);
    if (!xsd || !fs.existsSync(xsd)) { console.log(`  ${f}: ${art ?? 'kein SEPA'} – Schema nicht vorhanden, nicht geprüft`); continue; }
    try { execFileSync('xmllint', ['--noout', '--schema', xsd, path.join(DATEIEN, f)], { stdio: 'pipe' }); console.log(`  ${f}: gültig nach ${art}`); }
    catch (e) { meldeFehler(`${f}: ungültig nach ${art}`, String(e.stderr).slice(0, 400)); }
  }
  if (!TEIL && !dateien.some((f) => f.endsWith('.xml'))) meldeFehler('Keine SEPA-Datei erzeugt');
  for (const f of dateien.filter((x) => x.endsWith('.zip'))) {
    try { console.log(`  ${f}:`, execFileSync('python3', ['-I', '-c', 'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); print(z.testzip() or "ok", len(z.namelist()))', path.join(DATEIEN, f)]).toString().trim()); }
    catch (e) { meldeFehler(`${f}: ZIP kaputt`); }
  }
  for (const f of dateien.filter((x) => /\.(csv|txt)$/i.test(x))) {
    const t = fs.readFileSync(path.join(DATEIEN, f), 'latin1');
    if (/undefined|NaN/.test(t)) meldeFehler(`${f}: enthält undefined/NaN`);
    console.log(`  ${f}: ${t.split(/\r?\n/).length} Zeilen`);
  }

  console.log(`\nKlicktest: ${fehlerZahl} Fehler.`);
  app.exit(fehlerZahl ? 1 : 0);
});
