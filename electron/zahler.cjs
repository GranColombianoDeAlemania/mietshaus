// Who pays for whom (E-26): besides the tenant's own IBAN an account can have other payers – parents, an office, a guardian.
// An office pays for several tenants from one account: then only its reference (customer number) or the tenant's name in the
// purpose tells them apart, and without either a line is never „sicher“. Also here: lines of a statement not booked yet (they
// stay until booked or set aside) and one statement over several houses that share a bank account.

const norm = (s) => String(s ?? '').replace(/\s/g, '').toUpperCase();
const flach = (s) => String(s ?? '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
// A whole word or phrase, not a part of a word („Hahn“ is not in „Hahnemann“).
const wortIn = (text, wort) => {
  const w = flach(wort).trim();
  return !!w && ` ${flach(text).replace(/[^a-z0-9]+/g, ' ')} `.includes(` ${w.replace(/[^a-z0-9]+/g, ' ').trim()} `);
};
// Payers that pay for more than one person: offices, guardians, associations, companies.
const SAMMELZAHLER = /jobcenter|\bagentur\b|arbeitsagentur|bundesagentur|amt\b|\bamt|kasse\b|landkreis|\bkreis\b|\bstadt\b|gemeinde|bezirk|behoerde|betreu|stiftung|\be\.? ?v\b|\bggmbh\b|\bgmbh\b|\bag\b|caritas|diakonie|wohngeld|sozial/;
const istSammelzahler = (name) => SAMMELZAHLER.test(flach(name));

// References in a purpose: tokens with at least four digits that are neither a date, a year, an amount nor an IBAN.
function kennungen(text) {
  const rein = String(text ?? '').toUpperCase().replace(/\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,3})?\b/g, ' ')
    .replace(/\b\d{1,2}\.\d{1,2}\.(?:\d{2,4})?/g, ' ').replace(/\b\d{4}-\d{2}(?:-\d{2})?\b/g, ' ').replace(/\b\d{1,2}[./]\d{4}\b/g, ' ')
    .replace(/\d+(?:\.\d{3})*,\d{2}\b/g, ' ');
  return [...new Set((rein.match(/[A-Z0-9][A-Z0-9/-]*/g) ?? []).map((t) => t.replace(/[/-]+$/, '')))]
    .filter((t) => (t.match(/\d/g) ?? []).length >= 4 && !/^(19|20)\d\d$/.test(t));
}

