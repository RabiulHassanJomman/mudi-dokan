/**
 * SQLite schema + migrations (docs/Plan.md › Tech › Table).
 * Pure TS: no RN/Expo imports, so it is unit-tested in Node (see __tests__).
 *
 * Rules (CLAUDE.md):
 * - every row: id (UUID), device_id, updated_at (+ created_at)
 * - entries (purchases, sales, ledger, expenses, owner_withdrawals, day_close) are
 *   append-only: UPDATE/DELETE abort; a correction is a new row with corrects_id
 * - stock is never stored: stock = purchases − sales (v_stock)
 * - money is integer poisha (৳1 = 100), quantities are REAL in the product's unit
 *
 * Migrations only ever append: never edit a shipped one, add a new entry.
 */

/** Columns every row has. */
const ROW = `
  id TEXT PRIMARY KEY NOT NULL,
  device_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL`;

/** Extra columns every entry (append-only ledger-style row) has. */
const entry = (table: string) => `
  corrects_id TEXT REFERENCES ${table}(id),
  voice_log_id TEXT REFERENCES voice_logs(id),
  device_name TEXT NOT NULL,${ROW}`;

export const ENTRY_TABLES = [
  'purchases',
  'sales',
  'ledger',
  'expenses',
  'owner_withdrawals',
  'day_close',
] as const;

/** The DELETE guard on its own: wipePilotData drops and re-creates it. */
export const noDeleteTrigger = (table: string) => `CREATE TRIGGER ${table}_no_delete BEFORE DELETE ON ${table}
BEGIN SELECT RAISE(ABORT, '${table} is append-only: insert a correction row with corrects_id'); END;`;

const appendOnly = (table: string) => `
CREATE TRIGGER ${table}_no_update BEFORE UPDATE ON ${table}
BEGIN SELECT RAISE(ABORT, '${table} is append-only: insert a correction row with corrects_id'); END;
${noDeleteTrigger(table)}
CREATE INDEX ${table}_corrects ON ${table}(corrects_id);
CREATE INDEX ${table}_created ON ${table}(created_at);
-- rows not replaced by a later correction
CREATE VIEW v_${table} AS
  SELECT * FROM ${table} t WHERE NOT EXISTS (SELECT 1 FROM ${table} c WHERE c.corrects_id = t.id);
`;

const UNITS = `('kg','g','litre','ml','piece','packet','dozen','hali','bosta')`;

