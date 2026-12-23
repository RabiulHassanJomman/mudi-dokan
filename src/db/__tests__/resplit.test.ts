/** Dec 23 (user asked): the বাকি of two days sent to Gemini once more. */
import { goodsWithSaidPrices } from '../../domain/reparse';
import { entryFromFixed } from '../../domain/entry';
import { parseFixed } from '../../parser';
import { bakiToResplit, createVoiceLog, ensureDevice, listForFix, resaveGoodsSplit, saveEntry, saveGoodsSplit, setGoodsList, type Db, type Writer } from '../repo';
import { migratedDb, testWriter } from './nodeDb';

const item = (product: string, price?: number) => ({ product, quantity: 1, unit: 'kg' as const, unitPrice: null, total: null, ...(price ? { price } : {}) });
const FAR = 9e15;
const nfc = (s: string) => s.normalize('NFC');

async function phone() {
  const db = await migratedDb();
  const w = testWriter();
  await ensureDevice(db, w, 'owner');
  return { db, w };
}
async function baki(db: Db, w: Writer, said = 'সাজু বাকি চাল, ডাল ১০০ টাকা') {
  const d = entryFromFixed(parseFixed(said, { knownCustomers: ['সাজু'] }), { products: new Map(), knownCustomers: ['সাজু'] })!;
  return saveEntry(db, w, d, await createVoiceLog(db, w, { transcript: said, source: 'voice', contextTab: 'sale' }), []);
}
const ids = async (db: Db, before: number, from = 0, to = FAR) => (await bakiToResplit(db, from, to, before)).map((r) => r.id);

it('a বাকি with an old list or none, once; the old list is kept underneath', async () => {
  const { db, w } = await phone();
  const a = await baki(db, w);
  const b = await baki(db, w);
  await saveGoodsSplit(db, w, { ledgerId: a, goods: 'চাল, ডাল', items: [item('চাল')], model: 'm' });
  const before = w.now() + 1;
  while (w.now() < before);
  expect(await ids(db, before)).toEqual([a, b]);
  expect(await resaveGoodsSplit(db, w, { ledgerId: a, goods: 'x', items: [item('চাল', 60)], model: 'm', before })).toBe(true);
  expect(await ids(db, before)).toEqual([b]);
  expect((await listForFix(db, a))!.items[0]!.price).toBe(60);
  expect(await db.getFirstAsync('SELECT COUNT(*) AS n FROM goods_splits WHERE ledger_id = ?', a)).toEqual({ n: 2 });
  // again: a newer list is there
  expect(await resaveGoodsSplit(db, w, { ledgerId: a, goods: 'x', items: [], model: 'm', before })).toBe(false);
});

it('only the days asked for', async () => {
  const { db, w } = await phone();
  await baki(db, w);
  expect(await ids(db, FAR, w.now() + 1e6)).toEqual([]);
  expect(await ids(db, FAR, 0, 1)).toEqual([]);
});

it('approved as it was: sent; changed by hand or refused: left alone', async () => {
  const { db, w } = await phone();
  const [ok, edited, refused, byHand] = [await baki(db, w), await baki(db, w), await baki(db, w), await baki(db, w)];
  for (const id of [ok, edited, refused]) await saveGoodsSplit(db, w, { ledgerId: id!, goods: 'চাল, ডাল', items: [item('চাল')], model: 'm' });
  await setGoodsList(db, w, ok!, [item('চাল')]);
  await setGoodsList(db, w, edited!, [item('পোলাওর চাল')]);
  await setGoodsList(db, w, refused!, null);
  await setGoodsList(db, w, byHand!, [item('চাল')]);
  expect(await ids(db, FAR)).toEqual([ok]);
});

describe('prices of a বাকি saved before they were kept', () => {
  const said = 'সাজু বাঁকে নিয়ে এসে, একটা টুথপেস্ট ৫০ টাকা, ১০০ গ্রাম দুধ ৯৫ টাকা, হাফ কেজি চিনি, ৬০ টাকা, মোট হইল, ২০৫ টাকা';
  const old = 'একটা টুথপেস্ট, ১০০ গ্রাম দুধ, হাফ কেজি চিনি, হইল';
  const priced = nfc('একটা টুথপেস্ট ৫০ টাকা, ১০০ গ্রাম দুধ ৯৫ টাকা, হাফ কেজি চিনি ৬০ টাকা');
  it('read again from the sentence', () => expect(goodsWithSaidPrices({ goods: old, said, amount_poisha: 20500, fixed: 0 })).toEqual({ goods: priced, sameGoods: true }));
  it('not when the saved total is another, or the goods were fixed', () => {
    expect(goodsWithSaidPrices({ goods: old, said, amount_poisha: 20000, fixed: 0 }).goods).toBe(old);
    expect(goodsWithSaidPrices({ goods: 'চাল', said, amount_poisha: 20500, fixed: 1 })).toEqual({ goods: 'চাল', sameGoods: false });
  });
  it('one amount: no price; typed (nothing said): as saved', () => {
    expect(goodsWithSaidPrices({ goods: '১৬ টা ডিম', said: 'ইকবাল বাকি নিয়েছে, 16 টা ডিম ২০০ টাকা', amount_poisha: 20000, fixed: 0 }).goods).toBe('১৬ টা ডিম');
    expect(goodsWithSaidPrices({ goods: 'চাল', said: null, amount_poisha: 100, fixed: 0 })).toEqual({ goods: 'চাল', sameGoods: true });
  });
});
