// A document on the phone, inside the app: the installed app has no tabs, so a new tab would leave no way back. With
// „Zurück“, and the phone's own share sheet (mail, messenger, files, print).
import { useEffect, useRef, useState } from 'react';
import * as RD from '@radix-ui/react-dialog';
import { ChevronLeft, Share } from 'lucide-react';
import { fehler } from './api';
import { handy } from './Foto';
import { dokUrl, Original } from './Original';

type Zeigen = { datei: string; name?: string; inhalt?: Blob };
let zeigen: ((z: Zeigen & { zu: () => void }) => void) | null = null;

export const inDerApp = () => !window.hvDesktop && (handy() || matchMedia('(display-mode: standalone)').matches);
// Resolves once the document is closed.
export const dokumentZeigen = (z: Zeigen) => new Promise<void>((zu) => { if (zeigen) zeigen({ ...z, zu }); else zu(); });

export function DokAnsichtHost() {
  const [z, setZ] = useState<(Zeigen & { zu: () => void }) | null>(null);
  useEffect(() => { zeigen = setZ; return () => { zeigen = null; }; }, []);
  if (!z) return null;
  return <DokAnsicht {...z} onClose={() => { setZ(null); z.zu(); }} />;
}

function DokAnsicht(props: Zeigen & { onClose: () => void }) {
  // Fetched as soon as it opens: the share sheet only comes up right after the tap.
  const [paket, setPaket] = useState<File | null>(null);
  const [name, setName] = useState(props.name ?? 'Dokument');
  const [url, setUrl] = useState<string | undefined>();
  const zurueck = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let weg = false, blobUrl = '';
    (async () => {
      let inhalt = props.inhalt, titel = props.name;
      if (inhalt) { blobUrl = URL.createObjectURL(inhalt); setUrl(blobUrl); }
      else {
        const r = await fetch(`${dokUrl(props.datei)}?titel=1`);
        if (!r.ok) throw new Error('Das Dokument lässt sich gerade nicht laden.');
        const n = /filename\*=UTF-8''([^;]+)/.exec(r.headers.get('content-disposition') ?? '')?.[1];
        titel = n ? decodeURIComponent(n) : props.datei;
        inhalt = await r.blob();
      }
      if (weg) return;
      setName(titel ?? props.datei);
      setPaket(new File([inhalt], titel ?? props.datei, { type: inhalt.type.split(';')[0] || 'application/pdf' }));
    })().catch((e) => { if (!weg) fehler(e); });
    return () => { weg = true; if (blobUrl) URL.revokeObjectURL(blobUrl); };
  }, [props.datei, props.inhalt]);

  async function teilen() {
    if (!paket) return;
    if (navigator.canShare?.({ files: [paket] })) {
      try { await navigator.share({ files: [paket], title: name }); } catch (e) { if ((e as Error).name !== 'AbortError') fehler(e); }
      return;
    }
    // Without a share sheet (no HTTPS, a computer): saved as a file.
    const a = document.createElement('a');
    a.href = URL.createObjectURL(paket); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  }

  return (
    <RD.Root open onOpenChange={(o) => { if (!o) props.onClose(); }}>
      <RD.Portal>
        <RD.Content asChild aria-describedby={undefined} onOpenAutoFocus={(e) => { e.preventDefault(); zurueck.current?.focus(); }}>
          <div className="dokansicht">
            <div className="dokansicht-kopf">
              <button type="button" ref={zurueck} onClick={props.onClose}><ChevronLeft size={20} /> Zurück</button>
              <RD.Title asChild><span className="dokansicht-titel">{name.replace(/\.[a-z0-9]{2,5}$/i, '')}</span></RD.Title>
              <button type="button" className="primary" disabled={!paket} onClick={teilen}><Share size={18} /> Teilen</button>
            </div>
            {(!props.inhalt || url) && <Original datei={props.datei} url={url} />}
          </div>
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  );
}
