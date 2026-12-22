/**
 * Dec 22: entries made after দিন শেষ করুন the same day were lost from the next day's opening
 * cash (it was only the counted cash). Now what happened after the count is added to it. What
 * happened before the count, even if fixed or written later, was already in the drawer.
 */
import { addDays, businessDate, dayStart } from '../../domain/cash';
import { entryFromFixed, setEntryAmount, withEntryCustomer } from '../../domain/entry';
import { entryFromStored } from '../../domain/fix';
import { parseFixed } from '../../parser';
import { cashDay, createVoiceLog, ensureDevice, goodsSaleForFix, saveAdjustment, saveDayClose, saveEntry, saveEntryFix, saveSetup, setDaySavings, voidEntry, type Db, type Writer } from '../repo';
import { migratedDb } from './nodeDb';
import { writerFor } from './shopHelpers';

const DAY = '2025-11-13';
const NEXT = addDays(DAY, 1);
const at = (h: number, m = 0) => dayStart(DAY) + (h * 60 + m) * 60_000;

async function shop() {
  const db = await migratedDb();
  const w = writerFor('a', at(9));
  await ensureDevice(db, w, 'owner');
  await saveSetup(db, w, { shopName: 'দোকান', deviceName: 'a', role: 'owner', openingCashPoisha: 100000 }, DAY);
  return { db, w };
}

async function say(db: Db, w: Writer, said: string, entryAt: number | null = null) {
  let d = entryFromFixed(parseFixed(said), { products: new Map(), knownCustomers: [] })!;
  if (d.customerName) d = withEntryCustomer(d, d.customerName, true);
  const log = await createVoiceLog(db, w, { transcript: said, source: 'voice', contextTab: 'sale' });
  return saveEntry(db, w, d, log, [], entryAt);
}

const close = async (db: Db, w: Writer, counted: number) => saveDayClose(db, w, await cashDay(db, DAY), {}, counted);
const opening = async (db: Db, date = NEXT) => (await cashDay(db, date)).openingPoisha;

describe('entries after দিন শেষ', () => {
  it('cash in and out after the count moves the next opening; বাকি does not', async () => {
    const { db, w } = await shop();
    w.set(at(20));
    await close(db, w, 100000);
    expect(await opening(db)).toBe(100000);
    await say(db, w, 'নগদ বিক্রি ২০০ টাকা');
    await say(db, w, 'সাজু ৫০ টাকা জমা দিয়েছে');
    await say(db, w, 'চা নাস্তা খরচ ৩০ টাকা');
    await say(db, w, 'সাজু বাকি ৫০০ টাকা');
    expect(businessDate(w.now())).toBe(DAY);
    expect(await opening(db)).toBe(122000);
    // days not closed carry it on
    expect(await opening(db, addDays(DAY, 3))).toBe(122000);
  });

  it('the count is compared with the cash at the count, not with later sales', async () => {
    const { db, w } = await shop();
    w.set(at(20));
    await close(db, w, 95000);
    await say(db, w, 'নগদ বিক্রি ২০০ টাকা');
    const d = await cashDay(db, DAY);
    expect(d.expectedPoisha).toBe(120000);
    expect(d.closing).toEqual({ expectedPoisha: 100000, nextOpeningPoisha: 115000 });
  });

  it('a sale from before the count, fixed or deleted after it: the drawer was counted, no change', async () => {
    const { db, w } = await shop();
    const a = await say(db, w, 'নগদ বিক্রি ২০০ টাকা');
    const b = await say(db, w, 'নগদ বিক্রি ৭০ টাকা');
    w.set(at(20));
    await close(db, w, 130000);
    const s = (await goodsSaleForFix(db, a))!;
    await saveEntryFix(db, w, s, setEntryAmount(entryFromStored(s), 30000));
    await voidEntry(db, w, 'sales', b);
    expect(await opening(db)).toBe(130000);
    // what was expected at the count follows the fixes
    expect((await cashDay(db, DAY)).closing?.expectedPoisha).toBe(130000);
  });

  it('said before the count but saved after it (offline 🎤): no change', async () => {
    const { db, w } = await shop();
    w.set(at(20));
    await close(db, w, 100000);
    await say(db, w, 'নগদ বিক্রি ২০০ টাকা', at(19));
    expect(await opening(db)).toBe(100000);
  });

  it('a sale after the count, then fixed or deleted: its latest version counts', async () => {
    const { db, w } = await shop();
    w.set(at(20));
    await close(db, w, 100000);
    const a = await say(db, w, 'নগদ বিক্রি ২০০ টাকা');
    const s = (await goodsSaleForFix(db, a))!;
    await saveEntryFix(db, w, s, setEntryAmount(entryFromStored(s), 5000));
    expect(await opening(db)).toBe(105000);
    await voidEntry(db, w, 'sales', a);
    expect(await opening(db)).toBe(100000);
  });

  it('counted again: only what came after the last count is added', async () => {
    const { db, w } = await shop();
    w.set(at(20));
    await close(db, w, 100000);
    await say(db, w, 'নগদ বিক্রি ২০০ টাকা');
    w.set(at(21));
    await close(db, w, 120000);
    expect(await opening(db)).toBe(120000);
    await say(db, w, 'নগদ বিক্রি ১০ টাকা');
    expect(await opening(db)).toBe(121000);
  });

  it('হাতে ক্যাশ set by hand after the count is the cash from then on, later sales added', async () => {
    const { db, w } = await shop();
    w.set(at(20));
    await close(db, w, 95000); // ৳৫০ short: home still says ৳১০০০
    await say(db, w, 'নগদ বিক্রি ২০০ টাকা');
    await saveAdjustment(db, w, 'cash', 120000, 118000);
    expect(await opening(db)).toBe(118000);
    await say(db, w, 'নগদ বিক্রি ১০ টাকা');
    expect(await opening(db)).toBe(119000);
  });

  it('সঞ্চয় after the count is taken off once', async () => {
    const { db, w } = await shop();
    w.set(at(20));
    await close(db, w, 100000);
    await say(db, w, 'নগদ বিক্রি ২০০ টাকা');
    await setDaySavings(db, w, DAY, 30000, w.now());
    expect(await opening(db)).toBe(90000);
    expect((await cashDay(db, DAY)).closing).toEqual({ expectedPoisha: 100000, nextOpeningPoisha: 90000 });
  });

  it('the next day’s own sales are not in its opening', async () => {
    const { db, w } = await shop();
    w.set(at(20));
    await close(db, w, 100000);
    w.set(dayStart(NEXT) + 9 * 3_600_000);
    await say(db, w, 'নগদ বিক্রি ২০০ টাকা');
    const d = await cashDay(db, NEXT);
    expect([d.openingPoisha, d.expectedPoisha, d.closing]).toEqual([100000, 120000, null]);
  });
});
