import { daySummary, daySummaryWords, type HistoryItem } from '../history';

const item = (o: Partial<HistoryItem>): HistoryItem => ({
  table: 'sales', kind: 'sale', id: 'x', title: 'চাল', lines: 1, quantity: null, unit: null, amount_poisha: 0, credit: 0,
  customer: null, audio_path: null, created_at: 1, voided: false, fixed: false, oldQuantity: null, oldAmountPoisha: null, voidedBy: null, ...o,
});

describe('daySummary', () => {
  it('adds up the day: sales (cash + credit + joma), baki given, joma taken, money out', () => {
    const s = daySummary([
      item({ kind: 'sale', amount_poisha: 38000 }),
      item({ kind: 'sale', amount_poisha: 12000, credit: 1 }),
      item({ table: 'adjustments', kind: 'sales_adjust', amount_poisha: 500 }),
      item({ table: 'ledger', kind: 'baki', amount_poisha: 45000 }),
      item({ table: 'ledger', kind: 'joma', title: 'অন্য ক্রেতা', amount_poisha: 10000 }),
      item({ table: 'expenses', kind: 'expense', amount_poisha: 5000 }),
      item({ table: 'owner_withdrawals', kind: 'owner_withdrawal', amount_poisha: 20000 }),
      item({ table: 'purchases', kind: 'purchase', amount_poisha: 125000 }),
      item({ table: 'adjustments', kind: 'cash_adjust', amount_poisha: 99900 }),
    ]);
    expect(s).toEqual({ salesPoisha: 60500, bakiPoisha: 57000, jomaPoisha: 10000, outPoisha: 150000 });
  });
  it('cancelled entries do not count', () => {
    expect(daySummary([item({ kind: 'sale', amount_poisha: 1000, voided: true }), item({ table: 'ledger', kind: 'baki', amount_poisha: 45000, voided: true })])).toEqual({
      salesPoisha: 0,
      bakiPoisha: 0,
      jomaPoisha: 0,
      outPoisha: 0,
    });
  });
});

describe('daySummaryWords', () => {
  it('reads the four numbers', () => {
    expect(daySummaryWords({ salesPoisha: 295500, bakiPoisha: 45000, jomaPoisha: 0, outPoisha: 125000 })).toBe(
      'বিক্রি ২৯৫৫ টাকা। বাকি দিল ৪৫০ টাকা। জমা পেল ০ টাকা। খরচ ১২৫০ টাকা।',
    );
  });
});
