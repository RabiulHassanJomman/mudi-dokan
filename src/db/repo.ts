/**
 * Reads and writes (sales, entries, the debug log, Drive/queue bookkeeping). Pure TS against a
 * small DB interface that expo-sqlite's SQLiteDatabase satisfies, so it is
 * tested on node:sqlite.
 */
import { basketSummary, storedLine, type BasketDraft, type ProductInfo } from '../domain/basket';
import { ZERO_FLOWS, addDays, dayStart, netCash, openingAnchor, settleDay, type CashAnchor, type CashFlows, type NoteCounts, type OpeningSource, type ProfitInput } from '../domain/cash';
import type { CustomerMonth } from '../domain/month';
import type { StoredEntry, StoredSaleLine } from '../domain/fix';
import type { EntryTable, RawEntry } from '../domain/history';
import { customerPlan, productPlan, type DeleteCheck, type DeletePlan } from '../domain/delete';
import { entrySummary, expensePaidFrom, GOODS_PRODUCT_ID, GOODS_PRODUCT_NAME, type EntryDraft, type PurchaseLine, savedGoods } from '../domain/entry';
import type { CustomerLine } from '../domain/customerImport';
import type { MergeItem, MergeKind } from '../domain/merge';
import type { Candidate } from '../domain/names';
import type { PickProduct } from '../domain/pick';
import type { RecentEntry } from '../domain/recent';
import { splitItems, type SplitState } from '../domain/goodsSplit';
import { LIST_KINDS, sameItems } from '../domain/listEdit';
import type { DayLedgerRow } from '../domain/dayReview';
import type { SplitItem } from '../gemini/split';
import type { StockRow } from '../domain/stock';
import type { Role, SetupDraft } from '../domain/setup';
import { FROM_SAVINGS, SAVINGS_RULE_FROM, isSavingsCost } from '../domain/savingsCost';
import { ENTRY_TABLES, LATER_ENTRY_TABLES, noDeleteTrigger } from './migrations';
import { ADJUST_LABEL, type AdjustTarget } from '../domain/adjust';
import type { DayFixTarget } from '../domain/dayFix';
import { enqueueClip } from '../drive/queue';
import type { ParsedCommand, Unit } from '../parser/types';
import { goodsNames } from '../parser/goodsNames';
import { bakiGoodsFromSaid, eachAmounts } from '../domain/reparse';

type Bind = string | number | null;

export interface Db {
  runAsync(sql: string, ...params: Bind[]): Promise<unknown>;
  getFirstAsync<T>(sql: string, ...params: Bind[]): Promise<T | null>;
  getAllAsync<T>(sql: string, ...params: Bind[]): Promise<T[]>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
}

/** Who is writing: this phone. */
export interface Writer {
  deviceId: string;
  deviceName: string;
  newId(): string;
  now(): number;
}

const rowCols = (w: Writer) => {
  const t = w.now();
  return { device_id: w.deviceId, created_at: t, updated_at: t };
};

async function insert(db: Db, table: string, values: Record<string, Bind>): Promise<void> {
  const cols = Object.keys(values);
  await db.runAsync(
    `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
    ...Object.values(values),
  );
}

// ── device ─────────────────────────────────────────────────────

export async function ensureDevice(db: Db, w: Writer, role: 'owner' | 'staff' | null): Promise<void> {
  const exists = await db.getFirstAsync<{ id: string }>('SELECT id FROM devices WHERE id = ?', w.deviceId);
  if (exists) return;
  await insert(db, 'devices', {
    id: w.deviceId,
    device_name: w.deviceName,
    role: role ?? 'staff',
    ...rowCols(w),
  });
}

// ── setup (প্রথমবার চালু) ──────────────────────────────────────

/** The shop row has a fixed id so every phone's copy is the same row when synced. */
export const SHOP_ID = 'shop';

/** Current setup values for this phone (shop + its device row + the effective opening cash). */
export async function getSetup(
  db: Db,
  deviceId: string,
): Promise<{ shopName: string | null; deviceName: string | null; role: Role | null; openingCashPoisha: number | null }> {
  const shop = await db.getFirstAsync<{ name: string }>('SELECT name FROM shop WHERE id = ?', SHOP_ID);
  const dev = await db.getFirstAsync<{ device_name: string; role: Role }>('SELECT device_name, role FROM devices WHERE id = ?', deviceId);
  const open = await currentOpening(db);
  return {
    shopName: shop?.name ?? null,
    deviceName: dev?.device_name ?? null,
    role: dev?.role ?? null,
    openingCashPoisha: open?.opening_cash_poisha ?? null,
  };
}

const currentOpening = (db: Db) =>
  db.getFirstAsync<{ id: string; business_date: string; opening_cash_poisha: number }>(
    "SELECT id, business_date, opening_cash_poisha FROM v_day_close WHERE kind = 'opening' ORDER BY created_at LIMIT 1",
  );

/**
 * Saves Setup in one transaction: the shop name (upsert), this phone's name and role,
 * and the opening cash as a day_close 'opening' entry. Editing it later (settings) adds
 * a correction row for the same business day; the same amount adds nothing.
 */
export async function saveSetup(db: Db, w: Writer, s: SetupDraft, businessDate: string): Promise<void> {
  if (!s.role || s.openingCashPoisha === null) throw new Error('setup is not complete');
  const t = w.now();
  const deviceName = s.deviceName.trim();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO shop (id, name, device_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, device_id = excluded.device_id, updated_at = excluded.updated_at`,
      SHOP_ID, s.shopName.trim(), w.deviceId, t, t,
    );
    await db.runAsync(
      `INSERT INTO devices (id, device_name, role, device_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET device_name = excluded.device_name, role = excluded.role, updated_at = excluded.updated_at`,
      w.deviceId, deviceName, s.role, w.deviceId, t, t,
    );
    const open = await currentOpening(db);
    if (open?.opening_cash_poisha === s.openingCashPoisha) return;
    await insert(db, 'day_close', {
      id: w.newId(),
      business_date: open?.business_date ?? businessDate,
      kind: 'opening',
      opening_cash_poisha: s.openingCashPoisha,
      corrects_id: open?.id ?? null,
      device_name: deviceName,
      ...rowCols(w),
    });
  });
}

/**
 * Names that mean the owner for the parser (ctx.ownerNames): device_name of every phone
 * with role মালিক. Before sync (step 7) that is only this phone's own row.
 */
export async function ownerNames(db: Db): Promise<string[]> {
  const rows = await db.getAllAsync<{ n: string }>("SELECT DISTINCT device_name AS n FROM devices WHERE role = 'owner'");
  return rows.map((r) => r.n.trim()).filter(Boolean);
}

// ── products & customers ───────────────────────────────────────

/** ছবি দেখে বেছে নিন: active products, most sold first, with their aliases. */
export async function pickProducts(db: Db): Promise<PickProduct[]> {
  const rows = await db.getAllAsync<{ id: string; name: string; unit: Unit; sell_price_poisha: number | null; aliases: string | null }>(
    `SELECT p.id, p.name, p.unit, p.sell_price_poisha,
       (SELECT GROUP_CONCAT(alias, char(31)) FROM product_aliases a WHERE a.product_id = p.id) AS aliases
     FROM products p
     WHERE p.archived = 0
     ORDER BY (SELECT COUNT(*) FROM v_sales s WHERE s.product_id = p.id) DESC, p.created_at`,
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    unit: r.unit,
    sellPricePoisha: r.sell_price_poisha,
    aliases: r.aliases ? r.aliases.split('\u001f') : [],
  }));
}

export async function knownNames(db: Db, opts: { learned?: boolean } = {}): Promise<{ products: string[]; customers: string[] }> {
  const products = await db.getAllAsync<{ n: string }>(
    'SELECT name AS n FROM products WHERE archived = 0 UNION SELECT alias FROM product_aliases',
  );
  const customers = await db.getAllAsync<{ n: string }>(
    "SELECT name AS n FROM customers WHERE archived = 0 AND party_type = 'customer'",
  );
  // learned: also the goods names saved entries taught this phone (for the parser)
  const learned = opts.learned ? await learnedGoods(db) : [];
  return { products: [...new Set([...products.map((r) => r.n), ...learned])], customers: customers.map((r) => r.n) };
}

/** Spoken name → product name, for the parser (ctx.productAliases). */
export async function productAliasMap(db: Db): Promise<Record<string, string>> {
  const rows = await db.getAllAsync<{ alias: string; name: string }>(
    `SELECT a.alias, p.name FROM product_aliases a JOIN products p ON p.id = a.product_id
     WHERE p.archived = 0 ORDER BY a.created_at`,
  );
  return Object.fromEntries(rows.map((r) => [r.alias, r.name]));
}

/**
 * Remembers a spoken name for a product ("চাউল" → চাল) after the user chose it from the
 * closest matches. Skipped when the name is already a product or an alias.
 */
export async function addProductAlias(db: Db, w: Writer, alias: string, productId: string): Promise<void> {
  const a = alias.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!a) return;
  const taken = await db.getFirstAsync<{ n: number }>(
    `SELECT (SELECT COUNT(*) FROM products WHERE name = ? AND archived = 0)
          + (SELECT COUNT(*) FROM product_aliases WHERE alias = ?) AS n`,
    a,
    a,
  );
  if (taken && taken.n > 0) return;
  await insert(db, 'product_aliases', { id: w.newId(), alias: a, product_id: productId, ...rowCols(w) });
}

/** মাল: every product with its effective bought and sold totals, most sold first. */
export const stockList = (db: Db) =>
  db.getAllAsync<StockRow>(
    `SELECT p.id, p.name, p.unit, p.sell_price_poisha AS sellPricePoisha,
       (SELECT CAST(ROUND(SUM(buy_price_poisha * quantity) / SUM(quantity)) AS INTEGER)
          FROM v_purchases WHERE product_id = p.id AND quantity > 0) AS costPricePoisha,
       COALESCE((SELECT SUM(quantity) FROM v_purchases WHERE product_id = p.id), 0) AS bought,
       COALESCE((SELECT SUM(quantity) FROM v_sales WHERE product_id = p.id), 0) AS sold,
       (SELECT COUNT(*) FROM v_purchases WHERE product_id = p.id AND quantity > 0) AS purchases,
       (SELECT COALESCE(SUM(total_poisha), 0) FROM v_purchases WHERE product_id = p.id AND quantity = 0) AS spentPoisha
     FROM products p
     WHERE p.archived = 0
     ORDER BY (SELECT COUNT(*) FROM v_sales s WHERE s.product_id = p.id) DESC, p.created_at`,
  );

interface ProductRow {
  id: string;
  name: string;
  unit: Unit;
  sell_price_poisha: number | null;
  cost: number | null;
}

/** Each name that matches a product (by name or alias). Unknown names are left out. */
export async function findProducts(db: Db, names: readonly string[]): Promise<Map<string, ProductInfo>> {
  const found = new Map<string, ProductInfo>();
  for (const name of new Set(names.filter(Boolean))) {
    const p = await findProduct(db, name);
    if (p) found.set(name, p);
  }
  return found;
}

/** By exact name or alias. Cost = weighted average buy price of effective purchases. */
export async function findProduct(db: Db, name: string): Promise<ProductInfo | null> {
  const r = await db.getFirstAsync<ProductRow>(
    `SELECT p.id, p.name, p.unit, p.sell_price_poisha,
       (SELECT CAST(ROUND(SUM(buy_price_poisha * quantity) / SUM(quantity)) AS INTEGER)
          FROM v_purchases WHERE product_id = p.id AND quantity > 0) AS cost
     FROM products p
     WHERE p.archived = 0 AND (p.name = ? OR p.id IN (SELECT product_id FROM product_aliases WHERE alias = ?))
     ORDER BY p.created_at LIMIT 1`,
    name,
    name,
  );
  if (!r) return null;
  return { id: r.id, name: r.name, unit: r.unit, sellPricePoisha: r.sell_price_poisha, costPricePoisha: r.cost };
}

async function findOrCreateCustomer(db: Db, w: Writer, name: string): Promise<string> {
  const r = await db.getFirstAsync<{ id: string }>(
    "SELECT id FROM customers WHERE name = ? AND party_type = 'customer' AND archived = 0 ORDER BY created_at LIMIT 1",
    name,
  );
  if (r) return r.id;
  const id = w.newId();
  await insert(db, 'customers', { id, name, party_type: 'customer', ...rowCols(w) });
  return id;
}

// ── voice log (debug log) ────────────────────────────────

export type Outcome = 'pending' | 'saved' | 'saved_edited' | 'cancelled' | 'unsupported' | 'stt_error';

export interface NewVoiceLog {
  transcript: string;
  source: 'voice' | 'typed';
  contextTab: string;
  audioPath?: string | null;
  parsed?: ParsedCommand | null;
  sttError?: string | null;
  /** 'pick' = chosen on ছবি দেখে (no speech, no parser): left out of the accuracy. */
  via?: 'pick';
}

export async function createVoiceLog(db: Db, w: Writer, v: NewVoiceLog): Promise<string> {
  const id = w.newId();
  const cols = rowCols(w);
  await insert(db, 'voice_logs', {
    id,
    transcript: v.transcript,
    parsed_json: v.parsed ? JSON.stringify(v.parsed) : null,
    audio_path: v.audioPath ?? null,
    audio_status: v.audioPath ? 'local' : 'none',
    source: v.source,
    context_tab: v.contextTab,
    stt_error: v.sttError ?? null,
    outcome: v.sttError ? 'stt_error' : 'pending',
    via: v.via ?? null,
    device_name: w.deviceName,
    ...cols,
  });
  // step 8: this phone's clip goes to Drive (src/drive/queue.ts)
  if (v.audioPath) await enqueueClip(db, id, cols.created_at);
  return id;
}

export interface VoiceLogRow {
  id: string;
  transcript: string;
  source: 'voice' | 'typed';
  /** The tab that was open (the command's default intent). */
  context_tab: string | null;
  parsed_json: string | null;
  audio_path: string | null;
  stt_error: string | null;
  outcome: Outcome;
  edits_json: string | null;
  final_json: string | null;
  entry_table: string | null;
  entry_id: string | null;
  /** 'pick' = ছবি দেখে বেছে নেওয়া; null = voice or typed. */
  via: 'pick' | null;
  /** Parsed intent, replaced by the confirmed one on save. */
  intent: string | null;
  /* v7 Gemini columns (engine, parsed_by, android_json, gemini_*, removed Nov 27) stay in the table, unused. */
  created_at: number;
}

export const getVoiceLog = (db: Db, id: string) =>
  db.getFirstAsync<VoiceLogRow>('SELECT * FROM voice_logs WHERE id = ?', id);

/** parsed = what the confirm card shows. */
export async function setParsed(db: Db, w: Writer, id: string, parsed: ParsedCommand): Promise<void> {
  await db.runAsync(
    'UPDATE voice_logs SET parsed_json = ?, intent = ?, updated_at = ? WHERE id = ?',
    JSON.stringify(parsed),
    parsed.intent,
    w.now(),
    id,
  );
}

/** Only a pending log changes outcome (a saved entry is never "un-saved" by leaving the screen). */
export async function setOutcome(
  db: Db,
  w: Writer,
  id: string,
  outcome: Exclude<Outcome, 'pending'>,
  extra: { edits?: string[]; final?: unknown; entryTable?: string; entryId?: string; intent?: string } = {},
): Promise<void> {
  await db.runAsync(
    `UPDATE voice_logs SET outcome = ?, edits_json = ?, final_json = ?, entry_table = ?, entry_id = ?,
       intent = COALESCE(?, intent), updated_at = ?
     WHERE id = ? AND outcome = 'pending'`,
    outcome,
    extra.edits?.length ? JSON.stringify(extra.edits) : null,
    extra.final !== undefined ? JSON.stringify(extra.final) : null,
    extra.entryTable ?? null,
    extra.entryId ?? null,
    extra.intent ?? null,
    w.now(),
    id,
  );
}

