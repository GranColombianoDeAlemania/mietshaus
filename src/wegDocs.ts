// What the owners of an association get (E-30): one package per owner – invitation with proxy form, statement and plan,
// minutes, circular resolution – and the same packages in one file for printing.
import { anrede, call, datum, personName, zahl, type Row } from './api';
import { absaetze, absenderAus, alsPdf, alsPdfAblegen, bericht, brief, empfaengerVon, esc, tabelle, zahlungsAbsender, type Absender } from './dokument';
import { wegEinzel, wegGesamt, wiplEinzel, wiplGesamt } from './abrechnungDocs';

export type SendungArt = 'einladung' | 'protokoll' | 'abrechnung' | 'umlauf' | 'umlaufergebnis';
export const ABSTIMMUNG: [string, string][] = [['kopf', 'nach Köpfen (§ 25 WEG)'], ['mea', 'nach Miteigentumsanteilen'], ['objekt', 'nach Einheiten']];
export const MEHRHEIT: [string, string][] = [['einfach', 'einfache Mehrheit (§ 25 WEG)'], ['doppelt', 'bauliche Veränderung: einfache Mehrheit; Kosten für alle bei > 2/3 der Stimmen und > 1/2 der MEA (§§ 20, 21)'],
  ['dreiviertel', 'drei Viertel: Beschluss, der Online-Versammlungen zulässt (§ 23 Abs. 1a)'], ['allstimmig', 'Zustimmung aller Eigentümer']];
export const VERBOT: [string, string][] = [['Rechtsgeschäft mit ihm', 'Rechtsgeschäft mit ihm'], ['Rechtsstreit gegen ihn', 'Rechtsstreit gegen ihn'], ['rechtskräftig verurteilt nach § 17 WEG', 'rechtskräftig verurteilt (§ 17 WEG)']];
const plusTage = (iso: string, n: number) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const zeilen = (text: unknown) => esc(text).replace(/\n/g, '<br>');

// Three weeks between arrival and meeting (§ 24 Abs. 4 WEG); by post three days for delivery.
export function ladungsfrist(v: Row) {
  const postlauf = (v.einladung_weg ?? 'post') === 'post' ? 3 : 0;
  return { postlauf, spaetestens: plusTage(v.datum, -21 - postlauf), eingehalten: v.einladung_am ? plusTage(v.einladung_am, postlauf) <= plusTage(v.datum, -21) : null };
}

const gruss = (name: unknown) => `<p class="unterschrift">Mit freundlichen Grüßen<br><br>${esc(name ?? '')}</p>`;

function namenJeEinheit(empfaenger: Row[]) {
  const m = new Map<number, { beginn: string; name: string }[]>();
  for (const e of empfaenger) for (const x of e.eigentum) m.set(x.einheit_id, [...(m.get(x.einheit_id) ?? []), { beginn: x.beginn, name: e.name + (x.ende ? ` (bis ${datum(x.ende)})` : '') }]);
  return new Map([...m].map(([id, l]) => [id, l.sort((a, b) => a.beginn.localeCompare(b.beginn)).map((x) => x.name).join('; ')]));
}

// The pages of a statement or plan for one owner: the whole, then each of their units. A buyer who came after the year
// gets the statement of the unit, since they owe its result.
async function abrechnungSeiten(g: Row, e: Row, objekt: Row, absender: Absender, p: Row, namen?: Map<number, string>): Promise<string[]> {
  const d = g.daten;
  if (g.typ === 'weg') {
    const teile = e.eigentum.flatMap((x: Row) => {
      const eigene = d.ergebnisse.filter((r: Row) => r.segment.vertrag.id === x.id);
      return eigene.length ? eigene : d.ergebnisse.filter((r: Row) => r.segment.einheit.id === x.einheit_id).slice(-1);
    });
    return [wegGesamt(d, objekt), ...teile.map((r: Row) => wegEinzel(d, r, absender, objekt, p))];
  }
  const teile = e.eigentum.flatMap((x: Row) => d.zeilen.filter((z: Row) => z.einheit.id === x.einheit_id)
    .map((z: Row) => wiplEinzel(d, z, absender, objekt, p, x.beginn > d.ab ? x.beginn : d.ab, x.ende)));
  return [wiplGesamt(d, objekt, namen), ...teile];
}

