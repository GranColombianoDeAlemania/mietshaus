# Entscheidungen

- **E-01 (2026-12-02):** Die noch nicht veröffentlichte Version 0.32.0 wurde als erster Commit auf `testlauf/2026-12-02` gesichert, damit Tests und Fixes darauf aufbauen. master und Releases bleiben unberührt; veröffentlicht wird erst auf ausdrückliches „Push + Release“ des Eigentümers.
- **E-02:** Keine echten Daten: Für alle Tests werden erfundene Daten in Speicher-Datenbanken (`open(':memory:')`) oder Temp-Ordnern erzeugt. Kopien echter Datenbanken aus früheren Migrationstests werden im Testlauf nicht verwendet.
- **E-03:** Neue Tests kommen in `scripts/testlauf.cjs` (eigene Datei, gleiche Hilfsfunktionen wie der Rechentest), damit sie klar vom Bestand getrennt sind; am Ende wird die Datei in `npm test` aufgenommen. **Umgesetzt am 2026-12-02** (vorgezogen, damit alle weiteren Änderungen gegen die Testlauf-Prüfungen laufen; die Tests hängen nicht vom heutigen Datum ab).
- **E-04:** Externe Dienste (SMTP, FinTS, Push) nur gegen nicht erreichbare Adressen oder Mocks.
- **E-05:** Paket-Updates (F-001) werden nicht eigenmächtig eingespielt, sondern als Empfehlung berichtet.
- **E-06 (2026-12-02):** Die Erwartung „CO₂ kg/m²“ im Rechentest steht jetzt auf dem gesetzlich gerundeten Wert 46,2 statt auf dem ungerundeten 46,1835 (F-049, § 5 Abs. 1 S. 3 CO2KostAufG).
  - Das schwächt den Test nicht ab: Die Prüfung ist jetzt exakt, vorher verglich sie auf 4 Nachkommastellen.
  - Die Prüfung der Stufe (70 %) bleibt unverändert.
- **E-07 (2026-12-02):** Für Abrechnungszeiträume unter einem Jahr bleibt die bisherige CO₂-Umrechnung (Wert × 365/Tage, ungerundet), bis der Eigentümer über F-053 entscheidet.
  - Das ist die konservative Wahl: Das Gesetz kürzt die Tabelle „anteilig“, legt aber weder Tage oder Monate noch die Reihenfolge von Rundung und Kürzung fest.
- **E-08 (2026-12-02):** Tests nehmen „heute“ als Ortsdatum (`electron/zeit.cjs`), so wie das Programm (F-048).
  - Die Läufe unter fremden Zeitzonen (UTC, Los Angeles, Kiritimati, Lord Howe) waren eine einmalige Probe.
  - Sie gehören nicht in `npm test`, weil sie die Laufzeit vervierfachen würden.
- **E-09 (2026-12-02):** Mutationsprüfung mit einem eigenen kleinen Skript im Scratchpad statt Stryker, also keine neue Abhängigkeit.
  - Je Lauf genau eine gezielte Mutation an einem gesetzlichen Grenzwert oder einer Rundung, z. B. `<` statt `<=`, 14 statt 15 Monate, 8 statt 9 Prozentpunkte oder `floor` statt `round`. Danach laufen Rechentest und Testlauf. Wird einer rot, gilt die Mutation als „getötet“, sonst als „überlebt“.
  - Die Originaldatei wird immer zurückgeschrieben, auch bei einem Fehler. Mutationen werden nie committet.
  - Begründung: Stryker bräuchte eine Entwicklungsabhängigkeit und Konfiguration für Electron und `node:sqlite`. Gezielte Mutationen an den Normstellen sagen für die Fachlogik mehr als zufällige Operator-Mutationen.
  - Überlebende: Ist die Mutation nach Handrechnung und Norm falsch, bekommt sie einen Test mit Handwert, und die Gegenprobe muss rot werden. Ändert sie das Ergebnis nie (gleichwertig), wird sie nur notiert. Trifft sie nachweislich unerreichbaren Code, wird sie an die wirksame Stelle verlegt – so M9: der Rückfall `?? 12` in der Indexberechnung steht hinter `NOT NULL DEFAULT 12`, geprüft wird deshalb der Setzer `mietmodellSetzen`.
- **E-10 (2026-12-02):** F-061: Ein Termin einer Dauerausgabe im festgeschriebenen Zeitraum bleibt stehen. Er wird weder übersprungen noch umdatiert. Behoben ist nur, dass er die übrigen Dauerausgaben anhielt.
  - Begründung: Überspringen ließe eine echte Lastschrift aus den Büchern fallen. Umdatieren auf den ersten offenen Tag wäre eine Buchungsentscheidung mit Folgen für die Abrechnungen. Beides entscheidet der Eigentümer (BERICHT, Risiken Punkt 9).
  - Ein Hinweis im Cockpit wäre eine neue Funktion und kommt deshalb nur auf Wunsch.

## E-11 · cross-spawn per Lockfile-Update (2026-12-02)
- **Anlass:** F-001 blockiert die CI (Audit-Schritt) und damit jedes Release.
- **Entscheidung:** Der Eigentümer hat das Paket-Update ausdrücklich beauftragt („Mach beide Pakete fertig“). Nur `cross-spawn` wird angehoben, innerhalb der vom MCP-SDK erlaubten Spanne `^7.0.5`; keine neue Abhängigkeit, package.json unverändert.
- **Nicht gemacht:** die übrigen mittleren Funde (hono, fast-xml-parser). Kleinster Eingriff; sie blockieren nichts und sind hier nicht von außen erreichbar.

## E-12 · Grenzen der Analyse (2026-12-02)
- **Auftrag:** Der Eigentümer hat Paket 2 (Robustheit) ausdrücklich beauftragt.
- **Grenzwerte:**
  - Höchstens 25 Megapixel je gerenderter PDF-Seite. A4 bei 200 dpi hat 3,9 MP, A3 7,8 MP; beide bleiben unverändert scharf.
  - Höchstens 50 Seiten mit OCR. Rechnungen und Bescheide haben selten mehr; der Rest wird vermerkt, nicht verschwiegen.
  - Höchstens 100 Megapixel je Bild. Aktuelle Handys liefern bis 48 MP.
- **Abgebrochene Analyse:** Sie wird als Fehler markiert, nicht still erneut versucht, denn ein erneuter Versuch würde wieder abstürzen. Die vorhandene Prüfung „Lesen fehlgeschlagen“ in Cockpit und Prüfbericht macht das sichtbar.

## E-13 · Entscheidungen des Eigentümers zu den offenen Funden (Katalog vom 2026-12-02)
| Fund | Entscheidung |
|---|---|
| F-008 Garagen/Stellplätze, Schlüssel „Einheiten“ | Geklärt in einer zweiten Fragerunde. Garage oder Stellplatz bleibt eine eigene Einheit, die im Vertrag der Wohnung verbunden wird („+ Garage/Stellplatz“). Die Garagenmiete ist dort ein eigener Posten: ein Vertrag, ein Mieterkonto, die Garage gilt als vermietet. Beim Schlüssel „Einheiten“ zählt sie als eigene Einheit, ihr Anteil geht an den Vertrag der Wohnung (Wohnung + Garage = 2 Anteile). Eine Garage ohne eigenen oder verbundenen Vertrag gilt als Leerstand (Anteil beim Vermieter), dazu kommt der Cockpit-Hinweis „Garage ohne Vertrag – mit Wohnung verbinden?“. |
| F-013 bauliche Veränderung | bestätigt (einfache Mehrheit beschließt, doppelt qualifizierte Mehrheit verteilt die Kosten auf alle) |
| F-042 erste Miete bei Einzug mitten im Monat | 3. Werktag ab Einzug; der Teilbetrag des Einzugsmonats muss gebucht werden, nicht erst ab dem Folgemonat. Sonst bleibt die Fälligkeit am Monatsanfang. |
| F-058 Verzugszinsen auf Nachzahlungen | Hinweis nach § 286 Abs. 3 S. 1 Hs. 2 BGB in den Abrechnungsbrief |
| F-018 Namen in festgeschriebenen Buchungstexten | nach Ablauf der Aufbewahrungsfrist anonymisieren; Beträge und Konten bleiben |
| F-053 CO₂-Einstufung bei kurzem Zeitraum | trifft beim Eigentümer nicht zu (kein CO₂-Kostenaufteilungsfall); keine Änderung |
| F-061 Dauerausgabe mit Termin im gesperrten Zeitraum | am ersten offenen Tag buchen, Text nennt den eigentlichen Termin |
| F-028 angefochtener Beschluss | Ergebnis sperren; Status, Vermerk, Gericht bleiben änderbar |
| F-030 doppelte Sonderumlage am selben Tag | Rückfrage |
| F-032 Kautionszinsen | in der Kautionsabrechnung vorschlagen |
| F-041 Fußzeile der Zahlungsbriefe | Hauskonto (wie im GiroCode) |
| F-043 / „Mietmonat ab Einzug“ | Option entfernen: alle Verträge nach Kalendermonat mit Teilmonat bei Ein- und Auszug; bestehende Verträge mit Vorschau umstellen |
| F-039 GiroCode-Zweck | byte-genau auf 331 Byte kürzen |
| Verbesserungen | alle vier: F-035 Zähler im Änderungsprotokoll, F-036 Zinsen abschnittsweise, Häuser archivieren statt löschen, zentrale Weltprüfung beim Speichern |
| Runde 2 | WEG-Ablauf komplett über den Server |


