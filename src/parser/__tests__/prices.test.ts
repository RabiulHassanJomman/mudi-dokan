/** A price said per product (Dec 23, user asked). Marked "real" = heard in the shop, Dec 21–23. */
import { parseFixed, type FixedContext } from '../fixed';

const nfc = <T>(v: T): T => JSON.parse(JSON.stringify(v).normalize('NFC')) as T;
const ctx: FixedContext = { knownCustomers: ['সাজু', 'সানি', 'ইকবাল'], knownProducts: ['চাল', 'ডাল'] };
type Line = [string, number | null];
const read = (t: string) => {
  const r = parseFixed(t, ctx);
  return { amount: r.amount, summed: !!r.summed, problems: r.problems, goods: r.goods, lines: r.lines?.map((l): Line => [l.goods, l.price]) };
};
const is = (t: string, amount: number, summed: boolean, lines: Line[]) =>
  expect(read(t)).toEqual(nfc({ amount, summed, problems: [], goods: lines.map((l) => l[0]).join(', '), lines }));

describe('real sentences', () => {
  it('a price after each product, then "মোট হইল"', () =>
    is('সাজু বাঁকে নিয়ে এসে, একটা টুথপেস্ট ৫০ টাকা, ১০০ গ্রাম দুধ ৯৫ টাকা, হাফ কেজি চিনি, ৬০ টাকা, মোট হইল, ২০৫ টাকা', 205, false, [
      ['একটা টুথপেস্ট', 50], ['১০০ গ্রাম দুধ', 95], ['হাফ কেজি চিনি', 60]]));
  it('no total said: the prices are added up', () =>
    is('সাজু, মাকে নিয়ে এসে, একটি টুথপেস্ট ৫০ টাকা, একটা দুধ, 95 টাকা, হাফ কেজি চিনি, ৬০ টাকা', 205, true, [
      ['একটি টুথপেস্ট', 50], ['একটা দুধ', 95], ['হাফ কেজি চিনি', 60]]));
  it('"৩০ টাকার মরিচ": a price before its product; "৭০ টাকা মোট"', () =>
    is('সাজু, মাকে নিয়ে এসে, এক প্যাকেট লবণ, ৪০ টাকা, ৩০ টাকার মরিচ, ৭০ টাকা মোট', 70, false, [['এক প্যাকেট লবণ', 40], ['মরিচ', 30]]));
  it('the total is just the last amount', () =>
    is('সানি বাকি নিয়েছে, একটি ডাইভার ১০০ টাকা দুইটা বাটার্বন ৩০ টাকা ১৩০ টাকা', 130, false, [['একটি ডাইভার', 100], ['দুইটা বাটার্বন', 30]]));
  it.each(['সানি ৭০ টাকা বাকি নিয়েছে, একটা রুটি', 'ইকবাল বাকি নিয়েছে এক কেজি ময়দা হাফ কেজি আটা, ১৫০ টাকা', 'ইকবাল, একটি ভিমবার ১৪০ টাকা বাকি'])(
    'one amount is the total, no price per product: %s', (t) => {
      const r = read(t);
      expect([r.lines, r.summed, r.problems]).toEqual([undefined, false, []]);
    });
});

describe('adding up', () => {
  it('two equal prices are not a price and its total', () => is('সাজু বাকি চাল ৫০ টাকা, ডাল ৫০ টাকা', 100, true, [['চাল', 50], ['ডাল', 50]]));
  it('the last price happens to be the sum of the others', () =>
    is('সাজু বাকি চাল ৪০ টাকা ডাল ৬০ টাকা তেল ১০০ টাকা', 200, true, [['চাল', 40], ['ডাল', 60], ['তেল', 100]]));
  it('prices before the products', () => is('সাজু বাকি ৬০ টাকার চাল ৪০ টাকার ডাল', 100, true, [['চাল', 60], ['ডাল', 40]]));
  it('goods before বাকি: the name is not goods', () => is('সাজু চাল ৬০ টাকা ডাল ৪০ টাকা বাকি', 100, true, [['চাল', 60], ['ডাল', 40]]));
  it('নগদ, কেনা and খরচ too', () => {
    is('নগদ বিক্রি চাল ৬০ টাকা ডাল ৪০ টাকা', 100, true, [['চাল', 60], ['ডাল', 40]]);
    is('চাল ৬০০ টাকা ডাল ৪০০ টাকা কেনা', 1000, true, [['চাল', 600], ['ডাল', 400]]);
    is('চা ২০ টাকা নাস্তা ৩০ টাকা খরচ', 50, true, [['চা', 20], ['নাস্তা', 30]]);
  });
  it('"সব মিলিয়ে" is a total, not a product', () =>
    is('সাজু বাকি চাল ৬০ টাকা ডাল ৪০ টাকা সব মিলিয়ে ১০০ টাকা', 100, false, [['চাল', 60], ['ডাল', 40]]));
  it('a total said wins, even when the prices give another sum', () =>
    is('সাজু বাকি চাল ৬০ টাকা ডাল ৫০ টাকা মোট ১০০ টাকা', 100, false, [['চাল', 60], ['ডাল', 50]]));
});

describe('never guessed: still asks for the total', () => {
  it.each([
    ['a last amount that is not the sum', 'সাজু বাকি চাল ৬০ টাকা ডাল ৪০ টাকা ১২০ টাকা'],
    ['a product without a price', 'সাজু বাকি চাল ৬০ টাকা ডাল ৪০ টাকা তেল'],
    ['"টাকা করে" among several', 'সাজু বাকি ২ কেজি চাল ৬০ টাকা করে ডাল ৪০ টাকা'],
    ['two totals', 'সাজু বাকি মোট ৬০ টাকা মোট ৪০ টাকা'],
    ['জমা twice', 'সাজু ৫০ টাকা ৬০ টাকা জমা দিয়েছে'],
  ])('%s', (_n, t) => {
    const r = read(t);
    expect([r.amount, r.summed]).toEqual([undefined, false]);
    expect(r.problems).toContain('two_amounts');
  });
});
