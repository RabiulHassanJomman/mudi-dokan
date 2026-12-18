/**
 * বাকি goods → products, by Gemini (Dec 18, user asked). Our parser keeps a বাকি's goods as one
 * text ("২ কেজি আটা, এক প্যাকেট নুডুলস"); after the বাকি is saved, the app sends its voice clip
 * (Dec 18, user: "send the audio not the text"), or the text when there is no clip (typed, or a
 * fixed বাকি whose clip says the old goods), and keeps the product list. Display only: stock is not
 * touched. Pure TS.
 */
import type { Unit } from '../parser/types';
import { generateBody, type CallResult, type ClientDeps } from './client';

export const SPLIT_UNITS: readonly Unit[] = ['kg', 'g', 'litre', 'ml', 'piece', 'packet', 'dozen', 'hali', 'bosta'];

export interface SplitItem {
  product: string;
  quantity: number | null;
  unit: Unit | null;
  /** Taka per unit, when said ("১০ টাকা করে"). */
  unitPrice: number | null;
  /** Taka for this line, when said or quantity × unitPrice. */
  total: number | null;
}

export interface SplitInput {
  /** The goods as saved on the বাকি. */
  goods: string;
  /** The sentence that was said, if the বাকি was spoken (may have per-item prices). */
  said: string | null;
  /** The বাকি's total in taka. */
  totalTaka: number;
  /** The shop's product names, so Gemini writes them the same way. */
  knownProducts: readonly string[];
  /** The বাকি's voice clip: sent instead of goods / said when there is one. */
  audio: { mimeType: string; base64: string } | null;
  /** Default বাকি. */
  kind?: SplitKind;
}

/** What was said (Dec 18): a বাকি, or a নগদ বিক্রি / মাল কেনা / খরচ split the same way. */
export type SplitKind = 'baki' | 'sale' | 'purchase' | 'expense';

const KIND_WORDS: Record<SplitKind, string> = {
  baki: 'বাকি (credit)',
  sale: 'নগদ বিক্রি (cash sale)',
  purchase: 'মাল কেনা (stock bought for the shop)',
  expense: 'খরচ (shop expense)',
};
const KIND_LABEL: Record<SplitKind, string> = { baki: 'বাকি', sale: 'নগদ বিক্রি', purchase: 'মাল কেনা', expense: 'খরচ' };
/** Words in the sentence that are not items, per kind. */
const NOT_ITEMS: Record<SplitKind, string> = {
  baki: "The customer's name, verbs, বাকি, টাকা and the total are not items.",
  sale: 'Verbs, নগদ, বিক্রি, টাকা and the total are not items.',
  purchase: "Verbs, কেনা, the supplier's name, টাকা and the total are not items.",
  expense: 'Verbs, খরচ, টাকা and the total are not items.',
};

const LINES = `- quantity: the number said for that product (একটা/একটি = 1, দুইটা = 2, হাফ/আধা = 0.5, দেড় = 1.5); null if no number was said.
- unit: kg, g, litre, ml, piece (টা/টি/পিস or a count), packet (প্যাকেট), dozen (ডজন), hali (হালি), bosta (বস্তা); null if no unit or count was said.
- unitPrice: taka per unit only when said ("১০ টাকা করে", "কেজি ৬০"); else null.
- total: taka for that line only when said for that line, or quantity × unitPrice; else null.`;

const things = (k: SplitKind) =>
  k === 'expense' ? ' The items of a খরচ are things or services paid for (চা, নাস্তা, বিদ্যুৎ বিল, ভাড়া), not only products.' : '';

const textSystem = (k: SplitKind) => `You split a Bangladeshi grocery shop's ${KIND_WORDS[k]} goods into products.
You get "goods": the goods text the shopkeeper confirmed, and maybe "said": the whole sentence that was spoken (it may have per-item prices).${things(k)}
Return one item per product, in the order said:
- product: the product name in Bangla script, as said, without quantity or price words. If it is clearly one of "known products", write it exactly that way. Fix obvious speech-to-text slips only when sure ("কুক" → "কোক"); else keep it as said.
${LINES}
NEVER invent a price. The total of the whole ${KIND_LABEL[k]} is given only for context: do not split it among items.
Only products from "goods" (or, when "goods" is empty, from "said"): never add one that is not there. ${NOT_ITEMS[k]}`;

