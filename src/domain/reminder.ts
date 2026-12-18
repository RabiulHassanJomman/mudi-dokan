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

/** The message the customer gets. Taka in Bangla digits, whole taka unless there are poisha. */
export function reminderText(name: string, balancePoisha: number, shopName?: string | null): string {
  const shop = shopName?.trim();
  return (
    `${name.trim()}, ${shop ? `${shop} থেকে` : 'দোকান থেকে'} বলছি। ` +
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
