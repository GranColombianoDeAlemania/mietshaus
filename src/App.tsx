import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { call, OBJEKT_ART, type Modus, type Row } from './api';
import { useLoad } from './useLoad';
import { Auswahl, Fehlergrenze } from './ui';
import { Ampel } from './Ampel';
import { Glocke } from './Glocke';
import { Bild, MODUS_SYMBOL, SEITEN_SYMBOL } from './Symbol';
import { MailHost } from './Mail';
import { desktopMitteilungen } from './mitteilungen';
import { Suche, type Befehl } from './Suche';
import { Jago, jagoOeffnen } from './Jago';
import { seiteMerken } from './diagnose';
import { Vorschaukarte } from './Vorschaukarte';
import { frage, FrageHost } from './frage';
import { DokAnsichtHost } from './DokAnsicht';
import { SeitenHost } from './Seiten';
import { kontextmenue, zielZuordnung } from './kontext';
import { aktionSetzen } from './aktion';
import { anzeige } from './anzeige';
import { STILE } from './stile';
import { weltSetzen, WELT_NAME, type Welt } from './welt';
import { seiteErlaubt, sichtbareBereiche } from './rollen';
import { EINSTELLUNGS_ZIELE, einstellungGruppeOeffnen } from './einstellungsziele';
import { HANDY_BREITE, HANDY_KERN, NUR_LESEN_HANDY, NurLesen, useSchmal } from './handy';
import { useKurzzeilen } from './kurzzeilen';
import { DETAILSEITEN, NaviContext, zielAusKey, type Ort, type PfadTeil, type Ziel } from './navi';
import * as I from 'lucide-react';
import { schreiben } from './speicher';
import { ausAblage } from './dateien';
import { Fortschritt } from './Hochladen';

// Pages load when first opened (one chunk per view file); the most used ones are fetched in the background after start.
const ansicht = <M,>(laden: () => Promise<M>, name: keyof M) => lazy(() => laden().then((m) => ({ default: m[name] as unknown as ComponentType<any> })));
const vUebersicht = () => import('./views/Uebersicht');
const Uebersicht = ansicht(vUebersicht, 'Uebersicht');
const vObjekte = () => import('./views/Objekte');
const Objekte = ansicht(vObjekte, 'Objekte');
const vEinheiten = () => import('./views/Einheiten');
const Einheiten = ansicht(vEinheiten, 'Einheiten');
const vVertraege = () => import('./views/Vertraege');
const Vertraege = ansicht(vVertraege, 'Vertraege');
const vSchluessel = () => import('./views/Schluessel');
const Schluessel = ansicht(vSchluessel, 'Schluessel');
const vPersonen = () => import('./views/Personen');
const Personen = ansicht(vPersonen, 'Personen');
const vZaehler = () => import('./views/Zaehler');
const Zaehler = ansicht(vZaehler, 'Zaehler');
const vKonten = () => import('./views/Konten');
const Konten = ansicht(vKonten, 'Konten');
const vBuchen = () => import('./views/Buchen');
const Buchen = ansicht(vBuchen, 'Buchen');
const BuchenAlle = ansicht(vBuchen, 'BuchenAlle');
const vSollstellung = () => import('./views/Sollstellung');
const Sollstellung = ansicht(vSollstellung, 'Sollstellung');
const vOffenePosten = () => import('./views/OffenePosten');
const OffenePosten = ansicht(vOffenePosten, 'OffenePosten');
const vBank = () => import('./views/Bank');
const Bank = ansicht(vBank, 'Bank');
const vEinstellungen = () => import('./views/Einstellungen');
const Einstellungen = ansicht(vEinstellungen, 'Einstellungen');
const vNkAbrechnung = () => import('./views/NkAbrechnung');
const NkAbrechnung = ansicht(vNkAbrechnung, 'NkAbrechnung');
const vWegAbrechnung = () => import('./views/WegAbrechnung');
const WegAbrechnung = ansicht(vWegAbrechnung, 'WegAbrechnung');
const vWirtschaftsplan = () => import('./views/Wirtschaftsplan');
const Wirtschaftsplan = ansicht(vWirtschaftsplan, 'Wirtschaftsplan');
const vRuecklagen = () => import('./views/Ruecklagen');
const Ruecklagen = ansicht(vRuecklagen, 'Ruecklagen');
const vMieteExtras = () => import('./views/MieteExtras');
const Kautionen = ansicht(vMieteExtras, 'Kautionen');
const Mietanpassung = ansicht(vMieteExtras, 'Mietanpassung');
const Schluesselverwaltung = ansicht(vMieteExtras, 'Schluesselverwaltung');
const Versicherungen = ansicht(vMieteExtras, 'Versicherungen');
const vDauerausgaben = () => import('./views/Dauerausgaben');
const Dauerausgaben = ansicht(vDauerausgaben, 'Dauerausgaben');
const vPflichten = () => import('./views/Pflichten');
const vInventar = () => import('./views/Inventar');
const vBegehung = () => import('./views/Begehung');
const vEinkauf = () => import('./views/Einkauf');
const ProjektEinkauf = ansicht(vEinkauf, 'ProjektEinkauf');
const Begehungen = ansicht(vBegehung, 'Begehungen');
const Inventar = ansicht(vInventar, 'Inventar');
const Pflichten = ansicht(vPflichten, 'Pflichten');
const vWegExtras = () => import('./views/WegExtras');
const Beschluesse = ansicht(vWegExtras, 'Beschluesse');
const Kontakte = ansicht(vWegExtras, 'Kontakte');
const Versammlungen = ansicht(vWegExtras, 'Versammlungen');
const vKommunikation = () => import('./views/Kommunikation');
const Briefe = ansicht(vKommunikation, 'Briefe');
const Vorgaenge = ansicht(vKommunikation, 'Vorgaenge');
const vKalender = () => import('./views/Kalender');
const Kalender = ansicht(vKalender, 'Kalender');
const vArchiv = () => import('./views/Archiv');
const Archiv = ansicht(vArchiv, 'Archiv');
const DokumentDialog = ansicht(vArchiv, 'DokumentDialog');
const Postfach = ansicht(vArchiv, 'Postfach');
const Rechnungen = ansicht(vArchiv, 'Rechnungen');
const vExport = () => import('./views/Export');
const Export = ansicht(vExport, 'Export');
const vProtokoll = () => import('./views/Protokoll');
const Protokoll = ansicht(vProtokoll, 'Protokoll');
const vVorschlaege = () => import('./views/Vorschlaege');
const Vorschlaege = ansicht(vVorschlaege, 'Vorschlaege');
const vRueckmeldungen = () => import('./views/Rueckmeldungen');
const Rueckmeldungen = ansicht(vRueckmeldungen, 'Rueckmeldungen');
const vStatus = () => import('./views/Status');
const Status = ansicht(vStatus, 'Status');
const vUebergabe = () => import('./views/Uebergabe');
const Uebergaben = ansicht(vUebergabe, 'Uebergaben');
const vVermietung = () => import('./views/Vermietung');
const Vermietung = ansicht(vVermietung, 'Vermietung');
const vAuswertungen = () => import('./views/Auswertungen');
const Auswertungen = ansicht(vAuswertungen, 'Auswertungen');
const vAnlegen = () => import('./views/Anlegen');
const Anlegen = ansicht(vAnlegen, 'Anlegen');
const vSteckbrief = () => import('./views/Steckbrief');
const Darlehen = ansicht(vSteckbrief, 'Darlehen');
const Steckbrief = ansicht(vSteckbrief, 'Steckbrief');
const vAkten = () => import('./views/Akten');
const EinheitSeite = ansicht(vAkten, 'EinheitSeite');
const KontoSeite = ansicht(vAkten, 'KontoSeite');
const PersonSeite = ansicht(vAkten, 'PersonSeite');
const VertragSeite = ansicht(vAkten, 'VertragSeite');
const vProjekte = () => import('./views/Projekte');
const ProjektCockpit = ansicht(vProjekte, 'ProjektCockpit');
const ProjektDokumente = ansicht(vProjekte, 'ProjektDokumente');
const ProjektKosten = ansicht(vProjekte, 'ProjektKosten');
const ProjektListe = ansicht(vProjekte, 'ProjektListe');
const ProjektZeitplan = ansicht(vProjekte, 'ProjektZeitplan');
const vPruefbericht = () => import('./views/Pruefbericht');
const Pruefbericht = ansicht(vPruefbericht, 'Pruefbericht');
const vFinanzen = () => import('./views/Finanzen');
const FinCockpit = ansicht(vFinanzen, 'FinCockpit');
const FinBuchungen = ansicht(vFinanzen, 'FinBuchungen');
const FinBudget = ansicht(vFinanzen, 'FinBudget');
const FinDauer = ansicht(vFinanzen, 'FinDauer');
const FinAuswertung = ansicht(vFinanzen, 'FinAuswertung');
const FinStammdaten = ansicht(vFinanzen, 'FinStammdaten');
const FinVermoegen = ansicht(vFinanzen, 'FinVermoegen');
const vAufgaben = () => import('./views/Aufgaben');
const Aufgaben = ansicht(vAufgaben, 'Aufgaben');
const vorladen = () => { for (const l of [vArchiv, vUebersicht, vKommunikation, vKalender, vAufgaben]) l().catch(() => {}); };
// All other pages a little later: then the service worker keeps every part, and each page opens without a connection too.
const ALLE_SEITEN = [vObjekte, vAnlegen, vEinheiten, vVertraege, vSchluessel, vPersonen, vZaehler, vKonten, vBuchen, vSollstellung, vOffenePosten, vBank, vEinstellungen,
  vNkAbrechnung, vWegAbrechnung, vWirtschaftsplan, vRuecklagen, vMieteExtras, vPflichten, vInventar, vBegehung, vEinkauf, vWegExtras, vExport, vProtokoll, vVorschlaege,
  vStatus, vUebergabe, vVermietung, vAuswertungen, vSteckbrief, vAkten, vProjekte, vPruefbericht];
