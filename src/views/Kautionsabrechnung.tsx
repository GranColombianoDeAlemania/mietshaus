// Settling a deposit in one window (E-27): balance, interest, open items, damage and the part kept back. Releasing books
// the set-off, files the letter and leaves the payout open until it is entered as transferred.
import { useEffect, useState } from 'react';
import * as I from 'lucide-react';
import { anrede, call, datum, euro, fehler, heute, inTagen, parseCent, type Row } from '../api';
import { useLoad } from '../useLoad';
import { L } from '../navi';
import { Dialog } from '../ui';
import { absaetze, absenderAus, alsPdfAblegen, brief, empfaengerVon, esc, tabelle } from '../dokument';
import { ibanGueltig, painUeberweisung } from '../bankformate';
import { bestaetigen, hinweis } from '../frage';
import { Folge } from '../Ablauf';
import { RueckgabeFrist } from './MieteExtras';

const text2 = (ct: number) => (ct / 100).toFixed(2).replace('.', ',');
const monatName = (n: number) => `${n} ${n === 1 ? 'Monat' : 'Monate'}`;
const OHNE_GELD = ['buergschaft', 'verpfaendung'];

// Where the proposed amount comes from. The law names no figure, only an appropriate one (BGH VIII ZR 71/05).
function herkunft(e: Row | null) {
  if (!e) return '';
  if (e.grund === 'pauschale') return 'Betriebskosten sind pauschal vereinbart, es folgt keine Abrechnung.';
  if (e.grund === 'abgerechnet') return 'Alle Mietmonate sind abgerechnet, ein Einbehalt ist nicht mehr nötig.';
  if (e.grund === 'verfristet') return 'Für die Mietzeit ist die Abrechnungsfrist vorbei (§ 556 Abs. 3 BGB), eine Nachzahlung ist in der Regel ausgeschlossen.';
  const offen = `Noch nicht abgerechnet: ${datum(e.von)} bis ${datum(e.bis)} (${monatName(e.monate)}).${e.verfristet_bis ? ` Bis ${datum(e.verfristet_bis)} ist die Abrechnungsfrist vorbei (§ 556 Abs. 3 BGB).` : ''}`;
  if (e.grund === 'keine') return `${offen} Es gibt keine frühere Abrechnung als Anhaltspunkt. Ein Einbehalt muss angemessen sein.`;
  if (e.grund === 'guthaben') return `${offen} Die letzte Abrechnung ergab keine Nachzahlung, deshalb 0 €.`;
  return `${offen} Letzte Nachzahlung ${euro(e.nachzahlung_ct)} für ${monatName(e.basis_monate)}, davon ${e.monate}/${e.basis_monate}.`;
}

