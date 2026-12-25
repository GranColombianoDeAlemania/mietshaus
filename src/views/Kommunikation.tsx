// Letters and mail merge from templates, document archive, cases and appointments.
import { useEffect, useState } from 'react';
import { alleNamen, anrede, call, datum, euro, fehler, heute, inTagen, personName, type Modus, type Row } from '../api';
import { useLoad } from '../useLoad';
import { useAktion } from '../aktion';
import { Liste } from '../Liste';
import { Tabs } from '../ui';
import { FormDialog, type Field } from '../Form';
import { absaetze, alsPdf, alsPdfAblegen, brief, briefAbsender, esc, empfaengerVon, zahlungsAbsender } from '../dokument';
import { auswahlVorlagen, fuellen, GRUPPEN, luecken, STANDARDVORLAGEN } from '../briefvorlagen';
import { girocode } from '../girocode';
import { L, useNavi } from '../navi';
import { bestaetigen, hinweis } from '../frage';
import { Aufgabenblatt } from './Aufgabenblatt';

export const PLATZHALTER: [string, string][] = [
  ['anrede', 'Briefanrede („Sehr geehrte Frau …,“)'], ['name', 'Vollständiger Name'], ['vorname', 'Vorname'], ['nachname', 'Nachname'],
  ['strasse', 'Straße des Empfängers'], ['plz_ort', 'PLZ und Ort des Empfängers'],
  ['objekt', 'Objektbezeichnung'], ['objekt_anschrift', 'Anschrift des Objekts'], ['einheit', 'Einheit'], ['lage', 'Lage der Einheit'],
  ['flaeche', 'Wohnfläche'], ['beginn', 'Vertrags-/Eigentumsbeginn'], ['ende', 'Vertragsende'],
  ['kaltmiete', 'Kaltmiete'], ['bk_vz', 'BK-Vorauszahlung'], ['hk_vz', 'HK-Vorauszahlung'], ['gesamtmiete', 'Gesamtmiete'],
  ['hausgeld', 'Hausgeld'], ['ruecklage', 'Rücklagenanteil'],
  ['rueckstand', 'Überfälliger Betrag'], ['offene_monate', 'Liste der offenen Monate mit Beträgen'],
  ['kaution', 'Vereinbarte Kaution'], ['kaution_bestand', 'Erfasste Kaution'], ['eigentuemer', 'Eigentümer der Einheit'],
  ['iban_objekt', 'IBAN des Objektkontos'], ['frist_14', 'Datum in 14 Tagen'], ['datum', 'Heutiges Datum'], ['verwalter', 'Name und Anschrift des Verwalters'],
];

const euroFmt = (ct: number) => euro(ct);
function werte(p: Row, v: Row | null, b: Row | null, objekt: Row, einst: Row, akte: Row | null = null): Record<string, string> {
  const offen = (akte?.op?.offen ?? []).filter((o: Row) => o.verzug >= 1);
  const frist = inTagen(14);
  return {
    anrede: anrede(p), name: alleNamen(p), vorname: p.vorname ?? '', nachname: p.nachname ?? '',
    strasse: p.strasse ?? '', plz_ort: [p.plz, p.ort].filter(Boolean).join(' '),
    objekt: objekt.bezeichnung, objekt_anschrift: [objekt.strasse, [objekt.plz, objekt.ort].filter(Boolean).join(' ')].filter(Boolean).join(', '),
    einheit: v?.einheit ?? '', lage: v?.lage ?? '', flaeche: v?.wohnflaeche != null ? String(v.wohnflaeche).replace('.', ',') : '',
    beginn: datum(v?.beginn), ende: datum(v?.ende),
    kaltmiete: b ? euro(b.kaltmiete_ct) : '', bk_vz: b ? euro(b.bk_vz_ct) : '', hk_vz: b ? euro(b.hk_vz_ct) : '',
    gesamtmiete: b && b.kaltmiete_ct != null ? euro((b.kaltmiete_ct ?? 0) + (b.bk_vz_ct ?? 0) + (b.hk_vz_ct ?? 0) + (b.sonstiges_ct ?? 0)) : '',
    hausgeld: b?.hausgeld_ct != null ? euro(b.hausgeld_ct) : '', ruecklage: b?.ruecklage_ct != null ? euro(b.ruecklage_ct) : '',
    rueckstand: euroFmt(akte?.vertrag?.ueberfaellig_ct ?? 0),
    offene_monate: offen.map((o: Row) => `${o.text} (fällig ${datum(o.datum)}): ${euro(o.offen_ct)}${o.status === 'teilweise bezahlt' ? ' – Rest' : ''}`).join('\n'),
    kaution: v?.kaution_ct != null ? euro(v.kaution_ct) : '', kaution_bestand: euro(akte?.kaution?.bestand_ct ?? 0),
    eigentuemer: akte?.eigentuemer?.name ?? '–',
    iban_objekt: objekt.iban ? `IBAN ${objekt.iban}` : '', frist_14: datum(frist),
    datum: datum(heute()), verwalter: [einst.verwalter_name, einst.verwalter_strasse, [einst.verwalter_plz, einst.verwalter_ort].filter(Boolean).join(' ')].filter(Boolean).join(', '),
  };
}
// Placeholders of the text that have no value for this recipient, by their description. Names that may well be empty are left out.
const DARF_FEHLEN = new Set(['ende', 'lage', 'vorname', 'eigentuemer', 'strasse', 'plz_ort']);
const ohneWert = (t: string, w: Record<string, string>) => [...new Set([...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))]
  .filter((k) => k in w && !w[k].trim() && !DARF_FEHLEN.has(k)).map((k) => PLATZHALTER.find(([p]) => p === k)?.[1] ?? k);
