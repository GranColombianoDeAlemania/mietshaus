// The tests' clock: their sample data and hand-calculated results belong to the end of 2026, so they run as of then, whatever
// day it is (the turn of the year broke them: claims for 2025 lapse on 31.12.2026). The clock runs on from there, for
// JavaScript and for SQLite's 'now' alike. Load it before electron/db.cjs. Another day: TESTTAG=2027-06-01
const sqlite = require('node:sqlite');
const Echt = Date;
const versatz = Echt.parse(`${process.env.TESTTAG || '2026-12-30'}T12:00:00`) - Echt.now();
const jetzt = () => Echt.now() + versatz;

globalThis.Date = class Date extends Echt {
  constructor(...a) { if (a.length) super(...a); else super(jetzt()); }
  static now() { return jetzt(); }
};

const rechner = new sqlite.DatabaseSync(':memory:');
const Basis = sqlite.DatabaseSync;
sqlite.DatabaseSync = class DatabaseSync extends Basis {
  constructor(...a) {
    super(...a);
    for (const name of ['date', 'time', 'datetime', 'strftime', 'julianday']) {
      const fest = new Map(); // one statement per number of arguments
      this.function(name, { varargs: true }, (...w) => {
        const ab = name === 'strftime' ? 1 : 0;
        if (w.length === ab) w.push('now');
        if (String(w[ab]).toLowerCase() === 'now') w[ab] = new Echt(jetzt()).toISOString().slice(0, 23).replace('T', ' ');
        if (!fest.has(w.length)) fest.set(w.length, rechner.prepare(`SELECT ${name}(${w.map(() => '?').join(', ')}) AS x`));
        return fest.get(w.length).get(...w).x;
      });
    }
  }
};

// The same day in a window of the click test, from its next load on.
module.exports.imFenster = async (win) => {
  win.webContents.debugger.attach('1.3');
  await win.webContents.debugger.sendCommand('Page.enable');
  await win.webContents.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', { source: `{ const Echt = Date, v = ${versatz};
    globalThis.Date = class Date extends Echt { constructor(...a) { if (a.length) super(...a); else super(Echt.now() + v); } static now() { return Echt.now() + v; } }; }` });
};
