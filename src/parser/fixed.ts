/**
 * Android parsing: the four fixed sentence formats (docs/PLAN.md › Android parsing).
 * The keyword picks the type; the number next to টাকা is the one total.
 *
 *   বাকি   "সাজু বাকি নিয়েছে ২ কেজি আটা, ৫ কেজি চাল, ২ টা চিপস ১০০ টাকা"
 *          "সাজু বাকি ১০০ টাকা" (goods may be left out)
 *   নগদ   "নগদ বিক্রি আদা, চাল ১০০ টাকা"
 *   কেনা   "১০০০ টাকার আলু কেনা হয়েছে", "২ কেজি আটা, ৫ কেজি চাল কেনা ৬০০ টাকা"
 *   জমা    "সাজু ৫০ টাকা জমা দিয়েছে"
 *   খরচ    "চা নাস্তা খরচ ৫০ টাকা", "দোকান ভাড়া দিলাম ৩০০০ টাকা" (ভাড়া / বিল / বেতন … need no খরচ)
 *
 * বাকি / নগদ / কেনা goods are one text, kept as said with their quantities ("২ কেজি আটা, ৫ কেজি চাল"):
 * not split into products. Only the number next to টাকা is money. Several prices ("চাল ৬০ টাকা, ডাল
 * ৪০ টাকা") are kept per product in `lines`, and added up when no total is said (Dec 23). A product
 * without a price beside a said total keeps a blank price; a price without টাকা ("ডাল ৪০") asks (Dec 30).
 *
 * Nothing is guessed: anything missing or doubled is a problem, and the app asks again.
 * Pure TS, separate from parseCommand (typed text).
 */
import * as K from './keywords';
import { tokenize } from './normalize';
import { parseNumber } from './numbers';
import { fixSpelling } from './spelling';
import { parseUnit } from './units';
import { nfc, wordSet } from './util';

export type FixedKind = 'baki' | 'cash_sale' | 'purchase' | 'joma' | 'expense';

export type FixedProblem =
  | 'no_match' // no type keyword
  | 'two_types'
  | 'no_customer'
  | 'no_goods'
  | 'no_amount'
  | 'two_amounts'
  | 'no_taka'; // a number that looks like a price, without টাকা ("ডাল ৪০")

/** What exactly was unclear with two_amounts / no_taka, for the words told to the shopkeeper. */
export interface Unclear {
  why: 'no_price' | 'not_sum' | 'no_goods' | 'no_taka';
  /** no_price: the products without one. no_taka: the words heard ("ডাল ৪০"). */
  goods?: string[];
  /** not_sum / no_goods: the amount that belongs to no product. */
  amount?: number;
  /** not_sum: the prices added up. */
  sum?: number;
}

/** One product (as said, with its quantity) and the taka said for it. */
export interface PricedLine {
  goods: string;
  price: number | null;
}

export interface FixedCommand {
  /** null with no_match / two_types. */
  kind: FixedKind | null;
  customer?: string;
  /**
   * Every good in one text, as said, with quantities, commas between ("২ কেজি আটা, ৫ কেজি
   * চাল"); '' when none was said.
   */
  goods: string;
  /** Total taka: the amount said, or the prices added up (`summed`); never count × price (Dec 20). */
  amount?: number;
  /** No total was said, every product had a price: `amount` is their sum (Dec 23). */
  summed?: true;
  /** Several amounts were said: each product with its price. Absent with a single amount. */
  lines?: PricedLine[];
  /**
   * A price each was said ("১০ টাকা করে", "১০ টাকার দুইটা") with one count: that count. Only
   * informs; the amount stays the number said. Used to find old বাকি saved as count × price.
   */
  eachCount?: number;
  /** Empty = complete, ready for the confirm card. */
  problems: FixedProblem[];
  unclear?: Unclear;
  raw: string;
  normalized: string;
}

export interface FixedContext {
  knownProducts?: readonly string[];
  /** Spoken name → product name (product_aliases). */
  productAliases?: Readonly<Record<string, string>>;
  knownCustomers?: readonly string[];
}

const KIND_WORDS: readonly (readonly [FixedKind, ReadonlySet<string>])[] = [
  ['baki', wordSet([...K.BAKI, ...K.CREDIT])],
  ['cash_sale', wordSet(['নগদ', 'নগদে', 'নগদা'])],
  ['purchase', K.PURCHASE],
  ['joma', K.JOMA],
  ['expense', K.EXPENSE],
];

