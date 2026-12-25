import { allSent, dayCustomers, dayText, inputLine, inputToItem, itemToInput, messagePreview, needsCheck, rowItems, stepInput, toCheck, type DayLedgerRow } from '../dayReview';

const at = (h: number, m: number) => new Date(2026, 11, 18, h, m).getTime();
const ITEMS = [
  { product: 'ময়দা', quantity: 1, unit: 'kg' as const, unitPrice: null, total: 90 },
  { product: 'কোক', quantity: 1, unit: 'piece' as const, unitPrice: null, total: 90 },
];
const row = (o: Partial<DayLedgerRow>): DayLedgerRow => ({
  id: 'l1', party_id: 'c1', name: 'সাজু', phone: '01711223344', kind: 'baki', amount_poisha: 18000,
  note: 'এক কেজি ময়দা, একটা কোক', products: null, at: at(10, 35), split_id: null, items_json: null, review: null, audio_path: null, ...o,
});

describe('dayCustomers', () => {
  it('groups by customer in the order they first came, entries by time', () => {
    const rows = [
      row({ id: 'b', party_id: 'c2', name: 'করিম', at: at(9, 0) }),
      row({ id: 'c', at: at(16, 10) }),
      row({ id: 'a', at: at(10, 35) }),
      row({ id: 'd', party_id: 'c2', name: 'করিম', kind: 'joma', note: null, at: at(12, 0) }),
    ];
    const cs = dayCustomers(rows);
    expect(cs.map((c) => [c.name, c.entries.map((e) => e.id)])).toEqual([
      ['করিম', ['b', 'd']],
      ['সাজু', ['a', 'c']],
    ]);
  });
});

describe('what needs a check', () => {
  it('only a বাকি with goods not yet checked', () => {
    expect(needsCheck(row({}))).toBe(true);
    expect(needsCheck(row({ review: 'ok' }))).toBe(false);
    expect(needsCheck(row({ review: 'no' }))).toBe(false);
    expect(needsCheck(row({ note: '  ' }))).toBe(false);
    expect(needsCheck(row({ kind: 'joma', note: null }))).toBe(false);
    expect(needsCheck(row({ products: 'চাল, ডাল' }))).toBe(false);
    expect(toCheck({ id: 'c1', name: 'সাজু', phone: null, entries: [row({}), row({ id: 'x', review: 'ok' })] })).toBe(1);
  });
  it('rowItems: Gemini’s list unless "লেখাই থাক"', () => {
    // an old list's prices are dropped (Dec 21: only the total is said)
    expect(rowItems(row({ items_json: JSON.stringify(ITEMS) }))).toEqual(ITEMS.map((i) => ({ ...i, total: null })));
    expect(rowItems(row({ items_json: JSON.stringify(ITEMS), review: 'no' }))).toBeNull();
    expect(rowItems(row({}))).toBeNull();
  });
  it('allSent: every entry was in a sent message', () => {
    const c = { id: 'c1', name: 'সাজু', phone: null, entries: [row({ id: 'a' }), row({ id: 'b' })] };
    expect(allSent(c, new Set(['a']))).toBe(false);
    expect(allSent(c, new Set(['a', 'b']))).toBe(true);
  });
});

describe('dayText', () => {
  it('each বাকি with its time and products, each জমা with its time, then the total; blank lines between', () => {
    const entries = [
      row({ id: 'a', at: at(16, 10), amount_poisha: 5000, note: 'চাল', review: null }),
      row({ id: 'b', items_json: JSON.stringify(ITEMS), review: 'ok' }),
      row({ id: 'c', kind: 'joma', note: null, amount_poisha: 10000, at: at(13, 0) }),
      row({ id: 'd', at: at(17, 0), amount_poisha: 2000, note: null }),
    ];
    expect(dayText(entries, 120000, 'আজকের', 'রহিম স্টোর')).toBe(
      [
        'রহিম স্টোর থেকে বলছি। আজকের হিসাব:',
        '',
        'বাকি · সকাল ১০:৩৫ · ১৮০ টাকা',
        '• ময়দা · ১ কেজি',
        '• কোক · ১ পিস',
        '',
        'জমা · দুপুর ১:০০ · ১০০ টাকা',
        '',
        'বাকি · বিকাল ৪:১০ · ৫০ টাকা',
        '• চাল',
        '',
        'বাকি · বিকাল ৫:০০ · ২০ টাকা',
        '',
        '*আজকের মোট বাকি নেওয়া: ২৫০ টাকা*',
        '*আজকের মোট জমা দেওয়া: ১০০ টাকা*',
        '',
        '*সব মিলিয়ে এখন মোট বাকি আছে: ১,২০০ টাকা*',
        '',
        'ধন্যবাদ।',
      ].join('\n'),
    );
  });
  it('a list not checked, or "লেখাই থাক", shows the goods as said; nothing owed / paid ahead', () => {
    const e = [row({ items_json: JSON.stringify(ITEMS), review: 'no' })];
    expect(dayText(e, 0, '১৭ ডিসে এর', null)).toBe(
      'দোকান থেকে বলছি। ১৭ ডিসে এর হিসাব:\n\nবাকি · সকাল ১০:৩৫ · ১৮০ টাকা\n• এক কেজি ময়দা, একটা কোক\n\n*১৭ ডিসে এর মোট বাকি নেওয়া: ১৮০ টাকা*\n\n*এখন কোনো বাকি নেই*\n\nধন্যবাদ।',
    );
    expect(dayText([row({ note: null, products: 'চাল, ডাল' })], 100, 'আজকের', null)).toContain('বাকি · সকাল ১০:৩৫ · ১৮০ টাকা\n• চাল, ডাল');
    const paid = dayText([row({ kind: 'joma', note: null })], -5000, 'আজকের', 'দোকান');
    expect(paid).toMatch(/\*আজকের মোট জমা দেওয়া: ১৮০ টাকা\*\n\n\*এখন কোনো বাকি নেই, অগ্রিম আছে: ৫০ টাকা\*\n\nধন্যবাদ।$/);
    expect(paid).not.toContain('মোট বাকি নেওয়া');
  });
  it('the preview in the app has no * marks', () => {
    expect(messagePreview('ক\n*মোট বাকি: ৫ টাকা*\n\n*এখন: ৭ টাকা*')).toBe('ক\nমোট বাকি: ৫ টাকা\n\nএখন: ৭ টাকা');
  });
});