// Empty values leave no "()" and no space before a full stop or comma behind.
const ersetze = (t: string, w: Record<string, string>) => t.replace(/\{(\w+)\}/g, (m, k) => (k in w ? w[k] : m)).replace(/ \(\)/g, '').replace(/ +([.,;:])/g, '$1');

// One letter page. Certificates (category "Bescheinigung") carry no salutation and no closing, they end with their signature line.
function briefSeite(o: { text: string; betreff: string; kategorie?: string | null; p: Row; v: Row | null; b: Row | null; akte: Row | null; objekt: Row; einst: Row }) {
  const w = werte(o.p, o.v, o.b, o.objekt, o.einst, o.akte);
  const rumpf = ersetze(o.text, w);
  const formular = o.kategorie === 'Bescheinigung';
  // Templates may start with the salutation themselves; otherwise it is added.
  const mitAnrede = formular || /^\s*\{anrede\}/.test(o.text) || /^Sehr geehrte/.test(rumpf) ? rumpf : `${w.anrede}\n\n${rumpf}`;
  const schluss = formular ? '' : `<p class="unterschrift">Mit freundlichen Grüßen<br><br>${esc(o.einst.verwalter_name ?? '')}</p>`;
  // A letter that asks for the arrears gets a GiroCode for that amount (to the house's account).
  const rueckstand = o.akte?.vertrag?.ueberfaellig_ct ?? 0;
  const qr = !formular && /\{rueckstand\}/.test(o.text) && rueckstand > 0
    ? girocode(zahlungsAbsender(o.einst, o.objekt), rueckstand, `${o.v?.einheit ?? ''} Rückstand ${o.objekt.bezeichnung}`) : '';
  return brief({ absender: briefAbsender(o.einst, o.objekt, !!qr), empfaenger: o.p, betreff: ersetze(o.betreff, w), info: [['Objekt', o.objekt.bezeichnung], ...(o.v ? [['Einheit', o.v.einheit] as [string, string]] : [])],
    inhalt: `${absaetze(mitAnrede)}${qr}${schluss}` });
}

// Data of one contract for the placeholders.
async function vertragsdaten(typ: 'miete' | 'weg', v: Row) {
  const einheit = await call('get', 'einheiten', v.einheit_id);
  return {
    p: await empfaengerVon(v),
    v: { ...v, einheit: v.einheit ?? einheit.bezeichnung, lage: einheit.lage, wohnflaeche: einheit.wohnflaeche },
    b: await call('betraege', typ, v.id, heute()),
    akte: await call('vertragAkte', typ, v.id),
    objekt: await call('get', 'objekte', einheit.objekt_id),
  };
}

