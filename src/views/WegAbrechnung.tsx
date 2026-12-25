import { useEffect, useState } from 'react';
import { call, datum, diesesJahr, euro, fehler, zahl, type Row } from '../api';
import { useLoad } from '../useLoad';
import { L } from '../navi';
import { zahlungsAbsender, alsPdf, empfaengerVon } from '../dokument';
import { wegEinzel, wegGesamt } from '../abrechnungDocs';
import { BeschlussWeg, Einzelversand, GespeicherteWeg, Pruefliste, WegBlick, wegOeffnenWunsch, wegSichern } from './WegJahr';

// Annual statement for the owners' association with individual statements, reserve and asset report.
export function WegAbrechnung(props: { objekt: Row }) {
  const jahr = diesesJahr() - 1;
  const [von, setVon] = useState(`${jahr}-01-01`);
  const [bis, setBis] = useState(`${jahr}-12-31`);
  const [a, setA] = useState<Row | null>(null);
  const [meldung, setMeldung] = useState('');
  const [gespeichert, ladeGespeichert] = useLoad<Row[]>(() => call('abrechnungen', props.objekt.id, 'weg'), [props.objekt.id]);

  const [offen, setOffen] = useState<number | null>(null);
  const [pruefung, setPruefung] = useState<Row | null>(null);
  const [korrektur, setKorrektur] = useState(false);
  const [stand, setStand] = useState(0);
  const geaendert = () => { setStand((x) => x + 1); ladeGespeichert(); };

  async function berechnen() {
    try {
      const [neu, p] = await Promise.all([call('wegAbrechnung', props.objekt.id, von, bis), call('wegPruefung', props.objekt.id, von, bis)]);
      setA(neu); setPruefung(p); setOffen(null); setMeldung('');
    } catch (e) {
      fehler(e);
    }
  }

  async function oeffnen(id: number) {
    try {
      const g = await call('abrechnungLaden', id);
      setA(g.daten); setVon(g.von); setBis(g.bis); setOffen(id); setPruefung(null); setKorrektur(false); setMeldung('');
    } catch (e) {
      fehler(e);
    }
  }
  useEffect(() => { const id = wegOeffnenWunsch(); if (id) oeffnen(id); }, []);

  async function pdfs() {
    if (!a) return;
    try {
      const einst = await call('einstellungen');
      const absender = zahlungsAbsender(einst, props.objekt);
      const seiten = [wegGesamt(a, props.objekt)];
      for (const e of a.ergebnisse) seiten.push(wegEinzel(a, e, absender, props.objekt, await empfaengerVon(e.segment.vertrag)));
      await alsPdf(seiten, `Jahresabrechnung ${props.objekt.bezeichnung} ${a.von.slice(0, 4)}`);
    } catch (e) {
      fehler(e);
    }
  }

  async function speichern() {
    if (!a) return;
    try {
      const id = await wegSichern(props.objekt, 'weg', a.von, a.bis, a, await call('abrechnungen', props.objekt.id, 'weg'));
      if (!id) return;
      setOffen(id); setKorrektur(false); setMeldung('Gespeichert. Gebucht ist noch nichts.');
      geaendert();
    } catch (e) {
      fehler(e);
    }
  }

  const r = a?.ruecklage;
  return (
    <section>
      <div className="toolbar"><h1>Jahresabrechnung (Hausgeld)</h1></div>
      {/^\d{4}/.test(von) && <WegBlick objekt={props.objekt} jahr={Number(von.slice(0, 4))} stand={stand} />}
      <div className="panel">
        <div className="maske">
          <label>Wirtschaftsjahr von<input type="date" value={von} onChange={(e) => setVon(e.target.value)} /></label>
          <label>bis<input type="date" value={bis} onChange={(e) => setBis(e.target.value)} /></label>
        </div>
        <p className="hinweis klein">
          Alle Kosten des Zeitraums werden nach dem WEG-Schlüssel des Kontos (Standard: Miteigentumsanteile) auf die Eigentümer
          verteilt, Heizkosten nach HeizkostenV (70 % Verbrauch, 30 % Fläche). Bei Eigentümerwechsel zeigt die Abrechnung die Monate je Eigentümer;
          die Abrechnungsspitze schuldet der Eigentümer am Tag des Beschlusses. Ausgaben „aus Rücklage“ erscheinen nicht als Kosten, sondern in der Rücklagenentwicklung.
          Ergebnis je Eigentümer ist die Abrechnungsspitze: Kostenanteil minus Hausgeld-Vorschüsse (ohne Rücklagenanteil).
        </p>
        {korrektur && <p className="hinweisbox">Berichtige zuerst die Buchungen, Zählerstände oder Schlüssel. Berechne dann neu und speichere. Daraus wird eine Korrektur, die alte Fassung bleibt lesbar.</p>}
        <div className="buttons"><span className="spacer" /><button className={offen ? undefined : 'primary'} onClick={berechnen}>Berechnen</button></div>
      </div>
      {a && (
        <>
          {pruefung && <Pruefliste pruefung={pruefung} />}
          {!pruefung && a.nicht_verteilt_ct !== 0 && (
            <p className="fehler">
              Nicht verteilt: {euro(a.nicht_verteilt_ct)}.{' '}
              {a.ohne_eigentuemer?.length > 0
                ? <>Diese Einheiten haben im Zeitraum (teilweise) keinen Eigentümer: {a.ohne_eigentuemer.map((o: Row) => `${o.einheit} (${datum(o.von)} – ${datum(o.bis)})`).join(', ')}. Bitte unter „Eigentümer“ ergänzen.</>
                : <>Ein Verbrauchsschlüssel ergibt 0 (keine Zählerstände) – diese Kosten trägt sonst niemand. Zählerstände erfassen oder einen anderen Schlüssel wählen.</>}
            </p>
          )}
          {!pruefung && a.heiz_ohne_verbrauch?.length > 0 && (
            <p className="fehler">Heizkosten ohne Verbrauchserfassung: {a.heiz_ohne_verbrauch.join(', ')} – verteilt nach dem WEG-Schlüssel. Die HeizkostenV verlangt auch unter Eigentümern 50–70 % nach Verbrauch; Zähler-Schlüssel (Wärme/Heizkostenverteiler bzw. Warmwasser) und Stände ergänzen.</p>
          )}
          {a.spitzen?.some((s: Row) => s.wechsel) && (
            <p className="hinweis">Eigentümerwechsel: Die Abrechnungsspitze schuldet, wer am Tag des Beschlusses Eigentümer ist (Fälligkeitstheorie) – gebucht wird sie deshalb ganz auf {a.spitzen.filter((s: Row) => s.wechsel).map((s: Row) => `${s.schuldner.name} (${s.einheit.bezeichnung}, ${euro(s.ergebnis_ct)})`).join(', ')}. Die Aufteilung nach Zeiträumen unten ist eine Information für den Ausgleich zwischen Verkäufer und Käufer.</p>
          )}
          <div className="block">
            <h3>Gesamtabrechnung</h3>
            <table>
              <thead><tr><th>Kostenart</th><th>Schlüssel</th><th className="num">Gesamteinheiten</th><th className="num">Betrag</th></tr></thead>
              <tbody>
                {a.posten.map((p: Row, i: number) => (
                  <tr key={i}><td>{p.label}{p.umlagefaehig ? <span className="tag art-miete">umlegbar</span> : null}</td><td>{p.schluessel}</td>
                    <td className="num">{zahl(+p.gesamt_einheiten.toFixed(3))} {p.einheit}</td><td className="num">{euro(p.gesamt_ct)}</td></tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan={3}>Summe</td><td className="num"><b>{euro(a.summe_ct)}</b></td></tr></tfoot>
            </table>
          </div>
          <div className="block">
            <h3>Einzelabrechnungen</h3>
            <table>
              <thead><tr><th>Einheit</th><th>Eigentümer</th><th>Zeitraum</th><th className="num">Kostenanteil</th><th className="num">davon umlegbar</th><th className="num">Hausgeld-Soll</th><th className="num">Rücklage-Soll</th><th className="num">Abrechnungsspitze</th></tr></thead>
              <tbody>
                {a.ergebnisse.map((e: Row, i: number) => (
                  <tr key={i} data-ziel={`vertrag:weg:${e.segment.vertrag.id}`}>
                    <td><L zu={{ einheit: e.segment.einheit.id }}>{e.segment.einheit.bezeichnung}</L></td><td><L zu={{ vertrag: e.segment.vertrag.id, typ: 'weg' }}>{e.segment.vertrag.name}</L></td>
                    <td>{datum(e.segment.von)} – {datum(e.segment.bis)}</td>
                    <td className="num">{euro(e.kosten_ct)}</td><td className="num">{euro(e.umlagefaehig_ct)}</td>
                    <td className="num">{euro(e.hausgeld_soll_ct)}{e.sonderumlage_ct ? <div className="klein hinweis">+ Sonderumlage {euro(e.sonderumlage_ct)}</div> : null}</td><td className="num">{euro(e.ruecklage_soll_ct)}</td>
                    <td className="num"><b className={e.ergebnis_ct > 0 ? 'negativ' : ''}>{e.ergebnis_ct > 0 ? 'Nachschuss ' : 'Guthaben '}{euro(Math.abs(e.ergebnis_ct))}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!pruefung && a.vergleich?.length > 0 && (
            <p className="hinweis">Gegenüber dem Vorjahr deutlich verändert: {a.vergleich.map((x: Row) => `${x.bezeichnung} ${euro(x.vorjahr_ct)} → ${euro(x.jetzt_ct)}`).join('; ')}. Bitte vor dem Versand prüfen.</p>
          )}
          <div className="block">
            <h3>Abstimmung: Konten, Rücklage und Vermögen</h3>
            <table>
              <thead><tr><th>Konto</th><th className="num">Anfang</th><th className="num">Eingänge</th><th className="num">Ausgänge</th><th className="num">Ende</th><th /></tr></thead>
              <tbody>{(a.konten_entwicklung ?? []).map((k: Row) => (
                <tr key={k.id}><td>{k.bezeichnung}</td><td className="num">{euro(k.anfang_ct)}</td><td className="num">{euro(k.ein_ct)}</td><td className="num">{euro(-k.aus_ct)}</td><td className="num">{euro(k.ende_ct)}</td>
                  <td>{k.stimmt ? <span className="tag art-weg">stimmt</span> : <span className="tag">Differenz</span>}</td></tr>
              ))}</tbody>
            </table>
            <p className="klein hinweis">Rücklage Soll {euro(r.ende_ct)} · Ist {euro(r.ist_ende_ct)}{r.bankkonto_ct != null ? ` · Rücklagenkonto ${euro(r.bankkonto_ct)}${Math.abs(r.bankkonto_ct - r.ist_ende_ct) > 100 ? ' – weicht vom Ist ab, Buchungen prüfen' : ''}` : ''}.
              {(a.vermoegen.forderungen_nach_art ?? []).length > 0 && ` Offene Forderungen: ${a.vermoegen.forderungen_nach_art.map((x: Row) => `${x.art} ${euro(x.ct)}`).join(', ')}.`}
              {(a.vermoegen.verbindlichkeiten ?? []).length > 0 && ` Noch nicht gebuchte Rechnungen: ${euro(a.vermoegen.verbindlichkeiten.reduce((s2: number, x: Row) => s2 + x.betrag_ct, 0))}.`}</p>
          </div>
          <div className="kacheln">
            <div className="kachel"><div className="wert">{euro(r.anfang_ct)}</div><div className="label">Rücklage am {datum(von)}</div></div>
            <div className="kachel"><div className="wert">{euro(r.zufuehrung_soll_ct)}</div><div className="label">Soll-Zuführungen</div></div>
            <div className="kachel"><div className="wert">{euro(r.entnahmen_ct)}</div><div className="label">Entnahmen</div></div>
            <div className="kachel"><div className="wert">{euro(r.ende_ct)}</div><div className="label">Rücklage (Soll) am {datum(bis)}</div></div>
            <div className="kachel"><div className="wert">{euro(r.ist_ende_ct)}</div><div className="label">Rücklage (Ist) am {datum(bis)}</div></div>
            {a.vermoegen.geld.map((g: Row) => (
              <div className="kachel" key={g.id}><div className="wert">{euro(g.saldo_ct)}</div><div className="label">{g.bezeichnung}</div></div>
            ))}
          </div>
          <div className="toolbar">
            <span className="spacer" />
            {meldung && <span className="meldung">{meldung}</span>}
            <button onClick={pdfs}>Abrechnung als PDF</button>
            {!offen && <button className="primary" onClick={speichern}>Speichern</button>}
          </div>
          {offen && <BeschlussWeg id={offen} objekt={props.objekt} stand={stand} onGeaendert={geaendert} onKorrigieren={() => { setOffen(null); setA(null); setKorrektur(true); window.scrollTo(0, 0); }} onOeffnen={oeffnen} />}
          {offen && <Einzelversand id={offen} objekt={props.objekt} stand={stand} titel="Abrechnung einzeln verschicken, ohne Einladung" onGeaendert={geaendert} />}
        </>
      )}
      <GespeicherteWeg liste={gespeichert} offen={offen} onOpen={oeffnen} />
    </section>
  );
}
