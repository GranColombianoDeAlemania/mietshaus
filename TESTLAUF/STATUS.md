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
- Erledigt: B-01 (F-002, F-003), B-02 (F-004, F-015), B-03 (F-005; F-008 Rechtsfrage), B-04/B-06 (F-006, F-007), B-05 grün, B-07 grün, B-09/B-10 grün, B-12 (F-009, F-010), B-13 grün, B-14 grün, F-011 (Rechte, aus B-28/F), B-16 (F-012), B-17 (F-013, F-014), B-19 (F-016), B-21 (F-017; F-018 Rechtsfrage), B-23 (F-019, F-020, F-021, F-022), B-20 (F-023), B-26 (F-025, Sonderumlage grün), B-27 (F-024), B-29 (F-026, F-027, F-029; F-028 und F-030 Risiken), B-08 (F-031; F-032 Risiko), B-15 (F-033, F-034; F-035 Verbesserung), B-11 grün (F-036 Verbesserung), B-24 (F-037), B-25 (F-038, F-040; F-039 und F-041 Risiken), B-18 grün (F-042 Rechtsfrage, F-043 Risiko), B-22 (F-044, F-046; F-045 Risiko), B-28 (F-047). Backlog Runde 1 damit leer. Runde 2: R2-S Stichtage (F-048–F-052; F-053 Rechtsfrage), R2-R Rollen quer grün (kein Fund; Regressionstest mit Gegenprobe), R2-N Nebenläufigkeit (F-054, F-055 behoben; F-056 Risiko), R2-M Mutationsprüfung (37 Mutationen, alle erkannt; F-057 behoben, F-058 Rechtsfrage), R2-W Wiedervorlage offener Funde: Aus F-056 heraus F-059 und F-060 behoben. F-001 hat einen neuen Beleg, die CI bricht seit 01.12. am Audit ab (Release-Blocker, Frage an den Eigentümer). Die übrigen 14 sind ohne neuen Beleg; F-039 bleibt im Alltag unerreichbar, weil Name und Zweck zusammen höchstens etwa 285 Byte ergeben. Zweite Suche zu F-060: Kündigungsschreiben, Übergabeprotokoll mit Zähler- und Schlüsselliste, Projektrechnung im Bankimport, behoben. R2-E Ablauf über den Server: 9 Prüfungen grün, kein Fund. Die Kautionsverrechnung bucht bewusst nicht, ausgeglichen wird über den Geldeingang; R2-H Hintergrundjobs: F-059 Nachtrag (Hauszuordnung aus dem Text), F-061 (Dauerausgabe im festgeschriebenen Zeitraum hielt alle übrigen an), Automatik, Bildsuche, Erinnerungen, Kalender-Abo und FinTS ohne weiteren Fund; die Anlage V zählt Kautionen nicht als Einnahme.
- Letzter Commit: Paket 1 und 2 auf Auftrag des Eigentümers – F-001 (cross-spawn, CI-Audit grün), F-062 (Grenzen der Analyse, Status „läuft“), F-063 (archivtest), F-061 Nachtrag (Cockpit), F-045 (Teilindex, 5,8 s → 0,5 s). `npm test` grün: Rechentest 813, Testlauf 259, Server 225.

## Nächste fünf Schritte
1. Runde 2: Robustheit der Eingaben über den Server (Grenzwerte, Unicode, kaputte Dateien, sehr lange Texte)
2. Runde 2: Hintergrundjobs gegen laufende Anfragen – Doppelanlagen, Kontext
3. Runde 2: Mutationsprüfung zweite Welle (Buchhaltung, Offene Posten, WEG-Abrechnung, Wirtschaftsplan)
4. Runde 2: Ablauf WEG über den Server (Wirtschaftsplan → Hausgeld-Soll → Jahresabrechnung → Beschluss → Sonderumlage)
5. Runde 2: Robustheit Teil 2 – Server-Eingaben: kaputtes JSON, Unicode und NUL in Namen, Dateinamen beim Hochladen, sehr lange Texte, Typprüfung der Betragsfelder (_ct) beim allgemeinen Speichern

## Zähler
- Funde: 63 (kritisch 0, hoch 10, mittel 26, niedrig 27; offen 5 Rechtsfragen, 7 Risiken, 2 Verbesserungen) · behoben: 49 · Runde 1: 29 Backlog-Punkte erledigt · Runde 2: 7 Perspektiven erledigt (Stichtage, Rollen, Nebenläufigkeit, Mutationsprüfung, Wiedervorlage, Ablauf Miete, Hintergrundjobs)