/**
 * "saved_edited" only when the user corrected what was understood. Confirming that a
 * name is a new customer ("customerNew") is a decision, not a correction: the parser was right.
 */
const savedOutcome = (edits: readonly string[]): 'saved' | 'saved_edited' =>
  edits.some((e) => e !== 'customerNew') ? 'saved_edited' : 'saved';

// ── sale ───────────────────────────────────────────────────────

/**
 * Saves a confirmed basket in one transaction: new products (once per name),
 * one sale row per line sharing basket_id and voice_log_id, the customer and
 * one baki ledger row for the basket total (if on credit), and the log outcome.
 * Returns the basket id.
 */
export async function saveBasket(
  db: Db,
  w: Writer,
  b: BasketDraft,
  voiceLogId: string,
  edits: string[],
  /** The time it happened, when that isn't now (a clip understood later: when it was said). */
  entryAt: number | null = null,
): Promise<string> {
  if (b.problems.length || b.totalPoisha === null) {
    throw new Error(`basket is not complete: ${b.problems.join(', ')}`);
  }
  const basketId = w.newId();
  await db.withTransactionAsync(async () => {
    const created = new Map<string, string>();
    // credit: who owes; cash: who bought, if a name was confirmed
    const customerId = b.customerName ? await findOrCreateCustomer(db, w, b.customerName) : null;
    const entry = () => ({ voice_log_id: voiceLogId, device_name: w.deviceName, ...rowCols(w), ...(entryAt ? { entry_at: entryAt } : {}) });
    let firstSaleId: string | null = null;

    for (const [n, it] of b.items.entries()) {
      if (!it.productName || it.quantity === null || it.amountPoisha === null) {
        throw new Error(`basket line ${it.key} is not complete`);
      }
      const line = storedLine(it);
      let productId = it.product?.id ?? created.get(it.productName);
      if (!productId) {
        productId = w.newId();
        created.set(it.productName, productId);
        await insert(db, 'products', {
          id: productId,
          name: it.productName,
          unit: it.unit,
          sell_price_poisha: line.pricePoisha,
          ...rowCols(w),
        });
      }
      if (it.alias && it.product) await addProductAlias(db, w, it.alias, it.product.id);
      const cost = it.product?.costPricePoisha ?? null;
      const saleId = w.newId();
      firstSaleId ??= saleId;
      await insert(db, 'sales', {
        id: saleId,
        basket_id: basketId,
        line_no: n + 1,
        product_id: productId,
        quantity: line.quantity,
        spoken_unit: line.spokenUnit,
        sell_price_poisha: line.pricePoisha,
        amount_poisha: it.amountPoisha,
        cost_price_poisha: cost ?? 0,
        cost_known: cost === null ? 0 : 1,
        credit: b.credit ? 1 : 0,
        customer_id: customerId,
        ...entry(),
      });
    }
    if (customerId && b.credit) {
      await insert(db, 'ledger', {
        id: w.newId(),
        party_id: customerId,
        party_type: 'customer',
        kind: 'baki',
        amount_poisha: b.totalPoisha,
        basket_id: basketId,
        sale_id: b.items.length === 1 ? firstSaleId : null,
        ...entry(),
      });
    }
    await setOutcome(db, w, voiceLogId, savedOutcome(edits), {
      edits,
      final: basketSummary(b),
      entryTable: 'sales',
      entryId: basketId,
      intent: 'sale',
    });
  });
  return basketId;
}

// ── other entries (বাকি, জমা, খরচ, মালিক নিল, মাল কেনা) ─────────────

const ENTRY_TABLE = { baki: 'ledger', joma: 'ledger', expense: 'expenses', owner_withdrawal: 'owner_withdrawals', purchase: 'purchases', goods_sale: 'sales', goods_purchase: 'purchases' } as const;

/**
 * মাল কেনা paid from সঞ্চয় is stored as paid_cash = 0 with no supplier (party_id). No new column: a phone
 * on an older version already keeps such a row whole and leaves হাতে ক্যাশ alone. Supplier credit
 * (মহাজন, Phase 3) will have a party_id. `pu` = the purchases row.
 */
const BOUGHT_FROM_SAVINGS = 'pu.paid_cash = 0 AND pu.party_id IS NULL';
const paidCash = (d: EntryDraft) => (d.fromSavings ? 0 : 1);

/**
 * Saves a confirmed non-sale entry in one transaction with its voice log outcome
 * (final summary, edits, confirmed intent). A purchase creates a new product, and
 * a said/typed sell price becomes the product's selling price; the average cost is
 * always worked out from purchases (findProduct). Returns the entry row id.
 */
export async function saveEntry(db: Db, w: Writer, d: EntryDraft, voiceLogId: string, edits: string[], entryAt: number | null = null): Promise<string> {
  if (d.problems.length || !d.kind || d.amountPoisha === null) {
    throw new Error(`entry is not complete: ${d.problems.join(', ') || 'no amount'}`);
  }
  const kind = d.kind;
  const amount = d.amountPoisha;
  const id = w.newId();
  const entry = () => ({ id, voice_log_id: voiceLogId, device_name: w.deviceName, ...rowCols(w), ...(entryAt ? { entry_at: entryAt } : {}) });
  await db.withTransactionAsync(async () => {
    if (kind === 'baki' || kind === 'joma') {
      const partyId = await findOrCreateCustomer(db, w, d.customerName!);
      await insert(db, 'ledger', { party_id: partyId, party_type: 'customer', kind, amount_poisha: amount, note: savedGoods(d, d.note), ...entry() });
    } else if (kind === 'expense') {
      await insert(db, 'expenses', { item: savedGoods(d, d.item)!, amount_poisha: amount, person: d.person, note: d.note, paid_from: expensePaidFrom(d), ...entry() });
    } else if (kind === 'owner_withdrawal') {
      await insert(db, 'owner_withdrawals', { person: d.person, amount_poisha: amount, note: d.note, ...entry() });
    } else if (kind === 'goods_sale') {
      await ensureGoodsProduct(db, w);
      await insert(db, 'sales', {
        basket_id: id,
        line_no: 1,
        product_id: GOODS_PRODUCT_ID,
        quantity: 1,
        sell_price_poisha: amount,
        amount_poisha: amount,
        cost_price_poisha: 0,
        cost_known: 0,
        credit: 0,
        customer_id: d.customerName ? await findOrCreateCustomer(db, w, d.customerName) : null,
        note: savedGoods(d, d.note),
        ...entry(),
      });
    } else if (kind === 'goods_purchase') {
      // goods said as one text: the hidden goods product, quantity 0 (cash only, no stock)
      await ensureGoodsProduct(db, w);
      await insert(db, 'purchases', {
        product_id: GOODS_PRODUCT_ID,
        quantity: 0,
        buy_price_poisha: 0,
        sell_price_poisha: null,
        total_poisha: amount,
        paid_cash: paidCash(d),
        note: savedGoods(d, d.note),
        ...entry(),
      });
    } else {
      const l = d.purchase!;
      const stored = storedPurchase(l);
      let productId = l.product?.id ?? (await findProduct(db, l.productName!))?.id ?? null;
      if (!productId) {
        productId = w.newId();
        await insert(db, 'products', { id: productId, name: l.productName, unit: l.unit, sell_price_poisha: l.sellPricePoisha, ...rowCols(w) });
      } else if (l.sellPricePoisha !== null && !l.unitWarning) {
        await db.runAsync('UPDATE products SET sell_price_poisha = ?, updated_at = ? WHERE id = ?', l.sellPricePoisha, w.now(), productId);
      }
      if (l.alias) await addProductAlias(db, w, l.alias, productId);
      await insert(db, 'purchases', {
        product_id: productId,
        ...stored,
        spoken_unit: l.unitWarning ? l.unit : null,
        sell_price_poisha: l.sellPricePoisha,
        total_poisha: amount,
        paid_cash: paidCash(d),
        ...entry(),
      });
    }
    await setOutcome(db, w, voiceLogId, savedOutcome(edits), {
      edits,
      final: entrySummary(d),
      entryTable: ENTRY_TABLE[kind],
      entryId: id,
      intent: kind === 'goods_sale' ? 'sale' : kind === 'goods_purchase' ? 'purchase' : kind,
    });
  });
  await learnFromEntry(db, d);
  return id;
}

/** A purchase line's quantity and unit price as stored. Money only = quantity 0, price 0. */
function storedPurchase(l: PurchaseLine): { quantity: number; buy_price_poisha: number } {
  if (!l.productName) throw new Error('purchase line is not complete');
  if (l.amountOnly) return { quantity: 0, buy_price_poisha: 0 };
  if (!l.quantity || l.buyPricePoisha === null) throw new Error('purchase line is not complete');
  return { quantity: l.quantity, buy_price_poisha: l.buyPricePoisha };
}

/** The hidden product of goods sales, made on the first one. */
async function ensureGoodsProduct(db: Db, w: Writer): Promise<void> {
  const r = await db.getFirstAsync<{ id: string }>('SELECT id FROM products WHERE id = ?', GOODS_PRODUCT_ID);
  if (!r) await insert(db, 'products', { id: GOODS_PRODUCT_ID, name: GOODS_PRODUCT_NAME, unit: 'piece', archived: 1, ...rowCols(w) });
}

// ── list import (ক্রেতার তালিকা আনুন) ────────────────────────────

/** The shop's customers with their aliases, for the import's duplicate check. */
export async function customerCandidates(db: Db): Promise<Candidate[]> {
  const rows = await db.getAllAsync<{ name: string; phone: string | null; aliases: string | null }>(
    `SELECT c.name, c.phone,
       (SELECT GROUP_CONCAT(alias, char(31)) FROM customer_aliases a WHERE a.customer_id = c.id) AS aliases
     FROM customers c WHERE c.archived = 0 AND c.party_type = 'customer' ORDER BY c.created_at`,
  );
  return rows.map((r) => ({ name: r.name, aliases: r.aliases ? r.aliases.split('\u001f') : [], phone: r.phone, label: 'আগে থেকে' }));
}

// ── customer aliases ───────────────────────────────────────────

/** Heard spelling → customer name ("কোরিম" → করিম). */
export async function customerAliasMap(db: Db): Promise<Record<string, string>> {
  const rows = await db.getAllAsync<{ alias: string; name: string }>(
    `SELECT a.alias, c.name FROM customer_aliases a JOIN customers c ON c.id = a.customer_id
     WHERE c.archived = 0 AND c.party_type = 'customer' ORDER BY a.created_at`,
  );
  return Object.fromEntries(rows.map((r) => [r.alias, r.name]));
}

/**
 * Remembers a heard name for an existing customer (customerAliasToLearn decides when).
 * Skipped when the name already is a customer or an alias. Returns whether it was added.
 */
export async function addCustomerAlias(db: Db, w: Writer, alias: string, customerName: string): Promise<boolean> {
  const a = alias.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!a) return false;
  const c = await db.getFirstAsync<{ id: string }>(
    "SELECT id FROM customers WHERE name = ? AND party_type = 'customer' AND archived = 0 ORDER BY created_at LIMIT 1",
    customerName.trim(),
  );
  if (!c) return false;
  const taken = await db.getFirstAsync<{ n: number }>(
    `SELECT (SELECT COUNT(*) FROM customers WHERE name = ? AND archived = 0)
          + (SELECT COUNT(*) FROM customer_aliases WHERE alias = ?) AS n`,
    a,
    a,
  );
  if (taken && taken.n > 0) return false;
  await insert(db, 'customer_aliases', { id: w.newId(), alias: a, customer_id: c.id, ...rowCols(w) });
  return true;
}

/** Confirmed import rows → normal customer rows, all or nothing. Returns how many. */
export async function importCustomers(db: Db, w: Writer, rows: readonly CustomerLine[]): Promise<number> {
  await db.withTransactionAsync(async () => {
    for (const r of rows) {
      await insert(db, 'customers', { id: w.newId(), name: r.name, phone: r.phone, note: r.note, party_type: 'customer', ...rowCols(w) });
    }
  });
  return rows.length;
}

// ── customers (বাকি খাতা) ──────────────────────────────────────

export interface CustomerBalance {
  id: string;
  name: string;
  phone: string | null;
  /** From the list import: honorifics, address ("ভাই · মসজিদের পাশে"). */
  note: string | null;
  /** baki − joma; positive = the shop is owed (পাবো). */
  balance_poisha: number;
  last_at: number | null;
}

const BALANCE_SQL = `
  SELECT c.id, c.name, c.phone, c.note,
    COALESCE(SUM(CASE l.kind WHEN 'baki' THEN l.amount_poisha ELSE -l.amount_poisha END), 0) AS balance_poisha,
    MAX(l.at) AS last_at
  FROM customers c LEFT JOIN v_ledger l ON l.party_id = c.id
  WHERE c.archived = 0 AND c.party_type = 'customer'`;

/** Every customer with what they owe, most owed first. */
export const customerBalances = (db: Db) =>
  db.getAllAsync<CustomerBalance>(`${BALANCE_SQL} GROUP BY c.id ORDER BY balance_poisha DESC, last_at DESC, c.name`);

export const getCustomer = (db: Db, id: string) =>
  db.getFirstAsync<CustomerBalance>(`${BALANCE_SQL} AND c.id = ? GROUP BY c.id`, id);

/** "করিমের বাকি কত?": the customer by exact name (oldest first if two share it), or null. */
export const customerByName = (db: Db, name: string) =>
  db.getFirstAsync<CustomerBalance>(`${BALANCE_SQL} AND c.name = ? GROUP BY c.id ORDER BY c.created_at LIMIT 1`, name.trim());

/**
 * নাম বদলানো (✏️ or "সাজুর নাম বদলে সাজ্জাদ"): the customers row is master data, so its name is
 * set in place (updated_at bumped, synced like any customer change); every entry shows the new
 * name, since entries point at the customer by id.
 */
export async function renameCustomer(db: Db, w: Writer, id: string, name: string): Promise<void> {
  await db.runAsync(
    "UPDATE customers SET name = ?, updated_at = MAX(updated_at + 1, ?) WHERE id = ? AND party_type = 'customer'",
    name,
    w.now(),
    id,
  );
}

export async function setCustomerPhone(db: Db, w: Writer, id: string, phone: string | null): Promise<void> {
  await db.runAsync('UPDATE customers SET phone = ?, updated_at = ? WHERE id = ?', phone, w.now(), id);
}

/**
 * ▶️ for a voice log `v`: the clip on this phone (audio_path), else 'drive:<voice log id>'
 * (downloaded on tap, src/drive/app.ts resolveClip), else null (no clip: ▶️ hidden).
 * An expired clip (30-day retention) is gone everywhere.
 */
export const CLIP_SQL = `CASE WHEN v.audio_status = 'expired' THEN NULL WHEN v.audio_path IS NOT NULL THEN v.audio_path
  WHEN v.drive_file_id IS NOT NULL THEN 'drive:' || v.id END`;

/**
 * The products a বাকি shows everywhere (home, খাতা, হিসাব): the latest list as soon as Gemini
 * answers, checked or not; none when "লেখাই থাক" / ❌ (review 'no') or Gemini found nothing.
 * Used on the latest goods_splits row `g`.
 */
const SHOWN_LIST = `CASE WHEN g.review = 'no' OR g.items_json = '[]' THEN NULL ELSE g.items_json END`;

