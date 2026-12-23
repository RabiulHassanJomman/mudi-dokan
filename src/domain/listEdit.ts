/**
 * ✏️ on an entry Gemini split (Dec 22, user asked): its products are edited one by one on the
 * card (name, পরিমাণ, একক, দাম when one was said; ✕ remove, ➕ add). The entry's total stays its own.
 * Pure TS.
 */
import type { SplitItem } from '../gemini/split';
import { toBnDigits } from '../lib/bn';
import { inputToItem, type ItemInput } from './dayReview';

export type RowsRead = { items: SplitItem[] } | { row: number; problem: 'name' | 'quantity' | 'price' } | { problem: 'empty' };

/** The boxes → products. Fully blank rows are skipped; at least one product is needed. */
export function readItemRows(rows: readonly ItemInput[]): RowsRead {
  const items: SplitItem[] = [];
  for (const [i, v] of rows.entries()) {
    if (!v.product.trim() && !v.quantity.trim() && !v.price?.trim()) continue;
    const item = inputToItem(v);
    if (typeof item === 'string') return { row: i, problem: item };
    items.push(item);
  }
  return items.length ? { items } : { problem: 'empty' };
}

const PROBLEM_WORDS = { name: 'নাম লিখুন।', quantity: 'পরিমাণ শুধু সংখ্যায় লিখুন।', price: 'দাম শুধু সংখ্যায় লিখুন।' } as const;

/** What to say when the rows can't be kept. */
export function rowsProblemWords(r: Exclude<RowsRead, { items: SplitItem[] }>): string {
  return 'row' in r ? `${toBnDigits(r.row + 1)} নম্বর জিনিস: ${PROBLEM_WORDS[r.problem]}` : 'অন্তত একটা জিনিস লিখুন।';
}

/** Same products in the same order (name, quantity, unit, price). */
export function sameItems(a: readonly SplitItem[], b: readonly SplitItem[]): boolean {
  return a.length === b.length && a.every((x, i) => x.product === b[i]!.product && x.quantity === b[i]!.quantity && x.unit === b[i]!.unit && x.price === b[i]!.price);
}

/** Entry kinds that carry a Gemini list on the card. */
export const LIST_KINDS: ReadonlySet<string> = new Set(['baki', 'goods_sale', 'goods_purchase', 'expense']);
