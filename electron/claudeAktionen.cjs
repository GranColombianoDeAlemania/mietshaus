// Everything Claude can change (E-40: every change, not only money and contracts). With approval switched on (the default),
// the MCP server only stores them as proposals; the app shows each one in plain words and runs it once the user
// accepts. A forged invoice in the inbox can therefore not book or redirect anything on its own.
// Each action: beschreiben(db, args) → one line for the user, ausfuehren(db, args) → result text for Claude, or
// { text, ids } with the numbers of what it created, for proposals that build on it (claudeBezuege.cjs).
const cent = (eur) => (eur == null ? null : Math.round(Number(eur) * 100));
const euro = (ct) => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format((ct ?? 0) / 100);
const { datumDe } = require('./zeit.cjs');
const { istBezug, bezug, nameVon } = require('./claudeBezuege.cjs');
const seiten = require('./claudeSeiten.cjs');
const schutz = require('./claudeSchutz.cjs');
const konto = (db, id) => { const k = id ? db.get('konten', id) : null; return k ? `${k.nr} ${k.bezeichnung}` : `Konto ${id ?? '?'}`; };
const objekt = (db, id) => (istBezug(id) ? nameVon(db, id, 'objekt') : null) ?? db.get('objekte', id)?.bezeichnung ?? `Objekt ${id}`;
const person = (db, id) => { if (istBezug(id)) return nameVon(db, id, 'person'); const p = id ? db.get('personen', id) : null; return p ? [p.firma, [p.vorname, p.nachname].filter(Boolean).join(' ')].filter(Boolean).join(', ') : `Person ${id ?? '?'}`; };
const einheit = (db, id) => { if (istBezug(id)) return nameVon(db, id, 'einheit'); const e = id ? db.get('einheiten', id) : null; return e ? `${e.bezeichnung} (${objekt(db, e.objekt_id)})` : `Einheit ${id ?? '?'}`; };

// A document with what an open proposal says about it: Claude proposes filing and booking in one go.
function dokumentWieGeplant(db, id) {
  const d = istBezug(id) ? {} : db.dokument(id);
  if (!d) return d;
  const p = istBezug(id) ? bezug(db, id, 'dokument').a
    : JSON.parse(db.vorschlaege('offen').find((v) => v.werkzeug === 'dokument_ablegen' && JSON.parse(v.argumente).id === id)?.argumente ?? '{}');
  if (istBezug(p.objekt_id)) throw new Error('Das Haus dieses Dokuments ist selbst noch ein Vorschlag. Buchen geht, sobald es übernommen ist.');
  const { betrag_eur, id: _id, ...rest } = p;
  return { ...d, ...rest, ...(betrag_eur != null ? { betrag_ct: cent(betrag_eur) } : {}), absender: p.absender ?? p.rechnungssteller?.name ?? d.absender };
}

function rechnungVorbereiten(db, a, geplant = false) {
  const d = geplant ? dokumentWieGeplant(db, a.dokument_id) : db.dokument(a.dokument_id);
  if (!d) throw new Error('Dokument nicht gefunden');
  if (!geplant && d.status === 'postfach' && !d.objekt_id) throw new Error('Bitte zuerst den Vorschlag zum Ablegen dieses Dokuments übernehmen.');
  if (!d.objekt_id) throw new Error('Dem Dokument ist noch kein Objekt zugeordnet (dokument_ablegen mit objekt_id).');
  if (d.buchung_id) throw new Error('Dieses Dokument ist bereits gebucht.');
  const geld = a.geld_konto_id ?? db.konten(d.objekt_id, 'geld')[0]?.id;
  const betrag = cent(a.betrag_eur) ?? d.betrag_ct;
  if (!betrag) throw new Error('Kein Betrag bekannt.');
  return { d, geld, betrag };
}

