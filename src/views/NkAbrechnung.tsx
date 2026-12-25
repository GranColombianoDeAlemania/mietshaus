import { useEffect, useState } from 'react';
import * as I from 'lucide-react';
import { call, datum, diesesJahr, euro, fehler, heute, parseCent, parseZahl, zahl, type Row } from '../api';
import { useLoad } from '../useLoad';
import { L, mitLinks } from '../navi';
import { Tabs } from '../ui';
import { zahlungsAbsender, alsPdf, alsPdfAblegen, empfaengerVon } from '../dokument';
import { nkBrief, nkUebersicht, nurHeizung } from '../abrechnungDocs';
import { bestaetigen } from '../frage';
import { Versand, ergebnisText } from './NkVersand';

const feldEuro = (ct: number | null | undefined) => (ct ? (ct / 100).toFixed(2).replace('.', ',') : '');
const feldZahl = (n: number | null | undefined) => (n ? String(n).replace('.', ',') : '');

const ersterNaechsterMonat = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getFullYear(), d.getMonth() + 1, 1)).toISOString().slice(0, 10);
};

// Service-charge statement for tenants (Betriebs- und Heizkostenabrechnung).
export function NkAbrechnung(props: { objekt: Row }) {
  const jahr = diesesJahr() - 1;
  const [von, setVon] = useState(`${jahr}-01-01`);
  const [bis, setBis] = useState(`${jahr}-12-31`);
  const [heizung, setHeizung] = useState<'intern' | 'extern' | 'ohne'>('intern');
  const [anteil, setAnteil] = useState(70);
  const [co2Kg, setCo2Kg] = useState('');
  const [co2Eur, setCo2Eur] = useState('');
  const leerPersonen = 1; // a vacant flat counts as one person: the landlord bears its share
  const [grund, setGrund] = useState('');
  // Guided steps like the professional programs: period and kind → hot water → fuel and CO2 → calculate.
  const [schritt, setSchritt] = useState<'zeitraum' | 'warmwasser' | 'co2' | 'berechnen'>('zeitraum');
  const [ww, setWw] = useState({ art: 'konto', energie: '', wwKwh: '', tw: '60' });
  const [brennstoff, setBrennstoff] = useState('');
  const [abgaben, setAbgaben] = useState('');
  const [co2Menge, setCo2Menge] = useState('');
  const [co2Faktor, setCo2Faktor] = useState('');
  const [halbieren, setHalbieren] = useState(false);
  const [extern, setExtern] = useState<Record<number, string>>({});
  const [a, setA] = useState<Row | null>(null);
  const [pruefung, setPruefung] = useState<Row | null>(null);
  const [neuVz, setNeuVz] = useState<Record<number, { bk: string; hk: string }>>({});
  const [neuAb, setNeuAb] = useState(ersterNaechsterMonat());
  const [meldung, setMeldung] = useState('');
  const [direkt, setDirekt] = useState<number[]>([]); // cost accounts whose bookings for one flat only that flat bears
  const [entwurf, setEntwurf] = useState<number | null>(null); // the saved draft on the screen
  const [frei, setFrei] = useState<number | null>(null); // the released statement on the screen
  const [korrektur, setKorrektur] = useState<Row | null>(null); // the released statement being corrected
  const [vorgabe, setVorgabe] = useState<Row | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [stand, setStand] = useState(0);
  const [gespeichert, ladeGespeichert] = useLoad<Row[]>(() => call('abrechnungen', props.objekt.id, 'nk'), [props.objekt.id]);
  const [vertraege] = useLoad<Row[]>(() => call('vertraege', 'mietverhaeltnisse', props.objekt.id), [props.objekt.id]);

  const relevant = (vertraege ?? []).filter((v) => v.beginn <= bis && (!v.ende || v.ende >= von));

  const optionen = (): Row => ({
    heizung, verbrauchsanteil: anteil, co2_kg: parseZahl(co2Kg) ?? 0, co2_kosten_ct: parseCent(co2Eur), leerstand_personen: leerPersonen, verspaetung_grund: grund,
    ww: { art: ww.art, energie_kwh: parseZahl(ww.energie) ?? 0, ww_kwh: parseZahl(ww.wwKwh) ?? 0, tw: parseZahl(ww.tw) ?? 60 },
    brennstoff: brennstoff.trim(), abgaben_ct: parseCent(abgaben), brennstoff_menge: co2Menge.trim(), emissionsfaktor: co2Faktor.trim(), co2_halbieren: halbieren,
    extern: Object.fromEntries(Object.entries(extern).map(([k, v]) => [k, parseCent(v)])), direkt,
  });
  // The inputs of a saved statement back into the form.
  function einsetzen(o: Row) {
    setHeizung(o.heizung ?? 'intern'); setAnteil(o.verbrauchsanteil ?? 70); setGrund(o.verspaetung_grund ?? '');
    setCo2Kg(feldZahl(o.co2_kg)); setCo2Eur(feldEuro(o.co2_kosten_ct));
    setWw({ art: o.ww?.art ?? 'konto', energie: feldZahl(o.ww?.energie_kwh), wwKwh: feldZahl(o.ww?.ww_kwh), tw: feldZahl(o.ww?.tw) || '60' });
    setBrennstoff(o.brennstoff ?? ''); setAbgaben(feldEuro(o.abgaben_ct)); setCo2Menge(o.brennstoff_menge ?? ''); setCo2Faktor(o.emissionsfaktor ?? ''); setHalbieren(!!o.co2_halbieren);
    setExtern(Object.fromEntries(Object.entries(o.extern ?? {}).map(([k, v]) => [k, feldEuro(v as number)])));
    setDirekt(o.direkt ?? []);
  }

  // Calculates and checks. Nothing is saved; a released statement on the screen gives way to the new figures.
  async function rechne(v: string, b: string, opt: Row, alt: Row | null, vz: Row = {}) {
    try {
      const o = { ...opt, ersetzt_id: alt?.id };
      const [r, p] = await Promise.all([call('nkAbrechnung', props.objekt.id, v, b, o), call('nkPruefung', props.objekt.id, v, b, o)]);
      setA(r);
      setPruefung(p);
      setNeuVz({ ...Object.fromEntries(r.ergebnisse.filter((e: Row) => e.segment.vertrag && (!e.segment.vertrag.ende || e.segment.vertrag.ende >= heute()))
        .map((e: Row) => [e.segment.vertrag.id, { bk: e.neu_bk_vz_ct == null ? '' : (e.neu_bk_vz_ct / 100).toFixed(2).replace('.', ','), hk: (e.neu_hk_vz_ct / 100).toFixed(2).replace('.', ',') }])), ...vz });
      setFrei(null);
      setMeldung('');
    } catch (e) {
      fehler(e);
    }
  }
  const berechnen = () => {
    // Another period is another statement: neither the draft nor the correction goes with it.
    const gleich = !!a && a.von === von && a.bis === bis;
    if (!gleich) { setEntwurf(null); setKorrektur(null); }
    if (frei) setEntwurf(null);
    return rechne(von, bis, optionen(), gleich ? korrektur : null);
  };
  const direktWaehlen = (kontoId: number, an: boolean) => {
    const neu = an ? [...direkt, kontoId] : direkt.filter((x) => x !== kontoId);
    setDirekt(neu);
    return rechne(a!.von, a!.bis, { ...optionen(), direkt: neu }, korrektur);
  };

  // A saved statement: a released one is shown as it went out, a draft is calculated anew with its inputs – bookings may
  // have changed since.
  async function oeffnen(id: number, korrigieren = false) {
    try {
      const g = await call('abrechnungLaden', id);
      if (!g || g.objekt_id !== props.objekt.id) return;
      const d = g.daten;
      setVon(g.von); setBis(g.bis); setSchritt('berechnen'); setMeldung('');
      if (d.optionen) einsetzen(d.optionen);
      if (d.neuAb) setNeuAb(d.neuAb);
      if (g.gebucht && !korrigieren) { setA(d); setPruefung(null); setNeuVz(d.neuVz ?? {}); setKorrektur(null); setEntwurf(null); setFrei(id); return; }
      const alt = korrigieren ? { id, titel: g.titel, daten: d } : g.ersetzt_id ? await call('abrechnungLaden', g.ersetzt_id) : null;
      setKorrektur(alt); setEntwurf(korrigieren ? null : id);
      await rechne(g.von, g.bis, d.optionen ?? optionen(), alt, korrigieren ? {} : d.neuVz);
    } catch (e) { fehler(e); }
  }
  // Opened from a task, or a new statement: then with the settings of the last one (amounts and quantities stay empty).
  const [ziel] = useState<{ id: number; korrigieren: boolean } | null>(() => { try { return JSON.parse(sessionStorage.getItem('nkOeffnen') ?? 'null'); } catch { return null; } });
  useEffect(() => {
    sessionStorage.removeItem('nkOeffnen');
    if (ziel) { oeffnen(ziel.id, ziel.korrigieren); return; }
    let da = true;
    call<Row | null>('nkVorgabe', props.objekt.id).then((x) => {
      if (!da || !x) return;
      setVorgabe(x); setVon(x.von); setBis(x.bis);
      if (x.heizung) setHeizung(x.heizung);
      if (x.verbrauchsanteil) setAnteil(x.verbrauchsanteil);
      if (x.ww.art) setWw((alt) => ({ ...alt, art: x.ww.art, tw: feldZahl(x.ww.tw) || alt.tw }));
    }).catch(fehler);
    return () => { da = false; };
  }, []);

  const mieterErgebnisse: Row[] = (a?.ergebnisse ?? []).filter((e: Row) => e.segment.vertrag);
  const vorher = (vertragId: number): number | null => {
    const l = (korrektur?.daten?.ergebnisse ?? []).filter((e: Row) => e.segment?.vertrag?.id === vertragId);
    return l.length ? l.reduce((x: number, e: Row) => x + e.ergebnis_ct + (e.ust_ct ?? 0), 0) : null;
  };

  // The letters by contract. What is still open of the advance payments is asked for now, not taken from the check: after
  // opening a saved statement there is none (F-124).
  async function briefe(a: Row, vz: typeof neuVz, ab: string, alt: Row | null) {
    const absender = zahlungsAbsender(await call('einstellungen'), props.objekt);
    const je = new Map<number, { v: Row; seiten: string[] }>();
    for (const e of (a.ergebnisse as Row[]).filter((x) => x.segment.vertrag)) {
      // Flat fee or rent including operating costs without heating: nothing to settle, no letter.
      if (nurHeizung(e) && !e.umgelegt_ct && !e.hk_vz_ct) continue;
      const v = e.segment.vertrag, n = vz[v.id];
      const [p, vzOffen] = await Promise.all([empfaengerVon(v), e.segment.konto_id ? call<number>('vorauszahlungenOffen', e.segment.konto_id, a.von, a.bis) : 0]);
      const seite = nkBrief(a, e, absender, props.objekt, p, n ? { bk: n.bk === '' ? null : parseCent(n.bk), hk: parseCent(n.hk), ab } : null, vzOffen, alt ? { vom: alt.erstellt?.slice(0, 10) ?? null } : null);
      je.set(v.id, { v, seiten: [...(je.get(v.id)?.seiten ?? []), seite] });
    }
    return je;
  }
  const alteFassung = async (d: Row) => (d.optionen?.ersetzt_id ? call<Row>('abrechnungLaden', d.optionen.ersetzt_id) : null);

  async function pdfs() {
    if (!a) return;
    if (pruefung?.sperrt) { fehler(new Error('Die Prüfung hat einen Fehler gefunden, der erst behoben werden muss (siehe rot markierte Punkte).')); return; }
    if (pruefung?.fehler && !await bestaetigen(`Die Prüfung hat ${pruefung.fehler} Fehler gefunden. Abrechnungen trotzdem erstellen?`)) return;
    try {
      const je = await briefe(a, neuVz, neuAb, await alteFassung(a));
      await alsPdf([nkUebersicht(a, props.objekt), ...[...je.values()].flatMap((x) => x.seiten)], `Betriebskostenabrechnung ${props.objekt.bezeichnung} ${a.von.slice(0, 4)}`);
    } catch (e) { fehler(e); }
  }

  // Each letter on its own in the tenant's file.
  async function ablegen(id: number, nur: number[] | null = null) {
    const g = await call('abrechnungLaden', id);
    const je = await briefe(g.daten, g.daten.neuVz ?? {}, g.daten.neuAb ?? neuAb, await alteFassung(g.daten));
    for (const [vertragId, x] of je) {
      if (nur && !nur.includes(vertragId)) continue;
      const v = vertraege?.find((y) => y.id === vertragId) ?? x.v;
      const d = await alsPdfAblegen(x.seiten, `Betriebskostenabrechnung ${g.von.slice(0, 4)}${g.ersetzt_id ? ' Korrektur' : ''} ${x.v.name}`,
        { objekt_id: props.objekt.id, einheit_id: v.einheit_id ?? null, person_id: v.person_id ?? null, typ: 'Abrechnung', datum: heute() });
      await call('nkBriefAblegen', id, vertragId, d.id);
    }
  }

  const speichern = async () => {
    const id = await call<number>('nkSpeichern', props.objekt.id, { id: entwurf, von: a!.von, bis: a!.bis, daten: { ...a, neuVz, neuAb }, ersetzt_id: korrektur?.id ?? null });
    setEntwurf(id);
    ladeGespeichert();
    return id;
  };
  async function nurSpeichern() {
    try { await speichern(); setMeldung('Als Entwurf gespeichert. Gebucht ist noch nichts.'); } catch (e) { fehler(e); }
  }
  async function freigeben() {
    if (pruefung?.sperrt) { fehler(new Error('Erst die rot markierten Fehler beheben, dann freigeben.')); return; }
    const e = (a?.ergebnisse ?? []).filter((x: Row) => x.segment.vertrag).map((x: Row) => x.ergebnis_ct + (x.ust_ct ?? 0));
    const summe = (xs: number[]) => euro(Math.abs(xs.reduce((s, x) => s + x, 0)));
    const nach = e.filter((x: number) => x > 0), gut = e.filter((x: number) => x < 0);
    const folge = `bucht ${[nach.length && `${nach.length} ${nach.length === 1 ? 'Nachzahlung' : 'Nachzahlungen'} (${summe(nach)}) als Forderung`, gut.length && `${gut.length} Guthaben (${summe(gut)}) als Gutschrift`].filter(Boolean).join(' und ') || 'nichts'} auf die Mieterkonten und legt ${e.length === 1 ? 'einen Brief' : `${e.length} Briefe`} in der Akte ab.`;
    if (!await bestaetigen(korrektur ? `Mietshaus storniert die alte Abrechnung, ${folge}\nVerschickt wird nichts. Zurücknehmen geht nur mit einer weiteren Korrektur.`
      : `Mietshaus ${folge}\nVerschickt wird nichts. Zurücknehmen geht danach nur mit einer Korrektur: Sie storniert diese Buchungen und bucht neu.`, { titel: korrektur ? 'Korrektur freigeben?' : 'Abrechnung freigeben?', ja: 'Freigeben & buchen' })) return;
    setLaeuft(true);
    try {
      const id = await speichern();
      const n = await call('nkFreigeben', id);
      setFrei(id); setEntwurf(null); setKorrektur(null); setPruefung(null);
      setMeldung(`Freigegeben: ${n.gebucht} Ergebnisse gebucht${n.storniert ? `, ${n.storniert} alte Buchungen storniert` : ''}.`);
      // The booking stands even when a letter fails; the missing ones can be filed below.
      await ablegen(id);
    } catch (e) { fehler(e); }
    setLaeuft(false); setStand((x) => x + 1); ladeGespeichert();
  }

  async function vzUebernehmen() {
    const liste = Object.entries(neuVz).map(([vid, n]) => ({ vertrag_id: Number(vid), bk_vz_ct: n.bk === '' ? null : parseCent(n.bk), hk_vz_ct: parseCent(n.hk) }));
    const n = await call('anpassungenAnwenden', 'miete', neuAb, 'nk_anpassung', liste);
    setMeldung(`Neue Vorauszahlungen für ${n} Mietverhältnisse ab ${datum(neuAb)} hinterlegt.`);
  }

  type Schritt = 'zeitraum' | 'warmwasser' | 'co2' | 'berechnen';
  const schritte: [Schritt, string][] = [['zeitraum', '1 Zeitraum & Art'], ...(heizung === 'intern' ? [['warmwasser', '2 Warmwasser'] as [Schritt, string]] : []),
    ['co2', `${heizung === 'intern' ? 3 : 2} Brennstoff & CO₂`], ['berechnen', `${heizung === 'intern' ? 4 : 3} Berechnen`]];
  const schrittNr = Math.max(0, schritte.findIndex(([k]) => k === schritt));

  return (
    <section>
      <div className="toolbar"><h1>Betriebskostenabrechnung</h1></div>
      <div className="panel">
        {korrektur && <p className="hinweisbox">Korrektur von „{korrektur.titel}“. Die alte Abrechnung gilt, bis du die neue freigibst. <button className="link" onClick={() => oeffnen(korrektur.id)}>Abbrechen</button></p>}
        <Tabs tabs={schritte} value={schritt} onChange={setSchritt} />
        {schritt === 'zeitraum' && vorgabe && !a && <p className="hinweis klein" style={{ marginTop: 12 }}>Einstellungen von „{vorgabe.aus}“ übernommen. Beträge und Mengen trägst du neu ein.</p>}
        {schritt === 'zeitraum' && (
          <div className="maske" style={{ marginTop: 12 }}>
            <label>Abrechnungszeitraum von<input type="date" value={von} onChange={(e) => setVon(e.target.value)} /></label>
            <label>bis<input type="date" value={bis} onChange={(e) => setBis(e.target.value)} /></label>
            <label className="breit">Heizkosten
              <Tabs tabs={[['intern', 'selbst abrechnen (HeizkostenV)'], ['extern', 'Messdienst (z. B. ista, Techem)'], ['ohne', 'wie Betriebskosten']]} value={heizung} onChange={setHeizung} />
            </label>
            {heizung === 'intern' && (
              <label>Verbrauchsanteil %<input className="num" type="number" min={50} max={70} value={anteil} onChange={(e) => setAnteil(Number(e.target.value))} /></label>
            )}
            {heizung === 'ohne' && <p className="hinweis klein breit">Nur zulässig, wenn die HeizkostenV nicht gilt (z. B. Zweifamilienhaus, in dem du selbst wohnst) – sonst dürfen die Mieter 15 % kürzen.</p>}
          </div>
        )}
        {schritt === 'zeitraum' && heizung === 'extern' && (
          <div className="block">
            <h3>Heizkosten je Mieter lt. Abrechnung des Messdienstes</h3>
            <div className="maske">
              {relevant.map((v) => (
                <label key={v.id}>{v.einheit} – {v.name}<input className="num" value={extern[v.id] ?? ''} onChange={(e) => setExtern({ ...extern, [v.id]: e.target.value })} /></label>
              ))}
            </div>
          </div>
        )}
        {schritt === 'warmwasser' && (
          <>
            <div className="maske" style={{ marginTop: 12 }}>
              <label className="breit">Warmwasser
                <select value={ww.art} onChange={(e) => setWw({ ...ww, art: e.target.value })}>
                  <option value="konto">eigenes Konto „Warmwasserkosten“ (getrennte Anlage oder schon aufgeteilt)</option>
                  <option value="gemessen">aus der Heizanlage – Wärme für Warmwasser gemessen (Wärmezähler)</option>
                  <option value="formel">aus der Heizanlage – nach Formel aus den Warmwasserzählern</option>
                </select>
              </label>
              {ww.art !== 'konto' && <label>Energie gesamt (kWh) lt. Brennstoffrechnung<input className="num" value={ww.energie} onChange={(e) => setWw({ ...ww, energie: e.target.value })} /></label>}
              {ww.art === 'gemessen' && <label>davon Warmwasser (kWh)<input className="num" value={ww.wwKwh} onChange={(e) => setWw({ ...ww, wwKwh: e.target.value })} /></label>}
              {ww.art === 'formel' && <label>Warmwassertemperatur (°C)<input className="num" value={ww.tw} onChange={(e) => setWw({ ...ww, tw: e.target.value })} /></label>}
            </div>
            <p className="hinweis klein">§ 9 HeizkostenV: Erzeugt die Heizung auch das Warmwasser, werden die Brennstoffkosten aufgeteilt – nach der gemessenen Wärmemenge oder,
              wo sie nicht messbar ist, nach der Formel 2,5 × Warmwasser in m³ × (Temperatur − 10). Der Warmwasseranteil wird dann wie Warmwasserkosten verteilt.</p>
          </>
        )}
        {schritt === 'co2' && (
          <>
            <div className="maske" style={{ marginTop: 12 }}>
              <label>Energieträger<input value={brennstoff} onChange={(e) => setBrennstoff(e.target.value)} placeholder="z. B. Erdgas, Fernwärme" /></label>
              <label>Steuern und Abgaben (€, optional)<input className="num" value={abgaben} onChange={(e) => setAbgaben(e.target.value)} /></label>
              <label>CO₂-Ausstoß gesamt (kg)<input className="num" value={co2Kg} onChange={(e) => setCo2Kg(e.target.value)} placeholder="lt. Brennstoffrechnung" /></label>
              <label>CO₂-Kosten gesamt (€)<input className="num" value={co2Eur} onChange={(e) => setCo2Eur(e.target.value)} /></label>
              <label>Brennstoffmenge (optional)<input value={co2Menge} onChange={(e) => setCo2Menge(e.target.value)} placeholder="z. B. 48.000 kWh" /></label>
              <label>Emissionsfaktor (optional)<input value={co2Faktor} onChange={(e) => setCo2Faktor(e.target.value)} placeholder="z. B. 0,201 kg CO₂/kWh" /></label>
              <label className="check breit"><input type="checkbox" checked={halbieren} onChange={(e) => setHalbieren(e.target.checked)} /> Vermieteranteil halbieren – Denkmalschutz, Erhaltungssatzung o. Ä. verhindern die Modernisierung (§ 9 CO2KostAufG)</label>
            </div>
            <p className="hinweis klein">Die Angaben stehen auf der Brennstoff- bzw. Fernwärmerechnung. Fehlt die CO₂-Aufteilung, dürfen die Mieter 3 % kürzen. Reine Gewerbehäuser teilen die CO₂-Kosten je zur Hälfte.</p>
          </>
        )}
        {schritt === 'berechnen' && (
          <>
            {a?.frist?.abgelaufen && (
              <div className="maske" style={{ marginTop: 12 }}>
                <label className="breit">Verspätung begründen (nur wenn du sie nicht zu vertreten hast)
                  <input value={grund} onChange={(e) => setGrund(e.target.value)} placeholder="z. B. Grundsteuerbescheid ging erst am 12.01. ein" />
                </label>
              </div>
            )}
            <p className="hinweis klein">
              Berücksichtigt werden alle Kostenkonten mit „umlagefähig“ und Buchungsdatum im Zeitraum. Kosten werden nach
              dem Schlüssel des Kontos auf die Einheiten verteilt; ein Mieter zählt für die Mietmonate, für die er Miete zahlt (Einzug am 15. mit vollem Monat: ab dem 1.),
              oder – im Vertrag einstellbar – nach Wohntagen. Leerstand trägt der Vermieter, ebenso die Betriebskosten bei Pauschale oder Inklusivmiete.
              Eine selbst genutzte Wohnung nimmt an allen Schlüsseln teil (nach Personen mit deiner Haushaltsgröße); ihren Eigenanteil trägst du.
              {heizung === 'intern' && ' Heizkosten: Grundkosten nach Wohnfläche, Verbrauchskosten nach Wärme- bzw. Warmwasserzählern (Schlüssel vom Typ „Zähler“).'}
            </p>
          </>
        )}
        <div className="buttons">
          {schrittNr > 0 && <button onClick={() => setSchritt(schritte[schrittNr - 1][0])}>Zurück</button>}
          <span className="spacer" />
          {schrittNr < schritte.length - 1
            ? <button className="primary" onClick={() => setSchritt(schritte[schrittNr + 1][0])}>Weiter</button>
            : <button className="primary" onClick={berechnen}>Berechnen</button>}
        </div>
      </div>

      {a && (
        <>
          {pruefung && (
            <div className="panel">
              <div className="panelkopf"><h3>Prüfung vor dem Versand</h3>
                <span className="chips">{pruefung.fehler ? <span className="chip rot">{pruefung.fehler} Fehler</span> : <span className="chip gruen">keine Fehler</span>}
                  {pruefung.warnungen ? <span className="chip gelb">{pruefung.warnungen} zu prüfen</span> : null}</span></div>
              <ul className="hinweisliste">
                {pruefung.punkte.map((x: Row, i: number) => (
                  <li key={i} className={x.stufe === 'fehler' ? 'hinweis-rot' : x.stufe === 'warnung' ? 'hinweis-orange' : 'hinweis-gelb'}>
                    <span className="punkt">{x.stufe === 'fehler' ? <I.CircleX size={15} /> : x.stufe === 'warnung' ? <I.TriangleAlert size={15} /> : <I.Info size={15} />}</span>
                    <div className="inhalt"><div>{mitLinks(x.text, x.links)}</div>{x.hilfe && <div className="klein hinweis">{x.hilfe}</div>}
                      {x.direkt && <Tabs tabs={[['alle', 'Auf alle verteilen'], ['eine', 'Nur diese Wohnung']]} value={x.direkt.an ? 'eine' : 'alle'}
                        onChange={(w) => { if ((w === 'eine') !== x.direkt.an) direktWaehlen(x.direkt.konto_id, w === 'eine'); }} />}</div>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="block">
            <h3>Kosten</h3>
            <table>
              <thead><tr><th>Kostenart</th><th>Schlüssel</th><th className="num">Gesamteinheiten</th><th className="num">Betrag</th></tr></thead>
              <tbody>
                {a.posten.map((p: Row, i: number) => (
                  <tr key={i}><td>{p.label}</td><td>{p.schluessel}</td><td className="num">{p.gesamt_einheiten ? zahl(+p.gesamt_einheiten.toFixed(3)) : ''} {p.einheit}</td><td className="num">{euro(p.gesamt_ct)}</td></tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan={3}>Summe (davon Leerstand {euro(a.leerstand_ct)}{a.eigenanteil_ct ? ` · Eigenanteil selbst genutzt ${euro(a.eigenanteil_ct)}` : ''}
                {a.pauschal_ct ? ` · Pauschale/Inklusivmiete, trägt der Vermieter ${euro(a.pauschal_ct)}` : ''})</td><td className="num"><b>{euro(a.summe_ct)}</b></td></tr></tfoot>
            </table>
          </div>
          <div className="block">
            <h3>Ergebnis je Mieter</h3>
            <table>
              <thead><tr><th>Einheit</th><th>Mieter</th><th>Zeitraum</th><th className="num">Kosten</th><th className="num">Vorausz.</th>{korrektur && <th className="num">Bisher</th>}<th className="num">Ergebnis</th><th>Neue BK-VZ</th><th>Neue HK-VZ</th></tr></thead>
              <tbody>
                {a.ergebnisse.map((e: Row, i: number) => {
                  const v = e.segment.vertrag;
                  const n = v && neuVz[v.id];
                  return (
                    <tr key={i} className={v ? '' : 'inaktiv'} data-ziel={v ? `vertrag:miete:${v.id}` : `einheit:${e.segment.einheit.id}`}>
                      <td><L zu={{ einheit: e.segment.einheit.id }}>{e.segment.einheit.bezeichnung}</L></td>
                      <td>{v ? <L zu={{ vertrag: v.id, typ: 'miete' }}>{v.name}</L> : e.segment.selbst ? `selbst genutzt · Eigenanteil (${zahl(e.segment.selbst.personen)} Pers.)` : 'Leerstand (Vermieter)'}</td>
                      <td>{datum(e.segment.von)} – {datum(e.segment.bis)}</td>
                      <td className="num">{euro(e.umgelegt_ct ?? e.kosten_ct)}
                        {nurHeizung(e) && <div className="klein hinweis" title="Betriebskosten als Pauschale oder in der Miete enthalten: abgerechnet wird nur die Heizung">
                          {e.bk_art === 'inklusiv' ? 'Inklusivmiete' : 'BK-Pauschale'}: nur Heizung, {euro(e.nicht_umgelegt_ct)} beim Vermieter</div>}</td>
                      <td className="num">{euro(e.bk_vz_ct + e.hk_vz_ct)}</td>
                      {korrektur && <td className="num">{v ? ergebnisText(vorher(v.id)) : ''}</td>}
                      <td className="num"><b className={e.ergebnis_ct > 0 ? 'negativ' : ''}>{v ? (e.ergebnis_ct > 0 ? 'Nachz. ' : 'Guth. ') + euro(Math.abs(e.ergebnis_ct + (e.ust_ct ?? 0))) : ''}</b>
                        {e.ust_ct ? <div className="klein hinweis">inkl. {e.ust_satz} % USt {euro(Math.abs(e.ust_ct))}</div> : null}
                        {e.ausgeschlossen_ct > 0 ? <div className="klein hinweis">{euro(e.ausgeschlossen_ct)} nach Fristablauf ausgeschlossen</div> : null}</td>
                      <td>{n && (nurHeizung(e) ? <span className="klein hinweis">–</span> : <input className="num zelle" value={n.bk} onChange={(ev) => setNeuVz({ ...neuVz, [v.id]: { ...n, bk: ev.target.value } })} />)}</td>
                      <td>{n && <input className="num zelle" value={n.hk} onChange={(ev) => setNeuVz({ ...neuVz, [v.id]: { ...n, hk: ev.target.value } })} />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="toolbar">
            <label title="Die neuen Vorauszahlungen gelten frühestens ab der nächsten Fälligkeit nach Zugang der Abrechnung (§ 560 Abs. 4 BGB).">Neue Vorauszahlungen ab <input type="date" value={neuAb} onChange={(e) => setNeuAb(e.target.value)} /></label>
            <button onClick={vzUebernehmen}>Vorauszahlungen übernehmen</button>
            <span className="spacer" />
            {meldung && <span className="meldung">{meldung}</span>}
            {!frei && <>
              <button onClick={pdfs}>Abrechnungen als PDF</button>
              <button onClick={nurSpeichern}>Speichern</button>
              <button className="primary" disabled={laeuft} onClick={freigeben}>Freigeben & buchen</button>
            </>}
          </div>
          {frei && <Versand key={frei} id={frei} stand={stand} onBriefe={(nur) => ablegen(frei, nur)} onAllePdf={pdfs} onKorrigieren={() => oeffnen(frei, true)} onOeffnen={oeffnen} onGeaendert={ladeGespeichert} />}
        </>
      )}
      <Gespeichert liste={gespeichert} onOpen={(_, g) => oeffnen(g.id)} />
    </section>
  );
}

export function Gespeichert(props: { liste?: Row[]; onOpen: (daten: Row, g: Row) => void }) {
  if (!props.liste?.length) return null;
  return (
    <div className="block">
      <h3>Gespeicherte Abrechnungen</h3>
      <table>
        <thead><tr><th>Bezeichnung</th><th>Erstellt</th><th>Status</th><th /></tr></thead>
        <tbody>
          {props.liste.map((g) => (
            <tr key={g.id}>
              <td>{g.titel}</td><td>{datum(g.erstellt.slice(0, 10))}</td><td>{g.ersetzt_durch ? 'durch Korrektur ersetzt' : g.storniert ? 'gebucht, danach storniert' : !g.gebucht ? 'nicht gebucht' : g.briefe ? `gebucht, ${g.zugegangen} von ${g.briefe} zugegangen` : 'gebucht'}</td>
              <td className="aktionen"><button onClick={async () => props.onOpen((await call('abrechnungLaden', g.id)).daten, g)}>Öffnen</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
