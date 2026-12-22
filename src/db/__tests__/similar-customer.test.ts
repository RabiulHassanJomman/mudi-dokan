/** Dec 22: বাকি is never put on a similar customer without asking; the spelling chosen on the card is remembered. */
import { customerAliasToLearn } from '../../domain/customers';
import { entryFromFixed, withEntryCustomer } from '../../domain/entry';
import { readKeyboardText } from '../../domain/keyboard';
import { addCustomerAlias, createVoiceLog, customerAliasMap, customerBalances, ensureDevice, importCustomers, knownNames, saveEntry, type Db, type Writer } from '../repo';
import { migratedDb, testWriter } from './nodeDb';

async function shop() {
  const db = await migratedDb();
  const w = testWriter();
  await ensureDevice(db, w, 'owner');
  await importCustomers(db, w, [{ name: 'রিনা', phone: null, note: null }] as Parameters<typeof importCustomers>[2]);
  return { db, w };
}

/** Reads the sentence as the card does. */
async function read(db: Db, said: string) {
  const { customers } = await knownNames(db);
  const aliases = await customerAliasMap(db);
  const cmd = readKeyboardText(said, { knownCustomers: [...customers, ...Object.keys(aliases)] }, aliases);
  return { cmd, customers, aliases, d: entryFromFixed(cmd, { products: new Map(), knownCustomers: customers })! };
}

/** হ্যাঁ after choosing `name` on the card. */
async function choose(db: Db, w: Writer, said: string, name: string) {
  const r = await read(db, said);
  const log = await createVoiceLog(db, w, { transcript: said, source: 'voice', contextTab: 'ledger' });
  await saveEntry(db, w, withEntryCustomer(r.d, name, true), log, []);
  const alias = customerAliasToLearn(r.cmd.customer, name, r.customers, r.aliases);
  if (alias) await addCustomerAlias(db, w, alias, name);
}

const owed = async (db: Db) => Object.fromEntries((await customerBalances(db)).map((c) => [c.name, c.balance_poisha / 100]));

it('a new person with a similar name can\'t be saved until chosen, then has their own বাকি', async () => {
  const { db, w } = await shop();
  const { d } = await read(db, 'মিনা বাকি ১০০ টাকা');
  expect([d.customerName, d.problems]).toEqual(['মিনা', ['customer_unknown']]);
  const log = await createVoiceLog(db, w, { transcript: 'x', source: 'voice', contextTab: 'ledger' });
  await expect(saveEntry(db, w, d, log, [])).rejects.toThrow('customer_unknown');
  await choose(db, w, 'মিনা বাকি ১০০ টাকা', 'মিনা');
  expect(await owed(db)).toEqual({ রিনা: 0, মিনা: 100 });
  expect((await read(db, 'মিনা বাকি ৫০ টাকা')).d).toMatchObject({ customerName: 'মিনা', customerOk: true });
});

it('the same person misheard: asked once, the spelling is known from then on', async () => {
  const { db, w } = await shop();
  await choose(db, w, 'মিনা বাকি ১০০ টাকা', 'রিনা');
  expect(await owed(db)).toEqual({ রিনা: 100 });
  expect((await read(db, 'মিনা বাকি ৫০ টাকা')).d).toMatchObject({ customerName: 'রিনা', customerOk: true });
});

it('a learned spelling that later is a customer of its own means that customer', async () => {
  const { db, w } = await shop();
  await choose(db, w, 'মিনা বাকি ১০০ টাকা', 'রিনা');
  await importCustomers(db, w, [{ name: 'মিনা', phone: null, note: null }] as Parameters<typeof importCustomers>[2]);
  expect(await customerAliasMap(db)).toEqual({});
  expect((await read(db, 'মিনা বাকি ৫০ টাকা')).d).toMatchObject({ customerName: 'মিনা', customerOk: true });
});
