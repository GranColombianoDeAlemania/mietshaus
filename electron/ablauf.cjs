// Which running task or project a paper belongs to, and what usually comes next (E-44). Only proposals, each with its
// reason; the user's click does it. One weak sign is not enough: the same tenant may write about something else.
const norm = (s) => String(s ?? '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
const eng = (s) => norm(s).replace(/[^a-z0-9]/g, '');
const GENUG = 3, HOECHSTENS = 3;
// Words that stand in many titles and say nothing about the matter.
const ALLGEMEIN = /^(?:schaden|schaeden|reparatur|reparieren|defekt|kaputt|wohnung|mieter|mieterin|vermieter|rechnung|angebot|auftrag|anfrage|schreiben|bitte|termin|pruefen|erneuern|austauschen|haus|strasse|einheit|projekt|sanierung|geschoss|obergeschoss|erdgeschoss|dachgeschoss|links|rechts|widerspruch|kuendigung|verwaltung|nicht|wieder|immer|unterlagen)$/;

// The page where a paper of this kind is entered. The house must be known.
function weiter(d, text) {
  if (!d.objekt_id) return null;
  const t = norm(text);
  if (d.typ === 'Zählerablesung') return { seite: 'zaehler', text: 'Zählerstand eintragen' };
  if (d.typ === 'Versicherung') return { seite: 'versicherungen', text: 'Versicherung eintragen' };
  if (d.typ === 'Mietvertrag') return { seite: 'vertraege', text: 'Mietvertrag eintragen' };
  if (d.typ === 'Protokoll' && /uebergabe/.test(t)) return { seite: 'uebergabe', text: 'Übergabe eintragen' };
  if (d.typ === 'Vertrag' && /darlehen/.test(t)) return { seite: 'darlehen', text: 'Darlehen eintragen' };
  return null;
}

module.exports = function ablauf({ all, wl, PERSON_NAME }) {
  // Both worlds never mix: a paper is only offered to tasks and projects of its own.
  const passtZurWelt = (dokumentId) => {
    const jetzt = wl.aktuelle() ?? wl.von('dokument', dokumentId);
    return (art, id) => { const w = wl.von(art, id); return !jetzt || jetzt === 'beide' || !w || w === 'beide' || w === jetzt; };
  };

  function laufend(d, text) {
    if (d.vorgang_id || d.projekt_id) return [];
    const inWelt = passtZurWelt(d.id), t = norm(text), absender = eng(d.absender);
    const liste = [
      ...all(`SELECT id, titel, objekt_id, einheit_id, person_id, beschreibung FROM vorgaenge WHERE status <> 'erledigt' AND coalesce(kategorie, '') <> 'Einkauf'`).map((v) => ({ ...v, art: 'vorgang' })),
      ...all(`SELECT id, titel, objekt_id, einheit_id, NULL AS person_id, beschreibung FROM projekte WHERE status <> 'abgeschlossen'`).map((p) => ({ ...p, art: 'projekt' })),
    ].filter((v) => !(d.objekt_id && v.objekt_id && d.objekt_id !== v.objekt_id) && !(d.einheit_id && v.einheit_id && d.einheit_id !== v.einheit_id) && inWelt(v.art, v.id));
    if (!liste.length) return [];
    // Words of a title, and in how many titles each stands: a rare one names the matter.
    const worte = (v) => [...new Set(norm(v.titel).match(/[a-z]{5,}/g) ?? [])].filter((w) => !ALLGEMEIN.test(w));
    const haeufig = new Map();
    for (const v of liste) for (const w of worte(v)) haeufig.set(w, (haeufig.get(w) ?? 0) + 1);
    const nachId = (zeilen) => { const m = new Map(); for (const z of zeilen) { if (!m.has(z.id)) m.set(z.id, []); m.get(z.id).push(z); } return m; };
    const firmen = {
      vorgang: nachId(all(`SELECT v.vorgang_id AS id, v.person_id, v.betrag_ct, coalesce(v.firma, ${PERSON_NAME}) AS name FROM vorgangsposten v LEFT JOIN personen p ON p.id = v.person_id`)),
      projekt: nachId(all(`SELECT v.projekt_id AS id, v.person_id, v.betrag_ct, coalesce(v.firma, ${PERSON_NAME}) AS name FROM projektposten v LEFT JOIN personen p ON p.id = v.person_id`)),
    };
    const dabei = (art) => new Set(absender.length > 3 ? all(`SELECT ${art}_id AS id, absender FROM dokumente WHERE ${art}_id IS NOT NULL AND status <> 'papierkorb' AND absender IS NOT NULL AND id <> ?`, d.id)
      .filter((x) => eng(x.absender) === absender).map((x) => x.id) : []);
    const schon = { vorgang: dabei('vorgang'), projekt: dabei('projekt') };
    return liste.map((v) => {
      let punkte = 0;
      const grund = [];
      const firma = (firmen[v.art].get(v.id) ?? []).filter((f) => (f.person_id && f.person_id === d.person_id) || (absender.length > 3 && eng(f.name) === absender));
      if (firma.length) {
        punkte += 3; grund.push(`${firma[0].name} arbeitet daran`);
        if (d.betrag_ct && firma.some((f) => f.betrag_ct === d.betrag_ct)) { punkte += 2; grund.push('gleicher Betrag'); }
      } else if (schon[v.art].has(v.id)) { punkte += 3; grund.push('ein Schreiben dieses Absenders liegt schon dort'); }
      if (v.person_id && v.person_id === d.person_id) { punkte += 2; grund.push('dieselbe Person'); }
      else if (v.einheit_id && v.einheit_id === d.einheit_id) { punkte += 1; grund.push('dieselbe Wohnung'); }
      const thema = worte(v).filter((w) => haeufig.get(w) <= 2 && t.includes(w));
      if (thema.length) { punkte += Math.min(2, thema.length); grund.push('gleiches Thema'); }
      return { art: v.art, id: v.id, titel: v.titel, objekt_id: v.objekt_id, grund: grund.join(', '), punkte };
    }).filter((v) => v.punkte >= GENUG).sort((a, b) => b.punkte - a.punkte || b.id - a.id).slice(0, HOECHSTENS);
  }
  return { laufend, weiter };
};