const allesVorladen = () => { for (const l of ALLE_SEITEN) l().catch(() => {}); };

// One icon per page; unknown ids fall back to a neutral dot.
const ICON: Record<string, I.LucideIcon> = {
  uebersicht: I.Gauge, pcockpit: I.Gauge, aufgaben: I.SquareKanban, projekte: I.FolderKanban, zeitplan: I.CalendarRange, pkosten: I.HandCoins, pdok: I.Image, einkauf: I.ShoppingCart,
  objekte: I.Building2, steckbrief: I.House, anlegen: I.Building2, einheiten: I.LayoutGrid, vertraege: I.Users, zaehler: I.Gauge, schluessel: I.Scale, personen: I.Contact,
  postfach: I.Inbox, vorschlaege: I.Sparkles, archiv: I.Archive, rechnungen: I.Receipt,
  buchen: I.BookOpen, konten: I.Landmark, soll: I.Repeat, op: I.BadgeEuro, bank: I.Wallet, darlehen: I.PiggyBank, dauerausgaben: I.Repeat,
  nk: I.Calculator, wegabr: I.Calculator, wipl: I.ClipboardList, ruecklagen: I.PiggyBank, auswertung: I.ChartColumn,
  kaution: I.Shield, anpassung: I.TrendingUp, vermietung: I.UserPlus, uebergabe: I.ClipboardCheck, versammlungen: I.Gavel, beschluesse: I.ScrollText,
  kontakte: I.Phone, schluesselv: I.KeyRound, versicherungen: I.Umbrella, pflichten: I.ClipboardCheck, inventar: I.WashingMachine, begehungen: I.SearchCheck,
  briefe: I.Mail, vorgaenge: I.ListChecks, termine: I.CalendarDays, kalender: I.CalendarDays,
  fcockpit: I.Gauge, fbuchungen: I.ArrowLeftRight, fbudget: I.Target, fdauer: I.Repeat, fauswertung: I.ChartColumn, fvermoegen: I.TrendingUp, fstamm: I.Landmark,
  pruefung: I.ShieldCheck, status: I.Activity, protokoll: I.History, export: I.Download, einstellungen: I.Settings,
};

type Ctx = { modus: Modus; objekt: Row; objekte: Row[]; ladeObjekte: () => void; oeffne: (seite: string, objektId?: number) => void };
type Seite = {
  id: string;
  label: string | ((m: Modus) => string);
  gruppe: string;
  objekt?: boolean; // shows one house or project; without one chosen: every house, one below the other
  alleHaeuser?: (c: Ctx) => ReactNode; // its own list over all houses instead
  modi?: Modus[]; // default: rental and WEG mode
  alle?: boolean; // shown in every mode, including projects
  imMenue?: false; // reached from another page only (the profile from the list of houses)
  render: (c: Ctx) => ReactNode;
};

