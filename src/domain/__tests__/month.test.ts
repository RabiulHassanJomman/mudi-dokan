/** মাসের হিসাব: one month's days for the bar chart, totals, best day, and what 🔊 says. */
import { buildHistory, type RawEntry } from '../history';
import { addMonths, dateMonthsAgo, afterCostLabel, afterCostWords, bakiChange, compareWords, customerLine, dayAtX, estProfitLabel, estProfitWords, monthCompare, monthDays, monthLabel, monthOf, monthRange, monthSummary, monthWords, niceMax, otherCosts, topBaki, topBakiWords, topCostsWords } from '../month';

const at = (d: number, h = 10) => new Date(2026, 11, d, h).getTime();
const raw = (r: Partial<RawEntry> & Pick<RawEntry, 'table' | 'id'>): RawEntry => ({
  device_id: 'dev',
  corrects_id: null,
  voided: 0,
  at: at(1),
  created_at: at(1),
  kind: null,
  basket_id: null,
  line_no: null,
  sale_id: null,
  title: 'চাল',
  quantity: null,
  unit: null,
  amount_poisha: 0,
  credit: 0,
  customer: null,
  audio_path: null,
  ...r,
});

describe('months', () => {
  it('month of a day, its range, next / previous', () => {
    expect(monthOf('2026-12-11')).toBe('2026-12');
    expect(monthRange('2026-12')).toEqual({ start: new Date(2026, 11, 1).getTime(), end: new Date(2027, 0, 1).getTime() });
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(monthDays('2026-02')).toBe(28);
    expect(monthDays('2028-02')).toBe(29);
  });
  it('label in Bangla', () => {
    expect(monthLabel('2026-12')).toBe('ডিসেম্বর ২০২৬');
    expect(monthLabel('2027-01')).toBe('জানুয়ারি ২০২৭');
  });
});

describe('monthSummary', () => {
  const items = buildHistory([
    raw({ table: 'sales', id: 's1', amount_poisha: 50000, at: at(1) }),
    raw({ table: 'sales', id: 's2', amount_poisha: 20000, at: at(1, 18) }),
    raw({ table: 'sales', id: 's3', amount_poisha: 30000, credit: 1, customer: 'করিম', at: at(3) }),
    // জমা on another day: counts as বিক্রি that day (cash.settleDay)
    raw({ table: 'ledger', id: 'j1', kind: 'joma', title: 'করিম', amount_poisha: 10000, at: at(5) }),
    raw({ table: 'expenses', id: 'e1', title: 'ভাড়া', amount_poisha: 40000, at: at(5) }),
    // cancelled: not counted
    raw({ table: 'sales', id: 's4', amount_poisha: 99900, at: at(6) }),
    raw({ table: 'sales', id: 's4v', corrects_id: 's4', voided: 1, amount_poisha: 99900, at: at(6) }),
  ]);
  const s = monthSummary(items, '2026-12', '2026-12-11');

  it('one bar per day of the month; days after today are marked', () => {
    expect(s.days).toHaveLength(31);
    expect(s.days.slice(0, 6).map((d) => d.salesPoisha)).toEqual([70000, 0, 30000, 0, 10000, 0]);
    expect(s.days[10]).toMatchObject({ day: 11, date: '2026-12-11', future: false });
    expect(s.days[11]!.future).toBe(true);
  });

  it('totals for the month (same rules as the খাতা day summary)', () => {
    expect(s.total).toEqual({ salesPoisha: 110000, bakiPoisha: 30000, jomaPoisha: 10000, outPoisha: 40000 });
  });

  it('best day, days with sales, average over the days so far', () => {
    expect(s.best).toEqual({ day: 1, date: '2026-12-01', salesPoisha: 70000 });
    expect(s.daysWithSales).toBe(3);
    expect(s.avgPoisha).toBe(10000); // 1100 টাকা / 11 days so far
  });

  it('the average is in whole taka', () => {
    const one = buildHistory([raw({ table: 'sales', id: 'x', amount_poisha: 10000, at: at(1) })]);
    expect(monthSummary(one, '2026-12', '2026-12-03').avgPoisha).toBe(3300); // ৳১০০ / ৩ দিন
  });

  it('a past month: every day counts for the average', () => {
    expect(monthSummary([], '2026-11', '2026-12-11')).toMatchObject({ best: null, daysWithSales: 0, avgPoisha: 0 });
    expect(monthSummary([], '2026-11', '2026-12-11').days.every((d) => !d.future)).toBe(true);
  });

  it('🔊 words', () => {
    expect(monthWords(s, 'ডিসেম্বর ২০২৬')).toBe(
      'ডিসেম্বর ২০২৬। মোট বিক্রি ১১০০ টাকা, ৩ দিন বিক্রি হয়েছে। দিনে গড় ১০০ টাকা। সবচেয়ে বেশি ১ তারিখে, ৭০০ টাকা। বাকি দিলাম ৩০০। জমা পেলাম ১০০। বাকি বাড়ল ২০০। খরচ ৪০০। কোনো দিনের দাগে চাপলে সেই দিনের বিক্রি শুনবেন।',
    );
    expect(monthWords(monthSummary([], '2026-11', '2026-12-11'), 'নভেম্বর ২০২৬')).toBe('নভেম্বর ২০২৬। এই মাসে কোনো বিক্রি নেই।');
  });
});

