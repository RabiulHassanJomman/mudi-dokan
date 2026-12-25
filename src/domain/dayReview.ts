/**
 * দিনের বাকি যাচাই (Dec 18): before closing, the shopkeeper goes through each customer who took
 * বাকি or paid জমা that day: checks (✅ / ✏️) Gemini's product list for each বাকি, sees the
 * WhatsApp message, sends it. Pure TS.
 */
import { clock12, formatNumber, parseTakaInput, toBnDigits, UNIT_BN } from '../lib/bn';
import type { Unit } from '../parser/types';
import type { SplitItem } from '../gemini/split';
import { splitItems, splitLine } from './goodsSplit';
import { quantityStep } from './units';

/** One বাকি / জমা of the day, with its customer and Gemini's latest list (if any). */
export interface DayLedgerRow {
  id: string;
  party_id: string;
  name: string;
  phone: string | null;
  kind: 'baki' | 'joma';
  amount_poisha: number;
  note: string | null;
  /** A বাকি sale from the cart (মাল বেছে): its products, already known; null otherwise. */
  products: string | null;
  at: number;
  split_id: string | null;
  items_json: string | null;
  /** null = not checked yet; 'ok' = the list is right; 'no' = keep the goods as said. */
  review: 'ok' | 'no' | null;
  /** The clip it was said in (repo CLIP_SQL: a file here, 'drive:<id>', or null = none / expired). */
  audio_path: string | null;
}

export interface DayCustomer {
  id: string;
  name: string;
  phone: string | null;
  entries: DayLedgerRow[];
}

/** By customer, in the order they first came that day; each customer's entries by time. */
export function dayCustomers(rows: readonly DayLedgerRow[]): DayCustomer[] {
  const by = new Map<string, DayCustomer>();
  for (const r of [...rows].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id))) {
    const c = by.get(r.party_id) ?? { id: r.party_id, name: r.name, phone: r.phone, entries: [] };
    c.entries.push(r);
    by.set(r.party_id, c);
  }
  return [...by.values()];
}

/** A বাকি with goods whose list nobody has checked yet. */
export const needsCheck = (r: DayLedgerRow): boolean => r.kind === 'baki' && !r.products && !!r.note?.trim() && r.review === null;

/** How many of the customer's বাকি still need a check. */
export const toCheck = (c: DayCustomer): number => c.entries.filter(needsCheck).length;

/** Gemini's products for the row, or null (none yet, Gemini found none, or "লেখাই থাক"). */
export const rowItems = (r: DayLedgerRow): SplitItem[] | null => (r.review === 'no' ? null : splitItems(r.items_json));

/** Every entry of the customer was in the message already sent. */
export const allSent = (c: DayCustomer, sent: ReadonlySet<string>): boolean => c.entries.every((e) => sent.has(e.id));

/** "বাকি · সকাল ১০:৩৫ · ১৮০ টাকা" + what it was for (checked products, else the goods as said). */
function entryBlock(r: DayLedgerRow): string[] {
  const head = `${r.kind === 'baki' ? 'বাকি' : 'জমা'} · ${clock12(r.at)} · ${formatNumber(r.amount_poisha / 100)} টাকা`;
  if (r.kind !== 'baki') return [head];
  const items = r.review === 'ok' ? splitItems(r.items_json) : null;
  if (items) return [head, ...items.map((i) => `• ${splitLine(i)}`)];
  if (r.products) return [head, `• ${r.products}`];
  return r.note?.trim() ? [head, `• ${r.note.trim()}`] : [head];
}

function balanceLine(balancePoisha: number): string {
  if (balancePoisha > 0) return `*সব মিলিয়ে এখন মোট বাকি আছে: ${formatNumber(balancePoisha / 100)} টাকা*`;
  if (balancePoisha < 0) return `*এখন কোনো বাকি নেই, অগ্রিম আছে: ${formatNumber(-balancePoisha / 100)} টাকা*`;
  return '*এখন কোনো বাকি নেই*';
}

/** "আজকের মোট বাকি নেওয়া: ২৫০ টাকা", and the জমা the same way; a kind with no entry that day has no line. */
function dayTotals(entries: readonly DayLedgerRow[], day: string): string[] {
  const line = (kind: DayLedgerRow['kind'], words: string) => {
    const of = entries.filter((e) => e.kind === kind);
    return of.length ? [`*${day} ${words}: ${formatNumber(of.reduce((sum, e) => sum + e.amount_poisha, 0) / 100)} টাকা*`] : [];
  };
  return [...line('baki', 'মোট বাকি নেওয়া'), ...line('joma', 'মোট জমা দেওয়া')];
}

