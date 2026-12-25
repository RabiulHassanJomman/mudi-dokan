/**
 * The big Bangla number pad (Pick, Setup cash): ১–৯, ., ০, ⌫. Pure TS.
 * State is a plain ASCII string: "2", "2." (point just pressed), "2.25".
 */
import { formatNumber, toBnDigits } from '../lib/bn';

export type PadKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'dot' | 'back';

/** Screen order: ১ ২ ৩ / ৪ ৫ ৬ / ৭ ৮ ৯ / . ০ ⌫ */
export const PAD_KEYS: readonly PadKey[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'dot', '0', 'back'];

export interface PadOptions {
  /** The decimal point works (kg, litre…); off for গ্রাম, টাকার, cash. */
  allowDecimal?: boolean;
  /** Whole-number digits (6 = up to ৯,৯৯,৯৯৯). */
  maxDigits?: number;
}

/** Digits after the point: ১.২৫০ কেজি is exact to the gram. */
const MAX_DECIMALS = 3;

export function padPress(s: string, key: PadKey, { allowDecimal = true, maxDigits = 6 }: PadOptions = {}): string {
  const decimals = s.split('.')[1];
  if (key === 'back') return s === '0.' ? '' : s.slice(0, -1);
  if (key === 'dot') return !allowDecimal || decimals !== undefined ? s : `${s || '0'}.`;
  if (decimals !== undefined) return decimals.length >= MAX_DECIMALS ? s : s + key;
  if (s === '0') return key;
  if (s.length >= maxDigits) return s;
  return s + key;
}

/** What is on the pad; fresh = the old number it opened with, untouched. */
export interface PadState {
  s: string;
  fresh: boolean;
}

export const padOpen = (s: string): PadState => ({ s, fresh: s !== '' });

/** A press on a pad that may hold an old number: the first digit replaces it, ⌫ edits it. */
export function padType(p: PadState, key: PadKey, opts: PadOptions = {}): PadState {
  if (key === 'dot' && opts.allowDecimal === false) return p;
  return { s: padPress(p.fresh && key !== 'back' ? '' : p.s, key, opts), fresh: false };
}

export const padValue = (s: string): number | null => (s === '' ? null : parseFloat(s));

/** As typed: "2." → "২.", "2.50" → "২.৫০", "5000" → "৫,০০০". */
export function padDisplay(s: string): string {
  if (s === '') return '';
  const [whole = '0', decimals] = s.split('.');
  return `${formatNumber(parseFloat(whole), 0)}${decimals === undefined ? '' : `.${toBnDigits(decimals)}`}`;
}

/** A label for the screen reader / TTS. */
export const padKeyLabel = (k: PadKey) => (k === 'back' ? 'মুছুন' : k === 'dot' ? 'দশমিক' : toBnDigits(k));
