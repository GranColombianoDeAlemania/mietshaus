// Reads a PDF in a process of its own (F-151). Drawing scanned pages keeps a processor busy without a pause; inside the
// server nobody got an answer meanwhile, and a large scan took memory the server never gave back.
const { fork } = require('node:child_process');
const os = require('node:os');
const GRENZE = 15 * 60_000;

if (process.env.MIETSHAUS_PDF_LESEN && process.send) {
  process.once('message', async ({ datei, seiten }) => {
    let antwort;
    try { const pdf = require('./pdf.cjs'), daten = require('node:fs').readFileSync(datei); antwort = { wert: await (seiten ? pdf.pdfSeitenZeichnen(daten, seiten) : pdf.pdfLesen(daten)) }; } catch (e) { antwort = { fehler: String(e?.message ?? e) }; }
    process.send(antwort, () => process.exit(0));
  });
}

function getrennt(auftrag) {
  return new Promise((ok, nein) => {
    const kind = fork(__filename, [], { serialization: 'advanced', execArgv: [], stdio: ['ignore', 'ignore', 'inherit', 'ipc'], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', MIETSHAUS_PDF_LESEN: '1' } });
    const uhr = setTimeout(() => kind.kill('SIGKILL'), GRENZE);
    // Whoever works in the app goes first.
    try { os.setPriority(kind.pid, 10); } catch { /* not allowed here */ }
    let fertig = false;
    const ende = (fn, x) => { if (fertig) return; fertig = true; clearTimeout(uhr); fn(x); };
    kind.on('message', (m) => (m.fehler ? ende(nein, new Error(m.fehler)) : ende(ok, m.wert)));
    kind.on('error', (e) => ende(nein, e));
    kind.on('exit', () => ende(nein, new Error('Das PDF ließ sich nicht lesen, vermutlich ist es zu groß.')));
    kind.send(auftrag, (e) => { if (e) ende(nein, e); });
  });
}
const mitBuffer = (seiten) => seiten.map((s) => (s.bild ? { ...s, bild: Buffer.from(s.bild) } : s));
const pdfGetrenntLesen = (datei) => getrennt({ datei }).then((r) => ({ ...r, seiten: mitBuffer(r.seiten) }));
const pdfSeitenGetrennt = (datei, seiten) => getrennt({ datei, seiten }).then(mitBuffer);
module.exports = { pdfGetrenntLesen, pdfSeitenGetrennt };
