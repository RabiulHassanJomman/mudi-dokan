/** Every জমা in আজ বিক্রি; every বাকি in আজ বাকি; nothing netted. */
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

describe('settleDay: every বাকি in আজ বাকি, every জমা in আজ বিক্রি, nothing netted', () => {
  it('জমা is added to আজ বিক্রি', () => {
    expect(settleDay(10000, 0, 50000)).toEqual({ sales: 60000, baki: 0 });
  });

  it('বাকি taken and paid back the same day: বাকি stays in আজ বাকি, জমা in আজ বিক্রি', () => {
    expect(settleDay(0, 30000, 30000)).toEqual({ sales: 30000, baki: 30000 });
  });

  it('a বাকিতে বিক্রি paid back the same day: the জমা still counts in full', () => {
    // বাকিতে বিক্রি ৳300 (already in বিক্রি), then the same person pays ৳300
    expect(settleDay(30000, 30000, 30000)).toEqual({ sales: 60000, baki: 30000 });
  });

  it('দোকানের তিন তলা: জমা ৳3,500 and বাকি ৳1,015 the same day', () => {
    expect(settleDay(0, 101500, 350000)).toEqual({ sales: 350000, baki: 101500 });
  });
});

describe('খাতা day summary', () => {
  it('uses the same rule: credit sale 300 + বাকি 400 = বাকি দিল; sales 300 + জমা 400 = বিক্রি', () => {
    const items = buildHistory([
      raw({ table: 'sales', id: 's1', amount_poisha: 30000, credit: 1, customer: 'করিম', basket_id: 'b1', line_no: 1 }),
      raw({ table: 'ledger', id: 'l0', kind: 'baki', title: 'করিম', amount_poisha: 30000, basket_id: 'b1' }),
      raw({ table: 'ledger', id: 'l1', kind: 'joma', title: 'করিম', amount_poisha: 30000, at: T + 10 }),
      raw({ table: 'ledger', id: 'l2', kind: 'baki', title: 'রহিম', amount_poisha: 40000, at: T + 20 }),
      raw({ table: 'ledger', id: 'l3', kind: 'joma', title: 'সাজু', amount_poisha: 10000, at: T + 30 }),
    ]);
    expect(daySummary(items)).toEqual({ salesPoisha: 70000, bakiPoisha: 70000, jomaPoisha: 40000, outPoisha: 0 });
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
