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
