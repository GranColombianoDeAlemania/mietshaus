import { useState } from 'react';
import { call, datum, fehler, OBJEKT_ART, OBJEKT_ART_HEISST, zahl, type Modus, type Row } from '../api';
import { FormDialog, type Field } from '../Form';
import { useNavi } from '../navi';
import { useLoad } from '../useLoad';
import { bestaetigen } from '../frage';

const FELDER: Field[] = [
  { key: 'bezeichnung', label: 'Bezeichnung', required: true, wide: true },
  { key: 'art', label: 'Verwaltungsart', type: 'select', required: true, options: Object.entries(OBJEKT_ART) },
  { key: 'baujahr', label: 'Baujahr', type: 'number' },
  { key: 'strasse', label: 'Straße', type: 'strasse', wide: true, section: 'Anschrift' },
  { key: 'plz', label: 'PLZ', type: 'plz', ort: 'ort' },
  { key: 'ort', label: 'Ort' },
  { key: 'wj_beginn', label: 'Beginn Wirtschaftsjahr (MM-TT)', section: 'Verwaltung' },
  { key: 'hausmeister', label: 'Hausmeister' },
  { key: 'bank', label: 'Bank', section: 'Objektkonto' },
  { key: 'iban', label: 'IBAN' },
  { key: 'bic', label: 'BIC' },
  { key: 'ruecklage_iban', label: 'IBAN Rücklagenkonto' },
  { key: 'sepa_glaeubiger_id', label: 'SEPA-Gläubiger-ID' },
  { key: 'zahlung_empfaenger', label: 'Zahlungsempfänger (z. B. „WEG Lindenstraße 5“)' },
  { key: 'kaufpreis_ct', label: 'Kaufpreis', type: 'money', section: 'Kauf & Steuer (für Rendite und AfA)' },
  { key: 'kaufnebenkosten_ct', label: 'Kaufnebenkosten', type: 'money' },
  { key: 'kaufdatum', label: 'Kaufdatum', type: 'date' },
  { key: 'gebaeudeanteil', label: 'Gebäudeanteil am Kaufpreis (%)', type: 'number' },
  { key: 'afa_satz', label: 'AfA-Satz (Gebäude)', type: 'select', options: [['2', '2 % – fertiggestellt 1925 bis 2022'], ['2.5', '2,5 % – fertiggestellt vor 1925'], ['3', '3 % – fertiggestellt ab 2023'],
    ['5', '5 % degressiv – Neubau, Baubeginn 10/2023 bis 9/2029 (§ 7 Abs. 5a)']] },
  { key: 'vorsteuer_quote', label: 'Abziehbare Vorsteuer in % (nur bei Gewerbe mit Umsatzsteuer)', type: 'number' },
  { key: 'nk_abgerechnet_bis', label: 'Betriebskosten bereits abgerechnet bis (vor Mietshaus)', type: 'date', section: 'Mietrecht' },
  { key: 'kappungsgrenze', label: 'Kappungsgrenze für Mieterhöhungen (§ 558 BGB)', type: 'select', section: 'Mietrecht',
    options: [['20', '20 % in drei Jahren (Regelfall)'], ['15', '15 % – Gemeinde mit Kappungsgrenzen-Verordnung']] },
  { key: 'mietpreisbremse', label: 'Gebiet mit Mietpreisbremse (Landesverordnung, § 556d BGB)', type: 'check' },
  { key: 'vergleichsmiete_ct', label: 'Ortsübliche Vergleichsmiete je m² (Mietspiegel, Mittelwert)', type: 'money', wide: true },
  { key: 'mietspiegel_von_ct', label: 'Mietspiegel-Spanne von je m²', type: 'money' },
  { key: 'mietspiegel_bis_ct', label: 'Mietspiegel-Spanne bis je m²', type: 'money' },
  { key: 'verwalter_bestellt_ab', label: 'Verwalter bestellt ab (nur WEG)', type: 'date', section: 'Verwalterbestellung (§ 26 WEG)' },
  { key: 'verwalter_bestellt_bis', label: 'Verwalter bestellt bis', type: 'date' },
  { key: 'wertgrenze_ct', label: 'Aufträge ohne Beschluss bis (§ 27 Abs. 2 WEG, laut Beschluss)', type: 'money' },
  { key: 'verwalter_erstbestellung', label: 'Erste Bestellung nach Gründung der WEG (höchstens 3 Jahre)', type: 'check' },
  { key: 'notiz', label: 'Notiz', type: 'textarea', section: 'Sonstiges' },
];

