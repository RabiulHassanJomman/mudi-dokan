/**
 * বাকির মেসেজ (WhatsApp): who to remind, the Bangla message, and the WhatsApp link.
 * The app only opens WhatsApp with the text ready; the shopkeeper taps Send. Pure TS.
 */
import { formatNumber } from '../lib/bn';
import { parseBdPhone } from './customerImport';

export interface ReminderParty {
  id: string;
  name: string;
  phone: string | null;
  balance_poisha: number;
}

export interface ReminderList<T extends ReminderParty> {
  /** Owe money and have a good BD mobile number, most owed first (input order kept). */
  ready: T[];
  /** Owe money but no number, or a number that isn't a BD mobile. */
  noPhone: T[];
}

/** Only customers who owe (balance > 0); split by whether WhatsApp can be opened for them. */
export function reminderList<T extends ReminderParty>(all: readonly T[]): ReminderList<T> {
  const ready: T[] = [];
  const noPhone: T[] = [];
  for (const c of all) {
    if (c.balance_poisha <= 0) continue;
    (c.phone && parseBdPhone(c.phone) ? ready : noPhone).push(c);
  }
  return { ready, noPhone };
}

/** "01711223344" → "8801711223344" (WhatsApp wants the country code, no +); bad → null. */
export function waNumber(phone: string): string | null {
  const local = parseBdPhone(phone);
  return local ? `88${local}` : null;
}

/** The message the customer gets (no name: WhatsApp already shows who it's for). Taka in Bangla digits. */
export function reminderText(balancePoisha: number, shopName?: string | null): string {
  const shop = shopName?.trim();
  return (
    `${shop ? `${shop} থেকে` : 'দোকান থেকে'} বলছি। ` +
    `আপনার বাকি আছে ${formatNumber(balancePoisha / 100)} টাকা। ` +
    'সুবিধামতো পরিশোধ করার অনুরোধ রইল। ধন্যবাদ।'
  );
}

/**
 * Links that open WhatsApp at this number with the text typed in: the app's own scheme first
 * (WhatsApp or WhatsApp Business), wa.me if that fails. null when the number isn't usable.
 */
export function whatsappLinks(phone: string, text: string): [string, string] | null {
  const n = waNumber(phone);
  if (!n) return null;
  const t = encodeURIComponent(text);
  return [`whatsapp://send?phone=${n}&text=${t}`, `https://wa.me/${n}?text=${t}`];
}

/** What left after this entry: "মোট বাকি …" / "এখন কোনো বাকি নেই" / "অগ্রিম আছে …". */
function balanceLine(balancePoisha: number): string {
  if (balancePoisha > 0) return `মোট বাকি ${formatNumber(balancePoisha / 100)} টাকা।`;
  if (balancePoisha < 0) return `অগ্রিম আছে ${formatNumber(-balancePoisha / 100)} টাকা।`;
  return 'এখন কোনো বাকি নেই।';
}

/**
 * One বাকি or জমা just saved, for the customer: the amount, the goods (বাকি), and the balance
 * after it. No name (WhatsApp shows who it's for).
 */
export function entryText(
  kind: 'baki' | 'joma',
  amountPoisha: number,
  balancePoisha: number,
  shopName?: string | null,
  goods?: string | null,
): string {
  const shop = shopName?.trim();
  const from = `${shop ? `${shop} থেকে` : 'দোকান থেকে'} বলছি।`;
  const amount = `${formatNumber(amountPoisha / 100)} টাকা`;
  if (kind === 'baki') {
    const what = goods?.trim() ? ` (${goods.trim()})` : '';
    return `${from} আপনি ${amount} বাকি নিলেন${what}। ${balanceLine(balancePoisha)} ধন্যবাদ।`;
  }
  return `${from} আপনি ${amount} জমা দিলেন, ধন্যবাদ। ${balanceLine(balancePoisha)}`;
}

/**
 * After Gemini's product list for a বাকি: what the বাকি was for, a blank line, one product per
 * line ("ময়দা · ১ কেজি · ৳ ৯০"), a blank line, and the balance now. `day` = "আজ" / "গতকাল" / "১২ ডিসেম্বর".
 */
export function goodsText(
  day: string,
  amountPoisha: number,
  lines: readonly string[],
  balancePoisha: number,
  shopName?: string | null,
): string {
  const shop = shopName?.trim();
  return [
    `${shop ? `${shop} থেকে` : 'দোকান থেকে'} বলছি। ${day} ${formatNumber(amountPoisha / 100)} টাকা বাকির জিনিস:`,
    '',
    ...lines.map((l) => `• ${l}`),
    '',
    `${balanceLine(balancePoisha)} ধন্যবাদ।`,
  ].join('\n');
}
