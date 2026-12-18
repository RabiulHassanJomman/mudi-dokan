/** v21: a বাকি's goods split into products by Gemini, kept next to the বাকি (display only). */
import { entryFromFixed, withEntryCustomer } from '../../domain/entry';
import type { SplitItem } from '../../gemini/split';
import { parseFixed } from '../../parser';
import { FakeCloud } from '../../sync/__tests__/fakeRemote';
import { historyRows, recentEntries } from '../repo';
import { recentLine } from '../../domain/recent';
import { splitWords } from '../../domain/goodsSplit';
import { buildHistory } from '../../domain/history';
import { approvePendingSplits, bakiToSplit, createVoiceLog, ledgerCustomer, customerByName, customerHistory, ensureDevice, reviewGoodsSplit, saveEntry, saveGoodsSplit, splitsToReview, stockList, wipeCounts, type Db, type Writer } from '../repo';
import { migratedDb, testWriter } from './nodeDb';
import { DAY0, phoneOf, syncPhone } from './shopHelpers';

const SAID = 'সাজু বাকি নিয়েছে এক কেজি ময়দা ৯০ টাকা একটা কুক ৯০ টাকা, ১৮০ টাকা';
const ITEMS: SplitItem[] = [
  { product: 'ময়দা', quantity: 1, unit: 'kg', unitPrice: null, total: 90 },
  { product: 'কোক', quantity: 1, unit: 'piece', unitPrice: null, total: 90 },
];

async function saveBaki(db: Db, w: Writer, said = SAID) {
  const d = withEntryCustomer(entryFromFixed(parseFixed(said), { products: new Map(), knownCustomers: [] })!, 'সাজু', true);
  const log = await createVoiceLog(db, w, { transcript: said, source: 'voice', contextTab: 'sale' });
  return saveEntry(db, w, d, log, []);
}

async function phone() {
  const db = await migratedDb();
  const w = testWriter();
  await ensureDevice(db, w, 'owner');
  return { db, w };
}

describe('which বাকি go to Gemini', () => {
  it('a বাকি with goods saved by this phone since the start, with what was said and the total', async () => {
    const { db, w } = await phone();
    const id = await saveBaki(db, w);
    expect(await bakiToSplit(db, w.deviceId, 0)).toEqual([
      { id, goods: 'এক কেজি ময়দা, একটা কুক', amount_poisha: 18000, said: SAID, audio_path: null, fixed: 0 },
    ]);
  });
  it('not: no goods, a জমা, older than the start, another phone’s, or already split', async () => {
    const { db, w } = await phone();
    await saveBaki(db, w, 'সাজু বাকি ১০০ টাকা');
    await saveBaki(db, w, 'সাজু ৫০ টাকা জমা দিয়েছে');
    expect(await bakiToSplit(db, w.deviceId, 0)).toEqual([]);
    const id = await saveBaki(db, w);
    expect(await bakiToSplit(db, w.deviceId, w.now() + 10_000)).toEqual([]);
    expect(await bakiToSplit(db, 'dev-other', 0)).toEqual([]);
    await saveGoodsSplit(db, w, { ledgerId: id, goods: 'এক কেজি ময়দা, একটা কুক', items: ITEMS, model: 'm' });
    expect(await bakiToSplit(db, w.deviceId, 0)).toEqual([]);
  });
  it('a fixed বাকি (new goods) is split again', async () => {
    const { db, w } = await phone();
    const id = await saveBaki(db, w);
    await saveGoodsSplit(db, w, { ledgerId: id, goods: 'এক কেজি ময়দা, একটা কুক', items: ITEMS, model: 'm' });
    await db.runAsync(
      `INSERT INTO ledger (id, party_id, kind, amount_poisha, note, corrects_id, voice_log_id, device_name, device_id, created_at, updated_at)
       SELECT 'fix-1', party_id, kind, amount_poisha, 'এক কেজি ময়দা', id, voice_log_id, device_name, device_id, created_at + 5000, updated_at + 5000 FROM ledger WHERE id = ?`,
      id,
    );
    // fixed: the clip says the old goods, so the fixed text is sent instead
    expect(await bakiToSplit(db, w.deviceId, 0)).toEqual([{ id: 'fix-1', goods: 'এক কেজি ময়দা', amount_poisha: 18000, said: SAID, audio_path: null, fixed: 1 }]);
  });
});

