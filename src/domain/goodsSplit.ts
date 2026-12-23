/**
 * A বাকি's products (Gemini's split, v21) on the customer's হিসাব: one line per product,
 * read aloud the same way. Display only. Pure TS.
 */
import { formatQty, formatTaka, spokenQty, toBnDigits } from '../lib/bn';
import { SPLIT_UNITS, type SplitItem } from '../gemini/split';

/** The stored items_json → items; null when there is none or it is not a list of products. */
export function splitItems(json: string | null): SplitItem[] | null {
  if (!json) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  if (!Array.isArray(raw)) return null;
  const items = raw.flatMap((i: Partial<SplitItem> | null): SplitItem[] =>
    i && typeof i.product === 'string' && i.product.trim()
      ? [{
          product: i.product.trim(),
          quantity: typeof i.quantity === 'number' && i.quantity > 0 ? i.quantity : null,
          unit: SPLIT_UNITS.find((u) => u === i.unit) ?? null,
          // unitPrice / total in lists Gemini made before Dec 21 are not to be trusted: dropped.
          // Prices since Dec 23 are in `price`
          unitPrice: null,
          total: null,
          ...(typeof i.price === 'number' && i.price > 0 ? { price: i.price } : {}),
        }]
      : [],
  );
  return items.length ? items : null;
}

const qtyText = (i: SplitItem) =>
  i.quantity === null ? null : i.unit ? formatQty(i.quantity, i.unit) : toBnDigits(i.quantity);

/** "ময়দা · ১ কেজি · ৳ ৯০", "নুডুলস": the price only when one was said for the product. */
export function splitLine(i: SplitItem): string {
  return [i.product, qtyText(i), i.price ? formatTaka(i.price * 100) : null].filter(Boolean).join(' · ');
}

/** For TTS: "ময়দা ১ কেজি ৯০ টাকা, কোক ১ পিস". */
export function splitWords(items: readonly SplitItem[]): string {
  return items
    .map((i) => {
      const q = i.quantity === null ? null : i.unit ? spokenQty(i.quantity, i.unit) : toBnDigits(i.quantity);
      return [i.product, q, i.price ? `${toBnDigits(i.price)} টাকা` : null].filter(Boolean).join(' ');
    })
    .join(', ');
}

/**
 * The ring on a বাকি's icon (Dec 18, user asked): where its goods are on the way to products.
 * waiting ¼ → sending ½ (spins) → review ¾ → approved (full, green); rejected / failed (full, red).
 */
export type SplitStage = 'waiting' | 'sending' | 'review' | 'approved' | 'rejected' | 'failed' | 'done';

/** The latest Gemini list of a বাকি (v_goods_splits): null = none yet. */
export type SplitState = 'review' | 'ok' | 'no' | 'empty' | null;

export const STAGE_WORDS: Record<SplitStage, string> = {
  waiting: 'জেমিনিতে পাঠানোর অপেক্ষায়',
  sending: 'জেমিনিতে যাচ্ছে',
  review: 'অ্যাডমিনের যাচাইয়ের অপেক্ষায়',
  approved: 'যাচাই হয়েছে',
  rejected: 'যাচাইয়ে বাতিল',
  failed: 'জেমিনি আলাদা করতে পারেনি',
  done: 'জেমিনি আলাদা করেছে',
};

/**
 * Spoken entries Gemini splits without a যাচাই (Dec 18): ring = sending or done only. An empty
 * list just means no goods were named (e.g. "নগদ বিক্রি ১৭৫"), not an error: no ring (Dec 20).
 */
const NO_REVIEW_KINDS = new Set(['sale', 'purchase', 'expense']);

/**
 * since: when this phone started sending বাকি to Gemini (older ones without a list are never
 * sent: no ring). sending: বাকি being sent right now.
 */
export function splitStage(
  e: { id: string; kind: string; note?: string | null; split_state?: SplitState | string; at: number },
  o: { since: number | null; sending: ReadonlySet<string> },
): SplitStage | null {
  if (NO_REVIEW_KINDS.has(e.kind)) {
    if (e.split_state === 'empty') return null;
    if (e.split_state) return 'done';
    return o.sending.has(e.id) ? 'sending' : null;
  }
  if (e.kind !== 'baki' || !e.note?.trim()) return null;
  switch (e.split_state) {
    case 'ok':
      return 'approved';
    case 'no':
      return 'rejected';
    case 'empty':
      return 'failed';
    case 'review':
      return 'review';
  }
  if (o.sending.has(e.id)) return 'sending';
  return o.since !== null && e.at >= o.since ? 'waiting' : null;
}