// A click on a house opens its profile (Steckbrief); the buttons lead to its units and to editing.
export function Objekte(props: { modus: Modus; objekte: Row[]; reload: () => void; onOpen: (id: number) => void; onEinheiten: (id: number) => void }) {
  const navi = useNavi();
  // „Stammdaten“ on the fact sheet opens the form of that house at once.
  const [edit, setEdit] = useState<Row | null>(() => {
    try {
      const id = /^objekt-bearbeiten:(\d+)$/.exec(sessionStorage.getItem('aktion') ?? '')?.[1];
      if (id) sessionStorage.removeItem('aktion');
      return id ? props.objekte.find((o) => o.id === Number(id)) ?? null : null;
    } catch { return null; }
  });
  // Archived houses (sold, management ended): hidden everywhere, books and documents kept; they can come back.
  const [archiv, ladeArchiv] = useLoad<Row[]>(() => call('objekte', props.modus, { archiv: true }), [props.modus, props.objekte]);
  const [archivZeigen, setArchivZeigen] = useState(false);
  async function archivieren(o: Row, an: boolean) {
    if (an && !await bestaetigen(`${o.bezeichnung} archivieren? Das Haus verschwindet aus Listen, Cockpit und Hinweisen; Buchungen und Belege bleiben erhalten. Du kannst es jederzeit zurückholen.`, { ja: 'Archivieren' })) return;
    try { await call('objektArchivieren', o.id, an); props.reload(); ladeArchiv(); } catch (e) { fehler(e); }
  }

  return (
    <section>
      <div className="toolbar">
        <h1>Objekte</h1>
        <span className="spacer" />
        <button className="primary" onClick={() => navi.zu({ seite: 'anlegen', aktion: 'anlegen' })}>
          Neues Objekt
        </button>
      </div>
      {props.objekte.length === 0 ? (
        <p className="hinweis">
          Noch keine Objekte in der {props.modus === 'weg' ? 'WEG-Verwaltung' : 'Mietverwaltung'}. Gemischte Objekte
          (Miete und WEG im selben Haus) erscheinen in beiden Bereichen.
        </p>
      ) : (
        <table data-direkt="">
          <thead>
            <tr>
              <th>Bezeichnung</th><th data-kurz="wert">Art</th><th data-kurz="neben">Anschrift</th><th className="num">Einheiten</th><th className="num">Fläche m²</th><th />
            </tr>
          </thead>
          <tbody>
            {props.objekte.map((o) => (
              <tr key={o.id} className="klickbar" title="Steckbrief öffnen" onClick={() => props.onOpen(o.id)}>
                <td><b className="linktext">{o.bezeichnung}</b></td>
                <td><span className={`tag art-${o.art}`} title={OBJEKT_ART_HEISST[o.art]}>{OBJEKT_ART[o.art]}</span></td>
                <td>{[o.strasse, [o.plz, o.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ')}</td>
                <td className="num">{o.anzahl_einheiten}</td>
                <td className="num">{zahl(o.flaeche)}</td>
                <td className="aktionen" onClick={(e) => e.stopPropagation()}>
                  <button onClick={() => props.onEinheiten(o.id)}>Einheiten</button>
                  <button onClick={() => setEdit(o)}>Bearbeiten</button>
                  <button onClick={() => archivieren(o, true)}>Archivieren</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {props.objekte.length > 0 && <details className="klein art-hilfe"><summary className="hinweis">Was bedeuten die Arten?</summary>
        <dl>{Object.entries(OBJEKT_ART).map(([k, name]) => <div key={k}><dt><span className={`tag art-${k}`}>{name}</span></dt><dd>{OBJEKT_ART_HEISST[k]}</dd></div>)}</dl></details>}
      {(archiv?.length ?? 0) > 0 && (
        <div className="buttons">
          <button className="link" onClick={() => setArchivZeigen(!archivZeigen)}>{archivZeigen ? 'Archivierte Häuser ausblenden' : `Archivierte Häuser (${archiv!.length})`}</button>
        </div>
      )}
      {archivZeigen && (archiv?.length ?? 0) > 0 && (
        <table>
          <thead><tr><th>Archiviert</th><th>Bezeichnung</th><th>Anschrift</th><th /></tr></thead>
          <tbody>{archiv!.map((o) => (
            <tr key={o.id}><td>{datum(o.archiviert)}</td><td>{o.bezeichnung}</td><td>{[o.strasse, [o.plz, o.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ')}</td>
              <td className="aktionen"><button onClick={() => archivieren(o, false)}>Zurückholen</button></td></tr>
          ))}</tbody>
        </table>
      )}
      {edit && (
        <FormDialog
          title="Objekt bearbeiten"
          fields={FELDER}
          zusatz="objekte"
          row={edit}
          onSave={(r) => call('save', 'objekte', r)}
          onDelete={() => call('remove', 'objekte', edit.id)}
          onClose={() => {
            setEdit(null);
            props.reload();
          }}
        />
      )}
    </section>
  );
}
