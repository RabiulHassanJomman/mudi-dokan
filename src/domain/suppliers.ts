/**
 * সাপ্লায়ার tab: suppliers' phone numbers, typed in; call one with the row's 📞 or by saying
 * the name (then হ্যাঁ). Pure TS. Stored as customers rows with party_type 'supplier' (synced,
 * never in the customer lists, which all filter party_type = 'customer').
 */
import { toBnDigits } from '../lib/bn';
import { matchCustomer } from './keyboard';

const BN_DIGIT = /[০-৯]/g;
const toAscii = (s: string) => s.replace(BN_DIGIT, (d) => String(d.charCodeAt(0) - 0x09e6));

/**
 * A typed number → digits only, or null. "+880 1712…" / "8801712…" become "01712…";
 * spaces, dashes and brackets go. 5–15 digits (mobile, landline, short codes).
 */
export function cleanPhone(input: string): string | null {
  const s = toAscii(input.normalize('NFC')).replace(/[\s\-().]/g, '');
  if (!/^\+?\d+$/.test(s)) return null;
  let d = s.replace(/^\+/, '');
  if (/^8801\d{9}$/.test(d)) d = d.slice(2);
  return d.length >= 5 && d.length <= 15 ? d : null;
}

const isMobile = (d: string) => /^01\d{9}$/.test(d);

/** "০১৭১২-৩৪৫৬৭৮" (a mobile in two groups); other numbers as they are, Bangla digits. */
export const phoneShown = (d: string): string => toBnDigits(isMobile(d) ? `${d.slice(0, 5)}-${d.slice(5)}` : d);

/** TTS: one digit at a time, a pause after the first five of a mobile: "০ ১ ৭ ১ ২, ৩ ৪ ৫ …". */
export function phoneWords(d: string): string {
  const each = (s: string) => [...toBnDigits(s)].join(' ');
  return isMobile(d) ? `${each(d.slice(0, 5))}, ${each(d.slice(5))}` : each(d);
}

/** Words said around the name: "করিম ভাইকে ফোন দাও", "মেঘনা ডিলারকে কল করো". */
const CALL_WORDS = new Set(
  ['ফোন', 'কল', 'দাও', 'দিন', 'দে', 'দেও', 'দেন', 'করো', 'করুন', 'কর', 'করেন', 'লাগাও', 'লাগান', 'একটু', 'তো', 'প্লিজ', 'call', 'phone'].map((w) =>
    w.normalize('NFC'),
  ),
);

/** The supplier a sentence names (any of the recognizer's alternatives), or null. */
export function supplierFromSaid(alternatives: readonly string[], known: readonly string[]): string | null {
  if (!known.length) return null;
  for (const said of alternatives) {
    const name = said
      .normalize('NFC')
      .split(/[\s.,;:।?!\-–]+/)
      .filter((t) => t && !CALL_WORDS.has(t.toLowerCase()))
      .join(' ');
    if (!name) continue;
    const hit = matchCustomer(name, known, {});
    if (hit && known.includes(hit)) return hit;
  }
  return null;
}

export type SupplierCheck = { ok: true; name: string; phone: string } | { ok: false; problem: string };

/** Before saving: a name, a real number, and no other supplier with that name. */
export function supplierCheck(d: { name: string; phone: string }, names: readonly string[], editing?: string): SupplierCheck {
  const name = d.name.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!name) return { ok: false, problem: 'নাম লিখুন।' };
  const phone = cleanPhone(d.phone);
  if (!phone) return { ok: false, problem: 'ঠিক ফোন নম্বর লিখুন।' };
  if (name !== editing && names.includes(name)) return { ok: false, problem: 'এই নামে আগেই একজন আছে। অন্য নাম দিন।' };
  return { ok: true, name, phone };
}

/** After a name was said, or the row's 📞: "রহিম ট্রেডার্স। নম্বর …। ফোন করবো?" */
export const callAsk = (name: string, phone: string): string => `${name}। নম্বর ${phoneWords(phone)}। ফোন করবো?`;

export const supplierSaveAsk = (name: string, phone: string, edit: boolean): string =>
  edit ? `${name}, নম্বর ${phoneWords(phone)}। বদলে রাখবো?` : `নতুন সাপ্লায়ার ${name}, নম্বর ${phoneWords(phone)}। রাখবো?`;

/** 🔊 on the tab. */
export function suppliersWords(list: readonly { name: string }[]): string {
  if (!list.length) return 'সাপ্লায়ার। এখনো কেউ নেই। নতুন সাপ্লায়ার চেপে নাম আর নম্বর লিখুন।';
  return `সাপ্লায়ার। ${toBnDigits(list.length)} জন: ${list.map((s) => s.name).join(', ')}। ফোন করতে নাম বলুন চাপুন, বা সারির সবুজ ফোন বোতাম চাপুন।`;
}

export const notFoundWords = (heard: string | null): string =>
  heard ? `${heard} নামে কোনো সাপ্লায়ার পাইনি। আবার বলুন।` : 'কিছু শুনতে পাইনি। আবার বলুন।';
