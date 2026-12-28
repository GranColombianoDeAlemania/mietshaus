// Digital hand-over protocol (move-in / move-out) and the tenant change assistant.
import { useEffect, useRef, useState } from 'react';
import * as I from 'lucide-react';
import { call, datum, euro, fehler, heute, parseZahl, zahl, type Row } from '../api';
import { Merkfeld } from '../Merkfeld';
import { handy } from '../Foto';
import { useAktion } from '../aktion';
import { useLoad } from '../useLoad';
import { L } from '../navi';
import { Dialog } from '../ui';
import { alsPdfAblegen, bericht, esc, tabelle, absaetze } from '../dokument';
import { dokUrl } from './Archiv';
import { ZAEHLER_ARTEN } from './Zaehler';
import { Kuendigung } from './Vertragsaktionen';
import { Kautionsabrechnung } from './Kautionsabrechnung';
import { musterbrief } from './Kommunikation';
import { bestaetigen, hinweis } from '../frage';
import { istVorlaeufig } from '../ausgang';
import { istOffline } from '../bruecke';
import { Grund, Punkt, Wer } from '../Ablauf';

const ZUSTAENDE: [string, string][] = [['gut', 'in Ordnung'], ['gebraucht', 'normale Abnutzung'], ['maengel', 'Mängel']];
const zustandName = (k?: string | null) => ZUSTAENDE.find(([x]) => x === k)?.[1] ?? 'nicht geprüft';
// Keys the tenant had and does not bring back.
const fehlen = (u: Row, s: Row) => (u.art === 'auszug' ? Math.max(0, (s.bei_mieter ?? 0) - Number(s.anzahl ?? 0)) : 0);

