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
          unitPrice: typeof i.unitPrice === 'number' && i.unitPrice >= 0 ? i.unitPrice : null,
          total: typeof i.total === 'number' && i.total >= 0 ? i.total : null,
        }]
      : [],
  );
  return items.length ? items : null;
}

const qtyText = (i: SplitItem) =>
  i.quantity === null ? null : i.unit ? formatQty(i.quantity, i.unit) : toBnDigits(i.quantity);

/** "ময়দা · ১ কেজি · ৳ ৯০", "আচার · ২ পিস · ৳ ১০/পিস", "নুডুলস". */
export function splitLine(i: SplitItem): string {
  const price =
    i.total !== null ? formatTaka(Math.round(i.total * 100)) : i.unitPrice !== null ? `${formatTaka(Math.round(i.unitPrice * 100))} করে` : null;
  return [i.product, qtyText(i), price].filter(Boolean).join(' · ');
}

/** For TTS: "ময়দা ১ কেজি ৯০ টাকা, কোক ১ পিস ৯০ টাকা". */
export function splitWords(items: readonly SplitItem[]): string {
  return items
    .map((i) => {
      const q = i.quantity === null ? null : i.unit ? spokenQty(i.quantity, i.unit) : toBnDigits(i.quantity);
      const price = i.total !== null ? `${toBnDigits(i.total)} টাকা` : i.unitPrice !== null ? `${toBnDigits(i.unitPrice)} টাকা করে` : null;
      return [i.product, q, price].filter(Boolean).join(' ');
    })
    .join(', ');
}