// What Claude read from a document, as the columns of its row.
function dokumentZeile(db, a) {
  const { betrag_eur, im_postfach_lassen, unvollstaendig, rechnungssteller, mwst, positionen, arbeitskosten_eur, ...rest } = a;
  const kontakt = rest.person_id === undefined && rechnungssteller ? db.kontaktFinden(rechnungssteller) : null;
  return { ...rest, ...(betrag_eur !== undefined ? { betrag_ct: cent(betrag_eur) } : {}),
    ...(rechnungssteller ? { steller: rechnungssteller, ...(rest.absender === undefined && rechnungssteller.name ? { absender: rechnungssteller.name } : {}) } : {}),
    ...(mwst ? { steuer: mwst.map((t) => ({ satz: t.satz, netto_ct: cent(t.netto_eur), ust_ct: cent(t.steuer_eur) })) } : {}),
    ...(positionen ? { positionen: positionen.map((p) => ({ text: p.text, menge: p.menge ?? null, einheit: p.einheit ?? null, betrag_ct: cent(p.betrag_eur), satz: null, art: p.art ?? null })) } : {}),
    ...(arbeitskosten_eur !== undefined ? { lohn_ct: cent(arbeitskosten_eur) } : {}),
    ...(kontakt ? { person_id: kontakt } : {}) };
}
// Compared are the values as they are stored; what Mietshaus read by itself is no entry of the user's.
function dokumentSchutz(db, a) {
  const { id, ...neu } = dokumentZeile(db, a);
  const alt = db.dokument(a.id) ?? {}, erkannt = db.selbstErkannt(a.id);
  return { alt, neu, felder: schutz.abweichungen(alt, neu, (k, x) => (k === 'titel' ? [alt.name, alt.name?.replace(/\.[^.]+$/, '')].includes(x) : false) || erkannt(k)) };
}
// Files a document; what the user entered stays unless ersetzen names it.
function dokumentAblegen(db, a, { ersetzen = [] } = {}) {
  const { alt, neu, felder } = dokumentSchutz(db, a);
  const luecke = a.unvollstaendig ? `Unvollständig: ${a.unvollstaendig}` : null;
  db.dokumentSpeichern({ id: a.id, ...schutz.ohne(neu, felder.filter((k) => !ersetzen.includes(k))),
    ...(luecke && !alt.notiz?.includes(luecke) ? { notiz: [alt.notiz, luecke].filter(Boolean).join('\n') } : {}), status: a.im_postfach_lassen ? 'postfach' : 'abgelegt' });
  return `Dokument ${a.id} ${a.im_postfach_lassen ? 'aktualisiert (bleibt im Postfach)' : 'abgelegt'}.`;
}
const ablage = (db, a) => [a.typ, a.objekt_id != null && objekt(db, a.objekt_id), a.einheit_id != null && einheit(db, a.einheit_id), a.person_id != null && person(db, a.person_id),
  a.projekt_id != null && `Projekt ${db.projekt(a.projekt_id)?.titel ?? a.projekt_id}`, a.absender ?? a.rechnungssteller?.name, a.datum && datumDe(a.datum), a.betrag_eur != null && euro(cent(a.betrag_eur)),
  a.faellig && `fällig ${datumDe(a.faellig)}`, a.unvollstaendig && `unvollständig: ${a.unvollstaendig}`].filter(Boolean).join(' · ');
const einheitZeile = (e) => `${e.bezeichnung}${e.wohnflaeche ? `, ${String(e.wohnflaeche).replace('.', ',')} m²` : ''}`;
const einheitWerte = (e, nr) => ({ nr, bezeichnung: e.bezeichnung, art: e.art ?? 'Wohnung', lage: e.lage ?? null, wohnflaeche: e.wohnflaeche ?? null, zimmer: e.zimmer ?? null, mea: e.mea ?? null });

// Actions that complete a record: only empty fields are filled.
const ergaenzen = (tabelle, name, was) => {
  const vergleichen = (db, { id, ...a }) => {
    const alt = db.get(tabelle, id), neu = schutz.spalten(a);
    if (!alt) throw new Error(`${was} ${id} gibt es nicht.`);
    return { alt, neu, felder: schutz.abweichungen(alt, neu) };
  };
  return {
    pruefen: vergleichen,
    beschreiben: (db, a) => { const { alt, neu } = vergleichen(db, a);
      return `${name(db, alt)} ergänzen: ${Object.entries(neu).filter(([k]) => schutz.leer(k, alt[k])).map(([k, v]) => `${schutz.NAMEN[k] ?? k} ${schutz.zeigen(k, v)}`).join(', ') || 'nichts Neues'}.`; },
    abweichungen: vergleichen,
    ausfuehren: (db, a, { ersetzen = [] } = {}) => { const { neu, felder } = vergleichen(db, a);
      db.save(tabelle, { id: a.id, ...schutz.ohne(neu, felder.filter((k) => !ersetzen.includes(k))) }); return `${was} ${a.id} ergänzt.`; },
  };
};
const vertragName = (db, v) => `${person(db, v.person_id)}, ${einheit(db, v.einheit_id)}`;
// One contract per person and unit: a second paper about it completes the first.
const vertragNeu = (tabelle, werkzeug) => (db, a) => {
  if (istBezug(a.einheit_id)) return;
  const e = db.get('einheiten', a.einheit_id);
  if (!e) throw new Error(`Einheit ${a.einheit_id} gibt es nicht.`);
  const da = db.vertraege(tabelle, e.objekt_id).find((v) => v.einheit_id === a.einheit_id && (v.beginn === a.beginn || (v.person_id === a.person_id && (!v.ende || v.ende >= a.beginn))));
  if (da) throw new Error(`Diesen Vertrag gibt es schon (Nr. ${da.id}, ${da.name}, ab ${datumDe(da.beginn)}). Fehlende Angaben mit ${werkzeug} nachtragen.`);
};
const schonDa = (liste, feld, a, was) => { const da = a[feld] && liste.find((x) => x[feld] === a[feld]); if (da) throw new Error(`${was} ${a[feld]} gibt es schon (Nr. ${da.id}).`); };

