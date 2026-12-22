/**
 * Android mode (docs/PLAN.md › Android parsing): the shopkeeper speaks with the Ridmik
 * keyboard's voice typing into a text box; the fixed formats read it. Pure TS.
 */
import { parseFixed, type FixedCommand, type FixedContext, type FixedKind } from '../parser/fixed';
import { BAKI, BAKI_OF, HISTORY, HONORIFIC_SET, HOW_MUCH, MONEY, OWED, SHOW } from '../parser/keywords';
import { fixSpelling } from '../parser/spelling';
import { distance, suggestCustomers } from './customers';
import { nameKey, phoneticKey } from './names';

export type VoiceTab = 'sale' | 'purchase' | 'ledger' | 'expense';

export interface Carry {
  /** An earlier day (YYYY-MM-DD, from খাতা): what is said is saved on that day. */
  date?: string;
}

export type VoiceRoute =
  | { pathname: '/say'; params: { tab: VoiceTab } & Carry }
  | { pathname: '/confirm'; params: { text: ''; tab: 'expense'; date?: string } };

/** Where 🎤 goes. There is no খরচ sentence, so খরচ opens the number pad. */
export function voiceRoute(tab: VoiceTab, carry: Carry = {}): VoiceRoute {
  const date = carry.date ? { date: carry.date } : {};
  const params = { tab, ...date };
  if (tab === 'expense') return { pathname: '/confirm', params: { text: '', tab: 'expense', ...date } };
  return { pathname: '/say', params };
}

/**
 * Where the বলুন / confirm screens go when there is nothing to go back to (say → confirm is a
 * replace): মাল কেনা stays on the মাল tab, everything else goes home.
 */
export const leaveTo = (tab: string | undefined): '/stock' | '/' => (tab === 'purchase' ? '/stock' : '/');

/**
 * Shown (and read by 🔊) above the text box: only the tab's own types, each in the exact
 * format the parser reads (tests check every one parses complete). Other types still work.
 */
export const EXAMPLE_BN: Readonly<Record<Exclude<VoiceTab, 'expense'>, readonly string[]>> = {
  // the home 🎤: খরচ is said here too (Dec 14)
  sale: ['নগদ বিক্রি চাল, ডাল, তেল ৫২০ টাকা', 'নগদ বিক্রি ৩০০ টাকা', 'চা নাস্তা খরচ ৫০ টাকা'],
  purchase: ['৫০০০ টাকার চাল কেনা হয়েছে', '৮০০ টাকার ডিম কেনা হয়েছে'],
  ledger: ['সাজু বাকি নিয়েছে চাল, তেল ২৫০ টাকা', 'সাজু ২০০ টাকা জমা দিয়েছে'],
};

/** Any tab (no customer chosen): saying a name opens that customer's হিসাব (customerLookup); its sample shows on বাকি only. */
export const LOOKUP_EXAMPLE_BN = 'সাজুর হিসাব';

/** The type shown above each example on বলুন. */
export const EXAMPLE_LABEL_BN: Readonly<Record<FixedKind | 'lookup', string>> = {
  cash_sale: 'নগদ বিক্রি',
  baki: 'বাকি',
  joma: 'জমা',
  purchase: 'মাল কেনা',
  expense: 'খরচ',
  lookup: 'হিসাব দেখা',
};

export interface LabeledExample {
  label: string;
  text: string;
}

/** বলুন's examples for the tab it was opened from, each with its type (from the parser, so they can't disagree). */
export function sayExamples(tab: Exclude<VoiceTab, 'expense'>, opts: { lookup?: boolean } = {}): LabeledExample[] {
  const list = EXAMPLE_BN[tab].map((text) => ({ label: EXAMPLE_LABEL_BN[parseFixed(text).kind ?? 'cash_sale'], text }));
  if (opts.lookup && tab === 'ledger') list.push({ label: EXAMPLE_LABEL_BN.lookup, text: LOOKUP_EXAMPLE_BN });
  return list;
}

/** 🔊: "যেমন, বাকি: …। জমা: …।" */
export const examplesSpeech = (examples: readonly LabeledExample[]) =>
  `যেমন, ${examples.map((e) => `${e.label}: ${e.text}`).join('। ')}।`;

// "সাজুর", "সাজুকে": the name is the stem
const CASE_ENDINGS = ['কে', 'ের', 'র'].map((e) => e.normalize('NFC'));
/** A close spelling: edits ≤ this share of the longer name. */
const CLOSE = 0.34;

/** The heard name, then without a case ending. */
const stemsOf = (heard: string): string[] => {
  const h = nameKey(heard);
  return [h, ...CASE_ENDINGS.filter((e) => h.length > e.length + 1 && h.endsWith(e)).map((e) => h.slice(0, -e.length))];
};

