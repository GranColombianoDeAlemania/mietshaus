// The assistant for new houses and units (E-38): start and papers, house, units and tenants in one table, opening
// balances for what already exists, check. Little is mandatory; what is left out ends up in „Fehlt noch“.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import * as I from 'lucide-react';
import { call, datum, euro, fehlerText, heute, parseCent, personName, type Modus, type Row } from '../api';
import { Merkfeld, werteArt } from '../Merkfeld';
import { alsAufruf, ausgefuellt, buecherAb, einheitLeer, entwurfBegonnen, entwurfLaden, entwurfMerken, genutzteEinheiten, gleicheAnschrift, hausName, jahresbeginn, kopie, maengel, monatsersterNach, neueEinheit, neuerEntwurf,
  restschuld, uebernehmen, vertragDa, vorStichtag, vortagText, ctText, type Einheit, type Entwurf } from '../anlegen';
import { bestaetigen } from '../frage';
import { useSchmal } from '../handy';
import { useNavi } from '../navi';
import { orteZurPlz } from '../plz';
import { useLoad } from '../useLoad';
import { Unterlagen } from './AnlegenUnterlagen';
import { FehltNoch } from './FehltNoch';
import { ZAEHLER_ARTEN } from './Zaehler';

const EINHEIT_ARTEN = ['Wohnung', 'Gewerbe', 'Garage', 'Stellplatz', 'Keller', 'Sonstiges'];
const NUTZUNG: Record<string, [string, string][]> = {
  miete: [['mieter', 'Vermietet'], ['leer', 'Leer'], ['eigen', 'Eigennutzung']],
  weg: [['eigentuemer', 'Eigentümer'], ['leer', 'Noch offen']],
  gemischt: [['mieter', 'Vermietet'], ['eigentuemer', 'Eigentümer'], ['leer', 'Leer / offen'], ['eigen', 'Eigennutzung']],
};

