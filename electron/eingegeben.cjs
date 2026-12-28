// Values already entered somewhere, offered in every text field of their kind (E-41): an IBAN, a name or a bank is typed
// once and then chosen. Each value says where it stands; dazu are the fields that belong to it (the BIC to the IBAN).
const PERSON = `coalesce(nullif(p.firma, ''), trim(coalesce(p.vorname, '') || ' ' || coalesce(p.nachname, '')))`;

module.exports = ({ all, objektSql, zeileSql, dokumentOhne }) => {
  const haus = objektSql('o.id'), dok = `d.status <> 'papierkorb' AND ${zeileSql('d', dokumentOhne('d'))}`;
  const person = (spalte) => `SELECT p.${spalte} AS wert, ${PERSON} AS text FROM personen p`;
  const objekt = (spalte, text = 'o.bezeichnung') => `SELECT o.${spalte} AS wert, ${text} AS text FROM objekte o WHERE ${haus}`;
  const vertrag = (tabelle, alias) => `FROM ${tabelle} ${alias} JOIN mietverhaeltnisse m ON m.id = ${alias}.vertrag_id JOIN personen p ON p.id = m.person_id JOIN einheiten e ON e.id = m.einheit_id JOIN objekte o ON o.id = e.objekt_id WHERE ${haus}`;
  const amHaus = (tabelle, spalte) => `SELECT x.${spalte} AS wert, o.bezeichnung AS text FROM ${tabelle} x JOIN objekte o ON o.id = x.objekt_id WHERE ${haus}`;
  const absender = `SELECT d.absender AS wert, 'Absender im Archiv' AS text FROM dokumente d WHERE ${dok}`;
  const QUELLEN = {
    iban: [`SELECT p.iban AS wert, coalesce(nullif(p.kontoinhaber, ''), ${PERSON}) AS text, p.bic, NULL AS bank FROM personen p`,
      `SELECT o.iban AS wert, o.bezeichnung AS text, o.bic, o.bank FROM objekte o WHERE ${haus}`, `SELECT o.ruecklage_iban AS wert, o.bezeichnung || ', Rücklage' AS text FROM objekte o WHERE ${haus}`,
      `SELECT k.iban AS wert, k.bezeichnung || ', ' || o.bezeichnung AS text FROM konten k JOIN objekte o ON o.id = k.objekt_id WHERE ${haus}`,
      `SELECT k.iban AS wert, 'Kaution ' || ${PERSON} AS text, NULL AS bic, k.bank ${vertrag('kautionen', 'k')}`,
      `SELECT z.iban AS wert, z.name AS text FROM zahler z JOIN konten k ON k.id = z.konto_id JOIN objekte o ON o.id = k.objekt_id WHERE ${haus}`,
      `SELECT d.iban AS wert, d.absender AS text FROM dokumente d WHERE ${dok}`],
    bic: [person('bic'), objekt('bic', "coalesce(nullif(o.bank, ''), o.bezeichnung)")],
    bank: [objekt('bank'), `SELECT k.bank AS wert, 'Kaution ' || ${PERSON} AS text ${vertrag('kautionen', 'k')}`, amHaus('darlehen', 'bank')],
    strasse: [`SELECT p.strasse AS wert, ${PERSON} AS text, p.plz, p.ort FROM personen p`, `SELECT o.strasse AS wert, o.bezeichnung AS text, o.plz, o.ort FROM objekte o WHERE ${haus}`], plz: [person('plz'), objekt('plz')], ort: [person('ort'), objekt('ort')],
    name: [`SELECT ${PERSON} AS wert, p.ort AS text FROM personen p`, `SELECT p.kontoinhaber AS wert, 'Kontoinhaber' AS text FROM personen p`, `SELECT z.name AS wert, 'Zahler' AS text FROM zahler z JOIN konten k ON k.id = z.konto_id JOIN objekte o ON o.id = k.objekt_id WHERE ${haus}`],
    vorname: [person('vorname')], nachname: [person('nachname')], firma: [person('firma'), absender],
    absender: [absender, person('firma')], email: [person('email')], telefon: [person('telefon'), person('mobil')], web: [person('web')], ust_id: [person('ust_id')], steuernr: [person('steuernr')],
    gesellschaft: [amHaus('versicherungen', 'gesellschaft'), person('firma')], versicherungsart: [amHaus('versicherungen', 'art')],
    zaehlerort: [amHaus('zaehler', 'ort')], lage: [amHaus('einheiten', 'lage')], versammlungsort: [amHaus('versammlungen', 'ort')],
  };
  return {
    bekannteWerte: (art) => {
      if (!Object.hasOwn(QUELLEN, art)) return [];
      const werte = new Map(), eng = ['iban', 'bic'].includes(art);
      for (const sql of QUELLEN[art]) for (const z of all(sql)) {
        const wert = String(z.wert ?? '').trim();
        if (!wert) continue;
        const key = eng ? wert.replace(/\s/g, '').toUpperCase() : wert.toLowerCase();
        const da = werte.get(key) ?? werte.set(key, { wert, wo: new Set(), dazu: {} }).get(key);
        if (z.text && z.text.trim().toLowerCase() !== wert.toLowerCase()) da.wo.add(z.text.trim());
        for (const k of ['bic', 'bank', 'plz', 'ort']) if (z[k]) da.dazu[k] ??= z[k];
      }
      return [...werte.values()].map(({ wert, wo, dazu }) => ({ wert, dazu, text: [...wo].slice(0, 3).join(', ') + (wo.size > 3 ? ` und ${wo.size - 3} weitere` : ''),
        // All places, so that every name finds the value even where only three are shown.
        ...(wo.size > 3 ? { suche: [...wo].join(' ') } : {}) }))
        .sort((a, b) => a.wert.localeCompare(b.wert, 'de'));
    },
  };
};
