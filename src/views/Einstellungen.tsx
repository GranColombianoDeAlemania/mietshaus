import { useEffect, useState, type ReactNode } from 'react';
import { call, fehler, type Row } from '../api';
import { abmelden, anfrage, dateienWaehlen, passkeyHinzufuegen, passkeyMoeglich } from '../bruecke';
import { anleitungHtml, einladungsLink, verbindenLink, type Einladung } from '../einladung';
import { ARTEN, homeBildschirmNoetig, pushAbo, pushAusschalten, pushEinschalten, pushMoeglich } from '../mitteilungen';
import { useLoad } from '../useLoad';
import { FormDialog } from '../Form';
import { anzeige, SCHRIFTGROESSEN, type Glas, type Stil, type SymbolStil, type Thema } from '../anzeige';
import { strasseTeilen, strasseVerbinden } from '../adresse';
import { orteZurPlz } from '../plz';
import { Tabs } from '../ui';
import { bestaetigen, frage, hinweis } from '../frage';
import { SYMBOL } from '../icons';
import { BEREICHE, ROLLEN, sichtbareBereiche, type Bereich } from '../rollen';

const FELDER: [string, string][] = [
  ['verwalter_name', 'Name / Firma'],
  ['verwalter_strasse', 'Straße'],
  ['verwalter_plz', 'PLZ'],
  ['verwalter_ort', 'Ort'],
  ['verwalter_telefon', 'Telefon'],
  ['verwalter_email', 'E-Mail'],
  ['verwalter_bank', 'Bank'],
  ['verwalter_iban', 'IBAN'],
  ['verwalter_bic', 'BIC'],
  ['verwalter_steuernr', 'Steuernummer'],
  ['verwalter_ustid', 'USt-IdNr. (falls vorhanden)'],
  ['datev_berater', 'DATEV Beraternummer'],
  ['datev_mandant', 'DATEV Mandantennummer'],
];

// The versions of server, interface and Mac app, and „Nach Updates suchen“: the Mac app downloads and installs a newer
// version at once (it restarts); the server on the NAS cannot update itself – for it the command to run there is shown.
// An interface older than the server (kept by the browser) is reloaded with one tap.
// Full path to docker: on a Synology `sudo` does not know /usr/local/bin („docker: command not found“).
const UPDATE_BEFEHL = 'cd /volume2/mietshaus && sudo /usr/local/bin/docker compose pull && sudo /usr/local/bin/docker compose up -d && sudo /usr/local/bin/docker image prune -f';
function VersionUndUpdates(props: { info?: Row | null }) {
  const d = window.hvDesktop;
  const [server, setServer] = useState<Row | null>(null);
  const [fortschritt, setFortschritt] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  const [ergebnis, setErgebnis] = useState('');
  const [kopiert, setKopiert] = useState(false);
  useEffect(() => (d ? d.bei('fortschritt', setFortschritt) : undefined), []);
  const serverVersion: string | undefined = server?.version ?? props.info?.version;
  const serverUpdate: Row | null = server ? server.update : props.info?.update ?? null;
  const lokal = props.info?.modus === 'lokal';
  const oberflaecheAlt = !!serverVersion && serverVersion !== __OBERFLAECHE__ && !d;

  async function suchen() {
    setLaeuft(true); setErgebnis(''); setFortschritt('');
    try {
      const teile: string[] = [];
      const s = await (await anfrage('/api/update-pruefen', { json: {} })).json();
      setServer(s);
      if (!lokal) teile.push(s.aus ? 'Die Update-Prüfung des Servers ist ausgeschaltet.' : s.update ? `Server: ${s.update.version} ist da.` : 'Server: aktuell.');
      if (d?.updateSuchen) {
        const u = await d.updateSuchen();
        if (!u) teile.push(`Mac-App: aktuell (${d.version}).`);
        else if (u.hindernis) teile.push(`Mac-App: ${u.version} ist da, kann sich hier aber nicht selbst aktualisieren – ${u.hindernis}`);
        else {
          // Found: downloaded and installed at once; the app restarts by itself.
          setErgebnis([...teile, `Mac-App: ${u.version} wird geladen …`].join(' '));
          await d.updateInstallieren();
          return;
        }
      }
      setErgebnis(teile.join(' '));
    } catch (e) { fehler(e); setFortschritt(''); } finally { setLaeuft(false); }
  }

  return (
    <div className="block">
      <h3>Version und Updates</h3>
      <dl className="versionen">
        <div><dt>{lokal ? 'Eingebauter Server' : 'Server'}</dt><dd>{serverVersion ?? '…'}
          {serverUpdate && <span className="chip gelb">Neu: {serverUpdate.version}</span>}
          {!serverUpdate && server && !server.aus && !lokal && <span className="chip gruen">aktuell</span>}</dd></div>
        <div><dt>Oberfläche</dt><dd>{__OBERFLAECHE__}
          {oberflaecheAlt && <> <span className="chip gelb">älter als der Server</span> <button type="button" className="link" onClick={() => location.reload()}>Neu laden</button></>}</dd></div>
        {d && <div><dt>Mac-App</dt><dd>{d.version}</dd></div>}
      </dl>
      <div className="buttons">
        <button type="button" className="primary" disabled={laeuft} onClick={suchen}>{laeuft ? 'Sucht …' : 'Nach Updates suchen'}</button>
        {(fortschritt || ergebnis) && <span className="meldung">{fortschritt || ergebnis}</span>}
      </div>
      {serverUpdate && !lokal && (
        <div className="hinweisbox klein update-befehl">
          <p>Der Server auf der Synology aktualisiert sich nicht selbst. Per SSH dort ausführen:</p>
          <code>{UPDATE_BEFEHL}</code>
          <div className="knopfreihe">
            <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(UPDATE_BEFEHL); setKopiert(true); setTimeout(() => setKopiert(false), 2000); } catch (e) { fehler(e); } }}>
              {kopiert ? 'Kopiert ✓' : 'Befehl kopieren'}</button>
            <button type="button" className="link" onClick={() => window.hv.extern(serverUpdate.url)}>Was ist neu?</button>
          </div>
        </div>
      )}
      {d && !d.updateSuchen && <p className="klein hinweis">Die Suche für die Mac-App gibt es ab der nächsten App-Version; bis dahin zeigt die Leiste unten neue Versionen an.</p>}
    </div>
  );
}

const zeitpunkt = (iso: string | null) => (iso ? new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : '–');

