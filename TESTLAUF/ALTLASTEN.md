# Altlasten (Skill tech-debt, 2026-12-15)

Bewertung: Wirkung (1–5) und Risiko (1–5), Aufwand (1–5, weniger ist besser). Rang = (Wirkung + Risiko) × (6 − Aufwand).
Belege: `npm outdated`, `npm audit`, offene Dependabot-PRs (`gh pr list`), Abdeckung der benannten Funktionen über alle sechs Testskripte (V8, ohne neue Abhängigkeit).

| Rang | Altlast | Art | W | R | A | Beleg und Nutzen |
|---:|---|---|---:|---:|---:|---|
| 28 | Kautionen ohne Test (`kautionen`, `kautionsbewegungen` in verwaltung.cjs) | Tests | 3 | 4 | 2 | Geld des Mieters, Zinsen gehören ihm (§ 551 BGB). verwaltung.cjs: 21 von 36 Funktionen getestet. |
| 24 | Offene Updates: Dependabot #12 (19 kleine Updates, seit 14.12.), #3 Electron 45 (seit 1.11.); `npm audit`: 3 mittlere Lücken (hono, @hono/node-server über das MCP-SDK; fast-xml-parser über lib-fints) | Abhängigkeiten | 2 | 4 | 2 | Alle drei Lücken haben eine Behebung im erlaubten Bereich. Wirkung hier gering (eigenes Routing; XML nur vom Bankserver über TLS). **#10 (Node 25) nicht übernehmen:** ungerade Node-Versionen bekommen keinen Langzeit-Support. |
| 24 | Mieterwechsel ohne Test (`mieterwechselSpeichern`, `kuendigungDokument`, `uebergabenListe`) | Tests | 3 | 3 | 2 | Ende-zu-Ende-Fall laut Fachlogik-Skill: Kündigung bis Kautionsrückzahlung. mieterwechsel.cjs: 14 von 21. |
| 21 | Posteingang kaum getestet (eingang.cjs: `ordnerScan`, `anhaenge`, `textTeil`) | Tests | 3 | 4 | 3 | Liest fremde Mails und Dateien – die wichtigste Stelle für fremde Eingaben. 4 von 12. |
| 12 | Soll-Abgleich prüft jeden Vertragsmonat bei jedem Aufruf (F-069) | Leistung | 2 | 2 | 3 | 80.486 Abfragen je Hinweis-Aufruf bei 60 Verträgen seit 2017; 561 ms. Wächst mit jedem Monat. |
| 10 | electron/db.cjs (2.558 Zeilen) trägt Schema, Migrationen, Änderungsprotokoll und Fach-API | Architektur | 3 | 2 | 4 | Jede Änderung an einer der vier Aufgaben berührt dieselbe Datei. Aufteilung = eigene, maschinelle Umstellung. |
| 10 | Helfer `schreiben` (localStorage mit Schutz) dreimal gleich (App.tsx, Diktat.tsx, bruecke.tsx) | Code | 1 | 1 | 1 | Drei Treffer – nach dem Code-Skill reif für einen gemeinsamen Helfer. |

**Gleich erledigt:** Vier Claude-Vorschläge, die Verträge oder Geld ändern (`mietvertrag_anlegen`, `eigentum_anlegen`, `vertrag_beenden`, `weg_kosten_uebernehmen`), wurden in keinem Test ausgeführt. Jetzt prüft claudetest jeden mit handgerechneten Cent-Beträgen; eine Gegenprobe (Kaution und Hausgeld auf 0 gesetzt) macht zwei Prüfungen rot.

**Gesamt:** 992 von 1.134 benannten Funktionen (87 %) laufen in mindestens einem Test.

## Vorschlag zur Reihenfolge (neben der Fachentwicklung)
1. Tests für Kaution und Mieterwechsel (Rang 28, 24) – reine Tests, kein Risiko.
2. Dependabot #12 und `npm audit fix` prüfen und übernehmen, #10 schließen, #3 (Electron 45) mit vollem Klicktest.
3. Tests für den Posteingang mit erfundenen Mails und Dateien.
4. Soll-Abgleich begrenzen – nur nach Entscheidung (ändert, was der Prüfbericht zeigt).
5. db.cjs aufteilen – eigene Umstellung, wenn Ruhe ist.

## Stand 2026-12-16 (Umsetzung nach E-18)
| Altlast | Stand | Beleg |
|---|---|---|
| Kautionen ohne Test | erledigt | f42845b: Ende-zu-Ende Mieterwechsel mit Kaution (Raten, Soll/Ist, Einbehalt, Auszahlung, Kündigungsende, Nachfolger ohne/mit Überlappung). Zwei Mutationen werden rot. |
| Mieterwechsel ohne Test | erledigt bis auf `kuendigungDokument`, `uebergabenListe`, `interessentenListe` | f42845b |
| Posteingang kaum getestet | erledigt | 036cfe7: Ordner (Ruhezeit, versteckte/.exe-Dateien, wachsende Datei, kaputte Datei, Dublette, Namenskonflikt) und Mail (Anhang, Inline-Logo, Textmail, UID, neue UIDVALIDITY, Fehler) mit Attrappe statt echtem Postfach. eingang.cjs: 12 von 12 Funktionen. |
| Offene Updates, `npm audit` | erledigt bis auf Electron 45 | 139494a: Inhalt von Dependabot #12 übernommen, `npm audit` 0 Lücken; #10 geschlossen. Electron 45 (#3) bleibt eine eigene Umstellung. |
| Soll-Abgleich | bleibt (E-18: so lassen) | – |
| db.cjs 2.558 Zeilen | erledigt | 914febe: db.cjs (open + api, 1.141 Zeilen), migrationen.cjs, aenderungen.cjs, tabellen.cjs. Mengenvergleich der Zeilen: nur Kopf-, require- und export-Zeilen neu. |
| Helfer `schreiben` | erledigt | 914febe: src/speicher.ts ersetzt acht Kopien (beim Zählen fanden sich mehr als die drei angenommenen). |
