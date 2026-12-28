// Owners' meetings with agenda and votes, the resolution register and contact roles (advisory board, caretaker …).
import { useEffect, useState } from 'react';
import { call, datum, fehler, heute, diesesJahr, personName, zahl, type Row } from '../api';
import { useLoad } from '../useLoad';
import { L, useNavi } from '../navi';
import { Liste } from '../Liste';
import { Dialog, Tabs } from '../ui';
import { FormDialog, type Field } from '../Form';
import { alsPdf, bericht, esc, tabelle } from '../dokument';
import { ABSTIMMUNG, ladungsfrist, MEHRHEIT, protokollSeite, VERBOT } from '../wegDocs';
import { Umlaeufe, Versandliste, WegBlick, wegOeffnen } from './WegJahr';
import { bestaetigen, hinweis } from '../frage';

export function Versammlungen(props: { objekt: Row }) {
  const [offen, setOffen] = useState<{ id: number; schritt: Schritt } | null>(null);
  const [stand, setStand] = useState(0);
  const [jahr, setJahr] = useState(diesesJahr() - 1);
  // Another page or the year bar asks for a meeting, at the step in question.
  useEffect(() => {
    const oeffnen = () => {
      const wunsch = sessionStorage.getItem('versammlungOeffnen');
      sessionStorage.removeItem('versammlungOeffnen');
      if (wunsch) setOffen(JSON.parse(wunsch));
    };
    oeffnen();
    window.addEventListener('versammlungOeffnen', oeffnen);
    return () => window.removeEventListener('versammlungOeffnen', oeffnen);
  }, []);
  return (
    <>
      <Liste key={stand} titel="Versammlungen" oben={<WegBlick objekt={props.objekt} jahr={jahr} stand={stand} onJahr={setJahr} />} table="versammlungen" filter={{ objekt_id: props.objekt.id }} order="datum DESC"
        neuLabel="Neue Versammlung" neu={{ art: 'ordentlich', uhrzeit: '18:00', einladung_weg: 'post' }}
        spalten={[['Datum', (r) => `${datum(r.datum)} ${r.uhrzeit ?? ''}`], ['Art', (r) => (r.art === 'ordentlich' ? 'ordentlich' : 'außerordentlich')], ['Ort', (r) => r.ort],
          ['Einladung', (r) => datum(r.einladung_am)]]}
        fields={[{ key: 'datum', label: 'Datum', type: 'date', required: true }, { key: 'uhrzeit', label: 'Uhrzeit' }, { key: 'ort', label: 'Ort', wide: true, werte: 'versammlungsort' },
          { key: 'art', label: 'Art', type: 'select', required: true, options: [['ordentlich', 'Ordentliche Versammlung'], ['ausserordentlich', 'Außerordentliche Versammlung']] },
          { key: 'einladung_weg', label: 'Einladung', type: 'select', options: [['post', 'per Post (3 Tage Postlauf)'], ['email', 'per E-Mail'], ['hand', 'persönlich übergeben']] },
          { key: 'einladung_am', label: 'Einladung versandt am', type: 'date' }, { key: 'leitung', label: 'Versammlungsleitung' }, { key: 'protokoll', label: 'Protokollführung' },
          { key: 'notiz', label: 'Notiz', type: 'textarea' }]}
        aktionen={(r) => <button onClick={() => setOffen({ id: r.id, schritt: 'daten' })}>Versammlung durchführen</button>} />
      {offen && <Versammlung key={`${offen.id}-${offen.schritt}`} id={offen.id} start={offen.schritt} objekt={props.objekt} onClose={() => { setOffen(null); setStand((x) => x + 1); }} />}
    </>
  );
}

const WEG: [string, string][] = [['post', 'per Post (3 Tage Postlauf)'], ['email', 'per E-Mail'], ['hand', 'persönlich übergeben']];
type Schritt = 'daten' | 'tops' | 'einladung' | 'anwesend' | 'abstimmung' | 'protokoll';
const SCHRITTE: [Schritt, string][] = [['daten', '1 Grunddaten'], ['tops', '2 Tagesordnung'], ['einladung', '3 Einladung'], ['anwesend', '4 Anwesenheit'], ['abstimmung', '5 Abstimmung'], ['protokoll', '6 Protokoll']];