export function Einstellungen() {
  const [e, reload] = useLoad<Row>(() => call('einstellungen'), []);
  const [info] = useLoad(() => window.hv.info(), []);
  const [wiederherstellen, setWiederherstellen] = useState(false);
  // On the server only a Verwalter downloads or restores the whole database (it holds every user's account).
  const darfSichern = info?.modus !== 'server' || !!(info as Row | null)?.benutzer?.verwalter;
  const [werte, setWerte] = useState<Row>({});
  const [meldung, setMeldung] = useState('');
  const wert = (k: string) => werte[k] ?? e?.[k] ?? '';
  // Street and house number are two inputs; while editing both parts are kept apart and joined on saving.
  const [strasse, setStrasse] = useState<[string, string] | null>(null);
  const teil = (i: 0 | 1) => (strasse ?? strasseTeilen(e?.verwalter_strasse))[i];
  const setzeTeil = (i: 0 | 1, v: string) => {
    const neu: [string, string] = i === 0 ? [v, teil(1)] : [teil(0), v];
    setStrasse(neu);
    setWerte({ ...werte, verwalter_strasse: strasseVerbinden(...neu) });
  };

  // Plain elements, not inner components: an inner component would be new on every render and lose the input focus.
  const absender = (
        <div className="block">
          <h3>Verwalter (Absender auf Briefen und Abrechnungen)</h3>
          <div className="maske">
            {FELDER.map(([k, l]) => k === 'verwalter_strasse' ? (
              <label key={k} className="breit">Straße und Hausnummer<span className="strasse-nr">
                <input value={teil(0)} onChange={(ev) => setzeTeil(0, ev.target.value)} />
                <input aria-label="Hausnummer" placeholder="Nr." value={teil(1)} onChange={(ev) => setzeTeil(1, ev.target.value)} />
              </span></label>
            ) : (
              <label key={k}>{l}<input value={wert(k)} inputMode={k === 'verwalter_plz' ? 'numeric' : undefined} onChange={(ev) => {
                const v = ev.target.value;
                setWerte({ ...werte, [k]: v });
                // A postcode fills an empty place.
                if (k === 'verwalter_plz') orteZurPlz(v).then((orte) => orte.length === 1 && setWerte((w) => (String(w.verwalter_ort ?? e?.verwalter_ort ?? '').trim() ? w : { ...w, verwalter_ort: orte[0] })));
              }} /></label>
            ))}
          </div>
          <div className="buttons">
            <button className="primary" disabled={!Object.keys(werte).length} onClick={async () => {
              await call('setzeEinstellungen', werte);
              setWerte({});
              setStrasse(null);
              reload();
              setMeldung('Gespeichert.');
            }}>Speichern</button>
            {meldung && <span className="meldung">{meldung}</span>}
          </div>
        </div>
  );
  // Plain elements, not inner components: an inner component would be new on every render and lose the input focus.
  const sicherung = (
        <div className="block">
          <h3>Datensicherung</h3>
          <p className="hinweis">
            Alle Daten liegen in einer einzigen Datei. Mietshaus legt jeden Tag automatisch eine Sicherung im Ordner „sicherungen“
            daneben ab (die letzten 14 Tage, danach eine je Monat für ein Jahr) und zusätzlich vor jedem Programm-Update.
            Weil diese Sicherungen auf demselben Rechner liegen, sichere zusätzlich regelmäßig auf einen USB-Stick oder in die iCloud.
            Abgelegte Dokumente liegen im Ordner „dokumente“.
          </p>
          <label className="check">
            <input type="checkbox" checked={e?.auto_sicherung !== '0'} onChange={async (ev) => {
              await call('setzeEinstellungen', { auto_sicherung: ev.target.checked ? '1' : '0' });
              reload();
            }} /> Täglich automatisch sichern
          </label>
          <div className="buttons">
            {darfSichern ? <>
              <button className="primary" onClick={async () => {
                try {
                  const p = await window.hv.sicherung();
                  if (p) setMeldung(`Sicherung gespeichert: ${p}`);
                } catch (err) { fehler(err); }
              }}>Sicherung erstellen…</button>
              <button onClick={() => setWiederherstellen(true)}>Sicherung wiederherstellen…</button>
            </> : <span className="hinweis klein">Sicherungen herunterladen und einspielen darf nur ein Verwalter.</span>}
            {window.hvDesktop?.lokal && <button onClick={() => window.hv.sicherungsOrdnerOeffnen()}>Sicherungsordner öffnen</button>}
          </div>
          {wiederherstellen && <Wiederherstellen schliessen={() => setWiederherstellen(false)} />}
          {info && (
            <p className="klein hinweis">
              {info.modus === 'server' ? 'Auf dem Mietshaus-Server. ' : ''}Datenbank: {info.dbFile}<br />Dokumente: {info.dokumente}<br />Sicherungen: {info.sicherungen}<br />
              Letzte Änderung: {zeitpunkt(info.stand?.zeit ?? null)}{info.stand?.geraet_name ? ` (${info.stand.geraet_name})` : ''}{info.geraet ? ` · Dieses Gerät: ${info.geraet}` : ''}<br />
              Letzte automatische Sicherung: {zeitpunkt(info.letzte_auto_sicherung ?? null)}
            </p>
          )}
        </div>
  );

  // The groups of the sidebar (E-14): each shows only its own parts; empty groups (no Mac app, no server) are left out.
  const gruppen: { id: string; titel: string; teile: ReactNode[] }[] = [
    { id: 'allgemein', titel: 'Allgemein & Darstellung', teile: [<div key="a">{absender}</div>, <Darstellung key="d" />, <Zusatzfelder key="z" />] },
    { id: 'benutzer', titel: 'Benutzer & Zugang', teile: info?.modus === 'server' ? [<Benutzer key="b" />] : [] },
    { id: 'dokumente', titel: 'Dokumente & Automatik', teile: [<Dokumenteneingang key="e" />, <EmailVersand key="m" />, <Automatik key="a" />, <Bildsuche key="b" />] },
    { id: 'buchhaltung', titel: 'Buchhaltung & Steuer', teile: [<SteuerKalender key="s" />, <Festschreibung key="f" />, <Basiszins key="b" />] },
    { id: 'geraete', titel: 'Verbindung & Geräte', teile: [window.hvDesktop && <Verbindung key="v" />, window.hvDesktop && <ClaudeVerbindung key="c" />, <Mitteilungen key="m" />].filter(Boolean) },
    { id: 'system', titel: 'Sicherung & System', teile: [<VersionUndUpdates key="v" info={info} />, <div key="s">{sicherung}</div>] },
  ].filter((g) => g.teile.length);
  const [gewaehlt, setGewaehlt] = useState<string | null>(() => { try { return localStorage.getItem('einstellungen_gruppe'); } catch { return null; } });
  const waehlen = (id: string | null) => { setGewaehlt(id); try { if (id) localStorage.setItem('einstellungen_gruppe', id); } catch {} };
  // From the command palette (⌘K) while the page is already open.
  useEffect(() => {
    const auf = (e: Event) => setGewaehlt((e as CustomEvent<string>).detail);
    window.addEventListener('einstellungen-gruppe', auf);
    return () => window.removeEventListener('einstellungen-gruppe', auf);
  }, []);
  const aktiv = gruppen.find((g) => g.id === gewaehlt) ?? null;

  return (
    <section>
      <div className="toolbar"><h1>Einstellungen</h1></div>
      {/* On the phone the list comes first and a group opens on its own page; on wide screens both stand side by side. */}
      <div className={`einst-layout${aktiv ? ' mit-auswahl' : ''}`}>
        <nav className="einst-nav" aria-label="Bereiche der Einstellungen">
          {gruppen.map((g) => (
            <button key={g.id} className={g.id === aktiv?.id ? 'aktiv' : !aktiv && g === gruppen[0] ? 'aktiv vorgabe' : ''} aria-current={g.id === (aktiv ?? gruppen[0]).id ? 'page' : undefined} onClick={() => waehlen(g.id)}>{g.titel}</button>
          ))}
        </nav>
        <div className="einst-inhalt">
          <button className="link einst-zurueck" onClick={() => waehlen(null)}>‹ Alle Einstellungen</button>
          <h2>{(aktiv ?? gruppen[0]).titel}</h2>
          {(aktiv ?? gruppen[0]).teile}
        </div>
      </div>
    </section>
  );
}

function ClaudeVerbindung() {
  const [st, reload] = useLoad(() => window.hv.claudeStatus(), []);
  const [e, ladeE] = useLoad<Row>(() => call('einstellungen'), []);
  const [meldung, setMeldung] = useState('');
  return (
    <div className="block">
      <h3>Claude Desktop</h3>
      <p className="hinweis">
        Verbindet Mietshaus mit der Claude-Desktop-App (dein Claude-Abo genügt, kein API-Schlüssel nötig). Danach kannst du in
        Claude z. B. sagen: „Arbeite das Postfach im Mietshaus ab“ – Claude liest die Dokumente, legt sie ab und überträgt Rechnungen,
        Verträge, Zählerstände und Termine ins Programm. Alles, was Claude ändert, steht im Änderungsprotokoll und lässt sich dort rückgängig machen.
      </p>
      <label className="check">
        <input type="checkbox" checked={e?.claude_freigabe !== '0'} onChange={async (ev) => {
          await call('setzeEinstellungen', { claude_freigabe: ev.target.checked ? '1' : '0' });
          ladeE();
        }} /> Buchungen, Verträge und Änderungen an Personen (z. B. Bankverbindung) erst nach meiner Freigabe übernehmen (empfohlen)
      </label>
      {st && (
        <p>{st.verbunden ? <b className="meldung"><SYMBOL.erledigt size={15} /> Verbunden.</b> : st.installiert ? 'Noch nicht verbunden.' : 'Claude Desktop scheint nicht installiert zu sein (claude.ai/download).'}</p>
      )}
      <div className="buttons">
        <button className="primary" onClick={async () => {
          try {
            await window.hv.claudeVerbinden();
            setMeldung('Eingetragen. Bitte Claude Desktop einmal ganz beenden (⌘Q) und neu starten.');
            reload();
          } catch (e) { fehler(e); }
        }}>{st?.verbunden ? 'Verbindung erneuern' : 'Mit Claude Desktop verbinden'}</button>
        {meldung && <span className="meldung">{meldung}</span>}
      </div>
      {st && <p className="klein hinweis">Konfiguration: {st.datei}</p>}
    </div>
  );
}

