import { completeGoods, goodsItemName, goodsNames } from '../goodsNames';

describe('goodsNames: the product names in a goods text, quantities left out', () => {
  it('drops a number and its unit before the name', () => {
    expect(goodsNames('২ কেজি আটা, ৫ কেজি চাল')).toEqual(['আটা', 'চাল']);
    expect(goodsNames('এক লিটার কুক, ১ প্যাকেট মরিচের গুড়া')).toEqual(['কুক', 'মরিচের গুড়া']);
  });
  it('drops counted pieces (একটা, দুইটা) and keeps names of more than one word', () => {
    expect(goodsNames('একটা চিকেন নাগেট, একটা চিকেন বল, দুইটা লেইস চিপস, একটা ব্রেড')).toEqual([
      'চিকেন নাগেট',
      'চিকেন বল',
      'লেইস চিপস',
      'ব্রেড',
    ]);
  });
  it('drops a quantity said after the name', () => {
    expect(goodsNames('আটা ২ কেজি')).toEqual(['আটা']);
  });
  it('a name with no quantity stays as it is; repeats are kept once', () => {
    expect(goodsNames('তেল, আটা, তেল')).toEqual(['তেল', 'আটা']);
  });
  it('nothing for an empty text or a bare number', () => {
    expect(goodsNames('')).toEqual([]);
    expect(goodsNames('৫ কেজি')).toEqual([]);
  });
});

describe('completeGoods: learned names that finish the item being typed', () => {
  const learned = ['চিনি', 'চিকেন নাগেট', 'চাল', 'আটা', 'মরিচের গুড়া'];
  it('keeps what came before and the quantity, finishes the name; names that start with it first', () => {
    expect(completeGoods('২ কেজি আটা, ১ কেজি চি', learned)).toEqual(['২ কেজি আটা, ১ কেজি চিনি', '২ কেজি আটা, ১ কেজি চিকেন নাগেট']);
    expect(completeGoods('গুড়া', learned)).toEqual(['মরিচের গুড়া']);
  });
  it('nothing while only a number or unit is typed, or the name is already whole', () => {
    expect(completeGoods('২ কেজি ', learned)).toEqual([]);
    expect(completeGoods('২ কেজি চাল', learned)).toEqual([]);
    expect(completeGoods('', learned)).toEqual([]);
  });
  it('the item name alone, for the chip label', () => {
    expect(goodsItemName('২ কেজি আটা, ১ কেজি চিনি')).toBe('চিনি');
  });
});
