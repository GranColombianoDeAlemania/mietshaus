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
- Erledigt: B-01 (F-002, F-003), B-02 (F-004, F-015), B-03 (F-005; F-008 Rechtsfrage), B-04/B-06 (F-006, F-007), B-05 grün, B-07 grün, B-09/B-10 grün, B-12 (F-009, F-010), B-13 grün, B-14 grün, F-011 (Rechte, aus B-28/F), B-16 (F-012), B-17 (F-013, F-014), B-19 (F-016), B-21 (F-017; F-018 Rechtsfrage), B-23 (F-019, F-020, F-021, F-022), B-20 (F-023), B-26 (F-025, Sonderumlage grün), B-27 (F-024), B-29 (F-026, F-027, F-029; F-028 und F-030 Risiken), B-08 (F-031; F-032 Risiko), B-15 (F-033, F-034; F-035 Verbesserung), B-11 grün (F-036 Verbesserung), B-24 (F-037), B-25 (F-038, F-040; F-039 und F-041 Risiken).
- Letzter Commit: Testlauf B-25 GiroCode (F-038, F-040). `npm test` grün: Rechentest 813, Sicherung 31, Claude/Rückgängig 33, Server 214, FinTS 23, Testlauf 177.

## Nächste fünf Schritte
1. B-18 Teilmonate (Ein-/Auszug, Umlage tagesgenau)
2. B-22 Leistung (große Bestände)
3. B-28 Sitzungen (Ablauf, Abmelden, Gerätewechsel)
4. Runde 2: Stichtage (Jahreswechsel, Schaltjahr, Zeitumstellung) quer über alle Rechenkerne
5. Runde 2: Rollen quer (Beirat, Eigentümer, Mieter-Zugang) über alle schreibenden Aufrufe

## Zähler
- Funde: 41 (kritisch 0, hoch 9, mittel 18, niedrig 14; davon 2 Rechtsfragen, 6 Risiken offen) · behoben: 31 · Backlog-Punkte erledigt: 26