describe('the clip sent to Gemini', () => {
  it('the বাকি’s clip on this phone; none once it expired', async () => {
    const { db, w } = await phone();
    const id = await saveBaki(db, w);
    await db.runAsync("UPDATE voice_logs SET audio_path = 'file:///clips/voice_1.wav'");
    expect((await bakiToSplit(db, w.deviceId, 0))[0]).toMatchObject({ id, audio_path: 'file:///clips/voice_1.wav' });
    await db.runAsync("UPDATE voice_logs SET audio_status = 'expired'");
    expect((await bakiToSplit(db, w.deviceId, 0))[0]).toMatchObject({ id, audio_path: null });
  });
});

/** A list saved by the old app (before Dec 18), still waiting for an admin's যাচাই. */
async function legacyPending(db: Db, w: Writer, ledgerId: string, deviceId = w.deviceId) {
  const id = w.newId();
  const t = w.now();
  await db.runAsync(
    `INSERT INTO goods_splits (id, ledger_id, goods, items_json, model, device_name, device_id, created_at, updated_at)
     VALUES (?, ?, 'এক কেজি ময়দা, একটা কুক', ?, 'm', 'old', ?, ?, ?)`,
    id, ledgerId, JSON.stringify(ITEMS), deviceId, t, t,
  );
  return id;
}

describe('the customer’s হিসাব', () => {
  it('shows the products as soon as Gemini’s list is saved (no যাচাই); balance, stock and entry counts unchanged', async () => {
    const { db, w } = await phone();
    const id = await saveBaki(db, w);
    const c = (await customerByName(db, 'সাজু'))!;
    expect((await customerHistory(db, c.id))[0]).toMatchObject({ note: 'এক কেজি ময়দা, একটা কুক', items_json: null });
    const before = await wipeCounts(db);
    const sid = await saveGoodsSplit(db, w, { ledgerId: id, goods: 'এক কেজি ময়দা, একটা কুক', items: ITEMS, model: 'gemini-3.5-flash-lite' });
    const line = (await customerHistory(db, c.id))[0]!;
    expect(JSON.parse(line.items_json!)).toEqual(ITEMS);
    expect((await customerByName(db, 'সাজু'))!.balance_poisha).toBe(18000);
    expect(await stockList(db)).toEqual([]);
    expect(await wipeCounts(db)).toEqual(before);
    expect(await db.getFirstAsync('SELECT ledger_id, goods, model, review, corrects_id, device_id FROM goods_splits WHERE id = ?', sid)).toEqual({
      ledger_id: id, goods: 'এক কেজি ময়দা, একটা কুক', model: 'gemini-3.5-flash-lite', review: 'ok', corrects_id: null, device_id: 'dev-1',
    });
    expect(await splitsToReview(db)).toEqual([]);
  });
  it('an empty answer is not approved: the goods stay as said', async () => {
    const { db, w } = await phone();
    const id = await saveBaki(db, w);
    const sid = await saveGoodsSplit(db, w, { ledgerId: id, goods: 'g', items: [], model: null });
    expect(await db.getFirstAsync('SELECT review FROM goods_splits WHERE id = ?', sid)).toEqual({ review: null });
    const c = (await customerByName(db, 'সাজু'))!;
    expect((await customerHistory(db, c.id))[0]).toMatchObject({ note: 'এক কেজি ময়দা, একটা কুক', items_json: null });
    expect(await approvePendingSplits(db, w)).toBe(0);
  });
  it('rows are append-only', async () => {
    const { db, w } = await phone();
    const id = await saveBaki(db, w);
    await saveGoodsSplit(db, w, { ledgerId: id, goods: 'x', items: ITEMS, model: 'm' });
    await expect(db.runAsync("UPDATE goods_splits SET goods = 'y'")).rejects.toThrow(/append-only/);
    await expect(db.runAsync('DELETE FROM goods_splits')).rejects.toThrow(/append-only/);
  });
  it('syncs: the other phone shows the products too, with nothing to approve', async () => {
    const cloud = new FakeCloud();
    const a = await phoneOf('A', cloud);
    const b = await phoneOf('B', cloud, 'shop-uid', DAY0 + 5000);
    const id = await saveBaki(a.db, a.w);
    await saveGoodsSplit(a.db, a.w, { ledgerId: id, goods: 'এক কেজি ময়দা, একটা কুক', items: ITEMS, model: 'm' });
    await syncPhone(a);
    await syncPhone(b);
    expect(await bakiToSplit(b.db, b.w.deviceId, 0)).toEqual([]);
    for (const p of [a, b]) {
      const cc = (await customerByName(p.db, 'সাজু'))!;
      expect(JSON.parse((await customerHistory(p.db, cc.id))[0]!.items_json!)).toEqual(ITEMS);
      expect(await splitsToReview(p.db)).toEqual([]);
    }
  });
});

