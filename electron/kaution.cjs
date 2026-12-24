// Settling a deposit when the tenant has moved out (E-27): one proposal with the balance, interest, open items and the part
// to keep back; releasing it books the set-off on the tenant's account. Nothing is transferred here – the payout stays
// open until somebody enters that the bank has carried it out.
//
// The booking: „Kautionen“ to the tenant's account. It fits both ways of keeping a deposit – paid to the house account
// (then it stands there as a credit of the same account) or kept apart (then the later transfer from the deposit account
// to the house account is booked on „Kautionen“ as well and evens it out).
const ortszeit = require('./zeit.cjs');
const { datumDe } = require('./zeit.cjs');

const euro = (ct) => (ct / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' }).replace(/\s/g, ' ');
const plusTage = (iso, n) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
// Calendar months a period touches.
const monate = (von, bis) => (von > bis ? 0 : (Number(bis.slice(0, 4)) - Number(von.slice(0, 4))) * 12 + Number(bis.slice(5, 7)) - Number(von.slice(5, 7)) + 1);
const plusJahre = (iso, n) => `${Number(iso.slice(0, 4)) + n}${iso.slice(4)}`; // for the first day of a period
const ganz = (x) => Math.round(Number(x) || 0);

module.exports = function kaution({ db, all, get, tx, wl, bh, vw, mw, PERSON_NAME }) {
  const standVon = (kautionId) => get(`SELECT coalesce(sum(CASE WHEN art IN ('einzahlung', 'zinsen') THEN betrag_ct ELSE -betrag_ct END), 0) AS s
    FROM kautionsbewegungen WHERE kaution_id = ?`, kautionId).s;
  const vertragVon = (vertragId) => {
    const v = get(`SELECT m.*, e.bezeichnung AS einheit, e.objekt_id, ${PERSON_NAME} AS name, p.iban FROM mietverhaeltnisse m JOIN einheiten e ON e.id = m.einheit_id
      JOIN personen p ON p.id = m.person_id WHERE m.id = ?`, vertragId);
    if (!v) throw new Error('Vertrag nicht gefunden.');
    wl.zugriff('einheit', v.einheit_id);
    return v;
  };
  const abrechnungenVon = (kautionId) => all('SELECT * FROM kautionsabrechnungen WHERE kaution_id = ? ORDER BY id', kautionId).map((a) => ({ ...a, daten: JSON.parse(a.daten) }));
  const zeile = (id) => {
    const a = get('SELECT a.*, k.vertrag_id FROM kautionsabrechnungen a JOIN kautionen k ON k.id = a.kaution_id WHERE a.id = ?', id);
    if (!a) throw new Error('Diese Kautionsabrechnung gibt es nicht mehr.');
    return { ...a, daten: JSON.parse(a.daten), vertrag: vertragVon(a.vertrag_id) };
  };

  // What may be kept back for operating costs not settled yet. The law names no figure, only an appropriate one (BGH
  // VIII ZR 71/05): proposed is the last back payment, by the months lived in since the last statement (E-27).
  // With stichtag, periods that can no longer be billed are left out: twelve months after their end a back payment is
  // excluded (§ 556 Abs. 3 BGB). Without a statement to go by, periods are calendar years.
  function einbehalt(v, stichtag = null) {
    if (v.bk_art && v.bk_art !== 'vorauszahlung' && !v.hk_vz_ct) return { betrag_ct: 0, monate: 0, basis_monate: 0, nachzahlung_ct: null, von: null, bis: v.ende, grund: 'pauschale' };
    let letzte = null;
    for (const a of all(`SELECT id, von, bis, daten FROM abrechnungen WHERE objekt_id = ? AND typ = 'nk' ORDER BY bis DESC, id DESC`, v.objekt_id)) {
      const teile = (JSON.parse(a.daten).ergebnisse ?? []).filter((x) => x.segment?.vertrag?.id === v.id);
      if (!teile.length) continue;
      const von = teile.map((x) => x.segment.von ?? a.von).sort()[0], bis = teile.map((x) => x.segment.bis ?? a.bis).sort().at(-1);
      letzte = { bis: a.bis, basis_monate: monate(von, bis), nachzahlung_ct: teile.reduce((s, x) => s + (x.ergebnis_ct ?? 0), 0) };
      break;
    }
    let start = letzte ? plusTage(letzte.bis, 1) : `${v.beginn.slice(0, 4)}-01-01`;
    const erster = start;
    while (stichtag && start <= v.ende && plusJahre(start, 2) <= stichtag) start = plusJahre(start, 1);
    const verfristet = start > erster ? plusTage(start, -1) : null;
    const von = start > v.beginn ? start : v.beginn;
    const offen = monate(von, v.ende);
    const basis = letzte?.basis_monate ?? 0;
    const betrag = letzte && letzte.nachzahlung_ct > 0 && basis ? Math.round(letzte.nachzahlung_ct * offen / basis) : 0;
    return { betrag_ct: betrag, monate: offen, basis_monate: basis, nachzahlung_ct: letzte?.nachzahlung_ct ?? null, von, bis: v.ende, abgerechnet_bis: letzte?.bis ?? null, verfristet_bis: verfristet,
      grund: !offen ? (verfristet ? 'verfristet' : 'abgerechnet') : !letzte ? 'keine' : letzte.nachzahlung_ct > 0 ? 'nachzahlung' : 'guthaben' };
  }

  return {
    kautionVorschlag: (vertragId, datum = ortszeit.heute()) => {
      const v = vertragVon(vertragId);
      const k = get('SELECT * FROM kautionen WHERE vertrag_id = ?', vertragId) ?? null;
      const konto = bh.kontoVon('miete', vertragId);
      const op = konto ? bh.offenePostenKonto(konto.id, datum) : { offen: [], guthaben_ct: 0 };
      const abrechnungen = k ? abrechnungenVon(k.id) : [];
      return {
        vertrag: v, kaution: k, konto_id: konto?.id ?? null, laeuft: !v.ende || v.ende > datum,
        stand_ct: k ? standVon(k.id) : 0,
        zinsen_ct: k ? vw.kautionZinsVorschlag(k.id, datum) : 0,
        offen: op.offen.map((x) => ({ id: x.id, text: x.text, datum: x.datum, monat: x.monat, offen_ct: x.offen_ct })), guthaben_ct: op.guthaben_ct,
        einbehalt: v.ende ? einbehalt(v, datum) : null,
        abrechnungen, offene_auszahlung: abrechnungen.find((a) => a.auszahlung_ct > 0 && !a.ausgezahlt_am) ?? null,
      };
    },

    // The release. posten: [{ posten_id, betrag_ct }] open items; schaeden: [{ text, betrag_ct }] claims not on the account
    // yet – charged there first, so account, letter and tax return show the same.
    kautionAbrechnen: (vertragId, x = {}) => tx(() => {
      const v = vertragVon(vertragId);
      const datum = x.datum;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(datum ?? '')) throw new Error('Bitte das Datum der Abrechnung angeben.');
      if (datum > ortszeit.heute()) throw new Error('Das Datum der Abrechnung liegt in der Zukunft.');
      if (!v.ende || v.ende > datum) throw new Error(`Das Mietverhältnis läuft noch${v.ende ? ` bis ${datumDe(v.ende)}` : ''}. Die Kaution wird erst nach dem Ende abgerechnet.`);
      const k = get('SELECT * FROM kautionen WHERE vertrag_id = ?', vertragId);
      if (!k) throw new Error('Für dieses Mietverhältnis ist keine Kaution erfasst.');
      const offene = abrechnungenVon(k.id).find((a) => a.auszahlung_ct > 0 && !a.ausgezahlt_am);
      if (offene) throw new Error(`Die Auszahlung von ${euro(offene.auszahlung_ct)} aus der Abrechnung vom ${datumDe(offene.datum)} ist noch offen. Trage sie zuerst als überwiesen ein oder nimm die Abrechnung zurück.`);

      const zinsen = ganz(x.zinsen_ct), behalten = ganz(x.einbehalt_ct);
      const schaeden = (x.schaeden ?? []).map((s) => ({ text: String(s.text ?? '').trim(), betrag_ct: ganz(s.betrag_ct) })).filter((s) => s.text || s.betrag_ct);
      const posten = (x.posten ?? []).map((p) => ({ posten_id: Number(p.posten_id), betrag_ct: ganz(p.betrag_ct) })).filter((p) => p.betrag_ct);
      if (zinsen < 0 || behalten < 0 || [...schaeden, ...posten].some((p) => p.betrag_ct < 0)) throw new Error('Beträge dürfen nicht negativ sein.');
      if (schaeden.some((s) => !s.text || !s.betrag_ct)) throw new Error('Bitte zu jedem Schaden eine Bezeichnung und einen Betrag angeben.');
      const konto = bh.kontoVon('miete', vertragId);
      const offen = new Map((konto ? bh.offenePostenKonto(konto.id, datum).offen : []).map((o) => [o.id, o]));
      for (const p of posten) {
        const o = offen.get(p.posten_id);
        if (!o) throw new Error('Ein ausgewählter Posten ist nicht mehr offen. Bitte die Abrechnung neu öffnen.');
        if (p.betrag_ct > o.offen_ct) throw new Error(`„${o.text}“: Verrechnet würde mehr als offen ist (${euro(o.offen_ct)}).`);
        p.text = o.text;
      }
      if (new Set(posten.map((p) => p.posten_id)).size < posten.length) throw new Error('Ein Posten ist doppelt ausgewählt.');
      const stand = standVon(k.id) + zinsen;
      const verrechnet = [...posten, ...schaeden].reduce((s, p) => s + p.betrag_ct, 0);
      if (verrechnet + behalten > stand) throw new Error(`Verrechnung und Einbehalt (${euro(verrechnet + behalten)}) sind höher als die Kaution (${euro(stand)}).`);
      if (!stand) throw new Error('Es ist keine Kaution mehr da, die abgerechnet werden könnte.');
      // A guarantee or an account pledged by the tenant holds no money of the house: first claimed from the bank, then entered.
      if (verrechnet && ['buergschaft', 'verpfaendung'].includes(k.art))
        throw new Error(`Bei einer ${k.art === 'buergschaft' ? 'Bürgschaft' : 'Verpfändung'} liegt kein Geld bei dir, das du verrechnen könntest. Fordere den Betrag zuerst bei der Bank an und stelle die Anlage um, wenn er eingegangen ist.`);
      const auszahlung = stand - verrechnet - behalten;

      const buchungen = [];
      if (verrechnet) {
        const kat = (kategorie, name) => {
          const g = get(`SELECT id FROM konten WHERE objekt_id = ? AND klasse = 'einnahme' AND kategorie = ? ORDER BY nr LIMIT 1`, v.objekt_id, kategorie);
          if (!g || !konto) throw new Error(`Das Konto „${konto ? name : 'Mieterkonto'}“ fehlt im Kontenplan.`);
          return g.id;
        };
        const gegen = kat('kaution', 'Kautionen');
        const ziele = posten.map((p) => ({ posten_id: p.posten_id, betrag_ct: p.betrag_ct }));
        for (const s of schaeden) {
          const id = bh.buchen({ objekt_id: v.objekt_id, datum, text: `Schadensersatz: ${s.text}`, art: 'schaden', einheit_id: v.einheit_id,
            positionen: [{ soll_id: konto.id, haben_id: kat('sonst', 'Sonstige Mieteinnahmen'), betrag_ct: s.betrag_ct }] }, true);
          buchungen.push(id);
          ziele.push({ posten_id: id, betrag_ct: s.betrag_ct });
        }
        const id = bh.buchen({ objekt_id: v.objekt_id, datum, text: `Verrechnung mit der Kaution ${v.name}`, art: 'kaution', positionen: [{ soll_id: gegen, haben_id: konto.id, betrag_ct: verrechnet }] }, true);
        bh.zahlungZuordnen(id, ziele);
        buchungen.push(id);
      }
      const daten = { stand_ct: stand - zinsen, zinsen_ct: zinsen, posten, schaeden, rest_offen_ct: konto ? Math.max(0, bh.offenePostenKonto(konto.id, datum).summe_ct) : 0 };
      const id = Number(db.prepare('INSERT INTO kautionsabrechnungen (kaution_id, datum, daten, einbehalt_ct, auszahlung_ct, buchungen) VALUES (?, ?, ?, ?, ?, ?)')
        .run(k.id, datum, JSON.stringify(daten), behalten, auszahlung, JSON.stringify(buchungen)).lastInsertRowid);
      const bewegung = db.prepare('INSERT INTO kautionsbewegungen (kaution_id, datum, art, betrag_ct, text, abrechnung_id) VALUES (?, ?, ?, ?, ?, ?)');
      if (zinsen) bewegung.run(k.id, datum, 'zinsen', zinsen, 'Zinsen laut Abrechnung', id);
      for (const p of [...posten, ...schaeden]) bewegung.run(k.id, datum, 'verrechnung', p.betrag_ct, p.text, id);
      mw.wechselAbgleich(v.einheit_id);
      return { id, datum, einbehalt_ct: behalten, auszahlung_ct: auszahlung, daten };
    }),

    // Before a booking of the journal is cancelled: does it belong to a settlement?
    kautionZuBuchung: (buchungId) => all('SELECT id, datum, buchungen FROM kautionsabrechnungen').find((a) => JSON.parse(a.buchungen).includes(buchungId)) ?? null,

    // Released, but nobody has entered yet that the bank has carried it out.
    offeneAuszahlungen: (objektId) => all(`SELECT a.id, a.datum, a.auszahlung_ct, k.vertrag_id, e.bezeichnung AS einheit, ${PERSON_NAME} AS name FROM kautionsabrechnungen a
      JOIN kautionen k ON k.id = a.kaution_id JOIN mietverhaeltnisse m ON m.id = k.vertrag_id JOIN einheiten e ON e.id = m.einheit_id JOIN personen p ON p.id = m.person_id
      WHERE e.objekt_id = ? AND a.auszahlung_ct > 0 AND a.ausgezahlt_am IS NULL ORDER BY a.datum`, objektId),

    kautionBrief: (id, dokId) => {
      const a = zeile(id);
      wl.gleich(['einheit', a.vertrag.einheit_id], ['dokument', dokId]);
      db.prepare('UPDATE kautionsabrechnungen SET dokument_id = ? WHERE id = ?').run(dokId, id);
    },

    // The bank has carried the payout out (or the guarantee went back): only now the balance goes down.
    kautionAusgezahlt: (id, datum) => tx(() => {
      const a = zeile(id);
      if (a.ausgezahlt_am) throw new Error(`Diese Auszahlung ist schon eingetragen (${datumDe(a.ausgezahlt_am)}).`);
      if (!a.auszahlung_ct) throw new Error('Aus dieser Abrechnung ist nichts auszuzahlen.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(datum ?? '') || datum < a.datum) throw new Error('Bitte den Tag der Überweisung angeben (nicht vor der Abrechnung).');
      if (datum > ortszeit.heute()) throw new Error('Der Tag der Überweisung liegt in der Zukunft.');
      if (a.auszahlung_ct > standVon(a.kaution_id)) throw new Error('Der Bestand der Kaution hat sich seit der Abrechnung geändert. Nimm die Abrechnung zurück und rechne neu ab.');
      db.prepare(`INSERT INTO kautionsbewegungen (kaution_id, datum, art, betrag_ct, text, abrechnung_id) VALUES (?, ?, 'auszahlung', ?, ?, ?)`)
        .run(a.kaution_id, datum, a.auszahlung_ct, `Auszahlung laut Abrechnung vom ${datumDe(a.datum)}`, id);
      db.prepare('UPDATE kautionsabrechnungen SET ausgezahlt_am = ? WHERE id = ?').run(datum, id);
      mw.wechselAbgleich(a.vertrag.einheit_id);
    }),

    // Takes the last settlement back while nothing was paid out: its bookings are cancelled (never deleted), its letter goes
    // to the bin.
    kautionZuruecknehmen: (id) => tx(() => {
      const a = zeile(id);
      if (a.ausgezahlt_am) throw new Error('Diese Abrechnung ist schon überwiesen und lässt sich nicht mehr zurücknehmen.');
      if (abrechnungenVon(a.kaution_id).at(-1).id !== a.id) throw new Error('Zurücknehmen lässt sich nur die letzte Abrechnung.');
      for (const b of JSON.parse(a.buchungen).reverse()) if (!get('SELECT 1 FROM buchungen WHERE storno_von = ?', b)) bh.buchungStornieren(b);
      db.prepare('DELETE FROM kautionsbewegungen WHERE abrechnung_id = ?').run(id);
      if (a.dokument_id) db.prepare(`UPDATE dokumente SET status = 'papierkorb' WHERE id = ?`).run(a.dokument_id);
      db.prepare('DELETE FROM kautionsabrechnungen WHERE id = ?').run(id);
      mw.wechselAbgleich(a.vertrag.einheit_id);
    }),

    // Deposits kept back for operating costs that are settled by now – or whose twelve months for the statement are over.
    einbehalteFaellig: (objektId, stichtag = ortszeit.heute()) => all(`SELECT k.id AS kaution_id, k.vertrag_id FROM kautionen k JOIN mietverhaeltnisse m ON m.id = k.vertrag_id
        JOIN einheiten e ON e.id = m.einheit_id WHERE e.objekt_id = ? AND m.ende <> '' AND m.ende <= ?`, objektId, stichtag)
      .map((x) => {
        const letzte = abrechnungenVon(x.kaution_id).at(-1), stand_ct = standVon(x.kaution_id);
        if (!letzte?.einbehalt_ct || stand_ct <= 0 || (letzte.auszahlung_ct > 0 && !letzte.ausgezahlt_am)) return null;
        const v = vertragVon(x.vertrag_id), e = einbehalt(v);
        const frist = `${Number(v.ende.slice(0, 4)) + 1}-12-31`;
        return !e.monate || stichtag > frist ? { vertrag_id: v.id, name: v.name, einheit: v.einheit, stand_ct, abgerechnet: !e.monate } : null;
      }).filter(Boolean),
  };
};
