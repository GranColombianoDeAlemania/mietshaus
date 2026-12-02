# Bericht Testlauf (laufend)

Stand: 2026-12-02 · Branch `testlauf/2026-12-02` · master unverändert · kein Release.

## Funde nach Schwere
| kritisch | hoch | mittel | niedrig | gesamt |
|---|---|---|---|---|
| 0 | 10 | 26 | 26 | 62 |

- **Behoben: 45**, jede Korrektur mit Test; wo sinnvoll mit Gegenprobe, d. h. der Test ist ohne Fix rot.
- **Offen: 17**
  - Rechtsfragen: F-008, F-018, F-042, F-053, F-058
  - Risiken: F-001, F-028, F-030, F-032, F-039, F-041, F-043, F-045, F-056, F-062
  - Verbesserungen: F-035, F-036
- **Typen** (ausgezählt aus FUNDE.md): 44 BUG (davon 5 Sicherheit, 1 Datenschutz, 2 Leistung, 5 Stichtage/Rundung, 1 Testtechnik, 1 Nebenläufigkeit/Protokoll, 2 Trennung der Welten, 1 Robustheit im Hintergrundjob), 5 RECHTSFRAGE, 11 RISIKO (davon F-002 behoben), 2 VERBESSERUNG.

## Die zehn wichtigsten Funde
1. **F-026** – hoch, behoben. „Speichern & buchen“ bei Betriebskosten- und WEG-Abrechnung buchte bei jedem Klick erneut. Mieter bzw. Eigentümer wurden doppelt belastet, Mahnung und Zinsen liefen auf den doppelten Betrag.
2. **F-027** – hoch, behoben. Haus löschen nahm alle Buchungen, Abrechnungen und die Beschluss-Sammlung mit. Einheit und Vertrag mit Buchungen waren dagegen geschützt.
3. **F-024** – hoch, behoben. Nach einer Sondertilgung wurden Raten mit zu hohen Zinsen gebucht. Dadurch waren die Werbungskosten in der Anlage V zu hoch und das Darlehenskonto stimmte nicht.
4. **F-003** – hoch, behoben. Die Festschreibung (GoBD) ließ sich über die Schnittstelle zurücknehmen.
5. **F-011** – hoch, behoben. Jeder Benutzer konnte gespeicherte Mail-Passwörter auf einen eigenen Server umleiten.
6. **F-004** – hoch, behoben. Eine stornierte Forderung erschien als offen, die echte Schuld als bezahlt.
7. **F-022** – hoch, behoben. „Rückgängig“ einer Neuanlage löschte später erfasste Daten per Kaskade mit, etwa Einheiten und Dokumente eines Hauses.
8. **F-013** – hoch, behoben, bitte bestätigen (siehe unten). Eine bauliche Veränderung ohne doppelt qualifizierte Mehrheit wurde als „abgelehnt“ eingetragen.
9. **F-005** – hoch, behoben. Garagen, Stellplätze und Keller zählten beim Personenschlüssel mit.
10. **F-044** – hoch, behoben. Ohne Index auf storno_von wuchsen fast alle Abfragen quadratisch. Die Häuserübersicht brauchte schon bei 20 Verträgen und 10 Jahren 19,7 s, nach dem Fix 33 ms.

