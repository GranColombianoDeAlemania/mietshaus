# Status Testlauf

- **Branch:** `testlauf/2026-12-02` (Basis: 0.32.0, Commit 2717c2c). master unverändert.
- **Modus:** finden, reproduzieren, eindeutige Fehler beheben. Push nur dieser Branch.
- **Skills:** `autonomer-dauerlauf`, `miet-weg-fachlogik-pruefung`, `software-qualitaetspruefung` sind auf diesem Rechner nicht vorhanden (weder ~/.claude/skills noch .claude/skills) – gearbeitet wird nach den Prüfdimensionen A–L des Auftrags.

## Baseline (2026-12-02)
- `npm test`: grün – tsc ok, Rechentest 812, Sicherung 31, Claude/Rückgängig 33, Server 204, FinTS 23 Prüfungen, 0 falsch.
- Klicktest (letzter Lauf vor dem Testlauf): 0 Fehler.
- Linter: keiner im Projekt (kein ESLint/Biome) – Typprüfung `tsc --noEmit` ersetzt ihn teilweise.
- `npm audit`: Funde in Abhängigkeiten (siehe F-001).

## Stand
- Startphase abgeschlossen. Prüfrunde 1 läuft (Backlog von oben).

## Nächste fünf Schritte
1. B-01 Festschreibung über die API umgehbar?
2. B-02 Offene Posten: Summe offen − Guthaben = Kontosaldo (zufällige Folgen)
3. B-03 Betriebskosten: Summe der Anteile = Gesamtkosten, centgenau
4. B-04 Fälligkeit „3. Werktag“ (Samstag, Feiertage)
5. B-05 WEG-Abrechnung und Wirtschaftsplan: Summen

## Zähler
- Funde: 1 (kritisch 0, hoch 0, mittel 1, niedrig 0) · behoben: 0 · Backlog-Punkte erledigt: 0
