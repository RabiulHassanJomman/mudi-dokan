import { bakiGoodsFromSaid, eachAmounts } from '../reparse';

describe('bakiGoodsFromSaid: an old বাকি sentence read again for its goods', () => {
  it('returns the goods as one text, quantities kept', () => {
    expect(bakiGoodsFromSaid('সাজু বাকি ২ কেজি আটা আর ৫ কেজি চাল ৩১০ টাকা')).toBe('২ কেজি আটা, ৫ কেজি চাল');
  });
  it('null when the বাকি had no goods', () => {
    expect(bakiGoodsFromSaid('সাজু বাকি ১০০ টাকা')).toBeNull();
  });
  it('null for anything that is not a বাকি', () => {
    expect(bakiGoodsFromSaid('নগদ বিক্রি আদা ১০০ টাকা')).toBeNull();
    expect(bakiGoodsFromSaid('সাজু জমা ৫০০ টাকা')).toBeNull();
    expect(bakiGoodsFromSaid('')).toBeNull();
  });
});

describe('eachAmounts: an entry once saved as count × price', () => {
  it('the kind, the amount said and what count × price made of it', () => {
    expect(eachAmounts('মাইদুল দুইটা আচার ১০ টাকা করে বাকি')).toEqual({ kind: 'baki', said: 10, multiplied: 20 });
    expect(eachAmounts('মাইদুল ১০ টাকার দুইটা আচার বাকি')).toEqual({ kind: 'baki', said: 10, multiplied: 20 });
    expect(eachAmounts('সাজু বাকি ২ কেজি আটা ৫৫ টাকা করে')).toEqual({ kind: 'baki', said: 55, multiplied: 110 });
    expect(eachAmounts('নগদ বিক্রি দুইটা আচার ১০ টাকা করে')).toEqual({ kind: 'cash_sale', said: 10, multiplied: 20 });
    expect(eachAmounts('৫ কেজি চাল ৬০ টাকা করে কেনা হয়েছে')).toEqual({ kind: 'purchase', said: 60, multiplied: 300 });
  });
  it('null when nothing was multiplied', () => {
    expect(eachAmounts('মাইদুল দুইটা আচার ১০ টাকা বাকি')).toBeNull();
    expect(eachAmounts('মাইদুল বাকি আচার ১০ টাকা করে')).toBeNull();
    expect(eachAmounts('মাইদুল বাকি একটা আচার ১০ টাকা করে')).toBeNull();
    expect(eachAmounts('সাজু বাকি ২ কেজি আটা, ৩ টা আচার ১০ টাকা করে')).toBeNull();
    expect(eachAmounts('৫০০ টাকার ৫ কেজি চাল কেনা হয়েছে')).toBeNull();
    expect(eachAmounts('সাজু জমা ১০০ টাকা')).toBeNull();
    expect(eachAmounts('')).toBeNull();
  });
});
