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
- Erledigt: B-01 (F-002, F-003), B-02 (F-004, F-015), B-03 (F-005; F-008 Rechtsfrage), B-04/B-06 (F-006, F-007), B-05 grün, B-07 grün, B-09/B-10 grün, B-12 (F-009, F-010), B-13 grün, B-14 grün, F-011 (Rechte, aus B-28/F), B-16 (F-012), B-17 (F-013, F-014), B-19 (F-016), B-21 (F-017; F-018 Rechtsfrage).
- Letzter Commit: F-017 (2ed7702). `npm test` grün: Rechentest 813, Sicherung 31, Claude/Rückgängig 33, Server 208, FinTS 23; Testlauf 63.

## Nächste fünf Schritte
1. B-23 Rückgängig: Konsistenz bei Buchungsgruppen und Zuordnungen
2. B-20 Deutsche Zahlenformate (parseCent, parseZahl)
3. B-26/B-27 Rücklage, Sonderumlage, Tilgungsplan centgenau
4. B-29 Regeln, die nur die Oberfläche prüft (Beschluss unter Anfechtung, Vertrag mit Buchungen löschen)
5. B-08 Kaution § 551

## Zähler
- Funde: 18 (kritisch 0, hoch 5, mittel 8, niedrig 5; davon 2 Rechtsfragen, 1 Risiko offen) · behoben: 15 · Backlog-Punkte erledigt: 16