function einladung(v: Row, e: Row, objekt: Row, einst: Row, p: Row, anlagen: boolean): string[] {
  const tops = v.tops.map((t: Row) => `<p><b>TOP ${t.nr}: ${esc(t.titel)}</b>${t.beschlussvorschlag ? ' (Beschlussfassung)' : ''}${t.erlaeuterung ? `<br>${zeilen(t.erlaeuterung)}` : ''}${t.beschlussvorschlag ? `<br><i>Beschlussvorschlag:</i> ${zeilen(t.beschlussvorschlag)}` : ''}</p>`).join('');
  const info: [string, string][] = [['Objekt', objekt.bezeichnung]];
  return [
    brief({ absender: absenderAus(einst), empfaenger: p, betreff: `Einladung zur ${v.art === 'ordentlich' ? 'ordentlichen' : 'außerordentlichen'} Eigentümerversammlung – ${objekt.bezeichnung}`, info,
      inhalt: `<p>${esc(anrede(p))}</p>${absaetze(`hiermit laden wir Sie zur Eigentümerversammlung ein:\n\nDatum: ${datum(v.datum)}, ${v.uhrzeit ?? ''} Uhr\nOrt: ${v.virtuell ? 'online – die Zugangsdaten folgen rechtzeitig' : v.ort ?? ''}`)}
        <h2>Tagesordnung</h2>${tops}${anlagen ? '<p>Ihre Unterlagen zu den Beschlüssen liegen bei.</p>' : ''}${absaetze('Sollten Sie verhindert sein, können Sie sich durch eine Person Ihres Vertrauens vertreten lassen; die Vollmacht muss in Textform vorliegen (§ 25 Abs. 3 WEG). Ein Vordruck liegt bei. Die Versammlung ist unabhängig von der Zahl der Anwesenden beschlussfähig (§ 25 Abs. 1 WEG).')}
        ${gruss(einst.verwalter_name)}` }),
    brief({ absender: absenderAus(einst), empfaenger: p, betreff: `Vollmacht für die Eigentümerversammlung am ${datum(v.datum)}`, info,
      inhalt: absaetze(`Ich, ${personName(p)}, Eigentümer/in von ${e.einheiten.join(', ')}, bevollmächtige\n\n______________________________________ (Name, Anschrift)\n\nmich in der Eigentümerversammlung am ${datum(v.datum)} zu vertreten und das Stimmrecht für mich auszuüben – ohne Weisung / mit folgenden Weisungen:\n\n______________________________________\n\n______________________________________\n\nOrt, Datum, Unterschrift: ______________________________________`) }),
  ];
}

export async function protokollSeite(v: Row, objekt: Row): Promise<string> {
  const [eigentuemer, anwesend, rollen] = await Promise.all([call<Row[]>('stimmen', objekt.id, 'kopf', v.datum), call<Row[]>('anwesenheit', v.id), call<Row[]>('rollenListe', objekt.id)]);
  const wer = new Map(anwesend.map((x) => [x.person_id, x]));
  const name = (pid: number) => eigentuemer.find((e) => e.person_id === pid)?.name ?? '';
  const beirat = rollen.find((r) => r.rolle === 'beiratsvorsitz' && (!r.bis || r.bis >= v.datum));
  const da = eigentuemer.filter((e) => wer.has(e.person_id));
  const f = ladungsfrist(v);
  // Only what is recorded: an invitation too late or unknown is not certified as proper.
  const einberufung = !v.einladung_am ? 'Wann die Einladungen verschickt wurden, ist nicht erfasst.'
    : f.eingehalten ? `Die Versammlung ist ordnungsgemäß einberufen (Einladung vom ${datum(v.einladung_am)}, Ladungsfrist von drei Wochen eingehalten).`
      : `Die Einladungen wurden am ${datum(v.einladung_am)} verschickt. Die Ladungsfrist von drei Wochen (§ 24 Abs. 4 WEG) ist nicht eingehalten.`;
  const anwesenheit = da.length ? tabelle(['Eigentümer', 'Einheiten', 'anwesend'], da.map((e) => [esc(e.name), esc(e.einheiten.join(', ')), wer.get(e.person_id)!.status === 'vertreten' ? `vertreten durch ${esc(wer.get(e.person_id)!.vertreter || '–')}` : 'persönlich'])) : '<p>Anwesenheit nicht erfasst.</p>';
  const punkt = (t: Row) => `<h2>TOP ${t.nr}: ${esc(t.titel)}</h2>${t.erlaeuterung ? absaetze(t.erlaeuterung) : ''}
    ${t.beschlussvorschlag ? `<p><i>Beschlussantrag:</i> ${zeilen(t.beschlussvorschlag)}</p>` : ''}
    ${(t.stimmverbote ?? []).map((s: Row) => `<p>${esc(name(s.person_id))} war von der Abstimmung ausgeschlossen (Stimmverbot nach § 25 Abs. 4 WEG${s.grund ? `: ${esc(s.grund)}` : ''}).</p>`).join('')}
    ${t.ja != null ? `<p>Abstimmung ${ABSTIMMUNG.find(([a]) => a === t.abstimmungsart)?.[1]}, erforderlich: ${MEHRHEIT.find(([m]) => m === (t.mehrheit ?? 'einfach'))?.[1]}: Ja ${zahl(t.ja)}, Nein ${zahl(t.nein ?? 0)}, Enthaltung ${zahl(t.enthaltung ?? 0)}.</p>
    <p class="hervor">Der Versammlungsleiter stellt fest und verkündet: Beschluss ${esc(t.ergebnis ?? '')}.</p>` : t.beschlussvorschlag ? '<p>Über diesen Punkt ist keine Abstimmung erfasst.</p>' : ''}`;
  return bericht('Protokoll der Eigentümerversammlung', objekt.bezeichnung, `<p>Datum: ${datum(v.datum)} · Beginn: ${v.uhrzeit ?? '–'} Uhr · Ende: ${v.ende ?? '–'} Uhr · Ort: ${esc(v.virtuell ? 'online' : v.ort ?? '')}<br>Versammlungsleitung: ${esc(v.leitung ?? '')} · Protokoll: ${esc(v.protokoll ?? '')}</p>
    <h2>Anwesenheit</h2>${anwesenheit}<p>${einberufung} Sie ist unabhängig von der Zahl der Anwesenden beschlussfähig (§ 25 Abs. 1 WEG).</p>${v.tops.map(punkt).join('')}
    <p class="unterschrift">____________________________ &nbsp;&nbsp; ____________________________${beirat ? ' &nbsp;&nbsp; ____________________________' : ''}<br>Versammlungsleitung &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; Wohnungseigentümer/in${beirat ? ` &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; Beiratsvorsitz (${esc(beirat.name)})` : ''}</p>
    <p class="klein">Unterschrieben von Versammlungsleitung, einem Wohnungseigentümer und – wenn ein Beirat bestellt ist – dem Beiratsvorsitz oder dessen Vertretung (§ 24 Abs. 6 WEG).</p>`);
}

