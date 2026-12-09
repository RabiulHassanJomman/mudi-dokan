/** সাপ্লায়ার tab on real SQLite: suppliers are customers rows of party_type 'supplier', kept apart from customers. */
import { customerBalances, customerCandidates, ensureDevice, knownNames, removeSupplier, saveSupplier, supplierList, wipeCounts } from '../repo';
import { migratedDb, testWriter } from './nodeDb';

async function setup() {
  const db = await migratedDb();
  const w = testWriter();
  await ensureDevice(db, w, 'owner');
  return { db, w };
}

describe('suppliers', () => {
  it('saved by typing, listed by name, with the number', async () => {
    const { db, w } = await setup();
    await saveSupplier(db, w, { id: null, name: 'রহিম ট্রেডার্স', phone: '01712345678' });
    await saveSupplier(db, w, { id: null, name: 'করিম ভাই', phone: '01812345678' });
    expect((await supplierList(db)).map((s) => [s.name, s.phone])).toEqual([
      ['করিম ভাই', '01812345678'],
      ['রহিম ট্রেডার্স', '01712345678'],
    ]);
  });

  it('never shows up as a customer (বাকি list, voice names, wipe count)', async () => {
    const { db, w } = await setup();
    await saveSupplier(db, w, { id: null, name: 'রহিম ট্রেডার্স', phone: '01712345678' });
    expect(await customerBalances(db)).toEqual([]);
    expect(await customerCandidates(db)).toEqual([]);
    expect((await knownNames(db)).customers).toEqual([]);
    expect((await wipeCounts(db)).customers).toBe(0);
  });

  it('edit changes name and number, with a newer updated_at (sync: last write wins)', async () => {
    const { db, w } = await setup();
    const id = await saveSupplier(db, w, { id: null, name: 'রহিম', phone: '01712345678' });
    const before = (db.raw.prepare('SELECT updated_at FROM customers WHERE id = ?').get(id) as { updated_at: number }).updated_at;
    await saveSupplier(db, w, { id, name: 'রহিম ট্রেডার্স', phone: '01912345678' });
    const row = db.raw.prepare('SELECT name, phone, party_type, updated_at FROM customers WHERE id = ?').get(id) as { name: string; phone: string; party_type: string; updated_at: number };
    expect(row).toMatchObject({ name: 'রহিম ট্রেডার্স', phone: '01912345678', party_type: 'supplier' });
    expect(row.updated_at).toBeGreaterThan(before);
  });

  it('মুছুন hides it (archived, row kept)', async () => {
    const { db, w } = await setup();
    const id = await saveSupplier(db, w, { id: null, name: 'রহিম', phone: '01712345678' });
    await removeSupplier(db, w, id);
    expect(await supplierList(db)).toEqual([]);
    expect(db.raw.prepare('SELECT archived FROM customers WHERE id = ?').get(id)).toEqual({ archived: 1 });
  });
});
