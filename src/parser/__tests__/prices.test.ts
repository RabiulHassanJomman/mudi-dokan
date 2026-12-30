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

describe('a product without a price, and the total said: blank price, total as said (Dec 30)', () => {
  it('"মোট" said', () =>
    is('সাজু বাকি ২ কেজি চাল ১২০ টাকা, ১ কেজি ডাল ৪০ টাকা, তেল, মোট ২৫০ টাকা', 250, false, [['২ কেজি চাল', 120], ['১ কেজি ডাল', 40], ['তেল', null]]));
  it('in the middle, with a comma', () =>
    is('সাজু বাকি ২ কেজি চাল ১২০ টাকা, তেল, ১ কেজি ডাল ৪০ টাকা, মোট ২৫০ টাকা', 250, false, [['২ কেজি চাল', 120], ['তেল', null], ['১ কেজি ডাল', 40]]));
  it('in the middle, no comma, no "মোট": the last amount has no product of its own', () => {
    const r = read('সাজু বাকি ২ কেজি চাল ১২০ টাকা এক লিটার তেল ১ কেজি ডাল ৪০ টাকা ২৫০ টাকা');
    expect([r.amount, r.summed, r.problems]).toEqual([250, false, []]);
    expect(r.lines).toEqual(nfc([['২ কেজি চাল', 120], ['এক লিটার তেল', null], ['১ কেজি ডাল', 40]]));
  });
  it('one price for two products, and the total is the sum: nothing is missing', () =>
    is('সাজু বাকি চাল ৬০ টাকা, ডাল আর তেল ৪০ টাকা, মোট ১০০ টাকা', 100, false, [['চাল', 60], ['ডাল, তেল', 40]]));
  it('a size said after the name is not another product', () => {
    const r = read('সাজু বাকি একটা কোক ২ লিটার ১০০ টাকা ডাল ৪০ টাকা মোট ২০০ টাকা');
    expect(r.lines).toEqual(nfc([['একটা কোক ২ লিটার', 100], ['ডাল', 40]]));
  });
});

it('"ডাল ৪০ ১৬০ টাকা", ১৬০ the sum: the total is not put on ডাল', () =>
  is('সাজু বাকি চাল ১২০ টাকা, ডাল ৪০ ১৬০ টাকা', 160, false, [['চাল', 120], ['ডাল ৪০', null]]));

describe('a price without "টাকা" is never dropped silently (Dec 30)', () => {
  it.each([
    ['the last one', 'সাজু বাকি ২ কেজি চাল ১২০ টাকা ১ কেজি ডাল ৪০', '১ কেজি ডাল ৪০'],
    ['the first one', 'সাজু বাকি ২ কেজি চাল ১২০ ১ কেজি ডাল ৪০ টাকা', '২ কেজি চাল ১২০'],
    ['a round one before a quantity', 'সাজু বাকি ২ কেজি চাল ২০০ ১ কেজি ডাল ৪০ টাকা', '২ কেজি চাল ২০০'],
    ['no quantities', 'সাজু বাকি চাল ১২০ ডাল ৪০ টাকা', 'চাল ১২০'],
    ['quantity after the name', 'সাজু বাকি চাল ২ কেজি ১২০ ডাল ৪০ টাকা', 'চাল ২ কেজি ১২০'],
    ['before বাকি', 'সাজু চাল ১২০ টাকা ডাল ৪০ বাকি', 'ডাল ৪০'],
    ['নগদ', 'নগদ বিক্রি চাল ১২০ টাকা ডাল ৪০', 'ডাল ৪০'],
  ])('%s', (_n, t, said) => {
    const r = parseFixed(t, ctx);
    expect([r.amount, r.problems]).toEqual([undefined, ['no_taka']]);
    expect(r.unclear?.goods).toEqual(nfc([said]));
  });
  it.each([
    ['the total said', 'সাজু বাকি ২ কেজি চাল ১২০ টাকা ১ কেজি ডাল ৪০ মোট ১৬০ টাকা', 160],
    ['the amount is the sum', 'সাজু বাকি চাল ১২০ ডাল ৪০ ১৬০ টাকা', 160],
    ['the last amount is the sum', 'সাজু বাকি চাল ১২০ টাকা ডাল ৪০ ১৬০ টাকা', 160],
    ['a size', 'সাজু বাকি কোক ২৫০ ৩০ টাকা', 30],
    ['a small count', 'সাজু বাকি ডিম ৪ ডাল ৬০ টাকা', 60],
    ['a count first', 'সাজু বাকি চাল, ২০ ডিম ২৫০ টাকা', 250],
    ['a pack', 'সাজু বাকি বিস্কুট ১০ কার্টন ৫০০ টাকা', 500],
    ['grams', 'সাজু বাকি দুধ ৫০০ গ্রাম ৯৫ টাকা', 95],
    ['a big quantity', 'চাল একশ বিশ কেজি কেনা ৬০০০ টাকা', 6000],
  ])('still read: %s', (_n, t, amount) => {
    const r = read(t);
    expect([r.amount, r.problems]).toEqual([amount, []]);
  });
});
