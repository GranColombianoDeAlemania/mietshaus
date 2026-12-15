import { useState } from 'react';
import { betrag, call, datum, euro, fehler, fehlerText, heute, inTagen, parseCent, personName, type Modus, type Row } from '../api';
import { bestaetigen } from '../frage';
import { useLoad } from '../useLoad';
import { L } from '../navi';
import { Dialog, KontoSelect, Tabs } from '../ui';
import { ibanGueltig, leseKontoauszug, painLastschrift, type Umsatz } from '../bankformate';
import { BankAbruf } from './Bankzugang';

type Zeile = Umsatz & { konto_id: number | '' | null; doppelt: boolean; vermutlich_doppelt?: string | null; an: boolean; lernen: boolean; ampel?: string; grund?: string; zuordnung?: { posten_id: number; betrag_ct: number }[]; dauerausgabe_id?: number; teile?: { konto_id: number; betrag_ct: number }[] };
const AMPEL_LABEL: Record<string, string> = { gruen: 'sicher', gelb: 'prüfen', rot: 'offen', grau: 'gebucht' };

export function Bank(props: { objekt: Row; modus: Modus }) {
  const [tab, setTab] = useState<'import' | 'lastschrift' | 'regeln'>('import');
  return (
    <section>
      <div className="toolbar">
        <h1>Bank & SEPA</h1>
        <Tabs tabs={[['import', 'Kontoauszug importieren'], ['lastschrift', 'SEPA-Lastschrift'], ['regeln', 'Gelernte Zuordnungen']]} value={tab} onChange={setTab} />
      </div>
      {tab === 'import' ? <Import objekt={props.objekt} /> : tab === 'lastschrift' ? <Lastschriften objekt={props.objekt} modus={props.modus} /> : <Regeln objekt={props.objekt} />}
    </section>
  );
}

// Learnable pattern: the payer/payee name, which stays the same across months unlike the purpose text.
const musterVon = (u: Umsatz) => (u.name || u.zweck).toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 40);