describe('খাতা: a month back or on', () => {
  it('the same day of the other month (the last day when it is shorter); never after today', () => {
    expect(dateMonthsAgo('2026-12-14', -1, '2026-12-14')).toBe('2026-11-14');
    expect(dateMonthsAgo('2026-03-31', -1, '2026-12-14')).toBe('2026-02-28');
    expect(dateMonthsAgo('2026-01-10', -1, '2026-12-14')).toBe('2025-12-10');
    expect(dateMonthsAgo('2026-11-20', 1, '2026-12-14')).toBe('2026-12-14');
    expect(dateMonthsAgo('2026-10-05', 1, '2026-12-14')).toBe('2026-11-05');
  });
});

describe('সঞ্চয় in the month', () => {
  it('each day’s সঞ্চয় and the month’s total; other months left out', () => {
    const saved = [
      { at: at(1), amountPoisha: 50000 },
      { at: at(3), amountPoisha: 20000 },
      { at: new Date(2026, 10, 30, 12).getTime(), amountPoisha: 99900 },
    ];
    const m = monthSummary([], '2026-12', '2026-12-11', saved);
    expect(m.savingsPoisha).toBe(70000);
    expect(m.days.slice(0, 3).map((d) => d.savingsPoisha)).toEqual([50000, 0, 20000]);
    expect(monthSummary([], '2026-12', '2026-12-11').savingsPoisha).toBe(0);
  });
  it('🔊 says it when there is any', () => {
    const m = monthSummary(buildHistory([raw({ table: 'sales', id: 'x', amount_poisha: 10000, at: at(1) })]), '2026-12', '2026-12-11', [{ at: at(1), amountPoisha: 50000 }]);
    expect(monthWords(m, 'ডিসেম্বর ২০২৬')).toContain('খরচ ০। সঞ্চয় ৫০০।');
  });
});

