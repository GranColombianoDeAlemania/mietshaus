# Mietshaus – Roadmap

A personal Mac app with Win-CASA's range of features. It uses its own code and its own data model.
Win-CASA (template database `../db/schema.sql`, form inventory `../forms_own.txt`) is used only
to learn which features, fields and calculations exist.

Two modes, kept separate but linked:
- **Mietverwaltung** – orange accent
- **WEG-Verwaltung** – green accent
- **Projekte** – slate blue accent
- Mixed houses (rental and WEG together) appear in both modes; each unit shows its tenant and its owner.

## Phases

| # | Area | Contents (Win-CASA counterpart) | Status |
|---|------|---------------------------------|--------|
| 1 | Grundgerüst & Stammdaten | Mode switch, objects (OBJEKTE), units (WOHNUNG), address book, tenancies (BEWOHNER), ownership (EIGENTUEMER), allocation keys + shares (EUSCHLU/ANTEILE) | done (v0.1) |
| 2 | Zähler | Meters, readings, meter replacement, conversion factors (ZAEHLERSTAMM/ZAEHLERSTAND) | done |
| 3 | Buchhaltung | Chart of accounts (SKR03/04-like), posting, split postings, journal, account statement, balance list, posting templates (BUCHUNG/SPLITBUCH/BUCHVORL) | done |
| 4 | Sollstellung & OP | Rent/house-money charges, open items, payment assignment, direct-debit runs, dunning (SOLLGEST/MAHN*) | done |
| 5 | Bank | CAMT.053/MT940 import, learning auto-assignment, SEPA XML (pain.001/pain.008), mandates | done |
| 6 | Abrechnungen Miete | Service-charge statement, CO2 cost split, §35a, heating costs, adjustment of advance payments (NKMASTER/NKDETAIL/HK_*) | done |
| 7 | Abrechnungen WEG | House-money statement, budget plan, reserves, asset statement (WIPL/RUECK*) | done |
| 8 | Miete extras | Deposit incl. interest, indexed and stepped rent, rent increase, keys, insurance | done |
| 9 | WEG extras | Meetings, votes, resolution register, advisory board, sub-communities | done |
| 10 | Dokumente | Letter/mail-merge templates, PDF output, document archive, lists/reports | done |
| 11 | CRM | Cases, tasks, appointments, calls, e-mail archive | done |
| 12 | Export & System | DATEV export, CSV/Excel, backup, users/rights | done |
| 13 | Optional | Not built: online banking (FinTS/HBCI), tenant portal/app, AI assistant, TWAIN scanning, telephony, Outlook sync, multi-user server, report designer | open |

## Version 0.3 – smarter

| Area | Contents | Status |
|------|----------|--------|
| Dokumente | Postfach (drag & drop, folder, e-mail), OCR, field recognition, duplicates, full-text search, invoices | done |
| Claude | MCP connection for Claude Desktop (no API key): inbox processing, filing, booking, master data, projects, hints | done |
| Cockpit | Automatic monthly charges, rule-based hints with snooze/done, key figures, cash-flow chart | done |
| Projekte | Third mode: projects with Gantt, dependencies, quotes/orders/invoices, budget forecast, year plan | done |
| Auswertungen | Yield per object, Anlage V (inflow principle, AfA), cost take-over from external WEG statements | done |
| Bank | Returned debits detected (with case), outgoing payments matched to open invoices | done |
| NAS-Sync | Replaced in 0.10 by the Mietshaus server on the NAS (one database, no merge) – see below | replaced |

## Version 0.6 – linked and checked

| Area | Contents | Status |
|------|----------|--------|
| Navigation | Every name, unit, contract and account is a link; detail pages for person, unit, contract and account; back/forward (⌘[ ⌘], swipe), breadcrumb, hover cards, unit tree in the sidebar, right-click menu, files dropped onto records | done |
| Design | Calm anthracite sidebar, off-white pages, hairlines instead of shadows, thin large figures; accent per mode | done |
| Miete | Partial month per contract (by day / full month / from the next month); first month never due before moving in; 3rd working day with public holidays per state; VAT for commercial lettings; instalment plans; notice assistant with letters; permanent invoices | done |
| Briefe | Model letters (certificates, Wohnungsgeberbestätigung, reminders, warnings, announcements) and checked letters for § 558, § 557b, § 557a, § 559 and § 560 Abs. 4; letters to a contract address every tenant | done |
| Prüfung | Check report (about 35 checks), checks before a service-charge statement (deadline, non-allocable costs, cable TV, fibre fee, CO₂, heating share, vacancy), year-end assistant | done |
| Steuer | 15 % rule (net per booking, exact with e-invoices), § 82b distribution, tax adviser package (ZIP), VAT overview (Kz 81/86/66/83) | done |
| E-Rechnung | ZUGFeRD/Factur-X (XML inside the PDF) and XRechnung (CII and UBL): exact amounts, VAT, IBAN, line items; readable view; input tax when booking | done |
| Tests | `scripts/rechentest.cjs` builds a sample house and recomputes every figure independently; `scripts/klicktest.cjs` opens every page, clicks the buttons and checks PDFs and SEPA XML (ISO 20022 schemas) | done |

### 0.6.1 – charges follow the contract

| Area | Contents | Status |
|------|----------|--------|
| Sollstellung | Saving a contract, a rent change, a notice or an accepted applicant books the charges of the automatic range at once (not only at the next hourly run) and rebooks months that no longer match amounts, start, end or part-month rule; older months only after asking, locked or hand-cancelled months never; months before the automation are offered for a new contract or a new start date | done |
| Anzeige | Payment form shows the tenant account (due, after this payment, next charge) and warns when a rent payment goes to an income account; contract page shows the next charge, credit and charges due today; deviations on the contract page, the Sollstellung page and in the check report | done |
| Sonstiges | A contract carrying only automatic charges can be deleted; prepared statements are cached (lists, contract pages and check report about 3× faster); nested transactions run inside the outer one | done |

## Version 0.7 – key figures and self-use

