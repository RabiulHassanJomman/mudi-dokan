/** Goods names the user fixed on the বাকি / নগদ card (✏️ / ➕), kept in sync_meta. */
import { learnGoods, learnedGoods } from '../repo';
import { migratedDb } from './nodeDb';

it('remembers each name once; a name said again moves to the newest end', async () => {
  const db = await migratedDb();
  expect(await learnedGoods(db)).toEqual([]);
  await learnGoods(db, [' পোলাওর  চাল ', 'কাপ নুডুলস', '']);
  await learnGoods(db, ['পোলাওর চাল']);
  expect(await learnedGoods(db)).toEqual(['কাপ নুডুলস', 'পোলাওর চাল']);
});

it('keeps the newest 300', async () => {
  const db = await migratedDb();
  await learnGoods(db, Array.from({ length: 305 }, (_, n) => `মাল ${n}`));
  const kept = await learnedGoods(db);
  expect(kept).toHaveLength(300);
  expect(kept[0]).toBe('মাল 5');
});