// A model letter for one contract straight from its page (the stored template if it was edited, else the built-in one).
// ablegen: filed with the contract instead of asking where to save it; returns the document's number.
export async function musterbrief(titel: string, typ: 'miete' | 'weg', vertrag: Row, ablegen = false): Promise<number | null> {
  try {
    const vorlage = (await call('liste', 'vorlagen', {}, 'titel') as Row[]).find((x) => x.titel === titel) ?? STANDARDVORLAGEN.find((x) => x.titel === titel);
    if (!vorlage) throw new Error(`Vorlage „${titel}“ nicht gefunden.`);
    const d = await vertragsdaten(typ, vertrag);
    if (/keine Mietrückstände/.test(vorlage.text) && (d.akte?.vertrag?.ueberfaellig_ct ?? 0) > 0
      && !await bestaetigen(`Es sind ${euro(d.akte.vertrag.ueberfaellig_ct)} überfällig – die Bescheinigung „keine Mietrückstände“ wäre falsch. Trotzdem erstellen?`)) return null;
    const einst = await call('einstellungen');
    const seiten = [briefSeite({ text: vorlage.text, betreff: vorlage.betreff ?? titel, kategorie: vorlage.kategorie, einst, ...d })];
    if (!ablegen) { await alsPdf(seiten, `${titel} ${alleNamen(d.p)}`); return null; }
    return (await alsPdfAblegen(seiten, `${titel} ${alleNamen(d.p)}`, { objekt_id: d.objekt.id, einheit_id: vertrag.einheit_id, person_id: vertrag.person_id, typ: 'Brief', titel: `${titel} ${alleNamen(d.p)}` })).id;
  } catch (e) { fehler(e); return null; }
}
export const BESCHEINIGUNGEN = STANDARDVORLAGEN.filter((v) => v.kategorie === 'Bescheinigung').map((v) => v.titel);

export function Briefe(props: { objekt: Row; modus: Modus }) {
  const [tab, setTab] = useState<'schreiben' | 'vorlagen'>('schreiben');
  return (
    <section>
      <div className="toolbar">
        <h1>Briefe & Serienbriefe</h1>
        <Tabs tabs={[['schreiben', 'Brief schreiben'], ['vorlagen', 'Vorlagen']]} value={tab} onChange={setTab} />
      </div>
      {tab === 'schreiben' ? <Schreiben objekt={props.objekt} modus={props.modus} /> : <Vorlagen />}
    </section>
  );
}

