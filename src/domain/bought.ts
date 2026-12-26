/**
 * মাল tab: what was bought (কেনা) on one day — one row per purchase, newest first, with the
 * taka paid and the day's total. Not stock: a preview of the day's buying. Pure TS.
 */
import { formatQty, formatTaka, spokenQty, toBnDigits } from '../lib/bn';
import { splitItems, splitLine, splitWords } from './goodsSplit';
import type { HistoryItem } from './history';

/** Live (not undone) purchases of the day, from domain/history.buildHistory (already newest first). */
export const boughtRows = (items: readonly HistoryItem[]): HistoryItem[] =>
  items.filter((i) => i.kind === 'purchase' && !i.voided);

export const boughtTotal = (rows: readonly HistoryItem[]): number => rows.reduce((s, r) => s + r.amount_poisha, 0);

const taka = (p: number) => `${toBnDigits(Math.round(p) / 100)} টাকা`;

export interface BoughtLine {
  title: string;
  /** Under the title, as on home: one product per line ("তেল | ০.৫ লিটার | ৳ ১০৬"), or the quantity; then "সঞ্চয় থেকে". The time is the row's own. */
  detail: string;
  /** For the tile's picture: the (first) product. */
  product: string;
  amount: string;
  /** What tapping the row says, before the time: "আলু, ৩০০ টাকা।" */
  words: string;
}

export function boughtLine(i: HistoryItem): BoughtLine {
  const end = `${taka(i.amount_poisha)}${i.note ? `, ${i.note}` : ''}।`;
  const amount = formatTaka(i.amount_poisha);
  // Gemini's products: the same tile as on home and in খাতা (domain/recent)
  const items = splitItems(i.items_json ?? null);
  if (items) {
    return {
      title: 'মাল কেনা',
      detail: [...items.map(splitLine), i.note].filter(Boolean).join('\n'),
      product: items[0]!.product,
      amount,
      words: `${splitWords(items)}, ${end}`,
    };
  }
  const hasQty = i.quantity !== null && i.unit !== null;
  return {
    title: i.title,
    detail: [hasQty ? formatQty(i.quantity!, i.unit!) : null, i.note].filter(Boolean).join(' | '),
    product: i.title,
    amount,
    words: `${i.title}${hasQty ? ` ${spokenQty(i.quantity!, i.unit!)}` : ''}, ${end}`,
  };
}

/** 🔊 on the মাল tab and its history screen. `day`: "আজ", "গতকাল", "৫ ডিসে". */
export function boughtDayWords(rows: readonly HistoryItem[], day: string): string {
  if (!rows.length) return `${day} কোনো মাল কেনা হয়নি।`;
  return `${day} কেনা মাল। ${toBnDigits(rows.length)}টি কেনা, মোট ${taka(boughtTotal(rows))}। কোনো সারিতে চাপলে শুনবেন। প্লে বোতাম চাপলে বলা কথা শুনবেন, মুছতে ময়লার ঝুড়ি চাপুন।`;
}