Weitere wichtige Funde, alle behoben:
- **F-037** Bei Indexmiete meldete die App „Erhöhung möglich“ gleich nach einer schon eingetragenen Anpassung.
- **F-038** Die Hausgeld-Mahnung nannte im GiroCode den Verwalter statt der WEG als Empfänger. Die Empfängerüberprüfung der Bank (seit 09.10.2025) meldete deshalb „Name stimmt nicht überein“.
- **F-047** Setzte der Verwalter ein neues Passwort, blieb ein alter Einladungs- oder Rücksetz-Link gültig. Damit war eine Kontoübernahme möglich.
- **F-049** Die CO₂-Einstufung rundete den Wert nicht auf eine Nachkommastelle (§ 5 Abs. 1 S. 3 CO2KostAufG): Bei 11,96 kg/m² druckte der Brief „12,0 kg“ und gab dem Vermieter trotzdem 0 % statt 10 %. Im Schaltjahr kam eine Umrechnung mit 365/366 dazu (F-050).
- **F-061** Eine Dauerausgabe mit einem Termin im festgeschriebenen Zeitraum hielt still das Selbstbuchen aller übrigen an, bei jedem Automatik-Lauf. Hausmeister, Versicherung oder Wartung fehlten danach in Büchern, Betriebskostenabrechnung und Anlage V. Wie der gesperrte Termin selbst behandelt werden soll, ist offen (Risiken, Punkt 9).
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
| Betriebskosten-Verteilung centgenau, Schlüssel | testlauf B-03, Rechentest | grün nach F-005 (F-008 offen) |
| Heizkosten 70/30 (HeizkostenV §§ 7, 8) | testlauf B-10 | grün |
| Fälligkeit § 556b, Kündigung § 573c, § 193 BGB | testlauf B-04/B-06, B-11, Rechentest | grün nach F-006/F-007 |
| Verzugszinsen § 288, Basiszins § 247 (2026 öffentlich bestätigt) | testlauf B-11, Rechentest | grün (F-036 Verbesserung) |
| Mieterhöhung § 558, Index/Staffel §§ 557a, 557b | testlauf B-07, B-24, Rechentest | grün nach F-037 |
| Kaution § 551 (Höhe, Zinsen, Löschschutz) | testlauf B-08, Rechentest | grün nach F-031 |
| Abrechnungsfrist § 556 Abs. 3, Buchen der Ergebnisse | testlauf B-09, B-29 | grün nach F-026 |
| WEG-Jahresabrechnung, Wirtschaftsplan, Sonderumlage | testlauf B-05, B-26 | grün |
| Erhaltungsrücklage § 28 Abs. 4 WEG | testlauf B-26 | grün nach F-025 |
| WEG-Fristen § 45, Mehrheiten §§ 20, 21, 25, Beschluss-Sammlung | testlauf B-16, B-17, Server | grün nach F-012/F-013/F-014/F-020 |
| Darlehen (Annuität, Sondertilgung, Auszahlung) | testlauf B-27, B-29 | grün nach F-024/F-029 |
| Betragseingabe und Bank-CSV | testlauf B-20 | grün nach F-023 |
| Rückgängig/Protokoll, Löschschutz | testlauf B-23, B-29, B-15, Server | grün nach F-019–F-022, F-027, F-033/F-034 |
| Trennung der Welten Privat/WEG; Hintergrund-Analyse (Foto-Standort, Adresse im Text); Fachfunktionen mit Dokument-Verweis (Begehung, Pflicht, Bank, Zählerfoto, Kündigung, Übergabe, Projektrechnung) | testlauf B-15, R2-W (Gegenproben rot) | grün nach F-033, F-059, F-060 |
| CSV/ICS-Ausgaben | testlauf B-12 | grün nach F-009/F-010 |
| Anonymisierung (Art. 17 DSGVO) | testlauf B-21 | grün nach F-017 (F-018 offen) |
| GiroCode (EPC069-12), Betrag = Briefbetrag, Empfänger | testlauf B-25 | grün nach F-038/F-040 (F-039, F-041 offen) |
| Teilmonate (anteilig, Teilbetrag, Folgemonat), Mieterwechsel, Wohntage | testlauf B-18 | grün (F-042, F-043 offen) |
| Leistung großer Bestände (250 Verträge, 35.750 Buchungen) | testlauf B-22 (Abfrageplan), Probe | grün nach F-044/F-046 (F-045 offen) |
| Sitzungen (Ablauf, Abmelden, Sperre, Rollen, Passwort-Links) | testlauf B-28 | grün nach F-047 |
| Stichtage quer: 4 Zeitzonen, Schaltjahr, Monatsende, Jahresfristen; CO₂-Einstufung (§ 5 CO2KostAufG), Glasfaser-Grenze | testlauf R2-S, Zeitzonen-Probe | grün nach F-048–F-052 (F-053 offen) |
| Rollen quer: private Finanzen zweier Benutzer (20 Zugriffe mit fremden Kennungen), sensible Tabellen über die allgemeinen Aufrufe, Claude-Werkzeuge an den Verwalter-Sperren vorbei | testlauf R2-R (Gegenprobe: ohne Besitzprüfung rot) | grün, kein Fund |
| Nebenläufigkeit: zwei gleichzeitige Ersteinrichtungen; Anmelden, Einladung und Passkey auf Prüfen-dann-Warten; Doppel-Schutz parallel; Anfragekontext über `await` (Mail-Versand mit verzögertem SMTP); Konfliktprüfung; Nummernvergabe | servertest (Gegenproben rot), Proben | grün nach F-054, F-055 (F-056 Risiko) |
| Ablauf von Anfang bis Ende über den Server: Kündigung (§ 573c BGB) → Soll bis zum Auszug → Übergabe → NK-Abrechnung → Buchung (einmal) → Zahlungen → Kautionsverrechnung und -auszahlung; Rückfrage und Doppel-Schutz unterwegs | servertest 5c (9 Prüfungen, Handwerte) | grün, kein Fund |
| Hintergrundjobs ohne Welt und mit fehlerhaften Einträgen: Analyse (Standort, Text), Automatik-Lauf, Dauerausgaben, Pflicht-Vorgänge, Bildsuche, Erinnerungen, Kalender-Abo | testlauf R2-W, R2-W4, R2-H1 (Gegenproben rot) | grün nach F-059, F-061 (Frage zu F-061 offen) |
| Mutationsprüfung (E-09): 37 gezielte Fehler an Grenzwerten und Rundungen – §§ 555c, 556d, 557b, 558, 559, 559b, 286, 288 BGB, § 7 HeizkostenV, §§ 21, 23, 25 WEG, Zinstage, Kostensprung, Abrechnungsfrist | eigenes Skript, je Lauf ein Fehler gegen Rechentest und Testlauf; neue Tests R2-M mit Handwerten | vorher 22 von 36 gültigen Mutationen erkannt (61 %), jetzt alle 37 (M9 an den Setzer verlegt: der Rückfall `?? 12` ist hinter `NOT NULL DEFAULT 12` unerreichbar) – dabei F-057 behoben, F-058 Rechtsfrage |