Built from the pick S2 K1–K7 K9 M1–M5 M7 E1–E5 N1–N5 Z1 (proposal https://claude.ai/artifact/FFcjQB583kkXcYPArk5UvP), with small gauges and one
size for all key figure tiles. Not picked: S1/S3, K8 yield gauge per object, K10 cockpit layout, M6 advance payment coverage, N6 own account for
self-use, N7 change assistant, Z2 explanation on every figure.

| Area | Contents | Status |
|------|----------|--------|
| Cockpit | Rent received this month as a ring (paid share of this month's charges, oldest first; who still owes), let area-days of 12 months without self-use and the cold rent lost to vacancy, arrears by age with § 543 flag, 90-day bank balance forecast (rents at each tenant's paid share and delay, loan instalments, insurance, last year's recurring costs; lowest point), year-to-date against last year, rent increase radar (§ 558 up to the comparative rent within cap and waiting periods, index, next step; „Vorbereiten“ fills in the adjustment), deadlines of 90 days, costs of the year by type; consumption jumps of ± 40 % as hints | done |
| Mieter | Payment score 0–100 with its formula, 24-month payment calendar by year, account history, tenancy facts with next steps (§ 558 date and amount, longer notice period), rent per m² against house average and rent index, deposit ring; payment behaviour also on the contract page | done |
| Einheit | Occupancy timeline with vacancy and its lost rent, cold rent charged/paid and the unit's own costs per year, consumption per m² against the house and last year, cost of the last change of tenant, rent per m² | done |
| Haus | House view by floor (let, arrears, notice, self-used, vacant) on the fact sheet and small on the cockpit tiles | done |
| Selbstnutzung | Periods with household size per unit; not vacant anywhere; service-charge statement with the landlord's own share (real household size under per-person keys); Anlage V only for the rented part (area and day; costs booked for a rented unit fully, for the own flat not at all; interest by area or own share), 15 % rule for the rented part; yield of the rented part or as if let; what the own flat costs per month; check report finds overlaps with tenancies | done |
| Buchungen | Costs can name the unit they concern (also afterwards and through Claude); receipts and projects of a unit count as well | done |
| Listen | Mini rings in the tenant list (payment score) and the unit list (occupancy), rent per m² coloured against the rent index | done |
| Tests | Calculation test section 16: every new figure recomputed on its own (FIFO payments, area-days, person-days, forecast events) | done |

## Version 0.8 – rent is a monthly amount

From the report of 17.10.2026 („800 € warm, 500 € gezahlt = 300 € offen, nicht anteilig täglich“) and the pick „1 ja, 2 ab dem 1. – änderbar bei
Einzug am 10. oder 15., 3 V1“.

| Area | Contents | Status |
|------|----------|--------|
| Sollstellung | Rent and house money are always full monthly amounts: the month of moving in or out is charged in full, never by day; moving in mid-month the contract may say „from the next month“; a tenancy's rent month can run from the day of moving in (e.g. 15th to 14th, due on the 3rd working day of that rent month or on a fixed day); charge texts and open items name such rent months | done |
| Umstellung | Existing contracts with „tagegenau“ become „voller Monat“; months booked by day are rebooked once at the first start (locked or hand-cancelled months stay and appear in the check report); the cockpit says what was rebooked | done |
| Mieterwechsel | A month charged twice on a change in mid-month is flagged in the contract form (one click: „from the next month“), on the contract page and in the check report; accepting an applicant after a move-out in the same month starts the rent with the next month | done |
| Abrechnung | Tenants count for the rent months they pay for (moving in on the 15th with a full month: from the 1st), per contract switchable to the days lived there; contracts charged for the same days split at the move-in day; WEG owners likewise; a special levy goes to the owner on its date | done |
| Betriebskosten (V1) | Per tenancy: advance payment, flat fee (own income account 60025, no statement) or included in the rent (no separate amount); for flat fee and inclusive rent only heating and hot water are settled, the landlord bears the rest; letters, Anlage V (flat fee counts as Umlagen), rent comparison and § 558 radar (gross rent not compared with the rent index) follow | done |
| Kennzahlen | Vacancy costs whole months without any rent charge; „as if let“ counts whole months of self-use | done |
| Tests | Calculation test section 17: Julian's case with every start and end, rent month from the 15th and the 31st, tenant change, statements by months and days, flat fee and inclusive rent, conversion of a 0.7 database | done |

### 0.8.1 – part months as an option

From the pick „1 ja 2 ok aber als option“: a tenancy can say „anteilig bis Monatsende“ for the month of moving in (by days from the move-in day,
or an agreed amount split like the monthly amounts) and „anteilig bis zum Auszugstag“ for the month of moving out; the standard stays the full
month. Charges name the days („Miete 10/2026 (20.10.–31.10.)“), arrears stay per charge, statements count from / up to those days, a vacancy
counts the unpaid days of such a month; the form shows the first and last amount. Calculation test: 441 checks.

## Version 0.9.1 – review fixes

From the review of 27.10.2026 („2. bitte beheben, aber so dass Versionen von mehreren Usern nächstens nur die aktuellste Information
benutzen; sonst alle Punkte so angenommen“, pick „Beides“).

| Area | Contents | Status |
|------|----------|--------|
| Datum | Today, the current month and deadlines in local time (electron/zeit.cjs, src/api.ts, SQL `date('now', 'localtime')`); before, the UTC date put a booking made at 0:30 on 1 January into the previous year | done |
| Sicherung | Restore checks the file (database? Mietshaus? damaged? newer version?), compares its state (newest change, device) with the data in use, warns about older backups and offers the newest backup of the same data set; the backup is migrated beside the database before replacing it, failures put the old state back. Daily automatic backups (14 days + 12 months) and a copy before every schema update, in `sicherungen` next to the database | done |
| Mehrere Nutzer | Every record carries time (UTC) and device of its last change, the log the device, the data set an id (schema 0.9.1). Basis for merging copies of several users record by record with the newest change winning; deletions are in the log. Merge itself: open | prepared |
| Technik | One running instance; charges worked out and booked in one IMMEDIATE transaction (app and Claude at the same time); a contract and its charges saved together; a database from a newer version is not opened; the MCP server follows a restored database; Electron 44.10 and MCP SDK 1.32.2 (npm audit clean); `codesign` on the Mac with an own certificate (MIETSHAUS_SIGNATUR) so the mail password survives updates; an unreadable mail password is reported; an error on one page no longer blanks the window | done |
| Oberfläche | Arrears tile legend, ring labels, vacancy text without known rent, one date in the index rent check, account picker with search, app dialogs instead of confirm/alert, favourites and visible group arrows in the sidebar, done first steps folded, cockpit names its scope, empty inbox explains intake | done |
| Claude | Bookings, contracts, contract ends and changes to persons (bank details) only as proposals, accepted or rejected in the app („Vorschläge von Claude“, hint in the cockpit; can be switched off). Every log entry can be undone while the record was not changed afterwards; bookings by reversal | done |
| Entwicklung | Git; `npm test` (type check, calculation, backup, Claude/undo tests), `npm run test:klick`; database function names typed in `call()`; one HTML-to-PDF path | done |
| Offen | pain.001/pain.008 schemas for the click test (XSD files from ISO 20022 not in the repository); merge of several users' copies | open |

## Version 0.10 – server on the NAS

From the pick „Ja, planen“ of 28.10.2026 (Synology with Container Manager, 2–3 users with the same rights, local mode
stays, also in the browser). Instead of merging copies of several users there is one database on the NAS.

| Area | Contents | Status |
|------|----------|--------|
| Kern | PDF reading with pdf.js in Node (`electron/pdf.cjs`, scans rendered with @napi-rs/canvas), OCR without a browser window; HEIC with sips or heic-convert; source, device and user of every change from `temp.kontext` (schema 21: `benutzer`, `sitzungen`, `geaendert_benutzer`, `protokoll.benutzer`) | done |
| Server | `server/server.cjs` (node:http): database API over `POST /api/call`, login with scrypt and session cookie, lockout per login, first user, user management, Server-Sent Events, upload and analysis, documents only for logged-in users, filing, tax package, backup download and restore in two steps, inbox folder, mail (password AES-GCM with key file), monthly charges and daily backup | done |
| Oberfläche | `src/bruecke.ts`: the same `window.hv` over HTTP for browser and Mac app; login and first-user screen, users, connection, restore dialog; browser stand-ins (download, print dialog for PDFs, own context menu); phone layout with slide-in menu below 800 px | done |
| Mac-App | Window onto a server: embedded on 127.0.0.1 with a token (local mode) or the NAS address; desktop extras in `electron/desktop.cjs` (PDF, save dialogs, opening documents, native menus, Claude Desktop); one-time transfer of a Mac's data and documents into an empty server | done |
| Claude | Tools in `electron/mcpWerkzeuge.cjs`; on the server under `/mcp` (Streamable HTTP, Claude token per user, changes logged as „Claude“ for that user); on the Mac `mcp.cjs` forwards stdio to the server | done |
| Betrieb | `Dockerfile` (node 24 slim, no Electron), `compose.yaml` for Container Manager (port only on 127.0.0.1, Tailscale serve in front), GitHub Action builds amd64/arm64 to ghcr.io, `ANLEITUNG-NAS.md` | done |
| Tests | `scripts/servertest.cjs` (HTTP, users, events, upload, restore, local mode), Claude test also through the server and the forwarding, click and screenshot tests through the embedded server (`scripts/harness.cjs`), container checked locally (OCR of a scan and the inbox folder under Linux) | done |
| Offen | Checks on the real Synology (checklist in ANLEITUNG-NAS.md); pain.001/pain.008 schemas for the click test | open |

## Version 0.11 – updates, traffic light, working together

From the pick of 28.10.2026 („Paket 1 – ich will nichts bezahlen; Paket 2 so ok; Paket 3 so ok“).

| Area | Contents | Status |
|------|----------|--------|
| Updates | GitHub Action „Bauen“: tests on every push, image `latest` from master only when green; a tag vX.Y.Z builds image X.Y.Z / X.Y / `stable` and a release with the Mac app (+ SHA-256); compose uses `stable`, nightly update by the DSM task scheduler; the server tells about a newer version; the Mac app updates itself from the release without a paid certificate (checksum, signature, swap after quitting; `scripts/updatetest.sh`); an app too old for the server says so | done |
| Ampel | Traffic light in the header (green connected and up to date, yellow working/reconnecting/reading documents, red no connection, grey local) with details; sign of life from the server every 15 s | done |
| Zusammenarbeit | Conflict protection when two users edit the same record (409 with name; overwrite on purpose or see the new state); cases assigned to a user, „Meine Aufgaben“ in the cockpit | done |
| Status | Status page: version/update, automatic backup, monthly restore test, space, text recognition, signed-in devices with log-out; cockpit warnings about backups | done |
| E-Mail | Sending mails via SMTP with archive documents attached; every mail sent filed as .eml in the archive | done |
| Mitteilungen | Web Push (browser, iPhone/iPad home-screen app; manifest, service worker, icons) and macOS notifications in the app: new documents, assigned cases, morning overview, backup problems | done |
| Passkeys | Login with Touch ID / Face ID / security key (WebAuthn), password stays | done |
| Offen | FinTS (automatic bank statements) – own plan; checks on the real Synology and iPhone (checklist in ANLEITUNG-NAS.md) | open |

## Version 0.12 – invitations and a new face

| Area | Contents | Status |
|------|----------|--------|
| Einladen | Invite a person: user without password plus a one-time link (14 days) to set it; the same link resets a forgotten password. Package from the Mac app: zip with Mietshaus.app, personal guide (Tailscale, app, iPhone) and a „Mit Mietshaus verbinden“ link; `mietshaus://verbinden?adresse=…&einladung=…` connects the app after asking | done |
| Logo | House with a capybara in the door (resources/logo.svg); Mac icon, sidebar, login, browser tab, home screen (`scripts/icons.cjs`) | done |
| Ersteinrichtung | Field „Benutzername wählen“ with explanation | done |

### 0.12.1 – fixes

| Area | Contents | Status |
|------|----------|--------|
| Logo im Container | The image built the interface without `public/`: no logo, icons, manifest or service worker on the NAS (push did not work either). Dockerfile copies it and fails the build without them; a missing file is a 404 instead of the page | done |
| Hausnummer | Street and house number in two fields (objects, address book, manager), stored together as one line for letters and e-invoices | done |
| Browser | Letter/PDF tab blocked by Safari: a button opens it; failed page loads show why; object list says „lädt …“ while loading; shortcut hint per platform | done |

## Version 0.13 – calendar and a locked-down container

| Area | Contents | Status |
|------|----------|--------|
| PLZ | Postcode fills the place (objects, address book, manager); GeoNames DE, CC BY 4.0 (`scripts/plz.cjs` → `src/plz.json`, loaded on first use) | done |
| Kalender | Page Kalender (month grid, list on phones): appointments, deadlines, due cases (filter „nur meine“), project tasks, moves – db `kalender(von, bis)`. Cockpit „Nächste 14 Tage“ | done |
| Kalender-Abo | Secret link per user `/kalender/<token>.ics` (only the hash stored, new link stops the old one); no amounts, no tenant names | done |
| Änderungsinfo | „Zuletzt geändert von … am …“ in every edit dialog (`aenderungsNamen`) | done |
| Härtung | compose: read_only, tmpfs /tmp, cap_drop ALL, no-new-privileges, memory/pids limits; CI starts the image that way (`scripts/rauchtest.sh`: status, logo, user, receipt OCR) before publishing; Trivy scan in the summary; `npm audit` stops on high; Dependabot | done |

## Version 0.14 – photos, reading offline, server warnings

| Area | Contents | Status |
|------|----------|--------|
| Fotos | „Foto“ opens the phone's camera (`capture`), in every gallery, at a case (`dokumente.vorgang_id`, gallery in the case dialog) and in the handover | done |
| Beleg-Foto | „Beleg fotografieren“ (cockpit, inbox, invoices): upload, OCR, then the document dialog to book | done |
| Zählerfoto | `/api/zaehlerfoto`: photo filed with house/unit, digits read (black/white, two passes, digits only), candidates checked against the last reading (`electron/zaehlerfoto.cjs`); proposals as buttons, photo kept with the reading (`zaehlerstaende.dokument_id`) | done |
| Offline lesen | Server marks reading calls (`X-Lesend`); answers kept per user in IndexedDB (`src/offline.ts`), shown without a connection with a red bar; service worker keeps the page; cleared on logout or another user | done |
| Serverwarnungen | Push kind `server`: little space, no backup for two days, new version installed (once a day each) | done |
| Fix | Context writes were counted as changes: every read sent „aktualisiert“, so open windows made each other reload | done |

## Version 0.15 – fetching transactions from the bank (FinTS)

| Area | Contents | Status |
|------|----------|--------|
| FinTS | `electron/fints.cjs` with lib-fints 1.5.2 (LGPL, unchanged dependency): set up per object account (bank code, FinTS address, user id encrypted, TAN method, account by the object's IBAN), fetch statements with pushTAN or TAN; PIN never stored, held at most 10 minutes for the running process | done |
| Import | Transactions go through the same proposals as CAMT/MT940 files (`bankVorschlaege`), stable references so a second fetch recognises what is booked | done |
| Registrierung | Product number from the DK (free, `ANLEITUNG-FINTS.md`) in the bank dialog or `MIETSHAUS_FINTS_PRODUKT`; until then „Registrierung ausstehend“ | waiting for the number |
| Test | `scripts/fintstest.cjs` against a played bank (TAN method choice, pushTAN pending then approved, wrong PIN, account choice, duplicates) | done |

## Version 0.16 – invoices in detail, recycle bin

| Area | Contents | Status |
|------|----------|--------|
| Rechnungssteller | `electron/belege.cjs: stellerErkennen` reads letterhead and imprint (name with legal form, address, phone, e-mail, web, VAT id, tax number, register, managing director, bank, IBAN, BIC); own addresses (manager, objects, tenants) excluded; e-invoices exact; contact found by VAT id/IBAN/e-mail/name or created from the sender (`kontaktAusSteller`); contacts carry `ust_id`, `steuernr`, `web` | done |
| MwSt | `steuerErkennen`: rates with net and VAT from „zzgl./inkl./enthaltene MwSt“, VAT tables and several rates; 0 % for § 19 UStG and tax-free; only kept when it adds up to the gross amount, else empty | done |
| Positionen | `positionenErkennen`: items between table head and sums with quantity, unit, amount and kind (labour, travel, material); labour share gross for § 35a (`lohnBerechnen`, only when the items add up); editable in the document form; in the full-text search | done |
| Buchen | `belegAufteilung` / `belegBuchen` (app and Claude): input tax per rate and deductible share, never guessed without known VAT; labour share on the posting (`buchungen.p35a_ct`, carried into reversals) | done |
| § 35a | Statements count the labour share of postings that have one, the full amount of the others (as before), with a check hint | done |
| Papierkorb | Deleting puts documents in a recycle bin (status `papierkorb`, 30 days, then removed with file and previews); delete icon per inbox row, batch delete, „Duplikat löschen“; the same file uploaded again comes back; Claude tool `dokument_loeschen` (not for booked documents) | done |
| Claude | `dokument_ablegen` takes sender, VAT, items and labour share; instructions ask to complete them from the page image | done |
| 0.16.1 Firmenname | Name cut after the legal form and at imprint words (Sitz, Registergericht, Tel. …); order: sender line above the window, letterhead with legal form, largest writing at the top (OCR line heights), imprint, first line; checked against the e-mail/web domain, else marked „unsicher“; learnt from the matching contact or the newest filed document with the same VAT id/IBAN/e-mail | done |
| 0.16.2 Kontakte & Duplikate | Filing or booking an invoice makes its sender a contact (found first by VAT id, IBAN, e-mail or name without legal form – never twice); the same invoice twice (same number, amount, date if known, sender by name/contact/VAT id) is marked in the inbox and refused when filing, batch filing, drag & drop and booking (app and Claude) once a copy is filed or booked | done |

## Version 0.17 – work basket, tasks, bell, faster on every device

| Area | Contents | Status |
|------|----------|--------|
| Architektur | Pages load on first use (`React.lazy`, main bundle 846 → 385 kB, frequent pages preloaded); `useLoad` on a TanStack Query cache (instant on revisit, refreshed in the background, cleared on sign-out) | done |
| Bausteine | Radix dialogs for every window (`Fenster` in `ui.tsx`: focus kept, Escape, stacked windows), Radix popover for the bell; Lucide symbols instead of emoji (`icons.ts`); `Tabelle.tsx` with TanStack Table + Virtual (sorting, quick filter, arrow keys, virtual from 200 rows) for the journal and all simple lists | done |
| Arbeitskorb | `Arbeitskorb.tsx`: queue left, work right, J/K, the next item opens after filing/booking; phone: list ↔ item; inbox rebuilt on it („Ablegen und weiter“) | done |
| Aufgaben | New page across all houses: board (drag, status menu on phones) and work basket; filters mine/house/person/due; comments and status history with names; assignments logged; daily reminder (due tomorrow/overdue) | done |
| Glocke | `mitteilungen` table per user, every notification also kept there; bell with unread count, mark read, jump to target; new kinds `faellig`, `kommentar` | done |
| Fotos | Photos uploaded at a house/unit/case/project are filed at once as „Foto“; EXIF time → date and title; house location saved on the spot, phone camera button files at the house within 150 m, else inbox | done |
| Wiederkehrende Rechnungen | `rechnungWieBisher` (sender booked ≥ 2× alike) → „So buchen und weiter“; „n bekannte Rechnungen buchen“ in the inbox | done |
| Fehlersperren | Server questions (409 + `bestaetigen`, resent with `X-Bestaetigt`): posting date > 400 days back / > 60 days ahead, tenant account outside the lease, lower meter reading, IBAN change, invoice > 5× the sender's maximum | done |
| Handy | Bottom bar (Postfach, Aufgaben, camera, bell, more), 42 px touch targets, tablet sidebar narrower | done |

## Version 0.18 – liquid glass and cel-shaded symbols

| Area | Contents | Status |
|------|----------|--------|
| Symbole | 50 illustrated symbols in a cel-shading style (two tones per colour, ink outline, hatching in deep shadow, a hand-drawn wobble), drawn by `scripts/symbole/` into `public/symbole/`; `Bild` (`Symbol.tsx`) in the sidebar, mode buttons, phone bar, bell, cockpit tiles and empty lists; buttons, tables and toolbars keep the Lucide lines | done |
| Logo | Jago, the mascot: his drawing (`resources/jago.jpg`, first frame of his films) in a round frame under a small roof; `scripts/icons.cjs` writes `resources/logo.svg`, `public/jago.jpg` and the Mac, browser and home-screen icons | done |
| Glas | Floating parts as glass (sidebar, top bar, phone bar, bell, menus, dialogs, cockpit tiles, board columns) over soft fields in the mode colour; tables, forms and fields stay almost solid; blur only on a few large surfaces | done |
| Darstellung | Settings per device: glass automatic/on/off (automatic follows „Transparenz reduzieren“), symbols illustrated/plain (Lucide); browsers without blur get solid surfaces | done |
| Extras | „Alles erledigt“ with a large symbol for an empty inbox or task list; a short check when a task is done (off with „Bewegung reduzieren“); the bell in the phone bar with its label | done |
| Offline & Tests | Service worker keeps `/symbole/` (shown at once, refreshed in the background); server test, smoke test and image build check the symbols; the click test checks that every sidebar symbol loads, also with glass off and plain symbols | done |

## Version 0.19 – code review fixes, quicker data entry

| Area | Contents | Status |
|------|----------|--------|
| Abrechnungen | Cancelled advance payments no longer count; WEG special levies credited like advances; CO₂ landlord share also credited with heating mode „ohne“; budget plan distributes consumption keys by last year's use (MEA without readings) | done |
| Zahlen & Steuer | „8.000“ is eight thousand (German thousands separators); yield „before financing“ without interest; AfA ends when the building is written off | done |
| Fristen | Objection deadline (§ 574b) to the month end; statement deadline from the real period (e.g. 07–06, `nkFaellig`); calendar and subscription show every deadline; 15-month hint day-exact without modernisation; vacancy hint only for current self-use; mail archive date local; ICS with VTIMEZONE | done |
| Eingang & Dokumente | Inbox folder: a failing file is reported and skipped (no server crash), files must rest 4 s before import; file written before the record (atomic), a missing file is repaired by the next upload; uploads logged under the uploading user | done |
| Bank | Same transaction from CAMT and FinTS/MT940/CSV recognised („vermutlich schon gebucht“); CAMT batch bookings split per payer, own references for equal payments and returns; created SEPA files recorded (`sepa_dateien`), their items not preselected again | done |
| Bedienung | Save and book buttons locked while saving; honest message when the connection breaks; houses clickable → profile (menu entry „Steckbrief“ gone); logo top left (Mac after the window buttons, phone in the top bar); searchable lists in forms (type to filter); tenants/owners created from the contract form („+ Neuer Mieter“), contract for any house with its units; a new unit asks „vermietet / Eigennutzung“ and opens the form; more names, units and accounts are links | done |

## Version 0.20 – duties of a house, inventory, workflows

| Area | Contents | Status |
|------|----------|--------|
| Fehler | Cockpit house tiles: the status chips („keine Rückstände“, „1 leer“, „2 selbst genutzt“) were drawn as round 28 px buttons, because the top bar's status light used the same class (`.ampel`); chips now `.zustand`, no line breaks; „1 Einheit“ instead of „1 Einheiten“ | done |
| Titelbild | Without a chosen title photo only real photos of the house are used (no scanned receipts, no meter photos), otherwise the house symbol | done |
| Objektwahl | The house picker in the top bar is searchable (type to filter, arrows and Enter); on the phone search and picker share the bar | done |
| Doppelt speichern | Every call carries a key (`X-Vorgang`); after a broken connection the page sends it again by itself (1, 2, 4 s) and also when the user saves the very same thing again within 10 minutes; the server does a change only once per key and user (answers kept 15 minutes, reads not kept) | done |
| Pflichten am Haus | Duties per house (`pflichten`, `pflicht_erledigt`, `electron/pflichten.cjs`): nothing active by itself – picked from a catalogue with ticks (smoke detectors, boiler, legionella, chimney sweep, trees, winter service, gutters, backflow, lift, extinguishers, playground, E-Check, gas pipes, energy certificate) with interval, next date, firm, cost type; a case is opened `vorlauf_tage` ahead (automation, once per duty); „Erledigt“ keeps date, proof and note and moves the next date on (day-exact months; by notice for the chimney sweep); paused duties make no cases or deadlines; deadlines, calendar and subscription; cockpit panel; the board and the case view complete a duty's case through the duty; the firm's invoice suggests the duty's cost type | done |
| Inventar | Items per house and unit (`inventar`, `electron/inventar.cjs`): purchase, price, warranty, invoice, photo, disposal; page „Inventar“ and a tab in the unit file; warranty end in the deadlines and at a case of the unit; Anlage V: write-off of movable assets (kitchen 10 years, monthly in the purchase year, GWG up to 800 € net at once, self-used unit not deductible, sold: AfA up to the month, scrapped: remaining value); purchases booked on the new account 45500 „Anschaffungen“ are not deducted at once, with a hint when the inventory is missing; fixed building services are listed without write-off (maintenance) | done |
| Abläufe | Workflow templates (`ablaeufe`, `electron/ablaeufe.cjs`): tenant change, damage, service-charge statement, new letting (editable, own ones: one step per line „-30 Vorabnahme“); started from a key date they become a case with sub-cases (`vorgaenge.eltern_id`), past steps due today; board shows „3/7“ and the origin of a step, the last step offers to close the workflow; the case view ticks the steps; a recorded notice offers the tenant change | done |
| Fachprüfung | Catalogue and write-off checked against BetrKV, TrinkwV, GEG, EStG/EStR/LStR (E-Check chargeable, legionella details, disposal rules, building services) | done |


## Version 0.21 – inspection, voice notes, image search, working offline (one update, released as 0.21.1)

From the wish of 05.11.2026 („das muss gebaut werden, das ist wichtig, nicht dass Daten verloren gehen … zusammengefasst, damit ich nur einmal den Server updaten muss“): the planned 0.21 and 0.22 and offline work in one release.

| Area | Contents | Status |
|------|----------|--------|
| Begehung | Inspection on the phone (`begehungen`, `electron/begehung.cjs`, page „Begehungen“): areas (stairwell, cellar, boiler room, roof, facade, outdoor, bins, letterboxes, the units) with state, notes, photos; „Mangel melden“ makes a case with the chosen photos (or a whole damage workflow); due duties are check points in their area („Erledigt …“); saved a moment after each change; completed as a PDF protocol | done |
| Sprachnotizen | Speaking instead of typing (Safari on iPhone and Mac; asked once per device, the system's recognition processes the speech): „Sprachnotiz“ on the board fills a new task – person, unit (by name, number or the tenant's), house, urgency, due date („morgen“, „in drei Tagen“, „Freitag“) are recognised locally (`electron/diktat.cjs`) and shown to check; notes and defects in the inspection can be spoken | done |
| Bildsuche | Local image search (`electron/bildsuche.cjs`): switched on in the settings, the image half of CLIP (89 MB, pinned revision and checksum) is loaded once into the data folder; photos get German keywords from a vocabulary of 93 terms (`scripts/bildsuche/`, `electron/bildwoerter.json`) in the background (3 every 15 s); the full-text search finds them; keywords shown at the document; the runtime `onnxruntime-node` (1.30.0; 1.22 failed the security audit through adm-zip) keeps only this system's build in the image (25–45 MB) and the Mac app | done |
| Offline | Working without a connection (`src/ausgang.ts`): changes and files are kept on the device (IndexedDB, never cleared at logout) and sent in their order when the connection is back; provisional numbers for new records are rewritten to the real ones; the server keeps the keys of done changes 60 days (`vorgangsschluessel`, also across restarts); a conflict (another user or the same user on another device changed it meanwhile) or an error stops the sending at that entry – decided in the traffic light (send anyway, or discard after asking); the page itself and all its parts are kept by the service worker, so the app also starts without a connection; inspection, duty proof and handover photos work offline with a preview from the device | done |
| Robustheit | A broken image no longer stops the server (OCR error handler); conflicts also between two devices of one user | done |


## Version 0.21.2 – CSS audit and accessibility of the phone screens

| Area | Contents | Status |
|------|----------|--------|
| CSS-Konflikte | `.zustand` was both the status chips (0.20) and the button group of handover/inspection – chips now `.statusmarke`; `.leer` was both the empty page (80 px top margin) and the empty row of the searchable lists („–“, „Nichts passt zu …“) – the page is now `.leerseite`; double base rules merged (`.ampel`, `.fehlertext`, `.kz-kopf`); unused rules removed (`dokliste`, `einheitenraster`, `einheitkarte`) | done |
| Farb-Tokens | `--auf-farbe`, `--auf-hell`, `--abzeichen`, `--ampel-*`, `--miete-text`, `--weg-text` instead of fixed colours | done |
| Kontrast (WCAG 2.1 AA) | white on the accent 4.46 → 5.05 (buttons, active menu item, mode button); rent/WEG chips 3.5/3.9 → 5.5/6.0; green marks 4.35 → 5.55; accent chips 4.2 → 4.9; red badges in dark mode 2.3 → 5.5; the light's count 1.9 (dark) → 7.2; tab counts and month labels in the readable grey | done |
| Tippflächen | touch screens: top-bar buttons and the light get a 44 px area, the status menu of board cards 36 px (was 21), small buttons 34 px, area names in the inspection 36 px | done |
| Geprüft ohne Befund | every button and field has a name for screen readers; visible keyboard focus everywhere (`:focus-visible`) | done |

Open: font sizes (22 values) and radii (18 values) could become a scale of tokens – a larger visual change, only on request.

## Version 0.22 – shopping

From the wish of 05.11.2026 („bei Projekten eine Kategorie Einkaufen … auch mit zu den anderen Aufgaben, ein Foto dort hinzufügen“).

| Area | Contents | Status |
|------|----------|--------|
| Einkaufsliste | Project page „Einkaufen“: quick entry („3 Sack Fliesenkleber“ splits the quantity off), shop (remembered), estimated price, step of the schedule it is for (due the day before); grouped by shop, sum of what is open; a photo per item (old part, label) with the camera; spoken entry | done |
| Bei den Aufgaben | Purchases are tasks of the category „Einkauf“ (`vorgaenge.menge/laden/preis_ct/projektaufgabe_id`): on the board with a cart, the project's name and the shop; filter „Einkaufen“ for the shop, sorted by shop; also for a house without a project („6 Stk Rauchmelder“); the task form asks for quantity, shop and price with this category; offline like every other change | done |
| Gekauft | Ticking off (list or board) asks for the price paid and a photo of the receipt – it becomes a paid invoice of the project under „Kosten & Budget“ | done |
| Zeitplan | „Material fehlt noch für …“ when a step starts within three days and purchases for it are open, with a link to the list | done |

## Version 0.23 – tasks and shopping redone

From the wish of 05.11.2026 („die Aufgaben- und Einkaufsseiten … sehr unintuitiv“, „die Informationen, die eingegeben werden können, nicht richtig angeordnet“). Distilled from Todoist, Things 3, Microsoft To Do, Linear, Bring!, AnyList, Apple Erinnerungen and work-order tools (MaintainX, Redlist, Latchel).

| Area | Contents | Status |
|------|----------|--------|
| Liste nach Fälligkeit | Default view: Überfällig, Heute, Nächste 7 Tage, Später, Ohne Datum; a round tick per row (done at once, „Rückgängig“ for 8 s); on a phone swipe right = done, left = later (tomorrow, next week); steps without their own date only inside their task | done |
| Ansichten statt Filter | Meine · Alle · Wartet · Einkaufen · Erledigt with counts; house and person behind one „Filter“, shown as removable chips and kept for the next visit; the board stays as a second view (on a phone one column at a time with tabs, no status menu on the cards) | done |
| Schnellfeld | One line, typed or spoken: „Wasserhahn Meier morgen dringend“ – house, flat (also through the tenant), person, date and urgency are shown before Enter saves (the dictation parser); without a connection the text is saved as it is; templates, workflows and the full form in the „Neu“ menu | done |
| Aufgabenblatt | One sheet to look at and to change (no separate edit form), saved at once: kind and status on top, title, details, steps (now also by hand), photos as a strip with camera and paperclip, history like a chat with the input at the bottom; where/who/when on the right (Wo: house › flat, Betrifft, Kümmert sich, Bis wann with Heute/Morgen/Nächste Woche, Wichtigkeit später/normal/dringend, Projekt); a new task shows only what is mostly needed, the rest on „+ …“; beside the list on a wide screen, full screen on a phone; also for the cases of a house | done |
| Einkaufen | One field „Was brauchst du?“ (a known article gets its shop), „Schon mal gekauft“ to add with a tap, the list by shop; ticking off only puts an article in the cart (`vorgaenge.im_wagen`); per shop „Bezahlt: Kassenbon erfassen“ – the prices, one total, one photo: one paid invoice per project, a receipt with articles of several projects (or none) shared by the prices; only typed amounts are booked; the same list across all projects under Aufgaben → Einkaufen; an article opens as the task sheet with quantity, shop, price („zuletzt …“), step and photo | done |

## Version 0.24 – private finances

From the wish of 10.11.2026: a fourth mode „Finanzen“ beside Miete, WEG and Projekte; every user keeps their own finances; movements go to and come from the other areas. An own design after what personal finance programs publicly do (accounts, categories, budgets, rules, standing orders, evaluations, forecast) – no code or internal structures of another program were taken over.

| Area | Contents | Status |
|------|----------|--------|
| Je Benutzer | Tables `fin_*` carry the user (`benutzer`, 0 in local mode); they are not in `TABLES`, only the `fin…` functions reach them, and the server puts the signed-in user in front of their arguments (`electron/finanzen.cjs`, `server/server.cjs`). Server and calculation tests: another user neither sees nor changes anything. The server's administrator (database file, backups) can technically read everything | done |
| Konten, Buchungen | Accounts (giro, savings, cash, card, depot, loan) with opening balance; income, expense, transfer between own accounts (two linked rows); bank statement import (CAMT, MT940, CSV) once per reference; search and filters; several movements categorised at once | done |
| Kategorien, Regeln | Starting categories per user (fixed costs, tax tags); rules „text in payee or purpose → category“, learnt when a payee is categorised, applied on import and afterwards | done |
| Budgets | Monthly budget per expense category with spent/left | done |
| Verträge & Daueraufträge | Rhythm, next payment, cancellable until; „Buchen“ enters the payment and moves the date on; regular payments are recognised from the history; fixed costs per month and year | done |
| Übersicht, Auswertung | Net worth with twelve months back, this month with savings rate, due in 30 days, budgets, uncategorised; evaluation by category, month and payee, fixed against variable, sums of the tax tags; forecast of the balance from the standing orders | done |
| Zwischen den Bereichen | A private expense → paid invoice of a project; a private payment → the house's ledger against its account „Privat (Einlagen und Entnahmen)“ (created when first needed); the other way: payments over a house's bank accounts and project invoices are taken into a private account – each only once per user | done |
| Splitbuchungen | One movement, several categories (`fin_buchungen.split_von`): the balance counts the movement once, evaluations and budgets count its parts; the parts must add up; found by a part's category | done |
| Unterkategorien | Two levels (`eltern_id`); evaluations gather them under the main category, budgets may include them | done |
| Budgets vertieft | Per month, quarter or year; with sub-categories; with the forecast (standing orders still due in the period); „schneller als geplant“ when spending runs ahead of the days gone | done |
| Verträge vertieft | Contract kind, numbers, term, automatic renewal and notice period: the last day for the notice is computed and rolls on when a term renewed; notice given ends the payments with the term; varying amounts are asked for when booking; history and yearly sum of a contract | done |
| Regeln vertieft | Conditions: search in payee, purpose or both, account, amount range; priority; a rule may set a label too | done |
| Kontoauszug vertieft | Imported movements are „neu“ until looked at; an expected („vorgemerkt“) movement of the same amount within a week is confirmed instead of doubled; a transfer that appears on two own accounts is offered to be linked; labels (Kennzeichen) | done |
| Abgleich, Grenzen | The bank's balance on a day against the own movements (difference shown, optional correction booking); overdraft limit and minimum balance with warnings | done |
| Depot, Kredite, Prognose | Securities in a depot account with purchase cost, price and price history (value counts into net worth); repayment plan of a loan account with remaining debt at the end of the fixed-interest period and the saving of an extra repayment; each account over the next 90 days with its lowest point | done |
| Vergleich | Expenses of a period against the same period a year before, by main category | done |
| Offen | Bank access (FinTS) for private accounts, live prices, tax estimate, import of exports from other programs (QIF), documents at a movement | open |

### 0.24.1 – fixes from a review of the finance module

- A standing order booked by hand on an account fed by bank statements (or for a day to come) is only expected („vorgemerkt“), so the statement confirms it instead of doubling it.
- A standing order's payment that arrives only through the statement is recognised (payee, amount within 10 %, date near the next run): it gets the contract's category and the contract moves on instead of staying overdue.
- The amount of a varying payment is asked in the app's own window (the browser's prompt does not exist in the Mac app).
- An account without movements but with contracts or securities is archived, not deleted (the delete would have taken them along).
- A savings order onto its own account is refused when saved.
- Phone: the movement list shows the amount (category under the payee, row buttons stacked).

How the depth was found: the installer of a personal finance program the user owns was unpacked and its shipped .NET metadata read (module names and the entity model's table and column names) to learn which concepts such a program covers. Nothing was executed, and no code, text or schema was copied; tables, names and logic here are our own.

### 0.24.2 – photo viewer, videos, photo series

- The viewer of photos was a layer inside the task window: that window blocked every click beside it (no next photo, no swipe), and the viewer's bar shared its class name with the white notice bar at the bottom (white box, invisible text). It is now a window of its own on top: full screen, arrows at the sides, swipe on the phone, arrow keys, thumbnails below, Esc closes only the viewer.
- Videos: the camera offers photo and video, the library and the drop zone take videos (mp4, mov, m4v, webm). Thumbnails show the first frame with a play mark; viewer and archive play them. The server answers byte ranges (206), which Safari needs to play a video.
- Photo series on the phone: after a shot a bar under the camera button offers „Noch eins“ (the camera again, one tap per photo – a web page may only open the camera on a tap), „Mediathek“ (several at once) and „Fertig“. On a computer the picker takes several files at once.
- The drop overlay („Dateien loslassen …“) no longer stays: it goes when no drag arrives any more (dragged out, Esc, released elsewhere), on dragend and when the window loses focus; a picture held with the mouse inside the app shows no overlay and is not uploaded again.

### 0.24.3 – several users in charge, task overview

- „Kümmert sich“ takes several users: one chip per user, a tap adds or removes them. vorgaenge.zustaendig stays the first one (older devices and code keep working), the others are a JSON list in vorgaenge.mit_zustaendig.
- Everybody in charge sees the task under „Meine“, in „Meine Aufgaben“ and marked in the calendar, gets the reminder when it is due and a note on comments; each newly assigned user is notified and named in the history. Cards show the initials of all of them.
- A saved task opens as an overview: its data as a list (where, who, by when, urgency, project; for a purchase quantity, shop and price), details as text, steps, photos and history. „Bearbeiten“ shows the inputs, „Fertig“ the overview again; comments, photos and ticking off steps work in the overview too, since they do not change the task's data.

### 0.25.0 – unit or project, lists in levels

- One field „Zuordnung“ instead of the unit beside the house and a separate project field: the units of the house and the open projects (of that house or without one) in one searchable list, each with a coloured tag – unit blue, project purple – so a unit „2 OG Rechts“ is told from a project of the same name. Choosing one clears the other; a project brings its house when none is set.
- The task overview and the task list (list and board) show unit and project in the same colours.
- Tasks „Nach Ort“ (beside „Nach Datum“): house → unit or project → tasks; every level folds (remembered on the device) with its count and overdue ones; „+“ on a group starts a task filed there; with one house its level is left out. Steps of a task open right under its row and are ticked off there. Filter by unit or project.
- Shopping: „Neue Artikel für“ takes a unit or a project; the list „Nach Laden“ (with unit/project under each shop when it has several) or „Nach Einheit/Projekt“ (shops under each), sums per group, the receipt button per shop.
- Receipt with articles for a unit: the photo is filed with the unit and goes to the inbox as an invoice with the unit's share (shared by prices with projects on the same receipt), to be booked as repairs of that unit – before, those articles were only ticked off.
- Fixes: the class „haus“ of the new group headers collided with the house plan (centred headers) – renamed; the chip row on a phone stuck out 2 px (horizontal scrollbar).

### 0.25.1 – versions and update check, no house picker in the header

- Settings → „Version und Updates“: the versions of the server, of the user interface (built into it, so an interface kept by the browser and older than the server is seen at once, with „Neu laden“) and of the Mac app.
- „Nach Updates suchen“ asks GitHub at once (new endpoint /api/update-pruefen, signed-in only; the Mac app through its own new handler updateSuchen). A newer Mac app is downloaded, checked and installed right away and restarts; the server on the NAS cannot update itself, so the command to run there by SSH is shown with „Befehl kopieren“. The button reaches the Mac app from this app version on; older apps keep the bar at the bottom.

- The house picker left the header: pages across all houses (tasks, calendar, inbox, cockpit, address book) have none – the house is chosen in their own fields and filters; archive and invoices got their own house filter („alle Häuser“ or one; transfers need the house whose account pays). Pages of one house (bookings, tenants, meters, accounts, statements …) and in Projekte the project pages show the picker right above their heading; the choice still holds for all of them. Detail pages (a person, a unit, a contract, an account) have none; the footer names the house only where the picker is.

### 0.26.0 – one document of several pages, scanning on the device

- A bill over two pages became two documents (and two bookings, the second often with a wrong sender). Now several pages become one PDF before they are uploaded: one document, one analysis over all pages (sender from the first, amount from the last), one booking.
- „Beleg fotografieren“: the camera opens at once, then the page window: „Nächste Seite fotografieren“, „Aus Fotos“ (several at once), „Datei oder Scan“ (PDFs too, e.g. from the iPhone's „Dokumente scannen“ in the Files or Notes app – their pages join); „Ein Dokument (n Seiten)“ uploads, the text recognition runs, the document opens for booking. On a computer the same window starts from a file picker.
- Scanner on the device (src/scan.ts, no upload before the end): every photo is cut to the sheet (brightest four-cornered area against the background, with sanity checks; nothing is cut when no sheet is clear), pulled straight (perspective), evened out (paper white, lamp tint removed; robust on nearly empty pages); per page „Farbe“, „Grau“ or „Original“, turn, reorder, remove; tapping a page moves its four corners by hand („Automatisch erkennen“, „Ganzes Foto“).
- Several files picked or dropped for the inbox, a unit, a person (header button, inbox, archive, files of a record, drag & drop): the app asks „Ein Dokument (n Seiten)“, „Seiten ansehen …“ or „n einzelne Dokumente“.
- Inbox: „Zusammenfügen …“ for several selected documents (pages already uploaded one by one): page window in the order they came in, one new document that takes over house, unit, project, person, case, type and booking; the single pages go to the bin (30 days to undo). Documents of two different bookings are not put together.
- The PDF is written by the app itself (src/pdfbau.ts, JPEG pages; no new package); PDF pages are read in the browser with pdf.js (loaded only then). E-invoice PDFs are not put together (their data would be lost). HEIC in a browser that cannot show it: new endpoint /api/jpeg converts it (signed-in only, nothing stored).
- Fix: the document window after „Beleg fotografieren“ stuck out on the phone (preview and form side by side) – now one column.

### 0.27.0 – fixes from a full review: roles, safe documents, exact sums

- Documents a browser could run script in (XML, HTML, SVG – e.g. from the e-mail intake) open sandboxed (CSP sandbox, no script, not the app's origin); PDFs, pictures and videos unchanged.
- Verwalter role (migration: the first active user with a password): only a Verwalter invites, locks, makes password links for others, names other Verwalter, downloads or restores backups. Everyone else changes only their own name and password and sees and ends only their own sessions. At least one active Verwalter stays. Emergency: `docker exec mietshaus node server/server.cjs passwort-link <login>`.
- Deposit interest per day on that day's balance (top-ups and payouts from their date), credited at each year's end (§ 551 Abs. 3 BGB).
- Indexed rent: the index month of an adjustment in its own column (migration takes it from the app's note); the next adjustment builds on it, a free-text note no longer matters. Missing month: a clear message instead of counting the increase twice.
- Merging documents repoints what referred to the pages (all foreign keys to documents, from the schema); a picture in use (title, inventory or meter photo) stops the merge; the check runs before the PDF is made.
- Inventory: GWG and book value with the house's input-tax setting, as in the Anlage V.
- Cent shares by the largest remainder: shares of service charges, house money, budget plan, special levy and CO₂ credit add up exactly to the amount.
- Anlage V: hint when the building has an AfA rate but no purchase date.
- Private finances: „Differenz ausbuchen“ (reconciliation), payment history of a contract, price history of a security.
- Inbox on the phone: 44 px tap areas for boxes and bin, own hint text. Tasks: delete in the embedded task sheet.

### 0.35.0 – warm look, selective click test, docker path on the NAS (E-16)
- Settings → Darstellung → Stil: „Klassisch“ or „Warm (Claude)“ per device, combined with light and dark (`data-stil` on the
  root; tokens at the end of `src/styles.css`; contrast and completeness checked in `scripts/testlauf.cjs`). Also in the
  command palette.
- Click test: full run (with the phone pass) only on every second release, otherwise only the pages whose files changed
  (`scripts/klickauswahl.cjs`; `npm run test:klick:voll` forces the full run).
- Update and emergency commands use `/usr/local/bin/docker` (on a Synology `sudo` does not know `/usr/local/bin`);
  the NAS guide has a one-line update over SSH.
- Decided, not built yet: board column „Wartet“ with reason, lead time and oldest open task; a weekly goal and a streak
  without overdue deadlines, switchable.

### 0.34.0 – settings in groups, roles, the phone on the essentials (E-14, E-15)
- Settings: a sidebar with six groups (on the phone: the list, then the group on its own page); every part is found by its own name in the command palette (⌘K), e.g. „Einstellungen: Datensicherung“.
- Roles per user: templates (full access, staff, bookkeeping, caretaker) with areas switched on or off by hand; areas are only shown or hidden. A Verwalter always sees everything.
- A user kept to one world (only Privat / only WEG): the server forces that world on every request, also for Claude and the calendar feed; houses of the other world are missing from every list, and 83 functions taking a house, flat, project, contract, account or document number check its world first.
- Phone: a short menu of 13 pages for work on the way, „Alle Seiten …“ for the rest; the cockpit shows what is due; bookings, operating costs, annual statement and budget plan only to look at.
- The banner „Keine Verbindung“ goes once the server answers again; a hanging request no longer blocks the outbox (F-064).

### 0.33.0 – the owner's decisions on the test run (E-13)
- Garage or parking space linked to the flat's contract (file → „Garage / Stellplatz“): own item in the rent, counts as let, its share of the key „Einheiten“ goes to the flat's contract, the statement names both; a garage without a contract is vacancy with a cockpit hint.
- First rent on a mid-month move-in due on the 3rd working day from move-in, the partial month is charged; the option „Mietmonat ab Einzug“ is gone for new contracts (running ones are listed in the check report).
- Default interest per period on the amount open at the time (§ 288 BGB); meters in the change log; houses archived instead of deleted; saving and deleting check a record's existing links against the world.
- Earlier in the branch: contested resolutions lock their result, the same special levy twice asks first, the deposit statement proposes its interest, payment letters show the house account in the footer, GiroCode purpose cut to 331 bytes, interest notice in the statement letter (§ 286 Abs. 3 BGB), a locked recurring expense books on the first open day, names in booking texts anonymised after the retention period.
- Test run: 61 of 63 findings fixed; the WEG flow (plan → charges → annual statement → special levy) checked end to end over the server.

### 0.32.0 – practice of German property management (from the ERPNext/Odoo comparison)

- Purpose of a payment (§ 366 BGB): when a tenant or owner says what they pay for (e.g. „Nachzahlung NK 2025“ in the transfer), the payment settles that charge first; the rest follows the statutory order (rent and advances first, then the oldest debt). The bank import recognises a statement year or a named month in the purpose; „Zweck…“ in the account statement sets or removes it by hand.
- Default interest in reminders (§ 288 BGB): 5 points above the base rate (9 for commercial tenancies, with the € 40 lump sum named), day by day and split at each change of the base rate; rent from the day after its due date, other charges from the 31st day. On the amount open today, never booked (interest received is income from capital). The known base rates come with the program; new ones (1 January, 1 July) are entered under Settings – the cockpit reminds.
- Receipt number for every posting (GoBD receipt principle): year and running number per house (2026-00001), the postings of one booking share it; shown in bookings, statements and the tax adviser's journal, searchable. Existing postings get theirs in the order they were entered, locked ones included.
- Recurring expenses (Buchhaltung → Wiederkehrende Ausgaben): caretaker, maintenance, property tax with amount, cost type, interval and next day. Expected ones are recognised in the bank import (same amount, ten days either side; green when the payee fits) and move on; „selbst buchen“ for direct debits without a statement in the program. The cockpit reports one missing two weeks after its day; the cash forecast uses them.
- Splitting a payment: one transfer for several contracts of the same payer is split when it is exactly their monthly amounts; „Aufteilen…“ splits by hand over any accounts; a learned rule remembers the split.
- History per tenant, unit and contract: notes with @mentions (the user gets it in the bell), changes from the change log (who, which fields, app or Claude), events; filter for notes, changes and events. The contract page has its own history. Notes and own fields are part of the data disclosure and of the anonymisation.
- Own fields (Settings → Zusatzfelder) for houses, units, people, tenancies and ownerships: text, number, date, yes/no or a choice; in the forms under „Weitere Angaben“ and on the record's page.
- Test run (TESTLAUF/): 63 findings, 49 fixed with tests – among them double booking of statements on repeated clicks, deleting a house took its books along, loan interest after a special repayment, the lock (GoBD) could be taken back, mail passwords redirectable, worlds Privat/WEG mixed by background jobs, a recurring expense in a locked period stopped all others (now also shown in the cockpit).
- Robustness: scanned PDF pages rendered at most 25 MP, OCR for the first 50 pages, images over 100 MP not decoded (measured from the header), a document being read when the server ends is marked failed instead of read again and again.
- Hourly automation 12× faster (index for the charge lookup: 5.8 s → 0.5 s at 250 contracts); CI audit green again (cross-spawn 7.1.2).

### 0.31.0 – passwords: change and forgot

- Every user changes their own password under Settings → Users → „Mein Zugang“, with the current one; the other devices of the user are logged out, this one stays. One's own password can no longer be set without the current one.
- „Passwort vergessen?“ on the login page: with an own e-mail address (Mein Zugang) and e-mail sending set up, a one-time link valid for two hours goes there (not kept in the archive); otherwise – or when sending fails – every Verwalter gets a notification (bell and push) and the user list shows „bittet um neues Passwort“ until a password link is made. The answer never tells whether the login exists; five requests per address, then a pause.
- The address in the e-mail link is the one a Verwalter last logged in at, never taken from the request.
- The emergency command for the only Verwalter (passwort-link) is named on the page and in the NAS guide.

### 0.30.0 – service charges: the gaps from the literature

- The statement runs in steps like the professional programs: period and kind → hot water (own heating billing) → fuel and CO₂ → calculate.
- Hot water from the same boiler (§ 9 HeizkostenV): the fuel costs are split into heating and hot water – by the heat measured for hot water or by the formula 2.5 × m³ × (tW − 10) from the hot-water meters; the hot-water part goes by the hot-water key.
- CO₂: buildings of business premises only share half and half; a listed building or similar halves the landlord's share. The letter gives what the law asks: emissions, kg per m², stage, fuel, quantity and factor, the building's CO₂ costs and the tenant's part (gross, landlord, tenant).
- § 6a HeizkostenV in the letter when the landlord bills heating himself: the tenant's consumption against last year and against the house per m², energy carrier, taxes and levies, contacts for energy advice.
- Checks before sending: no costs at all, advance payments missing although the lease has them, a cost type down by half against last year, expired calibration, cold water by persons although every flat has a meter, meters not remote-readable (retrofit by 31.12.2026), heat consumption of a unit below half or above double last year's, heating „like operating costs“ only where the HeizkostenV does not apply.
- Meters: „remote-readable“; a reading with less than half or more than twice the consumption of the same stretch last year asks once more.
- § 35a: no table for business premises; lift (craftsmen) and street cleaning (services) are marked.
- Rent – Mietpreisbremse (§§ 556d–556g, until 2029): a house can lie in an area with the ordinance, a unit can be exempt (new building first used after 10/2014, first letting after a comprehensive modernisation). The offer is checked against 110 % of the comparative rent or the previous rent; the notice of § 556g Abs. 1a goes into the exposé. The exposé asks when the energy certificate is missing (§ 87 GEG).
- Rent increase (§ 558): a note when the house has no cap set (20 % assumed); gross or inclusive rent asks for the operating-cost share per m², compares without it and names it in the letter; a graduated rent whose last step has passed no longer blocks. After the letter two tasks: consent due, and the end of the three months to sue (§ 558b).
- Modernisation (§ 559): graduated rent blocks, indexed rent warns; notice date, start of works and announced increase – less than three months' notice or more than 10 % above the announced increase moves the increase six months later.
- Deposit above three cold rents asks once more (§ 551). A landlord's notice without reasons asks before it is made; hint on the original power of attorney (§ 174 BGB). The confirmation of a tenant's notice objects to a tacit continuation (§ 545) and names the compensation for late return (§ 546a). A contract with an end entered from the start is treated as fixed-term in the notice calculator.
- WEG meeting in six steps: basic data (end, online only, invitation by post/e-mail/by hand) → agenda (required majority per item) → invitation (each co-owner, with a proxy form; deadline three weeks from receipt, by post three days for delivery, warning when late) → attendance (present, represented by) → votes per owner → minutes (attendance, start and end, majority, the chair's finding of each result, signature line for the chair of the advisory board).
- Majorities: simple, doubly qualified (more than two thirds of the votes cast and more than half of all shares, § 21 Abs. 2), three quarters (online meetings, § 23 Abs. 1a), unanimous; the votes per owner are stored. No resolution without votes. An item created after the invitation asks before the vote (§ 23 Abs. 2).
- Register (§ 24 Abs. 7): a new vote is a new entry, the old one is set aside with a note; an entry under challenge cannot be changed; numbers are never reused; only a Verwalter may delete; place and court; „Aufgabe“ turns a resolution into a task. The periods to challenge (one month) and to give grounds (two months, § 45 WEG) appear in the calendar; late invitations are flagged.
- WEG statement: income of the community (interest outside the reserve account, dunning fees, other income) lowers the costs by MEA; development of every bank account (opening, in, out, closing, the check); clear changes against last year are pointed out; a reconciliation step „accounts, reserve and assets“ (target, actual, reserve account). Per owner: paid in the year, arrears at the end, reserve paid. Asset report: receivables by kind, invoices not yet booked as liabilities, the reserve. Note on the allocable share for letting owners.
- Budget plan as an assistant: plan figures (last year beside, a percentage for all lines) → income, shortfall item, reserve, rounding (cent, 1, 5, 10 €) → distribution with notes (unit without owner, what rounding adds) and the current amount → letters and applying only changes above a threshold. The individual plan names shares and totals of each key, due day and account, and that only the advances are resolved.
- Owner's start: „at purchase the entry in the land register, not the notary date“.
- Duties: new in the catalogue – heating check (§ 60b GEG), hydraulic balancing (§ 60c), heat pump check (§ 60a), smoke detector replacement after ten years, roof, underground car park, facade and balconies, oil tank, yearly inspection (ticked off when an inspection is finished). Hints for smoke detectors, legionella, trees and winter service say what the literature asks (replacement, laboratory and temperatures, expert after storms, transfer only in the lease and the duty to check).
- Meters get their calibration date suggested from the installation (cold water 6, hot water and heat 5, gas and electricity 8 years, to the end of the year).
- Tax: the building's depreciation rate is a choice (2 %, 2.5 % before 1925, 3 % from 2023, 5 % declining balance for new flats begun 10/2023–9/2029, § 7 Abs. 5a – computed on the remaining value, the first year by months); the Anlage V suggests the rate from the year of construction. 15 % rule: once exceeded, the repairs of the first three years leave the maintenance and are written off with the building. 10-day rule (§ 11 EStG): January rent paid between 22 and 31 December counts in the new year; a note for expenses. Letting below 66 % / 50 % of the local rent is pointed out (§ 21 Abs. 2 EStG).
- Data protection: the self-disclosure carries the information of Art. 13 GDPR; „Auskunft“ at a person gives a PDF of everything stored (Art. 15); a person whose contracts all ended more than ten years ago can be anonymised.
- Insurance: sum insured, waiver of underinsurance, deductible, last check of the sum (a note when a buildings insurance has neither a waiver nor a check within two years); „notice must arrive by“ comes back every year; a line on reporting increased risk and the sale.
- Early warning in the cockpit (rented houses): debt service cover (surplus ÷ contractual instalments of 12 months, yellow below 1.2, red below 1), end of fixed interest within 24 months with the balance then and the extra cost at + 2 points, arrears ratio (yellow above 1 %, red above 3 %), units empty for more than three months, cash reserve (lowest expected balance of the next 90 days in months of cold rent, at least 3), maintenance per m² over three years against € 10 per m² and year. „What if“: interest + x points on the whole balance and the dearest unit empty for y months – surplus, debt service and what is left.
- Loans: before the first instalment nothing is repaid yet; an instalment that does not cover the interest is flagged. The note on the end of fixed interest names the balance and the extra cost at + 2 points; an ended one stays (up to a year) until a new rate is entered.
- Dunning as a work list: „now“, „deadline running“ (the last reminder's), „instalment plan“, „payment date moved to …“, „set aside until …“, „with the lawyer“ – the run and the cockpit's arrears hints leave out all but „now“; set aside and moved come back by themselves after the day.
- Bank import with a traffic light: green when IBAN or a learned rule and the amount fit (or a recognised invoice), yellow to check (name only, other amount, returned debit), red when nothing is found or it is probably a duplicate. Only green lines are ticked; „book all sure ones“ books them in one go.
- Charges: every booking starts with a trial run – number, total, the month before, and what looks odd (amount changes against the month before, moving in or out, a current contract without amounts, amounts of zero).
- GiroCode (EPC QR) on every letter that asks for money: reminders, a service-charge statement with a back payment, the standing invoice and letters from templates that ask for the arrears. Not on the WEG statement and budget plan – the meeting decides on those first.
- Invoices: besides the exact copy (same number, amount, sender) a probable one is caught – same sender and amount within a week without or with a misread number; booking asks once more, the list marks it.

### 0.29.0 – review against the literature: everything that was wrong

Four textbooks (1,749 pages: Vermieterwissen 2025, Das große Verwalter-Handbuch, Handbuch für die Verwalterpraxis, Risikomanagement in der Wohnungswirtschaft) gave 1,341 testable rules; seven reviewers checked the app against them, with test scripts for every calculation error. Report and decisions: claude.ai artifact „Mietshaus Fachprüfung“. This release fixes the 27 findings „wrong“; the gaps follow area by area.

- Service charges: one deadline rule (§ 556 Abs. 3: the cockpit gave 30.6. for a period ending 15.6., now 15.6.). After the deadline additional payments are blocked and not demanded – unless a reason the landlord is not responsible for is given, which the letter states; credits are paid. Heating without consumption key or readings, and let units without their own meter, block the statement (HeizkostenV, 15 % reduction otherwise). Note that heating counts by invoice date (fuel with stock: consumption, § 7 Abs. 2). The option „vacant flat does not count“ is gone. § 35a column: labour and travel only.
- Rent: payments settle the monthly rent and advance payments first, then additional payments and fees; § 543 (termination for arrears) counts rent only – an open BK additional payment no longer looks like arrears. Business premises, garages and parking spaces get the periods of § 580a BGB (no reason, no objection) in the calculator and the letter. Objection to a termination: in text form (since 2025).
- WEG: the Abrechnungsspitze is owed in full by the owner on the day of the resolution (Fälligkeitstheorie); the split by periods stays as information for seller and buyer. Heating between owners by the HeizkostenV (70 % consumption, 30 % area). Reserve: target and actual (paid contributions plus interest) side by side, also in the PDFs. A special levy can fill the reserve instead of paying a measure; it is refused while a unit has no owner. Costs nobody bears (consumption key without readings) are shown and asked before booking. Letters and the SEPA file name the WEG (or the payee set for the house) and its account; the mandate gets its own date.
- Duties: a duty on a fixed date (winter service) keeps its date when done late. The calibration date of meters appears among the deadlines.
- Documents and data protection: booked receipts, contracts and tax notices are never emptied from the recycle bin automatically; retention 8 years for receipts (since 2025). Applicants turned down are deleted six months later; a deleted person or applicant can be restored from the change log for 30 days, then their entries there are blanked.
- Key figures: rent per m² and yields of the running year and the year of purchase are projected to twelve months (and marked); cancelled charges no longer count; vacancy starts with the purchase or the first letting. Loans: special repayments shorten the schedule and lower the balance at the end of the fixed-interest period.
- Jago's help no longer promises what the app does not do.

### 0.28.1 – Jago floats and moves

- Jago floats at the bottom right in a circle (above the phone bar), like the assistants of many apps; his window opens there (a sheet from below on the phone). The header button is gone.
- He is alive: two short idle films take turns; pointing at him (or keyboard focus) and opening his window play the film where he thinks and pricks up his ears (`src/JagoFigur.tsx`, `public/jago/*.mp4`, 320 px, silent, 370 KB together). „Bewegung reduzieren“ shows the still picture; a hidden window plays nothing. The server answers byte ranges for them (Safari plays videos only so).
- New logo and icons from the drawing of Jago.

### 0.28.0 – two worlds (Privat and WEG), Jago

- A slider „Privat | WEG“ at the top of the sidebar (where the name stood; ⌘⇧E switches, ⌘⇧W would close the browser window). Privat: Miete, Projekte, Finanzen. WEG: WEG, Projekte, Finanzen (the management business: fees, office, insurance – never the owners' accounts, which stay per house in the WEG ledger). Each world keeps its own last tab, page and house; back/forward goes across worlds. Colour of the world on the slider, a stripe along the sidebar and under the header (phone: a ring around the logo).
- Server (electron/welt.cjs): the world comes with every request (header X-Welt, in the request context like user and device; none for Claude, the calendar subscription and background work = both). Projects and the finances carry `bereich` (migration: all private, projects of a WEG house WEG); documents, cases, appointments and project tasks take the world of their project or house; a document without either can be sorted to a world (`dokumente.welt`). Mixed houses belong to both.
- Lists, counts and the calendar show the current world; opening a record of the other world by its number is refused. Linking records of both worlds is refused always (cases, documents, project items, shopping receipts, merging documents, handing private money to a house or project, uploads). Every booking only touches accounts of its own house.
- Inbox: unassigned documents in both worlds with „Gehört zu: Privat | WEG“; a hint how many wait in the other world. Archive, invoices, tasks, calendar per world; tasks and calendar can show both („beide Welten“, the other world's entries marked). Search (⌘K) finds everything and marks hits of the other world; opening one switches.
- Moving: a project without a house (or of a mixed one) and a finance account (with its movements, standing orders, securities) can go to the other world. The business finances start with their own categories (Verwaltervergütung, Büro, Software, Vermögensschadenhaftpflicht …).
- Claude (MCP) sees both worlds, each house and project with its world.
- Jago, the assistant (no AI): help on about 260 topics, commands and tasks from a sentence, faults and ideas noted with what was going on (page, device, last errors) under „Ideen & Fehler“; mascot and logo from a photo of Jago.

## Development

```
npm ci && node node_modules/electron/install.js   # Electron's own download is skipped by npm's install-script guard
npm run dev        # Vite + Electron with hot reload
npm test           # type check, calculation, backup, Claude/undo, server and FinTS tests, test run (scripts/testlauf.cjs)
MIETSHAUS_DATEN=/tmp/mh PORT=8080 ELECTRON_RUN_AS_NODE=1 npx electron server/server.cjs   # server without container
docker build -t mietshaus . && docker compose up   # container (see compose.yaml, ANLEITUNG-NAS.md)
npm run test:klick # click test (XSD=<folder with pain.*.xsd> for the SEPA schema check)
npm run dist:mac   # Apple Silicon app (zip) in release/; on a Mac signed with codesign (MIETSHAUS_SIGNATUR=<certificate>), on Linux ad hoc with rcodesign
```

## Sign-in, letters and booking templates (E-22, 22.12.2026, not released yet)
- Password reset by a short code (24 hours, once, five tries) or an emergency code of one's own; new passwords have at least 12 characters. Inviting is one step; „Erste Schritte“ guides a new user.
- Letters: 49 built-in ones in groups (`src/briefvorlagen.ts`); [gaps] become fields. Own versions are saved from the form.
- Booking templates (`src/buchungsvorlagen.ts`) name accounts by number and show only where the house has them. Own ones are kept per house in `buchungsvorlagen`, with their split.
- `buchung_pruefung` keeps the check beside the booking, so a locked booking is never changed. Bookings by hand, from receipts, from the bank and approved proposals of Claude wait under „Zu prüfen“; automatic ones and those from before do not. Changing the unit opens the check again.