function Dokumenteneingang() {
  const [e, reload] = useLoad<Row>(() => call('einstellungen'), []);
  const [f, setF] = useState<Row | null>(null);
  const [pw, setPw] = useState('');
  const [meldung, setMeldung] = useState('');
  const w = (k: string) => f?.[k] ?? e?.[k] ?? '';
  const set = (k: string, v: string) => setF({ ...(f ?? {}), [k]: v });
  const lauf = async (fn: () => Promise<unknown>) => {
    setMeldung('…');
    try { const r = await fn(); setMeldung(typeof r === 'string' ? r : JSON.stringify(r)); } catch (err) { setMeldung(`Fehler: ${String((err as Error)?.message ?? err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`); }
    reload();
  };
  return (
    <div className="block">
      <h3>Dokumenteneingang</h3>
      <p className="hinweis">Alles, was hier ankommt, landet automatisch im Postfach und wird gelesen.</p>
      <div className="panel">
        <b>Eingangsordner</b>
        <p className="klein hinweis">Z. B. der Scan-Ordner deines Scanners, ein Ordner auf der Synology oder in der iCloud, in den du vom iPhone Fotos speicherst. Eingelesene Dateien werden in den Unterordner „eingelesen“ verschoben.
          Auf dem Server ist das die Freigabe „eingang“ der Synology.</p>
        <div className="buttons">
          <span>{e?.eingangsordner ? <b>{e.eingangsordner}</b> : 'kein Ordner gewählt'}</span><span className="spacer" />
          {e?.eingangsordner && <button onClick={async () => { await window.hv.eingangsordnerAus(); reload(); }}>Ausschalten</button>}
          <button className="primary" onClick={async () => { await window.hv.eingangsordnerWaehlen(); reload(); }}>Ordner wählen…</button>
        </div>
      </div>
      <div className="panel">
        <b>E-Mail-Postfach (IMAP)</b>
        <p className="klein hinweis">Anhänge neuer E-Mails (Rechnungen, Bescheide, Verträge, Fotos …) werden alle 15 Minuten abgeholt. Die Mails selbst bleiben unverändert im Postfach. Tipp: ein eigenes Postfach oder einen Unterordner nur für die Verwaltung nehmen.</p>
        <div className="maske">
          <label className="breit">IMAP-Server<input value={w('mail_server')} placeholder="z. B. imap.gmx.net" onChange={(ev) => set('mail_server', ev.target.value)} /></label>
          <label>Port<input value={w('mail_port') || '993'} onChange={(ev) => set('mail_port', ev.target.value)} /></label>
          <label>Ordner<input value={w('mail_ordner') || 'INBOX'} onChange={(ev) => set('mail_ordner', ev.target.value)} /></label>
          <label className="breit">Benutzer<input value={w('mail_benutzer')} onChange={(ev) => set('mail_benutzer', ev.target.value)} /></label>
          <label className="breit">Passwort {e?.mail_passwort_enc || e?.mail_passwort_klar || e?.mail_passwort_server ? '(gespeichert)' : ''}<input type="password" value={pw} placeholder={e?.mail_passwort_enc || e?.mail_passwort_klar || e?.mail_passwort_server ? '••••••••' : ''} onChange={(ev) => setPw(ev.target.value)} /></label>
          <label>Erstmals Mails ab<input type="date" value={w('mail_ab')} onChange={(ev) => set('mail_ab', ev.target.value)} /></label>
          <label className="check"><input type="checkbox" checked={w('mail_texte') === '1'} onChange={(ev) => set('mail_texte', ev.target.checked ? '1' : '0')} /> Mails ohne Anhang als Text ablegen</label>
          <label className="check"><input type="checkbox" checked={w('mail_aktiv') === '1'} onChange={(ev) => set('mail_aktiv', ev.target.checked ? '1' : '0')} /> automatisch abrufen</label>
        </div>
        <div className="buttons">
          {meldung && <span className="meldung">{meldung}</span>}
          <span className="spacer" />
          <button onClick={() => lauf(async () => { await window.hv.mailSpeichern(f ?? {}, pw); setF(null); setPw(''); return window.hv.mailTesten(); })}>Speichern & testen</button>
          <button className="primary" disabled={!e?.mail_server} onClick={() => lauf(async () => { const r = await window.hv.mailAbrufen(); return `${r.mails} neue E-Mail(s), ${r.neu} Dokument(e) ins Postfach.`; })}>Jetzt abrufen</button>
        </div>
        {e?.mail_letzter_abruf && <p className="klein hinweis">Letzter Abruf: {new Date(e.mail_letzter_abruf).toLocaleString('de-DE')}{e.mail_letzter_fehler ? ` · Fehler: ${e.mail_letzter_fehler}` : ''}</p>}
      </div>
    </div>
  );
}

const LAENDER: [string, string][] = [['', 'nur bundesweite Feiertage'], ['BW', 'Baden-Württemberg'], ['BY', 'Bayern'], ['BE', 'Berlin'], ['BB', 'Brandenburg'],
  ['HB', 'Bremen'], ['HH', 'Hamburg'], ['HE', 'Hessen'], ['MV', 'Mecklenburg-Vorpommern'], ['NI', 'Niedersachsen'], ['NW', 'Nordrhein-Westfalen'],
  ['RP', 'Rheinland-Pfalz'], ['SL', 'Saarland'], ['SN', 'Sachsen'], ['ST', 'Sachsen-Anhalt'], ['SH', 'Schleswig-Holstein'], ['TH', 'Thüringen']];

