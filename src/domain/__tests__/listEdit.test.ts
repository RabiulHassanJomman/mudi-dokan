import type { SplitItem } from '../../gemini/split';
import { UNIT_CHOICES, unitChoicesFor } from '../dayReview';
import { readItemRows, rowsProblemWords, sameItems } from '../listEdit';

const item = (product: string, quantity: number | null, unit: SplitItem['unit']): SplitItem => ({ product, quantity, unit, unitPrice: null, total: null });

describe('readItemRows', () => {
  it('reads name, quantity and unit; skips blank rows', () => {
    expect(
      readItemRows([
        { product: ' ময়দা ', quantity: '১', unit: 'kg' },
        { product: '', quantity: '', unit: null },
        { product: 'কোক', quantity: '', unit: 'piece' },
      ]),
    ).toEqual({ items: [item('ময়দা', 1, 'kg'), item('কোক', null, null)] });
  });
  it('a row with no name or a bad quantity says which row', () => {
    const noName = readItemRows([{ product: 'ডিম', quantity: '১৫', unit: 'piece' }, { product: '', quantity: '২', unit: null }]);
    expect(noName).toEqual({ row: 1, problem: 'name' });
    expect(rowsProblemWords(noName as never)).toBe('২ নম্বর জিনিস: নাম লিখুন।');
    expect(readItemRows([{ product: 'ডিম', quantity: 'অনেক', unit: null }])).toEqual({ row: 0, problem: 'quantity' });
  });
  it('nothing left = empty', () => {
    const r = readItemRows([{ product: ' ', quantity: '', unit: null }]);
    expect(r).toEqual({ problem: 'empty' });
    expect(rowsProblemWords(r as never)).toBe('অন্তত একটা জিনিস লিখুন।');
  });
});

describe('sameItems', () => {
  it('compares name, quantity, unit and order; prices ignored', () => {
    const a = [item('ডিম', 15, 'piece'), item('চাল', 2, 'kg')];
    expect(sameItems(a, [{ ...item('ডিম', 15, 'piece'), total: 200 }, item('চাল', 2, 'kg')])).toBe(true);
    expect(sameItems(a, [item('ডিম', 16, 'piece'), item('চাল', 2, 'kg')])).toBe(false);
    expect(sameItems(a, [item('চাল', 2, 'kg'), item('ডিম', 15, 'piece')])).toBe(false);
    expect(sameItems(a, [item('ডিম', 15, 'piece')])).toBe(false);
  });
});

describe('unitChoicesFor', () => {
  it('the selected unit first, the others in their usual order', () => {
    const units = unitChoicesFor('packet').map((u) => u.unit);
    expect(units).toEqual(['packet', ...UNIT_CHOICES.map((u) => u.unit).filter((u) => u !== 'packet')]);
  });
  it('none selected = the usual order', () => {
    expect(unitChoicesFor(null)).toEqual(UNIT_CHOICES);
  });
});
