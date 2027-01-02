# Bericht Testlauf (laufend)

Stand: 2026-12-02 · Branch `testlauf/2026-12-02` · master unverändert · kein Release.

## Funde nach Schwere
| kritisch | hoch | mittel | niedrig | gesamt |
|---|---|---|---|---|
| 0 | 10 | 26 | 27 | 63 |

- **Behoben: 61**, jede Korrektur mit Test; wo sinnvoll mit Gegenprobe, d. h. der Test ist ohne Fix rot. 12 davon nach den Entscheidungen des Eigentümers (E-13).
- **Entfällt: 1** – F-053 (CO₂-Kostenaufteilung trifft beim Eigentümer nicht zu).
- **Offen: 0** – F-056 ist seit 2026-12-22 behoben.
- **Typen** (ausgezählt aus FUNDE.md): 45 BUG (davon 5 Sicherheit, 1 Datenschutz, 2 Leistung, 5 Stichtage/Rundung, 2 Testtechnik, 1 Nebenläufigkeit/Protokoll, 2 Trennung der Welten, 1 Robustheit im Hintergrundjob), 5 RECHTSFRAGE, 11 RISIKO (davon F-001, F-002, F-045 und F-062 behoben), 2 VERBESSERUNG.

## Die zehn wichtigsten Funde
1. **F-026** – hoch, behoben. „Speichern & buchen“ bei Betriebskosten- und WEG-Abrechnung buchte bei jedem Klick erneut. Mieter bzw. Eigentümer wurden doppelt belastet, Mahnung und Zinsen liefen auf den doppelten Betrag.
2. **F-027** – hoch, behoben. Haus löschen nahm alle Buchungen, Abrechnungen und die Beschluss-Sammlung mit. Einheit und Vertrag mit Buchungen waren dagegen geschützt.
3. **F-024** – hoch, behoben. Nach einer Sondertilgung wurden Raten mit zu hohen Zinsen gebucht. Dadurch waren die Werbungskosten in der Anlage V zu hoch und das Darlehenskonto stimmte nicht.
4. **F-003** – hoch, behoben. Die Festschreibung (GoBD) ließ sich über die Schnittstelle zurücknehmen.
5. **F-011** – hoch, behoben. Jeder Benutzer konnte gespeicherte Mail-Passwörter auf einen eigenen Server umleiten.
6. **F-004** – hoch, behoben. Eine stornierte Forderung erschien als offen, die echte Schuld als bezahlt.
7. **F-022** – hoch, behoben. „Rückgängig“ einer Neuanlage löschte später erfasste Daten per Kaskade mit, etwa Einheiten und Dokumente eines Hauses.
8. **F-013** – hoch, behoben, vom Eigentümer bestätigt (E-13). Eine bauliche Veränderung ohne doppelt qualifizierte Mehrheit wurde als „abgelehnt“ eingetragen.
9. **F-005** – hoch, behoben. Garagen, Stellplätze und Keller zählten beim Personenschlüssel mit.
10. **F-044** – hoch, behoben. Ohne Index auf storno_von wuchsen fast alle Abfragen quadratisch. Die Häuserübersicht brauchte schon bei 20 Verträgen und 10 Jahren 19,7 s, nach dem Fix 33 ms.

Weitere wichtige Funde, alle behoben:
- **F-001** Die CI brach seit dem 01.12.2026 am Audit-Schritt ab; kein Release wäre gebaut worden. cross-spawn per Lockfile auf 7.1.2, Audit wieder grün (auf Auftrag, E-11).
- **F-062** Ein PDF unter 1 KB konnte rund 6,5 GB anfordern, auch über den Mail-Eingang, mit Absturzschleife. Jetzt höchstens 25 MP je Seite, 50 OCR-Seiten, 100 MP je Bild (vor dem Dekodieren gemessen) und der Status „läuft“ (auf Auftrag, E-12).
- **F-045** Der stündliche Automatik-Lauf legte App und Server bei 250 Verträgen 5,8 s still, mit jedem Monat länger. Ein Teilindex für die Soll-Abfrage: 0,5 s.
- **F-037** Bei Indexmiete meldete die App „Erhöhung möglich“ gleich nach einer schon eingetragenen Anpassung.
- **F-038** Die Hausgeld-Mahnung nannte im GiroCode den Verwalter statt der WEG als Empfänger. Die Empfängerüberprüfung der Bank (seit 09.10.2025) meldete deshalb „Name stimmt nicht überein“.
- **F-047** Setzte der Verwalter ein neues Passwort, blieb ein alter Einladungs- oder Rücksetz-Link gültig. Damit war eine Kontoübernahme möglich.
- **F-049** Die CO₂-Einstufung rundete den Wert nicht auf eine Nachkommastelle (§ 5 Abs. 1 S. 3 CO2KostAufG): Bei 11,96 kg/m² druckte der Brief „12,0 kg“ und gab dem Vermieter trotzdem 0 % statt 10 %. Im Schaltjahr kam eine Umrechnung mit 365/366 dazu (F-050).
- **F-061** Eine Dauerausgabe mit einem Termin im festgeschriebenen Zeitraum hielt still das Selbstbuchen aller übrigen an, bei jedem Automatik-Lauf. Hausmeister, Versicherung oder Wartung fehlten danach in Büchern, Betriebskostenabrechnung und Anlage V. Seit Paket 2 meldet das Cockpit die hängengebliebene Dauerausgabe. Nach E-13 bucht sie den gesperrten Termin am ersten offenen Tag, der Text nennt den eigentlichen Termin.
- **F-059** Die Hintergrund-Analyse hängte ein Dokument der Welt Privat an ein WEG-Haus (und umgekehrt): ein Foto nach dem Aufnahmeort, ein Schreiben nach der Adresse im Text. Der Weltfilter griff ohne Welt der Anfrage nie, die Textzuordnung hatte gar keinen. Das Dokument verschwand aus seiner Welt.
- **F-055** Eine gesendete E-Mail kam mit Benutzer und Welt einer anderen, gleichzeitigen Anfrage ins Archiv – oder mit dem Systemkontext der Hintergrund-Analyse. Das Änderungsprotokoll nannte den falschen Urheber.
- **F-046** Journal und Kontoauszug durchsuchten je Buchung alle Belege (1,4 s statt 11 ms bei 3.000 Belegen).
- **F-031** Kautionszahlungen gingen beim Löschen von Vertrag, Einheit oder Haus verloren.
- **F-033** Wiederherstellen aus dem Protokoll mischte die Welten Privat/WEG; ein WEG-Projekt kam als privates zurück.
- **F-023** Betragseingaben: halbe Cent falsch gerundet, „1,234.56“ als 1,23 € gelesen.
- **F-029** Die Darlehens-Auszahlung ließ sich doppelt buchen.
- **F-019/F-020/F-021** Fehler im Rückgängig-Mechanismus.
- **F-017** Lücken bei der Anonymisierung.
- **F-009** Formel-Injection in CSV-Exporten.

