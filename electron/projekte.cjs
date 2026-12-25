const wegStand = require('./wegjahr.cjs').stand;
const ortszeit = require('./zeit.cjs');
const { KW, objektSql, zeileSql } = require('./welt.cjs');
// Projects: schedule (Gantt), quotes, orders and invoices with budget control. A project can stand alone
// or be linked to an object, in which case its invoices are booked in that object's ledger.
const { GILT } = require('./zahlweg.cjs');
const { nkOhneZugang } = require('./buchhaltung.cjs');
module.exports = function projekte({ db, all, get, tx, bh, wl }) {
  const summen = (projektId) => {
    const s = (art, extra = '') => get(`SELECT coalesce(sum(betrag_ct), 0) AS s FROM projektposten WHERE projekt_id = ? AND art = ? ${extra}`, projektId, art).s;
    return {
      angebote_ct: s('angebot'),
      auftraege_ct: s('auftrag', "AND status <> 'storniert'"),
      rechnungen_ct: s('rechnung'),
      bezahlt_ct: s('rechnung', "AND (status = 'bezahlt' OR buchung_id IS NOT NULL)"),
      sonstiges_ct: s('sonstiges'),
    };
  };

  // Expected final cost: invoiced so far plus the not yet invoiced part of each order.
  const prognose = (projektId, sm) => {
    const offeneAuftraege = all(`SELECT a.betrag_ct,
        (SELECT coalesce(sum(r.betrag_ct), 0) FROM projektposten r WHERE r.projekt_id = a.projekt_id AND r.art = 'rechnung'
          AND (r.firma = a.firma OR (r.aufgabe_id IS NOT NULL AND r.aufgabe_id = a.aufgabe_id))) AS berechnet
      FROM projektposten a WHERE a.projekt_id = ? AND a.art = 'auftrag' AND a.status <> 'storniert'`, projektId);
    return sm.rechnungen_ct + sm.sonstiges_ct + offeneAuftraege.reduce((x, a) => x + Math.max(0, a.betrag_ct - a.berechnet), 0);
  };

  function projektListe() {
    return all(`SELECT p.*, o.bezeichnung AS objekt, o.art AS objekt_art, e.bezeichnung AS einheit,
        (SELECT min(beginn) FROM projektaufgaben a WHERE a.projekt_id = p.id) AS plan_beginn,
        (SELECT max(ende) FROM projektaufgaben a WHERE a.projekt_id = p.id) AS plan_ende,
        (SELECT round(avg(fortschritt)) FROM projektaufgaben a WHERE a.projekt_id = p.id) AS fortschritt,
        (SELECT count(*) FROM projektaufgaben a WHERE a.projekt_id = p.id) AS aufgaben
      FROM projekte p LEFT JOIN objekte o ON o.id = p.objekt_id LEFT JOIN einheiten e ON e.id = p.einheit_id
      WHERE (${KW} IS NULL OR p.bereich = ${KW})
      ORDER BY p.status = 'abgeschlossen', p.status = 'planung', coalesce(p.beginn, p.erstellt) DESC`)
      .map((p) => { const sm = summen(p.id); return { ...p, ...sm, prognose_ct: prognose(p.id, sm) }; });
  }

  // Shopping list – of one project, or of all (projektId null: every open purchase, bought ones of the last 30 days):
  // tasks of the category „Einkauf“, open ones first by shop, the ones in the cart at the end of their shop.
  const einkaeufe = (projektId) => all(`SELECT v.*, a.titel AS schritt, a.beginn AS schritt_beginn, pr.titel AS projekt, o.bezeichnung AS objekt,
      e.bezeichnung AS einheit, e.nr AS einheit_nr,
      (SELECT d.datei FROM dokumente d WHERE d.vorgang_id = v.id AND d.status <> 'papierkorb' AND (lower(d.datei) GLOB '*.jp*g' OR lower(d.datei) GLOB '*.png' OR lower(d.datei) GLOB '*.webp') ORDER BY d.id LIMIT 1) AS foto,
      (SELECT count(*) FROM dokumente d WHERE d.vorgang_id = v.id AND d.status <> 'papierkorb') AS fotos,
      (SELECT x.preis_ct FROM vorgaenge x WHERE x.kategorie = 'Einkauf' AND x.status = 'erledigt' AND x.id <> v.id AND x.preis_ct IS NOT NULL
        AND lower(trim(x.titel)) = lower(trim(v.titel)) ORDER BY x.id DESC LIMIT 1) AS zuletzt_ct,
      (SELECT x.menge FROM vorgaenge x WHERE x.kategorie = 'Einkauf' AND x.status = 'erledigt' AND x.id <> v.id AND x.preis_ct IS NOT NULL
        AND lower(trim(x.titel)) = lower(trim(v.titel)) ORDER BY x.id DESC LIMIT 1) AS zuletzt_menge
    FROM vorgaenge v LEFT JOIN projektaufgaben a ON a.id = v.projektaufgabe_id LEFT JOIN projekte pr ON pr.id = v.projekt_id LEFT JOIN objekte o ON o.id = v.objekt_id
      LEFT JOIN einheiten e ON e.id = v.einheit_id
    WHERE v.kategorie = 'Einkauf' AND (?1 IS NULL OR v.projekt_id = ?1) AND ${zeileSql('v')}
      AND (?1 IS NOT NULL OR v.status <> 'erledigt' OR coalesce(v.geaendert_am, v.erstellt) >= ?2)
    ORDER BY v.status = 'erledigt', coalesce(v.laden, '~'), v.im_wagen, coalesce(a.beginn, '9999'), v.id`,
  projektId ?? null, ortszeit.inTagen(-30));

  // The shop an article was last bought in or written down for („Silikon“ → Bauhaus), the way a grocery list remembers.
  const ladenFuer = (titel) => get(`SELECT laden FROM vorgaenge WHERE kategorie = 'Einkauf' AND laden IS NOT NULL AND lower(trim(titel)) = lower(trim(?))
    ORDER BY status = 'erledigt' DESC, id DESC LIMIT 1`, titel)?.laden ?? null;

  // Shops known from all purchases, the most used first – to choose with one tap.
  const einkaufLaeden = () => all(`SELECT laden, count(*) AS n FROM vorgaenge WHERE kategorie = 'Einkauf' AND laden IS NOT NULL AND trim(laden) <> ''
    GROUP BY lower(laden) ORDER BY n DESC, max(id) DESC LIMIT 12`).map((x) => x.laden);

  // Shares of one receipt for the projects whose articles are on it (and for the articles of no project, which nobody
  // books): by the articles' prices, by their number without any prices; the cents left over by rounding go to the last
  // share, so the shares add up to the receipt exactly.
  function aufteilen(summe, gruppen) {
    const preise = gruppen.reduce((x, g) => x + g.preis, 0);
    const basis = preise ? gruppen.map((g) => g.preis) : gruppen.map((g) => g.artikel.length);
    const gesamt = basis.reduce((x, y) => x + y, 0);
    const anteile = gruppen.map((g, i) => Math.round(summe * basis[i] / gesamt));
    anteile[anteile.length - 1] += summe - anteile.reduce((x, y) => x + y, 0);
    return anteile;
  }

  // Paid at the till: every article bought gets its price (as typed, else its estimate) and is done; the receipt – one
  // amount and one photo for everything – becomes one paid invoice per project („Kosten & Budget“). Articles for a unit
  // (no project): the receipt photo is filed with the unit and goes to the inbox as an invoice with the unit's share, to
  // be booked there (repairs of that unit). Articles of neither are only marked done.
  const einkaufAbschliessen = ({ ids = [], betrag_ct = null, dokument_id = null, datum = null, preise = {} } = {}) => tx(() => {
    const liste = [...new Set(ids.map(Number))].map((id) => get(`SELECT * FROM vorgaenge WHERE id = ? AND kategorie = 'Einkauf'`, id)).filter(Boolean);
    if (!liste.length) throw new Error('Diese Einkäufe gibt es nicht mehr.');
    // One receipt belongs to one world: a cart with articles of both is paid in two goes.
    for (const v of liste) wl.zugriff('vorgang', v.id);
    wl.gleich(...liste.map((v) => ['vorgang', v.id]), ['dokument', dokument_id]);
    const tag = datum || ortszeit.heute();
    // Paid is only what was typed (the total, else the articles' prices); an estimate alone books nothing.
    let bezahlt = 0;
    for (const v of liste) {
      const p = preise?.[v.id] ?? preise?.[String(v.id)];
      if (p != null && p !== '') { v.preis_ct = Math.round(Number(p)); bezahlt += v.preis_ct; }
      db.prepare(`UPDATE vorgaenge SET status = 'erledigt', im_wagen = 0, preis_ct = ? WHERE id = ?`).run(v.preis_ct ?? null, v.id);
      if (v.status !== 'erledigt') db.prepare(`INSERT INTO vorgangseintraege (vorgang_id, datum, art, text) VALUES (?, ?, 'status', ?)`).run(v.id, tag, 'Gekauft');
    }
    const summe = betrag_ct != null && betrag_ct !== '' ? Math.round(Number(betrag_ct)) : bezahlt;
    const gruppen = [];
    for (const v of liste) {
      // A project wins over a unit (older tasks may have both); the rest share one group.
      const einheit = v.projekt_id ? null : v.einheit_id ?? null;
      let g = gruppen.find((x) => x.projekt_id === (v.projekt_id ?? null) && x.einheit_id === einheit);
      if (!g) gruppen.push(g = { projekt_id: v.projekt_id ?? null, einheit_id: einheit, artikel: [], preis: 0 });
      g.artikel.push(v);
      g.preis += v.preis_ct ?? 0;
    }
    const posten = [];
    const projekte = gruppen.filter((g) => g.projekt_id);
    const einheiten = gruppen.filter((g) => g.einheit_id);
    const anteile = gruppen.length && summe ? aufteilen(summe, gruppen) : gruppen.map(() => 0);
    if (projekte.length && (summe || dokument_id)) {
      gruppen.forEach((g, i) => {
        if (!g.projekt_id) return;
        const laeden = [...new Set(g.artikel.map((v) => v.laden).filter(Boolean))];
        const schritte = [...new Set(g.artikel.map((v) => v.projektaufgabe_id))];
        const namen = g.artikel.map((v) => `${v.menge ? `${v.menge} ` : ''}${v.titel}`).join(', ');
        posten.push(Number(db.prepare(`INSERT INTO projektposten (projekt_id, art, datum, firma, titel, betrag_ct, status, bezahlt_am, aufgabe_id, dokument_id, notiz)
          VALUES (?, 'rechnung', ?, ?, ?, ?, 'bezahlt', ?, ?, ?, ?)`).run(g.projekt_id, tag, laeden.length === 1 ? laeden[0] : null,
          `Einkauf${laeden.length === 1 ? ` ${laeden[0]}` : ''}: ${namen}`.slice(0, 200), anteile[i], tag, schritte.length === 1 ? schritte[0] ?? null : null,
          dokument_id ?? null, gruppen.length > 1 ? 'aus der Einkaufsliste – Anteil an einem gemeinsamen Kassenbon' : 'aus der Einkaufsliste').lastInsertRowid));
      });
    }
    if (dokument_id) db.prepare('UPDATE dokumente SET projekt_id = coalesce(projekt_id, ?), vorgang_id = coalesce(vorgang_id, ?) WHERE id = ?')
      .run(projekte[0]?.projekt_id ?? null, liste[0].id, dokument_id);
    // The units' share: the receipt goes to the inbox with it, filed with the unit (one unit: its id, several: the house).
    const einheitAnteil = einheiten.reduce((x, g) => x + anteile[gruppen.indexOf(g)], 0);
    if (dokument_id && einheiten.length) {
      const e = get('SELECT id, objekt_id, bezeichnung FROM einheiten WHERE id = ?', einheiten[0].einheit_id);
      const namen = einheiten.map((g) => get('SELECT bezeichnung FROM einheiten WHERE id = ?', g.einheit_id)?.bezeichnung).filter(Boolean);
      db.prepare(`UPDATE dokumente SET status = 'postfach', typ = 'Rechnung', einheit_id = coalesce(einheit_id, ?), objekt_id = coalesce(objekt_id, ?),
          betrag_ct = ?, notiz = ? WHERE id = ?`)
        .run(einheiten.length === 1 ? e?.id ?? null : null, e?.objekt_id ?? null, einheitAnteil || null,
          `Einkauf für ${namen.join(', ')}${einheitAnteil ? ` – Anteil ${(einheitAnteil / 100).toFixed(2).replace('.', ',')} €` : ''}${projekte.length ? '; der Projektanteil steht schon unter „Kosten & Budget“' : ''}. Bitte als Instandhaltung buchen.`,
          dokument_id);
    }
    return { posten, summe_ct: summe, einheit_ct: einheitAnteil, ins_postfach: !!(dokument_id && einheiten.length) };
  });

  // Quotes to compare (E-24): those for the same step; without a step, those with the same title – so the scaffold never
  // stands against the roof. All of a group, the cheapest first, with what each costs more than that.
  const angebotGruppe = (x) => (x.aufgabe_id ? `schritt:${x.aufgabe_id}` : `titel:${String(x.titel).trim().toLocaleLowerCase('de')}`);
  function angebotsvergleich(projektId) {
    const gruppen = new Map();
    for (const x of all(`SELECT pp.*, a.titel AS schritt, d.datei FROM projektposten pp LEFT JOIN projektaufgaben a ON a.id = pp.aufgabe_id
        LEFT JOIN dokumente d ON d.id = pp.dokument_id WHERE pp.projekt_id = ? AND pp.art = 'angebot' ORDER BY pp.id`, projektId)) {
      const k = angebotGruppe(x);
      if (!gruppen.has(k)) gruppen.set(k, { schluessel: k, titel: x.schritt ?? x.titel.trim(), angebote: [] });
      gruppen.get(k).angebote.push(x);
    }
    return [...gruppen.values()].map((g) => {
      const min = Math.min(...g.angebote.map((x) => x.betrag_ct));
      const angebote = g.angebote.sort((a, b) => a.betrag_ct - b.betrag_ct || a.id - b.id)
        .map((x) => ({ ...x, abstand_ct: x.betrag_ct - min, abstand_prozent: min > 0 ? Math.round((x.betrag_ct - min) / min * 1000) / 10 : 0 }));
      return { ...g, angebote, angenommen: angebote.some((x) => x.status === 'angenommen') };
    });
  }

  return {
    projektListe,
    // Accepting a quote makes the order with the same details (and the same document) and turns the open others of its
    // group down. Returns the order's id.
    angebotAnnehmen: (id, datum = ortszeit.heute()) => tx(() => {
      const x = get('SELECT * FROM projektposten WHERE id = ?', id);
      if (x?.art !== 'angebot') throw new Error('Das ist kein Angebot (mehr).');
      wl.zugriff('projekt', x.projekt_id);
      const gruppe = angebotsvergleich(x.projekt_id).find((g) => g.schluessel === angebotGruppe(x));
      if (gruppe.angenommen) throw new Error(`Für „${gruppe.titel}“ ist schon ein Angebot angenommen. Ändere zuerst dessen Status und den Auftrag.`);
      const auftrag = Number(db.prepare(`INSERT INTO projektposten (projekt_id, art, datum, firma, person_id, titel, betrag_ct, status, aufgabe_id, dokument_id, notiz)
        VALUES (?, 'auftrag', ?, ?, ?, ?, ?, 'offen', ?, ?, ?)`).run(x.projekt_id, datum, x.firma, x.person_id, x.titel, x.betrag_ct, x.aufgabe_id, x.dokument_id, x.notiz).lastInsertRowid);
      const setzen = db.prepare('UPDATE projektposten SET status = ? WHERE id = ?');
      for (const y of gruppe.angebote) if (y.id === x.id) setzen.run('angenommen', y.id); else if (y.status === 'offen') setzen.run('abgelehnt', y.id);
      return auftrag;
    }),
    einkaufsliste: (projektId = null) => {
      const liste = einkaeufe(projektId);
      const offen = liste.filter((v) => v.status !== 'erledigt');
      return { liste, offen: offen.length, offen_geschaetzt_ct: offen.reduce((s, v) => s + (v.preis_ct ?? 0), 0), laeden: einkaufLaeden() };
    },
    einkaufLaeden,
    // Articles bought before and not on the list now, the most frequent first: added again with one tap, with their
    // shop, quantity and last price.
    einkaufVorschlaege: (projektId = null, anzahl = 10) => all(`SELECT v.titel, v.menge, v.laden, v.preis_ct, h.n, h.zuletzt FROM vorgaenge v
      JOIN (SELECT lower(trim(titel)) AS k, max(id) AS id, count(*) AS n, max(coalesce(geaendert_am, erstellt)) AS zuletzt FROM vorgaenge
        WHERE kategorie = 'Einkauf' AND status = 'erledigt' GROUP BY lower(trim(titel))) h ON h.id = v.id
      WHERE ${zeileSql('v')} AND NOT EXISTS (SELECT 1 FROM vorgaenge o WHERE o.kategorie = 'Einkauf' AND o.status <> 'erledigt' AND lower(trim(o.titel)) = h.k
        AND (?1 IS NULL OR o.projekt_id = ?1))
      ORDER BY h.n DESC, h.zuletzt DESC LIMIT ?2`, projektId ?? null, anzahl),
    // Quick entry: „3 Sack Fliesenkleber“ – a leading quantity with its unit is split off; without a shop, the one the
    // article was bought in last time.
    // einheit_id: for a unit instead of a project (the house comes with it).
    einkaufNeu: (projektId, { titel, menge = null, laden = null, preis_ct = null, projektaufgabe_id = null, objekt_id = null, einheit_id = null }) => {
      let t = String(titel ?? '').trim(), m = menge;
      if (!t) throw new Error('Was soll gekauft werden?');
      const z = !m && t.match(/^(\d+(?:[.,]\d+)?\s*(?:x|×|stk\.?|stück|sack|säcke|eimer|rollen?|pakete?|kartons?|dosen?|tuben?|kartuschen?|m²|m2|qm|m|l|liter|kg|g)?)\s+(.+)$/i);
      if (z) { m = z[1].trim(); t = z[2].trim(); }
      const teile = [['projekt', projektId], ['einheit', einheit_id], ['objekt', objekt_id], ['projektaufgabe', projektaufgabe_id]];
      for (const [art, id] of teile) wl.zugriff(art, id);
      wl.gleich(...teile);
      const p = projektId ? get('SELECT objekt_id FROM projekte WHERE id = ?', projektId) : null;
      const e = !projektId && einheit_id ? get('SELECT id, objekt_id FROM einheiten WHERE id = ?', einheit_id) : null;
      return Number(db.prepare(`INSERT INTO vorgaenge (objekt_id, projekt_id, einheit_id, titel, kategorie, status, prioritaet, menge, laden, preis_ct, projektaufgabe_id, faellig)
        VALUES (?, ?, ?, ?, 'Einkauf', 'offen', 2, ?, ?, ?, ?, (SELECT date(beginn, '-1 day') FROM projektaufgaben WHERE id = ?))`)
        .run(objekt_id ?? p?.objekt_id ?? e?.objekt_id ?? null, projektId ?? null, e?.id ?? null, t.slice(0, 200), m || null, (laden || ladenFuer(t)) ?? null, preis_ct ?? null,
          projektaufgabe_id ?? null, projektaufgabe_id ?? null).lastInsertRowid);
    },
    // Ticked off in the shop: in the cart (or out again) – paid later for the whole cart with einkaufAbschliessen.
    einkaufWagen: (id, an = true) => {
      wl.zugriff('vorgang', id);
      const r = db.prepare(`UPDATE vorgaenge SET im_wagen = ? WHERE id = ? AND kategorie = 'Einkauf' AND status <> 'erledigt'`).run(an ? 1 : 0, id);
      return r.changes > 0;
    },
    einkaufAbschliessen,
    // One article bought (from the board or an older device): the same as a receipt for this article alone.
    einkaufGekauft: (id, { betrag_ct = null, dokument_id = null, datum = null } = {}) => {
      const r = einkaufAbschliessen({ ids: [id], betrag_ct, dokument_id, datum });
      return { posten: r.posten[0] ?? null };
    },
    // Steps of the schedule that start within `tage` days while material for them is still to buy.
    materialFehlt: (projektId, tage = 3) => wl.zugriff('projekt', projektId) ?? all(`SELECT a.id, a.titel, a.beginn, count(v.id) AS offen FROM projektaufgaben a
      JOIN vorgaenge v ON v.projektaufgabe_id = a.id AND v.kategorie = 'Einkauf' AND v.status <> 'erledigt'
      WHERE a.projekt_id = ? AND a.beginn <= date(?, '+' || ? || ' days') AND a.fortschritt < 100
      GROUP BY a.id ORDER BY a.beginn`, projektId, ortszeit.heute(), String(tage)),
    projekt: (id) => {
      wl.zugriff('projekt', id);
      const p = projektListe().find((x) => x.id === id);
      if (!p) return null;
      return {
        ...p,
        aufgaben: all('SELECT * FROM projektaufgaben WHERE projekt_id = ? ORDER BY sort, beginn, id', id),
        posten: all(`SELECT pp.*, d.datei, d.titel AS dokument FROM projektposten pp LEFT JOIN dokumente d ON d.id = pp.dokument_id
          WHERE pp.projekt_id = ? ORDER BY coalesce(pp.datum, '') DESC, pp.id DESC`, id),
        angebotsvergleich: angebotsvergleich(id),
      };
    },

    // Moves a project to the other world (sorted wrongly). One linked to a house follows the house's world (a mixed house:
    // either). Its documents, cases and appointments go with it.
    projektWelt: (id, welt) => tx(() => {
      if (!['privat', 'weg'].includes(welt)) throw new Error('Unbekannte Welt.');
      wl.zugriff('projekt', id);
      const p = get('SELECT objekt_id FROM projekte WHERE id = ?', id);
      if (!p) throw new Error('Dieses Projekt gibt es nicht (mehr).');
      const w = wl.von('objekt', p.objekt_id);
      if (w && w !== 'beide' && w !== welt) throw new Error('Das Projekt gehört zu einem Haus; seine Welt folgt aus dem Haus.');
      db.prepare('UPDATE projekte SET bereich = ? WHERE id = ?').run(welt, id);
    }),

    // Moves a task and every task that follows it (directly or indirectly) by the same number of days.
    aufgabeVerschieben: (id, tage) => tx(() => {
      wl.zugriff('projektaufgabe', id);
      const verschiebe = (aid, gesehen = new Set()) => {
        if (gesehen.has(aid)) return;
        gesehen.add(aid);
        db.prepare(`UPDATE projektaufgaben SET beginn = date(beginn, ? || ' days'), ende = date(ende, ? || ' days') WHERE id = ?`).run(String(tage), String(tage), aid);
        for (const n of all('SELECT id FROM projektaufgaben WHERE nach_id = ?', aid)) verschiebe(n.id, gesehen);
      };
      verschiebe(id);
    }),

    // Books a project invoice in the linked object's ledger (expense account against bank) and marks it paid.
    projektRechnungBuchen: (postenId, geldKontoId, datum) => tx(() => {
      const r = get('SELECT pp.*, p.objekt_id, p.kosten_konto_id, p.titel AS projekt FROM projektposten pp JOIN projekte p ON p.id = pp.projekt_id WHERE pp.id = ?', postenId);
      if (!r.objekt_id) throw new Error('Das Projekt ist keinem Objekt zugeordnet – die Rechnung wird nur im Projekt geführt.');
      if (!r.kosten_konto_id) throw new Error('Im Projekt ist kein Kostenkonto für die Buchung hinterlegt.');
      if (r.buchung_id || get(`SELECT 1 FROM dokumente WHERE id = ? AND betrag_ct = ? AND ${GILT('buchung_id')}`, r.dokument_id, r.betrag_ct)) throw new Error('Diese Rechnung ist bereits gebucht.');
      wl.zugriff('projekt', r.projekt_id);
      // Both accounts must be the linked house's (that house lies in the project's world).
      const geld = geldKontoId ?? get(`SELECT id FROM konten WHERE objekt_id = ? AND klasse = 'geld' ORDER BY nr LIMIT 1`, r.objekt_id)?.id;
      for (const k of [geld, r.kosten_konto_id]) if (!get('SELECT 1 AS x FROM konten WHERE id = ? AND objekt_id = ?', k, r.objekt_id)) throw new Error('Das Konto gehört nicht zum Haus des Projekts.');
      wl.gleich(['projekt', r.projekt_id], ['objekt', r.objekt_id]);
      const id = bh.buchenIntern({ objekt_id: r.objekt_id, datum: datum ?? r.datum, text: `${r.projekt}: ${r.firma ?? ''} ${r.titel}`.slice(0, 120),
        positionen: [{ soll_id: r.kosten_konto_id, haben_id: geld, betrag_ct: r.betrag_ct }] });
      bh.rechnungGebucht(id, datum ?? r.datum, { projektposten_id: postenId });
      return id;
    }),

    // Administrative year plan derived from the data: statement periods, deadlines, meetings, budget plans.
    jahresplan: (jahr) => {
      const zeilen = [];
      const t = ortszeit.heute();
      for (const o of all(`SELECT * FROM objekte o WHERE ${objektSql('o.id')} ORDER BY bezeichnung`)) {
        const fertig = (typ, j) => !!get('SELECT 1 FROM abrechnungen WHERE objekt_id = ? AND typ = ? AND substr(von, 1, 4) = ?', o.id, typ, String(j));
        const beschlossen = (typ, j) => ['beschlossen', 'gebucht'].includes(wegStand(get, o.id, typ, j));
        if (o.art !== 'weg') zeilen.push({ gruppe: o.bezeichnung, titel: `Betriebskostenabrechnung ${jahr - 1}`, beginn: `${jahr}-01-01`, ende: `${jahr}-12-31`, erledigt: fertig('nk', jahr - 1) && !nkOhneZugang(all, o.id).some((a) => a.von.startsWith(String(jahr - 1))), art: 'frist' });
        if (o.art !== 'miete') {
          zeilen.push({ gruppe: o.bezeichnung, titel: `Jahresabrechnung ${jahr - 1}`, beginn: `${jahr}-01-15`, ende: `${jahr}-06-30`, erledigt: beschlossen('weg', jahr - 1), art: 'frist' });
          zeilen.push({ gruppe: o.bezeichnung, titel: `Wirtschaftsplan ${jahr + 1}`, beginn: `${jahr}-09-01`, ende: `${jahr}-12-15`, erledigt: beschlossen('wipl', jahr + 1), art: 'frist' });
          for (const v of all(`SELECT * FROM versammlungen WHERE objekt_id = ? AND substr(datum, 1, 4) = ?`, o.id, String(jahr))) {
            zeilen.push({ gruppe: o.bezeichnung, titel: 'Einladung (3 Wochen Frist)', beginn: shift(v.datum, -35), ende: shift(v.datum, -21), erledigt: !!v.einladung_am, art: 'frist' });
            zeilen.push({ gruppe: o.bezeichnung, titel: 'Eigentümerversammlung', beginn: v.datum, ende: v.datum, erledigt: v.datum < t, art: 'termin' });
          }
        }
        for (const m of all(`SELECT m.ende, e.bezeichnung FROM mietverhaeltnisse m JOIN einheiten e ON e.id = m.einheit_id WHERE e.objekt_id = ? AND substr(m.ende, 1, 4) = ?`, o.id, String(jahr))) {
          zeilen.push({ gruppe: o.bezeichnung, titel: `Mietende ${m.bezeichnung}`, beginn: m.ende, ende: m.ende, erledigt: m.ende < t, art: 'termin' });
        }
      }
      for (const p of all(`SELECT * FROM projekte WHERE status <> 'abgeschlossen' AND (${KW} IS NULL OR bereich = ${KW})`)) {
        const b = get('SELECT min(beginn) AS b, max(ende) AS e FROM projektaufgaben WHERE projekt_id = ?', p.id);
        if (b.b) zeilen.push({ gruppe: 'Projekte', titel: p.titel, beginn: b.b, ende: b.e, erledigt: false, art: 'projekt', projekt_id: p.id });
      }
      return zeilen;
    },
  };
};

function shift(iso, tage) {
  return new Date(Date.parse(iso) + tage * 864e5).toISOString().slice(0, 10);
}
