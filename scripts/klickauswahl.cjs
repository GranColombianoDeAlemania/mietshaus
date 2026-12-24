// How much the click test does (owner's rule, 2026-12-15): in full – every page, every button, and the phone pass –
// on every second release (an even minor version, e.g. 0.36.0, before its tag exists) or with KLICK_UMFANG=voll.
// Otherwise a selection: every page is only opened (a cheap smoke test: it renders, has a title, no error), and the
// buttons are clicked only on the pages whose files changed since the last release – including the files they import.
// The letter and file checks always run: they find wrong content, not just broken pages.
// Bump the version before the release test, so the rule sees the release being prepared.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const wurzel = path.join(__dirname, '..');
const git = (...a) => { try { return execFileSync('git', a, { cwd: wurzel, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };

// The local files a source file imports, followed through (./x, ../x with .ts/.tsx).
function abhaengigkeiten(datei, gesehen = new Set()) {
  if (gesehen.has(datei) || !fs.existsSync(datei)) return gesehen;
  gesehen.add(datei);
  for (const m of fs.readFileSync(datei, 'utf8').matchAll(/(?:from|import\()\s*'(\.{1,2}\/[^']+)'/g)) {
    const basis = path.resolve(path.dirname(datei), m[1]);
    const ziel = ['', '.tsx', '.ts'].map((e) => basis + e).find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
    if (ziel) abhaengigkeiten(ziel, gesehen);
  }
  return gesehen;
}

// Page id → the view file that renders it, read from src/App.tsx (SEITEN and its lazy imports).
function seitenDateien(app = fs.readFileSync(path.join(wurzel, 'src/App.tsx'), 'utf8')) {
  const lader = new Map([...app.matchAll(/^const (v\w+) = \(\) => import\('\.\/views\/(\w+)'\)/gm)].map((m) => [m[1], m[2]]));
  const komponente = new Map([...app.matchAll(/^const (\w+) = ansicht\((v\w+), '\w+'\)/gm)].map((m) => [m[1], lader.get(m[2])]));
  const seiten = new Map();
  for (const m of app.matchAll(/^  \{ id: '([a-z]+)'.*$/gm)) {
    const dateien = [...m[0].matchAll(/<([A-Z]\w+)/g)].map((k) => komponente.get(k[1])).filter(Boolean);
    seiten.set(m[1], dateien.map((d) => path.join(wurzel, 'src/views', `${d}.tsx`)));
  }
  return seiten;
}

// huellen: [page id, all files it uses, its own view files]. A page's own view always picks that page, however many others import it
// (the inbox shares its viewer with a dozen pages and was left out for that).
function seitenWahl(huellen, geaendert) {
  const zahl = new Map();
  for (const [, alle] of huellen) for (const f of alle) zahl.set(f, (zahl.get(f) ?? 0) + 1);
  const basisDatei = (f) => zahl.get(f) >= huellen.length / 4;
  const seiten = new Set(huellen.filter(([, alle, eigene]) => eigene.some((f) => geaendert.has(f)) || [...alle].some((f) => geaendert.has(f) && !basisDatei(f))).map(([id]) => id));
  return { seiten, basisDatei };
}

function umfang(env = process.env) {
  const version = JSON.parse(fs.readFileSync(path.join(wurzel, 'package.json'), 'utf8')).version;
  const geradesRelease = Number(version.split('.')[1]) % 2 === 0 && version.endsWith('.0') && !git('tag', '--list', `v${version}`);
  const voll = env.KLICK_UMFANG === 'voll' || (env.KLICK_UMFANG !== 'auswahl' && geradesRelease);
  const basis = env.KLICK_BASIS || git('describe', '--tags', '--abbrev=0', '--match', 'v*');
  const geaendert = new Set([...git('diff', '--name-only', ...(basis ? [basis] : [])).split('\n'), ...git('ls-files', '--others', '--exclude-standard').split('\n')]
    .filter(Boolean).map((f) => path.join(wurzel, f)));
  // Base files a quarter of the pages or more import (the connection, the API, shared widgets) do not pick pages: opening every page in the
  // smoke test already runs them, and else nearly every change would mean the full round.
  const huellen = [...seitenDateien()].map(([id, dateien]) => { const alle = new Set(); for (const d of dateien) abhaengigkeiten(d, alle); return [id, alle, dateien]; });
  const { seiten, basisDatei } = seitenWahl(huellen, geaendert);
  const grund = env.KLICK_UMFANG === 'voll' ? 'KLICK_UMFANG=voll' : voll ? `Release ${version} (jedes zweite: voll)` : `Auswahl seit ${basis || 'Beginn'}`;
  return { voll, grund, seiten, geaenderteDateien: geaendert.size, basisGeaendert: [...geaendert].filter(basisDatei).map((f) => path.relative(wurzel, f)) };
}

module.exports = { umfang, seitenWahl, seitenDateien, abhaengigkeiten };
if (require.main === module) {
  const u = umfang();
  console.log(`${u.voll ? 'Voll' : 'Auswahl'} – ${u.grund}; ${u.geaenderteDateien} Dateien geändert; Seiten mit Klicks: ${u.voll ? 'alle' : [...u.seiten].join(', ') || 'keine'}${u.basisGeaendert.length ? `; Basisdateien (nur Rauchtest): ${u.basisGeaendert.join(', ')}` : ''}`);
}
