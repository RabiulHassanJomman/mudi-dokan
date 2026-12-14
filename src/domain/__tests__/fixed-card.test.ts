/** Android parsing on the screens: what the confirm card, lists and মাল show. */
import { parseFixed } from '../../parser/fixed';
import { entryFromFixed, entryReadback, fixedAsParsed, setEntryNote } from '../entry';
import { recentLine, type RecentEntry } from '../recent';
import { stockQtyText, type StockView } from '../stock';

const draft = (said: string) => entryFromFixed(parseFixed(said), { products: new Map(), knownCustomers: [] })!;

describe('the voice log keeps the Android parse', () => {
  it.each([
    ['সাজু বাকি নিয়েছে চাল ১০০ টাকা', { intent: 'baki', customer: 'সাজু', amount: 100, note: 'চাল' }],
    ['নগদ বিক্রি চাল, ডাল ১০০ টাকা', { intent: 'sale', amount: 100, note: 'চাল, ডাল' }],
    ['নগদ বিক্রি ১০০ টাকা', { intent: 'sale', amount: 100 }],
    ['১০০০ টাকার আলু কেনা হয়েছে', { intent: 'purchase', note: 'আলু', amount: 1000 }],
    ['সাজু ৫০ টাকা জমা দিয়েছে', { intent: 'joma', customer: 'সাজু', amount: 50 }],
    ['সাজু বাকি ১০০ টাকা', { intent: 'baki', customer: 'সাজু', amount: 100 }],
    ['চা নাস্তা খরচ ৫০ টাকা', { intent: 'expense', item: 'চা নাস্তা', amount: 50 }],
  ])('%s', (said, expected) => {
    expect(fixedAsParsed(parseFixed(said))).toMatchObject({ ...expected, missing: [], confidence: 'high', raw: said });
  });

  it('an incomplete sentence is unknown', () => {
    expect(fixedAsParsed(parseFixed('নগদ বিক্রি চাল'))).toMatchObject({ intent: 'unknown' });
    expect(fixedAsParsed(parseFixed('কিছু একটা'))).toMatchObject({ intent: 'unknown' });
  });
});

describe('editing the goods', () => {
  it('a নগদ sale may be left without goods; the readback follows', () => {
    const d = draft('নগদ বিক্রি চাল ১০০ টাকা');
    expect(entryReadback(setEntryNote(d, 'চাল, ডাল'))).toBe('নগদ বিক্রি: চাল, ডাল, ১০০ টাকা। ঠিক আছে?');
    expect(setEntryNote(d, '  ')).toMatchObject({ note: null, problems: [] });
    expect(entryReadback(setEntryNote(d, ''))).toBe('নগদ বিক্রি, ১০০ টাকা। ঠিক আছে?');
  });
  it('a বাকি may be left without goods', () => {
    const d = draft('সাজু বাকি নিয়েছে চাল ১০০ টাকা');
    expect(setEntryNote(d, '')).toMatchObject({ note: null });
    expect(setEntryNote(d, '').problems).toEqual(d.problems);
  });
});

describe('lists', () => {
  it('a goods sale says নগদ বিক্রি where the quantity would be', () => {
    const e: RecentEntry = {
      kind: 'sale', id: 'x', title: 'চাল, ডাল', lines: 1, quantity: null, unit: null, amount_poisha: 10000, credit: 0,
      customer: null, audio_path: null, created_at: 0,
    };
    expect(recentLine(e).detail).toBe('নগদ বিক্রি');
  });

  const view = (over: Partial<StockView>): StockView => ({
    id: 'p', name: 'আলু', unit: 'kg', sellPricePoisha: null, costPricePoisha: null, stock: null, known: false, low: false, spentPoisha: 0, ...over,
  });
  it('মাল shows money spent, a quantity, শেষ, or that nothing was bought', () => {
    expect(stockQtyText(view({ spentPoisha: 100000 }))).toBe('খরচ ৳ ১,০০০');
    expect(stockQtyText(view({ stock: 5, known: true, spentPoisha: 100000 }))).toBe('৫ কেজি');
    expect(stockQtyText(view({ stock: 0, known: true }))).toBe('শেষ');
    expect(stockQtyText(view({}))).toBe('কেনা লেখা নেই');
  });
});

describe('কেনা: goods as one text, like নগদ বিক্রি', () => {
  it('the whole list said is the note; no product, no stock', () => {
    const d = draft('২ কেজি আটা, ৫ কেজি চাল কেনা ৬০০ টাকা');
    expect(d).toMatchObject({ kind: 'goods_purchase', note: '২ কেজি আটা, ৫ কেজি চাল', amountPoisha: 60000, purchase: null, problems: [] });
    expect(entryReadback(d)).toBe('কেনা: ২ কেজি আটা, ৫ কেজি চাল, ৬০০ টাকা। ঠিক আছে?');
  });
  it('the goods may not be left empty on the card', () => {
    const d = setEntryNote(draft('১০০০ টাকার আলু কেনা হয়েছে'), ' ');
    expect(d.problems).toEqual(['no_product']);
    expect(entryReadback(d)).toBe('কেনা, ১০০০ টাকা। কী কী মাল?');
  });
});

describe('the goods: one text on the card', () => {
  it('the whole list said is the note, quantities and all', () => {
    const d = entryFromFixed(parseFixed('করিম বাকি নিয়েছে ২ কেজি আটা, ৫ কেজি চাল ৫০০ টাকা'), { products: new Map(), knownCustomers: ['করিম'] })!;
    expect(d).toMatchObject({ kind: 'baki', customerName: 'করিম', note: '২ কেজি আটা, ৫ কেজি চাল', amountPoisha: 50000 });
    expect(entryReadback(d)).toContain('২ কেজি আটা, ৫ কেজি চাল');
  });
  it('✏️ replaces the whole text, tidied', () => {
    const d = setEntryNote(draft('নগদ বিক্রি চাল ১০০ টাকা'), '  ২ কেজি আটা,   ১ টা সাবান ');
    expect(d.note).toBe('২ কেজি আটা, ১ টা সাবান');
  });
  it('said again in the sheet: Google’s digits become Bangla; stray commas go', () => {
    const d = setEntryNote(draft('নগদ বিক্রি চাল ১০০ টাকা'), '2 কেজি আটা,, 5 কেজি চাল ,');
    expect(d.note).toBe('২ কেজি আটা, ৫ কেজি চাল');
  });
});

describe('খরচ said into 🎤 (Dec 14)', () => {
  it('opens the খরচ card: what for, how much', () => {
    const d = draft('রিকশা ভাড়া দিলাম ৮০ টাকা');
    expect(d).toMatchObject({ kind: 'expense', item: 'রিকশা ভাড়া', amountPoisha: 8000, note: null, customerName: null, problems: [] });
    expect(entryReadback(d)).toBe('খরচ: রিকশা ভাড়া, ৮০ টাকা। ঠিক আছে?');
  });
  it('without what it was for: no card, the app asks', () => {
    expect(entryFromFixed(parseFixed('খরচ ২০০ টাকা'), { products: new Map(), knownCustomers: [] })).toBeNull();
  });
});
