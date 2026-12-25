import { useEffect, useRef, useState } from 'react';
import { Tabs } from '../ui';
import { call, datum, diesesJahr, euro, fehler, parseCent, type Row } from '../api';
import { useLoad } from '../useLoad';
import { L } from '../navi';
import { BeschlussWeg, GespeicherteWeg, Einzelversand, WegBlick, wegOeffnenWunsch, wegSichern } from './WegJahr';

const cent2 = (ct: number) => (ct / 100).toFixed(2).replace('.', ',');

export function Wirtschaftsplan(props: { objekt: Row }) {
  const [jahr, setJahr] = useState(diesesJahr() + 1);
  const [vorschlag] = useLoad<Row[]>(() => call('wirtschaftsplanVorschlag', props.objekt.id, jahr), [props.objekt.id, jahr]);
  const [keys] = useLoad<Row[]>(() => call('schluessel', props.objekt.id), [props.objekt.id]);
  const [plan, setPlan] = useState<Record<number, string>>({});
  const [ruecklage, setRuecklage] = useState('0,00');
  const [w, setW] = useState<Row | null>(null);
  const [ab, setAb] = useState(`${jahr}-01-01`);
  const [meldung, setMeldung] = useState('');
  // Assistant like the professional programs: plan figures → income, shortfall, reserve → distribute → letters and apply.
  const [schritt, setSchritt] = useState<'ansaetze' | 'einnahmen' | 'verteilen' | 'uebernahme'>('ansaetze');
  const [prozent, setProzent] = useState('');
  const [einnahmen, setEinnahmen] = useState<{ bezeichnung: string; betrag: string }[]>([]);
  const [ausfall, setAusfall] = useState('0');
  const [rundung, setRundung] = useState(100);
  const [offen, setOffen] = useState<number | null>(null);
  const [korrektur, setKorrektur] = useState(false);
  const [stand, setStand] = useState(0);
  const wieder = useRef<{ jahr: number; ab: string; eingabe: Row | null } | null>(null);
  const [gespeichert, ladeGespeichert] = useLoad<Row[]>(() => call('abrechnungen', props.objekt.id, 'wipl'), [props.objekt.id]);

  const geaendert = () => { setStand((x) => x + 1); ladeGespeichert(); };

  // The inputs of a saved plan; false when none is waiting for this year.
  function einsetzen() {
    const x = wieder.current;
    if (!x) return false;
    setAb(x.ab);
    const e = x.eingabe;
    if (e) { setPlan(e.plan); setRuecklage(e.ruecklage); setEinnahmen(e.einnahmen); setAusfall(e.ausfall); setRundung(e.rundung); }
    return !!e;
  }
  useEffect(() => {
    if (!vorschlag) return;
    const x = wieder.current;
    if (x?.jahr === jahr) { if (einsetzen()) return; } else setAb(`${jahr}-01-01`);
    setPlan(Object.fromEntries(vorschlag.map((v) => [v.konto_id, cent2(v.vorjahr_ct)])));
  }, [vorschlag]);
  function jahrWaehlen(j: number) {
    wieder.current = null;
    setJahr(j); setW(null); setOffen(null); setMeldung('');
    if (schritt === 'verteilen' || schritt === 'uebernahme') setSchritt('ansaetze');
  }

  const summe = Object.values(plan).reduce((s, v) => s + parseCent(v), 0);

  async function berechnen() {
    try {
      const mea = keys?.find((k) => k.typ === 'mea')?.id;
      setW(await call('wirtschaftsplanBerechnen', props.objekt.id, jahr,
        Object.entries(plan).map(([k, v]) => ({ konto_id: Number(k), betrag_ct: parseCent(v) })), parseCent(ruecklage), mea,
        { einnahmen: einnahmen.map((e) => ({ bezeichnung: e.bezeichnung, betrag_ct: parseCent(e.betrag) })), ausfall_prozent: Number(ausfall.replace(',', '.')) || 0, rundung }));
      setOffen(null); setMeldung('');
      setSchritt('verteilen');
    } catch (e) {
      fehler(e);
    }
  }

  async function speichern() {
    if (!w) return;
    try {
      const eingabe = { plan, ruecklage, einnahmen, ausfall, rundung };
      const id = await wegSichern(props.objekt, 'wipl', `${w.jahr}-01-01`, `${w.jahr}-12-31`, { ...w, ab, eingabe }, await call('abrechnungen', props.objekt.id, 'wipl'));
      if (!id) return;
      setOffen(id); setKorrektur(false); setMeldung('Gespeichert. Am Hausgeld ändert sich noch nichts.');
      geaendert();
    } catch (e) {
      fehler(e);
    }
  }

  async function oeffnen(id: number) {
    try {
      const g = await call('abrechnungLaden', id);
      const d = g.daten, j = Number(g.von.slice(0, 4));
      // The figures typed in then come back too, so a correction does not start from scratch.
      wieder.current = { jahr: j, ab: d.ab ?? `${j}-01-01`, eingabe: d.eingabe ?? null };
      setW(d); setOffen(id); setKorrektur(false); setMeldung(''); setSchritt('uebernahme');
      if (j === jahr) einsetzen(); else setJahr(j);
    } catch (e) {
      fehler(e);
    }
  }
  useEffect(() => { const id = wegOeffnenWunsch(); if (id) oeffnen(id); }, []);

  return (
    <section>
      <div className="toolbar">
        <h1>Wirtschaftsplan</h1>
        <span className="spacer" />
        <label>Jahr <input className="kurz num" type="number" value={jahr} onChange={(e) => jahrWaehlen(Number(e.target.value))} /></label>
      </div>
      {jahr > 2000 && <WegBlick objekt={props.objekt} jahr={Math.min(jahr, diesesJahr()) - 1} stand={stand} />}
      {korrektur && <p className="hinweisbox">Ändere die Ansätze, verteile neu und speichere. Daraus wird eine Korrektur, die alte Fassung bleibt lesbar.</p>}
      <Tabs tabs={[['ansaetze', '1 Ansätze'], ['einnahmen', '2 Einnahmen & Rücklage'], ['verteilen', '3 Verteilen'], ['uebernahme', '4 Speichern & Beschluss']]} value={schritt} onChange={setSchritt} />
      {schritt === 'ansaetze' && (
        <>
          <p className="hinweis klein">Vorgeschlagen sind die tatsächlichen Kosten des Vorjahres. Nur die Spalte „Ansatz“ ist zu bearbeiten; eine pauschale Anpassung in Prozent gilt für alle Zeilen.</p>
          <div className="toolbar"><label>Alle Ansätze um <input className="kurz num" value={prozent} onChange={(e) => setProzent(e.target.value)} placeholder="z. B. 3" /> %</label>
            <button disabled={!prozent} onClick={() => { const p = Number(prozent.replace(',', '.')) || 0; setPlan(Object.fromEntries((vorschlag ?? []).map((v) => [v.konto_id, cent2(Math.round(v.vorjahr_ct * (1 + p / 100)))]))); }}>anpassen</button></div>
          <table>
            <thead><tr><th>Konto</th><th>Kostenart</th><th className="num">Vorjahr</th><th className="num">Ansatz {jahr}</th></tr></thead>
            <tbody>
              {vorschlag?.map((v) => (
                <tr key={v.konto_id}>
                  <td className="num">{v.nr}</td><td><L zu={{ konto: v.konto_id }}>{v.bezeichnung}</L></td><td className="num">{euro(v.vorjahr_ct)}</td>
                  <td className="num"><input className="num zelle" aria-label={`Ansatz ${v.bezeichnung} (€)`} value={plan[v.konto_id] ?? ''} onChange={(e) => setPlan({ ...plan, [v.konto_id]: e.target.value })} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td /><td>Summe Kosten</td><td /><td className="num"><b>{euro(summe)}</b></td></tr></tfoot>
          </table>
          <div className="buttons"><span className="spacer" /><button className="primary" onClick={() => setSchritt('einnahmen')}>Weiter</button></div>
        </>
      )}
      {schritt === 'einnahmen' && (
        <>
          <div className="maske" style={{ marginTop: 12 }}>
            <label>Zuführung Erhaltungsrücklage (Jahr, €)<input className="num" value={ruecklage} onChange={(e) => setRuecklage(e.target.value)} /></label>
            <label>Ansatz für Hausgeldausfälle (% der Kosten)<input className="num" value={ausfall} onChange={(e) => setAusfall(e.target.value)} /></label>
            <label>Monatsbeträge runden auf
              <select value={rundung} onChange={(e) => setRundung(Number(e.target.value))}><option value={0}>Cent (keine Rundung)</option><option value={100}>volle Euro</option><option value={500}>5 Euro</option><option value={1000}>10 Euro</option></select>
            </label>
          </div>
          <h3>Erwartete Einnahmen (mindern das Hausgeld)</h3>
          {einnahmen.map((e, i) => (
            <div className="toolbar" key={i}>
              <input aria-label="Bezeichnung der Einnahme" value={e.bezeichnung} placeholder="z. B. Miete Stellplatz, Zinsen" onChange={(ev) => setEinnahmen(einnahmen.map((x, k) => (k === i ? { ...x, bezeichnung: ev.target.value } : x)))} />
              <input className="kurz num" aria-label="Einnahme (€ im Jahr)" value={e.betrag} placeholder="€ im Jahr" onChange={(ev) => setEinnahmen(einnahmen.map((x, k) => (k === i ? { ...x, betrag: ev.target.value } : x)))} />
              <button onClick={() => setEinnahmen(einnahmen.filter((_, k) => k !== i))}>Entfernen</button>
            </div>
          ))}
          <div className="buttons"><button onClick={() => setEinnahmen([...einnahmen, { bezeichnung: '', betrag: '' }])}>Einnahme hinzufügen</button><span className="spacer" />
            <button onClick={() => setSchritt('ansaetze')}>Zurück</button><button className="primary" onClick={berechnen}>Auf Eigentümer verteilen</button></div>
        </>
      )}
      {schritt === 'verteilen' && w && (
        <div className="block">
          <h3>Hausgeld je Eigentümer</h3>
          {w.hinweise?.map((h: string) => <p key={h} className="hinweis klein">{h}</p>)}
          <table>
            <thead><tr><th>Einheit</th><th>Eigentümer</th><th className="num">Kostenanteil</th><th className="num">Rücklage</th><th className="num">bisher mtl.</th><th className="num">Hausgeld mtl.</th><th className="num">davon Rücklage</th></tr></thead>
            <tbody>
              {w.zeilen.map((z: Row) => (
                <tr key={z.einheit.id}>
                  <td><L zu={{ einheit: z.einheit.id }}>{z.einheit.bezeichnung}</L></td><td>{z.eigentum ? <L zu={{ vertrag: z.eigentum.id, typ: 'weg' }}>{z.eigentum.name}</L> : <i>kein Eigentümer</i>}</td>
                  <td className="num">{euro(z.kosten_ct)}</td><td className="num">{euro(z.ruecklage_ct)}</td><td className="num">{z.aktuell_ct != null ? euro(z.aktuell_ct) : '–'}</td>
                  <td className="num"><b>{euro(z.monat_hausgeld_ct)}</b></td><td className="num">{euro(z.monat_ruecklage_ct)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="buttons"><button onClick={() => setSchritt('einnahmen')}>Zurück</button><span className="spacer" /><button className="primary" onClick={() => setSchritt('uebernahme')}>Weiter</button></div>
        </div>
      )}
      {schritt === 'verteilen' && !w && <p className="hinweis">Erst in Schritt 2 „Auf Eigentümer verteilen“.</p>}
      {schritt === 'uebernahme' && (w ? (
        <div className="block">
          {!offen && <div className="toolbar">
            <label>Neues Hausgeld gilt ab <input type="date" value={ab} onChange={(e) => setAb(e.target.value)} /></label>
            <span className="spacer" />
            <button className="primary" disabled={!ab} onClick={speichern}>Speichern</button>
          </div>}
          {offen && <p className="hinweis">Wirtschaftsplan {w.jahr}: Das neue Hausgeld gilt ab {datum(ab)}.{' '}{meldung && <span className="meldung">{meldung}</span>}</p>}
          {!offen && <p className="hinweis klein">Wer im Planjahr kauft oder verkauft, bekommt eine eigene Einzelaufstellung für seine Zeit.</p>}
          {offen && <BeschlussWeg id={offen} objekt={props.objekt} stand={stand} onGeaendert={geaendert} onKorrigieren={() => { setOffen(null); setKorrektur(true); setSchritt('ansaetze'); }} onOeffnen={oeffnen} />}
          {offen && <Einzelversand id={offen} objekt={props.objekt} stand={stand} titel="Wirtschaftsplan einzeln verschicken oder drucken" onGeaendert={geaendert} />}
        </div>
      ) : <p className="hinweis">Erst in Schritt 2 „Auf Eigentümer verteilen“.</p>)}
      <GespeicherteWeg liste={gespeichert} offen={offen} onOpen={oeffnen} />
    </section>
  );
}
