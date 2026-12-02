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
- Prüfrunde 1 abgeschlossen (Backlog leer). Prüfrunde 2 läuft: Perspektiven quer über alle Kerne.
- Erledigt: B-01 (F-002, F-003), B-02 (F-004, F-015), B-03 (F-005; F-008 Rechtsfrage), B-04/B-06 (F-006, F-007), B-05 grün, B-07 grün, B-09/B-10 grün, B-12 (F-009, F-010), B-13 grün, B-14 grün, F-011 (Rechte, aus B-28/F), B-16 (F-012), B-17 (F-013, F-014), B-19 (F-016), B-21 (F-017; F-018 Rechtsfrage), B-23 (F-019, F-020, F-021, F-022), B-20 (F-023), B-26 (F-025, Sonderumlage grün), B-27 (F-024), B-29 (F-026, F-027, F-029; F-028 und F-030 Risiken), B-08 (F-031; F-032 Risiko), B-15 (F-033, F-034; F-035 Verbesserung), B-11 grün (F-036 Verbesserung), B-24 (F-037), B-25 (F-038, F-040; F-039 und F-041 Risiken), B-18 grün (F-042 Rechtsfrage, F-043 Risiko), B-22 (F-044, F-046; F-045 Risiko), B-28 (F-047). Backlog Runde 1 damit leer. Runde 2: R2-S Stichtage (F-048–F-052; F-053 Rechtsfrage), R2-R Rollen quer grün (kein Fund; Regressionstest mit Gegenprobe), R2-N Nebenläufigkeit läuft: F-054 (zwei Ersteinrichtungen) behoben.
- Letzter Commit: Testlauf Runde 2 Nebenläufigkeit, Ersteinrichtung (F-054). Servertest 215 grün, Gegenprobe rot.

## Nächste fünf Schritte
1. Runde 2: Nebenläufigkeit – zwei gleichzeitige Anfragen über den Server (Einrichten: Prüfung vor `await jsonLesen`, doppelte Buchung, gleichzeitiges Speichern)
2. Runde 2: Mutationsprüfung der Rechenkerne (Rundung, Vergleichsoperatoren) – fangen die Tests absichtliche Fehler?
3. Runde 2: Wiedervorlage offener Funde (F-028 bis F-053) mit frischem Blick
4. Runde 2: Ablauf von Anfang bis Ende über den Server (Kündigung → Auszug → Kaution → NK-Abrechnung → Buchung)
5. Runde 2: Robustheit der Eingaben über den Server (Grenzwerte, Unicode, kaputte Dateien, sehr lange Texte)

## Zähler
- Funde: 54 (kritisch 0, hoch 10, mittel 22, niedrig 22; offen 4 Rechtsfragen, 8 Risiken, 2 Verbesserungen) · behoben: 40 · Runde 1: 29 Backlog-Punkte erledigt · Runde 2: 2 Perspektiven erledigt (Stichtage, Rollen)
