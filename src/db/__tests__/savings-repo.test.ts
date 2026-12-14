/** সঞ্চয় on real SQLite: one per day, edited by correction rows, out of হাতে ক্যাশ, in the month. */
import { dayStart } from '../../domain/cash';
import { cashDay, daySavings, ensureDevice, saveDayClose, saveSetup, savingsIn, setDaySavings, type Writer } from '../repo';
import { migratedDb } from './nodeDb';

const D1 = '2026-11-12';
const D2 = '2026-11-13';
const at = (date: string, h: number) => dayStart(date) + h * 3_600_000;

function clock(start: number) {
  let t = start;
  let n = 0;
  const w: Writer & { set(ms: number): void } = {
    deviceId: 'dev-1',
    deviceName: 'আব্বু',
    newId: () => `id-${++n}`,
    now: () => (t += 1000),
    set: (ms) => {
      t = ms;
    },
  };
  return w;
}

async function shop() {
  const db = await migratedDb();
  const w = clock(at(D1, 8));
  await ensureDevice(db, w, 'owner');
  await saveSetup(db, w, { shopName: 'দোকান', deviceName: 'আব্বু', role: 'owner', openingCashPoisha: 500000 }, D1);
  return { db, w };
}

describe('সঞ্চয়', () => {
  it('lowers the day’s cash in hand; a change is a correction row; 0 takes it away', async () => {
    const { db, w } = await shop();
    expect(await daySavings(db, D1)).toBe(0);
    await setDaySavings(db, w, D1, 50000, at(D1, 20));
    expect(await daySavings(db, D1)).toBe(50000);
    expect(await cashDay(db, D1)).toMatchObject({ expectedPoisha: 450000, flows: { savings: 50000 } });

    await setDaySavings(db, w, D1, 70000, at(D1, 21)); // edited later
    expect(await daySavings(db, D1)).toBe(70000);
    expect(db.raw.prepare('SELECT amount_poisha, voided, corrects_id IS NOT NULL AS fix FROM savings ORDER BY created_at').all()).toEqual([
      { amount_poisha: 50000, voided: 0, fix: 0 },
      { amount_poisha: 70000, voided: 0, fix: 1 },
    ]);
    expect((await cashDay(db, D1)).expectedPoisha).toBe(430000);

    await setDaySavings(db, w, D1, 0, at(D1, 22));
    expect(await daySavings(db, D1)).toBe(0);
    expect((await cashDay(db, D1)).expectedPoisha).toBe(500000);
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM savings').get()).toEqual({ n: 3 });
    // nothing to take away: nothing written
    await setDaySavings(db, w, D1, 0, at(D1, 22));
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM savings').get()).toEqual({ n: 3 });
  });

  it('an earlier day’s সঞ্চয় lowers that day and every day after', async () => {
    const { db, w } = await shop();
    w.set(at(D2, 10));
    await setDaySavings(db, w, D1, 30000, at(D1, 20));
    expect((await cashDay(db, D1)).expectedPoisha).toBe(470000);
    expect(await cashDay(db, D2)).toMatchObject({ openingPoisha: 470000, source: 'carry' });
  });

  it('saved after দিন শেষ: the counted cash still had it, so the next day opens without it', async () => {
    const { db, w } = await shop();
    w.set(at(D1, 21));
    await saveDayClose(db, w, await cashDay(db, D1), {}, 500000);
    w.set(at(D1, 21) + 60_000);
    await setDaySavings(db, w, D1, 50000, w.now());
    expect(await cashDay(db, D2)).toMatchObject({ openingPoisha: 450000, source: 'close' });
  });

  it('saved before দিন শেষ: the count is already without it, not taken twice', async () => {
    const { db, w } = await shop();
    w.set(at(D1, 20));
    await setDaySavings(db, w, D1, 50000, w.now());
    w.set(at(D1, 21));
    await saveDayClose(db, w, await cashDay(db, D1), {}, 450000);
    expect(await cashDay(db, D2)).toMatchObject({ openingPoisha: 450000, source: 'close' });
  });

  it('the month’s rows for মাসের হিসাব; a cancelled one is left out', async () => {
    const { db, w } = await shop();
    await setDaySavings(db, w, D1, 50000, at(D1, 20));
    await setDaySavings(db, w, D2, 20000, at(D2, 20));
    expect(await savingsIn(db, dayStart('2026-11-01'), dayStart('2026-12-01'))).toEqual([
      { at: at(D1, 20), amountPoisha: 50000 },
      { at: at(D2, 20), amountPoisha: 20000 },
    ]);
    await setDaySavings(db, w, D2, 0, at(D2, 21));
    expect(await savingsIn(db, dayStart('2026-11-01'), dayStart('2026-12-01'))).toHaveLength(1);
  });
});