function umlaufBrief(u: Row, e: Row, objekt: Row, einst: Row, p: Row, anlagen: boolean): string[] {
  const alle = u.mehrheit === 'alle';
  const info: [string, string][] = [['Objekt', objekt.bezeichnung]];
  return [
    brief({ absender: absenderAus(einst), empfaenger: p, betreff: `Umlaufbeschluss: ${u.titel}`, info,
      inhalt: `<p>${esc(anrede(p))}</p><p>wir bitten Sie, über den folgenden Antrag ohne Versammlung abzustimmen (Umlaufbeschluss, § 23 Abs. 3 WEG).</p>${u.erlaeuterung ? absaetze(u.erlaeuterung) : ''}
        <h2>Antrag</h2><p>${zeilen(u.antrag)}</p>
        <p>${alle ? 'Der Beschluss kommt nur zustande, wenn alle Eigentümer in Textform zustimmen. Fehlt eine Zustimmung, ist nichts beschlossen.'
          : `Es genügt die einfache Mehrheit der abgegebenen Stimmen. Das haben die Eigentümer für diesen Gegenstand zugelassen (Beschluss Nr. ${esc(u.zulassung?.nr)} vom ${datum(u.zulassung?.datum)}).`}</p>
        <p>Bitte antworten Sie${u.frist ? ` bis zum <b>${datum(u.frist)}</b>` : ' bald'} in Textform, zum Beispiel per E-Mail oder mit dem beiliegenden Antwortbogen.${anlagen ? ' Ihre Unterlagen dazu liegen bei.' : ''}</p>${gruss(einst.verwalter_name)}` }),
    brief({ absender: absenderAus(einst), empfaenger: p, betreff: `Antwortbogen: ${u.titel}`, info, datum: null,
      inhalt: `<p>Eigentümer/in: ${esc(personName(p))}, ${esc(e.einheiten.join(', '))}</p><p><i>Antrag:</i> ${zeilen(u.antrag)}</p>
        <p>☐ Ich stimme dem Antrag zu.</p><p>☐ Ich stimme dem Antrag nicht zu.</p>${alle ? '' : '<p>☐ Ich enthalte mich.</p>'}<p>Ort, Datum, Unterschrift: ______________________________________</p>` }),
  ];
}

function umlaufErgebnis(u: Row, objekt: Row, einst: Row, p: Row): string[] {
  const text = u.ergebnis === 'nicht zustande gekommen' ? 'Der Beschluss ist nicht zustande gekommen, weil nicht alle Eigentümer zugestimmt haben.'
    : `Der Antrag ist ${esc(u.ergebnis)}. Er steht als Nr. ${esc(u.beschluss_nr)} in der Beschluss-Sammlung.`;
  return [brief({ absender: absenderAus(einst), empfaenger: p, betreff: `Ergebnis des Umlaufbeschlusses: ${u.titel}`, info: [['Objekt', objekt.bezeichnung]],
    inhalt: `<p>${esc(anrede(p))}</p><p>am ${datum(u.abgeschlossen_am)} haben wir das Ergebnis des Umlaufbeschlusses festgestellt.</p><h2>Antrag</h2><p>${zeilen(u.antrag)}</p>
      <p class="hervor">${text}</p><p>Ja ${zahl(u.ja)}, Nein ${zahl(u.nein)}, Enthaltung ${zahl(u.enthaltung)}, ohne Antwort ${zahl(u.offen)}.</p>${gruss(einst.verwalter_name)}` })];
}