const kindOf = (t: string): FixedKind | undefined => KIND_WORDS.find(([, words]) => words.has(t))?.[0];

/** ভাড়া, বিল, বেতন …, or a word ending in one ("ঘরভাড়া", "বিদ্যুৎবিল"). */
const isExpenseHint = (t: string): boolean => K.EXPENSE_HINT.has(t) || K.EXPENSE_HINT_SUFFIXES.some((s) => t.length > s.length && t.endsWith(s));

/** The sentence's verbs and glue: neither a name nor goods. */
const VERBS = wordSet([
  ...K.TAKE, ...K.GAVE, ...K.SALE, ...K.TODAY, 'নিয়েছেন', 'দিয়েছেন', 'নিলেন', 'দিলেন', 'বিক্রিতে',
  'হয়েছে', 'হইছে', 'হলো', 'হল', 'হয়', 'করলাম', 'করেছি', 'করেছে', 'করল', 'করলো', 'করলেন', 'করেছেন', 'করা',
  'দিলাম', 'দিয়েছি', 'দিছি', 'দিয়ে', 'গেল', 'গেলো', 'গেছে', 'নিলাম', 'নিয়েছি', 'নিছি',
  'মোট', 'টোটাল', 'বাবদ',
  // "নিয়ে আসছে / আসে / এসে / গেছে", "নি আছে", "১৭৫ টাকা তে" (Dec 17, real বাকি sentences)
  'আসছে', 'আসে', 'এসে', 'এসেছে', 'আসলো', 'আসল', 'আইছে', 'আসছেন', 'এসেছেন', 'নি', 'আছে', 'তে',
  // "মোট হইল ২০৫ টাকা" (Dec 23)
  'হইল', 'হইলো',
]);

/** "মোট ১৮০ টাকা": this amount is the total. */
const TOTAL_WORDS = wordSet(['মোট', 'টোটাল', 'সর্বমোট']);
/** May stand between মোট and the amount: "মোট হইল ২০৫ টাকা". */
const TOTAL_FILLERS = wordSet(['হইল', 'হইলো', 'হলো', 'হল', 'হয়েছে', 'হইছে', 'হয়']);
/** "সব মিলিয়ে" = মোট. */
const ALL = wordSet(['সব']);
const TOGETHER = wordSet(['মিলিয়ে', 'মিলে', 'মিলায়ে']);
const ALL_TOGETHER = wordSet(['সবমিলিয়ে', 'সবমিলে']);

/** Between two goods. */
const SEPARATORS = wordSet(['আর', 'এবং', 'ও']);

/** The genitive ending (-র, -ের). */
const OF = nfc('র');

const CASE_SUFFIXES = ['কে', 'ের', 'র'].map(nfc);

interface Word {
  text: string;
  /** A comma or separator came before it: never joins the word before. */
  starts: boolean;
  /** How many amounts were said before it (takeAmounts). */
  after?: number;
}

/** "বাকিনি" / "বাকিনিছে" (Google joins them) → বাকি নি / বাকি নিছে. */
const BAKI_NI = new RegExp(`^(${['বাকি', 'বাকী'].map(nfc).join('|')})(${['নি', 'নিল', 'নিলো', 'নিছে', 'নিয়েছে', 'নিসে'].map(nfc).join('|')})$`, 'u');
const splitBakiNi = (t: string): string[] => {
  const m = BAKI_NI.exec(t);
  return m ? [m[1]!, m[2]!] : [t];
};

/** Tokens, remembering where the text had commas. */
function words(text: string): Word[] {
  // "1,500" stays one number
  const list = text
    .split(/[,،](?![0-9০-৯])|(?<![0-9০-৯])[,،]/)
    .flatMap((part) => tokenize(part).flatMap(splitBakiNi).map((t, n) => ({ text: fixSpelling(t), starts: n === 0 })));
  return heardInContext(allTogether(list));
}

function allTogether(ws: readonly Word[]): Word[] {
  const out: Word[] = [];
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i]!;
    const two = ALL.has(w.text) && TOGETHER.has(ws[i + 1]?.text ?? '');
    out.push(two || ALL_TOGETHER.has(w.text) ? { ...w, text: nfc('মোট') } : w);
    if (two) i++;
  }
  return out;
}