const V1 = `
CREATE TABLE devices (
  device_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('owner','staff')),${ROW}
);

CREATE TABLE products (
  name TEXT NOT NULL,
  unit TEXT NOT NULL CHECK (unit IN ${UNITS}),
  sell_price_poisha INTEGER,
  archived INTEGER NOT NULL DEFAULT 0,${ROW}
);
CREATE INDEX products_name ON products(name);

CREATE TABLE product_aliases (
  alias TEXT NOT NULL,
  product_id TEXT NOT NULL REFERENCES products(id),${ROW}
);
CREATE INDEX product_aliases_alias ON product_aliases(alias);

-- customers now; suppliers (মহাজন) use the same table from Phase 3
CREATE TABLE customers (
  name TEXT NOT NULL,
  phone TEXT,
  party_type TEXT NOT NULL DEFAULT 'customer' CHECK (party_type IN ('customer','supplier')),
  archived INTEGER NOT NULL DEFAULT 0,${ROW}
);
CREATE INDEX customers_name ON customers(name);

CREATE TABLE voice_logs (
  transcript TEXT NOT NULL,
  parsed_json TEXT,
  audio_path TEXT,
  drive_file_id TEXT,
  audio_status TEXT NOT NULL DEFAULT 'none' CHECK (audio_status IN ('none','local','uploaded','expired')),
  device_name TEXT NOT NULL,${ROW}
);
CREATE INDEX voice_logs_created ON voice_logs(created_at);

CREATE TABLE purchases (
  product_id TEXT NOT NULL REFERENCES products(id),
  quantity REAL NOT NULL,
  spoken_unit TEXT CHECK (spoken_unit IS NULL OR spoken_unit IN ${UNITS}),
  buy_price_poisha INTEGER NOT NULL,          -- per product unit
  sell_price_poisha INTEGER,                  -- per unit, if said ("বেচা ৬০")
  total_poisha INTEGER NOT NULL,
  paid_cash INTEGER NOT NULL DEFAULT 1 CHECK (paid_cash IN (0,1)),  -- নগদ কেনা lowers cash
  party_id TEXT REFERENCES customers(id),     -- supplier, Phase 3
  ${entry('purchases')}
);
CREATE INDEX purchases_product ON purchases(product_id);

CREATE TABLE sales (
  product_id TEXT NOT NULL REFERENCES products(id),
  quantity REAL NOT NULL,
  spoken_unit TEXT CHECK (spoken_unit IS NULL OR spoken_unit IN ${UNITS}),
  sell_price_poisha INTEGER NOT NULL,         -- per product unit
  amount_poisha INTEGER NOT NULL,             -- total
  cost_price_poisha INTEGER NOT NULL,         -- buy price per unit at the time of sale (profit)
  credit INTEGER NOT NULL DEFAULT 0 CHECK (credit IN (0,1)),
  customer_id TEXT REFERENCES customers(id),
  ${entry('sales')},
  CHECK (credit = 0 OR customer_id IS NOT NULL)
);
CREATE INDEX sales_product ON sales(product_id);

CREATE TABLE ledger (
  party_id TEXT NOT NULL REFERENCES customers(id),
  party_type TEXT NOT NULL DEFAULT 'customer' CHECK (party_type IN ('customer','supplier')),
  kind TEXT NOT NULL CHECK (kind IN ('baki','joma')),
  amount_poisha INTEGER NOT NULL,
  sale_id TEXT REFERENCES sales(id),          -- credit sale → its baki row
  ${entry('ledger')}
);
CREATE INDEX ledger_party ON ledger(party_id);

CREATE TABLE expenses (
  item TEXT NOT NULL,
  amount_poisha INTEGER NOT NULL,
  person TEXT,                                -- staff advance ("অগ্রিম বেতন")
  note TEXT,
  ${entry('expenses')}
);

CREATE TABLE owner_withdrawals (
  person TEXT,
  amount_poisha INTEGER NOT NULL,
  note TEXT,
  ${entry('owner_withdrawals')}
);

-- opening = Setup step ৩; close = "দিন শেষ করুন" (counted cash is the next opening)
CREATE TABLE day_close (
  business_date TEXT NOT NULL,                -- YYYY-MM-DD, shop's local date
  kind TEXT NOT NULL CHECK (kind IN ('opening','close')),
  opening_cash_poisha INTEGER NOT NULL,
  expected_cash_poisha INTEGER,
  counted_cash_poisha INTEGER,
  note_counts_json TEXT,                      -- {"1000":5,"500":4,...}
  ${entry('day_close')}
);

${ENTRY_TABLES.map(appendOnly).join('\n')}

CREATE VIEW v_stock AS
  SELECT p.id AS product_id, p.name, p.unit,
    COALESCE((SELECT SUM(quantity) FROM v_purchases WHERE product_id = p.id), 0)
      - COALESCE((SELECT SUM(quantity) FROM v_sales WHERE product_id = p.id), 0) AS stock
  FROM products p WHERE p.archived = 0;
`;

/** v2 (build step 2): pilot debug log on voice_logs; sales before any purchase have unknown cost. */
const V2 = `
ALTER TABLE voice_logs ADD COLUMN source TEXT NOT NULL DEFAULT 'voice' CHECK (source IN ('voice','typed'));
ALTER TABLE voice_logs ADD COLUMN context_tab TEXT;
ALTER TABLE voice_logs ADD COLUMN alternatives_json TEXT;   -- other STT guesses
ALTER TABLE voice_logs ADD COLUMN stt_error TEXT;           -- no-speech, network, ...
-- pending → saved | saved_edited | cancelled | unsupported | stt_error
ALTER TABLE voice_logs ADD COLUMN outcome TEXT NOT NULL DEFAULT 'pending'
  CHECK (outcome IN ('pending','saved','saved_edited','cancelled','unsupported','stt_error'));
ALTER TABLE voice_logs ADD COLUMN edits_json TEXT;          -- fields the user changed on the confirm card
ALTER TABLE voice_logs ADD COLUMN entry_table TEXT;
ALTER TABLE voice_logs ADD COLUMN entry_id TEXT;
ALTER TABLE sales ADD COLUMN cost_known INTEGER NOT NULL DEFAULT 1 CHECK (cost_known IN (0,1));
`;

