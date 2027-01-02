// Document inbox, archive with full-text search and the invoice overview.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { betrag, call, datum, diesesJahr, euro, fehler, heute, parseCent, personName, zahl, type Row, objekteDerWelt } from '../api';
import { Merkfeld, werteArt } from '../Merkfeld';
import { useLoad } from '../useLoad';
import { useStueckweise } from '../stueckweise';
import { Dialog, Fenster, FensterTitel, KontoSelect, Leer } from '../ui';
import { L, useNavi } from '../navi';
import { WELT_NAME, type Welt } from '../welt';
import { istGebucht, rechnungenUeberweisen, zahlText } from '../ueberweisen';
import { bestaetigen, hinweis } from '../frage';
import { emailSchreiben } from '../Mail';
import { BelegFoto } from '../Foto';
import { OrdnerKnopf } from '../Hochladen';
import { seitenBearbeiten, seitenTauglich } from '../Seiten';
import { SYMBOL } from '../icons';
import { Arbeitskorb } from '../Arbeitskorb';
import { Bild } from '../Symbol';
import { dokUrl, istBild, Original } from '../Original';
import type { Fundstelle } from '../fundstelle';
import { NeuLesen } from './NeuLesen';
import { SichereAblegen } from './SichereAblegen';
import { Schritte } from './Schritte';
import { belegDaten, belegWerte, BetraegeUndPositionen, Rechnungssteller, type BelegWerte } from './Beleg';
import { Kette, postKette } from '../Ablauf';

const RECHNUNGSARTEN = ['Rechnung', 'Gutschrift', 'Mahnung', 'Angebot'];

// Into the recycle bin (30 days); a document behind a posting is asked about first (records are kept for 10 years).
export async function inPapierkorb(docs: Row[]) {
  const gebucht = docs.filter((x) => x.buchung_id);
  if (gebucht.length && !await bestaetigen(`${gebucht.length === 1 ? 'Dieser Beleg gehört' : `${gebucht.length} Belege gehören`} zu einer Buchung. `
    + 'Buchungsbelege sind 8 Jahre aufzubewahren (ab Jahresende); die Buchung selbst bleibt, und gebuchte Belege löscht der Papierkorb nie von selbst. Trotzdem in den Papierkorb legen?', { ja: 'In den Papierkorb' })) return false;
  await window.hv.dokumentLoeschen(docs.map((x) => x.id));
  // Counters elsewhere (inbox badge in the sidebar) follow.
  window.dispatchEvent(new Event('hv-daten'));
  return true;
}

export { dokUrl };

