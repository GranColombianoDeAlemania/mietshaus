// Annual statements: service charges for tenants (incl. heating and CO2 split), house money for owners,
// budget plan, reserves and special levies. All amounts in cents.
const { tageZwischen, nkFrist } = require('./buchhaltung.cjs');
const ortszeit = require('./zeit.cjs');

const tage = (von, bis) => tageZwischen(von, bis) + 1;
const monatPlus = (monat, n) => new Date(Date.UTC(Number(monat.slice(0, 4)), Number(monat.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 7);
const max = (a, b) => (a > b ? a : b);
const min = (a, b) => (a < b ? a : b);
// The same date one year later; 29.02. becomes 28.02. (§ 188 Abs. 3 BGB).
const einJahrSpaeter = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${y + 1}-${String(m).padStart(2, '0')}-${String(Math.min(d, new Date(Date.UTC(y + 1, m, 0)).getUTCDate())).padStart(2, '0')}`;
};
// A period of exactly one year: it ends the day before the same date a year on – a leap year of 366 days too (F-050).
const genauEinJahr = (von, bis) => tage(von, bis) === tageZwischen(von, einJahrSpaeter(von));
// Turns an amount of the period into one per year: 1 for exactly one year, otherwise by days.
const jahresFaktor = (von, bis) => (genauEinJahr(von, bis) ? 1 : 365 / tage(von, bis));

// CO2KostAufG stage model for residential buildings: kg CO2 per m² and year → landlord share.
const CO2_STUFEN = [[12, 0], [17, 10], [22, 20], [27, 30], [32, 40], [37, 50], [42, 60], [47, 70], [52, 80], [Infinity, 95]];
// Units nobody lives in: no persons under a per-person key.
const OHNE_BEWOHNER = ['Garage', 'Stellplatz', 'Keller'];
const co2Vermieteranteil = (kgProQm) => CO2_STUFEN.find(([grenze]) => kgProQm < grenze)[1];

// Shares of an amount in whole cents for these segments, by the key r ({ wert, gesamt }; none: all 0). Rounding each
// share on its own leaves a few cents over or missing; here the largest remainders (ties: in order) get the missing
// cents, so the shares add up to the amount (to the part these segments carry). ct and the key values w per segment.
function anteileCt(r, betrag, liste) {
  if (!r?.gesamt) return { ct: liste.map(() => 0), w: liste.map(() => 0) };
  const w = liste.map((s) => r.wert(s));
  const exakt = w.map((x) => Math.abs(betrag) * x / r.gesamt);
  const ct = exakt.map(Math.floor);
  const rest = Math.round(exakt.reduce((a, b) => a + b, 0)) - ct.reduce((a, b) => a + b, 0);
  [...ct.keys()].sort((a, b) => (exakt[b] - ct[b]) - (exakt[a] - ct[a])).slice(0, rest).forEach((i) => ct[i]++);
  return { ct: betrag < 0 ? ct.map((c) => -c) : ct, w };
}

module.exports = function abrechnung({ db, all, get, tx, PERSON_NAME, bh, rueckfrage = () => {} }) {
  const vertragTabelle = (typ) => (typ === 'weg' ? 'eigentum' : 'mietverhaeltnisse');

  // Days a contract counts for in a statement. Rent and house money are monthly amounts, so by default these are the
  // days it is charged for: moving in on the 15th with a full month counts from the 1st, moving out on the 15th up to
  // the end of that month, a rent month from the 15th from the 15th on, a part month from or up to its day. A tenancy
  // can instead be settled by the days from moving in to moving out (bk_abrechnung 'wohntage'); tagesgenau does that
  // for every contract.
  function zeitraum(typ, v, tagesgenau = false) {
    const tageweise = { von: v.beginn, bis: v.ende || '9999-12-31' };
    if (tagesgenau || (typ === 'miete' && v.bk_abrechnung === 'wohntage')) return tageweise;
    const m = v.beginn.slice(0, 7);
    const erste = bh.periode(v, m) ?? bh.periode(v, monatPlus(m, 1));
    if (!erste) return tageweise;
    const z = { von: erste.von, bis: v.ende ? bh.letztePeriode(v)?.bis ?? v.ende : '9999-12-31' };
    return z.von <= z.bis ? z : tageweise;
  }

  // Splits each unit's use over the period into contract segments; gaps become vacancy segments (vertrag = null).
  // For tenancies a gap in which the landlord lives in the unit himself is a self-use segment (selbst = { personen }):
  // it takes part in every key like a tenancy, and its share is borne by the landlord.
  // annahme: { einheit_id, personen } treats that unit as self-used for the whole period (what the own flat would cost).
  // tagesgenau: contracts by their actual days (who owns the unit on a date, e.g. for a special levy).
  function abschnitte(objektId, typ, von, bis, annahme = null, { tagesgenau = false } = {}) {
    const einheiten = all('SELECT * FROM einheiten WHERE objekt_id = ? ORDER BY nr', objektId);
    const out = [];
    for (const e of einheiten) {
      if (annahme && annahme.einheit_id === e.id) {
        out.push({ einheit: e, vertrag: null, selbst: { id: null, personen: Number(annahme.personen) || 0 }, von, bis, tage: tage(von, bis) });
        continue;
      }
      const selbst = typ === 'miete' ? all(`SELECT * FROM selbstnutzung WHERE einheit_id = ? AND beginn <= ? AND (ende IS NULL OR ende = '' OR ende >= ?)
        ORDER BY beginn`, e.id, bis, von) : [];
      const luecke = (a, b) => {
        let c = a;
        for (const sn of selbst) {
          const sa = max(sn.beginn, c), sb = min(sn.ende || '9999-12-31', b);
          if (sa > sb) continue;
          if (sa > c) out.push({ einheit: e, vertrag: null, von: c, bis: vorTag(sa), tage: tage(c, vorTag(sa)) });
          out.push({ einheit: e, vertrag: null, selbst: { id: sn.id, personen: sn.personen ?? 0 }, von: sa, bis: sb, tage: tage(sa, sb) });
          c = nachTag(sb);
        }
        if (c <= b) out.push({ einheit: e, vertrag: null, von: c, bis: b, tage: tage(c, b) });
      };
      // A garage or parking space let with a flat belongs to the flat's tenancy while it runs (F-008); such a segment is
      // marked verbunden, and the statement adds its shares to the flat's result.
      const vs = all(`SELECT v.*, ${PERSON_NAME} AS name FROM ${vertragTabelle(typ)} v JOIN personen p ON p.id = v.person_id
        WHERE v.einheit_id = ?1 ${typ === 'miete' ? 'OR v.id IN (SELECT vertrag_id FROM vertrag_einheiten WHERE einheit_id = ?1)' : ''} ORDER BY v.beginn, v.id`, e.id)
        .map((v) => ({ v, z: zeitraum(typ, v, tagesgenau) })).filter(({ z }) => z.von <= bis && z.bis >= von);
      let cursor = von, letzte = null;
      for (const { v, z } of vs) {
        let a = max(z.von, von);
        const b = min(z.bis, bis);
        // Two contracts for the same days (e.g. both charged in full for the month of a change in mid-month): the
        // earlier one ends the day before the later one moves in.
        if (letzte && a <= letzte.bis) {
          const wechsel = max(v.beginn, a);
          if (wechsel > letzte.von && wechsel <= b) {
            letzte.bis = vorTag(wechsel);
            letzte.tage = tage(letzte.von, letzte.bis);
            a = wechsel;
          } else a = nachTag(letzte.bis);
        }
        if (a > b) continue;
        if (a > cursor) luecke(cursor, vorTag(a));
        letzte = { einheit: e, vertrag: v, von: a, bis: b, tage: tage(a, b), ...(v.einheit_id !== e.id ? { verbunden: true } : {}) };
        out.push(letzte);
        cursor = nachTag(b);
      }
      if (cursor <= bis) luecke(cursor, bis);
    }
    return out;
  }

  // Value of an allocation key for one segment, and the key's total over the whole period.
  // leerPersonen: persons counted for a vacant flat under a per-person key, so the landlord bears the vacancy
  // (no fixed rule, BGH VIII ZR 180/12; tenants' associations count one person).
  function schluesselRechner(objektId, von, bis, leerPersonen = 0) {
    const cache = new Map();
    const periodeTage = tage(von, bis);
    return (schluesselId, segmente) => {
      if (!schluesselId) return null;
      if (cache.has(schluesselId)) return cache.get(schluesselId);
      const k = get('SELECT * FROM umlageschluessel WHERE id = ?', schluesselId);
      if (!k) return null;
      const werte = Object.fromEntries(all('SELECT einheit_id, wert FROM schluesselwerte WHERE schluessel_id = ?', k.id).map((w) => [w.einheit_id, w.wert]));
      let wert, gesamt;
      if (k.typ === 'personen') {
        // Person-days: each tenancy's people weighted by its days in the period.
        const leer = (e) => (!e.art || e.art === 'Wohnung' ? leerPersonen : 0);
        // Nobody lives in a garage, parking space or cellar: their contracts carry no persons, whatever the contract says
        // (a new contract starts with one person) – else a tenant with flat and garage would count twice (F-005).
        const ohneBewohner = (e) => OHNE_BEWOHNER.includes(e.art);
        // The own household counts with its real size.
        wert = (s) => (ohneBewohner(s.einheit) ? 0 : s.vertrag ? s.vertrag.personen_anzahl ?? 0 : s.selbst ? s.selbst.personen ?? 0 : leer(s.einheit)) * s.tage / periodeTage;
        gesamt = segmente.reduce((sum, s) => sum + wert(s), 0);
      } else if (k.typ === 'zaehler') {
        const zaehler = all(`SELECT * FROM zaehler WHERE objekt_id = ? AND art = ? AND einheit_id IS NOT NULL`, objektId, k.zaehler_art);
        const verbrauchEinheit = (eid, a, b) => zaehler.filter((z) => z.einheit_id === eid).reduce((s, z) => s + bh.verbrauch(z.id, a, b), 0);
        // A reading is the meter state at the end of its day, as read that day ("Stand am 31.12."): a segment [von, bis]
        // runs from the reading of the day before it starts to the reading of its last day. Dates without a reading are interpolated.
        wert = (s) => verbrauchEinheit(s.einheit.id, vorTag(s.von), s.bis);
        const einheiten = [...new Set(segmente.map((s) => s.einheit.id))];
        gesamt = einheiten.reduce((sum, eid) => sum + verbrauchEinheit(eid, vorTag(von), bis), 0);
      } else {
        // Area, co-ownership shares and unit count always come straight from the units; only manual keys use stored values.
        const einheitWert = (e) => (k.typ === 'flaeche' ? e.wohnflaeche ?? 0 : k.typ === 'mea' ? e.mea ?? 0 : k.typ === 'einheiten' ? 1 : werte[e.id] ?? 0);
        wert = (s) => einheitWert(s.einheit) * s.tage / periodeTage;
        const einheiten = [...new Map(segmente.map((s) => [s.einheit.id, s.einheit])).values()];
        gesamt = einheiten.reduce((sum, e) => sum + einheitWert(e), 0);
      }
      const r = { k, wert, gesamt };
      cache.set(schluesselId, r);
      return r;
    };
  }

  // p35a_quote: the share of an account's costs that counts for § 35a – the labour share of postings that have one
  // (invoice booked with its items), the full amount of postings without.
  const kostenImZeitraum = (objektId, von, bis, filter) => all(`SELECT k.*,
      coalesce((SELECT sum(betrag_ct) FROM buchungen WHERE soll_id = k.id AND datum BETWEEN ?2 AND ?3), 0) -
      coalesce((SELECT sum(betrag_ct) FROM buchungen WHERE haben_id = k.id AND datum BETWEEN ?2 AND ?3), 0) AS betrag_ct,
      coalesce((SELECT sum(coalesce(p35a_ct, betrag_ct)) FROM buchungen WHERE soll_id = k.id AND datum BETWEEN ?2 AND ?3), 0) -
      coalesce((SELECT sum(coalesce(p35a_ct, betrag_ct)) FROM buchungen WHERE haben_id = k.id AND datum BETWEEN ?2 AND ?3), 0) AS p35a_basis_ct
    FROM konten k WHERE k.objekt_id = ?1 AND k.klasse = 'kosten' ${filter} ORDER BY k.nr`, objektId, von, bis)
    .filter((k) => k.betrag_ct !== 0)
    .map((k) => ({ ...k, p35a_quote: k.p35a ? Math.max(0, Math.min(1, k.p35a_basis_ct / k.betrag_ct)) : 0 }));
  // The part of an account's costs booked for a single unit (a cancellation counts for the unit of what it cancels).
  const einheitKosten = (kontoId, von, bis) => all(`SELECT e.id AS einheit_id, e.bezeichnung AS einheit, sum(x.ct) AS betrag_ct, sum(x.lohn) AS p35a_basis_ct FROM (
      SELECT coalesce(b.einheit_id, u.einheit_id) AS eid, CASE WHEN b.soll_id = ?1 THEN b.betrag_ct ELSE -b.betrag_ct END AS ct,
        CASE WHEN b.soll_id = ?1 THEN 1 ELSE -1 END * coalesce(b.p35a_ct, b.betrag_ct) AS lohn
      FROM buchungen b LEFT JOIN buchungen u ON u.id = b.storno_von WHERE (b.soll_id = ?1 OR b.haben_id = ?1) AND b.datum BETWEEN ?2 AND ?3) x
    JOIN einheiten e ON e.id = x.eid GROUP BY e.id HAVING sum(x.ct) <> 0 ORDER BY e.nr, e.id`, kontoId, von, bis);
  // The result a tenant already got in time: the last statement of the chain being corrected that reached them before the
  // deadline. After it, a correction may not ask for more or pay out less (BGH VIII ZR 190/06); null = none reached them.
  function rechtzeitigesErgebnis(objektId, abrechnungId, vertragId, frist) {
    const gesehen = new Set();
    for (let id = abrechnungId; id && !gesehen.has(id);) {
      gesehen.add(id);
      const a = get(`SELECT id, daten, ersetzt_id, erstellt FROM abrechnungen WHERE id = ? AND objekt_id = ? AND typ = 'nk'`, id, objektId);
      if (!a) return null;
      const zugang = get('SELECT zugang_am FROM abrechnungsbriefe WHERE abrechnung_id = ? AND vertrag_id = ?', id, vertragId)?.zugang_am;
      const seine = (JSON.parse(a.daten).ergebnisse ?? []).filter((e) => e.segment?.vertrag?.id === vertragId);
      if (zugang && zugang <= frist && seine.length) return { id, zugang_am: zugang, ergebnis_ct: seine.reduce((s, e) => s + e.ergebnis_ct, 0) };
      id = a.ersetzt_id;
    }
    return null;
  }
  const p35aTeil = (posten, ct) => Math.round(ct * (posten.konto?.p35a_quote ?? 1));

  // Charged advance payments of a contract in the period, by income category; a cancelled charge no longer counts.
  const vorauszahlungen = (kontoId, kategorien, von, bis) => kategorien.map((kat) => get(`SELECT coalesce(sum(b.betrag_ct), 0) AS s
      FROM buchungen b JOIN konten e ON e.id = b.haben_id
      WHERE b.soll_id = ? AND e.kategorie = ? AND b.art = 'soll' AND b.datum BETWEEN ? AND ?
        AND NOT EXISTS (SELECT 1 FROM buchungen x WHERE x.storno_von = b.id)`, kontoId, kat, von, bis).s);

  // Books the results on the contract accounts; returns how many and the postings.
  const ergebnisseBuchen = (objektId, kategorie, datum, text, liste) => tx(() => {
    const gegen = get(`SELECT id FROM konten WHERE objekt_id = ? AND klasse = 'einnahme' AND kategorie = ? ORDER BY nr LIMIT 1`, objektId, kategorie);
    if (!gegen) throw new Error('Das Ergebniskonto der Abrechnung fehlt im Kontenplan.');
    // A statement is booked once (F-026): a second „Speichern & buchen“ – also after opening the saved statement –
    // would charge or credit every account again. A corrected statement: cancel the old posting first.
    const schon = db.prepare(`SELECT b.datum FROM buchungen b WHERE b.art = 'abrechnung' AND (b.soll_id = ?1 OR b.haben_id = ?1)
      AND b.text IN (?2, ?3) AND NOT EXISTS (SELECT 1 FROM buchungen s WHERE s.storno_von = b.id) LIMIT 1`);
    const doppelt = liste.filter((e) => e.konto_id && e.ergebnis_ct).map((e) => [e.konto_id, schon.get(e.konto_id, `${text} Nachzahlung`, `${text} Guthaben`)])
      .filter(([, x]) => x).map(([k, x]) => `${get('SELECT bezeichnung FROM konten WHERE id = ?', k)?.bezeichnung ?? 'Konto'} (am ${x.datum.split('-').reverse().join('.')})`);
    if (doppelt.length) throw new Error(`„${text}“ ist schon gebucht: ${doppelt.join(', ')}. ${kategorie === 'nk_ergebnis' ? 'Öffne die gebuchte Abrechnung unten auf der Seite und wähle „Korrigieren…“.' : 'Soll die Abrechnung neu gelten, storniere zuerst die alte Buchung.'}`);
    const st = db.prepare(`INSERT INTO buchungen (objekt_id, datum, text, betrag_ct, soll_id, haben_id, art) VALUES (?, ?, ?, ?, ?, ?, 'abrechnung')`);
    let anzahl = 0;
    const posten = [];
    const buche = (betrag, zusatz, gegenkonto, konto, ust = false) => {
      const [soll, haben] = betrag > 0 ? [konto, gegenkonto] : [gegenkonto, konto];
      posten.push({ id: Number(st.run(objektId, datum, `${text} ${zusatz}`, Math.abs(betrag), soll, haben).lastInsertRowid), soll_id: soll, haben_id: haben, ust });
    };
    for (const e of liste) {
      if (!e.konto_id || !e.ergebnis_ct) continue;
      buche(e.ergebnis_ct, e.ergebnis_ct > 0 ? 'Nachzahlung' : 'Guthaben', gegen.id, e.konto_id);
      // VAT on the result of a commercial tenant goes to the VAT account.
      if (e.ust_ct) {
        const ust = get(`SELECT id FROM konten WHERE objekt_id = ? AND klasse = 'steuer' AND kategorie = ?`, objektId, e.ust_satz === 7 ? 'ust7' : 'ust19');
        if (!ust) throw new Error('Das Umsatzsteuerkonto fehlt im Kontenplan.');
        buche(e.ust_ct, `USt ${e.ust_satz} %`, ust.id, e.konto_id, true);
      }
      anzahl++;
    }
    return { anzahl, posten };
  });
  // The postings of a saved statement. Older ones do not know them; there the text and the accounts tell.
  function abrechnungBuchungen(a) {
    const text = { nk: 'BK-Abrechnung', weg: 'Jahresabrechnung' }[a.typ];
    if (!a.gebucht || !text) return [];
    const ids = a.buchungen == null ? null : JSON.parse(a.buchungen);
    if (ids && !ids.length) return []; // released with nothing to book
    const SPALTEN = 'b.id, b.text, b.soll_id, b.haben_id, EXISTS (SELECT 1 FROM buchungen s WHERE s.storno_von = b.id) AS storniert';
    return ids ? all(`SELECT ${SPALTEN} FROM buchungen b WHERE b.id IN (${ids.map(Number).join(',')}) ORDER BY b.id`)
      : all(`SELECT ${SPALTEN} FROM buchungen b WHERE b.objekt_id = ? AND b.art = 'abrechnung' AND b.storno_von IS NULL AND b.text LIKE ? ORDER BY b.id`, a.objekt_id, `${text} ${a.von.slice(0, 4)} %`);
  }
  // Booked once, and every posting of it cancelled since (F-121).
  function abrechnungStorniert(a) {
    const b = abrechnungBuchungen(a);
    return b.length > 0 && b.every((x) => x.storniert);
  }

  // What is still unpaid today of the advance payments charged for the period.
  function vorauszahlungenOffen(kontoId, von, bis) {
    let summe = 0;
    for (const x of bh.offenePostenKonto(kontoId).offen.filter((x) => x.monat && x.monat >= von.slice(0, 7) && x.monat <= bis.slice(0, 7))) {
      const vzTeil = x.teile.filter((t) => /Vorauszahlung/.test(t.text ?? '')).reduce((s, t) => s + t.betrag_ct, 0);
      summe += Math.round(x.offen_ct * vzTeil / x.soll_ct);
    }
    return summe;
  }

  // ---------- Service-charge statement (tenants) ----------
  function nkAbrechnung(objektId, von, bis, opt = {}) {
    const o = { heizung: 'intern', verbrauchsanteil: 70, co2_kg: 0, co2_kosten_ct: 0, extern: {}, ausnahmen: [], leerstand_personen: 1, ...opt };
    const segmente = abschnitte(objektId, 'miete', von, bis, o.annahme_selbst ?? null);
    const rechner = schluesselRechner(objektId, von, bis, Number(o.leerstand_personen) || 0);
    const konten = kostenImZeitraum(objektId, von, bis, 'AND k.umlagefaehig = 1');
    const flaecheKey = get(`SELECT id FROM umlageschluessel WHERE objekt_id = ? AND typ = 'flaeche' ORDER BY id LIMIT 1`, objektId)?.id;
    const ausnahme = new Set(o.ausnahmen.map(([v, k]) => `${v}:${k}`));

    // Costs charged for one flat only (E-29): the bookings of these accounts that name a unit go to that unit alone, one line
    // each, split by days between its tenants and vacancy (BGH VIII ZR 252/12); what remains is shared by the key as before.
    const direkt = new Set((o.direkt ?? []).map(Number));

    const posten = []; // one line per cost account (heating may be split into base and consumption)
    const anteil = new Map(); // segment index → array of shares per posten
    const add = (i, p, ct, einheiten) => {
      if (!anteil.has(i)) anteil.set(i, []);
      anteil.get(i)[p] = { ct, einheiten };
    };

    const verteile = (label, k, betrag, schluesselId, extra = {}) => {
      const r = rechner(schluesselId, segmente);
      const p = posten.length;
      posten.push({ label, konto: k, gesamt_ct: betrag, schluessel: r?.k?.bezeichnung ?? '–', einheit: r?.k?.einheit ?? '', gesamt_einheiten: r?.gesamt ?? 0, ...extra });
      const { ct, w } = anteileCt(r, betrag, segmente);
      segmente.forEach((s, i) => add(i, p, s.vertrag && ausnahme.has(`${s.vertrag.id}:${k?.id}`) ? 0 : ct[i], w[i]));
    };

    const heizkonten = konten.filter((k) => k.heizkosten);
    for (const k of konten.filter((k) => !k.heizkosten || o.heizung === 'ohne')) {
      const extra = { kategorie: k.kategorie, p35a: k.p35a, heizkosten: !!k.heizkosten };
      const quote = (basis, ct) => (k.p35a && ct ? Math.max(0, Math.min(1, basis / ct)) : 0);
      let rest = k.betrag_ct, restBasis = k.p35a_basis_ct;
      for (const e of direkt.has(k.id) && !k.heizkosten ? einheitKosten(k.id, von, bis) : []) {
        const seine = segmente.map((s) => (s.einheit.id === e.einheit_id ? s.tage : 0));
        const p = posten.length, gesamt = seine.reduce((a, b) => a + b, 0);
        if (!gesamt) continue; // a unit without any day in the period: stays with the key
        rest -= e.betrag_ct; restBasis -= e.p35a_basis_ct;
        posten.push({ label: `${k.bezeichnung} – nur ${e.einheit}`, konto: { ...k, p35a_quote: quote(e.p35a_basis_ct, e.betrag_ct) }, gesamt_ct: e.betrag_ct, schluessel: 'direkt zugeordnet', einheit: 'Tage',
          gesamt_einheiten: gesamt, ...extra, direkt: e.einheit_id });
        const { ct } = anteileCt({ wert: (x) => x, gesamt }, e.betrag_ct, seine);
        segmente.forEach((s, i) => add(i, p, s.vertrag && ausnahme.has(`${s.vertrag.id}:${k.id}`) ? 0 : ct[i], seine[i]));
      }
      if (rest) verteile(k.bezeichnung, { ...k, p35a_quote: quote(restBasis, rest) }, rest, k.schluessel_id ?? flaecheKey, extra);
    }

    let heizung = null;
    if (heizkonten.length && o.heizung === 'intern') {
      // HeizkostenV: a share by consumption (50–70 %), the rest by heated area. Accounts without a consumption key or
      // without readings, and let units without their own meter, are reported (the check blocks the statement).
      const ohneVerbrauch = [], ohneZaehler = new Set();
      // Hot water from the same boiler (§ 9 HeizkostenV): the fuel costs are split into heating and hot water – by the heat
      // measured for hot water, or by the formula Q = 2.5 kWh/(m³·K) × V × (tW − 10 °C) from the hot-water meters' volume.
      let ww = null;
      const wwArt = o.ww?.art ?? 'konto';
      if (wwArt !== 'konto' && Number(o.ww?.energie_kwh) > 0) {
        const wwZaehler = all(`SELECT id FROM zaehler WHERE objekt_id = ? AND art = 'warmwasser' AND einheit_id IS NOT NULL`, objektId);
        const volumen = wwZaehler.reduce((sum, z) => sum + bh.verbrauch(z.id, vorTag(von), bis), 0);
        const tw = Number(o.ww?.tw) || 60;
        const q = wwArt === 'gemessen' ? Number(o.ww?.ww_kwh) || 0 : 2.5 * volumen * (tw - 10);
        ww = { art: wwArt, energie_kwh: Number(o.ww.energie_kwh), volumen_m3: volumen, tw, q_kwh: q, anteil: Math.max(0, Math.min(1, q / Number(o.ww.energie_kwh))) };
      }
      const teile = heizkonten.flatMap((k) => {
        if (!ww || k.kategorie !== 'bk04') return [{ k, betrag: k.betrag_ct, zArt: k.kategorie === 'bk05' ? 'warmwasser' : 'waerme', name: k.bezeichnung }];
        const wwCt = Math.round(k.betrag_ct * ww.anteil);
        const pz = (x) => `${Math.round(x * 1000) / 10}`.replace('.', ',');
        return [{ k, betrag: k.betrag_ct - wwCt, zArt: 'waerme', name: `${k.bezeichnung} – Heizung (${pz(1 - ww.anteil)} %)` },
          { k, betrag: wwCt, zArt: 'warmwasser', name: `${k.bezeichnung} – Warmwasser (${pz(ww.anteil)} %)` }].filter((t) => t.betrag);
      });
      for (const { k, betrag, zArt, name } of teile) {
        const vKey = get(`SELECT id FROM umlageschluessel WHERE objekt_id = ? AND typ = 'zaehler' AND zaehler_art IN (?, ?) ORDER BY id LIMIT 1`,
          objektId, zArt, zArt === 'waerme' ? 'heizkostenverteiler' : zArt)?.id;
        const vr = vKey ? rechner(vKey, segmente) : null;
        const verbrauch = vr && vr.gesamt > 0 ? Math.round(betrag * o.verbrauchsanteil / 100) : 0;
        if (!verbrauch) ohneVerbrauch.push(name);
        else {
          const art = vr.k.zaehler_art;
          for (const sg of segmente.filter((sg) => sg.vertrag && ['Wohnung', 'Gewerbe'].includes(sg.einheit.art ?? 'Wohnung')))
            if (!get('SELECT 1 FROM zaehler WHERE einheit_id = ? AND art = ?', sg.einheit.id, art)) ohneZaehler.add(sg.einheit.bezeichnung);
        }
        verteile(`${name} – Grundkosten (${verbrauch ? 100 - o.verbrauchsanteil : 100} %)`, k, betrag - verbrauch, flaecheKey, { kategorie: k.kategorie, heizung: true, p35a: k.p35a });
        if (verbrauch) verteile(`${name} – Verbrauchskosten (${o.verbrauchsanteil} %)`, k, verbrauch, vKey, { kategorie: k.kategorie, heizung: true });
      }
      heizung = { modus: 'intern', ww, ohne_zaehler: ohneVerbrauch.length > 0, ohne_verbrauch: ohneVerbrauch, einheiten_ohne_zaehler: [...ohneZaehler] };
    } else if (o.heizung === 'extern') {
      // Results of an external billing company, entered per contract.
      const p = posten.length;
      const gesamt = Object.values(o.extern).reduce((s, v) => s + (Number(v) || 0), 0);
      posten.push({ label: 'Heiz- und Warmwasserkosten lt. Abrechnung des Messdienstes', gesamt_ct: gesamt, schluessel: 'Einzelabrechnung', einheit: '', gesamt_einheiten: 0, heizung: true, kategorie: 'bk04' });
      segmente.forEach((s, i) => add(i, p, s.vertrag ? Number(o.extern[s.vertrag.id]) || 0 : 0, 0));
      heizung = { modus: 'extern' };
    }

    // CO2 cost split: the landlord bears a share of the CO2 price depending on the building's emissions per m².
    let co2 = null;
    if (o.co2_kg > 0 && o.co2_kosten_ct > 0) {
      const flaeche = get('SELECT coalesce(sum(wohnflaeche), 0) AS f FROM einheiten WHERE objekt_id = ?', objektId).f || 1;
      // § 5 Abs. 1 CO2KostAufG: for a period of exactly one year – a leap year of 366 days too (F-050) – the kg per m² of
      // the period, rounded to one decimal before the step is looked up (S. 3, F-049). A shorter period is converted to the
      // year by days as before: how S. 3 and the pro-rata shortened table of S. 4 combine there is open (F-053).
      const kgProQm = genauEinJahr(von, bis)
        ? Math.round(Number((o.co2_kg / flaeche * 10).toPrecision(12))) / 10
        : o.co2_kg / flaeche * (365 / tage(von, bis));
      // Non-residential buildings (only business premises etc.): half each (§ 8 CO2KostAufG); a public-law obstacle to
      // modernising (listed building, conservation area) halves the landlord's share (§ 9).
      const nurGewerbe = !get(`SELECT 1 FROM einheiten WHERE objekt_id = ? AND coalesce(art, 'Wohnung') = 'Wohnung'`, objektId);
      const stufe = nurGewerbe ? 50 : co2Vermieteranteil(kgProQm);
      const prozent = o.co2_halbieren ? stufe / 2 : stufe;
      // The landlord's share is credited in proportion to each tenant's heating costs – also when heating is settled like
      // the other operating costs (mode "ohne", e.g. a two-family house outside the HeizkostenV).
      const heizIdx = posten.map((p, i) => (p.heizung || p.heizkosten ? i : -1)).filter((i) => i >= 0);
      const heizGesamt = heizIdx.reduce((s, i) => s + posten[i].gesamt_ct, 0) || 1;
      const p = posten.length;
      const gutschrift = -Math.round(o.co2_kosten_ct * prozent / 100);
      posten.push({ label: `CO₂-Kostenanteil Vermieter (${String(prozent).replace('.', ',')} %${nurGewerbe ? ', Nichtwohngebäude' : `, ${kgProQm.toFixed(1).replace('.', ',')} kg CO₂/m²·a`})`, gesamt_ct: gutschrift, schluessel: 'Heizkostenanteil', einheit: '', gesamt_einheiten: 0, co2: true });
      const heiz = segmente.map((_, i) => heizIdx.reduce((sum, j) => sum + (anteil.get(i)?.[j]?.ct ?? 0), 0));
      const { ct } = anteileCt({ wert: (h) => h, gesamt: heizGesamt }, gutschrift, heiz);
      segmente.forEach((_, i) => add(i, p, ct[i], 0));
      co2 = { kg: o.co2_kg, kg_pro_qm: kgProQm, vermieter_prozent: prozent, stufe_prozent: stufe, nichtwohn: nurGewerbe, halbiert: !!o.co2_halbieren, kosten_ct: o.co2_kosten_ct,
        brennstoff: o.brennstoff || null, menge: o.brennstoff_menge || null, faktor: o.emissionsfaktor || null };
    }

    // § 556 Abs. 3 S. 3 BGB: after the deadline no additional payment can be demanded – unless the landlord states why
    // the delay is not his fault (o.verspaetung_grund, printed in the letter). Credits are paid out in any case.
    const frist = nkFrist(bis);
    const fristInfo = { frist, abgelaufen: ortszeit.heute() > frist, grund: (o.verspaetung_grund ?? '').trim() || null };
    const sperre = fristInfo.abgelaufen && !fristInfo.grund;
    // § 6a HeizkostenV: each tenant's heat consumption against the previous year and against the house per m².
    const waermeKey = o.heizung === 'intern' ? get(`SELECT id FROM umlageschluessel WHERE objekt_id = ? AND typ = 'zaehler' AND zaehler_art IN ('waerme', 'heizkostenverteiler') ORDER BY id LIMIT 1`, objektId)?.id : null;
    const vj = (iso) => `${Number(iso.slice(0, 4)) - 1}${iso.slice(4)}`;
    const vergleichR = waermeKey ? { jetzt: rechner(waermeKey, segmente), vorher: schluesselRechner(objektId, vj(von), vj(bis))(waermeKey, abschnitte(objektId, 'miete', vj(von), vj(bis))) } : null;
    const hausQm = get('SELECT coalesce(sum(wohnflaeche), 0) AS f FROM einheiten WHERE objekt_id = ?', objektId).f || 0;
    const co2Idx = posten.findIndex((p) => p.co2);
    // A garage let with the flat (F-008): its shares join the flat's segment of the same contract and time – one
    // result, one letter. Its key values add up there (flat + garage = 2 units).
    const zurWohnung = new Map();
    segmente.forEach((s, i) => {
      if (!s.verbunden) return;
      const j = segmente.findIndex((h) => !h.verbunden && h.vertrag?.id === s.vertrag.id && h.von <= s.bis && s.von <= h.bis);
      if (j >= 0) zurWohnung.set(i, j);
    });
    for (const [i, j] of zurWohnung) posten.forEach((_, p) => {
      const x = anteil.get(i)?.[p];
      if (!x) return;
      const y = anteil.get(j)?.[p] ?? { ct: 0, einheiten: 0 };
      add(j, p, y.ct + x.ct, (y.einheiten ?? 0) + (x.einheiten ?? 0));
    });
    const ergebnisse = segmente.map((s, i) => {
      const a = posten.map((_, p) => anteil.get(i)?.[p] ?? { ct: 0, einheiten: 0 });
      const kosten = a.reduce((sum, x) => sum + x.ct, 0);
      const heiz = a.reduce((sum, x, p) => sum + (posten[p].heizung || posten[p].co2 ? x.ct : 0), 0);
      const konto = s.vertrag ? bh.kontoVon('miete', s.vertrag.id) : null;
      // The advance payments are counted once, on the flat's segment.
      const [bkVz, hkVz] = konto && !s.verbunden ? vorauszahlungen(konto.id, ['bk', 'hk'], s.von, s.bis) : [0, 0];
      // Operating costs as a flat fee or included in the rent are not settled: the landlord bears that share, and
      // only heating and hot water (always by consumption, HeizkostenV) are settled against the heating advance.
      const bkArt = s.vertrag?.bk_art ?? 'vorauszahlung';
      const pauschal = !!s.vertrag && bkArt !== 'vorauszahlung';
      const umgelegt = pauschal ? heiz : kosten;
      const p35a = { dienstleistung: 0, handwerker: 0 };
      // § 35a EStG helps private households only: no table for business premises.
      const privat = (s.einheit.art ?? 'Wohnung') !== 'Gewerbe';
      a.forEach((x, p) => { if (privat && posten[p].p35a && (!pauschal || posten[p].heizung)) p35a[posten[p].p35a] += p35aTeil(posten[p], x.ct); });
      // CO2 split for the letter: the tenant's part of the CO2 costs, the landlord's credit and what remains.
      const gutschrift = co2Idx >= 0 ? -(a[co2Idx]?.ct ?? 0) : 0;
      const co2Teil = co2 && co2.vermieter_prozent > 0 ? { brutto_ct: Math.round(gutschrift * 100 / co2.vermieter_prozent), vermieter_ct: gutschrift } : null;
      if (co2Teil) co2Teil.mieter_ct = co2Teil.brutto_ct - gutschrift;
      let vergleich = null;
      if (vergleichR && s.vertrag) {
        const jetzt = vergleichR.jetzt.wert(s);
        const ganz = { ...s, von: vj(s.von), bis: vj(s.bis) };
        const vorher = vergleichR.vorher?.gesamt ? vergleichR.vorher.wert(ganz) : null;
        const f = s.einheit.wohnflaeche || 0;
        vergleich = { einheit: vergleichR.jetzt.k.einheit || '', jetzt, vorher, je_qm: f ? jetzt / f : null, haus_je_qm: hausQm ? vergleichR.jetzt.gesamt / hausQm : null };
      }
      // Suggested new monthly advance payments: this year's costs spread over 12 months, rounded up to whole euros.
      const monate = 12 * s.tage / tage(von, bis);
      // Commercial lettings with VAT: the result is net, VAT is added on top.
      const ustSatz = s.vertrag ? Number(s.vertrag.ust_satz) || 0 : 0;
      const roh = umgelegt - bkVz - hkVz;
      const erstes = sperre && s.vertrag && o.ersetzt_id ? rechtzeitigesErgebnis(objektId, o.ersetzt_id, s.vertrag.id, frist) : null;
      const ergebnis = sperre && s.vertrag && roh > 0 && !erstes ? 0 : roh;
      return {
        segment: { von: s.von, bis: s.bis, tage: s.tage, einheit: s.einheit, vertrag: s.vertrag, konto_id: konto?.id ?? null, selbst: s.selbst ?? null,
          mit: [...new Set([...zurWohnung].filter(([, j]) => j === i).map(([g]) => segmente[g].einheit.bezeichnung))] },
        anteile: a, kosten_ct: kosten, heiz_ct: heiz, bk_ct: kosten - heiz, bk_vz_ct: bkVz, hk_vz_ct: hkVz,
        bk_art: s.vertrag ? bkArt : null, umgelegt_ct: umgelegt, nicht_umgelegt_ct: kosten - umgelegt,
        ergebnis_ct: ergebnis, ausgeschlossen_ct: roh - ergebnis, erstes, ust_satz: ustSatz, ust_ct: ustSatz ? Math.round(ergebnis * ustSatz / 100) : 0, p35a, co2: co2Teil, vergleich,
        neu_bk_vz_ct: pauschal ? null : Math.ceil((kosten - heiz) / Math.max(1, monate) / 100) * 100,
        neu_hk_vz_ct: Math.ceil(heiz / Math.max(1, monate) / 100) * 100,
      };
    }).filter((_, i) => !zurWohnung.has(i));
    // A late correction ends at the result that arrived in time, over all parts of the tenancy together.
    for (const e of ergebnisse.filter((x) => x.erstes)) {
      const alle = ergebnisse.filter((x) => x.segment.vertrag?.id === e.segment.vertrag.id);
      const mehr = alle.reduce((s, x) => s + x.ergebnis_ct, 0) - e.erstes.ergebnis_ct;
      if (mehr <= 0) continue;
      e.ergebnis_ct -= mehr; e.ausgeschlossen_ct += mehr;
      e.ust_ct = e.ust_satz ? Math.round(e.ergebnis_ct * e.ust_satz / 100) : 0;
    }

    return { typ: 'nk', objekt_id: objektId, von, bis, optionen: o, posten, ergebnisse, heizung, co2, frist: fristInfo,
      ausgeschlossen_ct: ergebnisse.reduce((s, e) => s + e.ausgeschlossen_ct, 0),
      summe_ct: posten.reduce((s, p) => s + p.gesamt_ct, 0),
      leerstand_ct: ergebnisse.filter((e) => !e.segment.vertrag && !e.segment.selbst).reduce((s, e) => s + e.kosten_ct, 0),
      eigenanteil_ct: ergebnisse.filter((e) => e.segment.selbst).reduce((s, e) => s + e.kosten_ct, 0),
      pauschal_ct: ergebnisse.filter((e) => e.segment.vertrag).reduce((s, e) => s + e.nicht_umgelegt_ct, 0) };
  }

  // ---------- Checks before a service-charge statement goes out ----------
  // Each point: stufe 'fehler' (must be fixed), 'warnung' (check), 'info'; text in plain German, with the legal source.
  function nkPruefung(objektId, von, bis, opt = {}) {
    const a = nkAbrechnung(objektId, von, bis, opt);
    const o = a.optionen;
    const punkte = [];
    const add = (stufe, text, hilfe = null, extra = {}) => punkte.push({ stufe, text, hilfe, ...extra });
    const heuteIso = ortszeit.heute();
    const euro = (ct) => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format((ct ?? 0) / 100);
    const { datumDe } = require('./zeit.cjs');
    const tageP = tage(von, bis);

    // Period and deadline (§ 556 Abs. 3 BGB).
    // Twelve months at most: the end may not reach the same date a year on – 01.01.2025–01.01.2026 has only 366 days
    // and is still a day too long (F-051).
    if (bis >= einJahrSpaeter(von)) add('fehler', `Der Abrechnungszeitraum ist länger als zwölf Monate (${tageP} Tage).`, '§ 556 Abs. 3 Satz 1 BGB: höchstens ein Jahr.');
    const frist = a.frist.frist;
    const rest = Math.round((Date.parse(frist) - Date.parse(heuteIso)) / 864e5);
    if (rest < 0 && a.frist.grund) add('warnung', `Die Abrechnungsfrist ist am ${datumDe(frist)} abgelaufen. Nachzahlungen werden trotzdem verlangt, weil du die Verspätung begründest: „${a.frist.grund}“. Der Grund steht im Brief.`, '§ 556 Abs. 3 Satz 3 BGB: nur zulässig, wenn der Vermieter die Verspätung nicht zu vertreten hat (z. B. Bescheid kam zu spät). Im Streit musst du das belegen.');
    else if (rest < 0) add('warnung', `Die Abrechnungsfrist ist am ${datumDe(frist)} abgelaufen: ${a.ausgeschlossen_ct ? `Nachzahlungen (${euro(a.ausgeschlossen_ct)}) sind gesperrt und werden nicht verlangt` : 'Nachzahlungen könnten nicht mehr verlangt werden'}, Guthaben werden ausgezahlt.`, '§ 556 Abs. 3 Satz 3 BGB. Hattest du die Verspätung nicht zu vertreten, den Grund unter „Verspätung begründen“ eintragen.');
    else if (rest <= 30) add('warnung', `Die Abrechnung muss bis spätestens ${datumDe(frist)} beim Mieter eingegangen sein – noch ${rest} Tage.`, '§ 556 Abs. 3 Satz 2 BGB. Zugang nachweisbar machen.');
    else add('info', `Frist: Die Abrechnung muss bis ${datumDe(frist)} beim Mieter eingegangen sein.`, '§ 556 Abs. 3 Satz 2 BGB.');

    const konten = all(`SELECT k.* FROM konten k WHERE k.objekt_id = ? AND k.klasse = 'kosten'`, objektId);
    const kosten = (k, v = von, b = bis) => get(`SELECT coalesce(sum(betrag_ct), 0) AS s FROM buchungen WHERE soll_id = ? AND datum BETWEEN ? AND ?`, k.id, v, b).s -
      get(`SELECT coalesce(sum(betrag_ct), 0) AS s FROM buchungen WHERE haben_id = ? AND datum BETWEEN ? AND ?`, k.id, v, b).s;
    const umlagefaehig = konten.filter((k) => k.umlagefaehig);

    // Costs that are no operating costs.
    for (const k of umlagefaehig.filter((k) => ['verwaltung', 'instandhaltung', 'bank', 'sonstige', 'kabel_tv'].includes(k.kategorie))) {
      const b = kosten(k);
      if (b) add('fehler', `„${k.bezeichnung}“ ist als umlagefähig markiert (${euro(b)}), gehört aber nicht zu den Betriebskosten.`,
        k.kategorie === 'kabel_tv' ? 'Laufende Kabel-TV-Gebühren sind seit 1.7.2024 nicht mehr umlagefähig (§ 2 Nr. 15 BetrKV, Ende des Nebenkostenprivilegs).'
          : 'Verwaltungs- und Instandhaltungskosten dürfen nicht umgelegt werden (§ 1 Abs. 2 BetrKV).', { links: [{ text: `„${k.bezeichnung}“`, ziel: { konto: k.id } }] });
    }
    for (const k of umlagefaehig.filter((k) => !k.kategorie || !/^bk\d/.test(k.kategorie))) {
      if (['verwaltung', 'instandhaltung', 'bank', 'sonstige', 'kabel_tv'].includes(k.kategorie)) continue;
      const b = kosten(k);
      if (b) add('warnung', `„${k.bezeichnung}“ ist umlagefähig, aber keiner Betriebskostenart nach § 2 BetrKV zugeordnet.`, 'Im Kontenplan die Kostenart setzen – nur die dort genannten Kosten sind umlegbar.',
        { links: [{ text: `„${k.bezeichnung}“`, ziel: { konto: k.id } }] });
    }
    // Cable TV / broadband since 1 July 2024.
    if (bis >= '2024-07-01') {
      for (const k of umlagefaehig.filter((k) => k.kategorie === 'bk15')) {
        const verdaechtig = all(`SELECT DISTINCT text FROM buchungen WHERE soll_id = ? AND datum BETWEEN ? AND ? AND (lower(coalesce(text, '')) LIKE '%kabel%'
          OR lower(coalesce(text, '')) LIKE '%vodafone%' OR lower(coalesce(text, '')) LIKE '%pyur%' OR lower(coalesce(text, '')) LIKE '%tele columbus%'
          OR lower(coalesce(text, '')) LIKE '%tv%' OR lower(coalesce(text, '')) LIKE '%fernseh%')`, k.id, von > '2024-07-01' ? von : '2024-07-01', bis).map((x) => x.text);
        if (verdaechtig.length) add('fehler', `Unter „${k.bezeichnung}“ stehen Buchungen, die nach Kabel-TV aussehen (${verdaechtig.slice(0, 3).join('; ')}).`,
          'Seit 1.7.2024 sind nur noch Betriebsstrom und Wartung der Antenne bzw. Verteilanlage umlagefähig, keine TV-Gebühren (§ 2 Nr. 15 BetrKV). Solche Rechnungen auf „Kabel-TV-Gebühren (nicht umlagefähig)“ buchen.',
          { links: [{ text: `„${k.bezeichnung}“`, ziel: { konto: k.id } }] });
        else if (kosten(k)) add('info', `„${k.bezeichnung}“: Seit 1.7.2024 dürfen hier nur Betriebsstrom und Wartung umgelegt werden.`, '§ 2 Nr. 15 BetrKV.');
      }
    }
    // Fibre provision fee: at most 60 € per flat and year.
    const wohnungen = get(`SELECT count(*) AS n FROM einheiten WHERE objekt_id = ? AND art IN ('Wohnung', 'Gewerbe')`, objektId).n || 1;
    for (const k of umlagefaehig.filter((k) => k.kategorie === 'bk15c')) {
      const b = kosten(k);
      const jeWohnungJahr = b / wohnungen * jahresFaktor(von, bis); // a leap year is a year too (F-050)
      if (jeWohnungJahr > 6000.5) add('fehler', `Glasfaser-Bereitstellungsentgelt: ${euro(Math.round(jeWohnungJahr))} je Wohnung und Jahr – erlaubt sind höchstens 60 €.`,
        '§ 2 Nr. 15 c BetrKV i. V. m. § 72 TKG; insgesamt höchstens 540 € je Wohnung, längstens 5 Jahre (in Ausnahmefällen 9).');
      else if (b) add('info', `Glasfaser-Bereitstellungsentgelt ${euro(Math.round(jeWohnungJahr))} je Wohnung und Jahr (Grenze 60 €).`, 'Nur umlegbar, wenn die Mieter ihren Anbieter frei wählen können; höchstens 5 Jahre (9 in Ausnahmefällen).');
    }
    // "Other operating costs" must be named in the lease.
    for (const k of umlagefaehig.filter((k) => k.kategorie === 'bk17')) {
      const b = kosten(k);
      if (b) add('warnung', `„${k.bezeichnung}“ (${euro(b)}): Sonstige Betriebskosten sind nur umlegbar, wenn sie im Mietvertrag einzeln benannt sind.`, '§ 2 Nr. 17 BetrKV.');
    }
    // A correction after the deadline may go up to the first result only where that one is known to have arrived in time.
    if (o.ersetzt_id && a.frist?.abgelaufen && !a.frist.grund) {
      const ohne = [...new Set(a.ergebnisse.filter((e) => e.segment.vertrag && !e.erstes).map((e) => e.segment.vertrag.name))];
      if (ohne.length) add('warnung', `Kein rechtzeitiger Zugang der ersten Abrechnung eingetragen: ${ohne.join(', ')}. Eine Nachzahlung wird dort nicht verlangt.`,
        'Kam die erste Abrechnung vor Fristablauf an, trage den Tag dort ein und berechne neu. Dann gilt die Korrektur bis zum ersten Ergebnis (BGH VIII ZR 190/06).');
    }
    // Costs booked for one flat: shared by all, unless the user says so for this kind of cost (E-29).
    for (const k of umlagefaehig.filter((k) => !k.heizkosten)) {
      const teile = einheitKosten(k.id, von, bis);
      if (!teile.length) continue;
      const wie = (o.direkt ?? []).map(Number).includes(k.id);
      const text = teile.map((x) => `${x.einheit}: ${euro(x.betrag_ct)}`).join(', ');
      add(wie ? 'info' : 'warnung', wie ? `„${k.bezeichnung}“: Kosten für einzelne Einheiten trägt nur diese Einheit (${text}).`
        : `„${k.bezeichnung}“ enthält Kosten, die für einzelne Einheiten gebucht sind (${text}). Sie werden auf alle verteilt.`,
      'Ein Betrag, der eigens für eine Wohnung erhoben wird, z. B. die Grundsteuer einer Eigentumswohnung, darf direkt an deren Mieter weitergegeben werden (BGH VIII ZR 252/12).',
      { links: [{ text: `„${k.bezeichnung}“`, ziel: { konto: k.id } }], direkt: { konto_id: k.id, an: wie } });
    }
    // Allocation keys that sum to zero.
    for (const p of a.posten.filter((p) => p.gesamt_ct && !p.heizung && !p.co2 && p.schluessel !== 'Einzelabrechnung' && !p.gesamt_einheiten)) {
      add('fehler', `„${p.label}“ (${euro(p.gesamt_ct)}) kann nicht verteilt werden: Der Schlüssel „${p.schluessel}“ ergibt 0.`, 'Fehlende Flächen, Personenzahlen oder Zählerstände ergänzen.');
    }
    // Heating (HeizkostenV) and CO2 split.
    if (o.heizung === 'intern' && a.posten.some((p) => p.heizung)) {
      if (o.verbrauchsanteil < 50 || o.verbrauchsanteil > 70) add('fehler', `Der Verbrauchsanteil der Heizkosten beträgt ${o.verbrauchsanteil} % – zulässig sind 50 bis 70 %.`, '§§ 7, 8 HeizkostenV.');
      if (a.heizung?.ohne_verbrauch?.length) add('fehler', `Keine Verbrauchserfassung für ${a.heizung.ohne_verbrauch.map((x) => `„${x}“`).join(', ')}: Es fehlt ein Umlageschlüssel vom Typ „Zähler“ (Wärme, Heizkostenverteiler bzw. Warmwasser) oder es gibt keine Zählerstände.`,
        'Die HeizkostenV verlangt 50–70 % nach Verbrauch (§§ 7, 8). Ohne Verbrauchserfassung darf der Mieter 15 % kürzen (§ 12 Abs. 1). Schlüssel und Stände ergänzen. Ist das Haus von der HeizkostenV ausgenommen (§ 11, z. B. Zweifamilienhaus mit selbst bewohnter Wohnung), „wie Betriebskosten“ wählen.', { sperrt: true });
      if (a.heizung?.einheiten_ohne_zaehler?.length) add('fehler', `Ohne eigenen Zähler: ${a.heizung.einheiten_ohne_zaehler.join(', ')} – diese Einheiten trügen keinen Verbrauchsanteil, die anderen zahlten ihn mit.`,
        'Zähler bzw. Heizkostenverteiler erfassen. Fiel ein Gerät aus, den Verbrauch nach § 9a HeizkostenV schätzen (Vorjahr oder vergleichbare Räume) und als Zählerstand eintragen.', { sperrt: true });
      add('info', 'Heizkosten zählen nach Rechnungsdatum im Zeitraum.', 'Richtig bei Gas, Fernwärme und Strom. Bei Brennstoff mit Vorrat (Öl, Pellets, Flüssiggas) zählt der Verbrauch: Anfangsbestand + Lieferungen − Endbestand (§ 7 Abs. 2 HeizkostenV).');
    }
    // Heating "like operating costs": only allowed where the HeizkostenV does not apply.
    if (o.heizung === 'ohne' && a.posten.some((p) => p.heizkosten && p.gesamt_ct)) add('warnung', 'Heizkosten werden wie Betriebskosten verteilt, ohne Verbrauchserfassung.',
      'Nur zulässig, wenn die HeizkostenV nicht gilt (§ 11, z. B. Zweifamilienhaus, in dem du selbst wohnst). Sonst darf jeder Mieter seinen Anteil um 15 % kürzen (§ 12 Abs. 1 HeizkostenV).');
    if (a.heizung?.ww) add('info', `Warmwasseranteil nach § 9 HeizkostenV: ${(a.heizung.ww.anteil * 100).toFixed(1).replace('.', ',')} % der Brennstoffkosten (${Math.round(a.heizung.ww.q_kwh).toLocaleString('de-DE')} kWh von ${Math.round(a.heizung.ww.energie_kwh).toLocaleString('de-DE')} kWh${a.heizung.ww.art === 'formel' ? `; Formel mit ${a.heizung.ww.volumen_m3.toFixed(1).replace('.', ',')} m³ Warmwasser und ${a.heizung.ww.tw} °C` : ', gemessen'}).`,
      a.heizung.ww.art === 'formel' ? 'Die Formel ist nur zulässig, wenn die Wärmemenge für Warmwasser nicht gemessen werden kann (§ 9 Abs. 2 HeizkostenV); seit 2014 ist ein Wärmezähler Pflicht.' : null);
    if (a.posten.some((p) => p.heizung || p.heizkosten) && !a.co2) add('warnung', 'Die CO₂-Kostenaufteilung fehlt.',
      'Bei Heizöl, Erdgas, Flüssiggas oder fossiler Fernwärme trägt der Vermieter je nach Ausstoß einen Teil der CO₂-Kosten (CO2KostAufG). Fehlt die Angabe, darf der Mieter seinen Heizkostenanteil um 3 % kürzen. CO₂-Menge und -Kosten stehen auf der Brennstoff- bzw. Fernwärmerechnung.');
    // Plausibility (like the professional programs): nothing at all, advance payments missing, big jumps against last year.
    if (!a.summe_ct) add('warnung', 'Die Abrechnung enthält keine Kosten.', 'Fehlen Buchungen im Zeitraum, oder ist der Zeitraum falsch gewählt?');
    for (const e of a.ergebnisse.filter((e) => e.segment.vertrag && e.bk_art === 'vorauszahlung' && !e.bk_vz_ct && !e.hk_vz_ct && ((e.segment.vertrag.bk_vz_ct ?? 0) + (e.segment.vertrag.hk_vz_ct ?? 0)) > 0))
      add('warnung', `Bei ${e.segment.vertrag.name} stehen keine Vorauszahlungen im Zeitraum, obwohl der Vertrag welche vorsieht.`, 'Fehlt die Sollstellung für diese Monate? Ohne sie rechnet die Abrechnung ohne Vorauszahlungen.',
        { links: [{ text: e.segment.vertrag.name, ziel: { vertrag: e.segment.vertrag.id, typ: 'miete' } }] });
    // Some months charged, others not: the missing ones would be billed to the tenant a second time (F-120).
    for (const e of a.ergebnisse.filter((e) => e.segment.vertrag && e.segment.konto_id && e.bk_vz_ct + e.hk_vz_ct > 0)) {
      const v = e.segment.vertrag, fehlt = [];
      for (let m = e.segment.von.slice(0, 7); m <= e.segment.bis.slice(0, 7); m = monatPlus(m, 1)) {
        const p = bh.periode(v, m);
        if (!p) continue;
        const b = bh.betraege('miete', v.id, p.stichtag);
        if (!((e.bk_art === 'vorauszahlung' ? b.bk_vz_ct ?? 0 : 0) + (b.hk_vz_ct ?? 0))) continue;
        if (!get(`SELECT 1 FROM buchungen b WHERE b.soll_id = ? AND b.art = 'soll' AND b.monat = ? AND NOT EXISTS (SELECT 1 FROM buchungen x WHERE x.storno_von = b.id) LIMIT 1`, e.segment.konto_id, m)) fehlt.push(`${m.slice(5)}/${m.slice(0, 4)}`);
      }
      if (fehlt.length) add('warnung', `Bei ${v.name} fehlt die Sollstellung für ${fehlt.join(', ')}. Diese Vorauszahlungen zieht die Abrechnung nicht ab.`, 'Zuerst die Sollstellung nachholen und neu berechnen, sonst fällt das Ergebnis zu hoch aus.',
        { links: [{ text: v.name, ziel: { vertrag: v.id, typ: 'miete' } }] });
    }
    // Meters: expired calibration (MessEG), cold water still by persons although every flat has a meter, remote reading.
    for (const z of all(`SELECT z.*, e.bezeichnung AS einheit FROM zaehler z LEFT JOIN einheiten e ON e.id = z.einheit_id WHERE z.objekt_id = ? AND z.eichung_bis IS NOT NULL AND z.eichung_bis <> ''
        AND z.eichung_bis < ? AND (z.ausbau IS NULL OR z.ausbau = '' OR z.ausbau >= ?)`, objektId, bis, von))
      add('warnung', `Zähler ${z.nummer ?? z.art}${z.einheit ? ` (${z.einheit})` : ''}: Eichung abgelaufen am ${datumDe(z.eichung_bis)}.`, 'Werte ungeeichter Zähler darf man nur verwenden, wenn ihre Richtigkeit nachgewiesen ist (§ 37 MessEG, Beweislast beim Vermieter). Zähler tauschen lassen.');
    const wohnungen2 = all(`SELECT id FROM einheiten WHERE objekt_id = ? AND coalesce(art, 'Wohnung') = 'Wohnung'`, objektId);
    for (const k of umlagefaehig.filter((k) => k.kategorie === 'bk02' && kosten(k))) {
      const typ = get('SELECT typ FROM umlageschluessel WHERE id = ?', k.schluessel_id)?.typ;
      if (typ !== 'zaehler' && wohnungen2.length && wohnungen2.every((w) => get(`SELECT 1 FROM zaehler WHERE einheit_id = ? AND art = 'kaltwasser'`, w.id)))
        add('warnung', `„${k.bezeichnung}“ wird nach ${typ === 'personen' ? 'Personen' : 'einem festen Schlüssel'} verteilt, obwohl jede Wohnung einen Kaltwasserzähler hat.`, 'Sind Zähler vorhanden, ist nach Verbrauch abzurechnen. Im Kontenplan den Schlüssel „Zähler Kaltwasser“ wählen.', { links: [{ text: `„${k.bezeichnung}“`, ziel: { konto: k.id } }] });
    }
    if (a.heizung?.modus === 'intern') {
      const nichtFern = all(`SELECT nummer, art FROM zaehler WHERE objekt_id = ? AND art IN ('waerme', 'heizkostenverteiler', 'warmwasser') AND coalesce(fernablesbar, 0) = 0 AND (ausbau IS NULL OR ausbau = '')`, objektId);
      if (nichtFern.length) add(bis >= '2026-12-31' ? 'warnung' : 'info', `${nichtFern.length} Zähler für Heizung/Warmwasser sind nicht als fernablesbar erfasst.`,
        'Nicht fernablesbare Geräte müssen bis 31.12.2026 nachgerüstet oder ersetzt werden (§ 5 Abs. 3 HeizkostenV); fernablesbare verlangen eine monatliche Verbrauchsinformation (§ 6a). Sonst je 3 % Kürzungsrecht. Beim Zähler „fernablesbar“ ankreuzen.');
    }
    // Consumption per unit against last year: below half or more than double.
    for (const e of a.ergebnisse.filter((e) => e.vergleich?.vorher > 0)) {
      const q = e.vergleich.jetzt / e.vergleich.vorher;
      if (q < 0.5 || q > 2) add('warnung', `${e.segment.einheit.bezeichnung}: Wärmeverbrauch ${q < 0.5 ? 'unter der Hälfte' : 'mehr als doppelt so hoch wie'} im Vorjahr (${Math.round(e.vergleich.vorher)} → ${Math.round(e.vergleich.jetzt)} ${e.vergleich.einheit}).`, 'Ablesung und Zählertausch prüfen, bevor die Abrechnung hinausgeht.');
    }
    // Vacancy, § 35a.
    if (a.leerstand_ct) add('info', `Auf Leerstand entfallen ${euro(a.leerstand_ct)}; diese Kosten trägt der Vermieter.`);
    const pauschale = a.ergebnisse.filter((e) => e.nicht_umgelegt_ct);
    if (pauschale.length) add('info', `Bei ${pauschale.map((e) => `${e.segment.vertrag.name} (${e.bk_art === 'inklusiv' ? 'in der Miete enthalten' : 'Pauschale'})`).join(', ')} `
      + `werden die Betriebskosten nicht abgerechnet: ${euro(a.pauschal_ct)} trägt der Vermieter, abgerechnet werden nur Heizung und Warmwasser.`,
      'Bei einer Pauschale oder Inklusivmiete gibt es keine Betriebskostenabrechnung (§ 556 Abs. 2 BGB); Heizkosten müssen trotzdem nach Verbrauch abgerechnet werden (HeizkostenV).');
    if (a.eigenanteil_ct) add('info', `Auf die selbst genutzte Wohnung entfallen ${euro(a.eigenanteil_ct)} (Eigenanteil). Sie nimmt an allen Schlüsseln teil, nach Personen mit deiner Haushaltsgröße; den Anteil trägst du, kein Mieter zahlt dafür.`);
    const p35 = a.ergebnisse.reduce((s, e) => s + (e.p35a?.dienstleistung ?? 0) + (e.p35a?.handwerker ?? 0), 0);
    if (p35) add('info', `Die Anteile für haushaltsnahe Dienstleistungen und Handwerkerleistungen (${euro(p35)}) werden je Mieter ausgewiesen.`, '§ 35a EStG – Mieter können sie in der Steuererklärung geltend machen.');
    // Only labour and travel count for § 35a: invoices booked without their labour share count in full.
    const ohneLohn = get(`SELECT count(*) AS n FROM buchungen b JOIN konten k ON k.id = b.soll_id WHERE k.objekt_id = ? AND k.klasse = 'kosten' AND k.p35a IS NOT NULL
      AND b.p35a_ct IS NULL AND b.art <> 'storno' AND b.datum BETWEEN ? AND ?`, objektId, von, bis).n;
    if (p35 && ohneLohn) add('info', `${ohneLohn} Buchung(en) auf Dienstleistungs- oder Handwerkerkonten haben keinen Arbeitsanteil und zählen für § 35a voll.`,
      'Begünstigt sind nur Arbeits- und Fahrtkosten, kein Material. Beim Buchen einer Rechnung mit Positionen wird der Arbeitsanteil übernommen; sonst im Beleg „davon Arbeits-/Fahrtkosten“ eintragen und neu buchen.');
    // Parking spaces, garages and cellars bear only what their lease assigns to them; a per-unit key counts them like flats.
    for (const e of a.ergebnisse.filter((e) => e.segment.vertrag && e.kosten_ct > 0 && !['Wohnung', 'Gewerbe'].includes(e.segment.einheit.art ?? 'Wohnung'))) {
      add('warnung', `${e.segment.einheit.bezeichnung} (${e.segment.einheit.art}) trägt ${euro(e.kosten_ct)} Betriebskosten.`,
        'Nur richtig, wenn der Mietvertrag für diese Einheit Betriebskosten vorsieht. Sonst einen Schlüssel ohne sie verwenden (z. B. eigener Schlüssel statt „Einheiten“).',
        { links: [{ text: e.segment.vertrag.name, ziel: { vertrag: e.segment.vertrag.id, typ: 'miete' } }] });
    }
    // People and meter readings.
    if (a.posten.some((p) => /person/i.test(p.schluessel ?? ''))) {
      for (const e of a.ergebnisse.filter((e) => e.segment.vertrag && !(e.segment.vertrag.personen_anzahl > 0) && (e.segment.einheit.art ?? 'Wohnung') === 'Wohnung')) {
        add('warnung', `Bei ${e.segment.vertrag.name} ist keine Personenzahl hinterlegt; nach Personen verteilte Kosten fallen dort mit 0 an.`, null,
          { links: [{ text: e.segment.vertrag.name, ziel: { vertrag: e.segment.vertrag.id, typ: 'miete' } }] });
      }
    }
    const zaehlerKeys = all(`SELECT DISTINCT zaehler_art FROM umlageschluessel WHERE objekt_id = ? AND typ = 'zaehler'`, objektId).map((x) => x.zaehler_art);
    if (zaehlerKeys.length) {
      for (const z of all(`SELECT z.*, e.bezeichnung AS einheit FROM zaehler z LEFT JOIN einheiten e ON e.id = z.einheit_id WHERE z.objekt_id = ? AND z.einheit_id IS NOT NULL
          AND z.art IN (${zaehlerKeys.map(() => '?').join(',')}) AND (z.ausbau IS NULL OR z.ausbau = '' OR z.ausbau >= ?)`, objektId, ...zaehlerKeys, von)) {
        for (const [stichtag, wort] of [[von, 'Beginn'], [bis, 'Ende']]) {
          const nah = get(`SELECT 1 FROM zaehlerstaende WHERE zaehler_id = ? AND abs(julianday(datum) - julianday(?)) <= 31`, z.id, stichtag);
          if (!nah) add('warnung', `Zähler ${z.nummer ?? z.art} (${z.einheit}): kein Ablesewert zum ${wort} des Zeitraums – der Verbrauch wird zwischen den vorhandenen Ständen geschätzt.`,
            'Zum Stichtag ablesen (oder bei Mieterwechsel im Übergabeprotokoll festhalten).');
        }
        // A tenant change inside the period needs a reading that day (§ 9b HeizkostenV); else the use is split by days (F-067).
        const wechsel = all(`SELECT DISTINCT tag FROM (SELECT ende AS tag FROM mietverhaeltnisse WHERE einheit_id = ? AND ende >= ? AND ende < ?
          UNION SELECT date(beginn, '-1 day') FROM mietverhaeltnisse WHERE einheit_id = ? AND beginn > ? AND beginn <= ?)`, z.einheit_id, von, bis, z.einheit_id, von, bis);
        for (const { tag } of wechsel) {
          if (!get(`SELECT 1 FROM zaehlerstaende WHERE zaehler_id = ? AND abs(julianday(datum) - julianday(?)) <= 7`, z.id, tag))
            add('warnung', `Zähler ${z.nummer ?? z.art} (${z.einheit}): Mieterwechsel am ${datumDe(tag)} ohne Zwischenablesung – der Verbrauch wird nach Tagen geteilt.`,
              'Den Stand vom Wechseltag nachtragen (Übergabeprotokoll). § 9b HeizkostenV verlangt die Zwischenablesung.');
        }
      }
    }
    // Cost jumps against the previous year (economic efficiency, § 556 Abs. 3 Satz 1 BGB).
    const vVon = `${Number(von.slice(0, 4)) - 1}${von.slice(4)}`, vBis = `${Number(bis.slice(0, 4)) - 1}${bis.slice(4)}`;
    for (const k of umlagefaehig) {
      const jetzt = kosten(k), vorher = kosten(k, vVon, vBis);
      if (vorher > 0 && jetzt > vorher * 1.1 && jetzt - vorher > 5000) {
        add('warnung', `„${k.bezeichnung}“ ist gegenüber dem Vorjahr um ${Math.round((jetzt / vorher - 1) * 100)} % gestiegen (${euro(vorher)} → ${euro(jetzt)}).`,
          'Wirtschaftlichkeitsgebot (§ 556 Abs. 3 Satz 1 BGB): Steigerungen sollten erklärbar sein, z. B. durch neue Tarife oder Nachzahlungen.', { links: [{ text: `„${k.bezeichnung}“`, ziel: { konto: k.id } }] });
      }
      if (vorher > 0 && jetzt > 0 && jetzt < vorher * 0.5) add('warnung', `„${k.bezeichnung}“ ist gegenüber dem Vorjahr um ${Math.round((1 - jetzt / vorher) * 100)} % gesunken (${euro(vorher)} → ${euro(jetzt)}) – fehlt eine Rechnung?`, null,
        { links: [{ text: `„${k.bezeichnung}“`, ziel: { konto: k.id } }] });
      if (vorher > 0 && jetzt === 0) add('warnung', `Für „${k.bezeichnung}“ ist im Zeitraum nichts gebucht (Vorjahr ${euro(vorher)}) – fehlt eine Rechnung?`, null,
        { links: [{ text: `„${k.bezeichnung}“`, ziel: { konto: k.id } }] });
    }
    // Unpaid advance payments: the statement deducts the agreed payments; what is still open stays as arrears.
    for (const e of a.ergebnisse.filter((e) => e.segment.vertrag && e.segment.konto_id)) {
      const vzOffen = vorauszahlungenOffen(e.segment.konto_id, von, bis);
      if (vzOffen > 0) add('warnung', `${e.segment.vertrag.name}: Vorauszahlungen von rund ${euro(vzOffen)} aus dem Zeitraum sind noch nicht bezahlt.`,
        'Die Abrechnung zieht die vereinbarten Vorauszahlungen ab; der offene Betrag bleibt zusätzlich als Rückstand stehen und wird im Brief genannt. Grundsätzlich sind die tatsächlich gezahlten Vorauszahlungen anzusetzen (BGH VIII ZR 108/02) – in der Summe schuldet der Mieter dasselbe.',
        { links: [{ text: e.segment.vertrag.name, ziel: { vertrag: e.segment.vertrag.id, typ: 'miete' } }], vz_offen_ct: vzOffen, vertrag_id: e.segment.vertrag.id });
    }
    // Statement already saved for the same period.
    const frueher = get(`SELECT id, erstellt FROM abrechnungen WHERE objekt_id = ? AND typ = 'nk' AND von = ? AND bis = ? ORDER BY id DESC LIMIT 1`, objektId, von, bis);
    if (frueher) add('info', `Für diesen Zeitraum ist bereits eine Abrechnung gespeichert (${frueher.erstellt.slice(0, 10).split('-').reverse().join('.')}).`);
    const ordnung = { fehler: 0, warnung: 1, info: 2 };
    return { frist, punkte: punkte.sort((x, y) => ordnung[x.stufe] - ordnung[y.stufe]),
      fehler: punkte.filter((x) => x.stufe === 'fehler').length, warnungen: punkte.filter((x) => x.stufe === 'warnung').length, sperrt: punkte.some((x) => x.sperrt) };
  }

  // ---------- House-money statement (owners), § 28 WEG ----------
  function wegAbrechnung(objektId, von, bis, opt = {}) {
    const o = { verbrauchsanteil: 70, stichtag: ortszeit.heute(), ...opt };
    const segmente = abschnitte(objektId, 'weg', von, bis);
    const rechner = schluesselRechner(objektId, von, bis);
    const meaKey = get(`SELECT id FROM umlageschluessel WHERE objekt_id = ? AND typ = 'mea' ORDER BY id LIMIT 1`, objektId)?.id;
    const flaecheKey = get(`SELECT id FROM umlageschluessel WHERE objekt_id = ? AND typ = 'flaeche' ORDER BY id LIMIT 1`, objektId)?.id;
    // Costs paid from the reserve are not allocated as house money; they show up in the reserve statement.
    const konten = kostenImZeitraum(objektId, von, bis, 'AND k.aus_ruecklage = 0');
    const zeile = (label, k, betrag, schluesselId, extra = {}) => {
      const r = rechner(schluesselId, segmente);
      return { label, konto: k, gesamt_ct: betrag, umlagefaehig: !!k.umlagefaehig, p35a: k.p35a,
        schluessel: r?.k?.bezeichnung ?? '–', einheit: r?.k?.einheit ?? '', gesamt_einheiten: r?.gesamt ?? 0, r, ...extra };
    };
    // Heating and hot water: the HeizkostenV applies between owners as well – 50–70 % by consumption, the rest by area,
    // as in the tenants' statement. Without a consumption key with readings the account stays on its WEG key and is reported.
    const heizOhneVerbrauch = [];
    const posten = konten.flatMap((k) => {
      if (!k.heizkosten) return [zeile(k.bezeichnung, k, k.betrag_ct, k.weg_schluessel_id ?? meaKey)];
      const zArt = k.kategorie === 'bk05' ? 'warmwasser' : 'waerme';
      const vKey = get(`SELECT id FROM umlageschluessel WHERE objekt_id = ? AND typ = 'zaehler' AND zaehler_art IN (?, ?) ORDER BY id LIMIT 1`,
        objektId, zArt, zArt === 'waerme' ? 'heizkostenverteiler' : zArt)?.id;
      const vr = vKey ? rechner(vKey, segmente) : null;
      if (!vr || !(vr.gesamt > 0)) { heizOhneVerbrauch.push(k.bezeichnung); return [zeile(k.bezeichnung, k, k.betrag_ct, k.weg_schluessel_id ?? meaKey)]; }
      const verbrauch = Math.round(k.betrag_ct * o.verbrauchsanteil / 100);
      return [zeile(`${k.bezeichnung} – Grundkosten (${100 - o.verbrauchsanteil} %)`, k, k.betrag_ct - verbrauch, flaecheKey ?? k.weg_schluessel_id ?? meaKey, { heizung: true }),
        zeile(`${k.bezeichnung} – Verbrauchskosten (${o.verbrauchsanteil} %)`, k, verbrauch, vKey, { heizung: true, p35a: null })];
    });
    // Income of the community (interest outside the reserve account, dunning fees, other income) lowers the result by MEA.
    const bankRl = get(`SELECT id FROM konten WHERE objekt_id = ? AND klasse = 'geld' AND kategorie = 'ruecklage'`, objektId);
    const NICHT = "'hausgeld','ruecklage','sonderumlage','weg_ergebnis','miete','sonst','bk','bk_pauschale','hk','kaution','nk_ergebnis'";
    const einnahmen = all(`SELECT e.id, e.nr, e.bezeichnung, coalesce(sum(b.betrag_ct), 0) AS betrag_ct FROM buchungen b JOIN konten e ON e.id = b.haben_id
      WHERE e.objekt_id = ? AND e.klasse = 'einnahme' AND coalesce(e.kategorie, '') NOT IN (${NICHT}) AND b.datum BETWEEN ? AND ?
        ${bankRl ? 'AND b.soll_id <> ' + Number(bankRl.id) : ''} GROUP BY e.id ORDER BY e.nr`, objektId, von, bis).filter((x) => x.betrag_ct);
    if (einnahmen.length) {
      const r = rechner(meaKey, segmente);
      for (const x of einnahmen) posten.push({ label: `Einnahme: ${x.bezeichnung}`, konto: { id: x.id }, gesamt_ct: -x.betrag_ct, umlagefaehig: false, p35a: null,
        schluessel: r?.k?.bezeichnung ?? '–', einheit: r?.k?.einheit ?? '', gesamt_einheiten: r?.gesamt ?? 0, r, einnahme: true });
    }
    // Shared over all segments (also those without an owner), so the shares add up to each account's costs.
    const verteilt = posten.map((p) => anteileCt(p.r, p.gesamt_ct, segmente));
    const ergebnisse = segmente.filter((s) => s.vertrag).map((s) => {
      const i = segmente.indexOf(s);
      const anteile = verteilt.map((v) => ({ ct: v.ct[i], einheiten: v.w[i] }));
      const konto = bh.kontoVon('weg', s.vertrag.id);
      const [hgSoll, rlSoll, suSoll] = konto ? vorauszahlungen(konto.id, ['hausgeld', 'ruecklage', 'sonderumlage'], s.von, s.bis) : [0, 0, 0];
      const kosten = anteile.reduce((sum, a) => sum + a.ct, 0);
      const umlagefaehig = anteile.reduce((sum, a, i) => sum + (posten[i].umlagefaehig ? a.ct : 0), 0);
      // What the owner actually paid in the period and what is still open at its end (with the reserve part of it).
      const gezahlt = konto ? get(`SELECT coalesce(sum(b.betrag_ct), 0) AS s FROM buchungen b JOIN konten g ON g.id = b.soll_id WHERE b.haben_id = ? AND g.klasse = 'geld' AND b.datum BETWEEN ? AND ?`, konto.id, s.von, s.bis).s
        - get(`SELECT coalesce(sum(b.betrag_ct), 0) AS s FROM buchungen b JOIN konten g ON g.id = b.haben_id WHERE b.soll_id = ? AND g.klasse = 'geld' AND b.datum BETWEEN ? AND ?`, konto.id, s.von, s.bis).s : 0;
      const op = konto ? bh.offenePostenKonto(konto.id, s.bis) : null;
      const rlOffen = op ? op.offen.reduce((a, x) => { const rl = x.teile.filter((t) => t.kategorie === 'ruecklage').reduce((b, t) => b + t.betrag_ct, 0); return a + (x.soll_ct ? Math.round(x.offen_ct * rl / x.soll_ct) : 0); }, 0) : 0;
      const p35a = { dienstleistung: 0, handwerker: 0 };
      anteile.forEach((a, i) => { if (posten[i].p35a) p35a[posten[i].p35a] += p35aTeil(posten[i], a.ct); });
      return {
        segment: { von: s.von, bis: s.bis, tage: s.tage, einheit: s.einheit, vertrag: s.vertrag, konto_id: konto?.id ?? null },
        anteile, kosten_ct: kosten, umlagefaehig_ct: umlagefaehig, hausgeld_soll_ct: hgSoll, ruecklage_soll_ct: rlSoll, sonderumlage_ct: suSoll,
        gezahlt_ct: gezahlt, rueckstand_ct: op ? op.summe_ct : 0, ruecklage_ist_ct: rlSoll - rlOffen,
        // Abrechnungsspitze: costs minus the house-money advances and special levies due (reserve contributions are settled
        // separately); the costs a special levy pays are booked as ordinary costs, so the levy counts like an advance.
        ergebnis_ct: kosten - hgSoll - suSoll, p35a,
      };
    });
    const summe = posten.reduce((s, p) => s + p.gesamt_ct, 0);
    // Shares of units without an owner in (part of) the period are not charged to anyone.
    const ohne = segmente.filter((s) => !s.vertrag).map((s) => ({ einheit: s.einheit.bezeichnung, von: s.von, bis: s.bis }));
    // Fälligkeitstheorie (BGH V ZR 7/97 und st. Rspr.): the Abrechnungsspitze of a unit is owed in full by whoever owns it
    // on the day of the resolution (stichtag) – also when the unit changed hands during the year. The split per owner and
    // period above stays as information for the settlement between seller and buyer.
    const spitzen = [...new Set(ergebnisse.map((e) => e.segment.einheit.id))].map((eid) => {
      const teile = ergebnisse.filter((e) => e.segment.einheit.id === eid);
      const g = get(`SELECT g.id, ${PERSON_NAME} AS name FROM eigentum g JOIN personen p ON p.id = g.person_id
        WHERE g.einheit_id = ? AND g.beginn <= ? AND (g.ende IS NULL OR g.ende = '' OR g.ende >= ?) ORDER BY g.beginn DESC LIMIT 1`, eid, o.stichtag, o.stichtag);
      const schuldner = g ? { id: g.id, name: g.name } : { id: teile.at(-1).segment.vertrag.id, name: teile.at(-1).segment.vertrag.name };
      return { einheit: teile[0].segment.einheit, schuldner, konto_id: bh.kontoVon('weg', schuldner.id)?.id ?? null,
        ergebnis_ct: teile.reduce((s, e) => s + e.ergebnis_ct, 0), wechsel: teile.length > 1 || teile[0].segment.vertrag.id !== schuldner.id };
    });
    // Development of each bank account (opening, in, out, closing) – the check: opening + in − out = closing.
    const konten_entwicklung = all(`SELECT id, nr, bezeichnung FROM konten WHERE objekt_id = ? AND klasse = 'geld' ORDER BY nr`, objektId).map((k) => {
      const anfang = bh.saldoBis(k.id, vorTag(von)), ende = bh.saldoBis(k.id, bis);
      const ein = get('SELECT coalesce(sum(betrag_ct), 0) AS s FROM buchungen WHERE soll_id = ? AND datum BETWEEN ? AND ?', k.id, von, bis).s;
      const aus = get('SELECT coalesce(sum(betrag_ct), 0) AS s FROM buchungen WHERE haben_id = ? AND datum BETWEEN ? AND ?', k.id, von, bis).s;
      return { ...k, anfang_ct: anfang, ein_ct: ein, aus_ct: aus, ende_ct: ende, stimmt: anfang + ein - aus === ende };
    });
    const vj = (iso) => `${Number(iso.slice(0, 4)) - 1}${iso.slice(4)}`;
    const vorjahr = new Map(kostenImZeitraum(objektId, vj(von), vj(bis), 'AND k.aus_ruecklage = 0').map((k) => [k.id, k.betrag_ct]));
    const vergleich = konten.map((k) => ({ bezeichnung: k.bezeichnung, jetzt_ct: k.betrag_ct, vorjahr_ct: vorjahr.get(k.id) ?? 0 }))
      .filter((x) => x.vorjahr_ct > 0 && (x.jetzt_ct > x.vorjahr_ct * 1.25 || x.jetzt_ct < x.vorjahr_ct * 0.75) && Math.abs(x.jetzt_ct - x.vorjahr_ct) > 10000);
    return { typ: 'weg', objekt_id: objektId, von, bis, stichtag: o.stichtag, einnahmen, konten_entwicklung, vergleich, posten: posten.map(({ r, ...p }) => p), ergebnisse, spitzen, ohne_eigentuemer: ohne,
      heiz_ohne_verbrauch: heizOhneVerbrauch,
      nicht_verteilt_ct: summe - ergebnisse.reduce((s, e) => s + e.kosten_ct, 0),
      summe_ct: summe, ruecklage: ruecklagen(objektId, von, bis), vermoegen: vermoegen(objektId, bis) };
  }

  function ruecklagen(objektId, von, bis) {
    const summe = (sql, ...p) => get(sql, ...p).s ?? 0;
    const rlKonto = get(`SELECT id FROM konten WHERE objekt_id = ? AND klasse = 'ruecklage' AND coalesce(kategorie, '') <> 'vortrag' ORDER BY nr LIMIT 1`, objektId);
    const zufuehrungBis = (d) => summe(`SELECT sum(b.betrag_ct) AS s FROM buchungen b JOIN konten e ON e.id = b.haben_id
      WHERE e.objekt_id = ? AND e.kategorie = 'ruecklage' AND e.klasse = 'einnahme' AND b.datum <= ?`, objektId, d);
    const entnahmeBis = (d) => summe(`SELECT sum(b.betrag_ct) AS s FROM buchungen b JOIN konten k ON k.id = b.soll_id
      WHERE k.objekt_id = ? AND k.aus_ruecklage = 1 AND b.datum <= ?`, objektId, d) -
      summe(`SELECT sum(b.betrag_ct) AS s FROM buchungen b JOIN konten k ON k.id = b.haben_id
      WHERE k.objekt_id = ? AND k.aus_ruecklage = 1 AND b.datum <= ?`, objektId, d);
    // Opening balance: credit balance of the reserve account (e.g. from a takeover booking).
    const eroeffnungBis = (d) => (rlKonto ? -bh.saldoBis(rlKonto.id, d) : 0);
    const stand = (d) => eroeffnungBis(d) + zufuehrungBis(d) - entnahmeBis(d);
    const vorher = vorTag(von);
    const entnahmen = all(`SELECT b.datum, b.text, b.betrag_ct, k.bezeichnung FROM buchungen b JOIN konten k ON k.id = b.soll_id
      WHERE k.objekt_id = ? AND k.aus_ruecklage = 1 AND b.datum BETWEEN ? AND ? ORDER BY b.datum`, objektId, von, bis);
    const bankRl = get(`SELECT id FROM konten WHERE objekt_id = ? AND klasse = 'geld' AND kategorie = 'ruecklage'`, objektId);
    // Actual reserve (§ 28 Abs. 4 WEG, Vermögensbericht): the target minus the contributions owners have not paid yet, plus
    // the interest earned on the reserve account. Unpaid contributions: the reserve part of the open monthly charges.
    const zinsenBis = (d) => summe(`SELECT sum(b.betrag_ct) AS s FROM buchungen b JOIN konten e ON e.id = b.haben_id
      WHERE e.objekt_id = ? AND e.kategorie = 'zins' AND b.datum <= ?${bankRl ? ' AND b.soll_id = ' + Number(bankRl.id) : ''}`, objektId, d);
    const offenBis = (d) => all(`SELECT id FROM konten WHERE objekt_id = ? AND klasse = 'person' AND vertrag_typ = 'weg'`, objektId)
      .reduce((sum, k) => sum + bh.offenePostenKonto(k.id, d).offen.reduce((s2, x) => {
        const rl = x.teile.filter((t) => t.kategorie === 'ruecklage').reduce((s3, t) => s3 + t.betrag_ct, 0);
        return s2 + (x.soll_ct ? Math.round(x.offen_ct * rl / x.soll_ct) : 0);
      }, 0), 0);
    const ist = (d) => stand(d) - offenBis(d) + zinsenBis(d);
    // Interest shown is the interest of the reserve – the same as in the actual reserve (not that of the current account),
    // with that of earlier years on a line of its own: so the table adds up to the actual reserve (F-025).
    const zinsen = zinsenBis(bis) - zinsenBis(vorher);
    return {
      ist_anfang_ct: ist(vorher),
      ist_ende_ct: ist(bis),
      offen_zufuehrung_ct: offenBis(bis),
      anfang_ct: stand(vorher),
      zufuehrung_soll_ct: zufuehrungBis(bis) - zufuehrungBis(vorher),
      entnahmen_ct: entnahmeBis(bis) - entnahmeBis(vorher),
      eroeffnung_ct: eroeffnungBis(bis) - eroeffnungBis(vorher),
      zinsen_ct: zinsen,
      zinsen_vorher_ct: zinsenBis(vorher),
      ende_ct: stand(bis),
      entnahmen,
      bankkonto_ct: bankRl ? bh.saldoBis(bankRl.id, bis) : null,
    };
  }

  // Asset report (§ 28 Abs. 4 WEG): bank balances, reserve and receivables from owners at the reporting date.
  function vermoegen(objektId, stichtag) {
    const geld = all(`SELECT id, nr, bezeichnung FROM konten WHERE objekt_id = ? AND klasse = 'geld' ORDER BY nr`, objektId)
      .map((k) => ({ ...k, saldo_ct: bh.saldoBis(k.id, stichtag) }));
    const forderungen = all(`SELECT id, nr, bezeichnung FROM konten WHERE objekt_id = ? AND klasse = 'person' AND vertrag_typ = 'weg' ORDER BY nr`, objektId)
      .map((k) => ({ ...k, saldo_ct: bh.saldoBis(k.id, stichtag) })).filter((k) => k.saldo_ct !== 0);
    // Receivables by kind (house money, reserve, special levy, statement results, fees), from the open items.
    const NAMEN = { hausgeld: 'Hausgeld', ruecklage: 'Zuführung Rücklage', sonderumlage: 'Sonderumlagen', weg_ergebnis: 'Abrechnungsspitzen', mahngebuehr: 'Mahngebühren' };
    const nachArt = {};
    for (const k of forderungen) for (const x of bh.offenePostenKonto(k.id, stichtag).offen) {
      for (const t of x.teile) {
        const art = NAMEN[t.kategorie] ?? 'Sonstige';
        nachArt[art] = (nachArt[art] ?? 0) + (x.soll_ct ? Math.round(x.offen_ct * t.betrag_ct / x.soll_ct) : 0);
      }
    }
    // Liabilities: invoices received for the house and not yet booked.
    const verbindlichkeiten = all(`SELECT id, titel, absender, betrag_ct, datum FROM dokumente WHERE objekt_id = ? AND typ = 'Rechnung' AND buchung_id IS NULL
      AND status <> 'papierkorb' AND coalesce(datum, '') <= ? AND coalesce(betrag_ct, 0) > 0 ORDER BY datum`, objektId, stichtag);
    return { stichtag, geld, forderungen, forderungen_nach_art: Object.entries(nachArt).filter(([, v]) => v).map(([art, ct]) => ({ art, ct })), verbindlichkeiten };
  }

  // ---------- Budget plan (Wirtschaftsplan) ----------
  function wirtschaftsplanVorschlag(objektId, jahr) {
    const von = `${jahr - 1}-01-01`, bis = `${jahr - 1}-12-31`;
    return kostenImZeitraum(objektId, von, bis, 'AND k.aus_ruecklage = 0')
      .concat(all(`SELECT k.*, 0 AS betrag_ct FROM konten k WHERE k.objekt_id = ? AND k.klasse = 'kosten' AND k.aus_ruecklage = 0 AND k.inaktiv = 0`, objektId))
      .filter((k, i, arr) => arr.findIndex((x) => x.id === k.id) === i)
      .sort((a, b) => a.nr - b.nr)
      .map((k) => ({ konto_id: k.id, nr: k.nr, bezeichnung: k.bezeichnung, vorjahr_ct: k.betrag_ct, weg_schluessel_id: k.weg_schluessel_id }));
  }

  // Distributes planned costs and the reserve contribution to the current owners → monthly house money.
  // opt: einnahmen [{bezeichnung, betrag_ct, schluessel_id}] lower the advances; ausfall_prozent adds an item for house money
  // that will not come in; rundung (cents: 100, 500, 1000; 0 = to the cent) rounds the monthly amounts up.
  function wirtschaftsplanBerechnen(objektId, jahr, plan, ruecklageCt, ruecklageSchluesselId, opt = {}) {
    const von = `${jahr}-01-01`, bis = `${jahr}-12-31`;
    const segmente = abschnitte(objektId, 'weg', von, bis);
    const rechner = schluesselRechner(objektId, von, bis);
    const meaKey = get(`SELECT id FROM umlageschluessel WHERE objekt_id = ? AND typ = 'mea' ORDER BY id LIMIT 1`, objektId)?.id;
    // Plan per unit for the full year: every unit is treated as owned for 365 days.
    const einheiten = [...new Map(segmente.map((s) => [s.einheit.id, s])).values()].map((s) => ({ ...s, von, bis, tage: tage(von, bis) }));
    // A consumption key has no readings for the plan year yet: it uses last year's consumption, and the units' shares
    // by MEA if there is none either – costs on such a key would otherwise be planned for nobody.
    const vjVon = `${jahr - 1}-01-01`, vjBis = `${jahr - 1}-12-31`;
    const rechnerVorjahr = schluesselRechner(objektId, vjVon, vjBis);
    const vorjahr = einheiten.map((s) => ({ ...s, von: vjVon, bis: vjBis, tage: tage(vjVon, vjBis) }));
    const hinweise = [];
    const schluessel = (id) => {
      const r = rechner(id, einheiten);
      if (!r || r.gesamt || r.k.typ !== 'zaehler') return r;
      const vj = rechnerVorjahr(id, vorjahr);
      if (vj && vj.gesamt) {
        hinweise.push(`„${r.k.bezeichnung}“ nach dem Verbrauch ${jahr - 1} verteilt.`);
        const nachEinheit = new Map(vorjahr.map((s) => [s.einheit.id, vj.wert(s)]));
        return { k: r.k, gesamt: vj.gesamt, wert: (s) => nachEinheit.get(s.einheit.id) ?? 0 };
      }
      hinweise.push(`„${r.k.bezeichnung}“ hat noch keine Ablesungen – nach Miteigentumsanteilen verteilt.`);
      return meaKey ? rechner(meaKey, einheiten) : r;
    };
    const posten = plan.filter((p) => p.betrag_ct).map((p) => {
      const k = get('SELECT * FROM konten WHERE id = ?', p.konto_id);
      const r = schluessel(p.schluessel_id ?? k.weg_schluessel_id ?? meaKey);
      return { konto_id: k.id, label: k.bezeichnung, gesamt_ct: p.betrag_ct, schluessel: r?.k?.bezeichnung ?? '–', r };
    });
    const kostenSumme = posten.reduce((a, p) => a + p.gesamt_ct, 0);
    const ausfall = Number(opt.ausfall_prozent) > 0 ? Math.round(kostenSumme * Number(opt.ausfall_prozent) / 100) : 0;
    if (ausfall) { const r = schluessel(meaKey); posten.push({ konto_id: null, label: `Ansatz für Hausgeldausfälle (${String(opt.ausfall_prozent).replace('.', ',')} %)`, gesamt_ct: ausfall, schluessel: r?.k?.bezeichnung ?? '–', r }); }
    for (const e of opt.einnahmen ?? []) {
      if (!e.betrag_ct) continue;
      const r = schluessel(e.schluessel_id ?? meaKey);
      posten.push({ konto_id: null, label: `Einnahme: ${e.bezeichnung || 'Sonstige'}`, gesamt_ct: -Math.abs(e.betrag_ct), schluessel: r?.k?.bezeichnung ?? '–', r, einnahme: true });
    }
    for (const s of einheiten) if (!get(`SELECT 1 FROM eigentum WHERE einheit_id = ? AND beginn <= ? AND (ende IS NULL OR ende = '' OR ende >= ?)`, s.einheit.id, bis, von))
      hinweise.push(`${s.einheit.bezeichnung} hat im Planjahr keinen Eigentümer – ihr Anteil wird niemandem in Rechnung gestellt.`);
    const schritt = opt.rundung === 0 ? 1 : Number(opt.rundung) || 100;
    const rund = (ct) => Math.ceil(ct / schritt) * schritt;
    const rl = ruecklageCt ? schluessel(ruecklageSchluesselId ?? meaKey) : null;
    const verteilt = posten.map((p) => anteileCt(p.r, p.gesamt_ct, einheiten).ct);
    const rlVerteilt = anteileCt(rl, ruecklageCt, einheiten).ct;
    const zeilen = einheiten.map((s, i) => {
      const anteile = verteilt.map((v) => v[i]);
      const kosten = anteile.reduce((a, b) => a + b, 0);
      const rlAnteil = rlVerteilt[i];
      const eigentum = get(`SELECT g.*, ${PERSON_NAME} AS name FROM eigentum g JOIN personen p ON p.id = g.person_id
        WHERE g.einheit_id = ? AND g.beginn <= ? AND (g.ende IS NULL OR g.ende = '' OR g.ende >= ?) ORDER BY g.beginn DESC LIMIT 1`, s.einheit.id, bis, von);
      // The current monthly house money, to show the change and to apply only changes above a threshold.
      const aktuell = eigentum ? bh.betraege('weg', eigentum.id, von).hausgeld_ct ?? null : null;
      const monat = rund(Math.max(0, kosten) / 12) + rund(rlAnteil / 12);
      return {
        einheit: s.einheit, eigentum, anteile, einheiten_je_posten: posten.map((p) => (p.r ? p.r.wert(s) : 0)), kosten_ct: kosten, ruecklage_ct: rlAnteil,
        // Monthly amounts rounded up (step chosen), costs and reserve each on their own so both stay covered.
        monat_hausgeld_ct: monat, monat_ruecklage_ct: rund(rlAnteil / 12), aktuell_ct: aktuell,
      };
    });
    const rundungJahr = zeilen.reduce((a, z) => a + z.monat_hausgeld_ct * 12 - Math.max(0, z.kosten_ct) - z.ruecklage_ct, 0);
    if (rundungJahr > 0) hinweise.push(`Durch die Rundung der Monatsbeträge kommen im Jahr ${(rundungJahr / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' })} mehr herein als geplant; sie fließen über die Abrechnung zurück.`);
    return { jahr, posten: posten.map(({ r, ...p }) => ({ ...p, gesamt_einheiten: r?.gesamt ?? 0, einheit: r?.k?.einheit ?? '' })), ruecklage_ct: ruecklageCt, zeilen, hinweise: [...new Set(hinweise)],
      summe_ct: posten.reduce((s, p) => s + p.gesamt_ct, 0), optionen: { rundung: schritt, ausfall_prozent: Number(opt.ausfall_prozent) || 0 } };
  }

  return {
    nkAbrechnung,
    wegAbrechnung,
    ruecklagen,
    vermoegen,
    wirtschaftsplanVorschlag,
    wirtschaftsplanBerechnen,
    co2Vermieteranteil,

    // Applies new monthly amounts as dated changes on the contracts.
    anpassungenAnwenden: (typ, gueltigAb, grund, liste) => tx(() => {
      const st = db.prepare(`INSERT INTO anpassungen (vertrag_typ, vertrag_id, gueltig_ab, grund, bk_vz_ct, hk_vz_ct, hausgeld_ct, ruecklage_ct, kaltmiete_ct)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (vertrag_typ, vertrag_id, gueltig_ab) DO UPDATE SET grund = excluded.grund,
          bk_vz_ct = coalesce(excluded.bk_vz_ct, bk_vz_ct), hk_vz_ct = coalesce(excluded.hk_vz_ct, hk_vz_ct),
          hausgeld_ct = coalesce(excluded.hausgeld_ct, hausgeld_ct), ruecklage_ct = coalesce(excluded.ruecklage_ct, ruecklage_ct),
          kaltmiete_ct = coalesce(excluded.kaltmiete_ct, kaltmiete_ct)`);
      for (const a of liste) st.run(typ, a.vertrag_id, gueltigAb, grund, a.bk_vz_ct ?? null, a.hk_vz_ct ?? null,
        a.hausgeld_ct ?? null, a.ruecklage_ct ?? null, a.kaltmiete_ct ?? null);
      return liste.length;
    }),

    // Posts statement results to the contract accounts: arrears as a charge, credits as a credit note.
    abrechnungBuchen: (objektId, kategorie, datum, text, liste) => ergebnisseBuchen(objektId, kategorie, datum, text, liste).anzahl,
    ergebnisseBuchen,
    abrechnungBuchungen,
    abrechnungStorniert,

    // Special levy: a total amount split by key and charged to the current owners.
    // zweck 'massnahme' (pays costs, counts like an advance in the statement) or 'ruecklage' (a contribution to the reserve,
    // shown in its development, not in the Abrechnungsspitze). The key runs over all units: a unit without an owner on the
    // due date would leave its share unpaid, so the levy is refused until the owner is entered.
    sonderumlage: (objektId, { betrag_ct, schluessel_id, datum, text, zweck = 'massnahme' }) => tx(() => {
      const alle = abschnitte(objektId, 'weg', datum, datum, null, { tagesgenau: true });
      // The same levy (text, day, house) booked again – a second click or a second try – is asked about first (F-030).
      if (get(`SELECT 1 FROM buchungen WHERE objekt_id = ? AND art = 'soll' AND datum = ? AND text = ? AND storno_von IS NULL
          AND NOT EXISTS (SELECT 1 FROM buchungen x WHERE x.storno_von = buchungen.id) LIMIT 1`, objektId, datum, text))
        rueckfrage(`Eine Sonderumlage „${text}“ vom ${datum.split('-').reverse().join('.')} ist schon gebucht. Trotzdem noch einmal auf alle Eigentümer buchen?`);
      const ohneEigentuemer = alle.filter((s) => !s.vertrag).map((s) => s.einheit.bezeichnung);
      if (ohneEigentuemer.length) throw new Error(`Am ${datum.split('-').reverse().join('.')} ohne Eigentümer: ${ohneEigentuemer.join(', ')}. Bitte zuerst unter „Eigentümer“ ergänzen – sonst bliebe ihr Anteil unbezahlt.`);
      const segmente = alle;
      const r = schluesselRechner(objektId, datum, datum)(schluessel_id, segmente);
      if (!r || !r.gesamt) throw new Error('Der Schlüssel hat keine Werte.');
      const ertrag = get(`SELECT id FROM konten WHERE objekt_id = ? AND klasse = 'einnahme' AND kategorie = ? ORDER BY nr LIMIT 1`, objektId, zweck === 'ruecklage' ? 'ruecklage' : 'sonderumlage');
      if (!ertrag) throw new Error(zweck === 'ruecklage' ? 'Das Einnahmenkonto „Zuführung Rücklage“ fehlt im Kontenplan.' : 'Das Einnahmenkonto „Sonderumlage“ fehlt im Kontenplan.');
      const st = db.prepare(`INSERT INTO buchungen (objekt_id, datum, text, betrag_ct, soll_id, haben_id, art) VALUES (?, ?, ?, ?, ?, ?, 'soll')`);
      const out = [];
      const { ct: anteile } = anteileCt(r, betrag_ct, segmente);
      for (const [i, s] of segmente.entries()) {
        const konto = bh.kontoVon('weg', s.vertrag.id);
        const ct = anteile[i];
        if (konto && ct > 0) {
          st.run(objektId, datum, text, ct, konto.id, ertrag.id);
          out.push({ name: s.vertrag.name, einheit: s.einheit.bezeichnung, betrag_ct: ct });
        }
      }
      return out;
    }),

    nkPruefung,
    vorauszahlungenOffen,
    rechtzeitigesErgebnis,
    abrechnungen: (objektId, typ) => all(`SELECT id, objekt_id, typ, von, bis, titel, erstellt, gebucht, buchungen, ersetzt_id,
        (SELECT n.id FROM abrechnungen n WHERE n.ersetzt_id = a.id AND n.gebucht = 1 LIMIT 1) AS ersetzt_durch,
        (SELECT count(*) FROM abrechnungsbriefe b WHERE b.abrechnung_id = a.id) AS briefe, a.beschluss_id,
        (SELECT 'Nr. ' || b.nr || ' vom ' || strftime('%d.%m.%Y', b.datum) FROM beschluesse b WHERE b.id = a.beschluss_id AND b.ergebnis = 'angenommen' AND b.status <> 'aufgehoben') AS beschluss, (SELECT count(*) FROM abrechnungsbriefe b WHERE b.abrechnung_id = a.id AND b.zugang_am IS NOT NULL) AS zugegangen
      FROM abrechnungen a WHERE objekt_id = ?1 AND (?2 IS NULL OR typ = ?2) ORDER BY erstellt DESC, id DESC`, objektId, typ ?? null)
      .map(({ buchungen, ...a }) => ({ ...a, storniert: abrechnungStorniert({ ...a, buchungen }) ? 1 : 0 })),
    abrechnungLaden: (abrechnungId) => {
      const a = get('SELECT * FROM abrechnungen WHERE id = ?', abrechnungId);
      return a ? { ...a, daten: JSON.parse(a.daten) } : null;
    },
    abrechnungSpeichern: (objektId, typ, von, bis, titel, daten) =>
      Number(db.prepare('INSERT INTO abrechnungen (objekt_id, typ, von, bis, titel, daten) VALUES (?, ?, ?, ?, ?, ?)')
        .run(objektId, typ, von, bis, titel, JSON.stringify(daten)).lastInsertRowid),
    abrechnungGebucht: (abrechnungId) => db.prepare('UPDATE abrechnungen SET gebucht = 1 WHERE id = ?').run(abrechnungId),
  };
};

function vorTag(iso) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
function nachTag(iso) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
