/** Goods names the user fixed on the বাকি / নগদ card (✏️ / ➕), remembered for splitting next time. */
import { splitGoods } from '../../parser';
import { learnGoods, learnedGoods } from '../repo';
import { migratedDb } from './nodeDb';

it('remembers new names once, in order, and they split whole next time', async () => {
  const db = await migratedDb();
  expect(await learnedGoods(db)).toEqual([]);
  await learnGoods(db, [' পোলাওর  চাল ', 'কাপ নুডুলস', '']);
  await learnGoods(db, ['পোলাওর চাল']);
  expect(await learnedGoods(db)).toEqual(['পোলাওর চাল', 'কাপ নুডুলস']);
  const known = ['চাল', ...(await learnedGoods(db))];
  expect(splitGoods('চাল কাপ নুডুলস', { knownProducts: known })).toEqual(['চাল', 'কাপ নুডুলস']);
});

it('keeps the newest 300', async () => {
  const db = await migratedDb();
  await learnGoods(db, Array.from({ length: 305 }, (_, n) => `মাল ${n}`));
  const kept = await learnedGoods(db);
  expect(kept).toHaveLength(300);
  expect(kept[0]).toBe('মাল 5');
});