/** v3: multi-item sales. Lines of one basket share basket_id; a credit basket has one baki row. */
const V3 = `
ALTER TABLE sales ADD COLUMN basket_id TEXT;
CREATE INDEX sales_basket ON sales(basket_id);
ALTER TABLE ledger ADD COLUMN basket_id TEXT;
ALTER TABLE voice_logs ADD COLUMN final_json TEXT;        -- the saved lines (pilot log)
`;

/** v4: line order inside a basket; the pilot reviewer's "did STT hear it right?" mark. */
const V4 = `
ALTER TABLE sales ADD COLUMN line_no INTEGER;                -- 1, 2, 3 … within basket_id
ALTER TABLE voice_logs ADD COLUMN stt_ok INTEGER CHECK (stt_ok IS NULL OR stt_ok IN (0,1));
`;

/**
 * v5 (build step 3): the shop's name (one row, id 'shop', so every phone's copy merges on
 * sync), and voice_logs.via = 'pick' for ছবি দেখে entries (kept out of the parser accuracy).
 * The opening cash from Setup is a day_close 'opening' entry (table from v1).
 */
const V5 = `
CREATE TABLE shop (
  name TEXT NOT NULL,${ROW}
);
ALTER TABLE voice_logs ADD COLUMN via TEXT CHECK (via IS NULL OR via IN ('pick'));
`;

/**
 * v6 (build step 4a): every intent is saved now, so each log records its intent (the
 * parsed one, then the confirmed one) for the eval. Old pilot logs get it from parsed_json.
 */
const V6 = `
ALTER TABLE voice_logs ADD COLUMN intent TEXT;
UPDATE voice_logs SET intent = json_extract(parsed_json, '$.intent') WHERE parsed_json IS NOT NULL;
`;

/**
 * v7: Gemini audio (optional engine) next to Android STT + rule parser.
 * engine = the setting when the command was spoken (null = before v7, android);
 * parsed_by = whose result the confirm card showed (parsed_json stays "what was shown");
 * android_json / gemini_json = each engine's result; Gemini's transcript, error, latency
 * and tokens. All nullable: unused when the build has no Gemini key.
 */
const V7 = `
ALTER TABLE voice_logs ADD COLUMN engine TEXT CHECK (engine IS NULL OR engine IN ('android','gemini','both'));
ALTER TABLE voice_logs ADD COLUMN parsed_by TEXT CHECK (parsed_by IS NULL OR parsed_by IN ('android','gemini'));
ALTER TABLE voice_logs ADD COLUMN android_json TEXT;
ALTER TABLE voice_logs ADD COLUMN gemini_json TEXT;
ALTER TABLE voice_logs ADD COLUMN gemini_transcript TEXT;
ALTER TABLE voice_logs ADD COLUMN gemini_error TEXT;
ALTER TABLE voice_logs ADD COLUMN gemini_model TEXT;
ALTER TABLE voice_logs ADD COLUMN gemini_ms INTEGER;
ALTER TABLE voice_logs ADD COLUMN gemini_prompt_tokens INTEGER;
ALTER TABLE voice_logs ADD COLUMN gemini_audio_tokens INTEGER;
ALTER TABLE voice_logs ADD COLUMN gemini_output_tokens INTEGER;
ALTER TABLE voice_logs ADD COLUMN gemini_thought_tokens INTEGER;
`;

/**
 * v8: customers.note — what the list import (ক্রেতার তালিকা আনুন) takes off a name
 * ("ভাই", "মসজিদের পাশে"), so the name stays clean for matching.
 */
const V8 = `
ALTER TABLE customers ADD COLUMN note TEXT;
`;

/**
 * v9: customer_aliases — another spelling of a customer ("কোরিম" → করিম), learned when
 * a heard name is corrected to, or picked as, an existing customer. Like product_aliases.
 */
const V9 = `
CREATE TABLE customer_aliases (
  alias TEXT NOT NULL,
  customer_id TEXT NOT NULL REFERENCES customers(id),${ROW}
);
CREATE INDEX customer_aliases_alias ON customer_aliases(alias);
`;