## Testabdeckung der Rechenkerne
| Bereich | Abgedeckt durch | Stand |
|---|---|---|
| Festschreibung/GoBD | testlauf B-01 | grün nach F-002/F-003 |
| Offene Posten, § 366 BGB, Storno, Rückzahlung | testlauf B-02 (8 Zufallsfolgen), B-19, B-23 | grün nach F-004/F-015/F-016/F-019 |
| Betriebskosten-Verteilung centgenau, Schlüssel | testlauf B-03, Rechentest | grün nach F-005, F-008 (Garage im Wohnungsvertrag) |
| Heizkosten 70/30 (HeizkostenV §§ 7, 8) | testlauf B-10 | grün |
| Fälligkeit § 556b, Kündigung § 573c, § 193 BGB | testlauf B-04/B-06, B-11, Rechentest | grün nach F-006/F-007 |
| Verzugszinsen § 288, Basiszins § 247 (2026 öffentlich bestätigt) | testlauf B-11, Rechentest | grün nach F-036 (abschnittsweise) |
| Mieterhöhung § 558, Index/Staffel §§ 557a, 557b | testlauf B-07, B-24, Rechentest | grün nach F-037 |
| Kaution § 551 (Höhe, Zinsen, Löschschutz) | testlauf B-08, Rechentest | grün nach F-031, F-032 (Zinsvorschlag) |
| Abrechnungsfrist § 556 Abs. 3, Buchen der Ergebnisse | testlauf B-09, B-29 | grün nach F-026, F-028, F-030 |
| WEG-Jahresabrechnung, Wirtschaftsplan, Sonderumlage | testlauf B-05, B-26 | grün |
| Erhaltungsrücklage § 28 Abs. 4 WEG | testlauf B-26 | grün nach F-025 |
| WEG-Fristen § 45, Mehrheiten §§ 20, 21, 25, Beschluss-Sammlung | testlauf B-16, B-17, Server | grün nach F-012/F-013/F-014/F-020 |
| Darlehen (Annuität, Sondertilgung, Auszahlung) | testlauf B-27, B-29 | grün nach F-024/F-029 |
| Betragseingabe und Bank-CSV | testlauf B-20 | grün nach F-023 |
| Rückgängig/Protokoll, Löschschutz | testlauf B-23, B-29, B-15, Server | grün nach F-019–F-022, F-027, F-033/F-034 |
| Trennung der Welten Privat/WEG; Hintergrund-Analyse (Foto-Standort, Adresse im Text); Fachfunktionen mit Dokument-Verweis (Begehung, Pflicht, Bank, Zählerfoto, Kündigung, Übergabe, Projektrechnung) | testlauf B-15, R2-W (Gegenproben rot) | grün nach F-033, F-059, F-060 |
| CSV/ICS-Ausgaben | testlauf B-12 | grün nach F-009/F-010 |
| Anonymisierung (Art. 17 DSGVO) | testlauf B-21 | grün nach F-017, F-018 |
| GiroCode (EPC069-12), Betrag = Briefbetrag, Empfänger | testlauf B-25 | grün nach F-038–F-041 |
| Teilmonate (anteilig, Teilbetrag, Folgemonat), Mieterwechsel, Wohntage | testlauf B-18 | grün nach F-042, F-043 |
| Leistung großer Bestände (250 Verträge, 35.750 Buchungen) | testlauf B-22 (Abfrageplan), Probe | grün nach F-044/F-045/F-046 |
| Sitzungen (Ablauf, Abmelden, Sperre, Rollen, Passwort-Links) | testlauf B-28 | grün nach F-047 |
| Stichtage quer: 4 Zeitzonen, Schaltjahr, Monatsende, Jahresfristen; CO₂-Einstufung (§ 5 CO2KostAufG), Glasfaser-Grenze | testlauf R2-S, Zeitzonen-Probe | grün nach F-048–F-052 (F-053 entfällt) |
| Rollen quer: private Finanzen zweier Benutzer (20 Zugriffe mit fremden Kennungen), sensible Tabellen über die allgemeinen Aufrufe, Claude-Werkzeuge an den Verwalter-Sperren vorbei | testlauf R2-R (Gegenprobe: ohne Besitzprüfung rot) | grün, kein Fund |
| Nebenläufigkeit: zwei gleichzeitige Ersteinrichtungen; Anmelden, Einladung und Passkey auf Prüfen-dann-Warten; Doppel-Schutz parallel; Anfragekontext über `await` (Mail-Versand mit verzögertem SMTP); Konfliktprüfung; Nummernvergabe | servertest (Gegenproben rot), Proben | grün nach F-054, F-055 (F-056 Risiko) |
| Ablauf von Anfang bis Ende über den Server: Kündigung (§ 573c BGB) → Soll bis zum Auszug → Übergabe → NK-Abrechnung → Buchung (einmal) → Zahlungen → Kautionsverrechnung und -auszahlung; Rückfrage und Doppel-Schutz unterwegs | servertest 5c (9 Prüfungen, Handwerte) | grün, kein Fund |
| Ablauf WEG über den Server in der Welt WEG: Wirtschaftsplan (MEA 600/400, Rundung) → Beschluss → Hausgeld-Soll 12 Monate → Kostenbuchung → Jahresabrechnung → Buchen (einmal) → Sonderumlage (größter Rest) mit Rückfrage bei Wiederholung → Beschluss-Sammlung fortlaufend; Sperre aus der Welt Privat | servertest Runde 2 (9 Prüfungen, Handwerte) | grün, kein Fund |
| Hintergrundjobs ohne Welt und mit fehlerhaften Einträgen: Analyse (Standort, Text), Automatik-Lauf, Dauerausgaben, Pflicht-Vorgänge, Bildsuche, Erinnerungen, Kalender-Abo | testlauf R2-W, R2-W4, R2-H1 (Gegenproben rot) | grün nach F-059, F-061 |
| Robustheit der Analyse: Riesenseiten, viele Scan-Seiten, Riesenbilder, Absturz mitten im Lesen | testlauf R2-R (6 Gegenproben rot), archivtest | grün nach F-062 |
| Mutationsprüfung (E-09): 37 gezielte Fehler an Grenzwerten und Rundungen – §§ 555c, 556d, 557b, 558, 559, 559b, 286, 288 BGB, § 7 HeizkostenV, §§ 21, 23, 25 WEG, Zinstage, Kostensprung, Abrechnungsfrist | eigenes Skript, je Lauf ein Fehler gegen Rechentest und Testlauf; neue Tests R2-M mit Handwerten | vorher 22 von 36 gültigen Mutationen erkannt (61 %), jetzt alle 37 (M9 an den Setzer verlegt: der Rückfall `?? 12` ist hinter `NOT NULL DEFAULT 12` unerreichbar) – dabei F-057 behoben, F-058 Rechtsfrage |

Zahlen: Rechentest 815, Testlauf 297, Server 234, Sicherung 31, Claude/Rückgängig 33, FinTS 23 Prüfungen – alle grün.

## Umgesetzte Entscheidungen des Eigentümers (E-13)
| Fund | Umsetzung | Beleg |
|---|---|---|
| F-008 | Garage/Stellplatz als eigene Einheit im Wohnungsvertrag verbunden (Akte → „Garage / Stellplatz“): eigener Posten im Soll, gilt als vermietet, Anteil beim Schlüssel „Einheiten“ geht an den Wohnungsvertrag, NK-Brief nennt „W1 und G1“. Garage ohne Vertrag = Leerstand + Cockpit-Hinweis | testlauf F-008 (10, davon 7 ohne Fix rot) |
| F-013 | bestätigt, keine Änderung | – |
| F-018 | Namen in Buchungstexten werden nach Ablauf der Aufbewahrungsfrist anonymisiert, Beträge und Konten bleiben | testlauf |
| F-028 | Ergebnis eines angefochtenen Beschlusses gesperrt | testlauf |
| F-030 | gleiche Sonderumlage am selben Tag → Rückfrage (über den Server 409) | testlauf, servertest WEG |
| F-032 | Kautionsabrechnung schlägt die aufgelaufenen Zinsen vor | testlauf |
| F-035 | Zähler im Änderungsprotokoll | testlauf F-035 |
| F-036 | Verzugszinsen abschnittsweise auf den jeweils offenen Betrag | testlauf B-11, Rechentest |
| F-039 | GiroCode-Zweck byte-genau gekürzt | testlauf |
| F-041 | Fußzeile der Zahlungsbriefe zeigt das Hauskonto | testlauf |
| F-042 | erste Miete am 3. Werktag ab Einzug, Teilbetrag des Einzugsmonats wird gebucht | Rechentest, testlauf |
| F-043 | Option „Mietmonat ab Einzug“ für neue Verträge entfernt, Standard Teilbetrag bei Ein- und Auszug | testlauf F-043 (3) |
| F-058 | Hinweis nach § 286 Abs. 3 S. 1 Hs. 2 BGB im Abrechnungsbrief | testlauf |
| F-061 | gesperrter Termin wird am ersten offenen Tag gebucht, Text nennt den eigentlichen Termin | testlauf |
| Archiv | Häuser archivieren und zurückholen statt löschen; archivierte Häuser fehlen in Automatik, Cockpit, Prüfbericht | testlauf Archiv (6) |
| Weltprüfung | Speichern und Löschen prüfen zentral auch die bestehenden Verweise eines Datensatzes auf die Welt | testlauf Welt (4, ohne Fix rot) |

