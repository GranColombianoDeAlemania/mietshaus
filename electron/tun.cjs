// What is to be done in a step, as the one who does it would say it (E-31). The cockpit and the flow itself use the same words.
const TUN = {
  schaden: { angebot: 'Angebot einholen oder Auftrag eintragen', auftrag: 'Auftrag erteilen', erledigt: 'Prüfen, ob die Arbeit fertig ist', rechnung: 'Rechnung zuordnen', bezahlt: 'Rechnung bezahlen', fertig: 'Aufgabe abschließen' },
  schadenWartet: { angebot: 'Angebot', auftrag: 'Auftrag', erledigt: 'Ausführung der Arbeit', rechnung: 'Rechnung', bezahlt: 'Überweisung' },
  schadenSelbst: { geplant: 'Termin festlegen oder gleich erledigen', erledigt: 'Reparatur machen und abhaken' },
  schadenSelbstWartet: { geplant: 'Termin', erledigt: 'Reparatur' },
  nk: { freigabe: 'Abrechnung prüfen und freigeben', briefe: 'Briefe ablegen', zugang: 'Briefe zustellen und Zugang eintragen', einwaende: 'Einwand beantworten' },
  weg: { abrechnung: 'Jahresabrechnung erstellen', einladung: 'Eigentümer einladen', versammlung: 'Versammlung halten', beschluss: 'Beschluss festhalten', buchung: 'Ergebnis buchen', protokoll: 'Protokoll verschicken' },
};
const tun = (art, s) => { const k = s.schluessel ?? s.key; return (s.wer === 'wartet' && TUN[`${art}Wartet`]?.[k]) || TUN[art][k] || null; };
module.exports = { tun };
