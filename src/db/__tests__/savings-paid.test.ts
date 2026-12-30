/** বিদ্যুৎ বিল, দোকান ভাড়া, বেতন come out of সঞ্চয়, not হাতে ক্যাশ (Dec 23, user asked). */
import { dayStart, today } from '../../domain/cash';
import { entryFromFixed, setEntryAmount, setEntryItem } from '../../domain/entry';
import { entryFromStored } from '../../domain/fix';
import { buildHistory, daySummary } from '../../domain/history';
import { recentLine } from '../../domain/recent';
import { parseFixed } from '../../parser';
import { cashDay, createVoiceLog, ensureDevice, entryForFix, historyRows, moveToSavings, profitInput, recentEntries, saveDayClose, saveEntry, saveEntryFix, saveSetup, savingsBalance, setDaySavings, type Db, type Writer } from '../repo';
import { migratedDb, testWriter } from './nodeDb';

const END = 9e15;
async function shop() {
  const db = await migratedDb();
  const w = testWriter();
  const day = today(w.now());
  await ensureDevice(db, w, 'owner');
  await saveSetup(db, w, { shopName: 'দোকান', deviceName: 'আব্বু', role: 'owner', openingCashPoisha: 1000000 }, day);
  await setDaySavings(db, w, day, 300000, w.now());
  return { db, w, day };
}
async function spend(db: Db, w: Writer, said: string) {
  const d = entryFromFixed(parseFixed(said), { products: new Map(), knownCustomers: [] })!;
  return saveEntry(db, w, d, await createVoiceLog(db, w, { transcript: said, source: 'voice', contextTab: 'sale' }), []);
}
const RENT = 'দোকান ভাড়া খরচ হয়েছে ২০০০ টাকা';
const VAN = 'গাড়ি ভাড়া খরচ হয়েছে ৩০ টাকা';

it('lowers সঞ্চয়, not the cash; still a খরচ in the totals and লাভ', async () => {
  const { db, w, day } = await shop();
  await spend(db, w, RENT);
  await spend(db, w, VAN);
  const c = await cashDay(db, day);
  expect(c.flows).toMatchObject({ expenses: 3000, savingsPaid: 200000, savings: 300000 });
  expect(c.expectedPoisha).toBe(1000000 - 300000 - 3000);
  expect(await savingsBalance(db, END)).toBe(100000);
  expect(await savingsBalance(db, dayStart(day))).toBe(0);
  expect((await profitInput(db, 0, END)).expensesPoisha).toBe(203000);
  const h = buildHistory(await historyRows(db, 0, END));
  expect(daySummary(h).outPoisha).toBe(203000);
  expect(h.filter((i) => i.kind === 'expense').map((i) => i.note).sort()).toEqual(['সঞ্চয় থেকে', null].sort());
  const rent = (await recentEntries(db, 5)).filter((e) => e.note);
  expect(rent.map((e) => recentLine(e))).toMatchObject([{ detail: 'খরচ | সঞ্চয় থেকে', words: 'খরচ: দোকান ভাড়া, ২০০০ টাকা, সঞ্চয় থেকে।' }]);
});

it('after দিন শেষ: the next day’s opening is not lowered by it', async () => {
  const { db, w, day } = await shop();
  await saveDayClose(db, w, await cashDay(db, day), {}, 700000);
  await spend(db, w, RENT);
  expect((await cashDay(db, day)).closing!.nextOpeningPoisha).toBe(700000);
});

it('fixed: the amount moves সঞ্চয়; made another খরচ, it goes to cash', async () => {
  const { db, w, day } = await shop();
  await spend(db, w, RENT);
  const live = async () => (await db.getFirstAsync<{ id: string }>('SELECT id FROM v_expenses'))!.id;
  let s = (await entryForFix(db, 'expenses', await live()))!;
  expect(await saveEntryFix(db, w, s, entryFromStored(s))).toBe(false);
  await saveEntryFix(db, w, s, setEntryAmount(entryFromStored(s), 250000));
  expect(await savingsBalance(db, END)).toBe(50000);
  s = (await entryForFix(db, 'expenses', await live()))!;
  await saveEntryFix(db, w, s, setEntryItem(entryFromStored(s), 'চা'));
  expect(await savingsBalance(db, END)).toBe(300000);
  expect((await cashDay(db, day)).flows).toMatchObject({ expenses: 250000, savingsPaid: 0 });
});

it('a rent saved before this (cash) stays cash when its amount is fixed', async () => {
  const { db, w, day } = await shop();
  const id = await spend(db, w, VAN);
  const s = { ...(await entryForFix(db, 'expenses', id))!, item: 'দোকান ভাড়া' };
  await saveEntryFix(db, w, s, setEntryAmount(entryFromStored(s), 500));
  expect((await cashDay(db, day)).flows).toMatchObject({ expenses: 500, savingsPaid: 0 });
});

it('a bill saved as cash by an older app moves to সঞ্চয়, once; other খরচ, and bills from before the rule, stay', async () => {
  const { db, w, day } = await shop();
  await db.runAsync(
    `INSERT INTO expenses (id, item, amount_poisha, device_name, device_id, created_at, updated_at)
     VALUES ('old', 'দোকান ভাড়া', 700, 'x', 'dev-other', 1000, 1000)`,
  );
  // its amount fixed today: still from before the rule
  const o = (await entryForFix(db, 'expenses', 'old'))!;
  await saveEntryFix(db, w, o, setEntryAmount(entryFromStored(o), 800));
  await spend(db, w, VAN);
  const t = w.now();
  await db.runAsync(
    `INSERT INTO expenses (id, item, amount_poisha, device_name, device_id, created_at, updated_at)
     VALUES ('bill', 'কারেন্ট বিল', 20000, 'x', 'dev-other', ?, ?)`,
    t,
    t,
  );
  expect((await cashDay(db, day)).flows).toMatchObject({ expenses: 23000, savingsPaid: 0 });
  expect(await moveToSavings(db, w, 2000)).toEqual([{ id: 'bill', item: 'কারেন্ট বিল', mine: false }]);
  expect((await cashDay(db, day)).flows).toMatchObject({ expenses: 3000, savingsPaid: 20000 });
  expect(await savingsBalance(db, END)).toBe(280000);
  expect(await moveToSavings(db, w, 2000)).toEqual([]);
});

it('moving never opens a transaction (it runs beside saves on the same connection), so a save under way is kept', async () => {
  const { db, w, day } = await shop();
  await spend(db, w, VAN);
  await db.runAsync("INSERT INTO expenses (id, item, amount_poisha, device_name, device_id, created_at, updated_at) VALUES ('bill', 'কারেন্ট বিল', 20000, 'x', 'o', 5000, 5000)");
  await db.withTransactionAsync(async () => {
    await db.runAsync("INSERT INTO expenses (id, item, amount_poisha, device_name, device_id, created_at, updated_at) VALUES ('tea', 'চা', 1000, 'x', 'o', 5000, 5000)");
    expect(await moveToSavings(db, w, 2000)).toHaveLength(1);
  });
  expect(await db.getFirstAsync("SELECT COUNT(*) AS n FROM v_expenses WHERE id = 'tea'")).toEqual({ n: 1 });
  expect(await savingsBalance(db, END)).toBe(280000);
  expect((await cashDay(db, day)).flows.expenses).toBe(3000);
});