/*
 * Words Google writes for a type word that are real words themselves, so spelling.ts can't change
 * them everywhere (debug log, Pixel 7, Nov 27–28). Only in a sentence with টাকা and no type word
 * yet, and only one word is changed:
 *  - কেনা as "কেন" / "কেনো" / "কিনা": at the end of a "<টাকা>র …" sentence (then maybe হয়েছে …),
 *    or right before হয়েছে / হইছে ("আলু কেন হয়েছে এক হাজার টাকা")
 *  - নগদ as "নগর" right before বিক্রি
 *  - name + বাকি as one word ("সাজুবাকে", "সাজুরবাকি") → split
 *  - বাকি as "বাঁকে" / "পাখি" / "মাকে" / "ভাগে"
 */
const KENA_HEARD = wordSet(['কেন', 'কেনো', 'কিনা']);
const AFTER_KENA = wordSet(['হয়েছে', 'হইছে', 'হলো', 'হইলো', 'হয়', 'হল', 'হইল']);
const KENA_DONE = wordSet(['হয়েছে', 'হইছে']);
const MONEY_OF = wordSet(['টাকার']);
const NOGOR = wordSet(['নগর']);
const SALE = wordSet(['বিক্রি', 'বিক্রিতে']);
const BAKI_HEARD = wordSet(['বাঁকে', 'পাখি', 'মাকে', 'ভাগে']);
/** Stem of 3+ letters ("বাবাকে" is "to father", not বা + বাকে). */
const JOINED_BAKI = new RegExp(`^(.{3,}?)(${['বাকি', 'বাকী', 'বাকে', 'বাঁকে', 'বাঁকি'].map(nfc).join('|')})$`, 'u');

function heardInContext(ws: readonly Word[]): Word[] {
  const list = [...ws];
  if (!list.some((w) => K.MONEY.has(w.text)) || list.some((w) => kindOf(w.text) !== undefined)) return list;
  const set = (i: number, text: string) => list.map((w, n) => (n === i ? { ...w, text: nfc(text) } : w));

  // কেনা: at the end of a "টাকার" sentence, or right before হয়েছে / হইছে
  if (list.some((w) => MONEY_OF.has(w.text))) {
    let i = list.length - 1;
    while (i >= 0 && AFTER_KENA.has(list[i]!.text)) i--;
    if (i >= 0 && KENA_HEARD.has(list[i]!.text)) return set(i, 'কেনা');
  }
  const before = list.findIndex((w, n) => KENA_HEARD.has(w.text) && KENA_DONE.has(list[n + 1]?.text ?? ''));
  if (before >= 0) return set(before, 'কেনা');

  // নগদ: "নগর বিক্রি"
  const nogor = list.findIndex((w, n) => NOGOR.has(w.text) && SALE.has(list[n + 1]?.text ?? ''));
  if (nogor >= 0) return set(nogor, 'নগদ');

  // বাকি joined to the name: "সাজুবাকে" → সাজু বাকি
  const joined = list.findIndex((w) => JOINED_BAKI.test(w.text));
  if (joined >= 0) {
    const m = JOINED_BAKI.exec(list[joined]!.text)!;
    return [...list.slice(0, joined), { ...list[joined]!, text: m[1]! }, { text: nfc('বাকি'), starts: false }, ...list.slice(joined + 1)];
  }

  // বাকি as বাঁকে / পাখি / মাকে / ভাগে
  const baki = list.findIndex((w) => BAKI_HEARD.has(w.text));
  if (baki >= 0) return set(baki, 'বাকি');
  return list;
}

interface Taken {
  amounts: number[];
  /** Which amounts were a price each ("১০ টাকা করে", "১০ টাকার দুইটা"). */
  each: boolean[];
  /** Which amounts had মোট / টোটাল by them ("মোট ৭০ টাকা", "মোট হইল ৭০ টাকা", "৭০ টাকা মোট"). */
  totals: boolean[];
  /** Which amounts were "<n> টাকার": the product comes after. */
  of: boolean[];
  rest: Word[];
}

/** Piece words after a count: "২ টা", "২ পিস". */
const PIECE = wordSet(['টা', 'টি', 'টো', 'খান', 'খানা', 'পিস']);

/** "<number> টাকার" then a count of pieces ("১০ টাকার দুইটা আচার"): a price each. */
function countFollows(tokens: readonly string[], i: number): boolean {
  const n = parseNumber(tokens, i);
  return !!n && (n.classifier || PIECE.has(tokens[i + n.consumed] ?? ''));
}