const AKTIONEN = {
  haus_ergaenzen: ergaenzen('objekte', (_db, o) => o.bezeichnung, 'Haus'),
  einheit_ergaenzen: ergaenzen('einheiten', (db, e) => einheit(db, e.id), 'Einheit'),
  mietvertrag_ergaenzen: ergaenzen('mietverhaeltnisse', (db, v) => `Mietvertrag ${vertragName(db, v)}`, 'Mietverhältnis'),
  eigentum_ergaenzen: ergaenzen('eigentum', (db, v) => `Eigentum ${vertragName(db, v)}`, 'Eigentum'),

  versicherung_anlegen: {
    pruefen: (db, a) => { if (!istBezug(a.objekt_id)) schonDa(db.policen(a.objekt_id), 'police', a, 'Den Versicherungsschein'); },
    beschreiben: (db, a) => `Versicherung für ${objekt(db, a.objekt_id)}: ${[a.art, a.gesellschaft, a.police && `Nr. ${a.police}`, a.beitrag_eur && `Beitrag ${euro(cent(a.beitrag_eur))} im Jahr`, a.summe_eur && `Summe ${euro(cent(a.summe_eur))}`, a.ablauf && `Ablauf ${datumDe(a.ablauf)}`].filter(Boolean).join(', ')}.`,
    ausfuehren: (db, a) => `Versicherung angelegt, id ${db.save('versicherungen', schutz.spalten(a))}.`,
  },
  darlehen_anlegen: {
    pruefen: (db, a) => { if (!istBezug(a.objekt_id)) schonDa(db.darlehenListe(a.objekt_id), 'vertragsnr', a, 'Das Darlehen'); },
    beschreiben: (db, a) => `Darlehen für ${objekt(db, a.objekt_id)}: ${a.bank}${a.vertragsnr ? ` Nr. ${a.vertragsnr}` : ''}, ${euro(cent(a.betrag_eur))} zu ${String(a.zinssatz).replace('.', ',')} %${a.rate_eur ? `, Rate ${euro(cent(a.rate_eur))}` : ''}${a.tilgung_satz ? `, Tilgung ${String(a.tilgung_satz).replace('.', ',')} %` : ''}, erste Rate ${datumDe(a.erste_rate)}${a.zinsbindung_bis ? `, Zinsbindung bis ${datumDe(a.zinsbindung_bis)}` : ''}.`,
    ausfuehren: (db, a) => `Darlehen angelegt, id ${db.darlehenSpeichern(schutz.spalten(a))}.`,
  },
  zaehler_anlegen: {
    pruefen: (db, a) => { if (!istBezug(a.objekt_id)) schonDa(db.zaehler(a.objekt_id), 'nummer', a, 'Den Zähler'); if (a.stand != null && !a.datum) throw new Error('Zum Stand gehört das Datum.'); },
    beschreiben: (db, a) => `Zähler ${a.art}${a.nummer ? ` Nr. ${a.nummer}` : ''} für ${a.einheit_id != null ? einheit(db, a.einheit_id) : objekt(db, a.objekt_id)}${a.stand != null ? `, Stand ${String(a.stand).replace('.', ',')} am ${datumDe(a.datum)}` : ''}.`,
    ausfuehren: (db, { stand, datum, ...a }) => {
      const id = db.save('zaehler', { ...a, einheit: { waerme: 'kWh', strom: 'kWh' }[a.art] ?? 'm³', faktor: 1 });
      if (stand != null) db.save('zaehlerstaende', { zaehler_id: id, datum, stand });
      return `Zähler angelegt, id ${id}.`;
    },
  },

  dokument_ablegen: {
    pruefen: (db, a) => { const d = db.dokument(a.id); if (!d || d.status === 'papierkorb') throw new Error('Dokument nicht gefunden'); },
    beschreiben: (db, a) => {
      const d = db.dokument(a.id);
      const teile = ablage(db, a);
      return `„${d.titel}“ ${a.im_postfach_lassen ? 'im Postfach ergänzen' : 'ablegen'}${a.titel && a.titel !== d.titel ? ` als „${a.titel}“` : ''}${teile ? `: ${teile}` : ''}.${a.zusammenfassung ? ` ${a.zusammenfassung}` : ''}`;
    },
    abweichungen: dokumentSchutz,
    ausfuehren: dokumentAblegen,
  },

  dokument_loeschen: {
    pruefen: (db, { ids }) => {
      const gebucht = ids.filter((id) => db.dokument(id)?.buchung_id);
      if (gebucht.length) throw new Error(`Dokument ${gebucht.join(', ')} gehört zu einer Buchung und wird nicht gelöscht; das entscheidet der Nutzer in Mietshaus.`);
    },
    beschreiben: (db, a) => `In den Papierkorb legen: ${a.ids.map((id) => `„${db.dokument(id)?.titel ?? id}“`).join(', ')}${a.grund ? ` (${a.grund})` : ''}.`,
    ausfuehren: (db, a) => { AKTIONEN.dokument_loeschen.pruefen(db, a); db.dokumentLoeschen(a.ids); return `${a.ids.length} Dokument(e) im Papierkorb (in Mietshaus unter Postfach → Papierkorb wiederherstellbar).`; },
  },

  seiten_ordnen: {
    pruefen: (db, a) => { seiten.pruefen(db, a); },
    beschreiben: (db, a) => `${seiten.quellen(a).length} Datei${seiten.quellen(a).length === 1 ? '' : 'en'} neu ordnen: `
      + a.ergebnisse.map((e) => { const teile = ablage(db, e); return `„${e.titel}“ aus ${e.seiten.length} Seite${e.seiten.length === 1 ? '' : 'n'}${teile ? ` (${teile})` : ''}`; }).join('; ')
      + `${a.weglassen?.length ? `; ${a.weglassen.length} Seite${a.weglassen.length === 1 ? '' : 'n'} weggelassen` : ''}.`,
    // The new PDFs are built in the app (db.seitenplan, db.seitenplanUebernehmen).
    ausfuehren: () => { throw new Error('Seiten werden nur in Mietshaus unter „Vorschläge von Claude“ zusammengestellt.'); },
  },

  person_anlegen: {
    pruefen: (_db, a) => { if (!a.nachname && !a.firma) throw new Error('Nachname oder Firma nötig.'); },
    beschreiben: (db, a) => {
      const gleich = db.personen().find((p) => (a.firma ? p.firma === a.firma : p.nachname === a.nachname && (p.vorname ?? '') === (a.vorname ?? '')));
      const { vorname, nachname, firma, anrede, titel, ...rest } = a;
      const weitere = Object.entries(rest).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(', ');
      return `Person anlegen: ${[anrede, titel, vorname, nachname].filter(Boolean).join(' ')}${firma ? ` ${firma}` : ''}${weitere ? ` – ${weitere}` : ''}.${gleich ? ` Achtung: Diesen Namen gibt es schon im Adressbuch (Nr. ${gleich.id}).` : ''}`;
    },
    ausfuehren: (db, a) => { const id = db.save('personen', a); return { text: `Person angelegt, id ${id}.`, ids: { '': id } }; },
  },

  objekt_anlegen: {
    beschreiben: (_db, a) => `Haus anlegen: ${a.bezeichnung} (${{ miete: 'Miete', weg: 'WEG', gemischt: 'Miete und WEG' }[a.art]})${a.strasse ? `, ${[a.strasse, [a.plz, a.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ')}` : ''}`
      + `${a.einheiten?.length ? ` mit ${a.einheiten.length} Einheit${a.einheiten.length === 1 ? '' : 'en'}: ${a.einheiten.map(einheitZeile).join('; ')}` : ''}.`,
    ausfuehren: (db, { einheiten = [], ...o }) => {
      const id = db.neuesObjekt(o);
      const ids = Object.fromEntries(einheiten.map((e, i) => [i + 1, db.save('einheiten', { objekt_id: id, ...einheitWerte(e, i + 1) })]));
      return { text: `Haus angelegt, id ${id}${einheiten.length ? `, Einheiten ${Object.values(ids).join(', ')}` : ''}.`, ids: { '': id, ...ids } };
    },
  },

  einheit_anlegen: {
    beschreiben: (db, a) => `Einheit anlegen in ${objekt(db, a.objekt_id)}: ${einheitZeile(a)}.`,
    ausfuehren: (db, a) => {
      const nr = 1 + Math.max(0, ...db.einheiten(a.objekt_id).map((e) => Number(e.nr) || 0));
      const id = db.save('einheiten', { objekt_id: a.objekt_id, ...einheitWerte(a, nr) });
      return { text: `Einheit angelegt, id ${id}.`, ids: { '': id } };
    },
  },

  zaehlerstand_erfassen: {
    beschreiben: (db, a) => { const z = db.get('zaehler', a.zaehler_id); return `Zählerstand ${String(a.stand).replace('.', ',')} am ${datumDe(a.datum)} für ${z ? `${z.art} ${z.nummer ?? ''}`.trim() : `Zähler ${a.zaehler_id}`}.`; },
    ausfuehren: (db, a) => { db.ablesung(a.datum, { [a.zaehler_id]: a.stand }); return 'Zählerstand gespeichert.'; },
  },

  vorgang_anlegen: {
    beschreiben: (db, a) => `Aufgabe „${a.titel}“${a.objekt_id != null ? ` für ${objekt(db, a.objekt_id)}` : ''}${a.faellig ? `, fällig am ${datumDe(a.faellig)}` : ''}${a.beschreibung ? `: ${a.beschreibung}` : ''}.`,
    ausfuehren: (db, a) => `Vorgang angelegt, id ${db.save('vorgaenge', { ...a, status: 'offen', prioritaet: a.prioritaet ?? 2 })}.`,
  },

  projekt_posten_anlegen: {
    beschreiben: (db, a) => `Projekt ${db.projekt(a.projekt_id)?.titel ?? a.projekt_id}: ${{ angebot: 'Angebot', auftrag: 'Auftrag', rechnung: 'Rechnung', sonstiges: 'Posten' }[a.art]} „${a.titel}“ über ${euro(cent(a.betrag_eur))}${a.firma ? ` von ${a.firma}` : ''}.`,
    ausfuehren: (db, a) => {
      const id = db.save('projektposten', { projekt_id: a.projekt_id, art: a.art, titel: a.titel, betrag_ct: cent(a.betrag_eur), firma: a.firma, datum: a.datum,
        faellig: a.faellig, dokument_id: a.dokument_id, aufgabe_id: a.aufgabe_id, status: a.bezahlt ? 'bezahlt' : 'offen' });
      if (a.dokument_id) db.dokumentSpeichern({ id: a.dokument_id, projekt_id: a.projekt_id });
      return `Posten ${id} im Projekt erfasst.`;
    },
  },

  projekt_aufgabe_anlegen: {
    beschreiben: (db, a) => `Projekt ${db.projekt(a.projekt_id)?.titel ?? a.projekt_id}: Aufgabe „${a.titel}“, ${a.meilenstein ? `am ${datumDe(a.beginn)}` : `${datumDe(a.beginn)} bis ${datumDe(a.ende)}`}.`,
    ausfuehren: (db, a) => `Aufgabe angelegt, id ${db.save('projektaufgaben', { projekt_id: a.projekt_id, titel: a.titel, beginn: a.beginn, ende: a.meilenstein ? a.beginn : a.ende,
      gewerk: a.gewerk, nach_id: a.nach_aufgabe_id, meilenstein: a.meilenstein ? 1 : 0 })}.`,
  },

  termin_anlegen: {
    beschreiben: (db, a) => `Termin „${a.titel}“ am ${datumDe(a.datum)}${a.uhrzeit ? ` um ${a.uhrzeit}` : ''}${a.ort ? `, ${a.ort}` : ''}${a.objekt_id != null ? ` (${objekt(db, a.objekt_id)})` : ''}.`,
    ausfuehren: (db, a) => `Termin angelegt, id ${db.save('termine', a)}.`,
  },

  rechnung_buchen: {
    beschreiben: (db, a) => {
      const { d, geld, betrag } = rechnungVorbereiten(db, a, true);
      return `${d.typ === 'Gutschrift' ? 'Gutschrift' : 'Rechnung'} „${[d.absender, d.titel].filter(Boolean).join(' – ')}“ über ${euro(betrag)} buchen: `
        + `${konto(db, a.kosten_konto_id)} an ${konto(db, geld)}, Datum ${datumDe(a.datum ?? d.datum)} (${objekt(db, d.objekt_id)}).`;
    },
    ausfuehren: (db, a) => {
      const { d, geld, betrag } = rechnungVorbereiten(db, a);
      // Input tax per VAT rate and the labour share (§ 35a) as in the app (db.belegBuchen).
      const opt = { kosten_konto_id: a.kosten_konto_id, betrag_ct: betrag, vorsteuer: a.vorsteuer_abziehen ?? true };
      const t = db.belegAufteilung(d.id, opt);
      const id = db.belegBuchen(d.id, { ...opt, geld_konto_id: geld, datum: a.datum ?? d.datum, text: a.text ?? null, einheit_id: a.einheit_id ?? null });
      return `Gebucht (Buchung ${id})${t.abziehbar_ct ? `, davon ${(t.abziehbar_ct / 100).toFixed(2)} € Vorsteuer` : ''}`
        + `${t.p35a_ct ? `, ${(t.p35a_ct / 100).toFixed(2)} € Arbeitskosten (§ 35a)` : ''}, Beleg verknüpft.`;
    },
  },

  buchen: {
    beschreiben: (db, a) => `Buchung „${a.text}“ vom ${datumDe(a.datum)} (${objekt(db, a.objekt_id)}): `
      + a.positionen.map((p) => `${konto(db, p.soll_konto_id)} an ${konto(db, p.haben_konto_id)} ${euro(cent(p.betrag_eur))}`).join('; ') + '.',
    ausfuehren: (db, a) => {
      const id = db.buchen({ objekt_id: a.objekt_id, datum: a.datum, text: a.text, beleg: a.beleg, einheit_id: a.einheit_id ?? null,
        positionen: a.positionen.map((p) => ({ soll_id: p.soll_konto_id, haben_id: p.haben_konto_id, betrag_ct: cent(p.betrag_eur), text: p.text })) });
      if (a.dokument_id) db.dokumentSpeichern({ id: a.dokument_id, buchung_id: id });
      return `Gebucht (Buchung ${id}).`;
    },
  },

  // Bank details decide where money goes: changes to a person need approval, too.
  person_aendern: {
    beschreiben: (db, a) => {
      const vorher = db.get('personen', a.id) ?? {};
      const felder = Object.entries(a).filter(([k]) => k !== 'id').map(([k, v]) => `${schutz.NAMEN[k] ?? k}: ${vorher[k] || '–'} → ${v ?? '–'}`);
      return `${person(db, a.id)} ändern – ${felder.join(', ')}.`;
    },
    abweichungen: (db, { id, ...neu }) => { const alt = db.get('personen', id) ?? {}; return { alt, neu, felder: schutz.abweichungen(alt, neu) }; },
    ausfuehren: (db, a, { ersetzen = [] } = {}) => {
      const { felder } = AKTIONEN.person_aendern.abweichungen(db, a);
      return `Person ${db.save('personen', schutz.ohne(a, felder.filter((k) => !ersetzen.includes(k))))} aktualisiert.`;
    },
  },

  mietvertrag_anlegen: {
    pruefen: vertragNeu('mietverhaeltnisse', 'mietvertrag_ergaenzen'),
    beschreiben: (db, a) => `Mietvertrag ${person(db, a.person_id)} für ${einheit(db, a.einheit_id)} ab ${datumDe(a.beginn)}${a.ende ? ` bis ${datumDe(a.ende)}` : ''}: `
      + `Kaltmiete ${euro(cent(a.kaltmiete_eur))}, Betriebskosten ${euro(cent(a.bk_vz_eur ?? 0))} (${a.betriebskosten ?? 'vorauszahlung'}), Heizkosten ${euro(cent(a.hk_vz_eur ?? 0))}`
      + `${a.kaution_eur ? `, Kaution ${euro(cent(a.kaution_eur))}` : ''}.`,
    ausfuehren: (db, a) => `Mietverhältnis angelegt, id ${db.save('mietverhaeltnisse', {
      einheit_id: a.einheit_id, person_id: a.person_id, person2_id: a.person2_id, beginn: a.beginn, ende: a.ende,
      kaltmiete_ct: cent(a.kaltmiete_eur), bk_vz_ct: cent(a.bk_vz_eur ?? 0), hk_vz_ct: cent(a.hk_vz_eur ?? 0), sonstiges_ct: cent(a.sonstiges_eur ?? 0),
      kaution_ct: cent(a.kaution_eur ?? 0), personen_anzahl: a.personen_anzahl ?? 1, faelligkeitstag: a.faelligkeitstag ?? 0,
      bk_art: a.betriebskosten ?? 'vorauszahlung', mietmonat_ab: 'erster', teilmonat_beginn: a.einzugsmonat ?? 'teilbetrag', teilmonat_ende: a.auszugsmonat ?? 'teilbetrag',
      teilbetrag_beginn_ct: a.teilbetrag_eur ? cent(a.teilbetrag_eur) : null, bk_abrechnung: a.abrechnung_nach ?? 'mietmonate' })}.`,
  },

  eigentum_anlegen: {
    pruefen: vertragNeu('eigentum', 'eigentum_ergaenzen'),
    beschreiben: (db, a) => `Eigentum ${person(db, a.person_id)} an ${einheit(db, a.einheit_id)} ab ${datumDe(a.beginn)}: Hausgeld ${euro(cent(a.hausgeld_eur ?? 0))}, `
      + `Rücklage ${euro(cent(a.ruecklage_eur ?? 0))}${a.selbstnutzer ? ', selbst genutzt' : ''}.`,
    ausfuehren: (db, a) => `Eigentum angelegt, id ${db.save('eigentum', { einheit_id: a.einheit_id, person_id: a.person_id, beginn: a.beginn, ende: a.ende,
      hausgeld_ct: cent(a.hausgeld_eur ?? 0), ruecklage_ct: cent(a.ruecklage_eur ?? 0), selbstnutzer: a.selbstnutzer ? 1 : 0 })}.`,
  },

  vertrag_beenden: {
    beschreiben: (db, a) => {
      const v = db.get(a.art === 'weg' ? 'eigentum' : 'mietverhaeltnisse', a.vertrag_id);
      return `${a.art === 'weg' ? 'Eigentum' : 'Mietverhältnis'} ${v ? `${person(db, v.person_id)}, ${einheit(db, v.einheit_id)}` : a.vertrag_id} endet am ${datumDe(a.ende)}.`;
    },
    ausfuehren: (db, a) => `Vertrag ${db.save(a.art === 'weg' ? 'eigentum' : 'mietverhaeltnisse', { id: a.vertrag_id, ende: a.ende })} endet am ${a.ende}.`,
  },

  weg_kosten_uebernehmen: {
    beschreiben: (db, a) => `Umlagefähige Kosten aus der WEG-Abrechnung ${a.jahr} umbuchen (${objekt(db, a.objekt_id)}): `
      + a.positionen.map((p) => `${konto(db, p.kosten_konto_id)} ${euro(cent(p.betrag_eur))}`).join('; ') + '.',
    ausfuehren: (db, a) => `Umgebucht (Buchung ${db.wegKostenUebernehmen(a.objekt_id, `${a.jahr}-12-31`,
      a.positionen.map((p) => ({ konto_id: p.kosten_konto_id, betrag_ct: cent(p.betrag_eur), text: p.text })), `Umlagefähige Kosten aus WEG-Abrechnung ${a.jahr}`)}).`,
  },
};

// Where a proposal differs from what stands there: [{ feld, name, alt, neu }] in plain words.
function abweichungen(db, werkzeug, a) {
  const x = AKTIONEN[werkzeug].abweichungen?.(db, a);
  const name = (feld, id) => ({ objekt_id: objekt, einheit_id: einheit, person_id: person })[feld]?.(db, id) ?? (feld === 'projekt_id' ? db.projekt(id)?.titel : null) ?? String(id);
  return (x?.felder ?? []).map((feld) => ({ feld, name: schutz.NAMEN[feld] ?? feld, alt: schutz.zeigen(feld, x.alt[feld], name), neu: schutz.zeigen(feld, x.neu[feld], name) }));
}

module.exports = { AKTIONEN, dokumentAblegen, abweichungen };
