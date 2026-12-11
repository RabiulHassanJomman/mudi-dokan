/**
 * আজকের বিক্রি: every sale (নগদ and বাকিতে) of one day — one row per sale basket, newest
 * first, with its time, the voice clip it was said with, and the day's total — and every বাকি
 * জমা, since জমা counts in আজ বিক্রি (domain/cash.settleDay). Pure TS.
 */
import { clock12, formatQty, formatTaka, spokenClock12, toBnDigits } from '../lib/bn';
import { adjustLine, signedTaka } from './adjust';
import { salesPart, type HistoryItem } from './history';
import { recentLine } from './recent';

/**
 * Live (not undone) sales of the day, from domain/history.buildHistory (already newest first),
 * the times আজ বিক্রি was set by hand (sales_adjust) and the জমা, so the total matches the home tile.
 */
export const soldRows = (items: readonly HistoryItem[]): HistoryItem[] =>
  items.filter((i) => (i.kind === 'sale' || i.kind === 'sales_adjust' || i.kind === 'joma') && !i.voided);

/**
 * জমা row id → the part of it that counts in আজ বিক্রি. A customer's জমা first pays back that
 * day's বাকিতে বিক্রি (already in the total), the earlier জমা first; the rest counts.
 * Same result as settleDay: plain বাকি never changes what counts.
 */
export function jomaCounted(rows: readonly HistoryItem[]): Map<string, number> {
  const credit = new Map<string, number>();
  for (const r of rows) if (r.kind === 'sale' && r.credit) credit.set(r.customer ?? '', (credit.get(r.customer ?? '') ?? 0) + r.amount_poisha);
  const out = new Map<string, number>();
  const joma = rows.filter((r) => r.kind === 'joma').sort((a, b) => a.created_at - b.created_at);
  for (const j of joma) {
    const left = credit.get(j.title) ?? 0;
    const paysSale = Math.min(left, j.amount_poisha);
    credit.set(j.title, left - paysSale);
    out.set(j.id, j.amount_poisha - paysSale);
  }
  return out;
}

/** Sales, the hand-set differences and the counted part of each জমা. */
export function soldTotal(rows: readonly HistoryItem[]): number {
  const counted = jomaCounted(rows);
  return rows.reduce((s, r) => s + salesPart(r) + (counted.get(r.id) ?? 0), 0);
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

/** `counted`: for a জমা, its part of আজ বিক্রি (jomaCounted); the whole জমা when not given. */
export function soldLine(i: HistoryItem, counted: number = i.amount_poisha): SoldLine {
  if (i.kind === 'joma') {
    const before = i.amount_poisha - counted;
    return {
      title: i.title,
      detail: `${before ? `জমা ${formatTaka(i.amount_poisha)}, বাকিতে বিক্রির ${formatTaka(before)} আগেই ধরা` : 'বাকি জমা দিল'} · ${clock12(i.created_at)}`,
      amount: formatTaka(counted),
      badge: 'জমা',
      words:
        `${i.title} বাকি জমা দিল ${taka(i.amount_poisha)}` +
        (before ? `, এর মধ্যে ${taka(before)} আজকের বাকিতে বিক্রির, আগেই ধরা` : '') +
        `। ${spokenClock12(i.created_at)}।`,
    };
  }
  if (i.kind === 'sales_adjust') {
    const l = adjustLine('sales', i.from_poisha ?? 0, i.amount_poisha);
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
  const set = rows.some((r) => r.kind === 'sales_adjust');
  const joma = rows.filter((r) => r.kind === 'joma');
  if (!sales.length && !set && !joma.length) return `${day} কোনো বিক্রি হয়নি।`;
  const credit = soldOnCredit(sales);
  const counted = [...jomaCounted(rows).values()].reduce((s, n) => s + n, 0);
  const parts = [credit ? `বাকিতে ${taka(credit)}` : '', counted ? `বাকি জমা থেকে ${taka(counted)}` : ''].filter(Boolean);
  return (
    `${day} ${toBnDigits(sales.length)}টি বিক্রি${joma.length ? ` আর ${toBnDigits(joma.length)}টি জমা` : ''}, মোট ${taka(soldTotal(rows))}।` +
    (set ? ' হাতে ঠিক করা টাকাও এর মধ্যে আছে।' : '') +
    (parts.length ? ` এর মধ্যে ${parts.join(', ')}।` : '') +
    ' কোনো সারিতে চাপলে শুনবেন, প্লে চাপলে যেভাবে বলেছিলেন সেটা শুনবেন।'
  );
}
