// The same signs, words and dots for every flow (E-31): who has a step (always symbol and word, never a colour alone),
// the chain of dots with ticks, and the one next step below it. What they show comes from the server.
import * as I from 'lucide-react';
import { datum, heute, type Row } from './api';

const ZEICHEN: Record<string, [I.LucideIcon, string, string]> = {
  du: [I.UserRound, 'Du', 'Du erledigst das hier im Programm'],
  draussen: [I.Phone, 'Du, außerhalb', 'Du erledigst das außerhalb des Programms: Telefon, Unterschrift, Termin oder Versand'],
  mietshaus: [I.Cog, 'Mietshaus', 'Mietshaus erledigt das automatisch'],
  wartet: [I.Hourglass, 'Wartet', 'Du wartest auf jemand anderen'],
};

export function Wer(props: { s: Row; kurz?: boolean }) {
  const { wer, auf } = props.s;
  if (!ZEICHEN[wer]) return null;
  const [Icon, wort, hilfe] = ZEICHEN[wer];
  const text = wer === 'wartet' && auf ? (props.kurz ? auf : `Wartet auf ${auf}`) : props.kurz && wer === 'draussen' ? 'außerhalb' : wort;
  return <span className={`wer wer-${wer}`} title={hilfe}><Icon size={13} aria-hidden="true" />{props.kurz && wer === 'wartet' && <span className="sr-only">wartet auf </span>}{text}</span>;
}

// How a tick came about, or why a step should be looked at again.
export const Grund = ({ s }: { s: Row }) => (s.grund ? <span className={`klein ${s.pruefen ? 'warntext' : 'hinweis'}`}>{s.grund}{s.pruefen ? ' – bitte prüfen' : ''}</span> : null);

export function Punkt({ stand, nr, jetzt }: { stand: string; nr?: number; jetzt?: boolean }) {
  return <span className={`schrittpunkt sp-${stand === 'entfällt' ? 'ohne' : stand}${jetzt ? ' sp-jetzt' : ''}`} aria-hidden="true">{stand === 'fertig' ? <I.Check size={12} strokeWidth={3} /> : stand === 'hand' ? <I.Hand size={11} />
    : stand === 'teil' ? <I.Ellipsis size={12} strokeWidth={3} /> : stand === 'entfällt' ? <I.Minus size={11} /> : nr ?? null}</span>;
}
export const STAND_WORT: Record<string, string> = { fertig: 'erledigt', hand: 'erledigt, bitte prüfen', teil: 'teilweise', offen: 'offen', entfällt: 'entfällt' };

export type KettenSchritt = { key: string; titel: string; tun?: string | null; stand: string; text?: string | null; wer: string; auf?: string | null; seit?: string | null; faellig?: string | null; grund?: string | null; pruefen?: boolean; danach?: string | null };

const tage = (seit: string) => Math.max(0, Math.round((Date.parse(heute()) - Date.parse(seit)) / 864e5));
export const seitText = (seit?: string | null) => { if (!seit) return ''; const n = tage(seit); return n === 0 ? 'seit heute' : `seit ${n} ${n === 1 ? 'Tag' : 'Tagen'}`; };
export const fristText = (faellig?: string | null) => (!faellig ? '' : faellig < heute() ? `überfällig seit ${datum(faellig)}` : `bis ${datum(faellig)}`);

// The next step in one line: who, by when or since when, and what Mietshaus does afterwards.
export function AlsNaechstes({ s, text }: { s: KettenSchritt; text?: string }) {
  const zeit = s.wer === 'wartet' ? seitText(s.seit) : fristText(s.faellig);
  return (
    <p className="als-naechstes klein">
      <b>Als Nächstes: {text ?? s.tun ?? s.titel}</b> <Wer s={s} />{zeit && <span className={s.wer !== 'wartet' && s.faellig! < heute() ? 'fehlertext' : 'hinweis'}>{zeit}</span>}
      <Grund s={s} />{s.danach && <span className="danach">{s.danach}</span>}
    </p>
  );
}

