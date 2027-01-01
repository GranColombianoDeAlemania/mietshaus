# Mietshaus auf der Synology

Mietshaus läuft als Container auf der Synology und hält dort die einzige Datenbank. Alle arbeiten damit – mit der
Mac-App oder im Browser (auch iPhone und iPad). Von außen erreichbar ist der Server **nur über Tailscale**: keine feste
IP, keine Portfreigabe im Router, nichts offen im Internet.

```
Mac-App / Browser ──Tailscale (verschlüsselt)──▶ Synology: tailscale serve (HTTPS) ──▶ Container mietshaus :8080
                                                                     │
                                                       /volume1/docker/mietshaus  (Datenbank, Dokumente, Sicherungen)
                                                       /volume1/eingang           (Scanner, iPhone → Postfach)
```

## 1. Tailscale auf der Synology
1. Paket-Zentrum → **Tailscale** installieren und öffnen, mit deinem Tailscale-Konto anmelden.
2. In der Tailscale-Verwaltung (login.tailscale.com → DNS) **MagicDNS** und **HTTPS Certificates** einschalten.
3. Per SSH auf der Synology (Systemsteuerung → Terminal & SNMP → SSH aktivieren), einmalig:
   ```bash
   sudo tailscale serve --bg --https=443 http://127.0.0.1:8080
   ```
   Danach ist Mietshaus unter `https://<name-der-synology>.<dein-tailnet>.ts.net` erreichbar – mit gültigem Zertifikat,
   aber nur für Geräte in deinem Tailnet. `sudo tailscale serve status` zeigt die Adresse.

## 2. Ordner anlegen
1. Systemsteuerung → Freigegebener Ordner: **docker** (falls nicht vorhanden) und **eingang** anlegen.
2. In File Station den Ordner `docker/mietshaus` anlegen.
3. Benutzer-ID für den Container herausfinden (SSH): `id <dein-benutzer>` – z. B. `uid=1026 gid=100`. Steht dort
   etwas anderes, in `compose.yaml` die Zeile `user: "1026:100"` anpassen.

## 3. Container starten
1. Paket-Zentrum → **Container Manager** installieren.
2. Container Manager → **Projekt → Erstellen**: Name `mietshaus`, Pfad `/volume1/docker/mietshaus-projekt`,
   Quelle „compose.yaml erstellen“ und den Inhalt von [`compose.yaml`](compose.yaml) einfügen.
3. Das Image `ghcr.io/grancolombianodealemania/mietshaus` baut GitHub bei jedem Push (Aktion „Server-Image“). Es ist
   wie das Repository öffentlich, die Synology lädt es ohne Anmeldung (Daten sind im Image keine).
4. Projekt starten. Unter `https://<synology>.<tailnet>.ts.net` erscheint **„Ersten Benutzer anlegen“**.
5. **Abgesichert** (ab 0.13): `compose.yaml` startet den Container schreibgeschützt (`read_only`, nur `/daten`,
   `/eingang` und `/tmp` sind beschreibbar), ohne Sonderrechte (`cap_drop: ALL`, `no-new-privileges`) und mit
   Grenzen für Speicher und Prozesse. Ab `mem_limit: 2g` liest Mietshaus Scans und Fotos
   deutlich besser (zweite Erkennung), mit `8g` bis zu vier Unterlagen gleichzeitig. Wer eine ältere `compose.yaml` hat: den Block ab `read_only:` aus der
   aktuellen [`compose.yaml`](compose.yaml) unter `ports:` ergänzen und `docker compose up -d` ausführen. GitHub
   startet jedes neue Image genau so eingeschränkt und prüft es, bevor es veröffentlicht wird.

## 4. Benutzer
- Den ersten Benutzer legst du beim ersten Aufruf an, weitere unter **Einstellungen → Benutzer** (alle haben dieselben
  Rechte, das Änderungsprotokoll zeigt, wer was geändert hat).
- Neue Passwörter haben mindestens 12 Zeichen (bisherige gelten weiter); nach fünf falschen Versuchen wartet der Login eine Minute (danach länger).

## 5. Geräte
- **Tailscale** auf jedem Mac, iPhone und iPad installieren und mit demselben Konto anmelden (bzw. die Personen in dein
  Tailnet einladen).
- **Mac-App:** Einstellungen → Verbindung → Server-Adresse eintragen → „Mit Server verbinden“. Die App startet neu
  und zeigt die Anmeldung. „Lokal arbeiten“ schaltet zurück auf die Daten dieses Macs (kein Abgleich zwischen beiden).
