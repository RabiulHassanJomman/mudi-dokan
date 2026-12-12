/**
 * নাম বদলানো: a বাকি customer's name, typed or said in the ✏️ sheet, or said in বলুন
 * ("সাজুর নাম বদলে সাজ্জাদ রাখো"). Always asked (হ্যাঁ / না) before it is saved. Pure TS.
 */
import { matchCustomer } from './keyboard';

const tidy = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim();

export type RenameCheck = { ok: true; name: string } | { ok: false; problem: string };

/** Before saving: a name, not the same as now, and no other customer already has it. */
export function renameCheck(input: string, current: string, others: readonly string[]): RenameCheck {
  const name = tidy(input);
  if (!name) return { ok: false, problem: 'নতুন নাম লিখুন বা বলুন।' };
  if (name === tidy(current)) return { ok: false, problem: 'নাম একই আছে। নতুন নাম দিন।' };
  if (others.some((o) => tidy(o) === name)) return { ok: false, problem: `${name} নামে আগেই একজন আছে। অন্য নাম দিন।` };
  return { ok: true, name };
}

const NAME = 'নাম'.normalize('NFC');
/** Between "নাম" and the new name: "বদলে", "পাল্টে", "ঠিক করে". */
const CHANGE = new Set(['বদলে', 'বদলিয়ে', 'বদলাও', 'বদলান', 'পাল্টে', 'পাল্টিয়ে', 'পাল্টাও', 'ঠিক', 'করে', 'হবে'].map((w) => w.normalize('NFC')));
/** After the new name: "রাখো", "করো", "দাও", "লেখো". */
const DO = new Set(
  ['রাখো', 'রাখুন', 'রাখ', 'রাখেন', 'করো', 'করুন', 'কর', 'করেন', 'দাও', 'দিন', 'দে', 'দেন', 'লেখো', 'লিখুন', 'লেখ', 'হবে', 'দিয়ে', 'প্লিজ'].map((w) =>
    w.normalize('NFC'),
  ),
);
/** The old name may be said with a separate "এর": "সাজু এর নাম". */
const OF = new Set(['এর', 'র'].map((w) => w.normalize('NFC')));

/**
 * "<old name>র নাম (বদলে) <new name> (রাখো)" → which customer and the new name, or null
 * (no "নাম", an old name that is no customer, or no new name). On a customer's own screen
 * (`current`) the old name may be left out: "নাম বদলে সাজ্জাদ".
 */
export function renameFromSaid(
  said: string,
  known: readonly string[],
  aliases: Readonly<Record<string, string>>,
  current?: string,
): { from: string; to: string } | null {
  const tokens = said.normalize('NFC').split(/[\s.,;:।?!\-–]+/).filter(Boolean);
  const at = tokens.indexOf(NAME);
  if (at < 0) return null;
  let from: string | null;
  if (at === 0) from = current ?? null;
  else {
    const before = tokens.slice(0, at);
    while (before.length && OF.has(before[before.length - 1]!)) before.pop();
    from = before.length ? (matchCustomer(before.join(' '), known, aliases) ?? null) : null;
    if (from && !known.includes(from)) from = null;
  }
  if (!from) return null;
  const after = tokens.slice(at + 1);
  while (after.length && CHANGE.has(after[0]!)) after.shift();
  while (after.length && DO.has(after[after.length - 1]!)) after.pop();
  const to = tidy(after.join(' '));
  return to ? { from, to } : null;
}

/** The হ্যাঁ / না question. */
export const renameAsk = (from: string, to: string): string => `${from} এর নাম বদলে ${to} রাখবো?`;

/** Said when the ✏️ sheet opens. */
export const renameWords = (name: string): string => `${name} এর নাম বদলান। নতুন নাম লিখুন, বা মাইক চেপে বলুন। তারপর রাখুন চাপুন।`;
