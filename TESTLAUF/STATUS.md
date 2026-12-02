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
- Erledigt: B-01 (F-002, F-003 behoben), B-02 (F-004 behoben), B-03 (F-005 behoben, F-008 Rechtsfrage), B-04/B-06 (F-006, F-007 behoben; Kalender und Kündigungsfristen geprüft, grün).

## Nächste fünf Schritte
1. B-05 WEG-Abrechnung und Wirtschaftsplan: Summen centgenau
2. B-07 Mieterhöhung § 558 (Fristen, Kappung)
3. B-08 Kaution § 551
4. B-12 CSV-Formel-Injection
5. B-29 weitere Regeln, die nur die Oberfläche prüft (Beschluss unter Anfechtung u. a.)

## Zähler
- Funde: 8 (kritisch 0, hoch 3, mittel 2, niedrig 2, Rechtsfrage 1) · behoben: 6 · Backlog-Punkte erledigt: 5
