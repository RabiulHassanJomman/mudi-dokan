import { bakiEachAmounts, bakiGoodsFromSaid } from '../reparse';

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

describe('bakiEachAmounts: a বাকি once saved as count × price', () => {
  it('the amount said and what count × price made of it', () => {
    expect(bakiEachAmounts('মাইদুল দুইটা আচার ১০ টাকা করে বাকি')).toEqual({ said: 10, multiplied: 20 });
    expect(bakiEachAmounts('মাইদুল ১০ টাকার দুইটা আচার বাকি')).toEqual({ said: 10, multiplied: 20 });
    expect(bakiEachAmounts('সাজু বাকি ২ কেজি আটা ৫৫ টাকা করে')).toEqual({ said: 55, multiplied: 110 });
  });
  it('null when nothing was multiplied', () => {
    expect(bakiEachAmounts('মাইদুল দুইটা আচার ১০ টাকা বাকি')).toBeNull();
    expect(bakiEachAmounts('মাইদুল বাকি আচার ১০ টাকা করে')).toBeNull();
    expect(bakiEachAmounts('মাইদুল বাকি একটা আচার ১০ টাকা করে')).toBeNull();
    expect(bakiEachAmounts('সাজু বাকি ২ কেজি আটা, ৩ টা আচার ১০ টাকা করে')).toBeNull();
    expect(bakiEachAmounts('নগদ বিক্রি দুইটা আচার ১০ টাকা করে')).toBeNull();
    expect(bakiEachAmounts('')).toBeNull();
  });
});
