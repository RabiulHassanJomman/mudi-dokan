/**
 * আজকের খাতা (History): every entry of a day — one row per sale basket or other entry —
 * with what a fix (correction row) changed, and undone (voided) entries struck through.
 * Pure TS: the repo gives every version of every row of the day; this keeps the latest.
 */
import { clock12, dayLabel, formatQty, formatTaka, toBnDigits } from '../lib/bn';
import type { Unit } from '../parser/types';
import { adjustLine } from './adjust';
import { settleDay } from './cash';
import { FIX_KIND, dayFixLine, fixTargetOf, isDayFixTarget } from './dayFix';
import type { SplitState } from './goodsSplit';
import { recentLine, type RecentEntry, type RecentKind } from './recent';

export type EntryTable = 'sales' | 'ledger' | 'expenses' | 'owner_withdrawals' | 'purchases' | 'adjustments' | 'total_fixes';

/** One row of one entry table (any version), as repo.historyRows gives it. */
export interface RawEntry {
  table: EntryTable;
  id: string;
  corrects_id: string | null;
  voided: number;
  /** When it happened (a correction keeps its original's time). */
  at: number;
  created_at: number;
  /** ledger: 'baki' | 'joma'; adjustments: the target, 'cash' | 'sales'; total_fixes: 'sales' | 'baki' | 'joma' | 'expense'. */
  kind: string | null;
  basket_id: string | null;
  line_no: number | null;
  /** ledger: the credit sale it belongs to. */
  sale_id: string | null;
  /** Product, customer (ledger), item (খরচ) or who took cash. */
  title: string;
  quantity: number | null;
  unit: Unit | null;
  amount_poisha: number;
  credit: number;
  /** Sale customer. */
  customer: string | null;
  audio_path: string | null;
  /** adjustments: the total before (amount_poisha = the difference). */
  from_poisha?: number | null;
  /** ledger: a বাকি's goods as said ("২ কেজি আটা, ৫ কেজি চাল"); খরচ: "সঞ্চয় থেকে" when paid from it. */
  note?: string | null;
  /** ledger: Gemini's products for a বাকি, once an admin approved them (v22). */
  items_json?: string | null;
  /** বাকি: the latest Gemini list's state, for the ring (domain/goodsSplit). */
  split_state?: SplitState;
  /** ledger and credit sales: what the customer still owed right after it (repo.leftAfterEntries). */
  left_poisha?: number | null;
  /** The phone that wrote this version (a voided one = the phone that cancelled). */
  device_id: string;
}

/** Who cancelled an entry and when (the voided correction's phone and time). */
export interface VoidedBy {
  deviceId: string;
  at: number;
}

export interface HistoryItem extends RecentEntry {
  table: EntryTable;
  /** Undone ("ভুল হয়েছে" / ✏️ বাতিল): shown struck through, not in totals. */
  voided: boolean;
  /** Changed by a correction (blue border). */
  fixed: boolean;
  /** The first version's values, when a fix changed them. */
  oldQuantity: number | null;
  oldAmountPoisha: number | null;
  /** Set on a cancelled entry: which phone cancelled it, and when. */
  voidedBy: VoidedBy | null;
}

const byOf = (r: RawEntry): VoidedBy | null => (r.voided ? { deviceId: r.device_id, at: r.created_at } : null);

/** "বাতিল: মো: ইকবাল (TECNO CM6) | রাত ১০:২৬" ("| আজ সকাল ৯:৩১" when cancelled on a later day) — this phone is "এই ফোন", one no longer known "অন্য ফোন". */
export function voidedByText(
  by: VoidedBy | null,
  phones: ReadonlyMap<string, { name: string; model: string | null }>,
  myDeviceId: string | null,
  /** The entry's own time: a cancel on another day also names its day ("আজ সকাল ৯:৩১"). */
  entryAt: number | null = null,
): string {
  if (!by) return 'বাতিল করা';
  const p = phones.get(by.deviceId);
  const who = by.deviceId === myDeviceId ? 'এই ফোন' : p ? (p.model ? `${p.name} (${p.model})` : p.name) : 'অন্য ফোন';
  const sameDay = entryAt === null || new Date(entryAt).toDateString() === new Date(by.at).toDateString();
  return `বাতিল: ${who} | ${sameDay ? '' : `${dayLabel(by.at)} `}${clock12(by.at)}`;
}

