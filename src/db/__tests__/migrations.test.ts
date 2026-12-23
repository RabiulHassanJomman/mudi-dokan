/**
 * Runs the real migration SQL on Node's built-in SQLite (node:sqlite),
 * the same engine family expo-sqlite uses on the phone.
 */
import type { DatabaseSync as DatabaseSyncT } from 'node:sqlite';
import { ENTRY_TABLES, MIGRATIONS, SCHEMA_VERSION, migrate, type MigratableDb } from '../migrations';

// getBuiltinModule bypasses Jest's resolver, which doesn't know prefix-only builtins
const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');

const adapter = (db: DatabaseSyncT): MigratableDb => ({
  execAsync: async (sql) => {
    db.exec(sql);
  },
  getFirstAsync: async <T>(sql: string) => (db.prepare(sql).get() as T | undefined) ?? null,
});

const now = 1_763_000_000_000;
const row = (id: string) => ({ id, device_id: 'd1', created_at: now, updated_at: now });
const entry = (id: string) => ({ ...row(id), device_name: 'আব্বু' });

function insert(db: DatabaseSyncT, table: string, values: Record<string, unknown>): void {
  const cols = Object.keys(values);
  db.prepare(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(
    ...(Object.values(values) as (string | number | null)[]),
  );
}

let raw: DatabaseSyncT;
let db: MigratableDb;

beforeEach(async () => {
  raw = new DatabaseSync(':memory:');
  db = adapter(raw);
  await migrate(db);
});
afterEach(() => raw.close());

describe('migrate', () => {
  it('sets user_version to the latest schema', async () => {
    expect(await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version')).toEqual({
      user_version: SCHEMA_VERSION,
    });
    expect(SCHEMA_VERSION).toBe(MIGRATIONS.length);
  });

  it('is idempotent', async () => {
    await expect(migrate(db)).resolves.toBe(SCHEMA_VERSION);
  });

  it('refuses a DB from a newer app', async () => {
    raw.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
    await expect(migrate(db)).rejects.toThrow(/newer/);
  });

  it('rolls back a failed step and keeps the old version', async () => {
    const fresh = new DatabaseSync(':memory:');
    const bad: MigratableDb = {
      ...adapter(fresh),
      execAsync: async (sql) => {
        if (sql.includes('CREATE TABLE devices')) fresh.exec(`CREATE TABLE half (x); ${'SELECT nope FROM nowhere;'}`);
        else fresh.exec(sql);
      },
    };
    await expect(migrate(bad)).rejects.toThrow();
    expect(fresh.prepare('PRAGMA user_version').get()).toEqual({ user_version: 0 });
    expect(fresh.prepare("SELECT name FROM sqlite_master WHERE name = 'half'").get()).toBeUndefined();
    fresh.close();
  });

  it('creates every table from the plan', () => {
    const names = (raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(
      (r) => r.name,
    );
    expect(names).toEqual(
      expect.arrayContaining([
        'devices', 'products', 'product_aliases', 'customers', 'voice_logs',
        'purchases', 'sales', 'ledger', 'expenses', 'owner_withdrawals', 'day_close',
      ]),
    );
  });

  it('gives every table id, device_id, created_at, updated_at', () => {
    const tables = raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[];
    for (const { name } of tables) {
      // local bookkeeping, never synced: sync state, the Drive upload queue
      if (name.startsWith('sync_') || name === 'audio_queue' || name === 'understand_queue') continue;
      const cols = (raw.prepare(`PRAGMA table_info(${name})`).all() as { name: string }[]).map((c) => c.name);
      expect({ name, cols }).toEqual({ name, cols: expect.arrayContaining(['id', 'device_id', 'created_at', 'updated_at']) });
    }
  });
});

describe('devices', () => {
  it('stores device_name with role owner | staff, default staff', () => {
    insert(raw, 'devices', { ...row('d1'), device_name: 'আব্বু', role: 'owner' });
    insert(raw, 'devices', { ...row('d2'), device_name: 'কর্মচারী ১' });
    expect(raw.prepare('SELECT device_name, role FROM devices ORDER BY id').all()).toEqual([
      { device_name: 'আব্বু', role: 'owner' },
      { device_name: 'কর্মচারী ১', role: 'staff' },
    ]);
  });

  it('rejects other roles', () => {
    expect(() => insert(raw, 'devices', { ...row('d3'), device_name: 'x', role: 'boss' })).toThrow(/CHECK/);
  });

  it('allows renaming (devices are not entries)', () => {
    insert(raw, 'devices', { ...row('d1'), device_name: 'আব্বু' });
    raw.exec("UPDATE devices SET device_name = 'রহমান' WHERE id = 'd1'");
    expect(raw.prepare('SELECT device_name FROM devices').get()).toEqual({ device_name: 'রহমান' });
  });
});

describe('entries are append-only', () => {
  beforeEach(() => {
    insert(raw, 'products', { ...row('p1'), name: 'চাল', unit: 'kg', sell_price_poisha: 6000 });
    insert(raw, 'expenses', { ...entry('e1'), item: 'বিদ্যুৎ বিল', amount_poisha: 50000 });
  });

  it.each(ENTRY_TABLES)('%s has update/delete triggers and an effective view', (t) => {
    const triggers = (
      raw.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = ?").all(t) as { name: string }[]
    ).map((r) => r.name);
    expect(triggers.sort()).toEqual([`${t}_no_delete`, `${t}_no_update`, `${t}_root`]);
    expect(raw.prepare("SELECT name FROM sqlite_master WHERE type = 'view' AND name = ?").get(`v_${t}`)).toBeTruthy();
  });

  it('blocks UPDATE and DELETE', () => {
    expect(() => raw.exec("UPDATE expenses SET amount_poisha = 1 WHERE id = 'e1'")).toThrow(/append-only/);
    expect(() => raw.exec("DELETE FROM expenses WHERE id = 'e1'")).toThrow(/append-only/);
  });

  it('a correction row replaces the original in the v_ view', () => {
    insert(raw, 'expenses', { ...entry('e2'), item: 'বিদ্যুৎ বিল', amount_poisha: 45000, corrects_id: 'e1' });
    expect(raw.prepare('SELECT id, amount_poisha FROM v_expenses').all()).toEqual([{ id: 'e2', amount_poisha: 45000 }]);
    expect(raw.prepare('SELECT COUNT(*) AS n FROM expenses').get()).toEqual({ n: 2 });
  });

  it('master data can still be updated', () => {
    raw.exec("UPDATE products SET sell_price_poisha = 6500 WHERE id = 'p1'");
    expect(raw.prepare('SELECT sell_price_poisha FROM products').get()).toEqual({ sell_price_poisha: 6500 });
  });
});

describe('v_stock = purchases − sales', () => {
  beforeEach(() => {
    insert(raw, 'products', { ...row('p1'), name: 'চাল', unit: 'kg', sell_price_poisha: 6000 });
    insert(raw, 'purchases', {
      ...entry('pu1'), product_id: 'p1', quantity: 50, buy_price_poisha: 5500, sell_price_poisha: 6000, total_poisha: 275000,
    });
    insert(raw, 'sales', {
      ...entry('s1'), product_id: 'p1', quantity: 2, sell_price_poisha: 6000, amount_poisha: 12000, cost_price_poisha: 5500,
    });
  });

  const stock = () => raw.prepare("SELECT stock FROM v_stock WHERE product_id = 'p1'").get();

  it('subtracts sales from purchases', () => {
    expect(stock()).toEqual({ stock: 48 });
  });

  it('uses the corrected quantity, not the original', () => {
    insert(raw, 'sales', {
      ...entry('s2'), product_id: 'p1', quantity: 1, sell_price_poisha: 6000, amount_poisha: 6000,
      cost_price_poisha: 5500, corrects_id: 's1',
    });
    expect(stock()).toEqual({ stock: 49 });
  });

  it('a credit sale needs a customer', () => {
    expect(() =>
      insert(raw, 'sales', {
        ...entry('s3'), product_id: 'p1', quantity: 1, sell_price_poisha: 6000, amount_poisha: 6000,
        cost_price_poisha: 5500, credit: 1,
      }),
    ).toThrow(/CHECK/);
  });

  it('enforces foreign keys', () => {
    expect(() =>
      insert(raw, 'sales', {
        ...entry('s4'), product_id: 'nope', quantity: 1, sell_price_poisha: 1, amount_poisha: 1, cost_price_poisha: 1,
      }),
    ).toThrow(/FOREIGN KEY/);
  });
});

describe('v4', () => {
  it('adds sales.line_no and voice_logs.stt_ok', () => {
    const cols = (t: string) => (raw.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
    expect(cols('sales')).toContain('line_no');
    expect(cols('voice_logs')).toContain('stt_ok');
  });

  it('stt_ok is 0, 1 or null', () => {
    raw.exec(`INSERT INTO voice_logs (id, transcript, device_name, device_id, created_at, updated_at) VALUES ('v', 't', 'd', 'd', 1, 1)`);
    expect(() => raw.exec(`UPDATE voice_logs SET stt_ok = 2 WHERE id = 'v'`)).toThrow();
    raw.exec(`UPDATE voice_logs SET stt_ok = 1 WHERE id = 'v'`);
  });
});


describe('v5', () => {
  it('adds the shop table (one row, renamable) and voice_logs.via', () => {
    insert(raw, 'shop', { ...row('shop'), name: 'রহমান স্টোর' });
    raw.exec(`UPDATE shop SET name = 'নতুন নাম' WHERE id = 'shop'`);
    expect(raw.prepare('SELECT name FROM shop').all()).toEqual([{ name: 'নতুন নাম' }]);
    const cols = (raw.prepare('PRAGMA table_info(voice_logs)').all() as { name: string }[]).map((c) => c.name);
    expect(cols).toContain('via');
  });

  it("via is null (voice/typed) or 'pick'", () => {
    raw.exec(`INSERT INTO voice_logs (id, transcript, device_name, device_id, created_at, updated_at, via) VALUES ('v', 't', 'd', 'd', 1, 1, 'pick')`);
    expect(() => raw.exec(`UPDATE voice_logs SET via = 'other' WHERE id = 'v'`)).toThrow();
  });
});

describe('upgrade keeps pilot data', () => {
  it('a v4 shop phone with sales, baki and logs migrates to the latest version untouched', async () => {
    const old = new DatabaseSync(':memory:');
    const a = adapter(old);
    await a.execAsync('PRAGMA foreign_keys = ON;');
    for (const sql of MIGRATIONS.slice(0, 4)) old.exec(sql);
    old.exec('PRAGMA user_version = 4');
    insert(old, 'devices', { ...row('d1'), device_name: 'আব্বু', role: 'owner' });
    insert(old, 'products', { ...row('p1'), name: 'চাল', unit: 'kg', sell_price_poisha: 6000 });
    insert(old, 'customers', { ...row('c1'), name: 'করিম' });
    insert(old, 'voice_logs', { ...row('v1'), transcript: 'করিম চাল ২ কেজি বাকি', device_name: 'আব্বু', outcome: 'saved', stt_ok: 1 });
    insert(old, 'sales', {
      ...entry('s1'), product_id: 'p1', quantity: 2, sell_price_poisha: 6000, amount_poisha: 12000, cost_price_poisha: 0,
      credit: 1, customer_id: 'c1', voice_log_id: 'v1', basket_id: 'b1', line_no: 1,
    });
    insert(old, 'ledger', { ...entry('l1'), party_id: 'c1', kind: 'baki', amount_poisha: 12000, basket_id: 'b1' });
    const dump = (t: string) => old.prepare(`SELECT * FROM ${t} ORDER BY id`).all();
    const before = Object.fromEntries(['devices', 'products', 'customers', 'voice_logs', 'sales', 'ledger'].map((t) => [t, dump(t)]));

    await expect(migrate(a)).resolves.toBe(4);
    expect(old.prepare('PRAGMA user_version').get()).toEqual({ user_version: SCHEMA_VERSION });
    for (const [t, rows] of Object.entries(before)) {
      // same rows and values; later versions may only add columns
      const oldCols = (r: object) => Object.keys(r);
      expect(
        dump(t).map((r, k) => Object.fromEntries(oldCols((rows as object[])[k]!).map((c) => [c, (r as Record<string, unknown>)[c]]))),
      ).toEqual(rows);
    }
    expect(old.prepare('SELECT via FROM voice_logs').get()).toEqual({ via: null });
    old.close();
  });
});

describe('v6', () => {
  it('voice_logs.intent, back-filled from parsed_json for existing pilot logs', async () => {
    const old = new DatabaseSync(':memory:');
    for (const sql of MIGRATIONS.slice(0, 5)) old.exec(sql);
    old.exec('PRAGMA user_version = 5');
    insert(old, 'voice_logs', { ...row('v1'), transcript: 'করিম ২০০ বাকি', device_name: 'আব্বু', parsed_json: JSON.stringify({ intent: 'baki' }), outcome: 'unsupported' });
    insert(old, 'voice_logs', { ...row('v2'), transcript: '', device_name: 'আব্বু', stt_error: 'no-speech', outcome: 'stt_error' });
    await migrate(adapter(old));
    expect(old.prepare('SELECT id, intent, outcome FROM voice_logs ORDER BY id').all()).toEqual([
      { id: 'v1', intent: 'baki', outcome: 'unsupported' },
      { id: 'v2', intent: null, outcome: 'stt_error' },
    ]);
    old.close();
  });
});

describe('v7–v9 (shared by main and exp/gemini-audio)', () => {
  /** A v6 DB with real-looking pilot rows. */
  function v6Shop() {
    const old = new DatabaseSync(':memory:');
    old.exec('PRAGMA foreign_keys = ON;');
    for (const sql of MIGRATIONS.slice(0, 6)) old.exec(sql);
    old.exec('PRAGMA user_version = 6');
    insert(old, 'devices', { ...row('d1'), device_name: 'আব্বু', role: 'owner' });
    insert(old, 'products', { ...row('p1'), name: 'চাল', unit: 'kg', sell_price_poisha: 6000 });
    insert(old, 'customers', { ...row('c1'), name: 'করিম', phone: '01711123456' });
    insert(old, 'customers', { ...row('c2'), name: 'মিনা' });
    insert(old, 'voice_logs', {
      ...row('v1'), transcript: 'করিম চাল ২ কেজি বাকি', device_name: 'আব্বু', outcome: 'saved_edited', stt_ok: 1, source: 'voice',
      parsed_json: JSON.stringify({ intent: 'sale' }), edits_json: '["items[0].quantity"]', final_json: '{"credit":true}', intent: 'sale',
      audio_path: 'file:///x/voice_1.wav', audio_status: 'local', context_tab: 'sale',
    });
    insert(old, 'sales', {
      ...entry('s1'), product_id: 'p1', quantity: 3, sell_price_poisha: 6000, amount_poisha: 18000, cost_price_poisha: 0,
      credit: 1, customer_id: 'c1', voice_log_id: 'v1', basket_id: 'b1', line_no: 1,
    });
    insert(old, 'ledger', { ...entry('l1'), party_id: 'c1', kind: 'baki', amount_poisha: 18000, basket_id: 'b1', voice_log_id: 'v1' });
    insert(old, 'ledger', { ...entry('l2'), party_id: 'c2', kind: 'joma', amount_poisha: 5000 });
    return old;
  }
  const TABLES = ['devices', 'products', 'customers', 'voice_logs', 'sales', 'ledger'];
  const dumpAll = (db: DatabaseSyncT) =>
    Object.fromEntries(TABLES.map((t) => [t, db.prepare(`SELECT * FROM ${t} ORDER BY id`).all() as Record<string, unknown>[]]));
  /** Every old column keeps its value; new columns may only be added. */
  function expectKept(db: DatabaseSyncT, before: ReturnType<typeof dumpAll>) {
    const after = dumpAll(db);
    for (const t of TABLES) {
      expect(after[t]!.map((r, k) => Object.fromEntries(Object.keys(before[t]![k]!).map((c) => [c, r[c]])))).toEqual(before[t]);
    }
  }
  const cols = (db: DatabaseSyncT, t: string) => (db.prepare(`SELECT name FROM pragma_table_info('${t}')`).all() as { name: string }[]).map((c) => c.name);
  const GEMINI = ['engine', 'parsed_by', 'android_json', 'gemini_json', 'gemini_transcript', 'gemini_error', 'gemini_model', 'gemini_ms',
    'gemini_prompt_tokens', 'gemini_audio_tokens', 'gemini_output_tokens', 'gemini_thought_tokens'];
  function expectLatest(db: DatabaseSyncT) {
    expect(db.prepare('PRAGMA user_version').get()).toEqual({ user_version: SCHEMA_VERSION });
    expect(cols(db, 'voice_logs')).toEqual(expect.arrayContaining(GEMINI));
    expect(cols(db, 'customers')).toContain('note');
    expect(cols(db, 'customer_aliases')).toEqual(expect.arrayContaining(['alias', 'customer_id', 'id', 'device_id', 'created_at', 'updated_at']));
    // still append-only
    expect(() => db.exec("UPDATE sales SET quantity = 1 WHERE id = 's1'")).toThrow(/append-only/);
  }

  it('v7–v9 are shared by every branch (the latest is now 21)', () => {
    expect(SCHEMA_VERSION).toBe(23);
  });

  it('v6 shop phone (main) → v9: data kept, new columns null', async () => {
    const old = v6Shop();
    const before = dumpAll(old);
    await expect(migrate(adapter(old))).resolves.toBe(6);
    expectLatest(old);
    expectKept(old, before);
    expect(old.prepare('SELECT id, phone, note FROM customers ORDER BY id').all()).toEqual([
      { id: 'c1', phone: '01711123456', note: null },
      { id: 'c2', phone: null, note: null },
    ]);
    expect(old.prepare('SELECT engine, gemini_json FROM voice_logs').get()).toEqual({ engine: null, gemini_json: null });
    old.close();
  });

  it('an early main v7 (customers.note, no Gemini columns) gets the Gemini columns and keeps its notes', async () => {
    const old = v6Shop();
    old.exec("ALTER TABLE customers ADD COLUMN note TEXT; PRAGMA user_version = 7;");
    old.exec("UPDATE customers SET note = 'ভাই · মসজিদের পাশে' WHERE id = 'c1'");
    insert(old, 'customers', { ...row('c3'), name: 'রহিম', phone: '01811222333', note: 'বাজার রোড' });
    const before = dumpAll(old);
    await expect(migrate(adapter(old))).resolves.toBe(7);
    expectLatest(old);
    expectKept(old, before);
    expect(old.prepare('SELECT id, note FROM customers ORDER BY id').all()).toEqual([
      { id: 'c1', note: 'ভাই · মসজিদের পাশে' },
      { id: 'c2', note: null },
      { id: 'c3', note: 'বাজার রোড' },
    ]);
    old.close();
  });

  it('exp v7 (Gemini columns, no note — the test Pixel before the import) → v9', async () => {
    const old = v6Shop();
    old.exec(`${MIGRATIONS[6]}\nPRAGMA user_version = 7;`);
    old.exec("UPDATE voice_logs SET engine = 'both', gemini_json = '{\"intent\":\"sale\"}', gemini_ms = 1800 WHERE id = 'v1'");
    const before = dumpAll(old);
    await migrate(adapter(old));
    expectLatest(old);
    expectKept(old, before);
    expect(old.prepare('SELECT engine, gemini_ms FROM voice_logs').get()).toEqual({ engine: 'both', gemini_ms: 1800 });
    old.close();
  });

  it('exp v8 (Gemini + note — the test Pixel now) → v9', async () => {
    const old = v6Shop();
    old.exec(`${MIGRATIONS[6]}${MIGRATIONS[7]}\nPRAGMA user_version = 8;`);
    old.exec("UPDATE customers SET note = 'ভাই' WHERE id = 'c1'");
    const before = dumpAll(old);
    await expect(migrate(adapter(old))).resolves.toBe(8);
    expectLatest(old);
    expectKept(old, before);
    old.close();
  });

  it('customer_aliases points at a real customer', () => {
    insert(raw, 'customers', { ...row('c1'), name: 'করিম' });
    insert(raw, 'customer_aliases', { ...row('a1'), alias: 'কোরিম', customer_id: 'c1' });
    expect(() => insert(raw, 'customer_aliases', { ...row('a2'), alias: 'x', customer_id: 'nobody' })).toThrow();
  });
});

describe('v7 Gemini columns (used on exp/gemini-audio)', () => {
  it('engine and parsed_by take only known values', () => {
    insert(raw, 'voice_logs', { ...row('v1'), transcript: 'চাল ২ কেজি', device_name: 'আব্বু', engine: 'both', parsed_by: 'android' });
    expect(() => insert(raw, 'voice_logs', { ...row('v2'), transcript: 'x', device_name: 'আব্বু', engine: 'openai' })).toThrow();
    expect(() => insert(raw, 'voice_logs', { ...row('v3'), transcript: 'x', device_name: 'আব্বু', parsed_by: 'both' })).toThrow();
  });
});

describe('v10: voided + entry_at (corrections and undo)', () => {
  /** A v9 shop phone with real-looking pilot rows of every entry type. */
  function v9Shop() {
    const old = new DatabaseSync(':memory:');
    old.exec('PRAGMA foreign_keys = ON;');
    for (const sql of MIGRATIONS.slice(0, 9)) old.exec(sql);
    old.exec('PRAGMA user_version = 9');
    insert(old, 'devices', { ...row('d1'), device_name: 'আব্বু', role: 'owner' });
    insert(old, 'shop', { ...row('shop'), name: 'রহিম স্টোর' });
    insert(old, 'products', { ...row('p1'), name: 'চাল', unit: 'kg', sell_price_poisha: 6000 });
    insert(old, 'customers', { ...row('c1'), name: 'করিম', phone: '01711123456', note: 'ভাই' });
    insert(old, 'customer_aliases', { ...row('ca1'), alias: 'কোরিম', customer_id: 'c1' });
    insert(old, 'voice_logs', {
      ...row('v1'), transcript: 'করিম চাল ২ কেজি বাকি', device_name: 'আব্বু', outcome: 'saved', source: 'voice', intent: 'sale',
      audio_path: 'file:///x/voice_1.wav', audio_status: 'local', context_tab: 'sale', engine: 'android', parsed_by: 'android',
    });
    insert(old, 'purchases', { ...entry('pu1'), product_id: 'p1', quantity: 50, buy_price_poisha: 5500, total_poisha: 275000 });
    insert(old, 'sales', {
      ...entry('s1'), product_id: 'p1', quantity: 2, sell_price_poisha: 6000, amount_poisha: 12000, cost_price_poisha: 5500,
      credit: 1, customer_id: 'c1', voice_log_id: 'v1', basket_id: 'b1', line_no: 1,
    });
    // an earlier fix: s2 corrects s1
    insert(old, 'sales', {
      ...entry('s2'), product_id: 'p1', quantity: 3, sell_price_poisha: 6000, amount_poisha: 18000, cost_price_poisha: 5500,
      credit: 1, customer_id: 'c1', voice_log_id: 'v1', basket_id: 'b1', line_no: 1, corrects_id: 's1',
    });
    insert(old, 'ledger', { ...entry('l1'), party_id: 'c1', kind: 'baki', amount_poisha: 18000, basket_id: 'b1', voice_log_id: 'v1' });
    insert(old, 'expenses', { ...entry('e1'), item: 'বিদ্যুৎ বিল', amount_poisha: 50000 });
    insert(old, 'owner_withdrawals', { ...entry('o1'), person: 'আব্বু', amount_poisha: 30000, note: 'বাসার জন্য' });
    insert(old, 'day_close', { ...entry('dc1'), business_date: '2026-11-13', kind: 'opening', opening_cash_poisha: 520000 });
    return old;
  }
  const TABLES = ['shop', 'devices', 'products', 'customers', 'customer_aliases', 'voice_logs', 'purchases', 'sales', 'ledger', 'expenses', 'owner_withdrawals', 'day_close'];
  /** v23's paid_from is left out only where it is null (an old row must stay cash). */
  const asBefore = ({ paid_from, ...r }: Record<string, unknown>) => (paid_from ? { ...r, paid_from } : r);
  const dumpAll = (db: DatabaseSyncT) =>
    Object.fromEntries(TABLES.map((t) => [t, (db.prepare(`SELECT * FROM ${t} ORDER BY id`).all() as Record<string, unknown>[]).map(asBefore)]));

  it('v9 shop phone → v10: every row and value kept, new columns default, views the same', async () => {
    const old = v9Shop();
    const before = dumpAll(old);
    const viewsBefore = {
      stock: old.prepare('SELECT * FROM v_stock').all(),
      sales: old.prepare('SELECT id, quantity FROM v_sales').all(),
      ledger: old.prepare('SELECT id, amount_poisha FROM v_ledger').all(),
    };
    await expect(migrate(adapter(old))).resolves.toBe(9);
    expect(old.prepare('PRAGMA user_version').get()).toEqual({ user_version: SCHEMA_VERSION });
    const after = dumpAll(old);
    for (const t of TABLES) {
      expect(after[t]!.map((r, k) => Object.fromEntries(Object.keys(before[t]![k]!).map((c) => [c, r[c]])))).toEqual(before[t]);
    }
    for (const t of ENTRY_TABLES) {
      expect(old.prepare(`SELECT DISTINCT voided, entry_at FROM ${t}`).all()).toEqual([{ voided: 0, entry_at: null }]);
    }
    expect(old.prepare('SELECT * FROM v_stock').all()).toEqual(viewsBefore.stock);
    expect(old.prepare('SELECT id, quantity FROM v_sales').all()).toEqual(viewsBefore.sales);
    expect(old.prepare('SELECT id, amount_poisha FROM v_ledger').all()).toEqual(viewsBefore.ledger);
    // `at` = created_at for old rows
    expect(old.prepare('SELECT at FROM v_expenses').get()).toEqual({ at: now });
    // still append-only, triggers intact
    expect(() => old.exec("UPDATE sales SET quantity = 1 WHERE id = 's2'")).toThrow(/append-only/);
    expect(() => old.exec("DELETE FROM ledger WHERE id = 'l1'")).toThrow(/append-only/);
    old.close();
  });

  it('a voided correction hides the entry from v_ views and stock', () => {
    insert(raw, 'products', { ...row('p1'), name: 'চাল', unit: 'kg' });
    insert(raw, 'purchases', { ...entry('pu1'), product_id: 'p1', quantity: 10, buy_price_poisha: 5500, total_poisha: 55000 });
    insert(raw, 'sales', { ...entry('s1'), product_id: 'p1', quantity: 2, sell_price_poisha: 6000, amount_poisha: 12000, cost_price_poisha: 5500 });
    expect(raw.prepare('SELECT stock FROM v_stock').get()).toEqual({ stock: 8 });
    insert(raw, 'sales', {
      ...entry('s1x'), product_id: 'p1', quantity: 2, sell_price_poisha: 6000, amount_poisha: 12000, cost_price_poisha: 5500,
      corrects_id: 's1', voided: 1, entry_at: now,
    });
    expect(raw.prepare('SELECT COUNT(*) AS n FROM v_sales').get()).toEqual({ n: 0 });
    expect(raw.prepare('SELECT stock FROM v_stock').get()).toEqual({ stock: 10 });
    expect(() => insert(raw, 'expenses', { ...entry('e9'), item: 'x', amount_poisha: 1, voided: 2 })).toThrow();
  });

  it('a correction keeps the original time in `at`', () => {
    insert(raw, 'expenses', { ...entry('e1'), item: 'বিল', amount_poisha: 50000 });
    insert(raw, 'expenses', { ...entry('e2'), item: 'বিল', amount_poisha: 45000, corrects_id: 'e1', entry_at: now - 86_400_000, created_at: now + 5 });
    expect(raw.prepare('SELECT id, at FROM v_expenses').all()).toEqual([{ id: 'e2', at: now - 86_400_000 }]);
  });

  it('v10 shop phone → v11: every row kept, chains get root_id/rev, views the same, sync tables empty', async () => {
    const old = v9Shop();
    old.exec(`${MIGRATIONS[9]}\nPRAGMA user_version = 10;`);
    // step 5 rows: a voided expense and a 3-deep correction chain on the sale
    insert(old, 'expenses', { ...entry('e1x'), item: 'বিদ্যুৎ বিল', amount_poisha: 50000, corrects_id: 'e1', voided: 1, entry_at: now });
    insert(old, 'sales', {
      ...entry('s3'), product_id: 'p1', quantity: 4, sell_price_poisha: 6000, amount_poisha: 24000, cost_price_poisha: 5500,
      credit: 1, customer_id: 'c1', voice_log_id: 'v1', basket_id: 'b1', line_no: 1, corrects_id: 's2', entry_at: now,
    });
    const before = dumpAll(old);
    const views = () => ({
      stock: old.prepare('SELECT * FROM v_stock').all(),
      sales: old.prepare('SELECT id, quantity, at FROM v_sales').all(),
      expenses: old.prepare('SELECT id FROM v_expenses').all(),
      ledger: old.prepare('SELECT id, amount_poisha FROM v_ledger').all(),
      day: old.prepare('SELECT id FROM v_day_close').all(),
    });
    const viewsBefore = views();
    await expect(migrate(adapter(old))).resolves.toBe(10);
    expect(old.prepare('PRAGMA user_version').get()).toEqual({ user_version: SCHEMA_VERSION });
    const after = dumpAll(old);
    for (const t of TABLES) {
      expect(after[t]!.map((r, k) => Object.fromEntries(Object.keys(before[t]![k]!).map((c) => [c, r[c]])))).toEqual(before[t]);
    }
    expect(views()).toEqual(viewsBefore);
    expect(old.prepare('SELECT id, root_id, rev FROM sales ORDER BY id').all()).toEqual([
      { id: 's1', root_id: 's1', rev: 0 },
      { id: 's2', root_id: 's1', rev: 1 },
      { id: 's3', root_id: 's1', rev: 2 },
    ]);
    expect(old.prepare("SELECT root_id, rev FROM expenses WHERE id = 'e1x'").get()).toEqual({ root_id: 'e1', rev: 1 });
    expect(old.prepare('SELECT merged_into FROM products').get()).toEqual({ merged_into: null });
    for (const t of ['sync_state', 'sync_meta', 'sync_inbox']) expect(old.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get()).toEqual({ n: 0 });
    expect(() => old.exec("UPDATE sales SET quantity = 1 WHERE id = 's3'")).toThrow(/append-only/);
    expect(() => old.exec("DELETE FROM sales WHERE id = 's3'")).toThrow(/append-only/);
    // new rows still get root/rev
    insert(old, 'sales', {
      ...entry('s4'), product_id: 'p1', quantity: 5, sell_price_poisha: 6000, amount_poisha: 30000, cost_price_poisha: 5500,
      credit: 1, customer_id: 'c1', corrects_id: 's3', created_at: now + 9,
    });
    expect(old.prepare("SELECT root_id, rev FROM sales WHERE id = 's4'").get()).toEqual({ root_id: 's1', rev: 3 });
    expect(old.prepare('SELECT id FROM v_sales').all()).toEqual([{ id: 's4' }]);
    old.close();
  });

  it('two phones correcting the same entry: both kept, the later one counts', () => {
    insert(raw, 'expenses', { ...entry('e1'), item: 'বিল', amount_poisha: 50000 });
    insert(raw, 'expenses', { ...entry('eA'), item: 'বিল', amount_poisha: 45000, corrects_id: 'e1', created_at: now + 20, device_id: 'phoneA' });
    insert(raw, 'expenses', { ...entry('eB'), item: 'বিল', amount_poisha: 40000, corrects_id: 'e1', created_at: now + 10, device_id: 'phoneB' });
    expect(raw.prepare('SELECT id, amount_poisha FROM v_expenses').all()).toEqual([{ id: 'eA', amount_poisha: 45000 }]);
    expect(raw.prepare('SELECT COUNT(*) AS n FROM expenses').get()).toEqual({ n: 3 });
    // B then corrects its own (deeper) → B's chain wins, A's stays in history
    insert(raw, 'expenses', { ...entry('eB2'), item: 'বিল', amount_poisha: 41000, corrects_id: 'eB', created_at: now + 15 });
    expect(raw.prepare('SELECT id FROM v_expenses').all()).toEqual([{ id: 'eB2' }]);
  });

  it('the update guard only lets the root fill through', () => {
    insert(raw, 'expenses', { ...entry('e1'), item: 'বিল', amount_poisha: 50000 });
    expect(raw.prepare("SELECT root_id, rev FROM expenses WHERE id = 'e1'").get()).toEqual({ root_id: 'e1', rev: 0 });
    expect(() => raw.exec("UPDATE expenses SET root_id = 'x' WHERE id = 'e1'")).toThrow(/append-only/);
  });

  it('v11 shop phone (step 7, synced) → v12: rows and sync state kept, its own unsent clips queued', async () => {
    const old = v9Shop();
    old.exec(`${MIGRATIONS[9]}\nPRAGMA user_version = 10;`);
    old.exec(`${MIGRATIONS[10]}\nPRAGMA user_version = 11;`);
    // another phone's log came in by sync (no audio here), one typed log, one stt error
    insert(old, 'voice_logs', { ...row('v2'), device_id: 'd2', transcript: 'ডাল ১ কেজি', device_name: 'কর্মচারী', audio_status: 'local' });
    insert(old, 'voice_logs', { ...row('v3'), transcript: 'চিনি ২ কেজি', device_name: 'আব্বু', source: 'typed' });
    insert(old, 'voice_logs', {
      ...row('v4'), transcript: '', device_name: 'আব্বু', outcome: 'stt_error', stt_error: 'no-speech',
      audio_path: 'file:///x/voice_4.wav', audio_status: 'local', created_at: now + 5,
    });
    old.exec("INSERT INTO sync_state VALUES ('voice_logs', 'v1', 1763000000000), ('sales', 's1', 1763000000000)");
    old.exec("INSERT INTO sync_meta VALUES ('uid', 'shop-uid'), ('pull:sales', '1763000000500')");
    const before = dumpAll(old);
    const state = old.prepare('SELECT * FROM sync_state ORDER BY tbl, row_id').all();
    await expect(migrate(adapter(old))).resolves.toBe(11);
    expect(old.prepare('PRAGMA user_version').get()).toEqual({ user_version: SCHEMA_VERSION });
    const after = dumpAll(old);
    for (const t of TABLES) {
      expect(after[t]!.map((r, k) => Object.fromEntries(Object.keys(before[t]![k]!).map((c) => [c, r[c]])))).toEqual(before[t]);
    }
    expect(old.prepare('SELECT * FROM sync_state ORDER BY tbl, row_id').all()).toEqual(state);
    expect(old.prepare("SELECT value FROM sync_meta WHERE key = 'uid'").get()).toEqual({ value: 'shop-uid' });
    // only this phone's clips (audio_path) that aren't on Drive yet
    expect(old.prepare('SELECT voice_log_id, attempts, next_at, last_error, queued_at FROM audio_queue ORDER BY voice_log_id').all()).toEqual([
      { voice_log_id: 'v1', attempts: 0, next_at: 0, last_error: null, queued_at: now },
      { voice_log_id: 'v4', attempts: 0, next_at: 0, last_error: null, queued_at: now + 5 },
    ]);
    // drive_file_id / audio_status (v1 columns) still take the new values
    old.exec("UPDATE voice_logs SET drive_file_id = 'drv1', audio_status = 'uploaded' WHERE id = 'v1'");
    old.exec("UPDATE voice_logs SET audio_status = 'expired' WHERE id = 'v4'");
    expect(() => old.exec("UPDATE voice_logs SET audio_status = 'gone' WHERE id = 'v1'")).toThrow();
    old.close();
  });

  it('v12 shop phone (step 8, Drive on) → v13: every row, queue and sync state kept; empty understand_queue', async () => {
    const old = v9Shop();
    for (let v = 9; v < 12; v++) old.exec(`${MIGRATIONS[v]}\nPRAGMA user_version = ${v + 1};`);
    insert(old, 'voice_logs', {
      ...row('v2'), transcript: 'ডাল ১ কেজি', device_name: 'আব্বু', audio_path: 'file:///doc/v2.aac', audio_status: 'uploaded',
      drive_file_id: 'drv2', engine: 'gemini', gemini_json: '{"intent":"sale"}', outcome: 'saved',
    });
    // v12 queued v1's clip (its audio_path, not yet on Drive)
    old.exec("INSERT INTO sync_state VALUES ('voice_logs', 'v1', 1763000000000)");
    const before = dumpAll(old);
    await expect(migrate(adapter(old))).resolves.toBe(12);
    expect(old.prepare('PRAGMA user_version').get()).toEqual({ user_version: SCHEMA_VERSION });
    const kept = dumpAll(old);
    for (const t of TABLES) {
      expect(kept[t]!.map((r, k) => Object.fromEntries(Object.keys(before[t]![k]!).map((c) => [c, r[c]])))).toEqual(before[t]);
    }
    expect(old.prepare('SELECT voice_log_id FROM audio_queue').all()).toEqual([{ voice_log_id: 'v1' }]);
    expect(old.prepare('SELECT COUNT(*) AS n FROM understand_queue').get()).toEqual({ n: 0 });
    old.exec("INSERT INTO understand_queue (voice_log_id, tab, queued_at) VALUES ('v1', 'sale', 1)");
    expect(old.prepare("SELECT state, attempts, next_at FROM understand_queue").get()).toEqual({ state: 'waiting', attempts: 0, next_at: 0 });
    expect(() => old.exec("UPDATE understand_queue SET state = 'done'")).toThrow();
    old.close();
  });

  it('v13 shop phone (Gemini only, queue in use) → v14: every row kept, v_ledger shows the new note', async () => {
    const old = v9Shop();
    for (let v = 9; v < 13; v++) old.exec(`${MIGRATIONS[v]}\nPRAGMA user_version = ${v + 1};`);
    old.exec("INSERT INTO understand_queue (voice_log_id, tab, queued_at) VALUES ('v1', 'sale', 1763000000000)");
    const before = dumpAll(old);
    const viewBefore = old.prepare('SELECT id, party_id, amount_poisha, at FROM v_ledger ORDER BY id').all();
    await expect(migrate(adapter(old))).resolves.toBe(13);
    expect(old.prepare('PRAGMA user_version').get()).toEqual({ user_version: SCHEMA_VERSION });
    const after = dumpAll(old);
    for (const t of TABLES) {
      expect(after[t]!.map((r, k) => Object.fromEntries(Object.keys(before[t]![k]!).map((c) => [c, r[c]])))).toEqual(before[t]);
    }
    expect(old.prepare('SELECT id, party_id, amount_poisha, at FROM v_ledger ORDER BY id').all()).toEqual(viewBefore);
    expect(old.prepare("SELECT note FROM v_ledger WHERE id = 'l1'").get()).toEqual({ note: null });
    // v16 drops the Gemini-era queue rows (offline 🎤 uses the table again)
    expect(old.prepare('SELECT COUNT(*) AS n FROM understand_queue').get()).toEqual({ n: 0 });
    insert(old, 'ledger', { ...entry('l2'), party_id: 'c1', kind: 'baki', amount_poisha: 50000, note: 'তেল, আটা, ময়দা, সুজি', created_at: now + 5 });
    expect(old.prepare("SELECT note, amount_poisha FROM v_ledger WHERE id = 'l2'").get()).toEqual({ note: 'তেল, আটা, ময়দা, সুজি', amount_poisha: 50000 });
    // still append-only
    expect(() => old.exec("UPDATE ledger SET note = 'x' WHERE id = 'l2'")).toThrow(/append-only/);
    old.close();
  });

  it('v14 shop phone → v15: every row kept, v_sales shows the new note, stock unchanged', async () => {
    const old = v9Shop();
    for (let v = 9; v < 14; v++) old.exec(`${MIGRATIONS[v]}\nPRAGMA user_version = ${v + 1};`);
    const before = dumpAll(old);
    const sales = () => old.prepare('SELECT id, product_id, quantity, amount_poisha, at FROM v_sales ORDER BY id').all();
    const stock = () => old.prepare('SELECT * FROM v_stock ORDER BY product_id').all();
    const [salesBefore, stockBefore] = [sales(), stock()];
    expect(salesBefore.length).toBeGreaterThan(0);
    await expect(migrate(adapter(old))).resolves.toBe(14);
    expect(old.prepare('PRAGMA user_version').get()).toEqual({ user_version: SCHEMA_VERSION });
    const after = dumpAll(old);
    for (const t of TABLES) {
      expect(after[t]!.map((r, k) => Object.fromEntries(Object.keys(before[t]![k]!).map((c) => [c, r[c]])))).toEqual(before[t]);
    }
    expect(sales()).toEqual(salesBefore);
    expect(stock()).toEqual(stockBefore);
    expect(old.prepare('SELECT DISTINCT note FROM v_sales').all()).toEqual([{ note: null }]);
    insert(old, 'sales', {
      ...entry('s9'), product_id: 'p1', quantity: 1, sell_price_poisha: 10000, amount_poisha: 10000,
      cost_price_poisha: 0, cost_known: 0, note: 'আদা, চাল', created_at: now + 5,
    });
    expect(old.prepare("SELECT note, amount_poisha FROM v_sales WHERE id = 's9'").get()).toEqual({ note: 'আদা, চাল', amount_poisha: 10000 });
    // still append-only
    expect(() => old.exec("UPDATE sales SET note = 'x' WHERE id = 's9'")).toThrow(/append-only/);
    old.close();
  });

  it('v15 shop phone (Gemini clips left in the queue) → v16: queue emptied, its pending logs cancelled, every other row kept', async () => {
    const old = v9Shop();
    for (let v = 9; v < 15; v++) old.exec(`${MIGRATIONS[v]}\nPRAGMA user_version = ${v + 1};`);
    // a Gemini clip that never got an answer (pending), and one answered and saved but still listed
    insert(old, 'voice_logs', { ...row('vq1'), transcript: '', device_name: 'আব্বু', audio_path: 'file:///doc/vq1.wav', audio_status: 'local', outcome: 'pending' });
    insert(old, 'voice_logs', { ...row('vq2'), transcript: 'সাজু ৫০ টাকা জমা', device_name: 'আব্বু', audio_path: 'file:///doc/vq2.aac', audio_status: 'uploaded', drive_file_id: 'drv9', outcome: 'saved' });
    old.exec("INSERT INTO understand_queue (voice_log_id, tab, state, queued_at) VALUES ('vq1', 'sale', 'waiting', 1763000000000), ('vq2', 'ledger', 'ready', 1763000100000)");
    old.exec("INSERT INTO audio_queue (voice_log_id, next_at, queued_at) VALUES ('vq1', 1763000120000, 1763000000000)");
    const before = dumpAll(old);
    const vq1Before = old.prepare("SELECT updated_at FROM voice_logs WHERE id = 'vq1'").get() as { updated_at: number };
    await expect(migrate(adapter(old))).resolves.toBe(15);
    expect(old.prepare('PRAGMA user_version').get()).toEqual({ user_version: SCHEMA_VERSION });
    const after = dumpAll(old);
    for (const t of TABLES) {
      const keep = (rows: Record<string, unknown>[]) => (t === 'voice_logs' ? rows.filter((r) => r.id !== 'vq1') : rows);
      expect(keep(after[t]!).map((r) => Object.fromEntries(Object.keys(keep(before[t]!)[0] ?? {}).map((c) => [c, r[c]])))).toEqual(keep(before[t]!));
    }
    const vq1 = old.prepare("SELECT outcome, transcript, audio_path, updated_at FROM voice_logs WHERE id = 'vq1'").get() as { outcome: string; updated_at: number };
    expect(vq1).toMatchObject({ outcome: 'cancelled', transcript: '', audio_path: 'file:///doc/vq1.wav' });
    expect(vq1.updated_at).toBeGreaterThan(vq1Before.updated_at); // the other phones see it
    expect(old.prepare("SELECT outcome FROM voice_logs WHERE id = 'vq2'").get()).toEqual({ outcome: 'saved' });
    expect(old.prepare('SELECT COUNT(*) AS n FROM understand_queue').get()).toEqual({ n: 0 });
    // the upload queue keeps its row (it drops a cancelled clip itself)
    expect(old.prepare('SELECT voice_log_id FROM audio_queue ORDER BY voice_log_id').all()).toEqual([{ voice_log_id: 'v1' }, { voice_log_id: 'vq1' }]);
    // new columns: who it was said for, from a customer's screen
    old.exec("INSERT INTO understand_queue (voice_log_id, tab, queued_at, customer, kind) VALUES ('vq2', 'ledger', 5, 'সাজু', 'joma')");
    expect(old.prepare('SELECT state, customer, kind FROM understand_queue').get()).toEqual({ state: 'waiting', customer: 'সাজু', kind: 'joma' });
    old.close();
  });
  it('v16 shop phone (two phones synced) → v17: every row kept, devices get the ফোনগুলো columns (null), device_events empty and append-only', async () => {
    const old = v9Shop();
    for (let v = 9; v < 16; v++) old.exec(`${MIGRATIONS[v]}\nPRAGMA user_version = ${v + 1};`);
    insert(old, 'devices', { ...row('d2'), device_id: 'd2', device_name: 'রফিক', role: 'staff' });
    old.exec("INSERT INTO sync_state (tbl, row_id, pushed_at) VALUES ('devices', 'd2', 1763000000000)");
    old.exec("INSERT INTO understand_queue (voice_log_id, tab, queued_at, customer, kind) VALUES ('v1', 'ledger', 5, 'করিম', 'joma')");
    const before = dumpAll(old);
    await expect(migrate(adapter(old))).resolves.toBe(16);
    expect(old.prepare('PRAGMA user_version').get()).toEqual({ user_version: SCHEMA_VERSION });
    const after = dumpAll(old);
    for (const t of TABLES) {
      expect(after[t]!.map((r) => Object.fromEntries(Object.keys(before[t]![0] ?? {}).map((c) => [c, r[c]])))).toEqual(before[t]);
    }
    expect(old.prepare('SELECT id, model, session_id, signed_in, last_seen_at FROM devices ORDER BY id').all()).toEqual([
      { id: 'd1', model: null, session_id: null, signed_in: null, last_seen_at: null },
      { id: 'd2', model: null, session_id: null, signed_in: null, last_seen_at: null },
    ]);
    expect(old.prepare('SELECT * FROM sync_state').all()).toEqual([{ tbl: 'devices', row_id: 'd2', pushed_at: 1763000000000 }]);
    expect(old.prepare('SELECT customer FROM understand_queue').all()).toEqual([{ customer: 'করিম' }]);
    // the new columns and table
    old.exec("UPDATE devices SET model = 'Pixel 7', session_id = 's1', signed_in = 1, last_seen_at = 5 WHERE id = 'd1'");
    expect(() => old.exec("UPDATE devices SET signed_in = 2 WHERE id = 'd1'")).toThrow(/CHECK/);
    expect(old.prepare('SELECT COUNT(*) AS n FROM device_events').get()).toEqual({ n: 0 });
    insert(old, 'device_events', { ...row('e1'), device_name: 'আব্বু', target_device_id: 'd2', action: 'logout', target_session: 's9' });
    expect(() => old.exec("UPDATE device_events SET action = 'admin_on'")).toThrow(/append-only/);
    expect(() => old.exec('DELETE FROM device_events')).toThrow(/append-only/);
    expect(() => insert(old, 'device_events', { ...row('e2'), device_name: 'x', target_device_id: 'd2', action: 'boss' })).toThrow(/CHECK/);
    old.close();
  });
  it('v17 shop phone (ফোনগুলো, two phones) → v18: every row kept, cash and stock the same, adjustments empty and append-only', async () => {
    const old = v9Shop();
    for (let v = 9; v < 17; v++) old.exec(`${MIGRATIONS[v]}\nPRAGMA user_version = ${v + 1};`);
    insert(old, 'devices', { ...row('d2'), device_id: 'd2', device_name: 'রফিক', role: 'staff' });
    insert(old, 'device_events', { ...row('ev1'), device_name: 'আব্বু', target_device_id: 'd2', action: 'admin_on' });
    old.exec("INSERT INTO sync_state (tbl, row_id, pushed_at) VALUES ('device_events', 'ev1', 1763000000000)");
    const before = dumpAll(old);
    const stock = old.prepare('SELECT * FROM v_stock ORDER BY product_id').all();
    await expect(migrate(adapter(old))).resolves.toBe(17);
    expect(old.prepare('PRAGMA user_version').get()).toEqual({ user_version: SCHEMA_VERSION });
    const after = dumpAll(old);
    // purchases.note comes in v19
    for (const t of [...TABLES, 'device_events'])
      expect(t === 'purchases' ? after[t]!.map(({ note: _note, ...r }) => r) : after[t]).toEqual(before[t]);
    expect(old.prepare('SELECT * FROM v_stock ORDER BY product_id').all()).toEqual(stock);
    expect(old.prepare('SELECT * FROM sync_state').all()).toEqual([{ tbl: 'device_events', row_id: 'ev1', pushed_at: 1763000000000 }]);
    // the new table: entry rules like the others
    expect(old.prepare('SELECT COUNT(*) AS n FROM adjustments').get()).toEqual({ n: 0 });
    insert(old, 'adjustments', { ...entry('a1'), target: 'cash', from_poisha: 500000, to_poisha: 480000, amount_poisha: -20000 });
    insert(old, 'adjustments', { ...entry('a2'), target: 'cash', from_poisha: 500000, to_poisha: 480000, amount_poisha: -20000, corrects_id: 'a1', voided: 1 });
    expect(old.prepare('SELECT id, root_id, rev FROM adjustments ORDER BY id').all()).toEqual([
      { id: 'a1', root_id: 'a1', rev: 0 },
      { id: 'a2', root_id: 'a1', rev: 1 },
    ]);
    expect(old.prepare('SELECT COUNT(*) AS n FROM v_adjustments').get()).toEqual({ n: 0 });
    expect(() => old.exec('UPDATE adjustments SET amount_poisha = 1')).toThrow(/append-only/);
    expect(() => old.exec('DELETE FROM adjustments')).toThrow(/append-only/);
    expect(() => insert(old, 'adjustments', { ...entry('a3'), target: 'baki', from_poisha: 0, to_poisha: 1, amount_poisha: 1 })).toThrow(/CHECK/);
    old.close();
  });
  it('v18 shop phone → v19: every row kept, cash and stock the same; purchases.note; savings empty and append-only', async () => {
    const old = v9Shop();
    for (let v = 9; v < 18; v++) old.exec(`${MIGRATIONS[v]}\nPRAGMA user_version = ${v + 1};`);
    insert(old, 'adjustments', { ...entry('adj1'), target: 'cash', from_poisha: 500000, to_poisha: 480000, amount_poisha: -20000 });
    const before = dumpAll(old);
    expect(before.purchases!.length).toBeGreaterThan(0);
    const stock = old.prepare('SELECT * FROM v_stock ORDER BY product_id').all();
    const purchases = old.prepare('SELECT id, total_poisha FROM v_purchases ORDER BY id').all();
    await expect(migrate(adapter(old))).resolves.toBe(18);
    expect(old.prepare('PRAGMA user_version').get()).toEqual({ user_version: SCHEMA_VERSION });
    const after = dumpAll(old);
    for (const t of TABLES) {
      if (t !== 'purchases') expect(after[t]).toEqual(before[t]);
    }
    // purchases: every old column kept, the new note empty
    expect(after.purchases!.map(({ note, ...r }) => (expect(note).toBeNull(), r))).toEqual(before.purchases);
    expect(old.prepare('SELECT id, amount_poisha FROM v_adjustments').all()).toEqual([{ id: 'adj1', amount_poisha: -20000 }]);
    expect(old.prepare('SELECT * FROM v_stock ORDER BY product_id').all()).toEqual(stock);
    expect(old.prepare('SELECT id, total_poisha FROM v_purchases ORDER BY id').all()).toEqual(purchases);
    // old purchases have no goods text; the view shows the new column
    expect(old.prepare('SELECT COUNT(*) AS n FROM v_purchases WHERE note IS NOT NULL').get()).toEqual({ n: 0 });
    // সঞ্চয়: entry rules like adjustments
    expect(old.prepare('SELECT COUNT(*) AS n FROM savings').get()).toEqual({ n: 0 });
    insert(old, 'savings', { ...entry('s1'), amount_poisha: 50000, entry_at: now });
    insert(old, 'savings', { ...entry('s2'), amount_poisha: 70000, entry_at: now, corrects_id: 's1' });
    expect(old.prepare('SELECT id, root_id, rev FROM savings ORDER BY id').all()).toEqual([
      { id: 's1', root_id: 's1', rev: 0 },
      { id: 's2', root_id: 's1', rev: 1 },
    ]);
    expect(old.prepare('SELECT id, amount_poisha, at FROM v_savings').all()).toEqual([{ id: 's2', amount_poisha: 70000, at: now }]);
    expect(() => old.exec('UPDATE savings SET amount_poisha = 1')).toThrow(/append-only/);
    expect(() => old.exec('DELETE FROM savings')).toThrow(/append-only/);
    expect(() => insert(old, 'savings', { ...entry('s3'), amount_poisha: -1 })).toThrow(/CHECK/);
    old.close();
  });
  it('v19 shop phone → v20: every row kept (adjustments, savings too); total_fixes empty and append-only', async () => {
    const old = v9Shop();
    for (let v = 9; v < 19; v++) old.exec(`${MIGRATIONS[v]}\nPRAGMA user_version = ${v + 1};`);
    insert(old, 'adjustments', { ...entry('adj1'), target: 'sales', from_poisha: 500000, to_poisha: 550000, amount_poisha: 50000 });
    insert(old, 'savings', { ...entry('s1'), amount_poisha: 50000, entry_at: now });
    insert(old, 'purchases', { ...entry('pg1'), product_id: old.prepare('SELECT id FROM products LIMIT 1').get()!.id as string, quantity: 0, buy_price_poisha: 0, total_poisha: 60000, paid_cash: 1, note: '২ কেজি আটা' });
    const before = dumpAll(old);
    const stock = old.prepare('SELECT * FROM v_stock ORDER BY product_id').all();
    const keep = (t: string) => old.prepare(`SELECT * FROM ${t} ORDER BY id`).all();
    const adjustments = keep('adjustments');
    const savings = keep('savings');
    await expect(migrate(adapter(old))).resolves.toBe(19);
    expect(old.prepare('PRAGMA user_version').get()).toEqual({ user_version: SCHEMA_VERSION });
    const after = dumpAll(old);
    for (const t of TABLES) expect(after[t]).toEqual(before[t]);
    expect(keep('adjustments')).toEqual(adjustments);
    expect(keep('savings')).toEqual(savings);
    expect(old.prepare('SELECT * FROM v_stock ORDER BY product_id').all()).toEqual(stock);
    // a day's total set by hand: entry rules like adjustments, any of the four totals
    expect(old.prepare('SELECT COUNT(*) AS n FROM total_fixes').get()).toEqual({ n: 0 });
    for (const [id, target] of [['f1', 'sales'], ['f2', 'baki'], ['f3', 'joma'], ['f4', 'expense']] as const)
      insert(old, 'total_fixes', { ...entry(id), target, from_poisha: 1000, to_poisha: 3000, amount_poisha: 2000, entry_at: now });
    insert(old, 'total_fixes', { ...entry('f5'), target: 'baki', from_poisha: 1000, to_poisha: 3000, amount_poisha: 2000, entry_at: now, corrects_id: 'f2', voided: 1 });
    expect(old.prepare("SELECT id, root_id, rev FROM total_fixes WHERE id IN ('f2', 'f5') ORDER BY id").all()).toEqual([
      { id: 'f2', root_id: 'f2', rev: 0 },
      { id: 'f5', root_id: 'f2', rev: 1 },
    ]);
    expect(old.prepare('SELECT id, target, at FROM v_total_fixes ORDER BY id').all()).toEqual([
      { id: 'f1', target: 'sales', at: now },
      { id: 'f3', target: 'joma', at: now },
      { id: 'f4', target: 'expense', at: now },
    ]);
    expect(() => old.exec('UPDATE total_fixes SET amount_poisha = 1')).toThrow(/append-only/);
    expect(() => old.exec('DELETE FROM total_fixes')).toThrow(/append-only/);
    old.close();
  });
  it('v20 shop phone (বাকি with goods, a day fix) → v21: every row kept, balances and stock the same; goods_splits empty and append-only', async () => {
    const old = v9Shop();
    for (let v = 9; v < 20; v++) old.exec(`${MIGRATIONS[v]}\nPRAGMA user_version = ${v + 1};`);
    const party = old.prepare('SELECT id FROM customers LIMIT 1').get()!.id as string;
    insert(old, 'ledger', { ...entry('lb1'), party_id: party, kind: 'baki', amount_poisha: 18000, note: 'এক কেজি ময়দা, একটা কোক' });
    insert(old, 'total_fixes', { ...entry('f1'), target: 'baki', from_poisha: 1000, to_poisha: 3000, amount_poisha: 2000, entry_at: now });
    const before = dumpAll(old);
    const stock = old.prepare('SELECT * FROM v_stock ORDER BY product_id').all();
    const ledger = old.prepare('SELECT * FROM v_ledger ORDER BY id').all();
    const fixes = old.prepare('SELECT * FROM total_fixes ORDER BY id').all();
    await expect(migrate(adapter(old))).resolves.toBe(20);
    expect(old.prepare('PRAGMA user_version').get()).toEqual({ user_version: SCHEMA_VERSION });
    const after = dumpAll(old);
    for (const t of TABLES) expect(after[t]).toEqual(before[t]);
    expect(old.prepare('SELECT * FROM v_stock ORDER BY product_id').all()).toEqual(stock);
    expect(old.prepare('SELECT * FROM v_ledger ORDER BY id').all()).toEqual(ledger);
    expect(old.prepare('SELECT * FROM total_fixes ORDER BY id').all()).toEqual(fixes);
    // a বাকি's products: entry rules like the others, a correction replaces it in the view
    expect(old.prepare('SELECT COUNT(*) AS n FROM goods_splits').get()).toEqual({ n: 0 });
    const items = JSON.stringify([{ product: 'ময়দা', quantity: 1, unit: 'kg', unitPrice: null, total: 90 }]);
    insert(old, 'goods_splits', { ...entry('g1'), ledger_id: 'lb1', goods: 'এক কেজি ময়দা, একটা কোক', items_json: items, model: 'gemini-3.5-flash-lite' });
    insert(old, 'goods_splits', { ...entry('g2'), ledger_id: 'lb1', goods: 'এক কেজি ময়দা, একটা কোক', items_json: '[]', model: null, corrects_id: 'g1' });
    expect(old.prepare('SELECT id, root_id, rev FROM goods_splits ORDER BY id').all()).toEqual([
      { id: 'g1', root_id: 'g1', rev: 0 },
      { id: 'g2', root_id: 'g1', rev: 1 },
    ]);
    expect(old.prepare('SELECT id, ledger_id, items_json FROM v_goods_splits').all()).toEqual([{ id: 'g2', ledger_id: 'lb1', items_json: '[]' }]);
    expect(() => old.exec("UPDATE goods_splits SET goods = 'x'")).toThrow(/append-only/);
    expect(() => old.exec('DELETE FROM goods_splits')).toThrow(/append-only/);
    old.close();
  });

  it('v21 shop phone (বাকি split by Gemini, a fixed list) → v22: every row kept; old lists wait for review; reviews are new rows', async () => {
    const old = v9Shop();
    for (let v = 9; v < 21; v++) old.exec(`${MIGRATIONS[v]}\nPRAGMA user_version = ${v + 1};`);
    const party = old.prepare('SELECT id FROM customers LIMIT 1').get()!.id as string;
    insert(old, 'ledger', { ...entry('lb1'), party_id: party, kind: 'baki', amount_poisha: 18000, note: 'এক কেজি ময়দা, একটা কোক' });
    insert(old, 'ledger', { ...entry('lb2'), party_id: party, kind: 'baki', amount_poisha: 2000, note: 'দুইটা আচার' });
    const items = JSON.stringify([{ product: 'ময়দা', quantity: 1, unit: 'kg', unitPrice: null, total: 90 }]);
    insert(old, 'goods_splits', { ...entry('g1'), ledger_id: 'lb1', goods: 'এক কেজি ময়দা, একটা কোক', items_json: items, model: 'gemini-3.5-flash-lite' });
    insert(old, 'goods_splits', { ...entry('g2'), ledger_id: 'lb2', goods: 'দুইটা আচার', items_json: '[]', model: null });
    const before = dumpAll(old);
    const ledger = old.prepare('SELECT * FROM v_ledger ORDER BY id').all();
    const splits = old.prepare('SELECT * FROM goods_splits ORDER BY id').all();
    await expect(migrate(adapter(old))).resolves.toBe(21);
    expect(old.prepare('PRAGMA user_version').get()).toEqual({ user_version: SCHEMA_VERSION });
    const after = dumpAll(old);
    for (const t of TABLES) expect(after[t]).toEqual(before[t]);
    expect(old.prepare('SELECT * FROM v_ledger ORDER BY id').all()).toEqual(ledger);
    // the old lists are kept as they were, now with review = null (waiting)
    expect(old.prepare('SELECT * FROM goods_splits ORDER BY id').all()).toEqual(splits.map((r) => ({ ...(r as object), review: null })));
    expect(old.prepare('SELECT id, review FROM v_goods_splits ORDER BY id').all()).toEqual([
      { id: 'g1', review: null },
      { id: 'g2', review: null },
    ]);
    insert(old, 'goods_splits', { ...entry('g3'), ledger_id: 'lb1', goods: 'এক কেজি ময়দা, একটা কোক', items_json: items, model: 'gemini-3.5-flash-lite', corrects_id: 'g1', review: 'ok' });
    expect(old.prepare('SELECT id, review FROM v_goods_splits ORDER BY id').all()).toEqual([
      { id: 'g2', review: null },
      { id: 'g3', review: 'ok' },
    ]);
    expect(() => insert(old, 'goods_splits', { ...entry('g4'), ledger_id: 'lb2', goods: 'x', items_json: '[]', review: 'maybe' })).toThrow(/CHECK/);
    expect(() => old.exec("UPDATE goods_splits SET review = 'no'")).toThrow(/append-only/);
    old.close();
  });

  it('v22 shop phone (খরচ of every kind, one fixed) → v23: every row kept, all still cash; new ones can be from সঞ্চয়', async () => {
    const old = v9Shop();
    for (let v = 9; v < 22; v++) old.exec(`${MIGRATIONS[v]}\nPRAGMA user_version = ${v + 1};`);
    insert(old, 'expenses', { ...entry('x1'), item: 'দোকান ভাড়া', amount_poisha: 500000 });
    insert(old, 'expenses', { ...entry('x2'), item: 'গাড়ি ভাড়া', amount_poisha: 3000 });
    insert(old, 'expenses', { ...entry('x3'), item: 'গাড়ি ভাড়া', amount_poisha: 2000, corrects_id: 'x2' });
    const before = dumpAll(old);
    const all = old.prepare('SELECT * FROM expenses ORDER BY id').all();
    const live = old.prepare('SELECT * FROM v_expenses ORDER BY id').all();
    await expect(migrate(adapter(old))).resolves.toBe(22);
    expect(old.prepare('PRAGMA user_version').get()).toEqual({ user_version: SCHEMA_VERSION });
    const after = dumpAll(old);
    for (const t of TABLES) expect(after[t]).toEqual(before[t]);
    const cash = (rows: unknown[]) => rows.map((r) => ({ ...(r as object), paid_from: null }));
    expect(old.prepare('SELECT * FROM expenses ORDER BY id').all()).toEqual(cash(all));
    expect(old.prepare('SELECT * FROM v_expenses ORDER BY id').all()).toEqual(cash(live));
    insert(old, 'expenses', { ...entry('x4'), item: 'বিদ্যুৎ বিল', amount_poisha: 120000, paid_from: 'savings' });
    expect(old.prepare("SELECT id FROM v_expenses WHERE paid_from = 'savings'").all()).toEqual([{ id: 'x4' }]);
    expect(() => old.exec("UPDATE expenses SET paid_from = 'savings'")).toThrow(/append-only/);
    old.close();
  });
});