// Signature pad: draw with finger, pen, mouse or trackpad.
function Unterschrift(props: { wert?: string | null; onChange: (dataUrl: string | null) => void; titel: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  // The one finger or pen that draws; a second finger or the ball of the hand does not (F-145).
  const stift = useRef<number | null>(null);
  // The canvas gets twice as many pixels as it is wide on the screen, and keeps its picture in proportion.
  const einrichten = (bild: CanvasImageSource | null, breite = 0, hoehe = 0) => {
    const c = ref.current!, g = c.getContext('2d')!;
    c.width = c.clientWidth * 2;
    c.height = c.clientHeight * 2;
    if (bild && breite && hoehe) { const f = Math.min(c.width / breite, c.height / hoehe); g.drawImage(bild, 0, 0, breite * f, hoehe * f); }
    g.scale(2, 2);
    g.lineWidth = 2.2; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#111';
  };
  useEffect(() => {
    const c = ref.current!;
    einrichten(null);
    if (props.wert) { const img = new Image(); img.onload = () => { if (ref.current) einrichten(img, img.naturalWidth, img.naturalHeight); }; img.src = props.wert; }
    // Turning the phone changes the width: without new pixels the strokes would land beside the finger.
    const beobachter = new ResizeObserver(() => {
      if (!c.clientWidth || c.width === c.clientWidth * 2) return;
      const alt = document.createElement('canvas');
      alt.width = c.width; alt.height = c.height;
      if (alt.width && alt.height) alt.getContext('2d')!.drawImage(c, 0, 0);
      stift.current = null;
      einrichten(alt, alt.width, alt.height);
    });
    beobachter.observe(c);
    return () => beobachter.disconnect();
  }, []);
  const linie = (e: React.PointerEvent, anfang = false) => {
    const r = ref.current!.getBoundingClientRect(), g = ref.current!.getContext('2d')!, x = e.clientX - r.left, y = e.clientY - r.top;
    if (!anfang) { g.lineTo(x, y); g.stroke(); return; }
    // A dot at the start, so a tap is seen too; a line without length is not drawn.
    g.beginPath(); g.arc(x, y, g.lineWidth / 2, 0, 2 * Math.PI); g.fillStyle = g.strokeStyle; g.fill();
    g.beginPath(); g.moveTo(x, y);
  };
  // Also when the system takes the finger away (pointercancel): what is on the pad is the signature.
  const ende = (e: React.PointerEvent) => { if (stift.current !== e.pointerId) return; stift.current = null; props.onChange(ref.current!.toDataURL('image/png')); };
  return (
    <div>
      <div className="toolbar" style={{ marginBottom: 4 }}><b>{props.titel}</b><span className="spacer" />
        <button onClick={() => { const c = ref.current!; c.getContext('2d')!.clearRect(0, 0, c.width, c.height); props.onChange(null); }}>Löschen</button></div>
      <canvas ref={ref} className="unterschrift-feld"
        onPointerDown={(e) => { if (stift.current !== null) return; stift.current = e.pointerId; ref.current!.setPointerCapture(e.pointerId); linie(e, true); }}
        onPointerMove={(e) => { if (stift.current === e.pointerId) linie(e); }}
        onPointerUp={ende} onPointerCancel={ende} />
    </div>
  );
}

export function UebergabeEditor(props: { id: number; onClose: () => void }) {
  const [u, setU] = useState<Row | null>(null);
  const [gespeichert, setGespeichert] = useState(true);
  useEffect(() => { call('uebergabe', props.id).then(setU); }, [props.id]);
  // Saves itself a moment after each change, a signature at once: a call or the camera may end the app on the phone (E-32).
  const zuletzt = useRef<Row | null>(null), sofort = useRef(false), schlange = useRef<Promise<unknown>>(Promise.resolve());
  zuletzt.current = u;
  useEffect(() => {
    if (!u || gespeichert || u.abgeschlossen) return;
    const t = setTimeout(() => { sofort.current = false; speichern(u).catch(fehler); }, sofort.current ? 0 : 1200);
    return () => clearTimeout(t);
  }, [u, gespeichert]);
  // One after the other, so an older state never arrives last.
  async function speichern(x: Row = u!) {
    const lauf = schlange.current.catch(() => {}).then(() => call('uebergabeSpeichern', x));
    schlange.current = lauf;
    await lauf;
    if (zuletzt.current === x) setGespeichert(true);
  }
  if (!u) return null;
  const fertig = !!u.abgeschlossen;
  // Always from the newest state: a photo still uploading must not bring back what was typed over meanwhile.
  const aendern = (x: Partial<Row> | ((alt: Row) => Partial<Row>)) => { setU((alt) => ({ ...alt!, ...(typeof x === 'function' ? x(alt!) : x) })); setGespeichert(false); };
  const unterschreiben = (x: Partial<Row>) => { sofort.current = true; aendern(x); };
  const raum = (i: number, x: Row) => aendern((alt) => ({ raeume: alt.raeume.map((r: Row, j: number) => (j === i ? { ...r, ...x } : r)) }));
  const ungeprueft = u.raeume.filter((r: Row) => !r.zustand).length;
  // What the move-in protocol of this tenant said about the room.
  const damals = (r: Row): Row | null => u.einzug?.raeume.find((x: Row) => x.name === r.name && (x.zustand || x.bemerkung?.trim() || x.fotos?.length)) ?? null;

  async function fotoHinzu(i: number, files: FileList | null) {
    const r = await (files ? window.hv.importieren(files, { objekt_id: u!.einheit.objekt_id, einheit_id: u!.einheit_id, status: 'abgelegt', typ: 'Foto' })
      : window.hv[handy() ? 'fotoAufnehmen' : 'dateienImportieren']({ objekt_id: u!.einheit.objekt_id, einheit_id: u!.einheit_id, status: 'abgelegt', typ: 'Foto' }));
    const name = u!.raeume[i].name;
    const docs = await Promise.all(r.map(async (x) => {
      await call('dokumentSpeichern', { id: x.id, titel: `${u!.art === 'einzug' ? 'Einzug' : 'Auszug'} ${u!.einheit.bezeichnung}: ${name}`, typ: 'Foto', datum: u!.datum });
      const datei = x.datei ?? (istVorlaeufig(x.id) ? null : (await call<Row>('dokument', x.id).catch(() => null))?.datei ?? null);
      return { id: x.id, datei, vorschau: x.vorschau };
    }));
    aendern((alt) => {
      // A room removed meanwhile shifts the others: then found by its name.
      const ziel = alt.raeume[i]?.name === name ? i : alt.raeume.findIndex((x: Row) => x.name === name);
      return { raeume: alt.raeume.map((x: Row, j: number) => (j === ziel ? { ...x, fotos: [...(x.fotos ?? []), ...docs] } : x)) };
    });
  }

  function html() {
    const e = u!.einheit;
    const raeume = u!.raeume.filter((r: Row) => r.zustand || r.bemerkung || r.fotos?.length).map((r: Row) =>
      `<h2>${esc(r.name)} – ${esc(zustandName(r.zustand))}</h2>${r.bemerkung ? `<p>${esc(r.bemerkung)}</p>` : ''}
       ${damals(r) ? `<p class="klein">Beim Einzug am ${datum(u!.einzug.datum)}: ${esc(zustandName(damals(r)!.zustand))}${damals(r)!.bemerkung?.trim() ? ` – ${esc(damals(r)!.bemerkung.trim())}` : ''}</p>` : ''}
       ${(r.fotos ?? []).map((f: Row) => `<img src="${dokUrl(f.datei)}" style="width:48%;margin:0 1% 2mm 0;border-radius:2mm">`).join('')}`).join('');
    const zaehler = tabelle(['Zähler', 'Nummer', '#rStand'], u!.zaehler.map((z: Row) => [esc(ZAEHLER_ARTEN.find(([k]) => k === z.art)?.[1] ?? z.art), esc(z.nummer ?? ''), `#r${z.stand != null && z.stand !== '' ? zahl(Number(z.stand)) + ' ' + esc(z.masseinheit ?? '') : '–'}`]));
    const schluessel = tabelle(['Schlüssel', 'Nummer', `#r${u!.art === 'einzug' ? 'übergeben' : 'zurückgegeben'}`], u!.schluessel.map((s: Row) => [esc(s.bezeichnung), esc(s.nummer ?? ''), `#r${s.anzahl ?? 0}`]));
    const offeneSchluessel = u!.schluessel.filter((s: Row) => fehlen(u!, s)).map((s: Row) => `${fehlen(u!, s)} × ${s.bezeichnung}`).join(', ');
    // Both signature boxes have the same height so the lines align, with or without a signature.
    const sig = (t: string, d?: string) => `<div style="display:inline-block;width:45%;margin-right:4%;vertical-align:top"><div style="height:24mm;display:flex;align-items:flex-end">${d ? `<img src="${d}" style="max-height:24mm;max-width:100%">` : ''}</div><div style="border-top:0.5pt solid #333;font-size:8.5pt;padding-top:1mm">${t}</div></div>`;
    return bericht(`${u!.art === 'einzug' ? 'Einzugs' : 'Auszugs'}protokoll – Wohnungsübergabe`, `${e.objekt}, ${e.bezeichnung} · ${[e.strasse, e.plz, e.ort].filter(Boolean).join(' ')}`,
      `<p>Datum der Übergabe: <b>${datum(u!.datum)}</b>${u!.vertrag ? ` · Mieter: <b>${esc(u!.vertrag.name)}</b>` : ''}${u!.teilnehmer ? `<br>Anwesend: ${esc(u!.teilnehmer)}` : ''}</p>
       <h2>Zählerstände</h2>${zaehler}<h2>Schlüssel</h2>${schluessel}${offeneSchluessel ? `<p>Nicht zurückgegeben: <b>${esc(offeneSchluessel)}</b></p>` : ''}${raeume}${u!.notiz ? `<h2>Sonstiges</h2>${absaetze(u!.notiz)}` : ''}
       <p class="klein">Die Parteien bestätigen den oben beschriebenen Zustand der Wohnung.</p>
       <div style="margin-top:8mm">${sig('Mieter/in', u!.unterschrift_mieter)} ${sig('Vermieter/in bzw. Verwaltung', u!.unterschrift_vermieter)}</div>`);
  }

  const art = u.art === 'einzug' ? 'Einzugs' : 'Auszugs';
  const zurueckgenommen = `Die übernommenen Zählerstände${u.vertrag_id ? ' und Schlüssel' : ''} werden zurückgenommen.`;
  const melde = (geblieben: number) => geblieben && hinweis(`${geblieben === 1 ? 'Ein Zählerstand oder Schlüssel wurde' : `${geblieben} Zählerstände oder Schlüssel wurden`} seit dem Abschluss geändert und ${geblieben === 1 ? 'bleibt' : 'bleiben'} so. Bitte prüfe das unter Zähler und Schlüssel.`);
  async function loeschen() {
    if (!await bestaetigen(fertig ? `${zurueckgenommen}\nDas Protokoll${u!.bestaetigung_dokument_id ? ' und die Wohnungsgeberbestätigung kommen' : ' kommt'} in den Papierkorb des Archivs. Fotos bleiben im Archiv.`
      : 'Alle Eingaben und Unterschriften dieser Übergabe gehen verloren. Fotos bleiben im Archiv.', { titel: `${art}übergabe löschen?`, ja: 'Übergabe löschen' })) return;
    try {
      setGespeichert(true); // no more saving by itself
      await schlange.current.catch(() => {});
      const r = await call<Row>('uebergabeLoeschen', u!.id);
      props.onClose();
      await melde(r.geblieben);
    } catch (e) { fehler(e); }
  }
  async function oeffnen() {
    if (!await bestaetigen(`${zurueckgenommen} Deine Eingaben bleiben, unterschrieben wird neu.\nDas bisherige Protokoll bleibt im Archiv und wird als ersetzt gekennzeichnet.`,
      { titel: `${art}übergabe ändern?`, ja: 'Zum Ändern öffnen' })) return;
    try {
      const r = await call<Row>('uebergabeOeffnen', u!.id);
      setU(await call('uebergabe', u!.id));
      setGespeichert(true);
      await melde(r.geblieben);
    } catch (e) { fehler(e); }
  }

  async function abschliessen() {
    const bestaetigung = u!.art === 'einzug' && u!.vertrag_id && (u!.einheit.art ?? 'Wohnung') === 'Wohnung';
    if (!await bestaetigen(`${u!.unterschrift_mieter ? '' : 'Es fehlt die Unterschrift des Mieters.\n'}Mietshaus übernimmt die Zählerstände${u!.vertrag_id ? ' und Schlüssel' : ''} und legt das Protokoll${bestaetigung ? ' und die Wohnungsgeberbestätigung' : ''} im Archiv ab. Verschickt wird nichts.\nZurücknehmen geht nicht: Das Protokoll lässt sich danach nicht mehr ändern.`,
      { titel: 'Übergabe abschließen?', ja: u!.unterschrift_mieter ? 'Abschließen' : 'Ohne Unterschrift abschließen' })) return;
    try {
      await speichern();
      await call('uebergabePruefen', u!.id);
      const d = await alsPdfAblegen([html()], `${u!.art === 'einzug' ? 'Einzugs' : 'Auszugs'}protokoll ${u!.einheit.bezeichnung} ${u!.datum}`,
        { objekt_id: u!.einheit.objekt_id, einheit_id: u!.einheit_id, person_id: u!.vertrag?.person_id, typ: 'Protokoll', datum: u!.datum });
      await call('uebergabeAbschliessen', u!.id, d.id);
      if (bestaetigung) await bestaetigungAblegen(u!.id);
      await window.hv.dokumentOeffnen(d.datei);
      props.onClose();
    } catch (e) { fehler(e); }
  }

  return (
    <Dialog titel={`${u.art === 'einzug' ? 'Einzugs' : 'Auszugs'}übergabe – ${u.einheit.bezeichnung}${u.vertrag ? ` (${u.vertrag.name})` : ''}`} onClose={async () => { if (!gespeichert && !fertig) await speichern(); props.onClose(); }} breit
      aktionen={fertig ? <><button onClick={loeschen}>Löschen…</button><button onClick={oeffnen}>Ändern…</button>
        {u.dokument_id && <button className="primary" onClick={async () => { try { const d = await call<Row>('dokument', u.dokument_id); await window.hv.dokumentOeffnen(d.datei); } catch (e) { fehler(e); } }}>Protokoll ansehen</button>}</> : <>
        <button onClick={loeschen}>Löschen…</button>
        <button onClick={() => speichern().catch(fehler)} disabled={gespeichert}>{gespeichert ? (istOffline() ? 'Auf dem Gerät gespeichert' : 'Gespeichert') : 'Zwischenspeichern'}</button>
        <button className="primary" onClick={abschliessen}>Abschließen & Protokoll erstellen</button></>}>
      {fertig && <p className="meldung">Abgeschlossen – das Protokoll liegt im Archiv.</p>}
      <fieldset disabled={fertig} style={{ border: 0, padding: 0, margin: 0 }}>
        <div className="maske">
          <label>Datum<input type="date" value={u.datum} onChange={(e) => aendern({ datum: e.target.value })} /></label>
          <label className="breit">Anwesend<Merkfeld art="name" value={u.teilnehmer ?? ''} platzhalter="z. B. Herr Becker, Frau Muster (Verwaltung)" onChange={(v) => aendern({ teilnehmer: v })} /></label>
        </div>
        <div className="toolbar"><h3>Räume</h3><span className="spacer" />
          {!fertig && ungeprueft > 0 && <button onClick={() => aendern((alt) => ({ raeume: alt.raeume.map((r: Row) => (r.zustand ? r : { ...r, zustand: 'gut' })) }))}>
            {ungeprueft === u.raeume.length ? 'Alle Räume in Ordnung' : `Übrige ${ungeprueft} in Ordnung`}</button>}</div>
        {u.raeume.map((r: Row, i: number) => (
          <div key={i} className="raum">
            <div className="kopfzeile">
              <input value={r.name} onChange={(e) => raum(i, { name: e.target.value })} style={{ fontWeight: 700, border: 0, background: 'transparent', fontSize: 15 }} />
              <span className="spacer" />
              <span className="zustand">{ZUSTAENDE.map(([k, l]) => <button key={k} className={r.zustand === k ? 'gewaehlt' : ''} onClick={() => raum(i, { zustand: r.zustand === k ? '' : k })}>{l}</button>)}</span>
              <button className="icon" title="Foto hinzufügen" onClick={() => fotoHinzu(i, null)}><I.Camera size={15} /></button>
              <button className="icon" title="Raum entfernen" onClick={() => aendern({ raeume: u.raeume.filter((_: Row, j: number) => j !== i) })}><I.X size={15} /></button>
            </div>
            {damals(r) && (
              <div className="damals">
                <span className="klein">Beim Einzug am {datum(u.einzug.datum)}: <b>{zustandName(damals(r)!.zustand)}</b>{damals(r)!.bemerkung?.trim() ? ` – ${damals(r)!.bemerkung.trim()}` : ''}</span>
                {damals(r)!.fotos?.filter((f: Row) => f.datei).map((f: Row) => <L key={f.id} zu={{ dokument: f.id, datei: f.datei }} title="Foto vom Einzug öffnen"><img src={dokUrl(f.datei)} alt={`${r.name} beim Einzug`} loading="lazy" /></L>)}
              </div>
            )}
            {(r.zustand === 'maengel' || r.bemerkung) && (
              <textarea rows={2} className="brieftext" style={{ marginTop: 6 }} placeholder="Mängel / Bemerkungen" value={r.bemerkung ?? ''} onChange={(e) => raum(i, { bemerkung: e.target.value })} />
            )}
            {r.zustand && r.zustand !== 'maengel' && !r.bemerkung && <button className="link" onClick={() => raum(i, { bemerkung: ' ' })}>Bemerkung hinzufügen</button>}
            {r.fotos?.length > 0 && <div className="galerie" style={{ marginTop: 8 }}>{r.fotos.map((f: Row) => (
              <div key={f.id} className="kachelbild"><div className="bild" style={{ backgroundImage: `url("${f.datei ? dokUrl(f.datei) : f.vorschau ?? ''}")`, height: 90 }} /></div>))}</div>}
            <div onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); window.dispatchEvent(new Event('hv-ziehen-aus')); }}
              onDrop={(e) => { e.preventDefault(); e.stopPropagation(); fotoHinzu(i, e.dataTransfer.files); }} className="klein hinweis nur-maus" style={{ marginTop: 4 }}>
              Fotos auch hierher ziehen.
            </div>
          </div>
        ))}
        <button onClick={() => aendern({ raeume: [...u.raeume, { name: 'Weiterer Raum', zustand: '', bemerkung: '', fotos: [] }] })}>+ Raum</button>
        <h3>Zählerstände</h3>
        {u.zaehler.length ? (
          <table className="karten"><thead><tr><th>Zähler</th><th>Nummer</th><th className="num">Letzter Stand</th><th className="num">Stand heute</th></tr></thead>
            <tbody>{u.zaehler.map((z: Row, i: number) => (
              <tr key={z.zaehler_id}><td className="karten-titel">{ZAEHLER_ARTEN.find(([k]) => k === z.art)?.[1] ?? z.art}</td><td data-titel="Nummer">{z.nummer}</td><td className="num" data-titel="Letzter Stand">{zahl(z.letzter)}</td>
                <td className="num" data-titel="Stand heute"><input className="num zelle" inputMode="decimal" value={z.stand ?? ''} onChange={(e) => aendern({ zaehler: u.zaehler.map((x: Row, j: number) => (j === i ? { ...x, stand: parseZahl(e.target.value) ?? e.target.value } : x)) })} /> {z.masseinheit}</td></tr>
            ))}</tbody></table>
        ) : <p className="hinweis">Für diese Einheit sind keine Zähler erfasst.</p>}
        <h3>Schlüssel</h3>
        {u.schluessel.length ? (
          <table className="karten"><thead><tr><th>Schlüssel</th><th>Nummer</th><th className="num">{u.art === 'einzug' ? 'übergeben' : 'zurückgegeben'}</th></tr></thead>
            <tbody>{u.schluessel.map((s: Row, i: number) => (
              <tr key={s.schluessel_id}><td className="karten-titel">{s.bezeichnung}{fehlen(u, s) > 0 && <span className="fehlertext klein"> · {fehlen(u, s) === 1 ? 'einer fehlt' : `${fehlen(u, s)} fehlen`} von {s.bei_mieter}</span>}</td><td data-titel="Nummer">{s.nummer}</td>
                <td className="num" data-titel={u.art === 'einzug' ? 'übergeben' : 'zurückgegeben'}><input className="num zelle" inputMode="numeric" style={{ width: 60 }} value={s.anzahl ?? 0} onChange={(e) => aendern({ schluessel: u.schluessel.map((x: Row, j: number) => (j === i ? { ...x, anzahl: Number(e.target.value) || 0 } : x)) })} /></td></tr>
            ))}</tbody></table>
        ) : <p className="hinweis">{u.schluessel_weitere?.length ? 'Für diesen Mieter sind keine Schlüssel als ausgegeben erfasst.' : 'Keine Schlüssel im Objekt erfasst (Verwaltung → Schlüssel).'}</p>}
        {u.schluessel_weitere?.some((x: Row) => !u.schluessel.some((s: Row) => s.schluessel_id === x.schluessel_id)) && (
          <select aria-label="Weiteren Schlüssel hinzufügen" value="" onChange={(e) => {
            const s = u.schluessel_weitere.find((x: Row) => x.schluessel_id === Number(e.target.value));
            if (s) aendern((alt) => ({ schluessel: [...alt.schluessel, { ...s, anzahl: 1 }] }));
          }}>
            <option value="">+ Weiterer Schlüssel …</option>
            {u.schluessel_weitere.filter((x: Row) => !u.schluessel.some((s: Row) => s.schluessel_id === x.schluessel_id)).map((x: Row) => <option key={x.schluessel_id} value={x.schluessel_id}>{x.bezeichnung}{x.nummer ? ` (${x.nummer})` : ''}</option>)}
          </select>
        )}
        <h3>Sonstiges</h3>
        <textarea rows={3} className="brieftext" value={u.notiz ?? ''} placeholder="z. B. Vereinbarungen zu Schönheitsreparaturen, Einbauten, Fristen" onChange={(e) => aendern({ notiz: e.target.value })} />
        <h3>Unterschriften</h3>
        <div className="zweispaltig gleich">
          <Unterschrift titel="Mieter/in" wert={u.unterschrift_mieter} onChange={(d) => unterschreiben({ unterschrift_mieter: d })} />
          <Unterschrift titel="Vermieter/in bzw. Verwaltung" wert={u.unterschrift_vermieter} onChange={(d) => unterschreiben({ unterschrift_vermieter: d })} />
        </div>
      </fieldset>
    </Dialog>
  );
}

