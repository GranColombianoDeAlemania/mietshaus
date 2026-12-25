// The strip of a repair on its task (E-28): reported, quote, order, done, invoice, paid. Every step ticks itself from the
// data (electron/schaden.cjs); below it what is known and the one next move. Nothing is booked, paid or sent without a click.
// Done by the owners themselves (E-33) it is short: reported, planned, done, with photos before and after.
import { useEffect, useState } from 'react';
import * as I from 'lucide-react';
import { betrag, call, datum, euro, fehler, heute, parseCent, personName, type Row } from '../api';
import { useLoad } from '../useLoad';
import { Dialog } from '../ui';
import { Kette, type KettenSchritt } from '../Ablauf';
import { Galerie } from '../Galerie';
import { L, useNavi } from '../navi';
import { bestaetigen } from '../frage';
import { istGebucht, rechnungenUeberweisen, zahlText } from '../ueberweisen';
import { Belegbuchung, DokumentDialog } from './Archiv';

const feldEuro = (ct: number | null | undefined) => (ct == null ? '' : (ct / 100).toFixed(2).replace('.', ','));

// A quote or an order. The firm is picked from the address book by its name or typed in.
function PostenDialog(props: { vorgangId: number; art: 'angebot' | 'auftrag'; x: Row; onClose: () => void; onFertig: () => void }) {
  const [personen] = useLoad<Row[]>(() => call('personen'), []);
  const [f, setF] = useState<Row>({ datum: heute(), ...props.x, firma: props.x.firma ?? props.x.firma_name ?? '', betrag: feldEuro(props.x.betrag_ct) });
  const set = (k: string, v: string) => setF((alt) => ({ ...alt, [k]: v }));
  const auftrag = props.art === 'auftrag';
  const name = String(f.firma).trim();
  const person = personen?.find((p) => personName(p) === name || p.firma === name);
  const speichern = async () => {
    try {
      await call('schadenPosten', props.vorgangId, { id: f.id, art: props.art, firma: name, person_id: person?.id ?? null, datum: f.datum, betrag_ct: String(f.betrag).trim() ? parseCent(f.betrag) : null,
        titel: f.titel, notiz: f.notiz, dokument_id: f.dokument_id ?? null, termin_datum: f.termin_datum || null, termin_uhrzeit: f.termin_uhrzeit || null });
      props.onFertig();
    } catch (e) { fehler(e); }
  };
  return (
    <Dialog titel={`${auftrag ? 'Auftrag' : 'Angebot'} ${f.id ? 'ändern' : 'eintragen'}`} onClose={props.onClose}
      aktionen={<button className="primary" disabled={!name || (!auftrag && !String(f.betrag).trim())} onClick={speichern}>Speichern</button>}>
      <div className="maske zwei">
        <label className="breit">Firma<input list="schaden-firmen" autoFocus value={f.firma} onChange={(e) => set('firma', e.target.value)} />
          <datalist id="schaden-firmen">{personen?.filter((p) => p.firma).map((p) => <option key={p.id} value={p.firma} />)}</datalist></label>
        <label>{auftrag ? 'Betrag brutto (leer = nach Aufwand)' : 'Betrag brutto'}<input inputMode="decimal" value={f.betrag} onChange={(e) => set('betrag', e.target.value)} /></label>
        <label>{auftrag ? 'Beauftragt am' : 'Angebot vom'}<input type="date" value={f.datum} onChange={(e) => set('datum', e.target.value)} /></label>
        {auftrag && <>
          <label>Termin vor Ort<input type="date" value={f.termin_datum ?? ''} onChange={(e) => set('termin_datum', e.target.value)} /></label>
          <label>Uhrzeit<input type="time" value={f.termin_uhrzeit ?? ''} disabled={!f.termin_datum} onChange={(e) => set('termin_uhrzeit', e.target.value)} /></label>
        </>}
        <label className="breit">Notiz<input value={f.notiz ?? ''} onChange={(e) => set('notiz', e.target.value)} /></label>
      </div>
      {auftrag && <p className="klein hinweis">Der Auftrag wird nur hier vermerkt. Der Firma schreibst du danach mit „Auftrag schreiben“. Ein Termin steht auch im Kalender.</p>}
    </Dialog>
  );
}

