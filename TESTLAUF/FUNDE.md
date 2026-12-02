# Funde

Format: ID · Titel · Schwere · Typ · Ort · Reproduktion · erwartet/tatsächlich · Rechtsgrundlage (Prüfdatum) · Status

## F-001 · Bekannte Schwachstellen in Abhängigkeiten
- **Schwere:** mittel · **Typ:** RISIKO
- **Ort:** package-lock.json
- **Reproduktion:** `npm audit` (2026-12-02): 7 Funde (1 kritisch, 5 mittel, 1 niedrig), u. a. cross-spawn (kritisch), fast-xml-parser, hono/@hono/node-server, glob, minimatch.
- **Bewertung:** Die CI bricht nur bei „high“ in Laufzeit-Abhängigkeiten ab (`npm audit --omit=dev --audit-level=high`); der kritische Fund betrifft eine Entwicklungsabhängigkeit. Laufzeit-Funde (mittel/niedrig) sind im Server erreichbar, wenn die betroffenen Pakete Eingaben von außen verarbeiten (fast-xml-parser: E-Rechnungen; hono: MCP-SDK).
- **Status:** offen (Paket-Updates nicht eigenmächtig – Risiko für Laufzeitverhalten; Empfehlung im Bericht).

## F-002 · Sperre der Festschreibung prüfte beim Ändern nur das alte Datum
- **Schwere:** niedrig · **Typ:** RISIKO
- **Ort:** electron/db.cjs, Trigger `buchungen_festschreibung_update` (Migration 25 und 53)
- **Reproduktion:** offene Buchung (2026) per UPDATE auf ein Datum im festgeschriebenen Zeitraum (2025) setzen. Abgelehnt wurde das nur zufällig, weil der Änderungsstempel-Trigger die Zeile ein zweites Mal ändert – ohne diesen (andere Verbindung, Wartung) ginge es durch.
- **Erwartet:** Eine Buchung kann weder aus noch in einen festgeschriebenen Zeitraum verschoben werden.
- **Rechtsgrundlage:** GoBD Rz. 58 ff. (Unveränderbarkeit), Prüfdatum 2026-12-02.
- **Status:** behoben – Trigger prüft OLD.datum und NEW.datum (Migration 53, noch unveröffentlicht). Test B-01 in scripts/testlauf.cjs.

## F-003 · Festschreibung ließ sich über die Schnittstelle zurücknehmen
- **Schwere:** hoch · **Typ:** BUG
- **Ort:** electron/db.cjs `setzeEinstellungen`
- **Reproduktion:** `setzeEinstellungen({ festgeschrieben_bis: '2025-12-31' })`, danach `setzeEinstellungen({ festgeschrieben_bis: null })` oder ein früheres Datum – ging durch; jeder angemeldete Benutzer kann so über `/api/call` die Sperre aufheben und festgeschriebene Buchungen ändern oder löschen.
- **Erwartet:** wie in der Oberfläche („Eine Festschreibung kann nicht zurückgenommen werden.“) – nur nach vorn verschiebbar.
- **Rechtsgrundlage:** GoBD Rz. 58 ff., § 146 Abs. 4 AO (keine Veränderung, die den ursprünglichen Inhalt nicht mehr feststellen lässt), Prüfdatum 2026-12-02.
- **Status:** behoben – Prüfung in `setzeEinstellungen`. Der Rechentest hob die Sperre über die API auf; er hebt sie jetzt per direktem Datenbankzugriff auf (Prüfaussage unverändert).

## F-004 · Stornierte Forderung erschien als offen, die echte Schuld als bezahlt
- **Schwere:** hoch · **Typ:** BUG
- **Ort:** electron/buchhaltung.cjs `offenePostenKonto`
- **Reproduktion:** Miete Jan–März gefordert, nichts bezahlt, Februar storniert (Fehlbuchung). Offene Posten zeigten Februar und März offen, Januar bezahlt – die Storno-Gutschrift wurde wie eine Zahlung auf den ältesten Monat verrechnet. Test B-02.
- **Folgen:** Mahnung nennt einen stornierten Monat, Verzugszinsen laufen ab dem falschen Datum, die Prüfung „zwei Monatsmieten in Folge“ (§ 543 Abs. 2 Nr. 3 BGB) sieht falsche Monate.
- **Erwartet:** Storno und stornierte Buchung fallen gemeinsam aus der Postenliste (wie schon bei Zahlungsverhalten und Vorauszahlungen der Abrechnung); offen bleiben Januar und März.
- **Rechtsgrundlage:** § 366 BGB (Anrechnung nur von Leistungen, nicht von Korrekturbuchungen), Prüfdatum 2026-12-02.
- **Status:** behoben – Storno-Paare werden ab dem Storno-Datum (und nur wenn auch das Original im Zeitraum liegt) ausgeblendet. Zufallstest (120 Folgen × 3 Stichtage): Summe offen − Guthaben = Kontosaldo.

## F-005 · Garagen, Stellplätze und Keller zählten beim Personenschlüssel mit
- **Schwere:** hoch · **Typ:** BUG
- **Ort:** electron/abrechnung.cjs `schluesselRechner` (Typ personen), electron/db.cjs `schluessel`, `werteAusStammdaten`
- **Reproduktion:** Haus mit zwei Wohnungen und einer Garage; Garagenmietvertrag ohne Angabe der Personen (neuer Vertrag: 1 Person, DB-Vorgabe 1). Wasser 777,77 € nach Personen: die Garage trug 169,88 €. Test B-03.
- **Folgen:** Wer Wohnung und Garage mietet, zählt doppelt; ein reiner Garagenmieter zahlt Wasser, Müll usw. nach Personen.
- **Erwartet:** In einer Garage, einem Stellplatz oder Keller wohnt niemand – 0 Personen (wie schon beim Leerstand, der nur Wohnungen Personen zurechnet). Handrechnung: 1.095 Personentage → W1 518,51 €, W2 Mieter 117,91 €, Leerstand 141,35 €, Garage 0 €.
- **Rechtsgrundlage:** § 556a Abs. 1 BGB (Umlage nach einem Maßstab, der dem unterschiedlichen Verbrauch Rechnung trägt), BetrKV; Prüfdatum 2026-12-02.
- **Status:** behoben – Personenschlüssel, Schlüsselanzeige und gespeicherte Schlüsselwerte rechnen Garagen/Stellplätze/Keller mit 0 Personen. Offen (VERBESSERUNG): Vertragsformular setzt für Garagen weiterhin 1 Person vor.
