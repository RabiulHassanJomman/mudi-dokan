import { UNIT_CHOICES, inputToItem, itemToInput, stepInput } from '../dayReview';
import { splitItems, splitLine, splitStage, splitWords, STAGE_WORDS } from '../goodsSplit';

const ITEMS = [
  { product: 'ময়দা', quantity: 1, unit: 'kg', unitPrice: null, total: 90 },
  { product: 'আচার', quantity: 2, unit: 'piece', unitPrice: 10, total: 20 },
  { product: 'লবণ', quantity: 0.5, unit: 'kg', unitPrice: null, total: null },
  { product: 'নুডুলস', quantity: null, unit: null, unitPrice: null, total: null },
  { product: 'ডিম', quantity: 6, unit: null, unitPrice: 12, total: null },
];

describe('splitItems', () => {
  it('reads the stored list; a price per product is never kept (Dec 21: only the total is said)', () => {
    expect(splitItems(JSON.stringify(ITEMS))).toEqual(ITEMS.map((i) => ({ ...i, unitPrice: null, total: null })));
  });
  it('nothing to show: null, empty, not JSON, not a list, no product names', () => {
    expect(splitItems(null)).toBeNull();
    expect(splitItems('[]')).toBeNull();
    expect(splitItems('{oops')).toBeNull();
    expect(splitItems('{"items":[]}')).toBeNull();
    expect(splitItems('[{"product":" "}]')).toBeNull();
  });
  it('bad values become "not said"', () => {
    expect(splitItems('[{"product":"চাল","quantity":-1,"unit":"jar","total":"x"}]')).toEqual([
      { product: 'চাল', quantity: null, unit: null, unitPrice: null, total: null },
    ]);
  });
});

describe('one line per product', () => {
  it('product | quantity, leaving out what was not said; never a price', () => {
    expect(ITEMS.map((i) => splitLine(i as never))).toEqual(['ময়দা | ১ কেজি', 'আচার | ২ পিস', 'লবণ | ০.৫ কেজি', 'নুডুলস', 'ডিম | ৬']);
  });
  it('read aloud, never a price', () => {
    expect(splitWords(ITEMS as never)).toBe('ময়দা ১ কেজি, আচার ২ পিস, লবণ আধা কেজি, নুডুলস, ডিম ৬');
  });
});

describe('splitStage (the ring on a বাকি’s icon)', () => {
  const SINCE = 1000;
  const e = (over: Partial<Parameters<typeof splitStage>[0]> = {}) => ({ id: 'l1', kind: 'baki', note: 'এক কেজি ময়দা', split_state: null, at: 2000, ...over });
  const o = (sending: string[] = []) => ({ since: SINCE, sending: new Set(sending) });
  it('no split yet: waiting, or sending while it is with Gemini', () => {
    expect(splitStage(e(), o())).toBe('waiting');
    expect(splitStage(e(), o(['l1']))).toBe('sending');
  });
  it('after Gemini: review, approved, rejected, failed', () => {
    expect(splitStage(e({ split_state: 'review' }), o())).toBe('review');
    expect(splitStage(e({ split_state: 'ok' }), o())).toBe('approved');
    expect(splitStage(e({ split_state: 'no' }), o())).toBe('rejected');
    expect(splitStage(e({ split_state: 'empty' }), o())).toBe('failed');
  });
  it('no ring: not a বাকি, no goods, or saved before Gemini was on and never split', () => {
    expect(splitStage(e({ kind: 'joma' }), o())).toBeNull();
    expect(splitStage(e({ note: null }), o())).toBeNull();
    expect(splitStage(e({ note: '  ' }), o())).toBeNull();
    expect(splitStage(e({ at: 500 }), o())).toBeNull();
    expect(splitStage(e({ at: 500, split_state: 'ok' }), o())).toBe('approved');
  });
  it('নগদ বিক্রি, মাল কেনা, খরচ (no যাচাই): sending, then done; no ring before, without a list, or with an empty one (no goods named)', () => {
    for (const kind of ['sale', 'purchase', 'expense']) {
      expect(splitStage(e({ kind, note: null }), o())).toBeNull();
      expect(splitStage(e({ kind, note: null }), o(['l1']))).toBe('sending');
      expect(splitStage(e({ kind, split_state: 'review' }), o())).toBe('done');
      expect(splitStage(e({ kind, split_state: 'empty' }), o())).toBeNull();
    }
    expect(splitStage(e({ kind: 'owner_withdrawal' }), o(['l1']))).toBeNull();
  });
  it('every stage has words for 🔊', () => {
    for (const s of ['waiting', 'sending', 'review', 'approved', 'rejected', 'failed', 'done'] as const) expect(STAGE_WORDS[s]).toBeTruthy();
  });
});


it('বক্স (Dec 26): kept from the saved list, shown, read, and a choice on ✏️ with a step of 1', () => {
  const [i] = splitItems(JSON.stringify([{ product: 'ফোনডালো ছোট', quantity: 2, unit: 'box' }]))!;
  expect([splitLine(i!), splitWords([i!])]).toEqual(['ফোনডালো ছোট | ২ বক্স', 'ফোনডালো ছোট ২ বক্স']);
  expect(UNIT_CHOICES.at(-1)).toEqual({ unit: 'box', label: 'বক্স' });
  expect(inputToItem(stepInput(itemToInput(i!), 1))).toMatchObject({ quantity: 3, unit: 'box' });
});
