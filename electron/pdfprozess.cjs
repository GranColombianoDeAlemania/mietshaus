// Reads a PDF in a process of its own (F-151). Drawing scanned pages keeps a processor busy without a pause; inside the
// server nobody got an answer meanwhile, and a large scan took memory the server never gave back.
const { fork } = require('node:child_process');
const os = require('node:os');
const GRENZE = 15 * 60_000;

if (process.env.MIETSHAUS_PDF_LESEN && process.send) {
  process.once('message', async (datei) => {
    let antwort;
    try { antwort = { wert: await require('./pdf.cjs').pdfLesen(require('node:fs').readFileSync(datei)) }; } catch (e) { antwort = { fehler: String(e?.message ?? e) }; }
    process.send(antwort, () => process.exit(0));
  });
}

function pdfGetrenntLesen(datei) {
  return new Promise((ok, nein) => {
    const kind = fork(__filename, [], { serialization: 'advanced', execArgv: [], stdio: ['ignore', 'ignore', 'inherit', 'ipc'], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', MIETSHAUS_PDF_LESEN: '1' } });
    const uhr = setTimeout(() => kind.kill('SIGKILL'), GRENZE);
    // Whoever works in the app goes first.
    try { os.setPriority(kind.pid, 10); } catch { /* not allowed here */ }
    let fertig = false;
    const ende = (fn, x) => { if (fertig) return; fertig = true; clearTimeout(uhr); fn(x); };
    kind.on('message', (m) => (m.fehler ? ende(nein, new Error(m.fehler)) : ende(ok, { ...m.wert, seiten: m.wert.seiten.map((s) => (s.bild ? { ...s, bild: Buffer.from(s.bild) } : s)) })));
    kind.on('error', (e) => ende(nein, e));
    kind.on('exit', () => ende(nein, new Error('Das PDF ließ sich nicht lesen, vermutlich ist es zu groß.')));
    kind.send(datei, (e) => { if (e) ende(nein, e); });
  });
}
module.exports = { pdfGetrenntLesen };