/** Latest version of each entry, with its first version. */
function chains(rows: readonly RawEntry[]): { latest: RawEntry; root: RawEntry }[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const corrected = new Set(rows.map((r) => r.corrects_id).filter((x): x is string => !!x));
  return rows
    .filter((r) => !corrected.has(r.id))
    .map((latest) => {
      let root = latest;
      const seen = new Set<string>();
      while (root.corrects_id && byId.has(root.corrects_id) && !seen.has(root.id)) {
        seen.add(root.id);
        root = byId.get(root.corrects_id)!;
      }
      return { latest, root };
    });
}

const KIND_OF: Record<Exclude<EntryTable, 'sales' | 'ledger' | 'adjustments' | 'total_fixes'>, RecentKind> = {
  expenses: 'expense',
  owner_withdrawals: 'owner_withdrawal',
  purchases: 'purchase',
};

/** Newest first. A credit sale's own baki row is shown with the sale, not on its own. */
export function buildHistory(rows: readonly RawEntry[]): HistoryItem[] {
  const out: HistoryItem[] = [];
  const tables = new Map<EntryTable, RawEntry[]>();
  for (const r of rows) tables.set(r.table, [...(tables.get(r.table) ?? []), r]);

  // sale baskets
  const baskets = new Map<string, { latest: RawEntry; root: RawEntry }[]>();
  for (const c of chains(tables.get('sales') ?? [])) {
    const key = c.latest.basket_id ?? c.root.id;
    baskets.set(key, [...(baskets.get(key) ?? []), c]);
  }
  for (const [id, lines] of baskets) {
    lines.sort((a, b) => (a.latest.line_no ?? 0) - (b.latest.line_no ?? 0));
    const live = lines.filter((l) => !l.latest.voided);
    const shown = live.length ? live : lines;
    const one = shown.length === 1 ? shown[0]! : null;
    const amount = live.reduce((s, l) => s + l.latest.amount_poisha, 0);
    const oldAmount = lines.reduce((s, l) => s + l.root.amount_poisha, 0);
    const fixed = lines.some((l) => l.latest.id !== l.root.id);
    const first = lines[0]!.latest;
    out.push({
      table: 'sales',
      kind: 'sale',
      id,
      title: shown.map((l) => l.latest.title).join(', '),
      lines: shown.length,
      quantity: one ? one.latest.quantity : null,
      unit: one ? one.latest.unit : null,
      amount_poisha: live.length ? amount : oldAmount,
      credit: shown.some((l) => l.latest.credit) ? 1 : 0,
      customer: shown.find((l) => l.latest.customer)?.latest.customer ?? null,
      audio_path: lines.find((l) => l.latest.audio_path)?.latest.audio_path ?? null,
      items_json: lines.find((l) => l.latest.items_json)?.latest.items_json ?? null,
      split_state: lines.find((l) => l.latest.split_state)?.latest.split_state ?? null,
      created_at: first.at,
      left_poisha: live.find((l) => l.latest.left_poisha != null)?.latest.left_poisha ?? null,
      voided: !live.length,
      fixed: fixed && live.length > 0,
      oldQuantity: one && one.root.quantity !== one.latest.quantity ? one.root.quantity : null,
      oldAmountPoisha: fixed && live.length && oldAmount !== amount ? oldAmount : null,
      voidedBy: live.length
        ? null
        : lines.map((l) => byOf(l.latest)).reduce<VoidedBy | null>((a, b) => (b && (!a || b.at > a.at) ? b : a), null),
    });
  }

  for (const table of ['ledger', 'expenses', 'owner_withdrawals', 'purchases'] as const) {
    for (const { latest, root } of chains(tables.get(table) ?? [])) {
      if (table === 'ledger' && (latest.basket_id || latest.sale_id)) continue;
      const kind: RecentKind = table === 'ledger' ? (latest.kind === 'joma' ? 'joma' : 'baki') : KIND_OF[table];
      const fixed = latest.id !== root.id && !latest.voided;
      out.push({
        table,
        kind,
        id: latest.id,
        title: latest.title,
        lines: 0,
        quantity: latest.quantity,
        unit: latest.unit,
        amount_poisha: latest.amount_poisha,
        credit: 0,
        customer: null,
        audio_path: latest.audio_path,
        created_at: latest.at,
        note: table !== 'owner_withdrawals' ? (latest.note ?? null) : null,
        items_json: table === 'owner_withdrawals' ? null : (latest.items_json ?? null),
        split_state: table === 'owner_withdrawals' ? null : (latest.split_state ?? null),
        left_poisha: latest.voided ? null : (latest.left_poisha ?? null),
        voided: !!latest.voided,
        fixed,
        oldQuantity: fixed && root.quantity !== latest.quantity ? root.quantity : null,
        oldAmountPoisha: fixed && root.amount_poisha !== latest.amount_poisha ? root.amount_poisha : null,
        voidedBy: byOf(latest),
      });
    }
  }
  // হাতে ক্যাশ / আজ বিক্রি set by hand: one row each, from → to; মুছুন voids it
  for (const { latest } of chains(tables.get('adjustments') ?? [])) {
    out.push({
      table: 'adjustments',
      kind: latest.kind === 'sales' ? 'sales_adjust' : 'cash_adjust',
      id: latest.id,
      title: latest.title,
      lines: 0,
      quantity: null,
      unit: null,
      amount_poisha: latest.amount_poisha,
      credit: 0,
      customer: null,
      audio_path: null,
      created_at: latest.at,
      from_poisha: latest.from_poisha ?? 0,
      voided: !!latest.voided,
      fixed: false,
      oldQuantity: null,
      oldAmountPoisha: null,
      voidedBy: byOf(latest),
    });
  }
  // a day's total set by hand (খাতা › মোট হিসাব ঠিক করুন): one row each, from → to; মুছুন voids it
  for (const { latest } of chains(tables.get('total_fixes') ?? [])) {
    // a target a newer phone added is left out
    if (!isDayFixTarget(latest.kind)) continue;
    out.push({
      table: 'total_fixes',
      kind: FIX_KIND[latest.kind],
      id: latest.id,
      title: latest.title,
      lines: 0,
      quantity: null,
      unit: null,
      amount_poisha: latest.amount_poisha,
      credit: 0,
      customer: null,
      audio_path: null,
      created_at: latest.at,
      from_poisha: latest.from_poisha ?? 0,
      voided: !!latest.voided,
      fixed: false,
      oldQuantity: null,
      oldAmountPoisha: null,
      voidedBy: byOf(latest),
    });
  }
  return out.sort((a, b) => b.created_at - a.created_at || a.id.localeCompare(b.id));
}

