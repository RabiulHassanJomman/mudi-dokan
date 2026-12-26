import { BACKOFF_503_MS } from '../client';
import { AUDIO_TIMEOUT_MS, checkedPrices, clipMime, readSplit, retryAfterMs, splitGoods, splitRequest, type SplitInput } from '../split';
import { fakeTime, mockFetch } from './mock';

const input: SplitInput = {
  goods: 'এক কেজি ময়দা, একটা কুক',
  said: 'তিনতলা মহিলা, বাকি নিয়েছে, এক কেজি ময়দা ৯০ টাকা একটা কুক ৯০ টাকা, ১৮০ টাকা, মোট বাকি',
  totalTaka: 180,
  knownProducts: ['ময়দা', 'কোক'],
  audio: null,
};
const AUDIO = { mimeType: 'audio/wav', base64: 'UklGRgAAAAA=' };
const ITEMS = [
  { product: 'ময়দা', quantity: 1, unit: 'kg', unitPrice: null, total: null },
  { product: 'কোক', quantity: 1, unit: 'piece', unitPrice: null, total: null },
];
const deps = (fetch: ReturnType<typeof mockFetch>['fetch'], t = fakeTime()) => ({ apiKey: 'k', model: 'gemini-3.5-flash-lite', fetch, now: t.now, sleep: t.sleep });

describe('splitRequest', () => {
  it('sends the goods, the sentence said, the total and the known products; JSON schema, temperature 0', () => {
    const r = splitRequest('gemini-3.5-flash-lite', input);
    const text = r.contents[0]!.parts[0]!.text;
    expect(text).toContain('goods: এক কেজি ময়দা, একটা কুক');
    expect(text).toContain('said: তিনতলা মহিলা');
    expect(text).toContain('total: 180 টাকা');
    expect(text).toContain('known products: ময়দা, কোক');
    expect(r.generationConfig).toMatchObject({ temperature: 0, responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: 'minimal' } });
    expect(r.systemInstruction.parts[0]!.text).toMatch(/Never work a price out from the total/);
  });
  it('asks for products, quantities and the price said for each (Dec 23), never multiplied', () => {
    for (const audio of [null, AUDIO]) {
      const r = splitRequest('m', { ...input, audio });
      const props = (r.generationConfig.responseJsonSchema as { properties: { items: { items: { properties: object; required: string[] } } } }).properties.items.items;
      expect(Object.keys(props.properties)).toEqual(['product', 'quantity', 'unit', 'price']);
      expect(props.required).toEqual(['product', 'quantity', 'unit', 'price']);
      const sys = r.systemInstruction.parts[0]!.text;
      expect(sys).not.toMatch(/unitPrice|per-item prices/);
      expect(sys).toMatch(/টাকা করে/);
    }
  });
  it('pack size, count and kind are kept, বক্স is a unit (Dec 26); examples name no real product (Gemini copied one into a list)', () => {
    for (const audio of [null, AUDIO]) {
      const r = splitRequest('m', { ...input, audio });
      const sys = r.systemInstruction.parts[0]!.text;
      expect(sys).toMatch(/Pack size and count/);
      expect(sys).toMatch(/box \(বক্স/);
      expect(sys).toMatch(/only one amount is said for a product it is always the quantity/);
      expect(sys).not.toMatch(/সাবান|ফ্রেশ|রূপচাঁদা/);
      expect(JSON.stringify(r.generationConfig.responseJsonSchema)).toContain('"box"');
    }
    expect(readSplit({ items: [{ product: 'ফোনডালো ছোট', quantity: 2, unit: 'box', price: null }] })).toEqual([{ product: 'ফোনডালো ছোট', quantity: 2, unit: 'box', unitPrice: null, total: null }]);
  });
  it('no "said" line when nothing was said or it is just the goods', () => {
    expect(splitRequest('m', { ...input, said: null }).contents[0]!.parts[0]!.text).not.toContain('said:');
    expect(splitRequest('m', { ...input, said: input.goods }).contents[0]!.parts[0]!.text).not.toContain('said:');
  });
  it('with the clip: the audio, the total and the known products; no goods or said text', () => {
    const r = splitRequest('gemini-3.5-flash-lite', { ...input, audio: AUDIO });
    const parts = r.contents[0]!.parts as Array<{ text?: string; inlineData?: unknown }>;
    expect(parts[0]).toEqual({ inlineData: { mimeType: 'audio/wav', data: 'UklGRgAAAAA=' } });
    const text = parts.map((p) => p.text ?? '').join('\n');
    expect(text).toContain('total: 180 টাকা');
    expect(text).toContain('known products: ময়দা, কোক');
    expect(text).not.toContain('goods:');
    expect(text).not.toContain('said:');
    expect(text).not.toContain('ময়দা, একটা কুক');
    expect(r.systemInstruction.parts[0]!.text).toMatch(/audio/);
  });
  it('the kind of entry is named: বাকি by default, নগদ বিক্রি, মাল কেনা, খরচ (things, not only products)', () => {
    const sys = (kind?: SplitInput['kind'], audio: SplitInput['audio'] = null) => splitRequest('m', { ...input, kind, audio }).systemInstruction.parts[0]!.text;
    expect(sys()).toContain('বাকি (credit)');
    expect(sys('sale', AUDIO)).toContain('নগদ বিক্রি (cash sale)');
    expect(sys('purchase')).toContain('মাল কেনা (stock bought for the shop)');
    expect(sys('expense', AUDIO)).toContain('খরচ (shop expense)');
    expect(sys('expense')).toMatch(/not only products/);
    expect(sys('sale')).not.toContain('বাকি');
    const parts = splitRequest('m', { ...input, kind: 'sale', audio: AUDIO }).contents[0]!.parts as Array<{ text?: string }>;
    expect(parts[1]!.text).toContain('audio: the নগদ বিক্রি above');
  });
  it('a 2.x model gets thinkingBudget 0', () => {
    expect(splitRequest('gemini-2.5-flash-lite', input).generationConfig.thinkingConfig).toEqual({ thinkingBudget: 0 });
  });
});

