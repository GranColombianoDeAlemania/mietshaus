// Width and height of an image from its header, before anything decodes it (F-062): a few hundred bytes of PNG can
// claim 40 000 × 40 000 pixels, which decoded needs gigabytes. Formats: PNG, JPEG, GIF, BMP, WebP, TIFF.
// Returns { breite, hoehe } or null when the header is not recognised.

// Larger images are not decoded: 100 megapixels are 400 MB as RGBA, well above any phone photo (48 MP).
const MAX_BILD_PIXEL = 100_000_000;

function masse(b) {
  if (!b || b.length < 16) return null;
  // PNG: signature, then the IHDR chunk with width and height (big-endian).
  if (b.readUInt32BE(0) === 0x89504e47 && b.toString('latin1', 12, 16) === 'IHDR' && b.length >= 24) return { breite: b.readUInt32BE(16), hoehe: b.readUInt32BE(20) };
  // GIF: logical screen size (little-endian).
  if (b.toString('latin1', 0, 3) === 'GIF') return { breite: b.readUInt16LE(6), hoehe: b.readUInt16LE(8) };
  // BMP: BITMAPINFOHEADER (height may be negative for top-down images).
  if (b.toString('latin1', 0, 2) === 'BM' && b.length >= 26) return { breite: Math.abs(b.readInt32LE(18)), hoehe: Math.abs(b.readInt32LE(22)) };
  // WebP: RIFF container with a VP8 / VP8L / VP8X chunk.
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' && b.length >= 30) {
    const art = b.toString('latin1', 12, 16);
    if (art === 'VP8X') return { breite: 1 + b.readUIntLE(24, 3), hoehe: 1 + b.readUIntLE(27, 3) };
    if (art === 'VP8L') { const v = b.readUInt32LE(21); return { breite: 1 + (v & 0x3fff), hoehe: 1 + ((v >> 14) & 0x3fff) }; }
    if (art === 'VP8 ') return { breite: b.readUInt16LE(26) & 0x3fff, hoehe: b.readUInt16LE(28) & 0x3fff };
    return null;
  }
  // JPEG: walk the segments up to the first start-of-frame marker.
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { breite: b.readUInt16BE(i + 7), hoehe: b.readUInt16BE(i + 5) };
      i += 2 + b.readUInt16BE(i + 2);
    }
    return null;
  }
  // TIFF: first image directory, tags 256 (width) and 257 (height).
  const tiff = b.toString('latin1', 0, 2);
  if ((tiff === 'II' || tiff === 'MM') && b.length >= 8) {
    const le = tiff === 'II';
    const u16 = (o) => (le ? b.readUInt16LE(o) : b.readUInt16BE(o));
    const u32 = (o) => (le ? b.readUInt32LE(o) : b.readUInt32BE(o));
    if (u16(2) !== 42) return null;
    const ifd = u32(4);
    if (ifd + 2 > b.length) return null;
    const r = {};
    for (let k = 0, n = u16(ifd); k < n && ifd + 2 + k * 12 + 12 <= b.length; k++) {
      const e = ifd + 2 + k * 12;
      const tag = u16(e);
      if (tag !== 256 && tag !== 257) continue;
      const wert = u16(e + 2) === 3 ? u16(e + 8) : u32(e + 8);
      r[tag === 256 ? 'breite' : 'hoehe'] = wert;
    }
    return r.breite && r.hoehe ? r : null;
  }
  return null;
}

// Throws when the image is too large to decode; otherwise returns its size (or null when unknown).
function pruefen(b) {
  const m = masse(b);
  if (m && m.breite * m.hoehe > MAX_BILD_PIXEL) {
    throw new Error(`Bild zu groß zum Lesen (${m.breite} × ${m.hoehe} Pixel, höchstens ${MAX_BILD_PIXEL / 1e6} Megapixel)`);
  }
  return m;
}

module.exports = { masse, pruefen, MAX_BILD_PIXEL };