**Was bewusst nicht oder nur teilweise umgesetzt ist:**
- **F-043, bestehende Verträge:** Laufende Verträge mit „Mietmonat ab Einzug“ werden nicht von selbst umgestellt. Der Prüfbericht listet sie (`mietmonat-einzug`); die Umstellung mit Vorschau ist noch nicht gebaut.
- **Archiv:** Endgültiges Löschen eines Hauses nach Ablauf der Aufbewahrungsfrist ist nicht gebaut; die Sperr-Trigger der Festschreibung verhindern das Löschen der Buchungen.
- **F-008:** Wird eine Garage aus dem Vertrag gelöst, bucht die App vergangene Monate nicht von selbst um; sie fragt danach (Soll-Abgleich).
- **F-056** ist seit 2026-12-22 behoben (siehe FUNDE.md).

## Skill-Prüfung 2026-12-15 (Sicherheit, Fachlogik, Datenbank, Code, Oberfläche)
- **Behoben:** F-065 (Mac-App führte hochgeladene Skripte aus, hoch), F-066 (Claude: Dokumenttext ist keine Anweisung), F-067 (Mieterwechsel ohne Zwischenablesung wird gemeldet), F-068 (15 Feldarten ohne Namen für Screenreader, 32 Meldungen).
- **Geprüft, ohne Fund:** Geheimnisse im Verlauf (Muster für AWS-, GitHub-, Anthropic-Schlüssel und private Schlüssel: 0 Treffer), gleiche Rechenzeit bei unbekanntem Login, keine Abrufe nutzergewählter Adressen (SSRF), Kündigungsfristen § 573c / § 580a, Kappungsgrenze § 558, tote Dateien (keine), englische Fehlermeldungen (keine).
- **Gemessen, kein Handlungsbedarf:** 99 Fremdschlüssel ohne Index; Abfrage über 20.000 Dokumente 0,66 ms ohne, 0,13 ms mit Index.
- **Aufgeräumt:** 8 ungenutzte Importe.
- **Dem Eigentümer vorgelegt (Katalog):** GitHub Actions und Basis-Image fest anheften, Login-Bremse hinter Tailscale, Geheimnis-Scanner, Gradtagzahlen bei fehlender Zwischenablesung, Warnung zur Verwalterbestellung (§ 26 WEG), Datums-Hilfsfunktionen zusammenführen.
- **Nach dem Katalog umgesetzt (E-17):** Actions und Basisimage angeheftet, Warnung zur Verwalterbestellung (§ 26 WEG), eine gemeinsame Datumsformatierung, Geheimnis-Scanner vor Commit und Push. Login-Bremse und Gradtagzahlen bleiben wie entschieden.

## Skill-Prüfung Teil 2 (2026-12-15): alle Skills geladen
Im ersten Durchgang waren nur Sicherheit und Fachlogik wirklich mit geladenem Skill geprüft; Datenbank, Code und Oberfläche nur stichprobenhaft, Lean gar nicht. Dieser Teil holt das nach – je Skill geladen, Befund belegt, Test vorher rot.
- **Datenbank (database-optimization):** Lasttest mit erfundenen Daten (5 Häuser × 12 Wohnungen seit 2017, 28.710 Buchungen). Heißer Pfad Hinweise/Prüfbericht; F-069 Feiertage je Jahr zwischengespeichert: Hinweise 707 → 561 ms, Prüfbericht 661 → 508 ms (Median aus 5). Gleichwertigkeit über 86.921 Tage geprüft.
- **Architektur (service-architecture):** ein Schreibweg und eine Rechtequelle bestätigt. F-070 Datenbankfehler als verständlicher Text, F-071 Tabellennamen wie `constructor` abgewiesen.
- **Code (code-quality, tech-debt):** ALTLASTEN.md mit Rangfolge; Funktionsabdeckung 87 %.
- **Oberfläche (accessibility-review, design-guide):** F-072 Tastaturbedienung auf 12 Seiten, F-073 Statuspunkt für Screenreader, F-074 drei Knöpfe löschten ohne Rückfrage. Kontrast in 4 Darstellungen (1.273 Textelemente je Variante, Scan kalibriert): kein Lesetext unter 4,5:1. Zoom 200 %: nichts scrollt quer.
- **Texte (information-architecture, ux-copy):** F-075 sieben Seiten hießen links anders als oben, F-076 Rückfragen nennen die Tätigkeit statt „OK“.
- **Ablauf (process-optimization):** F-077 nach dem Kontoauszug führt ein Verweis zu offenen Posten und Mahnungen.
- **Klicktest selbst (F-078):** klickte die Seitenleiste über die Position und verwechselte so Seiten; jetzt über die Seiten-ID – 796 statt 426 Knöpfe geprüft, 0 Fehler.
- **Nicht umgesetzt, weil Entscheidung des Eigentümers nötig:** siehe Katalog am Ende der Sitzung (Soll-Abgleich begrenzen, db.cjs aufteilen, Abhängigkeiten, Tests für Kaution/Mieterwechsel/Eingang, Lean-Elemente aus E-16, Schriftgrößen).

## Umsetzung E-18 (2026-12-15/16)
- **Abhängigkeiten:** Inhalt von Dependabot #12 übernommen, dann `npm audit fix`. Ergebnis: 0 Lücken. #10 (Node 25) ist geschlossen. #12 bleibt offen, weil es auf master zielt. Electron 45 kommt später als eigene Umstellung.
- **Tests, die vorher fehlten:**
  - Mieterwechsel mit Kaution, Ende zu Ende: Raten, Soll/Ist, Kündigungsende an vier Stichtagen, Einbehalt, Auszahlung, Nachfolger mit und ohne Überlappung.
  - Belegeingang aus Ordner und Mail: mit Attrappe statt echtem Postfach, Uhr gestellt.
  - Beide Tests wurden mit absichtlich eingebauten Fehlern (Mutationen) geprüft und schlagen dabei an.
- **db.cjs aufgeteilt** in vier Dateien. Das Verhalten ist unverändert, belegt durch einen Mengenvergleich der Zeilen. Der localStorage-Helfer stand achtmal im Code und ist jetzt einer.
- **Lean (E-16):**
  - „Wartet“ fragt nach dem Grund und zählt die Tage.
  - Über dem Board stehen Ø Durchlaufzeit und die älteste offene Aufgabe.
  - Wochenziel und Serie „Wochen ohne Überfälliges“ lassen sich je Gerät abschalten.
  - Die Tage setzen Datenbank-Trigger, damit Board, Formular, Claude und Server gleich zählen.
  - Kennzahlen-Test mit handgerechneten Werten; drei Mutationen schlagen an.
  - Im Browser geprüft: Rückfrage, Kartenhinweis, Schalter, hell und dunkel, Handy.
- **Schrift:** Grundschrift 15 px. Die sieben Textgrößen 11–14 px sind jetzt drei Stufen (12/13/14 px). Gemessen über acht Seiten: 96 % des Textes in 12–15 px, nichts läuft seitlich über (Mac und 375 px).
- **Klicktest (Auswahl, Version 0.35.0):** 149 Seiten, 895 Knöpfe, 165 Dialoge, 0 Fehler. `npm test` grün (Testlauf 374 Prüfungen). Der volle Klicktest mit Handy-Durchgang folgt mit dem Release 0.36.0.

## Release 0.36.0 (2026-12-16)
- **Neu ab diesem Release (E-19):** Jedes Release trägt seine Neuerungen in `electron/neuerungen.cjs`. Nach dem Update sieht jeder Benutzer sie als Mitteilung in der Glocke; derselbe Text steht im GitHub-Release.
- **Tests:** `npm test` grün (Rechentest 816, Sicherung 31, Claude 37, Server 247, FinTS 23, Testlauf 381).
- **Voller Klicktest:** 149 Seiten, 1.106 Knöpfe, 219 Dialoge, Handy-Runde 13 Menüseiten, 0 Fehler.
- **Im Browser geprüft:** Nach einem simulierten Update von 0.35.0 zeigt die Glocke „Neu in Mietshaus 0.36.0“ mit vier Punkten und dem Hinweis auf „Was ist neu?“.

## Release 0.36.1 (2026-12-22)
- **Benutzer (F-079):** Passwort-Link kopiert und sichtbar, Rolle direkt bei der Person, keine übernommenen Haken beim Wechsel.
- **Pakete (E-20):** 14 kleine Updates und semver. Offen bleibt `plist` im Packwerkzeug.
- **Tests:** `npm test` grün (Rechentest 816, Sicherung 31, Claude 37, Server 247, FinTS 23, Testlauf 386).
- **Klicktest (Auswahl):** 149 Seiten geöffnet, Kalender und Einstellungen durchgeklickt (83 Knöpfe, 7 Dialoge), 0 Fehler. Der volle Lauf folgt mit 0.38.0 nach der Regel „jedes zweite Release“.

