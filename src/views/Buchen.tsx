import { Check, Lock } from 'lucide-react';
import { Tabelle } from '../Tabelle';
import { useState, type ReactNode } from 'react';
import { betrag, call, datum, diesesJahr, euro, fehler, fehlerText, heute, parseCent, type Modus, type Row } from '../api';
import { useLoad } from '../useLoad';
import { Dialog, KontoSelect, Tabs, Zeitraum } from '../ui';
import { useAktion } from '../aktion';
import { L } from '../navi';
import { bestaetigen } from '../frage';
import { verteilen, zeitraumText } from '../buchungsvorlagen';
import { leerePos, VorlagenWahl, type Art, type Pos, type Vorlagenwerte } from './Buchungsvorlage';
import { OhneBeleg, useOhneBeleg } from './OhneBeleg';
import { Pruefliste } from './Pruefliste';

// Input tax contained in a gross amount and the deductible part of it (mixed houses: only the commercial share).
export const vorsteuerAnteil = (brutto: number, satz: number, quote: number) => {
  const ust = Math.round(brutto * satz / (100 + satz));
  return Math.round(ust * quote / 100);
};

// All houses: their bookings one below the other, or what has no paper, in one list (E-52).
export function BuchenAlle(props: { modus: Modus; jeHaus: ReactNode }) {
  const [ansicht, setAnsicht] = useState<'haus' | 'ohne'>('haus');
  const ohne = useOhneBeleg({ modus: props.modus });
  return (
    <>
      <div className="toolbar"><h1>Buchungen</h1></div>
      <div className="toolbar"><Tabs tabs={[['haus', 'Nach Haus'], ['ohne', ohne.titel]]} value={ansicht} onChange={setAnsicht} /></div>
      {ansicht === 'ohne' ? <OhneBeleg daten={ohne} /> : props.jeHaus}
    </>
  );
}