/** A row's part of the day's sales: a sale's amount, a sales adjustment's or fix's difference. */
export const salesPart = (i: HistoryItem): number => (i.kind === 'sale' || i.kind === 'sales_adjust' || i.kind === 'sales_fix' ? i.amount_poisha : 0);

/** A জমা's part of the day's জমা: a জমা's amount, a জমা fix's difference. */
export const jomaPart = (i: HistoryItem): number => (i.kind === 'joma' || i.kind === 'joma_fix' ? i.amount_poisha : 0);

// ── filters (সব / বিক্রি / বাকি / খরচ) ─────────────────────────

export type HistoryFilter = 'all' | 'sale' | 'baki' | 'expense';

export const HISTORY_FILTERS: readonly { key: HistoryFilter; label: string }[] = [
  { key: 'all', label: 'সব' },
  { key: 'sale', label: 'বিক্রি' },
  { key: 'baki', label: 'বাকি' },
  { key: 'expense', label: 'খরচ' },
];

/** বিক্রি = sales, আজ বিক্রি set by hand and জমা (it counts in বিক্রি); বাকি = বাকি, জমা and credit sales; খরচ = খরচ, মালিক নিল and মাল কেনা (cash out). */
export function matchesFilter(i: HistoryItem, f: HistoryFilter): boolean {
  switch (f) {
    case 'all':
      return true;
    case 'sale':
      return i.kind === 'sale' || i.kind === 'sales_adjust' || i.kind === 'joma' || i.kind === 'sales_fix' || i.kind === 'joma_fix';
    case 'baki':
      return i.kind === 'baki' || i.kind === 'joma' || (i.kind === 'sale' && !!i.credit) || i.kind === 'baki_fix' || i.kind === 'joma_fix';
    case 'expense':
      return i.kind === 'expense' || i.kind === 'owner_withdrawal' || i.kind === 'purchase' || i.kind === 'expense_fix';
  }
}

// ── one row on screen ──────────────────────────────────────────

export interface HistoryLine {
  title: string;
  detail: string;
  /** A fix: the old value (struck through) and the new one: "~~৩ কেজি~~ → ১ কেজি". */
  old: string | null;
  now: string | null;
  badge: string | null;
  words: string;
}

