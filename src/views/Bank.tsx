import { useEffect, useState } from 'react';
import { betrag, call, datum, euro, fehler, fehlerText, heute, inTagen, parseCent, personName, type Modus, type Row } from '../api';
import { bestaetigen, hinweis } from '../frage';
import { useLoad } from '../useLoad';
import { L } from '../navi';
import { Dialog, KontoSelect, Tabs } from '../ui';
import { ibanGueltig, leseBankdatei, painLastschrift, type Umsatz } from '../bankformate';
import { BankAbruf } from './Bankzugang';

type Zeile = Umsatz & { objekt_id: number; hand?: boolean; verworfen?: boolean; ruecklast?: boolean; gebuehr_ct?: number; gebuehr_an?: boolean; konto_id: number | '' | null; doppelt: boolean; bestaetigt_id?: number; vermutlich_doppelt?: string | null; an: boolean; lernen: boolean; ampel?: string; grund?: string; zuordnung?: { posten_id: number; betrag_ct: number }[]; dauerausgabe_id?: number; teile?: { konto_id: number; betrag_ct: number }[] };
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
  // The accounts of this house and of the others a line may belong to (one bank account for several houses).
  const [haeuser] = useLoad<Row[]>(() => call('bankHaeuser', props.objekt.id), [props.objekt.id]);
  const [mehrere, setMehrere] = useState<boolean | null>(null);
  const alle = mehrere ?? !!haeuser?.some((h) => h.gleiches_konto);
  const [kontenJe, ladeKonten] = useLoad<Record<number, Row[]>>(async () => Object.fromEntries(await Promise.all(
    [props.objekt.id, ...(alle ? haeuser ?? [] : []).map((h) => h.id)].map(async (id) => [id, await call('konten', id)]))), [props.objekt.id, alle, haeuser]);
  const konten = kontenJe?.[props.objekt.id];
  const geld = (konten ?? []).filter((k) => k.klasse === 'geld');
  const [geldId, setGeldId] = useState<number | ''>('');
  const [zeilen, setZeilen] = useState<Zeile[]>([]);
  const [datei, setDatei] = useState('');
  const [meldung, setMeldung] = useState('');
  const [gebucht, setGebucht] = useState(false);
  const kontenVon = (z: Zeile) => kontenJe?.[z.objekt_id] ?? [];
  const giro = geldId || geld[0]?.id || '';

  // Transactions from a file or from the bank (FinTS) go the same way: proposals, already booked ones marked.
  // Lines not booked yet are kept, those left from earlier statements come along (E-26).
  const alsZeile = (u: Row): Zeile => ({ ...(u as Zeile), an: u.ampel === 'gruen' && !u.verworfen, lernen: true });
  async function vorschlagen(gelesen: Umsatz[], quelle: string, haeuserAn = alle) {
    await call('bankMerken', props.objekt.id, gelesen);
    const da = new Set(gelesen.map((u) => u.ref));
    const frueher: Umsatz[] = (await call<Umsatz[]>('bankOffen', props.objekt.id)).filter((u) => !da.has(u.ref));
    const umsaetze = [...gelesen, ...frueher];
    if (!umsaetze.length) return;
    const v: Row[] = await call('bankVorschlaegeAlle', props.objekt.id, umsaetze, haeuserAn);
    // Only sure (green) lines are ticked; yellow ones wait for a look.
    setZeilen(v.map(alsZeile));
    setDatei(quelle);
    const n = (a: string) => v.filter((u) => u.ampel === a).length;
    setGebucht(false);
    setMeldung(`${gelesen.length ? `${gelesen.length} Umsätze gelesen${frueher.length ? `, ${frueher.length} noch offen von früher` : ''}` : (frueher.length === 1 ? '1 noch offener Umsatz' : `${frueher.length} noch offene Umsätze`)}: ${n('gruen')} sicher, ${n('gelb')} prüfen, ${n('rot')} offen${n('grau') ? `, ${n('grau')} bereits gebucht` : ''}${v.some((u) => u.vermutlich_doppelt) ? ` (${v.filter((u) => u.vermutlich_doppelt).length} vermutlich doppelt)` : ''}.`);
  }

  // Lines still open from an earlier visit are shown right away.
  useEffect(() => { if (haeuser) vorschlagen([], 'aus früheren Auszügen').catch(fehler); }, [haeuser]);

  async function laden() {
    const f = await window.hv.oeffnen({ name: 'Kontoauszug (CAMT, MT940, CSV)', extensions: ['xml', 'sta', 'mt940', 'txt', 'csv', 'zip'] });
    if (!f) return;
    try {
      const gelesen = await leseBankdatei(Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0)));
      if (!gelesen.length) return void hinweis(`In „${f.name}“ steht kein gebuchter Umsatz.`);
      await vorschlagen(gelesen, f.name);
    } catch (e) {
      fehler(e);
    }
  }

  async function buchen(nurGruen = false) {
    try {
      const auswahl = zeilen.filter((z) => (nurGruen ? z.ampel === 'gruen' && !z.hand : z.an) && z.konto_id && !z.doppelt && !z.verworfen).map((z) => ({ ...z, muster: z.lernen ? musterVon(z) : null }));
      const n = await call('bankBuchenAlle', props.objekt.id, giro, auswahl, true);
      setMeldung(`${n} Umsätze gebucht.`);
      setGebucht(n > 0);
      // What was chosen by hand and is not booked yet stays as chosen; the rest is proposed anew with what was learned.
      const v: Row[] = await call('bankVorschlaegeAlle', props.objekt.id, zeilen, alle);
      setZeilen(v.map((u, i) => (zeilen[i].hand && !u.doppelt ? { ...zeilen[i], vermutlich_doppelt: u.vermutlich_doppelt } : { ...alsZeile(u), an: false })));
      ladeKonten();
    } catch (e) {
      setMeldung(fehlerText(e));
    }
  }

  const set = (i: number, z: Partial<Zeile>) => setZeilen(zeilen.map((x, j) => (j === i ? { ...x, ...z, hand: true } : x)));
  // Another house for one line: proposals of that house.
  const hausWaehlen = async (i: number, id: number) => {
    const [v]: Row[] = await call('bankVorschlaege', id, [zeilen[i]]);
    set(i, { bestaetigt_id: undefined, ...alsZeile(v), objekt_id: id, an: !!v.konto_id });
  };
  const verwerfen = async (i: number, ja: boolean) => {
    try { await call('bankVerwerfen', props.objekt.id, zeilen[i].ref, ja); set(i, { verworfen: ja, an: false }); } catch (e) { fehler(e); }
  };
  const [aufteilen, setAufteilen] = useState<number | null>(null);
  const anzahl = zeilen.filter((z) => z.an && z.konto_id && !z.doppelt && !z.verworfen).length;
  const gruen = zeilen.filter((z) => z.ampel === 'gruen' && !z.hand && z.konto_id && !z.doppelt && !z.verworfen).length;

  return (
    <>
      <p className="hinweis">
        Lade den Kontoauszug deiner Bank als Datei (CAMT.053-XML, MT940 oder CSV aus dem Online-Banking). Die Zuordnung zu
        Mietern und Eigentümern erfolgt über IBAN, weitere Zahler (z. B. Eltern, Jobcenter) und Name; was du einmal zuordnest, merkt sich das Programm.
        Nicht gebuchte Umsätze bleiben hier stehen, bis du sie buchst oder „Nicht buchen“ wählst.
      </p>
      <div className="toolbar">
        <label>Bankkonto <KontoSelect konten={geld} klassen={['geld']} value={giro} onChange={setGeldId} /></label>
        <button className="primary" onClick={laden}>Datei wählen…</button>
        <BankAbruf objekt={props.objekt} onUmsaetze={(u) => vorschlagen(u, 'Abruf bei der Bank').catch(fehler)} />
        {!!haeuser?.length && <label className="check"><input type="checkbox" checked={alle} onChange={(e) => { setMehrere(e.target.checked); if (zeilen.length) vorschlagen(zeilen, datei, e.target.checked).catch(fehler); }} /> Auszug gilt für mehrere Häuser</label>}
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
          <thead><tr><th /><th>Stand</th><th>Datum</th><th>Name / Verwendungszweck</th><th className="num">Betrag</th>{alle && <th>Haus</th>}<th>Gegenkonto</th><th title="Zuordnung für künftige Auszüge merken">merken</th></tr></thead>
          <tbody>
            {zeilen.map((z, i) => (
              <tr key={z.ref} className={z.doppelt || z.verworfen ? 'inaktiv' : ''}>
                <td><input type="checkbox" aria-label="Buchen" disabled={z.doppelt || z.verworfen} checked={z.an} onChange={(e) => set(i, { an: e.target.checked })} /></td>
                <td>{z.ampel && <span className={`chip ${z.ampel === 'grau' ? '' : z.ampel}`} title={z.grund}>{AMPEL_LABEL[z.ampel]}</span>}</td>
                <td>{datum(z.datum)}</td>
                <td><b>{z.name}</b><div className="klein">{z.zweck}</div>{z.doppelt && <span className="tag">bereits gebucht</span>}{z.verworfen && <span className="tag">wird nicht gebucht</span>}{z.vermutlich_doppelt && <span className="tag" title="Nur ankreuzen, wenn es wirklich eine zweite Zahlung ist.">{z.vermutlich_doppelt}</span>}
                  {(z as Row).hinweis && <div className={`klein ${(z as Row).ruecklast ? 'fehlertext' : 'meldung'}`}>{(z as Row).hinweis}</div>}
                  {(z.ampel === 'gelb' || (z.ampel === 'rot' && !z.vermutlich_doppelt)) && !(z as Row).hinweis && <div className="klein hinweis">{z.grund}</div>}</td>
                <td className="num"><span className={z.betrag_ct < 0 ? 'negativ' : ''}>{betrag(z.betrag_ct)}</span></td>
                {alle && <td><select aria-label="Haus" disabled={z.doppelt} value={z.objekt_id} onChange={(e) => hausWaehlen(i, Number(e.target.value)).catch(fehler)}>
                  {[props.objekt, ...(haeuser ?? [])].map((h) => <option key={h.id} value={h.id}>{h.bezeichnung}</option>)}</select></td>}
                <td>
                  {/* Booked by hand before: the line only confirms that booking – another account would book it a second time. */}
                  {z.bestaetigt_id && !z.doppelt ? <div>{kontenVon(z).find((k) => k.id === z.konto_id)?.bezeichnung} <button className="link klein" title="Nur, wenn es wirklich eine zweite Zahlung ist"
                    onClick={() => set(i, { bestaetigt_id: undefined, konto_id: null, an: false, ampel: 'gelb', grund: 'Wird neu gebucht – Gegenkonto wählen', hinweis: undefined } as Partial<Zeile>)}>Doch neu buchen</button></div>
                  : <KontoSelect konten={kontenVon(z)} klassen={z.betrag_ct > 0 ? ['person', 'einnahme', 'geld', 'kosten', 'darlehen'] : ['kosten', 'darlehen', 'person', 'geld', 'ruecklage']}
                    value={z.konto_id ?? ''} onChange={(id) => set(i, { konto_id: id, an: !!id, ...(id !== z.konto_id ? { zuordnung: undefined, dauerausgabe_id: undefined, teile: undefined, ...(z.teile ? { gebuehr_ct: undefined } : {}), gebuehr_an: false } as Partial<Zeile> : {}), ...(z.ampel === 'rot' && !z.vermutlich_doppelt && id ? { ampel: 'gelb', grund: 'Von Hand zugeordnet' } : {}) })} leer="– nicht buchen –" />}
                  {z.teile && z.teile.length > 1 && <div className="klein">aufgeteilt: {z.teile.map((t) => `${kontenVon(z).find((k) => k.id === t.konto_id)?.bezeichnung ?? '?'} ${betrag(t.betrag_ct)}`).join(' · ')}</div>}
                  {z.ruecklast && !!z.gebuehr_ct && !z.doppelt && kontenVon(z).find((k) => k.id === z.konto_id)?.klasse === 'person' && <label className="check klein"><input type="checkbox" checked={!!z.gebuehr_an} onChange={(e) => set(i, { gebuehr_an: e.target.checked })} /> Bankgebühr {betrag(z.gebuehr_ct)} weiterberechnen</label>}
                  {!z.doppelt && !z.verworfen && !z.bestaetigt_id && <button className="link klein" onClick={() => setAufteilen(i)}>{z.teile && z.teile.length > 1 ? 'Aufteilung ändern…' : 'Aufteilen…'}</button>}
                  {!z.doppelt && <button className="link klein" onClick={() => verwerfen(i, !z.verworfen)}>{z.verworfen ? 'Doch buchen' : 'Nicht buchen'}</button>}
                </td>
                <td><input type="checkbox" checked={z.lernen} onChange={(e) => set(i, { lernen: e.target.checked })} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {aufteilen !== null && konten && zeilen[aufteilen] && <Aufteilen zeile={zeilen[aufteilen]} konten={kontenVon(zeilen[aufteilen])}
        onClose={(teile) => { if (teile) set(aufteilen, { ...(zeilen[aufteilen].teile ? { gebuehr_ct: undefined, gebuehr_an: false } : {}), ...(teile.length > 1 ? { teile, konto_id: teile[0].konto_id, an: true, zuordnung: undefined } : { teile: undefined, konto_id: teile[0]?.konto_id ?? zeilen[aufteilen].konto_id }) }); setAufteilen(null); }} />}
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
