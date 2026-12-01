# Projektkarte – Mietshaus (Stand 0.32.0, Testlauf 2026-12-02)

## Stack
- **Desktop:** Electron (electron/main.cjs), Oberfläche React 19 + TypeScript (src/), gebaut mit Vite.
- **Server:** Node-HTTP-Server (server/server.cjs) für NAS/Docker (Synology), dieselbe Geschäftslogik; Modi `server` (Benutzer, Sitzungen) und `lokal` (Token).
- **Datenbank:** SQLite über `node:sqlite` (electron/db.cjs), Schema über eine Migrationsliste (`MIGRATIONS`, `SCHEMA_VERSION` = Länge, aktuell 53).
- **Beträge** durchgehend in Cent (Integer); Prozent- und Verbrauchswerte als Fließkomma.
- **Zeit:** `electron/zeit.cjs` (`heute()` in Ortszeit), Datumswerte als ISO-Text `YYYY-MM-DD`; Änderungsprotokoll in SQLite-`localtime`.

## Module (Geschäftslogik, electron/)
| Datei | Inhalt |
|---|---|
| db.cjs | Schema, Migrationen, `TABLES`-Whitelist, `save`/`remove`, Plausibilitäts-Rückfragen, Protokoll-Trigger, Festschreibung (Trigger), API-Zusammenbau |
| buchhaltung.cjs | Konten, Buchen, Sollstellung (Mietmonat, Teilmonat), offene Posten (Verrechnung § 366), Mahnungen, Verzugszinsen, Bankvorschläge/-buchung, Aufteilung, Kontoauszug, Saldenliste |
| abrechnung.cjs | Betriebs-/Heizkostenabrechnung (Schlüssel, Verbrauch, Leerstand, CO₂, § 35a), WEG-Jahresabrechnung, Wirtschaftsplan, Vermögensbericht, Sonderumlage |
| verwaltung.cjs | Mieterhöhung (§ 558, Kappung), Modernisierung (§ 559), Index/Staffel, Versammlungen, Beschlüsse, Mehrheiten |
| kennzahlen.cjs | Cockpit-Kennzahlen, Fristen/Kalender, Frühwarnung, Stresstest, Zahlungsverhalten |
| automatik.cjs | automatische Sollstellung, Hinweise/Ampel im Cockpit, Pflichten, Löschfristen |
| auswertung.cjs | Anlage V (AfA, 15-%-Grenze, 10-Tage-Regel), Rendite, Steuerberater-Export (CSV) |
| akten.cjs | Akten Person/Einheit/Vertrag/Objekt, Zeitleiste/Verlauf |
| darlehen.cjs | Annuitäten-Tilgungsplan, Zins/Tilgung-Aufteilung |
| basiszins.cjs, dauerausgaben.cjs | Basiszins § 247 BGB und Verzugszins § 288; wiederkehrende Ausgaben |
| archiv.cjs, analyse.cjs, eingang.cjs, erechnung.cjs, belege.cjs | Dokumente, OCR, E-Mail-Eingang, E-Rechnung, Belegerkennung/-buchung, Dubletten |
| mieterwechsel.cjs, pflichten.cjs, inventar.cjs, begehung.cjs, ablaeufe.cjs, aufgaben.cjs, projekte.cjs | Abläufe und Vorgänge |
| finanzen.cjs | private Finanzen (je Benutzer, `fin*`-Funktionen) |
| welt.cjs | Trennung der Welten Privat/WEG (X-Welt-Kopf, harte Sperren) |
| sicherung.cjs, update.cjs, fints.cjs, kalender.cjs, mcpWerkzeuge.cjs, claudeAktionen.cjs | Sicherung, Update, Online-Banking, Kalender-Abo, Claude-Werkzeuge |

## Server (server/)
- `server.cjs`: Routen `/api/status`, `/api/einrichten`, `/api/anmelden`, `/api/passwort-vergessen`, `/api/einladung`, `/api/passkey/*`, `/api/call` (ruft **jede** Funktion des API-Objekts auf, Ausnahmen: `MEINE` bekommt die Benutzer-ID vorangestellt, `NUR_SERVER` = Benutzerverwaltung, `remove beschluesse` nur Verwalter), `/dateien/…`, `/kalender/<token>.ics`, `/mcp`, Sicherung, SMTP, Push, Ereignisstrom.
- `auth.cjs`: scrypt-Hashes, Sitzungs-Token (nur SHA-256 gespeichert), Einladungs-/Passwort-Links, Bremse gegen Fehlversuche (je IP+Login).
- Schutz gegen CSRF: schreibende Aufrufe brauchen den Kopf `X-Mietshaus: 1`.

## Rollen
- **Verwalter** (Server): Benutzerverwaltung, Beschlüsse löschen, Sicherung einspielen.
- **Benutzer** (Server): alle Fachdaten lesen und ändern (gewollt: „alle sehen dieselben Daten“), eigene private Finanzen und Mitteilungen.
- **Claude** (MCP-Token je Benutzer): nur `/mcp`.
- **Lokal** (Mac-App ohne Server): Token, keine Benutzer.
- Es gibt **keine** Mieter- oder Eigentümer-Zugänge (kein Portal).

## Datenmodell (Auszug)
objekte → einheiten → mietverhaeltnisse / eigentum (je Vertrag ein Personenkonto in `konten`), buchungen (doppelte Buchführung, soll_id/haben_id, gruppe, journal_nr, storno_von), anpassungen (Mietänderungen ab Datum), zaehler/zaehlerstaende, umlageschluessel/schluesselwerte, abrechnungen, versammlungen/tops/top_stimmen/beschluesse, mahnungen, ratenplaene, zahlung_zuordnung, dauerausgaben, kautionen, dokumente, vorgaenge, protokoll (Trigger), notizen, zusatzfelder.

## Tests (vorhanden)
- `npm test`: `tsc --noEmit`, `scripts/rechentest.cjs` (~810 Prüfungen, Rechenkerne), `sicherungstest`, `claudetest` (Claude + Rückgängig), `servertest` (HTTP, Rechte, Einladungen), `fintstest`.
- `npm run test:klick`: Klicktest aller Seiten/Knöpfe/Dialoge in Electron.
- Kein Linter (kein ESLint/Biome) im Projekt.
- Neu im Testlauf: `scripts/testlauf.cjs` (Invarianten mit handgerechneten Werten).

## Befehle
- Tests: `npm test` · einzelner Test: `ELECTRON_RUN_AS_NODE=1 npx electron scripts/<name>.cjs`
- Build: `npm run build` · Klicktest: `npm run build && npx electron scripts/klicktest.cjs <ordner>`
- Spezifikation: `PLAN.md` (Versionshistorie mit fachlichen Regeln), `ANLEITUNG-NAS.md`, Hilfetexte `electron/jagohilfe.cjs`, UI-Texte.
