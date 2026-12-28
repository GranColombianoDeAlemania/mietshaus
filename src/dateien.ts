// Files for the upload: chosen or dropped, whole folders with everything in them.

// What computers put into folders by themselves, and open files of Office.
const BEIWERK = /(^|\/)(\.[^/]*|__MACOSX(\/.*)?|Thumbs\.db|desktop\.ini|~\$[^/]*)$/i;
export const istBeiwerk = (pfad: string) => BEIWERK.test(pfad) || /(^|\/)(\.[^/]+|__MACOSX)\//.test(pfad);

type Eintrag = { isFile: boolean; isDirectory: boolean; name: string; fullPath: string;
  file: (ok: (f: File) => void, nein: (e: unknown) => void) => void; createReader: () => { readEntries: (ok: (e: Eintrag[]) => void, nein: (e: unknown) => void) => void } };

async function ausEintrag(e: Eintrag): Promise<File[]> {
  if (istBeiwerk(e.fullPath)) return [];
  if (e.isFile) return [await new Promise<File>((ok, nein) => e.file(ok, nein))];
  const leser = e.createReader(), out: File[] = [];
  // A folder is handed out in portions (Chrome: 100 at a time) until an empty one.
  for (;;) {
    const teil = await new Promise<Eintrag[]>((ok, nein) => leser.readEntries(ok, nein));
    if (!teil.length) return out;
    for (const x of teil) out.push(...await ausEintrag(x));
  }
}

// Everything dropped. Must be called within the event itself: afterwards the browser has cleared the list.
export function ausAblage(d: DataTransfer): Promise<{ dateien: File[]; ordner: boolean }> {
  const eintraege = [...d.items].filter((i) => i.kind === 'file').map((i) => i.webkitGetAsEntry?.() as unknown as Eintrag | null);
  const dateien = [...d.files];
  if (!eintraege.some((e) => e?.isDirectory)) return Promise.resolve({ dateien, ordner: false });
  return Promise.all(eintraege.map((e) => (e ? ausEintrag(e) : []))).then((l) => ({ dateien: l.flat(), ordner: true }));
}
