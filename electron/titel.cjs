// A title that says what a paper is (E-45): „Rechnung Kesselbau Nord GmbH, 14.03.2025“ instead of „Scan_0047“.
// Only names a scanner, camera or download gave are replaced; a name somebody chose stays.
const GERAET = /^(?:(?:scan\w*|img|image|dsc\w?|pxl|photo|foto|bild|doc|dok|document|dokument|datei|file|unbenannt|untitled|download|anhang|attachment|whatsapp|kopie|seite|page|pdf|mail|noname|von|vom|at|um|uhr|am|pm|wa)(?![a-zäöüß])|[\d\s._\-():+~]|[a-f0-9]{8,}(?![a-zäöüß]))+$/i;
const ohneEndung = (name) => String(name ?? '').replace(/\.[^.]+$/, '');

// Does this title come from a device – and not from a person?
const vomGeraet = (titel, name) => !titel || (GERAET.test(titel) && (!name || titel === name || titel === ohneEndung(name) || GERAET.test(ohneEndung(name))));

// The proposal from what is known: kind, sender, date. Without the kind and one more thing there is none.
function titelVorschlag(d) {
  if (!d?.typ || d.typ === 'Foto' || !(d.absender || d.datum)) return null;
  const absender = String(d.absender ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return [[d.typ, absender].filter(Boolean).join(' '), d.datum && d.datum.split('-').reverse().join('.')].filter(Boolean).join(', ');
}

module.exports = { vomGeraet, titelVorschlag };