export interface LedgerLine {
  id: string;
  /** A credit sale's baki row: deleting it deletes the sale (voidEntry 'sales', basket_id). */
  basket_id: string | null;
  kind: 'baki' | 'joma';
  amount_poisha: number;
  created_at: number;
  /** "চাল, ডাল" for the baki row of a credit sale. */
  products: string | null;
  /** A plain baki said with goods but no quantities: "তেল, আটা, ময়দা". */
  note: string | null;
  /** The goods split into products by Gemini (JSON SplitItem[]), shown at once; null after লেখাই থাক / ❌. */
  items_json: string | null;
  /** The ring: the latest Gemini list's state (domain/goodsSplit SplitState). */
  split_state: SplitState;
  transcript: string | null;
  audio_path: string | null;
}

/** A customer's ledger, newest first, with the clip that made each line. */
export const customerHistory = (db: Db, customerId: string) =>
  db.getAllAsync<LedgerLine>(
    `SELECT l.id, l.basket_id, l.kind, l.amount_poisha, l.at AS created_at, l.note,
       (SELECT GROUP_CONCAT(name, ', ') FROM (
          SELECT COALESCE(s.note, CASE WHEN s.product_id = '${GOODS_PRODUCT_ID}' THEN 'নগদ বিক্রি' ELSE p.name END) AS name FROM v_sales s JOIN products p ON p.id = s.product_id
          WHERE l.basket_id IS NOT NULL AND s.basket_id = l.basket_id ORDER BY s.line_no)) AS products,
       (SELECT ${SHOWN_LIST} FROM v_goods_splits g WHERE g.ledger_id = l.id ORDER BY g.created_at DESC, g.id DESC LIMIT 1) AS items_json,
       (SELECT CASE WHEN g.items_json = '[]' THEN 'empty' WHEN g.review IS NULL THEN 'review' ELSE g.review END
                FROM v_goods_splits g WHERE g.ledger_id = l.id ORDER BY g.created_at DESC, g.id DESC LIMIT 1) AS split_state,
       v.transcript, ${CLIP_SQL} AS audio_path
     FROM v_ledger l LEFT JOIN voice_logs v ON v.id = l.voice_log_id
     WHERE l.party_id = ?
     ORDER BY l.at DESC, l.id DESC`,
    customerId,
  );

/**
 * What each customer still owed right after every live বাকি / জমা, by the ledger row's id, and by
 * basket id for a credit sale. Same order as customerHistory, so every screen shows one number.
 */
export async function leftAfterEntries(db: Db): Promise<Map<string, number>> {
  const rows = await db.getAllAsync<{ id: string; basket_id: string | null; left_poisha: number }>(
    `SELECT id, basket_id,
       SUM(CASE kind WHEN 'baki' THEN amount_poisha ELSE -amount_poisha END)
         OVER (PARTITION BY party_id ORDER BY at, id ROWS UNBOUNDED PRECEDING) AS left_poisha
     FROM v_ledger WHERE party_type = 'customer' ORDER BY at, id`,
  );
  const left = new Map<string, number>();
  for (const r of rows) {
    left.set(r.id, r.left_poisha);
    if (r.basket_id) left.set(r.basket_id, r.left_poisha);
  }
  return left;
}

/**
 * Home "শেষ entry": sale baskets and every other entry (বাকি, জমা, খরচ, মালিক নিল, কেনা),
 * newest first. A credit sale's own baki row is left out (the sale shows it).
 */
export async function recentEntries(db: Db, limit = 3): Promise<RecentEntry[]> {
  const rows = await db.getAllAsync<RecentEntry>(
    `SELECT * FROM (
       SELECT 'sale' AS kind, COALESCE(s.basket_id, s.id) AS id,
              GROUP_CONCAT(COALESCE(s.note, CASE WHEN s.product_id = '${GOODS_PRODUCT_ID}' THEN 'নগদ বিক্রি' ELSE p.name END), ', ') AS title,
              COUNT(*) AS lines,
              CASE WHEN COUNT(*) = 1 AND MIN(s.product_id) <> '${GOODS_PRODUCT_ID}' THEN MIN(s.quantity) END AS quantity,
              CASE WHEN COUNT(*) = 1 AND MIN(s.product_id) <> '${GOODS_PRODUCT_ID}' THEN MIN(p.unit) END AS unit,
              SUM(s.amount_poisha) AS amount_poisha,
              MAX(s.credit) AS credit,
              MAX(c.name) AS customer,
              MAX(${CLIP_SQL}) AS audio_path,
              MAX(s.at) AS created_at,
              NULL AS note,
              (SELECT ${SHOWN_LIST} FROM v_goods_splits g WHERE g.ledger_id = COALESCE(s.basket_id, s.id) ORDER BY g.created_at DESC, g.id DESC LIMIT 1) AS items_json,
              (SELECT CASE WHEN g.items_json = '[]' THEN 'empty' WHEN g.review IS NULL THEN 'review' ELSE g.review END FROM v_goods_splits g WHERE g.ledger_id = COALESCE(s.basket_id, s.id) ORDER BY g.created_at DESC, g.id DESC LIMIT 1) AS split_state
       FROM (SELECT * FROM v_sales ORDER BY at, line_no) s
       JOIN products p ON p.id = s.product_id
       LEFT JOIN customers c ON c.id = s.customer_id
       LEFT JOIN voice_logs v ON v.id = s.voice_log_id
       GROUP BY COALESCE(s.basket_id, s.id)
     UNION ALL
       SELECT l.kind, l.id, c.name, 0, NULL, NULL, l.amount_poisha, 0, NULL, ${CLIP_SQL}, l.at, l.note,
              (SELECT ${SHOWN_LIST} FROM v_goods_splits g WHERE g.ledger_id = l.id ORDER BY g.created_at DESC, g.id DESC LIMIT 1),
              (SELECT CASE WHEN g.items_json = '[]' THEN 'empty' WHEN g.review IS NULL THEN 'review' ELSE g.review END
                FROM v_goods_splits g WHERE g.ledger_id = l.id ORDER BY g.created_at DESC, g.id DESC LIMIT 1)
       FROM v_ledger l JOIN customers c ON c.id = l.party_id
       LEFT JOIN voice_logs v ON v.id = l.voice_log_id
       WHERE l.basket_id IS NULL AND l.sale_id IS NULL
     UNION ALL
       SELECT 'expense', e.id, e.item, 0, NULL, NULL, e.amount_poisha, 0, NULL, ${CLIP_SQL}, e.at, CASE WHEN e.paid_from = 'savings' THEN '${FROM_SAVINGS}' END, (SELECT ${SHOWN_LIST} FROM v_goods_splits g WHERE g.ledger_id = e.id ORDER BY g.created_at DESC, g.id DESC LIMIT 1), (SELECT CASE WHEN g.items_json = '[]' THEN 'empty' WHEN g.review IS NULL THEN 'review' ELSE g.review END FROM v_goods_splits g WHERE g.ledger_id = e.id ORDER BY g.created_at DESC, g.id DESC LIMIT 1)
       FROM v_expenses e LEFT JOIN voice_logs v ON v.id = e.voice_log_id
     UNION ALL
       SELECT 'owner_withdrawal', o.id, COALESCE(o.person, 'মালিক'), 0, NULL, NULL, o.amount_poisha, 0, NULL, ${CLIP_SQL}, o.at, NULL, NULL, NULL
       FROM v_owner_withdrawals o LEFT JOIN voice_logs v ON v.id = o.voice_log_id
     UNION ALL
       SELECT 'purchase', pu.id, COALESCE(pu.note, p.name), 0, NULLIF(pu.quantity, 0), CASE WHEN pu.quantity > 0 THEN COALESCE(pu.spoken_unit, p.unit) END, pu.total_poisha, 0, NULL, ${CLIP_SQL}, pu.at, CASE WHEN ${BOUGHT_FROM_SAVINGS} THEN '${FROM_SAVINGS}' END, (SELECT ${SHOWN_LIST} FROM v_goods_splits g WHERE g.ledger_id = pu.id ORDER BY g.created_at DESC, g.id DESC LIMIT 1), (SELECT CASE WHEN g.items_json = '[]' THEN 'empty' WHEN g.review IS NULL THEN 'review' ELSE g.review END FROM v_goods_splits g WHERE g.ledger_id = pu.id ORDER BY g.created_at DESC, g.id DESC LIMIT 1)
       FROM v_purchases pu JOIN products p ON p.id = pu.product_id
       LEFT JOIN voice_logs v ON v.id = pu.voice_log_id
     )
     ORDER BY created_at DESC LIMIT ?`,
    limit,
  );
  const owes = (r: RecentEntry) => r.kind === 'baki' || r.kind === 'joma' || (r.kind === 'sale' && !!r.credit);
  if (!rows.some(owes)) return rows;
  const left = await leftAfterEntries(db);
  return rows.map((r) => (owes(r) ? { ...r, left_poisha: left.get(r.id) ?? null } : r));
}

/**
 * Today's sales (plus আজ বিক্রি set by hand) and new baki (credit sales + plain বাকি entries);
 * the shop-local day starts at `dayStart`.
 */
/** আজ বিক্রি / আজ বাকি from dayStart on: every জমা in বিক্রি, every বাকি in বাকি (domain/cash.settleDay). */
export async function todayTotals(db: Db, dayStart: number): Promise<{ sales: number; baki: number }> {
  const r = await db.getFirstAsync<{ sales: number | null }>(
    `SELECT (SELECT COALESCE(SUM(amount_poisha), 0) FROM v_sales WHERE at >= ?)
              + (SELECT COALESCE(SUM(amount_poisha), 0) FROM v_adjustments WHERE target = 'sales' AND at >= ?)
              + (SELECT COALESCE(SUM(amount_poisha), 0) FROM v_total_fixes WHERE target = 'sales' AND at >= ?) AS sales`,
    dayStart,
    dayStart,
    dayStart,
  );
  // খাতা › মোট হিসাব ঠিক করুন on today: the বাকি / জমা fixes count too
  const p = await db.getFirstAsync<{ baki: number; joma: number }>(
    `SELECT (SELECT COALESCE(SUM(CASE WHEN kind = 'baki' THEN amount_poisha END), 0) FROM v_ledger WHERE party_type = 'customer' AND at >= ?)
              + (SELECT COALESCE(SUM(amount_poisha), 0) FROM v_total_fixes WHERE target = 'baki' AND at >= ?) AS baki,
            (SELECT COALESCE(SUM(CASE WHEN kind = 'joma' THEN amount_poisha END), 0) FROM v_ledger WHERE party_type = 'customer' AND at >= ?)
              + (SELECT COALESCE(SUM(amount_poisha), 0) FROM v_total_fixes WHERE target = 'joma' AND at >= ?) AS joma`,
    dayStart,
    dayStart,
    dayStart,
    dayStart,
  );
  return settleDay(r?.sales ?? 0, p?.baki ?? 0, p?.joma ?? 0);
}

// ── cash (আজকের ক্যাশ, নোট গুনুন) ───────────────────────────────

/**
 * Money movements of the effective entries that happened in [start, end). sales includes
 * আজ বিক্রি set by hand (not cash); cashAdjust = হাতে ক্যাশ set by hand.
 */
export async function cashFlows(db: Db, start: number, end: number): Promise<CashFlows> {
  if (end <= start) return { ...ZERO_FLOWS };
  const r = await db.getFirstAsync<CashFlows>(
    `SELECT
       (SELECT COALESCE(SUM(amount_poisha), 0) FROM v_sales WHERE at >= ? AND at < ?)
         + (SELECT COALESCE(SUM(amount_poisha), 0) FROM v_adjustments WHERE target = 'sales' AND at >= ? AND at < ?)
         + (SELECT COALESCE(SUM(amount_poisha), 0) FROM v_total_fixes WHERE target = 'sales' AND at >= ? AND at < ?) AS sales,
       (SELECT COALESCE(SUM(amount_poisha), 0) FROM v_sales WHERE credit = 0 AND at >= ? AND at < ?) AS cashSales,
       (SELECT COALESCE(SUM(amount_poisha), 0) FROM v_ledger WHERE kind = 'baki' AND party_type = 'customer' AND at >= ? AND at < ?) AS bakiGiven,
       (SELECT COALESCE(SUM(amount_poisha), 0) FROM v_ledger WHERE kind = 'joma' AND party_type = 'customer' AND at >= ? AND at < ?) AS joma,
       (SELECT COALESCE(SUM(amount_poisha), 0) FROM v_expenses WHERE paid_from IS NOT 'savings' AND at >= ? AND at < ?) AS expenses,
       (SELECT COALESCE(SUM(amount_poisha), 0) FROM v_expenses WHERE paid_from = 'savings' AND at >= ? AND at < ?) AS savingsPaid,
       (SELECT COALESCE(SUM(total_poisha), 0) FROM v_purchases WHERE paid_cash = 1 AND at >= ? AND at < ?) AS cashPurchases,
       (SELECT COALESCE(SUM(pu.total_poisha), 0) FROM v_purchases pu WHERE ${BOUGHT_FROM_SAVINGS} AND at >= ? AND at < ?) AS savingsPurchases,
       (SELECT COALESCE(SUM(amount_poisha), 0) FROM v_owner_withdrawals WHERE at >= ? AND at < ?) AS withdrawals,
       (SELECT COALESCE(SUM(amount_poisha), 0) FROM v_adjustments WHERE target = 'cash' AND at >= ? AND at < ?) AS cashAdjust,
       (SELECT COALESCE(SUM(amount_poisha), 0) FROM v_savings WHERE at >= ? AND at < ?) AS savings`,
    ...Array.from({ length: 13 }, () => [start, end]).flat(),
  );
  return r ?? { ...ZERO_FLOWS };
}

/** Setup's opening cash and every counted close (effective rows; what came after a count: cashAfterClose). */
export async function cashAnchors(db: Db): Promise<CashAnchor[]> {
  const rows = await db.getAllAsync<{ business_date: string; kind: 'opening' | 'close'; opening_cash_poisha: number; counted_cash_poisha: number | null; created_at: number }>(
    // latest first: of two phones' closes (or openings) for the same day, the later one counts
    'SELECT business_date, kind, opening_cash_poisha, counted_cash_poisha, created_at FROM v_day_close ORDER BY created_at DESC, id DESC',
  );
  return rows.map((r) =>
    r.kind === 'close'
      ? { date: r.business_date, kind: r.kind, amountPoisha: r.counted_cash_poisha ?? r.opening_cash_poisha, closedAt: r.created_at }
      : { date: r.business_date, kind: r.kind, amountPoisha: r.opening_cash_poisha },
  );
}

/** Cash in minus out on `date` after the moment `t` (by when it happened; সঞ্চয় first put in after it). */
async function netAfter(db: Db, date: string, t: number): Promise<number> {
  const flows = await cashFlows(db, t + 1, dayStart(nextDate(date)));
  return netCash({ ...flows, savings: 0 }) - (await savingsAfter(db, date, t));
}

/**
 * The cash left at the end of a closed day = the next day's opening (Dec 22): the counted cash
 * and what happened after the count that day. An entry from before the count, even when fixed or
 * written later, was already in the drawer. হাতে ক্যাশ set by hand after the count is the cash
 * from that moment on.
 */
async function cashAfterClose(db: Db, date: string, countedPoisha: number, closedAt: number): Promise<number> {
  const set = await db.getFirstAsync<{ to_poisha: number; at: number }>(
    "SELECT to_poisha, at FROM v_adjustments WHERE target = 'cash' AND at > ? AND at < ? ORDER BY at DESC, id DESC LIMIT 1",
    closedAt,
    dayStart(nextDate(date)),
  );
  return (set?.to_poisha ?? countedPoisha) + (await netAfter(db, date, set?.at ?? closedAt));
}