function Import(props: { objekt: Row }) {
  const [konten, ladeKonten] = useLoad<Row[]>(() => call('konten', props.objekt.id), [props.objekt.id]);
  const geld = (konten ?? []).filter((k) => k.klasse === 'geld');
  const [geldId, setGeldId] = useState<number | ''>('');
  const [zeilen, setZeilen] = useState<Zeile[]>([]);
  const [datei, setDatei] = useState('');
  const [meldung, setMeldung] = useState('');
  const [gebucht, setGebucht] = useState(false);
  const giro = geldId || geld[0]?.id || '';

  // Transactions from a file or from the bank (FinTS) go the same way: proposals, already booked ones marked.
  async function vorschlagen(umsaetze: Umsatz[], quelle: string) {
    const v: Row[] = await call('bankVorschlaege', props.objekt.id, umsaetze);
    // Only sure (green) lines are ticked; yellow ones wait for a look.
    setZeilen(v.map((u) => ({ ...(u as Zeile), an: u.ampel === 'gruen', lernen: true })));
    setDatei(quelle);
    const n = (a: string) => v.filter((u) => u.ampel === a).length;
    setGebucht(false);
    setMeldung(`${umsaetze.length} Umsätze gelesen: ${n('gruen')} sicher, ${n('gelb')} prüfen, ${n('rot')} offen${n('grau') ? `, ${n('grau')} bereits gebucht` : ''}${v.some((u) => u.vermutlich_doppelt) ? ` (${v.filter((u) => u.vermutlich_doppelt).length} vermutlich doppelt)` : ''}.`);
  }

  async function laden() {
    const f = await window.hv.oeffnen({ name: 'Kontoauszug (CAMT, MT940, CSV)', extensions: ['xml', 'sta', 'mt940', 'txt', 'csv', 'zip'] });
    if (!f) return;
    try {
      await vorschlagen(leseKontoauszug(Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0))), f.name);
    } catch (e) {
      fehler(e);
    }
  }

  async function buchen(nurGruen = false) {
    try {
      const auswahl = zeilen.filter((z) => (nurGruen ? z.ampel === 'gruen' : z.an) && z.konto_id && !z.doppelt).map((z) => ({ ...z, muster: z.lernen ? musterVon(z) : null }));
      const n = await call('bankBuchen', props.objekt.id, giro, auswahl, true);
      setMeldung(`${n} Umsätze gebucht.`);
      setGebucht(n > 0);
      const v: Row[] = await call('bankVorschlaege', props.objekt.id, zeilen);
      setZeilen(v.map((u) => ({ ...(u as Zeile), an: false, lernen: true })));
      ladeKonten();
    } catch (e) {
      setMeldung(fehlerText(e));
    }
  }

  const set = (i: number, z: Partial<Zeile>) => setZeilen(zeilen.map((x, j) => (j === i ? { ...x, ...z } : x)));
  const [aufteilen, setAufteilen] = useState<number | null>(null);
  const anzahl = zeilen.filter((z) => z.an && z.konto_id && !z.doppelt).length;
  const gruen = zeilen.filter((z) => z.ampel === 'gruen' && z.konto_id && !z.doppelt).length;

  return (
    <>
      <p className="hinweis">
        Lade den Kontoauszug deiner Bank als Datei (CAMT.053-XML, MT940 oder CSV aus dem Online-Banking). Die Zuordnung zu
        Mietern und Eigentümern erfolgt über IBAN und Name; was du einmal zuordnest, merkt sich das Programm für die nächsten Auszüge.
      </p>
      <div className="toolbar">
        <label>Bankkonto <KontoSelect konten={geld} klassen={['geld']} value={giro} onChange={setGeldId} /></label>
        <button className="primary" onClick={laden}>Datei wählen…</button>
        <BankAbruf objekt={props.objekt} onUmsaetze={(u) => vorschlagen(u, 'Abruf bei der Bank').catch(fehler)} />
        {datei && <span className="hinweis">{datei}</span>}
        <span className="spacer" />
        {meldung && <span className="meldung">{meldung}</span>}
        {/* Next step of the monthly run: who is still behind after the statement (F-077). */}
        {gebucht && <L zu={{ seite: 'op' }}>Weiter: offene Posten und Mahnungen →</L>}
        {gruen > 0 && <button disabled={!giro} onClick={() => buchen(true)} title="Bucht alle Zeilen, bei denen IBAN oder gelernte Zuordnung und Betrag passen">Alle sicheren buchen ({gruen})</button>}
        <button className="primary" disabled={!anzahl || !giro} onClick={() => buchen()}>{anzahl} Umsätze buchen</button>
      </div>
      {zeilen.length > 0 && konten && (
        <table>
          <thead><tr><th /><th>Stand</th><th>Datum</th><th>Name / Verwendungszweck</th><th className="num">Betrag</th><th>Gegenkonto</th><th title="Zuordnung für künftige Auszüge merken">merken</th></tr></thead>
          <tbody>
            {zeilen.map((z, i) => (
              <tr key={z.ref} className={z.doppelt ? 'inaktiv' : ''}>
                <td><input type="checkbox" disabled={z.doppelt} checked={z.an} onChange={(e) => set(i, { an: e.target.checked })} /></td>
                <td>{z.ampel && <span className={`chip ${z.ampel === 'grau' ? '' : z.ampel}`} title={z.grund}>{AMPEL_LABEL[z.ampel]}</span>}</td>
                <td>{datum(z.datum)}</td>
                <td><b>{z.name}</b><div className="klein">{z.zweck}</div>{z.doppelt && <span className="tag">bereits gebucht</span>}{z.vermutlich_doppelt && <span className="tag" title="Nur ankreuzen, wenn es wirklich eine zweite Zahlung ist.">{z.vermutlich_doppelt}</span>}
                  {(z as Row).hinweis && <div className={`klein ${(z as Row).ruecklast ? 'fehlertext' : 'meldung'}`}>{(z as Row).hinweis}</div>}
                  {(z.ampel === 'gelb' || (z.ampel === 'rot' && !z.vermutlich_doppelt)) && !(z as Row).hinweis && <div className="klein hinweis">{z.grund}</div>}</td>
                <td className="num"><span className={z.betrag_ct < 0 ? 'negativ' : ''}>{betrag(z.betrag_ct)}</span></td>
                <td>
                  <KontoSelect konten={konten} klassen={z.betrag_ct > 0 ? ['person', 'einnahme', 'geld', 'kosten', 'darlehen'] : ['kosten', 'darlehen', 'person', 'geld', 'ruecklage']}
                    value={z.konto_id ?? ''} onChange={(id) => set(i, { konto_id: id, an: !!id, ...(id !== z.konto_id ? { zuordnung: undefined, dauerausgabe_id: undefined, teile: undefined } as Partial<Zeile> : {}), ...(z.ampel === 'rot' && !z.vermutlich_doppelt && id ? { ampel: 'gelb', grund: 'Von Hand zugeordnet' } : {}) })} leer="– nicht buchen –" />
                  {z.teile && z.teile.length > 1 && <div className="klein">aufgeteilt: {z.teile.map((t) => `${konten.find((k) => k.id === t.konto_id)?.bezeichnung ?? '?'} ${betrag(t.betrag_ct)}`).join(' · ')}</div>}
                  {!z.doppelt && <button className="link klein" onClick={() => setAufteilen(i)}>{z.teile && z.teile.length > 1 ? 'Aufteilung ändern…' : 'Aufteilen…'}</button>}
                </td>
                <td><input type="checkbox" checked={z.lernen} onChange={(e) => set(i, { lernen: e.target.checked })} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {aufteilen !== null && konten && zeilen[aufteilen] && <Aufteilen zeile={zeilen[aufteilen]} konten={konten}
        onClose={(teile) => { if (teile) set(aufteilen, teile.length > 1 ? { teile, konto_id: teile[0].konto_id, an: true, zuordnung: undefined } : { teile: undefined, konto_id: teile[0]?.konto_id ?? zeilen[aufteilen].konto_id }); setAufteilen(null); }} />}
    </>
  );
}

// One payment over several accounts: a tenant pays flat and garage together, an owner house money and a special levy,
// an invoice covers two cost types. The parts must add up to the payment.
function Aufteilen(props: { zeile: Zeile; konten: Row[]; onClose: (teile: { konto_id: number; betrag_ct: number }[] | null) => void }) {
  const gesamt = Math.abs(props.zeile.betrag_ct);
  const start = props.zeile.teile?.length ? props.zeile.teile : [{ konto_id: Number(props.zeile.konto_id) || 0, betrag_ct: gesamt }, { konto_id: 0, betrag_ct: 0 }];
  const [teile, setTeile] = useState(start.map((t) => ({ konto_id: t.konto_id, text: t.betrag_ct ? (t.betrag_ct / 100).toFixed(2).replace('.', ',') : '' })));
  const ct = (x: string) => parseCent(x);
  const summe = teile.reduce((s, t) => s + ct(t.text), 0);
  const ok = summe === gesamt && teile.every((t) => !ct(t.text) || t.konto_id);
  const klassen = props.zeile.betrag_ct > 0 ? ['person', 'einnahme', 'kosten', 'darlehen'] : ['kosten', 'darlehen', 'person', 'ruecklage'];
  return (
    <Dialog titel="Zahlung aufteilen" onClose={() => props.onClose(null)} aktionen={<button className="primary" disabled={!ok}
      onClick={() => props.onClose(teile.filter((t) => ct(t.text) > 0).map((t) => ({ konto_id: t.konto_id, betrag_ct: ct(t.text) })))}>Übernehmen</button>}>
      <p className="hinweis">{props.zeile.name} – {betrag(props.zeile.betrag_ct)}. Jeder Teil wird auf sein Konto gebucht; zusammen ergeben sie den Betrag der Zahlung.
        Mit „merken“ wird die Aufteilung für gleiche Zahlungen dieses Absenders vorgeschlagen.</p>
      <table><tbody>{teile.map((t, i) => (
        <tr key={i}>
          <td><KontoSelect konten={props.konten} klassen={klassen} value={t.konto_id || ''} onChange={(id) => setTeile(teile.map((x, j) => (j === i ? { ...x, konto_id: Number(id) || 0 } : x)))} leer="– Konto wählen –" /></td>
          <td><input className="num kurz" inputMode="decimal" aria-label="Betrag" value={t.text} onChange={(e) => setTeile(teile.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))}
            onFocus={() => { if (!t.text && summe < gesamt) setTeile(teile.map((x, j) => (j === i ? { ...x, text: ((gesamt - summe) / 100).toFixed(2).replace('.', ',') } : x))); }} /></td>
        </tr>
      ))}</tbody>
        <tfoot><tr><td><button className="link klein" onClick={() => setTeile([...teile, { konto_id: 0, text: '' }])}>+ weiterer Teil</button></td>
          <td className={`num ${summe !== gesamt ? 'negativ' : ''}`}>{betrag(summe)} von {betrag(gesamt)}</td></tr></tfoot>
      </table>
    </Dialog>
  );
}

function Lastschriften(props: { objekt: Row; modus: Modus }) {
  const [stichtag, setStichtag] = useState(heute());
  const [faellig, setFaellig] = useState(() => inTagen(5));
  const [einst] = useLoad<Row>(() => call('einstellungen'), []);
  const [rows] = useLoad<Row[]>(() => call('lastschriften', props.objekt.id, stichtag, [props.modus]), [props.objekt.id, stichtag, props.modus]);
  // Items already in a file of the last 45 days: not ticked by default, with a note (the money may not be booked yet).
  const [vermerke, ladeVermerke] = useLoad<Record<string, Row>>(() => call('sepaVermerke', props.objekt.id, 'lastschrift', inTagen(-45)), [props.objekt.id]);
  const [aus, setAus] = useState<Record<number, boolean>>({});
  const schonDrin = (r: Row) => vermerke?.[`konto:${r.konto_id}`];
  const abgewaehlt = (r: Row) => aus[r.konto_id] ?? !!schonDrin(r);

  const probleme = (r: Row) => [
    !r.vertrag.iban ? 'IBAN fehlt' : !ibanGueltig(r.vertrag.iban) ? 'IBAN ungültig' : '',
    !r.vertrag.sepa_mandat ? 'Mandatsreferenz fehlt' : '',
  ].filter(Boolean);
  const ok = (rows ?? []).filter((r) => !abgewaehlt(r) && !probleme(r).length);
  const objektFehlt = [!props.objekt.iban && 'IBAN des Objektkontos', !props.objekt.sepa_glaeubiger_id && 'Gläubiger-ID'].filter(Boolean);

  async function erzeugen() {
    const xml = painLastschrift({
      // Creditor: the payee set for the house; for a WEG the association itself (its account and creditor id).
      glaeubiger: props.objekt.zahlung_empfaenger || (props.objekt.art === 'weg' ? props.objekt.bezeichnung : einst?.verwalter_name || props.objekt.bezeichnung),
      glaeubigerId: props.objekt.sepa_glaeubiger_id,
      iban: props.objekt.iban,
      bic: props.objekt.bic,
      faellig,
      posten: ok.map((r) => ({
        name: r.vertrag.kontoinhaber || personName(r.vertrag),
        iban: r.vertrag.iban,
        bic: r.vertrag.bic,
        betrag_ct: r.betrag_ct,
        mandat: r.vertrag.sepa_mandat,
        mandatDatum: r.vertrag.sepa_mandat_datum || r.vertrag.beginn,
        zweck: `${r.typ === 'weg' ? 'Hausgeld' : 'Miete'} ${props.objekt.bezeichnung} ${r.vertrag.einheit} bis ${datum(stichtag)}`,
        e2e: `HV-${r.konto_id}-${faellig.replace(/-/g, '')}`,
      })),
    });
    if (!await window.hv.speichern(xml, `Lastschrift ${props.objekt.bezeichnung} ${faellig}.xml`, { name: 'SEPA-XML', extensions: ['xml'] })) return;
    await call('sepaVermerken', props.objekt.id, 'lastschrift', faellig, ok.map((r) => ({ schluessel: `konto:${r.konto_id}`, betrag_ct: r.betrag_ct })));
    setAus({});
    ladeVermerke();
  }

  return (
    <>
      <p className="hinweis">
        Erstellt eine SEPA-Lastschriftdatei (pain.008) über die offenen Beträge aller Verträge mit Lastschrift. Die Datei lädst du
        im Online-Banking hoch. Die Zahlungen buchst du später wie gewohnt über den Kontoauszug-Import.
      </p>
      {objektFehlt.length > 0 && <p className="fehler">Im Objekt fehlt noch: {objektFehlt.join(', ')}.</p>}
      <div className="toolbar">
        <label>Offene Posten bis <input type="date" value={stichtag} onChange={(e) => setStichtag(e.target.value)} /></label>
        <label>Fälligkeit (Einzug am) <input type="date" value={faellig} onChange={(e) => setFaellig(e.target.value)} /></label>
        <span className="spacer" />
        <b>{euro(ok.reduce((s, r) => s + r.betrag_ct, 0))}</b>
        <button className="primary" disabled={!ok.length || objektFehlt.length > 0} onClick={erzeugen}>SEPA-Datei erstellen ({ok.length})</button>
      </div>
      <table>
        <thead><tr><th /><th>Name</th><th>Einheit</th><th>IBAN</th><th>Mandat</th><th className="num">Betrag</th><th>Hinweis</th></tr></thead>
        <tbody>
          {rows?.map((r) => (
            <tr key={r.konto_id} className={probleme(r).length ? 'inaktiv' : ''}>
              <td><input type="checkbox" disabled={!!probleme(r).length} checked={!abgewaehlt(r) && !probleme(r).length} onChange={(e) => setAus({ ...aus, [r.konto_id]: !e.target.checked })} /></td>
              <td><L zu={{ vertrag: r.vertrag.id, typ: r.typ }}>{personName(r.vertrag)}</L></td><td><L zu={{ einheit: r.vertrag.einheit_id }}>{r.vertrag.einheit}</L></td><td>{r.vertrag.iban}</td><td>{r.vertrag.sepa_mandat}</td>
              <td className="num">{euro(r.betrag_ct)}</td>
              <td className="fehlertext">{probleme(r).join(', ')}{schonDrin(r) && <span className="tag" title="Nur ankreuzen, wenn der Einzug nicht durchging.">schon in der Datei vom {datum(schonDrin(r)!.erstellt.slice(0, 10))} (Einzug {datum(schonDrin(r)!.faellig)})</span>}</td>
            </tr>
          ))}
          {!rows?.length && <tr><td colSpan={7} className="hinweis">Keine offenen Beträge bei Verträgen mit Lastschrift.</td></tr>}
        </tbody>
      </table>
    </>
  );
}

function Regeln(props: { objekt: Row }) {
  const [rows, reload] = useLoad<Row[]>(() => call('bankregeln', props.objekt.id), [props.objekt.id]);
  return (
    <table>
      <thead><tr><th>Wenn Name/Zweck enthält</th><th>dann Gegenkonto</th><th /></tr></thead>
      <tbody>
        {rows?.map((r) => (
          <tr key={r.id}>
            <td>{r.muster}</td><td>{r.nr} {r.bezeichnung}</td>
            <td className="aktionen"><button onClick={async () => { if (!await bestaetigen(`Regel „${r.muster}“ löschen?`)) return; try { await call('remove', 'bankregeln', r.id); } catch (e) { fehler(e); } reload(); }}>Löschen</button></td>
          </tr>
        ))}
        {!rows?.length && <tr><td colSpan={3} className="hinweis">Noch keine gelernten Zuordnungen.</td></tr>}
      </tbody>
    </table>
  );
}