// Guided meeting like the professional programs: basic data → agenda → invitation (deadline from receipt) → attendance →
// votes per owner → minutes and register.
function Versammlung(props: { id: number; start: Schritt; objekt: Row; onClose: () => void }) {
  const [v, reload] = useLoad<Row>(() => call('versammlung', props.id), [props.id]);
  const [eigentuemer] = useLoad<Row[]>(() => (v ? call('stimmen', props.objekt.id, 'kopf', v.datum) : Promise.resolve([])), [v?.datum]);
  const [anwesend, ladeAnwesend] = useLoad<Row[]>(() => call('anwesenheit', props.id), [props.id]);
  const [rollen] = useLoad<Row[]>(() => call('rollenListe', props.objekt.id), [props.objekt.id]);
  const [schritt, setSchritt] = useState<Schritt>(props.start);
  const [beschluesse] = useLoad<Row[]>(() => call('liste', 'beschluesse', { objekt_id: props.objekt.id }, 'datum DESC'), [props.objekt.id]);
  const navi = useNavi();
  const [edit, setEdit] = useState<Row | null>(null);
  const [daten, setDaten] = useState<Row | null>(null);
  const [abstimmen, setAbstimmen] = useState<Row | null>(null);
  const [liste, setListe] = useState<Record<number, { status: string; vertreter: string }>>({});

  // Adopted at most three years before the meeting.
  const zulassend = (tag: string) => (beschluesse ?? []).filter((b) => b.ergebnis === 'angenommen' && b.status !== 'aufgehoben' && tag && b.datum <= tag && `${Number(b.datum.slice(0, 4)) + 3}${b.datum.slice(4)}` >= tag);
  const felder: Field[] = [
    { key: 'nr', label: 'TOP Nr.', type: 'number', required: true }, { key: 'titel', label: 'Titel', required: true, wide: true },
    { key: 'erlaeuterung', label: 'Erläuterung', type: 'textarea' }, { key: 'beschlussvorschlag', label: 'Beschlussvorschlag', type: 'textarea' },
    { key: 'abstimmungsart', label: 'Stimmrecht', type: 'select', required: true, options: ABSTIMMUNG },
    { key: 'mehrheit', label: 'Erforderliche Mehrheit', type: 'select', required: true, options: MEHRHEIT },
  ];
  const datenFelder = (r: Row): Field[] => [{ key: 'datum', label: 'Datum', type: 'date', required: true }, { key: 'uhrzeit', label: 'Beginn' }, { key: 'ende', label: 'Ende' },
    { key: 'ort', label: 'Ort', wide: true, werte: 'versammlungsort' }, { key: 'art', label: 'Art', type: 'select', required: true, options: [['ordentlich', 'Ordentliche Versammlung'], ['ausserordentlich', 'Außerordentliche Versammlung']] },
    { key: 'virtuell', label: 'Nur online (§ 23 Abs. 1a WEG)', type: 'check' },
    ...(r.virtuell ? [{ key: 'ermaechtigung_id', label: 'Beschluss, der Online-Versammlungen zulässt (drei Viertel, höchstens drei Jahre)', type: 'select', wide: true,
      options: zulassend(r.datum).map((b) => [b.id, `Nr. ${b.nr} · ${datum(b.datum)} · ${b.titel}`]) } as Field] : []),
    { key: 'einladung_weg', label: 'Einladung', type: 'select', required: true, options: WEG }, { key: 'einladung_am', label: 'Einladung versandt am', type: 'date' },
    { key: 'leitung', label: 'Versammlungsleitung' }, { key: 'protokoll', label: 'Protokollführung' }, { key: 'notiz', label: 'Notiz', type: 'textarea' }];

  if (!v) return null;
  const { postlauf, spaetestens, eingehalten } = ladungsfrist(v);
  const fristOk = eingehalten ?? heute() <= spaetestens;
  const beirat = (rollen ?? []).find((r) => r.rolle === 'beiratsvorsitz' && (!r.bis || r.bis >= v.datum));
  const status = (pid: number) => liste[pid]?.status ?? (anwesend ?? []).find((a) => a.person_id === pid)?.status ?? '';
  const vertreter = (pid: number) => liste[pid]?.vertreter ?? (anwesend ?? []).find((a) => a.person_id === pid)?.vertreter ?? '';
  const nachEinladung = (t: Row) => !!(v.einladung_am && t.angelegt && t.angelegt > v.einladung_am);

  async function anwesenheitSpeichern() {
    await call('anwesenheitSpeichern', props.id, (eigentuemer ?? []).map((e) => ({ person_id: e.person_id, status: status(e.person_id), vertreter: vertreter(e.person_id) })));
    setListe({}); ladeAnwesend(); setSchritt('abstimmung');
  }

  const protokoll = async () => { try { await alsPdf([await protokollSeite(v, props.objekt)], `Protokoll ${props.objekt.bezeichnung} ${v.datum}`); } catch (e) { fehler(e); } };

  async function standard() {
    try {
      const r = await call('versammlungStandard', v!.id);
      reload();
      await hinweis(r.neu ? `${r.neu} Punkte eingefügt.${r.fehlt.length ? ` Noch ohne Beträge: ${r.fehlt.join(' und ')}. Speichere sie zuerst auf ihrer Seite und setze sie von dort auf die Tagesordnung.` : ''}` : 'Alle üblichen Punkte sind schon da.');
    } catch (e) { fehler(e); }
  }

  async function aufgabe(t: Row) {
    await call('save', 'vorgaenge', { objekt_id: props.objekt.id, titel: `Beschluss umsetzen: ${t.titel}`, kategorie: 'Beschluss', status: 'offen', prioritaet: 1,
      beschreibung: `Beschluss vom ${datum(v!.datum)}, TOP ${t.nr}:\n${t.beschlussvorschlag ?? ''}` });
    hinweis('Aufgabe angelegt.');
  }

  const topTabelle = (mitAbstimmen: boolean) => (
    <table>
      <thead><tr><th>TOP</th><th>Titel</th><th>Mehrheit</th><th className="num">Ja</th><th className="num">Nein</th><th className="num">Enth.</th><th>Ergebnis</th><th /></tr></thead>
      <tbody>
        {v.tops.map((t: Row) => (
          <tr key={t.id} onDoubleClick={() => setEdit(t)}>
            <td>{t.nr}</td><td>{t.titel}{nachEinladung(t) && <div className="klein negativ">nach der Einladung angelegt – nur beschließen, wenn er angekündigt war</div>}
              {t.abrechnung_id && <div className="klein"><button className="link" onClick={() => wegOeffnen(navi, props.objekt.id, /wirtschaftsplan/i.test(t.titel) ? 'wipl' : 'weg', t.abrechnung_id)}>{/wirtschaftsplan/i.test(t.titel) ? 'Wirtschaftsplan' : 'Abrechnung'} öffnen</button></div>}</td>
            <td className="klein">{(MEHRHEIT.find(([m]) => m === (t.mehrheit ?? 'einfach'))?.[1] ?? '').replace(/ \(.*$/, '')}</td>
            <td className="num">{zahl(t.ja)}</td><td className="num">{zahl(t.nein)}</td><td className="num">{zahl(t.enthaltung)}</td>
            <td>{t.ergebnis ? <span className={`tag ${t.ergebnis === 'angenommen' ? 'art-weg' : ''}`}>{t.ergebnis}</span> : ''}</td>
            <td>
              {mitAbstimmen && t.beschlussvorschlag && <button onClick={() => setAbstimmen(t)}>Abstimmen</button>}
              {!mitAbstimmen && <button onClick={() => setEdit(t)}>Bearbeiten</button>}
              {t.ergebnis === 'angenommen' && <button onClick={() => aufgabe(t)}>Aufgabe</button>}
            </td>
          </tr>
        ))}
        {!v.tops.length && <tr><td colSpan={8} className="hinweis">Noch keine Tagesordnungspunkte.</td></tr>}
      </tbody>
    </table>
  );

  const nr = SCHRITTE.findIndex(([k]) => k === schritt);
  return (
    <Dialog titel={`Versammlung am ${datum(v.datum)}`} onClose={props.onClose} breit aktionen={<>
      {nr > 0 && <button onClick={() => setSchritt(SCHRITTE[nr - 1][0])}>Zurück</button>}
      {nr < SCHRITTE.length - 1 && <button className="primary" onClick={() => setSchritt(SCHRITTE[nr + 1][0])}>Weiter</button>}</>}>
      <Tabs tabs={SCHRITTE} value={schritt} onChange={setSchritt} />
      <div style={{ marginTop: 12 }}>
        {schritt === 'daten' && (
          <>
            <table><tbody>
              <tr><td>Datum, Zeit</td><td>{datum(v.datum)} {v.uhrzeit ?? ''}{v.ende ? ` – ${v.ende}` : ''}</td></tr>
              <tr><td>Ort</td><td>{v.virtuell ? 'online' : v.ort ?? '–'}</td></tr>
              <tr><td>Einladung</td><td>{WEG.find(([k]) => k === (v.einladung_weg ?? 'post'))?.[1]}{v.einladung_am ? `, versandt ${datum(v.einladung_am)}` : ''}</td></tr>
              <tr><td>Leitung / Protokoll</td><td>{v.leitung ?? '–'} / {v.protokoll ?? '–'}</td></tr>
            </tbody></table>
            {!!v.virtuell && !v.ermaechtigung_id && <p className="hinweisbox">Es fehlt der Beschluss, der Online-Versammlungen zulässt. Er braucht drei Viertel der abgegebenen Stimmen und gilt höchstens drei Jahre (§ 23 Abs. 1a WEG). Ohne ihn sind Beschlüsse angreifbar. Trage ihn in den Grunddaten ein.</p>}
            {!!v.virtuell && v.datum < '2029' && <p className="klein hinweis">Bis einschließlich 2028 muss mindestens eine Versammlung im Jahr in Präsenz stattfinden, außer alle Eigentümer verzichten darauf (§ 48 Abs. 6 WEG).</p>}
            <div className="buttons"><button onClick={() => setDaten(v)}>Grunddaten bearbeiten</button></div>
          </>
        )}
        {schritt === 'tops' && (<>{topTabelle(false)}<div className="buttons">{!v.einladung_am && <button className={v.tops.length ? undefined : 'primary'} onClick={standard}>Übliche Punkte einfügen</button>}<button className={v.tops.length ? 'primary' : undefined} onClick={() => setEdit({ nr: (v.tops.at(-1)?.nr ?? 0) + 1, abstimmungsart: 'kopf', mehrheit: 'einfach' })}>TOP hinzufügen</button></div></>)}
        {schritt === 'einladung' && (
          <>
            <p className={fristOk ? 'hinweis' : 'fehler'}>
              Ladungsfrist drei Wochen ab Zugang (§ 24 Abs. 4 WEG): {v.einladung_am
                ? `versandt am ${datum(v.einladung_am)}${postlauf ? ', Zugang nach 3 Tagen Postlauf' : ''} – ${fristOk ? 'eingehalten' : 'nicht eingehalten, Beschlüsse wären anfechtbar; Termin verschieben'}.`
                : `spätestens am ${datum(spaetestens)} ${postlauf ? 'per Post ' : ''}verschicken${fristOk ? '' : ' – dieser Tag ist vorbei'}.`}
            </p>
            <p className="klein hinweis">Jeder Eigentümer bekommt eine Einladung, bei mehreren Eigentümern einer Wohnung jeder einzeln, dazu den Vordruck für die Vollmacht. Abrechnung und Wirtschaftsplan liegen bei, wenn sie auf der Tagesordnung verknüpft sind.</p>
            {v.tops.length ? <Versandliste art="einladung" id={v.id} objekt={props.objekt} stand={v} onGeaendert={reload} /> : <p className="hinweisbox">Lege zuerst die Tagesordnung an.</p>}
          </>
        )}
        {schritt === 'anwesend' && (
          <>
            <table>
              <thead><tr><th>Eigentümer</th><th>Einheiten</th><th>Anwesend</th><th>Vertreten durch</th></tr></thead>
              <tbody>{(eigentuemer ?? []).map((e) => (
                <tr key={e.person_id}><td>{e.name}</td><td className="klein">{e.einheiten.join(', ')}</td>
                  <td><select value={status(e.person_id)} onChange={(ev) => setListe({ ...liste, [e.person_id]: { status: ev.target.value, vertreter: vertreter(e.person_id) } })}>
                    <option value="">abwesend</option><option value="anwesend">anwesend</option><option value="vertreten">vertreten</option></select></td>
                  <td>{status(e.person_id) === 'vertreten' && <input value={vertreter(e.person_id)} placeholder="Name (Vollmacht in Textform)" onChange={(ev) => setListe({ ...liste, [e.person_id]: { status: 'vertreten', vertreter: ev.target.value } })} />}</td></tr>
              ))}</tbody>
            </table>
            <div className="buttons"><span className="spacer" /><button className="primary" onClick={anwesenheitSpeichern}>Anwesenheit speichern</button></div>
          </>
        )}
        {schritt === 'abstimmung' && topTabelle(true)}
        {schritt === 'protokoll' && (
          <>
            <p className="klein hinweis">Das Protokoll enthält Anwesenheit, Beginn und Ende, die Abstimmungen mit erforderlicher Mehrheit und die Feststellung jedes Ergebnisses. Unterschriftszeilen: Versammlungsleitung, ein Eigentümer{beirat ? `, Beiratsvorsitz (${beirat.name})` : ''}.</p>
            {v.tops.some((t: Row) => t.beschlussvorschlag && !t.ergebnis) && <p className="hinweisbox">Noch ohne Ergebnis: {v.tops.filter((t: Row) => t.beschlussvorschlag && !t.ergebnis).map((t: Row) => `TOP ${t.nr}`).join(', ')}.</p>}
            <div className="buttons" style={{ marginBottom: 12 }}><button onClick={protokoll}>Protokoll erstellen (PDF)</button></div>
            {v.datum <= heute() ? <Versandliste art="protokoll" id={v.id} objekt={props.objekt} stand={v} hinweis="Das Protokoll muss unverzüglich nach der Versammlung erstellt und unterschrieben werden (§ 24 Abs. 6 WEG)." /> : <p className="hinweis">Verschicken kannst du es erst nach der Versammlung.</p>}
          </>
        )}
      </div>
      {edit && <FormDialog title="Tagesordnungspunkt" row={edit} fields={felder}
        onSave={(r) => call('save', 'tops', { ...r, versammlung_id: v.id })} onDelete={() => call('remove', 'tops', edit.id)}
        onClose={() => { setEdit(null); reload(); }} />}
      {daten && <FormDialog title="Grunddaten der Versammlung" row={daten} fields={datenFelder}
        onSave={(r) => call('save', 'versammlungen', { ...r, id: v.id, objekt_id: v.objekt_id })} onClose={() => { setDaten(null); reload(); }} />}
      {abstimmen && <Abstimmung key={abstimmen.id} top={abstimmen} objekt={props.objekt} datum={v.datum} anwesend={anwesend ?? []} nachEinladung={nachEinladung(abstimmen)} onClose={() => { setAbstimmen(null); reload(); }} />}
    </Dialog>
  );
}

// Vote entry: only who is present or represented votes (when attendance is recorded), and nobody barred on this item.
function Abstimmung(props: { top: Row; objekt: Row; datum: string; anwesend: Row[]; nachEinladung: boolean; onClose: () => void }) {
  const [art, setArt] = useState(props.top.abstimmungsart);
  const [liste] = useLoad<Row[]>(() => call('stimmen', props.objekt.id, art, props.datum), [art]);
  const [frueher] = useLoad<Row[]>(() => call('topStimmen', props.top.id), [props.top.id]);
  const [neu, setNeu] = useState<Record<number, string>>({});
  const [verbote, setVerbote] = useState<Row[]>(props.top.stimmverbote ?? []);
  const wahl = (pid: number) => neu[pid] ?? frueher?.find((x) => x.person_id === pid)?.wahl ?? '';
  const verbot = (pid: number) => verbote.find((x) => x.person_id === pid);
  const da = (pid: number) => !props.anwesend.length || props.anwesend.some((a) => a.person_id === pid);
  const darf = (pid: number) => da(pid) && !verbot(pid);
  const summe = (w: string) => (liste ?? []).filter((e) => darf(e.person_id) && wahl(e.person_id) === w).reduce((s, e) => s + e.stimmen, 0);

  async function verbieten(pid: number, grund: string) {
    try {
      await call('topStimmverbot', props.top.id, pid, !!grund, grund);
      setVerbote([...verbote.filter((x) => x.person_id !== pid), ...(grund ? [{ person_id: pid, grund }] : [])]);
      setNeu({ ...neu, [pid]: '' });
    } catch (e) { fehler(e); }
  }

  async function speichern() {
    try {
      if (props.nachEinladung && !await bestaetigen('Dieser Tagesordnungspunkt wurde nach der Einladung angelegt. Ein Beschluss über einen nicht angekündigten Punkt ist anfechtbar (§ 23 Abs. 2 WEG). Trotzdem abstimmen?')) return;
      const ergebnis = await call('topAbstimmen', props.top.id, art, (liste ?? []).filter((e) => darf(e.person_id) && wahl(e.person_id)).map((e) => ({ person_id: e.person_id, wahl: wahl(e.person_id) })));
      hinweis(`Beschluss ${ergebnis} und in die Beschluss-Sammlung eingetragen.`);
      props.onClose();
    } catch (e) {
      fehler(e);
    }
  }

  return (
    <Dialog titel={`Abstimmung TOP ${props.top.nr}: ${props.top.titel}`} onClose={props.onClose} breit aktionen={<button className="primary" onClick={speichern}>Ergebnis festhalten</button>}>
      <p className="klein" style={{ whiteSpace: 'pre-line' }}>{props.top.beschlussvorschlag}</p>
      <div className="toolbar"><label>Stimmrecht <select value={art} onChange={(e) => setArt(e.target.value)}>{ABSTIMMUNG.map(([a, l]) => <option key={a} value={a}>{l}</option>)}</select></label>
        <span className="klein">Erforderlich: {MEHRHEIT.find(([m]) => m === (props.top.mehrheit ?? 'einfach'))?.[1]}</span><span className="spacer" />
        <button onClick={() => setNeu(Object.fromEntries((liste ?? []).filter((e) => darf(e.person_id)).map((e) => [e.person_id, 'ja'])))}>Alle Ja</button></div>
      {!props.anwesend.length && <p className="hinweisbox">Die Anwesenheit ist nicht erfasst. Trage sie zuerst in Schritt 4 ein, dann können nur Anwesende und Vertretene abstimmen.</p>}
      <table>
        <thead><tr><th>Eigentümer</th><th>Einheiten</th><th className="num">Stimmen</th><th>Ja</th><th>Nein</th><th>Enth.</th><th>keine</th><th>Stimmverbot (§ 25 Abs. 4)</th></tr></thead>
        <tbody>
          {liste?.map((e) => (
            <tr key={e.person_id} className={darf(e.person_id) ? '' : 'inaktiv'}>
              <td><L zu={{ person: e.person_id }}>{e.name}</L>{!da(e.person_id) && <div className="klein hinweis">abwesend</div>}</td><td className="klein">{e.einheiten.join(', ')}</td><td className="num">{zahl(e.stimmen)}</td>
              {([['ja', 'Ja'], ['nein', 'Nein'], ['enthaltung', 'Enthaltung'], ['', 'keine Stimme']] as const).map(([w, l]) => (
                <td key={w}><input type="radio" name={`s${e.person_id}`} aria-label={`${e.name}: ${l}`} disabled={!darf(e.person_id)} checked={(darf(e.person_id) ? wahl(e.person_id) : '') === w} onChange={() => setNeu({ ...neu, [e.person_id]: w })} /></td>
              ))}
              <td><select aria-label={`Stimmverbot ${e.name}`} disabled={!!props.top.ergebnis} value={verbot(e.person_id)?.grund ?? ''} onChange={(x) => verbieten(e.person_id, x.target.value)}>
                <option value="">keins</option>{VERBOT.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr><td colSpan={3}>Summe</td><td>{zahl(summe('ja'))}</td><td>{zahl(summe('nein'))}</td><td>{zahl(summe('enthaltung'))}</td><td /><td /></tr></tfoot>
      </table>
      <p className="hinweis klein">Enthaltungen zählen nicht als abgegebene Stimmen. Abweichende Mehrheiten nach der Gemeinschaftsordnung bitte selbst prüfen.</p>
    </Dialog>
  );
}

const STATUS: [string, string][] = [['gueltig', 'gültig'], ['angefochten', 'angefochten'], ['aufgehoben', 'aufgehoben / für ungültig erklärt'], ['vollzogen', 'vollzogen']];

export function Beschluesse(props: { objekt: Row }) {
  const [stand, setStand] = useState(0);
  const [jahr, setJahr] = useState(diesesJahr() - 1);
  const [naechste] = useLoad<number>(() => call('naechsteBeschlussNr', props.objekt.id), [props.objekt.id, stand]);
  async function aufgabe(b: Row) {
    await call('save', 'vorgaenge', { objekt_id: props.objekt.id, titel: `Beschluss Nr. ${b.nr} umsetzen: ${b.titel}`, kategorie: 'Beschluss', status: 'offen', prioritaet: 1,
      beschreibung: `Beschluss Nr. ${b.nr} vom ${datum(b.datum)}:\n${b.text ?? ''}` });
    hinweis('Aufgabe angelegt.');
  }
  async function drucken(rows: Row[]) {
    const z = rows.map((b) => [b.nr, datum(b.datum), esc(b.art === 'umlauf' ? 'Umlaufbeschluss' : b.art === 'gericht' ? 'Gerichtsentscheidung' : 'Versammlung'),
      `<b>${esc(b.titel)}</b><br>${esc(b.text ?? '').replace(/\n/g, '<br>')}${b.ort ? `<br>Ort: ${esc(b.ort)}` : ''}${b.gericht ? `<br>${esc(b.gericht)}` : ''}`, esc(b.ergebnis ?? ''), esc(STATUS.find(([s]) => s === b.status)?.[1] ?? '') + (b.vermerk ? `<br>${esc(b.vermerk)}` : '')]);
    await alsPdf([bericht('Beschluss-Sammlung (§ 24 Abs. 7 WEG)', props.objekt.bezeichnung, tabelle(['Nr.', 'Datum', 'Art', 'Wortlaut', 'Ergebnis', 'Vermerke'], z))],
      `Beschlusssammlung ${props.objekt.bezeichnung}`);
  }
  return (
    <Liste key={stand} titel="Beschluss-Sammlung" oben={<><WegBlick objekt={props.objekt} jahr={jahr} onJahr={setJahr} /><Umlaeufe objekt={props.objekt} onGeaendert={() => setStand((x) => x + 1)} /></>} table="beschluesse" filter={{ objekt_id: props.objekt.id }} order="nr DESC"
      neuLabel="Beschluss eintragen" neu={{ nr: naechste ?? undefined, datum: heute(), art: 'versammlung', status: 'gueltig', ergebnis: 'angenommen' }}
      hinweis="Beschlüsse aus Versammlungen und Umlaufbeschlüsse werden automatisch eingetragen. Gerichtsentscheidungen hier von Hand erfassen. Einträge nicht löschen, sondern den Status ändern (aufgehoben, angefochten) – löschen darf nur ein Verwalter, die Nummer wird nie wieder vergeben."
      aktionen={(r) => (r.ergebnis === 'angenommen' && r.status === 'gueltig' ? <button onClick={() => aufgabe(r)}>Aufgabe</button> : null)}
      kopf={(rows) => <button onClick={() => drucken(rows)}>Als PDF</button>}
      zeilenKlasse={(r) => (r.status === 'aufgehoben' ? 'inaktiv' : '')}
      spalten={[['Nr.', (r) => r.nr, 'num'], ['Datum', (r) => datum(r.datum)], ['Titel', (r) => r.titel], ['Ergebnis', (r) => r.ergebnis],
        ['Status', (r) => STATUS.find(([s]) => s === r.status)?.[1]]]}
      fields={[{ key: 'nr', label: 'Laufende Nummer', type: 'number', required: true }, { key: 'datum', label: 'Datum', type: 'date', required: true },
        { key: 'art', label: 'Art', type: 'select', required: true, options: [['versammlung', 'Versammlung'], ['umlauf', 'Umlaufbeschluss'], ['gericht', 'Gerichtsentscheidung']] },
        { key: 'titel', label: 'Titel', required: true, wide: true }, { key: 'text', label: 'Wortlaut', type: 'textarea' },
        { key: 'ort', label: 'Ort (Versammlung bzw. Verkündung)', werte: 'versammlungsort' }, { key: 'gericht', label: 'Gericht, Aktenzeichen und Parteien (bei Urteilen)' },
        { key: 'ergebnis', label: 'Ergebnis', type: 'select', options: [['angenommen', 'angenommen'], ['abgelehnt', 'abgelehnt']] },
        { key: 'status', label: 'Status', type: 'select', required: true, options: STATUS }, { key: 'vermerk', label: 'Vermerk (z. B. Anfechtung, Aktenzeichen)', type: 'textarea' }]} />
  );
}

export const ROLLEN: [string, string][] = [['beirat', 'Verwaltungsbeirat'], ['beiratsvorsitz', 'Beiratsvorsitz'], ['hausmeister', 'Hausmeister'],
  ['handwerker', 'Handwerker'], ['dienstleister', 'Dienstleister'], ['versorger', 'Versorger'], ['notfall', 'Notdienst'], ['sonstige', 'Sonstige']];

export function Kontakte(props: { objekt: Row; titel: string }) {
  const [personen] = useLoad<Row[]>(() => call('personen'), []);
  return (
    <Liste titel={props.titel} table="rollen" filter={{ objekt_id: props.objekt.id }}
      laden={() => call('rollenListe', props.objekt.id)} neuLabel="Ansprechpartner hinzufügen"
      zeilenKlasse={(r) => (r.bis && r.bis < heute() ? 'inaktiv' : '')}
      spalten={[['Rolle', (r) => ROLLEN.find(([k]) => k === r.rolle)?.[1] ?? r.rolle], ['Name', (r) => <L zu={{ person: r.person_id }}>{r.name}</L>], ['Telefon', (r) => r.telefon || r.mobil],
        ['E-Mail', (r) => r.email ? <a href="#" onClick={(e) => { e.preventDefault(); window.hv.extern(`mailto:${r.email}`); }}>{r.email}</a> : ''], ['Seit', (r) => datum(r.von)], ['Bis', (r) => datum(r.bis)]]}
      fields={[{ key: 'rolle', label: 'Rolle', type: 'select', required: true, options: ROLLEN },
        { key: 'person_id', label: 'Person (aus dem Adressbuch)', type: 'select', required: true, options: (personen ?? []).map((p) => [p.id, personName(p)]) },
        { key: 'von', label: 'Seit', type: 'date' }, { key: 'bis', label: 'Bis', type: 'date' }, { key: 'notiz', label: 'Notiz', type: 'textarea' }]} />
  );
}
