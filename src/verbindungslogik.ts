// When the note „Keine Verbindung“ is shown (Leisten.tsx). Kept free of React and the browser so it can be checked alone.

export type Kontakt = {
  offline: number | null;   // kept answers are shown right now (time of the oldest)
  kontaktAm: number | null; // last time the server really answered during this page load
};

// The status taken at the start may come from this device (started without a connection, `statusVomGeraet`). That
// snapshot never changes by itself, so it only counts until the server has answered once: after that the note goes.
export const keineVerbindung = (v: Kontakt | null, statusVomGeraet: boolean): boolean =>
  v?.offline != null || (statusVomGeraet && v?.kontaktAm == null);
