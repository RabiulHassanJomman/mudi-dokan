/** নোট গুনুন: an unfinished count is kept on this phone, so going back doesn't lose it. */
import { addDays, dayStart, type NoteCounts } from '../../domain/cash';
import { cashDay, ensureDevice, keepCount, keptCount, saveDayClose, saveSetup, type Db } from '../repo';
import { migratedDb } from './nodeDb';
import { writerFor } from './shopHelpers';

const DAY = '2026-12-30';

async function shop() {
  const db = await migratedDb();
  const w = writerFor('a', dayStart(DAY) + 20 * 3_600_000);
  await ensureDevice(db, w, 'owner');
  await saveSetup(db, w, { shopName: 'দোকান', deviceName: 'a', role: 'owner', openingCashPoisha: 100000 }, DAY);
  return { db, w };
}
const reopen = async (db: Db, date = DAY) => keptCount(db, await cashDay(db, date));

it('starts empty, and comes back as it was left', async () => {
  const { db } = await shop();
  expect(await reopen(db)).toEqual({});
  const day = await cashDay(db, DAY);
  await keepCount(db, day, { 500: 1 });
  await keepCount(db, day, { 500: 3, 20: 7 });
  expect(await reopen(db)).toEqual({ 500: 3, 20: 7 });
});

it('is not a day close: nothing is closed until হ্যাঁ', async () => {
  const { db } = await shop();
  await keepCount(db, await cashDay(db, DAY), { 1000: 1 });
  expect((await cashDay(db, DAY)).close).toBeNull();
  expect((await cashDay(db, addDays(DAY, 1))).source).toBe('carry');
});

it("does not carry into the next day's count", async () => {
  const { db } = await shop();
  await keepCount(db, await cashDay(db, DAY), { 1000: 1 });
  expect(await reopen(db, addDays(DAY, 1))).toEqual({});
});

it('after দিন শেষ the closed count shows; an unfinished recount is kept, even one cleared to nothing', async () => {
  const { db, w } = await shop();
  const close = async (n: NoteCounts, p: number) => saveDayClose(db, w, await cashDay(db, DAY), n, p);
  await keepCount(db, await cashDay(db, DAY), { 100: 9 });
  await close({ 1000: 1 }, 100000);
  expect(await reopen(db)).toEqual({ 1000: 1 });
  await keepCount(db, await cashDay(db, DAY), { 1000: 1, 50: 2 });
  expect(await reopen(db)).toEqual({ 1000: 1, 50: 2 });
  await keepCount(db, await cashDay(db, DAY), {});
  expect(await reopen(db)).toEqual({});
  await close({ 500: 2 }, 100000);
  expect(await reopen(db)).toEqual({ 500: 2 });
});

it('a broken saved count is ignored', async () => {
  const { db } = await shop();
  await keepCount(db, await cashDay(db, DAY), { 100: 9 });
  for (const bad of ['x', 'null', '{}', `{"date":"${DAY}","closeId":null}`]) {
    await db.runAsync("UPDATE sync_meta SET value = ? WHERE key = 'note_count'", bad);
    expect(await reopen(db)).toEqual({});
  }
});
