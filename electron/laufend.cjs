// Running work for the cockpit (E-31): what the user has to do next, what waits for somebody else, and what Mietshaus did by
// itself. Every line is the next step of a flow, taken from the flow itself – nothing is stored here and nothing is ticked.
const ortszeit = require('./zeit.cjs');
const { nkOhneZugang } = require('./buchhaltung.cjs');
const { objektSql, zeileSql } = require('./welt.cjs');

const tageSeit = (seit) => (seit ? Math.max(0, Math.round((Date.parse(ortszeit.heute()) - Date.parse(seit)) / 864e5)) : null);
const mehr = (n, eins, viele) => `${n} ${n === 1 ? eins : viele}`;
const { tun } = require('./tun.cjs');

module.exports = function laufend({ all, get, mw, sch, nv, wj }) {
  function vomHaus(o) {
    const aus = [];
    const add = (art, name, s, x) => aus.push({ art, name, objekt: o.bezeichnung, objekt_id: o.id, modus: { wechsel: 'miete', nk: 'miete', weg: 'weg', umlauf: 'weg' }[art] ?? null, schritt: s.schluessel ?? s.key, wer: s.wer, auf: s.auf ?? null, seit: s.seit ?? null,
      faellig: s.faellig ?? null, pruefen: !!s.pruefen, grund: s.grund ?? null, danach: s.danach ?? null, ...x });
    for (const w of mw.laufendeWechsel(o.id)) if (w.naechster) add('wechsel', `${w.einheit} – ${w.name}`, w.naechster, { text: w.naechster.titel, ziel: { ablauf: 'wechsel', id: w.vertrag_id, objektId: o.id } });
    for (const { vorgang: v, naechster } of sch.offeneSchaeden(o.id)) {
      const s = naechster ?? { schluessel: 'fertig', wer: v.status === 'wartet' ? 'wartet' : 'du', auf: v.wartet_auf, seit: v.wartet_seit };
      const faellig = s.faellig ?? (s.wer === 'wartet' ? null : v.faellig ?? null);
      add('schaden', v.titel, { ...s, faellig }, { text: s.tun ?? tun('schaden', s), ziel: { vorgang: v.id, objektId: o.id } });
    }
    const nk = new Set([...nkOhneZugang(all, o.id).map((a) => a.id), ...all(`SELECT DISTINCT a.id FROM vorgaenge v JOIN abrechnungen a ON a.id = v.abrechnung_id
      WHERE a.objekt_id = ? AND a.typ = 'nk' AND v.einwand_am IS NOT NULL AND v.status <> 'erledigt'`, o.id).map((a) => a.id)]);
    for (const id of nk) {
      const a = nv.nkVersand(id), s = a.schritte.find((x) => x.schluessel === a.naechster);
      // Waiting out the time for objections is nobody's work.
      if (s && !(s.schluessel === 'einwaende' && s.wer === 'wartet')) add('nk', a.titel, s, { text: tun('nk', s), ziel: { ablauf: 'nk', id: a.id, objektId: o.id } });
    }
    if (o.art !== 'miete') {
      const jahr = Number(ortszeit.heute().slice(0, 4));
      for (const j of [jahr - 1, jahr]) {
        const b = wj.wegBlick(o.id, j), s = b.schritte.find((x) => x.key === b.naechster);
        // Only a year already begun; what is still missing altogether is among the hints.
        if (s && b.begonnen) add('weg', `Jahr ${j}`, s, { text: tun('weg', s), ziel: { ablauf: 'weg', schritt: s.key, id: b.versammlung_id, objektId: o.id, seite: s.ziel.seite } });
      }
      for (const u of wj.umlaufListe(o.id)) if (!u.abgeschlossen_am) add('umlauf', u.titel, { schluessel: 'umlauf', ...u.dran }, { text: u.dran.text, ziel: { ablauf: 'umlauf', id: u.id, objektId: o.id } });
    }
    return aus;
  }

  // The last seven days, from the change log: background work carries the source „automatik“.
  function vonMietshaus() {
    const ab = ortszeit.inTagen(-7);
    const n = (sql) => get(`${sql} AND p.quelle = 'automatik' AND p.zeit >= ?`, ab).n;
    const buchung = (art) => n(`SELECT count(DISTINCT coalesce(b.gruppe, b.id)) AS n FROM protokoll p JOIN buchungen b ON b.id = p.datensatz
      WHERE p.tabelle = 'buchungen' AND p.aktion = 'angelegt' AND b.art = '${art}' AND ${objektSql('b.objekt_id')}`);
    const dokument = (aktion) => n(`SELECT count(DISTINCT d.id) AS n FROM protokoll p JOIN dokumente d ON d.id = p.datensatz
      WHERE p.tabelle = 'dokumente' AND p.aktion = '${aktion}' AND ${zeileSql('d', `(d.welt IS NULL OR d.welt = (SELECT wert FROM temp.kontext WHERE schluessel = 'welt'))`)}`);
    const soll = buchung('soll'), dauer = buchung('dauer'), neu = dokument('angelegt');
    return [
      soll && { art: 'soll', anzahl: soll, text: `${mehr(soll, 'Monatsforderung', 'Monatsforderungen')} gebucht`, ziel: { seite: 'soll' } },
      dauer && { art: 'dauer', anzahl: dauer, text: `${mehr(dauer, 'wiederkehrende Ausgabe', 'wiederkehrende Ausgaben')} gebucht`, ziel: { seite: 'dauerausgaben' } },
      neu && { art: 'post', anzahl: neu, text: `${mehr(neu, 'Schreiben', 'Schreiben')} ins Postfach geholt und gelesen`, ziel: { seite: 'postfach' } },
    ].filter(Boolean);
  }

  return {
    laufendeAblaeufe: () => {
      const alle = all(`SELECT id, bezeichnung, art FROM objekte o WHERE archiviert IS NULL AND ${objektSql('o.id')} ORDER BY bezeichnung`).flatMap(vomHaus);
      const post = get(`SELECT count(*) AS n, min(substr(d.erfasst, 1, 10)) AS seit FROM dokumente d WHERE d.status = 'postfach' AND ${zeileSql('d', `(d.welt IS NULL OR d.welt = (SELECT wert FROM temp.kontext WHERE schluessel = 'welt'))`)}`);
      if (post.n) alle.push({ art: 'post', name: 'Postfach', objekt: null, objekt_id: null, modus: null, schritt: 'pruefen', wer: 'du', auf: null, seit: post.seit, faellig: null, pruefen: false, grund: null, danach: null,
        anzahl: post.n, text: `${mehr(post.n, 'Schreiben', 'Schreiben')} prüfen und ablegen`, ziel: { seite: 'postfach' } });
      const mitTagen = alle.map((x) => ({ ...x, tage: tageSeit(x.seit) }));
      const spaeteste = '9999';
      return {
        fuer_dich: mitTagen.filter((x) => x.wer !== 'wartet').sort((a, b) => (a.faellig ?? spaeteste).localeCompare(b.faellig ?? spaeteste)),
        wartet: mitTagen.filter((x) => x.wer === 'wartet').sort((a, b) => (b.tage ?? -1) - (a.tage ?? -1)),
        erledigt: vonMietshaus(),
      };
    },
  };
};
