// Parsers for bank statement files and writers for SEPA payment files.
import { lokalZeit, parseCent } from './api';

export type Umsatz = { ref: string; datum: string; betrag_ct: number; name: string; iban: string; zweck: string };

const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
};

// Detects the format from the content: CAMT.052/053/054 XML, MT940 or CSV.
export function leseKontoauszug(bytes: Uint8Array): Umsatz[] {
  const utf8 = new TextDecoder('utf-8').decode(bytes);
  if (/<\?xml|<Document/.test(utf8.slice(0, 2000))) return camt(utf8);
  const text = utf8.includes('�') ? new TextDecoder('windows-1252').decode(bytes) : utf8;
  if (/:20:|:61:/.test(text)) return mt940(text);
  return csv(text);
}

// The banks deliver CAMT as a ZIP with one file per day: all of them are read (F-139).
export async function leseBankdatei(bytes: Uint8Array): Promise<Umsatz[]> {
  if (!(bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4)) return leseKontoauszug(bytes);
  const dateien = (await entpacken(bytes)).filter((f) => /\.(xml|sta|mt940|txt|csv)$/i.test(f.name) && !/(^|\/)(\.|__MACOSX)/.test(f.name));
  if (!dateien.length) throw new Error('In diesem ZIP-Archiv ist kein Kontoauszug (CAMT, MT940 oder CSV).');
  const je = new Map<string, Umsatz>();
  // Overlapping files of one archive repeat a transaction with the same reference.
  for (const f of dateien.sort((a, b) => a.name.localeCompare(b.name))) for (const u of leseKontoauszug(f.daten)) je.set(u.ref, u);
  return [...je.values()];
}

