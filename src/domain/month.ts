/**
 * মাসের হিসাব (খাতা › 📊 মাসের হিসাব): one month of the shop — বিক্রি per day for the bar
 * chart, the month's totals, best day and average, and what 🔊 says. Each day uses the খাতা day
 * summary rules (history.daySummary: জমা in বিক্রি, same-day জমা off বাকি). Pure TS. Money in poisha.
 */
import { toBnDigits } from "../lib/bn";
import { boughtRows, boughtTotal } from "./bought";
import { businessDate } from "./cash";
import { daySummary, type DaySummary, type HistoryItem } from "./history";

/** "2026-12" */
export type YearMonth = string;

const pad2 = (n: number) => String(n).padStart(2, "0");
const split = (ym: YearMonth) => ym.split("-").map(Number) as [number, number];

/** "2026-12-11" → "2026-12". */
export const monthOf = (date: string): YearMonth => date.slice(0, 7);

/** Local midnight of the 1st, and of the next month's 1st. */
export function monthRange(ym: YearMonth): { start: number; end: number } {
  const [y, m] = split(ym);
  return {
    start: new Date(y, m - 1, 1).getTime(),
    end: new Date(y, m, 1).getTime(),
  };
}

export function addMonths(ym: YearMonth, n: number): YearMonth {
  const [y, m] = split(ym);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}

export const monthDays = (ym: YearMonth): number => {
  const [y, m] = split(ym);
  return new Date(y, m, 0).getDate();
};

/** খাতা ⏪ ⏩: the same day `n` months on (the month's last day when shorter), never after `today`. */
export function dateMonthsAgo(date: string, n: number, today: string): string {
  const ym = addMonths(monthOf(date), n);
  const d = `${ym}-${pad2(Math.min(Number(date.slice(8)), monthDays(ym)))}`;
  return d > today ? today : d;
}

const MONTHS_FULL = [
  "জানুয়ারি",
  "ফেব্রুয়ারি",
  "মার্চ",
  "এপ্রিল",
  "মে",
  "জুন",
  "জুলাই",
  "আগস্ট",
  "সেপ্টেম্বর",
  "অক্টোবর",
  "নভেম্বর",
  "ডিসেম্বর",
];

/** "ডিসেম্বর ২০২৬" */
export const monthLabel = (ym: YearMonth): string => {
  const [y, m] = split(ym);
  return `${MONTHS_FULL[m - 1]} ${toBnDigits(y)}`;
};

export interface MonthDay {
  day: number;
  date: string;
  salesPoisha: number;
  /** সঞ্চয় put aside that day. */
  savingsPoisha: number;
  /** After today: no bar, not in the average. */
  future: boolean;
}

export interface MonthSummary {
  days: MonthDay[];
  total: DaySummary;
  best: { day: number; date: string; salesPoisha: number } | null;
  daysWithSales: number;
  /** বিক্রি per day, over the days so far (the whole month once it is over). */
  avgPoisha: number;
  /** সঞ্চয় over the month. */
  savingsPoisha: number;
  /** খরচ and মাল কেনা paid from সঞ্চয় in the month. */
  savingsPaidPoisha: number;
  /** মাল কেনা in the month, from হাতে ক্যাশ or সঞ্চয়. */
  boughtPoisha: number;
  /**
   * আনুমানিক লাভ = মোট বিক্রি − মাল কেনা (user's rule, Jan 2): খরচ and goods still on the shelf
   * are not counted. null when no মাল কেনা is written: all of বিক্রি would look like লাভ.
   */
  estProfitPoisha: number | null;
  /** মালিক নিল in the month: cash out, but not a cost. */
  withdrawnPoisha: number;
  /** খরচ alone (rent, bills, wages …, with a day's খরচ set by hand): total.outPoisha less মাল কেনা and মালিক নিল. */
  costPoisha: number;
  /** খরচ বাদে লাভ = আনুমানিক লাভ − খরচ; null when there is no estimate. */
  afterCostPoisha: number | null;
}

/** `items`: buildHistory of the month's rows; `today`: "2026-12-11". */
export function monthSummary(
  items: readonly HistoryItem[],
  ym: YearMonth,
  today: string,
  /** The month's সঞ্চয় rows (repo.savingsIn). */
  savings: readonly { at: number; amountPoisha: number }[] = [],
  savingsPaidPoisha = 0,
): MonthSummary {
  const savedOn = new Map<string, number>();
  for (const v of savings) {
    const d = businessDate(v.at);
    if (monthOf(d) === ym) savedOn.set(d, (savedOn.get(d) ?? 0) + v.amountPoisha);
  }
  const byDate = new Map<string, HistoryItem[]>();
  for (const i of items) {
    const d = businessDate(i.created_at);
    if (monthOf(d) !== ym) continue;
    (byDate.get(d) ?? byDate.set(d, []).get(d)!).push(i);
  }
  const total: DaySummary = {
    salesPoisha: 0,
    bakiPoisha: 0,
    jomaPoisha: 0,
    outPoisha: 0,
  };
  const days: MonthDay[] = [];
  for (let day = 1; day <= monthDays(ym); day++) {
    const date = `${ym}-${pad2(day)}`;
    const s = daySummary(byDate.get(date) ?? []);
    total.salesPoisha += s.salesPoisha;
    total.bakiPoisha += s.bakiPoisha;
    total.jomaPoisha += s.jomaPoisha;
    total.outPoisha += s.outPoisha;
    days.push({ day, date, salesPoisha: s.salesPoisha, savingsPoisha: savedOn.get(date) ?? 0, future: date > today });
  }
  const monthItems = [...byDate.values()].flat();
  const boughtPoisha = boughtTotal(boughtRows(monthItems));
  const withdrawnPoisha = monthItems.reduce((a, i) => a + (i.kind === "owner_withdrawal" && !i.voided ? i.amount_poisha : 0), 0);
  const costPoisha = total.outPoisha - boughtPoisha - withdrawnPoisha;
  const estProfitPoisha = boughtPoisha ? total.salesPoisha - boughtPoisha : null;
  const sofar = days.filter((d) => !d.future);
  const best = sofar.reduce<MonthDay | null>(
    (b, d) =>
      d.salesPoisha > 0 && (!b || d.salesPoisha > b.salesPoisha) ? d : b,
    null,
  );
  return {
    days,
    total,
    best: best && {
      day: best.day,
      date: best.date,
      salesPoisha: best.salesPoisha,
    },
    daysWithSales: sofar.filter((d) => d.salesPoisha > 0).length,
    avgPoisha: sofar.length
      ? Math.round(total.salesPoisha / sofar.length / 100) * 100
      : 0, // whole taka
    savingsPoisha: [...savedOn.values()].reduce((a, b) => a + b, 0),
    savingsPaidPoisha,
    boughtPoisha,
    estProfitPoisha,
    withdrawnPoisha,
    costPoisha,
    afterCostPoisha: estProfitPoisha === null ? null : estProfitPoisha - costPoisha,
  };
}

