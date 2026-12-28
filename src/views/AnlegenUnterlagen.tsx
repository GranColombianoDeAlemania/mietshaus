// The papers of the assistant (E-38): what lies in the inbox and can be read, uploads, and one paper with its original
// beside the values. Nothing gets into the draft before „Übernehmen“.
import { useEffect, useState } from 'react';
import * as I from 'lucide-react';
import { call, datum, fehler, type Row } from '../api';
import { werteArt } from '../Merkfeld';
import { ctText, einheitLeer, nameAusPerson, zahlText, type Entwurf } from '../anlegen';
import type { Fundstelle } from '../fundstelle';
import { dateiSymbol } from '../icons';
import { Original, useMarke } from '../Original';
import { ordnerWaehlbar } from '../Hochladen';
import { Fenster, FensterTitel } from '../ui';
import { useLoad } from '../useLoad';
import { Eingabe, type Typ } from './Anlegen';

export const UNTERLAGEN: [string, string][] = [['mietvertrag', 'Mietvertrag'], ['kauf', 'Kaufvertrag / Grundbuch'], ['versicherung', 'Versicherung'], ['darlehen', 'Darlehen'], ['weg', 'WEG-Unterlagen']];
// Field of the form, field as read, label, kind. The form names are those of the draft.
type F = [ziel: string, gelesen: string, label: string, typ?: Typ];
const ANSCHRIFT: F[] = [['strasse', 'strasse', 'Straße und Hausnummer'], ['plz', 'plz', 'PLZ'], ['ort', 'ort', 'Ort']];
const FELDER: Record<string, F[]> = {
  mietvertrag: [['bezeichnung', 'bezeichnung', 'Bezeichnung der Einheit'], ['wohnflaeche', 'wohnflaeche', 'Fläche m²', 'zahl'], ['zimmer', 'zimmer', 'Zimmer', 'zahl'], ['name', 'person', 'Mieter'], ['name2', 'person2', 'Zweite Person im Vertrag'],
    ['beginn', 'beginn', 'Beginn', 'datum'], ['ende', 'ende', 'Befristet bis', 'datum'], ['kaltmiete', 'kaltmiete_ct', 'Kaltmiete im Vertrag', 'geld'], ['bk', 'bk_vz_ct', 'Vorauszahlung Betriebskosten', 'geld'], ['hk', 'hk_vz_ct', 'Vorauszahlung Heizkosten', 'geld'],
    ['sonstiges', 'sonstiges_ct', 'Garage / Sonstiges', 'geld'], ['kaution', 'kaution_ct', 'Kaution', 'geld'], ['personen', 'personen_anzahl', 'Personen in der Wohnung', 'zahl'], ...ANSCHRIFT],
  kauf: [...ANSCHRIFT, ['kaufpreis', 'kaufpreis_ct', 'Kaufpreis', 'geld'], ['kaufnebenkosten', 'kaufnebenkosten_ct', 'Nebenkosten', 'geld'], ['kaufdatum', 'kaufdatum', 'Übergang Nutzen und Lasten', 'datum'], ['gebaeudeanteil', 'gebaeudeanteil', 'Gebäudeanteil (%)', 'zahl'], ['baujahr', 'baujahr', 'Baujahr', 'zahl']],
  versicherung: [['art', 'art', 'Art'], ['gesellschaft', 'gesellschaft', 'Gesellschaft'], ['police', 'police', 'Policennummer'], ['beitrag', 'beitrag_ct', 'Beitrag im Jahr', 'geld'], ['faellig', 'faellig', 'Hauptfälligkeit', 'datum'], ['ablauf', 'ablauf', 'Ablauf', 'datum'], ['baujahr', 'baujahr', 'Baujahr', 'zahl'], ...ANSCHRIFT],
  darlehen: [['bank', 'bank', 'Bank'], ['vertragsnr', 'vertragsnr', 'Vertragsnummer'], ['betrag', 'betrag_ct', 'Darlehensbetrag', 'geld'], ['zinssatz', 'zinssatz', 'Sollzins (%)', 'zahl'], ['rate', 'rate_ct', 'Rate im Monat', 'geld'], ['tilgung_satz', 'tilgung_satz', 'Anfangstilgung (%)', 'zahl'],
    ['erste_rate', 'erste_rate', 'Erste Rate', 'datum'], ['zinsbindung_bis', 'zinsbindung_bis', 'Zinsbindung bis', 'datum']],
  weg: [...ANSCHRIFT, ['bezeichnung', 'bezeichnung', 'Einheit'], ['mea', 'mea', 'Miteigentumsanteile', 'zahl'], ['hausgeld', 'hausgeld_ct', 'Hausgeld im Monat', 'geld'], ['ruecklage', 'ruecklage_ct', 'davon Rücklage im Monat', 'geld'], ['ruecklage_stand', 'ruecklage_stand_ct', 'Stand der Rücklage', 'geld'],
    ['verwalter_bestellt_ab', 'verwalter_bestellt_ab', 'Verwalter bestellt ab', 'datum'], ['verwalter_bestellt_bis', 'verwalter_bestellt_bis', 'Verwalter bestellt bis', 'datum']],
};
const alsText = (typ: Typ | undefined, v: any) => (v == null ? '' : typeof v === 'object' ? nameAusPerson(v) : typ === 'geld' ? ctText(v) : typ === 'zahl' ? zahlText(v) : String(v));