// letters Bangla says the same way: only the spelling differs (শাজু = সাজু, রহীম = রহিম)
const SAME_LETTER: Readonly<Record<string, string>> = { শ: 'স', ষ: 'স', ণ: 'ন', য: 'জ', ৎ: 'ত', ঙ: 'ং', 'ী': 'ি', 'ূ': 'ু', '্': '', 'ঁ': '' };
const spellingKey = (name: string) => [...name].map((c) => SAME_LETTER[c] ?? c).join('');

/**
 * The customer a heard name surely is: the same name, a spelling the shopkeeper taught
 * (alias), either without a case ending, or the same name in letters that sound alike. Null
 * otherwise, also for a similar name (মিনা / রিনা): money is never put on a guess (Dec 22),
 * the card asks.
 */
export function sureCustomer(heard: string | undefined, known: readonly string[], aliases: Readonly<Record<string, string>>): string | null {
  if (!heard?.trim() || !known.length) return null;
  const stems = stemsOf(heard);
  const byKey = new Map(known.map((k) => [nameKey(k), k]));
  const byAlias = new Map(Object.entries(aliases).map(([a, k]) => [nameKey(a), k]));
  for (const st of stems) {
    const hit = byKey.get(st) ?? byAlias.get(st);
    if (hit) return hit;
  }
  for (const st of stems) {
    const same = known.filter((k) => spellingKey(nameKey(k)) === spellingKey(st));
    if (same.length) return same.length === 1 ? same[0]! : null;
  }
  return null;
}

/** Chips on the card's "কে?": the most likely customer first, then other close names. */
export function similarCustomers(heard: string, known: readonly string[], n = 3): string[] {
  const best = matchCustomer(heard, known, {});
  return [...new Set([...(best && known.includes(best) ? [best] : []), ...suggestCustomers(heard, known, n)])].slice(0, n);
}

/**
 * The heard customer name → the shop's customer it most likely is: a sure one (sureCustomer),
 * the same sound, or the one clearly closest spelling. Kept as heard when no one, or two
 * equally, fit. A guess: only for opening a হিসাব or where the name is asked back, never for
 * an entry.
 */
export function matchCustomer(heard: string | undefined, known: readonly string[], aliases: Readonly<Record<string, string>>): string | undefined {
  if (!heard?.trim() || !known.length) return heard;
  const sure = sureCustomer(heard, known, aliases);
  if (sure) return sure;
  const stems = stemsOf(heard);
  const one = (found: string[]) => (new Set(found).size === 1 ? found[0] : undefined);
  for (const st of stems) {
    const sound = phoneticKey(st);
    const same = sound.length >= 2 ? one(known.filter((k) => phoneticKey(k) === sound)) : undefined;
    if (same) return same;
  }
  let best: { k: string; score: number } | null = null;
  let tie = false;
  for (const st of stems) {
    for (const k of known) {
      const kk = nameKey(k);
      const score = distance(st, kk) / Math.max([...st].length, [...kk].length);
      if (score > CLOSE) continue;
      if (!best || score < best.score) {
        best = { k, score };
        tie = false;
      } else if (score === best.score && k !== best.k) tie = true;
    }
  }
  return best && !tie ? best.k : heard;
}

/** The typed text → the command, its customer matched to the list only when sure (sureCustomer). */
export function readKeyboardText(
  text: string,
  ctx: FixedContext,
  customerAliases: Readonly<Record<string, string>> = {},
): FixedCommand {
  const parsed = parseFixed(text, ctx);
  // ctx.knownCustomers may carry alias spellings too (they help the parser find the name)
  const customers = (ctx.knownCustomers ?? []).filter((k) => !Object.hasOwn(customerAliases, k));
  const matched = sureCustomer(parsed.customer, customers, customerAliases);
  return matched ? { ...parsed, customer: matched } : parsed;
}

export type SayReading =
  | { kind: 'entry'; cmd: FixedCommand }
  | { kind: 'lookup'; customer: string; cmd: FixedCommand }
  | { kind: 'problem'; cmd: FixedCommand; words: string };

/**
 * What a spoken sentence is, on any tab (live, or a clip read later): a complete entry; else
 * a customer's name alone or with হিসাব / বাকি কত ("সাজুর হিসাব")
 * = open their হিসাব; else what is missing. An entry always wins over a lookup.
 */
