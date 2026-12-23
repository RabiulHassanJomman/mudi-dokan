/**
 * The product names in a goods text as the card keeps it ("২ কেজি আটা, একটা চিকেন নাগেট" →
 * আটা, চিকেন নাগেট): each comma part without its number and unit (before or after the name).
 * Used to learn product names from saved entries. Pure TS.
 */
import { tokenize } from './normalize';
import { parseNumber } from './numbers';
import { parseUnit } from './units';

/** "একটা দুধ ৯৫ টাকা": a price kept with the product (Dec 23). */
const PRICE_AT_END = /\s([0-9০-৯]+(?:\.[0-9০-৯]+)?) টাকা$/u;

/** The price of each product in a saved goods text, in taka ("চাল ৬০ টাকা, ডাল" → 60, null). */
export const goodsLinePrices = (goods: string): (number | null)[] =>
  goods
    .normalize('NFC')
    .split(/[,،]/)
    .filter((part) => part.trim())
    .map((part) => {
      const m = PRICE_AT_END.exec(part.trim());
      const n = m ? Number(m[1]!.replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6))) : NaN;
      return n > 0 ? n : null;
    });

/** Only the prices there are ("চাল ৬০ টাকা, ডাল" → 60). */
export const goodsPrices = (goods: string): number[] => goodsLinePrices(goods).filter((p) => p !== null);

function nameOf(part: string): string {
  const t = tokenize(part.normalize('NFC').trim().replace(PRICE_AT_END, ''));
  let start = 0;
  let end = t.length;
  const lead = parseNumber(t, 0);
  if (lead) start = lead.consumed;
  if (start < end && parseUnit(t[start]!)) start++;
  // "আটা ২ কেজি": a number (and unit) at the end
  if (end - start > 1 && parseUnit(t[end - 1]!)) {
    const n = parseNumber(t, end - 2);
    if (n?.consumed === 1) end -= 2;
  } else if (end - start > 1 && parseNumber(t, end - 1)?.consumed === 1) end -= 1;
  const name = t.slice(start, end).join(' ');
  return /\d/.test(name) ? '' : name;
}

export function goodsNames(goods: string): string[] {
  const out = goods
    .split(/[,،]/)
    .map(nameOf)
    .filter((n) => n.length >= 2);
  return [...new Set(out)];
}

/** A word that is part of a quantity: a number (২, একটা, দুই) or a unit (কেজি, টা). */
const isQuantityWord = (word: string): boolean => {
  const t = tokenize(word);
  return t.length > 0 && t.every((x) => parseUnit(x) !== null || parseNumber([x], 0) !== null);
};

/** The last comma part split into its quantity words and the name being typed. */
function lastItem(text: string): { head: string; qty: string[]; name: string } {
  const cut = Math.max(text.lastIndexOf(','), text.lastIndexOf('،'));
  const head = cut < 0 ? '' : `${text.slice(0, cut + 1).trimEnd()} `;
  const words = text.slice(cut + 1).trim().split(/\s+/).filter(Boolean);
  let i = 0;
  while (i < words.length && isQuantityWord(words[i]!)) i++;
  return { head, qty: words.slice(0, i), name: words.slice(i).join(' ') };
}

/** The name of the item being typed (a goods chip's label: "চিনি" for "…, ১ কেজি চিনি"). */
export const goodsItemName = (text: string): string => lastItem(text).name;

/**
 * Goods box chips: the whole text with the item being typed finished by a learned name
 * ("২ কেজি আটা, ১ কেজি চি" → "২ কেজি আটা, ১ কেজি চিনি"). Names that start with what is typed
 * come first, then names that contain it.
 */
export function completeGoods(text: string, learned: readonly string[]): string[] {
  const { head, qty, name } = lastItem(text);
  const typed = name.normalize('NFC').trim();
  if (!typed) return [];
  const names = [...new Set(learned.map((n) => n.normalize('NFC')))].filter((n) => n !== typed);
  const starts = names.filter((n) => n.startsWith(typed));
  const contains = names.filter((n) => !n.startsWith(typed) && n.includes(typed));
  return [...starts, ...contains].map((n) => `${head}${[...qty, n].join(' ')}`);
}