## Release 0.36.2 (2026-12-22)
- **Mutationsprüfung, zweite Welle:** 110 eingebaute Fehler in Buchhaltung, Offenen Posten, WEG-Abrechnung und Wirtschaftsplan, 43 blieben unbemerkt. Neue Tests mit handgerechneten Werten decken 30 davon ab. Unter den 13 übrigen sind vor allem gleichwertige Änderungen und Meldungstexte; für einen kam danach ein Test hinzu (ohne erneute Gegenprobe). Kein Rechenfehler gefunden.
- **Eingaben und Server:** F-056, F-081, F-082, F-083 behoben.
- **Große Paket-Updates:** E-21; dabei F-084 gefunden und behoben.
- **Tests:** Rechentest 816, Sicherung 31, Claude 37, Server 262, FinTS 23, Testlauf 434, alle grün.
- **Klicktest (Auswahl, Electron 45):** 149 Seiten, 414 Knöpfe, 42 Dialoge, 0 Fehler. Die Änderung F-083 kam während des Laufs dazu und ist nur durch den Servertest belegt.
- **Klicktest für das Release (Version 0.36.2, Auswahl):** 149 Seiten, 414 Knöpfe, 42 Dialoge, 0 Fehler; enthält auch F-083.
- **0.36.1 ohne Mac-App:** GitHub teilte keinen Mac-Rechner zu. Das Docker-Image 0.36.1 gibt es, ein GitHub-Release nicht; 0.36.2 ersetzt es.

## Zugang, Briefe, Buchungsvorlagen (E-22, 2026-12-22, Release 0.37.0)
- **Zugang:** Zurücksetzen mit kurzem Code oder Notfallcode, Einladung in einem Schritt, geführte erste Schritte.
- **Briefe:** 49 Vorlagen in Gruppen (33 neu). Lücken sind Eingabefelder. Am Handy stehen die Empfänger jetzt unter dem Brief statt außerhalb des Bildes.
- **Buchungen:** 39 fertige Vorlagen, eigene mit Aufteilung, Liste „Zu prüfen“ mit Vermerk, wer geprüft hat.
- **Tests:** Rechentest 816, Sicherung 31, Claude 37, Server 297, FinTS 23, Testlauf 482, alle grün.
- **Klicktest (Auswahl):** 149 Seiten, 468 Knöpfe, 23 Dialoge, 0 Fehler. Jeder Brief wurde als PDF erzeugt, jede Buchungsvorlage gebucht und bestätigt.
- **Umstellung einer bestehenden Datenbank (Schema 63 auf 64, erfundene Daten):** Alte, auch festgeschriebene Buchungen erscheinen nicht als offen; Integrität in Ordnung.
- **Nicht geprüft:** Versand der Einladung über einen echten Mailserver, Einrichtung von Tailscale auf einem echten Gerät.

## Stil „Kaffee Mosaik“ (E-23, 2026-12-23, Release 0.37.0)
- **Neu:** dritter Stil in Einstellungen → Darstellung, mit Hell und Dunkel. Klassisch bleibt Standard.
- **Tests:** Rechentest 816, Sicherung 31, Claude 37, Server 297, FinTS 23, Testlauf 490, alle grün. Neu im Testlauf: Standard bleibt klassisch, Kontrast hell und dunkel, Schriften und Lizenz liegen in der App.
- **Im Browser gemessen:** 54 Seiten der Welt Privat, hell und dunkel, je rund 6.400 Textstellen: Schrift ab 4,5:1. Beträge stehen bündig (alle Ziffern gleich breit).
- **Klicktest (Auswahl, klassischer Stil):** 0 Fehler.
- **Nur einzeln angesehen:** Cockpit in der WEG-Welt; am Handy Cockpit und Betriebskosten.
- **Dabei gefunden:** F-085 (älter, seit 0.38.0 behoben).
- **Klicktest für das Release (Version 0.37.0, Auswahl):** 149 Seiten, 483 Knöpfe, 25 Dialoge, 0 Fehler.

## Verjährung, Schäden nach Auszug, Angebotsvergleich (E-24, 2026-12-23, Release 0.38.0)
- **Neu:** Spalte „Verjährt am“ in Offene Posten, Frist nach § 548 BGB bei Kaution und Mieterwechsel, Warnungen in der Übersicht, Angebotsvergleich im Projekt mit PDF.
- **Behoben:** F-085, F-086, F-087.
- **Tests:** Rechentest 816, Sicherung 31, Claude 37, Server 297, FinTS 23, Testlauf 508, alle grün.
- **Im Browser angesehen:** alle neuen Ansichten; Angebotsvergleich in allen drei Stilen und am Handy; ein Angebot angenommen (Auftrag angelegt, übrige abgelehnt).
- **PDF:** Inhalt der Vergleichsseite angesehen, nicht die fertige PDF-Datei.
- **Klicktest für das Release (Version 0.38.0, voll):** 149 Seiten, 1103 Knöpfe, 219 Dialoge, 0 Fehler; am Handy 114 Seiten auf Breite gemessen, keine zu breit (vorher 12 Fehler).
- **Nicht im Klicktest:** der Angebotsvergleich, denn dessen Beispieldaten enthalten keine Angebote. Belegt ist er durch den Testlauf (E-24) und von Hand im Browser.

## Posteingang: Schreiben erkennen, Original daneben, nächste Schritte (E-25, 2026-12-24, veröffentlicht mit 0.39.0)
- **Neu:** elf Briefarten mit Frist, Person und Wohnung; Original neben dem Formular mit Zoom, Drehen und „Groß“; Fundstelle beim Überfahren; „Bitte prüfen“ mit Grund; E-Mail-Text bleibt erhalten; „Nächste Schritte“.
- **Behoben:** F-088 bis F-094.
- **Trefferquote der Briefart, alte Regeln gegen ersten Lauf der neuen:**

  | Satz | Schreiben | alt richtig | neu richtig | neu falsch | neu offen |
  |---|---|---|---|---|---|
  | C | 32 | 7 | 19 | 1 | 12 |
  | D | 16 | 1 | 2 | 1 | 13 |
  | E | 30 | 6 | 20 | 1 | 9 |

  Maßgeblich ist Satz E. Firmen, Behörden und Anwälte: 14 von 14. Frei formulierte Mieterbriefe: 6 von 16, der Rest überwiegend „bitte prüfen“.
- **Grenzen dieser Zahlen:** Alle Schreiben sind erfunden und von derselben Hand wie die Regeln. Bei echten Briefen kann es anders aussehen. Satz A (60) und B (48) dienten dem Bauen und sind jetzt Rückfalltests; ihre 100 % sind keine Trefferquote. Nach dem Schließen von Wortlücken erreicht E 24 und D 10; auch das zählt nicht als Quote.
- **Andere Angaben (Satz A, alt → neu):** Wohnung 0 von 28 → 28 von 28, Datum 45 von 60 → 60 von 60, falsche Fristen 1 → 0.
- **Handgriffe (Klick, Auswahl oder Eingabe je eins; „vorher“ am alten Code abgelesen, „nachher“ im Browser durchgespielt):** Kündigung bis Bestätigungsschreiben und Ablage etwa 10 → 5. Antwort auf einen Widerspruch bis zum vorbelegten Brief etwa 8 → 2. Neue IBAN übernehmen etwa 9 → 3.
- **Im Browser durchgespielt, erfundene Daten:** Kündigung erfasst, Vorgang aus Mail angelegt, Antwortbrief geöffnet, IBAN übernommen, Beleg gebucht; bei 1440, 1190 und 375 px, dunkel in einem Stil.
- **Tests schneller:** Die acht Zufallsfolgen im Testlauf laufen in vier Prozessen, mit denselben Startwerten und Prüfungen (84 s → 69 s).
- **Tests:** Rechentest 816, Sicherung 31, Claude 37, Server 297, FinTS 23, Testlauf 541, alle grün.
- **Klicktest (Auswahl, mit Postfach, Archiv, Rechnungen):** 0 Fehler.
- **Nicht geprüft:** echte Schreiben, Zwei-Finger-Zoom auf einem echten Gerät, Empfang über ein echtes E-Mail-Postfach, Lesen über die Claude-Verbindung.