/** The v_<table> view from v10 on: latest version, not voided, with `at` = when it happened. */
const latestView = (table: string) => `
CREATE VIEW v_${table} AS
  SELECT t.*, COALESCE(t.entry_at, t.created_at) AS at FROM ${table} t
  WHERE t.voided = 0 AND NOT EXISTS (SELECT 1 FROM ${table} c WHERE c.corrects_id = t.id);`;

const V_STOCK = `
CREATE VIEW v_stock AS
  SELECT p.id AS product_id, p.name, p.unit,
    COALESCE((SELECT SUM(quantity) FROM v_purchases WHERE product_id = p.id), 0)
      - COALESCE((SELECT SUM(quantity) FROM v_sales WHERE product_id = p.id), 0) AS stock
  FROM products p WHERE p.archived = 0;`;

/**
 * v10 (build step 5): corrections and undo.
 * - voided = 1: the correction that cancels an entry (✏️ মুছুন, "ভুল হয়েছে"). It copies the
 *   old values; the v_ views leave the entry out from then on.
 * - entry_at: when the entry happened. A correction copies its original's time, so fixing
 *   yesterday's sale today keeps it in yesterday's cash and history. null = created_at
 *   (every row before v10, and new rows). The views expose it as `at`.
 * Views are dropped and made again with the voided filter (v_stock reads two of them).
 */
const V10 = `
DROP VIEW v_stock;
${ENTRY_TABLES.map((t) => `DROP VIEW v_${t};`).join('\n')}
${ENTRY_TABLES.map(
  (t) => `ALTER TABLE ${t} ADD COLUMN voided INTEGER NOT NULL DEFAULT 0 CHECK (voided IN (0,1));
ALTER TABLE ${t} ADD COLUMN entry_at INTEGER;`,
).join('\n')}
${ENTRY_TABLES.map(latestView).join('\n')}
${V_STOCK}
`;

/**
 * From v11: the effective version of an entry. Rows of one correction chain share root_id;
 * rev = depth in the chain. The winner is the deepest row (latest created on a tie, then id),
 * so two phones correcting the same entry offline (two rows with the same corrects_id) keep
 * both rows in history but count once: the later correction. Rows nothing corrects and with
 * no newer row in their chain; voided = cancelled.
 */
const forkSafeView = (table: string) => `
CREATE VIEW v_${table} AS
  SELECT t.*, COALESCE(t.entry_at, t.created_at) AS at FROM ${table} t
  WHERE t.voided = 0
    AND NOT EXISTS (SELECT 1 FROM ${table} c WHERE c.corrects_id = t.id)
    AND NOT EXISTS (SELECT 1 FROM ${table} c WHERE c.root_id = t.root_id AND c.id <> t.id
      AND (c.rev > t.rev OR (c.rev = t.rev AND (c.created_at > t.created_at OR (c.created_at = t.created_at AND c.id > t.id)))));`;

/**
 * root_id / rev are filled by an AFTER INSERT trigger (local rows and rows pulled from other
 * phones alike, so they are never synced). The append-only UPDATE guard lets exactly that one
 * fill through (root_id still null) and blocks every other update.
 */
const rootFill = (table: string) => `
CREATE TRIGGER ${table}_root AFTER INSERT ON ${table} WHEN NEW.root_id IS NULL
BEGIN
  UPDATE ${table} SET
    root_id = COALESCE((SELECT p.root_id FROM ${table} p WHERE p.id = NEW.corrects_id), NEW.id),
    rev = COALESCE((SELECT p.rev + 1 FROM ${table} p WHERE p.id = NEW.corrects_id), 0)
  WHERE id = NEW.id;
END;
CREATE TRIGGER ${table}_no_update BEFORE UPDATE ON ${table} WHEN OLD.root_id IS NOT NULL
BEGIN SELECT RAISE(ABORT, '${table} is append-only: insert a correction row with corrects_id'); END;
CREATE INDEX ${table}_root ON ${table}(root_id);`;

const backfillRoot = (table: string) => `
ALTER TABLE ${table} ADD COLUMN root_id TEXT;
ALTER TABLE ${table} ADD COLUMN rev INTEGER;
UPDATE ${table} SET root_id = ch.root, rev = ch.depth FROM (
  WITH RECURSIVE chain(id, root, depth) AS (
    SELECT id, id, 0 FROM ${table} WHERE corrects_id IS NULL
    UNION ALL
    SELECT c.id, chain.root, chain.depth + 1 FROM ${table} c JOIN chain ON c.corrects_id = chain.id
  ) SELECT * FROM chain
) ch WHERE ${table}.id = ch.id;`;