describe('✏️ a product (Dec 21: name, quantity, unit; no price per product)', () => {
  it('round trip through the boxes; an old price is dropped', () => {
    const v = itemToInput({ product: 'চাল', quantity: 2.5, unit: 'kg', unitPrice: 60, total: 150 });
    expect(v).toEqual({ product: 'চাল', quantity: '২.৫', unit: 'kg' });
    expect(inputToItem(v)).toEqual({ product: 'চাল', quantity: 2.5, unit: 'kg', unitPrice: null, total: null });
  });
  it('spaces tidied; empty quantity = not said, and then no unit', () => {
    expect(inputToItem({ product: ' পোলাওর  চাল ', quantity: '2', unit: 'kg' })).toEqual({
      product: 'পোলাওর চাল', quantity: 2, unit: 'kg', unitPrice: null, total: null,
    });
    expect(inputToItem({ product: 'নুডুলস', quantity: '', unit: 'piece' })).toEqual({
      product: 'নুডুলস', quantity: null, unit: null, unitPrice: null, total: null,
    });
  });
  it('says what is wrong', () => {
    expect(inputToItem({ product: ' ', quantity: '', unit: null })).toBe('name');
    expect(inputToItem({ product: 'চাল', quantity: 'দুই', unit: 'kg' })).toBe('quantity');
    expect(inputToItem({ product: 'চাল', quantity: '0', unit: 'kg' })).toBe('quantity');
  });
});

describe('✏️ a product as a line, and its − / + (Dec 25)', () => {
  it('closed line: name, quantity with unit, price', () => {
    expect(inputLine({ product: 'পোলার চাল', quantity: '১.৫', unit: 'kg', price: '240' })).toEqual({ title: 'পোলার চাল', detail: '১.৫ কেজি', price: '৳ ২৪০', problem: null });
    expect(inputLine({ product: 'লবণ', quantity: '', unit: 'kg' })).toEqual({ title: 'লবণ', detail: '', price: '—', problem: null });
    expect(inputLine({ product: 'কলা', quantity: '2', unit: null }).detail).toBe('২');
  });
  it('a closed line still shows what is wrong', () => {
    expect(inputLine({ product: '', quantity: '', unit: null })).toMatchObject({ title: 'নতুন জিনিস', problem: 'নাম নেই' });
    expect(inputLine({ product: 'চাল', quantity: '0', unit: 'kg' }).problem).toBe('পরিমাণ ঠিক করুন');
    expect(inputLine({ product: 'চাল', quantity: '1', unit: 'kg', price: 'x' }).problem).toBe('দাম ঠিক করুন');
  });
  it('− / + move by the step of the unit and never reach 0', () => {
    const v = { product: 'চাল', quantity: '১.৫', unit: 'kg' as const, price: '240' };
    expect(stepInput(v, 1)).toEqual({ ...v, quantity: '২' });
    expect(stepInput(v, -1).quantity).toBe('১');
    expect(stepInput({ ...v, quantity: '০.৫' }, -1).quantity).toBe('০.৫');
    expect(stepInput({ product: 'কলা', quantity: '', unit: null }, 1).quantity).toBe('১');
    expect(stepInput({ product: 'কলা', quantity: '', unit: null }, -1).quantity).toBe('');
    expect(stepInput({ product: 'কলা', quantity: '১', unit: 'piece' }, -1).quantity).toBe('১');
  });
});