describe('আনুমানিক লাভ: মোট বিক্রি − মাল কেনা', () => {
  const sale = raw({ table: 'sales', id: 's', amount_poisha: 100000, at: at(1) });
  const month = (...rows: RawEntry[]) => monthSummary(buildHistory(rows), '2026-12', '2026-12-11');

  it('takes off the month’s মাল কেনা (cash or সঞ্চয়), not খরচ or মালিক নিল', () => {
    const m = month(
      sale,
      raw({ table: 'purchases', id: 'p1', amount_poisha: 40000, at: at(2) }),
      raw({ table: 'purchases', id: 'p2', amount_poisha: 25000, note: 'সঞ্চয় থেকে', at: at(3) }),
      raw({ table: 'expenses', id: 'e', title: 'ভাড়া', amount_poisha: 9000, at: at(3) }),
      raw({ table: 'owner_withdrawals', id: 'o', title: 'মালিক', amount_poisha: 7000, at: at(3) }),
    );
    expect(m.boughtPoisha).toBe(65000);
    expect(m.estProfitPoisha).toBe(35000);
    expect(monthWords(m, 'ডিসেম্বর ২০২৬')).toContain(' মাল কেনা ৬৫০। আনুমানিক লাভ ৩৫০ টাকা।');
  });

  it('a fixed কেনা counts once, a cancelled one and another month’s not at all', () => {
    const m = month(
      sale,
      raw({ table: 'purchases', id: 'p1', amount_poisha: 40000, at: at(2) }),
      raw({ table: 'purchases', id: 'p1b', corrects_id: 'p1', amount_poisha: 30000, at: at(2) }),
      raw({ table: 'purchases', id: 'p2', amount_poisha: 50000, at: at(3) }),
      raw({ table: 'purchases', id: 'p2v', corrects_id: 'p2', voided: 1, amount_poisha: 50000, at: at(3) }),
      raw({ table: 'purchases', id: 'p3', amount_poisha: 50000, at: new Date(2026, 10, 30, 12).getTime() }),
    );
    expect(m.boughtPoisha).toBe(30000);
    expect(m.estProfitPoisha).toBe(70000);
  });

  it('bought more than sold: লোকসান, said without a minus', () => {
    const m = month(sale, raw({ table: 'purchases', id: 'p', amount_poisha: 130000, at: at(2) }));
    expect(m.estProfitPoisha).toBe(-30000);
    expect(estProfitLabel(m)).toBe('আনুমানিক লোকসান');
    expect(estProfitWords(m)).toBe('মাল কেনা ১৩০০। আনুমানিক লোকসান ৩০০ টাকা।');
  });

  it('no কেনা written: no estimate, or all of বিক্রি would look like লাভ', () => {
    const m = month(sale);
    expect(m.estProfitPoisha).toBeNull();
    expect(estProfitWords(m)).toBe('এই মাসে মাল কেনা লেখা নেই, তাই লাভ বলা যাচ্ছে না।');
    expect(monthWords(m, 'ডিসেম্বর ২০২৬')).not.toContain('লাভ');
  });

  it('কেনা but no বিক্রি: 🔊 still says it', () => {
    const m = month(raw({ table: 'purchases', id: 'p', amount_poisha: 20000, at: at(2) }));
    expect(monthWords(m, 'ডিসেম্বর ২০২৬')).toBe('ডিসেম্বর ২০২৬। এই মাসে কোনো বিক্রি নেই। মাল কেনা ২০০। আনুমানিক লোকসান ২০০ টাকা।');
  });
});

describe('খরচ বাদে লাভ, and খরচ on its own', () => {
  const month = (...rows: RawEntry[]) => monthSummary(buildHistory(rows), '2026-12', '2026-12-11');
  const sale = raw({ table: 'sales', id: 's', amount_poisha: 100000, at: at(1) });
  const buy = raw({ table: 'purchases', id: 'p', amount_poisha: 60000, at: at(2) });
  const rent = raw({ table: 'expenses', id: 'e', title: 'ভাড়া', amount_poisha: 15000, at: at(3) });
  const owner = raw({ table: 'owner_withdrawals', id: 'o', title: 'মালিক', amount_poisha: 7000, at: at(3) });

  it('splits cash out into মাল কেনা, খরচ and মালিক নিল', () => {
    const m = month(sale, buy, rent, owner);
    expect(m).toMatchObject({ boughtPoisha: 60000, costPoisha: 15000, withdrawnPoisha: 7000 });
    expect(m.boughtPoisha + m.costPoisha + m.withdrawnPoisha).toBe(m.total.outPoisha);
  });

  it('আনুমানিক লাভ − খরচ; মালিক নিল is not a cost', () => {
    const m = month(sale, buy, rent, owner);
    expect(m.afterCostPoisha).toBe(25000);
    expect(afterCostWords(m)).toBe('খরচ ১৫০। খরচ বাদে লাভ ২৫০ টাকা।');
    const words = monthWords(m, 'ডিসেম্বর ২০২৬');
    expect(words).toContain(' খরচ ১৫০। মালিক নিল ৭০।');
    expect(words).toContain(' আনুমানিক লাভ ৪০০ টাকা। খরচ বাদে লাভ ২৫০ টাকা।');
  });

  it('a day’s খরচ set by hand counts; a cancelled খরচ does not', () => {
    const m = month(
      sale,
      buy,
      rent,
      raw({ table: 'total_fixes', id: 'f', kind: 'expense', amount_poisha: 5000, from_poisha: 15000, at: at(3) }),
      raw({ table: 'expenses', id: 'x', amount_poisha: 9000, at: at(4) }),
      raw({ table: 'expenses', id: 'xv', corrects_id: 'x', voided: 1, amount_poisha: 9000, at: at(4) }),
    );
    expect(m.costPoisha).toBe(20000);
    expect(m.afterCostPoisha).toBe(20000);
  });

  it('খরচ more than লাভ: লোকসান', () => {
    const m = month(sale, buy, raw({ table: 'expenses', id: 'e', amount_poisha: 50000, at: at(3) }));
    expect(m.afterCostPoisha).toBe(-10000);
    expect(afterCostLabel(m)).toBe('খরচ বাদে লোকসান');
    expect(afterCostWords(m)).toBe('খরচ ৫০০। খরচ বাদে লোকসান ১০০ টাকা।');
  });

  it('no কেনা written: no number', () => {
    const m = month(sale, rent);
    expect(m.afterCostPoisha).toBeNull();
    expect(monthWords(m, 'ডিসেম্বর ২০২৬')).not.toContain('খরচ বাদে');
  });
});