describe('lists left waiting from যাচাই (old app)', () => {
  it('approved once on this phone: a ✅ correction row each, only this phone’s own', async () => {
    const { db, w } = await phone();
    const a = await saveBaki(db, w);
    const b = await saveBaki(db, w);
    const mine = await legacyPending(db, w, a);
    await legacyPending(db, w, b, 'dev-other');
    expect(await splitsToReview(db)).toHaveLength(2);
    expect(await approvePendingSplits(db, w)).toBe(1);
    expect(await approvePendingSplits(db, w)).toBe(0);
    expect(await db.getFirstAsync('SELECT review, items_json FROM goods_splits WHERE corrects_id = ?', mine)).toEqual({
      review: 'ok', items_json: JSON.stringify(ITEMS),
    });
    expect((await splitsToReview(db)).map((r) => r.ledger_id)).toEqual([b]);
    const c = (await customerByName(db, 'সাজু'))!;
    const withItems = (await customerHistory(db, c.id)).filter((l) => l.items_json);
    expect(withItems).toHaveLength(1);
  });
  it('a ❌ given before stays ❌', async () => {
    const { db, w } = await phone();
    const id = await saveBaki(db, w);
    expect(await reviewGoodsSplit(db, w, await legacyPending(db, w, id), 'no')).toBe(true);
    expect(await approvePendingSplits(db, w)).toBe(0);
    expect((await recentEntries(db, 1))[0]!.split_state).toBe('no');
  });
});

describe('ledgerCustomer (WhatsApp after Gemini)', () => {
  it('the বাকি’s customer with the balance now, and when the বাকি was', async () => {
    const { db, w } = await phone();
    const id = await saveBaki(db, w);
    const l = (await ledgerCustomer(db, id))!;
    expect(l.customer).toMatchObject({ name: 'সাজু', balance_poisha: 18000 });
    expect(typeof l.at).toBe('number');
    expect(await ledgerCustomer(db, 'nope')).toBeNull();
  });
});

describe('home শেষ entry and খাতা show the products', () => {
  it('home: one product per line once Gemini’s list is in', async () => {
    const { db, w } = await phone();
    const id = await saveBaki(db, w);
    expect(recentLine((await recentEntries(db, 3))[0]!).detail).toBe('এক কেজি ময়দা, একটা কুক');
    await saveGoodsSplit(db, w, { ledgerId: id, goods: 'এক কেজি ময়দা, একটা কুক', items: ITEMS, model: 'm' });
    const line = recentLine((await recentEntries(db, 3))[0]!);
    expect(line.detail).toBe('ময়দা · ১ কেজি · ৳ ৯০\nকোক · ১ পিস · ৳ ৯০');
    expect(line.words).toBe(`সাজু বাকি ১৮০ টাকা: ${splitWords(ITEMS)}।`);
  });
  it('খাতা: the same', async () => {
    const { db, w } = await phone();
    const id = await saveBaki(db, w);
    await saveGoodsSplit(db, w, { ledgerId: id, goods: 'g', items: ITEMS, model: 'm' });
    const items = buildHistory(await historyRows(db, 0, w.now() + 1000));
    const baki = items.find((i) => i.kind === 'baki')!;
    expect(recentLine(baki).detail).toBe('ময়দা · ১ কেজি · ৳ ৯০\nকোক · ১ পিস · ৳ ৯০');
  });
});

describe('split_state on every list (the ring)', () => {
  it('null → ok, the same on home, খাতা and the customer’s হিসাব; an empty answer = empty', async () => {
    const { db, w } = await phone();
    const c = async () => (await customerByName(db, 'সাজু'))!.id;
    const states = async () => [
      (await recentEntries(db, 1))[0]!.split_state,
      buildHistory(await historyRows(db, 0, w.now() + 1000)).find((i) => i.kind === 'baki')!.split_state,
      (await customerHistory(db, await c()))[0]!.split_state,
    ];
    const id = await saveBaki(db, w);
    expect(await states()).toEqual([null, null, null]);
    await saveGoodsSplit(db, w, { ledgerId: id, goods: 'g', items: ITEMS, model: 'm' });
    expect(await states()).toEqual(['ok', 'ok', 'ok']);
    const b = await saveBaki(db, w);
    await saveGoodsSplit(db, w, { ledgerId: b, goods: 'g', items: [], model: null });
    expect((await recentEntries(db, 1))[0]!.split_state).toBe('empty');
  });
});