- **Browser:** die Adresse aufrufen, anmelden. Auf dem iPhone über *Teilen → Zum Home-Bildschirm* wie eine App.
  PDFs erzeugt der Browser über den Druckdialog („Als PDF sichern“).

## 6. Bisherige Daten übernehmen
Auf dem Mac, der bisher die Daten hatte: Mac-App mit dem (noch leeren) Server verbinden, anmelden, dann
**Einstellungen → Verbindung → Daten dieses Macs übertragen…**. Datenbank und alle Dokumente gehen auf den Server;
das klappt nur, solange dort noch kein Objekt angelegt ist. Die Daten auf dem Mac bleiben unverändert („Lokal
arbeiten“ zeigt sie weiter, aber ohne Abgleich).

## 6b. Auf dem iPhone und iPad
1. Tailscale-App installieren und anmelden.
2. In Safari `https://<synology>.<tailnet>.ts.net` öffnen, anmelden.
3. **Teilen → Zum Home-Bildschirm**. Mietshaus ab jetzt von dort öffnen – wie eine App.
4. Dort **Einstellungen → Mitteilungen auf diesem Gerät → Einschalten**: neue Dokumente, zugewiesene Vorgänge,
   Morgenübersicht ab 7 Uhr, Probleme mit der Sicherung – auch wenn Mietshaus geschlossen ist.
5. **Einstellungen → Benutzer → Passkey für dieses Gerät hinzufügen**: danach Anmeldung mit Face ID statt Passwort.

## 6c. Weitere Personen einladen
1. Mac-App (mit dem Server verbunden) → **Einstellungen → Benutzer → Person einladen**: Benutzername und Name → **Einladen…**
2. **In Tailscale einladen:** login.tailscale.com → *Users → Invite users* → E-Mail-Adresse der Person
   (der kostenlose Tarif erlaubt bis zu 3 Personen).
3. **Paket mit Mac-App speichern…** – eine ZIP-Datei mit Mietshaus, einer persönlichen Anleitung und einem
   „Mit Mietshaus verbinden“-Link. Weitergeben z. B. per AirDrop. Die Person legt ihr Passwort selbst fest; der Link gilt
   14 Tage und nur einmal. Ohne Mac genügt **Nachricht kopieren** oder **Per E-Mail senden**:
   Darin stehen die drei Schritte und der Link. **Anleitung speichern** legt dasselbe als Datei ab.
4. Passwort vergessen? Auf der Anmeldeseite **Passwort vergessen?** gibt es drei Wege:
   - **Notfallcode:** Jeder kann sich unter **Einstellungen → Benutzer → Meine Notfallcodes** acht Codes ausdrucken. Einer
     davon genügt für ein neues Passwort.
   - **Code vom Verwalter:** In der Benutzerliste **Passwort zurücksetzen** drücken und den Code (z. B. `K7MP-4XQT`)
     persönlich oder am Telefon weitergeben. Er gilt 24 Stunden und einmal; nach fünf falschen Versuchen ist er ungültig.
   - **E-Mail:** Mit einer Adresse unter **Mein Zugang** (und eingerichtetem E-Mail-Versand, 7b) kommt ein Link, der zwei
     Stunden gilt. Ohne Adresse bekommen die Verwalter eine Nachricht.

   Das eigene Passwort ändert jeder unter **Mein Zugang → Passwort ändern** (mit dem bisherigen Passwort).
5. Notfall – du bist der einzige Verwalter und hast weder Notfallcode noch E-Mail noch Passkey: auf dem NAS

   ```
   sudo /usr/local/bin/docker exec mietshaus node server/server.cjs zugangscode <benutzername>
   ```

   Das zeigt einen Code für **Passwort vergessen? → Ich habe einen Code**.

## 7. Claude
In der Mac-App (mit Server verbunden): **Einstellungen → Claude Desktop → Verbindung erneuern**. Die App holt für
dich einen eigenen Claude-Schlüssel vom Server und trägt ihn in Claude Desktop ein; Claude arbeitet dann über den Server
(Vorschläge von Claude, Protokoll „Claude für <dein Name>“). Ein neuer Schlüssel macht den alten ungültig.

