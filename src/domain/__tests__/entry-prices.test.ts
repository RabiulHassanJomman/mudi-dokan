import { parseFixed } from '../../parser/fixed';
import { entryFromFixed, entryReadback, priceMismatch, setEntryAmount, setEntryNote, withKind } from '../entry';

const draft = (t: string) => entryFromFixed(parseFixed(t, { knownCustomers: ['সাজু'] }), { products: new Map(), knownCustomers: ['সাজু'] })!;

describe('prices per product on the confirm card', () => {
  it('no total said: the sum, marked as added up, and read aloud with each price', () => {
    const e = draft('সাজু বাকি চাল ৬০ টাকা ডাল ৪০ টাকা');
    expect(e).toMatchObject({ amountPoisha: 10000, summed: true, lines: [{ pricePoisha: 6000 }, { pricePoisha: 4000 }], problems: [] });
    expect(entryReadback(e)).toBe('সাজু, ১০০ টাকা বাকি: চাল ৬০ টাকা, ডাল ৪০ টাকা। দাম যোগ করে মোট ১০০ টাকা। ঠিক আছে?');
  });
  it('a total that does not match the prices is kept and pointed out', () => {
    const e = draft('সাজু বাকি চাল ৬০ টাকা ডাল ৫০ টাকা মোট ১০০ টাকা');
    expect(e.amountPoisha).toBe(10000);
    expect(priceMismatch(e)).toBe(11000);
    expect(entryReadback(e)).toContain('দাম যোগ করলে ১১০ টাকা');
    expect(priceMismatch(draft('সাজু বাকি চাল ৬০ টাকা ডাল ৪০ টাকা মোট ১০০ টাকা'))).toBeNull();
  });
  it('typing the amount drops "added up"; new goods text or জমা drops the prices', () => {
    const e = draft('সাজু বাকি চাল ৬০ টাকা ডাল ৪০ টাকা');
    expect(setEntryAmount(e, 9000)).toMatchObject({ amountPoisha: 9000, summed: false });
    expect(setEntryNote(e, 'চাল').lines).toBeUndefined();
    expect(entryReadback(withKind(e, 'joma'))).not.toContain('যোগ');
  });
  it('one amount: no prices, as before', () => {
    const e = draft('সাজু বাকি চাল, ডাল ১০০ টাকা');
    expect(e.lines).toBeUndefined();
    expect(entryReadback(e)).toBe('সাজু, ১০০ টাকা বাকি: চাল, ডাল। ঠিক আছে?');
  });
});