Zahlen: Rechentest 813, Testlauf 247, Server 225, Sicherung 31, Claude/Rückgängig 33, FinTS 23 Prüfungen – alle grün.

## Offene Fragen an den Eigentümer
**Dringend vor dem nächsten Release:** F-001. Die CI bricht seit dem 01.12.2026 am Audit-Schritt ab (siehe Risiken, Punkt 4).

**Rechtsfragen** (Prüfdatum jeweils 2026-12-02):
1. **F-008:** Sollen Garagen und Stellplätze beim Schlüssel „Einheiten“ als ganze Einheit mitzählen? (§ 556a BGB)
2. **F-013 (bitte bestätigen):** Eine bauliche Veränderung gilt jetzt mit einfacher Mehrheit als beschlossen (§ 20 Abs. 1, § 25 Abs. 1 WEG). Die doppelt qualifizierte Mehrheit entscheidet nur, ob alle Eigentümer die Kosten tragen (§ 21 Abs. 2, 3 WEG).
3. **F-018:** Dürfen Buchungstexte mit Namen nach Ablauf der Aufbewahrungsfrist bereinigt werden, obwohl der Zeitraum festgeschrieben ist? (Art. 17 DSGVO, § 147 AO)
4. **F-042:** Erste Miete bei Einzug mitten im Monat: fällig am Einzugstag (heute, auch sonntags) oder am 3. Werktag ab Einzug (§ 556b Abs. 1 BGB)? Mindestens nächster Werktag (§ 193 BGB).
5. **F-053:** CO₂-Einstufung bei einem Abrechnungszeitraum unter einem Jahr: dem Wortlaut folgen (Wert auf eine Nachkommastelle runden, Tabelle anteilig kürzen – nach Tagen oder nach Monaten)? Heute rechnet das Programm den Wert mit 365/Tage hoch; bei 595 kg im Halbjahr (100 m²) ergibt das 0 % statt 10 %. (§ 5 Abs. 1 S. 3, 4 CO2KostAufG)
6. **F-058:** Nachzahlungen aus der Betriebskostenabrechnung verzinst das Programm ab dem 31. Tag nach Zugang (§ 286 Abs. 3 S. 1 BGB). Gegenüber Mietern als Verbrauchern gilt das nur, wenn die Rechnung darauf besonders hinweist (Hs. 2) – der Abrechnungsbrief tut das nicht. Hinweis in den Brief aufnehmen oder Zinsen erst nach Mahnung rechnen?