## Monatsablauf: Kontoauszug, Rückstand, Mahnung (E-26, 2026-12-24, veröffentlicht mit 0.39.0)
- **Neu:** weitere Zahler je Mieter mit Kennung; ein Kontoauszug für mehrere Miethäuser; offene Umsätze bleiben stehen; „Nicht buchen“; Gebühr der Rücklastschrift weiterberechnen; Mahnlauf über alle Häuser mit Ablage jedes Schreibens, Warnung bei altem Kontostand und „Zurücknehmen“; Mahngebühren in den Einstellungen; Monatskarte im Cockpit; Hinweis auf zwei Monatsmieten.
- **Behoben:** F-095 bis F-100. Am wichtigsten ist F-095: Zahlungen wurden für den falschen Mieter als „sicher“ vorgeschlagen.
- **Handgriffe (Klick, Auswahl oder Eingabe je eins):** ein Haus, 10 Umsätze, 3 Mahnungen, bis zur gespeicherten Sammel-PDF: vorher 14 (15 mit dem überflüssigen „Alle sicheren buchen“), jetzt 15. Der eine Handgriff mehr ist „Alle drucken“; dafür liegt jedes Schreiben beim Mieter im Archiv, was vorher gar nicht geschah. Wer nur ablegt, braucht 13. Bei mehreren Häusern am selben Konto entfallen Einlesen und Mahnlauf für jedes weitere Haus. Gezählt, keine Zeit gemessen.
- **Im Browser durchgespielt, erfundene Daten:** zwei Häuser, 12 Umsätze, 10 gebucht, einer verworfen, einer offen geblieben; Mahnlauf über beide Häuser mit 4 Schreiben, eines zurückgenommen; Ablage nachgestellt ausgefallen; Breite 1440 und 375 px.
- **Tests:** Testlauf 568, Rechentest 816, Server 297, Sicherung 31, Claude 37, FinTS 23, alle grün.
- **Klicktest (Auswahl, mit Bank, Offene Posten, Cockpit, Verträge, Einstellungen):** 0 Fehler.
- **Nicht geprüft:** Auszüge einer echten Bank (Wortlaut der Gebühr und der Kennungen ist angenommen), Ablage als PDF in der Mac-App (im Browser wird HTML abgelegt), WEG-Mahnlauf im Browser, die Stile klassisch und warm sowie dunkel.
- **Offen notiert:** Das Zählerfoto öffnet sich in einem neuen Tab; das gehört zur Zählerablesung.

## Mieterwechsel: Kündigung bis Kaution und Neuvermietung (E-27, 2026-12-24, veröffentlicht mit 0.39.0)
- **Neu:** eine Schrittliste mit Fristen, die sich selbst abhakt und eine Aufgabe führt; geführte Kautionsabrechnung mit Freigabe, Schreiben, Überweisungsdatei und „Zurücknehmen“; Einbehalt aus der letzten Nachzahlung; Angebot mit den Werten des Vormieters; Zustand beim Einzug mit Foto neben jedem Raum; Wohnungsgeberbestätigung nach dem Einzug abgelegt; „Alle Räume in Ordnung“.
- **Behoben:** F-101 bis F-111. Am wichtigsten ist F-105: Die Verrechnung der Kaution kam nie auf dem Mieterkonto an.
- **Handgriffe (Klick, Auswahl oder Eingabe je eins):**

| Schritt | vorher | jetzt |
|---|---|---|
| Zustand von 10 Räumen, einer mit Mangel (ohne Bemerkung) | 10 | 2 |
| Miete, zwei Vorauszahlungen und Kaution im Angebot | 4 | 0 |
| Kaution mit offener Miete, einem Schaden und Auszahlung | mindestens 12, das Mieterkonto blieb trotzdem offen | 4, mit Schreiben, Überweisungsdatei und Mieterkonto |
| Wohnungsgeberbestätigung | von Hand unter „Briefe“ | 0 |

  „Jetzt“ ist im Browser gezählt. „Vorher“ stammt bei Räumen und Angebot aus dem Durchspielen des alten Stands, bei der Kaution aus dem alten Code (drei Bewegungen mit je Öffnen, Vorgang, Betrag, Speichern). Keine Zeit gemessen.
- **Im Browser durchgespielt, erfundene Daten:** Auszugsübergabe mit Mangel und fehlendem Schlüssel, Kautionsabrechnung freigegeben, überwiesen vermerkt und in einem zweiten Durchgang zurückgenommen, Interessent, Zusage, Einzug mit Foto, Bestätigung abgelegt, Wechsel und Aufgabe geschlossen; neue Kündigung über die Liste; Weg von der Aufgabe zur Liste. Breite 1280 und 390 px, klassisch, warm und Mosaik in hell und dunkel.
- **Umstellung:** Datenbank mit dem alten Code angelegt (Stand 66) und mit dem neuen geöffnet: Aufgaben übernommen, Fremdschlüssel und Integrität in Ordnung.
- **Tests:** Testlauf 617, Rechentest 816, Server 297, Sicherung 31, Claude 37, FinTS 23, alle grün.
- **Klicktest (Auswahl):** 0 Fehler, auf dem endgültigen Stand. Er öffnet Seiten und Fenster; den ganzen Wechsel spielt er nicht durch. Das Schema der Lastschriftdatei hat er nicht geprüft (Schemadatei nicht vorhanden).
- **Nicht geprüft:** Ablage als PDF in der Mac-App (im Browser wird HTML abgelegt), die Überweisungsdatei bei einer echten Bank, Unterschrift mit dem Finger auf einem echten Handy.
- **Offen:** F-112 (blasse graue Schrift in Fenstern mit Glas, hell); eine Rechtsfrage und eine Frage für den Steuerberater, siehe E-27. Das Zählerfoto öffnet sich weiter in einem neuen Tab.

## Schaden: Meldung, Angebot, Auftrag, Rechnung, Zahlung (E-28, 2026-12-25, veröffentlicht mit 0.39.0)
- **Neu:** Jede Reparatur zeigt in ihrer Aufgabe einen Streifen mit sechs Schritten, der sich selbst abhakt. Dazu Angebote mit „Annehmen“, Auftrag mit Termin im Kalender, Rechnungen zuordnen, buchen und überweisen, Rückfrage bei einer Rechnung über dem Auftrag, Versicherungsfall, Wertgrenze der WEG, Hinweis zur Bauabzugsteuer. Fünf Schreiben sind aus der Aufgabe vorausgefüllt und lassen sich dort ablegen.
- **Zahlungen:** Rechnungen, Buchungen und die Aufgabe unterscheiden „vom Konto abgebucht am …“ und „von Hand gebucht, noch nicht auf dem Kontoauszug“. Der Auszug bestätigt eine Handbuchung, statt sie zu wiederholen.
- **Behoben:** F-113 bis F-119. Am wichtigsten ist F-113: Von Hand gebuchte Rechnungen standen nach dem Kontoauszug doppelt in den Kosten.
- **Nicht rückwirkend:** Schon vorhandene doppelte Buchungen aus F-113 und F-114 werden nicht gesucht und nicht korrigiert.
- **Handgriffe (Klick, Auswahl oder Eingabe je eins):**

| Schritt | vorher | jetzt |
|---|---|---|
| Handwerkertermin an den Mieter schreiben | 10, danach von Hand ablegen | 3, abgelegt |
| Auftrag an die Firma schreiben | 11, danach von Hand ablegen | 5, abgelegt |
| Schadensmeldung an die Versicherung | 11, danach von Hand ablegen | 7, abgelegt |
| Von Hand gebuchte Rechnung auf dem Auszug | 1 („Nicht buchen“), sonst doppelt | 0 |

  „Vorher“ und „jetzt“ sind aus den Eingabefeldern der Vorlagen und den Klicks gezählt, der alte Stand wurde dafür nicht durchgespielt. Keine Zeit gemessen. Angebote und Auftrag festzuhalten ist neu und kostet eigene Handgriffe; bei kleinen Reparaturen kann beides entfallen.
