// How a booked payment is backed (owner's decision E-28): one place for the invoices, the journal and the damage file.
// konto = on a bank statement (booked from it or confirmed by it), hand = booked by hand, not seen on a statement yet,
// bar = through the cash account, gebucht = no money account involved, offen = the booking was cancelled.
// id: an SQL expression for the booking (the first of a split); NULL when there is none.
const ZAHLWEG = (id) => `(SELECT CASE WHEN EXISTS (SELECT 1 FROM buchungen zs WHERE zs.storno_von = zb.id) THEN 'offen'
    WHEN zb.art = 'bank' OR zb.import_ref IS NOT NULL OR EXISTS (SELECT 1 FROM bankbelege zk WHERE zk.buchung_id = zb.id) THEN 'konto'
    WHEN 'kasse' IN (coalesce(zg.kategorie, ''), coalesce(zh.kategorie, '')) THEN 'bar'
    WHEN 'geld' IN (zg.klasse, zh.klasse) THEN 'hand' ELSE 'gebucht' END
  FROM buchungen zb JOIN konten zg ON zg.id = zb.soll_id JOIN konten zh ON zh.id = zb.haben_id WHERE zb.id = ${id})`;
// The day it stands on the statement.
const AUSZUG_AM = (id) => `coalesce((SELECT zk.datum FROM bankbelege zk WHERE zk.buchung_id = ${id}),
  (SELECT zb.datum FROM buchungen zb WHERE zb.id = ${id} AND (zb.art = 'bank' OR zb.import_ref IS NOT NULL)))`;
// A booking that still counts.
const GILT = (id) => `EXISTS (SELECT 1 FROM buchungen zb WHERE zb.id = ${id} AND NOT EXISTS (SELECT 1 FROM buchungen zs WHERE zs.storno_von = zb.id))`;
// The day a document (or the payout of a deposit settlement) was last put into a transfer file.
const UEBERWEISUNG_AM = (id, art = 'dokument') => `(SELECT max(substr(zf.erstellt, 1, 10)) FROM sepa_dateien zf, json_each(zf.posten) zj
  WHERE zf.art = 'ueberweisung' AND json_extract(zj.value, '$.schluessel') = '${art}:' || ${id})`;

module.exports = { ZAHLWEG, AUSZUG_AM, UEBERWEISUNG_AM, GILT };