// imVerbund: one of several houses on the page; what has no paper is then listed for all of them together.
export function Buchen(props: { objekt: Row; imVerbund?: boolean }) {
  const [konten, ladeKonten] = useLoad<Row[]>(() => call('konten', props.objekt.id), [props.objekt.id]);
  const [von, setVon] = useState(`${diesesJahr()}-01-01`);
  const [bis, setBis] = useState(`${diesesJahr()}-12-31`);
  const [suche, setSuche] = useState(() => {
    const s = sessionStorage.getItem('buchungSuche') ?? '';
    sessionStorage.removeItem('buchungSuche');
    return s;
  });
  const [ansicht, setAnsicht] = useState<'alle' | 'pruefen' | 'ohne'>('alle');
  const [rows, ladeBuchungen] = useLoad<Row[]>(() => call('buchungen', props.objekt.id, { von, bis, suche }), [props.objekt.id, von, bis, suche]);
  const [ungeprueft, ladeUngeprueft] = useLoad<Row[]>(() => call('buchungenPruefliste', props.objekt.id), [props.objekt.id]);
  const reload = () => { ladeBuchungen(); ladeUngeprueft(); };
  const [einheiten] = useLoad<Row[]>(() => call('einheiten', props.objekt.id), [props.objekt.id]);
  const ohne = useOhneBeleg(props.imVerbund ? null : { objektId: props.objekt.id });
  const [offen, setOffen] = useState(false);
  const [zuordnen, setZuordnen] = useState<Row | null>(null);
  useAktion('neue-buchung', () => setOffen(true));

  return (
    <section>
      <div className="toolbar">
        <h1>Buchungen</h1>
        <span className="spacer" />
        <button className="primary" onClick={() => setOffen(true)}>Neue Buchung</button>
      </div>
      {offen && konten && (
        <Buchungsmaske objekt={props.objekt} konten={konten} einheiten={einheiten ?? []} onDone={() => { reload(); ladeKonten(); }} onClose={() => setOffen(false)} />
      )}
      <div className="toolbar"><Tabs tabs={[['alle', 'Alle Buchungen'], ['pruefen', `Zu prüfen (${ungeprueft?.length ?? 0})`], ...(props.imVerbund ? [] : [['ohne', ohne.titel] as ['ohne', string]])]} value={ansicht} onChange={setAnsicht} /></div>
      {ansicht === 'pruefen' && ungeprueft && <Pruefliste rows={ungeprueft} onChange={() => { reload(); ladeKonten(); }} />}
      {ansicht === 'ohne' && <OhneBeleg daten={ohne} onChange={reload} />}
      {ansicht === 'alle' && <>
      <div className="toolbar">
        <Zeitraum von={von} bis={bis} onChange={(a, b) => { setVon(a); setBis(b); }} />
        <input className="suche" aria-label="Buchungen durchsuchen" placeholder="Text, Beleg oder Konto suchen…" value={suche} onChange={(e) => setSuche(e.target.value)} />
        <span className="spacer" />
        <span className="hinweis klein">{rows?.length ?? 0} Buchungen</span>
      </div>
      <Tabelle zeilen={rows} leer="Keine Buchungen in diesem Zeitraum."
        zeilenProps={(b) => ({ className: b.gruppe ? 'split' : '', 'data-ziel': `buchung:${b.id}`, title: 'Rechtsklick für weitere Aktionen; Beleg hierher ziehen, um ihn zuzuordnen' })}
        spalten={[
          { id: 'datum', titel: 'Datum', sortWert: (b) => b.datum, wert: (b) => datum(b.datum) },
          { id: 'journal', titel: 'Beleg-Nr.', sortWert: (b) => b.journal_nr, wert: (b) => <span className="klein">{b.journal_nr}</span> },
          { id: 'beleg', titel: 'Beleg', sortWert: (b) => b.beleg, wert: (b) => (b.dok_id ? <L zu={{ dokument: b.dok_id, datei: b.dok_datei }} title="Beleg öffnen">{b.beleg || 'Beleg'}</L> : b.beleg) },
          { id: 'text', titel: 'Text', sortWert: (b) => b.text, wert: (b) => <>{b.text} {b.art === 'soll' && <span className="tag">Soll</span>}{b.zahlweg === 'konto' && <span className="tag" title={b.auszug_am ? `Auf dem Kontoauszug vom ${datum(b.auszug_am)}` : undefined}>Bank</span>}{b.zahlweg === 'hand' && !b.storniert && b.art !== 'storno' && <span className="tag" title="Noch auf keinem Kontoauszug gesehen">von Hand</span>}
            {b.storniert ? <span className="tag fehlertext">storniert</span> : null}{b.festgeschrieben ? <span className="tag" title="festgeschriebener Zeitraum"><Lock size={11} aria-label="festgeschrieben" /></span> : null}
            {b.pruefung === 'offen' && !b.storniert ? <span className="tag" title="Zählt schon; die Kontrolle unter „Zu prüfen“ steht noch aus">ungeprüft</span> : null}
            {b.geprueft_am ? <span className="tag" title={`Geprüft am ${new Date(b.geprueft_am).toLocaleDateString('de-DE')}${b.geprueft_name ? ` von ${b.geprueft_name}` : ''}`}><Check size={11} aria-label="geprüft" />{b.pruefung === 'selbst' ? ' selbst geprüft' : ''}</span> : null}
            {b.einheit_bez ? <span className="tag" title={b.einheit_id ? 'Kosten dieser Einheit' : 'Einheit aus Beleg oder Projekt'}>{b.einheit_bez}</span> : null}</> },
          { id: 'soll', titel: 'Soll', klasse: 'klein', sortWert: (b) => `${b.soll_nr} ${b.soll_bez}`, wert: (b) => <L zu={b.soll_vid ? { vertrag: b.soll_vid, typ: b.soll_vtyp } : { konto: b.soll_id }}>{b.soll_nr} {b.soll_bez}</L> },
          { id: 'haben', titel: 'Haben', klasse: 'klein', sortWert: (b) => `${b.haben_nr} ${b.haben_bez}`, wert: (b) => <L zu={b.haben_vid ? { vertrag: b.haben_vid, typ: b.haben_vtyp } : { konto: b.haben_id }}>{b.haben_nr} {b.haben_bez}</L> },
          { id: 'betrag', titel: 'Betrag', klasse: 'num', sortWert: (b) => b.betrag_ct, wert: (b) => betrag(b.betrag_ct) },
        ]}
        aktionen={(b) => <>
                {(b.soll_klasse === 'kosten' || b.haben_klasse === 'kosten') && !b.festgeschrieben && (
                  <button title="Die Kosten einer Einheit zuordnen: zählen dann voll für eine vermietete Einheit und nicht für die selbst genutzte" onClick={() => setZuordnen(b)}>Einheit</button>
                )}
                {!b.storniert && b.art !== 'storno' && (
                  <button title="Gegenbuchung mit heutigem Datum – die ursprüngliche Buchung bleibt sichtbar" onClick={async () => {
                    if (!await bestaetigen(`Mietshaus legt eine Gegenbuchung über ${betrag(b.betrag_ct)} € mit heutigem Datum an. Beide Buchungen bleiben sichtbar.\nZurücknehmen geht nicht: Ein Storno lässt sich nur durch eine neue Buchung ausgleichen.`, { titel: 'Buchung stornieren?', ja: 'Stornieren' })) return;
                    try { await call('buchungStornieren', b.id); } catch (e) { fehler(e); }
                    reload();
                    ladeKonten();
                  }}>Storno</button>
                )}
                {!b.festgeschrieben && (
                  <button title={b.gruppe ? 'Löscht die ganze Splitbuchung' : ''} onClick={async () => {
                    if (!await bestaetigen(b.gruppe ? 'Ganze Splitbuchung löschen?' : 'Buchung löschen?')) return;
                    try { await call('buchungLoeschen', b.id); } catch (e) { fehler(e); }
                    reload();
                    ladeKonten();
                  }}>Löschen</button>
                )}
</>} />
      </>}
      {zuordnen && <EinheitZuordnen buchung={zuordnen} einheiten={einheiten ?? []} onClose={() => { setZuordnen(null); reload(); }} />}
    </section>
  );
}