/**
 * v11 (build step 7): multi-phone sync.
 * - root_id / rev on entries + fork-safe v_ views (see forkSafeView).
 * - products / customers.merged_into: "এই দুইটা কি একই?" merge. The duplicate is archived
 *   and points at the one kept; its entries are re-pointed by correction rows.
 * - sync bookkeeping, local only (never synced): sync_state = what this phone last pushed of
 *   each row (an entry can't take an UPDATE, so "synced_at" lives here, not on the row);
 *   sync_meta = cursors, account, counters; sync_inbox = pulled rows waiting to be applied
 *   (e.g. a sale whose product hasn't arrived yet).
 */
const V11 = `
DROP VIEW v_stock;
${ENTRY_TABLES.map((t) => `DROP VIEW v_${t};\nDROP TRIGGER ${t}_no_update;`).join('\n')}
${ENTRY_TABLES.map(backfillRoot).join('\n')}
${ENTRY_TABLES.map(rootFill).join('\n')}
${ENTRY_TABLES.map(forkSafeView).join('\n')}
${V_STOCK}
ALTER TABLE products ADD COLUMN merged_into TEXT REFERENCES products(id);
ALTER TABLE customers ADD COLUMN merged_into TEXT REFERENCES customers(id);
CREATE TABLE sync_state (
  tbl TEXT NOT NULL,
  row_id TEXT NOT NULL,
  pushed_at INTEGER NOT NULL,                 -- the row's updated_at when last pushed / pulled
  PRIMARY KEY (tbl, row_id)
) WITHOUT ROWID;
CREATE TABLE sync_meta (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT
) WITHOUT ROWID;
CREATE TABLE sync_inbox (
  tbl TEXT NOT NULL,
  row_id TEXT NOT NULL,
  data_json TEXT NOT NULL,
  server_at INTEGER NOT NULL,
  PRIMARY KEY (tbl, row_id)
) WITHOUT ROWID;
`;

/**
 * v12 (build step 8): Google Drive. voice_logs.drive_file_id and audio_status are in the
 * schema since v1 (synced): 'local' → 'uploaded' (drive_file_id set) → 'expired' (90-day
 * retention removed the clip everywhere). New, local only (never synced, not in backups):
 * audio_queue = this phone's clips waiting to go up, with the retry backoff. Clips already
 * on the phone (pilot) are queued. A 'drive:*' key in sync_meta holds folder ids and times.
 */
const V12 = `
CREATE TABLE audio_queue (
  voice_log_id TEXT PRIMARY KEY NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL DEFAULT 0,       -- not before this (ms); backoff after a failure
  last_error TEXT,
  queued_at INTEGER NOT NULL
) WITHOUT ROWID;
INSERT INTO audio_queue (voice_log_id, queued_at)
  SELECT id, created_at FROM voice_logs
  WHERE audio_path IS NOT NULL AND drive_file_id IS NULL AND audio_status = 'local';
`;

/**
 * v13: Gemini only. understand_queue = what was said while Gemini couldn't answer (no
 * internet, 429, error): the clip waits here (voice_logs has the audio_path, tab, time).
 * waiting → ready (Gemini's answer is in voice_logs.gemini_json, to be confirmed on
 * "অপেক্ষার হিসাব মিলিয়ে নিন") or unclear (Gemini answered but understood nothing).
 * Leaves the queue when the log's outcome is decided (confirmed or discarded).
 * Local only: never synced, not in backups.
 */
const V13 = `
CREATE TABLE understand_queue (
  voice_log_id TEXT PRIMARY KEY NOT NULL,
  tab TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting','ready','unclear')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL DEFAULT 0,         -- not before this (ms): backoff / 429 retryDelay
  last_error TEXT,
  queued_at INTEGER NOT NULL                  -- when it was said: the entry's time (entry_at)
) WITHOUT ROWID;
`;