function Schreiben(props: { objekt: Row; modus: Modus }) {
  const [vorlagen, vorlagenNeu] = useLoad<Row[]>(() => call('liste', 'vorlagen', {}, 'titel'), []);
  const [adressbuch] = useLoad<Row[]>(() => call('personen'), []);
  const [mieter] = useLoad<Row[]>(() => call('vertraege', 'mietverhaeltnisse', props.objekt.id), [props.objekt.id]);
  const [eigner] = useLoad<Row[]>(() => call('vertraege', 'eigentum', props.objekt.id), [props.objekt.id]);
  const [kontakte] = useLoad<Row[]>(() => call('rollenListe', props.objekt.id), [props.objekt.id]);
  const [betreff, setBetreff] = useState('');
  const [text, setText] = useState('');
  const [kategorie, setKategorie] = useState<string | null>(null);
  const [titel, setTitel] = useState('');
  const [eingaben, setEingaben] = useState<Record<string, string>>({});
  const [speichernOffen, setSpeichernOffen] = useState(false);
  // People from the address book added for this letter (an authority, an insurance company).
  const [weitere, setWeitere] = useState<Row[]>([]);
  // A person or contract page can open this page with the recipient already ticked.
  const [auswahl, setAuswahl] = useState<Record<string, boolean>>(() => {
    try {
      const an = JSON.parse(sessionStorage.getItem('briefAn') ?? '[]');
      return Object.fromEntries(an.map((k: string) => [k, true]));
    } catch { return {}; }
  });

  const empfaenger = [
    ...(props.objekt.art !== 'weg' ? (mieter ?? []).filter((v) => v.aktuell).map((v) => ({ key: `m${v.id}`, typ: 'miete', v, person_id: v.person_id, label: `${v.name} – ${v.einheit}`, gruppe: 'Mieter' })) : []),
    ...(props.objekt.art !== 'miete' ? (eigner ?? []).filter((v) => v.aktuell).map((v) => ({ key: `e${v.id}`, typ: 'weg', v, person_id: v.person_id, label: `${v.name} – ${v.einheit}`, gruppe: 'Eigentümer' })) : []),
    ...(kontakte ?? []).map((k) => ({ key: `r${k.id}`, typ: null, v: null, person_id: k.person_id, label: `${k.name} (${k.rolle})`, gruppe: 'Ansprechpartner' })),
    ...weitere.map((p) => ({ key: `p${p.id}`, typ: null, v: null, person_id: p.id, label: personName(p), gruppe: 'Weitere' })),
  ];
  const gruppen = auswahlVorlagen((vorlagen ?? []) as Parameters<typeof auswahlVorlagen>[0], props.objekt.art);
  const felder = luecken(betreff, text);
  // Opened from a letter in the inbox: the fitting template, with the date of that letter in its gaps.
  const [vorwahl, setVorwahl] = useState<{ titel: string; datum: string | null; werte?: Record<string, string>; vorgang?: Row } | null>(() => {
    try { const v = JSON.parse(sessionStorage.getItem('briefVorlage') ?? 'null'); return v; } catch { return null; }
  });
  useEffect(() => {
    const v = vorwahl && vorlagen && gruppen.flatMap((g) => g.vorlagen).find((x) => x.titel === vorwahl.titel);
    if (!v) return;
    waehle(v.titel);
    if (vorwahl.datum) setEingaben(Object.fromEntries(luecken(v.betreff, v.text).filter((f) => ['Datum des Schreibens', 'Datum der Meldung'].includes(f.name)).map((f) => [f.schluessel, vorwahl.datum!])));
    // From a repair: its gaps by the beginning of their name; the letter is filed with that task (E-28).
    if (vorwahl.werte) setEingaben(Object.fromEntries(luecken(v.betreff, v.text).map((f) => [f.schluessel, Object.entries(vorwahl.werte!).find(([k]) => f.name.startsWith(k))?.[1] ?? '']).filter(([, w]) => w)));
    if (vorwahl.vorgang) setVorgang(vorwahl.vorgang);
    setVorwahl(null);
  }, [vorwahl, vorlagen]);
  // Taken over once the page stands: a render that React throws away must not use the presets up.
  useEffect(() => { sessionStorage.removeItem('briefAn'); sessionStorage.removeItem('briefVorlage'); }, []);
  const navi = useNavi();
  const [vorgang, setVorgang] = useState<Row | null>(null);
  // A person ticked by its number (p…): as a contact of the house when it is one, else added from the address book.
  useEffect(() => {
    if (!adressbuch || !kontakte) return;
    const offen = Object.keys(auswahl).filter((k) => /^p\d+$/.test(k) && auswahl[k] && !weitere.some((p) => `p${p.id}` === k));
    if (!offen.length) return;
    const neu = { ...auswahl };
    for (const k of offen) {
      const id = Number(k.slice(1)), kontakt = kontakte.find((x) => x.person_id === id);
      if (kontakt) { delete neu[k]; neu[`r${kontakt.id}`] = true; }
    }
    setWeitere((w) => [...w, ...adressbuch.filter((p) => neu[`p${p.id}`] && !w.some((x) => x.id === p.id))]);
    setAuswahl(neu);
  }, [adressbuch, kontakte]);
  const waehle = (t: string) => {
    const v = gruppen.flatMap((g) => g.vorlagen).find((x) => x.titel === t);
    setTitel(t); setEingaben({}); setKategorie(v?.kategorie ?? null);
    if (v) { setBetreff(v.betreff); setText(v.text); }
  };
  async function speichern(w: Row) {
    const name = String(w.titel).trim();
    const da = vorlagen?.find((v) => v.titel === name);
    if (da && !await bestaetigen(`Die Vorlage „${name}“ gibt es schon. Durch diesen Text ersetzen?`)) return;
    await call('save', 'vorlagen', { ...(da ? { id: da.id } : {}), titel: name, kategorie: w.kategorie, betreff, text });
    setTitel(name); setKategorie(w.kategorie); setSpeichernOffen(false); vorlagenNeu();
  }
  const gewaehlt = empfaenger.filter((e) => auswahl[e.key]);
  const gruppeWaehlen = (g: string, an: boolean) => setAuswahl({ ...auswahl, ...Object.fromEntries(empfaenger.filter((e) => e.gruppe === g).map((e) => [e.key, an])) });

  // ablegen: with the task the letter was opened from, instead of asking where to save it.
  async function erstellen(ablegen = false) {
    try {
      // Nothing goes out with a [gap] in it by accident.
      const leer = felder.filter((f) => !eingaben[f.schluessel]?.trim());
      if (leer.length && !await bestaetigen(`Noch nicht ausgefüllt:\n\n${leer.map((f) => `– ${f.name}`).join('\n')}\n\nDie Stellen stehen dann in eckigen Klammern im Brief. Trotzdem erstellen?`)) return;
      const [betreffFertig, textFertig] = fuellen([betreff, text], eingaben);
      const einst = await call('einstellungen');
      const seiten = [];
      for (const e of gewaehlt) {
        const d = e.v ? await vertragsdaten(e.typ as 'miete' | 'weg', e.v)
          : { p: await call('get', 'personen', e.person_id), v: null, b: null, akte: null, objekt: props.objekt };
        // A certificate of no arrears must not go out while something is overdue.
        if (/keine Mietrückstände/.test(text) && (d.akte?.vertrag?.ueberfaellig_ct ?? 0) > 0
          && !await bestaetigen(`${e.label}: Es sind ${euro(d.akte!.vertrag.ueberfaellig_ct)} überfällig – die Bescheinigung „keine Mietrückstände“ wäre falsch. Trotzdem erstellen?`)) continue;
        const fehlt = ohneWert(`${betreff}\n${text}`, werte(d.p, d.v, d.b, props.objekt, einst, d.akte));
        if (fehlt.length && !await bestaetigen(`${e.label}: Dazu fehlen Angaben, die Stellen bleiben im Brief leer:\n\n${fehlt.map((x) => `– ${x}`).join('\n')}\n\nTrotzdem erstellen?`)) continue;
        seiten.push(briefSeite({ text: textFertig, betreff: betreffFertig, kategorie, einst, ...d, objekt: props.objekt }));
      }
      if (!seiten.length) return;
      const name = (titel || betreff).replace(/\{\w+\}|\[[^\]]*\]/g, '').replace(/[\s,–-]+$/, '').replace(/\s+[–-]\s*(,\s*)?$/, '').trim() || 'Brief';
      if (!ablegen || !vorgang) return await alsPdf(seiten, `${name} ${props.objekt.bezeichnung}`);
      const an = gewaehlt.map((e) => e.label.replace(/ – .*$/, '')).join(', ');
      await alsPdfAblegen(seiten, `${name} ${an}`, { vorgang_id: vorgang.id, objekt_id: props.objekt.id, einheit_id: vorgang.einheit_id ?? null, person_id: gewaehlt.length === 1 ? gewaehlt[0].person_id : null, typ: 'Brief', titel: `${name} – ${an}` });
      await call('save', 'vorgangseintraege', { vorgang_id: vorgang.id, datum: heute(), art: 'brief', text: `${name} an ${an} erstellt` });
      navi.zu({ vorgang: vorgang.id, objektId: props.objekt.id });
    } catch (e) {
      fehler(e);
    }
  }

  async function email() {
    const mails = (await Promise.all(gewaehlt.map((e) => call('get', 'personen', e.person_id)))).map((p) => p.email).filter(Boolean);
    if (!mails.length) return hinweis('Keiner der gewählten Empfänger hat eine E-Mail-Adresse.');
    const [betreffFertig, textFertig] = fuellen([betreff, text], eingaben);
    // Recipients go into BCC so they do not see each other's addresses.
    window.hv.extern(`mailto:?bcc=${encodeURIComponent(mails.join(','))}&subject=${encodeURIComponent(ersetze(betreffFertig, { objekt: props.objekt.bezeichnung }))}&body=${encodeURIComponent(ersetze(textFertig, { objekt: props.objekt.bezeichnung, anrede: 'Guten Tag,' }))}`);
  }

  return (
    <div className="zweispaltig">
      <div className="panel">
        <div className="maske">
          <label className="breit">Vorlage
            <select value={titel} onChange={(e) => waehle(e.target.value)}>
              <option value="">– freier Brief –</option>
              {gruppen.map((g) => <optgroup key={g.name} label={g.name}>{g.vorlagen.map((v) => <option key={v.titel} value={v.titel}>{v.titel}{v.eigen ? ' (eigene)' : ''}</option>)}</optgroup>)}
            </select>
          </label>
          <label className="breit">Betreff<input value={betreff} onChange={(e) => setBetreff(e.target.value)} /></label>
        </div>
        {felder.length > 0 && (
          <fieldset className="grid luecken">
            <legend>Bitte ausfüllen</legend>
            {felder.map((f) => {
              const doppelt = felder.filter((x) => x.name === f.name).length > 1;
              const wert = eingaben[f.schluessel] ?? '';
              const setzen = (w: string) => setEingaben({ ...eingaben, [f.schluessel]: w });
              return (
                <label key={f.schluessel} className={f.art === 'lang' ? 'wide' : undefined}>{f.name}{doppelt && f.davor && <span className="hinweis klein"> … {f.davor}</span>}
                  {f.art === 'lang' ? <textarea rows={3} value={wert} onChange={(e) => setzen(e.target.value)} />
                    : f.art === 'datum' ? <input type="date" value={wert.split('.').reverse().join('-')} onChange={(e) => setzen(e.target.value ? datum(e.target.value) : '')} />
                      : <input value={wert} onChange={(e) => setzen(e.target.value)} />}
                </label>
              );
            })}
          </fieldset>
        )}
        <textarea className="brieftext" rows={16} aria-label="Brieftext" value={text} onChange={(e) => setText(e.target.value)} placeholder="Brieftext. Platzhalter wie {name}, {einheit} oder {kaltmiete} werden je Empfänger ersetzt." />
        <details className="klein"><summary>Platzhalter</summary>{PLATZHALTER.map(([k, l]) => <div key={k}><code>{`{${k}}`}</code> {l}</div>)}
          <div><code>[Beliebiger Text]</code> wird oben zu einem Eingabefeld, „[Datum …]“ zu einem Datumsfeld</div></details>
        <div className="buttons"><span className="spacer" /><button disabled={!text.trim()} onClick={() => setSpeichernOffen(true)}>Als eigene Vorlage speichern…</button></div>
      </div>
      <div className="panel">
        <h3>Empfänger ({gewaehlt.length})</h3>
        {['Mieter', 'Eigentümer', 'Ansprechpartner', 'Weitere'].map((g) => {
          const es = empfaenger.filter((e) => e.gruppe === g);
          if (!es.length) return null;
          return (
            <div key={g} className="block">
              <label className="check"><input type="checkbox" checked={es.every((e) => auswahl[e.key])} onChange={(ev) => gruppeWaehlen(g, ev.target.checked)} /> <b>Alle {g}</b></label>
              {es.map((e) => <label key={e.key} className="check eingerueckt"><input type="checkbox" checked={!!auswahl[e.key]} onChange={(ev) => setAuswahl({ ...auswahl, [e.key]: ev.target.checked })} /> {e.label}</label>)}
            </div>
          );
        })}
        <div className="grid"><label className="wide">Aus dem Adressbuch hinzufügen
          <select value="" onChange={(e) => {
            const p = adressbuch?.find((x) => x.id === Number(e.target.value));
            if (p) { setWeitere([...weitere, p]); setAuswahl({ ...auswahl, [`p${p.id}`]: true }); }
          }}>
            <option value="">– z. B. Behörde, Versicherung, Handwerker –</option>
            {(adressbuch ?? []).filter((p) => !empfaenger.some((x) => x.person_id === p.id)).map((p) => <option key={p.id} value={p.id}>{personName(p)}</option>)}
          </select>
        </label></div>
        <div className="buttons">
          <button disabled={!gewaehlt.length} onClick={email}>Als E-Mail…</button>
          <span className="spacer" />
          <button className={vorgang ? undefined : 'primary'} disabled={!gewaehlt.length || !text.trim()} onClick={() => erstellen()}>{gewaehlt.length > 1 ? `${gewaehlt.length} Briefe` : 'Brief'} als PDF</button>
          {vorgang && <button className="primary" disabled={!gewaehlt.length || !text.trim()} onClick={() => erstellen(true)}>Bei der Aufgabe ablegen</button>}
        </div>
        {vorgang && <p className="klein hinweis">Gehört zur Aufgabe „{vorgang.titel}“. Abgelegt heißt nicht verschickt: Drucken oder senden kannst du den Brief dort.</p>}
      </div>
      {speichernOffen && <FormDialog title="Als eigene Vorlage speichern" row={{ titel, kategorie: GRUPPEN.includes(kategorie ?? '') ? kategorie : 'Allgemein' }}
        fields={[{ key: 'titel', label: 'Name der Vorlage', required: true, wide: true }, { key: 'kategorie', label: 'Gruppe in der Auswahl', type: 'select', required: true, options: GRUPPEN.map((g) => [g, g]) }]}
        onSave={speichern} onClose={() => setSpeichernOffen(false)} />}
    </div>
  );
}