// Assigns a posting (with its split group) to a unit, or removes the assignment.
function EinheitZuordnen(props: { buchung: Row; einheiten: Row[]; onClose: () => void }) {
  const b = props.buchung;
  const [wahl, setWahl] = useState<number | ''>(b.einheit_id ?? '');
  const [meldung, setMeldung] = useState('');
  return (
    <Dialog titel="Kosten einer Einheit zuordnen" onClose={props.onClose} aktionen={
      <button className="primary" onClick={async () => { try { await call('buchungEinheitSetzen', b.id, wahl || null); props.onClose(); } catch (e) { setMeldung(fehlerText(e)); } }}>Übernehmen</button>}>
      <p>{datum(b.datum)} · {b.text} · {euro(b.betrag_ct)}{b.gruppe ? ' (ganze Splitbuchung)' : ''}</p>
      <label className="block">Betrifft Einheit
        <select value={wahl} onChange={(e) => setWahl(e.target.value ? Number(e.target.value) : '')}>
          <option value="">– das ganze Haus –</option>
          {props.einheiten.map((e) => <option key={e.id} value={e.id}>{e.bezeichnung}</option>)}
        </select>
      </label>
      <p className="klein hinweis">Kosten einer vermieteten Einheit (Renovierung, Reparatur) zählen für Steuer und Rendite voll, Kosten der selbst genutzten Wohnung nicht.
        Kosten des ganzen Hauses werden nach Fläche aufgeteilt. Die Einheit erscheint auch im Ertrag und beim Mieterwechsel der Einheit.</p>
      {meldung && <p className="fehler">{meldung}</p>}
    </Dialog>
  );
}

