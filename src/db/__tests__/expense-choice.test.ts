/** Every খরচ asks where its money comes from, হাতে ক্যাশ or সঞ্চয় (Dec 30, user asked). */
import { today } from '../../domain/cash';
import { entryFromFixed, entryReadback, picksPaidFrom, setEntryAmount, setEntryItem, withFromSavings, type EntryDraft } from '../../domain/entry';
import { entryFromStored } from '../../domain/fix';
import { parseFixed } from '../../parser';
import { cashDay, createVoiceLog, ensureDevice, entryForFix, moveToSavings, saveEntry, saveEntryFix, saveSetup, savingsBalance, setDaySavings, type Db, type Writer } from '../repo';
import { migratedDb, testWriter } from './nodeDb';

const END = 9e15;
const draft = (said: string) => entryFromFixed(parseFixed(said), { products: new Map(), knownCustomers: [] })!;
const tea = () => draft('চা খরচ হয়েছে ৩০ টাকা');
const rent = () => draft('দোকান ভাড়া খরচ হয়েছে ২০০০ টাকা');

async function shop() {
  const db = await migratedDb();
  const w = testWriter();
  const day = today(w.now());
  await ensureDevice(db, w, 'owner');
  await saveSetup(db, w, { shopName: 'দোকান', deviceName: 'আব্বু', role: 'owner', openingCashPoisha: 1000000 }, day);
  await setDaySavings(db, w, day, 300000, w.now());
  return { db, w, day };
}
const save = async (db: Db, w: Writer, d: EntryDraft) =>
  saveEntry(db, w, d, await createVoiceLog(db, w, { transcript: 'x', source: 'voice', contextTab: 'expense' }), []);
const paidFrom = async (db: Db) => (await db.getAllAsync<{ paid_from: string | null }>('SELECT paid_from FROM v_expenses')).map((r) => r.paid_from);
const liveId = async (db: Db) => (await db.getFirstAsync<{ id: string }>('SELECT id FROM v_expenses'))!.id;

it('the card: any খরচ can be put on either; বাকি has no choice', () => {
  expect(picksPaidFrom(tea())).toBe(true);
  expect(tea().fromSavings).toBeUndefined();
  expect(rent().fromSavings).toBe(true);
  expect(entryReadback(withFromSavings(tea(), true))).toContain('সঞ্চয় থেকে যাবে।');
  expect(entryReadback(withFromSavings(rent(), false))).not.toContain('সঞ্চয়');
  const baki: EntryDraft = { ...tea(), kind: 'baki' };
  expect(picksPaidFrom(baki)).toBe(false);
  expect(withFromSavings(baki, true)).toBe(baki);
});

it('a tapped choice stays when the name or the amount is changed after it', () => {
  expect(setEntryItem(withFromSavings(tea(), false), 'দোকান ভাড়া').fromSavings).toBeUndefined();
  expect(setEntryItem(withFromSavings(rent(), true), 'চা').fromSavings).toBe(true);
  expect(setEntryAmount(withFromSavings(tea(), true), 5000).fromSavings).toBe(true);
});

it('any খরচ from সঞ্চয় lowers it, not the cash', async () => {
  const { db, w, day } = await shop();
  await save(db, w, withFromSavings(tea(), true));
  expect((await cashDay(db, day)).flows).toMatchObject({ expenses: 0, savingsPaid: 3000 });
  expect(await savingsBalance(db, END)).toBe(297000);
});

it('a rent put on হাতে ক্যাশ lowers the cash and is never moved back to সঞ্চয়', async () => {
  const { db, w, day } = await shop();
  await save(db, w, withFromSavings(rent(), false));
  expect(await moveToSavings(db, w, 0)).toEqual([]);
  const c = await cashDay(db, day);
  expect(c.flows).toMatchObject({ expenses: 200000, savingsPaid: 0 });
  expect(c.expectedPoisha).toBe(1000000 - 300000 - 200000);
  expect(await savingsBalance(db, END)).toBe(300000);
});

it('✏️ on a saved one: changed both ways, and kept when only the amount or name is fixed', async () => {
  const { db, w, day } = await shop();
  await save(db, w, rent());
  const fix = async (change: (d: EntryDraft) => EntryDraft) => {
    const s = (await entryForFix(db, 'expenses', await liveId(db)))!;
    return saveEntryFix(db, w, s, change(entryFromStored(s)));
  };
  expect(await fix((d) => withFromSavings(d, false))).toBe(true);
  expect(await moveToSavings(db, w, 0)).toEqual([]);
  expect(await fix((d) => d)).toBe(false);
  expect(await fix((d) => setEntryAmount(d, 50000))).toBe(true);
  expect(await moveToSavings(db, w, 0)).toEqual([]);
  expect((await cashDay(db, day)).flows).toMatchObject({ expenses: 50000, savingsPaid: 0 });
  expect(await fix((d) => withFromSavings(d, true))).toBe(true);
  expect(await paidFrom(db)).toEqual(['savings']);
});

it('a চা chosen from সঞ্চয় stays there when its name is fixed later', async () => {
  const { db, w } = await shop();
  await save(db, w, withFromSavings(tea(), true));
  const s = (await entryForFix(db, 'expenses', await liveId(db)))!;
  await saveEntryFix(db, w, s, setEntryItem(entryFromStored(s), 'চা নাস্তা'));
  expect(await paidFrom(db)).toEqual(['savings']);
});