- **Im Browser durchgespielt, erfundene Daten:** zwei Angebote, Annahme, Termin, Brief an die Mieterin abgelegt, Arbeit erledigt, höhere Rechnung zugeordnet, Rückfrage vor Überweisung und Buchung, Bestätigung über den Kontoauszug (eine Buchung), Versicherungsfall, Storno; dazu eine WEG mit Auftrag über der Wertgrenze. Überweisungsdatei aus der Aufgabe über 89,00 € erzeugt, nicht verschickt. Breite 1024 und 375 px, das Handy auch dunkel.
- **Umstellung:** Datenbank mit dem alten Code angelegt (Stand 67) und mit dem neuen geöffnet (68): Integrität und Fremdschlüssel in Ordnung, eine alte gebuchte Rechnung erscheint als „von Hand“.
- **Tests:** Testlauf 672, Rechentest 816, Server 298, Sicherung 31, Claude 37, FinTS 23, alle grün. Der Test zu F-055 (gesendete Mail) schlug in einem von sechs Läufen fehl: Laut Code liest die Texterkennung das Dokument danach im Hintergrund als „Programm“ und kann vor der Prüfung speichern. Nicht geändert.
- **Klicktest (Auswahl):** 0 Fehler (149 Seiten, 835 Knöpfe, 146 Dialoge). Den ganzen Schadensablauf spielt er nicht durch.
- **Nicht geprüft:** Ablage als PDF in der Mac-App (im Browser wird HTML abgelegt), die Überweisungsdatei bei einer echten Bank, die übrigen Stile.
- **Offen:** zwei Fragen für den Steuerberater, siehe E-28.

## Betriebskosten: Belege bis Abrechnung, Versand und Widerspruch (E-29, 2026-12-25, veröffentlicht mit 0.39.0)
- **Neu:** Eine Abrechnung ist erst Entwurf, dann freigegeben. Die Freigabe bucht und legt je Mieter den Brief in die Akte. „Versand und Zugang“ hält Tag und Weg je Mieter fest und zeigt, bis wann Einwände möglich sind. „Korrigieren…“ zeigt alt und neu, storniert die alte Buchung und bucht die neue. Ein Einwand hängt als Aufgabe an der Abrechnung, die Antwort ist vorausgefüllt. Die Belegmappe sammelt alle Rechnungen nach Kostenart. Kosten einer einzelnen Wohnung kann man auf Wunsch nur ihr zuordnen.
- **Behoben:** F-120 bis F-125. Am wichtigsten sind F-123 (Zinsen zu früh) und F-125 (Steuerpaket der anderen Welt).
- **Handgriffe bei drei Mietern (Klick, Auswahl oder Eingabe je eins):**

| Schritt | vorher | jetzt |
|---|---|---|
| Buchen und Briefe einzeln ablegen | 3 für Buchung und ein Sammel-PDF, Ablage je Mieter von Hand | 2, abgelegt |
| Zugang für alle festhalten | nicht möglich | 2 bis 4 |
| Abrechnung korrigieren | 10, Briefe wieder von Hand ablegen | 3, abgelegt |
| Einwand aus dem Posteingang beantworten | 6, Frist selbst ausrechnen | 6, Frist und Abrechnung stehen dabei |

  „Vorher“ ist aus dem alten Code gezählt, nicht durchgespielt. Keine Zeit gemessen.
- **Im Browser durchgespielt, erfundene Daten:** drei Mieter, Grundsteuer nur einer Wohnung (von Hand gerechnet: 700, 400, 400 €), zweimal gespeichert, freigegeben, Zugang für alle, Korrektur auf 730, 430, 430 € mit Storno, zweite Abrechnung für denselben Zeitraum abgelehnt, Widerspruch aus dem Posteingang bis zum vorausgefüllten Brief. Die Belegmappe wurde direkt vom Server abgerufen: drei Belege, eine Buchung ohne Beleg. Hell und dunkel; am Handy ist die Seite nur zum Ansehen.
- **Umstellung:** Datenbank mit dem alten Code angelegt (Stand 68) und mit dem neuen geöffnet (69): Integrität und Fremdschlüssel in Ordnung, Zeilenzahlen unverändert.
- **Tests:** Testlauf 720, Rechentest 816, Server 301, Sicherung 31, Claude 37, FinTS 23, alle grün.
- **Klicktest (Auswahl):** 0 Fehler. Er berechnet eine Abrechnung und erzeugt das PDF; Freigabe, Zugang und Korrektur spielt er nicht durch.
- **Nicht geprüft:** Ablage als PDF und Speichern der Belegmappe in der Mac-App, die übrigen Stile.

## WEG-Jahr: Abrechnung bis Protokoll (E-30, 2026-12-25, veröffentlicht mit 0.39.0)
- **Neu:** Eine Leiste zeigt je WEG, wo das Jahr steht. Abrechnung und Wirtschaftsplan kommen mit einem Klick und fertigem Beschlussvorschlag auf die Tagesordnung oder in einen Umlaufbeschluss. Je Eigentümer liegt ein PDF in der Akte, die Versandliste hält Tag und Weg fest. Gebucht wird erst mit Beschluss. Eine Korrektur bucht nach neuem Beschluss nur den Unterschied. Vor der Abrechnung meldet eine Prüfung fehlende Sollstellungen und offene Bankbewegungen.
- **Behoben:** F-126 bis F-135. Am wichtigsten sind F-126 und F-127: Benutzer mit Zugang nur zu einer Welt kamen an Daten der anderen.
- **Handgriffe bei drei Einheiten (Klick, Auswahl oder Eingabe je eins; Versammlung schon angelegt):**

| Schritt | vorher | jetzt |
|---|---|---|
| Abrechnung mit Beträgen auf die Tagesordnung | 7, Beträge von Hand abgetippt | 2 |
| Drei übliche Punkte ergänzen | 12 | 1 |
| Einladung mit Abrechnung und Plan je Eigentümer | 3 Sammel-PDFs, von Hand sortieren und ablegen | 1, abgelegt |
| Abstimmen, alle dafür | 5 | 3 |
| Buchen | 2, auch ohne Beschluss möglich | 2, nur mit Beschluss |

  „Vorher“ ist aus dem alten Code gezählt, nicht durchgespielt. Keine Zeit gemessen. Das Eintragen des Versands ist neu und kostet eigene Handgriffe.
- **Im Browser durchgespielt, erfundene Daten:** drei Einheiten, eine mit zwei Eigentümern, eine im Planjahr verkauft. Versammlung von der Abrechnung (200, 175, 125 €) bis zum Protokoll mit Vertretung und Stimmverbot, Buchung, neues Hausgeld für Verkäuferin und Käuferin. Dann mit frischen Daten Umlaufbeschluss, Korrektur (Unterschied 40, 35, 25 €), Beschluss von außerhalb, Online-Versammlung. Die abgelegten Schreiben gelesen. Beschluss-Sammlung und Wirtschaftsplan dunkel, Beschluss-Sammlung bei 375 px; die übrigen Seiten am Handy nicht.
- **Umstellung:** Datenbank mit dem alten Code angelegt (Stand 69) und mit dem neuen geöffnet (70): Integrität und Fremdschlüssel in Ordnung, alte Pläne und Abrechnungen unverändert.
- **Tests:** Testlauf 777, Rechentest 816, Server 303, Sicherung 31, Claude 37, FinTS 23, alle grün.
- **Klicktest (Auswahl):** 0 Fehler. Beschluss, Versand, Umlauf und Korrektur spielt er nicht durch.
- **Nicht geprüft:** Ablage als PDF in der Mac-App (im Browser wird HTML abgelegt), die übrigen Stile.

## Wer macht welchen Schritt (E-31, 2026-12-25, veröffentlicht mit 0.40.0)
- **Neu:** Mieterwechsel, Reparatur, Betriebskosten, WEG-Jahr, Umlaufbeschluss, Post, Monatskarte und Jahreswechsel zeigen dieselben Zeichen, Punkte und Wörter. Darunter steht der nächste Schritt mit Frist und dem, was Mietshaus danach tut. Das Cockpit sammelt die laufenden Abläufe in drei Gruppen. Vor dem Buchen, Freigeben und Stornieren steht, was passiert und ob es sich zurücknehmen lässt.
- **Behoben:** F-112, F-136, F-137. F-137 betrifft auch die veröffentlichte 0.39.0.
- **Im Browser durchgespielt, erfundene Daten:** Cockpit in beiden Welten, Reparatur, Rechnung im Postfach, Betriebskosten bis zur Freigabe (drei Nachzahlungen, 1.800 €), Umlaufbeschluss, WEG-Jahr, Mieterwechsel, Kautionsabrechnung, eine Doppelbuchung über 240 € storniert. Cockpit, WEG-Jahr und Reparatur bei 375 px. Cockpit dunkel im Stil Warm und hell im Stil Mosaik; Kontrast der neuen Liste in allen sechs Kombinationen gerechnet, mindestens 5,7.
- **Tests:** Testlauf 834, Rechentest 816, Server 303, Sicherung 31, Claude 37, FinTS 23, alle grün.
- **Klicktest (Auswahl):** 0 Fehler, 149 Seiten, 585 Knöpfe. Danach geändert: ein Zeichen im Mieterwechsel, durch einen Test gedeckt. Läuft jetzt in Teilen, gut 6 Minuten.
- **Nicht geprüft:** ob die Zeichen die Arbeit wirklich beschleunigen (nichts gemessen), Mac-App, echtes Handy, Mieterwechsel und Betriebskosten in den übrigen Stilen.