// State for holidays (due dates on working days, notice periods) and VAT settings for commercial lettings.
function SteuerKalender() {
  const [e, reload] = useLoad<Row>(() => call('einstellungen'), []);
  if (!e) return null;
  const setzen = async (k: string, v: string) => { await call('setzeEinstellungen', { [k]: v }); reload(); };
  return (
    <div className="block">
      <h3>Kalender und Umsatzsteuer</h3>
      <div className="maske">
        <label>Bundesland der Häuser (Feiertage)
          <select value={e.bundesland ?? ''} onChange={(ev) => setzen('bundesland', ev.target.value)}>{LAENDER.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </label>
        <label>Umsatzsteuer berechnen nach
          <select value={e.ust_versteuerung ?? 'soll'} onChange={(ev) => setzen('ust_versteuerung', ev.target.value)}>
            <option value="soll">vereinbarten Entgelten (Soll)</option><option value="ist">vereinnahmten Entgelten (Ist)</option>
          </select>
        </label>
        <label>Voranmeldung
          <select value={e.ust_zeitraum ?? 'quartal'} onChange={(ev) => setzen('ust_zeitraum', ev.target.value)}>
            <option value="quartal">vierteljährlich</option><option value="monat">monatlich</option>
          </select>
        </label>
        <label>Nächste Rechnungsnummer<input defaultValue={e.rechnungsnr_naechste ?? `${new Date().getFullYear()}-001`} onBlur={(ev) => setzen('rechnungsnr_naechste', ev.target.value.trim())} /></label>
      </div>
      <p className="klein hinweis">Feiertage verschieben gesetzliche Fälligkeiten („3. Werktag“) und Kündigungsfristen. Umsatzsteuer betrifft nur Gewerbeeinheiten, bei denen du zur Umsatzsteuer optiert hast.</p>
    </div>
  );
}

function Automatik() {
  const [e, reload] = useLoad<Row>(() => call('einstellungen'), []);
  if (!e) return null;
  const an = e.auto_soll !== '0';
  return (
    <div className="block">
      <h3>Automatik</h3>
      <label className="check">
        <input type="checkbox" checked={an} onChange={async (ev) => { await call('setzeEinstellungen', { auto_soll: ev.target.checked ? '1' : '0' }); reload(); }} />
        Monatliche Forderungen (Miete, Vorauszahlungen, Hausgeld) automatisch buchen
      </label>
      <p className="klein hinweis">
        {e.auto_soll_ab ? `Aktiv seit ${e.auto_soll_ab.slice(5)}/${e.auto_soll_ab.slice(0, 4)}; frühere Monate werden nicht automatisch nachgebucht (dafür „Sollstellung“ nutzen).` : 'Startet mit dem aktuellen Monat.'}
        {e.auto_letzter_lauf ? ` Letzter Lauf: ${new Date(e.auto_letzter_lauf).toLocaleString('de-DE')}.` : ''}
      </p>
    </div>
  );
}

// Local image search: switched on, the image model is loaded once (about 90 MB) and the photos get keywords in the
// background; the photos never leave the server or this Mac.
function Bildsuche() {
  const [s, reload] = useLoad<Row>(() => call('bildsucheStatus'), []);
  useEffect(() => { if (!s?.an || (s.modell && s.fertig >= s.gesamt)) return; const t = setInterval(reload, 3000); return () => clearInterval(t); }, [s?.an, s?.modell, s?.fertig, s?.gesamt]);
  if (!s) return null;
  const mb = (b: number) => `${Math.round(b / 1e6)} MB`;
  return (
    <div className="block">
      <h3>Bildsuche (lokal)</h3>
      <label className="check">
        <input type="checkbox" checked={!!s.an} onChange={async (ev) => { await call(ev.target.checked ? 'bildsucheEinschalten' : 'bildsucheAusschalten'); reload(); }} />
        Fotos automatisch verschlagworten – dann findet die Suche „Heizung“, „Schimmel“ oder „Dachrinne“ auch in Fotos ohne Text
      </label>
      <p className="klein hinweis">
        Beim Einschalten wird das Bildmodell einmal geladen ({mb(s.groesse)}, von Hugging Face, mit Prüfsumme). Danach läuft alles hier – die Fotos verlassen den Server nicht.
        {s.an && !s.modell && (s.laden?.fehler ? <b className="fehlertext"> Laden fehlgeschlagen: {s.laden.fehler} – es wird später erneut versucht.</b>
          : s.laden ? ` Lädt … ${mb(s.laden.geladen)} von ${mb(s.laden.gesamt)}.` : ' Lädt gleich …')}
        {s.modell && ` ${s.fertig ?? 0} von ${s.gesamt ?? 0} Fotos verschlagwortet.`}
      </p>
      {!s.an && s.modell && <button className="klein" onClick={async () => { await call('bildsucheAusschalten', { modellLoeschen: true }); reload(); }}>Bildmodell löschen ({mb(s.groesse)})</button>}
    </div>
  );
}

function Darstellung() {
  const [thema, setThema] = useState<Thema>(anzeige.thema());
  const [schrift, setSchrift] = useState(anzeige.schrift());
  const [glas, setGlas] = useState<Glas>(anzeige.glas());
  const [symbole, setSymbole] = useState<SymbolStil>(anzeige.symbole());
  const [stil, setStil] = useState<Stil>(anzeige.stil());
  const [spiel, setSpiel] = useState(anzeige.spielerisch());
  const [ziel, setZiel] = useState(anzeige.wochenziel());
  return (
    <div className="block">
      <h3>Darstellung</h3>
      <div className="toolbar">
        <span>Stil</span>
        <Tabs tabs={[['klassisch', 'Klassisch'], ['warm', 'Warm (Claude)']]} value={stil} onChange={(x) => { anzeige.setzeStil(x); setStil(x); }} />
      </div>
      <div className="toolbar">
        <span>Farbschema</span>
        <Tabs tabs={[['system', 'wie macOS'], ['hell', 'Hell'], ['dunkel', 'Dunkel']]} value={thema} onChange={(t) => { anzeige.setzeThema(t); setThema(t); }} />
        <span style={{ marginLeft: 20 }}>Schriftgröße</span>
        <Tabs tabs={SCHRIFTGROESSEN.map(([f, l]) => [String(f), l] as [string, string])} value={String(schrift)}
          onChange={(f) => { anzeige.setzeSchrift(Number(f)); setSchrift(Number(f)); }} />
      </div>
      <div className="toolbar">
        <span>Glas-Effekt</span>
        <Tabs tabs={[['auto', 'Automatisch'], ['an', 'An'], ['aus', 'Aus']]} value={glas} onChange={(g) => { anzeige.setzeGlas(g); setGlas(g); }} />
        <span style={{ marginLeft: 20 }}>Symbole</span>
        <Tabs tabs={[['illustriert', 'Illustriert'], ['schlicht', 'Schlicht']]} value={symbole} onChange={(x) => { anzeige.setzeSymbole(x); setSymbole(x); }} />
      </div>
      <div className="toolbar">
        <span>Aufgaben: Wochenziel und Serie</span>
        <Tabs tabs={[['an', 'An'], ['aus', 'Aus']]} value={spiel ? 'an' : 'aus'} onChange={(x) => { anzeige.setzeSpielerisch(x === 'an'); setSpiel(x === 'an'); }} />
        {spiel && <label style={{ marginLeft: 20 }}>Ziel je Woche <input className="kurz num" type="number" min={1} value={ziel}
          onChange={(e) => { const n = Number(e.target.value); setZiel(n); if (n >= 1) anzeige.setzeWochenziel(n); }} /> erledigte Aufgaben</label>}
      </div>
      <p className="klein hinweis">Gilt für dieses Gerät. „Warm (Claude)“: warme Töne, helle Seitenleiste, Überschriften und große Zahlen mit Serifen;
        mit Hell und Dunkel kombinierbar. Die Schrift lässt sich auch jederzeit mit ⌘+ und ⌘− anpassen. „Automatisch“ verzichtet auf das Glas,
        wenn am Gerät „Transparenz reduzieren“ eingeschaltet ist. Wochenziel und Serie (Wochen ohne überfällige Aufgabe) stehen über dem Aufgaben-Board; keine Punkte, keine Ranglisten.</p>
    </div>
  );
}

function Festschreibung() {
  const [e, reload] = useLoad<Row>(() => call('einstellungen'), []);
  const [bis, setBis] = useState(`${new Date().getFullYear() - 1}-12-31`);
  if (!e) return null;
  return (
    <div className="block">
      <h3>Festschreibung (GoBD)</h3>
      <p className="hinweis">
        {e.festgeschrieben_bis ? <>Buchungen bis einschließlich <b>{e.festgeschrieben_bis.split('-').reverse().join('.')}</b> sind festgeschrieben: sie können nicht mehr geändert oder gelöscht, nur storniert werden.</>
          : 'Noch kein Zeitraum festgeschrieben. Nach dem Jahresabschluss bzw. der Abgabe an den Steuerberater sollte das Jahr festgeschrieben werden.'}
      </p>
      <div className="toolbar">
        <label>Festschreiben bis <input type="date" value={bis} onChange={(ev) => setBis(ev.target.value)} /></label>
        <button onClick={async () => {
          if (e.festgeschrieben_bis && bis < e.festgeschrieben_bis) return hinweis('Eine Festschreibung kann nicht zurückgenommen werden.');
          if (!await bestaetigen(`Alle Buchungen bis ${bis.split('-').reverse().join('.')} endgültig festschreiben?`)) return;
          await call('setzeEinstellungen', { festgeschrieben_bis: bis });
          reload();
        }}>Festschreiben</button>
      </div>
    </div>
  );
}

// Own fields for houses, units, people and contracts: shown in their forms under „Weitere Angaben“ and on their pages.
const ZF_TABELLEN: [string, string][] = [['objekte', 'Häuser'], ['einheiten', 'Einheiten'], ['personen', 'Personen'], ['mietverhaeltnisse', 'Mietverträge'], ['eigentum', 'Eigentümer']];
const ZF_TYPEN: [string, string][] = [['text', 'Text'], ['zahl', 'Zahl'], ['datum', 'Datum'], ['ja_nein', 'Ja/Nein'], ['auswahl', 'Auswahl']];
function Zusatzfelder() {
  const [rows, reload] = useLoad<Row[]>(() => call('liste', 'zusatzfelder', {}, 'reihenfolge'), []);
  const [edit, setEdit] = useState<Row | null>(null);
  if (!rows) return null;
  const schluessel = (t: string) => t.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'feld';
  return (
    <div className="block">
      <h3>Zusatzfelder</h3>
      <p className="hinweis">Eigene Angaben, die das Programm nicht kennt – z. B. Stellplatznummer, Schlüsselnummer, Kellerabteil oder Ansprechpartner beim Mieter.
        Sie erscheinen in den Formularen unter „Weitere Angaben“ und auf der Seite des Datensatzes.</p>
      {rows.length > 0 && (
        <table className="klein">
          <thead><tr><th>Für</th><th>Bezeichnung</th><th>Art</th><th /></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}><td>{ZF_TABELLEN.find(([k]) => k === r.tabelle)?.[1]}</td><td>{r.bezeichnung}</td><td>{ZF_TYPEN.find(([k]) => k === r.typ)?.[1]}{r.typ === 'auswahl' && r.optionen ? `: ${String(r.optionen).split(/[\n,;]/).map((x: string) => x.trim()).filter(Boolean).join(', ')}` : ''}</td>
              <td className="aktionen"><button onClick={() => setEdit(r)}>Bearbeiten</button></td></tr>
          ))}</tbody>
        </table>
      )}
      <div className="toolbar"><button onClick={() => setEdit({ tabelle: 'einheiten', typ: 'text', reihenfolge: rows.length + 1 })}>Neues Zusatzfeld</button></div>
      {edit && <FormDialog title={edit.id ? 'Zusatzfeld bearbeiten' : 'Neues Zusatzfeld'} row={edit}
        fields={(f) => [{ key: 'tabelle', label: 'Für', type: 'select', options: ZF_TABELLEN, required: true }, { key: 'bezeichnung', label: 'Bezeichnung', required: true },
          { key: 'typ', label: 'Art', type: 'select', options: ZF_TYPEN, required: true },
          ...(f.typ === 'auswahl' ? [{ key: 'optionen', label: 'Auswahlwerte (je Zeile oder durch Komma getrennt)', type: 'textarea' as const, wide: true }] : []),
          { key: 'reihenfolge', label: 'Reihenfolge', type: 'number' }]}
        onSave={(r) => call('save', 'zusatzfelder', { ...r, ...(r.id ? {} : { schluessel: `${schluessel(r.bezeichnung)}_${Date.now().toString(36).slice(-4)}` }) })}
        onDelete={edit.id ? async () => { if (await bestaetigen(`Zusatzfeld „${edit.bezeichnung}“ entfernen? Eingetragene Werte bleiben gespeichert, werden aber nicht mehr angezeigt.`)) await call('remove', 'zusatzfelder', edit.id); } : undefined}
        onClose={() => { setEdit(null); reload(); }} />}
    </div>
  );
}