// Entry form for receipts, expenses (both with optional split) and free double-entry postings.
function Buchungsmaske(props: { objekt: Row; konten: Row[]; einheiten: Row[]; onDone: () => void; onClose: () => void }) {
  const geldStandard = props.konten.find((k) => k.klasse === 'geld')?.id ?? '';
  // A page like the contract page can pre-fill the form ("Zahlung buchen").
  const [vorlage] = useState<Row | null>(() => {
    try { const v = JSON.parse(sessionStorage.getItem('buchungVorlage') ?? 'null'); sessionStorage.removeItem('buchungVorlage'); return v; } catch { return null; }
  });
  const [art, setArt] = useState<Art>(vorlage?.art ?? 'einnahme');
  const [kopf, setKopf] = useState({ datum: heute(), beleg: '', text: vorlage?.text ?? '', geld_id: geldStandard as number | '', einheit_id: '' as number | '' });
  const [pos, setPos] = useState<Pos[]>([{ ...leerePos(), gegen_id: vorlage?.gegen_id ?? '' }]);
  const [meldung, setMeldung] = useState('');
  const [wahl, setWahl] = useState('');
  // The chosen template: its text follows the date as long as nobody changed it, its split applies to a total.
  const [werte, setWerte] = useState<Vorlagenwerte | null>(null);
  const [gesamt, setGesamt] = useState('');
  // While a booking is on its way the button stays locked: a second tap (slow connection) would book twice.
  const [laeuft, setLaeuft] = useState(false);

  const setP = (i: number, p: Partial<Pos>) => setPos(pos.map((x, j) => (j === i ? { ...x, ...p } : x)));
  function vorlageWaehlen(w: string, v: Vorlagenwerte | null) {
    setWahl(w);
    if (!v) { if (!w) { setWerte(null); setGesamt(''); } return; }
    setMeldung('');
    setWerte(v);
    setGesamt('');
    setArt(v.art);
    setPos(v.pos);
    setKopf({ ...kopf, text: zeitraumText(v.text, kopf.datum), geld_id: v.geld_id || geldStandard, einheit_id: v.einheit_id });
  }
  const datumSetzen = (d: string) => setKopf({ ...kopf, datum: d, text: werte && kopf.text === zeitraumText(werte.text, kopf.datum) ? zeitraumText(werte.text, d) : kopf.text });
  const aufteilbar = !!werte && pos.length > 1 && pos.length === werte.gewichte.length && werte.gewichte.some(Boolean);
  function gesamtSetzen(t: string) {
    setGesamt(t);
    const teile = verteilen(parseCent(t), werte!.gewichte);
    setPos(pos.map((p, i) => ({ ...p, betrag: teile[i] ? betrag(teile[i]) : '' })));
  }
  const summe = pos.reduce((s, p) => s + parseCent(p.betrag), 0);
  // Objects with a VAT-able letting can split input tax off expenses.
  const vst19 = props.konten.find((k) => k.klasse === 'steuer' && k.kategorie === 'vorsteuer19');
  const vst7 = props.konten.find((k) => k.klasse === 'steuer' && k.kategorie === 'vorsteuer7');
  const quote = props.objekt.vorsteuer_quote ?? 100;
  const vorsteuer = art === 'ausgabe' && vst19 ? pos.reduce((s, p) => s + (p.ust ? vorsteuerAnteil(parseCent(p.betrag), Number(p.ust), quote) : 0), 0) : 0;

  async function speichern() {
    if (laeuft) return;
    setLaeuft(true);
    try {
      if (art !== 'frei' && pos.some((p) => parseCent(p.betrag) && !p.gegen_id)) throw new Error(pos.some((p) => p.nurPerson && !p.gegen_id) ? 'Bitte den Mieter oder Eigentümer auswählen.' : 'Bitte ein Konto auswählen.');
      const positionen = pos.filter((p) => parseCent(p.betrag)).flatMap((p) => {
        const betrag_ct = parseCent(p.betrag);
        if (art === 'frei') return [{ soll_id: p.soll_id, haben_id: p.haben_id, betrag_ct, text: p.text || undefined }];
        if (art === 'einnahme') return [{ soll_id: kopf.geld_id, haben_id: p.gegen_id, betrag_ct, text: p.text || undefined }];
        // Expense with input tax: the deductible part goes to the input tax account, the rest to the cost account.
        const vst = p.ust && vst19 ? vorsteuerAnteil(betrag_ct, Number(p.ust), quote) : 0;
        const konto = p.ust === '7' ? vst7 ?? vst19 : vst19;
        return [
          { soll_id: p.gegen_id, haben_id: kopf.geld_id, betrag_ct: betrag_ct - vst, text: p.text || undefined },
          ...(vst ? [{ soll_id: konto!.id, haben_id: kopf.geld_id, betrag_ct: vst, text: `Vorsteuer ${p.ust} %${p.text ? ` – ${p.text}` : ''}` }] : []),
        ];
      });
      await call('buchen', { objekt_id: props.objekt.id, datum: kopf.datum, beleg: kopf.beleg, text: kopf.text, einheit_id: art === 'einnahme' ? null : kopf.einheit_id || null, positionen });
      setMeldung(`Gebucht: ${betrag(summe)} €`);
      setPos([leerePos()]);
      setWahl('');
      setWerte(null);
      setGesamt('');
      setKopf({ ...kopf, beleg: kopf.beleg && /\d+$/.test(kopf.beleg) ? kopf.beleg.replace(/\d+$/, (n) => String(Number(n) + 1).padStart(n.length, '0')) : '', text: '', einheit_id: '' });
      props.onDone();
    } catch (e) {
      setMeldung(fehlerText(e));
    } finally {
      setLaeuft(false);
    }
  }

  const gegenKlassen = art === 'einnahme' ? ['person', 'einnahme', 'geld', 'ruecklage', 'steuer'] : ['kosten', 'person', 'geld', 'ruecklage', 'steuer', 'darlehen'];

  return (
    <div className="panel">
      <div className="toolbar">
        <Tabs tabs={[['einnahme', 'Zahlungseingang'], ['ausgabe', 'Ausgabe / Rechnung'], ['frei', 'Umbuchung (Soll/Haben)']]} value={art} onChange={(a) => { setArt(a); setPos([leerePos()]); setWahl(''); setWerte(null); setGesamt(''); }} />
        <span className="spacer" />
        <button onClick={props.onClose}>Schließen</button>
      </div>
      <VorlagenWahl objekt={props.objekt} konten={props.konten} einheiten={props.einheiten} wahl={wahl} onWahl={vorlageWaehlen} aktuell={{ art, text: kopf.text, geld_id: kopf.geld_id, einheit_id: kopf.einheit_id, pos }} />
      {werte?.hinweis && <p className="hinweis">{werte.hinweis}</p>}
      <div className="maske">
        <label>Datum<input type="date" value={kopf.datum} onChange={(e) => datumSetzen(e.target.value)} /></label>
        <label>Beleg-Nr.<input value={kopf.beleg} onChange={(e) => setKopf({ ...kopf, beleg: e.target.value })} /></label>
        <label className="breit">Buchungstext<input value={kopf.text} onChange={(e) => setKopf({ ...kopf, text: e.target.value })} placeholder="z. B. Miete März, Rechnung Stadtwerke" /></label>
        {art !== 'frei' && (
          <label className="breit">{art === 'einnahme' ? 'Eingang auf Konto' : 'Bezahlt von Konto'}
            <KontoSelect konten={props.konten} klassen={['geld']} value={kopf.geld_id} onChange={(id) => setKopf({ ...kopf, geld_id: id })} />
          </label>
        )}
        {art !== 'einnahme' && props.einheiten.length > 0 && (
          <label className="breit" title="Kosten einer vermieteten Einheit zählen für Steuer und Rendite voll, Kosten der selbst genutzten Wohnung nicht; ohne Angabe gelten sie für das ganze Haus">Betrifft Einheit (optional)
            <select value={kopf.einheit_id} onChange={(e) => setKopf({ ...kopf, einheit_id: e.target.value ? Number(e.target.value) : '' })}>
              <option value="">– das ganze Haus –</option>
              {props.einheiten.map((e) => <option key={e.id} value={e.id}>{e.bezeichnung}</option>)}
            </select>
          </label>
        )}
        {aufteilbar && <label title="Verteilt den Betrag im gespeicherten Verhältnis auf die Zeilen; jede Zeile lässt sich danach ändern">Gesamtbetrag € (wird aufgeteilt)<input className="num" inputMode="decimal" value={gesamt} onChange={(e) => gesamtSetzen(e.target.value)} /></label>}
      </div>
      <table className="positionen">
        <thead>
          <tr>
            {art === 'frei' ? <><th>Soll (Zugang)</th><th>Haben (Abgang)</th></> : <th>{art === 'einnahme' ? 'Von (Mieter, Eigentümer, Einnahme)' : 'Für (Kostenart)'}</th>}
            <th>Text (optional)</th>{art === 'ausgabe' && vst19 && <th>darin USt</th>}<th className="num">Betrag € (brutto)</th><th />
          </tr>
        </thead>
        <tbody>
          {pos.map((p, i) => (
            <tr key={i}>
              {art === 'frei' ? (
                <>
                  <td><KontoSelect konten={props.konten} value={p.soll_id} onChange={(id) => setP(i, { soll_id: id })} /></td>
                  <td><KontoSelect konten={props.konten} value={p.haben_id} onChange={(id) => setP(i, { haben_id: id })} /></td>
                </>
              ) : (
                <td><KontoSelect konten={props.konten} klassen={p.nurPerson ? ['person'] : gegenKlassen} leer={p.nurPerson ? (props.objekt.art === 'weg' ? 'Eigentümer auswählen' : props.objekt.art === 'miete' ? 'Mieter auswählen' : 'Mieter oder Eigentümer auswählen') : undefined} value={p.gegen_id} onChange={(id) => setP(i, { gegen_id: id })} />
                  {art === 'einnahme' && p.gegen_id && <KontoHinweis konto={props.konten.find((k) => k.id === p.gegen_id)} betrag_ct={parseCent(p.betrag)} datum={kopf.datum} />}</td>
              )}
              <td><input value={p.text} onChange={(e) => setP(i, { text: e.target.value })} /></td>
              {art === 'ausgabe' && vst19 && (
                <td><select value={p.ust} onChange={(e) => setP(i, { ust: e.target.value as Pos['ust'] })}><option value="">keine</option><option value="19">19 %</option><option value="7">7 %</option></select></td>
              )}
              <td><input className="num" inputMode="decimal" value={p.betrag} onChange={(e) => setP(i, { betrag: e.target.value })} /></td>
              <td>{pos.length > 1 && <button onClick={() => setPos(pos.filter((_, j) => j !== i))}>×</button>}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={art === 'frei' ? 3 : art === 'ausgabe' && vst19 ? 3 : 2}><button onClick={() => setPos([...pos, leerePos()])}>+ Aufteilen (Splitbuchung)</button>
              {vorsteuer > 0 && <span className="klein hinweis"> · davon abziehbare Vorsteuer {betrag(vorsteuer)} €{quote < 100 ? ` (${quote} % der USt)` : ''}</span>}</td>
            <td className="num"><b>{betrag(summe)}</b></td><td />
          </tr>
        </tfoot>
      </table>
      <div className="buttons">
        {meldung && <span className="meldung">{meldung}</span>}
        <span className="spacer" />
        <button className="primary" disabled={!summe || laeuft} onClick={speichern}>{laeuft ? 'Wird gebucht …' : 'Buchen'}</button>
      </div>
    </div>
  );
}

// Rent and house money are charged to the contract account by the monthly charges; a payment booked straight to
// the income account would count twice and leave the tenant in arrears.
const ERTRAG_AUS_SOLL = ['miete', 'sonst', 'bk', 'bk_pauschale', 'hk', 'hausgeld', 'ruecklage'];

// Shows the selected account's state when a payment is entered: what is due, what remains after this payment.
function KontoHinweis(props: { konto: Row | undefined; betrag_ct: number; datum: string }) {
  const k = props.konto;
  const [s] = useLoad<Row | null>(() => (k?.klasse === 'person' ? call('kontoStatus', k.id, props.datum || heute()) : Promise.resolve(null)), [k?.id, props.datum]);
  if (k?.klasse === 'einnahme' && ERTRAG_AUS_SOLL.includes(k.kategorie))
    return <p className="klein fehlertext">Mieter- und Eigentümerzahlungen bitte auf das Personenkonto buchen: Die {k.kategorie === 'hausgeld' || k.kategorie === 'ruecklage' ? 'Hausgeldforderung' : 'Miete'} ist
      über die Sollstellung schon als Ertrag gebucht. Hier gebucht, zählt sie doppelt und beim Mieter bleibt ein Rückstand.</p>;
  if (!s) return null;
  const nachher = s.saldo_ct - props.betrag_ct;
  const naechste = s.naechste ? `nächste Fälligkeit ${datum(s.naechste.datum)}: ${euro(s.naechste.betrag_ct)}` : '';
  return (
    <p className="klein hinweis">
      {s.beginn > (props.datum || heute()) ? `Vertrag beginnt am ${datum(s.beginn)} – noch nichts fällig. `
        : s.saldo_ct > 0 ? `Fällig und offen: ${euro(s.saldo_ct)}${s.offene_monate.length ? ` (${s.offene_monate.join(', ')})` : ''}. `
          : s.guthaben_ct > 0 ? `Nichts offen, Guthaben ${euro(s.guthaben_ct)}. ` : 'Nichts offen. '}
      {props.betrag_ct > 0 && (nachher > 0 ? <>Nach dieser Zahlung bleiben <b className="negativ">{euro(nachher)}</b> offen. </>
        : nachher < 0 ? <>Nach dieser Zahlung: Guthaben <b>{euro(-nachher)}</b>{s.naechste ? ', wird mit der nächsten Forderung verrechnet' : ''}. </>
          : <>Nach dieser Zahlung ist das Konto ausgeglichen. </>)}
      {naechste && <>{naechste.charAt(0).toUpperCase() + naechste.slice(1)}.</>}
    </p>
  );
}

