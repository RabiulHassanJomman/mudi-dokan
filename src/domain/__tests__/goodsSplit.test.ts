import { splitItems, splitLine, splitWarning, splitWords } from '../goodsSplit';

const ITEMS = [
  { product: 'ময়দা', quantity: 1, unit: 'kg', unitPrice: null, total: 90 },
  { product: 'আচার', quantity: 2, unit: 'piece', unitPrice: 10, total: 20 },
  { product: 'লবণ', quantity: 0.5, unit: 'kg', unitPrice: null, total: null },
  { product: 'নুডুলস', quantity: null, unit: null, unitPrice: null, total: null },
  { product: 'ডিম', quantity: 6, unit: null, unitPrice: 12, total: null },
];

describe('splitItems', () => {
  it('reads the stored list', () => {
    expect(splitItems(JSON.stringify(ITEMS))).toEqual(ITEMS);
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
  it('product · quantity · price, leaving out what was not said', () => {
    expect(ITEMS.map((i) => splitLine(i as never))).toEqual([
      'ময়দা · ১ কেজি · ৳ ৯০',
      'আচার · ২ পিস · ৳ ২০',
      'লবণ · ½ কেজি',
      'নুডুলস',
      'ডিম · ৬ · ৳ ১২ করে',
    ]);
  });
  it('read aloud', () => {
    expect(splitWords(ITEMS as never)).toBe('ময়দা ১ কেজি ৯০ টাকা, আচার ২ পিস ২০ টাকা, লবণ আধা কেজি, নুডুলস, ডিম ৬ ১২ টাকা করে');
  });
});
