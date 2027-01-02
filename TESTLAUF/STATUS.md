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
- Voriger Release: 0.37.0 mit E-22 (Zugang mit Code und Notfallcodes, 33 neue Briefvorlagen, 39 Buchungsvorlagen, Liste „Zu prüfen“) und E-23 (Stil „Kaffee Mosaik“).
- Release davor (2026-12-23): 0.38.0 mit E-24 (Verjährung, Schäden nach Auszug, Angebotsvergleich) und F-085 bis F-087.
- Voriger Release (2026-12-25): 0.39.0, Datenbank aus 0.38.0 in einem Zug geöffnet (64 auf 70) in Ordnung. Enthält: E-25 Posteingang, E-26 Monatsablauf, E-27 Mieterwechsel, E-28 Schaden, E-29 Betriebskosten, E-30 WEG-Jahr und F-088 bis F-111, F-113 bis F-135. Damit sind alle sechs Abläufe durch.
- Release davor (2026-12-25): 0.40.0, Datenbank aus 0.39.0 geöffnet (Schema 70 unverändert) in Ordnung. Enthält: E-31 (wer macht welchen Schritt, Cockpit in drei Gruppen) mit F-112, F-136, F-137; E-32 (Aufrechnung, Erstattung, Protokoll speichert selbst) mit F-138 bis F-147.
- Release davor (2026-12-25): 0.40.1, enthält F-148 (Grundsystem des Server-Images erneuert, npm entfernt). Sonst unverändert.
- Release davor (2026-12-26): 0.41.0, Datenbank aus 0.40.1 geöffnet (Schema 70 auf 71) in Ordnung. Enthält: E-33 (Reparaturen selbst machen), E-34 (Übergaben löschen und ändern, Dokumente am Handy), E-35 (alle Häuser zuerst, Handy-Fehler), E-36 (Handy-App neu geordnet).
- Voriger Release (2026-12-27): 0.42.0, Datenbank aus 0.41.0 geöffnet (Schema 71 auf 72) in Ordnung. Enthält: E-38 (Assistent für neue Häuser und Einheiten) und F-149 (Sicherung vor Wiederherstellung wird nie überschrieben). E-37: Werkzeug `scripts/leeren.cjs`, nicht Teil der App.
- Neuester Release (2026-12-28): 0.42.1, Datenbank aus 0.42.0 geöffnet (Schema 72 unverändert) in Ordnung. Enthält: E-39 und F-150 bis F-156 nach den beiden Fehlermeldungen zu 0.42.0. Der Rauchtest des Server-Images liest jetzt auch eine gescannte PDF.
- Veröffentlicht (2026-12-28): 0.43.0 mit E-40, E-41 und F-157 bis F-159. Server-Image fertig; die Mac-App fehlt noch, weil GitHub keinen Mac-Rechner zuteilt.
- Neuester Release (2026-12-28): 0.43.1, Datenbank aus 0.43.0 geöffnet (Schema 73 unverändert) in Ordnung. Enthält: E-42, F-160 und F-161.
- Neuester Release (2026-12-30): 0.43.2, Datenbank aus 0.43.0 geöffnet (Schema 73 unverändert) in Ordnung. Enthält: F-162, F-163, E-43 und E-44.

## Nächste Schritte
1. Runde 2: Hintergrundjobs gegen laufende Anfragen – Doppelanlagen, Kontext
2. `plist` im Packwerkzeug beobachten (E-20)
3. Mietrechtsreform nach der Verkündung bauen (E-24)

## Stand 0.44.0 (2027-01-01, veröffentlicht mit 0.44.0)
- E-45 gebaut, F-164 behoben. E-46 gebaut: PaddleOCR liest Scans und Fotos, Tesseract prüft mit.

## Zähler
- Funde: 159 (kritisch 0, hoch 29, mittel 71, niedrig 59) · behoben: 158 (F-069 teilweise) · entfällt: 1 (F-053) · offen: 0 · Runde 1: 29 Backlog-Punkte erledigt · Runde 2: 8 Perspektiven erledigt (Stichtage, Rollen, Nebenläufigkeit, Mutationsprüfung, Wiedervorlage, Ablauf Miete, Hintergrundjobs, Ablauf WEG)

## Stand 0.45.0 (2027-01-02, veröffentlicht mit 0.46.0)
- E-47, E-48 („Alles neu lesen“) und F-165 bis F-167 gebaut, neuer Test `scripts/feldertest.cjs` (auch im Workflow).

## Stand 0.46.0 (2027-01-02, veröffentlicht mit 0.46.0)
- E-49 („Sichere ablegen“), E-50 (Buchungen ohne Beleg), E-51 (alte Word- und Excel-Dateien, Bausteine) und F-168. Enthält 0.45.0.

## Stand 0.47.0 (2027-01-02, veröffentlicht mit 0.47.0)
- E-52 mit F-169 bis F-172. Schema 73 auf 74 (nur zwei Indizes). Klicktest nur in Auswahl (Teil „rest“ mit den geänderten Seiten), der nächste Release bekommt wieder den vollen.
