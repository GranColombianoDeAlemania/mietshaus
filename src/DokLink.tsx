// A link to a stored document or photo. A plain target="_blank" does nothing in the Mac app, whose window opens no
// second one, and leads to a browser without a login when it is connected to a server (F-147). So photos open in the
// viewer of the galleries, and other files in their program (Mac), in the app's own view (phone) or in a new tab (browser).
import { useState, type MouseEvent, type ReactNode } from 'react';
import { fehler } from './api';
import { inDerApp } from './DokAnsicht';
import { istBild, Medienansicht } from './Galerie';
import { dokUrl } from './views/Archiv';

// vorschau: the picture on this device while it is not uploaded yet
export function DokLink(props: { datei?: string | null; vorschau?: string; titel: string; className?: string; children?: ReactNode }) {
  const [gross, setGross] = useState(false);
  const { datei, vorschau, titel } = props;
  const bild = datei ? istBild(datei) : !!vorschau;
  const url = datei ? `${dokUrl(datei)}?titel=1` : vorschau;
  const oeffnen = (e: MouseEvent) => {
    e.stopPropagation(); // the row around it opens something else
    if (bild) { e.preventDefault(); setGross(true); } else if (datei && (window.hvDesktop || inDerApp())) { e.preventDefault(); window.hv.dokumentOeffnen(datei).catch(fehler); }
  };
  return (
    <>
      <a href={url} target="_blank" rel="noreferrer" className={props.className} aria-label={props.children ? undefined : titel} onClick={oeffnen}>{props.children ?? titel}</a>
      {gross && <span onClick={(e) => e.stopPropagation()}>
        <Medienansicht medien={[{ id: datei ?? vorschau, datei: datei ?? 'foto.jpg', bildUrl: datei ? undefined : vorschau, titel }]} index={0} onIndex={() => {}} onClose={() => setGross(false)} /></span>}
    </>
  );
}