/** Take out "<number> টাকা" (and "৳<number>"); other numbers stay in the words. */
function takeAmounts(all: readonly Word[]): Taken {
  const tokens = all.map((w) => w.text);
  const amounts: number[] = [];
  const each: boolean[] = [];
  const totals: boolean[] = [];
  const of: boolean[] = [];
  const rest: Word[] = [];
  const isMoney = (i: number) => K.MONEY.has(tokens[i] ?? '');
  const totalBefore = (i: number) => {
    let k = i - 1;
    while (k >= 0 && TOTAL_FILLERS.has(tokens[k]!)) k--;
    return TOTAL_WORDS.has(tokens[k] ?? '');
  };
  /** "৭০ টাকা মোট", unless that মোট belongs to the next amount ("৯০ টাকা মোট ১৮০ টাকা"). */
  const totalAfter = (i: number) => {
    if (!TOTAL_WORDS.has(tokens[i] ?? '')) return false;
    let k = i + 1;
    while (TOTAL_FILLERS.has(tokens[k] ?? '')) k++;
    return !isMoney(k) && !parseNumber(tokens, k);
  };
  let cut = false;
  const keep = (w: Word) => {
    rest.push({ ...w, starts: cut || w.starts, after: amounts.length });
    cut = false;
  };
  for (let i = 0; i < tokens.length; ) {
    // "টাকা 100" (from ৳১০০), only when no number comes before the টাকা
    const prefixed = isMoney(i) ? parseNumber(tokens, i + 1) : null;
    if (prefixed) {
      amounts.push(prefixed.value);
      each.push(false);
      totals.push(totalBefore(i) || totalAfter(i + 1 + prefixed.consumed));
      of.push(false);
      i += 1 + prefixed.consumed;
      cut = true;
      continue;
    }
    const num = parseNumber(tokens, i);
    if (num && isMoney(i + num.consumed)) {
      const money = i + num.consumed;
      amounts.push(num.value);
      totals.push(totalBefore(i) || totalAfter(money + 1));
      of.push(MONEY_OF.has(tokens[money]!));
      i = money + 1;
      if (K.EACH.has(tokens[i] ?? '')) {
        each.push(true);
        i++;
      } else each.push(MONEY_OF.has(tokens[money]!) && countFollows(tokens, i));
      cut = true;
      continue;
    }
    const n = num?.consumed ?? 1;
    all.slice(i, i + n).forEach(keep);
    i += n;
  }
  return { amounts, each, totals, of, rest };
}

/** Words of a quantity that parseNumber / parseUnit don't know. */
const HALF = wordSet(['হাফ']);
/** After a number these make it a count or a date, not a price: "বিস্কুট ১০ কার্টন". */
const PACK = wordSet([
  'কার্টন', 'বক্স', 'ব্যাগ', 'বোতল', 'ক্যান', 'জার', 'কৌটা', 'ডিব্বা', 'পাতা', 'বান্ডিল', 'রোল', 'মণ', 'মন', 'জোড়া', 'কাপ', 'বান',
  'জন', 'দিন', 'মাস', 'তারিখ',
]);
const isUnitWord = (t: string): boolean => parseUnit(t) !== null || PIECE.has(t) || PACK.has(t);

/** A word that names a product: not a number, unit, verb or separator. */
const isNameAt = (tokens: readonly string[], i: number): boolean => {
  const t = tokens[i];
  return t !== undefined && !isUnitWord(t) && !HALF.has(t) && !VERBS.has(t) && !SEPARATORS.has(t) && parseNumber(tokens, i) === null;
};

/**
 * The products in one run of goods: a new one starts at a comma, আর / এবং / ও, or, when the run
 * says quantities first, at the next quantity ("এক লিটার তেল ১ কেজি ডাল"). A part with no name of
 * its own ("কোক ২ লিটার") stays with the one before.
 */
function splitProducts(ws: readonly Word[]): string[] {
  const tokens = ws.map((w) => w.text);
  const quantityAt = (i: number) => HALF.has(tokens[i]!) || parseNumber(tokens, i) !== null;
  const parts: Word[][] = [];
  let part: Word[] = [];
  let first = 0;
  let named = false;
  const cut = (i: number) => {
    if (part.length) parts.push(part);
    part = [];
    first = i;
    named = false;
  };
  /** The words from i up to the next cut have a name in them. */
  const nameAhead = (i: number) => {
    let k = i + (parseNumber(tokens, i)?.consumed ?? 1);
    while (k < ws.length && !ws[k]!.starts && !SEPARATORS.has(tokens[k]!) && !quantityAt(k)) {
      if (isNameAt(tokens, k)) return true;
      k++;
    }
    return false;
  };
  for (let i = 0; i < ws.length; ) {
    if (SEPARATORS.has(tokens[i]!)) {
      cut(i + 1);
      i++;
      continue;
    }
    const quantity = quantityAt(i);
    if (named && ((ws[i]!.starts && (!quantity || nameAhead(i))) || (quantity && quantityAt(first) && nameAhead(i)))) cut(i);
    const n = parseNumber(tokens, i)?.consumed ?? 1;
    named ||= isNameAt(tokens, i);
    part.push(...ws.slice(i, i + n));
    i += n;
  }
  cut(ws.length);
  return parts.map(goodsText).filter(Boolean);
}

