// Uploading a whole folder, and how far an upload of several files has come.
import { useEffect, useState } from 'react';
import * as I from 'lucide-react';
import { fehler } from './api';
import { handy } from './Foto';

// Phones cannot choose folders; there several files can be marked at once.
export const ordnerWaehlbar = () => !handy() && 'webkitdirectory' in document.createElement('input');

export function OrdnerKnopf(props: { fertig: () => void }) {
  if (!ordnerWaehlbar()) return null;
  return <button className="icon" title="Alle Dokumente eines Ordners ins Postfach legen" onClick={() => window.hv.dateienImportieren({}, { dokument: true, ordner: true }).then(props.fertig, fehler)}><I.FolderUp size={15} />Ganzer Ordner…</button>;
}

export function Fortschritt() {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    const h = (e: Event) => setText((e as CustomEvent<string | null>).detail);
    window.addEventListener('hv-fortschritt', h);
    return () => window.removeEventListener('hv-fortschritt', h);
  }, []);
  return <div role="status" className={text ? 'fortschritt' : 'sr-only'}>{text && <><I.LoaderCircle size={16} className="dreht" /> {text}</>}</div>;
}
