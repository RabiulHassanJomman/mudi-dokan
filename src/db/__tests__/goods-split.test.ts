/** v21: a বাকি's goods split into products by Gemini, kept next to the বাকি (display only). */
import { entryFromFixed, withEntryCustomer } from '../../domain/entry';
import type { SplitItem } from '../../gemini/split';
import { parseFixed } from '../../parser';
import { FakeCloud } from '../../sync/__tests__/fakeRemote';
import { historyRows, recentEntries } from '../repo';
import { recentLine } from '../../domain/recent';
import { splitWords } from '../../domain/goodsSplit';
import { buildHistory } from '../../domain/history';
import { bakiToSplit, createVoiceLog, knownNames, customerByName, customerHistory, dayLedger, daySent, ensureDevice, markDaySent, reviewGoodsSplit, saveEntry, saveGoodsSplit, setCustomerPhone, setGoodsList, splitsToReview, stockList, wipeCounts, type Db, type Writer } from '../repo';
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
      { id, goods: 'এক কেজি ময়দা ৯০ টাকা, একটা কুক ৯০ টাকা', amount_poisha: 18000, said: SAID, audio_path: null, fixed: 0 },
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

describe('the customer’s হিসাব', () => {
  it('shows Gemini’s products as soon as they arrive (before যাচাই); balance, stock and entry counts unchanged', async () => {
    const { db, w } = await phone();
    const id = await saveBaki(db, w);
    const c = (await customerByName(db, 'সাজু'))!;
    expect((await customerHistory(db, c.id))[0]).toMatchObject({ note: 'এক কেজি ময়দা ৯০ টাকা, একটা কুক ৯০ টাকা', items_json: null });
    const before = await wipeCounts(db);
    const sid = (await saveGoodsSplit(db, w, { ledgerId: id, goods: 'এক কেজি ময়দা, একটা কুক', items: ITEMS, model: 'gemini-3.5-flash-lite' }))!;
    // not checked yet: Gemini's list already shows
    expect(JSON.parse((await customerHistory(db, c.id))[0]!.items_json!)).toEqual(ITEMS);
    expect(await reviewGoodsSplit(db, w, sid, 'ok')).toBe(true);
    const line = (await customerHistory(db, c.id))[0]!;
    expect(JSON.parse(line.items_json!)).toEqual(ITEMS);
    expect((await customerByName(db, 'সাজু'))!.balance_poisha).toBe(18000);
    expect(await stockList(db)).toEqual([]);
    expect(await wipeCounts(db)).toEqual(before);
    expect(await db.getFirstAsync('SELECT ledger_id, goods, model, device_id FROM goods_splits WHERE id = ?', sid)).toEqual({
      ledger_id: id, goods: 'এক কেজি ময়দা, একটা কুক', model: 'gemini-3.5-flash-lite', device_id: 'dev-1',
    });
  });
  it('rows are append-only', async () => {
    const { db, w } = await phone();
    const id = await saveBaki(db, w);
    await saveGoodsSplit(db, w, { ledgerId: id, goods: 'x', items: ITEMS, model: 'm' });
    await expect(db.runAsync("UPDATE goods_splits SET goods = 'y'")).rejects.toThrow(/append-only/);
    await expect(db.runAsync('DELETE FROM goods_splits')).rejects.toThrow(/append-only/);
  });
  it('syncs: the other phone shows the products as soon as it pulls them, and after ✅', async () => {
    const cloud = new FakeCloud();
    const a = await phoneOf('A', cloud);
    const b = await phoneOf('B', cloud, 'shop-uid', DAY0 + 5000);
    const id = await saveBaki(a.db, a.w);
    await saveGoodsSplit(a.db, a.w, { ledgerId: id, goods: 'এক কেজি ময়দা, একটা কুক', items: ITEMS, model: 'm' });
    await syncPhone(a);
    await syncPhone(b);
    const c = (await customerByName(b.db, 'সাজু'))!;
    expect(JSON.parse((await customerHistory(b.db, c.id))[0]!.items_json!)).toEqual(ITEMS);
    expect(await bakiToSplit(b.db, b.w.deviceId, 0)).toEqual([]);
    const [r] = await splitsToReview(b.db);
    expect(await reviewGoodsSplit(b.db, b.w, r!.id, 'ok')).toBe(true);
    await syncPhone(b);
    await syncPhone(a);
    for (const p of [a, b]) {
      const cc = (await customerByName(p.db, 'সাজু'))!;
      expect(JSON.parse((await customerHistory(p.db, cc.id))[0]!.items_json!)).toEqual(ITEMS);
      expect(await splitsToReview(p.db)).toEqual([]);
    }
  });
});