/**
 * v14: ledger.note — what a বাকি was for when goods were said without quantities ("সাজুর বাকি
 * তেল, আটা, ময়দা, সুজি, মোট ৫০০ টাকা" = ৳ ৫০০ baki, note "তেল, আটা, ময়দা, সুজি"; no stock
 * changes, there is no quantity). v_ledger is made again: a view's `SELECT t.*` is fixed when
 * it is created, so it would not show the new column. Synced like every column (a phone on
 * an older version ignores it).
 */
const V14 = `
ALTER TABLE ledger ADD COLUMN note TEXT;
DROP VIEW v_ledger;
${forkSafeView('ledger')}
`;

/**
 * v15 (Android parsing): sales.note — the goods of a নগদ sale said with one total and no
 * quantities ("নগদ বিক্রি আদা, চাল ১০০ টাকা"): one sales row of the hidden goods product.
 * v_sales is made again to show the column (v_stock reads it, so it is made again too).
 */
const V15 = `
ALTER TABLE sales ADD COLUMN note TEXT;
DROP VIEW v_stock;
DROP VIEW v_sales;
${forkSafeView('sales')}
${V_STOCK}
`;

/**
 * v16 (offline 🎤, Nov 28): understand_queue is used again, for clips recorded with no internet
 * (read later by Google's recognizer from the file). The Gemini-era rows are dropped (decided
 * Nov 28) and their still-pending logs count as cancelled (so Drive and retention let them go).
 * customer / kind: said from a customer's screen (জমা নিন / বাকি দিন), read with that customer.
 * Local only, never synced.
 */
const V16 = `
UPDATE voice_logs SET outcome = 'cancelled', updated_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000
  WHERE outcome = 'pending' AND id IN (SELECT voice_log_id FROM understand_queue);
DELETE FROM understand_queue;
ALTER TABLE understand_queue ADD COLUMN customer TEXT;
ALTER TABLE understand_queue ADD COLUMN kind TEXT;
`;

/**
 * v17 (ফোনগুলো, Nov 28): which phones use the shop, who is অ্যাডমিন, remote লগ আউট.
 * devices gets what the list shows: model (e.g. "Pixel 7"), session_id (a new one on every
 * Google sign-in), signed_in (1 / 0; null = an older app that doesn't say), last_seen_at (ms,
 * at most hourly). Only a phone writes its own devices row.
 * device_events: what an admin did to a phone, append-only like the entries (so two phones
 * never overwrite each other): admin_on / admin_off, or logout of one session (a later
 * sign-in on that phone is a new session and is not touched). Synced like every table.
 */
const V17 = `
ALTER TABLE devices ADD COLUMN model TEXT;
ALTER TABLE devices ADD COLUMN session_id TEXT;
ALTER TABLE devices ADD COLUMN signed_in INTEGER CHECK (signed_in IN (0, 1));
ALTER TABLE devices ADD COLUMN last_seen_at INTEGER;
CREATE TABLE device_events (
  target_device_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('admin_on','admin_off','logout')),
  target_session TEXT,
  device_name TEXT NOT NULL,${ROW}
);
CREATE INDEX device_events_target ON device_events(target_device_id);
CREATE TRIGGER device_events_no_update BEFORE UPDATE ON device_events
BEGIN SELECT RAISE(ABORT, 'device_events is append-only'); END;
${noDeleteTrigger('device_events')}
`;

/**
 * v18 (ঠিক করুন on home, Dec 9): the shopkeeper sets হাতে ক্যাশ or আজ বিক্রি to the number
 * they know is right. Each change is an append-only adjustments row: target, the total shown
 * before (from_poisha), the total wanted (to_poisha) and amount_poisha = to − from, which
 * the totals add. cash → expected cash (and every later day); sales → the day's sales only
 * (not cash, not stock, not baki). Entry columns like the other entries, so মুছুন voids it.
 * Synced; not in ENTRY_TABLES (shipped migrations read that list), see LATER_ENTRY_TABLES.
 */
const V18 = `
CREATE TABLE adjustments (
  target TEXT NOT NULL CHECK (target IN ('cash','sales')),
  from_poisha INTEGER NOT NULL,
  to_poisha INTEGER NOT NULL,
  amount_poisha INTEGER NOT NULL,
  voided INTEGER NOT NULL DEFAULT 0 CHECK (voided IN (0,1)),
  entry_at INTEGER,
  root_id TEXT,
  rev INTEGER,
  ${entry('adjustments')}
);
${noDeleteTrigger('adjustments')}
CREATE INDEX adjustments_corrects ON adjustments(corrects_id);
CREATE INDEX adjustments_created ON adjustments(created_at);
${rootFill('adjustments')}
${forkSafeView('adjustments')}
`;

