// Invented papers in common layouts (F-150). s: expected values, null = must stay empty, 'unsicher' = only as a suggestion.
module.exports = [
{ n:'Formular Verband', t:`Wohnungs-Einheitsmietvertrag
Zwischen
Beispiel, Paul und Beispiel, Petra
(Name)
wohnhaft in Gartenstraße 9, 10115 Berlin
als Vermieter
und
Muster, Mia geb. 12.03.1985
Muster, Jan geb. 04.07.1983
(Name, Vorname, Geburtsdatum)
wohnhaft in Altweg 3, 20095 Hamburg
als Mieter
wird folgender Mietvertrag geschlossen:
§ 1 Mietsache
1. Im Hause (Ort, Straße, Hausnummer)
10115 Berlin, Birkenweg 4
werden im 2. Obergeschoss links folgende Räume vermietet:
3 Zimmer, 1 Küche, 1 Bad, 1 Kellerraum Nr. 7
zur Benutzung als Wohnung.
2. Die Wohnfläche beträgt 72,50 qm.
Dem Mieter werden vom Vermieter für die Mietzeit folgende Schlüssel ausgehändigt: 2 Haustürschlüssel, 3 Wohnungsschlüssel
§ 2 Mietzeit
1. Das Mietverhältnis beginnt am 01.05.2019, es läuft auf unbestimmte Zeit. Die Kündigungsfrist beträgt 3 Monate.
§ 3 Miete
1. Die Miete (ohne Betriebskosten) beträgt monatlich 550,00 EUR
in Worten: fünfhundertfünfzig
2. Neben der Miete werden Betriebskosten im Sinne des § 2 der Betriebskostenverordnung umgelegt. Hierauf ist eine monatliche Vorauszahlung zu leisten in Höhe von 120,00 EUR
für Heizung und Warmwasser 80,00 EUR
Die Gesamtmiete beträgt monatlich 750,00 EUR
§ 4 Zahlung der Miete
Die Miete ist monatlich im Voraus, spätestens am dritten Werktag auf das Konto IBAN DE00 1234 5678 9012 3456 00 zu zahlen. Mahnkosten 5,00 EUR.
§ 9 Mietsicherheit
Der Mieter leistet eine Sicherheit in Höhe von 1.650,00 EUR (höchstens das Dreifache der Monatsmiete).
§ 12 Kleinreparaturen
Der Mieter trägt die Kosten kleiner Instandhaltungen bis zu 100,00 EUR im Einzelfall, höchstens 8 % der Jahresgrundmiete, bis 200,00 EUR.
Berlin, den 14.04.2019`,
 s:{strasse:'Birkenweg 4',plz:'10115',ort:'Berlin',bezeichnung:'2. Obergeschoss links',wohnflaeche:72.5,zimmer:3,person:'Mia Muster',person2:'Jan Muster',beginn:'2019-05-01',ende:null,kaltmiete_ct:55000,bk_vz_ct:12000,hk_vz_ct:8000,sonstiges_ct:null,kaution_ct:165000,personen_anzahl:null}},
{ n:'Tabelle rechts', t:`Mietvertrag über Wohnraum
Vermieter:   Beispiel Immobilien GmbH, vertreten durch den Geschäftsführer Paul Beispiel
Anschrift:   Hafenstraße 22, 20457 Hamburg
Mieter:   Ole Probe, geboren am 01.02.1990
Anschrift:   Kirchplatz 1, 50667 Köln
1. Mietobjekt
Der Vermieter vermietet dem Mieter die Wohnung Lindenstr. 12, 50667 Köln, Erdgeschoss rechts, Wohnung Nr. 2.
Größe der Wohnung: ca. 55 m²   Anzahl der Zimmer: 2
2. Mietdauer
Mietbeginn: 1. Februar 2021
3. Miete
Nettokaltmiete   €   500,00
Betriebskostenvorauszahlung   €   100,00
Heizkostenvorauszahlung   €   70,00
Miete für Garage/Stellplatz   €   45,00
Gesamtmiete   €   715,00
4. Kaution
Die Kaution beträgt 3 Nettokaltmieten, also € 1.500,00.
Eigentümer des Grundstücks ist Beispiel Immobilien GmbH.`,
 s:{strasse:'Lindenstr. 12',plz:'50667',ort:'Köln',bezeichnung:'Erdgeschoss rechts',wohnflaeche:55,zimmer:2,person:'Ole Probe',person2:null,beginn:'2021-02-01',ende:null,kaltmiete_ct:50000,bk_vz_ct:10000,hk_vz_ct:7000,sonstiges_ct:4500,kaution_ct:150000,personen_anzahl:null}},
{ n:'Betrag davor', t:`MIETVERTRAG
zwischen der Erbengemeinschaft Test, Am Markt 5, 99084 Erfurt (Vermieterin)
und
Herrn Karl-Heinz Müller-Test und Frau Anna Schmidt, beide wohnhaft Ringstraße 17a, 99084 Erfurt (Mieter)
§1 Vermietet wird das Einfamilienhaus Am alten Hof 8 in 99096 Erfurt mit einer Wohnfläche von 128 Quadratmetern und 5 Zimmern.
§2 Der Vertrag beginnt mit dem 15.09.2016. Ein Zeitmietvertrag wird nicht geschlossen.
§3 Die monatliche Miete beträgt € 890,-. Daneben zahlt der Mieter für Betriebskosten monatlich € 210,- im Voraus.
§4 Es wird eine Kaution von € 2.670,- vereinbart.
§5 Die Wohnung wird von 4 Personen bezogen.
Schäden über 75,- € trägt der Vermieter. Der Mieter hat eine Haftpflichtversicherung nachzuweisen.`,
 s:{strasse:'Am alten Hof 8',plz:'99096',ort:'Erfurt',bezeichnung:null,wohnflaeche:128,zimmer:5,person:'Karl-Heinz Müller-Test',person2:'Anna Schmidt',beginn:'2016-09-15',ende:null,kaltmiete_ct:89000,bk_vz_ct:21000,hk_vz_ct:null,sonstiges_ct:null,kaution_ct:267000,personen_anzahl:4}},
{ n:'Leeres Formular', t:`Mietvertrag für Wohnräume
Vermieter: ______________________
Mieter: ______________________
Anschrift des Vermieters: ________________
Im Hause ______________________ (Straße, Hausnummer) werden folgende Räume vermietet: ____ Zimmer, ____ Küche
Die Wohnfläche beträgt ______ m²
Das Mietverhältnis beginnt am ____________
Die Grundmiete beträgt monatlich ____________ EUR
Vorauszahlung Betriebskosten ____________ EUR
Kleinreparaturen je Einzelfall bis 100,00 EUR, im Jahr bis 300,00 EUR
Kaution: ____________ EUR`,
 s:{strasse:null,plz:null,ort:null,bezeichnung:null,wohnflaeche:null,zimmer:null,person:null,person2:null,beginn:null,ende:null,kaltmiete_ct:null,bk_vz_ct:null,hk_vz_ct:null,sonstiges_ct:null,kaution_ct:null,personen_anzahl:null}},
{ n:'Warmmiete, Staffel, befristet', t:`Zeitmietvertrag
Vermieterin: Frau Dr. Eva von Beispiel, Schlossallee 1, 14467 Potsdam
Mieterin: Frau Li Test
derzeitige Anschrift: Uferweg 2, 14467 Potsdam
§ 1 Mietgegenstand
Vermietet wird im Anwesen Seestraße 30 b, 14467 Potsdam, die im Dachgeschoss gelegene 2,5-Zimmer-Wohnung (WE 7), Wohnfläche rd. 61,3 m².
§ 2 Mietdauer
Beginn: 01.10.2024
Ende: 30.09.2027
Grund der Befristung: Eigenbedarf
§ 3 Miethöhe
Kaltmiete 820,00 €
Nebenkostenvorauszahlung (inkl. Heizung) 190,00 €
Warmmiete 1.010,00 €
Staffelmiete: ab 01.10.2025 840,00 €, ab 01.10.2026 860,00 €
§ 4 Kaution 2.460,00 €`,
 s:{strasse:'Seestraße 30 b',plz:'14467',ort:'Potsdam',bezeichnung:'WE 7',wohnflaeche:61.3,zimmer:2.5,person:'Li Test',person2:null,beginn:'2024-10-01',ende:'2027-09-30',kaltmiete_ct:82000,bk_vz_ct:19000,hk_vz_ct:null,sonstiges_ct:null,kaution_ct:246000,personen_anzahl:null}},
{ n:'Spalten getrennt (PDF-Reihenfolge)', t:`Mietvertrag
Vermieter
Mieter
Paul Beispiel
Nora Neumann
Gartenstraße 9
Feldstraße 14
10115 Berlin
04109 Leipzig
Mietobjekt
Birkenweg 4, 10115 Berlin, 1. OG rechts
Wohnfläche
Zimmer
Mietbeginn
64,00 m²
2
01.07.2022
Grundmiete
Betriebskosten
Heizkosten
Kaution
610,00 €
130,00 €
90,00 €
1.830,00 €`,
 s:{strasse:'Birkenweg 4',plz:'10115',ort:'Berlin',bezeichnung:'1. OG rechts',wohnflaeche:64,beginn:'2022-07-01',person2:null}},
{ n:'Alter Vertrag DM', t:`Mietvertrag
Zwischen Herrn Otto Alt, Hauptstr. 1, 10115 Berlin, als Vermieter und Frau Erna Greis, Berlin, als Mieter
§ 1 Vermietet werden im Hause Birkenweg 4, 10115 Berlin, Parterre links, 2 Zimmer, Küche, Bad
§ 2 Das Mietverhältnis beginnt am 1.4.1987
§ 3 Der Mietzins beträgt monatlich 480,00 DM
Betriebskostenvorschuss 90,00 DM
Kaution 960,00 DM`,
 s:{strasse:'Birkenweg 4',plz:'10115',bezeichnung:'Parterre links',zimmer:2,person:'Erna Greis',beginn:'1987-04-01',kaltmiete_ct:null,bk_vz_ct:null,kaution_ct:null}},
{ n:'Lücken mit Punkten, Scan', t:`Mietvertrag über Wohnungen
zwischen Hausverwaltung Probe e. K. — im Folgenden Vermieter —
und Frau Sofia Lorenz ......... — im Folgenden Mieter —
§ 1 Mieträume
(1) Vermietet wird die Wohnung in 80331 München, Rosenstr. 5 ...... Geschoss 3. OG ...... Lage Mitte
mit 2 Zimmern, Küche, Diele, Bad/WC. Die Wohnfläche beträgt .. 48,20 .. m².
§ 2 Mietzeit
Beginn des Mietverhältnisses ... 01.11.2020 ...
§ 3 Miete, Nebenkosten
a) Grundmiete ............ 780,00 €
b) Vorauszahlung für Heizung und Warmwasser ............ 60,00 €
c) Vorauszahlung für übrige Betriebskosten ............ 95,00 €
insgesamt ............ 935,00 €
§ 8 Kaution
Der Mieter zahlt bei Mietbeginn eine Kaution von ............ 2.340,00 €
Anlage 1: Aufstellung der Betriebskosten: Grundsteuer, Wasserversorgung, Aufzug`,
 s:{strasse:'Rosenstr. 5',plz:'80331',ort:'München',wohnflaeche:48.2,zimmer:2,person:'Sofia Lorenz',person2:null,beginn:'2020-11-01',ende:null,kaltmiete_ct:78000,bk_vz_ct:9500,hk_vz_ct:6000,sonstiges_ct:null,kaution_ct:234000}},
{ n:'Firma mietet Gewerbe', t:`Gewerbemietvertrag
Vermieter: Test Grundbesitz KG, Industrieweg 3, 70565 Stuttgart
Mieter: Café Muster GmbH, vertreten durch die Geschäftsführerin Frau Ina Muster, Marktplatz 2, 70173 Stuttgart
Mietgegenstand: Ladenlokal im Erdgeschoss des Hauses Königstr. 40, 70173 Stuttgart, Nutzfläche 95 m²
Mietbeginn 01.01.2023, feste Laufzeit bis 31.12.2027
Miete netto 2.400,00 € zzgl. 19 % USt 456,00 €, Betriebskostenvorauszahlung 350,00 €
Kaution: 7.200,00 €`,
 s:{strasse:'Königstr. 40',plz:'70173',ort:'Stuttgart',wohnflaeche:95,person:'Café Muster GmbH',person2:null,beginn:'2023-01-01',ende:'2027-12-31',kaltmiete_ct:240000,bk_vz_ct:35000,kaution_ct:720000}},
{ n:'B1 Hausverwaltungsvertrag', t:`WOHNRAUMMIETVERTRAG Nr. 2020/114
Zwischen dem Eigentümer
Herrn Bernd Vorlage, Tulpenweg 11, 28195 Bremen,
vertreten durch die Hausverwaltung Test GmbH, Hafenallee 3, 28217 Bremen
- im Folgenden "Vermieter" -
und
1. Herrn Tarek Al Muster, geb. am 03.03.1991
2. Frau Lena Muster geb. Probe, geb. am 17.11.1992
bisherige Anschrift: Schulstraße 5, 27568 Bremerhaven
- im Folgenden "Mieter" -
wird folgender Mietvertrag geschlossen.
§ 1 Mieträume
(1) Zur ausschließlichen Benutzung als Wohnung werden im Hause
Osterdeich 144, 28205 Bremen
folgende Räume vermietet: Wohnung Nr. 6 im 3. OG rechts
bestehend aus: 4 Zimmer, Küche, Diele, Bad, Gäste-WC, Balkon
(2) Die Wohnfläche ist mit 98,75 m² vereinbart.
(3) Mitvermietet ist der Tiefgaragenstellplatz Nr. 12.
§ 2 Mietdauer
(1) Das Mietverhältnis beginnt am 1. September 2020 und wird auf unbestimmte Zeit geschlossen.
(2) Kündigungsverzicht: Beide Parteien verzichten bis zum 31.08.2022 auf ihr Kündigungsrecht.
§ 3 Miete und Betriebskosten
(1) Die monatliche Miete setzt sich zusammen aus:
Nettokaltmiete Wohnung 1.085,00 €
Miete Stellplatz 75,00 €
Vorauszahlung kalte Betriebskosten 165,00 €
Vorauszahlung Heiz- und Warmwasserkosten 110,00 €
Summe 1.435,00 €
§ 5 Sicherheitsleistung
Der Mieter hat dem Vermieter bei Beginn des Mietverhältnisses eine Barkaution in Höhe von 3.255,00 € zu leisten.
Bei Zahlungsverzug werden 2,50 € Mahngebühr erhoben.
In der Wohnung leben 3 Personen.`,
 s:{strasse:'Osterdeich 144',plz:'28205',ort:'Bremen',bezeichnung:'3. OG rechts',wohnflaeche:98.75,zimmer:4,person:'Tarek Al Muster',person2:'Lena Muster',beginn:'2020-09-01',ende:null,kaltmiete_ct:108500,bk_vz_ct:16500,hk_vz_ct:11000,sonstiges_ct:7500,kaution_ct:325500,personen_anzahl:3}},
{ n:'B2 Privat kurz', t:`Mietvertrag

Vermieter: Eheleute Hans und Grete Beispiel, Dorfstraße 2, 24103 Kiel
Mieter: Finn Hansen, Strandweg 8, 24105 Kiel

Mietobjekt: Einliegerwohnung im UG, Dorfstraße 2, 24103 Kiel, 1 Zimmer, 32 qm
Mietbeginn: 15.03.2023
Miete: 380 € kalt, 90 € Nebenkosten, insgesamt 470 €
Kaution: 760 €
Tiere: nach Absprache`,
 s:{strasse:'Dorfstraße 2',plz:'24103',ort:'Kiel',bezeichnung:'UG',wohnflaeche:32,zimmer:1,person:'Finn Hansen',person2:null,beginn:'2023-03-15',ende:null,kaltmiete_ct:38000,bk_vz_ct:9000,hk_vz_ct:null,sonstiges_ct:null,kaution_ct:76000}},
{ n:'B3 Beschriftung über Wert', t:`Mietvertrag für Wohnungen
Vermieter
Name, Vorname
Vorlage, Bernd
Straße, Hausnummer
Tulpenweg 11
PLZ, Ort
28195 Bremen
Mieter 1
Name, Vorname
Öztürk, Selin
Geburtsdatum
09.09.1995
Mieter 2
Name, Vorname
Kowalski, Piotr
Geburtsdatum
01.01.1994
Mietobjekt
Straße, Hausnummer
Bahnhofstraße 77
PLZ, Ort
28195 Bremen
Lage im Haus
4. Etage links
Wohnfläche
58,20 m²
Mietbeginn
01.12.2021
Grundmiete monatlich
695,00 €
Vorauszahlung Betriebskosten
85,00 €
Vorauszahlung Heizung/Warmwasser
75,00 €
Gesamtmiete
855,00 €
Mietsicherheit
2.085,00 €`,
 s:{strasse:'Bahnhofstraße 77',plz:'28195',ort:'Bremen',bezeichnung:'4. Etage links',wohnflaeche:58.2,person:'Selin Öztürk',person2:'Piotr Kowalski',beginn:'2021-12-01',ende:null,kaltmiete_ct:69500,bk_vz_ct:8500,hk_vz_ct:7500,sonstiges_ct:null,kaution_ct:208500}},
{ n:'B4 Scan mit Lesefehlern', t:`Miet vertrag
Zwischen Frau Ingrid Vorlage
wohnhaft in 45127 Essen, Kettwiger Str. 20
als Vermieter und
Herrn Dirk Schulze | |
wohnhaft in 45130 Essen , Rüttenscheider Str. 101
als Mieter wird folgender Vertrag geschlossen
§1 Mieträume
Im Hause Essen Frohnhauser Str. 212 werden vermietet : 1. Etage rechts
2 % Zimmer, 1 Küche , 1 Bad
Wohnfläche 62 m?
§2 Mietzeit
Das Mietverhältnis beginnt am 01.08.2011
§3 Miete
Die Miete beträgt monatlich 41O,OO Euro
Nebenkostenvorauszahlung 100,00 Euro
für Heizung 65,00 Euro
§4 Kaution 820,00 Euro`,
 s:{strasse:'Frohnhauser Str. 212',plz:null,bezeichnung:'1. Etage rechts',wohnflaeche:null,person:'Dirk Schulze',person2:null,beginn:'2011-08-01',ende:null,kaltmiete_ct:null,bk_vz_ct:10000,hk_vz_ct:6500,kaution_ct:82000}},
{ n:'B5 Vertrag mit Fließtext', t:`Mietvertrag über eine Eigentumswohnung
Frau Prof. Dr. Clara Vorlage, Kaiserallee 90, 76133 Karlsruhe, nachstehend Vermieterin genannt,
und die Eheleute Jonas Weber und Marie Weber, derzeit Waldstraße 6, 76137 Karlsruhe, nachstehend Mieter genannt,
schließen folgenden Vertrag:
1. Die Vermieterin vermietet an die Mieter die in 76135 Karlsruhe, Kriegsstraße 250, im zweiten Obergeschoss gelegene Wohnung mit 3,5 Zimmern und einer Wohnfläche von etwa 84 m² nebst Kellerraum Nr. 4.
2. Das Mietverhältnis beginnt zum 01.04.2022 und läuft auf unbestimmte Zeit. Die Übergabe erfolgt am 30.03.2022.
3. Als Miete sind monatlich 1.120,00 Euro zu zahlen. Hinzu kommt eine Betriebskostenvorauszahlung von monatlich 240,00 Euro, die auch die Heizkosten umfasst. Die Gesamtmiete beträgt somit 1.360,00 Euro.
4. Die Mieter leisten eine Mietsicherheit von drei Monatsmieten in Höhe von insgesamt 3.360,00 Euro.`,
 s:{strasse:'Kriegsstraße 250',plz:'76135',ort:'Karlsruhe',bezeichnung:'zweiten Obergeschoss',wohnflaeche:84,zimmer:3.5,person:'Jonas Weber',person2:'Marie Weber',beginn:'2022-04-01',ende:null,kaltmiete_ct:112000,bk_vz_ct:24000,hk_vz_ct:null,sonstiges_ct:null,kaution_ct:336000}},
{ n:'B6 Stellplatz', t:`Garagenmietvertrag
Vermieter: Beispiel Immobilien GmbH, Hafenstraße 22, 20457 Hamburg
Mieter: Herr Tim Test, Birkenweg 4, 10115 Berlin
Vermietet wird die Garage Nr. 3 auf dem Grundstück Birkenweg 4, 10115 Berlin.
Beginn: 01.06.2024
Die Miete beträgt monatlich 65,00 €. Betriebskosten werden nicht erhoben.
Eine Kaution wird nicht vereinbart.`,
 s:{strasse:'Birkenweg 4',plz:'10115',ort:'Berlin',bezeichnung:'Garage Nr. 3',person:'Tim Test',person2:null,beginn:'2024-06-01',ende:null,kaltmiete_ct:6500,bk_vz_ct:null,hk_vz_ct:null,sonstiges_ct:null,kaution_ct:null}},
{ n:'C1', t:`Mietvertrag für eine Wohnung
Vermieter/in: Wohnbau Test eG, Am Stadtgraben 14, 90402 Nürnberg
Mieter/in: Frau Amelie Huber-Probe und Herr Lukas Probe
wohnhaft: Ludwigstr. 3, 90402 Nürnberg
§ 1 Mietgegenstand
Die Genossenschaft überlässt dem Mitglied die Wohnung Fürther Straße 88, 90429 Nürnberg, Vorderhaus, 1. Obergeschoss, Wohnung Nr. 14
Die Wohnung besteht aus 3 Zimmern, Küche, Bad. Größe 71,2 m².
§ 2 Beginn: Das Mietverhältnis beginnt am 01.02.2018.
§ 3 Die Miete setzt sich wie folgt zusammen:
1. Grundmiete                         498,40 EUR
2. Vorauszahlungen Betriebskosten     132,00 EUR
3. Vorauszahlungen Heizkosten          71,00 EUR
4. Zuschlag Einbauküche                25,00 EUR
Gesamtmiete                           726,40 EUR
§ 6 Die Kaution beträgt 1.495,20 EUR.`,
 s:{strasse:'Fürther Straße 88',plz:'90429',ort:'Nürnberg',wohnflaeche:71.2,zimmer:3,person:'Amelie Huber-Probe',person2:'Lukas Probe',beginn:'2018-02-01',ende:null,kaltmiete_ct:49840,bk_vz_ct:13200,hk_vz_ct:7100,sonstiges_ct:2500,kaution_ct:149520}},
{ n:'C2', t:`Mietvertrag
Vermieter: Yusuf Vorlage, Bergmannstraße 40, 10961 Berlin (nachfolgend „Vermieter“)
und
Mieter: Emma Fischer, geb. 05.05.1998, und Noah Fischer, geb. 06.06.1997 (nachfolgend „Mieter“)
schließen den nachfolgenden Mietvertrag:
§ 1 Mietobjekt
Vermietet wird in dem Gebäude Bergmannstraße 40, 10961 Berlin (Hinterhaus, 4. OG links) eine Wohnung mit 2 Zimmern, Küche, Bad, Flur.
Die Wohnfläche beträgt 54 qm.
§ 2 Mietzeit
Das Mietverhältnis beginnt am 15.10.2021. Eine Übergabe findet am 14.10.2021 statt.
§ 3 Miete
Die monatliche Nettokaltmiete beträgt 712,80 Euro.
Zusätzlich zahlt der Mieter eine monatliche Vorauszahlung auf die
- kalten Betriebskosten von 108,00 Euro
- Heizkosten von 54,00 Euro.
Die Miethöhe ist nach der Mietenbegrenzung zulässig, die Vormiete betrug 650,00 Euro.
§ 4 Kaution
Der Mieter hat eine Mietkaution in Höhe von 2.138,40 Euro zu erbringen. Er kann sie in drei Raten von je 712,80 Euro zahlen.`,
 s:{strasse:'Bergmannstraße 40',plz:'10961',ort:'Berlin',bezeichnung:'4. OG links',wohnflaeche:54,zimmer:2,person:'Emma Fischer',person2:'Noah Fischer',beginn:'2021-10-15',ende:null,kaltmiete_ct:71280,bk_vz_ct:10800,hk_vz_ct:5400,sonstiges_ct:null,kaution_ct:213840}},
{ n:'C3', t:`Untermietvertrag
zwischen
Hauptmieterin: Frau Greta Vorlage
Untermieter: Herr Milan Test
Vermietet wird 1 Zimmer (18 m²) in der Wohnung Neckarstraße 9, 70190 Stuttgart, 2. Stock.
Mietbeginn 01.03.2025, befristet bis 31.08.2025
Miete pauschal 450,00 € inklusive Nebenkosten
Kaution 450,00 €`,
 s:{strasse:'Neckarstraße 9',plz:'70190',ort:'Stuttgart',zimmer:1,beginn:'2025-03-01',ende:'2025-08-31',kaltmiete_ct:45000,bk_vz_ct:null,hk_vz_ct:null,kaution_ct:45000}},
{ n:'C4', t:`MIETVERTRAG FÜR WOHNRAUM
Vermieter:                                Mieter:
Ralf Vorlage                              Sophie Lang
Parkallee 5                               Goethestraße 21
20144 Hamburg                             22767 Hamburg
1.  Mieträume
Vermietet werden im Haus Große Elbstraße 160, 22767 Hamburg, Dachgeschoss, folgende Räume: 2 Zimmer, Küche, Duschbad
Wohnfläche ca.: 49,5 m²
2.  Mietbeginn
Das Mietverhältnis beginnt am: 01.07.2019
3.  Miete (monatlich)
Miete:                      690,00 €
Betriebskosten:             110,00 €
Heizung/Warmwasser:          60,00 €
Summe:                      860,00 €
4.  Kaution:             2.070,00 €`,
 s:{strasse:'Große Elbstraße 160',plz:'22767',ort:'Hamburg',bezeichnung:'Dachgeschoss',wohnflaeche:49.5,zimmer:2,person:'Sophie Lang',person2:null,beginn:'2019-07-01',ende:null,kaltmiete_ct:69000,bk_vz_ct:11000,hk_vz_ct:6000,sonstiges_ct:null,kaution_ct:207000}},
{ n:'C5', t:`Mietvertrag
Herr Udo Vorlage, An der Alster 3, 20099 Hamburg, als Vermieter,
und Herr Ben Klein, Deichweg 1, 21073 Hamburg, als Mieter
§ 1 Vermietet wird das Reihenhaus Zum Alten Speicher 7, 28759 Bremen, 6 Zimmer, 142 m² Wohnfläche, Garten und Garage.
§ 2 Mietbeginn ist der 1.1.2015.
§ 3 Die Miete beträgt monatlich 1.250,- EUR zuzüglich der Nebenkosten, die der Mieter direkt mit den Versorgern abrechnet.
Der Mieter zahlt jährlich 60,00 EUR für die Schornsteinreinigung.
§ 4 Die Kaution in Höhe von 2.500,- EUR ist auf das Konto DE00 0000 0000 0000 0000 00 zu überweisen.
Hamburg, 12.12.2014`,
 s:{strasse:'Zum Alten Speicher 7',plz:'28759',ort:'Bremen',wohnflaeche:142,zimmer:6,person:'Ben Klein',person2:null,beginn:'2015-01-01',ende:null,kaltmiete_ct:125000,bk_vz_ct:null,hk_vz_ct:null,sonstiges_ct:null,kaution_ct:250000}},
{ n:'K1 Kaufvertrag Eigentumswohnung', art:'kauf', t:`Urkundenrolle Nr. 88/2024
Verhandelt zu Leipzig am 14. März 2024
Vor mir, dem Notar Dr. Emil Test mit dem Amtssitz in Leipzig, Marktplatz 1, 04109 Leipzig, erschienen:
1. Herr Udo Vorlage, geb. am 02.02.1960, wohnhaft Seestraße 9, 04229 Leipzig - Verkäufer -
2. Frau Mia Muster, geb. am 03.03.1985, wohnhaft Altweg 3, 04155 Leipzig - Käufer -
Wohnungskaufvertrag
§ 1 Kaufgegenstand
Im Grundbuch von Gohlis Blatt 1234 ist eingetragen: 85,5/1.000 Miteigentumsanteil an dem Grundstück Flurstück 77/3, Gebäude- und Freifläche, Georg-Test-Straße 14, 04155 Leipzig, zu 612 m²
verbunden mit dem Sondereigentum an der Wohnung Nr. 5. Das Gebäude wurde 1908 errichtet und 1996 saniert.
§ 3 Kaufpreis
Der Kaufpreis beträgt 245.000,00 € (in Worten: zweihundertfünfundvierzigtausend Euro).
Davon entfallen auf mitverkaufte Küche 5.000,00 €.
Der Kaufpreis ist fällig am 15.05.2024.
§ 4 Besitzübergang
Besitz, Nutzungen, Lasten und Gefahr gehen mit Ablauf des 31.05.2024 auf den Käufer über.`,
 s:{strasse:'Georg-Test-Straße 14',plz:'04155',ort:'Leipzig',kaufpreis_ct:24500000,kaufdatum:'2024-05-31',mea:85.5,baujahr:1908,kaufnebenkosten_ct:null,gebaeudeanteil:null}},
{ n:'K2 Grundbuchauszug', art:'kauf', t:`Amtsgericht Musterstadt
Grundbuch von Musterstadt Blatt 5521
Bestandsverzeichnis
Lfd. Nr. 1 Flur 3 Flurstück 118/4 Gebäude- und Freifläche, Rosenweg 8 743 m²
Erste Abteilung
1 Hans Beispiel, geb. 11.11.1955, Auflassung vom 04.05.1998, eingetragen am 20.07.1998
Dritte Abteilung
Grundschuld ohne Brief zu 150.000,00 DM für die Testbank AG`,
 s:{strasse:'Rosenweg 8',kaufpreis_ct:null,kaufdatum:null,baujahr:null}},
{ n:'K3 Mehrfamilienhaus', art:'kauf', t:`Kaufvertrag über ein Mietwohngrundstück
Verkäuferin: Erbengemeinschaft Vorlage, vertreten durch Rolf Vorlage, Kirchplatz 2, 50667 Köln
Käufer: Muster Grundbesitz GbR, Hansaring 10, 50670 Köln
Kaufobjekt: Mehrfamilienhaus Venloer Straße 301, 50823 Köln, 8 Wohnungen, Baujahr 1957
Kaufpreis: 1.480.000,- EUR
Der Kaufpreis ist zahlbar bis 30.09.2025. Übergabetag ist der 01.10.2025.
Der Käufer trägt Grunderwerbsteuer von 6,5 % und Notarkosten. Kaufnebenkosten ca. 148.000,00 EUR
Vom Kaufpreis entfallen 35 % auf Grund und Boden und 65 % auf das Gebäude.`,
 s:{strasse:'Venloer Straße 301',plz:'50823',ort:'Köln',kaufpreis_ct:148000000,kaufdatum:'2025-10-01',baujahr:1957,gebaeudeanteil:65,kaufnebenkosten_ct:14800000}},
{ n:'V1 Police Spalten', art:'versicherung', t:`Test Versicherungen AG
Postfach 10 20 30, 80333 München
Frau Mia Muster
Altweg 3
20095 Hamburg
Versicherungsschein
Verbundene Wohngebäudeversicherung
Versicherungsnummer   GEB-88 1234 567
Versicherungsnehmer   Mia Muster, Altweg 3, 20095 Hamburg
Versicherungsort   Birkenweg 4, 10115 Berlin
Versicherungsbeginn   01.07.2023, 12 Uhr
Versicherungsablauf   01.07.2026, 12 Uhr
Versicherte Gefahren: Feuer, Leitungswasser, Sturm, Hagel. Haftpflichtversicherung ist nicht enthalten.
Beitrag netto   812,00 EUR
Versicherungsteuer 16,34 %   132,68 EUR
Beitrag brutto jährlich   944,68 EUR
Selbstbeteiligung je Schaden 500,00 EUR
Baujahr 1965, Wohnfläche 420 m²`,
 s:{art:'Wohngebäude',gesellschaft:'Test Versicherungen AG',police:'GEB-88 1234 567',beitrag_ct:94468,ablauf:'2026-07-01',strasse:'Birkenweg 4',plz:'10115',ort:'Berlin',baujahr:1965}},
{ n:'V2 Beitragsrechnung', art:'versicherung', t:`Muster Allgemeine Versicherung a.G.
Beitragsrechnung zur Haus- und Grundbesitzerhaftpflichtversicherung
Vertragsnummer: 77.123.456.7
Risikoort: Venloer Straße 301, 50823 Köln
Zeitraum 01.01.2026 bis 31.12.2026
Zu zahlender Beitrag: 186,40 €
fällig am 01.01.2026
Bitte überweisen Sie auf IBAN DE00 0000 0000 0000 0000 00
Deckungssumme 10.000.000 €`,
 s:{art:'Haus- und Grundbesitzerhaftpflicht',gesellschaft:'Muster Allgemeine Versicherung a.G.',police:'77.123.456.7',beitrag_ct:18640,faellig:'2026-01-01',ablauf:null,strasse:'Venloer Straße 301',plz:'50823',ort:'Köln'}},
{ n:'D1 Darlehen Tabelle', art:'darlehen', t:`Sparkasse Musterland
Am Markt 4, 12345 Musterstadt
Darlehensvertrag
mit gebundenem Sollzinssatz
Darlehensnehmer: Mia Muster, Altweg 3, 20095 Hamburg
Darlehenskonto-Nr. 600 123 4567
Nettodarlehensbetrag   320.000,00 EUR
Sollzinssatz   3,85 % p.a. gebunden bis 30.06.2034
Effektiver Jahreszins   3,97 %
Anfängliche Tilgung   2,50 % p.a.
Monatliche Leistungsrate   1.693,33 EUR
Bereitstellungszinsen 0,25 % monatlich ab 01.01.2025
Die erste Rate ist fällig am 30.08.2024
Auszahlung am 01.07.2024
Voraussichtliche Restschuld am Ende der Sollzinsbindung 226.418,00 EUR
Sondertilgung bis 5,00 % jährlich möglich`,
 s:{bank:'Sparkasse Musterland',vertragsnr:'600 123 4567',betrag_ct:32000000,rest_ct:null,zinssatz:3.85,rate_ct:169333,tilgung_satz:2.5,auszahlung:'2024-07-01',erste_rate:'2024-08-30',zinsbindung_bis:'2034-06-30'}},
{ n:'D2 Jahreskontoauszug', art:'darlehen', t:`Musterbank AG
Darlehen Nr. 99887766
Jahreskontoauszug 2025
Ursprungsbetrag 250.000,00 EUR
Restschuld zum 31.12.2025   187.432,10 EUR
Gezahlte Zinsen 2025 3.812,44 EUR
Gezahlte Tilgung 2025 8.187,56 EUR
Zinssatz 1,95 %
Rate monatlich 1.000,00 EUR
Zinsfestschreibung bis 31.03.2030`,
 s:{bank:'Musterbank AG',vertragsnr:'99887766',betrag_ct:25000000,rest_ct:18743210,zinssatz:1.95,rate_ct:100000,tilgung_satz:null,zinsbindung_bis:'2030-03-31'}},
{ n:'W1 Einzelwirtschaftsplan', art:'weg', t:`Hausverwaltung Test GmbH, Hafenallee 3, 28217 Bremen
Einzelwirtschaftsplan 2026
WEG Osterdeich 144, 28205 Bremen
Eigentümer: Mia Muster, Altweg 3, 20095 Hamburg
Wohnung Nr. 6   Miteigentumsanteil 112,5/1.000
Betriebskosten umlagefähig 1.980,00 EUR
Verwaltungskosten 312,00 EUR
Zuführung zur Erhaltungsrücklage 540,00 EUR
Gesamt jährlich 2.832,00 EUR
Monatliches Hausgeld 236,00 EUR ab 01.01.2026`,
 s:{strasse:'Osterdeich 144',plz:'28205',ort:'Bremen',bezeichnung:'Wohnung Nr. 6',mea:112.5,hausgeld_ct:23600,ruecklage_ct:'unsicher'}},
{ n:'W2 Hausgeldabrechnung', art:'weg', t:`Hausgeldabrechnung 2025
Wohnungseigentümergemeinschaft Rosenweg 8-10, 12345 Musterstadt
Verwalterin: Muster Verwaltung GmbH, Hauptstraße 1, 12345 Musterstadt, bestellt ab 01.01.2024 bis 31.12.2026
Einheit WE 12, 45/1.000 MEA
Ihre Hausgeldvorauszahlungen 3.000,00 EUR
Ihr Anteil an den Kosten 3.214,50 EUR
Nachzahlung 214,50 EUR
Stand der Erhaltungsrücklage zum 31.12.2025: 61.200,00 EUR`,
 s:{strasse:'Rosenweg 8-10',plz:'12345',ort:'Musterstadt',bezeichnung:'WE 12',mea:45,hausgeld_ct:null,ruecklage_stand_ct:6120000,verwalter_bestellt_ab:'2024-01-01',verwalter_bestellt_bis:'2026-12-31'}},
{ n:'K4 Scan', art:'kauf', t:`Grundstückskaufvertrag
zwischen den Eheleuten Karl und Eva Vorlage, Bergstr. 7, 45127 Essen, nachstehend Verkäufer,
und Herrn Tim Test, Hauptstr. 90, 45130 Essen, nachstehend Käufer
§ 1 Der Verkäufer verkauft das in Essen, Frohnhauser Straße 212, gelegene Grundstück, bebaut mit einem im Jahre 1934 errichteten Mietshaus.
§ 2 Der Kaufpreis beträgt EUR 690.000,00. Hiervon entfallen auf Inventar EUR 2.000,00.
§ 3 Die Übergabe erfolgt am 1. April 2025. Von diesem Tage an gehen Nutzen und Lasten über.`,
 s:{strasse:'Frohnhauser Straße 212',kaufpreis_ct:69000000,kaufdatum:'2025-04-01',baujahr:1934}},
{ n:'V3 Bündel', art:'versicherung', t:`Beispiel Assekuranz VVaG · Teststraße 1 · 20095 Hamburg
Nachtrag zum Versicherungsschein Nr. 5567-8890-1
Versicherungsnehmer: WEG Osterdeich 144, vertreten durch Hausverwaltung Test GmbH, Hafenallee 3, 28217 Bremen
Gebäudeversicherung für das Wohn- und Geschäftshaus
Versichertes Objekt: Osterdeich 144 in 28205 Bremen
Vertragsbeginn 01.01.2022   Hauptfälligkeit: jeweils 01.01.
Nächste Fälligkeit 01.01.2027
Der Vertrag läuft bis 01.01.2028 und verlängert sich
Versicherungssumme Wert 1914: 85.000 Mark
Jahresbeitrag einschl. 16,34 % Versicherungsteuer: 3.918,22 EUR
Zahlweise: jährlich`,
 s:{art:'Wohngebäude',gesellschaft:'Beispiel Assekuranz VVaG',police:'5567-8890-1',beitrag_ct:391822,faellig:'2027-01-01',strasse:'Osterdeich 144',plz:'28205',ort:'Bremen'}},
{ n:'D3 Fließtext', art:'darlehen', t:`Volksbank Teststadt eG, Bahnhofsplatz 1, 12345 Teststadt
Immobiliar-Verbraucherdarlehensvertrag Nr. 2024/778-1
1. Die Bank gewährt dem Darlehensnehmer ein Darlehen über 180.000,00 Euro.
2. Das Darlehen ist mit jährlich 4,10 % zu verzinsen (gebundener Sollzinssatz). Der Sollzinssatz ist bis zum 31.10.2033 gebunden.
3. Das Darlehen ist mit anfänglich 3 % jährlich zuzüglich ersparter Zinsen zu tilgen.
4. Die monatliche Rate beträgt 1.065,00 Euro, erstmals fällig am 30.11.2023.
5. Bearbeitungskosten fallen nicht an. Beleihungswert 260.000,00 Euro.`,
 s:{bank:'Volksbank Teststadt eG',vertragsnr:'2024/778-1',betrag_ct:18000000,rest_ct:null,zinssatz:4.1,rate_ct:106500,erste_rate:'2023-11-30',zinsbindung_bis:'2033-10-31'}},
{ n:'W3 Teilungserklärung', art:'weg', t:`Teilungserklärung
für das Grundstück Rosenweg 8, 12345 Musterstadt
Das Eigentum wird in folgende Miteigentumsanteile geteilt:
Nr.   Einheit   MEA   Wohnfläche
WE 1   Erdgeschoss links   131/1.000   71,20 m²
WE 2   Erdgeschoss rechts   129/1.000   70,10 m²
TE 3   Laden   90/1.000   55,00 m²`,
 s:{strasse:'Rosenweg 8',plz:'12345',ort:'Musterstadt',ruecklage_stand_ct:null}},
{ n:'W4 Hausgeldbescheid', art:'weg', t:`Hausgeld ab 01.01.2026
WEG Hansaring 10, 50670 Köln
Sehr geehrte Frau Muster, für Ihre Wohnung Nr. 4 (88/1.000) sind monatlich zu zahlen:
Bewirtschaftungskosten 210,00 EUR
Beitrag zur Rücklage 45,00 EUR
Hausgeld monatlich 255,00 EUR`,
 s:{strasse:'Hansaring 10',plz:'50670',ort:'Köln',bezeichnung:'Wohnung Nr. 4',mea:88,hausgeld_ct:25500,ruecklage_ct:4500}},
];
