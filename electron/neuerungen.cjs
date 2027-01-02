// What is new in each version, written for the people who use Mietshaus (everyday words, most important first).
// One source for two places: the notification every user gets after an update (server.cjs) and the text of the
// GitHub release (.github/workflows/bauen.yml). Every release adds its entry here; the build refuses a tag without one.
const NEUERUNGEN = [
  {
    version: '0.47.0',
    punkte: [
      'Das Postfach öffnet bei vielen Unterlagen viel schneller, und auch das gesammelte Ablegen geht deutlich zügiger. Andere Seiten müssen nicht mehr darauf warten.',
      'Behoben: Postfach und Archiv zeigten höchstens 300 Unterlagen. Jetzt siehst du alle und die richtige Anzahl; beim Scrollen kommen weitere dazu. „Alle auswählen“ nimmt wirklich alle.',
      'Behoben: Unter „Rechnungen“ fehlten seit Jahresbeginn die offenen Rechnungen aus dem Vorjahr. Offene stehen dort jetzt immer, das Jahr gilt nur noch für die gebuchten.',
      'Buchungen „Ohne Beleg“ für alle Häuser: Bei „Alle Häuser“ gibt es eine gemeinsame Liste, nach Haus sortiert. Am Reiter steht, wie viele Belege fehlen, und passende verknüpfst du auf einmal.',
      'Jago macht Platz: Liegt ein Knopf oder Feld unter ihm, rückt er an den Rand und kommt danach zurück.',
      'Behoben: Im Cockpit gab es mit vielen Hinweisen einen zweiten Rollbalken, der die ganze Seite ins Leere schob.',
      'Behoben: Lag im Postfach eine Rechnung der anderen Welt (Privat oder WEG), fehlte das Angebot, bekannte Rechnungen auf einmal zu buchen.',
    ],
  },
  {
    version: '0.46.0',
    punkte: [
      '„Sichere ablegen…“ im Postfach: Mietshaus sammelt alle Unterlagen, bei denen Art und Haus eindeutig sind, sortiert nach Haus und mit Grund. Du nimmst Häkchen weg, wo etwas nicht stimmt, und legst den Rest mit einem Klick ab. Unsicheres und Duplikate bleiben im Postfach.',
      'Buchungen ohne Beleg: Unter Buchungen zeigt der Reiter „Ohne Beleg“ bezahlte Kosten, zu denen keine Unterlage hinterlegt ist. Passt eine aus Archiv oder Postfach nach Betrag, Datum und Firma, steht sie als Vorschlag dabei, und „Verknüpfen“ hängt sie an. Bei Bankgebühren und Ähnlichem genügt „Kein Beleg nötig“.',
      'Alte Word- und Excel-Dateien (.doc und .xls) liest Mietshaus jetzt direkt. Die schon hochgeladenen werden nach dem Update einmal von selbst gelesen.',
      'Der E-Mail-Versand und weitere Bausteine sind auf dem neuesten Stand.',
    ],
  },
  {
    version: '0.45.0',
    punkte: [
      'Betrag, Datum, Fälligkeit und Rechnungsnummer werden viel öfter richtig eingesetzt: Mietshaus achtet darauf, was neben einer Zahl steht. Bei einer Abrechnung nimmt es die Nachzahlung statt der Gesamtkosten, bei Skonto die Frist ohne Abzug, und „14 Tage netto“ rechnet es in ein Datum um.',
      'Mietshaus lernt aus deinen Korrekturen: Änderst du Betrag, Datum, Fälligkeit oder Nummer und legst die Unterlage ab, sucht es beim nächsten Brief dieses Absenders an derselben Stelle. Das steht dann am Feld.',
      '„Alles neu lesen“ im Postfach und im Archiv: Mietshaus liest alle Unterlagen noch einmal mit der neuen Erkennung, im Hintergrund. Im Postfach frischt es auf, was es selbst eingetragen hatte. Bei abgelegten zeigt es dir, was fehlt oder anders gelesen wurde, und du entscheidest. Was du selbst eingetragen hast, bleibt.',
      'Excel-Dateien: Beträge werden jetzt mit Cent und Euro gelesen und richtig eingesetzt.',
      'Mehr Hinweise „Bitte prüfen“: wenn Netto und Steuer einen anderen Betrag ergeben, wenn ein Absender eine andere IBAN als bisher nennt, wenn die Prüfziffer einer IBAN nicht stimmt, bei einem Datum in der Zukunft und bei einem Guthaben.',
      'Steht auf einer Unterlage eine Versicherungs-, Darlehens- oder Zählernummer, die du bei einem Haus eingetragen hast, schlägt Mietshaus dieses Haus vor.',
      'Behoben: „Neu lesen“ hat im Postfach Betrag, Rechnungsnummer, IBAN und Steuer nicht aufgefrischt. Jetzt werden auch sie neu gelesen. Was du selbst eingetragen hast, bleibt.',
      'Behoben: Wurde eine Unterlage endgültig gelöscht, während Mietshaus sie noch las, konnte ihr Text bei der nächsten hochgeladenen Unterlage landen.',
    ],
  },
  {
    version: '0.44.0',
    punkte: [
      'Scans und Fotos werden deutlich besser gelesen, vor allem blasse Kopien und schiefe Handyfotos: Zwei Erkennungen lesen jede Seite und prüfen sich gegenseitig. Wo sie verschiedene Ziffern sehen, steht am Feld „Bitte prüfen“. Auf dem NAS braucht das mindestens 2 GB Arbeitsspeicher (mem_limit); ob es läuft, zeigt die Statusseite unter „Texterkennung“.',
      'Falsch Abgelegtes finden: Im Archiv vergleicht „Ablage prüfen“ alle Unterlagen miteinander und zeigt, was nach einem anderen Haus aussieht, mit Grund. Du entscheidest je Zeile: „Verschieben“ oder „Stimmt so“.',
      'Sprechende Titel: Aus „Scan_0047“ wird zum Beispiel „Rechnung Kesselbau Nord GmbH, 14.03.2025“. Was schon im Postfach oder Archiv liegt, bekommt den Titel als Vorschlag zum Anklicken. Selbst geschriebene Titel bleiben.',
      'Im Postfach steht am Knopf „Ablegen und weiter“ jetzt, als welche Art und in welches Haus abgelegt wird. Der Knopf bleibt beim Scrollen sichtbar.',
      'Breite Tabellen am Computer: Die erste Spalte bleibt beim seitlichen Schieben stehen.',
    ],
  },
  {
    version: '0.43.2',
    punkte: [
      'Mietshaus lernt aus deinen Ablagen: Neue Unterlagen werden mit allen schon abgelegten verglichen. Daraus schlägt es Art und Haus vor und nennt den Grund. Ist es unsicher, bleibt das Feld offen.',
      'Deine eigene Anschrift auf einem Brief gilt nicht mehr als das Haus, um das es geht. Vertrags-, Zähler- und Aktennummern führen dagegen zum richtigen Haus.',
      'Das Postfach erkennt, ob eine Unterlage zu einem offenen Vorgang oder Projekt gehört, nennt den Grund und bietet „Zuordnen“ an. Bei Zählerablesung, Versicherung, Mietvertrag, Übergabe und Darlehen führt ein Knopf zur passenden Seite.',
      'Behoben: Wer im Postfach einen Vorgang anlegte und das Schreiben danach ablegte, verlor die Verknüpfung zwischen beiden. Früher abgelegte Schreiben bitte bei Bedarf von Hand zuordnen.',
      'Schiefe, dunkle und quer aufgenommene Fotos von Unterlagen werden viel besser gelesen. Das Original bleibt unverändert.',
      'Unter „Status“ zeigt „Einordnung prüfen“, wie gut Art und Haus bei deinen letzten Ablagen getroffen worden wären.',
      'PDFs mit versteckter Schrift, deren Text bisher nur aus wirren Zeichen bestand, werden jetzt richtig gelesen.',
      'Auch schon abgelegte Scans mit früher weißen Seiten liest Mietshaus nach dem Update einmal neu. Ergänzt wird nur der Text für die Suche, deine Angaben bleiben unverändert.',
      'Viele Unterlagen auf einmal hochladen geht schneller: Der Server liest bis zu vier Dokumente oder Seiten gleichzeitig, wenn Prozessor und freigegebener Speicher reichen.',
    ],
  },
  {
    version: '0.43.1',
    punkte: [
      'Vorschläge mit dem Original vergleichen: Links steht die Unterlage, rechts stehen die Werte mit ihrer Seite. Ein Klick auf einen Wert zeigt, wo er steht. Was nicht gefunden wurde, sagt Mietshaus dazu.',
      'Gescannte PDFs, deren Seiten bisher weiß blieben, werden angezeigt und gelesen.',
      'Word-, Excel- und LibreOffice-Dateien werden gelesen und lassen sich durchsuchen. Alte Dateien (.doc, .xls) bitte vorher als PDF speichern.',
      'Nach dem Update liest Mietshaus solche Unterlagen im Postfach einmal von selbst neu. Was du eingetragen hast, bleibt.',
      'Unter „Objekte“ steht jetzt, was Mietobjekt, WEG und Miet/WEG gemischt bedeuten.',
    ],
  },
  {
    version: '0.43.0',
    punkte: [
      'Claude räumt das Postfach auf: Claude setzt verstreute Seiten und Fotos in der richtigen Reihenfolge zusammen, legt Unterlagen ab und trägt Häuser, Verträge, Versicherungen, Darlehen und Zähler ein. Alles ist zuerst nur ein Vorschlag, den du bestätigst.',
      'Vorschläge von Claude: Die Unterlage ist immer dabei, du kannst filtern, suchen und mehrere auf einmal übernehmen. Was du selbst eingetragen hast, bleibt stehen, Abweichungen hakst du einzeln an.',
      '„Was noch fehlt“: Zeigt für jedes Haus fehlende Angaben und Unterlagen und unvollständige Dokumente. Du findest es bei den Vorschlägen von Claude.',
      'Einmal eingeben, überall auswählen: IBAN, Bank, Namen, Anschriften, Firmen und mehr schlägt Mietshaus beim Tippen vor. Zur IBAN kommen Bank und BIC gleich mit, soweit bekannt.',
      'Formulare sagen, was fehlt, wenn sich etwas nicht speichern lässt. Ein getippter, aber nicht ausgewählter Mieter verschwindet nicht mehr ohne Hinweis.',
      'Wohnungsgeberbestätigung: Eigener Knopf oben auf der Seite des Mietverhältnisses.',
    ],
  },
  {
    version: '0.42.1',
    punkte: [
      'Unterlagen: Mietverträge und andere Verträge werden deutlich zuverlässiger gelesen. Unsichere Werte stehen nicht mehr im Feld, sondern als „Vorschlag“ zum Antippen.',
      'Hochladen: Mehrere Dateien auf einmal und ganze Ordner mit Unterordnern gehen jetzt, mit Fortschritt. Eine unlesbare Datei hält die anderen nicht mehr auf.',
      'Wartende Änderungen: Hängt etwas auf deinem Gerät fest, tippe oben rechts auf den runden Punkt. Jeder Eintrag lässt sich noch einmal senden oder verwerfen.',
      'Original neben dem Formular: Es springt nicht mehr, wenn du mit der Maus über die Felder fährst. Ein Klick ins Feld führt zur Stelle.',
      'Verbindung: Der Server antwortet auch, während er Dokumente liest.',
      'Postfach: Bei neuen Verträgen trägt Mietshaus keine geratenen Beträge und Absender mehr ein.',
    ],
  },
  {
    version: '0.42.0',
    punkte: [
      'Neues Haus, neue Einheiten: Ein Assistent führt in wenigen Schritten durch Anschrift, Einheiten, Mieter und Anfangsstände. Alle Wohnungen stehen in einer Tabelle, Zeilen lassen sich kopieren.',
      'Unterlagen: Der Assistent liest Angaben aus Mietvertrag, Kaufvertrag, Versicherung, Darlehen und WEG-Unterlagen im Postfach. Das Original steht daneben, übernommen wird nur, was du bestätigst.',
      'Bestehendes Haus übernehmen: Du trägst Kontostand, Rückstände, Kautionen und Zählerstände zu einem Stichtag ein. Liegen alle Zahlungen eines Mieters vor, bucht Mietshaus auf Wunsch ab Vertragsbeginn.',
      '„Fehlt noch“: Bei Häusern aus dem Assistenten zeigt der Steckbrief, welche Angaben fehlen und wofür sie gebraucht werden. Auf Wunsch werden daraus Aufgaben mit Termin.',
      'Sicherung: Die Kopie, die vor einer Wiederherstellung entsteht, wird nie mehr überschrieben.',
    ],
  },
  {
    version: '0.41.0',
    punkte: [
      'Handy: Die App öffnet mit „Heute“: vier große Knöpfe für Foto, Aufgabe, Zähler und Übergabe, darunter nur, was heute fällig oder überfällig ist. Alles andere steht hinter „Mehr anzeigen“.',
      'Handy: Unten stehen jetzt Heute, Aufgaben, Foto, Häuser und Mehr. Postfach und Mitteilungen findest du auf „Heute“, Jago oben links.',
      'Handy: Listen zeigen kurze Zeilen mit Name und einem Wert. Ein Tipp klappt alles Weitere auf, nichts muss mehr seitlich geschoben werden.',
      'Handy: Dokumente öffnen in Mietshaus mit „Zurück“ und „Teilen“. Übergabeprotokolle werden auch dort als PDF mit Fotos abgelegt.',
      'Alle Häuser: Jede Seite aus dem Menü zeigt zuerst alle Häuser. Gefiltert wird erst, wenn du oben ein Haus auswählst.',
      'Übergaben: Ein Protokoll lässt sich löschen oder wieder öffnen und ändern. Beim Ändern muss neu unterschrieben werden, das alte PDF bleibt im Archiv.',
      'Reparaturen: Im Mietshaus startet eine Reparatur als „Wir machen es selbst“ mit gemeldet, geplant und erledigt, dazu Arbeitszeit und Fotos vorher und nachher. In der WEG bleibt der Weg über eine Firma; umschalten geht mit einem Klick.',
    ],
  },
  {
    version: '0.40.1',
    punkte: [
      'Sicherheit: Der Server enthält die neuesten Korrekturen für das System, auf dem er läuft. An der Bedienung ändert sich nichts.',
    ],
  },
  {
    version: '0.40.0',
    punkte: [
      'Abläufe: Vor jedem Schritt steht, wer dran ist: du im Programm, du außerhalb, Mietshaus oder jemand anders. Darunter steht der nächste Schritt mit Frist.',
      'Cockpit: Laufende Abläufe stehen in drei Gruppen: „Für dich“, „Wartet auf andere“ und „Von Mietshaus erledigt“.',
      'Kontoauszug: Dateien von DKB, ING, Deutscher Bank, Sparkasse, Volksbank und N26 werden besser gelesen, ebenso Rücklastschriften, Sammelbuchungen und ZIP-Dateien.',
      'Übergabeprotokoll: Es speichert sich laufend selbst, eine Unterschrift sofort. Am Handy bleibt die Unterschrift auch beim Drehen und bei einer Unterbrechung erhalten.',
      'Kaution: Sind Ansprüche wegen Schäden verjährt, sagt die App, dass du gegen eine Barkaution oft noch aufrechnen kannst.',
      'Schadensakte: Ein Hinweis sagt, wie du die Erstattung der Versicherung für die Steuer buchst.',
      'Prüfbericht: Er findet Zahlungen, die von Hand und noch einmal über den Kontoauszug gebucht wurden. Eine davon stornierst du mit einem Klick und einer Rückfrage.',
      'Sicherheit: Der Prüfbericht zeigt nur noch Punkte aus der Welt, in der du gerade bist, also Privat oder WEG.',
      'E-Mail: Fehlermeldungen sagen auf Deutsch, was zu tun ist. Lehnt der Mailserver einen Empfänger ab, wird er genannt.',
      'Mac-App: Fotos und Nachweise bei Zählern, Inventar, Pflichten und Begehungen lassen sich wieder öffnen. Geöffnete Dokumente heißen nach ihrem Titel.',
    ],
  },
  {
    version: '0.39.0',
    punkte: [
      'Sicherheit: Wer nur für Privat oder nur für WEG freigegeben ist, kommt jetzt auch auf Umwegen nicht mehr an Daten der anderen Welt.',
      'Postfach: Die App erkennt Kündigung, Mängelanzeige, Widerspruch, Anwaltspost und mehr, nennt die Frist und schlägt die nächsten Schritte vor. Das Original steht daneben und lässt sich vergrößern.',
      'Kontoauszug: Ein Auszug reicht für mehrere Miethäuser, und je Mieter sind weitere Zahler möglich. Von Hand gebuchte Rechnungen werden bestätigt statt doppelt gebucht.',
      'Mahnungen: Ein Lauf geht über alle Häuser, jedes Schreiben liegt danach beim Mieter. Die Mahngebühren stellst du unter Einstellungen ein.',
      'Mieterwechsel: Eine Schrittliste mit Fristen hakt sich selbst ab. Durch die Kautionsabrechnung führt ein Fenster bis zur Überweisungsdatei.',
      'Reparaturen: Die Aufgabe zeigt den Weg von der Meldung über Angebot, Auftrag und Rechnung bis zur Zahlung, mit vorausgefüllten Schreiben.',
      'Betriebskosten: Gebucht wird erst mit der Freigabe. Danach hältst du fest, wann die Abrechnung bei wem ankam, korrigierst sie in einem Schritt und gibst Belege als Mappe aus.',
      'WEG: Eine Leiste zeigt, wo das Jahr steht. Abrechnung und Wirtschaftsplan kommen mit fertigem Beschlussvorschlag auf die Tagesordnung oder in einen Umlaufbeschluss.',
      'WEG: Abrechnungsspitzen und neues Hausgeld lassen sich erst buchen, wenn der Beschluss eingetragen ist. Jeder Eigentümer bekommt seine Unterlagen als ein PDF.',
      'WEG-Versammlung: Ist die Anwesenheit erfasst, stimmen nur Anwesende und Vertretene ab. Stimmverbote stehen im Protokoll, und Online-Versammlungen verlangen nicht mehr für jeden Punkt drei Viertel.',
    ],
  },
  {
    version: '0.38.0',
    punkte: [
      'Offene Posten zeigen, wann ein Rückstand frühestens verjährt. Ab Oktober warnt die Übersicht vor allem, was am Jahresende verjährt.',
      'Nach einem Auszug erinnert die App an die Sechs-Monats-Frist für Schäden an der Wohnung, auch direkt bei der Kaution.',
      'Projekte: Angebote stehen nebeneinander, mit Abstand zum günstigsten. „Annehmen“ macht daraus den Auftrag, der Vergleich lässt sich als PDF ausgeben.',
      'Alle Seiten passen jetzt in die Breite des Handys.',
      'Projekte: Der Strich für das Budget im Balken war ein großes Rechteck und ist wieder ein Strich.',
      'Das Gebäudeenergiegesetz heißt seit Juli 2026 Gebäudemodernisierungsgesetz; die App nennt den neuen Namen.',
    ],
  },
  {
    version: '0.37.0',
    punkte: [
      'Passwort vergessen? Ein kurzer Code vom Verwalter oder ein eigener Notfallcode genügt, um wieder hineinzukommen.',
      'Neue Benutzer lädst du in einem Schritt ein; danach führen „Erste Schritte“ durch die App.',
      'Briefe: 49 Vorlagen in Gruppen, fehlende Angaben füllst du direkt in Feldern aus.',
      'Buchungen: 39 fertige Vorlagen und eigene, ganz ohne KI. Die Liste „Zu prüfen“ zeigt, was noch jemand kontrollieren soll.',
      'Neuer Stil „Kaffee Mosaik“ zur Wahl unter Einstellungen → Darstellung. Ohne Umstellen bleibt alles wie gewohnt.',
      'Neue Passwörter brauchen mindestens 12 Zeichen. Bestehende gelten weiter.',
      'Briefe am Handy: Die Empfänger stehen jetzt unter dem Brief statt außerhalb des Bildes.',
    ],
  },
  {
    version: '0.36.2',
    punkte: [
      'Ungültige Beträge und Daten, zum Beispiel der 31.02., werden beim Speichern abgelehnt und verständlich erklärt.',
      'Dokumente mit sehr langen oder ungewöhnlichen Dateinamen lassen sich jetzt hochladen.',
      'Änderungsprotokoll: Einträge zu gelöschten Datensätzen führen nicht mehr zu einem falschen neuen Datensatz.',
      'Die technischen Grundlagen der App sind auf dem neuesten Stand.',
    ],
  },
  {
    version: '0.36.1',
    punkte: [
      'Benutzer: „Passwort-Link“ kopiert den Link jetzt sofort und zeigt ihn direkt bei der Person an.',
      'Benutzer: Rolle und Bereiche öffnen sich direkt unter der gewählten Person. Beim Wechsel zu einer anderen Person werden keine Haken der vorherigen mehr übernommen.',
      'Die Benutzerliste passt jetzt auch in schmale Fenster und aufs Handy.',
      'Beim Kopieren des Kalender-Abo-Links sagt die App, wenn es nicht geklappt hat.',
      'Aktualisierte Bausteine im Hintergrund.',
    ],
  },
  {
    version: '0.36.0',
    punkte: [
      'Aufgaben: Wer eine Aufgabe auf „Wartet“ stellt, wählt, worauf sie wartet. Die Karte zeigt, seit wie vielen Tagen.',
      'Über dem Aufgaben-Board stehen die durchschnittliche Erledigungszeit und die älteste offene Aufgabe, dazu Wochenziel und Serie (abschaltbar unter Einstellungen → Darstellung).',
      'Etwas größere, einheitlichere Schrift.',
      'Objekt: Verwalterbestellung mit Beginn und Ende; der Prüfbericht warnt vor dem Ablauf.',
      'Betriebskosten-Prüfung: meldet einen Mieterwechsel ohne Zwischenablesung.',
      'Zähler, Extras und Bankeinträge werden erst nach einer Rückfrage gelöscht.',
      'Nach dem Buchen des Kontoauszugs geht es direkt weiter zu offenen Posten und Mahnungen.',
      'Listen und Tabellen lassen sich mit der Tastatur bedienen; Seitennamen und Überschriften passen jetzt zusammen.',
      'Fehler beim Speichern werden auf Deutsch erklärt; Hinweise und Prüfbericht laden schneller.',
    ],
  },
];

