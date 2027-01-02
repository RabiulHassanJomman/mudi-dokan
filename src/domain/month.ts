/**
 * মাসের হিসাব (খাতা › 📊 মাসের হিসাব): one month of the shop — বিক্রি per day for the bar
 * chart, the month's totals, best day and average, and what 🔊 says. Each day uses the খাতা day
 * summary rules (history.daySummary: জমা in বিক্রি, same-day জমা off বাকি). Pure TS. Money in poisha.
 */
import { formatNumber, toBnDigits } from "../lib/bn";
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
  /** The 3 biggest খরচ by name. */
  topCosts: { item: string; poisha: number }[];
  /** In খরচ but with no item: a day's total set by hand (খাতা › মোট হিসাব ঠিক করুন), new − old. */
  costFixPoisha: number;
  /** The weekday that usually sells most (its middle day, so one huge day does not decide it); null before two full weeks. */
  bestWeekday: { name: string; poisha: number } | null;
}

/** A customer's বাকি and জমা in the month (repo.bakiByCustomer). */
export interface CustomerMonth {
  id: string;
  name: string;
  bakiPoisha: number;
  jomaPoisha: number;
}

const WEEKDAYS = ["রবিবার", "সোমবার", "মঙ্গলবার", "বুধবার", "বৃহস্পতিবার", "শুক্রবার", "শনিবার"];

function bestWeekdayOf(days: readonly MonthDay[], today: string): MonthSummary["bestWeekday"] {
  const over = days.filter((d) => d.date < today); // today is still selling
  if (over.length < 14) return null;
  const sold: number[][] = WEEKDAYS.map(() => []);
  for (const d of over) {
    const [y, m] = split(monthOf(d.date));
    sold[new Date(y, m - 1, d.day).getDay()]!.push(d.salesPoisha);
  }
  const usual = sold.map((v) => v.sort((a, b) => a - b)[Math.floor((v.length - 1) / 2)] ?? 0);
  const poisha = Math.max(...usual);
  return poisha > 0 ? { name: WEEKDAYS[usual.indexOf(poisha)]!, poisha } : null;
}

