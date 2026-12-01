# Funde

Format: ID · Titel · Schwere · Typ · Ort · Reproduktion · erwartet/tatsächlich · Rechtsgrundlage (Prüfdatum) · Status

## F-001 · Bekannte Schwachstellen in Abhängigkeiten
- **Schwere:** mittel · **Typ:** RISIKO
- **Ort:** package-lock.json
- **Reproduktion:** `npm audit` (2026-12-02): 7 Funde (1 kritisch, 5 mittel, 1 niedrig), u. a. cross-spawn (kritisch), fast-xml-parser, hono/@hono/node-server, glob, minimatch.
- **Bewertung:** Die CI bricht nur bei „high“ in Laufzeit-Abhängigkeiten ab (`npm audit --omit=dev --audit-level=high`); der kritische Fund betrifft eine Entwicklungsabhängigkeit. Laufzeit-Funde (mittel/niedrig) sind im Server erreichbar, wenn die betroffenen Pakete Eingaben von außen verarbeiten (fast-xml-parser: E-Rechnungen; hono: MCP-SDK).
- **Status:** offen (Paket-Updates nicht eigenmächtig – Risiko für Laufzeitverhalten; Empfehlung im Bericht).
