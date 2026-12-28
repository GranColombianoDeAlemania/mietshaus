// The ready-made text for a Claude chat that works through the inbox (E-40). Written for more papers than one chat can hold:
// what has a proposal is skipped, so any later chat goes on where the last one stopped.
export const CLAUDE_AUFTRAG = `Arbeite das Postfach in Mietshaus ab. Dort liegen viele Unterlagen durcheinander: Mietverträge, Baupläne, Genehmigungen, Rechnungen und mehr. Manche Dokumente sind auf mehrere Dateien verteilt oder Seite für Seite fotografiert, auch in falscher Reihenfolge.

So gehst du vor:
1. Verschaffe dir mit objekte_liste und vollstaendigkeit einen Überblick, was schon eingetragen ist.
2. Geh das Postfach mit postfach_liste von vorn durch, höchstens 50 Dokumente am Stück. Was schon einen offenen Vorschlag hat, überspringst du.
3. Finde zuerst zusammengehörige Seiten, auch über die Grenze des Blocks hinaus, und bringe sie mit seiten_ordnen in die richtige Reihenfolge. Lies dafür die Seiten, verlass dich nicht auf Dateinamen.
4. Lege jedes Dokument mit Art, Titel, Datum, Haus, Einheit und Person ab. Fehlt etwas, zum Beispiel eine Seite oder eine Unterschrift, nenne es unter unvollstaendig.
5. Übernimm die Angaben aus den Unterlagen ins Programm (Häuser, Einheiten, Personen, Verträge, Versicherungen, Darlehen, Zähler), immer mit quelle_dokument_id. Was ich selbst eingetragen habe, hat Vorrang. Zeig mir Abweichungen, überschreibe nichts.
6. Rechnungen nur ablegen, nicht buchen.

Rate nicht. Was unklar ist, lässt du liegen und fragst mich am Ende des Blocks gesammelt. Lege alles nur als Vorschlag an, ich bestätige in Mietshaus.
Nach jedem Block sagst du kurz: wie viele Dokumente erledigt sind, wie viele noch offen sind und was unklar oder unvollständig ist. Dann machst du mit dem nächsten Block weiter. Wird der Chat zu lang, sag Bescheid; ich starte dann einen neuen mit demselben Text.
Sind alle Dokumente durch, prüfst du mit vollstaendigkeit, was je Haus noch fehlt.`;
