/**
 * আজকের বিক্রি: every sale (নগদ and বাকিতে) of one day — one row per sale basket, newest
 * first, with its time, the voice clip it was said with, and the day's total — and every বাকি
 * জমা, since জমা counts in আজ বিক্রি (domain/cash.settleDay). Pure TS.
 */
import { clock12, formatQty, formatTaka, spokenClock12, toBnDigits } from '../lib/bn';
import { adjustLine, signedTaka } from './adjust';
import { dayFixLine } from './dayFix';
import { jomaPart, salesPart, type HistoryItem } from './history';
import { recentLine } from './recent';

/**
 * Live (not undone) sales of the day, from domain/history.buildHistory (already newest first),
 * the times আজ বিক্রি was set by hand (sales_adjust) and the জমা, so the total matches the home tile.
 */
export const soldRows = (items: readonly HistoryItem[]): HistoryItem[] =>
  items.filter((i) => (i.kind === 'sale' || i.kind === 'sales_adjust' || i.kind === 'joma' || i.kind === 'sales_fix' || i.kind === 'joma_fix') && !i.voided);

/** Sales, the hand-set differences (বিক্রি and জমা fixes too) and every জমা in full (domain/cash.settleDay). */
export function soldTotal(rows: readonly HistoryItem[]): number {
  return rows.reduce((s, r) => s + salesPart(r) + jomaPart(r), 0);
}

/** Of the total, what was sold on credit (বাকিতে). */
export const soldOnCredit = (rows: readonly HistoryItem[]): number =>
  rows.filter((r) => r.kind === 'sale' && r.credit).reduce((s, r) => s + r.amount_poisha, 0);

const taka = (p: number) => `${toBnDigits(Math.round(p) / 100)} টাকা`;

export interface SoldLine {
  /** Goods ("চাল, ডাল"). */
  title: string;
  /** Quantity or item count, customer, 12-hour time: "২ কেজি · সাজু · সকাল ১১:০০". */
  detail: string;
  amount: string;
  /** Shown as a tag when sold on credit, or on a জমা. */
  badge: 'বাকি' | 'জমা' | null;
  /** What tapping the row says: "বিক্রি: চাল ২ কেজি, সাজু, বাকিতে, ১২০ টাকা। সকাল ১১টায়।" */
  words: string;
}

export function soldLine(i: HistoryItem): SoldLine {
  if (i.kind === 'joma') {
    return {
      title: i.title,
      detail: `বাকি জমা দিল · ${clock12(i.created_at)}`,
      amount: formatTaka(i.amount_poisha),
      badge: 'জমা',
      words: `${i.title} বাকি জমা দিল ${taka(i.amount_poisha)}। ${spokenClock12(i.created_at)}।`,
    };
  }
  if (i.kind === 'sales_adjust' || i.kind === 'sales_fix' || i.kind === 'joma_fix') {
    const l = i.kind === 'sales_adjust' ? adjustLine('sales', i.from_poisha ?? 0, i.amount_poisha) : dayFixLine(i.kind === 'sales_fix' ? 'sales' : 'joma', i.from_poisha ?? 0, i.amount_poisha);
    return {
      title: l.title,
      detail: `${l.old} → ${l.now} · ${clock12(i.created_at)}`,
      amount: signedTaka(i.amount_poisha),
      badge: null,
      words: `${l.words} ${spokenClock12(i.created_at)}।`,
    };
  }
  const qty = i.lines === 1 && i.quantity !== null && i.unit !== null ? formatQty(i.quantity, i.unit) : i.lines > 1 ? `${toBnDigits(i.lines)}টি জিনিস` : null;
  const parts = [qty, i.customer, clock12(i.created_at)].filter((x): x is string => !!x);
  return {
    title: i.title,
    detail: parts.join(' · '),
    amount: formatTaka(i.amount_poisha),
    badge: i.credit ? 'বাকি' : null,
    words: `${recentLine(i).words} ${spokenClock12(i.created_at)}।`,
  };
}

/** 🔊 on the screen. `day`: "আজ", "গতকাল", "৫ ডিসে". */
export function soldDayWords(rows: readonly HistoryItem[], day: string): string {
  const sales = rows.filter((r) => r.kind === 'sale');
  const set = rows.some((r) => r.kind === 'sales_adjust' || r.kind === 'sales_fix' || r.kind === 'joma_fix');
  const joma = rows.filter((r) => r.kind === 'joma');
  if (!sales.length && !set && !joma.length) return `${day} কোনো বিক্রি হয়নি।`;
  const credit = soldOnCredit(sales);
  const counted = joma.reduce((s, r) => s + r.amount_poisha, 0);
  const parts = [credit ? `বাকিতে ${taka(credit)}` : '', counted ? `বাকি জমা থেকে ${taka(counted)}` : ''].filter(Boolean);
  return (
    `${day} ${toBnDigits(sales.length)}টি বিক্রি${joma.length ? ` আর ${toBnDigits(joma.length)}টি জমা` : ''}, মোট ${taka(soldTotal(rows))}।` +
    (set ? ' হাতে ঠিক করা টাকাও এর মধ্যে আছে।' : '') +
    (parts.length ? ` এর মধ্যে ${parts.join(', ')}।` : '') +
    ' কোনো সারিতে চাপলে শুনবেন, প্লে চাপলে যেভাবে বলেছিলেন সেটা শুনবেন।'
  );
}