// Which account an incoming payment belongs to. konten: person accounts { id, iban, nachname }, zahler: { konto_id, iban, name, kennung },
// kennung: null = none known, '' = the references change every time, else the tokens that must all be there.
// Returns null (nobody), { konto_id: null, grund } (several possible) or { konto_id, sicher, wer, grund }.
function bestimmen(u, konten, zahler) {
  const konto = new Map(konten.map((k) => [k.id, k]));
  const eigene = u.iban ? konten.filter((k) => norm(k.iban) && norm(k.iban) === norm(u.iban)) : [];
  const treffer = zahler.filter((z) => konto.has(z.konto_id) && (z.iban ? norm(z.iban) === norm(u.iban) : wortIn(u.name, z.name)));
  if (!eigene.length && !treffer.length) return null;
  if (!treffer.length) return { konto_id: eigene[0].id, sicher: true, wer: 'IBAN' };
  const kand = [...new Set([...eigene.map((k) => k.id).slice(0, 1), ...treffer.map((z) => z.konto_id)])].map((id) => konto.get(id));
  const perKennung = [...new Set(treffer.filter((z) => z.kennung && z.kennung.split(' ').every((t) => wortIn(u.zweck, t))).map((z) => z.konto_id))];
  const genannt = kand.filter((k) => wortIn(u.zweck, k.nachname));
  const fremd = konten.filter((k) => !kand.includes(k) && wortIn(u.zweck, k.nachname) && !genannt.some((g) => flach(g.nachname) === flach(k.nachname)));
  if (perKennung.length === 1 && !fremd.length && genannt.every((k) => k.id === perKennung[0])) return { konto_id: perKennung[0], sicher: true, wer: 'Zahler und Kennung' };
  if (perKennung.length === 1) return { konto_id: perKennung[0], sicher: false, wer: 'Zahler', grund: 'Kennung bekannt, aber der Zweck nennt jemand anderen – bitte prüfen' };
  if (genannt.length === 1 && !fremd.length) return { konto_id: genannt[0].id, sicher: true, wer: 'Zahler und Name' };
  if (!genannt.length && fremd.length === 1) return { konto_id: fremd[0].id, sicher: false, wer: 'Name', grund: 'Der Zahler ist für jemand anderen bekannt, der Zweck nennt aber diesen Namen – bitte prüfen' };
  if (kand.length === 1) {
    const z = treffer.find((x) => x.konto_id === kand[0].id);
    const selbst = wortIn(u.name, kand[0].nachname);
    const sicher = !fremd.length && !istSammelzahler(u.name) && (selbst || z.kennung == null);
    return { konto_id: kand[0].id, sicher, wer: eigene.length ? 'IBAN' : 'Zahler', grund: sicher ? null : 'Zahler bekannt, aber Name oder Kennung fehlt im Zweck – bitte prüfen' };
  }
  return { konto_id: eigene[0]?.id ?? null, sicher: false, wer: 'Zahler', grund: 'Dieser Absender zahlt für mehrere – bitte wählen' };
}

// A payer seen on a booked line: kept with the account; what stays the same in the purposes becomes the reference.
function merken({ db, all }, kontoId, { iban = null, name = null, zweck = null }) {
  const n = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 80) || null;
  if (!iban && !n) return;
  const zeichen = kennungen(zweck);
  const da = all('SELECT * FROM zahler WHERE konto_id = ?', kontoId).find((z) => (iban ? norm(z.iban) === norm(iban) : !z.iban && flach(z.name) === flach(n)));
  if (!da) return void db.prepare('INSERT INTO zahler (konto_id, iban, name, kennung) VALUES (?, ?, ?, ?)').run(kontoId, iban ? norm(iban) : null, n, zeichen.join(' ') || null);
  if (da.kennung) {
    const bleibt = da.kennung.split(' ').filter((t) => zeichen.includes(t)).join(' ');
    if (bleibt !== da.kennung) db.prepare('UPDATE zahler SET kennung = ? WHERE id = ?').run(bleibt, da.id);
  }
}