function Vorlagen() {
  return (
    <Liste titel="" table="vorlagen" order="titel" neuLabel="Neue Vorlage"
      kopf={(rows, reload) => {
        // Built-in templates whose stored copy differs (older version or edited by the user).
        const anders = STANDARDVORLAGEN.map((v) => [v, rows.find((r) => r.titel === v.titel)] as const).filter(([v, r]) => r && (r.text !== v.text || r.betreff !== v.betreff));
        return (
          <>
            <span className="hinweis klein">Die {STANDARDVORLAGEN.length} mitgelieferten Briefe stehen unter „Brief schreiben“ bereit. Hier liegen nur deine eigenen und geänderten.</span>
            {anders.length > 0 && <button title={anders.map(([v]) => v.titel).join('\n')} onClick={async () => {
              if (!await bestaetigen(`${anders.length} Vorlage(n) auf den aktuellen Muster-Text setzen? Eigene Änderungen daran gehen verloren:\n\n${anders.map(([v]) => v.titel).join('\n')}`)) return;
              for (const [v, r] of anders) await call('save', 'vorlagen', { id: r!.id, titel: v.titel, kategorie: v.kategorie, betreff: v.betreff, text: v.text });
              reload();
            }}>{anders.length} Muster aktualisieren</button>}
          </>
        );
      }}
      spalten={[['Titel', (r) => r.titel], ['Kategorie', (r) => r.kategorie], ['Betreff', (r) => r.betreff]]}
      fields={[{ key: 'titel', label: 'Titel', required: true }, { key: 'kategorie', label: 'Kategorie (Gruppe in der Auswahl)' }, { key: 'betreff', label: 'Betreff', wide: true },
        { key: 'text', label: 'Text ({name} wird je Empfänger ersetzt, [Datum des Termins] wird zum Eingabefeld)', type: 'textarea' }]} />
  );
}