describe('admin review (যাচাই)', () => {
  it('lists Gemini’s lists waiting: customer, amount, goods, what was said, the products', async () => {
    const { db, w } = await phone();
    const id = await saveBaki(db, w);
    const sid = (await saveGoodsSplit(db, w, { ledgerId: id, goods: 'এক কেজি ময়দা, একটা কুক', items: ITEMS, model: 'm' }))!;
    expect(await splitsToReview(db)).toEqual([
      expect.objectContaining({ id: sid, ledger_id: id, customer: 'সাজু', amount_poisha: 18000, goods: 'এক কেজি ময়দা, একটা কুক', said: SAID }),
    ]);
    expect(JSON.parse((await splitsToReview(db))[0]!.items_json)).toEqual(ITEMS);
  });
  it('not listed: an empty answer, an approved or rejected one, a বাকি deleted or fixed since', async () => {
    const { db, w } = await phone();
    const a = await saveBaki(db, w);
    await saveGoodsSplit(db, w, { ledgerId: a, goods: 'g', items: [], model: null });
    const b = await saveBaki(db, w);
    await reviewGoodsSplit(db, w, (await saveGoodsSplit(db, w, { ledgerId: b, goods: 'g', items: ITEMS, model: 'm' }))!, 'ok');
    const c = await saveBaki(db, w);
    await reviewGoodsSplit(db, w, (await saveGoodsSplit(db, w, { ledgerId: c, goods: 'g', items: ITEMS, model: 'm' }))!, 'no');
    const d = await saveBaki(db, w);
    await saveGoodsSplit(db, w, { ledgerId: d, goods: 'g', items: ITEMS, model: 'm' });
    await db.runAsync(
      `INSERT INTO ledger (id, party_id, kind, amount_poisha, note, corrects_id, voided, voice_log_id, device_name, device_id, created_at, updated_at)
       SELECT 'void-d', party_id, kind, amount_poisha, note, id, 1, voice_log_id, device_name, device_id, created_at + 5000, updated_at + 5000 FROM ledger WHERE id = ?`,
      d,
    );
    expect(await splitsToReview(db)).toEqual([]);
  });
  it('❌ keeps the offline text and the বাকি is not sent to Gemini again', async () => {
    const { db, w } = await phone();
    const id = await saveBaki(db, w);
    const sid = (await saveGoodsSplit(db, w, { ledgerId: id, goods: 'এক কেজি ময়দা, একটা কুক', items: ITEMS, model: 'm' }))!;
    expect(await reviewGoodsSplit(db, w, sid, 'no')).toBe(true);
    const c = (await customerByName(db, 'সাজু'))!;
    expect((await customerHistory(db, c.id))[0]).toMatchObject({ note: 'এক কেজি ময়দা ৯০ টাকা, একটা কুক ৯০ টাকা', items_json: null });
    expect(await bakiToSplit(db, w.deviceId, 0)).toEqual([]);
  });
  it('a review is a new row (corrects_id), by this phone; a second review of the same list does nothing', async () => {
    const { db, w } = await phone();
    const id = await saveBaki(db, w);
    const sid = (await saveGoodsSplit(db, w, { ledgerId: id, goods: 'g', items: ITEMS, model: 'm' }))!;
    expect(await reviewGoodsSplit(db, w, sid, 'ok')).toBe(true);
    expect(await reviewGoodsSplit(db, w, sid, 'no')).toBe(false);
    expect(await db.getAllAsync('SELECT corrects_id, review, items_json, ledger_id, device_id FROM goods_splits ORDER BY created_at, id')).toEqual([
      { corrects_id: null, review: null, items_json: JSON.stringify(ITEMS), ledger_id: id, device_id: 'dev-1' },
      { corrects_id: sid, review: 'ok', items_json: JSON.stringify(ITEMS), ledger_id: id, device_id: 'dev-1' },
    ]);
  });
});

