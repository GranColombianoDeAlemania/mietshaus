// The year of an owners' association (E-30): statement and budget plan from draft to resolution, booking, correction and
// dispatch, resolutions by circular letter, and where the year stands. Nothing is booked without an adopted resolution
// and a click of the user, and nothing is sent here.
const crypto = require('node:crypto');
const ortszeit = require('./zeit.cjs');
const { tun } = require('./tun.cjs');
const { tagPruefen } = require('./eingaben.cjs');

const euro = (ct) => `${(ct / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const tag = (iso) => iso.split('-').reverse().join('.');
const WEGE = ['post', 'email', 'hand'];
const WAS = { weg: 'Jahresabrechnung', wipl: 'Wirtschaftsplan' };
// An adopted resolution applies until a court declares it void (§ 23 Abs. 4 WEG), so a contested one still counts.
const GEFASST = `ergebnis = 'angenommen' AND status <> 'aufgehoben'`;
const gefasst = (b) => !!b && b.ergebnis === 'angenommen' && b.status !== 'aufgehoben';

// Where the newest statement ('weg') or plan ('wipl') of a year stands: null, 'entwurf', 'beschlossen' or 'gebucht'.
function stand(get, objektId, typ, jahr) {
  const a = get(`SELECT a.gebucht, (SELECT 1 FROM beschluesse b WHERE b.id = a.beschluss_id AND ${GEFASST}) AS beschlossen FROM abrechnungen a
    WHERE a.objekt_id = ? AND a.typ = ? AND substr(a.von, 1, 4) = ? ORDER BY a.gebucht DESC, beschlossen DESC, a.id DESC LIMIT 1`, objektId, typ, String(jahr));
  return !a ? null : a.gebucht ? 'gebucht' : a.beschlossen ? 'beschlossen' : 'entwurf';
}

module.exports = function wegjahr({ db, all, get, tx, wl, bh, ab, vw, PERSON_NAME, sollNachziehen }) {
  // ---------- statement and plan ----------
  function laden(id) {
    const a = get(`SELECT * FROM abrechnungen WHERE id = ? AND typ IN ('weg', 'wipl')`, id);
    if (!a) throw new Error('Diese Abrechnung oder diesen Wirtschaftsplan gibt es nicht.');
    wl.zugriff('objekt', a.objekt_id);
    return { ...a, daten: JSON.parse(a.daten) };
  }
  const jahrVon = (a) => a.von.slice(0, 4);
  const name = (a) => `${WAS[a.typ]} ${jahrVon(a)}`;
  const beschlussVon = (a) => (a.beschluss_id ? get('SELECT * FROM beschluesse WHERE id = ?', a.beschluss_id) ?? null : null);
  const topVon = (id) => get(`SELECT t.*, v.datum, v.einladung_am FROM tops t JOIN versammlungen v ON v.id = t.versammlung_id WHERE t.abrechnung_id = ? ORDER BY t.id DESC LIMIT 1`, id) ?? null;
  const umlaufVon = (id) => get('SELECT * FROM umlaufbeschluesse WHERE abrechnung_id = ? ORDER BY id DESC LIMIT 1', id) ?? null;
  const nachfolger = (id) => get('SELECT id, gebucht FROM abrechnungen WHERE ersetzt_id = ? ORDER BY gebucht DESC, id DESC LIMIT 1', id) ?? null;
  // The versions before this one, newest first.
  function vorherige(a) {
    const kette = [];
    for (let id = a.ersetzt_id; id && !kette.some((x) => x.id === id);) {
      const x = get('SELECT * FROM abrechnungen WHERE id = ?', id);
      if (!x) break;
      kette.push(x);
      id = x.ersetzt_id;
    }
    return kette;
  }
  // Why this version stays as it is; null while it is a draft nobody has received.
  function fest(a) {
    if (a.gebucht) return a.typ === 'weg' ? 'ist gebucht' : 'ist übernommen';
    if (gefasst(beschlussVon(a))) return 'ist beschlossen';
    const t = topVon(a.id);
    if (t?.einladung_am) return `ist mit der Einladung vom ${tag(t.einladung_am)} verschickt`;
    if (umlaufVon(a.id)) return 'liegt den Eigentümern im Umlauf vor';
    if (get('SELECT 1 FROM wegversand WHERE abrechnung_id = ? AND versandt_am IS NOT NULL', a.id)) return 'ist verschickt';
    return null;
  }

  // Result per unit: what the owners resolve.
  function spitzenJeEinheit(daten) {
    const m = new Map();
    for (const e of daten.ergebnisse ?? []) {
      const x = m.get(e.segment.einheit.id) ?? { einheit_id: e.segment.einheit.id, einheit: e.segment.einheit.bezeichnung, ct: 0 };
      x.ct += e.ergebnis_ct;
      m.set(x.einheit_id, x);
    }
    return [...m.values()];
  }
  // What earlier versions left on the owners' accounts, per unit; cancelled postings do not count.
  function schonGebucht(versionen) {
    const m = new Map(), gesehen = new Set();
    const einheit = (kontoId) => get(`SELECT g.einheit_id FROM konten k JOIN eigentum g ON g.id = k.vertrag_id WHERE k.id = ? AND k.vertrag_typ = 'weg'`, kontoId)?.einheit_id;
    for (const v of versionen) for (const b of ab.abrechnungBuchungen(v)) {
      if (b.storniert || gesehen.has(b.id)) continue;
      gesehen.add(b.id);
      const ct = get('SELECT betrag_ct FROM buchungen WHERE id = ?', b.id).betrag_ct;
      const soll = einheit(b.soll_id), haben = einheit(b.haben_id);
      if (soll) m.set(soll, (m.get(soll) ?? 0) + ct);
      if (haben) m.set(haben, (m.get(haben) ?? 0) - ct);
    }
    return m;
  }
  const eigentuemerAm = (einheitId, datum) => get(`SELECT g.id, g.person_id, ${PERSON_NAME} AS name FROM eigentum g JOIN personen p ON p.id = g.person_id
    WHERE g.einheit_id = ? AND g.beginn <= ? AND (g.ende IS NULL OR g.ende = '' OR g.ende >= ?) ORDER BY g.beginn DESC LIMIT 1`, einheitId, datum, datum) ?? null;
  // Everybody who owns the unit at any time from a day on (seller and buyer).
  const eigentuemerAb = (einheitId, ab_) => all(`SELECT g.id, ${PERSON_NAME} AS name FROM eigentum g JOIN personen p ON p.id = g.person_id
    WHERE g.einheit_id = ? AND (g.ende IS NULL OR g.ende = '' OR g.ende >= ?) ORDER BY g.beginn`, einheitId, ab_);

  // The wording to be resolved (§ 28 Abs. 1 and 2 WEG): only the amounts to pay, per unit; the user may change it.
  function wortlaut(a) {
    const korrektur = a.ersetzt_id ? ' (Korrektur)' : '';
    if (a.typ === 'weg') {
      const zeilen = spitzenJeEinheit(a.daten).map((e) => `${e.einheit}: ${e.ct > 0 ? `Nachschuss ${euro(e.ct)}` : e.ct < 0 ? `Anpassung der Vorschüsse um ${euro(e.ct)} (Guthaben)` : '0,00 €'}`);
      return `Auf Grundlage der Jahresabrechnung${korrektur} für den Zeitraum ${tag(a.von)} – ${tag(a.bis)} werden die Nachschüsse eingefordert und die beschlossenen Vorschüsse angepasst (§ 28 Abs. 2 WEG):\n${zeilen.join('\n')}`
        + (vorherige(a).some((v) => v.gebucht) ? '\nBereits gebuchte Ergebnisse der bisherigen Abrechnung werden angerechnet.' : '');
    }
    const zeilen = a.daten.zeilen.map((z) => `${z.einheit.bezeichnung}: ${euro(z.monat_hausgeld_ct)} monatlich, davon Erhaltungsrücklage ${euro(z.monat_ruecklage_ct)}`);
    return `Auf Grundlage des Wirtschaftsplans ${jahrVon(a)}${korrektur} werden folgende Vorschüsse zur Kostentragung und zur Erhaltungsrücklage beschlossen (§ 28 Abs. 1 WEG):\n${zeilen.join('\n')}\n`
      + `Die Vorschüsse gelten ab ${tag(a.daten.ab)} und bis zum Beschluss neuer Vorschüsse fort.`;
  }

  function kurz(a) {
    const b = beschlussVon(a), t = topVon(a.id), u = umlaufVon(a.id), n = nachfolger(a.id);
    return {
      id: a.id, typ: a.typ, objekt_id: a.objekt_id, titel: a.titel, name: name(a), von: a.von, bis: a.bis, jahr: Number(jahrVon(a)), ab: a.daten.ab ?? null, erstellt: a.erstellt,
      korrektur: !!a.ersetzt_id, ersetzt_id: a.ersetzt_id, ersetzt_durch: n?.gebucht ? n.id : null, korrektur_entwurf: n && !n.gebucht ? n.id : null,
      gebucht: a.gebucht, storniert: a.typ === 'weg' && ab.abrechnungStorniert(a) ? 1 : 0, fest: fest(a),
      beschluss: b && { id: b.id, nr: b.nr, datum: b.datum, art: b.art, status: b.status, ergebnis: b.ergebnis, gilt: gefasst(b) },
      top: t && { id: t.id, nr: t.nr, versammlung_id: t.versammlung_id, datum: t.datum, ergebnis: t.ergebnis, eingeladen: !!t.einladung_am, wortlaut_alt: !t.ergebnis && t.beschlussvorschlag !== wortlaut(a) },
      umlauf: u && { id: u.id, titel: u.titel, abgeschlossen_am: u.abgeschlossen_am, ergebnis: u.ergebnis },
    };
  }
  function nochOffen(a) {
    if (a.gebucht && !(a.typ === 'weg' && ab.abrechnungStorniert(a))) throw new Error(`${name(a)} ${fest(a)}. Nimm „Korrigieren…“, wenn sich etwas ändert.`);
    if (gefasst(beschlussVon(a))) throw new Error(`${name(a)} ist schon beschlossen.`);
    if (nachfolger(a.id)) throw new Error('Dazu gibt es eine Korrektur. Beschließen lässt sich nur die neueste Fassung.');
  }

  // ---------- agenda ----------
  function versammlung(id) {
    wl.zugriff('versammlung', id);
    const v = get('SELECT * FROM versammlungen WHERE id = ?', id);
    if (!v) throw new Error('Diese Versammlung gibt es nicht.');
    return v;
  }
  // Adds an item; „Verschiedenes“ stays last as long as the agenda has not been sent.
  function topAnlegen(v, x) {
    const letzter = get('SELECT * FROM tops WHERE versammlung_id = ? ORDER BY nr DESC, id DESC LIMIT 1', v.id);
    let nr = (letzter?.nr ?? 0) + 1;
    if (letzter && !v.einladung_am && !letzter.beschlussvorschlag && /^verschiedenes/i.test(letzter.titel)) {
      nr = letzter.nr;
      db.prepare('UPDATE tops SET nr = nr + 1 WHERE id = ?').run(letzter.id);
    }
    return Number(db.prepare(`INSERT INTO tops (versammlung_id, nr, titel, beschlussvorschlag, abstimmungsart, mehrheit, abrechnung_id) VALUES (?, ?, ?, ?, ?, 'einfach', ?)`)
      .run(v.id, nr, x.titel, x.text ?? null, x.art ?? 'kopf', x.abrechnung_id ?? null).lastInsertRowid);
  }
  function aufTagesordnung(a, v) {
    nochOffen(a);
    if (v.objekt_id !== a.objekt_id) throw new Error('Diese Versammlung gehört zu einem anderen Haus.');
    if (a.typ === 'weg' && v.datum <= a.bis) throw new Error(`Die Versammlung muss nach dem Ende des Zeitraums (${tag(a.bis)}) liegen.`);
    const text = wortlaut(a);
    // The item that is already there: of this version or of the one it corrects, or the empty one of the standard agenda.
    const ids = [a.id, ...vorherige(a).map((x) => x.id)];
    const da = get(`SELECT * FROM tops WHERE versammlung_id = ? AND ergebnis IS NULL AND (abrechnung_id IN (${ids.map(Number).join(',')}) OR (abrechnung_id IS NULL AND beschlussvorschlag IS NULL AND titel = ?)) ORDER BY abrechnung_id IS NULL, id DESC LIMIT 1`, v.id, name(a));
    if (da) {
      db.prepare('UPDATE tops SET abrechnung_id = ?, beschlussvorschlag = ? WHERE id = ?').run(a.id, text, da.id);
      return da.id;
    }
    // Moved to another date: an item nobody has been invited to goes along.
    for (const t of all('SELECT t.id FROM tops t JOIN versammlungen x ON x.id = t.versammlung_id WHERE t.abrechnung_id = ? AND t.ergebnis IS NULL AND x.einladung_am IS NULL', a.id))
      db.prepare('DELETE FROM tops WHERE id = ?').run(t.id);
    return topAnlegen(v, { titel: name(a), text, abrechnung_id: a.id });
  }

  // ---------- circular resolution ----------
  function umlauf(id) {
    const u = get('SELECT * FROM umlaufbeschluesse WHERE id = ?', id);
    if (!u) throw new Error('Diesen Umlaufbeschluss gibt es nicht.');
    wl.zugriff('objekt', u.objekt_id);
    return u;
  }
  const umlaufTag = (u) => u.abgeschlossen_am ?? ortszeit.heute();
  function umlaufStand(u) {
    const st = new Map(all('SELECT * FROM umlauf_stimmen WHERE umlauf_id = ?', u.id).map((x) => [x.person_id, x]));
    const eigentuemer = vw.stimmen(u.objekt_id, u.abstimmungsart, umlaufTag(u)).map((e) => ({ ...e, wahl: st.get(e.person_id)?.wahl ?? null, eingang_am: st.get(e.person_id)?.eingang_am ?? null }));
    const summe = (w) => eigentuemer.filter((e) => e.wahl === w).reduce((s, e) => s + e.stimmen, 0);
    return { eigentuemer, ja: summe('ja'), nein: summe('nein'), enthaltung: summe('enthaltung'), offen: eigentuemer.filter((e) => !e.wahl).length };
  }
  // Who has the next step of a running circular resolution (E-31).
  function umlaufDran(u, offen) {
    const briefe = all(`SELECT dokument_id, versandt_am FROM wegversand WHERE art = 'umlauf' AND umlauf_id = ?`, u.id);
    const vorbei = u.frist && u.frist < ortszeit.heute();
    if (!offen || vorbei) return { wer: 'du', faellig: u.frist, text: 'Ergebnis festhalten', grund: offen ? `Die Frist bis ${tag(u.frist)} ist vorbei` : 'Alle Antworten sind da', danach: 'Mietshaus trägt den Beschluss in die Beschluss-Sammlung ein.' };
    // Waiting starts with a sign that they know: a dispatch entered or a first answer.
    const versandt = briefe.map((b) => b.versandt_am).filter(Boolean).sort()[0];
    if (!versandt && !get('SELECT 1 FROM umlauf_stimmen WHERE umlauf_id = ?', u.id)) return { wer: 'draussen', faellig: u.frist, text: 'Antrag an die Eigentümer schicken und Versand eintragen' };
    return { wer: 'wartet', auf: 'Eigentümer', seit: versandt ?? u.gestartet_am, faellig: u.frist, text: `${offen} ${offen === 1 ? 'Antwort fehlt' : 'Antworten fehlen'}` };
  }
  const zulassung = (objektId, id) => (id ? get(`SELECT id, nr, datum, titel FROM beschluesse WHERE id = ? AND objekt_id = ? AND ${GEFASST}`, id, objektId) ?? null : null);

  // ---------- dispatch ----------
  const personen = (zeilen) => {
    const m = new Map();
    for (const z of zeilen) for (const pid of [z.person_id, z.person2_id]) {
      if (!pid) continue;
      const x = m.get(pid) ?? { person_id: pid, einheit_id: z.einheit_id, einheiten: [], eigentum: [] };
      if (!x.einheiten.includes(z.einheit)) x.einheiten.push(z.einheit);
      x.eigentum.push({ id: z.id, einheit_id: z.einheit_id, beginn: z.beginn, ende: z.ende || null });
      m.set(pid, x);
    }
    return [...m.values()].map((x) => ({ ...x, name: get(`SELECT ${PERSON_NAME} AS name FROM personen p WHERE p.id = ?`, x.person_id)?.name ?? '' }));
  };
  const EIGNER = `SELECT g.id, g.person_id, g.person2_id, g.einheit_id, g.beginn, g.ende, e.bezeichnung AS einheit FROM eigentum g JOIN einheiten e ON e.id = g.einheit_id`;
  const eignerZeitraum = (objektId, von, bis) => all(`${EIGNER} WHERE e.objekt_id = ? AND g.beginn <= ? AND (g.ende IS NULL OR g.ende = '' OR g.ende >= ?) ORDER BY e.nr, e.id, g.beginn`, objektId, bis, von);
  // What is sent and to whom; each art hangs on a meeting, a statement or a circular resolution.
  function sendung(art, id) {
    if (art === 'einladung' || art === 'protokoll') {
      const v = versammlung(id);
      if (art === 'protokoll' && v.datum > ortszeit.heute()) throw new Error('Das Protokoll gibt es erst nach der Versammlung.');
      return { spalte: 'versammlung_id', objekt_id: v.objekt_id, v, empfaenger: personen(eignerZeitraum(v.objekt_id, v.datum, v.datum)) };
    }
    if (art === 'abrechnung') {
      const a = laden(id);
      const ids = a.typ === 'weg' ? new Set((a.daten.ergebnisse ?? []).map((e) => e.segment.vertrag.id)) : null;
      // A plan reaches everybody who owns in the time it applies to, the seller and the buyer.
      const zeilen = ids ? all(`${EIGNER} WHERE e.objekt_id = ? ORDER BY e.nr, e.id, g.beginn`, a.objekt_id).filter((g) => ids.has(g.id)) : eignerZeitraum(a.objekt_id, a.daten.ab ?? a.von, a.bis);
      return { spalte: 'abrechnung_id', objekt_id: a.objekt_id, a, empfaenger: personen(zeilen) };
    }
    if (art === 'umlauf' || art === 'umlaufergebnis') {
      const u = umlauf(id);
      if (art === 'umlaufergebnis' && !u.abgeschlossen_am) throw new Error('Halte zuerst das Ergebnis fest.');
      const t = art === 'umlauf' ? u.gestartet_am : u.abgeschlossen_am;
      return { spalte: 'umlauf_id', objekt_id: u.objekt_id, u, empfaenger: personen(eignerZeitraum(u.objekt_id, t, t)) };
    }
    throw new Error('Unbekannte Sendung.');
  }
  const versandZeilen = (s, art, id) => new Map(all(`SELECT w.*, d.datei, d.status AS dok_status FROM wegversand w LEFT JOIN dokumente d ON d.id = w.dokument_id WHERE w.art = ? AND w.${s.spalte} = ?`, art, id).map((w) => [w.person_id, w]));
  function versandZeile(s, art, id, personId) {
    if (!s.empfaenger.some((e) => e.person_id === Number(personId))) throw new Error('Diese Person bekommt diese Sendung nicht.');
    return get(`SELECT id FROM wegversand WHERE art = ? AND ${s.spalte} = ? AND person_id = ?`, art, id, personId)?.id
      ?? Number(db.prepare(`INSERT INTO wegversand (art, ${s.spalte}, person_id) VALUES (?, ?, ?)`).run(art, id, personId).lastInsertRowid);
  }
  // A fingerprint of what the papers say, kept with the filed ones: once it differs, they are out of date.
  function inhalt(s, art) {
    let was;
    if (s.a) was = [s.a.daten];
    else if (s.v) {
      const v = s.v, p = art === 'protokoll';
      const tops = all('SELECT * FROM tops WHERE versammlung_id = ? ORDER BY nr, id', v.id);
      was = [v.datum, v.uhrzeit, v.ort, v.art, v.virtuell, tops.map((t) => [t.nr, t.titel, t.erlaeuterung, t.beschlussvorschlag])];
      if (p) was.push(v.ende, v.leitung, v.protokoll, v.einladung_am, v.einladung_weg, tops.map((t) => [t.abstimmungsart, t.mehrheit, t.ja, t.nein, t.enthaltung, t.ergebnis]),
        all('SELECT person_id, status, vertreter FROM versammlung_anwesend WHERE versammlung_id = ? ORDER BY person_id', v.id),
        all('SELECT s.top_id, s.person_id, s.grund FROM top_stimmverbote s JOIN tops t ON t.id = s.top_id WHERE t.versammlung_id = ? ORDER BY s.top_id, s.person_id', v.id));
      else was.push(tops.filter((t) => t.abrechnung_id).map((t) => get('SELECT daten FROM abrechnungen WHERE id = ?', t.abrechnung_id)?.daten));
    } else was = [s.u.titel, s.u.antrag, s.u.erlaeuterung, s.u.mehrheit, s.u.zulassung_id, s.u.frist, s.u.ergebnis];
    return crypto.createHash('sha256').update(JSON.stringify(was)).digest('hex');
  }
  const vollstaendig = (s, art, id) => {
    const z = versandZeilen(s, art, id);
    return s.empfaenger.length > 0 && s.empfaenger.every((e) => z.get(e.person_id)?.versandt_am) ? s.empfaenger.map((e) => z.get(e.person_id)) : null;
  };

  const bekannt = (objektId, sql, ...p) => get(`SELECT * FROM abrechnungen a WHERE a.objekt_id = ? AND ${sql} ORDER BY a.id DESC LIMIT 1`, objektId, ...p) ?? null;
  const mitDaten = (a) => a && { ...a, daten: JSON.parse(a.daten) };

  return {
    // Saves a draft; with id the same one again, so a second click leaves no second entry.
    wegSpeichern: (objektId, x) => tx(() => {
      wl.zugriff('objekt', objektId);
      if (!WAS[x.typ]) throw new Error('Unbekannte Abrechnung.');
      tagPruefen(x.von, 'Beginn'); tagPruefen(x.bis, 'Ende');
      if (!x.von || !x.bis || x.bis < x.von || !(x.typ === 'weg' ? x.daten?.ergebnisse : x.daten?.zeilen)) throw new Error('Bitte zuerst berechnen.');
      if (x.typ === 'wipl') { tagPruefen(x.daten.ab, 'Gültig ab'); if (!x.daten.ab) throw new Error('Bitte angeben, ab wann das neue Hausgeld gilt.'); }
      if (x.ersetzt_id) {
        const alt = laden(x.ersetzt_id);
        if (alt.objekt_id !== Number(objektId) || alt.typ !== x.typ || alt.von !== x.von || alt.bis !== x.bis) throw new Error('Eine Korrektur gilt für dasselbe Haus und denselben Zeitraum.');
        if (!fest(alt)) throw new Error('Diese Fassung ist noch ein Entwurf. Ändere sie direkt, eine Korrektur ist nicht nötig.');
        const n = nachfolger(alt.id);
        if (n && n.id !== (x.id ?? null)) throw new Error('Zu dieser Fassung gibt es schon eine Korrektur. Öffne sie unten auf der Seite.');
      }
      const titel = `${x.typ === 'weg' ? `Jahresabrechnung ${tag(x.von)} – ${tag(x.bis)}` : `Wirtschaftsplan ${x.von.slice(0, 4)}`}${x.ersetzt_id ? ' (Korrektur)' : ''}`;
      if (!x.id) {
        const id = ab.abrechnungSpeichern(objektId, x.typ, x.von, x.bis, titel, x.daten);
        if (x.ersetzt_id) db.prepare('UPDATE abrechnungen SET ersetzt_id = ? WHERE id = ?').run(x.ersetzt_id, id);
        return id;
      }
      const alt = laden(x.id);
      if (alt.objekt_id !== Number(objektId) || alt.typ !== x.typ) throw new Error('Diese Abrechnung gehört zu einem anderen Haus.');
      const grund = fest(alt);
      if (grund) throw new Error(`${name(alt)} ${grund} und bleibt, wie sie den Eigentümern vorliegt. Nimm „Korrigieren…“.`.replace('Wirtschaftsplan', 'Der Wirtschaftsplan').replace('wie sie', alt.typ === 'weg' ? 'wie sie' : 'wie er'));
      const vorher = wortlaut(alt);
      db.prepare('UPDATE abrechnungen SET von = ?, bis = ?, titel = ?, daten = ?, ersetzt_id = ? WHERE id = ?').run(x.von, x.bis, titel, JSON.stringify(x.daten), x.ersetzt_id ?? null, alt.id);
      // The wording on the agenda follows the new amounts, unless the user wrote their own.
      const neu = laden(alt.id);
      db.prepare('UPDATE tops SET beschlussvorschlag = ?, titel = ? WHERE abrechnung_id = ? AND ergebnis IS NULL AND beschlussvorschlag = ?').run(wortlaut(neu), name(neu), neu.id, vorher);
      return neu.id;
    }),

    wegStand: (abrechnungId) => {
      const a = laden(abrechnungId);
      const heute = ortszeit.heute();
      return { ...kurz(a), wortlaut: wortlaut(a),
        versammlungen: all('SELECT id, datum, uhrzeit, ort, einladung_am FROM versammlungen WHERE objekt_id = ? AND datum >= ? ORDER BY datum', a.objekt_id, heute).filter((v) => a.typ !== 'weg' || v.datum > a.bis),
        // Adopted resolutions of this house that can be linked by hand; a correction needs a new one.
        beschluesse: all(`SELECT id, nr, datum, titel FROM beschluesse WHERE objekt_id = ? AND ${GEFASST} ORDER BY datum DESC, nr DESC LIMIT 40`, a.objekt_id)
          .filter((b) => (a.typ !== 'weg' || b.datum > a.bis) && !vorherige(a).some((x) => x.beschluss_id === b.id)) };
    },

    // Puts the statement or plan on the agenda of a meeting, with the wording and amounts to be resolved.
    wegAufTagesordnung: (abrechnungId, versammlungId) => tx(() => aufTagesordnung(laden(abrechnungId), versammlung(versammlungId))),
    // The wording again from the amounts, over changes made by hand.
    wegWortlautErneuern: (topId) => tx(() => {
      wl.zugriff('top', topId);
      const t = get('SELECT * FROM tops WHERE id = ?', topId);
      if (!t?.abrechnung_id) throw new Error('Dieser Punkt gehört zu keiner Abrechnung.');
      if (t.ergebnis) throw new Error('Über diesen Punkt ist schon abgestimmt.');
      db.prepare('UPDATE tops SET beschlussvorschlag = ? WHERE id = ?').run(wortlaut(laden(t.abrechnung_id)), t.id);
    }),

    // The votes of an item and its result in one step: refused votes leave the old result as it is.
    topAbstimmen: (topId, art, liste) => tx(() => { vw.topStimmenSpeichern(topId, art, liste); return vw.topBeschliessen(topId); }),

    // Links an adopted resolution from the register (made elsewhere); null takes the link away.
    wegBeschlussVerknuepfen: (abrechnungId, beschlussId) => tx(() => {
      const a = laden(abrechnungId);
      if (!beschlussId) {
        if (a.gebucht && !(a.typ === 'weg' && ab.abrechnungStorniert(a))) throw new Error('Auf diesen Beschluss ist schon gebucht.');
        db.prepare('UPDATE abrechnungen SET beschluss_id = NULL WHERE id = ?').run(a.id);
        return;
      }
      if (a.gebucht && a.beschluss_id) throw new Error('Auf einen Beschluss ist schon gebucht.');
      const b = get('SELECT * FROM beschluesse WHERE id = ?', beschlussId);
      if (!b || b.objekt_id !== a.objekt_id) throw new Error('Dieser Beschluss gehört zu einem anderen Haus.');
      if (!gefasst(b)) throw new Error(`Beschluss Nr. ${b.nr} ist ${b.ergebnis === 'angenommen' ? 'aufgehoben' : 'nicht angenommen'}.`);
      if (a.typ === 'weg' && b.datum <= a.bis) throw new Error(`Der Beschluss muss nach dem Ende des Zeitraums (${tag(a.bis)}) gefasst sein.`);
      if (vorherige(a).some((x) => x.beschluss_id === b.id)) throw new Error('Mit diesem Beschluss wurde die alte Fassung beschlossen. Die Korrektur braucht einen neuen.');
      db.prepare('UPDATE abrechnungen SET beschluss_id = ? WHERE id = ?').run(b.id, a.id);
    }),
    // Enters a resolution made outside the program in the register and links it.
    wegBeschlussEintragen: (abrechnungId, x = {}) => tx(() => {
      const a = laden(abrechnungId);
      nochOffen(a);
      tagPruefen(x.datum, 'Datum des Beschlusses');
      if (!x.datum || x.datum > ortszeit.heute()) throw new Error('Bitte den Tag angeben, an dem beschlossen wurde.');
      if (a.typ === 'weg' && x.datum <= a.bis) throw new Error(`Der Beschluss muss nach dem Ende des Zeitraums (${tag(a.bis)}) gefasst sein.`);
      const nr = vw.naechsteBeschlussNr(a.objekt_id);
      const id = Number(db.prepare(`INSERT INTO beschluesse (objekt_id, nr, datum, art, titel, text, ergebnis, ort) VALUES (?, ?, ?, ?, ?, ?, 'angenommen', ?)`)
        .run(a.objekt_id, nr, x.datum, x.art === 'umlauf' ? 'umlauf' : 'versammlung', name(a), String(x.text ?? '').trim() || wortlaut(a), String(x.ort ?? '').trim() || null).lastInsertRowid);
      db.prepare('UPDATE abrechnungen SET beschluss_id = ? WHERE id = ?').run(id, a.id);
      return id;
    }),

    // The booking after the resolution, on its day. Statement: the resolved amounts per unit go to whoever owned it that
    // day (BGH V ZR 113/11); a correction books only the difference. Plan: the advances apply from the resolved day to
    // everybody who owns from then on, seller and buyer.
    wegFreigeben: (abrechnungId) => {
      const vertraege = [];
      const r = tx(() => {
        const a = laden(abrechnungId);
        const storniert = a.typ === 'weg' && ab.abrechnungStorniert(a);
        if (a.gebucht && !storniert) throw new Error(`${name(a)} ${fest(a)} schon.`.replace('ist gebucht schon', 'ist schon gebucht').replace('ist übernommen schon', 'ist schon übernommen'));
        if (nachfolger(a.id)) throw new Error('Dazu gibt es eine Korrektur. Es gilt die neueste Fassung.');
        const b = beschlussVon(a);
        if (!gefasst(b)) throw new Error(`Gebucht wird erst, wenn die Eigentümer zugestimmt haben. Setze ${a.typ === 'weg' ? 'die Jahresabrechnung' : 'den Wirtschaftsplan'} auf die Tagesordnung oder verknüpfe den Beschluss.`);
        if (b.datum > ortszeit.heute()) throw new Error(`Der Beschluss ist auf den ${tag(b.datum)} datiert. Gebucht wird erst danach.`);
        if (a.typ === 'wipl') {
          const liste = a.daten.zeilen.flatMap((z) => eigentuemerAb(z.einheit.id, a.daten.ab).map((g) => ({ vertrag_id: g.id, hausgeld_ct: z.monat_hausgeld_ct, ruecklage_ct: z.monat_ruecklage_ct })));
          if (!liste.length) throw new Error(`Ab ${tag(a.daten.ab)} ist kein Eigentümer eingetragen.`);
          ab.anpassungenAnwenden('weg', a.daten.ab, 'wirtschaftsplan', liste);
          db.prepare('UPDATE abrechnungen SET gebucht = 1 WHERE id = ?').run(a.id);
          vertraege.push(...liste.map((x) => x.vertrag_id));
          return { anzahl: liste.length, datum: a.daten.ab };
        }
        const alte = vorherige(a);
        const andere = all(`SELECT * FROM abrechnungen WHERE objekt_id = ? AND typ = 'weg' AND gebucht = 1 AND von = ? AND bis = ? AND id <> ?`, a.objekt_id, a.von, a.bis, a.id)
          .filter((x) => !alte.some((y) => y.id === x.id) && !ab.abrechnungStorniert(x));
        if (andere.length) throw new Error(`Für diesen Zeitraum ist schon eine Jahresabrechnung gebucht („${andere[0].titel}“). Öffne sie und nimm „Korrigieren…“.`);
        const schon = schonGebucht(alte);
        const liste = spitzenJeEinheit(a.daten).map((e) => ({ ...e, ct: e.ct - (schon.get(e.einheit_id) ?? 0) })).filter((e) => e.ct).map((e) => {
          const g = eigentuemerAm(e.einheit_id, b.datum);
          const konto = g && bh.kontoVon('weg', g.id);
          if (!konto) throw new Error(`${e.einheit} hat am Tag des Beschlusses (${tag(b.datum)}) keinen Eigentümer. Ergänze ihn unter „Eigentümer“.`);
          return { konto_id: konto.id, ergebnis_ct: e.ct };
        });
        const text = `Jahresabrechnung ${jahrVon(a)}${alte.length ? ` (Korrektur${alte.length > 1 ? ` ${alte.length}` : ''})` : ''}`;
        const neu = ab.ergebnisseBuchen(a.objekt_id, 'weg_ergebnis', b.datum, text, liste);
        db.prepare('UPDATE abrechnungen SET gebucht = 1, buchungen = ? WHERE id = ?').run(JSON.stringify(neu.posten.map((p) => p.id)), a.id);
        return { anzahl: neu.anzahl, datum: b.datum };
      });
      for (const id of vertraege) sollNachziehen({ typ: 'weg', id });
      return r;
    },
    // What the booking would do, for the question before it.
    wegBuchungsvorschau: (abrechnungId) => {
      const a = laden(abrechnungId), b = beschlussVon(a);
      if (a.typ === 'wipl') return a.daten.zeilen.flatMap((z) => eigentuemerAb(z.einheit.id, a.daten.ab).map((g) => ({ einheit: z.einheit.bezeichnung, name: g.name, betrag_ct: z.monat_hausgeld_ct })));
      const schon = schonGebucht(vorherige(a));
      return spitzenJeEinheit(a.daten).map((e) => ({ einheit: e.einheit, name: eigentuemerAm(e.einheit_id, b?.datum ?? ortszeit.heute())?.name ?? null, beschlossen_ct: e.ct, betrag_ct: e.ct - (schon.get(e.einheit_id) ?? 0) }));
    },

    // Before the statement goes to the owners: what is missing or looks odd.
    wegPruefung: (objektId, von, bis) => {
      wl.zugriff('objekt', objektId);
      const a = ab.wegAbrechnung(objektId, von, bis);
      const punkte = [];
      const p = (stufe, text, hilfe = null, links = []) => punkte.push({ stufe, text, hilfe, links });
      const wenige = (xs) => `${xs.slice(0, 6).join(', ')}${xs.length > 6 ? ` und ${xs.length - 6} weitere` : ''}`;
      // Months of an owner without the charge of the house money: the advances would be too low, the result too high.
      const soll = bh.sollstellung(objektId, von.slice(0, 7), bis.slice(0, 7), true, ['weg']);
      const je = new Map();
      const monat = (m) => `${m.slice(5)}/${m.slice(0, 4)}`;
      for (const z of soll.filter((z) => !z.vorhanden_ct && z.datum >= von && z.datum <= bis)) {
        const x = je.get(z.vertrag_id) ?? { name: z.name, einheit: z.einheit, monate: new Set(), ct: 0 };
        x.monate.add(z.monat); x.ct += z.betrag_ct; je.set(z.vertrag_id, x);
      }
      for (const [id, x] of je) p('fehler', `${x.name} (${x.einheit}): Hausgeld nicht zum Soll gestellt für ${wenige([...x.monate].map(monat))}. Es fehlen ${euro(x.ct)} Vorschüsse.`,
        'Unter „Sollstellung“ nachholen und neu berechnen. Sonst wird das Ergebnis zu hoch.', [{ text: x.name, ziel: { vertrag: id, typ: 'weg' } }]);
      const ohneBetrag = a.ergebnisse.filter((e) => !e.hausgeld_soll_ct && !je.has(e.segment.vertrag.id));
      for (const e of ohneBetrag) p('fehler', `${e.segment.vertrag.name} (${e.segment.einheit.bezeichnung}): im Zeitraum gibt es keine Vorschüsse.`, 'Trage das Hausgeld beim Eigentümer ein.', [{ text: e.segment.vertrag.name, ziel: { vertrag: e.segment.vertrag.id, typ: 'weg' } }]);
      const einheiten = all('SELECT id, bezeichnung, mea FROM einheiten WHERE objekt_id = ? ORDER BY nr', objektId);
      const ohneMea = einheiten.filter((e) => !(e.mea > 0));
      const mea = Math.round(einheiten.reduce((s, e) => s + (e.mea ?? 0), 0) * 1000) / 1000;
      if (ohneMea.length) p('fehler', `Ohne Miteigentumsanteil: ${wenige(ohneMea.map((e) => e.bezeichnung))}.`, 'Diese Einheiten tragen keine Kosten, die nach Miteigentumsanteilen verteilt werden.');
      else if (![100, 1000, 10000, 100000, 1000000].includes(mea)) p('warnung', `Die Miteigentumsanteile ergeben zusammen ${mea.toLocaleString('de-DE')}.`, 'Üblich sind 1.000, 10.000 oder 100.000. Vergleiche sie mit der Teilungserklärung.');
      if (a.ohne_eigentuemer.length) p('fehler', `Zeitweise ohne Eigentümer: ${wenige(a.ohne_eigentuemer.map((o) => `${o.einheit} (${tag(o.von)} – ${tag(o.bis)})`))}.`, 'Den Anteil trägt sonst niemand.');
      if (a.nicht_verteilt_ct) p('fehler', `${euro(a.nicht_verteilt_ct)} der Kosten sind keinem Eigentümer zugeordnet.`, a.ohne_eigentuemer.length ? null : 'Ein Schlüssel ergibt 0, zum Beispiel weil Zählerstände fehlen.');
      if (a.heiz_ohne_verbrauch.length) p('warnung', `Heizkosten ohne Verbrauch verteilt: ${a.heiz_ohne_verbrauch.join(', ')}.`, 'Die Heizkostenverordnung verlangt auch unter Eigentümern 50 bis 70 % nach Verbrauch.');
      const offen = all('SELECT datum FROM bank_umsaetze WHERE objekt_id = ? AND verworfen = 0 AND datum BETWEEN ? AND ?', objektId, von, bis).length;
      if (offen) p('fehler', `${offen === 1 ? 'Eine Bewegung' : `${offen} Bewegungen`} vom Kontoauszug ${offen === 1 ? 'ist' : 'sind'} noch nicht gebucht.`, 'Unter „Bank“ zuordnen. Sonst stimmen Kontostand und Kosten nicht.');
      for (const k of a.konten_entwicklung.filter((k) => k.ende_ct < 0)) p('warnung', `${k.bezeichnung} steht am ${tag(bis)} im Minus (${euro(k.ende_ct)}).`, 'Vergleiche den Stand mit dem Kontoauszug.', [{ text: k.bezeichnung, ziel: { konto: k.id } }]);
      p('info', `Kontostände am ${tag(bis)}: ${a.konten_entwicklung.map((k) => `${k.bezeichnung} ${euro(k.ende_ct)}`).join(', ')}.`, 'Vergleiche sie mit den Kontoauszügen der Bank.', a.konten_entwicklung.map((k) => ({ text: k.bezeichnung, ziel: { konto: k.id } })));
      const r = a.ruecklage;
      if (r.bankkonto_ct != null && Math.abs(r.bankkonto_ct - r.ist_ende_ct) > 100) p('warnung', `Das Rücklagenkonto (${euro(r.bankkonto_ct)}) weicht von der tatsächlichen Rücklage (${euro(r.ist_ende_ct)}) ab.`, 'Oft fehlt nur die Umbuchung vom Hausgeldkonto.');
      const re = a.vermoegen.verbindlichkeiten;
      if (re.length) p('warnung', `${re.length === 1 ? 'Eine Rechnung ist' : `${re.length} Rechnungen sind`} noch nicht gebucht (${euro(re.reduce((s, x) => s + x.betrag_ct, 0))}): ${wenige(re.map((x) => x.titel || x.absender || 'Rechnung'))}.`, 'Kosten zählen in dem Jahr, in dem sie bezahlt sind. Offene Rechnungen stehen im Vermögensbericht.');
      for (const x of a.vergleich) p('info', `${x.bezeichnung}: ${euro(x.jetzt_ct)}, im Vorjahr ${euro(x.vorjahr_ct)}.`);
      return { punkte, fehler: punkte.filter((x) => x.stufe === 'fehler').length, warnungen: punkte.filter((x) => x.stufe === 'warnung').length };
    },

    // The usual items of an ordinary meeting; what is there already is left alone.
    versammlungStandard: (versammlungId) => tx(() => {
      const v = versammlung(versammlungId);
      if (v.einladung_am) throw new Error('Die Einladung ist schon verschickt. Neue Punkte wären den Eigentümern nicht angekündigt.');
      const jahr = Number(v.datum.slice(0, 4)) - 1;
      const gibt = (re) => all('SELECT titel FROM tops WHERE versammlung_id = ?', v.id).some((t) => re.test(t.titel));
      const fehlt = [];
      let neu = 0;
      const offene = (typ, sql, ...p) => all(`SELECT * FROM abrechnungen WHERE objekt_id = ? AND typ = '${typ}' AND gebucht = 0 AND ${sql} ORDER BY von DESC, id DESC`, v.objekt_id, ...p).map(mitDaten)
        .find((a) => !gefasst(beschlussVon(a)) && !nachfolger(a.id)) ?? null;
      for (const [typ, re, a, j] of [['weg', /jahresabrechnung/i, offene('weg', 'bis < ?', v.datum), jahr], ['wipl', /wirtschaftsplan/i, offene('wipl', 'bis >= ?', v.datum), jahr + 1]]) {
        if (gibt(re)) continue;
        if (a) aufTagesordnung(a, v);
        else if (['beschlossen', 'gebucht'].includes(stand(get, v.objekt_id, typ, j))) continue;
        else { topAnlegen(v, { titel: `${WAS[typ]} ${j}` }); fehlt.push(`${WAS[typ]} ${j}`); }
        neu++;
      }
      if (!gibt(/entlastung.*verwalt(ung|er)\b/i)) { topAnlegen(v, { titel: 'Entlastung der Verwaltung', text: `Der Verwaltung wird für das Jahr ${jahr} Entlastung erteilt.` }); neu++; }
      const beirat = get(`SELECT 1 FROM rollen WHERE objekt_id = ? AND rolle IN ('beirat', 'beiratsvorsitz') AND (bis IS NULL OR bis = '' OR bis >= ?)`, v.objekt_id, `${jahr}-01-01`);
      if (beirat && !gibt(/entlastung.*beirat/i)) { topAnlegen(v, { titel: 'Entlastung des Verwaltungsbeirats', text: `Dem Verwaltungsbeirat wird für das Jahr ${jahr} Entlastung erteilt.` }); neu++; }
      if (!gibt(/^verschiedenes/i)) { topAnlegen(v, { titel: 'Verschiedenes' }); neu++; }
      return { neu, fehlt };
    }),

    // ---------- circular resolutions (§ 23 Abs. 3 WEG) ----------
    umlaufListe: (objektId) => {
      wl.zugriff('objekt', objektId);
      return all('SELECT * FROM umlaufbeschluesse WHERE objekt_id = ? ORDER BY abgeschlossen_am IS NOT NULL, id DESC', objektId).map((u) => {
        const { eigentuemer, ...s } = umlaufStand(u);
        return { ...u, ...s, anzahl: eigentuemer.length, dran: u.abgeschlossen_am ? null : umlaufDran(u, s.offen) };
      });
    },
    umlaufLaden: (umlaufId) => {
      const u = umlauf(umlaufId);
      return { ...u, ...umlaufStand(u), zulassung: zulassung(u.objekt_id, u.zulassung_id), beschluss_nr: u.beschluss_id ? get('SELECT nr FROM beschluesse WHERE id = ?', u.beschluss_id)?.nr ?? null : null };
    },
    umlaufSpeichern: (objektId, x) => tx(() => {
      wl.zugriff('objekt', objektId);
      const a = x.abrechnung_id ? laden(x.abrechnung_id) : null;
      if (a && a.objekt_id !== Number(objektId)) throw new Error('Diese Abrechnung gehört zu einem anderen Haus.');
      if (a && !x.id) nochOffen(a);
      const titel = String(x.titel ?? '').trim() || (a ? name(a) : ''), antrag = String(x.antrag ?? '').trim() || (a ? wortlaut(a) : '');
      if (!titel || !antrag) throw new Error('Bitte Titel und Wortlaut des Beschlusses eintragen.');
      const mehrheit = x.mehrheit === 'einfach' ? 'einfach' : 'alle';
      if (mehrheit === 'einfach' && !zulassung(objektId, x.zulassung_id)) throw new Error('Die einfache Mehrheit reicht nur, wenn die Eigentümer das für diesen Gegenstand vorher beschlossen haben (§ 23 Abs. 3 Satz 2 WEG). Wähle diesen Beschluss aus.');
      const seit = x.gestartet_am || ortszeit.heute();
      tagPruefen(seit, 'Beginn'); tagPruefen(x.frist, 'Rückgabe bis');
      if (x.frist && x.frist < seit) throw new Error('Die Rückgabe kann nicht vor dem Beginn liegen.');
      const art = ['kopf', 'mea', 'objekt'].includes(x.abstimmungsart) ? x.abstimmungsart : 'kopf';
      const werte = [titel, antrag, String(x.erlaeuterung ?? '').trim() || null, mehrheit, mehrheit === 'einfach' ? x.zulassung_id : null, art, seit, x.frist || null];
      if (!x.id) return Number(db.prepare(`INSERT INTO umlaufbeschluesse (titel, antrag, erlaeuterung, mehrheit, zulassung_id, abstimmungsart, gestartet_am, frist, objekt_id, abrechnung_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(...werte, objektId, a?.id ?? null).lastInsertRowid);
      const alt = umlauf(x.id);
      if (alt.objekt_id !== Number(objektId)) throw new Error('Dieser Umlaufbeschluss gehört zu einem anderen Haus.');
      if (alt.abgeschlossen_am) throw new Error('Das Ergebnis steht fest, der Antrag bleibt unverändert.');
      if (alt.antrag !== antrag && get('SELECT 1 FROM umlauf_stimmen WHERE umlauf_id = ?', alt.id)) throw new Error('Es gibt schon Antworten zu diesem Wortlaut. Brich den Umlauf ab und starte ihn neu.');
      db.prepare('UPDATE umlaufbeschluesse SET titel = ?, antrag = ?, erlaeuterung = ?, mehrheit = ?, zulassung_id = ?, abstimmungsart = ?, gestartet_am = ?, frist = ? WHERE id = ?').run(...werte, alt.id);
      return alt.id;
    }),
    // The answer of an owner; without a choice it is taken back.
    umlaufStimme: (umlaufId, personId, x = {}) => tx(() => {
      const u = umlauf(umlaufId);
      if (u.abgeschlossen_am) throw new Error('Das Ergebnis steht schon fest.');
      if (!vw.stimmen(u.objekt_id, 'kopf', ortszeit.heute()).some((e) => e.person_id === Number(personId))) throw new Error('Diese Person ist kein Eigentümer dieses Hauses.');
      db.prepare('DELETE FROM umlauf_stimmen WHERE umlauf_id = ? AND person_id = ?').run(u.id, personId);
      if (!x.wahl) return;
      if (!['ja', 'nein', 'enthaltung'].includes(x.wahl)) throw new Error('Unbekannte Antwort.');
      const am = x.am || ortszeit.heute();
      tagPruefen(am, 'Eingang');
      if (am > ortszeit.heute() || am < u.gestartet_am) throw new Error('Der Eingang liegt zwischen dem Beginn des Umlaufs und heute.');
      db.prepare('INSERT INTO umlauf_stimmen (umlauf_id, person_id, wahl, eingang_am) VALUES (?, ?, ?, ?)').run(u.id, personId, x.wahl, am);
    }),
    // Notes the result and enters a resolution in the register. Without the consent of all nothing was resolved, so
    // there is no entry; a vote by majority is a resolution either way.
    umlaufAbschliessen: (umlaufId) => tx(() => {
      const u = umlauf(umlaufId);
      if (u.abgeschlossen_am) throw new Error('Das Ergebnis steht schon fest.');
      const s = umlaufStand(u), heute = ortszeit.heute();
      if (!s.eigentuemer.length) throw new Error('Für dieses Haus ist kein Eigentümer eingetragen.');
      if (!s.eigentuemer.some((e) => e.wahl)) throw new Error('Es ist noch keine Antwort eingetragen.');
      const alleJa = s.eigentuemer.every((e) => e.wahl === 'ja');
      if (u.mehrheit === 'einfach' && !zulassung(u.objekt_id, u.zulassung_id)) throw new Error('Der Beschluss, der die einfache Mehrheit zulässt, gilt nicht mehr.');
      const ergebnis = u.mehrheit === 'alle' ? (alleJa ? 'angenommen' : 'nicht zustande gekommen') : s.ja > s.nein ? 'angenommen' : 'abgelehnt';
      let bid = null;
      if (ergebnis !== 'nicht zustande gekommen') {
        const z = zulassung(u.objekt_id, u.zulassung_id);
        const wie = u.mehrheit === 'alle' ? `Alle ${s.eigentuemer.length} Eigentümer haben in Textform zugestimmt.`
          : `Abstimmung (${u.abstimmungsart === 'kopf' ? 'nach Köpfen' : u.abstimmungsart === 'mea' ? 'nach Miteigentumsanteilen' : 'nach Einheiten'}): Ja ${s.ja}, Nein ${s.nein}, Enthaltung ${s.enthaltung}. Die einfache Mehrheit ist zugelassen durch Beschluss Nr. ${z.nr} vom ${tag(z.datum)}.`;
        bid = Number(db.prepare(`INSERT INTO beschluesse (objekt_id, nr, datum, art, titel, text, ergebnis) VALUES (?, ?, ?, 'umlauf', ?, ?, ?)`)
          .run(u.objekt_id, vw.naechsteBeschlussNr(u.objekt_id), heute, u.titel, `${u.antrag}\n\nUmlaufbeschluss (§ 23 Abs. 3 WEG). ${wie}`, ergebnis).lastInsertRowid);
        if (u.abrechnung_id && ergebnis === 'angenommen') db.prepare('UPDATE abrechnungen SET beschluss_id = ? WHERE id = ? AND gebucht = 0').run(bid, u.abrechnung_id);
      }
      db.prepare('UPDATE umlaufbeschluesse SET abgeschlossen_am = ?, ergebnis = ?, beschluss_id = ? WHERE id = ?').run(heute, ergebnis, bid, u.id);
      return { ergebnis, beschluss_id: bid };
    }),
    umlaufAbbrechen: (umlaufId) => tx(() => {
      const u = umlauf(umlaufId);
      if (u.abgeschlossen_am) throw new Error('Das Ergebnis steht fest und bleibt erhalten.');
      db.prepare('DELETE FROM umlaufbeschluesse WHERE id = ?').run(u.id);
    }),

    // ---------- dispatch ----------
    // Who gets an invitation, minutes, statement or circular letter: the filed package, when it went out and how.
    wegVersand: (art, bezugId) => {
      const s = sendung(art, bezugId);
      const z = versandZeilen(s, art, bezugId);
      const t = art === 'abrechnung' ? topVon(bezugId) : null, jetzt = inhalt(s, art);
      const mitEinladung = new Map(t ? all(`SELECT person_id, versandt_am FROM wegversand WHERE art = 'einladung' AND versammlung_id = ? AND versandt_am IS NOT NULL`, t.versammlung_id).map((w) => [w.person_id, w.versandt_am]) : []);
      return { art, id: Number(bezugId), objekt_id: s.objekt_id, fertig: !!vollstaendig(s, art, bezugId),
        empfaenger: s.empfaenger.map((e) => {
          const w = z.get(e.person_id), da = w?.dok_status && w.dok_status !== 'papierkorb';
          return { ...e, dokument_id: da ? w.dokument_id : null, datei: da ? w.datei : null, veraltet: !!da && !!w.inhalt && w.inhalt !== jetzt, versandt_am: w?.versandt_am ?? null, weg: w?.weg ?? null, notiz: w?.notiz ?? null, mit_einladung: mitEinladung.get(e.person_id) ?? null };
        }) };
    },
    wegVersandAblegen: (art, bezugId, personId, dokumentId) => tx(() => {
      const s = sendung(art, bezugId);
      wl.gleich(['objekt', s.objekt_id], ['dokument', dokumentId]);
      if (get('SELECT objekt_id FROM dokumente WHERE id = ?', dokumentId)?.objekt_id !== s.objekt_id) throw new Error('Dieses Dokument gehört zu einem anderen Haus.');
      db.prepare('UPDATE wegversand SET dokument_id = ?, inhalt = ? WHERE id = ?').run(dokumentId, inhalt(s, art), versandZeile(s, art, bezugId, personId));
    }),
    // When and how it went out to these owners; without a day the entry is taken back. Once everybody has the
    // invitation, the meeting knows its day: the last one, since the notice period counts for each owner.
    wegVersandEintragen: (art, bezugId, personIds, x = {}) => tx(() => {
      const s = sendung(art, bezugId);
      const am = x.am || null;
      tagPruefen(am, 'Verschickt am');
      if (am && am > ortszeit.heute()) throw new Error('Der Versand kann nicht in der Zukunft liegen.');
      if (am && art === 'protokoll' && am < s.v.datum) throw new Error('Das Protokoll kann nicht vor der Versammlung verschickt sein.');
      if (am && art === 'einladung' && am > s.v.datum) throw new Error('Die Einladung kann nicht nach der Versammlung verschickt sein.');
      if (!personIds?.length) throw new Error('Bitte die Empfänger auswählen.');
      const vorher = vollstaendig(s, art, bezugId);
      for (const pid of personIds) db.prepare('UPDATE wegversand SET versandt_am = ?, weg = ?, notiz = ? WHERE id = ?')
        .run(am, am && WEGE.includes(x.weg) ? x.weg : null, am ? String(x.notiz ?? '').trim() || null : null, versandZeile(s, art, bezugId, pid));
      if (art === 'einladung') {
        const jetzt = vollstaendig(s, art, bezugId);
        if (jetzt) db.prepare('UPDATE versammlungen SET einladung_am = ?, einladung_weg = ? WHERE id = ?').run(jetzt.map((w) => w.versandt_am).sort().at(-1), jetzt.some((w) => w.weg === 'post') ? 'post' : jetzt.some((w) => w.weg === 'email') ? 'email' : 'hand', s.v.id);
        else if (vorher) db.prepare('UPDATE versammlungen SET einladung_am = NULL WHERE id = ?').run(s.v.id);
      }
      return personIds.length;
    }),

    // ---------- the year at a glance ----------
    // jahr: the year the statement is for; the meeting and the resolution come in the year after.
    wegBlick: (objektId, jahr) => {
      wl.zugriff('objekt', objektId);
      const heute = ortszeit.heute();
      const a = mitDaten(bekannt(objektId, `a.typ = 'weg' AND substr(a.von, 1, 4) = ?`, String(jahr)));
      const topA = a && topVon(a.id);
      const v = get('SELECT * FROM versammlungen WHERE id = ?', topA?.versammlung_id ?? -1)
        ?? get(`SELECT * FROM versammlungen WHERE objekt_id = ? AND substr(datum, 1, 4) = ? AND art = 'ordentlich' ORDER BY datum DESC LIMIT 1`, objektId, String(jahr + 1)) ?? null;
      const p = mitDaten((v && bekannt(objektId, `a.typ = 'wipl' AND EXISTS (SELECT 1 FROM tops t WHERE t.abrechnung_id = a.id AND t.versammlung_id = ?)`, v.id))
        || bekannt(objektId, `a.typ = 'wipl' AND substr(a.von, 1, 4) = ?`, String(jahr + 1)));
      const beide = [a, p].filter(Boolean);
      const b = beide.map((x) => ({ a: x, b: beschlussVon(x) }));
      const ohneTreffen = !!a && !topA && gefasst(beschlussVon(a)) && !v;
      const ziel = (seite) => ({ seite, objektId, modus: 'weg' });
      const teil = (n) => (n === 0 ? 'offen' : n === beide.length ? 'fertig' : 'teil');
      const liste = (xs) => xs.map((x) => (x.typ === 'weg' ? 'Abrechnung' : 'Plan')).join(' und ');
      const gef = b.filter((x) => gefasst(x.b)), geb = beide.filter((x) => x.gebucht && !(x.typ === 'weg' && ab.abrechnungStorniert(x)));
      const abgestimmt = v && get('SELECT 1 FROM tops WHERE versammlung_id = ? AND ergebnis IS NOT NULL', v.id);
      const war = v && (abgestimmt || (v.datum <= heute && get('SELECT 1 FROM versammlung_anwesend WHERE versammlung_id = ?', v.id)));
      const prot = v && v.datum <= heute ? sendung('protokoll', v.id) : null;
      const protStand = prot ? (vollstaendig(prot, 'protokoll', v.id) ? 'fertig' : versandZeilen(prot, 'protokoll', v.id).size ? 'teil' : 'offen') : 'offen';
      // Papers filed for everybody, but not sent: that is done outside the program.
      const nurNochSenden = (art) => {
        const s = sendung(art, v.id), z = versandZeilen(s, art, v.id);
        return s.empfaenger.length > 0 && s.empfaenger.every((e) => z.get(e.person_id)?.dokument_id || z.get(e.person_id)?.versandt_am);
      };
      const umlauf = beide.map((x) => umlaufVon(x.id)).find((u) => u && !u.abgeschlossen_am);
      const umlaufWer = umlauf && umlaufDran(umlauf, umlaufStand(umlauf).offen);
      const wer = {
        abrechnung: { wer: 'du' },
        einladung: v && !v.einladung_am && nurNochSenden('einladung') ? { wer: 'draussen', danach: 'Verschicke die Einladungen und trage den Tag ein.' }
          : { wer: 'du', danach: 'Mietshaus schreibt je Eigentümer eine Einladung mit Anlagen und legt sie ab. Verschicken musst du sie selbst.' },
        versammlung: { wer: 'draussen', faellig: v?.datum ?? null },
        beschluss: umlaufWer ? { ...umlaufWer, text: undefined } : { wer: 'du', danach: 'Mietshaus trägt ihn in die Beschluss-Sammlung ein.' },
        buchung: { wer: 'du', danach: 'Mietshaus bucht das Ergebnis auf die Hausgeldkonten und stellt beim Plan das Hausgeld um. Eingezogen wird nichts.' },
        protokoll: prot && nurNochSenden('protokoll') ? { wer: 'draussen', danach: 'Verschicke das Protokoll und trage den Tag ein.' }
          : { wer: 'du', danach: 'Mietshaus schreibt das Protokoll je Eigentümer und legt es ab. Verschicken musst du es selbst.' },
      };
      const schritte = [
        { key: 'abrechnung', titel: 'Abrechnung', stand: a ? 'fertig' : 'offen', text: a ? (p ? `mit Plan ${jahrVon(p)}` : 'ohne Wirtschaftsplan') : 'noch nicht gespeichert', ziel: ziel('wegabr') },
        { key: 'einladung', titel: 'Einladung', stand: ohneTreffen ? 'entfällt' : v?.einladung_am ? 'fertig' : 'offen', text: ohneTreffen ? 'ohne Versammlung beschlossen' : v?.einladung_am ? `verschickt ${tag(v.einladung_am)}` : v ? `für ${tag(v.datum)}` : 'kein Termin', ziel: ziel('versammlungen') },
        { key: 'versammlung', titel: 'Versammlung', stand: ohneTreffen ? 'entfällt' : war ? 'fertig' : 'offen', text: ohneTreffen ? 'ohne Versammlung beschlossen' : v ? tag(v.datum) : 'kein Termin', ziel: ziel('versammlungen') },
        { key: 'beschluss', titel: 'Beschluss', stand: teil(gef.length), text: gef.length ? liste(gef.map((x) => x.a)) : 'offen', ziel: ziel(gef.length ? 'beschluesse' : 'versammlungen') },
        { key: 'buchung', titel: 'Buchung', stand: teil(geb.length), text: geb.length ? liste(geb) : 'nach dem Beschluss', ziel: ziel(geb.some((x) => x.typ === 'weg') && p ? 'wipl' : 'wegabr') },
        { key: 'protokoll', titel: 'Protokoll', stand: ohneTreffen ? 'entfällt' : protStand, text: ohneTreffen ? 'ohne Versammlung beschlossen' : protStand === 'fertig' ? 'verschickt' : 'nach der Versammlung', ziel: ziel('versammlungen') },
      ].map(({ text, ...s }) => ({ ...s, ...wer[s.key], text, tun: tun('weg', s) }));
      return { jahr, begonnen: !!(a || v), versammlung_id: v?.id ?? null, naechster: schritte.find((x) => x.stand !== 'fertig' && x.stand !== 'entfällt')?.key ?? null, schritte };
    },
  };
};
module.exports.stand = stand;
