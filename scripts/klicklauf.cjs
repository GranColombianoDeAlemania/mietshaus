// Runs the click test in independent parts, at most three side by side: the areas of the page round and the letter, file
// and layout checks. Together they are exactly one full call of klicktest.cjs; a part that is missing counts as an error.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const out = path.resolve('.klicktest');
const TEILE = [
  { name: 'miete', env: { KLICK_ORT: 'miete' }, bereiche: ['miete'] },
  { name: 'weg', env: { KLICK_ORT: 'weg' }, bereiche: ['weg'] },
  { name: 'rest', env: { KLICK: '0' }, bereiche: ['rest'] },
  { name: 'projekte-finanzen', env: { KLICK_ORT: 'projekt,finanz,weg-projekt,weg-finanz' }, bereiche: ['projekt', 'finanz', 'weg-projekt', 'weg-finanz'] },
];
const ALLE = ['miete', 'projekt', 'finanz', 'weg', 'weg-projekt', 'weg-finanz', 'rest'];

const lauf = (teil) => new Promise((fertig) => {
  const beginn = Date.now(), log = path.join(out, `${teil.name}.log`), datei = fs.openSync(log, 'w');
  const kind = spawn(require('electron'), [path.join(__dirname, 'klicktest.cjs'), path.join(out, teil.name)], { env: { ...process.env, ...teil.env }, stdio: ['ignore', datei, datei] });
  kind.on('close', (code) => {
    fs.closeSync(datei);
    const text = fs.readFileSync(log, 'utf8');
    const fehlt = teil.bereiche.filter((b) => !text.includes(`Bereich: ${b}\n`));
    const ok = code === 0 && !fehlt.length && /^Klicktest: 0 Fehler\.$/m.test(text);
    console.log(`\n== ${teil.name}: ${ok ? 'in Ordnung' : 'FEHLER'} (${Math.round((Date.now() - beginn) / 1000)} s, Code ${code})${fehlt.length ? `, nicht gelaufen: ${fehlt.join(', ')}` : ''}`);
    console.log(text.split('\n').filter((z) => /^(FEHLER|Umfang|Klickrunde|Handy-Runde|Buchungsvorlagen|Dateien|Klicktest)/.test(z)).join('\n'));
    fertig({ ok, bereiche: teil.bereiche.filter((b) => !fehlt.includes(b)) });
  });
});

(async () => {
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const offen = [...TEILE], ergebnisse = [];
  await Promise.all([1, 2, 3].map(async () => { while (offen.length) ergebnisse.push(await lauf(offen.shift())); }));
  const gelaufen = ergebnisse.flatMap((e) => e.bereiche).sort();
  const vollstaendig = JSON.stringify(gelaufen) === JSON.stringify([...ALLE].sort());
  const gut = vollstaendig && ergebnisse.every((e) => e.ok);
  console.log(`\nKlicktest gesamt: ${gut ? '0 Fehler, alle Bereiche gelaufen.' : 'FEHLER, siehe oben.'}`);
  process.exit(gut ? 0 : 1);
})();