**Risiken, nicht eigenmächtig geändert:**
1. **F-028:** Soll das Ergebnis eines angefochtenen Beschlusses im Formular gesperrt sein? Status, Vermerk und Gericht blieben änderbar. (§ 24 Abs. 7 S. 3, § 44 WEG)
2. **F-030:** Rückfrage, wenn eine gleich lautende Sonderumlage am selben Tag schon gebucht ist?
3. **F-032:** Soll die Kautionsabrechnung aufgelaufene Zinsen selbst vorschlagen? (§ 551 Abs. 3 BGB)
4. **F-001 (vor dem nächsten Release nötig):** Die CI bricht seit dem 01.12.2026 am Audit-Schritt ab, Mac-App und Docker-Image werden nicht gebaut. Grund ist cross-spawn 7.0.6 über das MCP-SDK, als kritisch eingestuft; betroffen ist aber nur Windows, hier also nicht ausnutzbar. Abhilfe ohne Änderung an package.json: `npm update cross-spawn` (auf 7.1.2). Darf ich das machen, oder aktualisierst du die Abhängigkeiten selbst? (E-05)
5. **F-041:** Sollen Zahlungsbriefe (Dauerrechnung, Serienbrief mit Rückstand) auch in der Fußzeile das Hauskonto zeigen? Heute stehen dort zwei verschiedene IBANs. (§§ 9a, 27 WEG)
6. **F-039:** Den Verwendungszweck im GiroCode byte-genau kürzen? Die EPC-Grenze von 331 Byte wird nur in Extremfällen überschritten.
7. **F-043:** Bei „Mietmonat ab Einzug“ den Vorauszahlungs-Zeitraum über den Jahreswechsel tageweise auf beide Abrechnungsjahre teilen?
8. **F-045:** Stündlichen Automatik-Lauf beschleunigen (heute 5,8 s Stillstand je Lauf bei 250 Verträgen, wachsend)?
9. **F-061:** Eine Dauerausgabe mit „selbst buchen“ hat einen Termin im festgeschriebenen Zeitraum. Soll sie ihn überspringen (wie die Sollstellung gesperrte Monate), am ersten offenen Tag buchen oder stehen bleiben und im Cockpit gemeldet werden? Heute bleibt sie stehen, mit allen späteren Terminen, und nur das Serverprotokoll nennt sie. Die übrigen Dauerausgaben laufen seit dem Fix weiter. (§ 146 Abs. 4 AO)
10. **F-062:** Grenzen für die Analyse: Seiten ohne Text höchstens z. B. 25 Megapixel rendern, OCR auf die ersten 50 Seiten, Bilder vor dem Dekodieren messen, ein beim Absturz laufendes Dokument nicht endlos wiederholen? Ein PDF unter 1 KB kann heute rund 6,5 GB anfordern (gemessen bis 586 MB bei 4000 pt), auch per Mail von beliebigen Absendern.

**Verbesserungen:**
- **F-035:** Zähler ins Änderungsprotokoll aufnehmen (HeizkostenV).
- **F-036:** Verzugszinsen bei Teilzahlungen abschnittsweise rechnen.
- **Aus F-027:** Häuser archivieren statt löschen.
