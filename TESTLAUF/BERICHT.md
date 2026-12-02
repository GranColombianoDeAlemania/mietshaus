# Bericht Testlauf (laufend)

## Funde nach Schwere
| kritisch | hoch | mittel | niedrig |
|---|---|---|---|
| 0 | 3 | 3 | 2 |

Davon behoben: 6 (F-002 bis F-007). Offen: F-001 (Abhängigkeiten), F-008 (Rechtsfrage).

## Wichtigste Funde
1. F-003 Festschreibung über die Schnittstelle zurücknehmbar (hoch, behoben)
2. F-004 Stornierte Forderung als offen, echte Schuld als bezahlt – Mahnung/Zinsen falsch (hoch, behoben)
3. F-005 Garagen/Stellplätze zählten beim Personenschlüssel (hoch, behoben)
4. F-006 Fälligkeit ohne Angabe am Kalendertag 3 statt 3. Werktag (mittel, behoben)
5. F-008 Schlüssel „Einheiten“ inkl. Garagen (Rechtsfrage)
6. F-001 Schwachstellen in Abhängigkeiten (mittel, offen)
7. F-007 Zahltag nicht nach § 193 BGB verschoben (niedrig, behoben)
8. F-002 Sperre prüfte nur altes Datum (niedrig, behoben)

## Testabdeckung der Rechenkerne
- Bestand: Rechentest (812 Prüfungen).
- Neu: scripts/testlauf.cjs – Festschreibung, offene Posten (inkl. Zufallsfolgen), Betriebskosten-Summen und Handrechnung, Kalender/Fristen, Fälligkeit.

## Offene Rechtsfragen für den Eigentümer
- F-008: Sollen Garagen/Stellplätze beim Schlüssel „Einheiten“ mitzählen?
