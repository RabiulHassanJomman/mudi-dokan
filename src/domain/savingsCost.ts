/**
 * Which খরচ are paid from সঞ্চয় instead of হাতে ক্যাশ (Dec 23, user's rule): the electricity
 * (বিদ্যুৎ / কারেন্ট) bill, the shop's rent and the staff's pay. Pure TS.
 */
const nfc = (s: string) => s.normalize('NFC');
const starts = (...stems: string[]) => {
  const all = stems.map(nfc);
  return (w: string) => all.some((s) => w.startsWith(s));
};
const POWER = starts('কারেন্ট', 'কারেণ্ট', 'বিদ্যুৎ', 'বিদ্যুত', 'বিদ্যুতের', 'ইলেকট্রিক', 'ইলেক্ট্রিক');
const SHOP = starts('দোকান');
const PAY = starts('বেতন');
/** "দোকানের গাড়ি ভাড়া": not the shop's rent. */
const VEHICLE = starts('গাড়ি', 'ভ্যান', 'রিকশা', 'রিক্সা', 'ট্রাক', 'অটো', 'সিএনজি', 'পিকআপ');
/** "স্কুলের বেতন": a school fee, not staff pay. */
const SCHOOL = starts('স্কুল', 'মাদ্রাসা', 'কলেজ', 'কোচিং', 'প্রাইভেট', 'টিউশন');
const BILL = nfc('বিল');
const RENT = nfc('ভাড়া');

function oneIs(part: string): boolean {
  const w = part.split(/[\s।.\-]+/).filter(Boolean);
  // fused too: "কারেন্টবিল", "দোকানভাড়া"
  if (w.some(POWER) && w.some((x) => x.startsWith(BILL) || x.endsWith(BILL))) return true;
  if (w.some(SHOP) && !w.some(VEHICLE) && w.some((x) => x.startsWith(RENT) || x.endsWith(RENT))) return true;
  return w.some(PAY) && !w.some(SCHOOL);
}

/** Every thing the খরচ is for must be one of the three: a mixed one ("দোকান ভাড়া, চা") stays cash. */
export function isSavingsCost(item: string | null): boolean {
  const parts = nfc(item ?? '')
    .split(/[,،]|\s(?:আর|ও|এবং)\s/)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length > 0 && parts.every(oneIs);
}

/** The rule began (v0.1.216 on the first phone): a খরচ first saved before this stays cash. */
export const SAVINGS_RULE_FROM = Date.parse('2026-12-23T20:18:00+06:00');

/** The small word on such a খরচ's row. */
export const FROM_SAVINGS = 'সঞ্চয় থেকে';
