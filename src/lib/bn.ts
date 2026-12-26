/** Bangla display helpers. Pure TS. */
import type { Unit } from '../parser/types';

export const toBnDigits = (s: number | string): string =>
  String(s).replace(/\d/g, (d) => String.fromCharCode(0x09e6 + Number(d)));

/** 8230 → "৮,২৩০", 2.5 → "২.৫" (at most `maxFraction` decimals, trailing zeros dropped). */
export function formatNumber(n: number, maxFraction = 2): string {
  const neg = n < 0;
  const raw = Math.abs(n).toFixed(maxFraction);
  // trim zeros of the fraction only ("2.50" → "2.5"), never of a whole number ("5000")
  const fixed = raw.includes('.') ? raw.replace(/\.?0+$/, '') : raw;
  const [int = '0', frac] = fixed.split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return toBnDigits(`${neg ? '−' : ''}${grouped}${frac ? `.${frac}` : ''}`);
}

/** 12000 poisha → "৳ ১২০". */
export const formatTaka = (poisha: number): string => `৳ ${formatNumber(poisha / 100)}`;

/** A product list's units: the products' own, and বক্স (Dec 26). Lists only: no product, stock row or sentence uses it. */
export type GoodsUnit = Unit | 'box';

export const UNIT_BN: Readonly<Record<GoodsUnit, string>> = {
  kg: 'কেজি',
  g: 'গ্রাম',
  litre: 'লিটার',
  ml: 'মিলি',
  piece: 'পিস',
  packet: 'প্যাকেট',
  dozen: 'ডজন',
  hali: 'হালি',
  bosta: 'বস্তা',
  box: 'বক্স',
};

/** "তেল সাধারণত লিটারে" — the unit with the locative ending. */
export const UNIT_BN_LOC: Readonly<Record<Unit, string>> = {
  kg: 'কেজিতে',
  g: 'গ্রামে',
  litre: 'লিটারে',
  ml: 'মিলিতে',
  piece: 'পিসে',
  packet: 'প্যাকেটে',
  dozen: 'ডজনে',
  hali: 'হালিতে',
  bosta: 'বস্তায়',
};

const isHalf = (n: number) => n > 0 && Math.abs(n * 2 - Math.round(n * 2)) < 1e-9 && Math.round(n * 2) % 2 === 1;

/**
 * A quantity on screen, the same way everywhere (number pad, Pick, confirm card, lists):
 * 2 → "২", 2.5 → "২.৫", 0.5 → "০.৫", 0.25 → "০.২৫" (decimals, never ½: Dec 25, user asked).
 */
export const formatQtyNumber = (value: number): string => formatNumber(value, 3);

/** 2, kg → "২ কেজি"; 2.5 → "২.৫ কেজি". */
export const formatQty = (value: number, unit: GoodsUnit): string => `${formatQtyNumber(value)} ${UNIT_BN[unit]}`;

/** For TTS: 0.5 → "আধা কেজি", 1.5 → "দেড় কেজি", 2.5 → "আড়াই কেজি", 3.5 → "সাড়ে ৩ কেজি". */
export function spokenQty(value: number, unit: GoodsUnit): string {
  const u = UNIT_BN[unit];
  if (!isHalf(value)) return `${toBnDigits(Math.round(value * 1000) / 1000)} ${u}`;
  const whole = Math.floor(value);
  const word = whole === 0 ? 'আধা' : whole === 1 ? 'দেড়' : whole === 2 ? 'আড়াই' : `সাড়ে ${toBnDigits(whole)}`;
  return `${word} ${u}`;
}

/** Taka typed by the user ("১২০", "120.5") → poisha, or null. */
export function parseTakaInput(text: string): number | null {
  const ascii = text.replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6)).replace(/[,\s৳]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(ascii)) return null;
  return Math.round(parseFloat(ascii) * 100);
}

const MONTHS = ['জানু', 'ফেব্রু', 'মার্চ', 'এপ্রি', 'মে', 'জুন', 'জুলা', 'আগ', 'সেপ্টে', 'অক্টো', 'নভে', 'ডিসে'];

/** "আজ", "গতকাল", else "১১ নভে" (shop-local calendar days). */
export function dayLabel(ms: number, now = Date.now()): string {
  const day = (t: number) => {
    const d = new Date(t);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };
  const diff = Math.round((day(now) - day(ms)) / 86_400_000);
  if (diff === 0) return 'আজ';
  if (diff === 1) return 'গতকাল';
  const d = new Date(ms);
  return `${toBnDigits(d.getDate())} ${MONTHS[d.getMonth()]}`;
}

const dayPart = (h: number) => (h < 5 ? 'রাত' : h < 12 ? 'সকাল' : h < 15 ? 'দুপুর' : h < 18 ? 'বিকাল' : h < 20 ? 'সন্ধ্যা' : 'রাত');
const hour12 = (h: number) => (h % 12 === 0 ? 12 : h % 12);

/** 12-hour time with the part of the day: "রাত ১০:৩৫", "সকাল ৯:০৫". */
export function clock12(ms: number): string {
  const d = new Date(ms);
  return `${dayPart(d.getHours())} ${toBnDigits(hour12(d.getHours()))}:${toBnDigits(String(d.getMinutes()).padStart(2, '0'))}`;
}

/** The same time as said aloud: "সকাল ১১টায়", "রাত ১০টা ৩৫ মিনিটে". */
export function spokenClock12(ms: number): string {
  const d = new Date(ms);
  const h = `${dayPart(d.getHours())} ${toBnDigits(hour12(d.getHours()))}`;
  return d.getMinutes() ? `${h}টা ${toBnDigits(d.getMinutes())} মিনিটে` : `${h}টায়`;
}

/**
 * When an entry was made, for its card (Dec 20, user asked): "দুপুর ১২:৫০" today,
 * "গতকাল রাত ৯:০৫" / "১৮ ডিসে সকাল ৯:১০" on other days. day: 'always' names today too ("আজ …"),
 * 'never' leaves the day out (a page that already shows the day, like খাতা).
 */
export function entryWhen(ms: number, day: 'auto' | 'always' | 'never' = 'auto', now = Date.now()): { text: string; spoken: string } {
  const label = dayLabel(ms, now);
  const prefix = day === 'never' || (day === 'auto' && label === 'আজ') ? '' : `${label} `;
  return { text: `${prefix}${clock12(ms)}`, spoken: `${prefix}${spokenClock12(ms)}` };
}
