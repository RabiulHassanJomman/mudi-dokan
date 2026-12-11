/** আজকের বিক্রি: one day's sales, one row per sale basket, with clip, time and the day's total. */
import { buildHistory, type RawEntry } from '../history';
import { jomaCounted, soldDayWords, soldLine, soldOnCredit, soldRows, soldTotal } from '../sold';

const at = (h: number, m = 0) => new Date(2026, 11, 9, h, m).getTime();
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
  title: 'চাল',
  quantity: null,
  unit: null,
  amount_poisha: 0,
  credit: 0,
  customer: null,
  audio_path: null,
  ...r,
});

const day = buildHistory([
  // নগদ, one line, with a clip
  raw({ table: 'sales', id: 's1', title: 'চাল', quantity: 2, unit: 'kg', amount_poisha: 12000, at: at(11), audio_path: 'file:///c/s1.wav' }),
  // two lines in one basket, on credit to সাজু; its own baki ledger row is not a separate row
  raw({ table: 'sales', id: 's2a', basket_id: 'b2', line_no: 1, title: 'চাল', quantity: 1, unit: 'kg', amount_poisha: 6000, credit: 1, customer: 'সাজু', at: at(22, 35) }),
  raw({ table: 'sales', id: 's2b', basket_id: 'b2', line_no: 2, title: 'ডাল', quantity: 1, unit: 'kg', amount_poisha: 14000, credit: 1, customer: 'সাজু', at: at(22, 35) }),
  raw({ table: 'ledger', id: 'l2', kind: 'baki', basket_id: 'b2', title: 'সাজু', amount_poisha: 20000, at: at(22, 35) }),
  // fixed: the latest version counts
  raw({ table: 'sales', id: 's3', title: 'তেল', quantity: 1, unit: 'litre', amount_poisha: 20000, at: at(9, 5) }),
  raw({ table: 'sales', id: 's3b', corrects_id: 's3', title: 'তেল', quantity: 1, unit: 'litre', amount_poisha: 19000, at: at(9, 5) }),
  // undone: not on the list
  raw({ table: 'sales', id: 's4', title: 'চিনি', amount_poisha: 5000, at: at(12) }),
  raw({ table: 'sales', id: 's4v', corrects_id: 's4', voided: 1, title: 'চিনি', amount_poisha: 5000, at: at(12) }),
  // not sales
  raw({ table: 'purchases', id: 'p1', title: 'আলু', amount_poisha: 50000, at: at(10) }),
  raw({ table: 'ledger', id: 'j1', kind: 'joma', title: 'রহিম', amount_poisha: 30000, at: at(10) }),
  raw({ table: 'expenses', id: 'e1', title: 'ভাড়া', amount_poisha: 20000, at: at(10) }),
]);

describe('soldRows', () => {
  it('keeps live sales (one row per basket) and জমা, newest first', () => {
    expect(soldRows(day).map((r) => r.id)).toEqual(['b2', 's1', 'j1', 's3']);
  });
  it('keeps the clip the sale was said with', () => {
    expect(soldRows(day).find((r) => r.id === 's1')!.audio_path).toBe('file:///c/s1.wav');
  });
  it('empty day', () => {
    expect(soldRows([])).toEqual([]);
  });
});

describe('soldTotal / soldOnCredit', () => {
  it('sums the latest versions and জমা; credit part separately', () => {
    const rows = soldRows(day);
    expect(soldTotal(rows)).toBe(12000 + 20000 + 19000 + 30000);
    expect(soldOnCredit(rows)).toBe(20000);
  });
});

describe('soldLine', () => {
  const rows = soldRows(day);
  it('one line: quantity and time', () => {
    const l = soldLine(rows.find((r) => r.id === 's1')!);
    expect(l.title).toBe('চাল');
    expect(l.detail).toBe('২ কেজি · সকাল ১১:০০');
    expect(l.badge).toBeNull();
    expect(l.words).toBe('বিক্রি: চাল ২ কেজি, ১২০ টাকা। সকাল ১১টায়।');
  });
  it('basket on credit: item count, customer, time, বাকি tag', () => {
    const l = soldLine(rows.find((r) => r.id === 'b2')!);
    expect(l.title).toBe('চাল, ডাল');
    expect(l.detail).toBe('২টি জিনিস · সাজু · রাত ১০:৩৫');
    expect(l.badge).toBe('বাকি');
    expect(l.words).toBe('বিক্রি: চাল, ডাল, সাজু, বাকিতে, ২০০ টাকা। রাত ১০টা ৩৫ মিনিটে।');
  });
  it('without a quantity: only the time', () => {
    const [i] = soldRows(buildHistory([raw({ table: 'sales', id: 'x', title: 'নগদ বিক্রি', amount_poisha: 50000, at: at(9, 5) })]));
    expect(soldLine(i!).detail).toBe('সকাল ৯:০৫');
  });
});

describe('soldDayWords', () => {
  it('count, total and the credit part', () => {
    expect(soldDayWords(soldRows(day), 'আজ')).toBe(
      'আজ ৩টি বিক্রি আর ১টি জমা, মোট ৮১০ টাকা। এর মধ্যে বাকিতে ২০০ টাকা, বাকি জমা থেকে ৩০০ টাকা। কোনো সারিতে চাপলে শুনবেন, প্লে চাপলে যেভাবে বলেছিলেন সেটা শুনবেন।',
    );
  });
  it('no credit: no credit sentence', () => {
    expect(soldDayWords(soldRows(day).filter((r) => !r.credit), 'আজ')).not.toContain('বাকিতে');
  });
  it('nothing sold', () => {
    expect(soldDayWords([], 'আজ')).toBe('আজ কোনো বিক্রি হয়নি।');
  });
});