// 90 minutes are „1,5“ hours; null when nothing is entered, NaN when it is no number.
const stundenText = (min: number | null | undefined) => (min == null ? '' : (min / 60).toLocaleString('de-DE', { maximumFractionDigits: 2 }));
const minutenAus = (s: string) => { const t = s.trim().replace(',', '.'); return !t ? null : /^\d+(\.\d+)?$/.test(t) ? Math.round(Number(t) * 60) : NaN; };

// The owners' own work: when, who, how long. Only a note – no amount is booked.
function PlanDialog(props: { vorgangId: number; planung: Row; wer: string; onClose: () => void; onFertig: () => void }) {
  const [benutzer] = useLoad<Row[]>(() => call<Row[]>('benutzerListe').catch(() => []), []);
  const [f, setF] = useState<Row>({ ...props.planung, wer: props.planung.wer ?? props.wer, stunden: stundenText(props.planung.minuten) });
  const set = (k: string, v: string) => setF((alt) => ({ ...alt, [k]: v }));
  const minuten = minutenAus(String(f.stunden));
  const speichern = async () => {
    try {
      await call('schadenPlanung', props.vorgangId, { termin_datum: f.termin_datum || null, termin_uhrzeit: (f.termin_datum && f.termin_uhrzeit) || null, wer: f.wer, minuten });
      props.onFertig();
    } catch (e) { fehler(e); }
  };
  return (
    <Dialog titel="Eigene Arbeit" onClose={props.onClose} aktionen={<button className="primary" disabled={Number.isNaN(minuten)} onClick={speichern}>Speichern</button>}>
      <div className="maske zwei">
        <label>Termin<input type="date" autoFocus value={f.termin_datum ?? ''} onChange={(e) => set('termin_datum', e.target.value)} /></label>
        <label>Uhrzeit<input type="time" disabled={!f.termin_datum} value={f.termin_uhrzeit ?? ''} onChange={(e) => set('termin_uhrzeit', e.target.value)} /></label>
        <label>Wer macht es<input list="schaden-wer" value={f.wer ?? ''} onChange={(e) => set('wer', e.target.value)} />
          <datalist id="schaden-wer">{benutzer?.map((b) => <option key={b.id} value={b.name} />)}</datalist></label>
        <label>Stunden<input inputMode="decimal" placeholder="z. B. 1,5" value={f.stunden} aria-invalid={Number.isNaN(minuten)} onChange={(e) => set('stunden', e.target.value)} />
          {Number.isNaN(minuten) && <span className="klein fehlertext">Bitte eine Zahl eingeben, zum Beispiel 1,5.</span>}</label>
      </div>
      <p className="klein hinweis">Der Termin steht auch im Kalender. Die Stunden sind nur eine Notiz für euch, gebucht wird nichts.</p>
    </Dialog>
  );
}

// What was handed in to the insurance; a credit note lowers it.
const eingereichtCt = (akte: Row): number => akte.rechnungen.filter((r: Row) => akte.fall?.eingereicht.includes(r.id)).reduce((s: number, r: Row) => s + (r.typ === 'Gutschrift' ? -r.betrag_ct : r.betrag_ct), 0);