function topCostsOf(items: readonly HistoryItem[]): MonthSummary["topCosts"] {
  const by = new Map<string, number>();
  for (const i of items) {
    if (i.kind !== "expense" || i.voided) continue;
    const item = i.title.normalize("NFC").trim().replace(/\s+/g, " ") || "অন্য খরচ";
    by.set(item, (by.get(item) ?? 0) + i.amount_poisha);
  }
  return [...by]
    .map(([item, poisha]) => ({ item, poisha }))
    .sort((a, b) => b.poisha - a.poisha)
    .slice(0, 3);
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
    topCosts: topCostsOf(monthItems),
    costFixPoisha: monthItems.reduce((a, i) => a + (i.kind === "expense_fix" && !i.voided ? i.amount_poisha : 0), 0),
    bestWeekday: bestWeekdayOf(days, today),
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

// ── গত মাসের তুলনায় ────────────────────────────────────────────

export interface MonthCompare {
  /** The month is not over: only its first `days` days of both; null = both whole months. */
  days: number | null;
  /** This month − last month. */
  salesDiff: number;
  salesPercent: number;
  /** null when either month has no মাল কেনা written. */
  profitDiff: number | null;
}

/** `prevItems`: buildHistory of the month before `ym`. null when nothing was sold in those days. */
export function monthCompare(s: MonthSummary, prevItems: readonly HistoryItem[], ym: YearMonth, today: string): MonthCompare | null {
  const prev = addMonths(ym, -1);
  const sofar = s.days.filter((d) => !d.future).length;
  const days = ym === monthOf(today) && sofar < monthDays(prev) ? sofar : null;
  const upTo = `${prev}-${pad2(days ?? monthDays(prev))}`;
  const p = monthSummary(
    prevItems.filter((i) => businessDate(i.created_at) <= upTo),
    prev,
    today,
  );
  if (p.total.salesPoisha <= 0) return null;
  const salesDiff = s.total.salesPoisha - p.total.salesPoisha;
  return {
    days,
    salesDiff,
    salesPercent: Math.round((salesDiff / p.total.salesPoisha) * 100),
    profitDiff: s.estProfitPoisha === null || p.estProfitPoisha === null ? null : s.estProfitPoisha - p.estProfitPoisha,
  };
}

/** "গত মাসের চেয়ে", "গত মাসের প্রথম ১১ দিনের চেয়ে" */
export const compareLabel = (c: MonthCompare): string =>
  c.days ? `গত মাসের প্রথম ${toBnDigits(c.days)} দিনের চেয়ে` : "গত মাসের চেয়ে";

const moreOrLess = (d: number) => (d === 0 ? "সমান" : `${say(Math.abs(d))} টাকা ${d > 0 ? "বেশি" : "কম"}`);

export const compareWords = (c: MonthCompare): string =>
  `${compareLabel(c)} বিক্রি ${moreOrLess(c.salesDiff)}।` + (c.profitDiff === null ? "" : ` আনুমানিক লাভ ${moreOrLess(c.profitDiff)}।`);

// ── সবচেয়ে বেশি বাকি ───────────────────────────────────────────

/** The five who took the most বাকি in the month. */
export const topBaki = (rows: readonly CustomerMonth[]): CustomerMonth[] =>
  rows
    .filter((r) => r.bakiPoisha > 0)
    .sort((a, b) => b.bakiPoisha - a.bakiPoisha)
    .slice(0, 5);

export const customerLine = (c: CustomerMonth): string =>
  c.jomaPoisha > 0 ? `জমা দিয়েছে ৳ ${formatNumber(c.jomaPoisha / 100)}` : "কিছু জমা দেয়নি";

export const topBakiWords = (top: readonly CustomerMonth[]): string =>
  `সবচেয়ে বেশি বাকি নিয়েছে: ${top
    .map((c) => `${c.name} ${say(c.bakiPoisha)} টাকা, ${c.jomaPoisha > 0 ? `জমা দিয়েছে ${say(c.jomaPoisha)} টাকা` : "কিছু জমা দেয়নি"}।`)
    .join(" ")}`;

/** Under the top 3, so the list adds up to the month's খরচ (unless a total was lowered by hand). */
export function otherCosts(s: MonthSummary): { item: string; poisha: number }[] {
  const named = s.costPoisha - s.costFixPoisha - s.topCosts.reduce((a, c) => a + c.poisha, 0);
  return [
    { item: "দিনের মোট খরচ হাতে ঠিক করা", poisha: s.costFixPoisha },
    { item: "অন্য সব খরচ", poisha: named },
  ].filter((c) => c.poisha > 0);
}

export const topCostsWords = (s: MonthSummary): string =>
  `সবচেয়ে বেশি খরচ: ${[...s.topCosts, ...otherCosts(s)].map((c) => `${c.item} ${say(c.poisha)} টাকা।`).join(" ")}`;

/** What the month view shows besides the summary. */
export interface MonthMore {
  compare: MonthCompare | null;
  topBaki: CustomerMonth[];
}

/** 🔊 on the month view. */
export function monthWords(s: MonthSummary, label: string, more: MonthMore = { compare: null, topBaki: [] }): string {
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
    (more.compare ? ` ${compareWords(more.compare)}` : "") +
    (s.bestWeekday ? ` ${s.bestWeekday.name}ে সাধারণত সবচেয়ে বেশি বিক্রি, ${say(s.bestWeekday.poisha)} টাকা।` : "") +
    ` বাকি দিলাম ${say(t.bakiPoisha)}। জমা পেলাম ${say(t.jomaPoisha)}।` +
    (owed.poisha ? ` ${owed.label} ${say(owed.poisha)}।` : "") +
    (more.topBaki[0] ? ` সবচেয়ে বেশি বাকি নিয়েছে ${more.topBaki[0].name}, ${say(more.topBaki[0].bakiPoisha)} টাকা।` : "") +
    ` খরচ ${say(s.costPoisha)}।` +
    (s.topCosts.length > 1 ? ` সবচেয়ে বেশি খরচ ${s.topCosts[0]!.item}, ${say(s.topCosts[0]!.poisha)} টাকা।` : "") +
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