/** The message as WhatsApp will show it: without the *…* that makes a line bold there. */
export const messagePreview = (text: string): string => text.replace(/^\*(.*)\*$/gm, '$1');

/**
 * The day's WhatsApp message for one customer (no name: WhatsApp shows who it's for).
 * `day` = "আজকের" or "১৭ ডিসে এর". A blank line before, between and after the entries, then the
 * day's own বাকি / জমা and all that is owed now, each on a bold line of its own (Dec 25).
 */
export function dayText(entries: readonly DayLedgerRow[], balancePoisha: number, day: string, shopName?: string | null): string {
  const shop = shopName?.trim();
  const blocks = [...entries].sort((a, b) => a.at - b.at).map((e) => entryBlock(e).join('\n'));
  return [`${shop ? `${shop} থেকে` : 'দোকান থেকে'} বলছি। ${day} হিসাব:`, ...blocks, dayTotals(entries, day).join('\n'), balanceLine(balancePoisha), 'ধন্যবাদ।'].filter(Boolean).join('\n\n');
}

/** ✏️ boxes for one product, as typed. */
export interface ItemInput {
  product: string;
  quantity: string;
  unit: Unit | null;
  /** Taka for this product; empty / absent = none said. */
  price?: string;
}

export function itemToInput(i: SplitItem): ItemInput {
  return {
    product: i.product,
    quantity: i.quantity === null ? '' : formatNumber(i.quantity, 2).replace(/,/g, ''),
    unit: i.unit,
    ...(i.price ? { price: formatNumber(i.price, 2).replace(/,/g, '') } : {}),
  };
}

/**
 * The boxes → a product, or why not: 'name' (no name), 'quantity' / 'price' (not a number).
 * Empty quantity or price = not said.
 */
export function inputToItem(v: ItemInput): SplitItem | 'name' | 'quantity' | 'price' {
  const product = v.product.trim().replace(/\s+/g, ' ');
  if (!product) return 'name';
  const qText = v.quantity.trim();
  const quantity = qText ? parseTakaInput(qText) : null;
  if (qText && (quantity === null || quantity <= 0)) return 'quantity';
  const quantityN = quantity === null ? null : quantity / 100;
  const pText = v.price?.trim() ?? '';
  const price = pText ? parseTakaInput(pText) : null;
  if (pText && (price === null || price <= 0)) return 'price';
  return { product, quantity: quantityN, unit: quantityN === null ? null : v.unit, unitPrice: null, total: null, ...(price ? { price: price / 100 } : {}) };
}

/** − / + beside the quantity: one step of its unit (1 when none is chosen); − never goes to 0 or below. */
export function stepInput(v: ItemInput, dir: 1 | -1): ItemInput {
  const step = v.unit ? quantityStep(v.unit) : 1;
  const now = (parseTakaInput(v.quantity) ?? 0) / 100;
  const next = now + dir * step;
  return next <= 0 ? v : { ...v, quantity: formatNumber(next, 2).replace(/,/g, '') };
}

const INPUT_PROBLEM = { name: 'নাম নেই', quantity: 'পরিমাণ ঠিক করুন', price: 'দাম ঠিক করুন' } as const;

/** One product as a closed line: name, "১.৫ কেজি", "৳ ২৪০" (— = no price), and what is wrong with it, if anything. */
export function inputLine(v: ItemInput): { title: string; detail: string; price: string; problem: string | null } {
  const item = inputToItem(v);
  const quantity = v.quantity.trim();
  const price = v.price?.trim();
  return {
    title: v.product.trim() || 'নতুন জিনিস',
    detail: quantity ? [toBnDigits(quantity), v.unit && UNIT_BN[v.unit]].filter(Boolean).join(' ') : '',
    price: price ? `৳ ${toBnDigits(price)}` : '—',
    problem: typeof item === 'string' ? INPUT_PROBLEM[item] : null,
  };
}

/** For the unit chips. */
export const UNIT_CHOICES: readonly { unit: Unit; label: string }[] = (
  ['kg', 'g', 'litre', 'ml', 'piece', 'packet', 'dozen', 'hali', 'bosta'] as const
).map((unit) => ({ unit, label: UNIT_BN[unit] }));

/** The unit chips with the selected one first, so it is seen without scrolling (Dec 22). */
export const unitChoicesFor = (selected: Unit | null) =>
  [...UNIT_CHOICES].sort((a, b) => Number(b.unit === selected) - Number(a.unit === selected));