describe('বাকি বাড়ল / কমল', () => {
  const baki = (p: number) => raw({ table: 'ledger', id: 'b', kind: 'baki', title: 'করিম', amount_poisha: p, at: at(2) });
  const joma = (p: number) => raw({ table: 'ledger', id: 'j', kind: 'joma', title: 'করিম', amount_poisha: p, at: at(4) });
  const change = (...rows: RawEntry[]) => bakiChange(monthSummary(buildHistory(rows), '2026-12', '2026-12-11'));
  it('বাকি দিলাম − জমা পেলাম, never with a minus', () => {
    expect(change(baki(50000), joma(20000))).toEqual({ label: 'বাকি বাড়ল', poisha: 30000, up: true });
    expect(change(baki(20000), joma(50000))).toEqual({ label: 'বাকি কমল', poisha: 30000, up: false });
    expect(change(baki(20000), joma(20000))).toEqual({ label: 'বাকি আগের মতোই', poisha: 0, up: false });
  });
});

describe('গত মাসের তুলনায়', () => {
  const on = (m: number, d: number) => new Date(2026, m - 1, d, 10).getTime();
  const sale = (id: string, t: number, p: number) => raw({ table: 'sales', id, amount_poisha: p, at: t });
  const buy = (id: string, t: number, p: number) => raw({ table: 'purchases', id, amount_poisha: p, at: t });
  const nov = buildHistory([sale('n1', on(11, 2), 40000), buy('nb', on(11, 3), 10000), sale('n2', on(11, 20), 900000)]);
  const dec = buildHistory([sale('d1', on(12, 1), 50000), buy('db', on(12, 2), 30000)]);

  it('this month: only the same days of last month', () => {
    const c = monthCompare(monthSummary(dec, '2026-12', '2026-12-11'), nov, '2026-12', '2026-12-11')!;
    expect(c).toEqual({ days: 11, salesDiff: 10000, salesPercent: 25, profitDiff: -10000 });
    expect(compareWords(c)).toBe('গত মাসের প্রথম ১১ দিনের চেয়ে বিক্রি ১০০ টাকা বেশি। আনুমানিক লাভ ১০০ টাকা কম।');
  });
  it('a past month: the whole of both', () => {
    const c = monthCompare(monthSummary(dec, '2026-12', '2027-01-05'), nov, '2026-12', '2027-01-05')!;
    expect(c).toMatchObject({ days: null, salesDiff: 50000 - 940000 });
    expect(compareWords(c)).toContain('গত মাসের চেয়ে বিক্রি ৮৯০০ টাকা কম।');
  });
  it('last month shorter than the days so far: all of it', () => {
    const feb = buildHistory([sale('f', on(2, 28), 20000)]);
    const mar = monthSummary(buildHistory([sale('m', on(3, 30), 20000)]), '2026-03', '2026-03-30');
    const c = monthCompare(mar, feb, '2026-03', '2026-03-30')!;
    expect(c).toMatchObject({ days: null, salesDiff: 0, profitDiff: null });
    expect(compareWords(c)).toBe('গত মাসের চেয়ে বিক্রি সমান।');
  });
  it('nothing sold in those days last month: no comparison', () => {
    expect(monthCompare(monthSummary(dec, '2026-12', '2026-12-01'), nov, '2026-12', '2026-12-01')).toBeNull();
  });
});

