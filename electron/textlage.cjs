// Pieces of text with their place on the page → lines as the eye reads them. Forms and tables are often stored column by
// column, or the label here and what was filled in there; beside each other they make sense again (F-150).
// Pieces: { t, x, y, b, h } – left, middle (from the top), width, height in one unit. breit: page width in units of h.
function zeilenAus(stuecke) {
  const zeilen = [];
  for (const s of stuecke.filter((x) => x.t.trim()).sort((a, b) => a.y - b.y || a.x - b.x)) {
    const z = zeilen.findLast((l) => Math.abs(l.y - s.y) < Math.min(l.h, s.h) * 0.5);
    if (z) z.teile.push(s); else zeilen.push({ y: s.y, h: s.h, teile: [s] });
  }
  return zeilen.sort((a, b) => a.y - b.y).map((z) => {
    let text = '', ende = null;
    for (const s of z.teile.sort((a, b) => a.x - b.x)) {
      const luecke = ende == null ? 0 : (s.x - ende) / (s.hx ?? s.h);
      text += (ende == null ? '' : luecke > 1.5 ? '   ' : luecke > 0.12 && !/\s$/.test(text) && !/^\s/.test(s.t) ? ' ' : '') + s.t;
      ende = Math.max(ende ?? 0, s.x + s.b);
    }
    return text.trimEnd();
  }).join('\n');
}

// A scan: the lines kept with their place (shares of the page), the other pages as read. verhaeltnis: height / width of a sheet.
function textAusLayout(text, layout, verhaeltnis = 1.414) {
  if (!layout?.length) return text;
  return String(text ?? '').split('\f').map((seite, i) => {
    const l = layout.filter((z) => z.s === i + 1);
    return l.length ? zeilenAus(l.map((z) => ({ t: z.t, x: z.x, y: z.y + z.h / 2, b: z.b, h: z.h, hx: z.h * verhaeltnis }))) : seite;
  }).join('\n\f\n');
}
// Some PDFs hide which letters their font draws; their text is then control characters and signs without meaning.
const wirr = (text) => { const t = text.replace(/\s/g, ''); return (t.match(/[\u0000-\u001f\u007f-\u009f\ue000-\uf8ff\ufffd]/g) ?? []).length > t.length * 0.05; };

module.exports = { zeilenAus, textAusLayout, wirr };