export function Uebergaben(props: { objekt: Row }) {
  const [liste, reload] = useLoad<Row[]>(() => call('uebergabenListe', props.objekt.id), [props.objekt.id]);
  const [wechsel, ladeWechsel] = useLoad<Row[]>(() => call('laufendeWechsel', props.objekt.id), [props.objekt.id]);
  const [vertraege] = useLoad<Row[]>(() => call('vertraege', 'mietverhaeltnisse', props.objekt.id), [props.objekt.id]);
  const [offen, setOffen] = useState<number | null>(null);
  // Opened from a contract or a task: straight to that change.
  const [assistent, setAssistent] = useState<number | null>(() => {
    try {
      const id = /^mieterwechsel:(\d+)$/.exec(sessionStorage.getItem('aktion') ?? '')?.[1];
      if (id) sessionStorage.removeItem('aktion');
      return id ? Number(id) : null;
    } catch { return null; }
  });
  const [zurueck, setZurueck] = useState<number | null>(null); // a protocol opened from the list of steps leads back there
  const [neu, setNeu] = useState<Row | null>(null);
  useAktion('neue-uebergabe', () => setNeu({ art: 'einzug', datum: heute() }));
  return (
    <section>
      <div className="toolbar"><h1>Übergaben & Mieterwechsel</h1><span className="spacer" />
        <button className="primary" onClick={() => setNeu({ art: 'einzug', datum: heute() })}>Neue Übergabe</button></div>
      <h3>Mieterwechsel</h3>
      <p className="hinweis klein">Kündigung erhalten? Wähle den Mieter. Alle Schritte bis zum Einzug des Nachmieters stehen in einer Liste; was die Software erkennt, hakt sie selbst ab.</p>
      <div className="toolbar">
        <select aria-label="Mieter für den Mieterwechsel" defaultValue="" onChange={(e) => e.target.value && setAssistent(Number(e.target.value))}>
          <option value="">Mieter wählen …</option>
          {vertraege?.filter((v) => v.aktuell).map((v) => <option key={v.id} value={v.id}>{v.einheit} – {v.name}</option>)}
        </select>
      </div>
      {wechsel && wechsel.length > 0 && (
        <table><thead><tr><th>Einheit</th><th>Mieter</th><th>Auszug</th><th>Fortschritt</th><th>Nächster Schritt</th><th /></tr></thead>
          <tbody>{wechsel.map((w) => (
            <tr key={w.vertrag_id}><td>{w.einheit_id ? <L zu={{ einheit: w.einheit_id }}>{w.einheit}</L> : w.einheit}</td><td><L zu={{ vertrag: w.vertrag_id, typ: 'miete' }}>{w.name}</L></td><td>{datum(w.ende)}</td>
              <td>{w.erledigt} von {w.gesamt} Schritten</td>
              <td>{w.naechster && <>{w.naechster.titel} <Wer s={w.naechster} />{w.naechster.faellig && <span className={`klein ${w.naechster.faellig < heute() ? 'fehlertext' : 'hinweis'}`}> · {datum(w.naechster.faellig)}</span>}</>}</td>
              <td className="aktionen"><button onClick={() => setAssistent(w.vertrag_id)}>Öffnen</button></td></tr>
          ))}</tbody></table>
      )}
      <h3>Übergabeprotokolle</h3>
      <table>
        <thead><tr><th data-kurz="neben">Datum</th><th>Art</th><th>Einheit</th><th data-kurz="name">Mieter</th><th>Status</th><th /></tr></thead>
        <tbody>
          {liste?.map((u) => (
            <tr key={u.id} className="klickbar" onClick={() => setOffen(u.id)}>
              <td>{datum(u.datum)}</td><td>{u.art === 'einzug' ? 'Einzug' : 'Auszug'}</td><td><L zu={{ einheit: u.einheit_id }}>{u.einheit}</L></td>
              <td>{u.vertrag_id ? <L zu={{ vertrag: u.vertrag_id, typ: 'miete' }}>{u.name}</L> : u.name}</td>
              <td>{u.abgeschlossen ? <span className="tag art-weg">abgeschlossen</span> : <span className="tag">in Bearbeitung</span>}</td>
              <td className="aktionen"><button onClick={(e) => { e.stopPropagation(); setOffen(u.id); }}>Öffnen</button></td>
            </tr>
          ))}
          {liste && !liste.length && <tr><td colSpan={6} className="hinweis">Noch keine Übergaben.</td></tr>}
        </tbody>
      </table>
      {neu && (
        <Dialog titel="Neue Übergabe" onClose={() => setNeu(null)} aktionen={
          <button className="primary" disabled={!neu.vertrag_id} onClick={async () => {
            const v = vertraege!.find((x) => x.id === neu.vertrag_id)!;
            const id = await call('uebergabeNeu', { einheit_id: v.einheit_id, vertrag_id: v.id, art: neu.art, datum: neu.datum });
            setNeu(null); reload(); setOffen(id);
          }}>Protokoll beginnen</button>}>
          <div className="maske zwei">
            <label>Art<select value={neu.art} onChange={(e) => setNeu({ ...neu, art: e.target.value })}><option value="einzug">Einzug</option><option value="auszug">Auszug</option></select></label>
            <label>Datum<input type="date" value={neu.datum} onChange={(e) => setNeu({ ...neu, datum: e.target.value })} /></label>
            <label className="breit">Mietverhältnis<select value={neu.vertrag_id ?? ''} onChange={(e) => setNeu({ ...neu, vertrag_id: Number(e.target.value) })}>
              <option value="">– wählen –</option>{vertraege?.map((v) => <option key={v.id} value={v.id}>{v.einheit} – {v.name} ({datum(v.beginn)}–{datum(v.ende)})</option>)}</select></label>
          </div>
        </Dialog>
      )}
      {offen && <UebergabeEditor id={offen} onClose={() => { setOffen(null); reload(); ladeWechsel(); if (zurueck) { setAssistent(zurueck); setZurueck(null); } }} />}
      {assistent && <Mieterwechsel vertragId={assistent} objekt={props.objekt} onClose={() => { setAssistent(null); ladeWechsel(); reload(); }} oeffneUebergabe={(id) => { setZurueck(assistent); setAssistent(null); setOffen(id); }} />}
    </section>
  );
}