type Uebernahme = (dok: { id: number; titel: string }, art: string, w: Row, ziel: number | null, einheiten: Row[]) => void;

export function Unterlagen(props: { e: Entwurf; onUebernehmen: Uebernahme; onEntfernen: (id: number) => void }) {
  const [docs, reload] = useLoad<Row[]>(() => call('anlegenUnterlagen'), []);
  const [offen, setOffen] = useState<Row | null>(null);
  const [alle, setAlle] = useState(false);
  const [laedt, setLaedt] = useState(false);
  const liest = docs?.some((d) => d.liest);
  // A paper just added is still being read on the server.
  useEffect(() => { if (!liest) return; const t = setInterval(reload, 3000); return () => clearInterval(t); }, [liest, reload]);
  const drin = new Map(props.e.dokumente.map((d) => [d.id, d]));
  const passt = (d: Row) => !!d.art || drin.has(d.id) || d.liest;
  const liste = (docs ?? []).filter((d) => alle || passt(d));
  const rest = (docs ?? []).filter((d) => !passt(d)).length;
  async function dazu(ordner: boolean) {
    setLaedt(true);
    try { await window.hv.dateienImportieren({ status: 'postfach' }, { dokument: true, ordner }); reload(); } catch (x) { fehler(x); } finally { setLaedt(false); }
  }
  return <div className="panel">
    <h3>Liegen Unterlagen bereit?</h3>
    <p className="hinweis">Mietshaus liest die Angaben aus Mietvertrag, Kaufvertrag, Versicherung, Darlehen und WEG-Unterlagen. Du siehst das Original daneben und übernimmst nur, was stimmt. Alles bleibt auf deinem Server.</p>
    {liste.length > 0 && <ul className="liste anl-docs">{liste.map((d) => { const Bild = dateiSymbol(d.datei), da = drin.get(d.id); return (
      <li key={d.id}><Bild size={18} /><span className="text"><b>{d.titel || d.name}</b><span className="klein hinweis">{d.liest ? 'wird gelesen …' : [UNTERLAGEN.find(([k]) => k === (da?.art ?? d.art))?.[1] ?? 'Art nicht erkannt', `im Postfach seit ${datum(d.erfasst)}`].join(' · ')}</span></span>
        {da ? <><span className="chip gruen"><I.Check size={13} /> übernommen</span><button className="link" onClick={() => props.onEntfernen(d.id)} title="Die übernommenen Angaben bleiben stehen">Nicht ablegen</button></>
          : <button disabled={d.liest} onClick={() => setOffen(d)}>Angaben ansehen</button>}</li>); })}</ul>}
    {docs && !liste.length && <p className="klein hinweis">Im Postfach liegt gerade nichts davon.</p>}
    <div className="buttons">
      <button className="icon" disabled={laedt} onClick={() => dazu(false)}><I.Upload size={15} />{laedt ? 'Wird geladen …' : 'Dokumente hinzufügen'}</button>
      {ordnerWaehlbar() && <button className="icon" disabled={laedt} onClick={() => dazu(true)}><I.FolderUp size={15} />Ganzen Ordner</button>}
      {(rest > 0 || alle) && <button className="link" onClick={() => setAlle(!alle)}>{alle ? 'Nur passende zeigen' : `Auch die übrigen im Postfach zeigen (${rest})`}</button>}
    </div>
    {offen && <Angaben dok={offen} e={props.e} onClose={() => setOffen(null)} onUebernehmen={(...a) => { props.onUebernehmen(...a); setOffen(null); }} />}
  </div>;
}