// Entries of a ZIP archive, read from its directory at the end (the local headers may lack the sizes).
async function entpacken(b: Uint8Array): Promise<{ name: string; daten: Uint8Array }[]> {
  const kaputt = () => new Error('Das ZIP-Archiv ist beschädigt oder verschlüsselt.');
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let ende = b.length - 22;
  while (ende >= 0 && v.getUint32(ende, true) !== 0x06054b50) ende--;
  if (ende < 0) throw kaputt();
  const out: { name: string; daten: Uint8Array }[] = [];
  let p = v.getUint32(ende + 16, true), summe = 0;
  for (let n = v.getUint16(ende + 10, true); n > 0; n--) {
    if (p + 46 > b.length || v.getUint32(p, true) !== 0x02014b50 || v.getUint16(p + 8, true) & 1) throw kaputt();
    const art = v.getUint16(p + 10, true), gepackt = v.getUint32(p + 20, true), gross = v.getUint32(p + 24, true), nl = v.getUint16(p + 28, true), ort = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    if (name.endsWith('/')) continue;
    if ((summe += gross) > 100_000_000) throw new Error('Das ZIP-Archiv ist für einen Kontoauszug zu groß.');
    const ab = ort + 30 + v.getUint16(ort + 26, true) + v.getUint16(ort + 28, true);
    const roh = b.slice(ab, ab + gepackt);
    if (art !== 0 && art !== 8) throw kaputt();
    out.push({ name, daten: art === 0 ? roh : new Uint8Array(await new Response(new Blob([roh]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer().catch(() => { throw kaputt(); })) });
  }
  return out;
}

function camt(xml: string): Umsatz[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const tag = (el: Element | Document, name: string) => el.getElementsByTagNameNS('*', name);
  const text = (el: Element | null | undefined, ...pfad: string[]) => {
    let cur: Element | null | undefined = el;
    for (const p of pfad) cur = cur ? tag(cur, p)[0] : null;
    return cur?.textContent?.trim() ?? '';
  };
  const out: Umsatz[] = [];
  // References without one from the bank get a running number, so equal transactions on one day stay apart.
  const ohneRef = zaehler();
  const kind = (el: Element, name: string) => Array.from(el.childNodes).find((n) => (n as Element).localName === name) as Element | undefined;
  for (const e of Array.from(tag(doc, 'Ntry'))) {
    // Only noted so far (CAMT.052 of the day): it comes again, with other data, once it is booked (F-140).
    if (/^(PDNG|INFO|FUTR)$/.test(text(kind(e, 'Sts')))) continue;
    const eigene = text(kind(e.parentNode as Element, 'Acct'), 'IBAN');
    const betrag = Math.round(Number(text(kind(e, 'Amt'))) * 100);
    const ein = text(e, 'CdtDbtInd') === 'CRDT';
    const datum = (text(e, 'BookgDt', 'Dt') || text(e, 'BookgDt', 'DtTm') || text(e, 'ValDt', 'Dt')).slice(0, 10);
    const eintragRef = text(kind(e, 'AcctSvcrRef')) || text(kind(e, 'NtryRef'));
    // A batch booking (e.g. the own direct-debit file) carries one TxDtls per payer: each becomes its own line.
    const details = Array.from(tag(e, 'TxDtls'));
    const teile = details.length > 1 && details.every((d) => text(d, 'Amt')) ? details : [details[0] ?? e];
    teile.forEach((d, i) => {
      const ct = teile.length > 1 ? Math.round(Number(text(kind(d, 'Amt')) || text(d, 'TxAmt', 'Amt') || text(d, 'Amt')) * 100) : betrag;
      // The other side – in a return the roles stay those of the first payment, so the own account tells which it is.
      let gegen = ein ? 'Dbtr' : 'Cdtr';
      if (eigene && text(d, 'RltdPties', `${gegen}Acct`, 'IBAN') === eigene) gegen = ein ? 'Cdtr' : 'Dbtr';
      const name = text(d, 'RltdPties', gegen, 'Nm') || text(d, 'RltdPties', gegen, 'Pty', 'Nm');
      const iban = text(d, 'RltdPties', `${gegen}Acct`, 'IBAN');
      const zweck = Array.from(tag(d, 'Ustrd')).map((u) => u.textContent?.trim()).join(' ') || text(d, 'CdtrRefInf', 'Ref') || text(e, 'AddtlNtryInf');
      const e2e = text(d, 'EndToEndId');
      const bankRef = teile.length > 1 ? (eintragRef ? `${eintragRef}/${i + 1}` : text(d, 'AcctSvcrRef') || text(d, 'TxId')) : eintragRef || text(d, 'AcctSvcrRef');
      // The end-to-end id alone is shared by a debit and its return: the direction keeps them apart.
      const id = bankRef || (e2e && e2e !== 'NOTPROVIDED' ? `${e2e}:${ein ? 'C' : 'D'}` : '');
      out.push({ ref: 'camt:' + (id || ohneRef(`${datum}|${ct}|${name}|${zweck}`)), datum, betrag_ct: ein ? ct : -ct, name, iban, zweck });
    });
  }
  return out;
}

// Identical transactions on the same day get a running number, so re-imports of overlapping files are still recognised.
function zaehler() {
  const n = new Map<string, number>();
  return (key: string) => {
    const i = (n.get(key) ?? 0) + 1;
    n.set(key, i);
    return hash(key) + (i > 1 ? `-${i}` : '');
  };
}

function mt940(text: string): Umsatz[] {
  const out: Umsatz[] = [];
  const id = zaehler();
  const felder = text.replace(/\r/g, '').split(/\n(?=:\d\d[A-Z]?:)/);
  for (let i = 0; i < felder.length; i++) {
    const f = felder[i];
    if (!f.startsWith(':61:')) continue;
    const m = /^:61:(\d{2})(\d{2})(\d{2})(\d{4})?(R?[CD])([A-Z])?([\d,]+)/.exec(f);
    if (!m) continue;
    const valuta = `20${m[1]}-${m[2]}-${m[3]}`;
    // The day of booking (month and day only) like in CAMT and online; around New Year it is of the year beside.
    const jahr = m[4] ? 2000 + Number(m[1]) + (m[4].slice(0, 2) === '01' && m[2] === '12' ? 1 : m[4].slice(0, 2) === '12' && m[2] === '01' ? -1 : 0) : 0;
    const datum = m[4] ? `${jahr}-${m[4].slice(0, 2)}-${m[4].slice(2)}` : valuta;
    const betrag = Math.round(Number(m[7].replace(',', '.')) * 100);
    const ein = m[5] === 'C' || m[5] === 'RD';
    const info = felder[i + 1]?.startsWith(':86:') ? felder[i + 1].slice(4).replace(/\n/g, '') : '';
    // Structured :86: subfields: ?20–?29 purpose, ?31 account or IBAN, ?32/?33 name, ?38 IBAN.
    const sub: Record<string, string> = {};
    for (const s of info.split('?').slice(1)) sub[s.slice(0, 2)] = (sub[s.slice(0, 2)] ?? '') + s.slice(2);
    const zweck = Object.keys(sub).filter((k) => k >= '20' && k <= '29').sort().map((k) => sub[k]).join('') || info;
    const name = ((sub['32'] ?? '') + (sub['33'] ?? '')).trim();
    out.push({ ref: 'mt940:' + id(`${valuta}|${betrag}|${ein}|${name}|${zweck}`), datum, betrag_ct: ein ? betrag : -betrag, name, iban: sub['38'] || (/^[A-Z]{2}\d{2}/.test(sub['31'] ?? '') ? sub['31'] : ''), zweck: zweck.trim() });
  }
  return out;
}

// Fields of a CSV text. A quote opens a field only at its start, so one inside an unquoted purpose does no harm; a quoted
// field may contain the separator and line breaks.
function csvZeilen(text: string, trenner: string): string[][] {
  const zeilen: string[][] = [];
  let zeile: string[] = [], feld = '', q = false, warQ = false;
  const ende = () => { zeile.push(warQ ? feld.replace(/\s*\n\s*/g, ' ').trim() : feld.trim()); feld = ''; warQ = false; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c !== '"') feld += c;
      else if (text[i + 1] === '"') { feld += '"'; i++; } else q = false;
    } else if (c === '"' && !feld.trim()) { q = true; warQ = true; feld = ''; }
    else if (c === trenner) ende();
    else if (c === '\n') { ende(); zeilen.push(zeile); zeile = []; }
    else if (c !== '\r') feld += c;
  }
  if (feld || zeile.length) { ende(); zeilen.push(zeile); }
  return zeilen;
}

