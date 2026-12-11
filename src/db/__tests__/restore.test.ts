/** ফেরত আনুন on real SQLite: a cancelled entry comes back as a new correction (never an edit). */
import { buildHistory } from '../../domain/history';
import { FakeCloud } from '../../sync/__tests__/fakeRemote';
import { archiveParty, customerBalances, customerByName, historyRows, restoreEntry, saveBasketFix, basketForFix, todayTotals, voidEntry } from '../repo';
import { DAY0, asNewCustomer, enter, phoneOf, sell, syncPhone } from './shopHelpers';
import { removeItem } from '../../domain/basket';
import { basketFromStored } from '../../domain/fix';

const dayOf = (ms: number) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
const history = async (db: Parameters<typeof historyRows>[0]) => buildHistory(await historyRows(db, dayOf(DAY0), dayOf(DAY0) + 86_400_000));

describe('restore a cancelled entry (ফেরত আনুন)', () => {
  it('a baki comes back: balance, history live again, all rows kept', async () => {
    const a = await phoneOf('A', null);
    const baki = await enter(a.db, a.w, 'সাজু ৪৫০ টাকা বাকি', 'ledger', asNewCustomer);
    await voidEntry(a.db, a.w, 'ledger', baki);
    expect((await customerBalances(a.db))[0]!.balance_poisha).toBe(0);
    const gone = (await history(a.db)).find((i) => i.kind === 'baki')!;
    expect(gone.voided).toBe(true);

    await restoreEntry(a.db, a.w, 'ledger', gone.id);
    expect((await customerBalances(a.db))[0]).toMatchObject({ name: 'সাজু', balance_poisha: 45000 });
    const back = (await history(a.db)).find((i) => i.kind === 'baki')!;
    expect(back).toMatchObject({ voided: false, voidedBy: null, amount_poisha: 45000 });
    expect(await a.db.getFirstAsync('SELECT COUNT(*) AS n, SUM(voided) AS v FROM ledger')).toEqual({ n: 3, v: 1 });
  });

  it('only a cancelled entry can be brought back', async () => {
    const a = await phoneOf('A', null);
    const baki = await enter(a.db, a.w, 'সাজু ৪৫০ টাকা বাকি', 'ledger', asNewCustomer);
    await expect(restoreEntry(a.db, a.w, 'ledger', baki)).rejects.toThrow('not cancelled');
  });

  it('a credit sale comes back with its baki; lines removed by an earlier fix stay removed', async () => {
    const a = await phoneOf('A', null);
    await enter(a.db, a.w, 'চাল ৫০ কেজি কিনলাম ৫০ টাকা করে', 'purchase');
    const basket = await sell(a.db, a.w, 'করিম বাকিতে নিল চাল ২ কেজি ১২০ টাকা চাল ৩ কেজি ১৮০ টাকা', true);
    expect((await customerBalances(a.db))[0]!.balance_poisha).toBe(30000);
    const draft = basketFromStored(await basketForFix(a.db, basket), ['করিম']);
    await saveBasketFix(a.db, a.w, basket, removeItem(draft, draft.items[1]!.key));
    const afterFix = (await customerBalances(a.db))[0]!.balance_poisha;
    expect(afterFix).toBe(12000);
    const soldAfterFix = (await todayTotals(a.db, dayOf(DAY0))).sales;

    await voidEntry(a.db, a.w, 'sales', basket);
    expect((await customerBalances(a.db))[0]!.balance_poisha).toBe(0);
    expect((await todayTotals(a.db, dayOf(DAY0))).sales).toBe(0);

    await restoreEntry(a.db, a.w, 'sales', basket);
    expect((await customerBalances(a.db))[0]!.balance_poisha).toBe(afterFix);
    expect((await todayTotals(a.db, dayOf(DAY0))).sales).toBe(soldAfterFix);
    const sale = (await history(a.db)).find((i) => i.kind === 'sale')!;
    expect(sale).toMatchObject({ voided: false, lines: 1 });
  });

  it('a hidden customer is shown again when their baki comes back', async () => {
    const a = await phoneOf('A', null);
    const baki = await enter(a.db, a.w, 'সাজু ৪৫০ টাকা বাকি', 'ledger', asNewCustomer);
    await voidEntry(a.db, a.w, 'ledger', baki);
    const c = await customerByName(a.db, 'সাজু');
    await archiveParty(a.db, a.w, 'customers', c!.id);
    expect(await customerBalances(a.db)).toEqual([]);
    const gone = (await history(a.db)).find((i) => i.kind === 'baki')!;
    await restoreEntry(a.db, a.w, 'ledger', gone.id);
    expect((await customerBalances(a.db))[0]).toMatchObject({ name: 'সাজু', balance_poisha: 45000 });
  });

  it('is synced: the phone that cancelled sees it back', async () => {
    const cloud = new FakeCloud();
    const a = await phoneOf('A', cloud);
    const b = await phoneOf('B', cloud, 'shop-uid', DAY0 + 5000);
    const baki = await enter(a.db, a.w, 'সাজু ৪৫০ টাকা বাকি', 'ledger', asNewCustomer);
    await syncPhone(a);
    await syncPhone(b);
    await voidEntry(b.db, b.w, 'ledger', baki);
    await syncPhone(b);
    await syncPhone(a);
    const gone = (await history(a.db)).find((i) => i.kind === 'baki')!;
    await restoreEntry(a.db, a.w, 'ledger', gone.id);
    await syncPhone(a);
    await syncPhone(b);
    expect((await customerBalances(b.db))[0]).toMatchObject({ name: 'সাজু', balance_poisha: 45000 });
  });
});
