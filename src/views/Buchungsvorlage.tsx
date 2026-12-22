// The template row of the booking form (E-22): choose a ready-made or own template, save the current entry as one's own.
import { call, fehler, parseCent, type Row } from '../api';
import { useLoad } from '../useLoad';
import { bestaetigen } from '../frage';
import { useState } from 'react';
import { FormDialog } from '../Form';
import { kontoNr, vorlagenFuer, type Buchungsvorlage } from '../buchungsvorlagen';

export type Art = 'einnahme' | 'ausgabe' | 'frei';
// nurPerson: the account across is a tenant's or owner's and still has to be picked.
export type Pos = { gegen_id: number | ''; soll_id: number | ''; haben_id: number | ''; betrag: string; text: string; ust: '' | '19' | '7'; nurPerson?: boolean };
export const leerePos = (): Pos => ({ gegen_id: '', soll_id: '', haben_id: '', betrag: '', text: '', ust: '' });

// What a template puts into the form. gewichte: how a total is split over the rows (own templates).
export type Vorlagenwerte = { art: Art; text: string; geld_id: number | ''; einheit_id: number | ''; pos: Pos[]; gewichte: number[]; hinweis?: string };

const ausFertiger = (v: Buchungsvorlage, konten: Row[]): Vorlagenwerte => {
  const id = (n: number | 'person' | undefined) => (typeof n === 'number' ? kontoNr(konten, n)?.id ?? '' : '');
  return {
    art: v.art, text: v.text, geld_id: id(v.geld ?? 1200), einheit_id: '', hinweis: v.hinweis, gewichte: [],
    pos: v.positionen.map((p) => ({ ...leerePos(), gegen_id: id(p.gegen), soll_id: id(p.soll), haben_id: id(p.haben), text: p.text ?? '', nurPerson: p.gegen === 'person' })),
  };
};

// An account that is gone or no longer in use stays empty, so it is picked anew instead of booked by mistake.
const ausEigener = (v: Row, konten: Row[], einheiten: Row[]): Vorlagenwerte => {
  const id = (x: unknown) => konten.find((k) => k.id === x && !k.inaktiv)?.id ?? '';
  const positionen: Row[] = JSON.parse(v.positionen);
  return {
    art: v.art, text: v.text ?? '', geld_id: id(v.geld_id), einheit_id: einheiten.find((e) => e.id === v.einheit_id)?.id ?? '',
    pos: positionen.map((p) => ({ ...leerePos(), gegen_id: id(p.gegen_id), soll_id: id(p.soll_id), haben_id: id(p.haben_id), text: p.text ?? '', ust: p.ust ?? '' })),
    gewichte: positionen.length > 1 ? positionen.map((p) => p.betrag_ct ?? 0) : [],
  };
};

export function VorlagenWahl(props: {
  objekt: Row; konten: Row[]; einheiten: Row[]; wahl: string; onWahl: (wahl: string, werte: Vorlagenwerte | null) => void;
  // The form as it stands, for „Als Vorlage speichern“.
  aktuell: { art: Art; text: string; geld_id: number | ''; einheit_id: number | ''; pos: Pos[] };
}) {
  const [eigene, laden] = useLoad<Row[]>(() => call('liste', 'buchungsvorlagen', { objekt_id: props.objekt.id }, 'titel'), [props.objekt.id]);
  const [speichern, setSpeichern] = useState(false);
  const fertige = vorlagenFuer(props.konten, props.objekt.art);
  const gewaehlt = eigene?.find((v) => `e${v.id}` === props.wahl);
  const { aktuell } = props;
  const konto = aktuell.pos.some((p) => (aktuell.art === 'frei' ? p.soll_id && p.haben_id : p.gegen_id));

  const waehlen = (w: string) => {
    const e = eigene?.find((v) => `e${v.id}` === w);
    const f = fertige.find((v) => v.titel === w);
    props.onWahl(w, e ? ausEigener(e, props.konten, props.einheiten) : f ? ausFertiger(f, props.konten) : null);
  };
  async function sichern(titel: string) {
    const gleich = eigene?.find((v) => v.titel === titel);
    if (gleich && !await bestaetigen(`Die Vorlage „${titel}“ gibt es schon. Ersetzen?`)) throw new Error('Bitte einen anderen Namen wählen.');
    const id = await call<number>('save', 'buchungsvorlagen', {
      ...(gleich ? { id: gleich.id } : {}), objekt_id: props.objekt.id, titel, art: aktuell.art, text: aktuell.text, geld_id: aktuell.geld_id || null, einheit_id: aktuell.einheit_id || null,
      positionen: JSON.stringify(aktuell.pos.map((p) => ({ gegen_id: p.gegen_id, soll_id: p.soll_id, haben_id: p.haben_id, text: p.text, ust: p.ust, betrag_ct: parseCent(p.betrag) }))),
    });
    await laden();
    // Only the choice changes, the entry stays as it is.
    props.onWahl(`e${id}`, null);
  }

  return (
    <div className="maske">
      <label className="breit">Vorlage
        <select value={props.wahl} onChange={(e) => waehlen(e.target.value)}>
          <option value="">– ohne Vorlage –</option>
          {!!eigene?.length && <optgroup label="Eigene Vorlagen">{eigene.map((v) => <option key={v.id} value={`e${v.id}`}>{v.titel}</option>)}</optgroup>}
          {[...new Set(fertige.map((v) => v.gruppe))].map((g) => (
            <optgroup key={g} label={g}>{fertige.filter((v) => v.gruppe === g).map((v) => <option key={v.titel} value={v.titel}>{v.titel}</option>)}</optgroup>
          ))}
        </select>
      </label>
      <div className="breit vorlage-knoepfe">
        <button disabled={!konto} title={konto ? 'Konten, Text und Aufteilung für das nächste Mal merken' : 'Zuerst ein Konto wählen'} onClick={() => setSpeichern(true)}>Als Vorlage speichern…</button>
        {gewaehlt && <button onClick={async () => {
          if (!await bestaetigen(`Vorlage „${gewaehlt.titel}“ löschen? Gebuchtes bleibt.`)) return;
          try { await call('remove', 'buchungsvorlagen', gewaehlt.id); await laden(); props.onWahl('', null); } catch (e) { fehler(e); }
        }}>Vorlage löschen</button>}
      </div>
      {speichern && <FormDialog title="Als Vorlage speichern" row={{ titel: gewaehlt?.titel ?? '' }} fields={[{ key: 'titel', label: 'Name der Vorlage', required: true, wide: true }]}
        extra={<p className="klein hinweis">Gemerkt werden Konten, Text und die Aufteilung. Im Text werden {'{monat}'}, {'{quartal}'} und {'{jahr}'} beim nächsten Mal nach dem Datum eingesetzt.</p>}
        onSave={(r) => sichern(String(r.titel).trim())} onClose={() => setSpeichern(false)} />}
    </div>
  );
}