// Base rate of § 247 BGB for default interest: the known rates come with the program, new ones (1 January, 1 July)
// are entered here until the next update.
function Basiszins() {
  const [b, reload] = useLoad<Row>(() => call('basiszinsen'), []);
  const [ab, setAb] = useState('');
  const [satz, setSatz] = useState('');
  if (!b) return null;
  return (
    <div className="block">
      <h3>Basiszinssatz (Verzugszinsen)</h3>
      <p className="hinweis">Verzugszinsen in Mahnungen: 5 Prozentpunkte über dem Basiszinssatz, bei Gewerbe 9 (§ 288 BGB). Die Bundesbank ändert den Satz
        zum 1. Januar und 1. Juli. Aktuell: <b>{String(b.tabelle.at(-1)?.satz ?? '–').replace('.', ',')} %</b> seit {b.tabelle.at(-1)?.ab.split('-').reverse().join('.')}.</p>
      {b.fehlt && <p className="fehler">Für das laufende Halbjahr fehlt der Satz – bitte bei der Bundesbank nachsehen und eintragen.</p>}
      <div className="toolbar">
        <label>gültig ab <select value={ab} onChange={(e) => setAb(e.target.value)}>
          <option value="">–</option>
          {[0, 1, 2].flatMap((n) => { const j = new Date().getFullYear() + n - 1; return [`${j}-01-01`, `${j}-07-01`]; })
            .filter((d) => !b.tabelle.some((t: Row) => t.ab === d) || b.eigene.some((x: Row) => x.ab === d)).map((d) => <option key={d} value={d}>{d.split('-').reverse().join('.')}</option>)}
        </select></label>
        <label>Satz (%)<input className="num kurz" inputMode="decimal" value={satz} placeholder="z. B. 1,52" onChange={(e) => setSatz(e.target.value)} /></label>
        <button disabled={!ab || !satz.trim() || !Number.isFinite(Number(satz.replace(',', '.')))} onClick={async () => {
          const eigene = [...b.eigene.filter((x: Row) => x.ab !== ab), { ab, satz: Number(satz.replace(',', '.')) }];
          await call('setzeEinstellungen', { basiszins_eigene: JSON.stringify(eigene) });
          setAb(''); setSatz(''); reload();
        }}>Eintragen</button>
      </div>
      <p className="klein hinweis">Bisher: {b.tabelle.slice(-6).map((t: Row) => `${t.ab.split('-').reverse().join('.')}: ${String(t.satz).replace('.', ',')} %`).join(' · ')}</p>
    </div>
  );
}

// Restore: one of the server's own backups or an uploaded file. The server checks it and compares it with the data in
// use; when it is older, or a newer backup of the same data exists (e.g. from another user), that is offered instead.
function Wiederherstellen(props: { schliessen: () => void }) {
  const [liste] = useLoad<Row[]>(() => anfrage('/api/sicherungen').then((r) => r.json()), []);
  const [laeuft, setLaeuft] = useState(false);
  const zeit = (iso: string | null) => (iso ? new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : 'unbekannt');
  const stand = (s: Row) => `${zeit(s.zeit)}${s.geraet ? ` (${s.geraet})` : ''}`;
  const pruefen = async (r: Response) => {
    const p = await r.json();
    const zeilen = [`Gewählte Sicherung: ${p.gewaehlt.name}, Stand ${stand(p.gewaehlt)}`, `Aktueller Datenbestand: Stand ${stand(p.jetzt)}`];
    if (p.anderer_bestand) zeilen.push('', 'Achtung: Die Sicherung gehört zu einem anderen Datenbestand.');
    if (p.aelter) zeilen.push('', 'Die Sicherung ist älter als der aktuelle Datenbestand. Alles, was danach eingetragen wurde – auch von anderen Nutzern –, ginge verloren.');
    if (p.neuere) zeilen.push('', `Neuere Sicherung gefunden: ${p.neuere.name}, Stand ${stand(p.neuere)}.`);
    zeilen.push('', 'Der jetzige Stand wird vorher automatisch gesichert.');
    const wahl = await frage({ titel: 'Sicherung wiederherstellen?', text: <>{zeilen.map((z, i) => (z ? <p key={i}>{z}</p> : <br key={i} />))}</>, optionen: [
      { id: 'nein', label: 'Abbrechen' },
      ...(p.neuere ? [{ id: 'neueste', label: 'Neueste Sicherung verwenden', primary: true }] : []),
      { id: 'ja', label: p.aelter ? 'Trotzdem diese wiederherstellen' : 'Wiederherstellen', primary: !p.neuere },
    ] });
    if (wahl !== 'ja' && wahl !== 'neueste') return;
    await anfrage('/api/sicherung/einspielen', { json: { kennung: p.kennung, neueste: wahl === 'neueste' } });
    location.reload();
  };
  const tun = async (fn: () => Promise<Response | null>) => {
    setLaeuft(true);
    try { const r = await fn(); if (r) await pruefen(r); } catch (err) { fehler(err); } finally { setLaeuft(false); }
  };
  return (
    <div className="panel">
      <div className="kz-zeile"><b>Sicherung wiederherstellen</b><button className="link" onClick={props.schliessen}>Schließen</button></div>
      <div className="buttons">
        <button disabled={laeuft} onClick={() => tun(async () => {
          const [f] = await dateienWaehlen({ endungen: ['sqlite'] });
          return f ? anfrage('/api/sicherung/pruefen', { roh: f, typ: 'application/octet-stream' }) : null;
        })}>Datei hochladen…</button>
      </div>
      {liste && liste.length > 0 && (
        <table className="klein">
          <thead><tr><th>Sicherung auf dem {window.hvDesktop?.lokal ? 'Mac' : 'Server'}</th><th>Stand</th><th /></tr></thead>
          <tbody>{liste.map((s) => (
            <tr key={s.name}><td>{s.name}</td><td>{stand(s)}</td>
              <td className="aktionen"><button disabled={laeuft} onClick={() => tun(() => anfrage(`/api/sicherung/pruefen?name=${encodeURIComponent(s.name)}`, { json: {} }))}>Prüfen…</button></td></tr>
          ))}</tbody>
        </table>
      )}
    </div>
  );
}

