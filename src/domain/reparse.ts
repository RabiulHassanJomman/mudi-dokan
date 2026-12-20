/**
 * Old বাকি lines saved before goods were kept as one text (Dec 14) show only "বাকি": read the
 * sentence again with today's parser for the goods. Pure TS.
 */
import { parseFixed } from '../parser/fixed';

/** The goods the বাকি sentence had ("২ কেজি আটা, ৫ কেজি চাল"); null when none, or not a বাকি. */
export function bakiGoodsFromSaid(transcript: string): string | null {
  const c = parseFixed(transcript);
  return c.kind === 'baki' && c.goods ? c.goods : null;
}

/**
 * A বাকি said with a price each ("দুইটা আচার ১০ টাকা করে") was saved, from Dec 17 to Dec 20, as
 * count × price (৳২০). The amount said is the one to keep (Dec 20): returns both, or null when
 * the sentence had no such price (nothing to fix).
 */
export function bakiEachAmounts(transcript: string): { said: number; multiplied: number } | null {
  const c = parseFixed(transcript);
  if (c.kind !== 'baki' || c.amount === undefined || c.eachCount === undefined || c.eachCount === 1) return null;
  return { said: c.amount, multiplied: Math.round(c.amount * c.eachCount * 100) / 100 };
}