describe('আজ বিক্রি set by hand (sales_adjust)', () => {
  const withSet = buildHistory([
    raw({ table: 'sales', id: 's1', title: 'চাল', quantity: 2, unit: 'kg', amount_poisha: 12000, at: at(11) }),
    // 120 shown, set to 620: +500
    raw({ table: 'adjustments', id: 'a1', kind: 'sales', title: 'আজ বিক্রি', from_poisha: 12000, amount_poisha: 50000, at: at(18) }),
    // cash set by hand: not a sale
    raw({ table: 'adjustments', id: 'a2', kind: 'cash', title: 'হাতে ক্যাশ', from_poisha: 100000, amount_poisha: -5000, at: at(19) }),
    // set, then মুছুন: not counted
    raw({ table: 'adjustments', id: 'a3', kind: 'sales', title: 'আজ বিক্রি', from_poisha: 62000, amount_poisha: 1000, at: at(20) }),
    raw({ table: 'adjustments', id: 'a3v', corrects_id: 'a3', voided: 1, kind: 'sales', title: 'আজ বিক্রি', from_poisha: 62000, amount_poisha: 1000, at: at(20) }),
  ]);
  const rows = soldRows(withSet);

  it('is listed with the sales and counts in the total, so it matches the home tile', () => {
    expect(rows.map((r) => r.id)).toEqual(['a1', 's1']);
    expect(soldTotal(rows)).toBe(62000);
  });

  it('row: old → new, the time, the difference', () => {
    expect(soldLine(rows[0]!)).toEqual({
      title: 'আজ বিক্রি ঠিক করা',
      detail: '৳ ১২০ → ৳ ৬২০ · সন্ধ্যা ৬:০০',
      amount: '+ ৳ ৫০০',
      badge: null,
      words: 'আজ বিক্রি ঠিক করা: ১২০ টাকা থেকে ৬২০ টাকা। সন্ধ্যা ৬টায়।',
    });
  });

  it('🔊 counts only real sales and says a hand-set amount is in the total', () => {
    expect(soldDayWords(rows, 'আজ')).toBe(
      'আজ ১টি বিক্রি, মোট ৬২০ টাকা। হাতে ঠিক করা টাকাও এর মধ্যে আছে। কোনো সারিতে চাপলে শুনবেন, প্লে চাপলে যেভাবে বলেছিলেন সেটা শুনবেন।',
    );
  });
});

describe('জমা on the বিক্রি list (it counts in আজ বিক্রি)', () => {
  it('row: who, time, জমা tag, full amount', () => {
    const j = soldRows(day).find((r) => r.id === 'j1')!;
    expect(soldLine(j, jomaCounted(soldRows(day)).get('j1'))).toEqual({
      title: 'রহিম',
      detail: 'বাকি জমা দিল · সকাল ১০:০০',
      amount: '৳ ৩০০',
      badge: 'জমা',
      words: 'রহিম বাকি জমা দিল ৩০০ টাকা। সকাল ১০টায়।',
    });
  });

  // সাজু bought ৳২০০ on credit at 22:35, then paid ৳৫০০ at 23:00: ৳২০০ of it is that sale (already in the total)
  const paidBack = soldRows(
    buildHistory([
      raw({ table: 'sales', id: 's1', title: 'চাল', amount_poisha: 20000, credit: 1, customer: 'সাজু', at: at(22, 35) }),
      raw({ table: 'ledger', id: 'l1', kind: 'baki', sale_id: 's1', title: 'সাজু', amount_poisha: 20000, at: at(22, 35) }),
      raw({ table: 'ledger', id: 'j1', kind: 'joma', title: 'সাজু', amount_poisha: 50000, at: at(23) }),
    ]),
  );

  it('a credit sale paid back the same day is not counted twice', () => {
    expect(jomaCounted(paidBack).get('j1')).toBe(30000);
    expect(soldTotal(paidBack)).toBe(50000);
  });

  it('that row shows the part counted, and says why', () => {
    const j = paidBack.find((r) => r.id === 'j1')!;
    expect(soldLine(j, jomaCounted(paidBack).get('j1'))).toMatchObject({
      detail: 'জমা ৳ ৫০০, বাকিতে বিক্রির ৳ ২০০ আগেই ধরা · রাত ১১:০০',
      amount: '৳ ৩০০',
      words: 'সাজু বাকি জমা দিল ৫০০ টাকা, এর মধ্যে ২০০ টাকা আজকের বাকিতে বিক্রির, আগেই ধরা। রাত ১১টায়।',
    });
  });

  it('two জমা: the earlier one pays the credit sale first', () => {
    const rows = soldRows(
      buildHistory([
        raw({ table: 'sales', id: 's1', title: 'চাল', amount_poisha: 20000, credit: 1, customer: 'সাজু', at: at(9) }),
        raw({ table: 'ledger', id: 'j1', kind: 'joma', title: 'সাজু', amount_poisha: 15000, at: at(10) }),
        raw({ table: 'ledger', id: 'j2', kind: 'joma', title: 'সাজু', amount_poisha: 15000, at: at(11) }),
      ]),
    );
    const c = jomaCounted(rows);
    expect([c.get('j1'), c.get('j2')]).toEqual([0, 10000]);
    expect(soldTotal(rows)).toBe(30000);
  });
});
