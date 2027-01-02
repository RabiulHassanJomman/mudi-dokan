/** মাসের হিসাব › সবচেয়ে বেশি বাকি: each customer's বাকি and জমা in a period, on real SQLite. */
import { dayStart, today } from '../../domain/cash';
import { bakiByCustomer, historyRows, voidEntry } from '../repo';
import { DAY0, asNewCustomer, enter, phoneOf } from './shopHelpers';

const D1 = today(DAY0);
const at = (hour: number) => dayStart(D1) + hour * 3_600_000;
const END = at(24);

it('sums each customer in the period; cancelled entries and other days left out', async () => {
  const { db, w } = await phoneOf('A', null);
  w.set(at(9));
  await enter(db, w, 'সাজু ৩০০ টাকা বাকি', 'ledger', asNewCustomer);
  await enter(db, w, 'সাজু ২০০ টাকা বাকি', 'ledger');
  await enter(db, w, 'সাজু ১০০ টাকা জমা', 'ledger');
  await enter(db, w, 'করিম ৪০০ টাকা বাকি', 'ledger', asNewCustomer);
  await enter(db, w, 'করিম ৯০০ টাকা বাকি', 'ledger');
  const wrong = (await historyRows(db, at(0), END)).find((r) => r.amount_poisha === 90000)!;
  await voidEntry(db, w, 'ledger', wrong.id);
  w.set(at(33)); // the next day
  await enter(db, w, 'করিম ৭০০ টাকা বাকি', 'ledger');

  const rows = (await bakiByCustomer(db, at(0), END)).sort((a, b) => b.bakiPoisha - a.bakiPoisha);
  expect(rows).toEqual([
    { id: expect.any(String), name: 'সাজু', bakiPoisha: 50000, jomaPoisha: 10000 },
    { id: expect.any(String), name: 'করিম', bakiPoisha: 40000, jomaPoisha: 0 },
  ]);
});
