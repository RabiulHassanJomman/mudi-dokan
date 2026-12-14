/**
 * Old বাকি lines saved before goods were kept (show only "বাকি") get their goods from the
 * sentence again, as a correction row; and every saved entry teaches its product names.
 */
import { entryFromFixed } from '../../domain/entry';
import { parseFixed } from '../../parser/fixed';
import { FakeCloud } from '../../sync/__tests__/fakeRemote';
import {
  addMissingBakiGoods, createVoiceLog, historyRows, recentEntries, customerByName, customerHistory, ensureDevice, entryForFix, knownNames, learnFromSaved,
  learnedGoods, saveEntry, saveEntryFix,
} from '../repo';
import { entryFromStored } from '../../domain/fix';
import { buildHistory, historyLine } from '../../domain/history';
import { recentLine } from '../../domain/recent';
import { setEntryNote } from '../../domain/entry';
import { migratedDb, testWriter } from './nodeDb';
import { DAY0, phoneOf, syncPhone } from './shopHelpers';

type Db = Awaited<ReturnType<typeof migratedDb>>;
type W = ReturnType<typeof testWriter>;

/** A বাকি as the old parser saved it: the sentence kept, the goods dropped. */
async function oldBaki(db: Db, w: W, said: string) {
  const d = entryFromFixed(parseFixed(said, { knownCustomers: ['সাজু'] }), { products: new Map(), knownCustomers: ['সাজু'] })!;
  const log = await createVoiceLog(db, w, { transcript: said, source: 'voice', contextTab: 'baki' });
  return saveEntry(db, w, { ...d, note: null }, log, []);
}

async function newBaki(db: Db, w: W, said: string) {
  const d = entryFromFixed(parseFixed(said, { knownCustomers: ['সাজু'] }), { products: new Map(), knownCustomers: ['সাজু'] })!;
  const log = await createVoiceLog(db, w, { transcript: said, source: 'voice', contextTab: 'baki' });
  return saveEntry(db, w, d, log, []);
}

async function shop() {
  const db = await migratedDb();
  const w = testWriter();
  await ensureDevice(db, w, 'owner');
  return { db, w };
}

describe('addMissingBakiGoods', () => {
  it('a বাকি that shows only "বাকি" gets the goods its sentence had; the original row stays as it was', async () => {
    const { db, w } = await shop();
    const id = await oldBaki(db, w, 'সাজু বাকি একটা চিকেন নাগেট আর দুইটা লেইস চিপস ৩১০ টাকা');
    await oldBaki(db, w, 'সাজু বাকি ১০০ টাকা');
    expect(await addMissingBakiGoods(db, w)).toBe(1);

    const c = (await customerByName(db, 'সাজু'))!;
    expect(c.balance_poisha).toBe(41000);
    const lines = await customerHistory(db, c.id);
    expect(lines.map((l) => l.note)).toEqual(expect.arrayContaining(['একটা চিকেন নাগেট, দুইটা লেইস চিপস', null]));
    expect(lines).toHaveLength(2);
    // never edited: the old row is still there, a new row corrects it
    expect(await db.getFirstAsync('SELECT note FROM ledger WHERE id = ?', id)).toEqual({ note: null });
    expect(await db.getFirstAsync('SELECT COUNT(*) AS n FROM ledger WHERE corrects_id = ?', id)).toEqual({ n: 1 });
    // the clip stays with the line
    expect(lines.find((l) => l.note)!.transcript).toContain('চিকেন নাগেট');
  });

  it('runs again without adding anything; lines with goods, জমা and credit sales are left alone', async () => {
    const { db, w } = await shop();
    await oldBaki(db, w, 'সাজু বাকি দুই কেজি চাল ২০০ টাকা');
    await newBaki(db, w, 'সাজু বাকি তেল ৫০০ টাকা');
    const jlog = await createVoiceLog(db, w, { transcript: 'সাজু জমা ১০০ টাকা', source: 'voice', contextTab: 'baki' });
    await saveEntry(db, w, entryFromFixed(parseFixed('সাজু জমা ১০০ টাকা', { knownCustomers: ['সাজু'] }), { products: new Map(), knownCustomers: ['সাজু'] })!, jlog, []);
    expect(await addMissingBakiGoods(db, w)).toBe(1);
    expect(await addMissingBakiGoods(db, w)).toBe(0);
  });

  it("only this phone's own clips: the other phone never fixes the same line twice", async () => {
    const cloud = new FakeCloud();
    const a = await phoneOf('A', cloud);
    const b = await phoneOf('B', cloud, 'shop-uid', DAY0 + 5000);
    await oldBaki(a.db, a.w, 'সাজু বাকি ১ কেজি চিনি ১৫০ টাকা');
    await syncPhone(a);
    await syncPhone(b);
    expect(await addMissingBakiGoods(b.db, b.w)).toBe(0);
    expect(await addMissingBakiGoods(a.db, a.w)).toBe(1);
    await syncPhone(a);
    await syncPhone(b);
    expect(await b.db.getFirstAsync("SELECT note FROM v_ledger WHERE kind = 'baki'")).toEqual({ note: '১ কেজি চিনি' });
    expect(await addMissingBakiGoods(b.db, b.w)).toBe(0);
  });
});