## E-14 · Einstellungen gliedern, Rollen für Benutzer (Katalog vom 2026-12-15)
| Frage | Entscheidung |
|---|---|
| Gliederung der Einstellungen | Seitenleiste mit sechs Gruppen: Allgemein & Darstellung, Benutzer & Zugang, Dokumente & Automatik, Buchhaltung & Steuer, Verbindung & Geräte, Sicherung & System. Am Handy erst die Liste, dann die Gruppe auf eigener Seite. |
| Rollenmodell | Vorlagen (Vollzugriff, Mitarbeiter, Buchhaltung, Hausmeister), je Benutzer einzelne Bereiche zusätzlich an oder ab. Ein Verwalter sieht immer alles, damit sich niemand aussperrt. |
| Feinheit der Rechte | nur sichtbar/unsichtbar je Bereich. Das ist keine Datensperre; so steht es auch am Dialog. |
| Begrenzung | nur Welten (Privat, WEG), nicht einzelne Häuser. Der Server erzwingt die Welt des Benutzers für jede Anfrage, auch für Claude und das Kalender-Abo. |

**Welt-Begrenzung, nachgeschärft nach der Prüfung mit dem Sicherheits-Skill:** Eine Begrenzung mit Loch ist schlimmer als keine, weil man ihr vertraut. Deshalb prüft jetzt jede Fachfunktion mit Haus-, Wohnungs-, Projekt-, Vertrags-, Konto- oder Dokumentnummer zuerst deren Welt, nicht nur die Listen. Das sind 83 Funktionen; sie werden über die Parameternamen gefunden, eine neue Funktion mit `objektId` ist also ohne Liste dabei. Die Gegenprobe ist belegt: Ohne die Prüfung schlägt der Servertest fehl. Die Finanzen nehmen ihre Welt ohnehin vom Server.
**Bewusst nicht begrenzt:** Personen (Adressbuch), weil Mieter und Eigentümer in beiden Welten vorkommen können.

## E-15 · Handy auf das Wesentliche (Katalog vom 2026-12-15)
| Frage | Entscheidung |
|---|---|
| Menü am Handy | Unterwegs-Kern: Cockpit, Aufgaben, Postfach, Vorgänge, Kalender, Adressbuch, Objekte, Einheiten, Zähler, Begehungen, Übergaben, Schlüssel; in Projekten zusätzlich Zeitplan, Fotos, Einkaufen. |
| Übrige Seiten | hinter „Alle Seiten“ am Ende des Menüs; Suche und Links öffnen weiter jede Seite. |
| Untere Leiste | bleibt: Postfach · Aufgaben · Foto · Mitteilungen · Mehr. |
| Inhalte | Cockpit am Handy kürzer (heute fällig, offene Vorgänge, neue Belege; Kennzahlen und Diagramme nur am großen Bildschirm). Schwere Seiten (Buchungen, Abrechnungen, Wirtschaftsplan) am Handy nur zum Ansehen. |

## E-16 · Lean, Spiel-Elemente, Claude-Stil (Katalog vom 2026-12-15)
| Frage | Entscheidung |
|---|---|
| Lean im Aufgaben-Board | Spalte „Wartet“ mit Grund (Handwerker, Eigentümer, Mieter) und Tageszähler; darüber Durchlaufzeit (Ø Tage bis erledigt) und älteste offene Aufgabe. **Keine** Grenze für „In Arbeit“. |
| Spiel-Elemente | dezent: Wochenziel-Balken und Serie „Wochen ohne überfällige Frist“, abschaltbar. Keine Punkte, Abzeichen oder Ranglisten zwischen Benutzern. |
| Claude-Stil | nach dem Ansehen der Entwürfe: in den Einstellungen umschaltbar (Darstellung → Stil: Klassisch / Warm (Claude)), je Gerät, mit Hell und Dunkel kombinierbar. Warme Töne, helle Seitenleiste, Ton-Orange für Miete, Olive für WEG, Himmelblau für Projekte, Feige für Finanzen, Serifen für Titel und große Zahlen. Kontraste per Test ab 4,5:1. |
Umgesetzt: der Stil-Umschalter. Lean und Spiel-Elemente noch nicht; Umsetzung erst auf Zuruf.

## E-17 · Ergebnis der Skill-Prüfung (Katalog vom 2026-12-15)
| Frage | Entscheidung |
|---|---|
| Lieferkette | GitHub Actions per Commit-SHA, Docker-Basisimage per Digest anheften; Dependabot hält beides aktuell. |
| Login-Bremse hinter Tailscale | bleibt wie sie ist (alle Geräte eine Adresse); nur Geräte im eigenen Tailnet erreichen den Server. |
| Mieterwechsel ohne Zwischenablesung | nur warnen (F-067); Verbrauch weiter nach Tagen, keine Gradtagzahlen. |
| Verwalterbestellung (§ 26 WEG) | Ende der Bestellung je WEG erfassen, Hinweis rechtzeitig vorher; Warnung bei mehr als 5 Jahren (erste Bestellung 3). |
| Datumshilfen | eine gemeinsame `datumDe`, die auch Zeitstempel verträgt. |
| Geheimnis-Scanner | gitleaks auf dem Mac (Homebrew) als Prüfung vor jedem Commit und Push; keine Projektabhängigkeit. |

**Umgesetzt (E-17):**
- Actions per SHA (Kommentar mit Version), Basisimage per Digest; der Testlauf prüft beides.
- Verwalterbestellung: Felder „bestellt ab/bis“ und „Erstbestellung“ am Objekt; der Prüfbericht meldet bei WEG-Objekten ein fehlendes Ende (Hinweis), eine zu lange Bestellung, ein Ende in den nächsten 6 Monaten (Warnung) und eine abgelaufene Bestellung (Fehler).
- `datumDe` steht einmal in electron/zeit.cjs; 12 eigene Fassungen entfernt; der Testlauf verhindert neue.
- gitleaks 8.30.1 per Homebrew; Prüfung vor jedem Commit und Push über .git/hooks (lokal, nicht im Repo). Ein Fehlalarm (Wortvektoren in electron/bildwoerter.json) steht mit Begründung in .gitleaksignore. Ganzer Verlauf: 0 Funde. Ein erfundener Test-Token im Stage wird abgewiesen.

