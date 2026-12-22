/** Android mode: the heard customer name is matched to the shop's list. */
import { entryFromFixed } from '../entry';
import { matchCustomer, readKeyboardText, similarCustomers, sureCustomer } from '../keyboard';

const list = ['সাজু', 'আব্দুল করিম', 'রহিম', 'সুমি', 'শফিক'];

it.each([
  ['সাজু', 'সাজু'], // exact
  ['সাজুর', 'সাজু'], // case ending
  ['সাজুকে', 'সাজু'],
  ['শাজু', 'সাজু'], // sounds the same
  ['রহীম', 'রহিম'],
  ['সফিক', 'শফিক'],
  ['আবদুল করিম', 'আব্দুল করিম'], // close spelling
  ['কোরিম', 'কোরিম'], // not close enough to any one name: kept, the card asks
  ['মোস্তফা', 'মোস্তফা'], // nobody like it: a new customer, the card asks
])('%s → %s', (heard, name) => {
  expect(matchCustomer(heard, list, {})).toBe(name);
});

it('a learned alias wins', () => {
  expect(matchCustomer('কোরিম', list, { কোরিম: 'আব্দুল করিম' })).toBe('আব্দুল করিম');
});

it('two names equally close: no guess', () => {
  expect(matchCustomer('রাজু', ['সাজু', 'কাজু'], {})).toBe('রাজু');
});

it('nothing heard, nothing matched', () => {
  expect(matchCustomer(undefined, list, {})).toBeUndefined();
  expect(matchCustomer('সাজু', [], {})).toBe('সাজু');
});

describe('in a sentence', () => {
  const { readKeyboardText } = jest.requireActual('../keyboard') as typeof import('../keyboard');
  it('the heard name becomes the listed customer', () => {
    expect(readKeyboardText('শাজু বাকি ১০০ টাকা', { knownCustomers: list }).customer).toBe('সাজু');
    expect(readKeyboardText('রহীমের ৫০ টাকা জমা', { knownCustomers: list }).customer).toBe('রহিম');
  });
  it('an alias spelling in the known list resolves to its customer', () => {
    const ctx = { knownCustomers: [...list, 'কোরিম'] };
    expect(readKeyboardText('কোরিম ৫০ টাকা জমা দিয়েছে', ctx, { কোরিম: 'আব্দুল করিম' }).customer).toBe('আব্দুল করিম');
  });
});

describe('Dec 22: a similar name is asked about, never taken silently', () => {
  it.each([
    ['মিনা', 'রিনা'],
    ['রানা', 'রানু'],
    ['সুমন', 'সুজন'],
    ['কামাল', 'জামাল'],
    ['আলী', 'আলম'],
    ['হাসান', 'হাসিনা'],
  ])('%s is not %s: the card asks, offering it first', (heard, similar) => {
    const known = [similar, 'মোস্তফা'];
    expect(sureCustomer(heard, known, {})).toBeNull();
    const cmd = readKeyboardText(`${heard} বাকি ১০০ টাকা`, { knownCustomers: known });
    expect(cmd.customer).toBe(heard);
    const e = entryFromFixed(cmd, { products: new Map(), knownCustomers: known })!;
    expect([e.customerOk, e.problems]).toEqual([false, ['customer_unknown']]);
    expect(similarCustomers(heard, known)[0]).toBe(similar);
  });

  it.each([
    ['সাজু', 'সাজু'],
    ['সাজুর', 'সাজু'],
    ['সাজুকে', 'সাজু'],
    ['শাজু', 'সাজু'], // শ ষ স
    ['রহীম', 'রহিম'], // ি ী
    ['সফিকের', 'শফিক'],
    ['আবদুল করিম', 'আব্দুল করিম'], // ্
  ])('sure: %s → %s', (heard, name) => {
    expect(sureCustomer(heard, list, {})).toBe(name);
  });

  it('two customers written the same but for ি / ী: no guess', () => {
    expect(sureCustomer('রিণা', ['রিনা', 'রীনা'], {})).toBeNull();
    expect(sureCustomer('রীনা', ['রিনা', 'রীনা'], {})).toBe('রীনা');
  });

  it('a spelling taught before is sure; a customer with exactly that name comes first', () => {
    expect(sureCustomer('মিনা', ['রিনা'], { মিনা: 'রিনা' })).toBe('রিনা');
    expect(sureCustomer('মিনা', ['রিনা', 'মিনা'], { মিনা: 'রিনা' })).toBe('মিনা');
  });

  it('chips: no repeats, at most three, nothing for a name like nobody', () => {
    expect(similarCustomers('রানা', ['রানু', 'রিনা', 'রনি', 'রানী', 'মোস্তফা'])).toHaveLength(3);
    expect(similarCustomers('মোস্তফা', list)).toEqual([]);
    expect(similarCustomers('', list)).toEqual([]);
  });
});