export function readSaid(
  text: string,
  ctx: FixedContext,
  customerAliases: Readonly<Record<string, string>> = {},
): SayReading {
  const cmd = readKeyboardText(text, ctx, customerAliases);
  const words = fixedProblemWords(cmd);
  if (!words) return { kind: 'entry', cmd };
  const customers = (ctx.knownCustomers ?? []).filter((k) => !Object.hasOwn(customerAliases, k));
  const name = customerLookup(text, customers, customerAliases);
  if (name) return { kind: 'lookup', customer: name, cmd };
  return { kind: 'problem', cmd, words };
}

/** What to tell the shopkeeper (screen + 🔊); '' when the sentence is complete. */
export function fixedProblemWords(cmd: FixedCommand): string {
  const out: string[] = [];
  for (const p of cmd.problems) {
    if (p === 'no_match') out.push('বুঝিনি। বাকি, নগদ, কেনা, জমা বা খরচ — কোনটা? নমুনার মতো বলুন।');
    else if (p === 'two_types') out.push('একসাথে দুই রকম বলেছেন। বাকি, নগদ, কেনা, জমা বা খরচ — একটা বলুন।');
    else if (p === 'no_customer') out.push('কার নাম বলুন।');
    else if (p === 'no_goods') out.push(cmd.kind === 'expense' ? 'কিসের খরচ, বলুন। যেমন: চা নাস্তা খরচ ৫০ টাকা।' : 'কী কী মাল, বলুন।');
    else if (p === 'no_amount') out.push('কত টাকা বলুন। যেমন: ১০০ টাকা।');
    else out.push('টাকা একবার বলুন: সব মিলিয়ে মোট কত।');
  }
  return out.join(' ');
}

const TRY_AGAIN = 'মাইক চেপে আবার বলুন।';

/** Recognizer error code → what the screen shows and says ('' = say nothing: the user stopped it). */
/** The recognizer gave up on quiet (nothing said for a while), not on a fault: the mic opens again. */
export function isQuietError(code: string): boolean {
  return code === 'no-speech' || code === 'speech-timeout';
}

export function heardErrorWords(code: string): string {
  switch (code) {
    case 'aborted':
      return '';
    case 'no-speech':
    case 'speech-timeout':
      return `কিছু শুনিনি। ${TRY_AGAIN}`;
    case 'not-allowed':
      return 'মাইকের অনুমতি নেই। অনুমতি দিন, অথবা কিবোর্ডের মাইকে বলুন।';
    case 'service-not-allowed':
    case 'language-not-supported':
      return 'এই ফোনে কথা শোনার ব্যবস্থা নেই। লেখার ঘরে চেপে কিবোর্ডের মাইকে বলুন।';
    case 'network':
      return `ইন্টারনেট নেই। ${TRY_AGAIN}`;
    default:
      return `শোনা গেল না। ${TRY_AGAIN}`;
  }
}

/**
 * Where expo-speech-recognition writes a recording (resolveFilePathFromConfig: folder without
 * file:// and trailing /, then /name), as the file:// uri its audioend event reports.
 */
export const clipUri = (dir: string, name: string): string => `file://${dir.replace(/^file:\/\//, '').replace(/\/+$/, '')}/${name}`;

/** The text of one listen: its final pieces in order, then the piece still being heard. */
/** Google sends a piece at each pause; a pause is a comma, so goods said with a pause are split. */
export const joinPieces = (finals: readonly string[], current = ''): string =>
  [...finals, current].map((p) => p.trim().replace(/[,،]$/, '').trim()).filter(Boolean).join(', ');

/** Words around a name that ask for that customer's হিসাব: "সাজুর বাকি কত", "করিমের কাছে কত পাবো". */
const LOOKUP_WORDS = [HISTORY, SHOW, BAKI, BAKI_OF, HOW_MUCH, OWED, HONORIFIC_SET, MONEY];
const LOOKUP_EXTRA = new Set(['কাছে', 'কি', 'কী', 'আছে', 'এর', 'টা'].map((w) => w.normalize('NFC')));

/**
 * বাকি tab › বলুন: a customer's name alone, or with হিসাব / বাকি কত / খাতা দেখাও → that customer
 * (matchCustomer: alias, case ending, sound, close spelling); else null. An amount (digits) or
 * any other word (জমা, নিল, …) means it is not a lookup.
 */
export function customerLookup(said: string, known: readonly string[], aliases: Readonly<Record<string, string>>): string | null {
  if (!known.length || /[0-9০-৯]/.test(said)) return null;
  const tokens = said
    .normalize('NFC')
    .split(/[\s.,;:।?!\-–]+/)
    .filter(Boolean)
    .map(fixSpelling);
  const name = tokens.filter((t) => !LOOKUP_EXTRA.has(t) && !LOOKUP_WORDS.some((set) => set.has(t))).join(' ');
  if (!name) return null;
  const hit = matchCustomer(name, known, aliases);
  return hit && known.includes(hit) ? hit : null;
}