const say = (p: number) => toBnDigits(Math.round(p / 100));

export const estProfitLabel = (s: MonthSummary): string =>
  (s.estProfitPoisha ?? 0) < 0 ? "আনুমানিক লোকসান" : "আনুমানিক লাভ";

/** "মাল কেনা ৬৫০। আনুমানিক লাভ ৩৫০ টাকা।" */
export const estProfitWords = (s: MonthSummary): string =>
  s.estProfitPoisha === null
    ? "এই মাসে মাল কেনা লেখা নেই, তাই লাভ বলা যাচ্ছে না।"
    : `মাল কেনা ${say(s.boughtPoisha)}। ${estProfitLabel(s)} ${say(Math.abs(s.estProfitPoisha))} টাকা।`;

export const afterCostLabel = (s: MonthSummary): string =>
  (s.afterCostPoisha ?? 0) < 0 ? "খরচ বাদে লোকসান" : "খরচ বাদে লাভ";

const afterCostSaid = (s: MonthSummary): string =>
  `${afterCostLabel(s)} ${say(Math.abs(s.afterCostPoisha ?? 0))} টাকা।`;

/** "খরচ ১৫০। খরচ বাদে লাভ ২৫০ টাকা।" */
export const afterCostWords = (s: MonthSummary): string => `খরচ ${say(s.costPoisha)}। ${afterCostSaid(s)}`;

/** বাকি দিলাম − জমা পেলাম: did customers owe more or less by the month's end. */
export function bakiChange(s: MonthSummary): { label: string; poisha: number; up: boolean } {
  const d = s.total.bakiPoisha - s.total.jomaPoisha;
  return { label: d > 0 ? "বাকি বাড়ল" : d < 0 ? "বাকি কমল" : "বাকি আগের মতোই", poisha: Math.abs(d), up: d > 0 };
}

/** 🔊 on the month view. */
export function monthWords(s: MonthSummary, label: string): string {
  const profit =
    s.estProfitPoisha === null
      ? ""
      : ` ${estProfitWords(s)}` + (s.costPoisha ? ` ${afterCostSaid(s)}` : ""); // no খরচ: the same number
  if (!s.daysWithSales && !s.total.salesPoisha)
    return `${label}। এই মাসে কোনো বিক্রি নেই।${profit}`;
  const t = s.total;
  const owed = bakiChange(s);
  return (
    `${label}। মোট বিক্রি ${say(t.salesPoisha)} টাকা, ${toBnDigits(s.daysWithSales)} দিন বিক্রি হয়েছে। দিনে গড় ${say(s.avgPoisha)} টাকা।` +
    (s.best
      ? ` সবচেয়ে বেশি ${toBnDigits(s.best.day)} তারিখে, ${say(s.best.salesPoisha)} টাকা।`
      : "") +
    ` বাকি দিলাম ${say(t.bakiPoisha)}। জমা পেলাম ${say(t.jomaPoisha)}।` +
    (owed.poisha ? ` ${owed.label} ${say(owed.poisha)}।` : "") +
    ` খরচ ${say(s.costPoisha)}।` +
    (s.withdrawnPoisha ? ` মালিক নিল ${say(s.withdrawnPoisha)}।` : "") +
    (s.savingsPoisha ? ` সঞ্চয় ${say(s.savingsPoisha)}।` : '') +
    (s.savingsPaidPoisha ? ` সঞ্চয় থেকে খরচ ${say(s.savingsPaidPoisha)}।` : '') +
    profit +
    " কোনো দিনের দাগে চাপলে সেই দিনের বিক্রি শুনবেন।"
  );
}

/** A round top for the bar scale (1, 1.5, 2, 3, 5 × 10ⁿ poisha); ৳১০০ when nothing sold. */
export function niceMax(maxPoisha: number): number {
  if (maxPoisha <= 0) return 10000;
  const k = 10 ** Math.floor(Math.log10(maxPoisha));
  const step = [1, 1.5, 2, 3, 5, 10].find((m) => m * k >= maxPoisha)!;
  return step * k;
}

/** The day (1…n) under a tap at `x` on a chart `width` wide. */
export const dayAtX = (x: number, width: number, n: number): number =>
  Math.min(n, Math.max(1, Math.floor((x / width) * n) + 1));