describe('home শেষ entry and খাতা show Gemini’s products', () => {
  it('home: the offline text until Gemini answers, then one product per line (no ✅ needed); an empty answer keeps the text', async () => {
    const { db, w } = await phone();
    const id = await saveBaki(db, w);
    expect(recentLine((await recentEntries(db, 3))[0]!).detail).toBe('এক কেজি ময়দা ৯০ টাকা, একটা কুক ৯০ টাকা');
    await saveGoodsSplit(db, w, { ledgerId: id, goods: 'এক কেজি ময়দা, একটা কুক', items: ITEMS, model: 'm' });
    const line = recentLine((await recentEntries(db, 3))[0]!);
    expect(line.detail).toBe('ময়দা · ১ কেজি\nকোক · ১ পিস');
    expect(line.words).toBe(`সাজু বাকি ১৮০ টাকা: ${splitWords(ITEMS)}।`);
    const other = await saveBaki(db, w, 'সাজু দুইটা আচার বাকি ৫০ টাকা');
    await saveGoodsSplit(db, w, { ledgerId: other, goods: 'দুইটা আচার', items: [], model: null });
    expect((await recentEntries(db, 1))[0]).toMatchObject({ items_json: null });
  });
  it('খাতা: the same, before ✅', async () => {
    const { db, w } = await phone();
    const id = await saveBaki(db, w);
    await saveGoodsSplit(db, w, { ledgerId: id, goods: 'g', items: ITEMS, model: 'm' });
    const items = buildHistory(await historyRows(db, 0, w.now() + 1000));
    const baki = items.find((i) => i.kind === 'baki')!;
    expect(recentLine(baki).detail).toBe('ময়দা · ১ কেজি\nকোক · ১ পিস');
  });
});

describe('split_state on every list (the ring)', () => {
  it('null → review → ok, the same on home, খাতা and the customer’s হিসাব; an empty answer = empty; ❌ = no', async () => {
    const { db, w } = await phone();
    const c = async () => (await customerByName(db, 'সাজু'))!.id;
    const states = async () => [
      (await recentEntries(db, 1))[0]!.split_state,
      buildHistory(await historyRows(db, 0, w.now() + 1000)).find((i) => i.kind === 'baki')!.split_state,
      (await customerHistory(db, await c()))[0]!.split_state,
    ];
    const id = await saveBaki(db, w);
    expect(await states()).toEqual([null, null, null]);
    const sid = (await saveGoodsSplit(db, w, { ledgerId: id, goods: 'g', items: ITEMS, model: 'm' }))!;
    expect(await states()).toEqual(['review', 'review', 'review']);
    await reviewGoodsSplit(db, w, sid, 'ok');
    expect(await states()).toEqual(['ok', 'ok', 'ok']);
    const b = await saveBaki(db, w);
    await saveGoodsSplit(db, w, { ledgerId: b, goods: 'g', items: [], model: null });
    expect((await recentEntries(db, 1))[0]!.split_state).toBe('empty');
    const d = await saveBaki(db, w);
    await reviewGoodsSplit(db, w, (await saveGoodsSplit(db, w, { ledgerId: d, goods: 'g', items: ITEMS, model: 'm' }))!, 'no');
    expect((await recentEntries(db, 1))[0]!.split_state).toBe('no');
  });
});


