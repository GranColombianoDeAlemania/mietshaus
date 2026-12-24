// Reminders: the names of the stages and the fee of each, used by the dunning run, the settings and the contract file.
import type { Row } from './api';

export const STUFEN = ['Zahlungserinnerung', '1. Mahnung', '2. Mahnung', 'Letzte Mahnung'];
const VORGABE = [0, 250, 250, 250]; // cents, owner's decision E-26

export function mahngebuehren(einstellungen: Row | null | undefined): number[] {
  try {
    const x = JSON.parse(einstellungen?.mahngebuehren ?? '');
    if (Array.isArray(x) && x.length === 4 && x.every((n) => Number.isInteger(n) && n >= 0)) return x;
  } catch { /* nothing stored yet */ }
  return VORGABE;
}
export const alsEuro = (ct: number) => (ct / 100).toFixed(2).replace('.', ',');
