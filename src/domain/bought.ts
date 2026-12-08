/**
 * মাল tab: what was bought (কেনা) on one day — one row per purchase, newest first, with the
 * taka paid and the day's total. Not stock: a preview of the day's buying. Pure TS.
 */
import { formatQty, formatTaka, spokenQty, toBnDigits } from '../lib/bn';
import type { HistoryItem } from './history';

/** Live (not undone) purchases of the day, from domain/history.buildHistory (already newest first). */
export const boughtRows = (items: readonly HistoryItem[]): HistoryItem[] =>
  items.filter((i) => i.kind === 'purchase' && !i.voided);

export const boughtTotal = (rows: readonly HistoryItem[]): number => rows.reduce((s, r) => s + r.amount_poisha, 0);

const two = (n: number) => toBnDigits(String(n).padStart(2, '0'));
const taka = (p: number) => `${toBnDigits(Math.round(p) / 100)} টাকা`;

export interface BoughtLine {
  title: string;
  /** Quantity (when one was said) and the time: "৫০ কেজি · ১১:০০". */
  detail: string;
  amount: string;
  /** What tapping the row says. */
  words: string;
}

export function boughtLine(i: HistoryItem): BoughtLine {
  const d = new Date(i.created_at);
  const time = `${two(d.getHours())}:${two(d.getMinutes())}`;
  const hasQty = i.quantity !== null && i.unit !== null;
  return {
    title: i.title,
    detail: hasQty ? `${formatQty(i.quantity!, i.unit!)} · ${time}` : time,
    amount: formatTaka(i.amount_poisha),
    words: `${i.title}${hasQty ? ` ${spokenQty(i.quantity!, i.unit!)}` : ''}, ${taka(i.amount_poisha)}।`,
  };
}

/** 🔊 on the মাল tab and its history screen. `day`: "আজ", "গতকাল", "৫ ডিসে". */
export function boughtDayWords(rows: readonly HistoryItem[], day: string): string {
  if (!rows.length) return `${day} কোনো মাল কেনা হয়নি।`;
  return `${day} কেনা মাল। ${toBnDigits(rows.length)}টি কেনা, মোট ${taka(boughtTotal(rows))}। কোনো সারিতে চাপলে শুনবেন।`;
}
