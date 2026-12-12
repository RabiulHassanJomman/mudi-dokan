/** নাম বদলানো: a বাকি customer's name, typed (✏️) or said ("সাজুর নাম বদলে সাজ্জাদ"). */
import { renameAsk, renameCheck, renameFromSaid, renameWords } from '../rename';

const known = ['সাজু', 'তিন তলার মহিলা', 'করিম', 'দোকানের তিন তলা'];

describe('renameCheck (before saving)', () => {
  it('tidies spaces and keeps the new name', () => {
    expect(renameCheck('  সাজ্জাদ   ভাই ', 'সাজু', known)).toEqual({ ok: true, name: 'সাজ্জাদ ভাই' });
  });
  it('an empty name is not kept', () => {
    expect(renameCheck('   ', 'সাজু', known)).toEqual({ ok: false, problem: 'নতুন নাম লিখুন বা বলুন।' });
  });
  it('the same name: nothing to change', () => {
    expect(renameCheck('সাজু', 'সাজু', known)).toEqual({ ok: false, problem: 'নাম একই আছে। নতুন নাম দিন।' });
  });
  it('another customer already has it', () => {
    expect(renameCheck('করিম', 'সাজু', known)).toEqual({ ok: false, problem: 'করিম নামে আগেই একজন আছে। অন্য নাম দিন।' });
  });
  it('digits are allowed (two people with one name: "করিম ২")', () => {
    expect(renameCheck('করিম ২', 'করিম', known)).toEqual({ ok: true, name: 'করিম ২' });
  });
});

describe('renameFromSaid (voice command)', () => {
  it('"সাজুর নাম বদলে সাজ্জাদ রাখো"', () => {
    expect(renameFromSaid('সাজুর নাম বদলে সাজ্জাদ রাখো', known, {})).toEqual({ from: 'সাজু', to: 'সাজ্জাদ' });
  });
  it('"সাজু এর নাম সাজ্জাদ ভাই করো": a two-word new name', () => {
    expect(renameFromSaid('সাজু এর নাম সাজ্জাদ ভাই করো', known, {})).toEqual({ from: 'সাজু', to: 'সাজ্জাদ ভাই' });
  });
  it('a long old name: "দোকানের তিন তলার নাম পাল্টে রফিক দাও"', () => {
    expect(renameFromSaid('দোকানের তিন তলার নাম পাল্টে রফিক দাও', known, {})).toEqual({ from: 'দোকানের তিন তলা', to: 'রফিক' });
  });
  it('the old name through an alias', () => {
    expect(renameFromSaid('সাজ্জাদের নাম বদলে সাজু ভাই', known, { সাজ্জাদ: 'সাজু' })).toEqual({ from: 'সাজু', to: 'সাজু ভাই' });
  });
  it('no "নাম": not a rename', () => {
    expect(renameFromSaid('সাজু ২০০ টাকা বাকি', known, {})).toBeNull();
  });
  it('unknown old name: not a rename', () => {
    expect(renameFromSaid('রহিমের নাম বদলে রফিক', known, {})).toBeNull();
  });
  it('on a customer’s screen the old name may be left out: "নাম বদলে সাজ্জাদ"', () => {
    expect(renameFromSaid('নাম বদলে সাজ্জাদ', known, {}, 'সাজু')).toEqual({ from: 'সাজু', to: 'সাজ্জাদ' });
  });
  it('"নাম …" with no customer chosen: not a rename', () => {
    expect(renameFromSaid('নাম বদলে সাজ্জাদ', known, {})).toBeNull();
  });
  it('no new name said: not a rename', () => {
    expect(renameFromSaid('সাজুর নাম বদলাও', known, {})).toBeNull();
  });
});

describe('words', () => {
  it('asks before saving', () => {
    expect(renameAsk('সাজু', 'সাজ্জাদ')).toBe('সাজু এর নাম বদলে সাজ্জাদ রাখবো?');
  });
  it('says what to do in the sheet', () => {
    expect(renameWords('সাজু')).toBe('সাজু এর নাম বদলান। নতুন নাম লিখুন, বা মাইক চেপে বলুন। তারপর রাখুন চাপুন।');
  });
});
