import { bakiGoodsFromSaid } from '../reparse';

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
