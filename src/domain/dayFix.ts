/**
 * খাতা › মোট হিসাব ঠিক করুন (Dec 14, user asked): for any day (earlier months too) the
 * shopkeeper sets the day's total বিক্রি, বাকি, জমা or খরচ to the number they know is right,
 * not each entry. Nothing is overwritten: a total_fixes row keeps the total shown before, the
 * total wanted and the difference, which the day's totals add (db v20).
 *
 * Totals only: হাতে ক্যাশ, customers' বাকি and stock don't move (হাতে ক্যাশ has its own ঠিক
 * করা in ⚙). জমা counts in বিক্রি (cash.settleDay), so a জমা fix moves বিক্রি too. Pure TS.
 */
import { formatTaka, toBnDigits } from '../lib/bn';
import { dayStart, today } from './cash';
import type { DaySummary } from './history';

export type DayFixTarget = 'sales' | 'baki' | 'joma' | 'expense';

/** A total_fixes row in খাতা (history / recent kinds). */
export type DayFixKind = 'sales_fix' | 'baki_fix' | 'joma_fix' | 'expense_fix';

export const FIX_KIND: Readonly<Record<DayFixTarget, DayFixKind>> = { sales: 'sales_fix', baki: 'baki_fix', joma: 'joma_fix', expense: 'expense_fix' };

/** The target of a fix kind; null for any other kind. */
export const fixTargetOf = (kind: string): DayFixTarget | null =>
  (Object.keys(FIX_KIND) as DayFixTarget[]).find((t) => FIX_KIND[t] === kind) ?? null;

/** A target read from the DB: only the four this app knows (a newer phone may add more). */
export const isDayFixTarget = (t: string | null | undefined): t is DayFixTarget => t === 'sales' || t === 'baki' || t === 'joma' || t === 'expense';

/** The খাতা summary tiles' order. */
export const DAY_FIX_TARGETS: readonly DayFixTarget[] = ['sales', 'baki', 'joma', 'expense'];

/** As on the খাতা tiles. */
export const DAY_FIX_LABEL: Readonly<Record<DayFixTarget, string>> = {
  sales: 'বিক্রি',
  baki: 'বাকি দিল',
  joma: 'জমা পেল',
  expense: 'খরচ',
};

/** The খাতা row's title: "বাকি ঠিক করা". */
const ROW_LABEL: Readonly<Record<DayFixTarget, string>> = {
  sales: 'বিক্রি',
  baki: 'বাকি',
  joma: 'জমা',
  expense: 'খরচ',
};

const say = (poisha: number) => `${toBnDigits(Math.round(poisha) / 100)} টাকা`;

export interface DayFixRow {
  target: DayFixTarget;
  label: string;
  poisha: number;
}

/** The sheet's four rows, with the day's totals now. */
export function dayFixRows(s: DaySummary): DayFixRow[] {
  const poisha: Record<DayFixTarget, number> = { sales: s.salesPoisha, baki: s.bakiPoisha, joma: s.jomaPoisha, expense: s.outPoisha };
  return DAY_FIX_TARGETS.map((target) => ({ target, label: DAY_FIX_LABEL[target], poisha: poisha[target] }));
}

/** The row to save, or null when nothing changes (same number, nothing typed, below zero). */
export function dayFixDraft(
  target: DayFixTarget,
  fromPoisha: number,
  toPoisha: number | null,
): { target: DayFixTarget; fromPoisha: number; toPoisha: number; amountPoisha: number } | null {
  if (toPoisha === null || toPoisha < 0 || toPoisha === fromPoisha) return null;
  return { target, fromPoisha, toPoisha, amountPoisha: toPoisha - fromPoisha };
}

/** The pad's title: "১০ ডিসে: বাকি দিল কত হবে?" */
export const dayFixTitle = (target: DayFixTarget, day: string): string => `${day}: ${DAY_FIX_LABEL[target]} কত হবে?`;

/** ConfirmSheet: what changes, and what does not. */
export function dayFixReadback(target: DayFixTarget, day: string, fromPoisha: number, toPoisha: number): string {
  const d = toPoisha - fromPoisha;
  const way = d < 0 ? 'কমবে' : 'বাড়বে';
  let s = `${day}: ${DAY_FIX_LABEL[target]} ${say(fromPoisha)} থেকে ${say(toPoisha)} করবো? ${say(Math.abs(d))} ${way}।`;
  if (target === 'joma') s += ` জমা বিক্রিতেও ধরা হয়, তাই বিক্রিও ${say(Math.abs(d))} ${way}।`;
  s += target === 'baki' || target === 'joma' ? ' হাতে ক্যাশ আর ক্রেতার বাকি বদলাবে না।' : ' হাতে ক্যাশ বদলাবে না।';
  return `${s} খাতায় লেখা থাকবে।`;
}

/** After হ্যাঁ. */
export const dayFixSaved = (target: DayFixTarget, day: string, toPoisha: number): string =>
  `${day}: ${DAY_FIX_LABEL[target]} এখন ${say(toPoisha)}। খাতায় লেখা হলো।`;

/** Same number typed: nothing saved. */
export const dayFixSame = (target: DayFixTarget): string => `${DAY_FIX_LABEL[target]} একই আছে, কিছু বদলায়নি।`;

/** The খাতা row: "বাকি ঠিক করা", "৳ ১,২০০ → ৳ ১,৫০০", words for 🔊. */
export function dayFixLine(target: DayFixTarget, fromPoisha: number, amountPoisha: number): { title: string; old: string; now: string; words: string } {
  const to = fromPoisha + amountPoisha;
  const title = `${ROW_LABEL[target]} ঠিক করা`;
  return { title, old: formatTaka(fromPoisha), now: formatTaka(to), words: `${title}: ${say(fromPoisha)} থেকে ${say(to)}।` };
}

/** When the row counts: now for today, noon of an earlier day (like entries added from খাতা). */
export const dayFixAt = (date: string, now = Date.now()): number => (date >= today(now) ? now : dayStart(date) + 12 * 3_600_000);
