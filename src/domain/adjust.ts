/**
 * ⚙ › হিসাব ঠিক করা (Dec 9; first on home): the shopkeeper sets হাতে ক্যাশ or আজ বিক্রি to the number they
 * know is right. Nothing is overwritten: an adjustments row keeps the total shown before,
 * the total wanted and the difference, which the totals add (db v18). Pure TS.
 * cash → expected cash in hand, today and every later day; sales → that day's sales only.
 */
import { formatTaka, toBnDigits } from '../lib/bn';

export type AdjustTarget = 'cash' | 'sales';

export const ADJUST_LABEL: Readonly<Record<AdjustTarget, string>> = {
  cash: 'হাতে ক্যাশ',
  sales: 'আজ বিক্রি',
};

/** Plain digits for TTS ("৪৮০০", no thousands comma). */
const say = (poisha: number) => `${toBnDigits(Math.round(poisha) / 100)} টাকা`;

/** "+ ৳ ৫০০" / "− ৳ ২০০" (the difference an adjustment made). */
export const signedTaka = (poisha: number): string => `${poisha < 0 ? '−' : '+'} ${formatTaka(Math.abs(poisha))}`;

/** The row to save, or null when nothing changes (same number, or no number typed). */
export function adjustDraft(target: AdjustTarget, fromPoisha: number, toPoisha: number | null): { target: AdjustTarget; fromPoisha: number; toPoisha: number; amountPoisha: number } | null {
  if (toPoisha === null || toPoisha < 0 || toPoisha === fromPoisha) return null;
  return { target, fromPoisha, toPoisha, amountPoisha: toPoisha - fromPoisha };
}

/** ConfirmSheet: "হাতে ক্যাশ ৫০০০ টাকা থেকে ৪৮০০ টাকা করবো? ২০০ টাকা কমবে। খাতায় লেখা থাকবে।" */
export function adjustReadback(target: AdjustTarget, fromPoisha: number, toPoisha: number): string {
  const d = toPoisha - fromPoisha;
  return `${ADJUST_LABEL[target]} ${say(fromPoisha)} থেকে ${say(toPoisha)} করবো? ${say(Math.abs(d))} ${d < 0 ? 'কমবে' : 'বাড়বে'}। খাতায় লেখা থাকবে।`;
}

/** After হ্যাঁ. */
export const adjustSavedWords = (target: AdjustTarget, toPoisha: number): string => `${ADJUST_LABEL[target]} এখন ${say(toPoisha)}। খাতায় লেখা হলো।`;

/** The pad's title. */
export const adjustTitle = (target: AdjustTarget): string => `${ADJUST_LABEL[target]} কত হবে?`;

/** Same number typed: nothing saved. */
export const adjustSameWords = (target: AdjustTarget): string => `${ADJUST_LABEL[target]} একই আছে, কিছু বদলায়নি।`;

/** History / sales rows: "হাতে ক্যাশ ঠিক করা", detail "৳ ৫,০০০ → ৳ ৪,৮০০", words for TTS. */
export function adjustLine(target: AdjustTarget, fromPoisha: number, amountPoisha: number): { title: string; old: string; now: string; words: string } {
  const to = fromPoisha + amountPoisha;
  return {
    title: `${ADJUST_LABEL[target]} ঠিক করা`,
    old: formatTaka(fromPoisha),
    now: formatTaka(to),
    words: `${ADJUST_LABEL[target]} ঠিক করা: ${say(fromPoisha)} থেকে ${say(to)}।`,
  };
}