export const STATUS: [string, string][] = [['offen', 'offen'], ['in_arbeit', 'in Arbeit'], ['wartet', 'wartet auf Rückmeldung'], ['erledigt', 'erledigt']];
export function Vorgaenge(props: { objekt: Row }) {
  const [nurOffen, setNurOffen] = useState(true);
  const [rows, reload] = useLoad<Row[]>(() => call('vorgaengeListe', props.objekt.id, nurOffen), [props.objekt.id, nurOffen]);
  // Users of the server (none in local mode) to assign a case to.
  const [benutzer] = useLoad<Row[]>(() => call<Row[]>('benutzerListe').catch(() => []), []);
  // A case opens as one sheet to look at and to change (src/views/Aufgabenblatt.tsx); a new one starts in it too.
  const [neu, setNeu] = useState<Row | null>(null);
  const [offen, setOffen] = useState<Row | null>(null);
  useAktion('neuer-vorgang', () => setNeu({ objekt_id: props.objekt.id, status: 'offen', prioritaet: 2 }));
  // A link to a single case opens it right away (also when it is already done).
  useEffect(() => {
    let id: number | null = null;
    try { const a = sessionStorage.getItem('aktion'); if (a?.startsWith('vorgang:')) { sessionStorage.removeItem('aktion'); id = Number(a.slice(8)); } } catch {}
    if (id) call('vorgaengeListe', props.objekt.id, false).then((alle: Row[]) => { const v = alle.find((x) => x.id === id); if (v) setOffen(v); });
  }, [props.objekt.id]);
  return (
    <section>
      <div className="toolbar">
        <h1>Vorgänge</h1>
        <span className="spacer" />
        <label className="check"><input type="checkbox" checked={nurOffen} onChange={(e) => setNurOffen(e.target.checked)} /> nur offene</label>
        <button className="primary" onClick={() => setNeu({ objekt_id: props.objekt.id, status: 'offen', prioritaet: 2 })}>Neuer Vorgang</button>
      </div>
      <table>
        <thead><tr><th>Fällig</th><th>Titel</th><th>Kategorie</th><th>Einheit / Person</th>{!!benutzer?.length && <th>Zuständig</th>}<th>Status</th><th className="num">Einträge</th></tr></thead>
        <tbody>
          {rows?.map((r) => (
            <tr key={r.id} className={`klickbar${r.status === 'erledigt' ? ' inaktiv' : ''}`} data-ziel={`vorgang:${r.id}`} onClick={() => setOffen(r)}>
              <td className={r.faellig && r.faellig < heute() && r.status !== 'erledigt' ? 'fehlertext' : ''}>{datum(r.faellig)}</td>
              <td>{r.prioritaet === 1 && <span className="tag fehlertext">!</span>}{r.titel}</td><td>{r.kategorie}</td>
              <td className="klein">{r.einheit_id && <L zu={{ einheit: r.einheit_id }}>{r.einheit}</L>}{r.einheit_id && r.person_id ? ' · ' : ''}{r.person_id && <L zu={{ person: r.person_id }}>{r.person}</L>}</td>
              {!!benutzer?.length && <td>{r.zustaendig_name ?? ''}</td>}
              <td>{STATUS.find(([s]) => s === r.status)?.[1]}</td><td className="num">{r.eintraege}</td>
            </tr>
          ))}
          {rows && !rows.length && <tr><td colSpan={7} className="hinweis">Keine Vorgänge.</td></tr>}
        </tbody>
      </table>
      {neu && <Aufgabenblatt vorlage={neu} onClose={() => setNeu(null)} onGeaendert={reload} />}
      {offen && <Aufgabenblatt key={offen.id} v={offen} onClose={() => { setOffen(null); reload(); }} onGeaendert={reload} />}
    </section>
  );
}