export function historyLine(i: HistoryItem): HistoryLine {
  const base = recentLine(i);
  let old: string | null = null;
  let now: string | null = null;
  if (i.kind === 'cash_adjust' || i.kind === 'sales_adjust') {
    if (i.voided) return { ...base, old: null, now: null, badge: 'বাতিল', words: `বাতিল করা: ${base.words}` };
    const l = adjustLine(i.kind === 'cash_adjust' ? 'cash' : 'sales', i.from_poisha ?? 0, i.amount_poisha);
    return { ...base, old: l.old, now: l.now };
  }
  const fixTarget = fixTargetOf(i.kind);
  if (fixTarget) {
    if (i.voided) return { ...base, old: null, now: null, badge: 'বাতিল', words: `বাতিল করা: ${base.words}` };
    const l = dayFixLine(fixTarget, i.from_poisha ?? 0, i.amount_poisha);
    return { ...base, old: l.old, now: l.now };
  }
  if (i.fixed && i.oldQuantity !== null && i.quantity !== null && i.unit) {
    old = formatQty(i.oldQuantity, i.unit);
    now = formatQty(i.quantity, i.unit);
  } else if (i.fixed && i.oldAmountPoisha !== null) {
    old = formatTaka(i.oldAmountPoisha);
    now = formatTaka(i.amount_poisha);
  }
  if (i.voided) return { ...base, old: null, now: null, badge: 'বাতিল', words: `বাতিল করা: ${base.words}` };
  const was = old ? ` আগে ছিল ${old.replace('৳ ', '')}${old.startsWith('৳') ? ' টাকা' : ''}।` : i.fixed ? ' ঠিক করা হয়েছে।' : '';
  return { ...base, old, now, words: base.words + was };
}

/** 🔊 on the History screen. `title`: "আজকের খাতা", "১১ নভে-এর খাতা". */
/** The day at a glance (খাতা summary card): cancelled entries left out. */
export interface DaySummary {
  /** নগদ + বাকিতে বিক্রি, with আজ বিক্রি set by hand, + জমা (cash.settleDay). */
  salesPoisha: number;
  /** বাকি given: baki entries + credit sales; জমা never takes anything off. */
  bakiPoisha: number;
  jomaPoisha: number;
  /** খরচ + মালিক নিল + মাল কেনা (the খরচ filter). */
  outPoisha: number;
}

export function daySummary(items: readonly HistoryItem[]): DaySummary {
  const s: DaySummary = { salesPoisha: 0, bakiPoisha: 0, jomaPoisha: 0, outPoisha: 0 };
  for (const i of items) {
    if (i.voided) continue;
    s.salesPoisha += salesPart(i);
    s.jomaPoisha += jomaPart(i);
    if (i.kind === 'sale' && i.credit) s.bakiPoisha += i.amount_poisha;
    // a fix's amount is its difference (to − from)
    if (i.kind === 'baki' || i.kind === 'baki_fix') s.bakiPoisha += i.amount_poisha;
    if (i.kind === 'expense' || i.kind === 'owner_withdrawal' || i.kind === 'purchase' || i.kind === 'expense_fix') s.outPoisha += i.amount_poisha;
  }
  const t = settleDay(s.salesPoisha, s.bakiPoisha, s.jomaPoisha);
  s.salesPoisha = t.sales;
  s.bakiPoisha = t.baki;
  return s;
}

const taka = (p: number) => `${toBnDigits(Math.round(p / 100))} টাকা`;

export const daySummaryWords = (s: DaySummary): string =>
  `বিক্রি ${taka(s.salesPoisha)}। বাকি দিল ${taka(s.bakiPoisha)}। জমা পেল ${taka(s.jomaPoisha)}। খরচ ${taka(s.outPoisha)}।`;

export function historyWords(items: readonly HistoryItem[], title: string): string {
  const live = items.filter((i) => !i.voided);
  if (!live.length) return `${title}। কোনো লেখা নেই।`;
  const fixed = live.filter((i) => i.fixed).length;
  return (
    `${title}। ${toBnDigits(live.length)}টি লেখা। ${daySummaryWords(daySummary(live))}` +
    (fixed ? ` ${toBnDigits(fixed)}টি ঠিক করা হয়েছে।` : '') +
    ' শুনতে প্লে চাপুন, ঠিক করতে কলম চাপুন।'
  );
}
