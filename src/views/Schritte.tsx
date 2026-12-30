// What usually comes next for a paper in the inbox: the running task or project it belongs to, notice, case with deadline,
// answer, changed contact details, the page where it is entered.
// Everything is filled in from the paper; nothing happens before the click (E-25).
import { useState } from 'react';
import { call, datum, fehler, type Row } from '../api';
import { useLoad } from '../useLoad';
import { useNavi } from '../navi';
import { bestaetigen } from '../frage';
import { Kuendigung } from './Vertragsaktionen';

const FELD: Record<string, string> = { iban: 'IBAN', email: 'E-Mail', telefon: 'Telefon', mobil: 'Mobil', strasse: 'Straße', plz: 'PLZ', ort: 'Ort' };
// The letters that answer this kind (titles in src/briefvorlagen.ts).
export const ANTWORTEN: Record<string, string[]> = {
  'Mängelanzeige': ['Bestätigung einer Mängelanzeige', 'Antwort auf eine Mietminderung (§ 536 BGB)'],
  Widerspruch: ['Antwort auf Einwendungen zur Betriebskostenabrechnung'],
  Belegeinsicht: ['Belegeinsicht zur Betriebskostenabrechnung (§ 556 Abs. 4 BGB)'],
  Anfrage: ['Rückfrage zur Untervermietung (§ 553 BGB)', 'Erlaubnis zur Untervermietung (§ 553 BGB)', 'Zustimmung zur Tierhaltung', 'Erlaubnis für Umbauten durch Mieter (§ 554 BGB)'],
};

export function Schritte(props: { dok: Row; werte: Row; sichern: () => Promise<boolean>; onGeaendert: () => void }) {
  const { dok, werte } = props;
  const navi = useNavi();
  const auswahl = { typ: werte.typ || null, person_id: werte.person_id || null, einheit_id: werte.einheit_id || null, objekt_id: werte.objekt_id || null, faellig: werte.faellig || null };
  const [s, laden] = useLoad<Row | null>(() => call('dokumentSchritte', dok.id, auswahl), [dok.id, dok.analyse, dok.vorgang_id, JSON.stringify(auswahl)]);
  const [kuendigung, setKuendigung] = useState<Row | null>(null);
  const [arbeitet, setArbeitet] = useState(false);
  if (!s) return null;
  // Each step stores the form first, so nothing typed is lost and the step works with what the user sees.
  const tun = async (f: () => Promise<void>) => {
    setArbeitet(true);
    try { if (await props.sichern()) await f(); } catch (e) { fehler(e); } finally { setArbeitet(false); }
  };
  const uebernehmen = (x: Row) => tun(async () => {
    if (x.feld === 'iban' && !await bestaetigen(`IBAN ändern?\n\nbisher: ${x.alt ?? '–'}\nneu: ${x.neu}\n\nGefälschte Schreiben mit neuer Bankverbindung sind ein häufiger Betrug. Bitte vorher unter der bisher bekannten Telefonnummer nachfragen, nicht unter einer Nummer aus dem Schreiben.`,
      { titel: 'Bankverbindung ändern', ja: 'Nachgefragt – übernehmen' })) return;
    await call('save', 'personen', { id: werte.person_id, [x.feld]: x.neu });
    laden(); props.onGeaendert();
  });
  // The house of the task or project comes along where the paper has none yet.
  const zuordnen = (x: Row) => tun(async () => {
    await call('dokumentSpeichern', { id: dok.id, [`${x.art}_id`]: x.id, ...(!werte.objekt_id && x.objekt_id ? { objekt_id: x.objekt_id } : {}) });
    laden(); props.onGeaendert();
  });
  const antworten = ANTWORTEN[werte.typ] ?? [];
  const schreiben = (vorlage: string) => tun(async () => {
    sessionStorage.setItem('briefAn', JSON.stringify([s.brief.an]));
    sessionStorage.setItem('briefVorlage', JSON.stringify({ titel: vorlage, datum: s.brief.datum }));
    navi.zu({ seite: 'briefe', objektId: werte.objekt_id, modus: s.brief.an.startsWith('e') ? 'weg' : 'miete' });
  });
  return (
    <div className="hinweisbox klein dok-schritte">
      <b>Nächste Schritte</b>
      {s.laufend.map((x: Row) => (
        <div key={x.art + x.id} className="dok-schritt">
          <span>Gehört vermutlich {x.art === 'projekt' ? 'zum Projekt' : 'zum Vorgang'} <b>„{x.titel}“</b> ({x.grund}).</span>
          <button disabled={arbeitet} onClick={() => zuordnen(x)}>Zuordnen</button>
        </div>
      ))}
      {s.daten.map((x: Row) => (
        <div key={x.feld} className="dok-schritt">
          <span>{FELD[x.feld]}: <s>{x.alt || 'leer'}</s> → <b>{x.neu}</b></span>
          <button disabled={arbeitet} onClick={() => uebernehmen(x)}>Übernehmen…</button>
        </div>
      ))}
      <div className="dok-schritt-knoepfe">
        {s.kuendigung && !s.kuendigung.erfasst && <button className="primary" disabled={arbeitet} onClick={() => tun(async () => {
          const a = await call<Row>('vertragAkte', 'miete', s.kuendigung.vertrag_id);
          setKuendigung({ vertrag: a.vertrag, einheit: a.einheit });
        })}>Kündigung erfassen…</button>}
        {s.weiter && <button disabled={arbeitet} onClick={() => tun(async () => navi.zu({ seite: s.weiter.seite, objektId: werte.objekt_id }))}>{s.weiter.text}…</button>}
        {s.vorgang && (s.vorgang.id
          ? <button onClick={() => navi.zu({ vorgang: s.vorgang.id, objektId: werte.objekt_id } as Parameters<typeof navi.zu>[0])}>Vorgang öffnen</button>
          : <button disabled={arbeitet} title={`${s.vorgang.titel}${s.vorgang.faellig ? `, fällig am ${datum(s.vorgang.faellig)}` : ''}. Das Schreiben hängt daran.`}
            onClick={() => tun(async () => { await call('vorgangAusDokument', dok.id, s.vorgang); laden(); props.onGeaendert(); window.dispatchEvent(new Event('hv-daten')); })}>
            Vorgang anlegen{s.vorgang.prioritaet === 1 ? ' (dringend)' : ''}{s.vorgang.faellig ? `, bis ${datum(s.vorgang.faellig)}` : ''}</button>)}
        {s.brief && antworten.map((v) => <button key={v} disabled={arbeitet} onClick={() => schreiben(v)}>{v.replace(/ \(§.*$/, '')}…</button>)}
      </div>
      {s.kuendigung?.erfasst && <span>Die Kündigung ist erfasst, das Mietverhältnis endet am {datum(s.kuendigung.erfasst)}. Dieses Schreiben kannst du ablegen.</span>}
      {werte.typ === 'Kündigung' && !s.kuendigung && <span>Für die Kündigung bitte Person und Wohnung wählen; dann lässt sie sich mit Frist und Bestätigungsschreiben erfassen.</span>}
      {kuendigung && <Kuendigung vertrag={kuendigung.vertrag} einheit={kuendigung.einheit} vorgabe={{ ...s.kuendigung, dokument_id: dok.id }} onClose={() => { setKuendigung(null); laden(); props.onGeaendert(); }} />}
    </div>
  );
}
