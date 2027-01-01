// The signature of a handover protocol with a finger on a phone-sized window: real touch events of the browser engine, not
// simulated clicks (F-145). Part of the click test. The picture itself is measured: where on the pad there is ink.
async function unterschriftPruefen({ win, js, wait, zu, db, objekt, vertrag, meldeFehler, shot }) {
  const [breit, hoch] = win.getContentSize();
  const cdp = win.webContents.debugger;
  const id = db.uebergabeNeu({ einheit_id: db.get('mietverhaeltnisse', vertrag).einheit_id, vertrag_id: vertrag, art: 'einzug', datum: '2026-12-01' });
  win.setContentSize(375, 700); await wait(400);
  const schonDa = cdp.isAttached(); // the click test's clock (uhr.cjs) uses it too
  if (!schonDa) cdp.attach('1.3');
  await cdp.sendCommand('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  const pruefe = (name, ok, ist) => { if (!ok) meldeFehler(`Unterschrift: ${name}`, JSON.stringify(ist)); };
  const feld = async (n = 0) => {
    await js(`document.querySelectorAll('.unterschrift-feld')[${n}].scrollIntoView({ block: 'center', behavior: 'instant' }); true`); await wait(300);
    return js(`(() => { const r = document.querySelectorAll('.unterschrift-feld')[${n}].getBoundingClientRect(); return { x: r.left, y: r.top, b: r.width, h: r.height }; })()`);
  };
  const touch = (type, ...p) => cdp.sendCommand('Input.dispatchTouchEvent', { type, touchPoints: p.map(([x, y, nr = 0]) => ({ x, y, id: nr })) });
  // From a to b in shares of the pad; without an end the finger stays down.
  const strich = async (f, a, b, ende = 'touchEnd') => {
    const p = (t) => [f.x + f.b * (a[0] + (b[0] - a[0]) * t), f.y + f.h * (a[1] + (b[1] - a[1]) * t)];
    await touch('touchStart', p(0));
    for (let i = 1; i <= 8; i++) await touch('touchMove', p(i / 8));
    // The finger rests before it lifts: a fast swipe crashes Electron's invisible test window (fling, use after free), not the app.
    await wait(150); await touch('touchMove', p(1));
    if (ende) await touch(ende);
    await wait(120);
  };
  // The box around the ink, in shares of the pad.
  const tinte = (n = 0) => js(`(() => { const c = document.querySelectorAll('.unterschrift-feld')[${n}], d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let l = 1e9, r = -1, o = 1e9, u = -1;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 60) { l = Math.min(l, x); r = Math.max(r, x); o = Math.min(o, y); u = Math.max(u, y); }
    return r < 0 ? null : [l / c.width, o / c.height, r / c.width, u / c.height].map((z) => Math.round(z * 100)); })()`);
  const nahe = (ist, soll) => !!ist && soll.every((z, i) => Math.abs(ist[i] - z) <= 4);
  const knopf = (text) => js(`(() => { const b = [...document.querySelectorAll('.overlay button')].find((b) => b.textContent.trim() === ${JSON.stringify(text)} && !b.disabled); b?.click(); return !!b; })()`);

  await zu({ seite: 'uebergabe', modus: 'miete', welt: 'privat', objektId: objekt }); await wait(300);
  await js(`document.querySelector('main tr.klickbar')?.click()`); await wait(1500); // the dialog puts the cursor into its first field a moment later
  if (!(await js(`document.querySelectorAll('.unterschrift-feld').length`))) { meldeFehler('Unterschrift: kein Feld im Protokoll'); return; }

  // The test window is never in front: the first touch gives it the cursor in the first field and rolls there. A tap on the title takes that.
  const h = await js(`(() => { const r = document.querySelector('.overlay h2').getBoundingClientRect(); return { x: r.left + 5, y: r.top + 5 }; })()`);
  await touch('touchStart', [h.x, h.y]); await touch('touchEnd'); await wait(300);

  let f = await feld();
  const oben = f.y;
  await strich(f, [0.2, 0.2], [0.8, 0.8]);
  pruefe('Strich liegt unter dem Finger', nahe(await tinte(), [20, 20, 80, 80]), await tinte());
  pruefe('Seite rollt beim Schreiben nicht mit', Math.abs((await js(`document.querySelector('.unterschrift-feld').getBoundingClientRect().top`)) - oben) < 2);
  await shot?.('handy-unterschrift');
  // E-32: nobody presses „Zwischenspeichern“: a signature is stored at once, what was typed a moment later.
  pruefe('Unterschrift ist sofort gespeichert', !!db.uebergabe(id).unterschrift_mieter);
  // The system takes the finger away (notification, edge gesture): what is on the pad counts, and nothing goes on drawing.
  f = await feld(1);
  await strich(f, [0.3, 0.5], [0.6, 0.5], 'touchCancel');
  await wait(300);
  const u1 = db.uebergabe(id);
  pruefe('beide Unterschriften gespeichert, auch die unterbrochene', !!u1.unterschrift_mieter && !!u1.unterschrift_vermieter, [!!u1.unterschrift_mieter, !!u1.unterschrift_vermieter]);
  await js(`(() => { const t = [...document.querySelectorAll('.overlay textarea')].pop(); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, 'Schrank bleibt'); t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await wait(1700);
  const u2 = db.uebergabe(id);
  pruefe('Eingabe speichert sich selbst, die Unterschriften bleiben', u2.notiz === 'Schrank bleibt' && !!u2.unterschrift_mieter && !!u2.unterschrift_vermieter, u2.notiz);
  pruefe('der Knopf sagt „Gespeichert“', await js(`[...document.querySelectorAll('.overlay button')].some((b) => b.textContent.trim() === 'Gespeichert' && b.disabled)`));
  // Turning the phone changes the width of the pad: the ink stays, undistorted, and new strokes still land under the finger.
  win.setContentSize(740, 700); await wait(700);
  await js(`document.querySelectorAll('.unterschrift-feld')[0].closest('div').querySelector('button').click()`); await wait(200);
  f = await feld();
  await strich(f, [0.2, 0.3], [0.8, 0.7]);
  pruefe('nach dem Drehen liegt der Strich unter dem Finger', nahe(await tinte(), [20, 30, 80, 70]), await tinte());
  win.setContentSize(375, 700); await wait(700);
  const t = await tinte();
  pruefe('zurückgedreht ist die ganze Unterschrift noch da', !!t && t[2] > 60 && t[2] < 90, t);
  const rand = await js(`(() => { const o = document.querySelector('.overlay'); return [...o.querySelectorAll('.dialog *')].filter((x) => x.getClientRects().length && x.getBoundingClientRect().right > o.clientWidth + 1
    && !x.parentElement.closest('table')).map((x) => x.tagName + '.' + x.className + ' ' + Math.round(x.getBoundingClientRect().right)).slice(0, 6); })()`);
  pruefe('Protokoll passt auf den Bildschirm', !rand?.length, rand);
  // A second finger or the ball of the hand does not draw a line across.
  await js(`document.querySelectorAll('.unterschrift-feld')[0].closest('div').querySelector('button').click()`); await wait(200);
  f = await feld();
  const p1 = [f.x + f.b * 0.2, f.y + f.h * 0.5, 1], p2 = [f.x + f.b * 0.9, f.y + f.h * 0.9, 2];
  await touch('touchStart', p1); await touch('touchMove', [p1[0] + 20, p1[1], 1]); await touch('touchStart', [p1[0] + 20, p1[1], 1], p2);
  await touch('touchMove', [p1[0] + 40, p1[1], 1], [p2[0] - 5, p2[1], 2]); await touch('touchEnd'); await wait(120);
  const z = await tinte();
  pruefe('zweiter Finger zeichnet nicht mit', !!z && z[2] < 50 && z[3] < 60, z);
  // A tap leaves a dot (the one on the i), so what counts as signed is also seen.
  await js(`document.querySelectorAll('.unterschrift-feld')[0].closest('div').querySelector('button').click()`); await wait(200);
  pruefe('Löschen leert das Feld', (await tinte()) === null);
  f = await feld();
  await touch('touchStart', [f.x + f.b / 2, f.y + f.h / 2]); await touch('touchEnd'); await wait(120);
  pruefe('ein Tippen setzt einen Punkt', !!(await tinte()));

  await cdp.sendCommand('Emulation.setTouchEmulationEnabled', { enabled: false });
  if (!schonDa) cdp.detach();
  await wait(300);
  await js(`window.hvTest = { ...(window.hvTest ?? {}), bestaetigen: () => true }; true`);
  await knopf('Schließen'); await wait(300);
  win.setContentSize(breit, hoch); await wait(400);
  console.log('Unterschrift mit dem Finger geprüft.');
}

module.exports = { unterschriftPruefen };
