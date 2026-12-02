# Bericht Testlauf (laufend)

Stand: 2026-12-02 · Branch `testlauf/2026-12-02` · master unverändert · kein Release.

## Funde nach Schwere
| kritisch | hoch | mittel | niedrig | gesamt |
|---|---|---|---|---|
| 0 | 5 | 8 | 5 | 18 |

- Behoben: 15 (F-002 bis F-007, F-009 bis F-017), jeweils mit Test.
- Offen: F-001 (Abhängigkeiten, Risiko), F-008 und F-018 (Rechtsfragen).

## Die zehn wichtigsten Funde
1. **F-003** Festschreibung (GoBD) ließ sich über die Schnittstelle zurücknehmen – hoch, behoben
2. **F-011** Jeder Benutzer konnte gespeicherte Mail-Passwörter auf einen eigenen Server umleiten – hoch, behoben
3. **F-004** Stornierte Forderung erschien als offen, die echte Schuld als bezahlt (Mahnung, Zinsen falsch) – hoch, behoben
4. **F-013** Bauliche Veränderung ohne doppelt qualifizierte Mehrheit als „abgelehnt“ eingetragen – hoch, behoben (bitte bestätigen, siehe unten)
5. **F-005** Garagen, Stellplätze und Keller zählten beim Personenschlüssel mit – hoch, behoben
6. **F-017** Anonymisierung ließ Name und Telefonnummer in Notizen, Vorgängen, Terminen, Protokoll und Kontobezeichnung stehen – mittel, behoben
7. **F-009** CSV-Exporte ohne Schutz gegen Formel-Injection – mittel, behoben
8. **F-015** Auszahlung ohne Guthaben fehlte in den offenen Posten – mittel, behoben
9. **F-016** Zweck einer stornierten Zahlung lenkte andere Zahlungen um – mittel, behoben
10. **F-014** Kopfprinzip: Allein- und Miteigentum derselben Person zu einer Stimme zusammengefasst – mittel, behoben

Weitere: F-006 Fälligkeit ohne Angabe am Kalendertag 3 statt am 3. Werktag (mittel, behoben), F-001 Abhängigkeiten (mittel, offen), F-007/F-012 § 193 BGB bei Zahltag und § 45 WEG (niedrig, behoben), F-002 Sperre prüfte nur das alte Datum (niedrig, behoben), F-010 CR im Kalender-Abo (niedrig, behoben).

## Testabdeckung der Rechenkerne
| Bereich | Abgedeckt durch | Stand |
|---|---|---|
| Festschreibung/GoBD | testlauf B-01 | grün nach F-002/F-003 |
| Offene Posten, § 366 BGB, Storno, Rückzahlung | testlauf B-02 (8 Zufallsfolgen), B-19 | grün nach F-004/F-015/F-016 |
| Betriebskosten-Verteilung centgenau, Schlüssel | testlauf B-03, Rechentest | grün nach F-005 |
| Heizkosten 70/30 (HeizkostenV §§ 7, 8) | testlauf B-10 | grün |
| Fälligkeit § 556b, Kündigung § 573c, § 193 BGB | testlauf B-04/B-06, Rechentest | grün nach F-006/F-007 |
| Mieterhöhung § 558 | testlauf B-07 | grün |
| Abrechnungsfrist § 556 Abs. 3 | testlauf B-09 | grün |
| WEG-Jahresabrechnung, Wirtschaftsplan | testlauf B-05 | grün |
| WEG-Fristen § 45, Mehrheiten §§ 20, 21, 25 | testlauf B-16, B-17, Rechentest | grün nach F-012/F-013/F-014 |
| CSV/ICS-Ausgaben | testlauf B-12 | grün nach F-009/F-010 |
| Anonymisierung (Art. 17 DSGVO) | testlauf B-21 | grün nach F-017 |
| Kaution, Verzugszinsen-Randfälle, Index/Staffel, Rücklage, Darlehen, GiroCode, Leistung | – | noch offen (Backlog) |

Zahlen: Rechentest 813, Testlauf 63, Server 208, Sicherung 31, Claude/Rückgängig 33, FinTS 23 Prüfungen – alle grün.

## Offene Rechtsfragen für den Eigentümer
1. **F-008:** Sollen Garagen und Stellplätze beim Schlüssel „Einheiten“ als ganze Einheit mitzählen? (§ 556a BGB, Prüfdatum 2026-12-02)
2. **F-013 (bitte bestätigen):** Eine bauliche Veränderung gilt jetzt mit einfacher Mehrheit als beschlossen (§ 20 Abs. 1, § 25 Abs. 1 WEG); die doppelt qualifizierte Mehrheit entscheidet nur, ob alle Eigentümer die Kosten tragen (§ 21 Abs. 2, 3 WEG). Prüfdatum 2026-12-02.
3. **F-018:** Dürfen Buchungstexte mit Namen nach Ablauf der Aufbewahrungsfrist (§ 147 AO) bereinigt oder gelöscht werden, obwohl der Zeitraum festgeschrieben ist? (Art. 17 DSGVO, Prüfdatum 2026-12-02)
4. **F-001 (Risiko):** Abhängigkeiten aktualisieren? Nicht eigenmächtig gemacht (E-05).
