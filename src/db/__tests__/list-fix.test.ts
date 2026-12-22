/**
 * Dec 22 (user asked): ✏️ on an entry Gemini split edits its products (name, পরিমাণ, একক; no
 * price each). The edited list is a new goods_splits row (review 'ok'), moved to the entry's new
 * id when the entry itself was fixed; never sent to Gemini again; any phone may do it.
 */
import { entryFromFixed, setEntryAmount, withEntryCustomer } from '../../domain/entry';
import { entryFromStored } from '../../domain/fix';
import type { SplitItem } from '../../gemini/split';
import { parseFixed } from '../../parser';
import {
  bakiToSplit,
  createVoiceLog,
  customerByName,
  customerHistory,
  ensureDevice,
  entriesToSplit,
  entryForFix,
  goodsSaleForFix,
  learnedGoods,
  listForFix,
  recentEntries,
  saveEntry,
  saveFixWithList,
  saveGoodsSplit,
  splitsToReview,
  type Db,
  type Writer,
} from '../repo';
import { migratedDb, testWriter } from './nodeDb';

const it_ = (product: string, quantity: number | null, unit: SplitItem['unit']): SplitItem => ({ product, quantity, unit, unitPrice: null, total: null });
const GEMINI = [it_('ডিম', 16, 'piece'), it_('কুক', 1, 'piece')];

async function phone() {
  const db = await migratedDb();
  const w = testWriter();
  await ensureDevice(db, w, 'owner');
  return { db, w };
}

async function say(db: Db, w: Writer, said: string, customer?: string) {
  let d = entryFromFixed(parseFixed(said), { products: new Map(), knownCustomers: [] })!;
  if (customer) d = withEntryCustomer(d, customer, true);
  const log = await createVoiceLog(db, w, { transcript: said, source: 'voice', contextTab: 'sale' });
  return saveEntry(db, w, d, log, []);
}