/**
 * v19 (Dec 14, user asked):
 * - কেনা said as goods and one total, like নগদ বিক্রি: purchases.note keeps the goods text
 *   ("২ কেজি আটা, ৫ কেজি চাল"); such a purchase points at the hidden goods product with
 *   quantity 0, so it lowers cash but not any product's stock.
 * - সঞ্চয়: money the owner puts aside from হাতে ক্যাশ at the end of a day. One live row per
 *   day (entry_at = that day); a change is a correction row, 0 / বাতিল voids it. Lowers
 *   expected cash from then on; not a cost (profit unchanged). Entry rules like adjustments.
 */
const V19 = `
ALTER TABLE purchases ADD COLUMN note TEXT;
DROP VIEW v_stock;
DROP VIEW v_purchases;
${forkSafeView('purchases')}
${V_STOCK}
CREATE TABLE savings (
  amount_poisha INTEGER NOT NULL CHECK (amount_poisha >= 0),
  voided INTEGER NOT NULL DEFAULT 0 CHECK (voided IN (0,1)),
  entry_at INTEGER,
  root_id TEXT,
  rev INTEGER,
  ${entry('savings')}
);
${noDeleteTrigger('savings')}
CREATE INDEX savings_corrects ON savings(corrects_id);
CREATE INDEX savings_created ON savings(created_at);
${rootFill('savings')}
${forkSafeView('savings')}
`;

/**
 * v20 (Dec 14, user asked): খাতা › মোট হিসাব ঠিক করুন. A day's total বিক্রি / বাকি / জমা / খরচ
 * set by hand (domain/dayFix), for that day only: target, the total shown before (from_poisha),
 * the total wanted (to_poisha), amount_poisha = to − from, entry_at = the day. Totals only: not
 * cash, not a customer's বাকি, not stock. A table of its own (not adjustments, whose target CHECK
 * allows only cash / sales): a phone on an older version doesn't know the table and skips its
 * rows instead of failing on them. No CHECK on target, for the same reason; the app reads
 * only the four it knows.
 */
const V20 = `
CREATE TABLE total_fixes (
  target TEXT NOT NULL,
  from_poisha INTEGER NOT NULL,
  to_poisha INTEGER NOT NULL,
  amount_poisha INTEGER NOT NULL,
  voided INTEGER NOT NULL DEFAULT 0 CHECK (voided IN (0,1)),
  entry_at INTEGER,
  root_id TEXT,
  rev INTEGER,
  ${entry('total_fixes')}
);
${noDeleteTrigger('total_fixes')}
CREATE INDEX total_fixes_corrects ON total_fixes(corrects_id);
CREATE INDEX total_fixes_created ON total_fixes(created_at);
${rootFill('total_fixes')}
${forkSafeView('total_fixes')}
`;

/**
 * v21 (Dec 18, user asked): a বাকি's goods split into products by Gemini, after it was saved
 * (gemini/split). Display only: stock, cash and balances never read it. ledger_id = the v_ledger
 * row that was split (a fixed বাকি has a new id and is split again); goods = the text that was
 * sent; items_json = [{product, quantity, unit, unitPrice, total}] (taka). Only the phone that
 * saved the বাকি sends it, and the rows sync, so the other phone shows the same list. No foreign
 * key on ledger_id: a row may arrive before its বাকি.
 */
const V21 = `
CREATE TABLE goods_splits (
  ledger_id TEXT NOT NULL,
  goods TEXT NOT NULL,
  items_json TEXT NOT NULL,
  model TEXT,
  voided INTEGER NOT NULL DEFAULT 0 CHECK (voided IN (0,1)),
  entry_at INTEGER,
  root_id TEXT,
  rev INTEGER,
  ${entry('goods_splits')}
);
${noDeleteTrigger('goods_splits')}
CREATE INDEX goods_splits_corrects ON goods_splits(corrects_id);
CREATE INDEX goods_splits_created ON goods_splits(created_at);
CREATE INDEX goods_splits_ledger ON goods_splits(ledger_id);
${rootFill('goods_splits')}
${forkSafeView('goods_splits')}
`;

