/**
 * Old বাকি lines saved before goods were kept as one text (Dec 14) show only "বাকি": read the
 * sentence again with today's parser for the goods. Pure TS.
 */
import { parseFixed } from '../parser/fixed';
import { goodsPrices } from '../parser/goodsNames';
import { entryFromFixed, savedGoods } from './entry';

/** The goods the বাকি sentence had ("২ কেজি আটা, ৫ কেজি চাল"); null when none, or not a বাকি. */
export function bakiGoodsFromSaid(transcript: string): string | null {
  const c = parseFixed(transcript);
  return c.kind === 'baki' && c.goods ? c.goods : null;
}

/** The kinds whose amount the old count × price rule changed. */
export type EachKind = 'baki' | 'cash_sale' | 'purchase';

/**
 * A বাকি, নগদ বিক্রি or মাল কেনা said with a price each ("দুইটা আচার ১০ টাকা করে") was saved,
 * Dec 17–20, as count × price (৳২০). The amount said is the one to keep (Dec 20): returns the
 * kind and both amounts, or null when the sentence had no such price (nothing to fix).
 */
export function eachAmounts(transcript: string): { kind: EachKind; said: number; multiplied: number } | null {
  const c = parseFixed(transcript);
  if (c.kind !== 'baki' && c.kind !== 'cash_sale' && c.kind !== 'purchase') return null;
  if (c.amount === undefined || c.eachCount === undefined || c.eachCount === 1) return null;
  return { kind: c.kind, said: c.amount, multiplied: Math.round(c.amount * c.eachCount * 100) / 100 };
}

/**
 * A বাকি saved before prices were kept (Dec 23): its goods with the prices that were said, read
 * again from the sentence, only when the sentence's total is the amount saved. `sameGoods`: the
 * clip still says these goods (never fixed, or fixed in something else than the goods).
 */
export function goodsWithSaidPrices(r: { goods: string; said: string | null; amount_poisha: number; fixed: number }): { goods: string; sameGoods: boolean } {
  const c = r.said ? parseFixed(r.said) : null;
  const sameGoods = !r.fixed || (!!c && c.goods === r.goods.normalize('NFC'));
  if (!c || !sameGoods || goodsPrices(r.goods).length) return { goods: r.goods, sameGoods };
  const d = c.kind === 'baki' ? entryFromFixed(c, { products: new Map(), knownCustomers: [] }) : null;
  return { goods: (d?.lines && d.amountPoisha === r.amount_poisha && savedGoods(d, d.note)) || r.goods, sameGoods };
}