## Offene Punkte abgearbeitet (E-32, 2026-12-25, veröffentlicht mit 0.40.0)
- **Behoben:** F-138 bis F-147. Am wichtigsten: Kontoauszüge mehrerer Banken (F-138, F-140) und verlorene Unterschriften am Handy (F-145).
- **Neu:** Hinweise zu Aufrechnung und Versicherungserstattung, Übergabeprotokoll speichert sich selbst.
- **Mac-App:** als Paket gebaut (Stand vor F-142 und F-147) und mit erfundenen Daten durchgespielt: PDF sichern, ablegen und öffnen, Belegmappe, Steuerpaket, Sicherung, Texterkennung. In Ordnung.
- **Stile:** Mieterwechsel (33 Texte) und Betriebskosten mit fertiger Berechnung (139 Texte) in drei Stilen, hell und dunkel, 1280 und 375 px: Kontrast und Breite in Ordnung. Farbige Links in hellen Glas-Fenstern dunkler (F-112), rechnerisch mindestens 4,6 statt 3,8.
- **Seltener Testfehler zu F-055:** kein Fehler des Programms. Die Texterkennung stempelte das Dokument manchmal vor der Prüfung; geprüft wird jetzt am Änderungsprotokoll.
- **Tests:** Testlauf 877, Rechentest 816, Server 304, Sicherung 31, Claude 37, FinTS 23, alle grün.
- **Klicktest:** voll am Zwischenstand (vor den drei Neuerungen und der Linkfarbe) 149 Seiten, 1.156 Knöpfe, 219 Dialoge, 0 Fehler; danach in Auswahl 149 Seiten, 635 Knöpfe, 92 Dialoge, 0 Fehler. Jeder geöffnete Dialog wird jetzt auch bei 375 px gemessen.
- **Nicht geprüft:** echtes iPhone mit Safari, echtes Postfach, echte Bankdateien, signierte Mac-App samt Update auf dem Gerät des Eigentümers.

## Reparaturen selbst machen (E-33, 2026-12-25, veröffentlicht mit 0.41.0)
- Im Mietshaus zeigt eine Reparatur nur noch gemeldet, geplant, erledigt; „Doch eine Firma“ schaltet auf den vollen Ablauf. Cockpit und Aufgabe nennen denselben nächsten Schritt.
- 36 neue Prüfungen, vor der Änderung rot: Schritte, Termin im Kalender, Arbeitszeit ohne Buchung, Wechsel hin und zurück, Fotos, WEG und gemischtes Haus, Trennung der Welten, Umstellung einer Datenbank mit Schema 70.
- Im echten Fenster durchgeklickt (1300 und 390 Pixel breit): Termin, Fotos umlegen, Rückfrage, Firma und zurück, erledigt.
- Nicht geprüft: Kamera am echten iPhone.

## Übergaben, Handy, alle Häuser (E-34, E-35, 2026-12-26, veröffentlicht mit 0.41.0)
- **Übergaben** lassen sich löschen und wieder öffnen; 18 neue Prüfungen, vor der Änderung rot. Auf dem Weg gefunden und behoben: Vom Handy wurden Protokolle als HTML ohne Fotos abgelegt.
- **Alle Häuser zuerst:** in Miete und WEG mit je zwei erfundenen Häusern alle Seiten geöffnet, keine Fehlermeldung. Auswahl, Seitenwechsel, Neustart, Links und die Frage nach dem Haus geprüft.
- **Handy (390 Pixel):** Seiten aus Miete, WEG und Projekten auf Breite und Knopfgröße gemessen, die wichtigsten Seiten und Dialoge im Bild angesehen. Behoben: Name des Hauses stand Buchstabe für Buchstabe untereinander; das Feld für den neuen Zählerstand lag außerhalb des Bildes; Knöpfe waren nur 24 bis 31 Pixel hoch, jetzt 40; Dialoge nutzen die ganze Breite; Hinweise zum Ziehen mit der Maus erscheinen dort nicht mehr.
- **Breite Listen:** mit E-36 gelöst, siehe unten.
- **Nicht geprüft:** echtes iPhone mit Safari (Teilen, Kamera).
- **Tests:** Testlauf 931, Rechentest 816, Server 304, Sicherung 31, Claude 37, FinTS 23, alle grün. Klicktest in Auswahl: 149 Seiten, 271 Knöpfe, 72 Dialoge, 0 Fehler. Ein neuer Prüfschritt war im ersten Lauf selbst falsch (kein Fokus im verdeckten Fenster), berichtigt und dieser Teil wiederholt.

## Handy-App neu geordnet (E-36, 2026-12-26, veröffentlicht mit 0.41.0)
- **Gebaut:** Seite „Heute“, neue untere Leiste, Jago in der Kopfleiste, Listen als kurze Zeilen (`src/kurzzeilen.ts`, `src/views/Heute.tsx`).
- **Handy-Runde (375 Pixel):** 114 Seiten aus allen Bereichen gemessen, keine zu breit. Neu im Klicktest: „Heute“ mit vier Knöpfen, „Mehr anzeigen“, Häuser als kurze Zeilen, Aufklappen, Jago oben, am großen Bildschirm keine Reste.
- **Im Prüflauf gefunden und behoben:** Eine Übergabe öffnete sich am Handy erst beim zweiten Tipp. Zeilen, in denen es nur „Öffnen“ gibt, öffnen jetzt beim ersten.
- **Tests:** Testlauf 931, Rechentest 816, Server 304, Sicherung 31, Claude 37, FinTS 23, alle grün. Klicktest: 149 Seiten, 553 Knöpfe, 79 Dialoge, 0 Fehler. Der Teil „rest“ brach beim ersten Lauf an der Übergabe ab und lief nach der Behebung samt voller Handy-Runde ohne Fehler. Die anderen Teile (großer Bildschirm) liefen vor dieser Behebung, die nur das Handy betrifft.
- **Nicht geprüft:** echtes iPhone mit Safari (Kamera, Teilen). Finanzseiten am Handy nur auf Breite gemessen und leer im Bild angesehen, nicht mit gefüllten Listen.

## Assistent für neue Häuser und Einheiten (E-38, 2026-12-27, veröffentlicht mit 0.42.0)
- **Gebaut:** Assistent in fünf Schritten (`src/views/Anlegen.tsx`, `AnlegenUnterlagen.tsx`, `src/anlegen.ts`), Speichern in einem Zug (`electron/anlegen.cjs`), Lesen der Unterlagen (`electron/stammdatenlesen.cjs`), Liste „Fehlt noch“ (`src/views/FehltNoch.tsx`), Datenbank Schema 72.
- **Durchgespielt** am großen Bildschirm (hell) und in Handygröße (390 Pixel, dunkel): Mietvertrag aus dem Postfach, Darlehen mit Restschuld, sechs Zeilen, Anfangsstände, Zähler, Anlegen, Baujahr nachtragen. Keine Fehlermeldung, nichts zu breit.
- **Dabei gefunden und behoben:** leere Darlehenszeile sperrte das Anlegen; das gewünschte Haus ging verloren, wenn schon ein Entwurf da war; Jago verdeckte „Weiter“.
- **Tests:** Testlauf 1000, Rechentest 816, Server 304, Sicherung 43, Claude 37, FinTS 23, alle grün. Voller Klicktest für 0.42.0: 149 Seiten, 1154 Knöpfe, 215 Dialoge, 0 Fehler, dazu die Handy-Runde mit 114 Seiten. Datenbank aus 0.41.0 geöffnet (Schema 71 auf 72), alle Zeilen gleich.
- **Nicht geprüft:** echte Unterlagen der vier Arten (alle Prüftexte sind erfunden), echtes iPhone mit Safari.