const { vergleichen } = require('./version.cjs');
const GRENZE = 500; // length of a notification text (mitteilungen.cjs)

// The notification after an update from `vorher` to `jetzt`: the points of every version in between, newest first,
// as many whole points as fit. null when no entry covers the update (then the old general notice is used).
function neuerungenMitteilung(vorher, jetzt, liste = NEUERUNGEN) {
  const neu = liste.filter((e) => vergleichen(e.version, vorher) > 0 && vergleichen(e.version, jetzt) <= 0)
    .sort((a, b) => vergleichen(b.version, a.version));
  if (!neu.length) return null;
  const punkte = neu.flatMap((e) => e.punkte);
  const mehr = '… und mehr unter Einstellungen → Status → „Was ist neu?“';
  const zeilen = [];
  for (const p of punkte) {
    const kandidat = [...zeilen, `• ${p}`];
    const rest = punkte.length > kandidat.length ? [mehr] : [];
    if ([...kandidat, ...rest].join('\n').length > GRENZE) break;
    zeilen.push(`• ${p}`);
  }
  if (zeilen.length < punkte.length) zeilen.push(mehr);
  return { titel: `Neu in Mietshaus ${jetzt}`, text: zeilen.join('\n') };
}

// The text of the GitHub release for one version (Markdown), or null when it has no entry.
function releaseNotizen(version, liste = NEUERUNGEN) {
  const e = liste.find((x) => x.version === String(version).replace(/^v/, ''));
  return e ? `## Neu in Mietshaus ${e.version}\n\n${e.punkte.map((p) => `- ${p}`).join('\n')}\n` : null;
}

module.exports = { NEUERUNGEN, neuerungenMitteilung, releaseNotizen };

// In the release workflow: `node electron/neuerungen.cjs v1.2.3` prints the notes, and fails when there are none.
if (require.main === module) {
  const text = releaseNotizen(process.argv[2] ?? '');
  if (!text) { console.error(`Keine Neuerungen für ${process.argv[2]} in electron/neuerungen.cjs.`); process.exit(1); }
  process.stdout.write(text);
}
