// „Sichere ablegen“ (E-49): papers of the inbox whose kind and house are beyond doubt, each with its reason. They are only
// offered; the user looks at the list and files them with one click. Everything else stays in the inbox.
const { quellen } = require('./claudeSeiten.cjs');
const FELDER = { betrag: 'Betrag', datum: 'Datum', faellig: 'Fällig am', iban: 'IBAN', rechnungsnr: 'Nummer' };
const ZAHLBAR = ['Rechnung', 'Gutschrift', 'Mahnung'];
const json = (x) => { try { return JSON.parse(x ?? 'null'); } catch { return null; } };

// ar: the archive's own functions; the others are its helpers (archiv.cjs).
module.exports = function sammelablage({ all, get, tx, wl, ar, ordnung, zuordnungVorschlagen, stammnummer, erlaubtIn, duplikat, aehnlich, IN_WELT }) {
  // Why the house is certain, or null. Two sources that name different houses are never certain.
  function hausGrund(d, z, wie, stamm) {
    if (stamm && stamm.objekt_id !== d.objekt_id) return null;
    if (wie.nummer && wie.nummer.objekt_id !== d.objekt_id) return null;
    if (wie.objekt && wie.objekt.wert !== d.objekt_id && !(z.objekt_id === d.objekt_id && z.gewicht >= 2)) return null;
    if (z.objekt_id != null && z.objekt_id !== d.objekt_id && z.gewicht >= 0) return null;
    if (d.gelesen?.gesetzt?.objekt_id !== d.objekt_id) return 'Das Haus hast du eingetragen';
    if (z.objekt_id === d.objekt_id && z.gewicht >= 2) return 'Die Anschrift des Hauses steht als Objekt im Text';
    if (stamm) return `Die Nummer ist bei diesem Haus hinterlegt (${stamm.was})`;
    if (wie.nummer?.n >= 2) return `Dieselbe Vertrags-, Zähler- oder Aktennummer wie ${wie.nummer.n} Unterlagen dieses Hauses`;
    if (z.objekt_id === d.objekt_id && z.gewicht >= 0 && wie.objekt) return `Die Anschrift steht im Text, und ${wie.objekt.n} ähnliche Unterlagen liegen dort`;
    return null;
  }
  function artSicher(d, wie) {
    const g = d.gelesen ?? {};
    if (d.erechnung || g.gesetzt?.typ !== d.typ) return true; // exact data, or chosen by the user
    if (wie.typ && wie.typ.wert !== d.typ) return false;
    return !!wie.typ?.fest || (g.typ === d.typ && g.sicher !== false);
  }
  const zweifel = (d) => {
    const s = ar.dokumentFundstellen(d.id) ?? {};
    return [...(ZAHLBAR.includes(d.typ) && d.betrag_ct == null ? ['Betrag fehlt'] : []),
      ...Object.entries(FELDER).filter(([k]) => s[k] && !s[k].sicher).map(([k, name]) => `${name}: ${s[k].grund ?? 'nicht eindeutig'}`)];
  };

  // Papers an open proposal of Claude is about: decided there.
  const vergeben = () => new Set(all(`SELECT werkzeug, argumente FROM vorschlaege WHERE status = 'offen' AND werkzeug IN ('dokument_ablegen', 'dokument_loeschen', 'seiten_ordnen')`)
    .flatMap((v) => { const a = json(v.argumente) ?? {}; return v.werkzeug === 'dokument_ablegen' ? [a.id] : v.werkzeug === 'dokument_loeschen' ? a.ids ?? [] : quellen(a); }));

  return {
    // A few at a time (nach: the last id seen), so the window stays usable.
    sichereAblagen: (nach = 0, anzahl = 50) => {
      const liste = all(`SELECT d.id, d.titel, d.name, d.datei, d.typ, d.datum, d.absender, d.betrag_ct, d.objekt_id, d.erechnung, d.gelesen, d.text, o.bezeichnung AS objekt, o.art
        FROM dokumente d JOIN objekte o ON o.id = d.objekt_id
        WHERE d.id > ? AND d.status = 'postfach' AND d.analyse = 'fertig' AND d.typ IS NOT NULL AND d.typ <> 'Foto' AND ${IN_WELT('d')}
        ORDER BY d.id LIMIT ?`, Number(nach) || 0, Math.min(100, Math.max(1, Number(anzahl) || 50)));
      const zeilen = [], beiClaude = vergeben();
      for (const roh of liste) {
        const d = { ...roh, gelesen: json(roh.gelesen) };
        // Of several copies in the inbox the first one; none when the invoice is filed or booked already.
        if (beiClaude.has(d.id) || duplikat(d.id, { abgelegt: true }) || duplikat(d.id)?.id < d.id || aehnlich(d.id)) continue;
        const welt = d.art === 'gemischt' ? null : d.art === 'weg' ? 'weg' : 'privat', erlaubt = erlaubtIn(welt);
        const wie = ordnung.vergleichen({ id: d.id, text: d.text, name: d.name, erlaubt });
        const grund = artSicher(d, wie) && hausGrund(d, zuordnungVorschlagen(d.text ?? '', welt), wie, stammnummer(d.text ?? '', erlaubt));
        if (!grund) continue;
        const { id, titel, datei, typ, datum, absender, betrag_ct, objekt_id, objekt } = d;
        zeilen.push({ id, titel, datei, typ, datum, absender, betrag_ct, objekt_id, objekt, grund, pruefen: zweifel(d) });
      }
      return { zeilen, geprueft: liste.length, weiter: liste.length ? liste.at(-1).id : null };
    },
    // Files what was shown, as it was shown. One that cannot be filed does not hold up the others.
    sichereAblegen: (liste) => tx(() => {
      const abgelegt = [], uebersprungen = [];
      for (const x of liste ?? []) {
        wl.zugriff('dokument', x.id);
        const d = get('SELECT status, typ, objekt_id, titel FROM dokumente WHERE id = ?', x.id);
        const grund = !d || d.status !== 'postfach' ? 'Liegt nicht mehr im Postfach' : d.typ !== x.typ || d.objekt_id !== x.objekt_id ? 'Inzwischen geändert'
          : duplikat(x.id, { abgelegt: true }) ? 'Duplikat einer abgelegten Rechnung' : null;
        if (grund) { uebersprungen.push({ id: x.id, titel: d?.titel ?? null, grund }); continue; }
        ar.stapelAblegen([x.id], {}, true);
        abgelegt.push(x.id);
      }
      return { abgelegt, uebersprungen };
    }),
  };
};
