import { entryFromFixed, entryReadback, setEntryItem } from '../entry';
import { savingsLeft } from '../cash';
import { isSavingsCost } from '../savingsCost';
import { parseFixed } from '../../parser';

it.each([
  'বিদ্যুৎ বিল', 'বিদ্যুত বিল', 'বিদ্যুতের বিল', 'কারেন্ট বিল', 'কারেন্টের বিল', 'কারেন্টবিল', 'ইলেকট্রিক বিল',
  'দোকান ভাড়া', 'দোকানের ভাড়া', 'দোকানভাড়া', 'কর্মচারীর বেতন', 'কর্মচারী বেতন', 'রহিমের বেতন', 'অগ্রিম বেতন',
  'দোকান ভাড়া, কারেন্ট বিল', 'দোকান ভাড়া আর কর্মচারীর বেতন',
])('%s: from সঞ্চয়', (t) => expect(isSavingsCost(t)).toBe(true));

it.each(['গাড়ি ভাড়া', 'ভাড়া', 'দোকানের গাড়ি ভাড়া', 'পানির বিল', 'ইন্টারনেট বিল', 'স্কুলের বেতন', 'চা নাস্তা', 'কারেন্টের তার', 'দোকান ভাড়া, চা', '', null])(
  '%s: cash',
  (t) => expect(isSavingsCost(t)).toBe(false),
);

const draft = (t: string) => entryFromFixed(parseFixed(t), { products: new Map(), knownCustomers: [] })!;

it.each([
  ['বিদ্যুৎ বিল খরচ হয়েছে ১২০০ টাকা', true],
  ['কারেন্ট বিল খরচ ১২০০ টাকা', true],
  ['দোকান ভাড়া খরচ হয়েছে ৫০০০ টাকা', true],
  ['কর্মচারীর বেতন খরচ ৮০০০ টাকা', true],
  ['গাড়ি ভাড়া খরচ হয়েছে ৩০ টাকা', undefined],
])('spoken: %s', (t, from) => {
  const d = draft(t);
  expect([d.kind, d.fromSavings]).toEqual(['expense', from]);
  expect(entryReadback(d).includes('সঞ্চয় থেকে যাবে')).toBe(!!from);
});

it('the name changed on the card: follows it; an old cash rent with only the name tidied stays cash', () => {
  const d = draft('গাড়ি ভাড়া খরচ হয়েছে ৩০ টাকা');
  expect(setEntryItem(d, 'দোকান ভাড়া').fromSavings).toBe(true);
  expect(setEntryItem(setEntryItem(d, 'দোকান ভাড়া'), 'চা').fromSavings).toBeUndefined();
  expect(setEntryItem({ ...d, item: 'দোকান ভাড়া' }, 'দোকানের ভাড়া').fromSavings).toBeUndefined();
});

it('what is left', () => {
  expect(savingsLeft(300000, 0)).toBe('মোট জমানো আছে ৳ ৩,০০০');
  expect(savingsLeft(-50000, 120000)).toBe('সঞ্চয়ের চেয়ে ৳ ৫০০ বেশি খরচ হয়েছে\nসঞ্চয় থেকে খরচ ৳ ১,২০০');
});