describe('সবচেয়ে বেশি খরচ', () => {
  it('the top 3 by name, added up; no মাল কেনা, মালিক নিল or cancelled', () => {
    const e = (id: string, title: string, p: number, more: Partial<RawEntry> = {}) => raw({ table: 'expenses', id, title, amount_poisha: p, at: at(3), ...more });
    const m = monthSummary(
      buildHistory([
        e('1', 'চা', 2000),
        e('2', ' চা ', 3000),
        e('3', 'দোকান ভাড়া', 50000),
        e('4', 'ভ্যান ভাড়া', 4000),
        e('5', 'পলিথিন', 1000),
        e('6', 'বেতন', 90000),
        e('6v', 'বেতন', 90000, { corrects_id: '6', voided: 1 }),
        raw({ table: 'purchases', id: 'p', title: 'চাল', amount_poisha: 99000, at: at(3) }),
        raw({ table: 'owner_withdrawals', id: 'o', title: 'মালিক', amount_poisha: 99000, at: at(3) }),
      ]),
      '2026-12',
      '2026-12-11',
    );
    expect(m.topCosts).toEqual([
      { item: 'দোকান ভাড়া', poisha: 50000 },
      { item: 'চা', poisha: 5000 },
      { item: 'ভ্যান ভাড়া', poisha: 4000 },
    ]);
  });
});

describe('the খরচ with no name in the top 3', () => {
  const e = (id: string, title: string, p: number) => raw({ table: 'expenses', id, title, amount_poisha: p, at: at(3) });
  const named = [e('1', 'বিল', 30000), e('2', 'চা', 5000), e('3', 'ভ্যান', 4000), e('4', 'পলিথিন', 1000)];
  const fix = (p: number) => raw({ table: 'total_fixes', id: 'f', kind: 'expense', amount_poisha: p, from_poisha: 0, at: at(4) });
  const rest = (...rows: RawEntry[]) => monthSummary(buildHistory(rows), '2026-12', '2026-12-11');

  it('a day’s total set by hand, then all other খরচ: the list adds up to the month’s খরচ', () => {
    const m = rest(...named, fix(20000));
    expect(otherCosts(m)).toEqual([
      { item: 'দিনের মোট খরচ হাতে ঠিক করা', poisha: 20000 },
      { item: 'অন্য সব খরচ', poisha: 1000 },
    ]);
    expect([...m.topCosts, ...otherCosts(m)].reduce((a, c) => a + c.poisha, 0)).toBe(m.costPoisha);
    expect(topCostsWords(m)).toBe('সবচেয়ে বেশি খরচ: বিল ৩০০ টাকা। চা ৫০ টাকা। ভ্যান ৪০ টাকা। দিনের মোট খরচ হাতে ঠিক করা ২০০ টাকা। অন্য সব খরচ ১০ টাকা।');
  });
  it('none left over: no extra rows; a total lowered by hand is not a খরচ', () => {
    expect(otherCosts(rest(named[0]!))).toEqual([]);
    expect(otherCosts(rest(...named, fix(-2000)))).toEqual([{ item: 'অন্য সব খরচ', poisha: 1000 }]);
  });
});