export type Typ = 'text' | 'geld' | 'zahl' | 'datum' | [string, string][];
// One input without its label; label is read out and shown above it on the phone.
// werte: the kind of values entered elsewhere that are offered (Merkfeld).
export function Eingabe(props: { werte?: string; dazu?: (d: Row) => void; label: string; wert: unknown; typ?: Typ; onChange: (v: string) => void; platzhalter?: string; liste?: string; ziffern?: boolean; [k: `on${string}`]: any }) {
  const { label, wert, typ = 'text', onChange, platzhalter, liste, ziffern, werte, dazu, ...rest } = props;
  if (werte) return <Merkfeld art={werte} label={label} value={String(wert ?? '')} platzhalter={platzhalter} onChange={(v, d) => { onChange(v); if (d) dazu?.(d); }} {...rest} />;
  if (Array.isArray(typ)) return <select aria-label={label} value={String(wert ?? '')} onChange={(e) => onChange(e.target.value)} {...rest}>{typ.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>;
  return <input aria-label={label} type={typ === 'datum' ? 'date' : 'text'} inputMode={typ === 'geld' || typ === 'zahl' ? 'decimal' : ziffern ? 'numeric' : undefined} className={typ === 'geld' || typ === 'zahl' ? 'num' : undefined}
    value={String(wert ?? '')} placeholder={platzhalter} list={liste} onChange={(e) => onChange(e.target.value)} {...rest} />;
}
type Feld = { key: string; label: string; typ?: Typ; breit?: boolean; platzhalter?: string };
export function Felder(props: { felder: Feld[]; werte: Row; onChange: (k: string, v: string) => void }) {
  return <div className="maske">{props.felder.map((f) => (
    <label key={f.key} className={f.breit ? 'breit' : undefined}>{f.label}{f.typ === 'geld' ? ' (€)' : ''}
      <Eingabe label={f.label} typ={f.typ} werte={f.typ ? undefined : werteArt(f.key)} dazu={(d) => { for (const [k, v] of Object.entries(d)) if (props.felder.some((x) => x.key === k) && !props.werte[k]) props.onChange(k, v as string); }} wert={props.werte[f.key]} platzhalter={f.platzhalter} onChange={(v) => props.onChange(f.key, v)} /></label>
  ))}</div>;
}

const Wahl = (props: { titel: string; wert: string | null; optionen: [string, string, string][]; onChange: (v: string) => void }) => (
  <fieldset className="anl-wahl"><legend>{props.titel}</legend>
    <div>{props.optionen.map(([v, titel, text]) => (
      <label key={v} className={props.wert === v ? 'gewaehlt' : undefined}><input type="radio" name={props.titel} checked={props.wert === v} onChange={() => props.onChange(v)} /><span><b>{titel}</b><span className="klein">{text}</span></span></label>
    ))}</div>
  </fieldset>
);

export function Anlegen(props: { modus: Modus; objekte: Row[]; reload: () => void; onOpen: (id: number) => void }) {
  const navi = useNavi();
  const schmal = useSchmal();
  const [start] = useState(() => {
    let gewuenscht: number | null | undefined;
    try {
      const a = /^anlegen(?::(\d+))?$/.exec(sessionStorage.getItem('aktion') ?? '');
      if (a) gewuenscht = a[1] ? Number(a[1]) : null;
    } catch {}
    const da = entwurfLaden();
    const passt = entwurfBegonnen(da) && (da!.objekt_id ? props.objekte.some((o) => o.id === da!.objekt_id) : props.modus === 'weg' ? da!.art !== 'miete' : da!.art !== 'weg');
    const neu = neuerEntwurf(props.modus, gewuenscht ?? null);
    // A draft goes on where it was left; if something else was asked for now, the user decides.
    return !passt ? { e: neu, alt: null } : gewuenscht === undefined || gewuenscht === da!.objekt_id ? { e: da!, alt: null } : { e: neu, alt: da! };
  });
  const [e, setE] = useState<Entwurf>(start.e);
  const [alt, setAlt] = useState<Entwurf | null>(start.alt);
  const [fertig, setFertig] = useState<Row | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [meldung, setMeldung] = useState('');
  const [zeigeFehler, setZeigeFehler] = useState(false);
  const [personen] = useLoad<Row[]>(() => call('personen'), []);
  // What was asked for stays noted until something is entered: the page may be mounted twice when the house filter changes.
  const begonnen = !alt && entwurfBegonnen(e);
  useEffect(() => { try { if (begonnen && sessionStorage.getItem('aktion')?.startsWith('anlegen')) sessionStorage.removeItem('aktion'); } catch {} }, [begonnen]);
  useEffect(() => { if (!fertig && !alt) entwurfMerken(entwurfBegonnen(e) ? e : null); }, [e, fertig, alt]);
  const setze = (w: Partial<Entwurf>) => { setMeldung(''); setE((x) => ({ ...x, ...w })); };
  const haus = (k: string, v: string) => setE((x) => {
    const h: Row = { ...x.haus, [k]: v };
    // Bought during the year: the books start with the first full month after the hand-over.
    const st = k === 'kaufdatum' && x.bestand && /^20\d\d/.test(v) && v > jahresbeginn() && v <= heute() ? monatsersterNach(v) : x.stichtag;
    return { ...x, haus: h, stichtag: st <= heute() ? st : x.stichtag };
  });
  const einheit = (key: number, w: Row) => setE((x) => ({ ...x, einheiten: x.einheiten.map((u) => (u.key === key ? { ...u, ...w } : u)) }));

  const vorhanden = !!e.objekt_id, objekt = props.objekte.find((o) => o.id === e.objekt_id);
  const art = objekt?.art ?? e.art;
  useEffect(() => { if (art !== e.art) setE((x) => ({ ...x, art, einheiten: x.einheiten.map((u) => (einheitLeer(u) ? neueEinheit(u.key, art) : u)) })); }, [art, e.art]);
  const schritte = [{ nr: 0, titel: 'Start' }, ...(vorhanden ? [] : [{ nr: 1, titel: 'Haus' }]), { nr: 2, titel: art === 'weg' ? 'Einheiten & Eigentümer' : 'Einheiten & Mieter' },
    { nr: 3, titel: e.bestand ? 'Anfangsstände' : 'Zähler' }, { nr: 4, titel: 'Prüfen' }];
  const offen = maengel(e);
  const pos = Math.max(0, schritte.findIndex((s) => s.nr === e.schritt));
  const gehe = (nr: number) => { setZeigeFehler(false); setze({ schritt: nr }); document.querySelector('main')?.scrollTo({ top: 0 }); };
  const weiter = () => {
    if (e.schritt === 0 && e.bestand == null) { setZeigeFehler(true); return; }
    gehe(schritte[pos + 1].nr);
  };

  async function speichern() {
    if (laeuft) return;
    setLaeuft(true); setMeldung('');
    try {
      const r = await call<Row>('anlegenSpeichern', alsAufruf(e));
      entwurfMerken(null);
      setFertig(r);
      props.reload();
      window.dispatchEvent(new Event('hv-daten'));
    } catch (x) { setMeldung(fehlerText(x)); } finally { setLaeuft(false); }
  }
  async function verwerfen() {
    if (entwurfBegonnen(e) && !await bestaetigen('Alle Eingaben im Assistenten verwerfen? Dokumente bleiben im Postfach.', { ja: 'Verwerfen' })) return;
    entwurfMerken(null);
    setE(neuerEntwurf(props.modus));
    navi.zu({ seite: 'objekte' });
  }

  if (fertig) return <Fertig r={fertig} e={e} onOpen={props.onOpen} noch={() => { setFertig(null); setE({ ...neuerEntwurf(props.modus, fertig.objekt_id), bestand: e.bestand, stichtag: e.stichtag }); }} />;

  if (alt) return <section className="anlegen">
    <div className="toolbar"><h1>Angefangene Eingaben</h1></div>
    <div className="panel"><p>Du hast „{props.objekte.find((o) => o.id === alt.objekt_id)?.bezeichnung ?? (hausName(alt) || 'ein neues Haus')}“ angefangen und noch nicht angelegt.</p>
      <div className="buttons"><button className="primary" onClick={() => { setE(alt); setAlt(null); }}>Weitermachen</button><button onClick={() => setAlt(null)}>Verwerfen und neu beginnen</button></div></div>
  </section>;

  return (
    <section className="anlegen">
      <div className="toolbar"><h1>{vorhanden ? 'Einheiten hinzufügen' : 'Haus anlegen'}</h1><span className="spacer" />{entwurfBegonnen(e) && <button onClick={verwerfen}>Verwerfen</button>}</div>
      <ol className="anl-leiste" aria-label="Schritte">{schritte.map((s, i) => (
        <li key={s.nr} className={i === pos ? 'jetzt' : i < pos ? 'fertig' : undefined} aria-current={i === pos ? 'step' : undefined}>
          <button onClick={() => (e.bestand == null && s.nr ? setZeigeFehler(true) : gehe(s.nr))}><span className="nr">{i < pos ? <I.Check size={13} /> : i + 1}</span><span className="name">{s.titel}</span></button></li>
      ))}</ol>

      {e.schritt === 0 && <Start e={e} setze={setze} setE={setE} modus={props.modus} objekte={props.objekte} fehlt={zeigeFehler && e.bestand == null} />}
      {e.schritt === 1 && !vorhanden && <Haus e={e} haus={haus} setze={setze} objekte={props.objekte} />}
      {e.schritt === 2 && <Einheiten e={e} art={art} setze={setze} einheit={einheit} personen={personen ?? []} schmal={schmal} />}
      {e.schritt === 3 && <Staende e={e} art={art} setze={setze} einheit={einheit} haus={haus} schmal={schmal} />}
      {e.schritt === 4 && <Pruefen e={e} art={art} setze={setze} objekt={objekt} offen={offen} gehe={gehe} />}

      {meldung && <p className="fehler" role="alert">{meldung}</p>}
      <div className="buttons anl-fuss">
        {pos > 0 && <button onClick={() => gehe(schritte[pos - 1].nr)}>Zurück</button>}
        <span className="spacer" />
        {e.schritt === 4 ? <button className="primary" disabled={laeuft || offen.length > 0} onClick={speichern}>{laeuft ? 'Wird angelegt …' : 'Anlegen'}</button>
          : <button className="primary" onClick={weiter}>Weiter</button>}
      </div>
    </section>
  );
}

// ---------- 1 start ----------
function Start(props: { e: Entwurf; setze: (w: Partial<Entwurf>) => void; setE: (f: (e: Entwurf) => Entwurf) => void; modus: Modus; objekte: Row[]; fehlt: boolean }) {
  const { e, setze } = props;
  const weg = props.modus === 'weg';
  return <>
    <div className="panel">
      {props.objekte.length > 0 && <Wahl titel="Was möchtest du anlegen?" wert={e.objekt_id ? 'einheiten' : 'haus'} onChange={(v) => setze({ objekt_id: v === 'einheiten' ? props.objekte[0].id : null, ...(v === 'haus' ? { art: weg ? 'weg' : 'miete' } : {}) })}
        optionen={[['haus', 'Ein Haus', 'mit seinen Einheiten'], ['einheiten', 'Nur Einheiten', 'in einem Haus, das schon in Mietshaus steht']]} />}
      {e.objekt_id ? <div className="maske"><label className="breit">In welchem Haus?
        <select value={e.objekt_id} onChange={(x) => setze({ objekt_id: Number(x.target.value) })}>{props.objekte.map((o) => <option key={o.id} value={o.id}>{o.bezeichnung}</option>)}</select></label></div>
        : <Wahl titel="Wie wird es verwaltet?" wert={e.art} onChange={(v) => setze({ art: v, einheiten: e.einheiten.map((u) => (einheitLeer(u) ? neueEinheit(u.key, v) : u)) })}
          optionen={[...(weg ? [['weg', 'WEG', 'Eigentümer, Hausgeld, Rücklage']] : [['miete', 'Mietshaus', 'Mieter, Miete, Betriebskosten']]), ['gemischt', 'Gemischt', 'WEG mit eigenen vermieteten Wohnungen']] as [string, string, string][]} />}
      <Wahl titel="Neu oder bereits bestehend?" wert={e.bestand == null ? null : e.bestand ? 'bestand' : 'neu'} onChange={(v) => setze({ bestand: v === 'bestand' })}
        optionen={[['neu', 'Neu', weg ? 'Neue Gemeinschaft: Es gibt keine früheren Zahlungen.' : 'Leer oder neu gebaut: Die ersten Mieter kommen noch oder fangen gerade an.'],
          ['bestand', 'Besteht schon', weg ? 'Die WEG läuft bereits. Mietshaus fragt nach Rücklage und Anfangsständen.' : 'Es wohnen schon Mieter dort, auch bei einem gerade gekauften Haus. Mietshaus fragt nach Anfangsständen.']]} />
      {props.fehlt && <p className="fehlertext" role="alert">Bitte wähle, ob es neu ist oder schon besteht.</p>}
    </div>
    <Unterlagen e={e} onUebernehmen={(dok, art, w, ziel, einheiten) => props.setE((x) => uebernehmen(x, dok, art, w, ziel, einheiten))} onEntfernen={(id) => props.setE((x) => ({ ...x, dokumente: x.dokumente.filter((d) => d.id !== id) }))} />
  </>;
}

// ---------- 2 house ----------
function Haus(props: { e: Entwurf; haus: (k: string, v: string) => void; setze: (w: Partial<Entwurf>) => void; objekte: Row[] }) {
  const { e, haus, setze } = props, h = e.haus;
  const [orte, setOrte] = useState<string[]>([]);
  const gleich = props.objekte.find((o) => gleicheAnschrift(o, h));
  const plz = (v: string) => { haus('plz', v); orteZurPlz(v).then((l) => { setOrte(l); if (l.length === 1 && !h.ort) haus('ort', l[0]); }); };
  const liste = (k: 'versicherungen' | 'darlehen', i: number, w: Row | null) => setze({ [k]: w ? e[k].map((x, j) => (j === i ? { ...x, ...w } : x)) : e[k].filter((_, j) => j !== i) });
  return <>
    {gleich && <p className="hinweis anl-tipp"><I.Info size={16} /><span>An dieser Anschrift gibt es schon „{gleich.bezeichnung}“. <button className="link" onClick={() => setze({ objekt_id: gleich.id, schritt: 2 })}>Einheiten dort hinzufügen</button></span></p>}
    <div className="panel">
      <h3>Anschrift</h3>
      <div className="maske">
        <label className="breit">Straße und Hausnummer<Eingabe label="Straße und Hausnummer" werte="strasse" wert={h.strasse} onChange={(v) => haus('strasse', v)} /></label>
        <label>PLZ<Eingabe label="PLZ" wert={h.plz} onChange={plz} ziffern /></label>
        <label>Ort<Eingabe label="Ort" wert={h.ort} liste="anl-orte" onChange={(v) => haus('ort', v)} /><datalist id="anl-orte">{orte.map((o) => <option key={o} value={o} />)}</datalist></label>
        <label className="breit">Name in Mietshaus<Eingabe label="Name in Mietshaus" wert={h.bezeichnung} platzhalter={h.strasse || 'z. B. Birkenweg 4'} onChange={(v) => haus('bezeichnung', v)} /></label>
        <label>Baujahr<Eingabe label="Baujahr" typ="zahl" wert={h.baujahr} onChange={(v) => haus('baujahr', v)} /></label>
      </div>
    </div>
    <Teil titel="Bankkonto des Hauses" kurz={h.iban || 'IBAN für Kontoauszug und Lastschrift'} offen={!!h.iban}>
      <Felder werte={h} onChange={haus} felder={[{ key: 'iban', label: 'IBAN', breit: true }, { key: 'bank', label: 'Bank' }, { key: 'bic', label: 'BIC' }]} /></Teil>
    {e.art !== 'weg' && <Teil titel="Kauf" kurz={h.kaufpreis ? `${h.kaufpreis} €${h.kaufdatum ? `, ${datum(h.kaufdatum)}` : ''}` : 'für Rendite und Abschreibung'} offen={!!h.kaufpreis}>
      <Felder werte={h} onChange={haus} felder={[{ key: 'kaufpreis', label: 'Kaufpreis', typ: 'geld' }, { key: 'kaufnebenkosten', label: 'Nebenkosten', typ: 'geld' }, { key: 'kaufdatum', label: 'Übergang Nutzen und Lasten', typ: 'datum' }, { key: 'gebaeudeanteil', label: 'Gebäudeanteil (%)', typ: 'zahl' }]} /></Teil>}
    {e.art !== 'miete' && <Teil titel="Verwalter" kurz={h.verwalter_bestellt_bis ? `bestellt bis ${datum(h.verwalter_bestellt_bis)}` : 'Dauer der Bestellung'} offen={!!h.verwalter_bestellt_bis}>
      <Felder werte={h} onChange={haus} felder={[{ key: 'verwalter_bestellt_ab', label: 'Bestellt ab', typ: 'datum' }, { key: 'verwalter_bestellt_bis', label: 'Bestellt bis', typ: 'datum' }]} /></Teil>}
    <Teil titel="Versicherungen" kurz={e.versicherungen.map((v) => v.art).filter(Boolean).join(', ') || 'z. B. Wohngebäude'} offen={e.versicherungen.length > 0}>
      {e.versicherungen.map((v, i) => <Eintrag key={i} entfernen={() => liste('versicherungen', i, null)}><Felder werte={v} onChange={(k, w) => liste('versicherungen', i, { [k]: w })}
        felder={[{ key: 'art', label: 'Art' }, { key: 'gesellschaft', label: 'Gesellschaft' }, { key: 'police', label: 'Policennummer' }, { key: 'beitrag', label: 'Beitrag im Jahr', typ: 'geld' }, { key: 'faellig', label: 'Hauptfälligkeit', typ: 'datum' }, { key: 'ablauf', label: 'Ablauf', typ: 'datum' }]} /></Eintrag>)}
      <button onClick={() => setze({ versicherungen: [...e.versicherungen, { art: e.versicherungen.length ? '' : 'Wohngebäude' }] })}>Versicherung hinzufügen</button></Teil>
    <Teil titel="Darlehen" kurz={e.darlehen.map((d) => d.bank).filter(Boolean).join(', ') || 'Bank, Zins und Rate'} offen={e.darlehen.length > 0}>
      {e.darlehen.map((d, i) => {
        // A running loan is entered with what is still owed on the cut-off date; from there the repayment plan goes on.
        const r = e.bestand ? restschuld(parseCent(d.betrag), d.zinssatz ? Number(String(d.zinssatz).replace(',', '.')) : null, d.rate ? parseCent(d.rate) : null, d.tilgung_satz ? Number(String(d.tilgung_satz).replace(',', '.')) : null, d.erste_rate ?? '', e.stichtag) : null;
        return <Eintrag key={i} entfernen={() => liste('darlehen', i, null)}>
          <Felder werte={d} onChange={(k, w) => liste('darlehen', i, { [k]: w })}
            felder={[{ key: 'bank', label: 'Bank' }, { key: 'vertragsnr', label: 'Vertragsnummer' }, { key: 'betrag', label: e.bestand ? `Restschuld am ${datum(e.stichtag)}` : 'Darlehensbetrag', typ: 'geld' }, { key: 'zinssatz', label: 'Sollzins (%)', typ: 'zahl' },
              { key: 'rate', label: 'Rate im Monat', typ: 'geld' }, { key: 'tilgung_satz', label: 'oder Anfangstilgung (%)', typ: 'zahl' }, { key: 'erste_rate', label: e.bestand ? 'Erste Rate ab Stichtag' : 'Erste Rate', typ: 'datum' }, { key: 'zinsbindung_bis', label: 'Zinsbindung bis', typ: 'datum' }]} />
          {r && <p className="hinweis anl-tipp"><I.Info size={16} /><span>Die erste Rate liegt vor dem {datum(e.stichtag)}. Ist {d.betrag} € der ursprüngliche Betrag, sind nach Plan noch {euro(r.rest_ct)} offen. Vergleiche das mit dem Darlehensauszug der Bank. <button className="link"
            onClick={() => liste('darlehen', i, { betrag: ctText(r.rest_ct), erste_rate: r.erste_rate, ...(d.rate ? {} : { rate: ctText(Math.round(parseCent(d.betrag) * (Number(String(d.zinssatz).replace(',', '.')) + Number(String(d.tilgung_satz || 0).replace(',', '.'))) / 100 / 12)) }) })}>{euro(r.rest_ct)} übernehmen</button></span></p>}
        </Eintrag>;
      })}
      <button onClick={() => setze({ darlehen: [...e.darlehen, {}] })}>Darlehen hinzufügen</button></Teil>
  </>;
}
const Teil = (props: { titel: string; kurz: string; offen?: boolean; children: ReactNode }) => {
  const [offen] = useState(props.offen);
  return <details className="beleg-teil anl-teil" open={offen}><summary><b>{props.titel}</b> <span className="klein hinweis">{props.kurz}</span></summary>{props.children}</details>;
};
const Eintrag = (props: { children: ReactNode; entfernen: () => void }) => <div className="anl-eintrag">{props.children}<button className="link" onClick={props.entfernen}>Entfernen</button></div>;

// ---------- 3 units ----------
function Einheiten(props: { e: Entwurf; art: string; setze: (w: Partial<Entwurf>) => void; einheit: (key: number, w: Row) => void; personen: Row[]; schmal: boolean }) {
  const { e, art, setze, einheit } = props;
  const [mehr, setMehr] = useState<Set<number>>(new Set());
  const [anzahl, setAnzahl] = useState('5');
  const namen = useMemo(() => new Map(props.personen.map((p) => [personName(p), p.id])), [props.personen]);
  const dazu = (n: number) => setze({ einheiten: [...e.einheiten, ...Array.from({ length: n }, (_, i) => neueEinheit(e.nr + i, art))], nr: e.nr + n });
  const nachbar = (u: Einheit) => { const i = e.einheiten.indexOf(u); setze({ einheiten: [...e.einheiten.slice(0, i + 1), kopie(u, e.nr), ...e.einheiten.slice(i + 1)], nr: e.nr + 1 }); };
  const miete = art !== 'weg', weg = art !== 'miete';
  const spalten: { key: string; label: string; typ?: Typ; klasse?: string; nur?: (u: Row) => boolean; platz?: string }[] = [
    { key: 'bezeichnung', label: 'Bezeichnung', klasse: 'b-name', platz: weg && !miete ? 'WE 1' : 'EG links' },
    { key: 'art', label: 'Art', typ: EINHEIT_ARTEN.map((a) => [a, a]), klasse: 'b-art' },
    { key: 'wohnflaeche', label: 'Fläche m²', typ: 'zahl', klasse: 'b-zahl' },
    ...(weg ? [{ key: 'mea', label: 'MEA', typ: 'zahl' as Typ, klasse: 'b-zahl' }] : []),
    { key: 'nutzung', label: 'Nutzung', typ: NUTZUNG[art], klasse: 'b-art' },
    { key: 'name', label: miete && weg ? 'Mieter / Eigentümer' : miete ? 'Mieter' : 'Eigentümer', klasse: 'b-person', nur: vertragDa, platz: 'Vorname Nachname' },
    { key: 'beginn', label: miete ? 'Vertrag seit' : 'Eigentümer seit', typ: 'datum', klasse: 'b-datum', nur: (u) => vertragDa(u) || u.nutzung === 'eigen' },
    ...(miete ? [{ key: 'kaltmiete', label: 'Kaltmiete €', typ: 'geld' as Typ, klasse: 'b-geld', nur: (u: Row) => u.nutzung === 'mieter' }, { key: 'bk', label: 'Betriebsk. €', typ: 'geld' as Typ, klasse: 'b-geld', nur: (u: Row) => u.nutzung === 'mieter' },
      { key: 'hk', label: 'Heizk. €', typ: 'geld' as Typ, klasse: 'b-geld', nur: (u: Row) => u.nutzung === 'mieter' }, { key: 'kaution', label: 'Kaution €', typ: 'geld' as Typ, klasse: 'b-geld', nur: (u: Row) => u.nutzung === 'mieter' }] : []),
    ...(weg ? [{ key: 'hausgeld', label: 'Hausgeld €', typ: 'geld' as Typ, klasse: 'b-geld', nur: (u: Row) => u.nutzung === 'eigentuemer' }, { key: 'ruecklage', label: 'davon Rücklage €', typ: 'geld' as Typ, klasse: 'b-geld', nur: (u: Row) => u.nutzung === 'eigentuemer' }] : []),
  ];
  const aendern = (u: Einheit, k: string, v: string) => einheit(u.key, k === 'name' ? { name: v, person_id: namen.get(v) ?? null } : k === 'art' && ['Garage', 'Stellplatz', 'Keller'].includes(v) && einheitLeer(u) && u.nutzung === 'mieter' ? { art: v, nutzung: 'leer' } : { [k]: v });
  const feld = (u: Einheit, s: (typeof spalten)[number]) => <Eingabe label={s.label} typ={s.typ} wert={u[s.key]} platzhalter={s.platz} liste={s.key === 'name' ? 'anl-personen' : undefined} onChange={(v) => aendern(u, s.key, v)} />;
  const mehrFelder = (u: Einheit) => <Felder werte={u} onChange={(k, v) => einheit(u.key, { [k]: v })} felder={[{ key: 'zimmer', label: 'Zimmer', typ: 'zahl' },
    ...(vertragDa(u) ? [...(u.person_id ? [] : [{ key: 'email', label: 'E-Mail' }, { key: 'telefon', label: 'Telefon' }]), { key: 'name2', label: 'Zweite Person im Vertrag' },
      { key: 'ende', label: 'Befristet bis / endet am', typ: 'datum' as Typ }] : []),
    ...(u.nutzung === 'mieter' ? [{ key: 'personen', label: 'Personen in der Wohnung', typ: 'zahl' as Typ }, { key: 'sonstiges', label: 'Garage / Sonstiges im Monat', typ: 'geld' as Typ }] : [])]} />;
  const knoepfe = (u: Einheit) => <>
    <button className="icon" title="Weitere Angaben" aria-label="Weitere Angaben" aria-expanded={mehr.has(u.key)} onClick={() => setMehr((m) => { const n = new Set(m); if (!n.delete(u.key)) n.add(u.key); return n; })}><I.Ellipsis size={16} />{props.schmal && 'Mehr'}</button>
    <button className="icon" title="Zeile kopieren (ohne Mieter)" aria-label="Zeile kopieren" onClick={() => nachbar(u)}><I.Copy size={15} />{props.schmal && 'Kopieren'}</button>
    <button className="icon" title="Zeile entfernen" aria-label="Zeile entfernen" onClick={() => setze({ einheiten: e.einheiten.length > 1 ? e.einheiten.filter((x) => x.key !== u.key) : [neueEinheit(e.nr, art)], nr: e.nr + 1, zaehler: e.zaehler.filter((z) => Number(z.einheit) !== u.key), dokumente: e.dokumente.map((d) => (d.einheit === u.key ? { ...d, einheit: null } : d)) })}><I.X size={15} />{props.schmal && 'Entfernen'}</button>
  </>;
  return <div className="panel">
    <p className="hinweis">Eine Zeile je Einheit. Für den Anfang genügen Bezeichnung, Name und Beginn, alles andere kannst du nachtragen.{miete && weg ? ' Je Einheit trägst du hier den Mieter oder den Eigentümer ein, den anderen danach unter „Einheiten“.' : ''}</p>
    <datalist id="anl-personen">{props.personen.map((p) => <option key={p.id} value={personName(p)} />)}</datalist>
    {props.schmal ? <div className="anl-karten">{e.einheiten.map((u, i) => (
      <div key={u.key} className="anl-karte" role="group" aria-label={u.bezeichnung || `Einheit ${i + 1}`}><b>{u.bezeichnung || `Einheit ${i + 1}`}</b>
        <div className="maske">{spalten.filter((s) => !s.nur || s.nur(u)).map((s) => <label key={s.key} className={['name', 'beginn', 'bezeichnung'].includes(s.key) ? 'breit' : undefined}>{s.label}{feld(u, s)}</label>)}</div>
        {mehr.has(u.key) && mehrFelder(u)}
        <div className="buttons">{knoepfe(u)}</div></div>
    ))}</div>
      : <div className="scroll-x"><table className="anl-tabelle kein-kurz">
        <thead><tr>{spalten.map((s) => <th key={s.key} className={`${s.klasse}${s.typ === 'geld' || s.typ === 'zahl' ? ' num' : ''}`}>{s.label}</th>)}<th><span className="sr-only">Zeile</span></th></tr></thead>
        <tbody>{e.einheiten.flatMap((u) => [
          <tr key={u.key}>{spalten.map((s) => <td key={s.key}>{!s.nur || s.nur(u) ? feld(u, s) : null}</td>)}<td className="anl-knoepfe">{knoepfe(u)}</td></tr>,
          ...(mehr.has(u.key) ? [<tr key={`${u.key}m`} className="anl-mehr"><td colSpan={spalten.length + 1}>{mehrFelder(u)}</td></tr>] : []),
        ])}</tbody></table></div>}
    <div className="buttons">
      <button onClick={() => dazu(1)}><I.Plus size={15} />Einheit</button>
      <span className="anl-anzahl"><button onClick={() => dazu(Math.max(1, Math.min(200, Number(anzahl) || 1)))}><I.Plus size={15} />Mehrere</button><input className="num" inputMode="numeric" aria-label="Wie viele Zeilen" value={anzahl} onChange={(x) => setAnzahl(x.target.value)} /></span>
    </div>
  </div>;
}

// ---------- 4 opening balances ----------
function Staende(props: { e: Entwurf; art: string; setze: (w: Partial<Entwurf>) => void; einheit: (key: number, w: Row) => void; haus: (k: string, v: string) => void; schmal: boolean }) {
  const { e, art, setze, einheit } = props;
  const units = genutzteEinheiten(e), alt = units.filter((u) => vorStichtag(e, u));
  const monate = useMemo(() => { const [j, m] = heute().split('-').map(Number); return Array.from({ length: 60 }, (_, i) => { const d = new Date(j, m - 1 - i, 1, 12); const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`; return [iso, `1. ${d.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })}`] as [string, string]; }); }, []);
  const alles = alt.length > 0 && alt.every((u) => u.alles);
  const mieter = alt.some((u) => u.nutzung === 'mieter');
  const zeile = (z: Row, i: number) => ({ setz: (w: Row) => setze({ zaehler: e.zaehler.map((x, j) => (j === i ? { ...x, ...w } : x)) }), weg: () => setze({ zaehler: e.zaehler.filter((_, j) => j !== i) }), z });
  const wohnungen = units.filter((u) => u.art === 'Wohnung' || u.art === 'Gewerbe');
  const kwWw = () => setze({ zaehler: [...e.zaehler, ...wohnungen.flatMap((u) => ['kaltwasser', 'warmwasser'].filter((a) => !e.zaehler.some((z) => Number(z.einheit) === u.key && z.art === a)).map((a) => ({ einheit: u.key, art: a })))] });
  const einheiten: [string, string][] = [['', 'Ganzes Haus'], ...units.map((u) => [String(u.key), u.bezeichnung || 'ohne Namen'] as [string, string])];
  const felder = (u: Row): { key: string; label: string; typ: Typ; nur?: boolean }[] => [{ key: 'rueckstand', label: 'Rückstand €', typ: 'geld', nur: !u.alles },
    ...(mieter ? [{ key: 'kaution_gezahlt', label: 'Kaution gezahlt €', typ: 'geld' as Typ, nur: u.nutzung === 'mieter' }, { key: 'erhoehung_ab', label: 'Letzte Mieterhöhung am', typ: 'datum' as Typ, nur: u.nutzung === 'mieter' }, { key: 'erhoehung_vorher', label: 'Kaltmiete davor €', typ: 'geld' as Typ, nur: u.nutzung === 'mieter' }] : [])];
  const haken = (u: Einheit) => <label className="check"><input type="checkbox" checked={!!u.alles} onChange={(x) => einheit(u.key, { alles: x.target.checked })} /><span>seit {datum(u.beginn)} vorhanden</span></label>;
  return <>
    {e.bestand && <div className="panel">
      <h3>Ab wann führt Mietshaus die Bücher?</h3>
      <div className="maske">
        <label className="breit">Stichtag<Eingabe label="Stichtag" typ={monate.some(([m]) => m === e.stichtag) ? monate : [[e.stichtag, datum(e.stichtag)], ...monate]} wert={e.stichtag} onChange={(v) => setze({ stichtag: v })} /></label>
        {!e.objekt_id && <label>Kontostand am {vortagText(buecherAb(e))} (€)<Eingabe label="Kontostand" typ="geld" wert={e.kontostand} onChange={(v) => setze({ kontostand: v })} /></label>}
        {!e.objekt_id && art !== 'miete' && <label>Rücklage am {vortagText(buecherAb(e))} (€)<Eingabe label="Rücklage" typ="geld" wert={e.ruecklage} onChange={(v) => setze({ ruecklage: v })} /></label>}
        {!e.objekt_id && art !== 'weg' && <label>Betriebskosten abgerechnet bis<Eingabe label="Betriebskosten abgerechnet bis" typ="datum" wert={e.haus.nk_abgerechnet_bis} onChange={(v) => props.haus('nk_abgerechnet_bis', v)} /></label>}
      </div>
      <p className="hinweis klein">Ab diesem Tag bucht Mietshaus Miete und Hausgeld. Üblich ist der Beginn des Wirtschaftsjahres, dann passt die erste Abrechnung für das ganze Jahr.</p>
    </div>}
    {e.bestand && <div className="panel">
      <h3>{art === 'weg' ? 'Eigentümer' : 'Mieter'} von vor dem {datum(e.stichtag)}</h3>
      {!alt.length ? <p className="hinweis">Keine. Alle Verträge beginnen am Stichtag oder später und werden ab ihrem Beginn gebucht.</p> : <>
        <p className="hinweis">Liegen dir alle Zahlungen seit Beginn vor, setze den Haken: Dann bucht Mietshaus ab dem Vertragsbeginn. Lies danach die Kontoauszüge seit damals ein, sonst gelten die Monate als offen. Ohne Haken genügt der Stand am Stichtag: Rückstand, oder ein Guthaben mit Minus davor.</p>
        {alt.length > 1 && <label className="check"><input type="checkbox" checked={alles} onChange={(x) => setze({ einheiten: e.einheiten.map((u) => (vorStichtag(e, u) ? { ...u, alles: x.target.checked } : u)) })} /><span>Für alle liegen die Zahlungen seit Beginn vor</span></label>}
        {props.schmal ? <div className="anl-karten">{alt.map((u) => <div key={u.key} className="anl-karte" role="group" aria-label={u.bezeichnung}><b>{u.bezeichnung} · {u.name}</b>{haken(u)}
          <div className="maske">{felder(u).filter((f) => f.nur !== false).map((f) => <label key={f.key} className="breit">{f.label}<Eingabe label={f.label} typ={f.typ} wert={u[f.key]} onChange={(v) => einheit(u.key, { [f.key]: v })} /></label>)}</div></div>)}</div>
          : <div className="scroll-x"><table className="anl-tabelle kein-kurz">
            <thead><tr><th>Einheit</th><th>Zahlungen</th>{felder({}).map((f) => <th key={f.key} className={f.typ === 'geld' ? 'num' : undefined}>{f.label}</th>)}</tr></thead>
            <tbody>{alt.map((u) => <tr key={u.key}><td><b>{u.bezeichnung}</b><div className="klein hinweis">{u.name}</div></td><td>{haken(u)}</td>
              {felder(u).map((f) => <td key={f.key} className={f.typ === 'datum' ? 'b-datum' : 'b-geld'}>{f.nur !== false ? <Eingabe label={f.label} typ={f.typ} wert={u[f.key]} platzhalter={f.key === 'kaution_gezahlt' ? u.kaution : undefined} onChange={(v) => einheit(u.key, { [f.key]: v })} /> : null}</td>)}</tr>)}</tbody></table></div>}
      </>}
    </div>}
    <div className="panel">
      <h3>Zähler{e.bestand ? ` mit Stand am ${datum(e.stichtag)}` : ''}</h3>
      {e.zaehler.length > 0 && (props.schmal ? <div className="anl-karten">{e.zaehler.map((x, i) => { const { setz, weg, z } = zeile(x, i); return <div key={i} className="anl-karte"><div className="maske">
        <label>Einheit<Eingabe label="Einheit" typ={einheiten} wert={z.einheit ?? ''} onChange={(v) => setz({ einheit: v })} /></label><label>Art<Eingabe label="Art" typ={ZAEHLER_ARTEN} wert={z.art} onChange={(v) => setz({ art: v })} /></label>
        <label>Nummer<Eingabe label="Nummer" wert={z.nummer} onChange={(v) => setz({ nummer: v })} /></label><label>Stand<Eingabe label="Stand" typ="zahl" wert={z.stand} onChange={(v) => setz({ stand: v })} /></label></div>
        <button className="link" onClick={weg}>Entfernen</button></div>; })}</div>
        : <table className="anl-tabelle kein-kurz anl-zaehler"><thead><tr><th>Einheit</th><th>Art</th><th>Nummer</th><th className="num">Stand</th><th><span className="sr-only">Zeile</span></th></tr></thead>
          <tbody>{e.zaehler.map((x, i) => { const { setz, weg, z } = zeile(x, i); return <tr key={i}><td><Eingabe label="Einheit" typ={einheiten} wert={z.einheit ?? ''} onChange={(v) => setz({ einheit: v })} /></td>
            <td><Eingabe label="Art" typ={ZAEHLER_ARTEN} wert={z.art} onChange={(v) => setz({ art: v })} /></td><td><Eingabe label="Nummer" wert={z.nummer} onChange={(v) => setz({ nummer: v })} /></td>
            <td><Eingabe label="Stand" typ="zahl" wert={z.stand} onChange={(v) => setz({ stand: v })} /></td><td className="anl-knoepfe"><button className="icon" aria-label="Zähler entfernen" onClick={weg}><I.X size={15} /></button></td></tr>; })}</tbody></table>)}
      <div className="buttons">
        {wohnungen.length > 0 && <button onClick={kwWw}><I.Droplets size={15} />Kalt- und Warmwasser je Wohnung</button>}
        <button onClick={() => setze({ zaehler: [...e.zaehler, { einheit: '', art: 'strom' }] })}><I.Plus size={15} />Zähler</button></div>
      <p className="hinweis klein">Zeilen ohne Nummer und Stand werden nicht angelegt.</p>
    </div>
  </>;
}

// ---------- 5 check ----------
function Pruefen(props: { e: Entwurf; art: string; setze: (w: Partial<Entwurf>) => void; objekt?: Row; offen: { schritt: number; text: string }[]; gehe: (nr: number) => void }) {
  const { e, offen } = props;
  const units = genutzteEinheiten(e), vertraege = units.filter(vertragDa);
  const summe = (...k: string[]) => vertraege.reduce((s, u) => s + k.reduce((x, f) => x + (u[f] ? parseCent(u[f]) : 0), 0), 0);
  const miete = vertraege.filter((u) => u.nutzung === 'mieter'), eig = vertraege.filter((u) => u.nutzung === 'eigentuemer');
  const fakten: [string, string][] = [
    ['Haus', props.objekt?.bezeichnung ?? hausName(e)],
    ['Einheiten', String(units.length)],
    ...(miete.length ? [['Mietverträge', `${miete.length}, zusammen ${euro(miete.reduce((s, u) => s + ['kaltmiete', 'bk', 'hk', 'sonstiges'].reduce((x, f) => x + (u[f] ? parseCent(u[f]) : 0), 0), 0))} im Monat`] as [string, string]] : []),
    ...(eig.length ? [['Eigentümer', `${eig.length}, zusammen ${euro(summe('hausgeld'))} Hausgeld im Monat`] as [string, string]] : []),
    ...(e.bestand ? [['Gebucht wird ab', datum(buecherAb(e))] as [string, string]] : []),
    ...(e.kontostand ? [[`Kontostand am ${vortagText(buecherAb(e))}`, euro(parseCent(e.kontostand))] as [string, string]] : []),
    ...(e.zaehler.some((z) => z.nummer || z.stand) ? [['Zähler', String(e.zaehler.filter((z) => z.nummer || z.stand).length)] as [string, string]] : []),
    ...(e.versicherungen.some(ausgefuellt) ? [['Versicherungen', String(e.versicherungen.filter(ausgefuellt).length)] as [string, string]] : []),
    ...(e.darlehen.some(ausgefuellt) ? [['Darlehen', String(e.darlehen.filter(ausgefuellt).length)] as [string, string]] : []),
    ...(e.dokumente.length ? [['Dokumente werden abgelegt', String(e.dokumente.length)] as [string, string]] : []),
  ];
  return <div className="panel">
    <h3>{offen.length ? 'Das fehlt noch zum Anlegen' : 'Passt alles?'}</h3>
    {offen.length > 0 && <ul className="liste anl-maengel">{offen.map((x, i) => <li key={i}><span>{x.text}</span><button className="link" onClick={() => props.gehe(x.schritt)}>Eintragen</button></li>)}</ul>}
    <div className="fakten einspaltig">{fakten.map(([k, v]) => <div key={k} className="fakt"><span>{k}</span><b>{v}</b></div>)}</div>
    <label className="check"><input type="checkbox" checked={e.aufgaben} onChange={(x) => props.setze({ aufgaben: x.target.checked })} /><span>Für fehlende Angaben Aufgaben mit Termin anlegen</span></label>
    <p className="hinweis klein">Was fehlt, steht außerdem beim Haus unter „Fehlt noch“. Eine Aufgabe erledigt sich von selbst, sobald die Angabe da ist.</p>
  </div>;
}

function Fertig(props: { r: Row; e: Entwurf; onOpen: (id: number) => void; noch: () => void }) {
  const { r } = props;
  return <section className="anlegen">
    <div className="toolbar"><h1>{props.e.objekt_id ? 'Einheiten sind angelegt' : 'Haus ist angelegt'}</h1></div>
    <p>{r.einheiten.length} {r.einheiten.length === 1 ? 'Einheit' : 'Einheiten'}{r.vertraege ? ` und ${r.vertraege} ${r.vertraege === 1 ? 'Vertrag' : 'Verträge'}` : ''} gespeichert.</p>
    {r.hinweise.map((h: string) => <p key={h} className="hinweis">{h}</p>)}
    <FehltNoch objektId={r.objekt_id} immer />
    <div className="buttons"><button onClick={props.noch}>Weitere Einheiten</button><span className="spacer" /><button className="primary" onClick={() => props.onOpen(r.objekt_id)}>Zum Haus</button></div>
  </section>;
}
