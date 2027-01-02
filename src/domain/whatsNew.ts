/**
 * "নতুন কী এসেছে": the small notice each phone shows once after an app update (Dec 23, user
 * asked). Pure TS. EVERY UPDATE: append what the shopkeeper will notice to WHATS_NEW (next id,
 * one or two short Bangla sentences); never renumber. An update with nothing to tell shows
 * SMALL_FIXES.
 */
export interface NewThing {
  id: number;
  icon: 'edit' | 'cash' | 'wallet' | 'check';
  title: string;
  text: string;
}

export const WHATS_NEW: readonly NewThing[] = [
  { id: 1, icon: 'edit', title: 'জিনিসের তালিকা ঠিক করা', text: 'কলম চাপলে প্রতিটা জিনিসের নাম, পরিমাণ আর দাম ঠিক করা যায়।' },
  { id: 2, icon: 'cash', title: 'প্রতিটা জিনিসের দাম', text: 'জিনিসের সাথে দাম বললে দামও লেখা থাকে। যেমন: চাল ৬০ টাকা, ডাল ৪০ টাকা।' },
  { id: 3, icon: 'wallet', title: 'সঞ্চয় থেকে খরচ', text: 'বিদ্যুৎ বিল, দোকান ভাড়া আর কর্মচারীর বেতন এখন সঞ্চয় থেকে যাবে। হাতে ক্যাশ কমবে না।' },
  { id: 4, icon: 'wallet', title: 'মোট সঞ্চয়', text: 'ক্যাশ পাতায় এখন মোট সঞ্চয় দেখা যায়। বিল, ভাড়া বা বেতন দিলে সেটা কমে।' },
  { id: 5, icon: 'edit', title: 'পরিমাণে দশমিক', text: 'পরিমাণ এখন দশমিকে দেখা যায়, যেমন ২.৫ কেজি। নম্বর চাপার সময় ১.২৫ লেখা যায়।' },
  { id: 6, icon: 'edit', title: 'লেখা ঠিক করা সহজ', text: 'কলম চাপলে প্রতিটা জিনিস এক লাইনে দেখা যায়। লাইন চাপলে খোলে, যোগ বিয়োগ চেপে পরিমাণ বদলানো যায়।' },
  { id: 7, icon: 'edit', title: 'মেসেজে মোট বাকি স্পষ্ট', text: 'হোয়াটসঅ্যাপ মেসেজে দিনের মোট বাকি আর এখনকার মোট বাকি আলাদা লাইনে লেখা থাকে।' },
  { id: 8, icon: 'wallet', title: 'মাল কেনা সঞ্চয় থেকে', text: 'মাল কেনার সময় বেছে নিন টাকা কোথা থেকে যাবে, হাতে ক্যাশ নাকি সঞ্চয়।' },
  { id: 9, icon: 'wallet', title: 'যেকোনো খরচ সঞ্চয় থেকে', text: 'খরচ লেখার সময় বেছে নিন টাকা কোথা থেকে যাবে, হাতে ক্যাশ নাকি সঞ্চয়।' },
  { id: 10, icon: 'edit', title: 'দাম না বুঝলে বলে দেয়', text: 'কোন জিনিসের দাম শোনা যায়নি, অ্যাপ সেটা বলে দেয়। শেষে মোট বললে ওই জিনিসের দাম খালি থাকবে।' },
  { id: 11, icon: 'wallet', title: 'কত বাকি রইল', text: 'প্রতিটা বাকি আর জমার লেখায় এখন দেখা যায়, তার পরে মোট কত বাকি রইল।' },
  { id: 12, icon: 'cash', title: 'নোট গোনা হারাবে না', text: 'নোট গুনতে গুনতে পিছনে গেলেও গোনা থেকে যায়। আবার খুললে সেখান থেকেই শুরু হবে।' },
  { id: 13, icon: 'cash', title: 'মাসের আনুমানিক লাভ', text: 'মাসের হিসাবে এখন আনুমানিক লাভ দেখা যায়। মোট বিক্রি থেকে মাল কেনা বাদ দিয়ে।' },
  { id: 14, icon: 'cash', title: 'খরচ বাদে লাভ', text: 'মাসের হিসাবে খরচ বাদ দিয়ে কত লাভ থাকল দেখা যায়। বাকি বাড়ল না কমল, সেটাও।' },
  // 15–18: all of মাসের হিসাব's statistics together (user asked), so a phone that saw 13–14 and one that skipped them get the same four
  { id: 15, icon: 'check', title: 'মাসের খরচ আর সেরা বার', text: 'মাল কেনা, খরচ আর মালিক নিল আলাদা। কিসে বেশি খরচ আর কোন বারে বেশি বিক্রি, তাও দেখা যায়।' },
  { id: 16, icon: 'wallet', title: 'মাসের বাকি', text: 'মাসে বাকি বাড়ল না কমল, আর কোন পাঁচজন সবচেয়ে বেশি বাকি নিয়েছে দেখা যায়।' },
  { id: 17, icon: 'check', title: 'গত মাসের সাথে তুলনা', text: 'গত মাসের চেয়ে বিক্রি আর লাভ বেশি না কম, দেখা যায়।' },
  { id: 18, icon: 'cash', title: 'মাসের হিসাবে লাভ', text: 'খাতায় মাসের হিসাব খুলুন। মাল কেনা বাদে আনুমানিক লাভ, আর খরচ বাদ দিয়ে কত থাকল দেখা যায়।' },
];

export const SMALL_FIXES: NewThing = { id: 0, icon: 'check', title: 'অ্যাপ আপডেট হয়েছে', text: 'ছোটখাটো কিছু ঠিক করা হয়েছে। হিসাব সব আগের মতোই আছে।' };

/** What this phone was last told about: the app's versionCode and the newest thing's id. */
export interface Seen {
  code: number;
  id: number;
}

/** At most this many in the small notice; the newest win. */
const MAX = 4;

export const seenNow = (myCode: number, all: readonly NewThing[] = WHATS_NEW): Seen => ({ code: myCode, id: all.reduce((m, n) => Math.max(m, n.id), 0) });

/** What to show now, newest first; [] = nothing (not updated since). `seen` null: updated from an app without this notice. */
export function whatsNew(seen: Seen | null, myCode: number, all: readonly NewThing[] = WHATS_NEW): NewThing[] {
  if (seen && myCode <= seen.code) return [];
  const fresh = all
    .filter((n) => n.id > (seen?.id ?? 0))
    .sort((a, b) => b.id - a.id)
    .slice(0, MAX);
  return fresh.length ? fresh : [SMALL_FIXES];
}

/** The saved text → Seen; null when missing or broken. */
export function readSeen(text: string | null): Seen | null {
  try {
    const v = JSON.parse(text ?? 'null') as Partial<Seen> | null;
    return v && Number.isFinite(v.code) && Number.isFinite(v.id) ? { code: v.code!, id: v.id! } : null;
  } catch {
    return null;
  }
}

/** 🔊 and read aloud when it opens. */
export const whatsNewWords = (things: readonly NewThing[]): string => `অ্যাপে নতুন কী এসেছে। ${things.map((n) => `${n.title}। ${n.text}`).join(' ')}`;
