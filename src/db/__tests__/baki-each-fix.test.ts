/**
 * বাকি said with a price each ("দুইটা আচার ১০ টাকা করে") were saved Dec 17–20 as count × price.
 * fixMultipliedBaki writes the amount said back, as a correction row.
 */
import { entryFromFixed, setEntryNote } from '../../domain/entry';
import { entryFromStored } from '../../domain/fix';
import { parseFixed } from '../../parser/fixed';
import { FakeCloud } from '../../sync/__tests__/fakeRemote';
import { createVoiceLog, customerByName, customerHistory, ensureDevice, entryForFix, fixMultipliedBaki, saveEntry, saveEntryFix } from '../repo';
import { migratedDb, testWriter } from './nodeDb';
import { DAY0, phoneOf, syncPhone } from './shopHelpers';

type Db = Awaited<ReturnType<typeof migratedDb>>;
type W = ReturnType<typeof testWriter>;
const ctx = { knownCustomers: ['সাজু', 'মাইদুল'] };

/** A spoken বাকি as saved: `taka` = what the old count × price rule made of it. */
async function baki(db: Db, w: W, said: string, taka?: number) {
  const d = entryFromFixed(parseFixed(said, ctx), { products: new Map(), knownCustomers: ctx.knownCustomers })!;
  const log = await createVoiceLog(db, w, { transcript: said, source: 'voice', contextTab: 'baki' });
  return saveEntry(db, w, taka === undefined ? d : { ...d, amountPoisha: taka * 100 }, log, []);
}

async function shop() {
  const db = await migratedDb();
  const w = testWriter();
  await ensureDevice(db, w, 'owner');
  return { db, w };
}

const balance = async (db: Db, name: string) => (await customerByName(db, name))!.balance_poisha;

describe('fixMultipliedBaki', () => {
  it('a বাকি saved as count × price gets the amount said; the original row stays as it was', async () => {
    const { db, w } = await shop();
    const id = await baki(db, w, 'মাইদুল দুইটা আচার ১০ টাকা করে বাকি', 20);
    await baki(db, w, 'সাজু বাকি ২ কেজি আটা ৫৫ টাকা করে', 110);
    await baki(db, w, 'সাজু বাকি ১০০ টাকা');
    expect(await balance(db, 'মাইদুল')).toBe(2000);
    expect(await balance(db, 'সাজু')).toBe(21000);

    expect(await fixMultipliedBaki(db, w)).toBe(2);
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
    expect(await fixMultipliedBaki(db, w)).toBe(1);
    expect(await fixMultipliedBaki(db, w)).toBe(0);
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

    expect(await fixMultipliedBaki(db, w)).toBe(1);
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
    expect(await fixMultipliedBaki(b.db, b.w)).toBe(0);
    expect(await fixMultipliedBaki(a.db, a.w)).toBe(1);
    await syncPhone(a);
    await syncPhone(b);
    expect(await balance(b.db, 'মাইদুল')).toBe(1000);
    expect(await fixMultipliedBaki(b.db, b.w)).toBe(0);
  });
});
