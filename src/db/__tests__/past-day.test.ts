/** খাতা › এই দিনে যোগ করুন: entries said today for an earlier day are saved on that day. */
import { dayStart, pastEntryAt } from '../../domain/cash';
import { buildHistory, daySummary } from '../../domain/history';
import { cashDay, historyRows, saveSetup } from '../repo';
import { asNewCustomer, enter, phoneOf } from './shopHelpers';

const D_OLD = '2025-10-03'; // an earlier month
const at = (date: string, h: number) => dayStart(date) + h * 3_600_000;

it('a sale, a বাকি and a খরচ said now for an earlier day land on that day, not today', async () => {
  const { db, w } = await phoneOf('আব্বু', null, 'shop-uid', at('2025-10-01', 8));
  await saveSetup(db, w, { shopName: 'দোকান', deviceName: 'আব্বু', role: 'owner', openingCashPoisha: 100000 }, '2025-10-01');
  const now = at('2025-12-14', 10);
  const t = pastEntryAt(D_OLD, now)!;
  expect(t).toBe(at(D_OLD, 12));
  await enter(db, w, 'বিদ্যুৎ বিল ৩০০ টাকা খরচ', 'expense', undefined, t);
  await enter(db, w, 'করিম ৫০ টাকা জমা', 'ledger', asNewCustomer, t);

  const day = buildHistory(await historyRows(db, dayStart(D_OLD), dayStart('2025-10-04')));
  expect(day.map((i) => i.created_at)).toEqual([t, t]);
  expect(daySummary(day)).toMatchObject({ outPoisha: 30000, jomaPoisha: 5000 });
  expect(await historyRows(db, dayStart('2025-12-14'), dayStart('2025-12-15'))).toHaveLength(0);
  // that day's cash, and every day after it
  expect((await cashDay(db, D_OLD)).flows).toMatchObject({ expenses: 30000, joma: 5000 });
  expect((await cashDay(db, '2025-10-04')).openingPoisha).toBe(100000 - 30000 + 5000);
});
