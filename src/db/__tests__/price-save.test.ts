/** Dec 23: prices said per product stay with the entry until Gemini's list replaces them. */
import { entryFromFixed } from '../../domain/entry';
import { splitItems, splitLine, splitWords } from '../../domain/goodsSplit';
import { inputToItem, itemToInput } from '../../domain/dayReview';
import { sameItems } from '../../domain/listEdit';
import { recentLine } from '../../domain/recent';
import { parseFixed } from '../../parser';
import { goodsNames, goodsPrices } from '../../parser/goodsNames';
import { bakiToSplit, createVoiceLog, ensureDevice, entriesToSplit, listForFix, recentEntries, saveEntry, saveGoodsSplit } from '../repo';
import { migratedDb, testWriter } from './nodeDb';

async function said(text: string) {
  const db = await migratedDb();
  const w = testWriter();
  await ensureDevice(db, w, 'owner');
  const d = { ...entryFromFixed(parseFixed(text, { knownCustomers: ['সাজু'] }), { products: new Map(), knownCustomers: ['সাজু'] })! };
  const log = await createVoiceLog(db, w, { transcript: text, source: 'voice', contextTab: 'sale' });
  const id = await saveEntry(db, w, d, log, []);
  return { db, w, id };
}
const nfc = (s: string) => s.normalize('NFC');

it('a বাকি keeps its prices, is still sent to Gemini, and Gemini’s list replaces the text', async () => {
  const { db, w, id } = await said('সাজু বাকি একটা দুধ ৯৫ টাকা, হাফ কেজি চিনি ৬০ টাকা');
  const goods = nfc('একটা দুধ ৯৫ টাকা, হাফ কেজি চিনি ৬০ টাকা');
  let e = (await recentEntries(db, 1))[0]!;
  expect([e.amount_poisha, recentLine(e).detail]).toEqual([15500, goods]);
  expect((await bakiToSplit(db, w.deviceId, 0)).map((r) => r.goods)).toEqual([goods]);
  await saveGoodsSplit(db, w, { ledgerId: id, goods, model: 'm', items: [
    { product: 'দুধ', quantity: 1, unit: 'piece', unitPrice: null, total: null, price: 95 },
    { product: 'চিনি', quantity: 0.5, unit: 'kg', unitPrice: null, total: null, price: 60 }] });
  e = (await recentEntries(db, 1))[0]!;
  expect(recentLine(e).detail).toBe('দুধ | ১ পিস | ৳ ৯৫\nচিনি | ০.৫ কেজি | ৳ ৬০');
  expect((await listForFix(db, id))!.items.map((i) => i.price)).toEqual([95, 60]);
});

it.each([
  ['নগদ বিক্রি চাল ৬০ টাকা ডাল ৪০ টাকা', 'sale', 'চাল ৬০ টাকা, ডাল ৪০ টাকা'],
  ['চাল ৬০০ টাকা ডাল ৪০০ টাকা কেনা', 'purchase', 'চাল ৬০০ টাকা, ডাল ৪০০ টাকা'],
  ['চা ২০ টাকা নাস্তা ৩০ টাকা খরচ', 'expense', 'চা ২০ টাকা, নাস্তা ৩০ টাকা'],
  ['নগদ বিক্রি চাল, ডাল ১০০ টাকা', 'sale', 'চাল, ডাল'],
])('%s', async (text, kind, goods) => {
  const { db, w } = await said(text);
  expect((await entriesToSplit(db, w.deviceId, 0)).map((r) => [r.kind, r.goods])).toEqual([[kind, nfc(goods)]]);
});

it('learned names never carry the price', () => {
  expect(goodsNames('একটা দুধ ৯৫ টাকা, ২ কেজি চাল ১২০.৫০ টাকা, ডিম')).toEqual(['দুধ', 'চাল', 'ডিম'].map(nfc));
  expect(goodsPrices('একটা দুধ ৯৫ টাকা, ২ কেজি চাল ১২০.৫০ টাকা, ডিম')).toEqual([95, 120.5]);
});

it('old Gemini prices stay hidden; new ones show and are read aloud', () => {
  const old = splitItems(JSON.stringify([{ product: 'ডিম', quantity: 16, unit: 'piece', unitPrice: 12, total: 200 }]))!;
  expect(splitLine(old[0]!)).toBe('ডিম | ১৬ পিস');
  const now = splitItems(JSON.stringify([{ product: 'ময়দা', quantity: 1, unit: 'kg', price: 90 }]))!;
  expect([splitLine(now[0]!), splitWords(now)]).toEqual(['ময়দা | ১ কেজি | ৳ ৯০', 'ময়দা ১ কেজি ৯০ টাকা']);
});

it('✏️ keeps, changes and clears a price', () => {
  const i = { product: 'চাল', quantity: 2, unit: 'kg' as const, unitPrice: null, total: null, price: 120 };
  const v = itemToInput(i);
  expect(v.price).toBe('১২০');
  expect(inputToItem(v)).toEqual(i);
  expect(inputToItem({ ...v, price: '' })).not.toHaveProperty('price');
  expect(inputToItem({ ...v, price: 'দশ' })).toBe('price');
  expect(sameItems([i], [{ ...i, price: 130 }])).toBe(false);
});

it('a price said before for the same product is never used', async () => {
  const { db, w } = await said('সাজু বাকি চাল ৬০ টাকা, ডাল ৪০ টাকা');
  const text = 'সাজু বাকি চাল, ডাল ১৫০ টাকা';
  const d = entryFromFixed(parseFixed(text, { knownCustomers: ['সাজু'], knownProducts: ['চাল', 'ডাল'] }), { products: new Map(), knownCustomers: ['সাজু'] })!;
  await saveEntry(db, w, d, await createVoiceLog(db, w, { transcript: text, source: 'voice', contextTab: 'sale' }), []);
  const goods = (await bakiToSplit(db, w.deviceId, 0)).map((r) => r.goods);
  expect(goods.sort()).toEqual(['চাল ৬০ টাকা, ডাল ৪০ টাকা', 'চাল, ডাল'].map(nfc).sort());
});