/**
 * Several amounts: which product each belongs to. A price belongs to the goods said just before
 * it ("চাল ৬০ টাকা"), or after it ("৬০ টাকার চাল", or when nothing unpriced comes before).
 * `free` = amounts with no goods of their own (a total, maybe). `split`: the same lines with every
 * product apart, the price on the one said next to it and the others blank.
 */
function priceLines(goods: readonly Word[], t: Pick<Taken, 'amounts' | 'totals' | 'of'>): { lines: PricedLine[]; split: PricedLine[]; free: number[] } {
  const n = t.amounts.length;
  const runs = Array.from({ length: n + 1 }, (_, s) => goods.filter((w) => (w.after ?? 0) === s));
  const texts = runs.map(goodsText);
  const price: (number | null)[] = texts.map(() => null);
  const priceFirst = texts.map(() => false);
  const free: number[] = [];
  const open = (s: number) => !!texts[s] && price[s] === null;
  for (let i = 0; i < n; i++) {
    const s = t.totals[i] ? -1 : t.of[i] && open(i + 1) ? i + 1 : open(i) ? i : open(i + 1) ? i + 1 : -1;
    if (s < 0) free.push(i);
    else {
      price[s] = t.amounts[i]!;
      priceFirst[s] = s > i;
    }
  }
  return {
    lines: texts.flatMap((g, s) => (g ? [{ goods: g, price: price[s]! }] : [])),
    split: runs.flatMap((ws, s) => {
      const parts = splitProducts(ws);
      const at = priceFirst[s] ? 0 : parts.length - 1;
      return parts.map((g, k) => ({ goods: g, price: k === at ? price[s]! : null }));
    }),
    free,
  };
}

/** Below this a number without a unit is taken as a count ("ডিম ৪"). */
const PRICE_MIN = 10;

interface BarePrice {
  /** As heard: "১ কেজি ডাল ৪০". */
  said: string;
  value: number;
  /** How many amounts were said before it. */
  after: number;
  /** Nothing between it and the next amount: "ডাল ৪০ ১৬০ টাকা". */
  last: boolean;
}

/**
 * Numbers that look like a price said without টাকা (Google drops the word): after a product's
 * name, with no unit ("২ কেজি চাল ১২০ ১ কেজি ডাল"). A number before a name is a count ("২০ ডিম").
 */
function barePrices(goods: readonly Word[]): BarePrice[] {
  const out: BarePrice[] = [];
  for (const after of new Set(goods.map((w) => w.after ?? 0))) {
    const ws = goods.filter((w) => (w.after ?? 0) === after && !VERBS.has(w.text));
    const tokens = ws.map((w) => w.text);
    let from = 0;
    let named = false;
    for (let i = 0; i < ws.length; ) {
      if (SEPARATORS.has(tokens[i]!)) {
        from = ++i;
        named = false;
        continue;
      }
      const num = parseNumber(tokens, i);
      if (!num) {
        if (ws[i]!.starts && isNameAt(tokens, i)) {
          from = i;
          named = false;
        }
        named ||= isNameAt(tokens, i);
        i++;
        continue;
      }
      let { value, consumed } = num;
      let end = i + consumed;
      let counts = num.classifier || isUnitWord(tokens[end] ?? '');
      // "২০০ ১ কেজি" is read as 201: a price, then the next product's quantity
      const small = consumed > 1 ? parseNumber(tokens, end - 1) : null;
      if (counts && small && small.value <= 10 && value - small.value >= 100 && !['গ্রাম', 'মিলি'].map(nfc).includes(tokens[end] ?? '')) {
        value -= small.value;
        end -= 1;
        counts = false;
      }
      const startsItem = ws[i]!.starts && isNameAt(tokens, end) && !ws[end]!.starts;
      if (named && !counts && !startsItem && value >= PRICE_MIN) {
        out.push({ said: goodsText(ws.slice(from, end)), value, after, last: end === ws.length });
        from = end;
        named = false;
      } else if (startsItem) {
        from = i;
        named = false;
      }
      i = end;
    }
  }
  return out;
}