describe('readSplit', () => {
  it('keeps the items; unknown units and bad numbers become null; unitPrice / total are never kept', () => {
    expect(readSplit({ items: ITEMS })).toEqual(ITEMS);
    expect(readSplit({ items: [{ product: 'ময়দা', quantity: 1, unit: 'kg', unitPrice: 90, total: 90 }] })).toEqual([ITEMS[0]]);
    expect(readSplit({ items: [{ product: ' আচার ', quantity: 2, unit: 'jar', unitPrice: -1, total: 'x' }] })).toEqual([
      { product: 'আচার', quantity: 2, unit: null, unitPrice: null, total: null },
    ]);
  });
  it('a line with no product is dropped; quantity 0 is "not said"', () => {
    expect(readSplit({ items: [{ product: '', quantity: 1 }, { product: 'ডিম', quantity: 0, unit: 'dozen' }] })).toEqual([
      { product: 'ডিম', quantity: null, unit: 'dozen', unitPrice: null, total: null },
    ]);
  });
  it('an answer wrapped in a list is unwrapped; other shapes are null', () => {
    expect(readSplit([{ items: ITEMS }])).toEqual(ITEMS);
    expect(readSplit({ products: ITEMS })).toBeNull();
    expect(readSplit(null)).toBeNull();
  });
});

describe('splitGoods', () => {
  it('returns the items and the model', async () => {
    const { fetch } = mockFetch([{ answer: { items: ITEMS } }]);
    await expect(splitGoods(deps(fetch), input)).resolves.toEqual({ ok: true, items: ITEMS, model: 'gemini-3.5-flash-lite' });
  });
  it('network, quota and server errors: try again later', async () => {
    const down = mockFetch([{ throws: 'Network request failed' }]);
    await expect(splitGoods(deps(down.fetch), input)).resolves.toMatchObject({ ok: false, retry: true });
    const t = fakeTime();
    const busy = mockFetch([{ status: 503 }]);
    await expect(splitGoods(deps(busy.fetch, t), input)).resolves.toMatchObject({ ok: false, retry: true });
    expect(t.waits).toEqual(BACKOFF_503_MS);
  });
  it('an answer that is not items: not retried', async () => {
    const prose = mockFetch([{ text: 'Sure! Here is the JSON' }]);
    await expect(splitGoods(deps(prose.fetch), input)).resolves.toMatchObject({ ok: false, retry: false });
    const wrong = mockFetch([{ answer: { intent: 'baki' } }]);
    await expect(splitGoods(deps(wrong.fetch), input)).resolves.toMatchObject({ ok: false, retry: false });
  });
});