// The own account: e-mail address for „Passwort vergessen?“ links and changing the password with the current one.
function MeinZugang(props: { selbst: Row; neu: () => void }) {
  const [email, setEmail] = useState<string>(props.selbst.email ?? '');
  const [offen, setOffen] = useState(false);
  const [alt, setAlt] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [meldung, setMeldung] = useState('');
  const [fehlertext, setFehlertext] = useState('');
  useEffect(() => setEmail(props.selbst.email ?? ''), [props.selbst.email]);
  const aendern = async () => {
    setFehlertext('');
    if (pw !== pw2) return setFehlertext('Die neuen Passwörter stimmen nicht überein.');
    try {
      await call('passwortAendern', alt, pw);
      setOffen(false); setAlt(''); setPw(''); setPw2('');
      setMeldung('Passwort geändert. Andere angemeldete Geräte müssen sich neu anmelden.');
    } catch (e) { setFehlertext((e as Error).message); }
  };
  return (
    <div className="panel">
      <b>Mein Zugang ({props.selbst.login})</b>
      <div className="maske">
        <label className="breit">E-Mail für „Passwort vergessen?“
          <input type="email" value={email} placeholder="z. B. name@example.de" onChange={(e) => setEmail(e.target.value)} /></label>
      </div>
      <p className="klein hinweis">Dorthin schickt Mietshaus einen Link (zwei Stunden gültig), wenn du auf der Anmeldeseite „Passwort vergessen?“ wählst –
        vorausgesetzt, der E-Mail-Versand ist eingerichtet. Ohne Adresse geht die Bitte an die Verwalter.</p>
      <div className="buttons">
        {meldung && <span className="meldung">{meldung}</span>}<span className="spacer" />
        <button onClick={() => setOffen(!offen)}>Passwort ändern…</button>
        <button disabled={email.trim() === (props.selbst.email ?? '')} onClick={async () => {
          try { await call('emailSetzen', props.selbst.id, email.trim()); setMeldung(email.trim() ? 'E-Mail-Adresse gespeichert.' : 'E-Mail-Adresse entfernt.'); props.neu(); } catch (e) { fehler(e); }
        }}>E-Mail speichern</button>
      </div>
      {offen && (
        <form className="maske" onSubmit={(e) => { e.preventDefault(); aendern(); }}>
          <input type="text" autoComplete="username" value={props.selbst.login} readOnly hidden />
          <label className="breit">Bisheriges Passwort<input type="password" autoComplete="current-password" value={alt} onChange={(e) => setAlt(e.target.value)} /></label>
          <label>Neues Passwort<input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
          <label>Neues Passwort wiederholen<input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></label>
          <p className="klein hinweis breit">Mindestens 10 Zeichen. Danach bleibst du hier angemeldet; andere Geräte melden sich neu an.</p>
          {fehlertext && <p className="fehlertext breit">{fehlertext}</p>}
          <div className="buttons breit"><span className="spacer" />
            <button type="button" onClick={() => { setOffen(false); setFehlertext(''); }}>Abbrechen</button>
            <button type="submit" className="primary" disabled={!alt || !pw}>Passwort ändern</button></div>
        </form>
      )}
    </div>
  );
}

// Users of the server: all see and edit the same data; a Verwalter invites, locks and makes password links, everyone else
// only a password link for themselves. A new password ends that user's sessions.
function Benutzer() {
  const [liste, reload] = useLoad<Row[]>(() => call('benutzerListe'), []);
  const [ich] = useLoad(() => window.hv.info(), []);
  const selbst = (ich as Row | null)?.benutzer as Row | undefined;
  const verwalter = !!selbst?.verwalter;
  const verwalterNamen = (liste ?? []).filter((b) => b.verwalter && b.aktiv).map((b) => b.name).join(', ');
  const [neu, setNeu] = useState({ login: '', name: '' });
  const [einladung, setEinladung] = useState<Einladung | null>(null);
  const [rechte, setRechte] = useState<Row | null>(null);
  const [meldung, setMeldung] = useState('');
  const tun = async (fn: () => Promise<unknown>, text: string) => {
    try { await fn(); setMeldung(text); reload(); } catch (err) { fehler(err); }
  };
  const zeigen = (b: Row, r: Row) =>
    setEinladung({ name: b.name, login: b.login, token: r.token, bis: r.bis, adresse: location.origin, von: selbst?.name ?? 'Dein Verwalter', mitApp: !!window.hvDesktop });
  return (
    <div className="block">
      <h3>Benutzer</h3>
      <p className="hinweis">Alle Benutzer sehen und bearbeiten dieselben Daten; im Änderungsprotokoll steht, wer was geändert hat.
        {verwalter ? <> Personen einladen, Zugänge sperren und Passwort-Links erstellen dürfen nur Verwalter. Neue Personen bekommen ein Paket mit Anleitung
          und legen ihr Passwort selbst fest – kein Passwort muss weitergegeben werden.</>
          : <> Personen einladen und sperren dürfen nur Verwalter{verwalterNamen ? ` (${verwalterNamen})` : ''}. Einen neuen Passwort-Link für dich selbst erstellst du hier.</>}</p>
      <table className="klein">
        <thead><tr><th>Name</th><th>Benutzername</th><th>Status</th><th /></tr></thead>
        <tbody>{liste?.map((b) => (
          <tr key={b.id}><td>{b.name}</td><td>{b.login}</td>
            <td>{!b.aktiv ? 'gesperrt' : b.eingeladen ? `eingeladen${b.einladung_bis ? ` (bis ${new Date(b.einladung_bis).toLocaleDateString('de-DE')})` : ''}` : 'aktiv'}{b.verwalter ? ' · Verwalter' : ` · ${rollenText(b)}`}{b.claude ? ' · Claude verbunden' : ''}
              {b.passwort_anfrage && b.aktiv && <> <span className="chip gelb" title={`angefragt am ${new Date(b.passwort_anfrage).toLocaleString('de-DE')}`}>bittet um neues Passwort</span></>}</td>
            <td className="aktionen">
              {(verwalter || b.id === selbst?.id) && <button title="Neuer Einladungs-Link, z. B. bei vergessenem Passwort" onClick={() => tun(async () => zeigen(b, await call('einladungErneuern', b.id)), '')}>{b.eingeladen ? 'Einladung erneuern' : 'Passwort-Link'}</button>}
              {verwalter && !b.verwalter && <button onClick={() => setRechte(b)}>Rolle & Bereiche…</button>}
              {verwalter && <button onClick={() => tun(() => call('benutzerAendern', b.id, { aktiv: !b.aktiv }), b.aktiv ? 'Gesperrt.' : 'Wieder aktiv.')}>{b.aktiv ? 'Sperren' : 'Entsperren'}</button>}
              {verwalter && b.aktiv && <button onClick={async () => {
                if (!b.verwalter && !await bestaetigen(`${b.name} zum Verwalter machen? Verwalter können Personen einladen, sperren und für jeden ein neues Passwort setzen lassen.`)) return;
                tun(() => call('benutzerAendern', b.id, { verwalter: !b.verwalter }), b.verwalter ? 'Kein Verwalter mehr.' : 'Ist jetzt Verwalter.');
              }}>{b.verwalter ? 'Verwalter-Recht entziehen' : 'Zum Verwalter machen'}</button>}
            </td></tr>
        ))}</tbody>
      </table>
      {rechte && <RechteBearbeiten b={rechte} fertig={(text) => { setRechte(null); if (text) { setMeldung(text); reload(); } }} />}
      {einladung ? <EinladungFertig e={einladung} schliessen={() => setEinladung(null)} /> : verwalter && (
        <div className="panel">
          <b>Person einladen</b>
          <div className="maske">
            <label>Benutzername<input value={neu.login} placeholder="z. B. erika" onChange={(ev) => setNeu({ ...neu, login: ev.target.value.trim() })} /></label>
            <label>Name<input value={neu.name} placeholder="z. B. Erika Mustermann" onChange={(ev) => setNeu({ ...neu, name: ev.target.value })} /></label>
          </div>
          <div className="buttons"><span className="spacer" />
            <button className="primary" disabled={!neu.login} onClick={() => tun(async () => {
              const r = await call<Row>('personEinladen', neu);
              zeigen({ name: neu.name || neu.login, login: neu.login }, r as { token: string; bis: string });
              setNeu({ login: '', name: '' });
            }, '')}>Einladen…</button>
          </div>
        </div>
      )}
      {selbst && <MeinZugang selbst={(liste ?? []).find((b) => b.id === selbst.id) ?? selbst} neu={reload} />}
      <Passkeys />
      <div className="buttons">
        <button onClick={() => abmelden().then(() => location.reload())}>Abmelden</button>
        {meldung && <span className="meldung">{meldung}</span>}
      </div>
    </div>
  );
}