// Loads what a dispatch needs once and builds the pages of each owner from it.
export async function paketBauer(art: SendungArt, id: number, objekt: Row) {
  const einst = await call('einstellungen');
  const absender = zahlungsAbsender(einst, objekt);
  // Everybody who owns in the time of a plan, per unit: a seller and a buyer both stand in the overview.
  const eigner = new Map<number, Map<number, string>>();
  const adresse = (e: Row) => empfaengerVon({ einheit_id: e.einheit_id, person_id: e.person_id });
  const dazu = async (ids: number[]) => Promise.all([...new Set(ids)].map(async (x) => {
    const g = await call<Row>('abrechnungLaden', x);
    if (g.typ === 'wipl') eigner.set(g.id, namenJeEinheit((await call<Row>('wegVersand', 'abrechnung', x)).empfaenger));
    return g;
  }));
  const mit = async (liste: Row[], e: Row, p: Row) => (await Promise.all(liste.map((g) => abrechnungSeiten(g, e, objekt, absender, p, eigner.get(g.id))))).flat();
  if (art === 'einladung' || art === 'protokoll') {
    const v = await call<Row>('versammlung', id);
    if (art === 'protokoll') {
      const seite = await protokollSeite(v, objekt);
      return { name: `Protokoll Versammlung ${v.datum}`, typ: 'Protokoll', seiten: async (e: Row) => {
        const p = await adresse(e);
        return [brief({ absender: absenderAus(einst), empfaenger: p, betreff: `Protokoll der Eigentümerversammlung am ${datum(v.datum)}`, info: [['Objekt', objekt.bezeichnung]],
          inhalt: `<p>${esc(anrede(p))}</p><p>anbei erhalten Sie das Protokoll der Eigentümerversammlung vom ${datum(v.datum)}.</p>${gruss(einst.verwalter_name)}` }), seite];
      } };
    }
    const liste = await dazu(v.tops.map((t: Row) => t.abrechnung_id).filter(Boolean));
    return { name: `Einladung Versammlung ${v.datum}`, typ: 'Schriftverkehr', seiten: async (e: Row) => { const p = await adresse(e); return [...einladung(v, e, objekt, einst, p, !!liste.length), ...await mit(liste, e, p)]; } };
  }
  if (art === 'abrechnung') {
    const [g] = await dazu([id]);
    return { name: `${g.typ === 'weg' ? 'Jahresabrechnung' : 'Wirtschaftsplan'} ${g.von.slice(0, 4)}${g.ersetzt_id ? ' Korrektur' : ''}`, typ: 'Abrechnung', seiten: async (e: Row) => mit([g], e, await adresse(e)) };
  }
  const u = await call<Row>('umlaufLaden', id);
  if (art === 'umlaufergebnis') return { name: `Ergebnis Umlaufbeschluss ${u.titel}`, typ: 'Schriftverkehr', seiten: async (e: Row) => umlaufErgebnis(u, objekt, einst, await adresse(e)) };
  const liste = await dazu(u.abrechnung_id ? [u.abrechnung_id] : []);
  return { name: `Umlaufbeschluss ${u.titel}`, typ: 'Schriftverkehr', seiten: async (e: Row) => { const p = await adresse(e); return [...umlaufBrief(u, e, objekt, einst, p, !!liste.length), ...await mit(liste, e, p)]; } };
}

// Files the package of each of these owners in their file.
export async function paketeAblegen(art: SendungArt, id: number, objekt: Row, empfaenger: Row[], heute: string) {
  const b = await paketBauer(art, id, objekt);
  for (const e of empfaenger) {
    const d = await alsPdfAblegen(await b.seiten(e), `${b.name} ${e.name}`, { objekt_id: objekt.id, einheit_id: e.einheit_id ?? null, person_id: e.person_id, typ: b.typ, datum: heute });
    await call('wegVersandAblegen', art, id, e.person_id, d.id);
  }
}

export async function paketeDrucken(art: SendungArt, id: number, objekt: Row, empfaenger: Row[]) {
  const b = await paketBauer(art, id, objekt);
  const seiten: string[] = [];
  for (const e of empfaenger) seiten.push(...await b.seiten(e));
  await alsPdf(seiten, `${b.name} ${objekt.bezeichnung}`);
}
