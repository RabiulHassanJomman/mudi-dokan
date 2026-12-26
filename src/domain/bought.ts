/**
 * মাল tab: what was bought (কেনা) on one day — one row per purchase, newest first, with the
 * taka paid and the day's total. Not stock: a preview of the day's buying. Pure TS.
 */
import { clock12, formatQty, formatTaka, spokenClock12, spokenQty, toBnDigits } from '../lib/bn';
import type { HistoryItem } from './history';

/** Live (not undone) purchases of the day, from domain/history.buildHistory (already newest first). */
export const boughtRows = (items: readonly HistoryItem[]): HistoryItem[] =>
  items.filter((i) => i.kind === 'purchase' && !i.voided);

export const boughtTotal = (rows: readonly HistoryItem[]): number => rows.reduce((s, r) => s + r.amount_poisha, 0);

const taka = (p: number) => `${toBnDigits(Math.round(p) / 100)} টাকা`;

export interface BoughtLine {
  title: string;
  /** Quantity (when one was said), the 12-hour time and "সঞ্চয় থেকে" when paid from it: "৫০ কেজি | সকাল ১১:০০". */
  detail: string;
  amount: string;
  /** What tapping the row says: "আলু, ৩০০ টাকা, বিকাল ৫টা ৩০ মিনিটে।" */
  words: string;
}

export function boughtLine(i: HistoryItem): BoughtLine {
  const time = clock12(i.created_at);
  const hasQty = i.quantity !== null && i.unit !== null;
  return {
    title: i.title,
    detail: [hasQty ? formatQty(i.quantity!, i.unit!) : null, time, i.note].filter(Boolean).join(' | '),
    amount: formatTaka(i.amount_poisha),
    words: `${i.title}${hasQty ? ` ${spokenQty(i.quantity!, i.unit!)}` : ''}, ${taka(i.amount_poisha)}, ${spokenClock12(i.created_at)}${i.note ? `, ${i.note}` : ''}।`,
  };
}

/** 🔊 on the মাল tab and its history screen. `day`: "আজ", "গতকাল", "৫ ডিসে". */
export function boughtDayWords(rows: readonly HistoryItem[], day: string): string {
  if (!rows.length) return `${day} কোনো মাল কেনা হয়নি।`;
  return `${day} কেনা মাল। ${toBnDigits(rows.length)}টি কেনা, মোট ${taka(boughtTotal(rows))}। কোনো সারিতে চাপলে শুনবেন। প্লে বোতাম চাপলে বলা কথা শুনবেন, মুছতে ময়লার ঝুড়ি চাপুন।`;
}