// ── সঞ্চয় ───────────────────────────────────────────────────────

const savingsOfDay = (db: Db, date: string) =>
  db.getAllAsync<{ id: string; amount_poisha: number }>(
    'SELECT id, amount_poisha FROM v_savings WHERE at >= ? AND at < ? ORDER BY created_at, id',
    dayStart(date),
    dayStart(nextDate(date)),
  );

/** The day's সঞ্চয় first written (root row) after `t`. */
async function savingsAfter(db: Db, date: string, t: number): Promise<number> {
  const r = await db.getFirstAsync<{ n: number }>(
    `SELECT COALESCE(SUM(s.amount_poisha), 0) AS n FROM v_savings s
     WHERE s.at >= ? AND s.at < ? AND (SELECT r.created_at FROM savings r WHERE r.id = s.root_id) > ?`,
    dayStart(date),
    dayStart(nextDate(date)),
    t,
  );
  return r?.n ?? 0;
}

/** সঞ্চয় of `date` (0 when none). */
export async function daySavings(db: Db, date: string): Promise<number> {
  return (await savingsOfDay(db, date)).reduce((s, r) => s + r.amount_poisha, 0);
}

/**
 * Sets `date`'s সঞ্চয় to `amountPoisha`: the first time a new row (at = `at`); later a
 * correction row of it; 0 voids it. Two phones' rows for one day become one. Returns the
 * live row id, or null when there is none.
 */
export async function setDaySavings(db: Db, w: Writer, date: string, amountPoisha: number, at: number): Promise<string | null> {
  let out: string | null = null;
  await db.withTransactionAsync(async () => {
    const [first, ...rest] = await savingsOfDay(db, date);
    for (const r of rest) await correct(db, w, 'savings', r.id, {}, true);
    if (!first) {
      if (amountPoisha <= 0) return;
      out = w.newId();
      await insert(db, 'savings', { id: out, amount_poisha: amountPoisha, entry_at: at, device_name: w.deviceName, ...rowCols(w) });
      return;
    }
    if (amountPoisha <= 0) {
      await correct(db, w, 'savings', first.id, {}, true);
      return;
    }
    out = first.amount_poisha === amountPoisha ? first.id : await correct(db, w, 'savings', first.id, { amount_poisha: amountPoisha });
  });
  return out;
}

/** What is left in সঞ্চয় just before `end`: all put aside so far − the খরচ and মাল কেনা paid from it (minus = more was paid). */
export async function savingsBalance(db: Db, end: number): Promise<number> {
  const r = await db.getFirstAsync<{ n: number }>(
    `SELECT (SELECT COALESCE(SUM(amount_poisha), 0) FROM v_savings WHERE at < ?)
       - (SELECT COALESCE(SUM(amount_poisha), 0) FROM v_expenses WHERE paid_from = 'savings' AND at < ?)
       - (SELECT COALESCE(SUM(pu.total_poisha), 0) FROM v_purchases pu WHERE ${BOUGHT_FROM_SAVINGS} AND at < ?) AS n`,
    end,
    end,
    end,
  );
  return r?.n ?? 0;
}

/**
 * বিদ্যুৎ বিল / দোকান ভাড়া / বেতন first saved since the rule began but as cash (a phone on an older
 * version): a correction row makes each paid from সঞ্চয়. Older ones stay cash. Safe to run again;
 * two phones doing it at once give the same result (the views keep one row per entry).
 * One the user put on হাতে ক্যাশ has paid_from = 'cash' and is left alone.
 */
export async function moveToSavings(db: Db, w: Writer, from = SAVINGS_RULE_FROM): Promise<{ id: string; item: string; mine: boolean }[]> {
  const moved: { id: string; item: string; mine: boolean }[] = [];
  // no transaction: this runs whenever rows come in, maybe beside a save on the same connection
  // (a second BEGIN fails, and its ROLLBACK would undo that save); each correction is one INSERT
  const rows = await db.getAllAsync<{ id: string; item: string; device_id: string }>(
    `SELECT e.id, e.item, r.device_id FROM v_expenses e JOIN expenses r ON r.id = e.root_id
     WHERE e.paid_from IS NULL AND r.created_at >= ?`,
    from,
  );
  for (const r of rows) {
    if (!isSavingsCost(r.item)) continue;
    await correct(db, w, 'expenses', r.id, { paid_from: 'savings' });
    moved.push({ id: r.id, item: r.item, mine: r.device_id === w.deviceId });
  }
  return moved;
}

/** The সঞ্চয় rows of a period (মাসের হিসাব). */
/** মাসের হিসাব › সবচেয়ে বেশি বাকি: what each customer took and paid in the period (বাকিতে বিক্রি too). */
export async function bakiByCustomer(db: Db, start: number, end: number): Promise<CustomerMonth[]> {
  return db.getAllAsync<CustomerMonth>(
    `SELECT c.id, c.name,
            SUM(CASE WHEN l.kind = 'baki' THEN l.amount_poisha ELSE 0 END) AS bakiPoisha,
            SUM(CASE WHEN l.kind = 'joma' THEN l.amount_poisha ELSE 0 END) AS jomaPoisha
     FROM v_ledger l JOIN customers c ON c.id = l.party_id
     WHERE l.party_type = 'customer' AND l.at >= ? AND l.at < ?
     GROUP BY c.id, c.name`,
    start,
    end,
  );
}

export async function savingsIn(db: Db, start: number, end: number): Promise<{ at: number; amountPoisha: number }[]> {
  return db.getAllAsync<{ at: number; amountPoisha: number }>(
    'SELECT at, amount_poisha AS amountPoisha FROM v_savings WHERE at >= ? AND at < ? ORDER BY at',
    start,
    end,
  );
}

export interface DayClose {
  id: string;
  counted_cash_poisha: number;
  expected_cash_poisha: number;
  note_counts_json: string | null;
  /** When it was counted. */
  created_at: number;
}

export interface CashDay {
  date: string;
  openingPoisha: number;
  source: OpeningSource;
  flows: CashFlows;
  expectedPoisha: number;
  /** দিন শেষ করুন was done for this day (the latest count). */
  close: DayClose | null;
  /**
   * A closed day: the cash expected at the count (to compare with it; later entries left out) and
   * the next day's opening (the count + what came after it).
   */
  closing: { expectedPoisha: number; nextOpeningPoisha: number } | null;
  /** Two phones closed this day without seeing each other's count (sync): both kept, the latest shown. */
  closedOnTwoPhones: boolean;
}

/**
 * A day's cash: opening (Setup's, yesterday's counted cash, or an older anchor plus the
 * days in between), that day's flows and the expected cash in hand.
 */
export async function cashDay(db: Db, date: string): Promise<CashDay> {
  const anchor = openingAnchor(await cashAnchors(db), date);
  let openingPoisha = 0;
  let source: OpeningSource = 'none';
  if (anchor) {
    const base = anchor.closedAt === undefined ? anchor.amountPoisha : await cashAfterClose(db, prevDate(anchor.from), anchor.amountPoisha, anchor.closedAt);
    openingPoisha = base + netCash(await cashFlows(db, dayStart(anchor.from), dayStart(date)));
    source = anchor.source;
  }
  const flows = await cashFlows(db, dayStart(date), dayStart(nextDate(date)));
  const close = await db.getFirstAsync<DayClose>(
    `SELECT id, counted_cash_poisha, expected_cash_poisha, note_counts_json, created_at FROM v_day_close
     WHERE kind = 'close' AND business_date = ? ORDER BY created_at DESC, id DESC LIMIT 1`,
    date,
  );
  const phones = await db.getFirstAsync<{ n: number }>(
    "SELECT COUNT(DISTINCT device_id) AS n FROM v_day_close WHERE kind = 'close' AND business_date = ?",
    date,
  );
  const expectedPoisha = openingPoisha + netCash(flows);
  const closing = close && {
    expectedPoisha: expectedPoisha - (await netAfter(db, date, close.created_at)),
    nextOpeningPoisha: await cashAfterClose(db, date, close.counted_cash_poisha, close.created_at),
  };
  return { date, openingPoisha, source, flows, expectedPoisha, close, closing, closedOnTwoPhones: (phones?.n ?? 0) > 1 };
}

const nextDate = (date: string) => addDays(date, 1);
const prevDate = (date: string) => addDays(date, -1);

/**
 * দিন শেষ করুন: a day_close 'close' entry with the counted cash (the next day's opening).
 * Counting the same day again adds a correction of that day's close.
 */
export async function saveDayClose(
  db: Db,
  w: Writer,
  day: Pick<CashDay, 'date' | 'openingPoisha' | 'expectedPoisha'>,
  notes: NoteCounts,
  countedPoisha: number,
): Promise<string> {
  const id = w.newId();
  await db.withTransactionAsync(async () => {
    const closes = await db.getAllAsync<{ id: string }>(
      "SELECT id FROM v_day_close WHERE kind = 'close' AND business_date = ? ORDER BY created_at DESC, id DESC",
      day.date,
    );
    const prev = closes[0];
    // another phone's close of the same day (synced): this count replaces it too
    for (const other of closes.slice(1)) await correct(db, w, 'day_close', other.id, {}, true);
    await insert(db, 'day_close', {
      id,
      business_date: day.date,
      kind: 'close',
      opening_cash_poisha: day.openingPoisha,
      expected_cash_poisha: day.expectedPoisha,
      counted_cash_poisha: countedPoisha,
      note_counts_json: JSON.stringify(notes),
      corrects_id: prev?.id ?? null,
      device_name: w.deviceName,
      ...rowCols(w),
    });
  });
  return id;
}

const NOTE_COUNT = 'note_count';

/**
 * নোট গুনুন, not finished yet: kept on this phone (sync_meta, never synced) so going back or
 * closing the app doesn't lose it. Not an entry: only দিন শেষ করুন saves the count. It belongs
 * to one day and the close it started from, so a new day or a new close drops it.
 */
export async function keepCount(db: Db, day: Pick<CashDay, 'date' | 'close'>, counts: NoteCounts): Promise<void> {
  await db.runAsync(
    'INSERT INTO sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    NOTE_COUNT,
    JSON.stringify({ date: day.date, closeId: day.close?.id ?? null, counts }),
  );
}

/** What নোট গুনুন opens with: the unfinished count, else the day's last close, else nothing. */
export async function keptCount(db: Db, day: Pick<CashDay, 'date' | 'close'>): Promise<NoteCounts> {
  const r = await db.getFirstAsync<{ value: string | null }>('SELECT value FROM sync_meta WHERE key = ?', NOTE_COUNT);
  try {
    const v = JSON.parse(r?.value ?? 'null') as { date?: string; closeId?: string | null; counts?: NoteCounts } | null;
    if (v?.counts && v.date === day.date && v.closeId === (day.close?.id ?? null)) return v.counts;
  } catch {
    // broken: as if nothing was kept
  }
  return day.close?.note_counts_json ? (JSON.parse(day.close.note_counts_json) as NoteCounts) : {};
}

/**
 * ঠিক করুন on home: হাতে ক্যাশ or আজ বিক্রি set to `toPoisha` (the screen showed `fromPoisha`).
 * An adjustments row with the difference; nothing else changes (domain/adjust).
 */
export async function saveAdjustment(db: Db, w: Writer, target: AdjustTarget, fromPoisha: number, toPoisha: number): Promise<string> {
  const id = w.newId();
  await insert(db, 'adjustments', {
    id,
    target,
    from_poisha: fromPoisha,
    to_poisha: toPoisha,
    amount_poisha: toPoisha - fromPoisha,
    device_name: w.deviceName,
    ...rowCols(w),
  });
  return id;
}

/**
 * খাতা › মোট হিসাব ঠিক করুন: the day's total `target` set to `toPoisha` (the screen showed
 * `fromPoisha`). A total_fixes row with the difference at `at` (that day); nothing else changes
 * (domain/dayFix).
 */
export async function saveDayFix(db: Db, w: Writer, target: DayFixTarget, fromPoisha: number, toPoisha: number, at: number): Promise<string> {
  const id = w.newId();
  await insert(db, 'total_fixes', {
    id,
    target,
    from_poisha: fromPoisha,
    to_poisha: toPoisha,
    amount_poisha: toPoisha - fromPoisha,
    entry_at: at,
    device_name: w.deviceName,
    ...rowCols(w),
  });
  return id;
}

/** "আজ লাভ কত?": sales, the cost of goods with a known buy price, and expenses in [start, end). */
export async function profitInput(db: Db, start: number, end: number): Promise<ProfitInput> {
  const r = await db.getFirstAsync<ProfitInput>(
    `SELECT
       (SELECT COALESCE(SUM(amount_poisha), 0) FROM v_sales WHERE at >= ? AND at < ?)
         + (SELECT COALESCE(SUM(amount_poisha), 0) FROM v_adjustments WHERE target = 'sales' AND at >= ? AND at < ?)
         + (SELECT COALESCE(SUM(amount_poisha), 0) FROM v_total_fixes WHERE target = 'sales' AND at >= ? AND at < ?) AS salesPoisha,
       (SELECT COALESCE(SUM(amount_poisha), 0) FROM v_sales WHERE cost_known = 1 AND at >= ? AND at < ?) AS knownSalesPoisha,
       (SELECT COALESCE(SUM(ROUND(cost_price_poisha * quantity)), 0) FROM v_sales WHERE cost_known = 1 AND at >= ? AND at < ?) AS knownCostPoisha,
       (SELECT COUNT(*) FROM v_sales WHERE cost_known = 0 AND at >= ? AND at < ?) AS unknownLines,
       (SELECT COALESCE(SUM(amount_poisha), 0) FROM v_expenses WHERE at >= ? AND at < ?)
         + (SELECT COALESCE(SUM(amount_poisha), 0) FROM v_total_fixes WHERE target = 'expense' AND at >= ? AND at < ?) AS expensesPoisha`,
    ...Array.from({ length: 8 }, () => [start, end]).flat(),
  );
  return {
    salesPoisha: r?.salesPoisha ?? 0,
    knownSalesPoisha: r?.knownSalesPoisha ?? 0,
    knownCostPoisha: Math.round(r?.knownCostPoisha ?? 0),
    unknownLines: r?.unknownLines ?? 0,
    expensesPoisha: r?.expensesPoisha ?? 0,
  };
}

// ── history (আজকের খাতা) ───────────────────────────────────────