const SEITEN: Seite[] = [
  { id: 'postfach', label: 'Postfach', gruppe: 'Dokumente', alle: true, render: () => <Postfach /> },
  { id: 'vorschlaege', label: 'Vorschläge von Claude', gruppe: 'Dokumente', alle: true, render: () => <Vorschlaege /> },
  { id: 'archiv', label: 'Archiv & Suche', gruppe: 'Dokumente', alle: true, render: (c) => <Archiv objekte={c.modus === 'projekt' ? [] : c.objekte} /> },
  { id: 'rechnungen', label: 'Rechnungen', gruppe: 'Dokumente', alle: true, render: (c) => <Rechnungen objekte={c.modus === 'projekt' ? [] : c.objekte} /> },
  // Private finances: per user, without a house (src/views/Finanzen.tsx).
  { id: 'fcockpit', label: 'Cockpit', gruppe: 'Start', modi: ['finanz'], render: (c) => <FinCockpit oeffne={c.oeffne} /> },
  { id: 'fbuchungen', label: 'Buchungen', gruppe: 'Finanzen', modi: ['finanz'], render: () => <FinBuchungen /> },
  { id: 'fbudget', label: 'Budgets', gruppe: 'Finanzen', modi: ['finanz'], render: () => <FinBudget /> },
  { id: 'fdauer', label: 'Verträge', gruppe: 'Finanzen', modi: ['finanz'], render: () => <FinDauer /> },
  { id: 'fauswertung', label: 'Auswertung', gruppe: 'Finanzen', modi: ['finanz'], render: () => <FinAuswertung /> },
  { id: 'fvermoegen', label: 'Depot & Kredite', gruppe: 'Finanzen', modi: ['finanz'], render: () => <FinVermoegen /> },
  { id: 'fstamm', label: 'Konten & Kategorien', gruppe: 'Finanzen', modi: ['finanz'], render: () => <FinStammdaten /> },
  { id: 'pcockpit', label: 'Cockpit', gruppe: 'Start', modi: ['projekt'], render: (c) => <ProjektCockpit oeffne={c.oeffne} /> },
  { id: 'projekte', label: 'Alle Projekte', gruppe: 'Projekte', modi: ['projekt'], render: (c) => <ProjektListe reload={c.ladeObjekte} oeffne={c.oeffne} /> },
  { id: 'zeitplan', label: 'Zeitplan', gruppe: 'Projekte', objekt: true, modi: ['projekt'], render: (c) => <ProjektZeitplan key={c.objekt.id} projekt={c.objekt} /> },
  { id: 'einkauf', label: 'Einkaufen', gruppe: 'Projekte', objekt: true, modi: ['projekt'], render: (c) => <ProjektEinkauf key={c.objekt.id} projekt={c.objekt} /> },
  { id: 'pkosten', label: 'Kosten & Budget', gruppe: 'Projekte', objekt: true, modi: ['projekt'], render: (c) => <ProjektKosten key={c.objekt.id} projekt={c.objekt} /> },
  { id: 'pdok', label: 'Fotos & Dokumente', gruppe: 'Projekte', objekt: true, modi: ['projekt'], render: (c) => <ProjektDokumente key={c.objekt.id} projekt={c.objekt} /> },
  { id: 'uebersicht', label: 'Cockpit', gruppe: 'Start', render: (c) => <Uebersicht modus={c.modus} objekte={c.objekte} oeffne={c.oeffne} /> },
  { id: 'aufgaben', label: 'Aufgaben', gruppe: 'Start', alle: true, render: (c) => <Aufgaben objekte={c.modus === 'projekt' ? [] : c.objekte} /> },
  { id: 'steckbrief', label: 'Steckbrief', gruppe: 'Stammdaten', objekt: true, imMenue: false, render: (c) => <Steckbrief key={c.objekt.id} objekt={c.objekt} oeffne={c.oeffne} modus={c.modus} /> },
  { id: 'objekte', label: 'Objekte', gruppe: 'Stammdaten', render: (c) => <Objekte modus={c.modus} objekte={c.objekte} reload={c.ladeObjekte} onOpen={(id: number) => c.oeffne('steckbrief', id)} onEinheiten={(id: number) => c.oeffne('einheiten', id)} /> },
  { id: 'anlegen', label: 'Haus oder Einheiten anlegen', gruppe: 'Stammdaten', imMenue: false, render: (c) => <Anlegen key={c.modus} modus={c.modus} objekte={c.objekte} reload={c.ladeObjekte} onOpen={(id: number) => c.oeffne('steckbrief', id)} /> },
  { id: 'einheiten', label: 'Einheiten', gruppe: 'Stammdaten', objekt: true, render: (c) => <Einheiten key={c.objekt.id} modus={c.modus} objekt={c.objekt} /> },
  { id: 'vertraege', label: (m) => (m === 'weg' ? 'Eigentümer' : 'Mieter'), gruppe: 'Stammdaten', objekt: true, render: (c) => <Vertraege key={c.objekt.id + c.modus} modus={c.modus} objekt={c.objekt} objekte={c.objekte} /> },
  { id: 'zaehler', label: 'Zähler', gruppe: 'Stammdaten', objekt: true, render: (c) => <Zaehler key={c.objekt.id} objekt={c.objekt} /> },
  { id: 'inventar', label: 'Inventar', gruppe: 'Stammdaten', objekt: true, render: (c) => <Inventar key={c.objekt.id} objekt={c.objekt} /> },
  { id: 'schluessel', label: 'Umlageschlüssel', gruppe: 'Stammdaten', objekt: true, render: (c) => <Schluessel key={c.objekt.id} objekt={c.objekt} /> },
  { id: 'personen', label: 'Adressbuch', gruppe: 'Stammdaten', alle: true, render: () => <Personen /> },
  { id: 'buchen', label: 'Buchungen', gruppe: 'Buchhaltung', objekt: true, render: (c) => <Buchen key={c.objekt.id} objekt={c.objekt} />,
    alleHaeuser: (c) => <BuchenAlle key={`alle${c.modus}`} modus={c.modus} jeHaus={<AlleHaeuser haeuser={c.objekte} seite={(o) => <Buchen key={o.id} objekt={o} imVerbund />} />} /> },
  { id: 'konten', label: 'Konten', gruppe: 'Buchhaltung', objekt: true, render: (c) => <Konten key={c.objekt.id + c.modus} objekt={c.objekt} modus={c.modus} /> },
  { id: 'soll', label: 'Sollstellung', gruppe: 'Buchhaltung', objekt: true, render: (c) => <Sollstellung key={c.objekt.id + c.modus} objekt={c.objekt} modus={c.modus} /> },
  { id: 'op', label: 'Offene Posten', gruppe: 'Buchhaltung', objekt: true, render: (c) => <OffenePosten key={c.objekt.id + c.modus} objekt={c.objekt} modus={c.modus} />,
    alleHaeuser: (c) => <OffenePosten key={`alle${c.modus}`} modus={c.modus} /> },
  { id: 'dauerausgaben', label: 'Wiederkehrende Ausgaben', gruppe: 'Buchhaltung', objekt: true, render: (c) => <Dauerausgaben key={c.objekt.id} objekt={c.objekt} /> },
  { id: 'darlehen', label: 'Darlehen', gruppe: 'Buchhaltung', objekt: true, render: (c) => <Darlehen key={c.objekt.id} objekt={c.objekt} /> },
  { id: 'bank', label: 'Bank & SEPA', gruppe: 'Buchhaltung', objekt: true, render: (c) => <Bank key={c.objekt.id + c.modus} objekt={c.objekt} modus={c.modus} /> },
  { id: 'nk', label: 'Betriebskosten', gruppe: 'Abrechnung', objekt: true, modi: ['miete'], render: (c) => <NkAbrechnung key={c.objekt.id} objekt={c.objekt} /> },
  { id: 'wegabr', label: 'Jahresabrechnung', gruppe: 'Abrechnung', objekt: true, modi: ['weg'], render: (c) => <WegAbrechnung key={c.objekt.id} objekt={c.objekt} /> },
  { id: 'wipl', label: 'Wirtschaftsplan', gruppe: 'Abrechnung', objekt: true, modi: ['weg'], render: (c) => <Wirtschaftsplan key={c.objekt.id} objekt={c.objekt} /> },
  { id: 'ruecklagen', label: 'Erhaltungsrücklage', gruppe: 'Abrechnung', objekt: true, modi: ['weg'], render: (c) => <Ruecklagen key={c.objekt.id} objekt={c.objekt} /> },
  { id: 'auswertung', label: 'Rendite & Steuer', gruppe: 'Abrechnung', objekt: true, modi: ['miete'], render: (c) => <Auswertungen key={c.objekt.id} objekt={c.objekt} /> },
  { id: 'vermietung', label: 'Vermietung', gruppe: 'Verwaltung', objekt: true, modi: ['miete'], render: (c) => <Vermietung key={c.objekt.id} objekt={c.objekt} oeffne={c.oeffne} /> },
  { id: 'uebergabe', label: 'Übergaben', gruppe: 'Verwaltung', objekt: true, modi: ['miete'], render: (c) => <Uebergaben key={c.objekt.id} objekt={c.objekt} /> },
  { id: 'kaution', label: 'Kautionen', gruppe: 'Verwaltung', objekt: true, modi: ['miete'], render: (c) => <Kautionen key={c.objekt.id} objekt={c.objekt} /> },
  { id: 'anpassung', label: 'Mietanpassungen', gruppe: 'Verwaltung', objekt: true, modi: ['miete'], render: (c) => <Mietanpassung key={c.objekt.id} objekt={c.objekt} /> },
  { id: 'versammlungen', label: 'Versammlungen', gruppe: 'Verwaltung', objekt: true, modi: ['weg'], render: (c) => <Versammlungen key={c.objekt.id} objekt={c.objekt} /> },
  { id: 'beschluesse', label: 'Beschluss-Sammlung', gruppe: 'Verwaltung', objekt: true, modi: ['weg'], render: (c) => <Beschluesse key={c.objekt.id} objekt={c.objekt} /> },
  { id: 'kontakte', label: (m) => (m === 'weg' ? 'Beirat & Ansprechpartner' : 'Ansprechpartner'), gruppe: 'Verwaltung', objekt: true, render: (c) => <Kontakte key={c.objekt.id + c.modus} objekt={c.objekt} titel={c.modus === 'weg' ? 'Beirat & Ansprechpartner' : 'Ansprechpartner'} /> },
  { id: 'schluesselv', label: 'Schlüssel', gruppe: 'Verwaltung', objekt: true, render: (c) => <Schluesselverwaltung key={c.objekt.id} objekt={c.objekt} /> },
  { id: 'begehungen', label: 'Begehungen', gruppe: 'Verwaltung', objekt: true, render: (c) => <Begehungen key={c.objekt.id} objekt={c.objekt} /> },
  { id: 'pflichten', label: 'Pflichten am Haus', gruppe: 'Verwaltung', objekt: true, render: (c) => <Pflichten key={c.objekt.id} objekt={c.objekt} /> },
  { id: 'versicherungen', label: 'Versicherungen', gruppe: 'Verwaltung', objekt: true, render: (c) => <Versicherungen key={c.objekt.id} objekt={c.objekt} /> },
  { id: 'briefe', label: 'Briefe', gruppe: 'Kommunikation', objekt: true, render: (c) => <Briefe key={c.objekt.id + c.modus} objekt={c.objekt} modus={c.modus} /> },
  { id: 'vorgaenge', label: 'Vorgänge', gruppe: 'Kommunikation', objekt: true, render: (c) => <Vorgaenge key={c.objekt.id} objekt={c.objekt} /> },
  { id: 'kalender', label: 'Kalender', gruppe: 'Kommunikation', alle: true, render: (c) => <Kalender objekte={c.modus === 'projekt' ? [] : c.objekte} /> },
  { id: 'pruefung', label: 'Prüfbericht', gruppe: 'System', render: (c) => <Pruefbericht modus={c.modus} /> },
  { id: 'status', label: 'Status', gruppe: 'System', alle: true, render: () => <Status /> },
  { id: 'protokoll', label: 'Änderungsprotokoll', gruppe: 'System', alle: true, render: () => <Protokoll /> },
  { id: 'export', label: 'Export & Steuer', gruppe: 'System', objekt: true, render: (c) => <Export key={c.objekt.id} objekt={c.objekt} /> },
  { id: 'rueckmeldungen', label: 'Ideen & Fehler', gruppe: 'System', alle: true, render: () => <Rueckmeldungen /> },
  { id: 'einstellungen', label: 'Einstellungen', gruppe: 'System', alle: true, render: () => <Einstellungen /> },
];

const REIHENFOLGE = ['Start', 'Finanzen', 'Projekte', 'Stammdaten', 'Dokumente', 'Buchhaltung', 'Abrechnung', 'Verwaltung', 'Kommunikation', 'System'];
// Detail pages highlight the list they belong to.
const LISTE_ZU_DETAIL: Record<string, string> = { person: 'personen', einheit: 'einheiten', vertrag: 'vertraege', konto: 'konten' };
// Pages without their own menu entry light up the entry they belong to.
const MENUE_FUER: Record<string, string> = { steckbrief: 'objekte', anlegen: 'objekte' };

const lesen = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };

// Modes without a house: projects and the private finances.
const ohneHaus = (m: Modus) => m === 'projekt' || m === 'finanz';
const startSeite = (m: Modus) => (m === 'projekt' ? 'pcockpit' : m === 'finanz' ? 'fcockpit' : 'uebersicht');
// Two worlds (src/welt.ts): Privat with the rented houses, WEG with the owners' associations – each with its own projects
// and finances. The houses' modes belong to one world, projects and finances to the world they are opened in.
const weltVonModus = (m: Modus, w: Welt): Welt => (m === 'weg' ? 'weg' : m === 'miete' ? 'privat' : w);
const hausModus = (w: Welt): Modus => (w === 'weg' ? 'weg' : 'miete');
// The tabs of each world.
const MODI: Record<Welt, [Modus, string, I.LucideIcon][]> = {
  privat: [['miete', 'Miete', I.KeyRound], ['projekt', 'Projekte', I.Hammer], ['finanz', 'Finanzen', I.PiggyBank]],
  weg: [['weg', 'WEG', I.Building2], ['projekt', 'Projekte', I.Hammer], ['finanz', 'Finanzen', I.PiggyBank]],
};
// Where the last page and object of a tab are kept: the house modes and the private projects and finances as before,
// those of the WEG world under their own names.
const platz = (w: Welt, m: Modus) => (ohneHaus(m) && w === 'weg' ? `weg-${m}` : m);
const gueltigerModus = (m: string | null, w: Welt): Modus =>
  (m === 'miete' || m === 'weg' || m === 'projekt' || m === 'finanz') && weltVonModus(m, w) === w ? m : hausModus(w);
const sichtbarIn = (s: Seite, m: Modus) => s.alle || (s.modi ? s.modi.includes(m) : !ohneHaus(m));
const labelVon = (s: Seite, m: Modus) => (typeof s.label === 'function' ? s.label(m) : s.label);