// CSV exports of the banks: the columns are found by their names. The names are tried in order of preference over all
// columns – not column by column, or „Buchungstext“ would win over „Verwendungszweck“ and „Umsatztyp“ over „Betrag“ (F-138).
function csv(text: string): Umsatz[] {
  const DATUM = [/^buchungstag|^buchungsdatum|^buchung$|^booking date/, /^datum/, /\bdate\b/, /valuta|wertstellung/];
  const BETRAG = [/^betrag/, /^amount/, /^umsatz(?!art|typ|anzeige)/, /betrag|amount/];
  // The own account stands beside the other one in some exports.
  const EIGEN = /auftragskonto|kontoinhaber|account name|bankname|abweichend/;
  const spalte = (kopf: string[], namen: RegExp[]) => {
    for (const n of namen) { const i = kopf.findIndex((k) => n.test(k) && !EIGEN.test(k)); if (i >= 0) return i; }
    return -1;
  };
  const klein = (z: string[]) => z.map((k) => k.toLowerCase());
  const hatHaben = (k: string[]) => k.includes('soll') && k.includes('haben');
  const istKopf = (z: string[]) => { const k = klein(z); return k.length > 1 && spalte(k, DATUM) >= 0 && (spalte(k, BETRAG) >= 0 || hatHaben(k)); };
  const [zeilen, kopfIdx] = [';', ',', '\t'].map((tr) => { const z = csvZeilen(text, tr); return [z, z.findIndex(istKopf)] as const; }).find(([, i]) => i >= 0) ?? [[], -1];
  if (kopfIdx < 0) throw new Error('Unbekanntes Dateiformat. Unterstützt werden CAMT (XML), MT940 und CSV mit Spalten Datum und Betrag.');
  const kopf = klein(zeilen[kopfIdx]);
  const iDatum = spalte(kopf, DATUM), iBetrag = spalte(kopf, BETRAG);
  const [iSoll, iHaben] = hatHaben(kopf) ? [kopf.indexOf('soll'), kopf.indexOf('haben')] : [-1, -1];
  // Payer and payee in one column (the other side) or in two (then the direction decides).
  const iName = spalte(kopf, [/zahlungsbeteiligter/, /^(empf(ä|ae)nger|beg(ü|ue)nstigter)\W*\/\W*(zahlungspflichtig|auftraggeber)/, /auftraggeber\W*\/\W*(empf|beg)/, /partner|payee/, /empf(ä|ae)nger|beg(ü|ue)nstigte|auftraggeber|zahlungspflichtig|name/]);
  const iVon = kopf.findIndex((k) => /auftraggeber|zahlungspflichtig/.test(k) && !/empf|beg(ü|ue)nst/.test(k) && !EIGEN.test(k));
  const iAn = kopf.findIndex((k) => /empf(ä|ae)nger|beg(ü|ue)nstigte/.test(k) && !/auftraggeber|zahlungspflichtig/.test(k) && !EIGEN.test(k));
  const iIban = spalte(kopf, [/iban.*zahlungsbeteiligter/, /iban/]);
  const iZweck = spalte(kopf, [/verwendungszweck/, /zweck/, /purpose|reference/, /buchungstext/]);
  const iText = spalte(kopf, [/^buchungstext/]);
  const iStatus = spalte(kopf, [/^status$/, /^info$/]);
  // Debit or credit as a letter of its own beside an amount without sign (older exports of the cooperative banks).
  const iSH = kopf.findIndex((k, i) => i !== iBetrag && (k === '' || /soll.?\/.?haben/.test(k)));
  // The reference keeps the columns it was made from before F-138: a statement read then is still recognised as booked.
  const alt = (...namen: RegExp[]) => kopf.findIndex((k) => namen.some((n) => n.test(k)));
  const altName = alt(/empfänger|auftraggeber|name|zahlungspflichtige|beguenstigter|begünstigter/), altZweck = alt(/verwendungszweck|zweck|purpose|buchungstext/);
  const out: Umsatz[] = [];
  const id = zaehler();
  let unlesbar = 0;
  for (const c of zeilen.slice(kopfIdx + 1)) {
    if (c.length < 3) continue;
    // Not booked yet: it comes again, with other data, once it is.
    if (iStatus >= 0 && /vorgemerkt|ausstehend|pending/i.test(c[iStatus] ?? '')) continue;
    const zahl = (i: number) => parseCent((c[i] ?? '').replace(/[^\d,.-]/g, ''));
    const d = c[iDatum] ?? '';
    const dm = /^(\d{1,2})\.(\d{1,2})\.(\d{2,4})$/.exec(d);
    const datum = dm ? `${dm[3].length === 2 ? '20' + dm[3] : dm[3]}-${dm[2].padStart(2, '0')}-${dm[1].padStart(2, '0')}` : d.slice(0, 10);
    let betrag = iSoll >= 0 && (zahl(iSoll) || zahl(iHaben)) ? Math.abs(zahl(iHaben)) || -Math.abs(zahl(iSoll)) : zahl(iBetrag);
    if (iSH >= 0 && /^s$/i.test(c[iSH] ?? '')) betrag = -Math.abs(betrag);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(datum) || !Number.isFinite(betrag) || !betrag) { if (/\d/.test(d)) unlesbar++; continue; }
    const name = c[iVon >= 0 && iAn >= 0 && (kopf[iName] === kopf[iVon] || kopf[iName] === kopf[iAn]) ? (betrag > 0 ? iVon : iAn) : iName] ?? '';
    const art = iText >= 0 && iText !== iZweck ? c[iText] ?? '' : '', roh = c[iZweck] ?? '';
    // The kind of booking says something of its own only for returns and charges.
    const zweck = !roh ? art : /r(ü|ue)ck|retoure|entgelt|geb(ü|ue)hr/i.test(art) && !roh.toLowerCase().includes(art.toLowerCase()) ? `${art}: ${roh}` : roh;
    const schluessel = [c[altName] ?? '', c[altZweck] ?? ''].map((s) => s.replace(/"/g, '')).join('|');
    out.push({ ref: 'csv:' + id(`${datum}|${betrag}|${schluessel}`), datum, betrag_ct: betrag, name, iban: c[iIban] ?? '', zweck });
  }
  if (!out.length && unlesbar) throw new Error('In dieser CSV-Datei ließ sich kein Umsatz lesen (Datum oder Betrag in unbekannter Schreibweise). Bitte den Auszug bei der Bank als CAMT oder MT940 holen.');
  return out;
}

const x = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);
// SEPA only allows a restricted Latin character set (EPC): umlauts are spelled out, "&" becomes "+", the rest a space.
const sepaText = (s: string, max: number) =>
  x((s ?? '').replace(/[ä]/g, 'ae').replace(/[ö]/g, 'oe').replace(/[ü]/g, 'ue').replace(/[Ä]/g, 'Ae').replace(/[Ö]/g, 'Oe').replace(/[Ü]/g, 'Ue').replace(/ß/g, 'ss')
    .replace(/&/g, '+').replace(/[^A-Za-z0-9 /\-?:().,'+]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim());
const ibanNorm = (s: string) => (s ?? '').replace(/\s/g, '').toUpperCase();
const betragStr = (ct: number) => (ct / 100).toFixed(2);

export type Lastschrift = { name: string; iban: string; bic?: string; betrag_ct: number; mandat: string; mandatDatum: string; zweck: string; e2e: string };

// pain.008.001.08 SEPA core direct debit (CORE, recurring).
export function painLastschrift(opts: { glaeubiger: string; glaeubigerId: string; iban: string; bic?: string; faellig: string; posten: Lastschrift[] }) {
  const id = `HV${Date.now()}`;
  const summe = opts.posten.reduce((s, p) => s + p.betrag_ct, 0);
  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.008.001.08">
<CstmrDrctDbtInitn>
<GrpHdr><MsgId>${id}</MsgId><CreDtTm>${lokalZeit()}</CreDtTm><NbOfTxs>${opts.posten.length}</NbOfTxs><CtrlSum>${betragStr(summe)}</CtrlSum><InitgPty><Nm>${sepaText(opts.glaeubiger, 70)}</Nm></InitgPty></GrpHdr>
<PmtInf><PmtInfId>${id}-1</PmtInfId><PmtMtd>DD</PmtMtd><NbOfTxs>${opts.posten.length}</NbOfTxs><CtrlSum>${betragStr(summe)}</CtrlSum>
<PmtTpInf><SvcLvl><Cd>SEPA</Cd></SvcLvl><LclInstrm><Cd>CORE</Cd></LclInstrm><SeqTp>RCUR</SeqTp></PmtTpInf>
<ReqdColltnDt>${opts.faellig}</ReqdColltnDt>
<Cdtr><Nm>${sepaText(opts.glaeubiger, 70)}</Nm></Cdtr>
<CdtrAcct><Id><IBAN>${ibanNorm(opts.iban)}</IBAN></Id></CdtrAcct>
<CdtrAgt><FinInstnId>${opts.bic ? `<BICFI>${x(opts.bic)}</BICFI>` : '<Othr><Id>NOTPROVIDED</Id></Othr>'}</FinInstnId></CdtrAgt>
<ChrgBr>SLEV</ChrgBr>
<CdtrSchmeId><Id><PrvtId><Othr><Id>${x(opts.glaeubigerId)}</Id><SchmeNm><Prtry>SEPA</Prtry></SchmeNm></Othr></PrvtId></Id></CdtrSchmeId>
${opts.posten.map((p) => `<DrctDbtTxInf><PmtId><EndToEndId>${sepaText(p.e2e, 35)}</EndToEndId></PmtId><InstdAmt Ccy="EUR">${betragStr(p.betrag_ct)}</InstdAmt>
<DrctDbtTx><MndtRltdInf><MndtId>${sepaText(p.mandat, 35)}</MndtId><DtOfSgntr>${p.mandatDatum}</DtOfSgntr></MndtRltdInf></DrctDbtTx>
<DbtrAgt><FinInstnId>${p.bic ? `<BICFI>${x(p.bic)}</BICFI>` : '<Othr><Id>NOTPROVIDED</Id></Othr>'}</FinInstnId></DbtrAgt>
<Dbtr><Nm>${sepaText(p.name, 70)}</Nm></Dbtr><DbtrAcct><Id><IBAN>${ibanNorm(p.iban)}</IBAN></Id></DbtrAcct>
<RmtInf><Ustrd>${sepaText(p.zweck, 140)}</Ustrd></RmtInf></DrctDbtTxInf>`).join('\n')}
</PmtInf>
</CstmrDrctDbtInitn>
</Document>
`;
}

export type Ueberweisung = { name: string; iban: string; bic?: string; betrag_ct: number; zweck: string; e2e: string };

// pain.001.001.09 SEPA credit transfer.
export function painUeberweisung(opts: { auftraggeber: string; iban: string; bic?: string; ausfuehrung: string; posten: Ueberweisung[] }) {
  const id = `HV${Date.now()}`;
  const summe = opts.posten.reduce((s, p) => s + p.betrag_ct, 0);
  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.09">
<CstmrCdtTrfInitn>
<GrpHdr><MsgId>${id}</MsgId><CreDtTm>${lokalZeit()}</CreDtTm><NbOfTxs>${opts.posten.length}</NbOfTxs><CtrlSum>${betragStr(summe)}</CtrlSum><InitgPty><Nm>${sepaText(opts.auftraggeber, 70)}</Nm></InitgPty></GrpHdr>
<PmtInf><PmtInfId>${id}-1</PmtInfId><PmtMtd>TRF</PmtMtd><NbOfTxs>${opts.posten.length}</NbOfTxs><CtrlSum>${betragStr(summe)}</CtrlSum>
<PmtTpInf><SvcLvl><Cd>SEPA</Cd></SvcLvl></PmtTpInf>
<ReqdExctnDt><Dt>${opts.ausfuehrung}</Dt></ReqdExctnDt>
<Dbtr><Nm>${sepaText(opts.auftraggeber, 70)}</Nm></Dbtr>
<DbtrAcct><Id><IBAN>${ibanNorm(opts.iban)}</IBAN></Id></DbtrAcct>
<DbtrAgt><FinInstnId>${opts.bic ? `<BICFI>${x(opts.bic)}</BICFI>` : '<Othr><Id>NOTPROVIDED</Id></Othr>'}</FinInstnId></DbtrAgt>
<ChrgBr>SLEV</ChrgBr>
${opts.posten.map((p) => `<CdtTrfTxInf><PmtId><EndToEndId>${sepaText(p.e2e, 35)}</EndToEndId></PmtId><Amt><InstdAmt Ccy="EUR">${betragStr(p.betrag_ct)}</InstdAmt></Amt>
${p.bic ? `<CdtrAgt><FinInstnId><BICFI>${x(p.bic)}</BICFI></FinInstnId></CdtrAgt>` : ''}
<Cdtr><Nm>${sepaText(p.name, 70)}</Nm></Cdtr><CdtrAcct><Id><IBAN>${ibanNorm(p.iban)}</IBAN></Id></CdtrAcct>
<RmtInf><Ustrd>${sepaText(p.zweck, 140)}</Ustrd></RmtInf></CdtTrfTxInf>`).join('\n')}
</PmtInf>
</CstmrCdtTrfInitn>
</Document>
`;
}

// Checks the IBAN checksum (ISO 13616, mod 97).
export function ibanGueltig(iban: string) {
  const s = ibanNorm(iban);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  const r = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rest = 0;
  for (const ch of r) rest = (rest * 10 + Number(ch)) % 97;
  return rest === 1;
}
