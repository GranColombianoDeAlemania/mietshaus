// Proposals that build on one another (E-40): Claude suggests a house, a tenant and their lease before any of them exists.
// Until then „V12“ stands for what proposal 12 will create, „V12.2“ for its second part (the second unit of a house, the
// second document put together from pages). When a proposal is accepted, the references become the real numbers.
const MUSTER = /^V(\d+)(?:\.(\d+))?$/;
// quelle_dokument_id only names the paper a value comes from; it is shown to the user and never saved.
const FELDER = { person_id: 'person', person2_id: 'person', objekt_id: 'objekt', einheit_id: 'einheit', dokument_id: 'dokument' };
const NAMEN = { person: 'keine Person', objekt: 'kein Haus', einheit: 'keine Einheit', dokument: 'kein Dokument' };
const istBezug = (x) => typeof x === 'string' && MUSTER.test(x);

// What a proposal creates at this place: its kind and the arguments of that part.
function teil(v, nr) {
  const a = JSON.parse(v.argumente);
  if (v.werkzeug === 'person_anlegen' && !nr) return { art: 'person', a };
  if (v.werkzeug === 'einheit_anlegen' && !nr) return { art: 'einheit', a };
  if (v.werkzeug === 'objekt_anlegen') return nr ? { art: 'einheit', a: a.einheiten?.[nr - 1], haus: a.bezeichnung } : { art: 'objekt', a };
  if (v.werkzeug === 'seiten_ordnen') return { art: 'dokument', a: a.ergebnisse[(nr || 1) - 1] };
  return { art: null, a: null };
}

function bezug(db, ref, art) {
  const [, id, nr] = MUSTER.exec(ref);
  const v = db.vorschlag(Number(id));
  if (!v) throw new Error(`Vorschlag ${id} gibt es nicht.`);
  const t = teil(v, Number(nr) || 0);
  if (t.art !== art || !t.a) throw new Error(`Aus ${ref} entsteht ${NAMEN[art]}.`);
  return { ...t, v, stelle: nr ?? (art === 'dokument' ? '1' : '') };
}

// The arguments with every reference replaced by its number. offenLassen: one still waiting stays as it is.
function aufloesen(db, x, { offenLassen = false } = {}, feld = null) {
  if (Array.isArray(x)) return x.map((y) => aufloesen(db, y, { offenLassen }));
  if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, y]) => [k, aufloesen(db, y, { offenLassen }, k)]));
  if (!FELDER[feld] || !istBezug(x)) return x;
  const b = bezug(db, x, FELDER[feld]);
  if (b.v.status === 'verworfen') throw new Error(`Das baut auf Vorschlag ${b.v.id} auf, der verworfen wurde: ${b.v.beschreibung}`);
  const id = JSON.parse(b.v.ergebnis_ids ?? '{}')[b.stelle];
  if (b.v.status === 'uebernommen' && id) return id;
  if (offenLassen) return x;
  throw new Error(`Bitte zuerst Vorschlag ${b.v.id} übernehmen: ${b.v.beschreibung}`);
}

// The numbers of the open proposals these arguments build on.
function offene(db, x) {
  const out = new Set();
  const suche = (y, feld) => { if (Array.isArray(y)) y.forEach((z) => suche(z)); else if (y && typeof y === 'object') Object.entries(y).forEach(([k, z]) => suche(z, k));
    else if (FELDER[feld] && istBezug(y)) { const id = Number(MUSTER.exec(y)[1]); if (db.vorschlag(id)?.status === 'offen') out.add(id); } };
  suche(x);
  return [...out];
}

const kurzname = { person: (a) => [a.firma, [a.vorname, a.nachname].filter(Boolean).join(' ')].filter(Boolean).join(', '), objekt: (a) => a.bezeichnung, einheit: (a) => a.bezeichnung, dokument: (a) => a.titel };
function nameVon(db, ref, art) {
  const b = bezug(db, ref, art);
  return `${kurzname[art](b.a)}${b.haus ? ` (${b.haus})` : ''} (neu, Vorschlag ${b.v.id})`;
}

const ohneQuelle = ({ quelle_dokument_id, ...a }) => a;

module.exports = { ohneQuelle, offene, istBezug, bezug, aufloesen, nameVon };