const gemerktesProjekt = (k: string, m: Modus) => (m === 'projekt' ? Number(lesen(`objekt_${k}`)) || null : null);
const ohneSteckbrief = (seite: string | null) => (seite === 'steckbrief' ? 'objekte' : seite);

// The phone opens with „Heute“ (E-36); only a page loaded again while the app stays open keeps its place.
function handyFrisch() {
  try {
    const neu = !sessionStorage.getItem('offen');
    sessionStorage.setItem('offen', '1');
    return neu && matchMedia(HANDY_BREITE).matches;
  } catch { return false; }
}

function startOrt(): Ort {
  // Before the worlds (0.28) the last mode said it: WEG or the rest.
  const w: Welt = lesen('welt') === 'weg' || (!lesen('welt') && lesen('modus') === 'weg') ? 'weg' : 'privat';
  const modus = gueltigerModus(lesen(`modus_${w}`) ?? lesen('modus'), w);
  const k = platz(w, modus);
  const seite = lesen(`seite_${k}`) ?? (ohneHaus(modus) ? null : lesen('seite')) ?? startSeite(modus);
  // "Termine" became the calendar (0.13).
  // The fact sheet is one house's; pages of houses start with all of them (E-35).
  if (handyFrisch()) return { welt: w, modus: hausModus(w), seite: 'uebersicht', objektId: null };
  return { welt: w, modus, seite: seite === 'termine' ? 'kalender' : seite === 'steckbrief' ? 'objekte' : seite, objektId: gemerktesProjekt(k, modus) };
}
const gleich = (a: Ort, b: Ort) => a.welt === b.welt && a.modus === b.modus && a.seite === b.seite && a.objektId === b.objektId && (a.param ?? '') === (b.param ?? '');

// Something new that belongs to one house.
const JE_HAUS = new Set(['neue-buchung', 'neuer-vorgang', 'zaehler-ablesen', 'neue-uebergabe']);

// A page made for one house, for all of them: one below the other, each under its name (E-35).
function AlleHaeuser(props: { titel?: string; haeuser: Row[]; seite: (haus: Row) => ReactNode }) {
  return (
    <div className="alle-haeuser">
      {props.titel && <h1>{props.titel}</h1>}
      {props.haeuser.map((o) => (
        <section key={o.id} className="hausblock" aria-label={o.bezeichnung}>
          <h2 className="hausblock-name"><I.Building2 size={17} aria-hidden="true" /> {o.bezeichnung}</h2>
          {props.seite(o)}
        </section>
      ))}
    </div>
  );
}

