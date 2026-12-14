/** খাতা › মোট হিসাব ঠিক করুন (v20): a day's total বিক্রি / বাকি / জমা / খরচ set by hand. */
import { dayStart, today } from '../../domain/cash';
import { dayFixAt, dayFixRows } from '../../domain/dayFix';
import { buildHistory, daySummary, historyLine, matchesFilter } from '../../domain/history';
import { monthSummary } from '../../domain/month';
import { soldRows, soldTotal } from '../../domain/sold';
import { FakeCloud } from '../../sync/__tests__/fakeRemote';
import { cashFlows, customerByName, historyRows, profitInput, saveDayFix, todayTotals, voidEntry, restoreEntry } from '../repo';
import { DAY0, asNewCustomer, enter, phoneOf, sell, syncPhone, type Phone } from './shopHelpers';

const D1 = today(DAY0);
const at = (hour: number) => dayStart(D1) + hour * 3_600_000;
const END = dayStart(D1) + 86_400_000;

const dayOf = async (p: Phone) => buildHistory(await historyRows(p.db, dayStart(D1), END));

async function shopDay(p: Phone) {
  p.w.set(at(9));
  await sell(p.db, p.w, 'চাল ২ কেজি ১২০ টাকা');
  await enter(p.db, p.w, 'সাজু ৩০০ টাকা বাকি', 'ledger', asNewCustomer);
  await enter(p.db, p.w, 'সাজু ১০০ টাকা জমা', 'ledger');
  await enter(p.db, p.w, 'চা খরচ ৫০ টাকা', 'expense');
}

