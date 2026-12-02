# Entscheidungen

- **E-01 (2026-12-02):** Die noch nicht veröffentlichte Version 0.32.0 wurde als erster Commit auf `testlauf/2026-12-02` gesichert, damit Tests und Fixes darauf aufbauen. master und Releases bleiben unberührt; veröffentlicht wird erst auf ausdrückliches „Push + Release“ des Eigentümers.
- **E-02:** Keine echten Daten: Für alle Tests werden erfundene Daten in Speicher-Datenbanken (`open(':memory:')`) oder Temp-Ordnern erzeugt. Kopien echter Datenbanken aus früheren Migrationstests werden im Testlauf nicht verwendet.
- **E-03:** Neue Tests kommen in `scripts/testlauf.cjs` (eigene Datei, gleiche Hilfsfunktionen wie der Rechentest), damit sie klar vom Bestand getrennt sind; am Ende wird die Datei in `npm test` aufgenommen. **Umgesetzt am 2026-12-02** (vorgezogen, damit alle weiteren Änderungen gegen die Testlauf-Prüfungen laufen; die Tests hängen nicht vom heutigen Datum ab).
- **E-04:** Externe Dienste (SMTP, FinTS, Push) nur gegen nicht erreichbare Adressen oder Mocks.
- **E-05:** Paket-Updates (F-001) werden nicht eigenmächtig eingespielt, sondern als Empfehlung berichtet.