## 7b. E-Mails senden
**Einstellungen → E-Mail-Versand**: SMTP-Server deines Postfachs (z. B. GMX: `mail.gmx.net`, Port 587, STARTTLS),
Benutzer, Passwort, Absender. Danach öffnet „E-Mail“ bei Personen und „Per E-Mail…“ bei Dokumenten einen Dialog;
der Server sendet und legt die E-Mail mit Anhängen im Archiv ab.

## 8. Sicherung
- Der Server sichert täglich nach `docker/mietshaus/sicherungen` (14 Tage, danach eine je Monat für ein Jahr) und vor
  jedem Update.
- **Hyper Backup** (Paket-Zentrum): den Ordner `docker/mietshaus` regelmäßig auf eine externe Platte oder in die Cloud
  sichern – erst das schützt vor Ausfall der Synology.
- **Einstellungen → Status** zeigt letzte Sicherung, den monatlichen Test der Wiederherstellung, Speicherplatz und
  angemeldete Geräte; das Cockpit warnt, wenn etwas nicht stimmt.

## 9. Updates
**Server – automatisch nachts.** Die Synology nimmt das Image `stable`; das rückt nur weiter, wenn eine neue Version
erscheint (Versionsmarke `vX.Y.Z` auf GitHub) **und** alle Tests auf GitHub grün waren. In DSM →
Systemsteuerung → **Aufgabenplaner** → Erstellen → Geplante Aufgabe → Benutzerdefiniertes Script:
- Benutzer: `root`, Zeitplan: z. B. sonntags 3:00
- Script:
  ```bash
  cd /volume1/docker/mietshaus-projekt && /usr/local/bin/docker compose pull && /usr/local/bin/docker compose up -d && /usr/local/bin/docker image prune -f
  ```
  Den Pfad hinter `cd` an den Projektordner aus Schritt 2 anpassen (liegt er z. B. auf dem zweiten Volume:
  `/volume2/mietshaus`). `docker` steht mit vollem Pfad da, weil `sudo` und der Aufgabenplaner `/usr/local/bin`
  nicht kennen („docker: command not found“).

**Server – sofort von Hand über SSH** (am Mac im Terminal, eine Zeile; IP und Ordner anpassen):
  ```bash
  ssh -t <benutzer>@<ip-der-synology> 'cd /volume1/docker/mietshaus-projekt && sudo /usr/local/bin/docker compose pull && sudo /usr/local/bin/docker compose up -d && sudo /usr/local/bin/docker image prune -f'
  ```
Vor einer Änderung am Datenbankschema legt der Server selbst eine Sicherung an. Von Hand geht es genauso: Container
Manager → Projekt `mietshaus` → **Aktion → Erstellen**. In der App zeigt Einstellungen → Status, ob eine neuere
Version bereitsteht.

**Mac-App – ein Klick.** Die App fragt beim Start und alle sechs Stunden bei GitHub nach einer neuen Version. Ist
eine da, erscheint unten „Mietshaus X ist da – Jetzt aktualisieren“: Die App lädt sie, prüft Prüfsumme und Signatur,
tauscht sich aus und startet neu. Voraussetzung: Mietshaus liegt im Ordner **Programme** (nicht direkt aus dem
Download-Ordner gestartet). Im Server-Modus kommt die Oberfläche ohnehin vom Server – die Mac-App selbst braucht nur
selten ein Update; ist sie zu alt für den Server, sagt sie das.

**Browser / iPhone:** nichts zu tun, die Oberfläche kommt immer vom Server.

## Checkliste (auf deiner Synology zu prüfen)
- [ ] `https://<synology>.<tailnet>.ts.net` zeigt die Anmeldung, aus dem Heimnetz und über Mobilfunk.
- [ ] Ohne Tailscale ist die Adresse **nicht** erreichbar.
- [ ] Ein Scan in `eingang` erscheint nach spätestens einer Minute im Postfach.
- [ ] Unter `docker/mietshaus/sicherungen` liegt am nächsten Tag eine automatische Sicherung.
- [ ] Hyper Backup sichert `docker/mietshaus`.
- [ ] Auf dem iPhone (Home-Bildschirm) kommt „Test senden“ als Mitteilung an.
- [ ] Anmeldung mit Passkey (Face ID) klappt über die Tailscale-Adresse.
- [ ] Der Aufgabenplaner holt nachts das neue Image (Container Manager zeigt danach die neue Version).
- [ ] Das Kalender-Abo (Kalender → Kalender-Abo…) erscheint im iPhone-Kalender, solange Tailscale verbunden ist.