// „Mitarbeiter · ohne Finanzen“: the role and what differs from it, short for the table.
function rollenText(b: Row) {
  const r = ROLLEN[b.rolle ?? 'voll'] ?? ROLLEN.voll;
  const ab = Object.entries((b.bereiche ?? {}) as Record<string, boolean>);
  const name = (k: string) => BEREICHE.find(([x]) => x === k)?.[1] ?? k;
  const extra = [...ab.filter(([, v]) => v).map(([k]) => `+ ${name(k)}`), ...ab.filter(([, v]) => !v).map(([k]) => `ohne ${name(k)}`)];
  return [r.name, ...extra, b.welten ? `nur ${b.welten === 'weg' ? 'WEG' : 'Privat'}` : ''].filter(Boolean).join(' · ');
}

// Role, areas and world of one user (E-14). The template ticks its areas; a tick changed by hand is kept as the user's
// own switch, so a later change of the template still applies to the rest.
function RechteBearbeiten(props: { b: Row; fertig: (text?: string) => void }) {
  const [rolle, setRolle] = useState<string>(props.b.rolle ?? 'voll');
  const [eigene, setEigene] = useState<Partial<Record<Bereich, boolean>>>(props.b.bereiche ?? {});
  const [welten, setWelten] = useState<string | null>(props.b.welten ?? null);
  const sichtbar = sichtbareBereiche({ rolle, bereiche: eigene });
  const vorlage = new Set(ROLLEN[rolle]?.bereiche ?? []);
  const umschalten = (k: Bereich, an: boolean) => {
    const neu = { ...eigene };
    // Back to what the template says: no own switch any more.
    if (an === vorlage.has(k)) delete neu[k]; else neu[k] = an;
    setEigene(neu);
  };
  return (
    <div className="panel">
      <b>Rolle und Bereiche für {props.b.name}</b>
      <p className="hinweis klein"><b>Bereiche</b> blendet die App nur aus. Wer einen Bereich nicht sieht, erreicht dieselben Daten noch über Claude oder Verknüpfungen.
        <br /><b>Welt</b> sperrt der Server: Bei „nur Privat“ zeigt und ändert der Zugang nichts aus der WEG – keine Häuser, Konten, Verträge, Projekte, Finanzen oder Dokumente.</p>
      <div className="maske">
        <label>Rolle<select className="rollen-wahl" value={rolle} onChange={(e) => { setRolle(e.target.value); setEigene({}); }}>
          {Object.entries(ROLLEN).map(([k, r]) => <option key={k} value={k}>{r.name}</option>)}
        </select></label>
        <label>Welt<select value={welten ?? ''} onChange={(e) => setWelten(e.target.value || null)}>
          <option value="">Privat und WEG</option><option value="privat">nur Privat</option><option value="weg">nur WEG</option>
        </select></label>
      </div>
      <fieldset className="bereiche-wahl">
        <legend>Sichtbare Bereiche</legend>
        {BEREICHE.map(([k, name, was]) => (
          <label key={k} className="check"><input type="checkbox" checked={sichtbar.has(k)} onChange={(e) => umschalten(k, e.target.checked)} />
            <span>{name}{k in eigene && <span className="chip klein">{eigene[k] ? 'zusätzlich' : 'abgewählt'}</span>}<br /><span className="hinweis klein">{was}</span></span></label>
        ))}
        <p className="hinweis klein">Immer sichtbar: Cockpit, Aufgaben, Status, Ideen & Fehler und die Einstellungen (eigener Zugang, Passkeys, Abmelden).</p>
      </fieldset>
      <div className="buttons"><span className="spacer" />
        <button onClick={() => props.fertig()}>Abbrechen</button>
        <button className="primary" onClick={async () => {
          try { await call('benutzerAendern', props.b.id, { rolle, bereiche: eigene, welten }); props.fertig('Rolle gespeichert. Sie gilt nach dem nächsten Laden der Seite des Benutzers.'); } catch (err) { fehler(err); }
        }}>Speichern</button>
      </div>
    </div>
  );
}

// After inviting: the package (Mac app + guide + connect link), the guide alone, or the link – and the Tailscale step.
function EinladungFertig(props: { e: Einladung; schliessen: () => void }) {
  const e = props.e;
  const [fortschritt, setFortschritt] = useState('');
  const [meldung, setMeldung] = useState('');
  useEffect(() => window.hvDesktop?.bei('fortschritt', setFortschritt), []);
  return (
    <div className="panel">
      <div className="kz-zeile"><b>Einladung für {e.name}</b><button className="link" onClick={props.schliessen}>Fertig</button></div>
      <ol className="klein">
        <li><b>In Tailscale einladen:</b> Auf login.tailscale.com unter <i>Users → Invite users</i> die E-Mail-Adresse von {e.name} eintragen.
          {' '}<button className="link" onClick={() => window.hv.extern('https://login.tailscale.com/admin/users')}>Tailscale öffnen</button></li>
        <li><b>Paket weitergeben</b> (z. B. per AirDrop oder USB-Stick). Der Link darin gilt bis {new Date(e.bis).toLocaleDateString('de-DE')} und nur einmal.</li>
      </ol>
      <div className="buttons">
        {fortschritt && <span className="hinweis">{fortschritt}</span>}{meldung && <span className="meldung">{meldung}</span>}<span className="spacer" />
        <button onClick={async () => { await navigator.clipboard.writeText(einladungsLink(e)); setMeldung('Link kopiert.'); }}>Link kopieren</button>
        <button onClick={() => window.hv.speichern(anleitungHtml({ ...e, mitApp: false }), `Mietshaus-Einladung ${e.name}.html`, { name: 'HTML', extensions: ['html'] })}>Nur Anleitung speichern</button>
        {window.hvDesktop && <button className="primary" disabled={!!fortschritt} onClick={async () => {
          try {
            const p = await window.hvDesktop!.paketErstellen({ titel: e.name, anleitung: anleitungHtml({ ...e, mitApp: true }), link: verbindenLink(e) });
            if (p) setMeldung(`Paket gespeichert: ${p}`);
          } catch (err) { setFortschritt(''); fehler(err); }
        }}>Paket mit Mac-App speichern…</button>}
      </div>
    </div>
  );
}

