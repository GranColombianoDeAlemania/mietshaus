// The looks to choose from in Einstellungen → Darstellung. The first one is the look without a choice; a further look is
// one line here and one block of tokens in styles.css (data-stil on the root).
export type Stil = 'klassisch' | 'warm' | 'mosaik';
export const STILE: [Stil, string][] = [['klassisch', 'Klassisch'], ['warm', 'Warm (Claude)'], ['mosaik', 'Kaffee Mosaik']];
export const stilVon = (wert: string | null): Stil => STILE.find(([id]) => id === wert)?.[0] ?? 'klassisch';
