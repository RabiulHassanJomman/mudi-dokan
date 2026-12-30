/** Home "শেষ entry" list: every entry type, one line each, and what tapping it says. Pure TS. */
import { formatQty, spokenQty, toBnDigits } from '../lib/bn';
import type { Unit } from '../parser/types';
import { adjustLine } from './adjust';
import { splitItems, splitLine, splitWords, type SplitState } from './goodsSplit';
import { dayFixLine, fixTargetOf, type DayFixKind } from './dayFix';

/** cash_adjust / sales_adjust: হাতে ক্যাশ / আজ বিক্রি set by hand (domain/adjust); only in খাতা and the sales screen. */
export type RecentKind = 'sale' | 'baki' | 'joma' | 'expense' | 'owner_withdrawal' | 'purchase' | 'cash_adjust' | 'sales_adjust' | DayFixKind;

const FIXABLE: readonly RecentKind[] = ['sale', 'baki', 'joma', 'expense', 'owner_withdrawal', 'purchase'];
/** ✏️ on a row (as in আজকের খাতা): every entry but the totals set by hand (set those again, or মুছুন). */
export function canFixRecent(kind: RecentKind): boolean {
  return FIXABLE.includes(kind);
}

/** One row of repo.recentEntries: a sale basket or one other entry. */
export interface RecentEntry {
  kind: RecentKind;
  id: string;
  /** Products ("চাল, ডাল"), the customer (বাকি/জমা), the item (খরচ) or who took cash. */
  title: string;
  /** Sale lines; 0 for other entries. */
  lines: number;
  /** One-line sale or purchase. */
  quantity: number | null;
  unit: Unit | null;
  amount_poisha: number;
  credit: number;
  /** Sale customer (cash or credit). */
  customer: string | null;
  audio_path: string | null;
  created_at: number;
  /** cash_adjust / sales_adjust: the total before; amount_poisha is then the difference (to − from). */
  from_poisha?: number | null;
  /** বাকি: the goods as said ("২ কেজি আটা, ৫ কেজি চাল"); null when none were said. */
  note?: string | null;
  /** বাকি: Gemini's products, once an admin approved them (v22); shown instead of note. */
  items_json?: string | null;
  /** বাকি: the latest Gemini list's state, for the ring (domain/goodsSplit). */
  split_state?: SplitState;
  /** বাকি / জমা / credit sale: what the customer still owed right after it (repo.leftAfterEntries); < 0 = paid ahead. */
  left_poisha?: number | null;
}

export interface RecentLine {
  title: string;
  detail: string;
  /** Small coloured word on the right, under the amount. */
  badge: string | null;
  /** What TTS says when the row is tapped. */
  words: string;
}

const taka = (p: number) => `${toBnDigits(Math.round(p) / 100)} টাকা`;

export function recentLine(e: RecentEntry): RecentLine {
  const qty = e.quantity !== null && e.unit ? formatQty(e.quantity, e.unit) : '';
  const sayQty = e.quantity !== null && e.unit ? spokenQty(e.quantity, e.unit) : '';
  const money = taka(e.amount_poisha);
  // Gemini's products: a বাকি's, and (Dec 18) a spoken নগদ বিক্রি, মাল কেনা or খরচ's, one per line
  const items = e.kind === 'baki' || e.kind === 'sale' || e.kind === 'purchase' || e.kind === 'expense' ? splitItems(e.items_json ?? null) : null;
  switch (e.kind) {
    case 'sale': {
      if (items) {
        const who = e.customer ? `, ${e.customer}${e.credit ? ', বাকিতে' : ''}` : '';
        return {
          title: e.customer ? `নগদ বিক্রি | ${e.customer}` : 'নগদ বিক্রি',
          detail: items.map(splitLine).join('\n'),
          badge: e.credit ? 'বাকি' : null,
          words: `বিক্রি: ${splitWords(items)}${who}, ${money}।`,
        };
      }
      const one = e.lines === 1;
      const who = e.customer ? `, ${e.customer}${e.credit ? ', বাকিতে' : ''}` : '';
      return {
        title: e.customer ? `${e.title} | ${e.customer}` : e.title,
        // one line without a quantity = a নগদ sale said as goods and a total
        detail: one ? qty || (e.title === 'নগদ বিক্রি' ? '' : 'নগদ বিক্রি') : `${toBnDigits(e.lines)}টি জিনিস`,
        badge: e.credit ? 'বাকি' : null,
        words: `বিক্রি: ${e.title}${one && sayQty ? ` ${sayQty}` : ''}${who}, ${money}।`,
      };
    }
    case 'baki': {
      // approved products: one per line, under the name
      if (items) return { title: e.title, detail: items.map(splitLine).join('\n'), badge: 'বাকি', words: `${e.title} বাকি ${money}: ${splitWords(items)}।` };
      // the goods under the name (shown on home and in খাতা), read after the amount
      return e.note
        ? { title: e.title, detail: e.note, badge: 'বাকি', words: `${e.title} বাকি ${money}: ${e.note}।` }
        : { title: e.title, detail: 'বাকি', badge: 'বাকি', words: `${e.title} বাকি ${money}।` };
    }
    case 'joma':
      return { title: e.title, detail: 'জমা দিল', badge: 'জমা', words: `${e.title} জমা দিল ${money}।` };
    case 'expense':
      // note = "সঞ্চয় থেকে" when it was paid from সঞ্চয় (repo)
      if (items) return { title: e.title, detail: [...items.map(splitLine), ...(e.note ? [e.note] : [])].join('\n'), badge: 'খরচ', words: `খরচ: ${splitWords(items)}, ${money}${e.note ? `, ${e.note}` : ''}।` };
      return { title: e.title, detail: e.note ? `খরচ | ${e.note}` : 'খরচ', badge: 'খরচ', words: `খরচ: ${e.title}, ${money}${e.note ? `, ${e.note}` : ''}।` };
    case 'owner_withdrawal':
      return { title: e.title, detail: 'মালিক নিল', badge: 'মালিক নিল', words: `${e.title} নিল ${money}।` };
    case 'purchase': {
      // note = "সঞ্চয় থেকে", as for a খরচ
      const from = e.note ? `, ${e.note}` : '';
      if (items) return { title: 'মাল কেনা', detail: [...items.map(splitLine), ...(e.note ? [e.note] : [])].join('\n'), badge: 'কেনা', words: `কেনা: ${splitWords(items)}, ${money}${from}।` };
      return {
        title: e.title,
        detail: ['কেনা', qty, e.note].filter(Boolean).join(' | '),
        badge: 'কেনা',
        words: `কেনা: ${e.title}${sayQty ? ` ${sayQty}` : ''}, ${money}${from}।`,
      };
    }
    case 'cash_adjust':
    case 'sales_adjust': {
      const l = adjustLine(e.kind === 'cash_adjust' ? 'cash' : 'sales', e.from_poisha ?? 0, e.amount_poisha);
      return { title: l.title, detail: `${l.old} → ${l.now}`, badge: 'ঠিক করা', words: l.words };
    }
    // a day's total set by hand (খাতা › মোট হিসাব ঠিক করুন)
    case 'sales_fix':
    case 'baki_fix':
    case 'joma_fix':
    case 'expense_fix': {
      const l = dayFixLine(fixTargetOf(e.kind)!, e.from_poisha ?? 0, e.amount_poisha);
      return { title: l.title, detail: `${l.old} → ${l.now}`, badge: 'ঠিক করা', words: l.words };
    }
  }
}