/** Every version of every entry that happened in [start, end), for domain/history.buildHistory. */
export async function historyRows(db: Db, start: number, end: number): Promise<RawEntry[]> {
  const rows = await db.getAllAsync<RawEntry>(
    `SELECT * FROM (
       SELECT 'sales' AS "table", s.id, s.corrects_id, s.voided, COALESCE(s.entry_at, s.created_at) AS at, s.created_at,
              NULL AS kind, s.basket_id, s.line_no, NULL AS sale_id, COALESCE(s.note, CASE WHEN s.product_id = '${GOODS_PRODUCT_ID}' THEN 'নগদ বিক্রি' ELSE p.name END) AS title,
              CASE WHEN s.product_id <> '${GOODS_PRODUCT_ID}' THEN s.quantity END AS quantity,
              CASE WHEN s.product_id <> '${GOODS_PRODUCT_ID}' THEN p.unit END AS unit,
              s.amount_poisha, s.credit, c.name AS customer, ${CLIP_SQL} AS audio_path, NULL AS from_poisha, s.device_id, NULL AS note,
              (SELECT ${SHOWN_LIST} FROM v_goods_splits g WHERE g.ledger_id = COALESCE(s.basket_id, s.id) ORDER BY g.created_at DESC, g.id DESC LIMIT 1) AS items_json, (SELECT CASE WHEN g.items_json = '[]' THEN 'empty' WHEN g.review IS NULL THEN 'review' ELSE g.review END FROM v_goods_splits g WHERE g.ledger_id = COALESCE(s.basket_id, s.id) ORDER BY g.created_at DESC, g.id DESC LIMIT 1) AS split_state
       FROM sales s JOIN products p ON p.id = s.product_id
       LEFT JOIN customers c ON c.id = s.customer_id LEFT JOIN voice_logs v ON v.id = s.voice_log_id
     UNION ALL
       SELECT 'ledger', l.id, l.corrects_id, l.voided, COALESCE(l.entry_at, l.created_at), l.created_at,
              l.kind, l.basket_id, NULL, l.sale_id, c.name, NULL, NULL, l.amount_poisha, 0, NULL, ${CLIP_SQL}, NULL, l.device_id, l.note,
              (SELECT ${SHOWN_LIST} FROM v_goods_splits g WHERE g.ledger_id = l.id ORDER BY g.created_at DESC, g.id DESC LIMIT 1),
              (SELECT CASE WHEN g.items_json = '[]' THEN 'empty' WHEN g.review IS NULL THEN 'review' ELSE g.review END
                FROM v_goods_splits g WHERE g.ledger_id = l.id ORDER BY g.created_at DESC, g.id DESC LIMIT 1)
       FROM ledger l JOIN customers c ON c.id = l.party_id LEFT JOIN voice_logs v ON v.id = l.voice_log_id
       WHERE l.party_type = 'customer'
     UNION ALL
       SELECT 'expenses', e.id, e.corrects_id, e.voided, COALESCE(e.entry_at, e.created_at), e.created_at,
              NULL, NULL, NULL, NULL, e.item, NULL, NULL, e.amount_poisha, 0, NULL, ${CLIP_SQL}, NULL, e.device_id, CASE WHEN e.paid_from = 'savings' THEN '${FROM_SAVINGS}' END, (SELECT ${SHOWN_LIST} FROM v_goods_splits g WHERE g.ledger_id = e.id ORDER BY g.created_at DESC, g.id DESC LIMIT 1), (SELECT CASE WHEN g.items_json = '[]' THEN 'empty' WHEN g.review IS NULL THEN 'review' ELSE g.review END FROM v_goods_splits g WHERE g.ledger_id = e.id ORDER BY g.created_at DESC, g.id DESC LIMIT 1)
       FROM expenses e LEFT JOIN voice_logs v ON v.id = e.voice_log_id
     UNION ALL
       SELECT 'owner_withdrawals', o.id, o.corrects_id, o.voided, COALESCE(o.entry_at, o.created_at), o.created_at,
              NULL, NULL, NULL, NULL, COALESCE(o.person, 'মালিক'), NULL, NULL, o.amount_poisha, 0, NULL, ${CLIP_SQL}, NULL, o.device_id, NULL, NULL, NULL
       FROM owner_withdrawals o LEFT JOIN voice_logs v ON v.id = o.voice_log_id
     UNION ALL
       SELECT 'purchases', pu.id, pu.corrects_id, pu.voided, COALESCE(pu.entry_at, pu.created_at), pu.created_at,
              NULL, NULL, NULL, NULL, COALESCE(pu.note, p.name), NULLIF(pu.quantity, 0), CASE WHEN pu.quantity > 0 THEN COALESCE(pu.spoken_unit, p.unit) END, pu.total_poisha, 0, NULL, ${CLIP_SQL}, NULL, pu.device_id, CASE WHEN ${BOUGHT_FROM_SAVINGS} THEN '${FROM_SAVINGS}' END, (SELECT ${SHOWN_LIST} FROM v_goods_splits g WHERE g.ledger_id = pu.id ORDER BY g.created_at DESC, g.id DESC LIMIT 1), (SELECT CASE WHEN g.items_json = '[]' THEN 'empty' WHEN g.review IS NULL THEN 'review' ELSE g.review END FROM v_goods_splits g WHERE g.ledger_id = pu.id ORDER BY g.created_at DESC, g.id DESC LIMIT 1)
       FROM purchases pu JOIN products p ON p.id = pu.product_id LEFT JOIN voice_logs v ON v.id = pu.voice_log_id
     UNION ALL
       SELECT 'adjustments', a.id, a.corrects_id, a.voided, COALESCE(a.entry_at, a.created_at), a.created_at,
              a.target, NULL, NULL, NULL, CASE a.target WHEN 'cash' THEN '${ADJUST_LABEL.cash}' ELSE '${ADJUST_LABEL.sales}' END,
              NULL, NULL, a.amount_poisha, 0, NULL, NULL, a.from_poisha, a.device_id, NULL, NULL, NULL
       FROM adjustments a
     UNION ALL
       SELECT 'total_fixes', f.id, f.corrects_id, f.voided, COALESCE(f.entry_at, f.created_at), f.created_at,
              f.target, NULL, NULL, NULL, '', NULL, NULL, f.amount_poisha, 0, NULL, NULL, f.from_poisha, f.device_id, NULL, NULL, NULL
       FROM total_fixes f
     ) WHERE at >= ? AND at < ?`,
    start,
    end,
  );
  const owes = (r: RawEntry) => r.table === 'ledger' || (r.table === 'sales' && !!r.credit);
  if (!rows.some(owes)) return rows;
  const left = await leftAfterEntries(db);
  return rows.map((r) => (owes(r) ? { ...r, left_poisha: left.get(r.table === 'sales' ? (r.basket_id ?? r.id) : r.id) ?? null } : r));
}

/** Each phone's name and model by device id, for "বাতিল: মো: ইকবাল (TECNO CM6)" in History. */
export async function phoneNames(db: Db): Promise<Map<string, { name: string; model: string | null }>> {
  const rows = await db.getAllAsync<{ id: string; device_name: string; model: string | null }>('SELECT id, device_name, model FROM devices');
  return new Map(rows.map((r) => [r.id, { name: r.device_name, model: r.model }]));
}

// ── corrections (✏️ ঠিক করুন) and undo ("ভুল হয়েছে") ─────────────

type Row = Record<string, Bind>;

/**
 * A correction of `oldId`: a copy of its row with `changes`, corrects_id = oldId and the
 * original time (entry_at). voided = the entry is cancelled from now on.
 */
async function correct(db: Db, w: Writer, table: EntryTable | 'day_close' | 'savings', oldId: string, changes: Row, voided = false): Promise<string> {
  const old = await db.getFirstAsync<Row>(`SELECT * FROM ${table} WHERE id = ?`, oldId);
  if (!old) throw new Error(`${table} ${oldId} not found`);
  const id = w.newId();
  await insert(db, table, {
    ...old,
    ...changes,
    id,
    corrects_id: oldId,
    voided: voided ? 1 : 0,
    entry_at: (old.entry_at as number | null) ?? (old.created_at as number),
    device_name: w.deviceName,
    // filled by the {table}_root trigger from corrects_id (never copied)
    root_id: null,
    rev: null,
    ...rowCols(w),
  });
  return id;
}

type SaleRow = Row & { id: string; product_id: string; quantity: number; sell_price_poisha: number; amount_poisha: number; cost_price_poisha: number; cost_known: number; credit: number; customer_id: string | null; basket_id: string | null; line_no: number | null; voice_log_id: string | null; at: number };

/** The effective lines of a basket. `basketId` is the basket_id, or a pre-v3 sale's own id. */
const basketRows = (db: Db, basketId: string) =>
  db.getAllAsync<SaleRow>('SELECT * FROM v_sales WHERE basket_id = ? OR (basket_id IS NULL AND id = ?) ORDER BY line_no', basketId, basketId);

/** A credit basket's baki row (effective). */
const basketLedger = (db: Db, basketId: string) =>
  db.getFirstAsync<Row & { id: string; party_id: string; amount_poisha: number }>(
    'SELECT * FROM v_ledger WHERE basket_id = ? OR (basket_id IS NULL AND sale_id = ?) LIMIT 1',
    basketId,
    basketId,
  );

async function productInfoById(db: Db, id: string): Promise<ProductInfo> {
  const r = await db.getFirstAsync<ProductRow>(
    `SELECT p.id, p.name, p.unit, p.sell_price_poisha,
       (SELECT CAST(ROUND(SUM(buy_price_poisha * quantity) / SUM(quantity)) AS INTEGER)
          FROM v_purchases WHERE product_id = p.id AND quantity > 0) AS cost
     FROM products p WHERE p.id = ?`,
    id,
  );
  if (!r) throw new Error(`product ${id} not found`);
  return { id: r.id, name: r.name, unit: r.unit, sellPricePoisha: r.sell_price_poisha, costPricePoisha: r.cost };
}

/** ✏️ on a sale: its lines for basketFromStored. */
export async function basketForFix(db: Db, basketId: string): Promise<StoredSaleLine[]> {
  const out: StoredSaleLine[] = [];
  for (const r of await basketRows(db, basketId)) {
    const c = r.customer_id ? await db.getFirstAsync<{ name: string }>('SELECT name FROM customers WHERE id = ?', r.customer_id) : null;
    out.push({
      id: r.id,
      line_no: r.line_no,
      product: await productInfoById(db, r.product_id),
      quantity: r.quantity,
      sell_price_poisha: r.sell_price_poisha,
      amount_poisha: r.amount_poisha,
      cost_price_poisha: r.cost_price_poisha,
      cost_known: r.cost_known,
      credit: r.credit,
      customer: c?.name ?? null,
    });
  }
  return out;
}

/**
 * Saves a fixed basket as corrections: a changed line → a correction row, a removed line →
 * a voided one; the baki row follows the new total / customer / নগদ-বাকি. Unchanged lines
 * get nothing. Returns whether anything changed.
 */
export async function saveBasketFix(db: Db, w: Writer, basketId: string, b: BasketDraft): Promise<boolean> {
  if (b.problems.length || b.totalPoisha === null) throw new Error(`basket is not complete: ${b.problems.join(', ')}`);
  let changed = false;
  await db.withTransactionAsync(async () => {
    const rows = await basketRows(db, basketId);
    if (!rows.length) throw new Error(`basket ${basketId} not found`);
    const customerId = b.customerName ? await findOrCreateCustomer(db, w, b.customerName) : null;
    const credit = b.credit ? 1 : 0;
    const created = new Map<string, string>();
    for (const r of rows) {
      const it = b.items.find((i) => i.key === r.id);
      if (!it) {
        await correct(db, w, 'sales', r.id, { basket_id: basketId }, true);
        changed = true;
        continue;
      }
      if (!it.productName || it.quantity === null || it.amountPoisha === null) throw new Error(`line ${it.key} is not complete`);
      const line = storedLine(it);
      let productId = it.product?.id ?? created.get(it.productName) ?? null;
      if (!productId) {
        productId = w.newId();
        created.set(it.productName, productId);
        await insert(db, 'products', { id: productId, name: it.productName, unit: it.unit, sell_price_poisha: line.pricePoisha, ...rowCols(w) });
      }
      if (it.alias && it.product) await addProductAlias(db, w, it.alias, it.product.id);
      const sameProduct = productId === r.product_id;
      const diff =
        !sameProduct || line.quantity !== r.quantity || line.pricePoisha !== r.sell_price_poisha ||
        it.amountPoisha !== r.amount_poisha || credit !== r.credit || customerId !== r.customer_id;
      if (!diff) continue;
      const cost = sameProduct ? null : it.product?.costPricePoisha ?? null;
      await correct(db, w, 'sales', r.id, {
        basket_id: basketId,
        product_id: productId,
        quantity: line.quantity,
        spoken_unit: line.spokenUnit,
        sell_price_poisha: line.pricePoisha,
        amount_poisha: it.amountPoisha,
        credit,
        customer_id: customerId,
        ...(sameProduct ? {} : { cost_price_poisha: cost ?? 0, cost_known: cost === null ? 0 : 1 }),
      });
      changed = true;
    }
    // the basket's baki row
    const led = await basketLedger(db, basketId);
    const want = credit && customerId ? { party_id: customerId, amount_poisha: b.totalPoisha! } : null;
    if (led && !want) {
      await correct(db, w, 'ledger', led.id, {}, true);
      changed = true;
    } else if (led && want && (led.party_id !== want.party_id || led.amount_poisha !== want.amount_poisha)) {
      await correct(db, w, 'ledger', led.id, want);
      changed = true;
    } else if (!led && want) {
      const first = rows[0]!;
      await insert(db, 'ledger', {
        id: w.newId(),
        ...want,
        party_type: 'customer',
        kind: 'baki',
        basket_id: first.basket_id ?? null,
        sale_id: first.basket_id ? null : first.id,
        voice_log_id: first.voice_log_id,
        entry_at: first.at,
        device_name: w.deviceName,
        ...rowCols(w),
      });
      changed = true;
    }
  });
  return changed;
}

const FIX_TABLES = ['ledger', 'expenses', 'owner_withdrawals', 'purchases'] as const;
export type FixTable = (typeof FIX_TABLES)[number];
export const isFixTable = (t: string): t is FixTable => (FIX_TABLES as readonly string[]).includes(t);

/** ✏️ on a বাকি / জমা / খরচ / মালিক নিল / কেনা: the latest version for entryFromStored. */
export async function entryForFix(db: Db, table: FixTable, id: string): Promise<StoredEntry | null> {
  const r = await db.getFirstAsync<Row>(`SELECT * FROM v_${table} WHERE id = ?`, id);
  if (!r) return null;
  const customer = table === 'ledger' ? await db.getFirstAsync<{ name: string }>('SELECT name FROM customers WHERE id = ?', r.party_id as string) : null;
  const goods = table === 'purchases' && r.product_id === GOODS_PRODUCT_ID;
  const product = table === 'purchases' && !goods ? await productInfoById(db, r.product_id as string) : null;
  return {
    table,
    id,
    // purchases: 'goods' = said as one goods text (no product)
    kind: goods ? 'goods' : ((r.kind as string | undefined) ?? null),
    customer: customer?.name ?? null,
    amount_poisha: (table === 'purchases' ? r.total_poisha : r.amount_poisha) as number,
    item: (r.item as string | undefined) ?? null,
    person: (r.person as string | undefined) ?? null,
    note: (r.note as string | undefined) ?? null,
    product,
    quantity: (r.quantity as number | undefined) ?? null,
    spoken_unit: (r.spoken_unit as Unit | undefined) ?? null,
    buy_price_poisha: (r.buy_price_poisha as number | undefined) ?? null,
    sell_price_poisha: (r.sell_price_poisha as number | undefined) ?? null,
    paid_from: table === 'purchases' ? (r.paid_cash === 0 && !r.party_id ? 'savings' : null) : ((r.paid_from as string | undefined) ?? null),
  };
}

/** ✏️ on a sale: the draft's source when it is a goods sale, else null (fix it as a basket). */
export async function goodsSaleForFix(db: Db, basketId: string): Promise<StoredEntry | null> {
  const [r, ...more] = await basketRows(db, basketId);
  if (!r || more.length || r.product_id !== GOODS_PRODUCT_ID) return null;
  const c = r.customer_id ? await db.getFirstAsync<{ name: string }>('SELECT name FROM customers WHERE id = ?', r.customer_id) : null;
  return {
    table: 'sales',
    id: r.id,
    kind: null,
    customer: c?.name ?? null,
    amount_poisha: r.amount_poisha,
    item: null,
    person: null,
    note: (r.note as string | null) ?? null,
    product: null,
    quantity: null,
    spoken_unit: null,
    buy_price_poisha: null,
    sell_price_poisha: null,
  };
}

