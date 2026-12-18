/**
 * Dec 18 (user asked): নগদ বিক্রি said as goods / money, মাল কেনা said as goods / money and খরচ,
 * when spoken, are sent to Gemini like a বাকি; the list shows on home and খাতা at once. They are
 * never in বাকির যাচাই. The list row (goods_splits) points at the entry by ledger_id = its id
 * (a sale: its basket).
 */
import { entryFromFixed } from '../../domain/entry';
import { buildHistory } from '../../domain/history';
import { recentLine } from '../../domain/recent';
import type { SplitItem } from '../../gemini/split';
import { parseFixed } from '../../parser';
import {
  createVoiceLog,
  dayLedger,
  ensureDevice,
  entriesToSplit,
  historyRows,
  recentEntries,
  saveEntry,
  saveGoodsSplit,
  splitsToReview,
  type Db,
  type Writer,
} from '../repo';
import { migratedDb, testWriter } from './nodeDb';

const ITEMS: SplitItem[] = [
  { product: 'চাল', quantity: 1, unit: 'kg', unitPrice: null, total: 70 },
  { product: 'ডাল', quantity: null, unit: null, unitPrice: null, total: 30 },
];

async function phone() {
  const db = await migratedDb();
  const w = testWriter();
  await ensureDevice(db, w, 'owner');
  return { db, w };
}

/** Saves what was said; audio = the clip on this phone; typed = written on লিখুন. */
async function say(db: Db, w: Writer, said: string, o: { audio?: boolean; typed?: boolean } = {}) {
  const d = entryFromFixed(parseFixed(said), { products: new Map(), knownCustomers: [] })!;
  const log = await createVoiceLog(db, w, { transcript: said, source: o.typed ? 'typed' : 'voice', contextTab: 'sale', audioPath: o.audio ? `file:///${w.newId()}.wav` : undefined });
  await saveEntry(db, w, d, log, []);
}

describe('entriesToSplit', () => {
  it('spoken নগদ বিক্রি, মাল কেনা and খরচ of this phone since `since`, with goods, total, sentence and clip', async () => {
    const { db, w } = await phone();
    await say(db, w, 'নগদ বিক্রি ১০০ টাকার চাল ডাল', { audio: true });
    await say(db, w, '২০০ টাকার আলু পেঁয়াজ কেনা');
    await say(db, w, 'চা নাস্তা খরচ ৫০ টাকা', { audio: true });
    const rows = await entriesToSplit(db, w.deviceId, 0);
    expect(rows.map((r) => [r.kind, r.goods, r.amount_poisha, r.said, !!r.audio_path, r.fixed])).toEqual([
      ['sale', 'চাল ডাল', 10000, 'নগদ বিক্রি ১০০ টাকার চাল ডাল', true, 0],
      ['purchase', 'আলু পেঁয়াজ', 20000, '২০০ টাকার আলু পেঁয়াজ কেনা', false, 0],
      ['expense', 'চা নাস্তা', 5000, 'চা নাস্তা খরচ ৫০ টাকা', true, 0],
    ]);
    // a sale is known by its basket (home and খাতা group by it)
    const sale = (await recentEntries(db, 3)).find((e) => e.kind === 'sale')!;
    expect(rows[0]!.id).toBe(sale.id);
  });

  it('not: typed entries, a money-only sale with no clip, older ones, other phones, ones already split', async () => {
    const { db, w } = await phone();
    await say(db, w, 'নগদ বিক্রি ৫০ টাকা');
    await say(db, w, 'চা নাস্তা খরচ ৫০ টাকা', { typed: true });
    expect(await entriesToSplit(db, w.deviceId, 0)).toEqual([]);
    await say(db, w, 'নগদ বিক্রি ৫০ টাকা', { audio: true });
    expect(await entriesToSplit(db, w.deviceId, 0)).toHaveLength(1);
    expect(await entriesToSplit(db, 'other-phone', 0)).toEqual([]);
    expect(await entriesToSplit(db, w.deviceId, w.now() + 10_000)).toEqual([]);
    const [r] = await entriesToSplit(db, w.deviceId, 0);
    await saveGoodsSplit(db, w, { ledgerId: r!.id, goods: r!.goods, items: [], model: null });
    expect(await entriesToSplit(db, w.deviceId, 0)).toEqual([]);
  });
});

describe('the list on home and খাতা, never in বাকির যাচাই', () => {
  it('home and খাতা show Gemini’s products at once, with a done ring state; nothing to review', async () => {
    const { db, w } = await phone();
    await say(db, w, 'নগদ বিক্রি ১০০ টাকার চাল ডাল', { audio: true });
    await say(db, w, '১০০ টাকার চাল ডাল কেনা', { audio: true });
    await say(db, w, 'চা নাস্তা খরচ ১০০ টাকা', { audio: true });
    for (const r of await entriesToSplit(db, w.deviceId, 0)) await saveGoodsSplit(db, w, { ledgerId: r.id, goods: r.goods, items: ITEMS, model: 'm' });
    const lines = 'চাল · ১ কেজি · ৳ ৭০\nডাল · ৳ ৩০';
    const recent = await recentEntries(db, 3);
    expect(recent.map((e) => [e.kind, e.split_state])).toEqual([
      ['expense', 'review'],
      ['purchase', 'review'],
      ['sale', 'review'],
    ]);
    for (const e of recent) expect(recentLine(e).detail).toBe(lines);
    expect(recentLine(recent.find((e) => e.kind === 'sale')!).words).toContain('চাল ১ কেজি ৭০ টাকা');
    const hist = buildHistory(await historyRows(db, 0, w.now() + 1000));
    for (const k of ['sale', 'purchase', 'expense'] as const) expect(recentLine(hist.find((i) => i.kind === k)!).detail).toBe(lines);
    expect(await splitsToReview(db)).toEqual([]);
    expect(await dayLedger(db, 0, w.now() + 1000)).toEqual([]);
  });

  it('an empty answer keeps the tile as it was', async () => {
    const { db, w } = await phone();
    await say(db, w, 'নগদ বিক্রি ১০০ টাকার চাল ডাল', { audio: true });
    const before = recentLine((await recentEntries(db, 1))[0]!);
    const [r] = await entriesToSplit(db, w.deviceId, 0);
    await saveGoodsSplit(db, w, { ledgerId: r!.id, goods: r!.goods, items: [], model: null });
    const e = (await recentEntries(db, 1))[0]!;
    expect(e.split_state).toBe('empty');
    expect(recentLine(e)).toEqual(before);
  });
});