// Mac app only: work on this Mac (local) or with the Mietshaus server on the NAS.
function Verbindung() {
  const [v, reload] = useLoad(() => window.hvDesktop!.verbindung(), []);
  const [adresse, setAdresse] = useState<string | null>(null);
  const [fortschritt, setFortschritt] = useState('');
  useEffect(() => window.hvDesktop!.bei('fortschritt', setFortschritt), []);
  if (!v) return null;
  const wert = adresse ?? v.adresse ?? '';
  return (
    <div className="block">
      <h3>Verbindung</h3>
      <p className="hinweis">
        <b>Server:</b> Alle arbeiten mit derselben Datenbank auf der Synology, erreichbar über Tailscale (z. B. https://nas.dein-tailnet.ts.net).
        <b> Lokal:</b> Die Daten liegen nur auf diesem Mac, z. B. zum Arbeiten ohne Verbindung. Zwischen beiden wird nichts abgeglichen.
      </p>
      <div className="maske">
        <label className="breit">Server-Adresse<input value={wert} placeholder="https://nas.dein-tailnet.ts.net" onChange={(ev) => setAdresse(ev.target.value)} /></label>
      </div>
      <div className="buttons">
        <span>Jetzt: <b>{v.art === 'server' ? `Server ${v.adresse}` : 'lokal auf diesem Mac'}</b></span><span className="spacer" />
        {v.art === 'server' && <button onClick={() => window.hvDesktop!.verbindungSetzen('lokal').then(reload)}>Lokal arbeiten</button>}
        <button className="primary" disabled={!/^https?:\/\/\S+$/.test(wert)} onClick={() => window.hvDesktop!.verbindungSetzen('server', wert.trim()).then(reload)}>Mit Server verbinden</button>
      </div>
      {v.art === 'server' && (
        <div className="buttons">
          <span className="klein hinweis">Einmalig: die Daten und Dokumente dieses Macs in den noch leeren Server übernehmen.</span><span className="spacer" />
          <button onClick={async () => {
            if (!await bestaetigen('Datenbank und alle Dokumente dieses Macs auf den Server übertragen? Das geht nur, solange der Server noch leer ist.', { ja: 'Übertragen' })) return;
            try { await window.hvDesktop!.datenUebertragen(); location.reload(); } catch (err) { setFortschritt(''); fehler(err); }
          }}>Daten dieses Macs übertragen…</button>
        </div>
      )}
      {fortschritt && <p className="meldung">{fortschritt}</p>}
    </div>
  );
}

// Sending e-mails (SMTP): the server sends mails written in Mietshaus and files them in the archive.
function EmailVersand() {
  const [e, reload] = useLoad<Row>(() => call('einstellungen'), []);
  const [f, setF] = useState<Row | null>(null);
  const [pw, setPw] = useState('');
  const [meldung, setMeldung] = useState('');
  const w = (k: string) => f?.[k] ?? e?.[k] ?? '';
  const set = (k: string, v: string) => setF({ ...(f ?? {}), [k]: v });
  const speichernUndTesten = async () => {
    setMeldung('…');
    try {
      await anfrage('/api/smtp/speichern', { json: { cfg: f ?? {}, pw: pw || undefined } });
      setF(null); setPw('');
      window.dispatchEvent(new Event('hv-smtp-geaendert'));
      setMeldung((await (await anfrage('/api/smtp/testen', { json: {} })).json()).text);
    } catch (err) { setMeldung(`Fehler: ${(err as Error).message}`); }
    reload();
  };
  return (
    <div className="block">
      <h3>E-Mail-Versand</h3>
      <p className="hinweis">Damit sendet Mietshaus E-Mails selbst – mit Dokumenten aus dem Archiv als Anhang – und legt jede gesendete E-Mail im Archiv ab.
        Ohne Einrichtung öffnet „E-Mail“ wie bisher dein Mailprogramm.</p>
      <div className="maske">
        <label className="breit">SMTP-Server<input value={w('smtp_server')} placeholder="z. B. mail.gmx.net" onChange={(ev) => set('smtp_server', ev.target.value)} /></label>
        <label>Port<input value={w('smtp_port') || (w('smtp_ssl') === 'ssl' ? '465' : '587')} onChange={(ev) => set('smtp_port', ev.target.value)} /></label>
        <label>Verschlüsselung<select value={w('smtp_ssl') || 'starttls'} onChange={(ev) => set('smtp_ssl', ev.target.value)}>
          <option value="starttls">STARTTLS (Port 587)</option><option value="ssl">SSL/TLS (Port 465)</option></select></label>
        <label className="breit">Benutzer<input value={w('smtp_benutzer')} onChange={(ev) => set('smtp_benutzer', ev.target.value)} /></label>
        <label className="breit">Passwort {e?.smtp_passwort_server || e?.smtp_passwort_enc || e?.smtp_passwort_klar ? '(gespeichert)' : '(leer = wie beim Abrufen, wenn gleicher Benutzer)'}
          <input type="password" value={pw} onChange={(ev) => setPw(ev.target.value)} /></label>
        <label className="breit">Absender<input value={w('smtp_absender')} placeholder="Hausverwaltung Muster <info@beispiel.de>" onChange={(ev) => set('smtp_absender', ev.target.value)} /></label>
        <label className="check"><input type="checkbox" checked={w('smtp_kopie') === '1'} onChange={(ev) => set('smtp_kopie', ev.target.checked ? '1' : '0')} /> Kopie an mich (Absender)</label>
      </div>
      <div className="buttons">
        {meldung && <span className="meldung">{meldung}</span>}<span className="spacer" />
        <button className="primary" onClick={speichernUndTesten}>Speichern & testen</button>
      </div>
    </div>
  );
}

// Notifications on this device: Web Push in the browser / home-screen app, macOS notifications in the Mac app.
function Mitteilungen() {
  const [abo, ladeAbo] = useLoad(() => pushAbo().then(async (a) => (a ? { a, arten: (await (await anfrage('/api/push/status', { json: { endpoint: a.endpoint } })).json())?.arten?.split(',') ?? [] } : null)), []);
  const [arten, setArten] = useState<string[] | null>(null);
  const [meldung, setMeldung] = useState('');
  const [desktopAn, setDesktopAn] = useState(() => { try { return localStorage.getItem('mitteilungen') !== '0'; } catch { return true; } });
  const gewaehlt: string[] = arten ?? abo?.arten ?? ARTEN.map(([k]) => k);
  const tun = async (fn: () => Promise<unknown>, text: string) => {
    try { await fn(); setMeldung(text); ladeAbo(); } catch (e) { setMeldung(`Fehler: ${(e as Error).message}`); }
  };
  if (window.hvDesktop) {
    return (
      <div className="block">
        <h3>Mitteilungen</h3>
        <label className="check"><input type="checkbox" checked={desktopAn} onChange={(e) => {
          setDesktopAn(e.target.checked);
          try { localStorage.setItem('mitteilungen', e.target.checked ? '1' : '0'); } catch {}
        }} /> macOS-Mitteilungen zeigen (neue Dokumente, zugewiesene Vorgänge, Probleme mit der Sicherung), solange Mietshaus läuft und nicht im Vordergrund ist</label>
        <p className="klein hinweis">Auf dem iPhone kommen Mitteilungen auch bei geschlossener App: Mietshaus dort im Browser öffnen, zum Home-Bildschirm hinzufügen und hier unter Einstellungen einschalten.</p>
      </div>
    );
  }
  return (
    <div className="block">
      <h3>Mitteilungen auf diesem Gerät</h3>
      {!pushMoeglich() ? <p className="hinweis">Dieser Browser kann keine Mitteilungen empfangen.</p>
        : homeBildschirmNoetig() ? <p className="hinweis">Auf iPhone und iPad gehen Mitteilungen nur für Mietshaus auf dem Home-Bildschirm: unten auf <b>Teilen → Zum Home-Bildschirm</b> tippen, Mietshaus von dort öffnen und hier einschalten.</p>
          : <>
            <p className="hinweis">Mitteilungen kommen auch, wenn Mietshaus geschlossen ist.</p>
            {ARTEN.map(([k, l]) => (
              <label key={k} className="check"><input type="checkbox" checked={gewaehlt.includes(k)}
                onChange={(e) => setArten(e.target.checked ? [...gewaehlt, k] : gewaehlt.filter((x: string) => x !== k))} /> {l}</label>
            ))}
            <div className="buttons">
              {meldung && <span className="meldung">{meldung}</span>}<span className="spacer" />
              {abo && <button onClick={() => tun(pushAusschalten, 'Ausgeschaltet.')}>Ausschalten</button>}
              {abo && <button onClick={() => tun(async () => { const r = await (await anfrage('/api/push/test', { json: {} })).json(); if (!r.gesendet) throw new Error('nichts gesendet'); }, 'Test gesendet.')}>Test senden</button>}
              <button className="primary" onClick={() => tun(() => pushEinschalten(gewaehlt), 'Eingeschaltet.')}>{abo ? 'Auswahl speichern' : 'Einschalten'}</button>
            </div>
          </>}
    </div>
  );
}

// The logged-in user's passkeys: add one for this device (Touch ID / Face ID), remove old ones.
function Passkeys() {
  const [liste, reload] = useLoad<Row[]>(() => call('passkeyListe'), []);
  const [meldung, setMeldung] = useState('');
  const zeit = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('de-DE') : '–');
  return (
    <div className="panel">
      <b>Meine Passkeys</b>
      <p className="klein hinweis">Anmelden mit Touch ID, Face ID oder einem Sicherheitsschlüssel statt Passwort – im Browser und auf dem iPhone (über HTTPS, also die Tailscale-Adresse).
        Das Passwort bleibt als Ersatz.</p>
      {!!liste?.length && (
        <table className="klein"><tbody>{liste.map((p) => (
          <tr key={p.id}><td>{p.name}</td><td>angelegt {zeit(p.erstellt)}</td><td>zuletzt {zeit(p.zuletzt)}</td>
            <td className="aktionen"><button onClick={async () => { if (await bestaetigen(`Passkey „${p.name}“ entfernen?`)) { await call('passkeyLoeschen', p.id); reload(); } }}>Entfernen</button></td></tr>
        ))}</tbody></table>
      )}
      <div className="buttons">
        {meldung && <span className="meldung">{meldung}</span>}<span className="spacer" />
        {passkeyMoeglich() ? <button onClick={async () => {
          const name = window.prompt('Name für diesen Passkey, z. B. „Mein iPhone“:', /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : 'Mac');
          if (!name) return;
          try { await passkeyHinzufuegen(name); setMeldung('Passkey gespeichert.'); reload(); } catch (e) {
            if ((e as Error).name !== 'NotAllowedError') setMeldung(`Fehler: ${(e as Error).message}`);
          }
        }}>Passkey für dieses Gerät hinzufügen</button>
          : <span className="klein hinweis">{window.hvDesktop ? 'In der Mac-App nicht möglich – im Browser (Safari) unter der Server-Adresse einrichten.' : 'Nur über HTTPS möglich (Tailscale-Adresse).'}</span>}
      </div>
    </div>
  );
}