// Readable view of an e-invoice (XRechnung has no visual layout of its own).
export function ERechnungAnsicht(props: { e: Row }) {
  const e = props.e;
  const partei = (p: Row | null, titel: string) => p && (
    <div><div className="eyebrow">{titel}</div><b>{p.name}</b><div className="klein">{[p.strasse, [p.plz, p.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ')}</div>
      {(p.ust_id || p.steuernr) && <div className="klein hinweis">{p.ust_id ? `USt-IdNr. ${p.ust_id}` : `St.-Nr. ${p.steuernr}`}</div>}</div>
  );
  return (
    <div className="erechnung">
      <div className="kopf"><h2>{e.gutschrift ? 'Gutschrift' : 'Rechnung'} {e.nummer}</h2><span className="chip akzent">E-Rechnung {e.syntax}</span></div>
      <div className="parteien">{partei(e.verkaeufer, 'Rechnungssteller')}{partei(e.kaeufer, 'Rechnungsempfänger')}</div>
      <div className="fakten">
        <div className="fakt"><span>Rechnungsdatum</span><b>{datum(e.datum)}</b></div>
        {e.faellig && <div className="fakt"><span>Fällig am</span><b>{datum(e.faellig)}</b></div>}
        {(e.leistung_von || e.lieferdatum) && <div className="fakt"><span>Leistung</span><b>{e.leistung_von ? `${datum(e.leistung_von)} – ${datum(e.leistung_bis)}` : datum(e.lieferdatum)}</b></div>}
        {e.kaeufer_referenz && <div className="fakt"><span>Ihre Referenz</span><b>{e.kaeufer_referenz}</b></div>}
      </div>
      <div className="positionen-liste">
        {(e.zeilen ?? []).map((z: Row, i: number) => {
          const einheit = z.einheit === 'HUR' ? 'Std.' : z.einheit === 'C62' || z.einheit === 'H87' ? 'Stk.' : z.einheit === 'MON' ? 'Mon.' : z.einheit ?? '';
          return (
            <div key={i} className="pos">
              <div>{z.text}</div>
              <div className="pos-zahlen"><span>{[[z.menge != null && `${zahl(z.menge)} ${einheit}`.trim(), z.preis_ct != null && `× ${euro(z.preis_ct)}`].filter(Boolean).join(' '), z.satz != null && `${zahl(z.satz)} % USt`].filter(Boolean).join(' · ')}</span><b>{euro(z.netto_ct)}</b></div>
            </div>
          );
        })}
        <div className="summe"><span>Netto</span><b>{euro(e.netto_ct)}</b></div>
        {(e.steuer ?? []).map((t: Row, i: number) => <div key={i} className="summe"><span>Umsatzsteuer {zahl(t.satz)} % auf {euro(t.basis_ct)}</span><b>{euro(t.steuer_ct)}</b></div>)}
        <div className="summe gesamt"><span>Zu zahlen</span><b>{euro(e.zahlbetrag_ct)}</b></div>
      </div>
      {(e.iban || e.verwendungszweck || e.zahlungsbedingung) && <p className="klein">{[e.iban && `IBAN ${e.iban}`, e.verwendungszweck && `Verwendungszweck ${e.verwendungszweck}`, e.zahlungsbedingung].filter(Boolean).join(' · ')}</p>}
    </div>
  );
}

// The original with the form beside it; „Groß“ gives both the whole window. The form reports the field under the pointer
// (or the one being edited), the original marks where its value was read.
export function OriginalUndFormular(props: { id: number; datei: string; klasse: string; postfach?: boolean; oben?: ReactNode; onFertig: () => void }) {
  const [d] = useLoad<Row>(() => call('dokument', props.id), [props.id]);
  const [marke, setMarke] = useState<Fundstelle | null>(null);
  const [gross, setGross] = useState(false);
  const xml = /\.xml$/i.test(props.datei) && d?.erechnung ? <ERechnungAnsicht e={JSON.parse(d.erechnung)} /> : undefined;
  return (
    <div className={`${props.klasse}${gross ? ' orig-gross' : ''}`}>
      <Original datei={props.datei} layout={d?.layout} lesetext={d?.text} marke={marke} gross={gross} onGross={setGross} ansicht={xml} />
      <div className="dok-rechts">
        {props.oben}
        <DokumentFormular key={`${props.id}${d?.analyse ?? ''}`} id={props.id} postfach={props.postfach} onFertig={props.onFertig} onMarke={setMarke} />
      </div>
    </div>
  );
}

const analyseText = (a: string) => (a === 'offen' || a === 'läuft' ? 'wird gelesen…' : a === 'fertig' ? '' : 'Lesen fehlgeschlagen');

// Edit form for one document, used in the inbox and the archive.
function DokumentFormular(props: { id: number; onFertig: () => void; postfach?: boolean; onMarke: (f: Fundstelle | null) => void }) {
  const [d, ladeD] = useLoad<Row>(() => call('dokument', props.id), [props.id]);
  const [typen] = useLoad<string[]>(() => call('dokumentTypen'), []);
  const [objekte] = useLoad<Row[]>(objekteDerWelt, []);
  const [personen] = useLoad<Row[]>(() => call('personen'), []);
  const [projekte] = useLoad<Row[]>(() => call('projektListe'), []);
  const [f, setF] = useState<Row | null>(null);
  const [w, setW] = useState<BelegWerte | null>(null);
  const [buchen, setBuchen] = useState(false);
  const [stellen] = useLoad<Record<string, Fundstelle>>(() => call('dokumentFundstellen', props.id), [props.id, d?.analyse]);
  const [fokus, setFokus] = useState<string | null>(null);
  const [vorschlag] = useLoad<Row | null>(() => (props.postfach ? call('rechnungWieBisher', props.id) : Promise.resolve(null)), [props.id, d?.analyse, d?.objekt_id, d?.typ]);

  // Read afresh while open („Alles neu lesen“): the form follows, what was typed and not saved yet stays.
  const geladen = useRef<Row | null>(null);
  useEffect(() => {
    if (!d) return;
    const neu: Row = { ...d, betrag: d.betrag_ct != null ? (d.betrag_ct / 100).toFixed(2).replace('.', ',') : '' }, alt = geladen.current;
    geladen.current = neu;
    setF((x) => (x && alt && alt.id === neu.id && alt.gelesen !== neu.gelesen ? { ...neu, ...Object.fromEntries(Object.entries(x).filter(([k, v]) => k in neu && v !== alt[k])) } : neu));
    setW(belegWerte(d));
  }, [d?.id, d?.analyse, d?.gelesen, d?.person_id, d?.vorgang_id, d?.projekt_id, d?.objekt_id]);
  const [einheiten] = useLoad<Row[]>(async () => (f?.objekt_id ? call('einheiten', f.objekt_id) : []), [f?.objekt_id]);
  // Open repairs of the house; the one this contractor works for is proposed, not chosen (E-28).
  const [aufgaben] = useLoad<Row[]>(async () => (f?.objekt_id ? call('schadenFuerDokument', props.id, f.objekt_id) : []), [props.id, f?.objekt_id, d?.vorgang_id]);
  if (!d || !f || !w) return null;

  const objektListe = [...new Map((objekte ?? []).map((o) => [o.id, o])).values()];
  const set = (k: string, v: unknown) => setF({ ...f, [k]: v });

  // schliessen false: only stores (before booking or creating a contact), the form stays open.
  async function speichern(status?: string, schliessen = true) {
    try {
      await call('dokumentSpeichern', {
        id: d!.id, titel: f!.titel, typ: f!.typ, objekt_id: f!.objekt_id || null, projekt_id: f!.projekt_id || null, einheit_id: f!.einheit_id || null, person_id: f!.person_id || null, vorgang_id: f!.vorgang_id || null,
        datum: f!.datum, faellig: f!.faellig, betrag_ct: f!.betrag ? parseCent(f!.betrag) : null, absender: f!.absender || w!.steller.name || null, rechnungsnr: f!.rechnungsnr,
        iban: f!.iban, notiz: f!.notiz, zusammenfassung: f!.zusammenfassung, ...belegDaten(w!), ...(status ? { status } : {}),
      });
      if (schliessen) props.onFertig();
      return true;
    } catch (e) {
      fehler(e);
      return false;
    }
  }
  const rechnung = RECHNUNGSARTEN.includes(f.typ) || !!d.steller;
  // Known sender, booked alike at least twice: one click books this one the same way.
  const wieBisher = props.postfach && !d.buchung_id ? vorschlag : null;
  const soBuchen = async () => {
    if (!wieBisher || !(await speichern(undefined, false))) return;
    try {
      if (!f.objekt_id) await call('dokumentSpeichern', { id: d.id, objekt_id: wieBisher.objekt_id });
      await call('belegBuchen', d.id, { kosten_konto_id: wieBisher.kosten_konto_id, geld_konto_id: wieBisher.geld_konto_id });
      props.onFertig();
    } catch (e) { fehler(e); }
  };
  // A copy of an invoice that is filed or booked already: it can only go to the recycle bin (db: duplikatSperre).
  const kopie = d.duplikat && d.status !== 'abgelegt' && (d.duplikat.status === 'abgelegt' || d.duplikat.buchung_id) ? d.duplikat : null;

  // Where a value stands in the original: marked while the pointer is over the field or it is being edited (tapped).
  const zeigen = (k: string) => {
    const s = stellen?.[k];
    return {
      onMouseEnter: () => props.onMarke(s?.wort ? s : null), onMouseLeave: () => props.onMarke(fokus && stellen?.[fokus]?.wort ? stellen[fokus] : null),
      onFocus: () => { setFokus(k); props.onMarke(s?.wort ? { ...s, holen: true } : null); }, onBlur: () => { setFokus(null); props.onMarke(null); },
      className: s?.wort ? 'hat-stelle' : undefined,
    };
  };
  // Why a value needs a look; gone once the user has changed it.
  const unveraendert = (k: string) => (k === 'betrag' ? parseCent(f.betrag || '') === d.betrag_ct : (f[k] || null) === (d[k] ?? null));
  const pruefen = (k: string) => {
    const s = stellen?.[k];
    const grund = s?.grund && unveraendert(k) && d.status === 'postfach';
    // Narrow screens: the original has scrolled away while a field is edited, so the line read stands below it (CSS shows it only there).
    const zeile = fokus === k && s?.wort ? s.zeile || s.wort : null;
    if (!s || (!grund && !zeile)) return null;
    return <>
      {grund && <span className={s.sicher ? 'stelle-grund' : 'stelle-grund offen'}>{s.sicher ? '' : 'Bitte prüfen: '}{s.grund}</span>}
      {zeile && <span className="stelle-grund stelle-zeile">Im Original: „{zeile.trim().slice(0, 120)}“</span>}
    </>;
  };
  const feld = (k: string, breit = false) => { const z = zeigen(k); return { ...z, className: [breit && 'breit', z.className].filter(Boolean).join(' ') || undefined }; };
  const text = (k: string, l: string, typ = 'text') => (
    <label key={k} {...feld(k)}>{l}{werteArt(k) ? <Merkfeld art={werteArt(k)!} value={f[k] ?? ''} onChange={(v) => set(k, v)} /> : <input type={typ} value={f[k] ?? ''} onChange={(e) => set(k, e.target.value)} />}{pruefen(k)}</label>
  );
  const artOffen = props.postfach && d.analyse === 'fertig' && !f.typ;

  return (
    <div className="dokformular">
      <div className="buttons dok-oben">
        <button className="danger" onClick={async () => { if (await inPapierkorb([d])) props.onFertig(); }} title="In den Papierkorb (30 Tage wiederherstellbar)">Löschen</button>
        <button onClick={async () => { await window.hv.neuAnalysieren(d.id); ladeD(); }} title="Text erneut lesen">Neu lesen</button>
        <button onClick={() => window.hv.dokumentOeffnen(d.datei)}>Öffnen</button>
      </div>
      {d.duplikat && (
        <div className={kopie ? 'hinweisbox fehler klein' : 'hinweisbox klein'}>
          <b>{kopie ? 'Duplikat – ' : 'Mögliches Duplikat – '}</b>gleiche Rechnungsnummer, gleicher Betrag, gleicher Absender wie{' '}
          <L zu={{ dokument: d.duplikat.id }}>„{d.duplikat.titel}“</L>{d.duplikat.buchung_id ? ' (gebucht)' : d.duplikat.status === 'abgelegt' ? ' (abgelegt)' : ' (im Postfach)'}.
          {kopie ? ' Es kann nicht abgelegt oder gebucht werden.' : ' Nur eines von beiden lässt sich ablegen.'}
          {' '}<button className="link" onClick={async () => { if (await inPapierkorb([d])) props.onFertig(); }}>Dieses in den Papierkorb</button>
        </div>
      )}
      {d.mail?.text && (
        <details className="mailtext klein" open={!d.typ || undefined}>
          <summary>E-Mail{d.mail.name || d.mail.von ? ` von ${d.mail.name || d.mail.von}` : ''}{d.mail.betreff ? `: ${d.mail.betreff}` : ''}</summary>
          <pre>{d.mail.text}</pre>
        </details>
      )}
      {(props.postfach || f.typ === 'Rechnung' || f.typ === 'Gutschrift') && <Kette kompakt name="Weg des Schreibens" {...postKette(d, f.typ)} ohneText={!!props.postfach && d.analyse === 'fertig'} />}
      {props.postfach && <Schritte dok={d} werte={f} sichern={() => speichern(undefined, false)} onGeaendert={ladeD} />}
      {artOffen && <p className="hinweisbox klein">Die Art dieses Schreibens ist nicht eindeutig. Bitte oben auswählen – oder in Claude Desktop, falls verbunden: „Lies das Dokument „{d.titel}“ im Mietshaus-Postfach und schlage Art und nächsten Schritt vor“. Erst dann geht der Text an Claude.</p>}
      <div className="maske zwei">
        <label className="breit">Titel<input value={f.titel ?? ''} onChange={(e) => set('titel', e.target.value)} />
          {d.titel_vorschlag && f.titel === d.titel && <span className="klein">Vorschlag: <button type="button" className="link" onClick={() => set('titel', d.titel_vorschlag)}>{d.titel_vorschlag}</button></span>}</label>
        <label {...feld('typ')}>Dokumenttyp
          <select value={f.typ ?? ''} onChange={(e) => set('typ', e.target.value)}>
            <option value="">–</option>{typen?.map((t) => <option key={t}>{t}</option>)}
          </select>
          {pruefen('typ')}{artOffen && <span className="stelle-grund offen">Bitte prüfen: Art nicht erkannt</span>}
        </label>
        {text('datum', 'Datum', 'date')}
        <label {...feld('objekt_id')}>Objekt
          <select value={f.objekt_id ?? ''} onChange={(e) => setF({ ...f, objekt_id: Number(e.target.value) || null, einheit_id: null, vorgang_id: null })}>
            <option value="">– keinem Objekt –</option>{objektListe.map((o) => <option key={o.id} value={o.id}>{o.bezeichnung}</option>)}
          </select>
          {pruefen('objekt_id')}
        </label>
        <label>Einheit
          <select value={f.einheit_id ?? ''} onChange={(e) => set('einheit_id', Number(e.target.value) || null)} disabled={!f.objekt_id}>
            <option value="">–</option>{einheiten?.map((e) => <option key={e.id} value={e.id}>{e.nr} – {e.bezeichnung}</option>)}
          </select>
        </label>
        <label className="breit">Projekt
          <select value={f.projekt_id ?? ''} onChange={(e) => set('projekt_id', Number(e.target.value) || null)}>
            <option value="">– keinem Projekt –</option>{projekte?.map((p) => <option key={p.id} value={p.id}>{p.titel}</option>)}
          </select>
        </label>
        {(!!aufgaben?.length || !!f.vorgang_id) && (
          <label className="breit">Aufgabe
            <select value={f.vorgang_id ?? ''} onChange={(e) => set('vorgang_id', Number(e.target.value) || null)}>
              <option value="">– keiner Aufgabe –</option>
              {!!f.vorgang_id && !aufgaben?.some((a) => a.id === f.vorgang_id) && <option value={f.vorgang_id}>zugeordnete Aufgabe</option>}
              {aufgaben?.map((a) => <option key={a.id} value={a.id}>{a.titel}</option>)}
            </select>
            {!props.postfach && !f.vorgang_id && aufgaben?.[0]?.passt && <span className="stelle-grund">Diese Firma arbeitet an „{aufgaben[0].titel}“. <button type="button" className="link" onClick={() => set('vorgang_id', aufgaben[0].id)}>Zuordnen</button></span>}
          </label>
        )}
        <label {...feld('person_id', true)}>Person
          <select value={f.person_id ?? ''} onChange={(e) => set('person_id', Number(e.target.value) || null)}>
            <option value="">–</option>{personen?.map((p) => <option key={p.id} value={p.id}>{personName(p)}</option>)}
          </select>
          {pruefen('person_id')}
        </label>
        {text('absender', 'Absender')}
        {text('betrag', 'Betrag (€)')}
        {text('rechnungsnr', 'Rechnungs-/\u200bAktenzeichen')}
        {text('faellig', 'Fällig am', 'date')}
        <label {...feld('iban', true)}>IBAN<Merkfeld art="iban" value={f.iban ?? ''} onChange={(v) => set('iban', v)} />{pruefen('iban')}</label>
        <label className="breit">Zusammenfassung / Notiz<textarea rows={2} value={f.zusammenfassung ?? f.notiz ?? ''} onChange={(e) => set('zusammenfassung', e.target.value)} /></label>
        {f.stichworte && <p className="breit chips klein" title="Von der lokalen Bildsuche erkannt – die Suche findet das Foto mit diesen Wörtern">Im Bild erkannt: {f.stichworte.split(', ').map((w: string) => <span key={w} className="chip">{w}</span>)}</p>}
      </div>
      {wieBisher && !kopie && (
        <div className="hinweisbox klein wie-bisher">
          <span>Wie die letzten {wieBisher.anzahl} Male buchen: <b>{wieBisher.kosten}</b>, bezahlt von <b>{wieBisher.geld}</b>.</span>
          <button className="primary" onClick={soBuchen}>So buchen und weiter</button>
        </div>
      )}
      {rechnung && <>
        <Rechnungssteller w={w} set={setW} offen={!!props.postfach} kontakt={{ id: d.person_id }}
          onKontakt={async () => { if (await speichern(undefined, false)) { try { await call('kontaktAusSteller', d.id); ladeD(); } catch (e) { fehler(e); } } }} />
        <BetraegeUndPositionen w={w} set={setW} brutto={f.betrag ? parseCent(f.betrag) : null} offen={!!props.postfach} />
      </>}
      {d.erechnung && <p className="hinweisbox klein">E-Rechnung erkannt: Betrag, Netto/Umsatzsteuer, Rechnungsnummer, Fälligkeit und IBAN wurden exakt aus den Rechnungsdaten übernommen.</p>}
      <p className="klein hinweis">
        {d.analyse !== 'fertig' ? analyseText(d.analyse) : `${d.seiten ?? '?'} Seite(n)${d.ocr ? ', Text per Texterkennung gelesen' : ''} · ${d.name}`}
        {istGebucht(d) && <> · <b>gebucht</b>{zahlText({ ...d, gebucht_am: d.buchung_datum }) && ` (${zahlText({ ...d, gebucht_am: d.buchung_datum })})`}</>}
      </p>
      {(d.objekt_id || d.einheit_id || d.person_id || d.buchung_id) && (
        <p className="chips">
          <span className="klein hinweis">Gehört zu:</span>
          {d.objekt_id && <span className="chip"><L zu={{ objekt: d.objekt_id }}>{d.objekt}</L></span>}
          {d.einheit_id && <span className="chip"><L zu={{ einheit: d.einheit_id }}>{d.einheit}</L></span>}
          {d.person_id && <span className="chip"><L zu={{ person: d.person_id }}>{d.person}</L></span>}
          {d.buchung_id && d.buchung_konto_id && <span className="chip"><L zu={{ konto: d.buchung_konto_id }}>Buchung vom {datum(d.buchung_datum)}</L></span>}
        </p>
      )}
      {buchen && f.objekt_id && <Belegbuchung dok={{ ...d, ...f, betrag_ct: parseCent(f.betrag) }} onFertig={() => { setBuchen(false); ladeD(); props.onFertig(); }} onAbbruch={() => setBuchen(false)} />}
      <div className="buttons dok-fuss">
        <button onClick={async () => {
          const p = d.person_id ? await call<Row>('get', 'personen', d.person_id) : null;
          emailSchreiben({ an: p?.email ?? '', betreff: d.titel ?? '', dokumente: [{ id: d.id, titel: d.titel ?? d.name }], ablage: { objekt_id: d.objekt_id, person_id: d.person_id, einheit_id: d.einheit_id } });
        }}>Per E-Mail…</button>
        <span className="spacer" />
        {['Rechnung', 'Gutschrift'].includes(f.typ) && !istGebucht(d) && (
          <button disabled={!f.objekt_id || !parseCent(f.betrag) || !!kopie} title={kopie ? 'Duplikat – wird nicht doppelt gebucht' : !f.objekt_id ? 'Bitte zuerst ein Objekt wählen' : ''} onClick={async () => { if (await speichern(undefined, false)) setBuchen(true); }}>Buchen…</button>
        )}
        <button className="primary" disabled={!!kopie && props.postfach} title={kopie && props.postfach ? 'Duplikat – wird nicht doppelt abgelegt' : ''}
          onClick={() => speichern(props.postfach ? 'abgelegt' : undefined)}>{props.postfach ? <>Ablegen und weiter<span className="knopf-ziel">{[f.typ || 'ohne Art', objektListe.find((o) => o.id === f.objekt_id)?.bezeichnung ?? 'ohne Haus'].join(' · ')}</span></> : 'Speichern'}</button>
      </div>
    </div>
  );
}

// Books an invoice: expense account against the bank (paid) – the document is linked to the posting (db: belegBuchen).
// Input tax per VAT rate only in houses with VAT-able letting and only with a known VAT; the labour share goes along for § 35a.
// kategorie: the kind of cost proposed when nothing is known about the sender (a repair: maintenance).
export function Belegbuchung(props: { dok: Row; kategorie?: string; onFertig: (buchungId: number) => void; onAbbruch: () => void }) {
  const d = props.dok;
  const [konten] = useLoad<Row[]>(() => call('konten', d.objekt_id), [d.objekt_id]);
  const [vorschlag] = useLoad<number | null>(() => call('kontoVorschlag', d.objekt_id, d.absender, d.person_id ?? null), [d.objekt_id, d.absender, d.person_id]);
  const [kosten, setKosten] = useState<number | ''>('');
  const [geld, setGeld] = useState<number | ''>('');
  const [datumB, setDatumB] = useState(d.datum ?? heute());
  const [mitVst, setMitVst] = useState(true);
  useEffect(() => {
    if (vorschlag) setKosten(vorschlag);
    else if (vorschlag === null && props.kategorie && konten) setKosten((k) => k || (konten.find((x) => x.klasse === 'kosten' && x.kategorie === props.kategorie && !x.inaktiv)?.id ?? ''));
  }, [vorschlag, konten]);
  useEffect(() => { if (konten && !geld) setGeld(konten.find((k) => k.klasse === 'geld')?.id ?? ''); }, [konten]);
  const [t] = useLoad<Row>(() => call('belegAufteilung', d.id, { kosten_konto_id: kosten || null, vorsteuer: mitVst }), [d.id, kosten, mitVst]);
  const gutschrift = d.typ === 'Gutschrift';
  return (
    <div className="panel">
      <h3>{gutschrift ? 'Gutschrift' : 'Rechnung'} buchen: {euro(d.betrag_ct)}</h3>
      {t?.vorsteuer_moeglich && (t.ust_bekannt
        ? <label className="check"><input type="checkbox" checked={mitVst} onChange={(e) => setMitVst(e.target.checked)} />
          Vorsteuer abziehen: {euro(t.abziehbar_ct)}{t.quote < 100 ? ` (${t.quote} % abziehbar)` : ''}
          {t.vorsteuer.length > 1 ? ` – ${t.vorsteuer.map((v: Row) => `${zahl(v.satz)} %: ${euro(v.ct)}`).join(', ')}` : ''}</label>
        : <p className="fehlertext klein">MwSt unbekannt – es wird keine Vorsteuer abgezogen. Bitte oben unter „Beträge & Positionen“ eintragen.</p>)}
      {t?.p35a_konto && <p className="klein hinweis">{t.p35a_ct != null
        ? `Davon Arbeits- und Fahrtkosten für § 35a: ${euro(t.p35a_ct)}.`
        : 'Arbeitsanteil unbekannt – die Rechnung zählt in der Abrechnung voll für § 35a. Oben eintragen, wenn Material dabei ist.'}</p>}
      <div className="maske zwei">
        <label className="breit">Kostenart<KontoSelect konten={konten ?? []} klassen={['kosten', 'ruecklage', 'einnahme']} value={kosten} onChange={setKosten} /></label>
        <label>{gutschrift ? 'Eingang auf' : 'Bezahlt von'}<KontoSelect konten={konten ?? []} klassen={['geld']} value={geld} onChange={setGeld} /></label>
        <label>Buchungsdatum<input type="date" value={datumB} onChange={(e) => setDatumB(e.target.value)} /></label>
      </div>
      <div className="buttons">
        <span className="spacer" />
        <button onClick={props.onAbbruch}>Abbrechen</button>
        <button className="primary" disabled={!kosten || !geld} onClick={async () => {
          try {
            props.onFertig(await call('belegBuchen', d.id, { kosten_konto_id: kosten, geld_konto_id: geld, datum: datumB, vorsteuer: mitVst }));
          } catch (e) { fehler(e); }
        }}>Buchen</button>
      </div>
    </div>
  );
}

export function Postfach() {
  const navi = useNavi();
  const [liste, reload] = useLoad<Row[]>(() => call('dokumentListe', { status: 'postfach', limit: 100000 }), []);
  // Inbox documents of the other world (so nothing is overlooked), and sorting a document without house to a world.
  const [anderswo] = useLoad<number>(() => call('postfachAnderswo'), [liste]);
  const andereWelt: Welt = navi.ort.welt === 'weg' ? 'privat' : 'weg';
  const gehoertZu = async (d: Row, w: Welt) => {
    try { await call('dokumentWelt', d.id, d.welt === w ? null : w); } catch (e) { fehler(e); }
    reload();
    window.dispatchEvent(new Event('hv-daten'));
  };
  const [auswahl, setAuswahl] = useState<Record<number, boolean>>({});
  useEffect(() => {
    if (liste) setAuswahl((a) => Object.fromEntries(Object.entries(a).filter(([id]) => liste.some((d) => d.id === Number(id)))));
  }, [liste]);
  // Invoices of known senders that can be booked like the last times, all at once.
  const [bekannt] = useLoad<Row[]>(() => call('bekannteRechnungen'), [liste]);
  const bekannteBuchen = async () => {
    if (!bekannt?.length) return;
    const text = bekannt.map((r) => `• ${r.absender ?? r.titel}: ${euro(r.betrag_ct)} → ${r.kosten}, bezahlt von ${r.geld}`).join('\n');
    if (!await bestaetigen(`${bekannt.length} Rechnung(en) wie bisher buchen?\n\n${text}\n\nMwSt, Arbeitsanteil und Duplikat-Prüfung gelten wie beim einzelnen Buchen.`, { ja: 'Alle buchen' })) return;
    try {
      const r = await call<Row>('bekannteBuchen', bekannt.map((x) => x.id));
      await hinweis(`${r.gebucht} Rechnung(en) gebucht und abgelegt.${r.fehler.length ? `\n\nNicht gebucht:\n${r.fehler.map((f: Row) => `• ${bekannt.find((x) => x.id === f.id)?.titel ?? f.id}: ${f.grund}`).join('\n')}` : ''}`);
    } catch (e) { fehler(e); }
    reload();
    window.dispatchEvent(new Event('hv-daten'));
  };
  const gewaehlt = (liste ?? []).filter((x) => auswahl[x.id]);
  const [korb, ladeKorb] = useLoad<number>(() => call('papierkorbAnzahl'), [liste]);
  const [korbOffen, setKorbOffen] = useState(false);
  const [neuLesen, setNeuLesen] = useState(false);
  const [sichere, setSichere] = useState(false);
  const loeschen = async (docs: Row[]) => { if (await inPapierkorb(docs)) { setAuswahl({}); reload(); } };
  return (
    <section className="postfach">
      <div className="toolbar">
        <h1>Postfach</h1>
        <span className="hinweis">{zahl(liste?.length ?? 0)} Dokumente warten</span>
        <span className="spacer" />
        {!!bekannt?.length && <button onClick={bekannteBuchen} title="Rechnungen von Absendern, die schon mindestens zweimal gleich gebucht wurden">{bekannt.length} bekannte Rechnung{bekannt.length === 1 ? '' : 'en'} buchen</button>}
        {(liste?.length ?? 0) > 1 && <button onClick={() => setSichere(true)} title="Unterlagen, bei denen Art und Haus eindeutig sind, zusammen ablegen">Sichere ablegen…</button>}
        <button className="link" onClick={() => setNeuLesen(true)} title="Alle Unterlagen noch einmal lesen">Alles neu lesen…</button>
        <button className="link" onClick={() => setKorbOffen(true)} title="Gelöschte Dokumente, 30 Tage wiederherstellbar">Papierkorb{korb ? ` (${korb})` : ''}</button>
        <BelegFoto onFertig={reload} />
        <OrdnerKnopf fertig={reload} />
        <button className="primary" onClick={() => window.hv.dateienImportieren({}, { dokument: true }).then(reload, fehler)}>Dateien hinzufügen…</button>
      </div>
      {!!anderswo && (
        <p className="hinweis klein welt-hinweis">
          {anderswo === 1 ? '1 weiteres Dokument wartet' : `${anderswo} weitere Dokumente warten`} im Postfach der Welt {WELT_NAME[andereWelt]}.{' '}
          <button className="link" onClick={() => navi.zu({ seite: 'postfach', welt: andereWelt })}>Dorthin wechseln</button>
        </p>
      )}
      <p className="hinweis klein">
        Das Programm hat die Dokumente gelesen und Vorschläge eingetragen. Nichts wird abgelegt oder gebucht, bevor du es prüfst:
        <span className="postfach-breit"> einzeln rechts, oder mehrere links anhaken und gemeinsam zuordnen. Alternativ in Claude Desktop: „Arbeite das Postfach im Mietshaus ab“.</span>
        <span className="postfach-schmal"> ein Dokument antippen und prüfen, oder mehrere anhaken und gemeinsam zuordnen.</span>
      </p>
      {liste && !liste.length ? (
        <div className="leerseite ablagezone alles-erledigt">
          <Bild name="postfach" groesse={96} className="leer-bild" />
          <p><b>Alles erledigt – das Postfach ist leer.</b></p>
          <p className="hinweis"><span className="nur-maus">Rechnungen, Bescheide und Scans einfach hierher ziehen – oder einen</span><span className="nur-finger">Rechnung oder Beleg fotografieren – oder einen</span> Eingangsordner bzw. ein E-Mail-Postfach
            unter Einstellungen → Dokumenteneingang verbinden, dann landen neue Dokumente von selbst hier.</p>
        </div>
      ) : (
        <>
          {gewaehlt.length > 0 && <Stapel dokumente={gewaehlt} onFertig={() => { setAuswahl({}); reload(); }} onLoeschen={() => loeschen(gewaehlt)} />}
          <Arbeitskorb eintraege={liste} id={(x) => x.id} className="postfach-korb"
            kopf={<label className="check korb-alle"><input type="checkbox" checked={!!liste?.length && gewaehlt.length === liste.length}
              onChange={(e) => setAuswahl(e.target.checked ? Object.fromEntries((liste ?? []).map((x) => [x.id, true])) : {})} /> <b className="klein">Alle auswählen</b></label>}
            liProps={(x) => ({ draggable: true, title: 'Zum Zuordnen auf eine Person, Einheit oder Buchung ziehen',
              onDragStart: (e) => { e.dataTransfer.setData('application/x-hv-dokument', String(x.id)); e.dataTransfer.effectAllowed = 'link'; } })}
            vor={(x) => <label className="korb-haken"><input type="checkbox" aria-label={`${x.titel} auswählen`} checked={!!auswahl[x.id]} onChange={(e) => setAuswahl({ ...auswahl, [x.id]: e.target.checked })} /></label>}
            nach={(x) => <button className="link loeschen" title="In den Papierkorb" aria-label="In den Papierkorb" onClick={() => loeschen([x])}><SYMBOL.papierkorb size={15} /></button>}
            zeile={(x) => <>
              <b>{x.titel}</b>
              <span className="klein">{[x.typ, x.absender, x.betrag_ct != null ? euro(x.betrag_ct) : null, x.objekt].filter(Boolean).join(' · ') || x.name}</span>
              <span className="klein hinweis">{analyseText(x.analyse) || datum(x.datum ?? x.erfasst)}</span>
              {x.duplikat_von && <span className="tag fehlertext">Duplikat</span>}
              {/* Without house and project the document is in both worlds' inboxes until sorted to one. */}
              {x.objekt_id == null && x.projekt_id == null && (
                <span className="welt-wahl" role="group" aria-label={`Welt von ${x.titel}`} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                  <span className="klein hinweis">Gehört zu</span>
                  {(['privat', 'weg'] as Welt[]).map((w) => (
                    <button key={w} type="button" className="klein" aria-pressed={x.welt === w} title={x.welt === w ? 'Wieder in beiden Welten zeigen' : `Nur noch im Postfach der Welt ${WELT_NAME[w]} zeigen`}
                      onClick={() => gehoertZu(x, w)}>{WELT_NAME[w]}</button>
                  ))}
                </span>
              )}
            </>}
            detail={(d) => (
              <OriginalUndFormular key={d.id + d.analyse} klasse="postfach-detail" id={d.id} datei={d.datei} postfach onFertig={reload} />
            )} />
        </>
      )}
      {neuLesen && <NeuLesen onClose={() => { setNeuLesen(false); reload(); }} />}
      {sichere && <SichereAblegen onClose={() => { setSichere(false); reload(); }} />}
      {korbOffen && <Papierkorb onClose={() => { setKorbOffen(false); reload(); ladeKorb(); }} />}
    </section>
  );
}

// Deleted documents: back to where they were, or removed for good; after 30 days they go by themselves.
function Papierkorb(props: { onClose: () => void }) {
  const [liste, reload] = useLoad<Row[]>(() => call('papierkorb'), []);
  const zurueck = async (ids: number[]) => { await call('dokumentWiederherstellen', ids); reload(); window.dispatchEvent(new Event('hv-daten')); };
  const weg = async (ids: number[]) => {
    if (!await bestaetigen(ids.length === 1 ? 'Dieses Dokument endgültig löschen? Die Datei ist dann weg.' : `${ids.length} Dokumente endgültig löschen? Die Dateien sind dann weg.`,
      { ja: 'Endgültig löschen' })) return;
    await call('dokumentEndgueltig', ids);
    reload();
  };
  return (
    <Dialog titel="Papierkorb" onClose={props.onClose} breit aktionen={liste?.length ? <button className="danger" onClick={() => weg(liste.map((x) => x.id))}>Papierkorb leeren</button> : null}>
      <p className="klein hinweis">Gelöschte Dokumente bleiben 30 Tage hier und lassen sich wiederherstellen; danach werden sie samt Datei entfernt.
        Lädt man dieselbe Datei erneut hoch, kommt sie von hier zurück.</p>
      {liste && !liste.length ? <Leer text="Der Papierkorb ist leer." /> : (
        <table className="liste">
          <thead><tr><th>Dokument</th><th>Gelöscht</th><th>Entfernt am</th><th /></tr></thead>
          <tbody>
            {liste?.map((x) => (
              <tr key={x.id}>
                <td><b>{x.titel}</b><div className="klein hinweis">{[x.typ, x.absender, x.betrag_ct != null ? euro(x.betrag_ct) : null, x.objekt, x.buchung_id ? 'gebucht' : null, x.geloescht_aus === 'postfach' ? 'aus dem Postfach' : 'aus dem Archiv'].filter(Boolean).join(' · ')}</div></td>
                <td>{datum(x.geloescht?.slice(0, 10))}</td>
                <td>{x.endgueltig_am ? datum(x.endgueltig_am.slice(0, 10)) : 'bleibt (aufbewahren)'}</td>
                <td className="buttons"><button onClick={() => zurueck([x.id])}>Wiederherstellen</button><button className="link danger" onClick={() => weg([x.id])}>Endgültig löschen</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Dialog>
  );
}

// Batch filing: assign object, unit, project or type to all selected documents at once.
function Stapel(props: { dokumente: Row[]; onFertig: () => void; onLoeschen: () => void }) {
  const [typen] = useLoad<string[]>(() => call('dokumentTypen'), []);
  const [objekte] = useLoad<Row[]>(objekteDerWelt, []);
  const [projekte] = useLoad<Row[]>(() => call('projektListe'), []);
  const [f, setF] = useState<Row>({});
  const [einheiten] = useLoad<Row[]>(async () => (f.objekt_id ? call('einheiten', f.objekt_id) : []), [f.objekt_id]);
  const ohneObjekt = props.dokumente.filter((x) => !x.objekt_id && !f.objekt_id && !f.projekt_id).length;
  const go = async (ablegen: boolean) => {
    const felder = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== '' && v != null));
    await call('stapelAblegen', props.dokumente.map((x) => x.id), felder, ablegen);
    props.onFertig();
  };
  // The pages of one bill uploaded as separate documents: put together as one PDF (order and pages can be changed).
  const [zusammenLaeuft, setZusammenLaeuft] = useState(false);
  const zusammen = async () => {
    setZusammenLaeuft(true);
    // Pages in the order they came in (the inbox shows the newest first).
    const docs = [...props.dokumente].sort((a, b) => a.id - b.id);
    try {
      // A refused merge (pages of different bookings, a picture in use) is told before the PDF exists: no extra copy.
      await call('dokumenteZusammenfuegbar', docs.map((d) => d.id));
      const dateien = await Promise.all(docs.map(async (d) => {
        const r = await fetch(`/dateien/dokument/${encodeURIComponent(d.datei)}`, { credentials: 'same-origin' });
        if (!r.ok) throw new Error(`„${d.titel}“ ließ sich nicht laden.`);
        const b = await r.blob();
        return new File([b], d.name ?? d.datei, { type: b.type });
      }));
      const nicht = dateien.filter((f) => !seitenTauglich(f));
      if (nicht.length) return void await hinweis('Zusammenfügen geht nur mit Fotos, Bildern und PDF-Dateien.');
      setZusammenLaeuft(false);
      const r = await seitenBearbeiten({ dateien, titel: `${dateien.length} Dokumente zusammenfügen`, name: docs.find((d) => d.absender)?.absender ?? undefined });
      if (!r || r.art !== 'eins') return;
      setZusammenLaeuft(true);
      const [x] = await window.hv.importieren([r.datei], { status: 'postfach', typ: docs.find((d) => d.typ)?.typ ?? null });
      if (!x) return;
      try {
        await call('dokumenteZusammengefuegt', x.id, docs.map((d) => d.id));
      } catch (e) {
        // Refused after all (changed meanwhile): the new copy goes to the bin, unless the archive had that file before.
        if (!x.doppelt) await window.hv.dokumentLoeschen(x.id).catch(() => {});
        throw e;
      }
      props.onFertig();
    } catch (e) { fehler(e); } finally { setZusammenLaeuft(false); }
  };
  const sel = (k: string, opts: [number | string, string][], leer: string) => (
    <select value={f[k] ?? ''} onChange={(e) => setF({ ...f, [k]: e.target.value === '' ? '' : isNaN(Number(e.target.value)) ? e.target.value : Number(e.target.value), ...(k === 'objekt_id' ? { einheit_id: '' } : {}) })}>
      <option value="">{leer}</option>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
  return (
    <div className="stapel">
      <div className="toolbar" style={{ marginBottom: 0 }}>
        <b>{props.dokumente.length} ausgewählt:</b>
        {sel('objekt_id', (objekte ?? []).map((o) => [o.id, o.bezeichnung]), 'Objekt unverändert')}
        {f.objekt_id ? sel('einheit_id', (einheiten ?? []).map((e) => [e.id, e.bezeichnung]), 'Einheit unverändert') : null}
        {sel('projekt_id', (projekte ?? []).map((p) => [p.id, p.titel]), 'Projekt unverändert')}
        {sel('typ', (typen ?? []).map((t) => [t, t]), 'Typ unverändert')}
        <span className="spacer" />
        {props.dokumente.length > 1 && <button onClick={zusammen} disabled={zusammenLaeuft} title="Die Seiten einer Rechnung zu einem Dokument (PDF) zusammenfügen – die einzelnen kommen in den Papierkorb">
          {zusammenLaeuft ? 'Lädt …' : 'Zusammenfügen …'}</button>}
        <button className="danger" onClick={props.onLoeschen} title="In den Papierkorb (30 Tage wiederherstellbar)">Löschen</button>
        <button onClick={() => go(false)}>Nur zuordnen</button>
        <button className="primary" onClick={() => go(true)}>Zuordnen & ablegen</button>
      </div>
      {ohneObjekt > 0 && <p className="klein hinweis" style={{ margin: '6px 0 0' }}>{ohneObjekt} der ausgewählten Dokumente haben noch kein Objekt und kein Projekt.</p>}
    </div>
  );
}

// A house filter of a page across all houses (archive, invoices): all houses or one.
function HausFilter(props: { objekte: Row[]; wert: number | ''; onChange: (id: number | '') => void }) {
  if (props.objekte.length < 2) return null;
  return (
    <select aria-label="Haus" value={props.wert} onChange={(e) => props.onChange(Number(e.target.value) || '')}>
      <option value="">alle Häuser</option>{props.objekte.map((o) => <option key={o.id} value={o.id}>{o.bezeichnung}</option>)}
    </select>
  );
}

export function Archiv(props: { objekte: Row[] }) {
  const [q, setQ] = useState(() => sessionStorage.getItem('archivSuche') ?? '');
  const [haus, setHaus] = useState<number | ''>('');
  // With one house only there is nothing to choose.
  const hausId = haus || (props.objekte.length === 1 ? props.objekte[0].id : null);
  const [typ, setTyp] = useState('');
  const [jahr, setJahr] = useState('');
  const [typen] = useLoad<string[]>(() => call('dokumentTypen'), []);
  const [anzahl, ladeAnzahl] = useLoad<number>(() => call('dokumentAnzahl', { q, typ: typ || null, jahr: jahr || null, objekt_id: haus || null }), [q, typ, jahr, haus]);
  // The archive comes from the server piece by piece as well: only as many rows as are drawn.
  const { grenze, marke } = useStueckweise(anzahl ?? 0, [q, typ, jahr, haus]);
  const [liste, ladeListe] = useLoad<Row[]>(() => call('dokumentListe', { q, typ: typ || null, jahr: jahr || null, objekt_id: haus || null, limit: grenze }),
    [q, typ, jahr, haus, grenze]);
  const reload = () => { ladeAnzahl(); ladeListe(); };
  const [offen, setOffen] = useState<Row | null>(null);
  const [pruefen, setPruefen] = useState(false);
  const [neuLesen, setNeuLesen] = useState(false);
  useEffect(() => { sessionStorage.removeItem('archivSuche'); }, []);

  return (
    <section>
      <div className="toolbar">
        <h1>Archiv & Suche</h1>
        <input className="suche gross" autoFocus aria-label="Volltextsuche im Archiv" placeholder="Volltext durchsuchen – z. B. „Heizung Wartung 2025“ oder eine Rechnungsnummer" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="toolbar">
        <HausFilter objekte={props.objekte} wert={haus} onChange={setHaus} />
        <select aria-label="Dokumenttyp" value={typ} onChange={(e) => setTyp(e.target.value)}><option value="">alle Typen</option>{typen?.map((t) => <option key={t}>{t}</option>)}</select>
        <select aria-label="Jahr" value={jahr} onChange={(e) => setJahr(e.target.value)}><option value="">alle Jahre</option>{Array.from({ length: 12 }, (_, i) => diesesJahr() - i).map((j) => <option key={j}>{j}</option>)}</select>
        <span className="spacer" />
        <span className="hinweis klein">{zahl(anzahl ?? 0)} Treffer</span>
        <button onClick={() => setNeuLesen(true)}>Alles neu lesen…</button>
        <button onClick={() => setPruefen(true)}>Ablage prüfen…</button>
        <button onClick={() => window.hv.dateienImportieren({ status: 'abgelegt', objekt_id: hausId }, { dokument: true }).then(reload, fehler)}>Direkt ablegen…</button>
      </div>
      <table>
        <thead><tr><th>Datum</th><th>Titel</th><th>Typ</th><th>Objekt / Person</th><th className="num">Betrag</th><th /></tr></thead>
        <tbody>
          {liste?.map((d, i) => (
            <tr key={d.id} ref={marke(i)} onClick={() => setOffen(d)} className={`klickbar${d.status === 'postfach' ? ' inaktiv' : ''}`} data-ziel={`dokument:${d.id}`} draggable
              onDragStart={(e) => { e.dataTransfer.setData('application/x-hv-dokument', String(d.id)); e.dataTransfer.effectAllowed = 'link'; }}>
              <td>{datum(d.datum ?? d.erfasst)}</td>
              <td><b>{d.titel}</b>{d.status === 'postfach' && <span className="tag">Postfach</span>}{d.buchung_id && <span className="tag art-weg">gebucht</span>}
                {d.treffer && <div className="klein treffer" dangerouslySetInnerHTML={{ __html: escHtml(d.treffer).replace(/\[/g, '<mark>').replace(/\]/g, '</mark>') }} />}</td>
              <td>{d.typ}</td>
              <td className="klein">
                {d.objekt_id && <L zu={{ objekt: d.objekt_id }}>{d.objekt}</L>}
                {d.einheit_id && <> · <L zu={{ einheit: d.einheit_id }}>{d.einheit}</L></>}
                {d.person_id && <> · <L zu={{ person: d.person_id }}>{d.person}</L></>}
                {d.absender && <span className="hinweis">{d.objekt_id || d.einheit_id || d.person_id ? ' · ' : ''}{d.absender}</span>}
              </td>
              <td className="num">{d.betrag_ct != null ? euro(d.betrag_ct) : ''}</td>
              <td />
            </tr>
          ))}
        </tbody>
      </table>
      {liste?.length === 0 && (
        <Leer symbol="archiv" text={q || typ || jahr ? 'Nichts gefunden. Anderen Suchbegriff versuchen oder die Filter lockern.'
          : 'Noch keine Dokumente abgelegt. Dateien einfach ins Fenster ziehen – auf eine Person, eine Einheit oder eine Buchung gezogen, landen sie gleich dort.'} />
      )}
      {offen && <DokumentDialog id={offen.id} datei={offen.datei} onClose={() => { setOffen(null); reload(); }} />}
      {neuLesen && <NeuLesen onClose={() => { setNeuLesen(false); reload(); }} />}
      {pruefen && <AblagePruefen onClose={() => { setPruefen(false); reload(); }} />}
    </section>
  );
}

// Filed papers that look as if they belonged to another house (db: ablagePruefen). Looked through in small steps, so the
// window stays usable; nothing moves without a click (E-45).
function AblagePruefen(props: { onClose: () => void }) {
  const [zeilen, setZeilen] = useState<Row[]>([]);
  const [geprueft, setGeprueft] = useState(0);
  const [fertig, setFertig] = useState(false);
  const [offen, setOffen] = useState<Row | null>(null);
  useEffect(() => {
    let da = true;
    (async () => {
      try {
        for (let nach: number | null = 0; da && nach != null;) {
          const r: Row = await call<Row>('ablagePruefen', nach);
          if (!da) return;
          setZeilen((z) => [...z, ...r.zeilen]); setGeprueft((n) => n + r.geprueft);
          nach = r.weiter;
        }
      } catch (e) { fehler(e); }
      if (da) setFertig(true);
    })();
    return () => { da = false; };
  }, []);
  const erledigt = (id: number) => setZeilen((z) => z.filter((x) => x.id !== id));
  const tun = async (x: Row, was: () => Promise<unknown>) => { try { await was(); erledigt(x.id); } catch (e) { fehler(e); } };
  // Corrected in the document itself: the row goes once the house has changed.
  const zurueck = async () => { const x = offen!; setOffen(null); const d = await call<Row>('dokument', x.id); if (d?.objekt_id !== x.objekt_id || d?.status !== 'abgelegt') erledigt(x.id); };
  return (
    <Dialog titel="Ablage prüfen" onClose={props.onClose} breit>
      <p className="klein hinweis">Mietshaus vergleicht jede abgelegte Unterlage mit allen anderen und zeigt, was nach einem anderen Haus aussieht. Verschoben wird nur, was du anklickst.</p>
      <p role="status">{fertig ? `${zahl(geprueft)} Unterlagen geprüft, ${zeilen.length ? `${zeilen.length} zum Ansehen` : 'nichts mehr zum Ansehen'}.` : `Prüft … ${zahl(geprueft)} Unterlagen, ${zeilen.length} gefunden.`}</p>
      {!!zeilen.length && (
        <table className="liste">
          <thead><tr><th>Unterlage</th><th>Liegt bei</th><th>Sieht aus wie</th><th /></tr></thead>
          <tbody>
            {zeilen.map((x) => (
              <tr key={x.id}>
                <td><button className="link links" onClick={() => setOffen(x)}><b>{x.titel}</b></button><div className="klein hinweis">{[x.typ, x.absender, x.datum && datum(x.datum), x.buchung_id && 'gebucht'].filter(Boolean).join(' · ')}</div></td>
                <td>{x.objekt}</td>
                <td><b>{x.vorschlag.objekt}</b><div className="klein hinweis">{x.grund}</div></td>
                <td><div className="buttons eng">
                  {/* A booked receipt belongs to the accounts of its house; moving only the paper would part the two. */}
                  {!x.buchung_id && <button onClick={() => tun(x, () => call('dokumentSpeichern', { id: x.id, objekt_id: x.vorschlag.objekt_id, einheit_id: null, vorgang_id: null }))}>Verschieben</button>}
                  <button onClick={() => tun(x, () => call('ablageStimmt', x.id))}>Stimmt so</button>
                </div></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {zeilen.some((x) => x.buchung_id) && <p className="klein hinweis">Gebuchte Belege lassen sich hier nicht verschieben: Die Buchung gehört zu den Konten des Hauses. Erst dort stornieren und im richtigen Haus neu buchen.</p>}
      {offen && <DokumentDialog id={offen.id} datei={offen.datei} onClose={zurueck} />}
    </Dialog>
  );
}

const escHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function DokumentDialog(props: { id: number; datei?: string; onClose: () => void }) {
  // Links only know the id; the stored file name is looked up then.
  const [d] = useLoad<Row>(() => (props.datei ? Promise.resolve({ datei: props.datei }) : call('dokument', props.id)), [props.id, props.datei]);
  return (
    <Fenster onClose={props.onClose}>
      <div className="dialog sehrbreit">
        <FensterTitel className="sr-only">{d?.titel ?? 'Dokument'}</FensterTitel>
        {d?.datei ? (
          <OriginalUndFormular klasse="postfach-raster zwei" id={props.id} datei={d.datei} onFertig={props.onClose}
            oben={<div className="toolbar"><span className="spacer" /><button onClick={props.onClose}>Schließen</button></div>} />
        ) : <div className="vorschau leerseite">Dokument nicht gefunden.<button onClick={props.onClose}>Schließen</button></div>}
      </div>
    </Fenster>
  );
}

export function Rechnungen(props: { objekte: Row[] }) {
  const [jahr, setJahr] = useState(String(diesesJahr()));
  const [haus, setHaus] = useState<number | ''>('');
  // Transfers go out from one house's account: the chosen one (or the only one).
  const objekt = props.objekte.find((o) => o.id === (haus || (props.objekte.length === 1 ? props.objekte[0].id : 0)));
  const [liste, reload] = useLoad<Row[]>(() => call('rechnungen', { objekt_id: haus || null, jahr: jahr || null, offene: true }), [jahr, haus]);
  const { grenze, marke } = useStueckweise(liste?.length ?? 0, [jahr, haus]);
  const [offen, setOffen] = useState<Row | null>(null);
  const [auswahl, setAuswahl] = useState<Record<number, boolean>>({});
  const status = (r: Row) => (istGebucht(r) ? (r.gegen_klasse === 'geld' ? 'bezahlt' : 'gebucht') : r.faellig && r.faellig < heute() ? 'überfällig' : 'offen');
  // A credit note lowers the sum; the reminder of an invoice in this list is not a second debt.
  const wert = (r: Row) => (r.typ === 'Gutschrift' ? -(r.betrag_ct ?? 0) : r.typ === 'Mahnung' && !r.ueberweisbar ? 0 : r.betrag_ct ?? 0);
  const summe = (s: string) => (liste ?? []).filter((r) => status(r) === s).reduce((a, r) => a + wert(r), 0);
  const fuerSepa = (liste ?? []).filter((r) => auswahl[r.id] && r.ueberweisbar && !istGebucht(r) && r.iban && r.betrag_ct);

  const sepa = async () => { if (await rechnungenUeberweisen(objekt, fuerSepa)) { setAuswahl({}); reload(); } };

  return (
    <section>
      <div className="toolbar">
        <h1>Rechnungen</h1>
        <HausFilter objekte={props.objekte} wert={haus} onChange={setHaus} />
        <select aria-label="Jahr" value={jahr} onChange={(e) => setJahr(e.target.value)}><option value="">alle Jahre</option>{Array.from({ length: 8 }, (_, i) => diesesJahr() - i).map((j) => <option key={j}>{j}</option>)}</select>
        <span className="spacer" />
        <BelegFoto onFertig={reload} />
        <button disabled={!fuerSepa.length || !objekt} title={objekt ? 'Ausgewählte offene Rechnungen als SEPA-Überweisungsdatei' : 'Erst das Haus wählen, von dessen Konto überwiesen wird'} onClick={sepa}>Überweisen ({fuerSepa.length})</button>
      </div>
      <div className="kacheln">
        <div className="kachel"><div className="wert">{euro(summe('überfällig'))}</div><div className="label">überfällig</div></div>
        <div className="kachel"><div className="wert">{euro(summe('offen'))}</div><div className="label">offen, nicht gebucht</div></div>
        <div className="kachel"><div className="wert">{euro(summe('bezahlt') + summe('gebucht'))}</div><div className="label">gebucht{jahr ? ` ${jahr}` : ''}</div></div>
      </div>
      {jahr && <p className="hinweis klein">Offene Rechnungen stehen hier immer, auch aus anderen Jahren. Das Jahr oben gilt für die gebuchten.</p>}
      <table>
        <thead><tr><th /><th>Datum</th><th>Absender</th><th>Titel / Nr.</th><th>Objekt</th><th>Fällig</th><th className="num">Betrag</th><th>Status</th><th /></tr></thead>
        <tbody>
          {liste?.slice(0, grenze).map((r, i) => {
            const s = status(r);
            return (
              <tr key={r.id} ref={marke(i)} onDoubleClick={() => setOffen(r)}>
                <td>{!istGebucht(r) && !!r.ueberweisbar && <input type="checkbox" aria-label={`${r.titel} überweisen`} checked={!!auswahl[r.id]} onChange={(e) => setAuswahl({ ...auswahl, [r.id]: e.target.checked })} />}</td>
                <td>{datum(r.datum)}</td><td>{r.absender}</td>
                <td>{r.titel}{r.typ !== 'Rechnung' && <span className="tag">{r.typ}</span>}{r.duplikat_von && <span className="tag fehlertext" title="Gleiche Rechnungsnummer, gleicher Betrag und Absender wie ein anderes Dokument">Duplikat?</span>}
                  {!r.duplikat_von && r.aehnlich_wie && <span className="tag" title="Gleicher Absender und Betrag innerhalb einer Woche – ohne oder mit abweichend gelesener Rechnungsnummer">vermutlich doppelt</span>}<div className="klein">{r.rechnungsnr}</div></td><td>{r.objekt_id ? <L zu={{ objekt: r.objekt_id }}>{r.objekt}</L> : ''}</td>
                <td className={s === 'überfällig' ? 'fehlertext' : ''}>{datum(r.faellig)}</td>
                <td className="num">{betrag(r.betrag_ct)}</td>
                <td><span className={`tag ${s === 'überfällig' ? 'fehlertext' : s === 'offen' ? '' : 'art-weg'}`}>{s}</span>{zahlText(r) && <div className={`klein ${r.zahlweg === 'hand' ? 'warntext' : 'hinweis'}`}>{zahlText(r)}</div>}{r.konto && <div className="klein"><L zu={{ konto: r.konto_id }}>{r.konto}</L></div>}</td>
                <td className="aktionen"><button onClick={() => setOffen(r)}>Öffnen</button></td>
              </tr>
            );
          })}
          {liste && !liste.length && <tr><td colSpan={9} className="hinweis">Keine Rechnungen. Rechnungen landen hier, sobald sie im Postfach als Typ „Rechnung“ erkannt oder abgelegt werden.</td></tr>}
        </tbody>
      </table>
      {offen && <DokumentDialog id={offen.id} datei={offen.datei} onClose={() => { setOffen(null); reload(); }} />}
    </section>
  );
}