## Meldungen zu 0.42.0: Lesen, Hochladen, Warteschlange (E-39, F-150 bis F-156, 2026-12-28, veröffentlicht mit 0.42.1)
- **Gemeldet:** falsche Angaben aus Verträgen, springendes Original, Ordner und mehrere Dateien nicht hochladbar, sieben festhängende Änderungen auf einem Gerät.
- **Nachgespielt** im echten Fenster (1440 und 390 Pixel) mit erfundenen Unterlagen: drei PDFs auf einmal, Ordner mit Unterordner, unlesbare und nicht durchkommende Datei, Verwerfen, 16 Felder überfahren, Klick ins Feld.
- **Dabei gefunden und behoben:** Postfach las Verträge wie Rechnungen (F-154), Ampelfenster ließ die Seite durchscheinen (F-156).
- **Tests:** Testlauf 1020, Rechentest 816, Server 305, Sicherung 43, Claude 37, FinTS 23, alle grün; Archivtest ohne Fehler. Klicktest in Auswahl: 149 Seiten, 36 Knöpfe, 6 Dialoge, 0 Fehler.
- **Nicht geprüft:** echte Verträge, das betroffene Gerät, echtes iPhone mit Safari, Ordner ins Fenster ziehen mit der Maus (nur die Auswahl über den Knopf).

## Lesen und Vergleichen (E-42, F-160, F-161, 2026-12-28, veröffentlicht mit 0.43.1)
- **Gebaut:** Vergleichsansicht (`src/views/VorschlagVergleich.tsx`, `electron/claudeVergleich.cjs`), Lesen von Office-Dateien, Entschlüssler für Scans, Erklärung der Arten unter „Objekte“.
- **Nachgespielt** im echten Fenster (1400 und 390 Pixel) mit erfundenen Unterlagen: Person, Mietvertrag, gedrehte Seiten, Word-Datei, Übernehmen mit Sprung zum nächsten Vorschlag, drei Scanformate.
- **Tests:** Testlauf 1027, Rechentest 816, Server 305, Sicherung 43, Claude 89, Lesetest 19, FinTS 23, alle grün; Archivtest ohne Fehler. Klicktest in Auswahl: 149 Seiten, 68 Knöpfe, 8 Dialoge, 0 Fehler (vor dem Anheben der Version).
- **Nicht geprüft:** die echten Scans und Office-Dateien aus dem Postfach, echtes iPhone mit Safari, fertig gepackte Mac-App und Server-Image.

## Ideen aus Videos: Ablage prüfen, Titel, Knopf, Tabellen (E-45, 2027-01-01, veröffentlicht mit 0.44.0)
- **Gebaut:** „Ablage prüfen“ im Archiv, sprechende Titel (`electron/titel.cjs`), Ziel am Knopf „Ablegen und weiter“, feste erste Spalte ab 801 Pixel.
- **Nachgespielt** im echten Fenster (1360, 960, 900 und 390 Pixel, hell, dunkel, mit Glas) mit erfundenen Unterlagen. Dabei behoben: Knopfleiste klebte unter 1200 Pixel nicht, schwebendes Symbol lag über dem Knopf.
- **Tests:** Testlauf 1027, Rechentest 816, Server 305, Sicherung 43, Claude 89, Lesetest 31, Ordnungstest 35, FinTS 23, alle grün; Archivtest ohne Fehler. Voller Klicktest: 149 Seiten, 1178 Knöpfe, 221 Dialoge, 0 Fehler.
- **Nicht geprüft:** echte Unterlagen, echtes iPhone, Trefferquote im echten Archiv.

## Zwei Erkennungen für Scans und Fotos (E-46, 2027-01-01, veröffentlicht mit 0.44.0)
- **Gebaut:** `electron/paddle.cjs`, `electron/abgleich.cjs`, Markierung uneiniger Werte, Hinweis auf der Statusseite, Rauchtest des Server-Images liest mit PaddleOCR.
- **Tests:** Testlauf 1027, Rechentest 816, Server 305, Sicherung 43, Claude 89, Lesetest 43, Ordnungstest 35, FinTS 23, alle grün. Archivtest und Update einer Datenbank von 0.43 ohne Fehler. Voller Klicktest: 149 Seiten, 1178 Knöpfe, 221 Dialoge, 0 Fehler. Gepackte Mac-App liest einen A4-Brief mit Kleingedrucktem vollständig.
- **Nicht geprüft:** Server-Image (Docker lief auf dem Mac nicht; der Rauchtest läuft vor jeder Veröffentlichung bei GitHub), Geschwindigkeit auf dem NAS, echte Unterlagen, um 90° gedrehte Seiten.

## Werte richtig einsetzen (E-47, F-165, 2027-01-02, veröffentlicht mit 0.46.0)
- **Gebaut:** Rollen für Beträge, Daten und Nummern, Lernen aus Korrekturen je Absender, Abgleich mit Rechnung und Stammdaten, „Neu lesen“ für alle Werte. Version 0.45.0.
- **Messung, Grenzen:** siehe E-47.
- **Tests:** Feldertest 30 (neu), Testlauf 1027, Rechentest 816, Server 305, Claude 89, Sicherung 43, Lesetest 43, Ordnungstest 35, FinTS 23, Archivtest und Update von 0.43 ohne Fehler. Klicktest in Auswahl (alle 149 Seiten geöffnet, keine Oberflächendatei geändert): 0 Fehler.

## Alles neu lesen, Excel-Beträge (E-48, F-166, F-167, 2027-01-02, veröffentlicht mit 0.46.0)
- **Gebaut:** Knopf „Alles neu lesen…“ in Postfach und Archiv mit Fortschritt, Ergebnisliste und Mitteilung am Ende. Gehört zu 0.45.0.
- **Tests:** Lesetest 49, Feldertest 47, Server 307, Testlauf 1027, Rechentest 816, Claude 89, Sicherung 43, Ordnungstest 35, FinTS 23, alle grün; Archivtest ohne Fehler. Klicktest in Auswahl (Postfach, Archiv und Rechnungen mit allen Knöpfen): 0 Fehler. Im Browser mit erfundenen Unterlagen angesehen (1024 und 375 Pixel).
- **Nicht geprüft:** echte Unterlagen, Dauer auf dem NAS.

## Sichere ablegen, Buchungen ohne Beleg, alte Dateien, Bausteine (E-49 bis E-51, F-168, 2027-01-02, veröffentlicht mit 0.46.0)
- **Gebaut:** „Sichere ablegen…“ im Postfach, Reiter „Ohne Beleg“ unter Buchungen, Lesen von .doc und .xls, nodemailer 11 und zehn kleinere Aktualisierungen. Version 0.46.0.
- **Tests:** Testlauf 1027, Rechentest 816, Server 309, Claude 89, Lesetest 57, Ordnungstest 57, Feldertest 47, Sicherung 43, FinTS 23, alle grün; Archivtest und Öffnen einer Datenbank aus 0.43 ohne Fehler. Mailversand mit nodemailer 11 gegen den Test-Mailserver.
- **Klicktest voll:** alle vier Teile 0 Fehler. Der Teil „rest“ wurde einzeln wiederholt, weil eine neue Prüfung selbst fehlerhaft war (Testbuchung über ein Jahr alt). Danach nur noch die Knopfleiste im Fenster „Sichere ablegen“ gestaltet, im Browser angesehen (1100 und 375 Pixel, nur helle Ansicht).
- **Nicht geprüft:** echte Unterlagen und Buchungen, Dauer bei rund 1.500 Unterlagen auf dem NAS, Versand über ein echtes Postfach.

## Großes Postfach, offene Rechnungen, Ohne Beleg für alle, Jago (E-52, F-169 bis F-172, 2027-01-02, veröffentlicht mit 0.47.0)
- Anlass: Messung mit 8 Häusern, 64 Wohnungen und 5.000 erfundenen Unterlagen. Zahlen und Ursachen in FUNDE.md (F-169). Gemessen auf dem Mac, das NAS ist langsamer.
- Datenbank aus 0.43 in einem Zug geöffnet (Schema 73 auf 74), keine Abweichung, Integrität in Ordnung.
- Tests: Testlauf 1035, Rechentest 816, Server 311, Ordnung 61, Lesen 57, Felder 47, Sicherung 43, Claude 89, FinTS 23, je 0 falsch. Archivtest in Ordnung. Klicktest in Auswahl (Miete und Rest): 0 Fehler; WEG, Projekte und Finanzen wurden diesmal nicht durchgeklickt.