function modul({ db, all, get, tx, alle }) {
  const offen = (ref) => !alle().schonGebucht(ref);

  // Rented houses a statement of this house may also belong to; those on the same bank account come first. A community of
  // owners has its own account by law, so there it stays with the one house.
  function bankHaeuser(objektId) {
    const o = get('SELECT * FROM objekte WHERE id = ?', objektId);
    if (o?.art !== 'miete') return [];
    return all(`SELECT id, bezeichnung, iban FROM objekte WHERE art = 'miete' AND archiviert IS NULL AND id <> ? ORDER BY bezeichnung`, objektId)
      .map((x) => ({ id: x.id, bezeichnung: x.bezeichnung, gleiches_konto: !!norm(o.iban) && norm(x.iban) === norm(o.iban) }));
  }
  const RANG = { grau: 0, doppelt: 1, gruen: 2, gelb: 3, rot: 4 };
  const rang = (v) => RANG[v.vermutlich_doppelt ? 'doppelt' : v.ampel];

  return {
    zahlerListe: (kontoId) => all('SELECT * FROM zahler WHERE konto_id = ? ORDER BY name, id', kontoId),
    bankHaeuser,

    // Proposals for one house or, with haeuser, over all of them: the house where a line fits best. Fits in two: to be checked.
    bankVorschlaegeAlle: (objektId, umsaetze, haeuser = false) => {
      const verworfen = new Set(all('SELECT ref FROM bank_umsaetze WHERE verworfen = 1').map((x) => x.ref));
      const ids = [objektId, ...(haeuser ? bankHaeuser(objektId).map((h) => h.id) : [])];
      const listen = ids.map((id) => alle().bankVorschlaege(id, umsaetze));
      return umsaetze.map((u, i) => {
        const v = listen.map((l, j) => ({ ...l[i], objekt_id: ids[j] }));
        const beste = Math.min(...v.map(rang));
        const gleich = v.filter((x) => rang(x) === beste);
        const x = { ...gleich[0], verworfen: verworfen.has(u.ref) };
        if (gleich.length > 1 && x.ampel === 'gruen') Object.assign(x, { ampel: 'gelb', grund: 'Passt in mehreren Häusern – bitte das Haus prüfen' });
        return x;
      });
    },

    // Books lines of one statement, each in the books of its house – all or none.
    bankBuchenAlle: (objektId, geldKontoId, zeilen, lernen) => tx(() => {
      const erlaubt = new Set([Number(objektId), ...bankHaeuser(objektId).map((h) => h.id)]);
      const je = new Map();
      for (const z of zeilen ?? []) {
        const haus = Number(z.objekt_id ?? objektId);
        if (!erlaubt.has(haus)) throw new Error('Dieses Haus gehört nicht zu diesem Kontoauszug.');
        for (const k of [z.konto_id, ...(z.teile ?? []).map((t) => t.konto_id)])
          if (k && get('SELECT objekt_id FROM konten WHERE id = ?', k)?.objekt_id !== haus) throw new Error(`Das Gegenkonto von „${String(z.name ?? z.zweck ?? '').slice(0, 40)}“ gehört zu einem anderen Haus.`);
        je.set(haus, [...(je.get(haus) ?? []), z]);
      }
      let n = 0;
      for (const [haus, liste] of je) {
        const geld = haus === Number(objektId) ? geldKontoId : get(`SELECT id FROM konten WHERE objekt_id = ? AND klasse = 'geld' AND kategorie = 'giro' AND inaktiv = 0 ORDER BY nr LIMIT 1`, haus)?.id;
        if (!geld) throw new Error('Einem Haus fehlt das Bankkonto (Konten → Geldkonten).');
        n += alle().bankBuchen(haus, geld, liste, lernen);
      }
      return n;
    }),

    // Lines of a statement that are not booked yet: kept until they are, so leaving the page loses nothing.
    bankMerken: (objektId, umsaetze) => tx(() => {
      const st = db.prepare(`INSERT INTO bank_umsaetze (objekt_id, ref, datum, daten) VALUES (?, ?, ?, ?) ON CONFLICT (ref) DO NOTHING`);
      for (const u of umsaetze ?? []) if (u.ref && offen(u.ref))
        st.run(objektId, u.ref, u.datum, JSON.stringify({ ref: u.ref, datum: u.datum, betrag_ct: u.betrag_ct, name: u.name ?? '', zweck: u.zweck ?? '', iban: u.iban ?? '' }));
    }),
    bankOffen: (objektId) => all('SELECT ref, daten FROM bank_umsaetze WHERE objekt_id = ? AND verworfen = 0 ORDER BY datum, id', objektId)
      .filter((x) => offen(x.ref)).map((x) => JSON.parse(x.daten)),
    // Set aside („nicht buchen“, e.g. booked by hand already) and back.
    bankVerwerfen: (objektId, ref, ja = true) => db.prepare('UPDATE bank_umsaetze SET verworfen = ? WHERE objekt_id = ? AND ref = ?').run(ja ? 1 : 0, objektId, ref).changes,

  };
}

module.exports = modul;
Object.assign(module.exports, { bestimmen, merken, kennungen, wortIn, istSammelzahler });
