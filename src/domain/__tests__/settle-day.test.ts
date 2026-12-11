/** জমা in আজ বিক্রি; বাকি paid back the same day comes off আজ বাকি. */
import { daySummaryWords, settleDay, ZERO_FLOWS } from '../cash';
import { buildHistory, daySummary, matchesFilter, type RawEntry } from '../history';

const T = 1_763_100_000_000;
const raw = (r: Partial<RawEntry> & Pick<RawEntry, 'table' | 'id'>): RawEntry => ({
  device_id: 'dev',
  corrects_id: null,
  voided: 0,
  at: T,
  created_at: T,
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

describe('settleDay', () => {
  it('জমা for an old বাকি is added to আজ বিক্রি; আজ বাকি unchanged', () => {
    expect(settleDay(10000, [{ baki: 0, creditSales: 0, joma: 50000 }])).toEqual({ sales: 60000, baki: 0 });
  });

  it('plain বাকি taken and paid back the same day: off আজ বাকি, in আজ বিক্রি', () => {
    expect(settleDay(0, [{ baki: 30000, creditSales: 0, joma: 30000 }])).toEqual({ sales: 30000, baki: 0 });
  });

  it('credit sale paid back the same day is not counted twice in আজ বিক্রি', () => {
    // বাকিতে বিক্রি ৳300 (already in বিক্রি), then the same person pays ৳300
    expect(settleDay(30000, [{ baki: 30000, creditSales: 30000, joma: 30000 }])).toEqual({ sales: 30000, baki: 0 });
  });

  it('part paid: only that part comes off আজ বাকি', () => {
    expect(settleDay(0, [{ baki: 50000, creditSales: 0, joma: 20000 }])).toEqual({ sales: 20000, baki: 30000 });
  });

  it('paid more than today’s বাকি: the rest (old বাকি) is বিক্রি too, আজ বাকি 0', () => {
    // credit sale ৳200 today + pays ৳500: ৳200 is that sale, ৳300 is old baki
    expect(settleDay(20000, [{ baki: 20000, creditSales: 20000, joma: 50000 }])).toEqual({ sales: 50000, baki: 0 });
  });

  it('another person’s জমা does not cut this person’s বাকি', () => {
    expect(
      settleDay(0, [
        { baki: 40000, creditSales: 0, joma: 0 },
        { baki: 0, creditSales: 0, joma: 10000 },
      ]),
    ).toEqual({ sales: 10000, baki: 40000 });
  });
});

describe('খাতা day summary', () => {
  it('uses the same rule, per customer', () => {
    const items = buildHistory([
      raw({ table: 'sales', id: 's1', amount_poisha: 30000, credit: 1, customer: 'করিম', basket_id: 'b1', line_no: 1 }),
      raw({ table: 'ledger', id: 'l0', kind: 'baki', title: 'করিম', amount_poisha: 30000, basket_id: 'b1' }),
      raw({ table: 'ledger', id: 'l1', kind: 'joma', title: 'করিম', amount_poisha: 30000, at: T + 10 }),
      raw({ table: 'ledger', id: 'l2', kind: 'baki', title: 'রহিম', amount_poisha: 40000, at: T + 20 }),
      raw({ table: 'ledger', id: 'l3', kind: 'joma', title: 'সাজু', amount_poisha: 10000, at: T + 30 }),
    ]);
    expect(daySummary(items)).toEqual({ salesPoisha: 40000, bakiPoisha: 40000, jomaPoisha: 40000, outPoisha: 0 });
  });
});

describe('আজকের হিসাব (spoken)', () => {
  it('says the settled আজ বিক্রি and বাকি when given', () => {
    const f = { ...ZERO_FLOWS, sales: 30000, bakiGiven: 30000, joma: 30000 };
    expect(daySummaryWords(f, 0, { sales: 30000, baki: 0 })).toBe(
      'আজ বিক্রি ৩০০ টাকা। বাকি দিলাম ০। জমা পেলাম ৩০০। খরচ ০। হাতে থাকার কথা ০ টাকা।',
    );
  });
});

describe('খাতা বিক্রি filter', () => {
  it('shows জমা too, since it counts in বিক্রি', () => {
    const [j] = buildHistory([raw({ table: 'ledger', id: 'j1', kind: 'joma', title: 'রহিম', amount_poisha: 100 })]);
    expect(matchesFilter(j!, 'sale')).toBe(true);
    expect(matchesFilter(j!, 'baki')).toBe(true);
  });
});