describe('learning product names', () => {
  it('every saved entry teaches its goods names, quantities left out; the parser gets them', async () => {
    const { db, w } = await shop();
    await newBaki(db, w, 'সাজু বাকি একটা চিকেন নাগেট আর ২ কেজি আটা ৩০০ টাকা');
    expect(await learnedGoods(db)).toEqual(['চিকেন নাগেট', 'আটা']);
    expect((await knownNames(db, { learned: true })).products).toEqual(expect.arrayContaining(['চিকেন নাগেট', 'আটা']));
    expect((await knownNames(db)).products).not.toContain('চিকেন নাগেট');
  });

  it('a ✏️ fix teaches the new names; the re-read old বাকি teaches its names too', async () => {
    const { db, w } = await shop();
    const id = await newBaki(db, w, 'সাজু বাকি তেল ৫০০ টাকা');
    const s = (await entryForFix(db, 'ledger', id))!;
    await saveEntryFix(db, w, s, setEntryNote(entryFromStored(s), '২ টা সাবান'));
    await oldBaki(db, w, 'সাজু বাকি এক প্যাকেট মরিচের গুড়া ৫০ টাকা');
    await addMissingBakiGoods(db, w);
    expect(await learnedGoods(db)).toEqual(['তেল', 'সাবান', 'মরিচের গুড়া']);
  });

  it('learnFromSaved: names from goods saved before learning started', async () => {
    const { db, w } = await shop();
    await newBaki(db, w, 'সাজু বাকি ডিম আর পাউরুটি ১২০ টাকা');
    await db.runAsync("DELETE FROM sync_meta WHERE key = 'learned_goods'");
    await learnFromSaved(db);
    expect(await learnedGoods(db)).toEqual(expect.arrayContaining(['ডিম', 'পাউরুটি']));
  });
});

it('home and খাতা show a বাকি line\'s goods under the name, and 🔊 reads them', async () => {
  const { db, w } = await shop();
  await oldBaki(db, w, 'সাজু বাকি নিয়ে সে চারটা আইসক্রিম ২১৫ টাকা');
  await addMissingBakiGoods(db, w);
  const [home] = await recentEntries(db, 1);
  expect(recentLine(home!)).toMatchObject({ title: 'সাজু', detail: 'সে চারটা আইসক্রিম', badge: 'বাকি' });
  expect(recentLine(home!).words).toBe('সাজু বাকি ২১৫ টাকা: সে চারটা আইসক্রিম।');
  const [day] = buildHistory(await historyRows(db, 0, Number.MAX_SAFE_INTEGER));
  expect(historyLine(day!)).toMatchObject({ title: 'সাজু', detail: 'সে চারটা আইসক্রিম' });
  // fixed by the re-read: খাতা marks it as a corrected line, like any ✏️ fix
  expect(day!.fixed).toBe(true);
});
