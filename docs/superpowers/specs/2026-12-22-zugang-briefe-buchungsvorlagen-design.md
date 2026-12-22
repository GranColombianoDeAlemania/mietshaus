# Zugang, Briefvorlagen, Buchungsvorlagen mit Kontrolle

Entscheidungen des Eigentümers vom 2026-12-22 (Katalog, siehe TESTLAUF/ENTSCHEIDUNGEN.md, E-22).

## Ziel
- Ein vergessenes Passwort ist in einer Minute ersetzt, ohne lange Links zu verschicken.
- Neue Personen kommen mit einer Einladung hinein und wissen danach, was zu tun ist.
- Übliche Briefe und Buchungen gehen ohne KI. Kontrolliert werden kann später.

## Nicht-Ziele
- Kein Übungshaus, kein Einarbeitungsstand für Verwalter, keine Vorlagen für „seltene Fälle“ (nicht gewählt).
- Keine Freigabe vor dem Buchen: Kontostand, offene Posten und Mahnungen stimmen immer sofort.
- Tailscale bleibt Voraussetzung.

## 1. Passwort zurücksetzen
- Verwalter klickt bei der Person auf „Passwort zurücksetzen“. Es erscheint ein Code aus 8 Zeichen (ohne verwechselbare Zeichen) und ein QR-Code. Er gilt 24 Stunden und einmal.
- Auf der Anmeldeseite: „Passwort vergessen?“ → „Ich habe einen Code“ → Benutzername, Code, neues Passwort. Danach meldet man sich mit dem neuen Passwort an (OWASP: nicht automatisch anmelden). Alle anderen Sitzungen enden.
- Notfallcodes: 8 Stück zu je 80 Bit, einmal sichtbar, zum Drucken. Gespeichert sind nur Hashes. Jeder gilt einmal. Neue Codes ersetzen alle alten.
- Der kurze Code wird mit scrypt gespeichert und nach 5 falschen Versuchen ungültig, zusätzlich gilt die Bremse je Adresse.
- Falscher Benutzername, falscher und abgelaufener Code geben dieselbe Antwort.
- Nach jedem Zurücksetzen bekommt die Person eine Mitteilung und, wenn möglich, eine E-Mail (NIST 800-63B, 4.6).
- Neue Passwörter: mindestens 12 Zeichen, Sperre für häufige und naheliegende, Knopf „Anzeigen“. Bestehende gelten weiter.
- Der Link per E-Mail und der Notweg auf dem NAS bleiben.

## 2. Einladen und erste Schritte
- Ein Ablauf: Name (Benutzername wird vorgeschlagen), E-Mail, Rolle, Bereiche, Welt. Ergebnis: ein Link mit QR-Code, ein fertiger Nachrichtentext und auf Wunsch der Versand per E-Mail.
- Anleitung je Gerät (Mac, iPhone/iPad, anderer Rechner) statt eines langen Textes.
- „Erste Schritte“ auf der Startseite: Passkey, Mitteilungen, E-Mail, Notfallcodes und ein Schritt je Rolle. Was die App selbst weiß, hakt sie ab. Ausblendbar. Bestehende Benutzer bekommen die Liste nicht.

## 3. Briefvorlagen
- Alle Muster stehen sofort zur Auswahl, nach Kategorie gruppiert. Eigene Fassungen mit gleichem Titel gehen vor.
- Lücken in [Klammern] werden zu Eingabefeldern. Solange eine Lücke offen ist, fragt die App vor dem PDF nach.
- Neue Muster in vier Gruppen: Mieterwechsel und Vertrag; Schaden, Handwerker, Zutritt; Geld und Konto; WEG und Behörden. Rechtliche Angaben nur mit geprüfter Norm.

## 4. Buchungsvorlagen und Kontrolle
- Mitgelieferte Vorlagen für laufende Hauskosten, Miete und WEG. Sie nennen das Konto über seine Nummer und erscheinen nur, wenn das Haus dieses Konto hat.
- Eigene Vorlagen: aus der Maske speichern, mit Aufteilung in Prozent, je Haus.
- Neue Buchungen von Hand, vom Kontoauszug und aus Vorschlägen von Claude sind „ungeprüft“. Automatische Sollstellungen nicht. Bestehende Buchungen gelten nicht als offen.
- Liste „Zu prüfen“: bestätigen (auch mehrere), stornieren, ansehen. Festgehalten wird, wer wann geprüft hat; prüft jemand die eigene Buchung, steht dort „selbst geprüft“.
- Wird eine geprüfte Buchung geändert, ist sie wieder ungeprüft.
- GoBD: Die Buchung zählt sofort und ist protokolliert, es entsteht kein offener Stapel (Rz. 87, 100, 109).

## Verworfene Wege
- Entwurf bis zur Freigabe: Kontostand und Mahnliste wären bis dahin falsch.
- Startpasswort vom Verwalter: Der Verwalter kennt es, und es wandert durch Nachrichten.
- Nur E-Mail: hängt am eingerichteten Versand.
