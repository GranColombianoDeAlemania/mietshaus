// Kept apart from views/Einstellungen.tsx, which loads only when opened: the command palette needs just this list.
// The parts of the settings by the names the hints use („Einstellungen → Datensicherung“), for the command palette (⌘K):
// so a part is found without knowing its group (information architecture: no part only reachable by guessing).
export const EINSTELLUNGS_ZIELE: { gruppe: string; label: string; stichworte: string }[] = [
  { gruppe: 'allgemein', label: 'Absender und Briefkopf', stichworte: 'name adresse logo brief' },
  { gruppe: 'allgemein', label: 'Darstellung', stichworte: 'hell dunkel glas schrift farbe stil warm claude kaffee mosaik' },
  { gruppe: 'allgemein', label: 'Zusatzfelder', stichworte: 'eigene felder' },
  { gruppe: 'benutzer', label: 'Benutzer, Rollen und Passkeys', stichworte: 'zugang einladen passwort rolle bereiche welt' },
  { gruppe: 'dokumente', label: 'Dokumenteneingang', stichworte: 'scanner ordner mail eingang' },
  { gruppe: 'dokumente', label: 'E-Mail-Versand', stichworte: 'smtp mail senden' },
  { gruppe: 'dokumente', label: 'Automatik und Bildsuche', stichworte: 'ki erkennung ocr' },
  { gruppe: 'buchhaltung', label: 'Steuerkalender, Festschreibung, Mahngebühren, Basiszins', stichworte: 'mahnung gebühr umsatzsteuer frist gobd zinsen' },
  { gruppe: 'geraete', label: 'Verbindung, Claude Desktop, Mitteilungen', stichworte: 'server push benachrichtigung mcp' },
  { gruppe: 'system', label: 'Datensicherung', stichworte: 'backup wiederherstellen sicherung' },
  { gruppe: 'system', label: 'Version und Updates', stichworte: 'update aktualisieren' },
];
export function einstellungGruppeOeffnen(gruppe: string) {
  try { localStorage.setItem('einstellungen_gruppe', gruppe); } catch {}
  window.dispatchEvent(new CustomEvent('einstellungen-gruppe', { detail: gruppe }));
}
