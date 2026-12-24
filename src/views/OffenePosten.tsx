import { useState } from 'react';
import { anrede, call, datum, euro, fehler, fehlerText, heute, parseCent, personName, type Modus, type Row } from '../api';
import { useLoad } from '../useLoad';
import { Betrag, Dialog } from '../ui';
import { absaetze, absenderAus, alsPdf, alsPdfAblegen, brief, esc, tabelle, empfaengerVon, zahlungsAbsender } from '../dokument';
import { L } from '../navi';
import { girocode } from '../girocode';
import { alsEuro, mahngebuehren, STUFEN } from '../mahnung';
import { bestaetigen } from '../frage';
import { bankAlt, bankText } from './Monatskarte';

// Dunning work list: where each account with arrears stands.
const GRUPPEN: [string, string, string][] = [
  ['mahnen', 'Jetzt mahnen', 'rot'], ['frist', 'Frist läuft', 'gelb'], ['ratenplan', 'Ratenplan', 'akzent'],
  ['zahlungsziel', 'Zahlungsziel verschoben', 'akzent'], ['zurueckgestellt', 'Zurückgestellt', ''], ['anwalt', 'Beim Anwalt', ''],
];
const GRUPPE_CHIP = Object.fromEntries(GRUPPEN.map(([g, , c]) => [g, c]));
const plusTage = (iso: string, n: number) => {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// The day a claim lapses at the earliest: past or this year from October on it stands out, also without the colour.
function Verjaehrung(props: { am?: string; stichtag: string }) {
  const { am, stichtag } = props;
  if (!am) return null;
  if (am < stichtag) return <span className="chip rot" title="Früheste Verjährung vorbei – prüfen, ob die Frist gehemmt war oder neu begonnen hat">{datum(am)} vorbei</span>;
  return am.slice(0, 4) === stichtag.slice(0, 4) && stichtag.slice(5, 7) >= '10' ? <span className="chip gelb">{datum(am)} bald</span> : <>{datum(am)}</>;
}

// For one account: the earliest day already past and the next one to come – the past one must not hide what lapses soon.
const verjaehrungsTage = (offen: Row[], stichtag: string): string[] => {
  const tage: string[] = offen.map((o) => o.verjaehrt_am).filter(Boolean).sort();
  return [tage.find((d) => d < stichtag), tage.find((d) => d >= stichtag)].filter((d): d is string => !!d);
};

const ZWEI_MIETEN = 'Kann für eine fristlose Kündigung reichen (§ 543 Abs. 2 Nr. 3 BGB) – vorher rechtlich prüfen lassen.';

export function OffenePosten(props: { objekt: Row; modus: Modus; haeuser: number }) {
  // One list and one run over all houses of this area, or only the chosen one.
  const [alle, setAlle] = useState(false);
  const [stichtag, setStichtag] = useState(heute());
  const [rows, reload] = useLoad<Row[]>(async () => {
    if (alle) return call('offenePostenAlle', props.modus, stichtag);
    const [liste, bank] = await Promise.all([call<Row[]>('offenePosten', props.objekt.id, stichtag, props.modus), call('bankStand', props.objekt.id, stichtag)]);
    return liste.map((r) => ({ ...r, objekt: { ...props.objekt, bank } }));
  }, [props.objekt.id, stichtag, props.modus, alle]);
  const [detail, setDetail] = useState<Row | null>(null);
  const [mahnen, setMahnen] = useState<Row[] | null>(null);
  const [minVerzug, setMinVerzug] = useState(14);
  const [gruppe, setGruppe] = useState<string | null>(null);
  const [status, setStatus] = useState<Row | null>(null);

  const rueckstand = (rows ?? []).filter((r) => r.summe_ct > 0);
  const guthaben = (rows ?? []).filter((r) => r.summe_ct < 0);
  // Only accounts due for a reminder go into the run: not with the lawyer, set aside, on a plan or within the last deadline.
  const faellig = rueckstand.filter((r) => r.vorrat?.gruppe === 'mahnen' && r.offen.some((o: Row) => o.verzug >= minVerzug));
  const zahl = (g: string) => rueckstand.filter((r) => r.vorrat?.gruppe === g).length;
  const sichtbar = gruppe ? rueckstand.filter((r) => r.vorrat?.gruppe === gruppe) : rueckstand;

  return (
    <section>
      <div className="toolbar">
        <h1>Offene Posten & Mahnwesen</h1>
        <span className="spacer" />
        {props.haeuser > 1 && <label className="check"><input type="checkbox" checked={alle} onChange={(e) => { setAlle(e.target.checked); setGruppe(null); }} /> Alle Häuser</label>}
        <label>Stichtag <input type="date" value={stichtag} onChange={(e) => setStichtag(e.target.value)} /></label>
      </div>
      <div className="kacheln">
        <div className="kachel"><div className="wert">{euro(rueckstand.reduce((s, r) => s + r.summe_ct, 0))}</div><div className="label">Rückstände ({rueckstand.length})</div></div>
        <div className="kachel"><div className="wert">{euro(-guthaben.reduce((s, r) => s + r.summe_ct, 0) || 0)}</div><div className="label">Guthaben / Überzahlungen ({guthaben.length})</div></div>
      </div>
      <div className="toolbar">
        <h3>Rückstände</h3>
        <span className="spacer" />
        <label>Mahnen ab <input className="kurz num" type="number" value={minVerzug} onChange={(e) => setMinVerzug(Number(e.target.value))} /> Tagen Verzug</label>
        <button className="primary" disabled={!faellig.length} onClick={() => setMahnen(faellig)}>Mahnlauf ({faellig.length})</button>
      </div>
      {rueckstand.length > 0 && (
        <div className="chips vorrat" role="group" aria-label="Arbeitsvorrat">
          <button className={`chip ${gruppe === null ? 'akzent' : ''}`} aria-pressed={gruppe === null} onClick={() => setGruppe(null)}>Alle ({rueckstand.length})</button>
          {GRUPPEN.filter(([g]) => zahl(g)).map(([g, label]) => (
            <button key={g} className={`chip ${gruppe === g ? 'akzent' : ''}`} aria-pressed={gruppe === g} onClick={() => setGruppe(gruppe === g ? null : g)}>{label} ({zahl(g)})</button>
          ))}
        </div>
      )}
      <div className="scroll-x"><table className="op-tabelle">
        <thead><tr>{alle && <th>Haus</th>}<th>Konto</th><th>Name</th><th>Offene Monate</th><th className="num">Ältester Verzug</th><th>Verjährt am</th><th>Letzte Mahnung</th><th>Stand</th><th className="num">Rückstand</th><th /></tr></thead>
        <tbody>
          {sichtbar.map((r) => (
            <tr key={r.konto.id} onDoubleClick={() => setDetail(r)} data-ziel={r.konto.vertrag_id ? `vertrag:${r.konto.vertrag_typ}:${r.konto.vertrag_id}` : `konto:${r.konto.id}`}>
              {alle && <td>{r.objekt.bezeichnung}</td>}
              <td className="num"><L zu={{ konto: r.konto.id }}>{r.konto.nr}</L></td>
              <td>{r.konto.vertrag_id ? <L zu={{ vertrag: r.konto.vertrag_id, typ: r.konto.vertrag_typ }}>{r.konto.bezeichnung}</L> : r.konto.bezeichnung}</td>
              <td className="klein">{r.offen.map((o: Row) => (o.monat ? `${o.monat.slice(5)}/${o.monat.slice(2, 4)}${o.status === 'teilweise bezahlt' ? ' (teilw.)' : ''}` : o.text)).join(', ')}</td>
              <td className="num">{Math.max(0, ...r.offen.map((o: Row) => o.verzug))} Tage</td>
              <td>{verjaehrungsTage(r.offen, stichtag).map((am) => <div key={am}><Verjaehrung am={am} stichtag={stichtag} /></div>)}</td>
              <td>{r.konto.mahnstufe == null ? '–' : r.konto.mahn_dokument_id
                ? <L zu={{ dokument: r.konto.mahn_dokument_id }}>{STUFEN[Math.min(r.konto.mahnstufe, 3)]} am {datum(r.konto.letzte_mahnung)}</L>
                : `${STUFEN[Math.min(r.konto.mahnstufe, 3)]} am ${datum(r.konto.letzte_mahnung)}`}</td>
              <td><span className={`chip ${GRUPPE_CHIP[r.vorrat?.gruppe] ?? ''}`} title={r.konto.mahn_notiz ?? undefined}>{r.vorrat?.text}</span>
                {r.zwei_mieten && <div className="klein fehlertext" title={ZWEI_MIETEN}>zwei Monatsmieten offen</div>}</td>
              <td className="num"><b>{euro(r.summe_ct)}</b></td>
              <td className="aktionen">
                <button onClick={() => setDetail(r)}>Details</button>
                <button onClick={() => setStatus(r)}>Stand ändern</button>
                <button onClick={() => setMahnen([r])}>Mahnen</button>
              </td>
            </tr>
          ))}
          {!rueckstand.length && <tr><td colSpan={alle ? 10 : 9} className="hinweis">Keine Rückstände.</td></tr>}
        </tbody>
      </table></div>
      {guthaben.length > 0 && (
        <>
          <h3>Guthaben</h3>
          <table>
            <thead><tr><th>Konto</th><th>Name</th><th className="num">Guthaben</th></tr></thead>
            <tbody>
              {guthaben.map((r) => (
                <tr key={r.konto.id}><td className="num"><L zu={{ konto: r.konto.id }}>{r.konto.nr}</L></td>
                  <td>{r.konto.vertrag_id ? <L zu={{ vertrag: r.konto.vertrag_id, typ: r.konto.vertrag_typ }}>{r.konto.bezeichnung}</L> : r.konto.bezeichnung}</td><td className="num">{euro(-r.summe_ct)}</td></tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {detail && (
        <Dialog titel={`Offene Posten ${detail.konto.bezeichnung}`} onClose={() => setDetail(null)} breit
          aktionen={detail.konto.vertrag_id ? <L zu={{ vertrag: detail.konto.vertrag_id, typ: detail.konto.vertrag_typ }} className="weiter">Vertrag öffnen →</L> : undefined}>
          <table>
            <thead><tr><th>Fällig am</th><th>Forderung</th><th className="num">Soll</th><th className="num">bezahlt</th><th className="num">offen</th><th>Status</th><th className="num">Verzug</th><th>Verjährt am</th></tr></thead>
            <tbody>
              {detail.offen.map((o: Row) => (
                <tr key={o.id}>
                  <td>{datum(o.datum)}</td>
                  <td>{o.text}{o.teile?.length > 1 && <div className="klein hinweis">{o.teile.map((t: Row) => `${t.text.replace(/\s\d{2}\/\d{4}.*$/, '')} ${euro(t.betrag_ct)}`).join(' · ')}</div>}</td>
                  <td className="num">{euro(o.soll_ct)}</td><td className="num">{o.bezahlt_ct ? euro(o.bezahlt_ct) : '–'}</td>
                  <td className="num"><b>{euro(o.offen_ct)}</b></td>
                  <td><span className={`tag ${o.status === 'nicht bezahlt' ? 'fehlertext' : ''}`}>{o.status}</span></td>
                  <td className="num">{o.verzug ? `${o.verzug} T.` : 'heute fällig'}</td>
                  <td><Verjaehrung am={o.verjaehrt_am} stichtag={stichtag} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={4}>Summe {detail.guthaben_ct > 0 ? `(abzgl. ${euro(detail.guthaben_ct)} Guthaben)` : ''}</td><td className="num"><Betrag ct={detail.summe_ct} fett /></td><td colSpan={3} /></tr></tfoot>
          </table>
          {detail.zwei_mieten && <p className="hinweisbox">Mietrückstand {euro(detail.zwei_mieten.ct)}, das sind {detail.zwei_mieten.monatsmieten.toFixed(1).replace('.', ',')} Monatsmieten. {ZWEI_MIETEN}</p>}
          {detail.konto.mahnung_id && <p><button className="link klein" onClick={async () => { if (await zuruecknehmen(detail.konto.id, detail.konto.mahnung_id, `${STUFEN[Math.min(detail.konto.mahnstufe, 3)]} vom ${datum(detail.konto.letzte_mahnung)}`)) { setDetail(null); reload(); } }}>Letzte Mahnung zurücknehmen…</button></p>}
          <p className="klein hinweis">Zahlungen werden immer auf den ältesten offenen Monat angerechnet. „Teilweise bezahlt“ heißt: Für diesen Monat ist ein Teil eingegangen, der Rest fehlt.</p>
          <p className="klein hinweis">„Verjährt am“ ist der früheste mögliche Tag: drei Jahre ab dem Ende des Jahres der Fälligkeit (§§ 195, 199 BGB). Eine Mahnung hält die Frist nicht an. Klage und zugestellter Mahnbescheid hemmen sie (§ 204 BGB), eine Rate oder ein anderes Anerkenntnis lässt sie neu beginnen (§ 212 BGB). Gerichtlich festgestellte Forderungen verjähren erst nach 30 Jahren (§ 197 BGB). Das alles berücksichtigt die Anzeige nicht.</p>
        </Dialog>
      )}
      {mahnen && <Mahnlauf faelle={mahnen} stichtag={stichtag} onClose={() => { setMahnen(null); reload(); }} />}
      {status && <MahnStatus fall={status} onClose={() => { setStatus(null); reload(); }} />}
    </section>
  );
}

// A reminder made by mistake or never sent: its fee is cancelled, its letter goes to the bin.
async function zuruecknehmen(kontoId: number, id: number, was: string): Promise<boolean> {
  if (!await bestaetigen(`${was} zurücknehmen? Eine Mahngebühr wird storniert, das Schreiben kommt in den Papierkorb.`, { ja: 'Zurücknehmen' })) return false;
  try { await call('mahnungZuruecknehmen', kontoId, id); return true; } catch (e) { fehler(e); return false; }
}

type Ergebnis = { konto_id: number; mahnung_id: number; dokument_id: number; name: string; stufe: number; html: string };

function Mahnlauf(props: { faelle: Row[]; stichtag: string; onClose: () => void }) {
  const [einst] = useLoad<Row>(() => call('einstellungen'), []);
  const [auswahl, setAuswahl] = useState<Record<number, { an: boolean; stufe: number }>>(() =>
    Object.fromEntries(props.faelle.map((f) => [f.konto.id, { an: true, stufe: Math.min((f.konto.mahnstufe_offen ?? -1) + 1, 3) }])));
  const [eigeneGebuehr, setGebuehr] = useState<string[] | null>(null);
  const gebuehr = eigeneGebuehr ?? mahngebuehren(einst).map(alsEuro);
  const [ergebnis, setErgebnis] = useState<Ergebnis[] | null>(null);
  const [fehlschlag, setFehlschlag] = useState('');
  const [stand, setStand] = useState('');
  const [fristTage, setFristTage] = useState(10);
  // Default interest (§ 288 BGB) shown in the letter; claimed, not booked – interest received is income from capital.
  const [zinsenAn, setZinsenAn] = useState(true);
  const [laeuft, setLaeuft] = useState(false);

  async function erstellen() {
    if (!einst) return;
    setLaeuft(true);
    const absender = absenderAus(einst);
    const frist = plusTage(heute(), fristTage);
    const fertig: Ergebnis[] = [];
    const faelle = props.faelle.filter((f) => auswahl[f.konto.id]?.an);
    for (const f of faelle) try {
      const a = auswahl[f.konto.id];
      const objekt: Row = f.objekt;
      setStand(`${fertig.length + 1} von ${faelle.length} …`);
      const geb = parseCent(gebuehr[a.stufe]);
      const an = await empfaengerVon(f.person);
      const zins = zinsenAn && a.stufe >= 1 ? f.zinsen : null;
      const zinsVon = (id: number) => zins?.posten.find((p: Row) => p.id === id);
      const zinsen = zins?.summe_ct ?? 0;
      const posten = zins && zinsen > 0
        ? tabelle(['Fällig am', 'Forderung', '#roffen', 'Zinsen ab', '#rZinsen'],
          f.offen.map((o: Row) => [datum(o.datum), esc(o.text), `#r${euro(o.offen_ct)}`, zinsVon(o.id)?.ct ? datum(zinsVon(o.id).ab) : '–', `#r${zinsVon(o.id)?.ct ? euro(zinsVon(o.id).ct) : '–'}`]),
          { summe: ['', f.guthaben_ct > 0 ? `Summe abzüglich Guthaben ${euro(f.guthaben_ct)}` : 'Summe', `#r${euro(f.summe_ct)}`, '', `#r${euro(zinsen)}`] })
        : tabelle(['Fällig am', 'Forderung', '#rSoll', '#rgezahlt', '#roffen'],
          f.offen.map((o: Row) => [datum(o.datum), esc(o.text), `#r${euro(o.soll_ct)}`, `#r${o.bezahlt_ct ? euro(o.bezahlt_ct) : '–'}`, `#r${euro(o.offen_ct)}`]),
          { summe: ['', f.guthaben_ct > 0 ? `Summe abzüglich Guthaben ${euro(f.guthaben_ct)}` : 'Summe offener Forderungen', '', '', `#r${euro(f.summe_ct)}`] });
      const text = [
        a.stufe === 0
          ? 'sicher ist es Ihrer Aufmerksamkeit entgangen: Auf Ihrem Konto sind folgende Beträge noch offen.'
          : f.konto.mahnstufe_offen != null ? 'trotz unserer bisherigen Erinnerung sind auf Ihrem Konto folgende Beträge weiterhin offen.'
            : 'auf Ihrem Konto sind folgende fällige Beträge noch offen.',
      ];
      const nach = [
        geb ? `Für dieses Schreiben berechnen wir eine Gebühr von ${euro(geb)}.` : '',
        zinsen > 0 ? `Für die Zeit des Verzugs berechnen wir Verzugszinsen in Höhe von ${zins.aufschlag} Prozentpunkten über dem jeweiligen Basiszinssatz auf den jeweils offenen Betrag (§ 288 Abs. ${zins.gewerbe ? 2 : 1} BGB), bis heute ${euro(zinsen)}.${zins.gewerbe ? ' Daneben steht uns je Forderung eine Pauschale von 40 € zu (§ 288 Abs. 5 BGB).' : ''}` : '',
        `Bitte überweisen Sie den Gesamtbetrag von ${euro(f.summe_ct + geb + zinsen)} bis spätestens ${datum(frist)} auf das unten genannte Konto` +
          (objekt.iban ? ` (IBAN ${objekt.iban})` : '') + '.',
        a.stufe >= 3 ? 'Sollte der Betrag bis dahin nicht eingehen, werden wir ohne weitere Ankündigung rechtliche Schritte einleiten.' : '',
        'Sollten Sie die Zahlung inzwischen geleistet haben, betrachten Sie dieses Schreiben bitte als gegenstandslos.',
      ].filter(Boolean).join('\n\n');
      // Payee as in every letter that asks for money of a house (F-038): its account and the account holder – for a WEG
      // with its own account the community, not the manager, so the bank's verification of payee finds a match.
      const zahlAn = zahlungsAbsender(einst, objekt);
      const qr = girocode(zahlAn, f.summe_ct + geb + zinsen, `Konto ${f.konto.nr} ${STUFEN[a.stufe]} ${objekt.bezeichnung}`);
      const html = brief({
        absender: zahlAn,
        empfaenger: an,
        betreff: `${STUFEN[a.stufe]} – ${objekt.bezeichnung}`,
        info: [['Objekt', objekt.bezeichnung], ['Konto', String(f.konto.nr)]],
        inhalt: `<p>${esc(anrede(an))}</p>${absaetze(text.join('\n\n'))}${posten}${absaetze(nach)}${qr}<p class="unterschrift">Mit freundlichen Grüßen<br><br>${esc(absender.name)}</p>`,
      });
      // First the letter in the archive, then the reminder with its fee: without a letter nothing is recorded.
      const name = f.person ? personName(f.person) : f.konto.bezeichnung;
      const titel = `${STUFEN[a.stufe]} ${name} ${datum(heute())}`;
      const dok = await alsPdfAblegen([html], titel, { objekt_id: objekt.id, einheit_id: f.person?.einheit_id ?? null, person_id: f.person?.person_id ?? null, typ: 'Mahnung', titel, datum: heute() });
      try {
        const id = await call<number>('mahnen', { konto_id: f.konto.id, stufe: a.stufe, gebuehr_ct: geb, frist, datum: heute(), offen_ct: f.summe_ct, dokument_id: dok.id });
        fertig.push({ konto_id: f.konto.id, mahnung_id: id, dokument_id: dok.id, name, stufe: a.stufe, html });
      } catch (e) {
        await call('dokumentLoeschen', [dok.id]).catch(() => undefined);
        throw e;
      }
    } catch (e) {
      setFehlschlag(`Bei ${f.person ? personName(f.person) : f.konto.bezeichnung} hat es nicht geklappt: ${fehlerText(e)} Für dieses Konto und alle danach wurde nichts gemahnt.`);
      break;
    }
    setErgebnis(fertig);
    setLaeuft(false);
  }

  if (ergebnis) return (
    <Dialog titel={fehlschlag ? 'Mahnlauf abgebrochen' : 'Mahnlauf fertig'} onClose={props.onClose} breit aktionen={ergebnis.length > 0 &&
      <button className="primary" onClick={() => alsPdf(ergebnis.map((x) => x.html), `Mahnungen ${heute()}`)}>Alle drucken (PDF)</button>}>
      {fehlschlag && <p className="fehler">{fehlschlag}</p>}
      {ergebnis.length > 0 && <p>{ergebnis.length === 1 ? '1 Schreiben ist' : `${ergebnis.length} Schreiben sind`} erstellt, vermerkt und beim Mieter oder Eigentümer im Archiv abgelegt. Versendet wird nichts automatisch.</p>}
      <ul className="liste">{ergebnis.map((x) => (
        <li key={x.mahnung_id}><span><L zu={{ dokument: x.dokument_id }}>{STUFEN[x.stufe]} – {x.name}</L></span>
          <button className="link klein" onClick={async () => { if (await zuruecknehmen(x.konto_id, x.mahnung_id, `${STUFEN[x.stufe]} für ${x.name}`)) setErgebnis(ergebnis.filter((y) => y !== x)); }}>Zurücknehmen</button></li>
      ))}</ul>
    </Dialog>
  );
  const falsch = gebuehr.some((g) => !/^\d{1,3}([.,]\d{1,2})?$/.test(g.trim()));
  const banken = [...new Map(props.faelle.map((f) => [f.objekt.id, f.objekt])).values()];
  const alt = banken.filter((o) => bankAlt(o.bank));

  return (
    <Dialog titel="Mahnlauf" onClose={props.onClose} breit aktionen={
      <><span className="hinweis">{laeuft && stand}</span><button className="primary" disabled={laeuft || !einst || falsch || !props.faelle.some((f) => auswahl[f.konto.id]?.an)} onClick={erstellen}>Mahnungen erstellen und ablegen</button></>}>
      {alt.length > 0 && <p className="hinweisbox">Bankumsätze {alt.map((o) => `${banken.length > 1 ? `${o.bezeichnung}: ` : ''}${bankText(o.bank)}`).join(' · ')}. Wer seitdem gezahlt hat, steht hier noch als säumig – lies am besten zuerst den aktuellen Kontoauszug ein.</p>}
      {!alt.length && <p className="klein hinweis">Bankumsätze sind aktuell: {banken.map((o) => `${banken.length > 1 ? `${o.bezeichnung} ` : ''}${bankText(o.bank)}`).join(' · ')}.</p>}
      <p className="hinweis klein">Die Stufe steigt gegenüber der letzten Mahnung; sind deren Beträge bezahlt, beginnt sie von vorn. Mahngebühren werden dem Konto als Forderung belastet.</p>
      <div className="maske">
        {STUFEN.map((s, i) => (
          <label key={s}>Gebühr {s} (€)<input className="num" value={gebuehr[i]} onChange={(e) => setGebuehr(gebuehr.map((g, j) => (j === i ? e.target.value : g)))} /></label>
        ))}
        <label>Zahlungsfrist (Tage)<input className="num" type="number" value={fristTage} onChange={(e) => setFristTage(Number(e.target.value))} /></label>
        <label className="check breit"><input type="checkbox" checked={zinsenAn} onChange={(e) => setZinsenAn(e.target.checked)} /> Verzugszinsen ausweisen (ab der 1. Mahnung; 5 Prozentpunkte über dem Basiszinssatz, bei Gewerbe 9)</label>
      </div>
      {props.faelle.some((f) => f.zinsen?.fehlt_basiszins) && <p className="fehler">Für das laufende Halbjahr ist noch kein Basiszinssatz hinterlegt – bitte unter Einstellungen → Buchhaltung eintragen (Bundesbank).</p>}
      <table>
        <thead><tr><th /><th>Name</th>{banken.length > 1 && <th>Haus</th>}<th className="num">Rückstand</th><th className="num">Zinsen bis heute</th><th>Stufe</th></tr></thead>
        <tbody>
          {props.faelle.map((f) => {
            const a = auswahl[f.konto.id];
            return (
              <tr key={f.konto.id}>
                <td><input type="checkbox" checked={a.an} onChange={(e) => setAuswahl({ ...auswahl, [f.konto.id]: { ...a, an: e.target.checked } })} /></td>
                <td>{f.person ? personName(f.person) : f.konto.bezeichnung}</td>
                {banken.length > 1 && <td>{f.objekt.bezeichnung}</td>}
                <td className="num">{euro(f.summe_ct)}</td>
                <td className="num">{f.zinsen?.summe_ct ? euro(f.zinsen.summe_ct) : '–'}</td>
                <td>
                  <select value={a.stufe} onChange={(e) => setAuswahl({ ...auswahl, [f.konto.id]: { ...a, stufe: Number(e.target.value) } })}>
                    {STUFEN.map((s, i) => <option key={s} value={i}>{s}</option>)}
                  </select>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Dialog>
  );
}

// Sets where an account stands: with the lawyer, set aside until a day, or a later payment date agreed with the tenant.
function MahnStatus(props: { fall: Row; onClose: () => void }) {
  const k = props.fall.konto;
  const [status, setStatus] = useState<string>(k.mahn_status ?? '');
  const [bis, setBis] = useState<string>(k.mahn_bis ?? plusTage(heute(), 30));
  const [notiz, setNotiz] = useState<string>(k.mahn_notiz ?? '');
  const [fehler, setFehler] = useState('');
  const speichern = async () => {
    try { await call('mahnStatusSetzen', k.id, { status: status || null, bis: status && status !== 'anwalt' ? bis : null, notiz: notiz || null }); props.onClose(); }
    catch (e) { setFehler((e as Error).message); }
  };
  return (
    <Dialog titel={`Stand im Mahnwesen – ${k.bezeichnung}`} onClose={props.onClose} aktionen={<button className="primary" onClick={speichern}>Speichern</button>}>
      <div className="maske">
        <label>Stand
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">normal mahnen</option>
            <option value="zahlungsziel">Zahlungsziel verschieben</option>
            <option value="zurueckgestellt">Zurückstellen</option>
            <option value="anwalt">Beim Anwalt</option>
          </select>
        </label>
        {status && status !== 'anwalt' && <label>bis<input type="date" value={bis} onChange={(e) => setBis(e.target.value)} /></label>}
        {status && <label className="breit">Notiz<input value={notiz} onChange={(e) => setNotiz(e.target.value)} placeholder={status === 'anwalt' ? 'z. B. Kanzlei, Aktenzeichen' : 'z. B. Zusage per Telefon am …'} /></label>}
      </div>
      <p className="hinweis klein">{status === 'anwalt' ? 'Das Konto bleibt aus dem Mahnlauf und aus den Hinweisen im Cockpit, bis du den Stand wieder auf „normal mahnen“ setzt.'
        : status ? 'Bis zu diesem Tag wird nicht gemahnt und das Cockpit meldet den Rückstand nicht; danach erscheint das Konto wieder unter „Jetzt mahnen“. Verzugszinsen laufen trotzdem.'
          : 'Das Konto kommt in den nächsten Mahnlauf, sobald die Frist der letzten Mahnung abgelaufen ist.'}</p>
      {fehler && <p className="fehler">{fehler}</p>}
    </Dialog>
  );
}