## E-18 · Katalog nach der Skill-Prüfung Teil 2 (2026-12-15)
| Frage | Entscheidung |
|---|---|
| Soll-Abgleich (F-069) | so lassen: alle Vertragsmonate seit Beginn, alte Differenzen bleiben sichtbar. |
| Lean und Spiel (E-16) | jetzt umsetzen, alles: Spalte „Wartet“ mit Grund und Tageszähler, Durchlaufzeit und älteste Aufgabe über dem Board, dezentes Wochenziel und Serie „Wochen ohne überfällige Frist“, abschaltbar. |
| Abhängigkeiten | `npm audit fix` ohne Major-Sprünge; Inhalt von Dependabot #12 auf dem Testlauf-Branch übernehmen (master bleibt unangetastet); #10 (Node 25, keine LTS) schließen; Electron 45 (#3) später separat. |
| Altlasten | alle vier: Ende-zu-Ende-Tests Kaution und Mieterwechsel, Test Belegeingang, db.cjs aufteilen (mit gemeinsamem Schreib-Helfer, ohne Verhaltenswechsel), Grundschrift 14,5 → 15 px mit drei Kleinstufen (Handy-Klicktest). |
Umsetzung (Stand 2026-12-16):
- Abhängigkeiten: 139494a (npm audit 0 Lücken; #10 geschlossen, #12 offen, weil es auf master zielt).
- Altlasten Kaution/Mieterwechsel f42845b, Belegeingang 036cfe7, db.cjs-Aufteilung und Schreib-Helfer 914febe.
- Lean (E-16), technische Festlegungen dazu:
  - Die Tage `wartet_seit` und `erledigt_am` setzen Datenbank-Trigger beim Statuswechsel. So stimmen sie auf jedem Weg (Board, Formular, Claude, Server), nicht nur über die Oberfläche.
  - Alte erledigte Aufgaben bekommen kein nachgetragenes Datum. Die Durchlaufzeit zählt ab der Einführung; wartende Aufgaben zählen ab dem Tag der Migration.
  - Der Startpunkt der Serie wird gemerkt (`einstellungen.lean_seit`), damit sie nicht rückwirkend Wochen ohne Daten mitzählt.
  - Einkäufe zählen nicht mit. Kennzahlen gelten je Welt (Privat/WEG) wie das Board.
  - Wochenziel (Vorgabe 5) und Serie sind eine Anzeige je Gerät, abschaltbar unter Einstellungen → Darstellung. Es gibt keine Punkte und keine Ranglisten.
  - Durchlaufzeit und älteste Aufgabe bleiben immer sichtbar; sie sind Kennzahlen, kein Spiel.
- Grundschrift: 14,5 → 15 px. Die sieben Textgrößen 11–14 px sind jetzt drei Stufen (`--klein-1` 14, `--klein-2` 13, `--klein-3` 12 px).
  - Abzeichen, Zähler, Diagrammachsen und Großbuchstaben-Marken (9,5–10,5 px) behalten ihre Größe; sie sitzen in Kästchen fester Höhe.
  - Messung über acht Seiten: 96 % des Textes in 12–15 px (vorher 37 % allein in 12,5 px). Am Mac und bei 375 px Breite läuft nichts seitlich über.

## E-19 · Push ist Release, mit Neuerungen für alle Benutzer (2026-12-16)
Der Eigentümer: „push = release; ab jetzt schreiben wir immer die neuen Features oder wichtigen Änderungen mit rein, damit die anderen Benutzer das in ihren Mitteilungen sehen, wenn sie eine neue Version erhalten.“

Umsetzung:
- **Eine Quelle:** `electron/neuerungen.cjs`, je Version die Punkte in Alltagssprache, die wichtigsten zuerst.
- **Mitteilung:** Nach dem Update erhält jeder aktive Benutzer „Neu in Mietshaus X“. Sie gilt in jedem Betrieb (NAS und Mac allein), nicht mehr nur auf dem NAS.
  - Wurden Versionen übersprungen, erscheinen die Punkte aller Versionen dazwischen, die neueste zuerst.
  - Die Mitteilung zeigt nur ganze Punkte, bis zur Grenze von 500 Zeichen. Danach folgt ein Hinweis auf „Was ist neu?“.
- **GitHub-Release:** Sein Text kommt aus derselben Datei. Ein Tag ohne Eintrag lässt den Build scheitern, und der Testlauf prüft, dass die Version in package.json einen Eintrag hat.

## E-20 · Kleine Updates mit in 0.36.1 (2026-12-22)
- Der Eigentümer: „Erst Updates dazu“. Übernommen ist der Inhalt von Dependabot #13 (14 kleine Updates) und `npm audit fix` ohne `--force` (semver).
- Der rote Test an #13 kam nur vom festen Datum im Rechentest (F-080), nicht von den Paketen.
- **Bleibt offen:** `plist` (hoch, Rekursion beim Lesen binärer plist-Dateien) über `@electron/packager`. Das Werkzeug läuft nur beim Bauen der Mac-App und liest nur eigene Dateien. npm bietet als Ausweg nur `@electron/packager` 0.0.0 an.
- Große Sprünge (Electron 45, web-push 4, react-table 9, qrcode-generator 2) bleiben eigene Umstellungen.

## E-21 · Große Paket-Updates (2026-12-22)
- Der Eigentümer: „mach danach mit den offenen punkten weiter“. Übernommen: Electron 45.8.2, web-push 4.0.0, @tanstack/react-table 9.3.1, qrcode-generator 2.0.4, dazu die kleinen Updates imapflow 2.15.1 und nodemailer 10.6.8 (Inhalt von Dependabot #14 bis #18).
- Keine neue Abhängigkeit, nur neue Versionen vorhandener Pakete.
- **react-table 9:** src/Tabelle.tsx umgestellt. Im Browser geprüft: Sortieren, Schnellfilter, Pfeiltasten, 260 Zeilen.
- **qrcode-generator 2:** siehe F-084.
- **web-push 4:** Verschlüsselung offline geprüft. Eine echte Push-Nachricht wurde nicht verschickt (externe Dienste nur als Mock).
- **Bleibt offen:** `plist` im Packwerkzeug, siehe E-20.

## E-22 · Zugang, Briefvorlagen, Buchungsvorlagen mit Kontrolle (2026-12-22)
- **Anlass:** Der Eigentümer war mit dem Zurücksetzen von Passwörtern und der Einarbeitung neuer Benutzer unzufrieden und wollte mehr Briefvorlagen sowie Buchungsvorlagen, die ohne KI funktionieren und später kontrolliert werden.
- **Antworten im Katalog:**
  - Passwort: kurzer Code und Notfallcodes, mindestens 12 Zeichen. Bestehende Passwörter gelten weiter.
  - Kontrolle: Eine Buchung zählt sofort und ist „ungeprüft“. Prüfen soll eine andere Person; eigene Buchungen gehen auch, dort steht „selbst geprüft“.
  - Einarbeitung: Einladung in einem Schritt, danach geführte erste Schritte, einfachere Anleitung für Tailscale und App. Ein Überblick für Verwalter war nicht gewünscht.
  - Briefe: alle vier Gruppen. Buchungen: laufende Hauskosten, Miete und Mieter, WEG. „Seltene Fälle“ waren nicht gewünscht.
- **Umsetzung der Kontrolle:** Der Prüfstand steht in einer eigenen Tabelle neben der Buchung. So ändert das Prüfen nie eine festgeschriebene Buchung, und die Sperre bleibt unverändert.
- **Nicht zu prüfen:** Sollstellungen, automatische Dauerausgaben, Abrechnungen, Stornos und alle Buchungen von vor dem Update.
- **Claude** kann Buchungen vorschlagen, aber nicht als geprüft bestätigen.
- **Rechtliche Angaben** in neuen Briefen wurden am 2026-12-22 gegen gesetze-im-internet.de geprüft. Das ist keine Rechtsberatung.
- **Klicktest:** Das Muster für die Betriebskostenabrechnung prüft jetzt den Anfang des Dateinamens, weil auch ein neuer Brief das Wort im Namen trägt. Der geprüfte Inhalt ist derselbe.
- **Keine neue Abhängigkeit.** Entwurf: docs/superpowers/specs/2026-12-22-zugang-briefe-buchungsvorlagen-design.md

## E-23 · Dritter Stil „Kaffee Mosaik“ (2026-12-23)
- **Anlass:** Der Eigentümer wollte sein Designsystem „Kaffee Mosaik“ zusätzlich haben, umschaltbar und nicht direkt sichtbar.
- **Wahl:** Einstellungen → Darstellung → Stil, oder in der Befehlssuche „Stil: …“. Ohne Wahl bleibt Klassisch. Die Wahl gilt je Gerät. Die Befehlssuche hat jetzt einen Eintrag je Stil statt eines Umschalters, damit niemand aus Versehen im neuen Stil landet.
- **Übernommen:** Farbwerte hell und dunkel, Schriften, Fugen statt Schatten, kleine Radien, Muster hinter Logo und Anmeldung (nie hinter Text).
- **Abweichungen vom Design, bewusst:**
  - Abgeleitete Töne, die es dort nicht gibt: dunkles Gelb und Orange für Schrift, helles Orange als Fläche, Gelb der Ampel (nötig für lesbaren Kontrast).
  - Überschriften kleiner als dort (34 statt 44 px), weil die Seiten dichter sind.
  - Ein Grün für alle Bereiche. Miete, WEG, Projekte und Finanzen unterscheidet der Umschalter, Privat (Orange) und WEG (Grün) die Weltfarbe.
  - Der Glas-Effekt ist in diesem Stil immer aus.
  - Das große Bild, die Blatt- und Kirschfiguren und das Du bei den Texten sind nicht übernommen.
- **Schriften:** Barlow und Big Shoulders Display (SIL OFL 1.1) liegen in der App, Lizenz in public/lizenzen. Kein Abruf bei einem Schriftdienst, keine neue Abhängigkeit. Geladen werden sie nur in diesem Stil.
- **Für alle Stile geändert:** Die Linie „heute“ im Zeitplan hatte eine feste Farbe und nimmt jetzt das Rot des Stils.

## E-24 · Verjährung, Schäden nach Auszug, Angebotsvergleich (2026-12-23)
- **Anlass:** Der Eigentümer wollte weitere Verbesserungen, ohne früher Abgelehntes. Vorgelegt als Katalog.
- **Gewählt:** Verjährung von Rückständen, Schäden nach Auszug, Angebotsvergleich im Projekt.
- **Nicht gewählt:** Gewährleistung nach Arbeiten, Hinweis zu fernablesbaren Zählern in der Übersicht, monatliche Verbrauchsinfo (§ 6a HeizkostenV), Steckersolar und Wallbox.
- **Mietrechtsreform:** Erst bauen, wenn der endgültige Text im Bundesgesetzblatt steht. Stand 2026-12-23: vom Bundestag am 17.12.2026 beschlossen, noch nicht in Kraft. Im Code ist nichts geändert.
- **Verjährung (§§ 195, 199 BGB):** Gezeigt wird der früheste Tag, drei Jahre ab Ende des Jahres der Fälligkeit. Hemmung (§ 204), Neubeginn (§ 212) und titulierte Forderungen (§ 197) kennt die App nicht; das steht im Fenster „Offene Posten“. Lieber zu früh gewarnt als zu spät. Warnung ab Oktober, im Dezember rot; nicht, wenn der Fall beim Anwalt liegt.
- **Schäden (§ 548 Abs. 1 BGB):** Sechs Monate ab dem abgeschlossenen Auszugsprotokoll. Fehlt es, rechnet die App ab Vertragsende und sagt das dazu. Warnung 60 Tage vorher, rot in den letzten 14 Tagen.
- **Angebote:** Zusammen stehen Angebote mit derselben Aufgabe, ohne Aufgabe die mit gleicher Bezeichnung. Verglichen wird nur der Preis. „Annehmen“ legt den Auftrag an und lehnt die übrigen offenen Angebote der Gruppe ab; Firmen werden nicht benachrichtigt. Die Seite verlangt keine drei Angebote, denn eine solche Regel gibt es in der WEG nicht (BGH, 27.03.2026, V ZR 7/25).
- **Rechtliche Angaben** am 2026-12-23 gegen gesetze-im-internet.de geprüft. Das ist keine Rechtsberatung.
- **Keine neue Abhängigkeit, keine Änderung am Datenbankschema.**

## E-25 · Posteingang: Schreiben erkennen, Original daneben, nächste Schritte (2026-12-24)
- **Anlass:** Der Eigentümer wollte die Abläufe professioneller, Posteingang zuerst. Das Original soll beim Bearbeiten und Buchen daneben stehen und sich vergrößern lassen. Vorgelegt als Katalog.
- **Briefarten (gewählt, alle Gruppen):** Mieterpost (Kündigung, Mängelanzeige, Widerspruch, Belegeinsicht, Anfrage, Zahlungsproblem, neue Kontaktdaten), Anwalt und Mieterverein (dringend), Behörde und Schadenfall, Preisänderung.
- **Danach (gewählt, alle vier):** Kündigung erfassen, Vorgang mit Frist, Antwortbrief aus vorhandener Vorlage, Kontaktdaten „alt → neu“. Alles erst nach einem Klick; nichts wird von selbst gebucht, geändert oder verschickt.
- **Prüfen (gewählt, alle drei):** Fundstelle im Original beim Überfahren mit der Maus, Lernen aus Korrekturen, Text der E-Mail behalten.
- **KI:** Regeln auf dem eigenen Server. Unklares heißt „Bitte prüfen“. Claude nur auf Wunsch über die vorhandene Verbindung; von selbst geht kein Text hinaus.
- **Kündigung:** Eingang ist der Tag, an dem das Dokument ins Postfach kam, nicht das Briefdatum. Das Vertragsende rechnet weiter die vorhandene Regel (§ 573c BGB). Der Wunschtermin aus dem Brief wird nur daneben gezeigt, nie übernommen. Kam der Brief früher an, muss der Eingang von Hand geändert werden.
- **IBAN:** Vor der Übernahme warnt die App vor Betrug und verlangt die Bestätigung, dass nachgefragt wurde. Ob das geschehen ist, kann sie nicht prüfen.
- **Lernen:** Nur Art und Haus, nur vom selben Absender, nur wenn alle abgelegten Belege übereinstimmen.
- **Marktvergleich:** Aus Suchtreffern, die Seiten wurden nicht vollständig gelesen. Üblich sind Erkennen, Zuordnen und Freigabe durch Menschen (Immoware24, Hausverwalter.ai, NOVALIS, VDIV). Für „Original neben dem Formular“ und das Erkennen von Kündigungen fand sich dort kein Beleg.
- **Schema:** eine Migration, drei Spalten in `dokumente` (`gelesen`, `layout`, `mail`). Keine neue Abhängigkeit.
- **Rechtliche Angaben** sind keine Rechtsberatung.

## E-26 · Monatsablauf: Kontoauszug, Rückstand, Mahnung (2026-12-24)
Entschieden vom Eigentümer im Katalog:
- **Bank:** weitere Zahler je Mieter, ein Auszug für mehrere Häuser, Gebühr der Rücklastschrift weiterberechnen (nur mit Haken).
- **Mahnlauf:** jedes Schreiben einzeln beim Mieter ablegen, alle Häuser in einem Lauf, Warnung bei altem Kontostand. Nicht gewählt: Versand per E-Mail.
- **Mahngebühr:** 0 / 2,50 / 2,50 / 2,50 €, änderbar in den Einstellungen und in jedem Lauf.
- **Überblick:** Monatskarte im Cockpit, Hinweis auf zwei Monatsmieten (§ 543 Abs. 2 Nr. 3 BGB). Nicht gewählt: nächster Schritt nach der letzten Mahnung.

Von mir festgelegt:
- Kontoauszug für mehrere Häuser nur bei Miethäusern. Eine WEG bleibt für sich. Der Schalter ist an, wenn im Haus dieselbe IBAN steht wie in einem anderen.
- Kennung = Ziffernfolgen ab vier Stellen, die in jedem Zweck desselben Zahlers gleich bleiben. Datum, Jahr, Betrag und IBAN zählen nicht.
- „Sammelzahler“ werden am Namen erkannt (Jobcenter, Amt, Stadt, GmbH, Betreuer …). Sie sind ohne Kennung oder Name nie „sicher“.
- Bankgebühr bis 15 €, sonst keine Zuordnung. Weiterberechnet ist sie eine eigene Forderung: kein Mietrückstand, keine Zinsen.
- Der Kontostand gilt als alt nach 7 Tagen ohne gebuchten Umsatz oder wenn noch nie einer gebucht wurde.
- § 543 rechnet jetzt eine Funktion für Kündigung, Kennzahlen, Offene Posten und Cockpit. Vorher zählte die Kündigung auch zwei nicht aufeinanderfolgende Termine als „in Folge“; das war strenger zu Lasten des Mieters und wich von den Kennzahlen ab. Die Anzeige sagt „kann reichen – vorher rechtlich prüfen“.
- Mahngebühr: Quellen [Finanztip](https://www.finanztip.de/mahngebuehren/) und [Verbraucherzentrale](https://verbraucherzentrale.de/node/46733) (BGH VIII ZR 95/18); das Urteil selbst habe ich nicht gelesen.

## E-27 · Mieterwechsel: Kündigung bis Kaution und Neuvermietung (2026-12-24)
Entschieden vom Eigentümer im Katalog:
- **Kaution:** geführte Abrechnung in einem Fenster. Erst die Freigabe bucht, legt das Schreiben ab und bereitet die Überweisungsdatei vor. Nicht gewählt: ohne Überweisungsdatei, nur warnen.
- **Einbehalt für Betriebskosten:** Vorschlag aus der letzten Nachzahlung, anteilig für die offenen Mietmonate, sonst 0 €. Nicht gewählt: feste Monatszahl, Feld leer lassen.
- **Schrittliste:** eine Liste, die sich selbst abhakt, mit Fristen und einer verknüpften Aufgabe. Nicht gewählt: Schritte im Aufgaben-Board führen.
- **Dazu:** Angebot vorbelegen, Einzug zum Vergleich mit Fotos, Wohnungsgeberbestätigung nach dem Einzug, „Alle Räume in Ordnung“ und nur die eigenen Schlüssel.

Von mir festgelegt:
- Abgerechnet wird erst nach dem Mietende. Bei Bürgschaft und verpfändetem Konto verrechnet Mietshaus nichts.
- Ein Einbehalt bleibt im Bestand. Ist die Betriebskostenabrechnung gespeichert, erinnert das Cockpit an den Rest.
- Beim Vorschlag für den Einbehalt zählen nur Zeiträume, die noch abgerechnet werden können: Zwölf Monate nach ihrem Ende ist eine Nachforderung in der Regel ausgeschlossen (§ 556 Abs. 3 BGB). Der Betrag bleibt änderbar.
- Zurücknehmen geht, solange „Überwiesen am“ leer ist.
- Ohne Nachmieter entfallen Einzug und Wohnungsgeberbestätigung.
- Fristen der Schritte: Termin und Vorabbesichtigung etwa einen Monat vor dem Ende, Kaution 30 Tage danach. Das sind Erinnerungen, keine gesetzlichen Fristen. Gesetzlich ist nur die Bestätigung: zwei Wochen nach dem Einzug ([§ 19 BMG](https://www.gesetze-im-internet.de/bmg/__19.html)).
- Quelle zum Einbehalt: BGH VIII ZR 71/05 ([Berliner Mieterverein](https://www.berliner-mieterverein.de/recht/bgh/bgh0603.htm), [dejure](https://dejure.org/2006,350)): „angemessen“, kein fester Betrag.

Offen, nicht geändert:
- **Rechtsfrage:** Der Hinweis zur Verjährung von Schäden nennt nicht, dass der Vermieter unter Umständen auch danach noch mit der Kaution aufrechnen kann, BGH VIII ZR 184/23 ([Haufe](https://www.haufe.de/recht/weitere-rechtsgebiete/miet-immobilienrecht/bgh-verrechnung-verjaehrter-schadensersatzansprueche-mit-kaution_214_628250.html)).
- **Steuerberater:** Verrechnete Schäden stehen in der Anlage V bei den sonstigen Einnahmen.

## E-28 · Schaden: Meldung, Angebot, Auftrag, Rechnung, Zahlung (2026-12-25)
Entschieden vom Eigentümer im Katalog:
- **Ort:** in der Aufgabe. Jede Aufgabe der Art „Reparatur“ zeigt den Streifen gemeldet, Angebot, Auftrag, erledigt, Rechnung, bezahlt. Angebote sind freiwillig.
- **Rechnung über dem Auftrag:** einmal nachfragen, vor dem Buchen und vor der Überweisungsdatei. Entschieden wird vom Benutzer.
- **Zahlung (eigene Antwort):** „Weiter sofort buchen, aber irgendwie darstellen dass es im Konto wegging oder nur händisch gebucht worden ist“.
- **Dazu:** Mieter informieren, Versicherungsfall, Wertgrenze der WEG, Hinweis zur Bauabzugsteuer. Nichts wird von selbst verschickt, gebucht oder bezahlt.

Von mir festgelegt:
- Der Kontoauszug bestätigt eine Handbuchung von 10 Tagen vor bis 60 Tage nach dem Buchen, ohne Rechnung 10 Tage davor und danach. In einem anderen Jahr oder nur nach Namen erkannt: gelb, also erst ansehen.
- Skonto gilt bis 5 % und nur mit Rechnungsnummer als erkannt.
- Beim Buchen über den Auszug kommt keine Rückfrage zur höheren Rechnung: Das Geld ist schon weg. Der Hinweis bleibt an der Aufgabe.
- Hat eine kleine Reparatur nur eine Rechnung, gelten Angebot und Auftrag als „ohne“.
- Als Kostenart schlägt die Aufgabe „Instandhaltung“ vor, wenn die Firma noch unbekannt ist.
- Erstattungen der Versicherung werden nur vermerkt; gebucht wird über den Kontoauszug.
- Für eine WEG gilt beim Hinweis zur Bauabzugsteuer vorsichtig die Grenze von 5.000 €.
- Neue Briefvorlage „Handwerkertermin ankündigen“: Die vorhandene Vorlage zur Besichtigung passte nicht auf einen Handwerkertermin.

Quellen (abgerufen 2026-12-25): [§ 649 BGB](https://www.gesetze-im-internet.de/bgb/__649.html), [§ 27 WEG](https://www.gesetze-im-internet.de/woeigg/__27.html), [§ 48 EStG](https://www.gesetze-im-internet.de/estg/__48.html), [Finanzamt NRW](https://www.finanzamt.nrw.de/steuerinfos/unternehmen/bauabzugsteuer), [§ 30 VVG](https://www.gesetze-im-internet.de/vvg_2008/__30.html); BGH V ZR 7/25: keine Pflicht zu drei Angeboten ([VDIV](https://vdiv.de/aktuelles/urteile/details/bgh-klipp-und-klar-es-gibt-keine-drei-angebote-regel)).

Offen, nicht geändert:
- **Steuerberater:** Welche Freigrenze der Bauabzugsteuer gilt für eine WEG? Wie wird die Erstattung der Versicherung in der Anlage V angesetzt?

## E-29 · Betriebskosten: Belege bis Abrechnung, Versand und Widerspruch (2026-12-25)
Entschieden vom Eigentümer im Katalog:
- **Zugang:** je Mieter mit Tag und Weg, auf Wunsch für alle auf einmal. Jeder Brief liegt einzeln in der Akte. Die Fristwarnung bleibt, bis alle Abrechnungen angekommen sind.
- **Korrektur nach Fristablauf:** höchstens bis zum ersten Ergebnis, und nur wenn dessen rechtzeitiger Zugang eingetragen ist (BGH VIII ZR 190/06). Sonst keine Nachforderung.
- **Kosten nur einer Wohnung:** Hinweis in der Prüfung, Auswahl je Kostenart. Ohne Auswahl wird auf alle verteilt (BGH VIII ZR 252/12).
- **Dazu:** Einwand als Vorgang, Belegmappe, Korrektur in einem Schritt, Angaben vom Vorjahr. Nichts wird von selbst gebucht oder verschickt.

Von mir festgelegt:
- Der Zugang lässt sich erst nach der Freigabe eintragen.
- Abrechnungen, die vor diesem Stand gespeichert wurden, haben keine Briefzeilen. Für sie wird nicht erinnert; den Tag kann man nachtragen.
- Von mehreren Entwürfen erinnert nur der neueste, und keiner mehr, sobald der Zeitraum freigegeben ist. Entwürfe einer Korrektur erinnern nicht.
- Die Einwendungsfrist endet am Monatsende, zwölf Monate nach dem Zugang. Das ist umstritten; ich nehme den späteren Tag, damit kein Einwand zu früh als verspätet gilt.
- Ist ein Brief abgelegt, aber kein Zugang eingetragen, berechnet Mietshaus für diese Nachzahlung keine Verzugszinsen.
- Zahlungen auf die alte Nachzahlung zählen bei der Korrektur für die neue.
- Die Auswahl „Nur diese Wohnung“ wird nicht ins nächste Jahr übernommen.
- Fehlt bei einer späten Korrektur der Zugang der ersten Abrechnung, wird die Nachforderung gesperrt. Ein kleiner gewordenes Guthaben wird dann nicht auf das alte angehoben; die Prüfung weist auf den fehlenden Zugang hin.
- Der Korrekturbrief enthält keinen GiroCode, weil auf die erste Abrechnung schon gezahlt sein kann.

Quellen (abgerufen 2026-12-25; die Urteile selbst habe ich nicht gelesen): Korrektur [BMGEV](https://bmgev.de/mietrecht/urteile/nachforderung-aus-einer-berichtigten-betriebskostenabrechnung-nach-ablauf-der-abrechnungsfrist), [IWW](https://www.iww.de/mk/archiv/betriebskosten-ausschlussfrist-keine-nachtraegliche-korrektur-von-mieterguthaben-f17311); Zugang und Einwendungen [BMGEV](https://bmgev.de/mietrecht/tipps/einwendungsfrist-der-mieter-innen-betriebskosten), [Haufe](https://www.haufe.de/id/beitrag/betriebskostenabrechnung-umlage-und-abrechnungsfrist-34-einwendungen-des-mieters-HI2626045.html); Fristende [Berliner Mieterverein, LG Frankfurt (Oder)](https://www.berliner-mieterverein.de/recht/mieturteile/13013lgfrankfurtoder4712.htm), Gegenansicht [Brandenburg](https://gerichtsentscheidungen.brandenburg.de/gerichtsentscheidung/7317); Kosten einer Wohnung [Haufe](https://www.haufe.de/immobilien/verwaltung/bgh-vermieter-kann-wohnungsspezifische-kosten-weitergeben_258_177876.html); digitale Belege nur bei Wohnraum [Rödl](https://www.roedl.com/insights/keine-digitale-belegeinsicht-gewerberaummiete/).

## E-30 · WEG-Jahr: Abrechnung, Einladung, Versammlung, Beschluss, Buchung, Protokoll (2026-12-25)
Entschieden vom Eigentümer im Katalog:
- **Buchen nur mit Beschluss:** Abrechnungsspitzen und neues Hausgeld erst mit verknüpftem, angenommenem Beschluss, auf Klick und zum Tag des Beschlusses.
- **Online-Versammlung:** einfache Mehrheit als Vorgabe; drei Viertel nur für den Beschluss, der Online-Versammlungen zulässt. Ein Hinweis fragt danach.
- **Stimmen:** Ist Anwesenheit erfasst, stimmen nur Anwesende und Vertretene. Je Punkt gibt es ein Stimmverbot (§ 25 Abs. 4 WEG), das im Protokoll steht.
- **Verkauf im Planjahr:** Das neue Hausgeld gilt für Verkäufer und Käufer, jeder bekommt einen Brief mit seinem Zeitraum.
- **Tagesordnung:** Abrechnung und Plan kommen mit ausformuliertem, änderbarem Beschlussvorschlag in die Versammlung.
- **Versand:** ein PDF je Eigentümer, abgelegt in der Akte, dazu eine Versandliste. Das Programm verschickt nichts.
- **Korrektur:** neue Fassung, die alte bleibt lesbar. Gebucht wird nach neuem Beschluss, und nur der Unterschied.
- **Dazu:** übliche Tagesordnung, geführter Umlaufbeschluss, „WEG-Jahr auf einen Blick“, Prüfung vor der Abrechnung.

Von mir festgelegt:
- Ein angefochtener Beschluss gilt, bis er aufgehoben ist (§ 23 Abs. 4 WEG).
- Sobald eine Fassung verschickt (auch mit der Einladung), im Umlauf, beschlossen oder gebucht ist, ändert man sie nur noch über „Korrigieren…“.
- Die Einladung gilt erst als verschickt, wenn alle Eigentümer eingetragen sind. Für die Frist zählt der letzte Tag.
- Ohne Zustimmung aller kommt ein Umlaufbeschluss nicht zustande und steht nicht in der Sammlung. Die einfache Mehrheit geht nur mit dem Beschluss, der sie zulässt (§ 23 Abs. 3 Satz 2 WEG).
- Ändert sich nach dem Ablegen etwas am Inhalt, steht bei den Unterlagen „seitdem geändert“. Ein geändertes Papier wird nicht von selbst neu abgelegt.
- An das Protokoll wird eine Woche nach der Versammlung erinnert.
- Abrechnungen und Pläne von früher bleiben, wie sie waren. Schon gebuchte brauchen keinen Beschluss; er lässt sich nachtragen.

Quellen (abgerufen 2026-12-25; die Urteile selbst habe ich nicht gelesen): Gesetz [§ 23](https://www.gesetze-im-internet.de/woeigg/__23.html), [§ 24](https://www.gesetze-im-internet.de/woeigg/__24.html), [§ 25](https://www.gesetze-im-internet.de/woeigg/__25.html), [§ 28](https://www.gesetze-im-internet.de/woeigg/__28.html), [§ 48](https://www.gesetze-im-internet.de/woeigg/__48.html); Beschluss nur über Zahlungen [Haufe](https://www.haufe.de/immobilien/verwaltung/bgh-nur-zahlungsrelevante-fehler-kippen-jahresabrechnung_258_635188.html); Abrechnungsspitze beim Erwerber [Haufe](https://www.haufe.de/immobilien/verwaltung/bgh-erwerber-haftet-fuer-abrechnungsspitze_258_82384.html); Fortgeltung [Haufe](https://www.haufe.de/immobilien/verwaltung/wirtschaftsplan-fortgeltung_258_487848.html); Zweitbeschluss [Haufe](https://www.haufe.de/immobilien/verwaltung/bgh-zweitbeschluss-ueber-vorschuss-nach-wirtschaftsplan_258_633766.html); Online-Versammlung [VDIV](https://vdiv.de/aktuelles/urteile/details/1a-die-virtuelle-versammlung-ist-da).

## E-31 · Wer macht welchen Schritt: gleiche Zeichen, Cockpit in drei Gruppen (2026-12-25)
Entschieden vom Eigentümer im Katalog:
- **Vier Zeichen, immer mit Wort:** du im Programm, du außerhalb (Telefon, Unterschrift, Versand), Mietshaus automatisch, Warten auf andere.
- **Darstellung:** Jeder Ablauf behält seine Form. Haken, Punkte und Kette sind überall gleich.
- **Cockpit:** drei Gruppen: „Für dich“ nach Frist, „Wartet auf andere“ mit Tagen, „Von Mietshaus erledigt“ zugeklappt. Nichts kommt ins Aufgaben-Board.
- **Dazu:** Folge am Knopf, „Woran erkannt“, alte Doppelbuchungen im Prüfbericht (F-136), dunklere Schrift in Fenstern (F-112).

Von mir festgelegt:
- Ein Umlaufbeschluss wartet erst dann auf die Eigentümer, wenn ein Versand oder eine Antwort eingetragen ist. Vorher bist du dran.
- Eine Kautionsabrechnung wartet auf die Bank, sobald die Überweisungsdatei erstellt ist.
- „Von Mietshaus erledigt“ zählt erst ab dieser Version; ältere Einträge im Protokoll unterscheiden nicht zwischen Mensch und Automatik.
- Ist der Einzug ohne Protokoll abgehakt, trägt die Wohnungsgeberbestätigung das Zeichen „Du“, weil Mietshaus sie dann nicht schreibt.
- Im Postfach zeigt die Kette das Zeichen nur beim nächsten Schritt, damit das Formular darunter sichtbar bleibt.
- **Klicktest in Teilen:** `npm run test:klick` läuft jetzt in vier Teilen, höchstens drei gleichzeitig. Es sind dieselben Prüfungen; fehlt ein Bereich, gilt der Lauf als fehlgeschlagen. Keine neue Abhängigkeit.

Grundlagen: [WCAG 1.4.1](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html), [Microsoft-Leitlinien für Mensch und KI](https://www.microsoft.com/en-us/research/blog/guidelines-for-human-ai-interaction-design), [Nielsen-Heuristiken](https://www.nngroup.com/articles/ten-usability-heuristics/) (alle drei gelesen); [Parasuraman u. a. 2000](https://bibbase.org/network/publication/parasuraman-sheridan-wickens-amodelfortypesandlevelsofhumaninteractionwithautomation-2000) und [Parasuraman/Manzey 2010](https://pubmed.ncbi.nlm.nih.gov/21077562/) (nur Zusammenfassung).

## E-32 · Aufrechnung nach der Frist, Steuer bei Erstattung, Protokoll speichert selbst (2026-12-25)
Entschieden vom Eigentümer im Katalog:
- **Schäden nach Auszug:** Nach Ablauf der sechs Monate sagt der Hinweis, dass man gegen eine Barkaution oft noch aufrechnen kann, höchstens bis zu ihrer Höhe und nur, wenn der Anspruch schon vor Fristablauf bestand. Nicht bei Bürgschaft oder verpfändetem Konto.
- **Schadensakte:** Bei vermieteten Häusern steht ein kurzer Hinweis zur Steuer der Versicherungserstattung. Mietshaus bucht nichts selbst.
- **Übergabeprotokoll:** speichert sich laufend selbst, eine Unterschrift sofort. Abgeschlossen wird es nur vom Benutzer.

Von mir festgelegt:
- Als Barkaution zählt auch das Kautionskonto des Vermieters („Kautionskonto (Sparbuch)“), weil er das Geld in der Hand hat. So trennt es auch die Kautionsabrechnung.
- Ohne Empfang bleibt von einem Protokoll oder einer Begehung nur der letzte Stand im Ausgangskorb.
- Unverändert nach Prüfung: Freigrenze der Bauabzugsteuer für die WEG 5.000 €; einbehaltene Kaution als „Sonstige Einnahmen“.

Grundlagen (abgerufen 2026-12-25): [§ 215 BGB](https://www.gesetze-im-internet.de/bgb/__215.html), [BGH VIII ZR 184/23](https://rewis.io/urteile/urteil/yuc-10-07-2024-viii-zr-18423/), [§ 48 EStG](https://www.gesetze-im-internet.de/estg/__48.html), [Haufe: Versicherungsleistungen](https://www.haufe.de/id/beitrag/mieteinnahmen-abc-versicherungsleistungen-HI8698822.html) (nur der freie Teil gelesen). Keine neue Abhängigkeit; die Testserver für Mail sind eigene Skripte.

## E-33 · Reparaturen selbst machen (2026-12-25)
Anlass: „wir machen aber bei der mietverwaltung von unseren eigenen sachen viel selbst und somit brauchen wir das nicht“. Entschieden vom Eigentümer im Katalog:
- **Erkennung:** Im Mietshaus startet eine Reparatur als „Wir machen es selbst“, in der WEG mit einer Firma. Umschalten geht an der Aufgabe mit einem Klick.
- **Schritte:** gemeldet, geplant, erledigt. „Geplant“ ist mit einem Termin fertig und lässt sich überspringen.
- **Dazu:** wer es macht und wie lange (nur Notiz), Fotos vorher und nachher. Nicht gewählt: Summe der Materialkosten, Brief „Wir kommen selbst“.

Von mir festgelegt:
- Ein gemischtes Haus (Miete und WEG) bleibt bei „Firma“, bis jemand umschaltet.
- Ein eingetragenes Angebot oder ein Auftrag schaltet auf „Firma“. Solange es sie gibt, geht es nicht zurück, sonst wäre der Auftrag unsichtbar.
- Beim Wechsel zur Firma verschwindet der eigene Termin aus dem Kalender (mit Rückfrage). Name, Stunden und Fotos bleiben.
- „Erledigt“ folgt dem Status der Aufgabe. Ein zugeordneter Beleg für Material bleibt sichtbar und buchbar, ändert den Ablauf aber nicht.
- Umstellung der Datenbank (Schema 71): Reparaturen mit Angebot, Auftrag, Rechnung oder einem Schreiben an eine Firma behalten den vollen Ablauf.
- Die Prüfungen zu E-28 und E-31 stellen ihre Aufgaben ausdrücklich auf „Firma“; ihre Erwartungswerte sind unverändert.

## E-34 · Übergaben löschen und ändern, Dokumente am Handy (2026-12-25)
Anlass: „den moechte ich jetzt loeschen, sollte natuerlich moeglich sein falls man was aendern muss“ und „keine moeglichkeit es weiterzuleiten oder abzulegen und zurueck auf die app zu kommen“.

Von mir festgelegt:
- **Löschen** nimmt übernommene Zählerstände und Schlüssel zurück. Was seitdem von Hand geändert wurde, bleibt stehen und wird gezählt. Die Papiere kommen in den Papierkorb.
- **Ändern** öffnet ein abgeschlossenes Protokoll wieder. Die Unterschriften entfallen, weil sie für den alten Inhalt galten; das alte PDF bleibt als „ersetzt am“ im Archiv.
- **Am Handy** öffnen Dokumente in Mietshaus mit „Zurück“ und „Teilen“. Protokolle werden auch dort als echtes PDF abgelegt.

## E-35 · Seiten zeigen zuerst alle Häuser (2026-12-26)
Anlass: „sollte standardmaessig alles angezeigt werden erst mit der auswahl des objektes soll sich die daten raus filtern“.

Von mir festgelegt:
- Jede Seite, die man über das Menü oder die Suche öffnet, beginnt mit „Alle Häuser“. Die Häuser stehen untereinander, jedes unter seinem Namen. Die Auswahl gilt nur für diese Seite.
- Bei nur einem Haus bleibt alles wie bisher. Projekte behalten ihre Auswahl.
- Links aus einem Haus, einer Wohnung oder einem Mieter führen weiter direkt zu diesem Haus.
- „Neue Buchung“ und „Neuer Vorgang“ fragen bei mehreren Häusern, für welches Haus.
- „Offene Posten“ behält seine gemeinsame Liste; das Häkchen „Alle Häuser“ dort ist durch die Auswahl oben ersetzt.

## E-36 · Handy-App neu geordnet (2026-12-26)
Anlass: „vll muessen wir die handy app grundlegend neu gestalten damit diese nich tueber laden ist“. Entschieden vom Eigentümer im Katalog:
- **Listen:** kurze Zeilen mit Name und einem Wert; mehr nach einem Tipp. Nicht gewählt: Karten, Tabellen lassen.
- **Startseite „Heute“:** vier große Knöpfe (Foto oder Beleg, neue Aufgabe, Zähler ablesen, Übergabe), darunter nur Fälliges und Überfälliges. Der Rest des Cockpits steht hinter „Mehr anzeigen“.
- **Untere Leiste:** Heute, Aufgaben, Foto, Häuser, Mehr. Postfach und Mitteilungen stehen oben auf „Heute“.
- **Jago:** oben links in der Kopfleiste anstelle des Logos.

Von mir festgelegt:
- Ein Tipp auf eine Zeile klappt sie an Ort und Stelle auf, mit allen Werten und Knöpfen. Gibt es dort nur etwas zu öffnen (Haus, Vertrag, Übergabe), öffnet der erste Tipp es direkt.
- Tabellen bis drei Spalten und Zeilen mit Eingabefeldern bleiben ausgeklappt.
- Beim Öffnen der App erscheint „Heute“; beim Neuladen bleibt die Seite.
- „Zähler ablesen“ und „Übergabe“ fragen bei mehreren Häusern, für welches Haus.
- Am großen Bildschirm ändert sich nichts.

## E-37 · Einmal ganz neu anfangen (2026-12-26)
Anlass: „moeglichkeit alle eintraege zurueckzusetzen?“. Entschieden vom Eigentümer im Katalog: alles zurücksetzen, aber ohne Knopf in der App, nur einmalig mit Anleitung.

Von mir festgelegt:
- `scripts/leeren.cjs` macht aus einer heruntergeladenen Sicherung einen leeren Bestand. Eingespielt wird er mit der vorhandenen Funktion „Sicherung wiederherstellen“; der Server sichert vorher selbst.
- **Bleibt:** Benutzer, Passwörter, Passkeys, Geräte, Einstellungen, eigene Briefvorlagen, Abläufe, Zusatzfelder, Verbraucherpreisindex, Finanzkategorien, gemeldete Ideen und Fehler.
- **Bleibt nicht:** alles andere, auch der Bankzugang je Haus. Sonst bekäme das erste neue Haus den Zugang des alten.
- Dokumentdateien bleiben auf dem Server liegen, in der App aber unsichtbar. Nur so führt der Weg zurück auch zu den Dokumenten.

## E-38 · Assistent für neue Häuser und Einheiten (2026-12-27)
Anlass: „erstelle einen Wizard zum eingeben und hinzufuegen von neuen objekten und einheiten …“, „ziel ist es schlank und schnell“. Entschieden vom Eigentümer im Katalog:
- **Vergangenheit eines bestehenden Hauses:** Liegen alle Zahlungen seit Vertragsbeginn vor, wird ab Beginn gebucht. Sonst gilt ein Stichtag mit Anfangsständen. Entschieden wird je Mieter.
- **Einheiten:** eine Tabelle für alle, Zeilen kopierbar; am Handy eine Wohnung nach der anderen.
- **Aus dem Postfach gelesen:** Mietvertrag; Kaufvertrag und Grundbuch; Versicherung und Darlehen; WEG-Unterlagen. Nur auf dem eigenen Server, jeder Wert wird bestätigt.
- **Fehlende Angaben:** Liste „Fehlt noch“ im Steckbrief und je Angabe eine Aufgabe mit Termin.

Von mir festgelegt:
- Vorschlag für den Stichtag ist der 1. Januar; bei Kauf in diesem Jahr der nächste Monatserste nach dem Übergang.
- Anfangsstände laufen über das Konto 90000 „Saldenvorträge“ und sind weder Einnahme noch Kosten. Der Kontostand gilt für den Abend vor der ersten Buchung.
- Pflicht sind nur Name oder Straße des Hauses und je vermieteter Einheit Bezeichnung, Mieter und Beginn.
- Ein laufendes Darlehen wird mit der Restschuld am Stichtag angelegt. Der Assistent rechnet sie nach Plan vor, maßgeblich ist der Auszug der Bank.
- „Neues Objekt“ und „Neue Einheiten“ öffnen den Assistenten. Die ausführlichen Formulare bleiben zum Bearbeiten.
- Angefangene Eingaben bleiben im selben Browser-Tab erhalten und verschwinden beim Abmelden.
- Im gemischten Haus trägt man je Einheit Mieter oder Eigentümer ein, den anderen danach von Hand.

## E-39 · Lesen, Hochladen und Warteschlange nach den Meldungen vom 2026-12-28
Von mir festgelegt:
- Lieber leer als falsch: Nur sichere Werte stehen im Feld, unsichere als Knopf „Vorschlag“.
- Überfahren bewegt das Original nie, nur ein Klick ins Feld. Das ändert die frühere Vorgabe „drüber schweben“: Markiert wird weiter beim Schweben.
- Mehrere PDFs sind immer mehrere Dokumente. Nur bei Fotos fragt die Software nach einem gemeinsamen Dokument.
- Ab 21 Dateien aus einem Ordner fragt sie vorher nach.
- Eine Datei, die trotz erreichbarem Server dreimal nicht durchgeht, wird markiert statt endlos wiederholt.

## E-40 · Claude pflegt das Postfach ein (Katalog vom 2026-12-28)
Vom Eigentümer entschieden:
- Claude darf alle Unterlagen lesen. Der Lauf passiert in einem eigenen Chat, nicht im Entwicklungs-Chat.
- Alles ist zuerst ein Vorschlag, auch Ablegen, Zusammensetzen und Anlegen.
- Mieten 2026 mit einem Klick als Eingang buchen (Meldung 3): nein, nur über den Kontoauszug.

## E-41 · Handeingaben, Vollständigkeit, Wertauswahl
Vom Eigentümer verlangt: Handeingaben nicht einfach überschreiben, Vollständigkeit prüfen, eingegebene Werte überall auswählbar.
Von mir festgelegt:
- Übernehmen füllt nur leere Felder. Beträge von 0 € gelten als leer. Abweichungen ersetzt nur ein Haken je Feld.
- Bei Dokumenten darf Claude berichtigen, was Mietshaus selbst erkannt hat. Woher ein Wert kommt, steht im Änderungsprotokoll.
- Beim Zusammensetzen kommen die alten Dateien in den Papierkorb, sie werden nicht gelöscht.
- Die Vollständigkeitsprüfung gilt für alle Häuser, nicht nur für die aus dem Assistenten.
- Vorgeschlagene Werte bleiben in ihrer Welt. Das Adressbuch gilt wie bisher für beide.
- Neue Dokumentart „Genehmigung“, wird wie Verträge dauerhaft aufbewahrt.

## E-42 · Vorschläge neben dem Original, Nachlesen, Arten erklärt (2026-12-28)
Vom Eigentümer verlangt: weiße Seiten und Office-Dateien beheben, Arten der Häuser erklären, bei den Vorschlägen das PDF und den Ort der Änderung zeigen.
Von mir festgelegt:
- „Mit Original vergleichen“ öffnet einen Vorschlag nach dem anderen. Jeder Wert nennt seine Seite; ein Klick springt hin. Nichtgefundenes wird gesagt und nicht geraten.
- „Einordnung von Claude“ steht bei Titeln, Arten und Zuordnungen, die nicht wörtlich in der Unterlage stehen müssen.
- Nach dem Update liest Mietshaus einmal nach: Office-Dateien ohne Text und PDFs mit einer Seite ohne Text, nur im Postfach. Handeingaben bleiben.
- Mitgeliefert werden die Entschlüssler aus dem vorhandenen pdfjs-dist, keine neue Abhängigkeit.

## E-43 · Mehrere Unterlagen gleichzeitig lesen (2026-12-30, Wunsch des Eigentümers)
- Der Server liest so viele Dokumente und Scanseiten gleichzeitig, wie Kerne und Speicher erlauben: ein Kern bleibt frei, 1,5 GB je Platz, 1 GB für den Server, höchstens vier. Mit `mem_limit: 1g` bleibt es bei einem.
- Die mitgelieferte `compose.yaml` bleibt bei 1 GB, weil andere NAS weniger Speicher haben. Auf dem NAS des Eigentümers: 8 GB.
- Gemessen auf dem Mac mit 6 erfundenen Scans zu je 4 Seiten: 87 s einzeln, 31 s mit drei, 25 s mit vier Plätzen; Speicherspitze 0,76, 1,26 und 1,44 GB. Auf dem NAS nicht gemessen.
- Beleg: `scripts/lesetest.cjs`.

## E-44 · Bessere Texterkennung und Lernen aus Ablagen (2026-12-30, Auftrag des Eigentümers)
- **Lesen:** Bilder werden als Kopie aufbereitet (Schatten, Rauschen, Neigung), in einem eigenen Thread. Deutsche Sprachdaten aus `tesseract-ocr/tessdata` (15 MB, Apache 2.0) statt der kleinen Fassung. Gemessen an 15 erfundenen Seiten: 159 statt 117 von 160 Zahlen richtig.
- **Einordnen:** Vergleich mit allen Ablagen (TF-IDF, die ähnlichsten stimmen ab) und Nummern, die immer zu einem Haus gehörten. Kein Sprachmodell, keine neue Abhängigkeit, nichts verlässt den Server. Erst ab 20 Ablagen, bei geteilten Stimmen bleibt das Feld offen.
- **Anschriften:** Die Worte daneben entscheiden (Mietobjekt, Leistungsort … gegen Vermieter, Käufer …). Steht nur die Anschrift der Eigentümer da, wird kein Haus geraten.
- Gemessen mit `scripts/ordnungstest.cjs` (erfundene, nach Vorlagen gebaute Unterlagen, leichter als echte): Haus 20 % → 100 %, falsches Haus 80 % → 0 %, Art 88 % → 100 % nach 160 Ablagen. Für echte Unterlagen gibt es „Einordnung prüfen“ auf der Statusseite.
- **Abläufe:** `electron/ablauf.cjs` vergleicht eine Unterlage mit allen offenen Vorgängen und laufenden Projekten derselben Welt (Firma, Person, Wohnung, Betrag, Thema). Ein schwaches Zeichen allein genügt nicht. Höchstens drei Vorschläge mit Grund, zugeordnet wird nur per Klick. Für fünf weitere Arten führt ein Knopf zur passenden Seite; eingetragen wird dort von Hand.

## E-45 · Ideen aus Videos (2027-01-01, Auswahl des Eigentümers)
- **Quelle:** zwei Gestaltungsvideos (uxpeak) und vier weitere (NN/g, immocloud, cloudstrive, WEGDigital). Gelesen wurden die Texte, nicht die Bilder. Nicht übernommen: Verlustangst, Countdown, Belohnungen (Verkaufstricks).
- **Ablage prüfen:** vergleicht jede abgelegte Unterlage mit allen anderen. Es zählt zuerst die Anschrift im Text, dann Vertrags-, Zähler- und Aktennummern (klare Mehrheit: mindestens 3 und dreimal so viele wie der Rest), dann Ähnlichkeit. Steht die Anschrift des eigenen Hauses im Text, wird nichts gemeldet. Verschoben wird nur per Klick; gebuchte Belege nicht, weil die Buchung zu den Konten des Hauses gehört. „Stimmt so“ gilt, solange die Unterlage bei diesem Haus bleibt.
- **Titel:** nur Namen von Scanner, Kamera oder Download werden ersetzt. Ein Titel von Mietshaus folgt einer Korrektur von Art, Absender oder Datum, ein selbst geschriebener nie. Früher Gelesenes bekommt nur einen Vorschlag.
- **Knopf und Tabellen:** Ziel am Knopf „Ablegen und weiter“, Knopfleiste bleibt sichtbar; erste Spalte bleibt ab 801 Pixel Breite stehen.
- Gemessen mit `scripts/ordnungstest.cjs`: 10 von 10 absichtlich falsch abgelegten Unterlagen gefunden, kein Fehlalarm (erfundene Unterlagen, leichter als echte).

## E-46 · Zwei Erkennungen für Scans und Fotos (2027-01-01, Auftrag des Eigentümers)
- **PaddleOCR** (PP-OCRv6 small, Apache 2.0, 31 MB, `resources/tessdata/paddle`, Herkunft und Prüfsummen dort) liest, **Tesseract** liest dieselbe Seite zur Kontrolle. Läuft mit dem vorhandenen `onnxruntime-node`, keine neue Abhängigkeit. Immich selbst wird nicht verwendet, kein Code daraus übernommen.
- **Abgleich** (`electron/abgleich.cjs`): Gleiche Ziffern, andere Zeichensetzung: Die Schreibweise als Betrag oder Datum gilt. Andere Ziffern: PaddleOCR gilt, der Wert bekommt am Feld „Bitte prüfen“.
- **Eigener Prozess**, eine Seite zur Zeit, endet nach einer Minute ohne Arbeit. Fällt er aus, gilt Tesseract allein wie bisher.
- **Speicher:** bis 0,9 GB. Unter 2 GB (ausgelieferte `compose.yaml`: 1 GB, unverändert wegen kleiner NAS) bleibt PaddleOCR aus, die Statusseite sagt es. Für den Server sind jetzt 2 statt 1 GB zurückgelegt: zwei Unterlagen gleichzeitig ab 5 GB, vier weiterhin ab 8 GB.
- **Gemessen** über den echten Leseweg, 55 erfundene Seiten in 11 Arten: Zahlen richtig 591 → 701 von 737, falsche 111 → 15, davon 12 zum Prüfen markiert; 64 richtige Zahlen werden ebenfalls markiert. Saubere Scans unverändert fehlerfrei.
- Schon Gelesenes wird nicht von selbst neu gelesen; „Neu lesen“ nimmt die neue Erkennung.
- Beleg: `scripts/lesetest.cjs`, 7 Prüfungen vorher rot.

## E-47 · Werte richtig einsetzen ohne Sprachmodell (2027-01-02, Auftrag des Eigentümers)
- **Rollen** (`electron/felder.cjs`, `briefart.cjs`): Jeder Betrag bekommt aus den Wörtern daneben eine Rolle (zu zahlen, Guthaben, Summe, Netto, Steuer, Abschlag, Skonto). Schilder über ihren Werten (Tabellenkopf) werden zugeordnet. Zahlungsziele in Tagen zählen ab dem Datum des Schreibens und bleiben als gerechnet markiert.
- **Lernen** (`electron/lernstelle.cjs`): aus den letzten fünf abgelegten Unterlagen eines Absenders, nur aus Werten, die der Nutzer geändert hat, und nur bei genau einer passenden Stelle. Widerspricht eine andere Ablage, gilt die Regel. Keine neue Tabelle, Schema bleibt 73.
- **Abgleich:** Netto + Steuer gegen Gesamtbetrag, Prüfziffer und bisherige IBAN des Absenders, Datum in der Zukunft, Guthaben; Nummern aus Versicherungen, Darlehen und Zählern führen zum Haus. Immer nur Hinweis oder Vorschlag.
- **Gemessen** mit fehlerfreiem Text: 20 unbequeme Schreiben, nach den Regeln verfasst, 0.44.0: 68 von 85 Feldern, neu im ersten Anlauf 81; falsch ohne Hinweis 3 → 1. Danach die vier Lücken geschlossen. 34 frühere Schreiben: 112 → 143 von 143 (an ihnen entwickelt, daher kein Maßstab).
- **Nicht gemessen:** echte Unterlagen. **Nicht gebaut:** eigenes Sprachmodell (erst nach einer Messung und mit Zustimmung zum Download).

## E-48 · „Alles neu lesen“ (2027-01-02, Auftrag des Eigentümers)
- **Postfach:** wie „Neu lesen“ je Unterlage. **Abgelegtes:** nur der Text für die Suche wird erneuert; fehlende oder abweichende Angaben werden gezeigt und erst auf Klick übernommen. Selbst Eingetragenes wird weder geändert noch beanstandet, „Bleibt so“ gilt auch beim nächsten Lauf. Gebuchte Beträge nur zur Ansicht.
- **Ablauf** (`electron/neulesen.cjs`): eigene Warteschlange in den Einstellungen (Schema bleibt 73), neue Post hat Vorrang, übersteht einen Neustart, anhaltbar. Findet ein Lauf keinen Text, bleibt der alte. Nur die Welt, in der man arbeitet; Fotos und selbst erzeugte Schreiben bleiben außen vor.
- **Gemessen:** Übernahme 13 ms je Unterlage bei 1.500 abgelegten (ohne die Texterkennung selbst). **Nicht gemessen:** Dauer auf dem NAS, echte Unterlagen.
- **Alte Dateien** (.doc, .xls) werden weiterhin nicht gelesen.

## E-49 · „Sichere ablegen“ (2027-01-02, Auftrag des Eigentümers)
- **Sicher heißt:** Das Haus ist von Hand gewählt, steht als Objekt im Text, ist über eine hinterlegte Nummer oder über dieselbe Nummer wie mindestens zwei abgelegte Unterlagen bekannt, oder Anschrift und ähnliche Unterlagen nennen dasselbe Haus. Widerspricht ein Hinweis, ist es nicht sicher. Die Art muss eindeutig erkannt oder von Hand gewählt sein.
- **Nicht dabei:** Fotos, Ungelesenes, Duplikate, Unterlagen mit offenem Vorschlag von Claude, die andere Welt. Von mehreren Kopien im Postfach wird die erste angeboten.
- **Ablauf:** Liste nach Häusern mit Grund; fehlt ein Betrag oder ist ein Wert zweifelhaft, steht die Zeile ohne Häkchen da. Abgelegt wird nur auf Klick und nur, was noch so ist wie gezeigt. Gebucht wird nichts.
- **Gemessen** (Ordnungstest, erfundene Unterlagen nach 160 Ablagen): 50 von 64 als sicher angeboten, davon 0 falsch. **Nicht gemessen:** echte Unterlagen.

## E-50 · Buchungen ohne Beleg (2027-01-02, Auftrag des Eigentümers)
- **Umfang:** bezahlte Kosten (Kostenkonto gegen Geldkonto), ohne Miete, Sollstellungen und Stornos; eine aufgeteilte Buchung ist eine Zeile.
- **Vorschlag:** gleicher Betrag, Unterlage desselben Hauses oder ohne Haus, Datum 150 Tage vor bis 21 Tage nach der Zahlung. Stimmt auch Firma oder Rechnungsnummer, gilt er als passend; sonst steht „bitte ansehen“ dabei. Angebote, Mahnungen, Verträge und Kontoauszüge werden nicht vorgeschlagen.
- **Verknüpft wird nur auf Klick.** „Kein Beleg nötig“ wird je Buchung gemerkt und lässt sich zurücknehmen. Schema bleibt 73.

## E-51 · Alte Word- und Excel-Dateien, Bausteine (2027-01-02, Auftrag des Eigentümers)
- **.doc und .xls** liest `electron/altoffice.cjs` selbst (ab Office 97), keine neue Abhängigkeit. Mit Kennwort geschützte und ältere Dateien melden das verständlich. Schon hochgeladene werden nach dem Update einmal von selbst gelesen. Ersetzt den letzten Punkt in E-48.
- **Bausteine:** nodemailer 11 und zehn kleinere Aktualisierungen aus den beiden wartenden Dependabot-Anfragen.
- **Offen gelassen:** `npm audit` meldet drei mittlere Hinweise im Packwerkzeug (`@electron/packager`). Sie betreffen nur den Bau, nicht die App; die Behebung wäre ein größerer Versionssprung.

## E-52 · Postfach, Rechnungen, Ohne Beleg für alle Häuser, Jago (2027-01-02, Auftrag des Eigentümers)
- **Auswahl:** alle vier Vorschläge aus der Durchsicht: F-169, F-170, „Ohne Beleg“ für alle Häuser, Jago verdeckt keine Knöpfe.
- **Ohne Beleg:** Bei „Alle Häuser“ eine Liste nach Haus mit Anzahl am Reiter. Die Unterlagen werden gemeinsam verteilt, damit eine ohne Haus nicht zwei Buchungen angeboten wird. Verknüpft wird weiter nur auf Klick.
- **Jago:** Liegt ein Knopf, Link oder Feld unter ihm, rückt er an den Seitenrand und kommt eine halbe Sekunde nach dem Freiwerden zurück. Am Handy sitzt er ohnehin oben.
- **Keine neue Abhängigkeit.** Die wartenden kleinen Aktualisierungen der Bausteine sind nicht enthalten.