/** Saves a fixed entry as one correction row (nothing when nothing changed). Returns whether it changed. */
export async function saveEntryFix(db: Db, w: Writer, s: StoredEntry, d: EntryDraft): Promise<boolean> {
  if (d.problems.length || d.amountPoisha === null) throw new Error(`entry is not complete: ${d.problems.join(', ')}`);
  let changed = false;
  await db.withTransactionAsync(async () => {
    const old = await db.getFirstAsync<Row>(`SELECT * FROM ${s.table} WHERE id = ?`, s.id);
    if (!old) throw new Error(`${s.table} ${s.id} not found`);
    let changes: Row;
    if (s.table === 'ledger') {
      changes = { party_id: await findOrCreateCustomer(db, w, d.customerName!), kind: d.kind!, amount_poisha: d.amountPoisha, note: d.note };
    } else if (s.table === 'expenses') {
      changes = { item: d.item!, amount_poisha: d.amountPoisha, person: d.person, note: d.note, paid_from: expensePaidFrom(d) };
    } else if (s.table === 'owner_withdrawals') {
      changes = { person: d.person, amount_poisha: d.amountPoisha, note: d.note };
    } else if (s.table === 'sales') {
      const customerId = d.customerName ? await findOrCreateCustomer(db, w, d.customerName) : null;
      changes = { customer_id: customerId, sell_price_poisha: d.amountPoisha, amount_poisha: d.amountPoisha, note: d.note };
    } else if (d.kind === 'goods_purchase') {
      changes = { total_poisha: d.amountPoisha, note: d.note, paid_cash: paidCash(d) };
    } else {
      const l = d.purchase!;
      const stored = storedPurchase(l);
      let productId = l.product?.id ?? (await findProduct(db, l.productName!))?.id ?? null;
      if (!productId) {
        productId = w.newId();
        await insert(db, 'products', { id: productId, name: l.productName, unit: l.unit, sell_price_poisha: l.sellPricePoisha, ...rowCols(w) });
      } else if (l.sellPricePoisha !== null && l.sellPricePoisha !== old.sell_price_poisha && !l.unitWarning) {
        await db.runAsync('UPDATE products SET sell_price_poisha = ?, updated_at = ? WHERE id = ?', l.sellPricePoisha, w.now(), productId);
      }
      if (l.alias) await addProductAlias(db, w, l.alias, productId);
      changes = {
        product_id: productId,
        ...stored,
        spoken_unit: l.unitWarning ? l.unit : null,
        sell_price_poisha: l.sellPricePoisha,
        total_poisha: d.amountPoisha,
        paid_cash: paidCash(d),
      };
    }
    if (Object.entries(changes).every(([k, v]) => old[k] === v)) return;
    await correct(db, w, s.table, s.id, changes);
    changed = true;
  });
  if (changed) await learnFromEntry(db, d);
  return changed;
}

/**
 * The current version of every chain in `table` (voided or not), like the v_ views without
 * the voided filter: nothing corrects it and no newer row in its chain (two phones fixing
 * the same entry offline: the later one wins).
 */
const headsSql = (table: EntryTable) => `
  SELECT t.* FROM ${table} t
  WHERE NOT EXISTS (SELECT 1 FROM ${table} c WHERE c.corrects_id = t.id)
    AND NOT EXISTS (SELECT 1 FROM ${table} c WHERE c.root_id = t.root_id AND c.id <> t.id
      AND (c.rev > t.rev OR (c.rev = t.rev AND (c.created_at > t.created_at OR (c.created_at = t.created_at AND c.id > t.id)))))`;

type Head = Row & { id: string; voided: number; device_id: string; created_at: number; party_id?: string | null; customer_id?: string | null };

/** A cancel writes all its rows in one go: rows voided within this of the last one are that cancel. */
const ONE_CANCEL_MS = 10_000;

/**
 * ফেরত আনুন: brings a cancelled entry back with a new correction (a copy, voided 0, never an
 * edit). A sale (`id` = basket id) brings back the lines and baki row the last cancel took;
 * lines an earlier ✏️ fix removed stay removed. A hidden customer is shown again. Throws
 * 'not cancelled' when the entry is live. Returns the correction ids.
 */
export async function restoreEntry(db: Db, w: Writer, table: EntryTable, id: string): Promise<string[]> {
  const out: string[] = [];
  await db.withTransactionAsync(async () => {
    let heads: { table: EntryTable; row: Head }[];
    if (table === 'sales') {
      const lines = await db.getAllAsync<Head>(`SELECT * FROM (${headsSql('sales')}) WHERE basket_id = ? OR (basket_id IS NULL AND id = ?)`, id, id);
      const led = await db.getAllAsync<Head>(`SELECT * FROM (${headsSql('ledger')}) WHERE basket_id = ? OR (basket_id IS NULL AND sale_id = ?)`, id, id);
      heads = [...lines.map((row) => ({ table: 'sales' as const, row })), ...led.map((row) => ({ table: 'ledger' as const, row }))];
      if (lines.some((l) => !l.voided)) throw new Error('not cancelled');
    } else {
      const r = await db.getFirstAsync<{ root_id: string }>(`SELECT root_id FROM ${table} WHERE id = ?`, id);
      if (!r) throw new Error(`${table} ${id} not found`);
      heads = (await db.getAllAsync<Head>(`SELECT * FROM (${headsSql(table)}) WHERE root_id = ?`, r.root_id)).map((row) => ({ table, row }));
    }
    const voided = heads.filter((h) => h.row.voided);
    if (!voided.length) throw new Error('not cancelled');
    const last = Math.max(...voided.map((h) => h.row.created_at));
    const lastBy = voided.find((h) => h.row.created_at === last)!.row.device_id;
    // the cancel came after the entry's last live change (a ✏️ fix that removed a line also wrote
    // its new baki row / other lines then), so rows voided by that fix stay voided
    let lastLive = 0;
    for (const t of new Set(heads.map((h) => h.table))) {
      const r =
        table === 'sales'
          ? await db.getFirstAsync<{ at: number | null }>(
              `SELECT MAX(created_at) AS at FROM ${t} WHERE voided = 0 AND (basket_id = ? OR (basket_id IS NULL AND ${t === 'sales' ? 'id' : 'sale_id'} = ?))`,
              id,
              id,
            )
          : await db.getFirstAsync<{ at: number | null }>(`SELECT MAX(created_at) AS at FROM ${t} WHERE voided = 0 AND root_id = (SELECT root_id FROM ${t} WHERE id = ?)`, id);
      lastLive = Math.max(lastLive, r?.at ?? 0);
    }
    const back = voided.filter((h) => h.row.device_id === lastBy && last - h.row.created_at <= ONE_CANCEL_MS && h.row.created_at > lastLive);
    for (const h of back) {
      out.push(await correct(db, w, h.table, h.row.id, h.table === 'sales' ? { basket_id: h.row.basket_id ?? id } : {}, false));
      const customer = h.table === 'ledger' ? h.row.party_id : h.row.customer_id;
      if (customer) {
        await db.runAsync('UPDATE customers SET archived = 0, updated_at = MAX(updated_at + 1, ?) WHERE id = ? AND archived = 1', w.now(), customer);
      }
    }
  });
  return out;
}

/**
 * Undo / ✏️ বাতিল: cancels an entry with a voided correction (never a delete). A sale
 * (`id` = basket id) cancels every line and its baki row. Returns the correction ids.
 */
export async function voidEntry(db: Db, w: Writer, table: EntryTable, id: string): Promise<string[]> {
  const out: string[] = [];
  await db.withTransactionAsync(async () => {
    if (table === 'sales') {
      const rows = await basketRows(db, id);
      if (!rows.length) throw new Error(`basket ${id} not found`);
      for (const r of rows) out.push(await correct(db, w, 'sales', r.id, { basket_id: id }, true));
      const led = await basketLedger(db, id);
      if (led) out.push(await correct(db, w, 'ledger', led.id, {}, true));
    } else {
      const r = await db.getFirstAsync<{ id: string }>(`SELECT id FROM v_${table} WHERE id = ?`, id);
      if (!r) throw new Error(`${table} ${id} not found`);
      out.push(await correct(db, w, table, id, {}, true));
    }
  });
  return out;
}

/** The table a recentEntries / history kind lives in. */
export const TABLE_OF: Record<RecentEntry['kind'], EntryTable> = {
  sale: 'sales',
  baki: 'ledger',
  joma: 'ledger',
  expense: 'expenses',
  owner_withdrawal: 'owner_withdrawals',
  purchase: 'purchases',
  cash_adjust: 'adjustments',
  sales_adjust: 'adjustments',
  sales_fix: 'total_fixes',
  baki_fix: 'total_fixes',
  joma_fix: 'total_fixes',
  expense_fix: 'total_fixes',
};

// ── debug log, wipe ────────────────────────────────────────────

/** The hidden debug log (⚙, long-press the version): the last commands with what the app made of them. */
export const DEBUG_LOG_LIMIT = 200;
export const debugLog = (db: Db, limit = DEBUG_LOG_LIMIT) =>
  db.getAllAsync<VoiceLogRow>("SELECT * FROM voice_logs WHERE source = 'voice' ORDER BY created_at DESC LIMIT ?", limit);

/** Tables emptied by a wipe, children before parents (foreign keys). */
const WIPE_ORDER = [
  'ledger', 'sales', 'purchases', 'expenses', 'owner_withdrawals', 'day_close', 'adjustments', 'savings', 'total_fixes', 'goods_splits',
  'product_aliases', 'products', 'customer_aliases', 'customers', 'voice_logs', 'shop',
] as const;

/**
 * "সব তথ্য মুছুন" on this phone: every entry, product, customer, voice log and the shop row, and
 * all sync / Drive / queue bookkeeping, so the phone starts like new. Keeps this phone's own
 * devices row (the other phones' rows and every device_events row go) and the sync_meta keys in `keepMeta` (the account,
 * the wipe already seen). The append-only DELETE guards are dropped and re-created inside one
 * transaction. Returns the audio files to delete from the phone.
 */
export async function wipeAllData(db: Db, keepDeviceId: string | null, keepMeta: readonly string[] = []): Promise<string[]> {
  const audio = await db.getAllAsync<{ audio_path: string }>('SELECT audio_path FROM voice_logs WHERE audio_path IS NOT NULL');
  await db.withTransactionAsync(async () => {
    for (const t of [...ENTRY_TABLES, ...LATER_ENTRY_TABLES]) await db.runAsync(`DROP TRIGGER ${t}_no_delete`);
    for (const t of WIPE_ORDER) await db.runAsync(`DELETE FROM ${t}`);
    await db.runAsync('DELETE FROM devices WHERE id IS NOT ?', keepDeviceId);
    // who is অ্যাডমিন starts over too (the first phone to ask takes it again)
    await db.runAsync('DROP TRIGGER device_events_no_delete');
    await db.runAsync('DELETE FROM device_events');
    await db.runAsync(noDeleteTrigger('device_events'));
    for (const t of [...ENTRY_TABLES, ...LATER_ENTRY_TABLES]) await db.runAsync(noDeleteTrigger(t));
    for (const t of ['sync_state', 'sync_inbox', 'audio_queue', 'understand_queue']) await db.runAsync(`DELETE FROM ${t}`);
    const ph = keepMeta.map(() => '?').join(', ');
    await db.runAsync(`DELETE FROM sync_meta${keepMeta.length ? ` WHERE key NOT IN (${ph})` : ''}`, ...keepMeta);
  });
  return audio.map((a) => a.audio_path);
}

/** What a wipe would erase, for the last warning: live entries, customers, products. */
export async function wipeCounts(db: Db): Promise<{ entries: number; customers: number; products: number }> {
  const n = async (sql: string) => (await db.getFirstAsync<{ n: number }>(sql))?.n ?? 0;
  const entries = (
    // goods_splits only describe a বাকি: not entries of their own
    await Promise.all([...ENTRY_TABLES, ...LATER_ENTRY_TABLES].filter((t) => t !== 'goods_splits').map((t) => n(`SELECT COUNT(*) AS n FROM v_${t}`)))
  ).reduce((a, b) => a + b, 0);
  return {
    entries,
    customers: await n("SELECT COUNT(*) AS n FROM customers WHERE archived = 0 AND party_type = 'customer'"),
    products: await n('SELECT COUNT(*) AS n FROM products WHERE archived = 0'),
  };
}

// ── মুছুন: customer / product ─────────────────────────────────

/** Live entries pointing at the customer (সব ধরনের) and what they owe. */
export async function customerDeleteCheck(db: Db, id: string): Promise<DeleteCheck> {
  const n = await db.getFirstAsync<{ n: number }>(
    `SELECT (SELECT COUNT(*) FROM v_ledger WHERE party_id = ?) + (SELECT COUNT(*) FROM v_sales WHERE customer_id = ?) AS n`,
    id,
    id,
  );
  const bal = await db.getFirstAsync<{ b: number | null }>(
    "SELECT SUM(CASE kind WHEN 'baki' THEN amount_poisha ELSE -amount_poisha END) AS b FROM v_ledger WHERE party_id = ?",
    id,
  );
  return { entries: n?.n ?? 0, balancePoisha: bal?.b ?? 0 };
}

export async function productDeleteCheck(db: Db, id: string): Promise<DeleteCheck> {
  const n = await db.getFirstAsync<{ n: number }>(
    'SELECT (SELECT COUNT(*) FROM v_sales WHERE product_id = ?) + (SELECT COUNT(*) FROM v_purchases WHERE product_id = ?) AS n',
    id,
    id,
  );
  return { entries: n?.n ?? 0, balancePoisha: 0 };
}

/**
 * Hides a customer or product everywhere (archived, synced to the other phones). The row
 * stays: voided and old entries still point at it. Throws if the plan says no.
 */
export async function archiveParty(db: Db, w: Writer, table: 'customers' | 'products', id: string): Promise<DeletePlan> {
  const plan = table === 'customers' ? customerPlan(await customerDeleteCheck(db, id)) : productPlan(await productDeleteCheck(db, id));
  if (plan === 'blocked') throw new Error('customer still has baki');
  await db.runAsync(`UPDATE ${table} SET archived = 1, updated_at = MAX(updated_at + 1, ?) WHERE id = ? AND archived = 0`, w.now(), id);
  return plan;
}

// ── সাপ্লায়ার (phone numbers to call) ─────────────────────────

/** A supplier on the সাপ্লায়ার tab: a customers row with party_type 'supplier'. */
export interface Supplier {
  id: string;
  name: string;
  phone: string | null;
}

/** Every supplier, by name. */
export const supplierList = (db: Db) =>
  db.getAllAsync<Supplier>(
    "SELECT id, name, phone FROM customers WHERE party_type = 'supplier' AND archived = 0 AND merged_into IS NULL ORDER BY name, created_at",
  );

/** A new supplier (id null) or new name / number for one; returns its id. Synced like customers. */
export async function saveSupplier(db: Db, w: Writer, s: { id: string | null; name: string; phone: string }): Promise<string> {
  if (s.id) {
    await db.runAsync(
      "UPDATE customers SET name = ?, phone = ?, updated_at = MAX(updated_at + 1, ?) WHERE id = ? AND party_type = 'supplier'",
      s.name,
      s.phone,
      w.now(),
      s.id,
    );
    return s.id;
  }
  const id = w.newId();
  await insert(db, 'customers', { id, name: s.name, phone: s.phone, party_type: 'supplier', ...rowCols(w) });
  return id;
}

/** মুছুন on a supplier: hidden everywhere (archived, synced); the row stays. */
export async function removeSupplier(db: Db, w: Writer, id: string): Promise<void> {
  await db.runAsync(
    "UPDATE customers SET archived = 1, updated_at = MAX(updated_at + 1, ?) WHERE id = ? AND party_type = 'supplier' AND archived = 0",
    w.now(),
    id,
  );
}