async function schreiben(v: Row, a: Row, k: Row, objekt: Row) {
  const einst = await call('einstellungen');
  const p = await empfaengerVon(v);
  const d = a.daten;
  const minus = (ct: number) => `#r${euro(-ct)}`;
  const zeilen = [
    ['Kaution', `#r${euro(d.stand_ct)}`],
    ...(d.zinsen_ct ? [['Zinsen', `#r${euro(d.zinsen_ct)}`]] : []),
    ...d.posten.map((x: Row) => [esc(x.text), minus(x.betrag_ct)]),
    ...d.schaeden.map((x: Row) => [`Schadensersatz: ${esc(x.text)}`, minus(x.betrag_ct)]),
    ...(a.einbehalt_ct ? [['Einbehalt für die noch ausstehende Betriebskostenabrechnung', minus(a.einbehalt_ct)]] : []),
  ];
  const ohneGeld = OHNE_GELD.includes(k.art);
  const schluss = [
    a.auszahlung_ct > 0
      ? ohneGeld ? (k.art === 'buergschaft' ? 'Die Bürgschaftsurkunde geben wir zurück.' : 'Das verpfändete Konto geben wir frei.')
        : p.iban ? `Den Betrag von ${euro(a.auszahlung_ct)} überweisen wir auf Ihr Konto (IBAN ${p.iban}).`
          : `Bitte teilen Sie uns Ihre Bankverbindung mit, damit wir den Betrag von ${euro(a.auszahlung_ct)} überweisen können.`
      : 'Es verbleibt kein auszuzahlender Betrag.',
    a.einbehalt_ct ? 'Über den einbehaltenen Betrag rechnen wir ab, sobald die Betriebskostenabrechnung für Ihre Mietzeit vorliegt.' : '',
    d.rest_offen_ct ? `Auf Ihrem Mieterkonto bleiben nach der Verrechnung ${euro(d.rest_offen_ct)} offen. Bitte überweisen Sie diesen Betrag bis zum ${datum(inTagen(14))}.` : '',
  ].filter(Boolean).join('\n\n');
  const dok = await alsPdfAblegen([brief({ absender: absenderAus(einst), empfaenger: p, betreff: `Kautionsabrechnung – ${objekt.bezeichnung}, ${v.einheit}`,
    info: [['Objekt', objekt.bezeichnung], ['Einheit', v.einheit], ['Mietende', datum(v.ende)]],
    inhalt: `<p>${esc(anrede(p))}</p><p>wir rechnen Ihre Mietkaution wie folgt ab:</p>${tabelle(['Vorgang', '#rBetrag'], zeilen, { summe: [ohneGeld ? 'Frei wird' : 'Auszahlung', `#r${euro(a.auszahlung_ct)}`] })}
      ${absaetze(schluss)}<p class="unterschrift">Mit freundlichen Grüßen<br><br>${esc(einst.verwalter_name ?? '')}</p>` })],
    `Kautionsabrechnung ${v.name} ${a.datum}`, { objekt_id: v.objekt_id, einheit_id: v.einheit_id, person_id: v.person_id, typ: 'Brief', datum: a.datum, titel: `Kautionsabrechnung ${v.name}` });
  await call('kautionBrief', a.id, dok.id);
}

export function Kautionsabrechnung(props: { vertragId: number; objekt: Row; onClose: () => void }) {
  const [tag, setTag] = useState(heute());
  const [x, reload] = useLoad<Row>(() => call('kautionVorschlag', props.vertragId, tag), [props.vertragId, tag]);
  const [frist] = useLoad<Row | null>(() => call('rueckgabeFrist', props.vertragId), [props.vertragId]);
  const [person] = useLoad<Row | null>(() => (x ? call('get', 'personen', x.vertrag.person_id) : Promise.resolve(null)), [x?.vertrag.person_id]);
  const [f, setF] = useState<Row | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [ueberwiesen, setUeberwiesen] = useState(heute());
  const [trotzdem, setTrotzdem] = useState(false);

  // The proposal fills the form: oldest items first, as far as the deposit reaches; what is kept back comes last.
  useEffect(() => {
    if (!x || !frist && frist !== null) return;
    let rest = x.stand_ct + x.zinsen_ct;
    const ohne = OHNE_GELD.includes(x.kaution?.art);
    const posten = x.offen.map((o: Row) => {
      const ct = ohne ? 0 : Math.min(o.offen_ct, rest);
      rest -= ct;
      return { ...o, an: ct > 0, betrag: text2(ct || o.offen_ct) };
    });
    setF({ zinsen: x.zinsen_ct ? text2(x.zinsen_ct) : '', posten, schaeden: (x.abrechnungen.length ? [] : frist?.maengel_text ?? []).map((m: string) => ({ text: m, betrag: '' })),
      einbehalt: x.einbehalt?.betrag_ct ? text2(Math.min(x.einbehalt.betrag_ct, rest)) : '' });
  }, [x, frist]);
  if (!x || !f) return null;

  const v = x.vertrag, k = x.kaution;
  const ohneGeld = OHNE_GELD.includes(k?.art);
  const zinsen = parseCent(f.zinsen), einbehalt = parseCent(f.einbehalt);
  const gewaehlt = f.posten.filter((p: Row) => p.an).map((p: Row) => ({ posten_id: p.id, betrag_ct: parseCent(p.betrag) }));
  const schaeden = f.schaeden.map((s: Row) => ({ text: s.text.trim(), betrag_ct: parseCent(s.betrag) })).filter((s: Row) => s.betrag_ct);
  const abzug = [...gewaehlt, ...schaeden].reduce((s, p) => s + p.betrag_ct, 0) + einbehalt;
  const auszahlung = x.stand_ct + zinsen - abzug;
  const offene = x.offene_auszahlung;
  const alteAnschrift = !!person && (!person.strasse || person.strasse.trim() === (props.objekt.strasse ?? '').trim());
  const setPosten = (i: number, y: Row) => setF({ ...f, posten: f.posten.map((p: Row, j: number) => (j === i ? { ...p, ...y } : p)) });
  const setSchaden = (i: number, y: Row) => setF({ ...f, schaeden: f.schaeden.map((s: Row, j: number) => (j === i ? { ...s, ...y } : s)) });
  const tun = async (fn: () => Promise<unknown>) => { setLaeuft(true); try { await fn(); } catch (e) { fehler(e); } finally { setLaeuft(false); reload(); } };

  const freigeben = () => tun(async () => {
    const a = await call('kautionAbrechnen', v.id, { datum: tag, zinsen_ct: zinsen, posten: gewaehlt, schaeden, einbehalt_ct: einbehalt });
    // Booked already: a letter that fails can be made again from the settlement.
    await schreiben(v, a, k, props.objekt);
  });

  const datei = (a: Row) => tun(async () => {
    const von = k.iban || props.objekt.iban;
    if (!person?.iban || !ibanGueltig(person.iban)) return hinweis(`Bei ${v.name} fehlt eine gültige IBAN. Trage sie in den Kontaktdaten ein.`);
    if (!von || !ibanGueltig(von)) return hinweis('Es fehlt eine gültige IBAN, von der überwiesen wird. Trage sie bei der Anlage der Kaution oder im Haus ein.');
    const schluessel = `kaution:${a.id}`;
    const vermerk = (await call<Record<string, Row>>('sepaVermerke', props.objekt.id, 'ueberweisung', a.datum))[schluessel];
    if (vermerk && !await bestaetigen(`Diese Auszahlung steht schon in einer Überweisungsdatei vom ${datum(vermerk.erstellt.slice(0, 10))}. Trotzdem noch eine erstellen?`)) return;
    const xml = painUeberweisung({ auftraggeber: props.objekt.bezeichnung, iban: von, bic: k.iban ? undefined : props.objekt.bic, ausfuehrung: heute(),
      posten: [{ name: v.name, iban: person.iban, betrag_ct: a.auszahlung_ct, zweck: `Kaution ${v.einheit} Abrechnung ${datum(a.datum)}`, e2e: `KAUTION-${a.id}` }] });
    if (!await window.hv.speichern(xml, `Kaution ${v.name} ${a.datum}.xml`, { name: 'SEPA-XML', extensions: ['xml'] })) return;
    await call('sepaVermerken', props.objekt.id, 'ueberweisung', heute(), [{ schluessel, betrag_ct: a.auszahlung_ct }]);
  });

  const zuruecknehmen = (a: Row) => tun(async () => {
    if (await bestaetigen(`Die Abrechnung vom ${datum(a.datum)} zurücknehmen? Die Verrechnung wird storniert, der Bestand der Kaution ist wieder wie vorher, und das Schreiben kommt in den Papierkorb.`, { ja: 'Zurücknehmen' }))
      await call('kautionZuruecknehmen', a.id);
  });

  // Settled but for the part kept back: nothing to do until the statement is there.
  const wartet = !offene && !trotzdem && !!x.abrechnungen.at(-1)?.einbehalt_ct && x.stand_ct > 0 && x.einbehalt?.monate > 0;
  const bereit = !x.laeuft && !!k && !offene && !wartet && x.stand_ct + zinsen > 0;
  return (
    <Dialog titel={`Kaution abrechnen – ${v.name}, ${v.einheit}`} onClose={props.onClose} breit aktionen={bereit
      ? <button className="primary" disabled={laeuft || auszahlung < 0} onClick={freigeben}>Freigeben und Schreiben ablegen</button> : undefined}>
      {!k && <p className="hinweisbox">Für dieses Mietverhältnis ist noch keine Kaution erfasst.</p>}
      {x.laeuft && <p className="hinweisbox">Das Mietverhältnis läuft {v.ende ? <>noch bis <b>{datum(v.ende)}</b></> : 'ohne Enddatum'}. Abgerechnet wird nach dem Auszug.</p>}
      {k && !x.laeuft && !wartet && <RueckgabeFrist x={frist} />}
      {offene && (
        <div className="kau-offen">
          <p>Freigegeben am {datum(offene.datum)}: <b>{euro(offene.auszahlung_ct)}</b> {ohneGeld ? 'sind freizugeben.' : <>sind an {v.name} zu überweisen{person?.iban ? ` (IBAN ${person.iban})` : ''}. Die Software überweist nichts selbst.</>}</p>
          <div className="buttons">
            {!ohneGeld && <button className="icon" disabled={laeuft} onClick={() => datei(offene)}><I.FileDown size={15} />Überweisungsdatei</button>}
            <span className="spacer" />
            <label className="kau-tag">{ohneGeld ? 'Zurückgegeben am' : 'Überwiesen am'}<input type="date" value={ueberwiesen} onChange={(e) => setUeberwiesen(e.target.value)} /></label>
            <button className="primary" disabled={laeuft} onClick={() => tun(() => call('kautionAusgezahlt', offene.id, ueberwiesen))}>Eintragen</button>
          </div>
        </div>
      )}
      {wartet && (
        <div className="kau-offen">
          <p><b>{euro(x.stand_ct)}</b> bleiben für die Betriebskosten {datum(x.einbehalt.von)} bis {datum(x.einbehalt.bis)} einbehalten. Sobald diese Abrechnung gespeichert ist, erinnert dich das Cockpit an den Rest.</p>
          <div className="buttons"><span className="spacer" /><button onClick={() => setTrotzdem(true)}>Schon jetzt abrechnen</button></div>
        </div>
      )}
      {bereit && (
        <>
          {alteAnschrift && <p className="hinweisbox">Für {v.name} ist keine neue Anschrift hinterlegt. Das Schreiben ginge an die alte Wohnung. <L zu={{ person: v.person_id }}>Anschrift eintragen</L></p>}
          <div className="maske"><label>Datum der Abrechnung<input type="date" max={heute()} value={tag} onChange={(e) => e.target.value && setTag(e.target.value)} /></label></div>
          <table className="kau-rechnung">
            <tbody>
              <tr><td>Kaution (Bestand)</td><td className="num">{euro(x.stand_ct)}</td></tr>
              <tr><td>Zinsen{k.zinssatz ? <span className="klein hinweis"> · seit der letzten Zinsbuchung berechnet</span> : null}</td>
                <td className="num">+ <input className="num zelle" aria-label="Zinsen in Euro" value={f.zinsen} placeholder="0,00" onChange={(e) => setF({ ...f, zinsen: e.target.value })} /></td></tr>
              <tr className="kau-kopf"><th colSpan={2}>Offen auf dem Mieterkonto</th></tr>
              {f.posten.map((p: Row, i: number) => (
                <tr key={p.id}><td><label className="check"><input type="checkbox" checked={p.an} disabled={ohneGeld} onChange={(e) => setPosten(i, { an: e.target.checked })} /> {p.text}</label>
                  <span className="klein hinweis"> · fällig {datum(p.datum)}, offen {euro(p.offen_ct)}</span></td>
                  <td className="num">− <input className="num zelle" aria-label={`Verrechnen: ${p.text}`} disabled={!p.an} value={p.betrag} onChange={(e) => setPosten(i, { betrag: e.target.value })} /></td></tr>
              ))}
              {!f.posten.length && <tr><td colSpan={2} className="hinweis">Nichts offen.</td></tr>}
              <tr className="kau-kopf"><th colSpan={2}>Schäden</th></tr>
              {f.schaeden.map((s: Row, i: number) => (
                <tr key={i}><td><input className="kau-text" aria-label="Schaden" value={s.text} placeholder="z. B. Türblatt Bad" disabled={ohneGeld} onChange={(e) => setSchaden(i, { text: e.target.value })} /></td>
                  <td className="num">− <input className="num zelle" aria-label={`Betrag für ${s.text || 'Schaden'}`} value={s.betrag} placeholder="0,00" disabled={ohneGeld} onChange={(e) => setSchaden(i, { betrag: e.target.value })} /></td></tr>
              ))}
              {!ohneGeld && <tr><td colSpan={2}><button className="link" onClick={() => setF({ ...f, schaeden: [...f.schaeden, { text: '', betrag: '' }] })}>+ Schaden</button></td></tr>}
              <tr className="kau-kopf"><th colSpan={2}>Einbehalt für Betriebskosten</th></tr>
              <tr><td className="klein hinweis">{herkunft(x.einbehalt)}</td>
                <td className="num">− <input className="num zelle" aria-label="Einbehalt in Euro" value={f.einbehalt} placeholder="0,00" onChange={(e) => setF({ ...f, einbehalt: e.target.value })} /></td></tr>
            </tbody>
            <tfoot><tr><td>{ohneGeld ? 'Frei wird' : `Auszahlung an ${v.name}`}</td><td className={`num ${auszahlung < 0 ? 'fehlertext' : ''}`} aria-live="polite">{euro(auszahlung)}</td></tr></tfoot>
          </table>
          {auszahlung < 0 && <p className="fehler">Es wird {euro(-auszahlung)} mehr abgezogen, als da ist. Kürze einen Betrag; der Rest bleibt auf dem Mieterkonto offen.</p>}
          {ohneGeld && <p className="klein hinweis">Bei {k.art === 'buergschaft' ? 'einer Bürgschaft' : 'einem verpfändeten Konto'} liegt kein Geld bei dir. Offene Beträge fordere zuerst bei der Bank an und stelle danach die Anlage um.</p>}
          {x.guthaben_ct > 0 && <p className="klein hinweis">Auf dem Mieterkonto steht außerdem ein Guthaben von {euro(x.guthaben_ct)}. Es ist hier nicht enthalten.</p>}
          <Folge danach={`Mietshaus bucht die gewählten Beträge auf dem Mieterkonto als bezahlt und legt das Schreiben bei ${v.name} ab. Überwiesen und verschickt wird nichts.`}
            zurueck={ohneGeld ? 'geht, bis du die Rückgabe einträgst.' : 'geht, bis du die Überweisung einträgst.'} />
        </>
      )}
      {k && !x.laeuft && !offene && !wartet && !bereit && <p className="hinweisbox">Die Kaution ist vollständig abgerechnet.</p>}
      {x.abrechnungen.length > 0 && (
        <>
          <h3>Bisherige Abrechnungen</h3>
          <table><thead><tr><th>Datum</th><th className="num">Einbehalten</th><th className="num">Auszahlung</th><th>Stand</th><th /></tr></thead>
            <tbody>{x.abrechnungen.map((a: Row, i: number) => (
              <tr key={a.id}><td>{datum(a.datum)}</td><td className="num">{euro(a.einbehalt_ct)}</td><td className="num">{euro(a.auszahlung_ct)}</td>
                <td>{a.ausgezahlt_am ? `${ohneGeld ? 'zurückgegeben' : 'überwiesen'} am ${datum(a.ausgezahlt_am)}` : a.auszahlung_ct ? 'noch offen' : 'nichts auszuzahlen'}</td>
                <td className="aktionen">{a.dokument_id ? <L zu={{ dokument: a.dokument_id }}>Schreiben</L>
                  : <button disabled={laeuft} onClick={() => tun(() => schreiben(v, a, k, props.objekt))}>Schreiben erstellen</button>}
                  {!a.ausgezahlt_am && i === x.abrechnungen.length - 1 && <button disabled={laeuft} onClick={() => zuruecknehmen(a)}>Zurücknehmen</button>}</td></tr>
            ))}</tbody></table>
        </>
      )}
    </Dialog>
  );
}
