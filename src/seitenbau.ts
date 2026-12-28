// Builds the PDFs of a proposal that puts pages in order (electron/claudeSeiten.cjs). A file that stays as it is is not
// rebuilt. The pages are drawn one at a time, a long scan would not fit in a phone's memory.
import { call, type Row } from './api';
import { anfrage } from './bruecke';
import { alsJpeg, bildLaden, drehen, verkleinern } from './scan';
import { pdfAusJpegs, pdfSeiten, type JpegSeite } from './pdfbau';

const umwandeln = async (f: Blob) => (await anfrage('/api/jpeg', { roh: f, typ: 'application/octet-stream' })).blob();

async function seiteBauen(s: Row, laden: (datei: string, titel: string) => Promise<Blob>): Promise<JpegSeite> {
  const quelle = await laden(s.datei, s.titel);
  let c: HTMLCanvasElement;
  if (/\.pdf$/i.test(s.datei)) {
    const r = await pdfSeiten(quelle, [s.seite]);
    if (!r.seiten[0]) throw new Error(`Seite ${s.seite} von „${s.titel}“ ließ sich nicht laden.`);
    c = r.seiten[0];
  } else {
    const b = await bildLaden(quelle, umwandeln);
    try { c = verkleinern(b); } finally { b.close(); }
  }
  c = drehen(c, s.drehen / 90);
  return { jpeg: new Uint8Array(await (await alsJpeg(c, 0.85)).arrayBuffer()), breite: c.width, hoehe: c.height };
}

export async function seitenplanUebernehmen(vorschlagId: number): Promise<string> {
  const plan: Row = await call('seitenplan', vorschlagId);
  // Only the file in use is kept: neighbouring pages mostly come from the same one.
  let letzte: { datei: string; blob: Blob } | null = null;
  const laden = async (datei: string, titel: string) => {
    if (letzte?.datei !== datei) {
      const r = await fetch(`/dateien/dokument/${encodeURIComponent(datei)}`, { credentials: 'same-origin' });
      if (!r.ok) throw new Error(`„${titel}“ ließ sich nicht laden.`);
      letzte = { datei, blob: await r.blob() };
    }
    return letzte.blob;
  };
  const ids: number[] = [], neu: number[] = [];
  try {
    for (const e of plan.ergebnisse as Row[]) {
      if (e.ganz) { ids.push(e.ganz); continue; }
      const seiten: JpegSeite[] = [];
      for (const s of e.seiten as Row[]) seiten.push(await seiteBauen(s, laden));
      const name = `${String(e.titel).replace(/[/\\:*?"<>|]/g, '-').slice(0, 120)}.pdf`;
      const [x] = await window.hv.importieren([new File([pdfAusJpegs(seiten)], name, { type: 'application/pdf' })], { status: 'postfach', titel: e.titel });
      if (!x) throw new Error(`„${e.titel}“ ließ sich nicht speichern.`);
      ids.push(x.id);
      if (!x.doppelt) neu.push(x.id);
    }
    return await call('seitenplanUebernehmen', vorschlagId, ids);
  } catch (e) {
    // Nothing half done: the copies built so far go to the bin, the original pages were not touched.
    for (const id of neu) await window.hv.dokumentLoeschen(id).catch(() => {});
    throw e;
  }
}