// ── merge (এই দুইটা কি একই?) — step 7 ─────────────────────────

/** Products and customers in use, for domain/merge.duplicatePairs. */
export async function mergeItems(db: Db): Promise<{ products: MergeItem[]; customers: MergeItem[] }> {
  const products = await db.getAllAsync<MergeItem>(
    `SELECT p.id, p.name, p.created_at AS createdAt, p.unit AS detail,
       (SELECT COUNT(*) FROM v_sales WHERE product_id = p.id) + (SELECT COUNT(*) FROM v_purchases WHERE product_id = p.id) AS uses
     FROM products p WHERE p.archived = 0 AND p.merged_into IS NULL`,
  );
  const customers = await db.getAllAsync<MergeItem>(
    `SELECT c.id, c.name, c.created_at AS createdAt, c.phone AS detail,
       (SELECT COUNT(*) FROM v_ledger WHERE party_id = c.id) + (SELECT COUNT(*) FROM v_sales WHERE customer_id = c.id) AS uses
     FROM customers c WHERE c.archived = 0 AND c.merged_into IS NULL AND c.party_type = 'customer'`,
  );
  return { products, customers };
}

const LEARNED_GOODS = 'learned_goods';
const LEARNED_MAX = 300;

/**
 * Product names learned from every saved entry ("চিকেন নাগেট" from "একটা চিকেন নাগেট, ২ কেজি
 * আটা"): known to the parser (knownNames learned) and offered as chips in the goods box.
 * Kept on this phone (sync_meta), newest last.
 */
export async function learnedGoods(db: Db): Promise<string[]> {
  const r = await db.getFirstAsync<{ value: string | null }>('SELECT value FROM sync_meta WHERE key = ?', LEARNED_GOODS);
  return r?.value ? (JSON.parse(r.value) as string[]) : [];
}