describe('the clip (Dec 18 fix)', () => {
  it('labelled by its real type: the recorder’s WAV, or the AAC it is turned into for Drive', () => {
    expect(clipMime('file:///data/voice_1.wav')).toBe('audio/wav');
    expect(clipMime('file:///data/voice_1.WAV')).toBe('audio/wav');
    expect(clipMime('file:///data/voice_1.aac')).toBe('audio/aac');
  });
  it('audio gets 30 s to answer; text keeps the usual limit', async () => {
    const t = fakeTime();
    const never = { fetch: () => new Promise<never>(() => {}) };
    const slow = (audio: SplitInput['audio']) => {
      const waits: number[] = [];
      const real = global.setTimeout;
      jest.spyOn(global, 'setTimeout').mockImplementation(((fn: () => void, ms: number) => {
        waits.push(ms);
        return real(fn, 0);
      }) as never);
      return splitGoods({ apiKey: 'k', model: 'm', fetch: never.fetch as never, now: t.now, sleep: t.sleep }, { ...input, audio }).then((r) => {
        jest.restoreAllMocks();
        return { r, waits };
      });
    };
    const a = await slow(AUDIO);
    expect(a.r).toMatchObject({ ok: false, retry: true });
    expect(a.waits).toContain(AUDIO_TIMEOUT_MS);
    expect(AUDIO_TIMEOUT_MS).toBe(30_000);
    const b = await slow(null);
    expect(b.waits).not.toContain(AUDIO_TIMEOUT_MS);
  });
  it('tries again after 30 s, then 5 min, 30 min, 2 h', () => {
    expect([1, 2, 3, 4, 9].map(retryAfterMs)).toEqual([30_000, 5 * 60_000, 30 * 60_000, 2 * 3_600_000, 2 * 3_600_000]);
  });
});

describe('prices (Dec 23): only what was said', () => {
  const read = (items: object[]) => readSplit({ items })!;
  const two = read([{ product: 'ময়দা', quantity: 1, unit: 'kg', price: 90 }, { product: 'কোক', quantity: 1, unit: 'piece', price: 90 }]);
  const prices = (l: { price?: number }[]) => l.map((i) => i.price);
  it('reads price; 0, null or text = none', () => {
    expect(prices(two)).toEqual([90, 90]);
    expect(prices(read([{ product: 'ক', price: 0 }, { product: 'খ', price: null }, { product: 'গ', price: '৫' }]))).toEqual([undefined, undefined, undefined]);
  });
  const list = (...p: (number | null)[]) => read(p.map((price, k) => ({ product: `জিনিস ${k}`, price })));
  it('prices that only add up to the total are not kept: Gemini may have split it', () =>
    expect(prices(checkedPrices(list(60, 40), 'চাল, ডাল'))).toEqual([undefined, undefined]));
  it('exactly the confirmed prices: Gemini’s pairing', () => {
    expect(prices(checkedPrices(two, 'ময়দা ৯০ টাকা, কোক ৯০ টাকা'))).toEqual([90, 90]);
    expect(prices(checkedPrices(list(30, 40), 'লবণ ৪০ টাকা, মরিচ ৩০ টাকা'))).toEqual([30, 40]);
  });
  it('misheard, left out or added by Gemini: the card’s price, as said', () => {
    expect(prices(checkedPrices(list(50, 59, 60), 'টুথপেস্ট ৫০ টাকা, দুধ ৯৫ টাকা, চিনি ৬০ টাকা'))).toEqual([50, 95, 60]);
    expect(prices(checkedPrices(list(null, null), 'চাল ৬০ টাকা, ডাল ৪০ টাকা'))).toEqual([60, 40]);
    expect(prices(checkedPrices(list(60, 40), 'চাল ৬০ টাকা, ডাল'))).toEqual([60, undefined]);
  });
  it('another number of products than on the card: only confirmed prices, each once', () =>
    expect(prices(checkedPrices(list(60, 60, 25), 'চাল ৬০ টাকা, ডাল ৪০ টাকা'))).toEqual([60, undefined, undefined]));
  it('one product given the whole total ("১৬ টা ডিম ২০০ টাকা"): dropped', () =>
    expect(prices(checkedPrices(list(200), '১৬ টা ডিম'))).toEqual([undefined]));
});