// Fields of an appointment (list of appointments and calendar).
export const terminFelder = (objekte: Row[], personen: Row[]): Field[] => [
  { key: 'titel', label: 'Titel', required: true, wide: true }, { key: 'datum', label: 'Datum', type: 'date', required: true },
  { key: 'uhrzeit', label: 'Uhrzeit (z. B. 14:30)' }, { key: 'dauer_min', label: 'Dauer (Minuten)', type: 'number' }, { key: 'ort', label: 'Ort' },
  { key: 'objekt_id', label: 'Objekt', type: 'select', options: objekte.map((o) => [o.id, o.bezeichnung]) },
  { key: 'person_id', label: 'Person', type: 'select', options: personen.map((p) => [p.id, personName(p)]) },
  { key: 'erledigt', label: 'Erledigt', type: 'check' }, { key: 'notiz', label: 'Notiz', type: 'textarea' },
];

export function Termine(props: { objekte: Row[] }) {
  const [von, setVon] = useState(heute());
  const bis = new Date(Date.parse(von) + 90 * 864e5).toISOString().slice(0, 10);
  const [rows, reload] = useLoad<Row[]>(() => call('termineListe', von, bis), [von]);
  const [personen] = useLoad<Row[]>(() => call('personen'), []);
  const [edit, setEdit] = useState<Row | null>(null);
  useAktion('neuer-termin', () => setEdit({ datum: heute() }));
  const felder = terminFelder(props.objekte, personen ?? []);
  const tage = [...new Set((rows ?? []).map((r) => r.datum))];
  return (
    <section>
      <div className="toolbar">
        <h1>Termine</h1>
        <label>ab <input type="date" value={von} onChange={(e) => setVon(e.target.value)} /></label>
        <span className="hinweis klein">die nächsten 90 Tage</span>
        <span className="spacer" />
        <button className="primary" onClick={() => setEdit({ datum: heute() })}>Neuer Termin</button>
      </div>
      {tage.map((t) => (
        <div key={t} className="block">
          <h3>{new Date(t + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })}</h3>
          <table>
            <tbody>{rows!.filter((r) => r.datum === t).map((r) => (
              <tr key={r.id} className={r.erledigt ? 'inaktiv' : ''} onDoubleClick={() => setEdit(r)}>
                <td style={{ width: 80 }}>{r.uhrzeit}</td><td><b>{r.titel}</b>{r.ort && <span className="klein"> · {r.ort}</span>}</td>
                <td className="klein">{r.objekt_id && <L zu={{ objekt: r.objekt_id }}>{r.objekt}</L>}{r.objekt_id && r.person_id ? ' · ' : ''}{r.person_id && <L zu={{ person: r.person_id }}>{r.person}</L>}</td>
                <td className="aktionen"><button onClick={() => setEdit(r)}>Bearbeiten</button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ))}
      {rows && !rows.length && <p className="hinweis">Keine Termine in diesem Zeitraum.</p>}
      {edit && <FormDialog title={edit.id ? 'Termin bearbeiten' : 'Neuer Termin'} row={edit} fields={felder}
        onSave={(r) => call('save', 'termine', r)} onDelete={() => call('remove', 'termine', edit.id)} onClose={() => { setEdit(null); reload(); }} />}
    </section>
  );
}
