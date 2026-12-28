// Papers in a muddle (E-40): one contract as five photos, or a scan with three letters in it. Claude only names which page
// belongs where; the new PDFs are built in the app when the user accepts (src/seitenbau.ts), the old files go to the bin.
const path = require('node:path');
const PDF_ODER_BILD = /\.(pdf|png|jpe?g|webp|gif|bmp)$/i;

const HAND = ['objekt_id', 'einheit_id', 'person_id', 'projekt_id', 'typ', 'datum', 'faellig', 'betrag_ct', 'absender', 'rechnungsnr', 'iban'];
const ALLES = [...HAND, 'titel', 'zusammenfassung'];
const quellen = (a) => [...new Set([...a.ergebnisse.flatMap((e) => e.seiten), ...(a.weglassen ?? [])].map((s) => s.dokument_id))];

// Every page of every file involved has exactly one place, so nothing can get lost.
function pruefen(db, a) {
  const docs = new Map();
  for (const id of quellen(a)) {
    const d = db.dokument(id);
    if (!d || d.status === 'papierkorb') throw new Error(`Dokument ${id} gibt es nicht (mehr).`);
    if (d.buchung_id) throw new Error(`„${d.titel}“ ist schon gebucht und bleibt, wie es ist.`);
    if (d.erechnung) throw new Error(`„${d.titel}“ ist eine E-Rechnung. Ihre Daten gingen beim Umbauen verloren.`);
    if (!PDF_ODER_BILD.test(path.extname(d.datei))) throw new Error(`„${d.titel}“ ist weder PDF noch Bild.`);
    if (d.analyse !== 'fertig') throw new Error(`„${d.titel}“ ist noch nicht gelesen.`);
    docs.set(id, d);
  }
  const gesehen = new Set();
  for (const s of [...a.ergebnisse.flatMap((e) => e.seiten), ...(a.weglassen ?? [])]) {
    const d = docs.get(s.dokument_id), n = d.seiten || 1, nr = s.seite ?? 1;
    if (nr < 1 || nr > n) throw new Error(`„${d.titel}“ (Dokument ${d.id}) hat nur ${n} Seite${n === 1 ? '' : 'n'}, nicht Seite ${nr}.`);
    const key = `${d.id}:${nr}`;
    if (gesehen.has(key)) throw new Error(`Seite ${nr} von „${d.titel}“ (Dokument ${d.id}) kommt doppelt vor.`);
    gesehen.add(key);
  }
  const fehlt = [...docs.values()].flatMap((d) => Array.from({ length: d.seiten || 1 }, (_, i) => i + 1).filter((nr) => !gesehen.has(`${d.id}:${nr}`)).map((nr) => `Seite ${nr} von „${d.titel}“ (Dokument ${d.id})`));
  if (fehlt.length) throw new Error(`Diese Seiten fehlen: ${fehlt.slice(0, 20).join(', ')}. Jede Seite gehört in ein Ergebnis oder mit Grund unter weglassen.`);
  db.dokumenteZusammenfuegbar([...docs.keys()]);
  return docs;
}

// ganz: the result is one file just as it is, so that file stays and nothing is built.
function plan(db, a) {
  const docs = pruefen(db, a);
  const seite = (s) => { const d = docs.get(s.dokument_id); return { dokument_id: d.id, seite: s.seite ?? 1, drehen: s.drehen ?? 0, datei: d.datei, name: d.name, titel: d.titel, von: d.seiten || 1 }; };
  return {
    ergebnisse: a.ergebnisse.map((e) => {
      const seiten = e.seiten.map(seite), [s] = seiten;
      return { titel: e.titel, typ: e.typ ?? null, seiten, ganz: seiten.length === s.von && seiten.every((x, i) => x.dokument_id === s.dokument_id && x.seite === i + 1 && !x.drehen) ? s.dokument_id : null };
    }),
    weglassen: (a.weglassen ?? []).map((s) => ({ ...seite(s), grund: s.grund ?? null })),
  };
}

// neu: the built documents in the order of the results. ablegen: files one document with what Claude found out about it.
function abschliessen(db, a, neu, ablegen) {
  const p = plan(db, a);
  if (neu.length !== p.ergebnisse.length || neu.some((id, i) => !id || (p.ergebnisse[i].ganz && p.ergebnisse[i].ganz !== id))) throw new Error(`Es fehlen neue Dokumente: ${p.ergebnisse.length} waren vorgesehen.`);
  const vergeben = new Set(p.ergebnisse.map((e) => e.ganz).filter(Boolean));
  p.ergebnisse.forEach((e, i) => {
    // What the user had entered on a file that goes into this document as a whole stays (E-41).
    const hand = {};
    for (const id of new Set(e.seiten.map((s) => s.dokument_id))) {
      if (e.ganz || e.seiten.filter((s) => s.dokument_id === id).length < e.seiten.find((s) => s.dokument_id === id).von) continue;
      const d = db.dokument(id), erkannt = db.selbstErkannt(id);
      for (const k of HAND) if (d[k] != null && d[k] !== '' && !erkannt(k)) hand[k] ??= d[k];
    }
    // A file spread over several documents hands its links on to the first of them.
    const alte = [...new Set(e.seiten.map((s) => s.dokument_id))].filter((id) => !vergeben.has(id));
    alte.forEach((id) => vergeben.add(id));
    if (alte.length) db.dokumenteZusammengefuegt(neu[i], alte);
    const { seiten, ...angaben } = a.ergebnisse[i];
    // The new file has nothing of its own yet: its values were only handed on by its pages.
    const { betrag_ct, ...rest } = hand;
    ablegen(db, { ...angaben, ...rest, ...(betrag_ct != null ? { betrag_eur: betrag_ct / 100 } : {}), id: neu[i] }, { ersetzen: e.ganz ? [] : ALLES });
  });
  const rest = quellen(a).filter((id) => !vergeben.has(id));
  if (rest.length) db.dokumentLoeschen(rest);
  return p.ergebnisse.length;
}

module.exports = { quellen, pruefen, plan, abschliessen };