// The insurance side: saved field by field.
function Versicherung(props: { akte: Row; tun: (f: () => Promise<unknown>) => void; onBrief: () => void }) {
  const { fall, policen, rechnungen, vorgang_id } = props.akte;
  const sichern = (x: Row) => props.tun(() => call('schadenVersicherung', vorgang_id, x));
  const [geld, setGeld] = useState(feldEuro(fall.erstattet_ct));
  const [nummer, setNummer] = useState(fall.schadennummer ?? '');
  const summe = eingereichtCt(props.akte);
  return (
    <div className="schaden-versicherung">
      <div className="maske zwei">
        <label className="breit">Versicherung
          <select value={fall.versicherung_id ?? ''} onChange={(e) => sichern({ versicherung_id: Number(e.target.value) || null })}>
            <option value="">– wählen –</option>{policen.map((p: Row) => <option key={p.id} value={p.id}>{[p.art, p.gesellschaft, p.police].filter(Boolean).join(' · ')}</option>)}
          </select>
          {!policen.length && <span className="klein hinweis">Für dieses Haus ist keine Versicherung eingetragen (Seite „Versicherungen“).</span>}
        </label>
        <label>Schadentag<input type="date" value={fall.schadentag ?? ''} onChange={(e) => sichern({ schadentag: e.target.value || null })} /></label>
        <label>Gemeldet am<input type="date" value={fall.gemeldet_am ?? ''} onChange={(e) => sichern({ gemeldet_am: e.target.value || null })} /></label>
        <label>Schadennummer<input value={nummer} onChange={(e) => setNummer(e.target.value)} onBlur={() => nummer !== (fall.schadennummer ?? '') && sichern({ schadennummer: nummer })} /></label>
        <span />
        <label>Erstattet (€)<input inputMode="decimal" value={geld} onChange={(e) => setGeld(e.target.value)} onBlur={() => geld !== feldEuro(fall.erstattet_ct) && sichern({ erstattet_ct: geld.trim() ? parseCent(geld) : null })} /></label>
        <label>Erstattet am<input type="date" value={fall.erstattet_am ?? ''} onChange={(e) => sichern({ erstattet_am: e.target.value || null })} /></label>
      </div>
      {!!rechnungen.length && <div role="group" aria-label="Eingereichte Rechnungen"><span className="klein">Eingereicht:</span>
        {rechnungen.map((r: Row) => <label key={r.id} className="check klein"><input type="checkbox" checked={fall.eingereicht.includes(r.id)}
          onChange={(e) => sichern({ eingereicht: e.target.checked ? [...fall.eingereicht, r.id] : fall.eingereicht.filter((x: number) => x !== r.id) })} /> {r.titel} ({euro(r.betrag_ct)})</label>)}
        {summe > 0 && <p className="klein hinweis">Zusammen {euro(summe)}{fall.selbstbehalt_ct ? `, vereinbarter Selbstbehalt ${euro(fall.selbstbehalt_ct)}` : ''}.</p>}</div>}
      <p className="klein hinweis">Die Erstattung wird hier nur vermerkt. Gebucht wird sie über den Kontoauszug.
        {props.akte.objekt.art !== 'weg' && ' Steuer bei vermieteten Häusern: Soweit du die Reparatur als Werbungskosten abziehst, buche die Erstattung als „Sonstige Einnahmen“. Im Zweifel den Steuerberater fragen.'}</p>
      <button onClick={props.onBrief}>Schadensmeldung schreiben…</button>
    </div>
  );
}

