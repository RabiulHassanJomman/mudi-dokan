/** Every বাকি / জমা row on home, খাতা and বিক্রি shows what was still owed right after it. */
import { buildHistory } from '../../domain/history';
import { leftAfter } from '../../domain/customers';
import { customerHistory, getCustomer, historyRows, recentEntries, voidEntry } from '../repo';
import { asNewCustomer, DAY0, enter, phoneOf, sell } from './shopHelpers';

const END = DAY0 + 30 * 86_400_000;

async function shop() {
  const { db, w } = await phoneOf('আব্বু', null);
  await enter(db, w, 'করিম ৫০০ টাকা বাকি', 'ledger', asNewCustomer);
  await enter(db, w, 'রহিম ৭০ টাকা বাকি', 'ledger', asNewCustomer);
  await enter(db, w, 'করিম ২০০ টাকা জমা', 'ledger');
  await enter(db, w, 'করিম ৪০০ টাকা জমা', 'ledger');
  await enter(db, w, 'চা নাস্তা ৩০ টাকা খরচ', 'expense');
  return { db, w };
}

it('home and খাতা: each customer on their own; paid ahead is below 0; a খরচ has none', async () => {
  const { db } = await shop();
  const home = await recentEntries(db, 10);
  expect(home.map((r) => r.left_poisha)).toEqual([undefined, -10000, 30000, 7000, 50000]);
  const khata = buildHistory(await historyRows(db, 0, END));
  expect(khata.map((r) => r.left_poisha ?? null)).toEqual([null, -10000, 30000, 7000, 50000]);
});

it('a day of its own still counts what was owed before it', async () => {
  const { db } = await shop();
  const joma = (await recentEntries(db, 10))[2]!;
  const rows = buildHistory(await historyRows(db, joma.created_at, joma.created_at + 1));
  expect(rows.map((r) => r.left_poisha)).toEqual([30000]);
});

it('after মুছুন: the later rows change, the cancelled one shows none', async () => {
  const { db, w } = await shop();
  const joma = (await recentEntries(db, 10))[2]!;
  await voidEntry(db, w, 'ledger', joma.id);
  const khata = buildHistory(await historyRows(db, 0, END)).filter((r) => r.title === 'করিম');
  expect(khata.map((r) => [r.voided, r.left_poisha])).toEqual([
    [false, 10000],
    [true, null],
    [false, 50000],
  ]);
});

it('a credit sale shows it too, a cash sale does not', async () => {
  const { db, w } = await shop();
  await sell(db, w, 'করিম ২ কেজি চাল ১২০ টাকা বাকি');
  await sell(db, w, '১ কেজি চাল ৬০ টাকা');
  const sales = (await recentEntries(db, 10)).filter((r) => r.kind === 'sale');
  expect(sales.map((r) => [r.credit, r.left_poisha])).toEqual([
    [0, undefined],
    [1, 2000],
  ]);
  const khata = buildHistory(await historyRows(db, 0, END)).filter((r) => r.kind === 'sale');
  expect(khata.map((r) => r.left_poisha)).toEqual([null, 2000]);
});

it("the same numbers as on the customer's page", async () => {
  const { db } = await shop();
  const { id } = (await db.getFirstAsync<{ id: string }>("SELECT id FROM customers WHERE name = 'করিম'"))!;
  const rows = await customerHistory(db, id);
  const page = leftAfter(rows, (await getCustomer(db, id))!.balance_poisha);
  const home = (await recentEntries(db, 10)).filter((r) => r.title === 'করিম');
  expect(home.map((r) => [r.id, r.left_poisha])).toEqual([...page]);
});