export async function learnGoods(db: Db, names: readonly string[]): Promise<void> {
  const add = names.map((n) => n.normalize('NFC').replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (!add.length) return;
  // a name said again moves to the end, so the oldest unused ones drop off first
  const all = [...new Set([...(await learnedGoods(db)).filter((n) => !add.includes(n)), ...add])].slice(-LEARNED_MAX);
  await db.runAsync(
    'INSERT INTO sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    LEARNED_GOODS,
    JSON.stringify(all),
  );
}

/** A saved (or fixed) entry teaches its product names: the goods text's, or a কেনা's product. */
export async function learnFromEntry(db: Db, d: EntryDraft): Promise<void> {
  if (d.kind === 'purchase') await learnGoods(db, d.purchase?.productName ? [d.purchase.productName] : []);
  else if (d.note && (d.kind === 'baki' || d.kind === 'goods_sale' || d.kind === 'goods_purchase')) await learnGoods(db, goodsNames(d.note));
}

/**
 * Old বাকি lines that show only "বাকি" (said before goods were kept, Dec 14): the sentence this
 * phone heard is read again (domain/reparse) and its goods written as a correction row (the
 * original is never changed); the names are learned too. Only this phone's own clips, so two
 * phones never fix the same line. Returns how many lines got goods.
 */
export async function addMissingBakiGoods(db: Db, w: Writer): Promise<number> {
  const rows = await db.getAllAsync<{ id: string; transcript: string }>(
    `SELECT l.id, v.transcript FROM v_ledger l JOIN voice_logs v ON v.id = l.voice_log_id
     WHERE l.kind = 'baki' AND l.basket_id IS NULL AND l.sale_id IS NULL AND (l.note IS NULL OR TRIM(l.note) = '') AND v.device_id = ?`,
    w.deviceId,
  );
  const found = rows.map((r) => ({ id: r.id, goods: bakiGoodsFromSaid(r.transcript) })).filter((r) => r.goods !== null);
  if (!found.length) return 0;
  await db.withTransactionAsync(async () => {
    for (const r of found) await correct(db, w, 'ledger', r.id, { note: r.goods });
  });
  await learnGoods(db, found.flatMap((r) => goodsNames(r.goods!)));
  return found.length;
}

/**
 * বাকি, নগদ বিক্রি and মাল কেনা said with a price each ("দুইটা আচার ১০ টাকা করে") that were saved
 * as count × price (৳২০, Dec 17–20): the amount said (৳১০) is written back as a correction row
 * (the original is never changed). Only lines whose amount is still exactly count × price (a
 * hand-fixed amount is left alone), and only this phone's own clips, so two phones never fix the
 * same line. Returns how many lines of each kind were fixed.
 */
export async function fixMultipliedAmounts(db: Db, w: Writer): Promise<{ baki: number; sale: number; purchase: number }> {
  type R = { id: string; amount_poisha: number; transcript: string };
  const own = 'JOIN voice_logs v ON v.id = t.voice_log_id';
  const baki = await db.getAllAsync<R>(
    `SELECT t.id, t.amount_poisha, v.transcript FROM v_ledger t ${own}
     WHERE t.kind = 'baki' AND t.party_type = 'customer' AND t.basket_id IS NULL AND t.sale_id IS NULL AND v.device_id = ?`,
    w.deviceId,
  );
  // নগদ বিক্রি said as goods + one total: the hidden goods product, one line
  const sale = await db.getAllAsync<R>(
    `SELECT t.id, t.amount_poisha, v.transcript FROM v_sales t ${own}
     WHERE t.product_id = ? AND t.credit = 0 AND v.device_id = ?`,
    GOODS_PRODUCT_ID,
    w.deviceId,
  );
  const purchase = await db.getAllAsync<R>(
    `SELECT t.id, t.total_poisha AS amount_poisha, v.transcript FROM v_purchases t ${own}
     WHERE t.product_id = ? AND v.device_id = ?`,
    GOODS_PRODUCT_ID,
    w.deviceId,
  );
  const fixes = (rows: R[], kind: 'baki' | 'cash_sale' | 'purchase') =>
    rows.flatMap((r) => {
      const a = eachAmounts(r.transcript);
      return a && a.kind === kind && r.amount_poisha === Math.round(a.multiplied * 100) ? [{ id: r.id, amount: Math.round(a.said * 100) }] : [];
    });
  const fb = fixes(baki, 'baki');
  const fs = fixes(sale, 'cash_sale');
  const fp = fixes(purchase, 'purchase');
  if (fb.length + fs.length + fp.length) {
    await db.withTransactionAsync(async () => {
      for (const r of fb) await correct(db, w, 'ledger', r.id, { amount_poisha: r.amount });
      for (const r of fs) await correct(db, w, 'sales', r.id, { amount_poisha: r.amount, sell_price_poisha: r.amount });
      for (const r of fp) await correct(db, w, 'purchases', r.id, { total_poisha: r.amount });
    });
  }
  return { baki: fb.length, sale: fs.length, purchase: fp.length };
}

// ── বাকি goods → products (v21, Gemini) ──────────────────────────

export interface BakiToSplit {
  id: string;
  goods: string;
  amount_poisha: number;
  /** The sentence said, when the বাকি was spoken. */
  said: string | null;
  /** The clip on this phone (null: typed, expired or not kept). */
  audio_path: string | null;
  /** 1 = a fixed বাকি: its clip says the old goods. */
  fixed: number;
}

/**
 * বাকি with goods that this phone saved (or fixed) since `since` and that have no product list
 * yet, oldest first. Only this phone's: the other phone gets the list by sync.
 */
export const bakiToSplit = (db: Db, deviceId: string, since: number, limit = 20) =>
  db.getAllAsync<BakiToSplit>(
    `SELECT l.id, TRIM(l.note) AS goods, l.amount_poisha, v.transcript AS said,
       CASE WHEN v.audio_status = 'expired' THEN NULL ELSE v.audio_path END AS audio_path,
       CASE WHEN l.corrects_id IS NULL THEN 0 ELSE 1 END AS fixed
     FROM v_ledger l LEFT JOIN voice_logs v ON v.id = l.voice_log_id
     WHERE l.kind = 'baki' AND l.basket_id IS NULL AND l.sale_id IS NULL AND l.note IS NOT NULL AND TRIM(l.note) <> ''
       AND l.device_id = ? AND l.created_at >= ?
       AND NOT EXISTS (SELECT 1 FROM goods_splits g WHERE g.ledger_id = l.id)
     ORDER BY l.created_at, l.id LIMIT ?`,
    deviceId,
    since,
    limit,
  );

/** Not a বাকি (Dec 18): a নগদ বিক্রি (its basket), a মাল কেনা or a খরচ sent to Gemini. */
export interface EntryToSplit extends BakiToSplit {
  kind: 'sale' | 'purchase' | 'expense';
}

const LIVE_CLIP = `CASE WHEN v.audio_status = 'expired' THEN NULL ELSE v.audio_path END`;

/**
 * Spoken entries of this phone, saved since `since`, that Gemini should split like a বাকি
 * (Dec 18, user asked; never in বাকির যাচাই): a নগদ বিক্রি said as goods or money only (every
 * line is the goods product; id = its basket, as home and খাতা group it), a মাল কেনা said the
 * same way, and every খরচ (goods = the item). Only spoken ones (voice log source 'voice'), and
 * only when there is a clip on this phone or goods text to send. Not ones already split.
 */
export const entriesToSplit = (db: Db, deviceId: string, since: number, limit = 20) =>
  db.getAllAsync<EntryToSplit>(
    `SELECT * FROM (
       SELECT 'sale' AS kind, COALESCE(s.basket_id, s.id) AS id, TRIM(COALESCE(GROUP_CONCAT(s.note, ', '), '')) AS goods,
              SUM(s.amount_poisha) AS amount_poisha, MAX(v.transcript) AS said, MAX(${LIVE_CLIP}) AS audio_path,
              MAX(CASE WHEN s.corrects_id IS NULL THEN 0 ELSE 1 END) AS fixed, MIN(s.created_at) AS created_at, MAX(v.source) AS source
       FROM v_sales s JOIN voice_logs v ON v.id = s.voice_log_id
       WHERE s.device_id = ? AND s.created_at >= ? AND s.credit = 0
       GROUP BY COALESCE(s.basket_id, s.id)
       HAVING MAX(CASE WHEN s.product_id = '${GOODS_PRODUCT_ID}' THEN 0 ELSE 1 END) = 0
     UNION ALL
       SELECT 'purchase', pu.id, TRIM(COALESCE(pu.note, '')), pu.total_poisha, v.transcript, ${LIVE_CLIP},
              CASE WHEN pu.corrects_id IS NULL THEN 0 ELSE 1 END, pu.created_at, v.source
       FROM v_purchases pu JOIN voice_logs v ON v.id = pu.voice_log_id
       WHERE pu.device_id = ? AND pu.created_at >= ? AND pu.product_id = '${GOODS_PRODUCT_ID}'
     UNION ALL
       SELECT 'expense', e.id, TRIM(e.item), e.amount_poisha, v.transcript, ${LIVE_CLIP},
              CASE WHEN e.corrects_id IS NULL THEN 0 ELSE 1 END, e.created_at, v.source
       FROM v_expenses e JOIN voice_logs v ON v.id = e.voice_log_id
       WHERE e.device_id = ? AND e.created_at >= ?
     ) t
     WHERE t.source = 'voice' AND (t.audio_path IS NOT NULL OR t.goods <> '')
       AND NOT EXISTS (SELECT 1 FROM goods_splits g WHERE g.ledger_id = t.id)
     ORDER BY t.created_at, t.id LIMIT ?`,
    deviceId,
    since,
    deviceId,
    since,
    deviceId,
    since,
    limit,
  );

/**
 * Gemini's product list for a বাকি, or (Dec 18) a নগদ বিক্রি basket / মাল কেনা / খরচ: ledgerId is
 * the entry's id (no foreign key). An empty list = Gemini answered but found nothing usable.
 */
export async function saveGoodsSplit(
  db: Db,
  w: Writer,
  s: { ledgerId: string; goods: string; items: readonly unknown[]; model: string | null },
): Promise<string | null> {
  // a list already there (made by hand on ✏️ while Gemini was still answering) wins
  if (await db.getFirstAsync('SELECT 1 FROM goods_splits WHERE ledger_id = ? LIMIT 1', s.ledgerId)) return null;
  const id = w.newId();
  await insert(db, 'goods_splits', {
    id,
    ledger_id: s.ledgerId,
    goods: s.goods,
    items_json: JSON.stringify(s.items),
    model: s.model,
    device_name: w.deviceName,
    ...rowCols(w),
  });
  return id;
}

/**
 * বাকি with goods made in [from, to), by any phone, to send to Gemini once more (Dec 23, user
 * asked): the latest list is older than `before`, or there is none. Not a list the shopkeeper
 * changed by hand or refused ("লেখাই থাক" / ❌). audio_path is a ▶️ ref (maybe 'drive:<id>').
 */
export const bakiToResplit = (db: Db, from: number, to: number, before: number) =>
  db.getAllAsync<BakiToSplit>(
    `SELECT l.id, TRIM(l.note) AS goods, l.amount_poisha, v.transcript AS said, ${CLIP_SQL} AS audio_path,
       CASE WHEN l.corrects_id IS NULL THEN 0 ELSE 1 END AS fixed
     FROM v_ledger l LEFT JOIN voice_logs v ON v.id = l.voice_log_id
     WHERE l.kind = 'baki' AND l.basket_id IS NULL AND l.sale_id IS NULL AND l.note IS NOT NULL AND TRIM(l.note) <> ''
       AND l.at >= ? AND l.at < ?
       AND NOT EXISTS (SELECT 1 FROM goods_splits g WHERE g.ledger_id = l.id AND g.created_at >= ?)
       AND NOT EXISTS (SELECT 1 FROM v_goods_splits g LEFT JOIN goods_splits o ON o.id = g.root_id
         WHERE g.ledger_id = l.id AND (g.review = 'no' OR g.items_json <> o.items_json OR (g.model IS NULL AND g.items_json <> '[]')))
     ORDER BY l.at, l.id`,
    from,
    to,
    before,
  );

/** The new answer of a re-run: a row correcting the latest list (kept), to be checked again. False when a newer list came meanwhile. */
export async function resaveGoodsSplit(
  db: Db,
  w: Writer,
  s: { ledgerId: string; goods: string; items: readonly unknown[]; model: string | null; before: number },
): Promise<boolean> {
  const g = await db.getFirstAsync<{ id: string; created_at: number }>(
    'SELECT id, created_at FROM v_goods_splits WHERE ledger_id = ? ORDER BY created_at DESC, id DESC LIMIT 1',
    s.ledgerId,
  );
  if (g && g.created_at >= s.before) return false;
  await insert(db, 'goods_splits', {
    id: w.newId(),
    ledger_id: s.ledgerId,
    goods: s.goods,
    items_json: JSON.stringify(s.items),
    model: s.model,
    corrects_id: g?.id ?? null,
    device_name: w.deviceName,
    ...rowCols(w),
  });
  return true;
}

/** A Gemini list waiting for an admin (যাচাই), with the বাকি it describes. */
export interface SplitToReview {
  id: string;
  ledger_id: string;
  customer: string;
  /** For the WhatsApp message after ✅. */
  customer_id: string;
  amount_poisha: number;
  goods: string;
  items_json: string;
  said: string | null;
  /** When the বাকি was saved. */
  at: number;
}

/**
 * v22: Gemini lists no admin has reviewed yet, oldest first. Only lists with products, for a
 * বাকি that is still live (a বাকি deleted or fixed since drops out; a fix is split again).
 */
export const splitsToReview = (db: Db) =>
  db.getAllAsync<SplitToReview>(
    `SELECT g.id, g.ledger_id, c.name AS customer, c.id AS customer_id, l.amount_poisha, g.goods, g.items_json, v.transcript AS said, l.at
     FROM v_goods_splits g
     JOIN v_ledger l ON l.id = g.ledger_id
     JOIN customers c ON c.id = l.party_id
     LEFT JOIN voice_logs v ON v.id = l.voice_log_id
     WHERE g.review IS NULL AND g.items_json <> '[]'
     ORDER BY l.at, g.id`,
  );

/**
 * An admin's ✅ ('ok') or ❌ ('no') on a waiting list: a correction row with the same products.
 * False (nothing saved) when the list is no longer waiting, e.g. another admin reviewed it.
 */
export async function reviewGoodsSplit(db: Db, w: Writer, splitId: string, review: 'ok' | 'no'): Promise<boolean> {
  const g = await db.getFirstAsync<{ ledger_id: string; goods: string; items_json: string; model: string | null }>(
    'SELECT ledger_id, goods, items_json, model FROM v_goods_splits WHERE id = ? AND review IS NULL',
    splitId,
  );
  if (!g) return false;
  await insert(db, 'goods_splits', {
    id: w.newId(),
    ...g,
    review,
    corrects_id: splitId,
    device_name: w.deviceName,
    ...rowCols(w),
  });
  return true;
}

/**
 * দিনের বাকি যাচাই: every বাকি / জমা of customers in [from, to), with the customer's number and
 * the বাকি's latest Gemini list (any review). A cart বাকি carries its products.
 */
export const dayLedger = (db: Db, from: number, to: number) =>
  db.getAllAsync<DayLedgerRow>(
    `SELECT l.id, l.party_id, c.name, c.phone, l.kind, l.amount_poisha, l.note, l.at,
       (SELECT GROUP_CONCAT(name, ', ') FROM (
          SELECT COALESCE(s.note, CASE WHEN s.product_id = '${GOODS_PRODUCT_ID}' THEN 'নগদ বিক্রি' ELSE p.name END) AS name FROM v_sales s JOIN products p ON p.id = s.product_id
          WHERE l.basket_id IS NOT NULL AND s.basket_id = l.basket_id ORDER BY s.line_no)) AS products,
       (SELECT g.id FROM v_goods_splits g WHERE g.ledger_id = l.id ORDER BY g.created_at DESC, g.id DESC LIMIT 1) AS split_id,
       (SELECT g.items_json FROM v_goods_splits g WHERE g.ledger_id = l.id ORDER BY g.created_at DESC, g.id DESC LIMIT 1) AS items_json,
       (SELECT g.review FROM v_goods_splits g WHERE g.ledger_id = l.id ORDER BY g.created_at DESC, g.id DESC LIMIT 1) AS review,
       ${CLIP_SQL} AS audio_path
     FROM v_ledger l JOIN customers c ON c.id = l.party_id
     LEFT JOIN voice_logs v ON v.id = l.voice_log_id
     WHERE l.party_type = 'customer' AND l.kind IN ('baki', 'joma') AND l.at >= ? AND l.at < ?
     ORDER BY l.at, l.id`,
    from,
    to,
  );

/**
 * The shopkeeper checked a বাকি's goods: `items` = the products as they are now (Gemini's, maybe
 * edited) → review 'ok'; null = "লেখাই থাক" (the goods stay as said) → review 'no'. A new row
 * correcting the latest list; the first row when Gemini has not answered yet (it is then not sent).
 */
export async function setGoodsList(db: Db, w: Writer, ledgerId: string, items: readonly SplitItem[] | null): Promise<void> {
  const l = await db.getFirstAsync<{ note: string | null }>('SELECT note FROM v_ledger WHERE id = ?', ledgerId);
  if (!l) throw new Error(`ledger ${ledgerId} not found`);
  const g = await db.getFirstAsync<{ id: string; items_json: string; model: string | null }>(
    'SELECT id, items_json, model FROM v_goods_splits WHERE ledger_id = ? ORDER BY created_at DESC, id DESC LIMIT 1',
    ledgerId,
  );
  await insert(db, 'goods_splits', {
    id: w.newId(),
    ledger_id: ledgerId,
    goods: l.note?.trim() ?? '',
    items_json: items ? JSON.stringify(items) : (g?.items_json ?? '[]'),
    model: g?.model ?? null,
    review: items ? 'ok' : 'no',
    corrects_id: g?.id ?? null,
    device_name: w.deviceName,
    ...rowCols(w),
  });
  // the names as checked (maybe fixed) go to Gemini with every later clip (knownNames learned)
  if (items) await learnGoods(db, items.map((i) => i.product));
}

/** ✏️: the products an entry shows now (latest list, not rejected, not empty), or null. */
export async function listForFix(db: Db, key: string): Promise<{ id: string; goods: string; model: string | null; items: SplitItem[] } | null> {
  const g = await db.getFirstAsync<{ id: string; goods: string; items_json: string; model: string | null; review: string | null }>(
    'SELECT id, goods, items_json, model, review FROM v_goods_splits WHERE ledger_id = ? ORDER BY created_at DESC, id DESC LIMIT 1',
    key,
  );
  const items = g && g.review !== 'no' ? splitItems(g.items_json) : null;
  return g && items ? { id: g.id, goods: g.goods, model: g.model, items } : null;
}

/**
 * ✏️ হ্যাঁ on an entry with a product list (Dec 22, user asked): the entry fix as before, then
 * the products as edited. A list is a new goods_splits row, review 'ok' (no যাচাই, never sent to
 * Gemini again); when the entry got a new id (a correction), the list moves to it. `key` = the
 * entry's list key (a sale: its basket). Returns whether anything changed.
 */
export async function saveFixWithList(
  db: Db,
  w: Writer,
  s: StoredEntry,
  d: EntryDraft,
  list: { key: string; items: readonly SplitItem[] },
): Promise<boolean> {
  const before = await listForFix(db, list.key);
  const entryChanged = await saveEntryFix(db, w, s, d);
  let key = list.key;
  if (entryChanged) {
    const n = await db.getFirstAsync<{ key: string }>(
      `SELECT ${s.table === 'sales' ? 'COALESCE(basket_id, id)' : 'id'} AS key FROM ${s.table} WHERE corrects_id = ? ORDER BY created_at DESC, id DESC LIMIT 1`,
      s.id,
    );
    if (n) key = n.key;
  }
  if (!d.kind || !LIST_KINDS.has(d.kind)) return entryChanged;
  if (key === list.key && before && sameItems(before.items, list.items)) return entryChanged;
  await insert(db, 'goods_splits', {
    id: w.newId(),
    ledger_id: key,
    goods: before?.goods ?? d.note?.trim() ?? '',
    items_json: JSON.stringify(list.items.map((i) => ({ ...i, unitPrice: null, total: null }))),
    model: before?.model ?? null,
    review: 'ok',
    corrects_id: key === list.key ? (before?.id ?? null) : null,
    device_name: w.deviceName,
    ...rowCols(w),
  });
  await learnGoods(db, list.items.map((i) => i.product));
  return true;
}

const DAY_SENT = (date: string) => `day_sent:${date}`;

/** Ledger ids already in a WhatsApp message sent from this phone for that day (YYYY-MM-DD). */
export async function daySent(db: Db, date: string): Promise<Set<string>> {
  const r = await db.getFirstAsync<{ value: string | null }>('SELECT value FROM sync_meta WHERE key = ?', DAY_SENT(date));
  try {
    const v: unknown = r?.value ? JSON.parse(r.value) : [];
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export async function markDaySent(db: Db, date: string, ids: readonly string[]): Promise<void> {
  const all = [...new Set([...(await daySent(db, date)), ...ids])];
  await db.runAsync(
    'INSERT INTO sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    DAY_SENT(date),
    JSON.stringify(all),
  );
}

/** Learns the product names of every goods text saved so far (once, when learning started). */
export async function learnFromSaved(db: Db): Promise<void> {
  const rows = await db.getAllAsync<{ note: string }>(
    `SELECT note FROM v_ledger WHERE kind = 'baki' AND note IS NOT NULL
     UNION ALL SELECT note FROM v_sales WHERE note IS NOT NULL
     UNION ALL SELECT note FROM v_purchases WHERE note IS NOT NULL
     ORDER BY 1`,
  );
  await learnGoods(db, rows.flatMap((r) => goodsNames(r.note)));
}

const MERGE_NO = 'merge_no';

/** Pairs the user said "না" to (kept on this phone). */
export async function dismissedMerges(db: Db): Promise<Set<string>> {
  const r = await db.getFirstAsync<{ value: string | null }>('SELECT value FROM sync_meta WHERE key = ?', MERGE_NO);
  return new Set(r?.value ? (JSON.parse(r.value) as string[]) : []);
}

export async function dismissMerge(db: Db, key: string): Promise<void> {
  const keys = await dismissedMerges(db);
  keys.add(key);
  await db.runAsync(
    'INSERT INTO sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    MERGE_NO,
    JSON.stringify([...keys]),
  );
}

/**
 * "হ্যাঁ, একই": the duplicate is archived and points at the one kept (merged_into), its
 * name becomes an alias of it, its aliases move over, and its entries are re-pointed by
 * correction rows. No entry is deleted. Returns how many entries were re-pointed.
 */
export async function mergeRecords(db: Db, w: Writer, kind: MergeKind, keepId: string, dupId: string): Promise<number> {
  if (keepId === dupId) return 0;
  const table = kind === 'product' ? 'products' : 'customers';
  const aliases = kind === 'product' ? 'product_aliases' : 'customer_aliases';
  const fk = kind === 'product' ? 'product_id' : 'customer_id';
  let moved = 0;
  await db.withTransactionAsync(async () => {
    const dup = await db.getFirstAsync<{ name: string }>(`SELECT name FROM ${table} WHERE id = ?`, dupId);
    if (!dup) throw new Error(`${table} ${dupId} not found`);
    // updated_at moves forward even if this phone's clock is behind the row's last writer (LWW)
    const t = w.now();
    const later = 'MAX(?, updated_at + 1)';
    await db.runAsync(`UPDATE ${table} SET archived = 1, merged_into = ?, updated_at = ${later} WHERE id = ?`, keepId, t, dupId);
    await db.runAsync(`UPDATE ${table} SET merged_into = ?, updated_at = ${later} WHERE merged_into = ?`, keepId, t, dupId);
    await db.runAsync(`UPDATE ${aliases} SET ${fk} = ?, updated_at = ${later} WHERE ${fk} = ?`, keepId, t, dupId);
    const alias = dup.name.normalize('NFC').replace(/\s+/g, ' ').trim();
    const taken = await db.getFirstAsync<{ n: number }>(
      `SELECT (SELECT COUNT(*) FROM ${table} WHERE name = ? AND archived = 0) + (SELECT COUNT(*) FROM ${aliases} WHERE alias = ?) AS n`,
      alias,
      alias,
    );
    if (alias && !taken?.n) await insert(db, aliases, { id: w.newId(), alias, [fk]: keepId, ...rowCols(w) });
    moved = await repointInTx(db, w);
  });
  return moved;
}

/**
 * Entries still pointing at a merged product/customer get a correction to the kept one.
 * Runs after a merge and after every pull (another phone may have used the old one while
 * offline). Returns how many entries were re-pointed.
 */
export async function repointMerged(db: Db, w: Writer): Promise<number> {
  const any = await db.getFirstAsync<{ n: number }>(
    'SELECT (SELECT COUNT(*) FROM products WHERE merged_into IS NOT NULL) + (SELECT COUNT(*) FROM customers WHERE merged_into IS NOT NULL) AS n',
  );
  if (!any?.n) return 0;
  let n = 0;
  await db.withTransactionAsync(async () => {
    n = await repointInTx(db, w);
  });
  return n;
}

async function repointInTx(db: Db, w: Writer): Promise<number> {
  const target = async (table: 'products' | 'customers', id: string | null): Promise<string | null> => {
    let cur = id;
    for (let i = 0; cur && i < 20; i++) {
      const r = await db.getFirstAsync<{ m: string | null }>(`SELECT merged_into AS m FROM ${table} WHERE id = ?`, cur);
      if (!r?.m) return cur;
      cur = r.m;
    }
    return cur;
  };
  const mp = "(SELECT id FROM products WHERE merged_into IS NOT NULL)";
  const mc = "(SELECT id FROM customers WHERE merged_into IS NOT NULL)";
  const jobs: { table: EntryTable; sql: string; cols: { col: string; of: 'products' | 'customers' }[] }[] = [
    { table: 'sales', sql: `SELECT * FROM v_sales WHERE product_id IN ${mp} OR customer_id IN ${mc}`, cols: [{ col: 'product_id', of: 'products' }, { col: 'customer_id', of: 'customers' }] },
    { table: 'purchases', sql: `SELECT * FROM v_purchases WHERE product_id IN ${mp} OR party_id IN ${mc}`, cols: [{ col: 'product_id', of: 'products' }, { col: 'party_id', of: 'customers' }] },
    { table: 'ledger', sql: `SELECT * FROM v_ledger WHERE party_id IN ${mc}`, cols: [{ col: 'party_id', of: 'customers' }] },
  ];
  let n = 0;
  for (const job of jobs) {
    for (const r of await db.getAllAsync<Row & { id: string }>(job.sql)) {
      const changes: Row = {};
      for (const { col, of } of job.cols) {
        const to = await target(of, r[col] as string | null);
        if (to !== r[col]) changes[col] = to;
      }
      if (Object.keys(changes).length) {
        await correct(db, w, job.table, r.id, changes);
        n++;
      }
    }
  }
  return n;
}

// ── joining a shop that is already in the cloud (step 7) ────────

/**
 * First sync of this phone to an account whose cloud already has the shop: the cloud's shop
 * row wins over this phone's (whatever the clocks say), and this phone's own opening cash
 * entries (a Setup done offline before sign-in) are cancelled by voided corrections — kept in
 * history, not counted. Returns true if something of this phone's was replaced (for the
 * "দোকানের নাম ও ক্যাশ আগের ফোন থেকে নেওয়া হয়েছে" notice).
 */
export async function adoptCloudShop(db: Db, w: Writer, cloud: Record<string, unknown>): Promise<boolean> {
  let replaced = false;
  await db.withTransactionAsync(async () => {
    const local = await db.getFirstAsync<{ name: string }>('SELECT name FROM shop WHERE id = ?', SHOP_ID);
    const name = String(cloud.name ?? '');
    replaced = !!local && local.name !== name;
    await db.runAsync(
      `INSERT INTO shop (id, name, device_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, device_id = excluded.device_id,
         created_at = excluded.created_at, updated_at = excluded.updated_at`,
      SHOP_ID,
      name,
      String(cloud.device_id ?? ''),
      Number(cloud.created_at ?? 0),
      Number(cloud.updated_at ?? 0),
    );
    const mine = await db.getAllAsync<{ id: string }>(
      "SELECT id FROM v_day_close WHERE kind = 'opening' AND device_id = ?",
      w.deviceId,
    );
    for (const o of mine) await correct(db, w, 'day_close', o.id, {}, true);
    if (mine.length) replaced = true;
  });
  return replaced;
}

/** Setup on a phone that joined a shop: only this phone's name and role (devices row). */
export async function saveDeviceSetup(db: Db, w: Writer, deviceName: string, role: Role): Promise<void> {
  const t = w.now();
  await db.runAsync(
    `INSERT INTO devices (id, device_name, role, device_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET device_name = excluded.device_name, role = excluded.role, updated_at = excluded.updated_at`,
    w.deviceId,
    deviceName.trim(),
    role,
    w.deviceId,
    t,
    t,
  );
}