export function Schadensakte(props: { aufgabe: Row; onSelbst: (selbst: boolean) => void; onGeaendert: () => void; onErledigen: () => void; onNavigiert: () => void }) {
  const navi = useNavi();
  const v = props.aufgabe;
  const [a, laden] = useLoad<Row | null>(() => call('schadensakte', v.id), [v.id, v.kategorie, v.status]);
  const [dialog, setDialog] = useState<{ art: 'angebot' | 'auftrag'; x: Row } | null>(null);
  const [dok, setDok] = useState<Row | null>(null);
  const [buchen, setBuchen] = useState<Row | null>(null);
  const [planen, setPlanen] = useState(false);
  const selbst = !!a?.selbst;
  useEffect(() => { props.onSelbst(selbst); }, [selbst]);
  if (!a) return null;
  const neu = () => { laden(); props.onGeaendert(); window.dispatchEvent(new Event('hv-daten')); };
  const tun = async (f: () => Promise<unknown>) => { try { await f(); neu(); } catch (e) { fehler(e); laden(); } };

  // ---------- letters, filled in from here and filed with this task ----------
  const auftrag: Row | undefined = a.auftraege.at(-1);
  const ort = a.einheit ?? 'Gebäude';
  const brief = (titel: string, an: string | null, werte: Record<string, string | null | undefined>) => {
    sessionStorage.setItem('briefAn', JSON.stringify(an ? [an] : []));
    sessionStorage.setItem('briefVorlage', JSON.stringify({ titel, datum: null, werte: Object.fromEntries(Object.entries(werte).filter(([, w]) => w)), vorgang: { id: v.id, titel: v.titel, einheit_id: v.einheit_id ?? null } }));
    navi.zu({ seite: 'briefe', objektId: a.objekt.id, modus: a.objekt.art === 'weg' ? 'weg' : 'miete' });
    props.onNavigiert();
  };
  const anFirma = (x?: Row) => (x?.person_id ? `p${x.person_id}` : null);
  const anMieter = a.mieter ? `${a.mieter.typ === 'miete' ? 'm' : 'e'}${a.mieter.id}` : null;
  const wer = auftrag?.firma_name;
  const eingereicht = eingereichtCt(a);
  const wann = auftrag?.termin_datum ? `am ${datum(auftrag.termin_datum)}${auftrag.termin_uhrzeit ? ` um ${auftrag.termin_uhrzeit} Uhr` : ''}` : '';
  const zuBelegen = a.belege as Row[];

  const annehmen = async (x: Row) => {
    const andere = a.angebote.filter((y: Row) => y.id !== x.id && y.status === 'offen').map((y: Row) => `${y.firma_name} (${euro(y.betrag_ct)})`);
    if (await bestaetigen(`Angebot von ${x.firma_name} über ${euro(x.betrag_ct)} annehmen? Daraus wird der Auftrag.${andere.length ? ` Abgelehnt werden: ${andere.join(', ')}.` : ''} Die Firmen werden dadurch nicht benachrichtigt.`, { ja: 'Annehmen' }))
      tun(() => call('schadenAngebotAnnehmen', x.id));
  };
  const loeschen = async (x: Row) => { if (await bestaetigen(`${x.art === 'auftrag' ? 'Auftrag' : 'Angebot'} von ${x.firma_name} löschen?${x.termin_datum ? ' Der Termin im Kalender geht mit.' : ''}`, { ja: 'Löschen' })) tun(() => call('schadenPostenLoeschen', x.id)); };
  const plan: Row = a.planung;
  const zurFirma = async () => {
    if (!plan.termin_datum || await bestaetigen(`Soll eine Firma die Reparatur machen? Euer Termin am ${datum(plan.termin_datum)} wird aus dem Kalender gelöscht.`, { ja: 'Firma beauftragen' })) tun(() => call('schadenSelbst', v.id, false));
  };
  const belegBuchen = async (r: Row) => { try { setBuchen(await call('dokument', r.id)); } catch (e) { fehler(e); } };
  const ueberweisen = async (r: Row) => { try { if (await rechnungenUeberweisen(await call('get', 'objekte', a.objekt.id), [r])) neu(); } catch (e) { fehler(e); } };
  const primaer = (k: string) => (a.naechster === k ? 'primary' : undefined);
  const angebotOffen = ['angebot', 'auftrag'].includes(a.naechster);

  if (!a.objekt) return <section className="blatt-abschnitt schadensakte" aria-label="Ablauf der Reparatur"><p className="klein hinweis">Wähle unter „Bearbeiten“ das Haus. Dann steht hier der Ablauf der Reparatur.</p></section>;
  return (
    <section className="blatt-abschnitt schadensakte" aria-label="Ablauf der Reparatur">
      <Kette name="Ablauf der Reparatur" naechster={a.naechster} schritte={a.schritte.map((s: Row) => ({ ...s, key: s.schluessel, titel: s.name, stand: s.stand === 'entfaellt' ? 'entfällt' : s.stand,
        text: s.stand === 'hand' ? 'von Hand' : s.stand === 'entfaellt' ? 'ohne' : s.stand === 'offen' ? null : datum(s.am).replace(/\d\d(\d\d)$/, '$1') })) as KettenSchritt[]} />
      {a.hinweise.map((h: Row, i: number) => <p key={i} className="hinweisbox klein">{h.text}{h.art === 'bauabzug' && h.person_id && <> <L zu={{ person: h.person_id }}>Bescheinigung bei der Firma eintragen →</L></>}</p>)}

      {selbst && <>
        <p className="klein schaden-selbst"><b>Wir machen es selbst</b>
          {!!(plan.wer || plan.termin_datum || plan.minuten != null) && <span className="hinweis">{[plan.wer, plan.termin_datum && `Termin ${datum(plan.termin_datum)}${plan.termin_uhrzeit ? `, ${plan.termin_uhrzeit} Uhr` : ''}`,
            plan.minuten != null && `${stundenText(plan.minuten)} Std.`].filter(Boolean).join(' · ')}</span>}</p>
        <div className="schaden-fotos">
          {(['vorher', 'nachher'] as const).map((phase) => (
            <div key={phase} role="group" aria-label={`Fotos ${phase}`}><h4>{phase === 'vorher' ? 'Vorher' : 'Nachher'}</h4>
              <Galerie kompakt filter={{ vorgang_id: v.id, bildphase: phase }} onGeaendert={neu} umlegen={[[phase === 'vorher' ? 'Als „Nachher“' : 'Als „Vorher“', phase === 'vorher' ? 'nachher' : 'vorher'], ['Zu den übrigen', null]]}
                ablage={{ vorgang_id: v.id, objekt_id: a.objekt.id, ...(v.einheit_id ? { einheit_id: v.einheit_id } : {}), ...(v.projekt_id ? { projekt_id: v.projekt_id } : {}), bildphase: phase }} /></div>
          ))}
        </div>
      </>}

      {!!(a.angebote.length || a.angebotsbelege.length) && <><h4>Angebote</h4>
        <ul className="schaden-liste">
          {a.angebote.map((x: Row) => (
            <li key={x.id} className={x.status === 'abgelehnt' ? 'inaktiv' : ''}>
              <span><b>{x.firma_name}</b> <span className="klein hinweis">vom {datum(x.datum)}{x.status !== 'offen' ? ` · ${x.status}` : ''}{x.notiz ? ` · ${x.notiz}` : ''}</span></span>
              <b className="num">{betrag(x.betrag_ct)} €</b>
              <span className="buttons">
                {x.dokument_id && <button className="link klein" onClick={() => setDok({ id: x.dokument_id, datei: x.datei })}>Beleg</button>}
                {x.status === 'offen' && !a.auftraege.length && <button onClick={() => annehmen(x)}>Annehmen</button>}
                {x.status !== 'angenommen' && <button className="icon" aria-label={`Angebot von ${x.firma_name} löschen`} title="Löschen" onClick={() => loeschen(x)}><I.X size={13} /></button>}
              </span>
            </li>
          ))}
          {a.angebotsbelege.map((d: Row) => (
            <li key={`d${d.id}`}><span><b>{d.absender ?? d.titel}</b> <span className="klein hinweis">Dokument „{d.titel}“</span></span><b className="num">{d.betrag_ct != null ? `${betrag(d.betrag_ct)} €` : ''}</b>
              <span className="buttons"><button onClick={() => setDialog({ art: 'angebot', x: { firma: d.absender, betrag_ct: d.betrag_ct, datum: d.datum ?? heute(), dokument_id: d.id } })}>Als Angebot eintragen</button></span></li>
          ))}
        </ul></>}

      {!!a.auftraege.length && <><h4>Auftrag</h4>
        <ul className="schaden-liste">
          {a.auftraege.map((x: Row) => (
            <li key={x.id}>
              <span><b>{x.firma_name}</b> <span className="klein hinweis">vom {datum(x.datum)}{x.termin_datum ? ` · Termin ${datum(x.termin_datum)}${x.termin_uhrzeit ? `, ${x.termin_uhrzeit} Uhr` : ''}` : ''}{x.erledigt_am ? ` · erledigt am ${datum(x.erledigt_am)}` : ''}</span></span>
              <b className="num">{x.betrag_ct != null ? `${betrag(x.betrag_ct)} €` : 'nach Aufwand'}</b>
              <span className="buttons">
                {x.erledigt_am ? <button className="link klein" onClick={() => tun(() => call('schadenErledigt', x.id, null))}>doch offen</button>
                  : <button className={primaer('erledigt')} onClick={() => tun(() => call('schadenErledigt', x.id))}>Arbeit erledigt</button>}
                <button className="link klein" onClick={() => setDialog({ art: 'auftrag', x })}>{x.termin_datum ? 'Ändern…' : 'Termin…'}</button>
                <button className="icon" aria-label={`Auftrag an ${x.firma_name} löschen`} title="Löschen" onClick={() => loeschen(x)}><I.X size={13} /></button>
              </span>
            </li>
          ))}
        </ul></>}

      {!!a.rechnungen.length && <><h4>Rechnungen</h4>
        <ul className="schaden-liste">
          {a.rechnungen.map((r: Row) => (
            <li key={r.id}>
              <span><button className="link" onClick={() => setDok(r)}>{r.titel}</button> <span className="klein hinweis">{[r.typ === 'Gutschrift' && 'Gutschrift', r.absender, datum(r.datum), !istGebucht(r) && r.faellig && `fällig ${datum(r.faellig)}`].filter(Boolean).join(' · ')}</span>
                {zahlText(r) && <span className={`klein schaden-zahlung ${r.zahlweg ?? ''}`}>{r.zahlweg === 'konto' && <I.Landmark size={12} aria-hidden="true" />} {zahlText(r)}</span>}</span>
              <b className="num">{betrag(r.typ === 'Gutschrift' ? -r.betrag_ct : r.betrag_ct)} €</b>
              <span className="buttons">
                {!istGebucht(r) && r.typ === 'Rechnung' && r.iban && <button onClick={() => ueberweisen(r)} title="Überweisungsdatei für das Online-Banking">Überweisen…</button>}
                {!istGebucht(r) && <button className={primaer('bezahlt')} disabled={r.betrag_ct == null} title={r.betrag_ct == null ? 'Der Betrag fehlt noch am Dokument' : undefined} onClick={() => belegBuchen(r)}>Buchen…</button>}
                {!istGebucht(r) && <button className="icon" aria-label={`${r.titel} von der Aufgabe lösen`} title="Von der Aufgabe lösen" onClick={() => tun(() => call('schadenBeleg', v.id, r.id, false))}><I.X size={13} /></button>}
              </span>
            </li>
          ))}
        </ul>
        {a.abweichung && a.abweichung.differenz_ct < 0 && <p className="klein hinweis">Beauftragt {euro(a.abweichung.auftrag_ct)}, berechnet {euro(a.abweichung.rechnung_ct)}, Unterschied {euro(a.abweichung.differenz_ct)}.</p>}</>}

      <div className="chips schaden-knoepfe">
        {selbst && <button className={primaer('geplant')} onClick={() => setPlanen(true)}>{v.status === 'erledigt' ? 'Stunden eintragen…' : plan.termin_datum ? 'Termin und Stunden…' : 'Termin festlegen…'}</button>}
        {selbst && v.status !== 'erledigt' && <button className={primaer('erledigt')} onClick={props.onErledigen}>Reparatur erledigt</button>}
        {!selbst && !a.auftraege.length && <button className={angebotOffen && !a.angebote.length ? 'primary' : undefined} onClick={() => setDialog({ art: 'auftrag', x: {} })}>Auftrag erteilen…</button>}
        {!selbst && !a.auftraege.length && <button onClick={() => setDialog({ art: 'angebot', x: {} })}>Angebot eintragen…</button>}
        {!!zuBelegen.length && (
          <select aria-label="Rechnung oder Angebot dieses Hauses zuordnen" className="chip-wahl" value="" onChange={(e) => tun(() => call('schadenBeleg', v.id, Number(e.target.value)))}>
            <option value="">Beleg zuordnen…</option>
            {zuBelegen.map((d) => <option key={d.id} value={d.id}>{d.passt ? '★ ' : ''}{[d.typ, d.absender, d.betrag_ct != null && euro(d.betrag_ct), datum(d.datum)].filter(Boolean).join(' · ')}</option>)}
          </select>
        )}
        {selbst ? v.status !== 'erledigt' && <button onClick={zurFirma}>Doch eine Firma</button>
          : !a.auftraege.length && !a.angebote.length && v.status !== 'erledigt' && <button onClick={() => tun(() => call('schadenSelbst', v.id, true))}>Wir machen es selbst</button>}
        {!a.naechster && v.status !== 'erledigt' && <button className="primary" onClick={props.onErledigen}>Aufgabe abschließen</button>}
      </div>

      {(!selbst || (a.mieter?.typ === 'miete' && a.objekt.art !== 'weg') || !!a.briefe.length) && <h4>Schreiben</h4>}
      <div className="chips schaden-knoepfe">
        {a.mieter?.typ === 'miete' && a.objekt.art !== 'weg' && <button onClick={() => brief('Bestätigung einer Mängelanzeige', anMieter, { 'Datum der Meldung': datum(a.gemeldet), 'Beschreibung des Mangels': a.beschreibung,
          'nächster Schritt': wer ? `Die Firma ${wer} ist beauftragt${wann ? ` und kommt ${wann}` : ' und meldet sich bei Ihnen'}.` : null })}>Meldung bestätigen…</button>}
        {a.mieter && wer && <button onClick={() => brief('Handwerkertermin ankündigen', anMieter, { 'Beschreibung der Arbeiten': a.beschreibung, 'Datum des Termins': auftrag!.termin_datum ? datum(auftrag!.termin_datum) : null, Uhrzeit: auftrag!.termin_uhrzeit, Namen: wer })}>Termin ankündigen…</button>}
        {!selbst && !a.auftraege.length && <button onClick={() => brief('Angebot anfordern', null, { 'Beschreibung der Arbeiten': a.beschreibung })}>Angebot anfordern…</button>}
        {auftrag && <button onClick={() => { const q = a.angebote.find((x: Row) => x.id === auftrag.angebot_id); brief('Auftrag an Handwerker', anFirma(auftrag), { 'Wohnung oder': ort, 'Beschreibung der Arbeiten': a.beschreibung,
          'Angebot vom': q ? `Ihr Angebot vom ${datum(q.datum)}` : auftrag.betrag_ct == null ? 'nach Aufwand' : null, Betrag: auftrag.betrag_ct != null ? betrag(auftrag.betrag_ct) : null }); }}>Auftrag schreiben…</button>}
      </div>
      {!!a.briefe.length && <ul className="schaden-liste">{a.briefe.map((b: Row) => <li key={b.id}><span><button className="link" onClick={() => setDok(b)}>{b.titel}</button> <span className="klein hinweis">{datum(b.am)}</span></span></li>)}</ul>}

      <label className="check"><input type="checkbox" checked={!!a.fall} onChange={async (e) => {
        if (e.target.checked) return tun(() => call('schadenVersicherung', v.id, { versicherung_id: a.policen.length === 1 ? a.policen[0].id : null }));
        if (!(a.fall.gemeldet_am || a.fall.schadennummer || a.fall.erstattet_ct != null) || await bestaetigen('Die Angaben zur Versicherung löschen?', { ja: 'Löschen' })) tun(() => call('schadenVersicherung', v.id, null));
      }} /> Versicherungsfall</label>
      {a.fall && <Versicherung key={a.fall.id} akte={a} tun={tun} onBrief={() => brief('Schadensmeldung an die Versicherung', null, { Versicherungsnummer: a.fall.police, 'Schadenstag und': a.fall.schadentag ? datum(a.fall.schadentag) : null,
        'Wohnung oder': ort, 'Beschreibung des Schadens': a.beschreibung, 'Betrag oder': eingereicht ? `${euro(eingereicht)} laut Rechnung` : auftrag?.betrag_ct != null ? `${euro(auftrag.betrag_ct)} laut Auftrag` : 'noch offen',
        Anlagen: a.rechnungen.filter((r: Row) => a.fall.eingereicht.includes(r.id)).map((r: Row) => r.titel).join(', ') })} />}

      {dialog && <PostenDialog vorgangId={v.id} art={dialog.art} x={dialog.x} onClose={() => setDialog(null)} onFertig={() => { setDialog(null); neu(); }} />}
      {planen && <PlanDialog vorgangId={v.id} planung={plan} wer={v.zustaendig_name ?? ''} onClose={() => setPlanen(false)} onFertig={() => { setPlanen(false); neu(); }} />}
      {dok && <DokumentDialog id={dok.id} datei={dok.datei} onClose={() => { setDok(null); neu(); }} />}
      {buchen && <Dialog titel="Rechnung buchen" onClose={() => setBuchen(null)}><Belegbuchung dok={buchen} kategorie="instandhaltung" onFertig={() => { setBuchen(null); neu(); }} onAbbruch={() => setBuchen(null)} /></Dialog>}
    </section>
  );
}