function customerName(ws: readonly Word[], known: readonly string[]): string | undefined {
  const ts = ws.map((w) => w.text).filter((t) => !VERBS.has(t) && !K.HONORIFIC_SET.has(t) && !SEPARATORS.has(t) && t !== 'কে');
  if (!ts.length) return undefined;
  const names = new Map(known.map((k) => [tokenize(k).join(' '), k.normalize('NFC')]));
  const spoken = ts.join(' ');
  const exact = names.get(spoken);
  if (exact) return exact;
  for (const suffix of CASE_SUFFIXES) {
    if (!spoken.endsWith(suffix)) continue;
    const stem = names.get(spoken.slice(0, -suffix.length));
    if (stem) return stem;
  }
  // an unknown name: only কে and ের come off ("সাগর" ends in র itself)
  for (const suffix of ['কে', 'ের'].map(nfc)) {
    if (spoken.length > suffix.length + 1 && spoken.endsWith(suffix)) return spoken.slice(0, -suffix.length);
  }
  return spoken;
}

/**
 * বাকি: the words before বাকি are the name, then maybe goods ("মাইদুল দুইটা আচার বাকি …").
 * The goods start at a comma or cut amount, a count, a known product, or after a known customer.
 * A name that is a known customer as a whole is never cut.
 */
function splitName(ws: readonly Word[], ctx: FixedContext): { name: Word[]; goods: Word[] } {
  const customers = ctx.knownCustomers ?? [];
  const whole = customerName(ws, customers);
  if (!ws.length || (whole && customers.some((c) => c.normalize('NFC') === whole))) return { name: [...ws], goods: [] };
  const tokens = ws.map((w) => w.text);
  const products = [...(ctx.knownProducts ?? []), ...Object.keys(ctx.productAliases ?? {})].map(tokenize).filter((t) => t.length > 0);
  const isProduct = (i: number) => products.some((p) => p.every((t, o) => tokens[i + o] === t));
  let cut = ws.findIndex((w, i) => i > 0 && (w.starts || parseNumber(tokens, i) !== null || isProduct(i)));
  // a known customer at the front ("মাইদুল চানাচুর")
  for (let i = ws.length - 1; i > 0; i--) {
    const name = customerName(ws.slice(0, i), customers);
    if (name && customers.some((c) => c.normalize('NFC') === name)) {
      if (cut < 0 || i < cut) cut = i;
      break;
    }
  }
  return cut > 0 ? { name: ws.slice(0, cut), goods: ws.slice(cut) } : { name: [...ws], goods: [] };
}

/** A known customer at the start of the words (verbs skipped), and the words after it. */
function knownNameFirst(ws: readonly Word[], known: readonly string[]): { name: string; rest: Word[] } | undefined {
  const start = ws.findIndex((w) => !VERBS.has(w.text) && !K.HONORIFIC_SET.has(w.text));
  if (start < 0) return undefined;
  const names = new Set(known.map((k) => k.normalize('NFC')));
  for (let end = ws.length; end > start; end--) {
    const name = customerName(ws.slice(start, end), known);
    if (name && names.has(name)) return { name, rest: ws.slice(end) };
  }
  return undefined;
}

/** Known names (longest first) split the words; the words between them stay together. */
function goodsList(ws: readonly Word[], ctx: FixedContext): string[] {
  const known = [
    ...(ctx.knownProducts ?? []).map((name) => [name, name] as const),
    ...Object.entries(ctx.productAliases ?? {}),
  ]
    .map(([spoken, name]) => ({ tokens: tokenize(spoken), name: name.normalize('NFC') }))
    .filter((k) => k.tokens.length > 0)
    .sort((a, b) => b.tokens.length - a.tokens.length);

  const out: string[] = [];
  let run: string[] = [];
  const flush = () => {
    if (run.length) out.push(run.join(' '));
    run = [];
  };
  for (let i = 0; i < ws.length; ) {
    const w = ws[i]!;
    if (w.starts) flush();
    if (VERBS.has(w.text) || SEPARATORS.has(w.text)) {
      flush();
      i++;
      continue;
    }
    const hit = known.find((k) => k.tokens.every((t, o) => ws[i + o]?.text === t && (o === 0 || !ws[i + o]!.starts)));
    if (hit) {
      // "পোলাওর চাল", "সরিষার তেল": a -র / -ের word right before a product is part of its name
      const last = run[run.length - 1];
      if (last !== undefined && last.endsWith(OF) && !K.MONEY.has(last)) run.push(hit.name);
      else {
        flush();
        out.push(hit.name);
      }
      flush();
      i += hit.tokens.length;
      continue;
    }
    run.push(w.text);
    i++;
  }
  flush();
  return out;
}

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
const bnDigits = (t: string) => t.replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]!);