describe('সেরা বার', () => {
  const sell = (d: number, p: number) => raw({ table: 'sales', id: `w${d}`, amount_poisha: p, at: at(d) });
  // December 2026: the 4th, 11th, 18th and 25th are Fridays
  const days = Array.from({ length: 31 }, (_, i) => i + 1);
  const rows = days.map((d) => sell(d, d % 7 === 4 ? 80000 : d === 9 ? 900000 : 50000));
  it('the weekday that usually sells most: one huge day does not decide it', () => {
    expect(monthSummary(buildHistory(rows), '2026-12', '2027-01-02').bestWeekday).toEqual({ name: 'শুক্রবার', poisha: 80000 });
  });
  it('needs two full weeks; today is not over, so it does not count', () => {
    expect(monthSummary(buildHistory(rows), '2026-12', '2026-12-14').bestWeekday).toBeNull();
    expect(monthSummary(buildHistory(rows), '2026-12', '2026-12-15').bestWeekday).toMatchObject({ name: 'শুক্রবার' });
    expect(monthSummary([], '2026-12', '2027-01-02').bestWeekday).toBeNull();
  });
});

describe('সবচেয়ে বেশি বাকি', () => {
  const c = (id: string, bakiPoisha: number, jomaPoisha = 0) => ({ id, name: `ক্রেতা ${id}`, bakiPoisha, jomaPoisha });
  const top = topBaki([c('a', 100), c('b', 60000, 20000), c('c', 90000), c('d', 0, 5000), c('e', 300), c('f', 200), c('g', 400)]);
  it('the five who took most; one who only paid is left out', () => {
    expect(top.map((x) => x.id)).toEqual(['c', 'b', 'g', 'e', 'f']);
  });
  it('what each paid', () => {
    expect(customerLine(top[0]!)).toBe('কিছু জমা দেয়নি');
    expect(customerLine(top[1]!)).toBe('জমা দিয়েছে ৳ ২০০');
    expect(topBakiWords(top.slice(0, 2))).toBe('সবচেয়ে বেশি বাকি নিয়েছে: ক্রেতা c ৯০০ টাকা, কিছু জমা দেয়নি। ক্রেতা b ৬০০ টাকা, জমা দিয়েছে ২০০ টাকা।');
  });
});

describe('🔊 with every statistic', () => {
  it('says the comparison, top customer, top খরচ and best weekday', () => {
    const rows = Array.from({ length: 31 }, (_, i) => raw({ table: 'sales', id: `w${i}`, amount_poisha: (i + 1) % 7 === 4 ? 80000 : 50000, at: at(i + 1) }));
    const m = monthSummary(
      buildHistory([...rows, raw({ table: 'expenses', id: 'e1', title: 'চা', amount_poisha: 2000, at: at(2) }), raw({ table: 'expenses', id: 'e2', title: 'দোকান ভাড়া', amount_poisha: 50000, at: at(2) })]),
      '2026-12',
      '2027-01-02',
    );
    const words = monthWords(m, 'ডিসেম্বর ২০২৬', {
      compare: { days: null, salesDiff: 10000, salesPercent: 1, profitDiff: null },
      topBaki: [{ id: 'a', name: 'করিম', bakiPoisha: 90000, jomaPoisha: 0 }],
    });
    expect(words).toContain('গত মাসের চেয়ে বিক্রি ১০০ টাকা বেশি।');
    expect(words).toContain('সবচেয়ে বেশি বাকি নিয়েছে করিম, ৯০০ টাকা।');
    expect(words).toContain('সবচেয়ে বেশি খরচ দোকান ভাড়া, ৫০০ টাকা।');
    expect(words).toContain('শুক্রবারে সাধারণত সবচেয়ে বেশি বিক্রি, ৮০০ টাকা।');
  });
});

describe('chart helpers', () => {
  it('a round top for the scale', () => {
    expect(niceMax(0)).toBe(10000); // ৳১০০ when nothing sold
    expect(niceMax(70000)).toBe(100000);
    expect(niceMax(1232500)).toBe(1500000);
    expect(niceMax(2000000)).toBe(2000000);
  });
  it('the day under a tap', () => {
    expect(dayAtX(0, 310, 31)).toBe(1);
    expect(dayAtX(15, 310, 31)).toBe(2);
    expect(dayAtX(309, 310, 31)).toBe(31);
    expect(dayAtX(400, 310, 31)).toBe(31);
    expect(dayAtX(-5, 310, 31)).toBe(1);
  });
});