const audioSystem = (k: SplitKind) => `You split a Bangladeshi grocery shop's ${KIND_WORDS[k]} into products.
You get audio: the shopkeeper saying one ${KIND_LABEL[k]} in Bangla (the goods, maybe prices and a total).${things(k)}
Return one item per product, in the order said:
- product: the product name in Bangla script, without quantity or price words. If it is clearly one of "known products", write it exactly that way.
${LINES}
NEVER invent a price. The total of the whole ${KIND_LABEL[k]} is given only for context: do not split it among items.
Only products said in the audio: never add one that is not there; if no goods are said, return no items. ${NOT_ITEMS[k]}`;

const schema = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          product: { type: 'string' },
          quantity: { type: ['number', 'null'] },
          unit: { type: ['string', 'null'], enum: [...SPLIT_UNITS, null] },
          unitPrice: { type: ['number', 'null'] },
          total: { type: ['number', 'null'] },
        },
        required: ['product', 'quantity', 'unit', 'unitPrice', 'total'],
      },
    },
  },
  required: ['items'],
};

export function splitRequest(model: string, input: SplitInput) {
  const thinkingConfig = /^gemini-2/.test(model) ? { thinkingBudget: 0 } : { thinkingLevel: 'minimal' };
  const context = [
    `total: ${input.totalTaka} টাকা`,
    `known products: ${input.knownProducts.slice(0, 300).join(', ') || '(none)'}`,
  ];
  const generationConfig = { temperature: 0, responseMimeType: 'application/json', responseJsonSchema: schema, thinkingConfig };
  const kind = input.kind ?? 'baki';
  if (input.audio) {
    return {
      systemInstruction: { parts: [{ text: audioSystem(kind) }] },
      contents: [{
        role: 'user',
        parts: [{ inlineData: { mimeType: input.audio.mimeType, data: input.audio.base64 } }, { text: `audio: the ${KIND_LABEL[kind]} above\n${context.join('\n')}` }],
      }],
      generationConfig,
    };
  }
  const lines = [
    `goods: ${input.goods}`,
    ...(input.said && input.said.trim() !== input.goods.trim() ? [`said: ${input.said}`] : []),
    ...context,
  ];
  return {
    systemInstruction: { parts: [{ text: textSystem(kind) }] },
    contents: [{ role: 'user', parts: [{ text: lines.join('\n') } as { text?: string; inlineData?: { mimeType: string; data: string } }] }],
    generationConfig,
  };
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

/** Gemini's answer → items, or null if it is not the shape asked for. Bad lines are dropped. */
export function readSplit(json: unknown): SplitItem[] | null {
  const raw = Array.isArray(json) ? json[0] : json;
  const items = (raw as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) return null;
  return items.flatMap((i: Record<string, unknown> | null): SplitItem[] => {
    const product = typeof i?.product === 'string' ? i.product.normalize('NFC').trim() : '';
    if (!product) return [];
    const unit = SPLIT_UNITS.find((u) => u === i!.unit) ?? null;
    const quantity = num(i!.quantity);
    return [{ product, quantity: quantity === 0 ? null : quantity, unit, unitPrice: num(i!.unitPrice), total: num(i!.total) }];
  });
}

/** A clip's type: the recorder writes WAV; for Drive it is turned into AAC (ADTS). */
export const clipMime = (path: string) => (path.toLowerCase().endsWith('.wav') ? 'audio/wav' : 'audio/aac');

/** Audio can take Gemini much longer than text (seen 40–60 s on Dec 18); text keeps the client's 8 s. */
export const AUDIO_TIMEOUT_MS = 30_000;

const RETRY_MS = [30_000, 5 * 60_000, 30 * 60_000, 2 * 3_600_000];
/** Wait before the next try after `failed` network / quota / timeout failures in a row (1 = the first). */
export const retryAfterMs = (failed: number) => RETRY_MS[Math.min(Math.max(failed - 1, 0), RETRY_MS.length - 1)]!;

export type SplitResult =
  | { ok: true; items: SplitItem[]; model: string }
  /** retry = try again later (network, quota, timeout); else Gemini answered but not usably. */
  | { ok: false; retry: boolean; error: string };

export async function splitGoods(deps: ClientDeps & { model: string }, input: SplitInput): Promise<SplitResult> {
  const r: CallResult = await generateBody(input.audio ? { ...deps, timeoutMs: AUDIO_TIMEOUT_MS } : deps, (model) => splitRequest(model, input));
  if (!r.ok) return { ok: false, retry: r.kind !== 'bad_json', error: r.error };
  const items = readSplit(r.json);
  if (!items) return { ok: false, retry: false, error: `not items: ${r.text.slice(0, 200)}` };
  return { ok: true, items, model: deps.model };
}