describe('a day’s totals set by hand', () => {
  it('each of the four: the খাতা tile shows the number set; the row says old → new', async () => {
    const p = await phoneOf('A', null);
    await shopDay(p);
    const before = daySummary(await dayOf(p));
    // বিক্রি = sales + জমা (cash.settleDay)
    expect(before).toEqual({ salesPoisha: 22000, bakiPoisha: 30000, jomaPoisha: 10000, outPoisha: 5000 });
    p.w.set(at(20));
    await saveDayFix(p.db, p.w, 'baki', 30000, 45000, dayFixAt(D1, at(20)));
    await saveDayFix(p.db, p.w, 'expense', 5000, 20000, dayFixAt(D1, at(20)));
    await saveDayFix(p.db, p.w, 'sales', 22000, 25000, dayFixAt(D1, at(20)));
    const items = await dayOf(p);
    expect(daySummary(items)).toEqual({ salesPoisha: 25000, bakiPoisha: 45000, jomaPoisha: 10000, outPoisha: 20000 });
    const baki = items.find((i) => i.kind === 'baki_fix')!;
    expect(historyLine(baki)).toMatchObject({ title: 'বাকি ঠিক করা', old: '৳ ৩০০', now: '৳ ৪৫০' });
    expect(matchesFilter(baki, 'baki')).toBe(true);
    expect(matchesFilter(items.find((i) => i.kind === 'expense_fix')!, 'expense')).toBe(true);
    expect(dayFixRows(daySummary(items)).map((r) => r.poisha)).toEqual([25000, 45000, 10000, 20000, 0]);
  });

  it('জমা: বিক্রি follows (জমা counts in বিক্রি); the আজকের বিক্রি list matches', async () => {
    const p = await phoneOf('A', null);
    await shopDay(p);
    await saveDayFix(p.db, p.w, 'joma', 10000, 30000, dayFixAt(D1, at(20)));
    const items = await dayOf(p);
    expect(daySummary(items)).toMatchObject({ salesPoisha: 42000, jomaPoisha: 30000 });
    expect(soldTotal(soldRows(items))).toBe(42000);
  });

  it('totals only: হাতে ক্যাশ and customers’ বাকি stay; লাভ follows বিক্রি and খরচ', async () => {
    const p = await phoneOf('A', null);
    await shopDay(p);
    const cashBefore = await cashFlows(p.db, dayStart(D1), END);
    const balance = (await customerByName(p.db, 'সাজু'))!.balance_poisha;
    expect(balance).toBe(20000);
    const profitBefore = await profitInput(p.db, dayStart(D1), END);
    await saveDayFix(p.db, p.w, 'baki', 30000, 0, dayFixAt(D1, at(20)));
    await saveDayFix(p.db, p.w, 'joma', 10000, 0, dayFixAt(D1, at(20)));
    await saveDayFix(p.db, p.w, 'expense', 5000, 8000, dayFixAt(D1, at(20)));
    await saveDayFix(p.db, p.w, 'sales', 12000, 20000, dayFixAt(D1, at(20)));
    const cash = await cashFlows(p.db, dayStart(D1), END);
    expect({ ...cash, sales: 0 }).toEqual({ ...cashBefore, sales: 0 });
    expect((await customerByName(p.db, 'সাজু'))!.balance_poisha).toBe(balance);
    const profit = await profitInput(p.db, dayStart(D1), END);
    expect(profit.salesPoisha).toBe(profitBefore.salesPoisha + 8000);
    expect(profit.expensesPoisha).toBe(profitBefore.expensesPoisha + 3000);
  });

  it('today: the home tiles (আজ বিক্রি / আজ বাকি) follow', async () => {
    const p = await phoneOf('A', null);
    await shopDay(p);
    expect(await todayTotals(p.db, dayStart(D1))).toEqual({ sales: 22000, baki: 30000 });
    await saveDayFix(p.db, p.w, 'baki', 30000, 50000, at(20));
    await saveDayFix(p.db, p.w, 'joma', 10000, 15000, at(20));
    expect(await todayTotals(p.db, dayStart(D1))).toEqual({ sales: 27000, baki: 50000 });
  });

  it('an earlier day only: the next day and the month follow', async () => {
    const p = await phoneOf('A', null);
    await shopDay(p);
    await saveDayFix(p.db, p.w, 'baki', 30000, 100000, dayFixAt(D1, at(20) + 40 * 86_400_000));
    const next = buildHistory(await historyRows(p.db, END, END + 86_400_000));
    expect(daySummary(next).bakiPoisha).toBe(0);
    const month = monthSummary(await dayOf(p), D1.slice(0, 7), D1);
    expect(month.total.bakiPoisha).toBe(100000);
  });

  it('মুছুন voids it (totals go back); ফেরত আনুন brings it back', async () => {
    const p = await phoneOf('A', null);
    await shopDay(p);
    const id = await saveDayFix(p.db, p.w, 'expense', 5000, 20000, dayFixAt(D1, at(20)));
    await voidEntry(p.db, p.w, 'total_fixes', id);
    expect(daySummary(await dayOf(p)).outPoisha).toBe(5000);
    await restoreEntry(p.db, p.w, 'total_fixes', id);
    expect(daySummary(await dayOf(p)).outPoisha).toBe(20000);
  });

  it('syncs: the other phone shows the same totals', async () => {
    const cloud = new FakeCloud();
    const a = await phoneOf('A', cloud);
    const b = await phoneOf('B', cloud, 'shop-uid', DAY0 + 5000);
    await shopDay(a);
    await saveDayFix(a.db, a.w, 'baki', 30000, 45000, dayFixAt(D1, at(20)));
    await syncPhone(a);
    await syncPhone(b);
    expect(daySummary(await dayOf(b))).toEqual(daySummary(await dayOf(a)));
    expect(daySummary(await dayOf(b)).bakiPoisha).toBe(45000);
  });

  it('a target a newer app added is ignored', async () => {
    const p = await phoneOf('A', null);
    await shopDay(p);
    const before = daySummary(await dayOf(p));
    await p.db.runAsync(
      "INSERT INTO total_fixes (id, target, from_poisha, to_poisha, amount_poisha, entry_at, device_name, device_id, created_at, updated_at) VALUES ('x1', 'profit', 0, 5, 5, ?, 'A', 'dev-A', ?, ?)",
      at(20), at(20), at(20),
    );
    expect(daySummary(await dayOf(p))).toEqual(before);
  });
});
