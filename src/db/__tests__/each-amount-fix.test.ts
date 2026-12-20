/**
 * বাকি, নগদ বিক্রি and মাল কেনা said with a price each ("দুইটা আচার ১০ টাকা করে") were saved
 * Dec 17–20 as count × price. fixMultipliedAmounts writes the amount said back, as a correction row.
 */
import { entryFromFixed, setEntryNote } from '../../domain/entry';
import { entryFromStored } from '../../domain/fix';
import { parseFixed } from '../../parser/fixed';
import { FakeCloud } from '../../sync/__tests__/fakeRemote';
import { createVoiceLog, customerByName, customerHistory, ensureDevice, entryForFix, fixMultipliedAmounts, saveEntry, saveEntryFix } from '../repo';
import { migratedDb, testWriter } from './nodeDb';
import { DAY0, phoneOf, syncPhone } from './shopHelpers';

type Db = Awaited<ReturnType<typeof migratedDb>>;
type W = ReturnType<typeof testWriter>;
const ctx = { knownCustomers: ['সাজু', 'মাইদুল'] };
const none = { baki: 0, sale: 0, purchase: 0 };

/** A spoken বাকি as saved: `taka` = what the old count × price rule made of it. */
async function baki(db: Db, w: W, said: string, taka?: number, tab: 'baki' | 'sale' | 'purchase' = 'baki') {
  const d = entryFromFixed(parseFixed(said, ctx), { products: new Map(), knownCustomers: ctx.knownCustomers })!;
  const log = await createVoiceLog(db, w, { transcript: said, source: 'voice', contextTab: tab });
  return saveEntry(db, w, taka === undefined ? d : { ...d, amountPoisha: taka * 100 }, log, []);
}

async function shop() {
  const db = await migratedDb();
  const w = testWriter();
  await ensureDevice(db, w, 'owner');
  return { db, w };
}

const balance = async (db: Db, name: string) => (await customerByName(db, name))!.balance_poisha;

describe('fixMultipliedAmounts', () => {
  it('নগদ বিক্রি and মাল কেনা saved as count × price get the amount said; cash follows', async () => {
    const { db, w } = await shop();
    const sale = await baki(db, w, 'নগদ বিক্রি দুইটা আচার ১০ টাকা করে', 20, 'sale');
    await baki(db, w, '৫ কেজি চাল ৬০ টাকা করে কেনা হয়েছে', 300, 'purchase');
    await baki(db, w, 'নগদ বিক্রি দুইটা আচার ১০ টাকা', undefined, 'sale');
    await baki(db, w, '৫০০ টাকার ৫ কেজি চাল কেনা হয়েছে', undefined, 'purchase');
    const sales = async () => (await db.getFirstAsync<{ n: number }>('SELECT SUM(amount_poisha) AS n FROM v_sales'))!.n;
    const bought = async () => (await db.getFirstAsync<{ n: number }>('SELECT SUM(total_poisha) AS n FROM v_purchases'))!.n;
    expect([await sales(), await bought()]).toEqual([3000, 80000]);

    expect(await fixMultipliedAmounts(db, w)).toEqual({ ...none, sale: 1, purchase: 1 });
    expect([await sales(), await bought()]).toEqual([2000, 56000]);
    expect(await db.getFirstAsync('SELECT amount_poisha, sell_price_poisha, note FROM v_sales WHERE corrects_id = ?', sale)).toEqual({
      amount_poisha: 1000, sell_price_poisha: 1000, note: 'দুইটা আচার',
    });
    // the original is kept; nothing more to fix
    expect(await db.getFirstAsync('SELECT amount_poisha FROM sales WHERE id = ?', sale)).toEqual({ amount_poisha: 2000 });
    expect(await fixMultipliedAmounts(db, w)).toEqual(none);
  });

  it('a বাকি saved as count × price gets the amount said; the original row stays as it was', async () => {
    const { db, w } = await shop();
    const id = await baki(db, w, 'মাইদুল দুইটা আচার ১০ টাকা করে বাকি', 20);
    await baki(db, w, 'সাজু বাকি ২ কেজি আটা ৫৫ টাকা করে', 110);
    await baki(db, w, 'সাজু বাকি ১০০ টাকা');
    expect(await balance(db, 'মাইদুল')).toBe(2000);
    expect(await balance(db, 'সাজু')).toBe(21000);

    expect(await fixMultipliedAmounts(db, w)).toEqual({ ...none, baki: 2 });
    expect(await balance(db, 'মাইদুল')).toBe(1000);
    expect(await balance(db, 'সাজু')).toBe(15500);
    // never edited: the old row is still there, a new row corrects it; goods and clip stay
    expect(await db.getFirstAsync('SELECT amount_poisha FROM ledger WHERE id = ?', id)).toEqual({ amount_poisha: 2000 });
    const [line] = await customerHistory(db, (await customerByName(db, 'মাইদুল'))!.id);
    expect(line).toMatchObject({ amount_poisha: 1000, note: 'দুইটা আচার' });
    expect(line!.transcript).toContain('আচার');
  });

  it('runs again without changing anything; new বাকি (amount as said) are left alone', async () => {
    const { db, w } = await shop();
    await baki(db, w, 'মাইদুল ১০ টাকার দুইটা আচার বাকি', 20);
    await baki(db, w, 'সাজু বাকি দুইটা আচার ১০ টাকা করে');
    expect(await fixMultipliedAmounts(db, w)).toEqual({ ...none, baki: 1 });
    expect(await fixMultipliedAmounts(db, w)).toEqual(none);
    expect(await balance(db, 'সাজু')).toBe(1000);
  });

  it('an amount fixed by hand (✏️) is kept; a goods-only ✏️ still gets the said amount', async () => {
    const { db, w } = await shop();
    const a = await baki(db, w, 'মাইদুল দুইটা আচার ১০ টাকা করে বাকি', 20);
    const sa = (await entryForFix(db, 'ledger', a))!;
    await saveEntryFix(db, w, sa, { ...entryFromStored(sa), amountPoisha: 2500 });
    const b = await baki(db, w, 'সাজু বাকি ২ কেজি আটা ৫৫ টাকা করে', 110);
    const sb = (await entryForFix(db, 'ledger', b))!;
    await saveEntryFix(db, w, sb, setEntryNote(entryFromStored(sb), '২ কেজি লাল আটা'));

    expect(await fixMultipliedAmounts(db, w)).toEqual({ ...none, baki: 1 });
    expect(await balance(db, 'মাইদুল')).toBe(2500);
    expect(await balance(db, 'সাজু')).toBe(5500);
  });

  it("only this phone's own clips: the other phone gets the fix by sync and never fixes it again", async () => {
    const cloud = new FakeCloud();
    const a = await phoneOf('A', cloud);
    const b = await phoneOf('B', cloud, 'shop-uid', DAY0 + 5000);
    await baki(a.db, a.w, 'মাইদুল দুইটা আচার ১০ টাকা করে বাকি', 20);
    await syncPhone(a);
    await syncPhone(b);
    expect(await fixMultipliedAmounts(b.db, b.w)).toEqual(none);
    expect(await fixMultipliedAmounts(a.db, a.w)).toEqual({ ...none, baki: 1 });
    await syncPhone(a);
    await syncPhone(b);
    expect(await balance(b.db, 'মাইদুল')).toBe(1000);
    expect(await fixMultipliedAmounts(b.db, b.w)).toEqual(none);
  });
});
