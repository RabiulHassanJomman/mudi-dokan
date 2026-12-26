/** মাল tab: one day's purchases (কেনা), one row per purchase, with the day's total. */
import { boughtLine, boughtRows, boughtTotal, boughtDayWords } from '../bought';
import { buildHistory, type RawEntry } from '../history';
import { recentLine } from '../recent';

const at = (h: number, m = 0) => new Date(2026, 11, 8, h, m).getTime();
const raw = (r: Partial<RawEntry> & Pick<RawEntry, 'table' | 'id'>): RawEntry => ({
  device_id: 'dev',
  corrects_id: null,
  voided: 0,
  at: at(9),
  created_at: at(9),
  kind: null,
  basket_id: null,
  line_no: null,
  sale_id: null,
  title: 'আলু',
  quantity: null,
  unit: null,
  amount_poisha: 0,
  credit: 0,
  customer: null,
  audio_path: null,
  ...r,
});

const day = buildHistory([
  raw({ table: 'purchases', id: 'p1', title: 'আলু', amount_poisha: 50000, at: at(9, 5) }),
  raw({ table: 'purchases', id: 'p2', title: 'আলু', amount_poisha: 30000, at: at(17, 30) }),
  raw({ table: 'purchases', id: 'p3', title: 'চাল', quantity: 50, unit: 'kg', amount_poisha: 275000, at: at(11) }),
  // a fix of p3's total: the latest version counts
  raw({ table: 'purchases', id: 'p3b', corrects_id: 'p3', title: 'চাল', quantity: 50, unit: 'kg', amount_poisha: 270000, at: at(11) }),
  // undone purchase: not on the list
  raw({ table: 'purchases', id: 'p4', title: 'ডাল', amount_poisha: 90000, at: at(12) }),
  raw({ table: 'purchases', id: 'p4v', corrects_id: 'p4', voided: 1, title: 'ডাল', amount_poisha: 90000, at: at(12) }),
  // not purchases
  raw({ table: 'sales', id: 's1', title: 'চাল', quantity: 2, unit: 'kg', amount_poisha: 12000, at: at(10) }),
  raw({ table: 'expenses', id: 'e1', title: 'ভাড়া', amount_poisha: 20000, at: at(10) }),
]);

describe('boughtRows', () => {
  it('keeps only live purchases, one row each, newest first', () => {
    const rows = boughtRows(day);
    expect(rows.map((r) => [r.id, r.title, r.amount_poisha])).toEqual([
      ['p2', 'আলু', 30000],
      ['p3b', 'চাল', 270000],
      ['p1', 'আলু', 50000],
    ]);
  });

  it('is empty for a day with no কেনা', () => {
    expect(boughtRows(buildHistory([raw({ table: 'sales', id: 's1', amount_poisha: 100 })]))).toEqual([]);
  });

  it('totals the taka paid', () => {
    expect(boughtTotal(boughtRows(day))).toBe(350000);
    expect(boughtTotal([])).toBe(0);
  });
});

describe('boughtLine', () => {
  const [aluEvening, chal] = boughtRows(day);

  it('money-only purchase: name, time, taka', () => {
    expect(boughtLine(aluEvening!)).toEqual({
      title: 'আলু',
      detail: '',
      product: 'আলু',
      amount: '৳ ৩০০',
      words: 'আলু, ৩০০ টাকা।',
    });
  });

  it('with Gemini’s product list: the same lines as on home, one per product', () => {
    const items_json = JSON.stringify([
      { product: 'ফ্রেশ আটা', quantity: 1, unit: 'bosta', unitPrice: null, total: null, price: 1500 },
      { product: 'তেল', quantity: 0.5, unit: 'litre', unitPrice: null, total: null },
    ]);
    const e = { ...aluEvening!, items_json, note: 'সঞ্চয় থেকে' };
    const l = boughtLine(e);
    expect(l).toMatchObject({ title: 'মাল কেনা', detail: 'ফ্রেশ আটা | ১ বস্তা | ৳ ১,৫০০\nতেল | ০.৫ লিটার\nসঞ্চয় থেকে', product: 'ফ্রেশ আটা', amount: '৳ ৩০০' });
    expect([l.title, l.detail]).toEqual([recentLine(e).title, recentLine(e).detail]);
    expect(l.words).toContain('ফ্রেশ আটা ১ বস্তা ১৫০০ টাকা, তেল');
    expect(l.words).toContain('৩০০ টাকা, সঞ্চয় থেকে।');
  });

  it('with a quantity it shows and says it', () => {
    expect(boughtLine(chal!)).toEqual({
      title: 'চাল',
      detail: '৫০ কেজি',
      product: 'চাল',
      amount: '৳ ২,৭০০',
      words: 'চাল ৫০ কেজি, ২৭০০ টাকা।',
    });
  });
});

describe('boughtDayWords (🔊)', () => {
  it('reads the count and total, then how to use the screen', () => {
    expect(boughtDayWords(boughtRows(day), 'আজ')).toBe(
      'আজ কেনা মাল। ৩টি কেনা, মোট ৩৫০০ টাকা। কোনো সারিতে চাপলে শুনবেন। প্লে বোতাম চাপলে বলা কথা শুনবেন, মুছতে ময়লার ঝুড়ি চাপুন।',
    );
  });

  it('says when nothing was bought', () => {
    expect(boughtDayWords([], 'গতকাল')).toBe('গতকাল কোনো মাল কেনা হয়নি।');
  });
});