describe('saveFixWithList', () => {
  it('বাকি: products edited, amount kept → a list row for the same বাকি, approved, no যাচাই', async () => {
    const { db, w } = await phone();
    const id = await say(db, w, 'সাজু বাকি ১৫ টা ডিম একটা কুক ১৮৫ টাকা', 'সাজু');
    await saveGoodsSplit(db, w, { ledgerId: id, goods: '১৫ টা ডিম, একটা কুক', items: GEMINI, model: 'm' });
    expect((await splitsToReview(db)).length).toBe(1);
    const before = await listForFix(db, id);
    expect(before?.items).toEqual(GEMINI);

    const s = (await entryForFix(db, 'ledger', id))!;
    const edited = [it_('ডিম', 15, 'piece'), it_('কোক', 1, 'piece'), it_('চিপস', 2, 'packet')];
    expect(await saveFixWithList(db, w, s, entryFromStored(s), { key: id, items: edited })).toBe(true);

    expect((await listForFix(db, id))?.items).toEqual(edited);
    expect(await splitsToReview(db)).toEqual([]);
    const c = (await customerByName(db, 'সাজু'))!;
    const line = (await customerHistory(db, c.id))[0]!;
    expect(line.amount_poisha).toBe(18500);
    expect(JSON.parse(line.items_json!)).toEqual(edited);
    // a correction of the list, not of the বাকি
    const rows = await db.getAllAsync<{ corrects_id: string | null; review: string | null; ledger_id: string }>('SELECT corrects_id, review, ledger_id FROM goods_splits ORDER BY created_at, id');
    expect(rows.map((r) => [r.ledger_id, r.review])).toEqual([[id, null], [id, 'ok']]);
    expect(rows[1]!.corrects_id).toBe(before!.id);
    expect(await learnedGoods(db)).toEqual(expect.arrayContaining(['ডিম', 'কোক', 'চিপস']));
  });

  it('nothing changed → nothing saved', async () => {
    const { db, w } = await phone();
    const id = await say(db, w, 'সাজু বাকি ১৫ টা ডিম একটা কুক ১৮৫ টাকা', 'সাজু');
    await saveGoodsSplit(db, w, { ledgerId: id, goods: 'g', items: GEMINI, model: 'm' });
    const s = (await entryForFix(db, 'ledger', id))!;
    expect(await saveFixWithList(db, w, s, entryFromStored(s), { key: id, items: GEMINI })).toBe(false);
    expect((await db.getAllAsync('SELECT id FROM goods_splits')).length).toBe(1);
  });

  it('amount changed too → the বাকি is corrected and the list moves to its new id; not sent to Gemini again', async () => {
    const { db, w } = await phone();
    const id = await say(db, w, 'সাজু বাকি ১৫ টা ডিম একটা কুক ১৮৫ টাকা', 'সাজু');
    await saveGoodsSplit(db, w, { ledgerId: id, goods: 'g', items: GEMINI, model: 'm' });
    const s = (await entryForFix(db, 'ledger', id))!;
    expect(await saveFixWithList(db, w, s, setEntryAmount(entryFromStored(s), 20000), { key: id, items: GEMINI })).toBe(true);

    const c = (await customerByName(db, 'সাজু'))!;
    const line = (await customerHistory(db, c.id))[0]!;
    expect(line.id).not.toBe(id);
    expect(line.amount_poisha).toBe(20000);
    expect(JSON.parse(line.items_json!)).toEqual(GEMINI);
    expect(await bakiToSplit(db, w.deviceId, 0)).toEqual([]);
    expect(await splitsToReview(db)).toEqual([]);
  });

  it('নগদ বিক্রি: the list stays on its basket; মাল কেনা: moves to the new row', async () => {
    const { db, w } = await phone();
    await say(db, w, 'নগদ বিক্রি ১০০ টাকার চাল ডাল');
    await say(db, w, '২০০ টাকার আলু পেঁয়াজ কেনা');
    for (const r of await entriesToSplit(db, w.deviceId, 0)) {
      await saveGoodsSplit(db, w, { ledgerId: r.id, goods: r.goods, items: [it_('চাল', 1, 'kg'), it_('ডাল', null, null)], model: 'm' });
    }
    const sale = (await recentEntries(db, 5)).find((e) => e.kind === 'sale')!;
    const ss = (await goodsSaleForFix(db, sale.id))!;
    const saleList = [it_('চাল', 2, 'kg')];
    expect(await saveFixWithList(db, w, ss, setEntryAmount(entryFromStored(ss), 12000), { key: sale.id, items: saleList })).toBe(true);
    const sale2 = (await recentEntries(db, 5)).find((e) => e.kind === 'sale')!;
    expect(sale2.id).toBe(sale.id);
    expect(JSON.parse(sale2.items_json!)).toEqual(saleList);

    const buy = (await recentEntries(db, 5)).find((e) => e.kind === 'purchase')!;
    const ps = (await entryForFix(db, 'purchases', buy.id))!;
    const buyList = [it_('আলু', 5, 'kg'), it_('পেঁয়াজ', 2, 'kg')];
    expect(await saveFixWithList(db, w, ps, setEntryAmount(entryFromStored(ps), 25000), { key: buy.id, items: buyList })).toBe(true);
    const buy2 = (await recentEntries(db, 5)).find((e) => e.kind === 'purchase')!;
    expect(buy2.id).not.toBe(buy.id);
    expect(JSON.parse(buy2.items_json!)).toEqual(buyList);
    expect(await entriesToSplit(db, w.deviceId, 0)).toEqual([]);
  });

  it('a Gemini answer arriving after the hand-made list is not kept', async () => {
    const { db, w } = await phone();
    const id = await say(db, w, 'সাজু বাকি ১৫ টা ডিম ১৫০ টাকা', 'সাজু');
    const s = (await entryForFix(db, 'ledger', id))!;
    await saveFixWithList(db, w, s, setEntryAmount(entryFromStored(s), 16000), { key: id, items: [it_('ডিম', 15, 'piece')] });
    const newId = (await db.getFirstAsync<{ id: string }>('SELECT id FROM ledger WHERE corrects_id = ?', id))!.id;
    expect(await saveGoodsSplit(db, w, { ledgerId: newId, goods: 'g', items: GEMINI, model: 'm' })).toBeNull();
    expect((await listForFix(db, newId))?.items).toEqual([it_('ডিম', 15, 'piece')]);
  });
});