export default function App(props: { benutzer?: Row | null }) {
  const [nav, setNav] = useState<{ verlauf: Ort[]; pos: number }>(() => ({ verlauf: [startOrt()], pos: 0 }));
  const ort = nav.verlauf[nav.pos];
  const { welt, modus, seite, objektId } = ort;
  // Every request from now on carries this world (set while rendering, before the pages load their data).
  weltSetzen(welt);
  // The user's role (E-14): which areas show, which tabs, and the one world a user may be kept to.
  const bereiche = useMemo(() => sichtbareBereiche(props.benutzer as Parameters<typeof sichtbareBereiche>[0]), [props.benutzer]);
  const nurWelt: Welt | null = !props.benutzer?.verwalter && (props.benutzer?.welten === 'privat' || props.benutzer?.welten === 'weg') ? props.benutzer.welten : null;
  const modusErlaubt = (m: Modus) => (m === 'projekt' ? bereiche.has('projekte') : m === 'finanz' ? bereiche.has('finanzen') : true);
  // The pages visited last go with a fault noted in Jago.
  useEffect(() => { seiteMerken(`${modus}/${seite}`); }, [modus, seite]);
  // In project mode the header selects a project instead of an object.
  const [objekte, ladeObjekte] = useLoad<Row[]>(() => (modus === 'projekt' ? call('projektListe') : modus === 'finanz' ? Promise.resolve([]) : call('objekte', modus)), [modus, welt]);
  // All houses with their kind, to know which mode shows a house that a link points to.
  const [alleObjekte] = useLoad<Row[]>(async () => [...await call('objekte', 'miete'), ...await call('objekte', 'weg')], []);
  const [pfad, setPfad] = useState<PfadTeil[] | null>(null);
  const [meldung, setMeldung] = useState('');
  const [ziehen, setZiehen] = useState(false);
  const [dokOffen, setDokOffen] = useState<{ id: number; datei?: string } | null>(null);
  const [postfach] = useLoad<number>(() => call('postfachAnzahl'), [welt]);
  useKurzzeilen();
  const schmal = useSchmal();
  const [vorschlagZahl] = useLoad<number>(() => call('vorschlaege', 'offen').then((l: Row[]) => l.length), [welt]);
  const dropZiel = useRef<Element | null>(null);
  const internZiehen = useRef(false);
  const ziehenUhr = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ---------- navigation ----------
  const gehe = useCallback((neu: Partial<Ort>, ersetzen = false) => setNav((n) => {
    const akt = n.verlauf[n.pos];
    // A world asked for without a tab keeps the tab if it belongs to that world, else takes its house mode.
    const w0 = neu.welt ?? akt.welt;
    const m = neu.modus ?? (weltVonModus(akt.modus, w0) === w0 ? akt.modus : hausModus(w0));
    const ziel: Ort = { welt: weltVonModus(m, w0), modus: m, seite: neu.seite ?? akt.seite, objektId: neu.objektId !== undefined ? neu.objektId : akt.objektId, param: neu.param };
    if (gleich(akt, ziel)) return n;
    if (ersetzen) return { verlauf: n.verlauf.map((x, i) => (i === n.pos ? ziel : x)), pos: n.pos };
    const verlauf = [...n.verlauf.slice(0, n.pos + 1), ziel].slice(-100);
    return { verlauf, pos: verlauf.length - 1 };
  }), []);
  const zurueck = useCallback(() => setNav((n) => (n.pos > 0 ? { ...n, pos: n.pos - 1 } : n)), []);
  const vor = useCallback(() => setNav((n) => (n.pos < n.verlauf.length - 1 ? { ...n, pos: n.pos + 1 } : n)), []);

  const artVon = (id: number | null | undefined) => alleObjekte?.find((o) => o.id === id)?.art;
  // The mode in which a house is visible: pure WEG houses only in WEG mode (world WEG), pure rental houses only in
  // rental mode (world Privat), mixed ones in the house mode of the world being worked in.
  const modusFuer = (id: number | null | undefined, wunsch?: Modus): Modus => {
    const art = artVon(id);
    if (art === 'weg') return 'weg';
    if (art === 'miete') return 'miete';
    const m = wunsch ?? modus;
    return ohneHaus(m) ? hausModus(welt) : m;
  };

  const zu = useCallback((z: Ziel) => {
    window.dispatchEvent(new Event('hv-navigiert'));
    const neutral: Modus = ohneHaus(modus) ? hausModus(welt) : modus;
    if ('dokument' in z) return setDokOffen({ id: z.dokument, datei: z.datei });
    if ('person' in z) return gehe({ seite: 'person', param: String(z.person), modus: neutral });
    if ('einheit' in z) return gehe({ seite: 'einheit', param: String(z.einheit), modus: z.welt && z.welt !== welt ? hausModus(z.welt) : neutral });
    if ('vertrag' in z) return gehe({ seite: 'vertrag', param: `${z.typ}:${z.vertrag}`, modus: z.typ === 'weg' ? 'weg' : 'miete' });
    if ('konto' in z) return gehe({ seite: 'konto', param: String(z.konto), modus: neutral });
    if ('objekt' in z) return gehe({ seite: 'steckbrief', objektId: z.objekt, modus: modusFuer(z.objekt, neutral) });
    if ('projekt' in z) return gehe({ welt: z.welt ?? welt, modus: 'projekt', seite: 'zeitplan', objektId: z.projekt });
    if ('vorgang' in z) {
      aktionSetzen(`vorgang:${z.vorgang}`);
      const auf = (oid: number | null) => gehe({ seite: 'vorgaenge', objektId: oid, modus: modusFuer(oid, neutral) });
      if (z.objektId) auf(z.objektId); else call('get', 'vorgaenge', z.vorgang).then((v: Row | null) => auf(v?.objekt_id ?? null), () => auf(null));
      return;
    }
    const s = SEITEN.find((x) => x.id === z.seite);
    // Another world asked for: its house mode (or the asked one, if it is of that world).
    const w = z.welt ?? welt;
    let m = z.modus ?? (w === welt ? modus : hausModus(w));
    if (weltVonModus(m, w) !== w) m = hausModus(w);
    if (s && !sichtbarIn(s, m)) m = s.modi?.[0] ?? hausModus(w);
    // Without a house named, a page shows all of them; only something new (a booking, a case) belongs to the one just
    // looked at – or the user is asked (E-35). A project stays chosen.
    const oid = z.objektId !== undefined ? z.objektId : z.aktion && JE_HAUS.has(z.aktion) && !ohneHaus(modus) ? objektId : null;
    if (s?.objekt && !ohneHaus(m) && oid) m = modusFuer(oid, m);
    const zw = weltVonModus(m, w);
    const projekt = m === 'projekt' ? z.objektId ?? (modus === 'projekt' && zw === welt ? objektId : gemerktesProjekt(platz(zw, m), m)) : null;
    if (z.aktion && JE_HAUS.has(z.aktion) && !oid && !ohneHaus(m)) {
      const haeuser = (alleObjekte ?? []).filter((o, i, a) => (o.art === m || o.art === 'gemischt') && a.findIndex((x) => x.id === o.id) === i);
      if (haeuser.length > 1) {
        void frage({ titel: 'Für welches Haus?', text: null, optionen: haeuser.map((o) => ({ id: String(o.id), label: o.bezeichnung })) }).then((id) => { if (id) zu({ ...z, modus: m, objektId: Number(id) }); });
        return;
      }
    }
    if (z.aktion) aktionSetzen(z.aktion);
    gehe({ welt: zw, seite: z.seite, objektId: m === 'projekt' ? projekt : oid, modus: m });
  }, [gehe, welt, modus, objektId, alleObjekte]);

  const setzeObjekt = useCallback((id: number) => {
    const m = modusFuer(id, modus);
    gehe({ objektId: id, modus: m, seite: ort.seite, param: ort.param }, true);
  }, [gehe, welt, modus, ort.seite, ort.param, alleObjekte]);

  const navi = useMemo(() => ({ ort, zu, zurueck, vor, kannZurueck: nav.pos > 0, kannVor: nav.pos < nav.verlauf.length - 1, setzePfad: setPfad, setzeObjekt }),
    [ort, zu, zurueck, vor, nav.pos, nav.verlauf.length, setzeObjekt]);
  // Navigation by event, e.g. window.dispatchEvent(new CustomEvent('hv-zu', { detail: { vertrag: 3, typ: 'miete' } })).
  useEffect(() => {
    const h = (e: Event) => zu((e as CustomEvent<Ziel>).detail);
    window.addEventListener('hv-zu', h);
    return () => window.removeEventListener('hv-zu', h);
  }, [zu]);

  // Remember the place per world and mode (detail pages are not restored at the next start).
  useEffect(() => {
    document.documentElement.dataset.modus = modus;
    document.documentElement.dataset.welt = welt;
    schreiben('welt', welt);
    schreiben('modus', modus);
    schreiben(`modus_${welt}`, modus);
    if (!DETAILSEITEN.includes(seite)) schreiben(`seite_${platz(welt, modus)}`, seite);
    if (objektId && modus === 'projekt') schreiben(`objekt_${platz(welt, modus)}`, String(objektId));
    window.dispatchEvent(new Event('hv-navigiert'));
    document.querySelector('main')?.scrollTo(0, 0);
  }, [welt, modus, seite, objektId, ort.param]);

  // Keep a valid project selected; a house only if it is the only one, else null stands for all houses.
  useEffect(() => {
    if (!objekte || DETAILSEITEN.includes(seite)) return;
    if (objekte.some((o) => o.id === objektId)) return;
    const id = modus === 'projekt' || objekte.length === 1 ? objekte[0]?.id ?? null : null;
    if (id !== objektId) gehe({ objektId: id, param: ort.param }, true);
  }, [objekte, objektId, seite]);

  // A tab of the world being worked in.
  function wechsle(m: Modus) {
    if (m === modus || !modusErlaubt(m)) return;
    const k = platz(welt, m);
    gehe({ welt, modus: m, seite: ohneSteckbrief(lesen(`seite_${k}`)) ?? startSeite(m), objektId: gemerktesProjekt(k, m), param: undefined });
  }
  // The other world: back to where it was left (tab, page, house).
  function wechsleWelt(w: Welt) {
    if (w === welt || (nurWelt && w !== nurWelt)) return;
    const m = gueltigerModus(lesen(`modus_${w}`), w);
    const k = platz(w, m);
    gehe({ welt: w, modus: m, seite: ohneSteckbrief(lesen(`seite_${k}`)) ?? startSeite(m), objektId: gemerktesProjekt(k, m), param: undefined });
  }
  // A world or tab the role does not allow (remembered from before, or a link): back to the house mode of the allowed world.
  useEffect(() => {
    const w = nurWelt ?? welt;
    if (w !== welt || !modusErlaubt(modus)) gehe({ welt: w, modus: hausModus(w), seite: startSeite(hausModus(w)), objektId: null, param: undefined }, true);
  }, [nurWelt, welt, modus, bereiche]);
  // ⌘⇧E (Ctrl+Shift+E): the other world. (⌘⇧W would close the window in the browser.)
  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      if ((e.metaKey || (window.hv.plattform !== 'darwin' && e.ctrlKey)) && e.shiftKey && e.key.toLowerCase() === 'e') { e.preventDefault(); wechsleWelt(welt === 'weg' ? 'privat' : 'weg'); }
    };
    window.addEventListener('keydown', taste);
    return () => window.removeEventListener('keydown', taste);
  });

  // ---------- back / forward: keys, mouse buttons, trackpad swipe ----------
  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      const mac = window.hv.plattform === 'darwin';
      if ((e.metaKey || (!mac && e.ctrlKey)) && e.key === '[') { e.preventDefault(); zurueck(); }
      else if ((e.metaKey || (!mac && e.ctrlKey)) && e.key === ']') { e.preventDefault(); vor(); }
      else if (!mac && e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !(e.target as HTMLElement).closest('input, textarea, select')) {
        e.preventDefault();
        if (e.key === 'ArrowLeft') zurueck(); else vor();
      }
    };
    const maus = (e: MouseEvent) => { if (e.button === 3) { e.preventDefault(); zurueck(); } if (e.button === 4) { e.preventDefault(); vor(); } };
    // Two-finger swipe sideways (like Safari), unless the area under the pointer scrolls sideways itself.
    let summe = 0, zuletzt = 0, sperre = 0;
    const rad = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaX) < 4 || Math.abs(e.deltaX) < Math.abs(e.deltaY) * 2) return;
      for (let el = e.target as HTMLElement | null; el && el !== document.body; el = el.parentElement) {
        if (el.scrollWidth > el.clientWidth + 2 && /(auto|scroll)/.test(getComputedStyle(el).overflowX)) return;
      }
      const jetzt = Date.now();
      if (jetzt < sperre) return;
      if (jetzt - zuletzt > 250) summe = 0;
      zuletzt = jetzt;
      summe += e.deltaX;
      if (summe < -160) { zurueck(); sperre = jetzt + 1000; summe = 0; }
      else if (summe > 160) { vor(); sperre = jetzt + 1000; summe = 0; }
    };
    const ab = window.hv.bei('navigation', (richtung: string) => (richtung === 'zurueck' ? zurueck() : richtung === 'vor' ? vor() : null));
    window.addEventListener('keydown', taste);
    window.addEventListener('mouseup', maus);
    window.addEventListener('wheel', rad, { passive: true });
    return () => { window.removeEventListener('keydown', taste); window.removeEventListener('mouseup', maus); window.removeEventListener('wheel', rad); ab(); };
  }, [zurueck, vor]);

  // ---------- background events, context menu ----------
  useEffect(() => {
    const feuern = () => window.dispatchEvent(new Event('hv-daten'));
    const a = window.hv.bei('aktualisiert', feuern);
    const b = window.hv.bei('dokumentAnalysiert', feuern);
    const c = window.hv.bei('meldung', (text: string) => { setMeldung(text); feuern(); setTimeout(() => setMeldung(''), 8000); });
    return () => { a(); b(); c(); };
  }, []);
  useEffect(() => {
    const menue = (e: MouseEvent) => {
      const el = (e.target as Element).closest?.('[data-ziel]');
      if (!el || (e.target as Element).closest('input, textarea')) return;
      e.preventDefault();
      kontextmenue(el.getAttribute('data-ziel')!, navi, melden);
    };
    window.addEventListener('contextmenu', menue);
    return () => window.removeEventListener('contextmenu', menue);
  }, [navi]);
  // The most used pages in the background, once the first one is shown.
  useEffect(() => { const t = setTimeout(vorladen, 1500); const t2 = setTimeout(allesVorladen, 12_000); return () => { clearTimeout(t); clearTimeout(t2); }; }, []);
  // Mac app: the server's notes as macOS notifications.
  useEffect(() => desktopMitteilungen(props.benutzer?.id ?? null), [props.benutzer?.id]);
  // Messages from dialogs outside the pages (e.g. a mail sent).
  useEffect(() => {
    const m = (e: Event) => melden((e as CustomEvent).detail);
    window.addEventListener('hv-meldung', m);
    return () => window.removeEventListener('hv-meldung', m);
  }, []);

  function melden(text: string, ms = 5000) {
    setMeldung(text);
    window.dispatchEvent(new Event('hv-daten'));
    setTimeout(() => setMeldung(''), ms);
  }

  // Header button: pick files; they go to the inbox, pre-assigned to the current object or project, for review.
  async function schnellAblegen() {
    const opt = modus === 'projekt' ? { projekt_id: objektId } : { objekt_id: objektId };
    const r = await window.hv.dateienImportieren(objektId ? opt : {}, { dokument: true });
    if (!r.length) return;
    const neu = r.filter((x) => !x.doppelt).length;
    melden(`${neu} Dokument(e) ins Postfach gelegt – bitte dort prüfen und ablegen.${r.length - neu ? ` ${r.length - neu} waren schon vorhanden.` : ''}`, 6000);
    gehe({ seite: 'postfach', param: undefined });
  }

  // Phone camera button: filed at the house the photo was taken at (its location saved), else in the inbox.
  async function fotoMachen() {
    try {
      const r = await window.hv.fotoMitStandort();
      if (!r.length) return;
      melden(r[0].doppelt ? 'Dieses Foto ist schon vorhanden.' : r[0].objekt ? `Foto bei ${r[0].objekt} abgelegt.` : 'Foto ins Postfach gelegt – kein Objekt mit gespeichertem Standort in der Nähe.', 6000);
    } catch (e) { melden(String((e as Error)?.message ?? e)); }
  }

  // The button on „Heute“; always the function of the last render.
  const fotoRef = useRef(fotoMachen);
  fotoRef.current = fotoMachen;
  useEffect(() => {
    const h = () => { void fotoRef.current(); };
    window.addEventListener('hv-foto', h);
    return () => window.removeEventListener('hv-foto', h);
  }, []);

  // ---------- drag & drop: onto a person, unit, contract or posting = filed there; anywhere else = inbox ----------
  const zielUnter = (e: React.DragEvent) => (e.target as Element).closest?.('[data-ziel]') ?? null;
  function ueber(e: React.DragEvent) {
    e.preventDefault();
    const z = zielUnter(e);
    const k = z?.getAttribute('data-ziel') ?? '';
    const passt = z && /^(person|einheit|vertrag|objekt|buchung):/.test(k);
    if (dropZiel.current !== (passt ? z : null)) {
      dropZiel.current?.classList.remove('drop-ziel');
      dropZiel.current = passt ? z : null;
      dropZiel.current?.classList.add('drop-ziel');
    }
    // Files from outside only: a picture held with the mouse inside the app also carries "Files" but is no upload.
    setZiehen(!passt && !internZiehen.current && e.dataTransfer.types.includes('Files'));
    // While something is dragged over the window, dragover comes every ~50 ms. When it stops without a drop (dragged
    // out of the window, Esc, released over another app), nothing else tells us – so the overlay goes after a pause.
    if (ziehenUhr.current) clearTimeout(ziehenUhr.current);
    ziehenUhr.current = setTimeout(ziehenAus, 350);
  }
  function ziehenAus() {
    if (ziehenUhr.current) clearTimeout(ziehenUhr.current);
    ziehenUhr.current = null;
    setZiehen(false);
    dropZiel.current?.classList.remove('drop-ziel');
    dropZiel.current = null;
  }
  async function abgelegt(e: React.DragEvent) {
    e.preventDefault();
    const z = dropZiel.current;
    ziehenAus();
    // A picture of the app dropped somewhere in the app (not a document onto a target) is no new file.
    if (internZiehen.current && !e.dataTransfer.getData('application/x-hv-dokument')) { internZiehen.current = false; return; }
    internZiehen.current = false;
    const dokId = e.dataTransfer.getData('application/x-hv-dokument');
    const { dateien, ordner } = await ausAblage(e.dataTransfer);
    if (z) {
      const key = z.getAttribute('data-ziel')!;
      const zuordnung = await zielZuordnung(key);
      if (dokId) {
        await call('dokumentZuordnen', Number(dokId), zuordnung.felder);
        return melden(`Dokument ${zuordnung.label} zugeordnet.`);
      }
      if (!dateien.length && !ordner) return;
      const r = await window.hv.importieren(dateien, { ...zuordnung.felder, status: 'abgelegt' }, { dokument: true, ordner });
      if (!r.length) return;
      return melden(`${r.length} Datei(en) ${zuordnung.label} abgelegt.`);
    }
    if (!dateien.length && !ordner) return;
    const r = await window.hv.importieren(dateien, {}, { dokument: true, ordner });
    if (!r.length) return;
    const neu = r.filter((x) => !x.doppelt).length;
    melden(`${neu} Dokument(e) ins Postfach gelegt${r.length - neu ? `, ${r.length - neu} waren schon vorhanden` : ''}.`);
  }
  useEffect(() => {
    // dragstart only fires for drags that begin inside this window; dragend ends them wherever they were released.
    const start = () => { internZiehen.current = true; };
    const ende = () => { internZiehen.current = false; ziehenAus(); };
    const taste = (e: KeyboardEvent) => { if (e.key === 'Escape') ziehenAus(); };
    window.addEventListener('hv-ziehen-aus', ziehenAus);
    window.addEventListener('dragstart', start, true);
    window.addEventListener('dragend', ende, true);
    window.addEventListener('blur', ziehenAus);
    window.addEventListener('keydown', taste);
    return () => {
      window.removeEventListener('hv-ziehen-aus', ziehenAus);
      window.removeEventListener('dragstart', start, true);
      window.removeEventListener('dragend', ende, true);
      window.removeEventListener('blur', ziehenAus);
      window.removeEventListener('keydown', taste);
    };
  }, []);

  // ---------- what to show ----------
  const objekt = objekte?.find((o) => o.id === objektId);
  const sichtbar = SEITEN.filter((s) => sichtbarIn(s, modus) && seiteErlaubt(s, bereiche));
  // Phone (E-15): the short menu, until „Alle Seiten“ is tapped.
  const [alleSeiten, setAlleSeiten] = useState(false);
  const detail = DETAILSEITEN.includes(seite);
  const aktiv = detail ? null : sichtbar.find((s) => s.id === seite) ?? sichtbar.find((s) => s.gruppe === 'Start') ?? sichtbar[0];
  const markiert = detail ? LISTE_ZU_DETAIL[seite] : MENUE_FUER[aktiv?.id ?? ''] ?? aktiv?.id;
  const gruppen = [...new Set(sichtbar.map((s) => s.gruppe))].sort((a, b) => REIHENFOLGE.indexOf(a) - REIHENFOLGE.indexOf(b));

  const [menueOffen, setMenueOffen] = useState(false);
  const [zugeklappt, setZugeklappt] = useState<string[]>(() => { try { return JSON.parse(lesen('zugeklappt') ?? '[]'); } catch { return []; } });
  const klappen = (g: string) => {
    const neu = zugeklappt.includes(g) ? zugeklappt.filter((x) => x !== g) : [...zugeklappt, g];
    setZugeklappt(neu);
    schreiben('zugeklappt', JSON.stringify(neu));
  };
  // Favourites: pages pinned to the top of the sidebar (right-click on an entry).
  const [favoriten, setFavoriten] = useState<string[]>(() => { try { return JSON.parse(lesen('favoriten') ?? '[]'); } catch { return []; } });
  const favoritUmschalten = (id: string) => {
    const neu = favoriten.includes(id) ? favoriten.filter((x) => x !== id) : [...favoriten, id];
    setFavoriten(neu);
    schreiben('favoriten', JSON.stringify(neu));
  };
  const eintragMenue = async (e: React.MouseEvent, id: string) => {
    e.preventDefault();
    const fav = favoriten.includes(id);
    if (await window.hv.kontextmenue([{ id: 'fav', label: fav ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen' }]) === 'fav') favoritUmschalten(id);
  };
  const gruppeMenue = async (e: React.MouseEvent, g: string) => {
    e.preventDefault();
    const w = await window.hv.kontextmenue([{ id: 'andere', label: 'Alle anderen Gruppen einklappen' }, { id: 'alle', label: 'Alle Gruppen aufklappen' }]);
    if (!w) return;
    const neu = w === 'alle' ? zugeklappt.filter((x) => x === 'baum') : [...new Set([...zugeklappt.filter((x) => x === 'baum'), ...gruppen.filter((x) => x !== g && x !== 'Start')])];
    setZugeklappt(neu);
    schreiben('zugeklappt', JSON.stringify(neu));
  };
  const favSeiten = favoriten.map((id) => sichtbar.find((s) => s.id === (id === 'termine' ? 'kalender' : id))).filter((s): s is Seite => !!s);

  // Units of the current house in the sidebar (tree under "Einheiten").
  const [baumEinheiten] = useLoad<Row[]>(() => (objektId && !ohneHaus(modus) ? call('einheiten', objektId) : Promise.resolve([])), [objektId, modus]);
  const baumOffen = !zugeklappt.includes('baum');
  const aktiveEinheit = seite === 'einheit' ? Number(ort.param) : null;

  const pfadAnzeige: PfadTeil[] = pfad ?? (aktiv ? [
    ...(aktiv.objekt && objekt ? [{ label: objekt.bezeichnung ?? objekt.titel, ziel: modus === 'projekt' ? undefined : { objekt: objekt.id } } as PfadTeil] : []),
    { label: labelVon(aktiv, modus) },
  ] : []);

  const befehle: Befehl[] = [
    { label: 'Jago fragen', stichworte: 'hilfe fehler melden idee frage assistent', icon: I.MessageCircleQuestion, run: () => jagoOeffnen() },
    { label: 'Dokumente ablegen', stichworte: 'hochladen import scan', icon: I.FilePlus2, run: schnellAblegen },
    ...(!ohneHaus(modus) ? [
      { label: 'Neue Buchung', stichworte: 'buchen rechnung zahlung', icon: I.BookOpen, run: () => zu({ seite: 'buchen', aktion: 'neue-buchung' }) },
      { label: 'Mahnlauf / offene Posten', stichworte: 'mahnung rückstand', icon: I.BadgeEuro, run: () => zu({ seite: 'op' }) },
      { label: 'Kontoauszug importieren', stichworte: 'bank camt mt940 csv', icon: I.Wallet, run: () => zu({ seite: 'bank' }) },
      { label: 'Neuer Vorgang', stichworte: 'aufgabe schaden anfrage', icon: I.ListChecks, run: () => zu({ seite: 'vorgaenge', aktion: 'neuer-vorgang' }) },
      { label: 'Neue Aufgabe', stichworte: 'aufgabe zuweisen board', icon: I.SquareKanban, run: () => zu({ seite: 'aufgaben', aktion: 'neue-aufgabe' }) },
      { label: 'Neues Objekt', stichworte: 'haus einheit wohnung anlegen assistent', icon: I.Building2, run: () => zu({ seite: 'anlegen', aktion: 'anlegen' }) },
      { label: 'Prüfbericht', stichworte: 'prüfen fehler vollständig', icon: I.ShieldCheck, run: () => zu({ seite: 'pruefung' }) },
    ] : []),
    { label: 'Neue Person', stichworte: 'kontakt mieter eigentümer adresse', icon: I.UserPlus, run: () => zu({ seite: 'personen', aktion: 'neue-person' }) },
    { label: 'Neuer Termin', stichworte: 'kalender', icon: I.CalendarPlus, run: () => zu({ seite: 'kalender', aktion: 'neuer-termin' }) },
    ...(nurWelt ? [] : [welt === 'weg'
      ? { label: 'Zu Privat (Mietverwaltung)', stichworte: 'welt wechseln miete privat ⌘⇧E', icon: I.KeyRound, run: () => wechsleWelt('privat') }
      : { label: 'Zur WEG-Verwaltung', stichworte: 'welt wechseln weg eigentümer ⌘⇧E', icon: I.Building2, run: () => wechsleWelt('weg') }]),
    ...(modusErlaubt('projekt') ? [{ label: welt === 'weg' ? 'Zu den WEG-Projekten' : 'Zu den Projekten', icon: I.Hammer, run: () => wechsle('projekt') }] : []),
    ...(modusErlaubt('finanz') ? [{ label: welt === 'weg' ? 'Zu den Geschäftsfinanzen' : 'Zu den Finanzen', stichworte: welt === 'weg' ? 'geschäft büro konto honorar geld' : 'privat konto budget geld', icon: I.PiggyBank, run: () => wechsle('finanz') }] : []),
    { label: 'Zurück', stichworte: 'verlauf', icon: I.ChevronLeft, run: zurueck },
    { label: 'Hell / Dunkel umschalten', stichworte: 'dunkelmodus farbschema', icon: I.Moon,
      run: () => anzeige.setzeThema(document.documentElement.dataset.thema === 'dunkel' ? 'hell' : 'dunkel') },
    { label: 'Glas-Effekt an / aus', stichworte: 'liquid glass transparenz darstellung', icon: I.Sparkles,
      run: () => anzeige.setzeGlas(document.documentElement.dataset.glas === 'an' ? 'aus' : 'an') },
    ...STILE.map(([id, name]) => ({ label: `Stil: ${name}`, stichworte: 'stil umschalten design aussehen darstellung', icon: I.Sparkles, run: () => anzeige.setzeStil(id) })),
    { label: 'Datensicherung erstellen', stichworte: 'backup', icon: I.Download, run: () => { window.hv.sicherung(); } },
    // Each part of the settings by its own name, so „Einstellungen → Datensicherung“ is found without knowing the group.
    ...EINSTELLUNGS_ZIELE.filter((z) => z.gruppe !== 'benutzer' || props.benutzer).map((z) => ({ label: `Einstellungen: ${z.label}`, stichworte: `einstellungen ${z.stichworte}`, icon: I.Settings,
      run: () => { einstellungGruppeOeffnen(z.gruppe); zu({ seite: 'einstellungen' }); } })),
    ...sichtbar.map((x) => ({ label: `Gehe zu: ${labelVon(x, modus)}`, stichworte: x.gruppe, icon: ICON[x.id], run: () => zu({ seite: x.id }) })),
  ];

  const ctx: Ctx | null = objekte
    ? { modus, objekt: objekt!, objekte, ladeObjekte, oeffne: (s, id) => zu({ seite: s, objektId: id ?? objektId }) }
    : null;

  // The house (in Projekte: the project) of the pages that show one – right above their heading, not in the header:
  // pages across all houses (tasks, calendar, inbox …) choose a house in their own fields and filters.
  const mitHauswahl = !!aktiv?.objekt && !detail && modus !== 'finanz' && !!objekte?.length;
  const hauswahl = mitHauswahl && (
    <div className="seiten-hauswahl" role="group" aria-label={modus === 'projekt' ? 'Projekt wählen' : 'Haus wählen'}>
      {modus === 'projekt' ? <I.Hammer size={15} aria-hidden="true" /> : <I.Building2 size={15} aria-hidden="true" />}
      <Auswahl pflicht value={objektId ?? 'alle'} label={modus === 'projekt' ? 'Projekt' : 'Haus'}
        options={[...(modus !== 'projekt' && objekte!.length > 1 && seite !== 'steckbrief' ? [['alle', 'Alle Häuser'] as [string, string]] : []), ...(objekte ?? []).map((o): [number, string] => [o.id, `${o.bezeichnung ?? o.titel}${o.art === 'gemischt' ? ' (gemischt)' : ''}`])]}
        onChange={(v) => gehe({ objektId: Number(v) || null, param: undefined })} />
    </div>
  );

  function inhalt() {
    if (!ctx) return null;
    if (seite === 'person') return <PersonSeite key={ort.param} id={Number(ort.param)} />;
    if (seite === 'einheit') return <EinheitSeite key={ort.param} id={Number(ort.param)} />;
    if (seite === 'konto') return <KontoSeite key={ort.param} id={Number(ort.param)} />;
    if (seite === 'vertrag') {
      const [typ, id] = (ort.param ?? '').split(':');
      return <VertragSeite key={ort.param} typ={typ === 'weg' ? 'weg' : 'miete'} id={Number(id)} />;
    }
    if (!aktiv) return null;
    if (aktiv.objekt && !objekt && objekte!.length > 1 && modus !== 'projekt') {
      const alle = aktiv.alleHaeuser ? aktiv.alleHaeuser(ctx) : <AlleHaeuser titel={labelVon(aktiv, modus)} haeuser={objekte!}
        seite={(o) => aktiv.render({ ...ctx, objekt: o, oeffne: (s, id) => zu({ seite: s, objektId: id ?? o.id }) })} />;
      return NUR_LESEN_HANDY.has(aktiv.id) ? <NurLesen key={aktiv.id}>{alle}</NurLesen> : alle;
    }
    if (aktiv.objekt && !objekt) {
      return (
        <div className="leerzustand gross">
          <I.Building2 size={40} strokeWidth={1.3} />
          <p>{modus === 'projekt' ? 'Noch kein Projekt angelegt.' : 'Noch kein Objekt angelegt. Lege zuerst ein Haus an – Einheiten, Mieter und Buchungen hängen daran.'}</p>
          <button className="primary" onClick={() => zu(modus === 'projekt' ? { seite: 'projekte' } : { seite: 'anlegen', aktion: 'anlegen' })}>{modus === 'projekt' ? 'Zu den Projekten' : 'Objekt anlegen'}</button>
        </div>
      );
    }
    return NUR_LESEN_HANDY.has(aktiv.id) ? <NurLesen key={aktiv.id}>{aktiv.render(ctx)}</NurLesen> : aktiv.render(ctx);
  }

  return (
    <NaviContext.Provider value={navi}>
      <div className={`app${ziehen ? ' ziehen' : ''}`} onDragOver={ueber}
        onDragLeave={(e) => { if (e.currentTarget === e.target) { setZiehen(false); dropZiel.current?.classList.remove('drop-ziel'); dropZiel.current = null; } }} onDrop={abgelegt}>
        {menueOffen && <div className="menuehintergrund" onClick={() => setMenueOffen(false)} />}
        <aside className={`seitenleiste${menueOffen ? ' offen' : ''}`} onClick={(e) => { if ((e.target as Element).closest('.eintrag')) setMenueOffen(false); }}>
          <div className="marke">
            <img src="/logo.svg" alt="" width={30} height={30} />
            {/* The world: a slider between Privat and WEG (⌘⇧E). */}
            {nurWelt ? <span className="weltschalter-fest" title="Dein Zugang gilt nur für diese Welt">{WELT_NAME[nurWelt]}</span> : <div className="weltschalter" role="radiogroup" aria-label="Welt" data-welt={welt}
              onKeyDown={(e) => {
                // A radio group: one tab stop, the arrow keys choose (and the focus follows).
                if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
                e.preventDefault();
                const w: Welt = welt === 'weg' ? 'privat' : 'weg';
                wechsleWelt(w);
                (e.currentTarget.querySelector(`[data-w="${w}"]`) as HTMLElement | null)?.focus();
              }}>
              {(['privat', 'weg'] as Welt[]).map((w) => (
                <button key={w} role="radio" data-w={w} tabIndex={welt === w ? 0 : -1} aria-checked={welt === w} title={`${w === 'weg' ? 'WEG-Verwaltung' : 'Privat: Mietverwaltung, eigene Projekte und Finanzen'} (⌘⇧E)`}
                  onClick={() => wechsleWelt(w)}>{WELT_NAME[w]}</button>
              ))}
            </div>}
          </div>
          <div className="modi" role="tablist">
            {MODI[welt].filter(([m]) => modusErlaubt(m)).map(([m, l, Icon]) => (
              <button key={m} role="tab" className={`modus-${m}`} aria-selected={modus === m} onClick={() => wechsle(m)}><Bild name={MODUS_SYMBOL[m]} groesse={26} ersatz={Icon} /><span>{l}</span></button>
            ))}
          </div>
          <nav className={alleSeiten ? 'alle-seiten' : 'kurz'}>
            {favSeiten.length > 0 && (
              <div className="navgruppe favoriten">
                <h4><button disabled>Favoriten</button></h4>
                {favSeiten.map((s) => {
                  const Icon = ICON[s.id] ?? I.Dot;
                  return (
                    <button key={s.id} className={`eintrag${markiert === s.id ? ' active' : ''}`} onClick={() => zu({ seite: s.id })} onContextMenu={(e) => eintragMenue(e, s.id)}>
                      {SEITEN_SYMBOL[s.id] ? <Bild name={SEITEN_SYMBOL[s.id]} groesse={22} ersatz={Icon} /> : <Icon size={16} strokeWidth={1.9} />}<span className="text">{schmal && s.id === 'uebersicht' ? 'Heute' : labelVon(s, modus)}</span>
                      {s.id === 'postfach' && !!postfach && <span className="zaehler">{postfach}</span>}
                      {s.id === 'vorschlaege' && !!vorschlagZahl && <span className="zaehler">{vorschlagZahl}</span>}
                    </button>
                  );
                })}
              </div>
            )}
            {gruppen.map((g) => {
              const zu_ = zugeklappt.includes(g) && !sichtbar.some((x) => x.gruppe === g && x.id === markiert);
              return (
                <div key={g} className={`navgruppe${zu_ ? ' zu' : ''}${sichtbar.some((x) => x.gruppe === g && HANDY_KERN.has(x.id)) ? '' : ' ohne-kern'}`}>
                  <h4><button onClick={() => klappen(g)} onContextMenu={(e) => gruppeMenue(e, g)} aria-expanded={!zu_} title="Klicken zum Ein- oder Ausklappen">{g}<I.ChevronDown size={13} /></button></h4>
                  {!zu_ && sichtbar.filter((s) => s.gruppe === g && s.imMenue !== false).map((s) => {
                    const Icon = ICON[s.id] ?? I.Dot;
                    return (
                      <div key={s.id} className={HANDY_KERN.has(s.id) || markiert === s.id ? 'kern' : 'nicht-kern'}>
                        <button className={`eintrag${markiert === s.id ? ' active' : ''}`} data-seite={s.id} onClick={() => zu({ seite: s.id })} onContextMenu={(e) => eintragMenue(e, s.id)}>
                          {SEITEN_SYMBOL[s.id] ? <Bild name={SEITEN_SYMBOL[s.id]} groesse={22} ersatz={Icon} /> : <Icon size={16} strokeWidth={1.9} />}<span className="text">{schmal && s.id === 'uebersicht' ? 'Heute' : labelVon(s, modus)}</span>
                          {s.id === 'postfach' && !!postfach && <span className="zaehler">{postfach}</span>}
                      {s.id === 'vorschlaege' && !!vorschlagZahl && <span className="zaehler">{vorschlagZahl}</span>}
                          {s.id === 'einheiten' && !!baumEinheiten?.length && (
                            <span className={`baumpfeil${baumOffen ? ' offen' : ''}`} role="button" title={baumOffen ? 'Einheiten ausblenden' : 'Einheiten zeigen'}
                              onClick={(e) => { e.stopPropagation(); klappen('baum'); }}><I.ChevronRight size={14} /></span>
                          )}
                        </button>
                        {s.id === 'einheiten' && baumOffen && !!baumEinheiten?.length && (
                          <div className="baum">
                            {baumEinheiten.map((e) => (
                              <button key={e.id} className={`eintrag kind${aktiveEinheit === e.id ? ' active' : ''}`} data-ziel={`einheit:${e.id}`} onClick={() => zu({ einheit: e.id })}
                                title={[e.mieter && `Mieter: ${e.mieter}`, e.eigentuemer && `Eigentümer: ${e.eigentuemer}`].filter(Boolean).join(' · ')}>
                                <span className={`punkt ${(modus === 'weg' ? e.eigentuemer : e.mieter || e.selbstgenutzt) ? 'belegt' : 'frei'}`} /><span className="text">{e.bezeichnung}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
            {/* Phone only (CSS): the full list one tap away. */}
            <button className="alle-seiten-knopf" aria-expanded={alleSeiten} onClick={(e) => { e.stopPropagation(); setAlleSeiten(!alleSeiten); }}>
              {alleSeiten ? 'Nur das Wichtigste zeigen' : 'Alle Seiten …'}</button>
          </nav>
        </aside>
        <header className="kopfleiste">
          {/* Narrow screens (phone): the sidebar becomes a menu behind this button. */}
          <button className="kopf-jago" aria-label="Jago – Fragen, Aufgaben, Fehler und Ideen" aria-haspopup="dialog" onClick={() => jagoOeffnen()}><img src="/jago.jpg" alt="" width={36} height={36} /></button>
          <button className="rund menueknopf" title="Menü" aria-expanded={menueOffen} onClick={() => setMenueOffen(!menueOffen)}><I.Menu size={18} /></button>
          <div className="navknoepfe">
            <button className="rund" title="Zurück (⌘[)" disabled={!navi.kannZurueck} onClick={zurueck}><I.ChevronLeft size={18} /></button>
            <button className="rund" title="Vor (⌘])" disabled={!navi.kannVor} onClick={vor}><I.ChevronRight size={18} /></button>
          </div>
          <nav className="pfad" aria-label="Pfad">
            {pfadAnzeige.map((t, i) => (
              <span key={i} className="pfadteil">
                {i > 0 && <I.ChevronRight size={13} className="trenner" />}
                {t.ziel && i < pfadAnzeige.length - 1 ? <button onClick={() => zu(t.ziel!)}>{t.label}</button> : <b>{t.label}</b>}
              </span>
            ))}
          </nav>
          <Suche befehle={befehle} onDokument={(d) => { if ((d.welt === 'privat' || d.welt === 'weg') && d.welt !== welt) wechsleWelt(d.welt); setDokOffen({ id: d.id, datei: d.datei }); }} />
          <button className="rund ring" title="Dokumente ablegen – sie landen zur Prüfung im Postfach" onClick={schnellAblegen}><I.FilePlus2 size={16} /></button>
          <Glocke />
          <Ampel benutzer={props.benutzer?.name ?? null} />
        </header>
        <main><Fehlergrenze key={`${welt}:${modus}:${seite}:${ort.param ?? ''}:${objektId ?? ''}`}><Suspense fallback={<div className="laedt" aria-busy="true" />}>{hauswahl}{inhalt()}</Suspense></Fehlergrenze></main>
        {/* Phone: the things done on the way, at the thumb. */}
        <nav className="handyleiste" aria-label="Schnellzugriff">
          <button aria-current={seite === 'uebersicht' ? 'page' : undefined} onClick={() => zu({ seite: 'uebersicht', modus: hausModus(welt) })}>
            <Bild name="cockpit" groesse={28} ersatz={I.Sun} /><span>Heute</span>{!!postfach && <b className="handy-zahl" aria-label={`${postfach} im Postfach`}>{postfach}</b>}</button>
          <button aria-current={seite === 'aufgaben' ? 'page' : undefined} onClick={() => zu({ seite: 'aufgaben' })}><Bild name="aufgaben" groesse={28} ersatz={I.SquareKanban} /><span>Aufgaben</span></button>
          <button className="handy-foto" aria-label="Foto aufnehmen" onClick={fotoMachen}><Bild name="kamera" groesse={34} ersatz={I.Camera} /></button>
          <button aria-current={seite === 'objekte' || seite === 'steckbrief' || seite === 'anlegen' ? 'page' : undefined} onClick={() => zu({ seite: 'objekte', modus: hausModus(welt) })}>
            <Bild name="objekte" groesse={28} ersatz={I.Building2} /><span>Häuser</span></button>
          <button onClick={() => setMenueOffen(true)} aria-expanded={menueOffen}><Bild name="mehr" groesse={28} ersatz={I.Menu} /><span>Mehr</span></button>
        </nav>
        <footer>{meldung ? <b>{meldung}</b> : objekt && mitHauswahl ? (modus === 'projekt' ? `Projekt: ${objekt.titel}${objekt.objekt ? ` · ${objekt.objekt}` : ''}` : `${objekt.bezeichnung} · ${OBJEKT_ART[objekt.art]}`) : ''}</footer>
        <Fortschritt />
        {ziehen && <div className="dropzone">Dateien oder Ordner loslassen – sie landen im Postfach. Auf eine Person, Einheit oder Buchung ziehen, um sie dort abzulegen.</div>}
        <Vorschaukarte />
        {dokOffen && <Suspense fallback={null}><DokumentDialog id={dokOffen.id} datei={dokOffen.datei} onClose={() => setDokOffen(null)} /></Suspense>}
        <Jago befehle={befehle} modus={modus} objektId={objektId} />
        <DokAnsichtHost />
        <FrageHost />
        <SeitenHost />
        <MailHost />
      </div>
    </NaviContext.Provider>
  );
}

export { zielAusKey };