/**
 * বাকি / নগদ goods as one text: the words as said (quantities too, digits in Bangla), the
 * sentence's verbs left out; a comma or আর / এবং / ও becomes ", ".
 */
function goodsText(ws: readonly Word[]): string {
  const parts: string[][] = [];
  let run: string[] = [];
  const flush = () => {
    if (run.length) parts.push(run);
    run = [];
  };
  for (const w of ws) {
    if (w.starts) flush();
    if (SEPARATORS.has(w.text)) flush();
    else if (!VERBS.has(w.text)) run.push(bnDigits(w.text));
  }
  flush();
  return parts.map((p) => p.join(' ')).join(', ');
}

/** Two runs of goods, the second never joined to the first. */
const joinGoods = (a: readonly Word[], b: readonly Word[]): Word[] => [...a, ...b.map((w, i) => (i ? w : { ...w, starts: true }))];

export function parseFixed(text: string, ctx: FixedContext = {}): FixedCommand {
  const all = words(text);
  const base = { raw: text, normalized: all.map((w) => w.text).join(' ') };

  const kinds = new Set(all.map((w) => kindOf(w.text)).filter((k) => k !== undefined));
  // no type word: ভাড়া / বিল / বেতন … with টাকা is a খরচ ("দোকান ভাড়া দিলাম ৩০০০ টাকা")
  if (!kinds.size && all.some((w) => K.MONEY.has(w.text)) && all.some((w) => isExpenseHint(w.text))) kinds.add('expense');
  const [kind] = kinds;
  // "সাজুর বাকি কত" asks, it doesn't write
  const question = all.some((w) => K.HOW_MUCH.has(w.text));
  if (!kind || question) return { kind: null, goods: '', problems: ['no_match'], ...base };
  if (kinds.size > 1) return { kind: null, goods: '', problems: ['two_types'], ...base };

  const taken = takeAmounts(all);
  const { rest } = taken;
  const at = rest.findIndex((w) => kindOf(w.text) !== undefined);
  const without = (ws: readonly Word[]) => ws.filter((w) => kindOf(w.text) === undefined);
  const before = rest.slice(0, at);
  const after = without(rest.slice(at + 1));
  const customers = ctx.knownCustomers ?? [];

  let customer: string | undefined;
  let goodsWords: Word[] = [];
  if (kind === 'baki') {
    const split = splitName(before, ctx);
    customer = customerName(split.name, customers);
    let later = after;
    // nothing before বাকি: a known customer said right after it ("১৫ টাকা বাকি সাজু একটা বিস্কুট")
    if (!customer) {
      const named = knownNameFirst(after, customers);
      if (named) {
        customer = named.name;
        later = named.rest;
      }
    }
    goodsWords = joinGoods(split.goods, later);
  } else if (kind === 'cash_sale') {
    // before নগদ: the buyer, unless it is a product we know or has a quantity ("২ কেজি আটা নগদ …")
    const products = new Set([...(ctx.knownProducts ?? []), ...Object.values(ctx.productAliases ?? {})].map((p) => p.normalize('NFC')));
    const earlyAreGoods =
      goodsList(before, ctx).some((g) => products.has(g)) || before.some((w, i) => parseNumber(before.map((x) => x.text), i) !== null);
    if (!earlyAreGoods) customer = customerName(before, customers);
    goodsWords = joinGoods(earlyAreGoods ? before : [], after);
  } else if (kind === 'purchase' || kind === 'expense') {
    // কেনা: the goods; খরচ: what it was for
    goodsWords = without(rest);
  } else {
    customer = customerName(without(rest), customers);
  }

  const goods = goodsText(goodsWords);

  let { amounts, each } = taken;
  let summed: true | undefined;
  let lines: PricedLine[] | undefined;
  let unclear: Unclear | undefined;
  const sumOf = (l: readonly number[]) => Math.round(l.reduce((a, b) => a + b, 0) * 100) / 100;
  // a price without টাকা, unless the total was said: with মোট, or as a last amount that is the sum
  const bare = kind === 'joma' || !amounts.length || taken.totals.some(Boolean) ? [] : barePrices(goodsWords);
  const end = amounts.length - 1;
  const endsBare = bare.some((b) => b.after === end && b.last) && !goodsText(goodsWords.filter((w) => (w.after ?? 0) > end));
  const bareSum = endsBare && sumOf([...amounts.slice(0, end), ...bare.map((b) => b.value)]) === amounts[end];
  if (bareSum) taken.totals[end] = true; // the total, not a price of the last product
  // one product, "কোক ২৫০ ৩০ টাকা": the number beside the amount is its size
  const size = endsBare && bare.length === 1 && amounts.length === 1;
  const noTaka = bare.length > 0 && !bareSum && !size;
  if (noTaka) unclear = { why: 'no_taka', goods: bare.map((b) => b.said) };
  // several prices: "ময়দা ৯০ টাকা, কোক ৯০ টাকা", then maybe their total ("১৮০ টাকা", "মোট ১৮০ টাকা")
  if (!noTaka && amounts.length > 1 && kind !== 'joma' && !each.some(Boolean)) {
    const paired = priceLines(goodsWords, taken);
    const marked = taken.totals.flatMap((t, i) => (t ? [i] : []));
    const last = amounts.length - 1;
    let total: number | undefined;
    const lastFree = !marked.length && paired.free.length === 1 && paired.free[0] === last;
    const others = sumOf(amounts.filter((_, i) => i !== (marked[0] ?? last)));
    const blank = paired.split.filter((l) => l.price === null).map((l) => l.goods);
    if (marked.length === 1) total = amounts[marked[0]!];
    // a product without a price, and a last amount above the prices said: the total (Dec 30)
    else if (lastFree && blank.length && amounts[last]! > others) total = amounts[last];
    else if (lastFree && others === amounts[last]) total = amounts[last];
    else if (!marked.length && !paired.free.length && paired.lines.every((l) => l.price !== null && l.price > 0)) {
      // no total said and every product has its price (Dec 23)
      total = sumOf(amounts);
      summed = true;
    }
    if (total !== undefined) {
      amounts = [total];
      each = [false];
      // more than the prices said: some product has none, its price stays blank; the total is as said
      const shown = !summed && total > others ? paired.split : paired.lines;
      if (shown.some((l) => l.price !== null)) lines = shown;
    } else if (!marked.length) {
      const [f] = paired.free;
      if (f === undefined) unclear = { why: 'no_price', goods: blank };
      else if (lastFree && last > 1 && !blank.length) unclear = { why: 'not_sum', amount: amounts[last]!, sum: others };
      else if (paired.free.length === 1 && !blank.length) unclear = { why: 'no_goods', amount: amounts[f]! };
    }
  }
  const amount = !noTaka && amounts.length === 1 && amounts[0]! > 0 ? amounts[0] : undefined;
  // a price each ("দুইটা আচার ১০ টাকা করে"): the amount stays ১০ as said (Dec 20); the count is only noted
  let eachCount: number | undefined;
  if (amount !== undefined && each[0]) {
    const tokens = rest.map((w) => w.text);
    const counts: number[] = [];
    for (let i = 0; i < tokens.length; ) {
      const n = parseNumber(tokens, i);
      if (n) counts.push(n.value);
      i += n?.consumed ?? 1;
    }
    if (counts.length === 1) eachCount = counts[0];
  }

  const problems: FixedProblem[] = [];
  if ((kind === 'baki' || kind === 'joma') && !customer) problems.push('no_customer');
  // a বাকি may be only the name and the amount ("সাজু বাকি ১০০ টাকা")
  // only কেনা needs its product; বাকি and নগদ may be just the amount ("নগদ বিক্রি ১০০ টাকা")
  if ((kind === 'purchase' || kind === 'expense') && !goods) problems.push('no_goods');
  if (noTaka) problems.push('no_taka');
  else if (amounts.length > 1) problems.push('two_amounts');
  else if (amount === undefined) problems.push('no_amount');

  return {
    kind,
    ...(customer ? { customer } : {}),
    goods,
    ...(amount !== undefined ? { amount } : {}),
    ...(summed ? { summed } : {}),
    ...(lines ? { lines } : {}),
    ...(eachCount !== undefined ? { eachCount } : {}),
    problems,
    ...(unclear ? { unclear } : {}),
    ...base,
  };
}