export function Kette(props: { schritte: KettenSchritt[]; naechster: string | null; name: string; ohneText?: boolean; kompakt?: boolean }) {
  const dran = props.schritte.find((s) => s.key === props.naechster);
  const pruefen = props.schritte.filter((s) => s.pruefen && s !== dran);
  return (
    <div className="ablauf">
      <ol className={`kette${props.kompakt ? ' kompakt' : ''}`} aria-label={props.name}>
        {props.schritte.map((s) => (
          <li key={s.key} className={`stand-${s.stand === 'entfällt' ? 'ohne' : s.stand}${s === dran ? ' jetzt' : ''}`} aria-current={s === dran ? 'step' : undefined} title={s.grund ?? undefined}>
            <Punkt stand={s.stand} jetzt={s === dran} />
            <span className="kette-text"><span className="kette-titel">{s.titel}</span><span className="sr-only">, {STAND_WORT[s.stand]}</span>
              {s.text && <span className="klein hinweis">{s.text}</span>}
              {(s.stand === 'offen' || s.stand === 'teil') && (!props.kompakt || s === dran) && <Wer s={s} kurz />}</span>
          </li>
        ))}
      </ol>
      {dran && !props.ohneText && <AlsNaechstes s={dran} />}
      {pruefen.map((s) => <p key={s.key} className="als-naechstes klein"><b>{s.titel}:</b> <Grund s={s} /></p>)}
    </div>
  );
}

// A letter from its arrival to the payment. An invoice goes on to the books and the bank, everything else ends when it is filed.
export function postKette(d: Row, typ: string | null | undefined): { schritte: KettenSchritt[]; naechster: string | null } {
  const gelesen = d.analyse === 'fertig', unlesbar = String(d.analyse ?? '').startsWith('fehler'), abgelegt = d.status === 'abgelegt', gebucht = !!d.buchung_id && d.zahlweg !== 'offen';
  const schritte: KettenSchritt[] = [
    { key: 'da', titel: 'eingegangen', stand: 'fertig', text: datum(String(d.erfasst ?? '').slice(0, 10)), wer: 'mietshaus' },
    { key: 'gelesen', titel: 'gelesen', stand: gelesen ? 'fertig' : 'offen', wer: unlesbar ? 'du' : 'mietshaus',
      grund: unlesbar ? 'Der Text ließ sich nicht lesen. Trage die Angaben selbst ein' : null },
    { key: 'geprueft', titel: 'geprüft', stand: abgelegt ? 'fertig' : 'offen', wer: 'du', tun: 'Angaben prüfen und ablegen', danach: 'Nach „Ablegen und weiter“ liegt das Schreiben im Archiv.' },
  ];
  if (typ === 'Rechnung' || typ === 'Gutschrift') schritte.push(
    { key: 'gebucht', titel: 'gebucht', stand: gebucht ? 'fertig' : 'offen', text: gebucht ? datum(d.buchung_datum) : null, wer: 'du', tun: 'Rechnung buchen oder überweisen', danach: 'Gebucht wird erst mit deinem Klick auf „Buchen“ oder vom Kontoauszug.' },
    { key: 'bezahlt', titel: typ === 'Gutschrift' ? 'erhalten' : 'bezahlt', stand: !gebucht ? 'offen' : d.zahlweg === 'hand' ? 'hand' : ['konto', 'bar'].includes(d.zahlweg) ? 'fertig' : 'offen',
      text: d.zahlweg === 'konto' ? datum(d.auszug_am) : null, faellig: d.faellig,
      ...(d.zahlweg === 'hand' ? { wer: 'du', pruefen: true, grund: 'Von Hand gebucht, noch auf keinem Kontoauszug' }
        : d.ueberweisung_am ? { wer: 'wartet', auf: 'Bank', seit: d.ueberweisung_am, danach: 'Der Kontoauszug bestätigt die Zahlung.' } : { wer: 'du' }) });
  // In a transfer file already: nothing to book by hand, the statement books it.
  const offen = schritte.filter((s) => s.stand === 'offen');
  return { schritte, naechster: (offen.find((s) => s.key === 'bezahlt' && s.wer === 'wartet' && abgelegt) ?? offen[0])?.key ?? null };
}

// What a button sets going and whether it can be taken back, said before the click.
export const Folge = (props: { danach: string; zurueck: string }) => <p className="folge klein"><b>Danach:</b> {props.danach} <b>Zurücknehmen:</b> {props.zurueck}</p>;