describe('দিনের বাকি যাচাই', () => {
  it('dayLedger: the day’s বাকি and জমা of customers, with the number and the latest list', async () => {
    const { db, w } = await phone();
    const id = await saveBaki(db, w);
    const joma = await saveBaki(db, w, 'সাজু ৫০ টাকা জমা দিয়েছে');
    const sid = (await saveGoodsSplit(db, w, { ledgerId: id, goods: 'এক কেজি ময়দা, একটা কুক', items: ITEMS, model: 'm' }))!;
    const c = (await customerByName(db, 'সাজু'))!;
    await setCustomerPhone(db, w, c.id, '01711223344');
    const rows = await dayLedger(db, 0, w.now() + 10_000);
    expect(rows).toEqual([
      expect.objectContaining({ id, party_id: c.id, name: 'সাজু', phone: '01711223344', kind: 'baki', amount_poisha: 18000, note: 'এক কেজি ময়দা ৯০ টাকা, একটা কুক ৯০ টাকা', products: null, split_id: sid, review: null }),
      expect.objectContaining({ id: joma, kind: 'joma', amount_poisha: 5000, split_id: null, items_json: null, review: null }),
    ]);
    expect(JSON.parse(rows[0]!.items_json!)).toEqual(ITEMS);
    expect(await dayLedger(db, w.now() + 10_000, w.now() + 20_000)).toEqual([]);
  });

  it('dayLedger: each entry has the clip it was said in (this phone, Drive, or none)', async () => {
    const { db, w } = await phone();
    const d = withEntryCustomer(entryFromFixed(parseFixed(SAID), { products: new Map(), knownCustomers: [] })!, 'সাজু', true);
    const log = await createVoiceLog(db, w, { transcript: SAID, source: 'voice', contextTab: 'sale', audioPath: 'file:///clip.wav' });
    const said = await saveEntry(db, w, d, log, []);
    const drive = await saveBaki(db, w);
    await db.runAsync(
      "UPDATE voice_logs SET drive_file_id = 'f1' WHERE id = (SELECT voice_log_id FROM ledger WHERE id = ?)",
      drive,
    );
    const typed = await saveBaki(db, w, 'সাজু ৫০ টাকা জমা দিয়েছে');
    const rows = await dayLedger(db, 0, w.now() + 10_000);
    const clip = (id: string) => rows.find((r) => r.id === id)!.audio_path;
    expect(clip(said)).toBe('file:///clip.wav');
    expect(clip(drive)).toMatch(/^drive:/);
    expect(clip(typed)).toBeNull();
  });

  it('✅ (maybe edited): the হিসাব shows the edited products; before that, Gemini’s', async () => {
    const { db, w } = await phone();
    const id = await saveBaki(db, w);
    const sid = (await saveGoodsSplit(db, w, { ledgerId: id, goods: 'এক কেজি ময়দা, একটা কুক', items: ITEMS, model: 'm' }))!;
    const c = (await customerByName(db, 'সাজু'))!;
    expect(JSON.parse((await customerHistory(db, c.id))[0]!.items_json!)).toEqual(ITEMS);
    const edited = [{ ...ITEMS[0]!, product: 'আটা' }, ITEMS[1]!];
    await setGoodsList(db, w, id, edited);
    expect(JSON.parse((await customerHistory(db, c.id))[0]!.items_json!)).toEqual(edited);
    expect((await dayLedger(db, 0, w.now() + 10_000))[0]).toMatchObject({ review: 'ok' });
    expect(await db.getFirstAsync('SELECT corrects_id, model FROM goods_splits WHERE review = ?', 'ok')).toEqual({ corrects_id: sid, model: 'm' });
    expect(await splitsToReview(db)).toEqual([]);
  });

  it('a checked list teaches its product names, so Gemini gets them next time; "লেখাই থাক" teaches none', async () => {
    const { db, w } = await phone();
    const id = await saveBaki(db, w);
    await saveGoodsSplit(db, w, { ledgerId: id, goods: 'g', items: ITEMS, model: 'm' });
    await setGoodsList(db, w, id, null);
    expect((await knownNames(db, { learned: true })).products).not.toContain('কোকাকোলা');
    await setGoodsList(db, w, id, [{ ...ITEMS[1]!, product: ' কোকাকোলা ' }]);
    expect((await knownNames(db, { learned: true })).products).toContain('কোকাকোলা');
  });

  it('"লেখাই থাক": the goods go back to as said everywhere, even after an earlier ✅', async () => {
    const { db, w } = await phone();
    const id = await saveBaki(db, w);
    await saveGoodsSplit(db, w, { ledgerId: id, goods: 'g', items: ITEMS, model: 'm' });
    await setGoodsList(db, w, id, ITEMS);
    await setGoodsList(db, w, id, null);
    const c = (await customerByName(db, 'সাজু'))!;
    expect((await customerHistory(db, c.id))[0]).toMatchObject({ note: 'এক কেজি ময়দা ৯০ টাকা, একটা কুক ৯০ টাকা', items_json: null, split_state: 'no' });
    expect((await recentEntries(db, 1))[0]).toMatchObject({ items_json: null });
  });

  it('checked before Gemini answered: kept, and not sent to Gemini any more', async () => {
    const { db, w } = await phone();
    const id = await saveBaki(db, w);
    await setGoodsList(db, w, id, [ITEMS[0]!]);
    expect(await bakiToSplit(db, w.deviceId, 0)).toEqual([]);
    expect(await db.getFirstAsync('SELECT corrects_id, model, review, goods FROM goods_splits')).toEqual({
      corrects_id: null, model: null, review: 'ok', goods: 'এক কেজি ময়দা ৯০ টাকা, একটা কুক ৯০ টাকা',
    });
  });

  it('sent marks: per day, on this phone, added up', async () => {
    const { db } = await phone();
    expect(await daySent(db, '2026-12-18')).toEqual(new Set());
    await markDaySent(db, '2026-12-18', ['a', 'b']);
    await markDaySent(db, '2026-12-18', ['b', 'c']);
    expect(await daySent(db, '2026-12-18')).toEqual(new Set(['a', 'b', 'c']));
    expect(await daySent(db, '2026-12-17')).toEqual(new Set());
  });
});