/**
 * v22 (Dec 18): an admin reviews Gemini's product list before the হিসাব shows it.
 * review: null = waiting, 'ok' = approved, 'no' = rejected (the offline text stays).
 * A review is a correction row (corrects_id = the list, same items, review set) by the admin's
 * phone. Lists saved before this wait for review too.
 */
const V22 = `
ALTER TABLE goods_splits ADD COLUMN review TEXT CHECK (review IN ('ok','no'));
`;

/**
 * v23 (Dec 23): where a খরচ was paid from: 'savings' = সঞ্চয় (বিদ্যুৎ বিল, দোকান ভাড়া, বেতন),
 * null = হাতে ক্যাশ. Every খরচ saved before this stays cash.
 */
const V23 = `
ALTER TABLE expenses ADD COLUMN paid_from TEXT;
`;

/** Entry tables added after v11 (same columns, triggers and fork-safe view as ENTRY_TABLES). */
export const LATER_ENTRY_TABLES = ['adjustments', 'savings', 'total_fixes', 'goods_splits'] as const;

/**
 * Index i holds the SQL that takes the DB from user_version i to i + 1.
 * Append only; never edit or renumber a shipped one.
 */
export const MIGRATIONS: readonly string[] = [V1, V2, V3, V4, V5, V6, V7, V8, V9, V10, V11, V12, V13, V14, V15, V16, V17, V18, V19, V20, V21, V22, V23];

/**
 * Nov 14 fork: an early main build shipped v7 = customers.note (no Gemini columns) while
 * exp/gemini-audio had v7 = Gemini columns. Both now continue from v8 = V7 + V8 above.
 * A DB at version 7 gets whichever of the two column sets it lacks, then counts as v8.
 */
const FORK_VERSION = 7;
const FORK_FIX_TO = 8;

export const SCHEMA_VERSION = MIGRATIONS.length;

/** The two calls migrate() needs; expo-sqlite's SQLiteDatabase satisfies it. */
export interface MigratableDb {
  execAsync(sql: string): Promise<void>;
  getFirstAsync<T>(sql: string): Promise<T | null>;
}

/**
 * Bring the DB up to SCHEMA_VERSION. Each step runs in its own transaction
 * together with its user_version bump, so a failed step leaves the DB at the
 * previous version. Returns the version the DB was at before.
 */
export async function migrate(db: MigratableDb): Promise<number> {
  // journal_mode can't change inside a transaction; foreign_keys is per connection
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const from = row?.user_version ?? 0;
  if (from > SCHEMA_VERSION) {
    throw new Error(`DB version ${from} is newer than this app (${SCHEMA_VERSION}); update the app`);
  }
  let start = from;
  if (from === FORK_VERSION) start = await repairForkedV7(db);
  for (let v = start; v < SCHEMA_VERSION; v++) {
    await db.execAsync('BEGIN;');
    try {
      await db.execAsync(`${MIGRATIONS[v]}\nPRAGMA user_version = ${v + 1};`);
      await db.execAsync('COMMIT;');
    } catch (e) {
      await db.execAsync('ROLLBACK;');
      throw e;
    }
  }
  return from;
}

const hasColumn = async (db: MigratableDb, table: string, column: string) =>
  ((await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM pragma_table_info('${table}') WHERE name = '${column}'`))?.n ?? 0) > 0;

/** See FORK_VERSION. Returns the version to continue from. */
async function repairForkedV7(db: MigratableDb): Promise<number> {
  const hasGemini = await hasColumn(db, 'voice_logs', 'engine');
  const hasNote = await hasColumn(db, 'customers', 'note');
  // plain v7 (Gemini columns, no note): the normal v8 step adds the note
  if (hasGemini && !hasNote) return FORK_VERSION;
  await db.execAsync('BEGIN;');
  try {
    await db.execAsync(`${hasGemini ? '' : V7}${hasNote ? '' : V8}\nPRAGMA user_version = ${FORK_FIX_TO};`);
    await db.execAsync('COMMIT;');
  } catch (e) {
    await db.execAsync('ROLLBACK;');
    throw e;
  }
  return FORK_FIX_TO;
}
