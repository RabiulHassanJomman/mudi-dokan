/** মাল কেনা: the card asks where the money comes from, হাতে ক্যাশ or সঞ্চয় (Dec 26, user asked). */
import { boughtLine, boughtRows } from '../../domain/bought';
import { daySummaryWords, savingsOut, today } from '../../domain/cash';
import { entryFromFixed, entryFromParse, entryReadback, setEntryAmount, withFromSavings, type EntryDraft } from '../../domain/entry';
import { entryFromStored } from '../../domain/fix';
import { buildHistory, historyLine } from '../../domain/history';
import { recentLine } from '../../domain/recent';
import { parseFixed } from '../../parser';
import { cashDay, createVoiceLog, ensureDevice, entryForFix, historyRows, recentEntries, saveEntry, saveEntryFix, saveSetup, savingsBalance, setDaySavings, voidEntry, type Db, type Writer } from '../repo';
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
const ctx = { products: new Map(), knownCustomers: [] };
const goods = () => entryFromFixed(parseFixed('আলু কিনলাম ১০০০ টাকা'), ctx)!;
const withProduct = () =>
  entryFromParse({ intent: 'purchase', confidence: 'high', missing: [], raw: '', normalized: '', product: 'চাল', quantity: { value: 10, unit: 'kg' }, amount: 500 }, ctx)!;
const save = async (db: Db, w: Writer, d: EntryDraft) => saveEntry(db, w, d, await createVoiceLog(db, w, { transcript: 'x', source: 'voice', contextTab: 'purchase' }), []);

it('the card starts on হাতে ক্যাশ; সঞ্চয় is chosen, said, and can be put back; other kinds have no choice', () => {
  const d = goods();
  expect(d.fromSavings).toBeUndefined();
  const s = withFromSavings(d, true);
  expect(entryReadback(s)).toContain('সঞ্চয় থেকে যাবে। ঠিক আছে?');
  expect(entryReadback(withFromSavings(withProduct(), true))).toContain('সঞ্চয় থেকে যাবে। ঠিক আছে?');
  expect(withFromSavings(setEntryAmount(s, 5000), false)).toEqual(setEntryAmount(d, 5000));
  expect(setEntryAmount(s, 5000).fromSavings).toBe(true);
  const baki = { ...d, kind: 'baki' as const };
  expect(withFromSavings(baki, true)).toBe(baki);
});

it('both kinds of কেনা: from ক্যাশ lowers the cash, from সঞ্চয় lowers সঞ্চয় only', async () => {
  const { db, w, day } = await shop();
  await save(db, w, goods());
  await save(db, w, withFromSavings(goods(), true));
  await save(db, w, withFromSavings(withProduct(), true));
  const c = await cashDay(db, day);
  expect(c.flows).toMatchObject({ cashPurchases: 100000, savingsPurchases: 150000, expenses: 0, savingsPaid: 0 });
  expect(savingsOut(c.flows)).toBe(150000);
  expect(c.expectedPoisha).toBe(1000000 - 300000 - 100000);
  expect(await savingsBalance(db, END)).toBe(150000);
  const words = daySummaryWords(c.flows, c.expectedPoisha);
  expect(words).toContain('খরচ ০।');
  expect(words).toContain('মাল কেনা ২৫০০। এর মধ্যে সঞ্চয় থেকে ১৫০০।');
});

it('the rows say সঞ্চয় থেকে; a cash one looks as before', async () => {
  const { db, w } = await shop();
  await save(db, w, goods());
  await save(db, w, withFromSavings(goods(), true));
  const recent = (await recentEntries(db, 5)).map((e) => recentLine(e));
  expect(recent.map((l) => l.detail).sort()).toEqual(['কেনা', 'কেনা · সঞ্চয় থেকে']);
  expect(recent.map((l) => l.words).sort()).toEqual(['কেনা: আলু, ১০০০ টাকা, সঞ্চয় থেকে।', 'কেনা: আলু, ১০০০ টাকা।'].sort());
  const rows = boughtRows(buildHistory(await historyRows(db, 0, END)));
  expect(rows.map((r) => r.note).sort()).toEqual(['সঞ্চয় থেকে', null].sort());
  expect(rows.filter((r) => boughtLine(r).detail.endsWith(' · সঞ্চয় থেকে'))).toHaveLength(1);
  expect(rows.filter((r) => historyLine(r).words.includes('সঞ্চয় থেকে'))).toHaveLength(1);
});

it('✏️: switched to সঞ্চয় and back (new rows, the old kept); a changed amount keeps the choice; মুছুন gives it back', async () => {
  const { db, w, day } = await shop();
  await save(db, w, goods());
  const live = async () => (await db.getFirstAsync<{ id: string }>('SELECT id FROM v_purchases'))!.id;
  const load = async () => (await entryForFix(db, 'purchases', await live()))!;
  let s = await load();
  expect(await saveEntryFix(db, w, s, entryFromStored(s))).toBe(false);
  expect(await saveEntryFix(db, w, s, withFromSavings(entryFromStored(s), true))).toBe(true);
  expect(await savingsBalance(db, END)).toBe(200000);
  s = await load();
  expect(entryFromStored(s).fromSavings).toBe(true);
  await saveEntryFix(db, w, s, setEntryAmount(entryFromStored(s), 120000));
  expect(await savingsBalance(db, END)).toBe(180000);
  expect((await cashDay(db, day)).flows).toMatchObject({ cashPurchases: 0, savingsPurchases: 120000 });
  await voidEntry(db, w, 'purchases', await live());
  expect(await savingsBalance(db, END)).toBe(300000);
  expect(await db.getFirstAsync('SELECT COUNT(*) AS n FROM purchases')).toEqual({ n: 4 });
});

it('✏️ on a কেনা with a product: the choice moves too, stock stays', async () => {
  const { db, w } = await shop();
  const id = await save(db, w, withProduct());
  const s = (await entryForFix(db, 'purchases', id))!;
  expect(await saveEntryFix(db, w, s, withFromSavings(entryFromStored(s), true))).toBe(true);
  expect(await savingsBalance(db, END)).toBe(250000);
  expect(await db.getFirstAsync('SELECT quantity, total_poisha FROM v_purchases')).toEqual({ quantity: 10, total_poisha: 50000 });
});
