# Backlog

Priorität = Schaden bei Fehler × geringe bisherige Abdeckung. Dimensionen: A Miete · B WEG · C Geld · D Zeit · E Integrität · F Rechte · G Sicherheit · H Robustheit · I Oberfläche · J Ausgaben · K Leistung/Betrieb · L Datenschutz.

## Matrix (● = Prüfpunkt im Backlog, ✓ = erledigt)
| Modul | A/B | C | D | E | F | G | H | I | J | K | L |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Mieter/Personen | ● | | | ● | ● | ● | ● | | | | ● |
| Mietverträge | ● | ● | ● | ● | | | ● | | | | |
| Einheiten | ● | | | ● | | | | | | | |
| Zähler | ● | ● | ● | | | | ● | | | | |
| Betriebskosten | ● | ● | ● | | | | | | ● | | |
| Heizkosten | ● | ● | | | | | | | | | |
| Kaution | ● | ● | ● | | | | | | | | |
| Mieterhöhung | ● | ● | ● | | | | | | ● | | |
| Mahnwesen | ● | ● | ● | | | | | | ● | | |
| Buchhaltung | | ● | ● | ● | ● | | ● | | ● | ● | |
| Eigentümer | ● | ● | | | | | | | | | |
| Versammlung/Beschlüsse | ● | | ● | ● | ● | | | | ● | | |
| Wirtschaftsplan | ● | ● | | | | | | | | | |
| Jahresabrechnung | ● | ● | | | | | | | ● | | |
| Hausgeld/Rücklage | ● | ● | | | | | | | | | |
| Dokumente | | | | ● | ● | ● | ● | | | | ● |
| Berichte/Export | | ● | | | | ● | | | ● | | |
| Benutzer/Rechte | | | | | ● | ● | | | | | ● |
| Import/Export | | | | ● | | ● | ● | | ● | | |

## Liste (von oben abarbeiten)
- [ ] B-01 E: Festschreibung – lässt sie sich über die API zurücknehmen oder umgehen (Einstellung zurücksetzen, Rückgängig, Storno ins gesperrte Jahr, Abrechnung löschen)?
- [ ] B-02 C: Offene Posten – Summe offen − Guthaben = Kontosaldo für zufällige Folgen aus Soll, Zahlung, Teilzahlung, Storno, Rücklastschrift, Zweckbestimmung.
- [ ] B-03 A/C: Betriebskosten – Summe der Mieteranteile + Vermieteranteil (Leerstand) = Gesamtkosten je Kostenart, centgenau, auch bei Teilzeiträumen.
- [ ] B-04 D/A: Fälligkeit „bis zum 3. Werktag“ (§ 556b BGB) – Samstag kein Werktag (BGH), Feiertage nach Bundesland; Folgen für Verzug, Zinsen, § 543.
- [ ] B-05 B/C: WEG-Jahresabrechnung (Summe der Einzelabrechnungen = Gesamt) und Wirtschaftsplan (Summe Hausgeld = Plan) centgenau.
- [ ] B-06 A/D: Kündigungsfristen § 573c (Mieter 3 Monate, Vermieter 3/6/9 nach 5/8 Jahren, Karenz 3. Werktag ohne Samstag).
- [ ] B-07 A/D: Mieterhöhung § 558 – Wartefrist 15 Monate, Sperrfrist 1 Jahr, Wirkung ab 3. Monat, Kappungsgrenze 20 %/15 % in 3 Jahren ohne §§ 559/560.
- [ ] B-08 A: Kaution § 551 – höchstens drei Nettokaltmieten, drei Raten, Anlage/Zinsen.
- [ ] B-09 A/D: BK-Abrechnungsfrist § 556 Abs. 3 (Zugang bis 12 Monate nach Ende, Nachforderung ausgeschlossen).
- [ ] B-10 A: Heizkosten – 50–70 % Verbrauch, Kürzung 15 % (§ 12 HeizkostenV), Nutzerwechsel.
- [ ] B-11 C: Verzugszinsen – Randfälle (Wechsel Basiszins, Gewerbe, Teilzahlung, Mahngebühr).
- [ ] B-12 G/J: CSV-Export – Formel-Injection (=, +, -, @) im Steuerberater-Export und anderen CSV.
- [ ] B-13 G: Pfade – /dateien/ und Uploads gegen Pfadausbruch (../), Dateinamen.
- [ ] B-14 G: XSS – Personen-/Objektnamen in Briefen/PDF und in der Oberfläche (esc überall?).
- [ ] B-15 F: Welt-Trennung Privat/WEG über direkte IDs (save/remove/get mit fremder ID).
- [ ] B-16 B/D: WEG-Fristen – Einberufung 3 Wochen, Anfechtung 1 Monat/Begründung 2 Monate (§ 45), Fristende am Wochenende (§ 193 BGB).
- [ ] B-17 B: Mehrheiten und Stimmrecht – Kopfprinzip, MEA, Stimmverbot (§ 25 Abs. 4), Enthaltungen.
- [ ] B-18 A/D: Sollstellung – Teilmonat, Einzug mitten im Monat, Mietende, keine Doppelbuchung, Anpassung ab Datum.
- [ ] B-19 C/E: Zahlungszuordnung § 366 mit Storno und Löschen der Zahlung; Aufteilung mit Storno.
- [ ] B-20 H: Deutsche Zahlen- und Datumsformate (parseCent, parseZahl), leere und extreme Eingaben.
- [ ] B-21 L: Anonymisierung – personenbezogene Reste in anderen Tabellen (Dokumente, Vorgänge, Protokoll, Kautionen).
- [ ] B-22 K: Leistung – 500 Einheiten, 20 Jahre Historie: Cockpit, offene Posten, Sollstellung.
- [ ] B-23 E: Rückgängig – stellt es Daten konsistent wieder her (Buchungsgruppen, Konten, Zuordnungen)?
- [ ] B-24 A: Indexmiete § 557b und Staffelmiete § 557a (Abstand 1 Jahr, Wirkung).
- [ ] B-25 J: GiroCode-Betrag = Brieftext-Betrag; Mahnung Summen.
- [ ] B-26 B/C: Rücklage, Sonderumlage – Verteilung centgenau.
- [ ] B-27 A/C: Darlehen – Tilgungsplan Summe Tilgung = Darlehensbetrag.
- [ ] B-28 F/G: Sitzung/Cookie (HttpOnly, SameSite, Secure), Bremse, Passwort-Link.