// The one list of a tenant change (E-27): the server says which steps are done and when each is due.
function Mieterwechsel(props: { vertragId: number; objekt: Row; onClose: () => void; oeffneUebergabe: (id: number) => void }) {
  const [m, reload] = useLoad<Row>(() => call('mieterwechsel', props.vertragId), [props.vertragId]);
  const [frist] = useLoad<Row | null>(() => call('rueckgabeFrist', props.vertragId), [props.vertragId, m]);
  const [kuendigen, setKuendigen] = useState<Row | null>(null);
  const [kaution, setKaution] = useState(false);
  const [termin, setTermin] = useState<Row | null>(null);
  if (!m) return null;
  const v = m.vertrag;
  const tun = async (fn: () => Promise<unknown>) => { try { await fn(); } catch (e) { fehler(e); } reload(); };
  const auszug = m.uebergaben.find((u: Row) => u.art === 'auszug');
  const einzug = m.uebergaben.find((u: Row) => u.art === 'einzug');
  const protokoll = async (art: 'auszug' | 'einzug', vertrag: number, tag: string) =>
    tun(async () => props.oeffneUebergabe(await call('uebergabeNeu', { einheit_id: v.einheit_id, vertrag_id: vertrag, art, datum: tag })));
  const fertig = (k: string) => !!m.schritte.find((s: Row) => s.schluessel === k)?.fertig;
  const ohneNachmieter = !m.nachmieter && fertig('nachmieter');
  const aktion: Record<string, React.ReactNode> = {
    kuendigung: <>{m.wechsel?.kuendigung_zum
      ? <span className="klein">{m.wechsel.kuendigung_durch === 'vermieter' ? 'Vom Vermieter gekündigt' : m.wechsel.kuendigung_durch === 'aufhebung' ? 'Aufhebungsvertrag' : 'Vom Mieter gekündigt'} zum {datum(m.wechsel.kuendigung_zum)}
        {m.wechsel.dokument_id && <> · <L zu={{ dokument: m.wechsel.dokument_id }}>Schreiben</L></>}</span>
      : <button className="primary" onClick={() => tun(async () => setKuendigen(await call('vertragAkte', 'miete', v.id)))}>Kündigung erfassen</button>}</>,
    termin: !fertig('termin') && (termin
      ? <span className="toolbar"><input type="date" aria-label="Tag der Übergabe" value={termin.datum} onChange={(e) => setTermin({ ...termin, datum: e.target.value })} />
        <input type="time" aria-label="Uhrzeit" value={termin.uhrzeit} onChange={(e) => setTermin({ ...termin, uhrzeit: e.target.value })} />
        <button className="primary" onClick={() => tun(async () => { await call('mieterwechselTermin', v.id, termin.datum, termin.uhrzeit); setTermin(null); })}>In den Kalender</button></span>
      : <button onClick={() => setTermin({ datum: v.ende || heute(), uhrzeit: '10:00' })}>Termin eintragen</button>),
    uebergabe: auszug ? <button onClick={() => props.oeffneUebergabe(auszug.id)}>Auszugsprotokoll öffnen</button>
      : <button onClick={() => protokoll('auszug', v.id, v.ende || heute())}>Auszugsprotokoll beginnen</button>,
    kaution: <><span className="klein">Bestand {euro(m.kaution?.bestand ?? 0)}{frist && !fertig('kaution') && <> · Schäden geltend machen bis <b>{datum(frist.frist)}</b> (§ 548 BGB)</>}</span>{' '}
      {m.kaution && v.ende && v.ende <= heute() && <button onClick={() => setKaution(true)}>{fertig('kaution') ? 'Abrechnung ansehen' : 'Kaution abrechnen'}</button>}</>,
    nachmieter: m.nachmieter ? <span className="klein">Nachmieter: <L zu={{ vertrag: m.nachmieter.id, typ: 'miete' }}>{m.nachmieter.name}</L> ab {datum(m.nachmieter.beginn)}</span>
      : ohneNachmieter ? <span className="klein hinweis">Ohne Nachmieter abgehakt; Einzug und Bestätigung entfallen.</span>
        : <L zu={{ seite: 'vermietung', objektId: props.objekt.id, modus: 'miete' }}>Zur Vermietung: Angebot und Interessenten →</L>,
    einzug: m.nachmieter && (einzug ? <button onClick={() => props.oeffneUebergabe(einzug.id)}>Einzugsprotokoll öffnen</button>
      : <button onClick={() => protokoll('einzug', m.nachmieter.id, m.nachmieter.beginn)}>Einzugsprotokoll beginnen</button>),
    meldung: einzug?.bestaetigung_dokument_id ? <L zu={{ dokument: einzug.bestaetigung_dokument_id }}>Bestätigung öffnen</L>
      : einzug?.abgeschlossen ? <button onClick={() => tun(() => bestaetigungAblegen(einzug.id))}>Bestätigung erstellen und ablegen</button>
        : m.nachmieter ? <span className="klein hinweis">Wird nach der Einzugsübergabe fertig ausgefüllt abgelegt. Der Mieter braucht sie innerhalb von zwei Wochen nach dem Einzug (§ 19 BMG).</span> : null,
  };
  const offen = m.schritte.filter((s: Row) => !s.fertig).length;

  return (
    <>
      <Dialog titel={`Mieterwechsel ${v.einheit} – ${v.name}`} onClose={props.onClose} breit>
        <p>Vertragsende: <b>{v.ende ? datum(v.ende) : 'noch nicht eingetragen'}</b> · {offen ? `${m.schritte.length - offen} von ${m.schritte.length} Schritten erledigt` : 'Alles erledigt'}</p>
        <ol className="schritte">
          {m.schritte.map((s: Row, i: number) => (
            <li key={s.schluessel} className={s.fertig ? 'fertig' : m.naechster === s.schluessel ? 'jetzt' : ''} aria-current={m.naechster === s.schluessel ? 'step' : undefined}>
              <Punkt stand={s.fertig ? 'fertig' : 'offen'} nr={i + 1} jetzt={m.naechster === s.schluessel} />
              <div className="inhalt"><b>{m.naechster === s.schluessel && 'Als Nächstes: '}{s.titel}</b>{!s.fertig && <> <Wer s={s} /></>}
                {s.fertig ? s.grund && <div><Grund s={s} /></div>
                  : s.faellig && <span className={`klein ${s.faellig < heute() ? 'fehlertext' : 'hinweis'}`}> · {s.faellig < heute() ? 'überfällig seit' : 'bis'} {datum(s.faellig)}</span>}
                {m.naechster === s.schluessel && s.danach && <div className="klein hinweis">{s.danach}</div>}
                <div>{aktion[s.schluessel]}</div></div>
              {s.automatisch ? <span className="klein hinweis">erkannt</span>
                : <label className="check"><input type="checkbox" aria-label={`${s.titel} erledigt`} checked={s.fertig} onChange={(e) => { const an = e.target.checked; tun(() => call('mieterwechselSchritt', v.id, s.schluessel, an)); }} /> erledigt</label>}
            </li>
          ))}
        </ol>
      </Dialog>
      {kuendigen && <Kuendigung vertrag={kuendigen.vertrag} einheit={kuendigen.einheit} onClose={() => { setKuendigen(null); reload(); }} />}
      {kaution && <Kautionsabrechnung vertragId={v.id} objekt={props.objekt} onClose={() => { setKaution(false); reload(); }} />}
    </>
  );
}

// § 19 BMG: filled in from the finished move-in protocol and filed with the tenant. Nobody moves in before the keys are
// handed over, so a later handover counts as the day of moving in.
async function bestaetigungAblegen(uebergabeId: number) {
  const u = await call('uebergabe', uebergabeId);
  const v = await call('get', 'mietverhaeltnisse', u.vertrag_id);
  const id = await musterbrief('Wohnungsgeberbestätigung (§ 19 BMG)', 'miete', { ...v, beginn: u.datum > v.beginn ? u.datum : v.beginn }, true);
  if (id) await call('uebergabeBestaetigung', uebergabeId, id);
}