function Angaben(props: { dok: Row; e: Entwurf; onClose: () => void; onUebernehmen: Uebernahme }) {
  const { dok, e } = props;
  const [art, setArt] = useState<string>(dok.art ?? 'mietvertrag');
  const [d] = useLoad<Row>(() => call('dokumentAngaben', dok.id, art), [dok.id, art]);
  const [w, setW] = useState<Row>({});
  const { marke, holen, bei } = useMarke();
  const [gross, setGross] = useState(false);
  const [ziel, setZiel] = useState('');
  const [an, setAn] = useState<Set<number>>(new Set());
  const bereit = d?.id === dok.id && (d?.art === art || !d?.text);
  useEffect(() => {
    if (!bereit) return;
    // Rather empty than wrong: what is not certain is only offered below its field.
    setW(Object.fromEntries(FELDER[art].map(([k, g, , typ]) => [k, d!.felder[g]?.sicher ? alsText(typ, d!.felder[g].wert) : ''])));
    setAn(new Set(d!.einheiten.map((_: Row, i: number) => i)));
  }, [bereit, art]);
  const felder = FELDER[art].filter(([k]) => !(art === 'weg' && d?.einheiten?.length && ['bezeichnung', 'mea', 'hausgeld', 'ruecklage'].includes(k)) && !(e.objekt_id && ['strasse', 'plz', 'ort', 'baujahr'].includes(k)));
  const stelle = (g: string) => { const x = d?.felder?.[g]; return x ? { ...x.ort, sicher: x.sicher } as Fundstelle : null; };
  const einheiten = e.einheiten.filter((u) => !einheitLeer(u));
  const leer = Object.values(w).every((x) => !String(x ?? '').trim()) && !an.size;
  return <Fenster onClose={props.onClose}>
    <div className="dialog sehrbreit">
      <FensterTitel className="sr-only">{dok.titel}</FensterTitel>
      <div className={`postfach-raster zwei${gross ? ' orig-gross' : ''}`}>
        <Original datei={dok.datei} layout={d?.layout} marke={marke} gross={gross} onGross={setGross} />
        <div className="dok-rechts anl-angaben">
          <h2>{dok.titel}</h2>
          <div className="maske">
            <label className="breit">Was ist das?<Eingabe label="Was ist das?" typ={UNTERLAGEN} wert={art} onChange={setArt} /></label>
            {art === 'mietvertrag' && einheiten.length > 0 && <label className="breit">Für welche Einheit?<Eingabe label="Für welche Einheit?" typ={[['', 'Neue Einheit (oder gleiche Bezeichnung)'], ...einheiten.map((u) => [String(u.key), u.bezeichnung || u.name] as [string, string])]} wert={ziel} onChange={setZiel} /></label>}
          </div>
          {!d ? <p className="hinweis">Wird gelesen …</p> : <>
            {!d.text && <p className="hinweis">In diesem Dokument wurde kein Text erkannt. Du kannst die Angaben aus dem Original abschreiben.</p>}
            {d.hinweise.map((h: string) => <p key={h} className="hinweis anl-tipp"><I.Info size={16} /><span>{h}</span></p>)}
            {art === 'mietvertrag' && e.bestand && <p className="hinweis klein">Wurde die Miete seit dem Vertrag erhöht, trage hier die heutige ein. Die Miete davor fragt Mietshaus unter „Anfangsstände“ ab.</p>}
            {d.einheiten.length > 0 && art === 'weg' && <table className="kompakt"><thead><tr><th>Einheit</th><th className="num">MEA</th><th className="num">m²</th><th className="num">Hausgeld</th><th className="num">Rücklage</th></tr></thead>
              <tbody>{d.einheiten.map((x: Row, i: number) => <tr key={i} {...bei({ ...x.ort, sicher: true })} onClick={() => holen({ ...x.ort, sicher: true })}>
                <td><label className="check"><input type="checkbox" checked={an.has(i)} onChange={() => setAn((s) => { const n = new Set(s); if (!n.delete(i)) n.add(i); return n; })} /><span>{x.bezeichnung}</span></label></td>
                <td className="num">{zahlText(x.mea)}</td><td className="num">{zahlText(x.wohnflaeche)}</td><td className="num">{ctText(x.hausgeld_ct)}</td><td className="num">{ctText(x.ruecklage_ct)}</td></tr>)}</tbody></table>}
            <div className="maske zwei">{felder.map(([k, g, label, typ]) => { const s = stelle(g), vorschlag = s && !s.sicher ? alsText(typ, d.felder[g].wert) : ''; return (
              <label key={k} className={[s?.wort ? 'hat-stelle' : '', ['strasse', 'name', 'name2', 'bezeichnung', 'gesellschaft', 'bank'].includes(k) ? 'breit' : ''].filter(Boolean).join(' ') || undefined}
                {...bei(s)}>{label}{typ === 'geld' ? ' (€)' : ''}
                <Eingabe label={label} typ={typ} werte={typ ? undefined : werteArt(k)} wert={w[k]} onChange={(v) => setW({ ...w, [k]: v })} />
                {vorschlag && vorschlag !== w[k] && <button type="button" className="link anl-vorschlag" title="Nicht sicher erkannt: vergleiche den Wert mit dem Original" onClick={() => setW({ ...w, [k]: vorschlag })}>Vorschlag: {typ === 'datum' ? datum(vorschlag) : vorschlag}</button>}</label>); })}</div>
          </>}
          <div className="buttons"><button onClick={props.onClose}>Abbrechen</button><span className="spacer" />
            <button className="primary" disabled={!d || leer} onClick={() => props.onUebernehmen({ id: dok.id, titel: dok.titel }, art, w, ziel ? Number(ziel) : null, (d!.einheiten as Row[]).filter((_, i) => an.has(i)))}>Übernehmen</button></div>
        </div>
      </div>
    </div>
  </Fenster>;
}
