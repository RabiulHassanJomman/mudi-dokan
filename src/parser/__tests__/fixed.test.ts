import { parseFixed, type FixedCommand, type FixedContext } from '../fixed';

const nfc = <T>(v: T): T => JSON.parse(JSON.stringify(v).normalize('NFC')) as T;

type Expected = Partial<Pick<FixedCommand, 'kind' | 'customer' | 'goods' | 'amount' | 'problems'>>;

/** A complete command: no problems, and no customer / amount beyond what is expected. */
function ok(text: string, expected: Expected, ctx?: FixedContext): void {
  const r = parseFixed(text, ctx);
  expect({ kind: r.kind, customer: r.customer, goods: r.goods, amount: r.amount, problems: r.problems }).toEqual(
    nfc({ goods: '', problems: [], ...expected }),
  );
}

const bad = (text: string, expected: Expected, ctx?: FixedContext) => expect(parseFixed(text, ctx)).toMatchObject(nfc(expected));

const shop: FixedContext = {
  knownProducts: ['আদা', 'চাল', 'আটা', 'আলু', 'লাক্স সাবান', 'সয়াবিন তেল'],
  productAliases: { চাউল: 'চাল', 'তীর তেল': 'সয়াবিন তেল' },
  knownCustomers: ['সাজু', 'আব্দুল করিম', 'সাগর'],
};

describe('বাকি / নগদ goods: one text, as said, with quantities', () => {
  it('the whole list in one field; the customer and the টাকা total', () => {
    ok('সাজু বাকি নিয়েছে ২ কেজি আটা, ৫ কেজি চাল, ২ লিটার তেল, ২ টা চিপস ৫০০ টাকা', {
      kind: 'baki', customer: 'সাজু', goods: '২ কেজি আটা, ৫ কেজি চাল, ২ লিটার তেল, ২ টা চিপস', amount: 500 }, shop);
    ok('নগদ বিক্রি ২ কেজি আটা, ৫ কেজি চাল ৬০০ টাকা', { kind: 'cash_sale', goods: '২ কেজি আটা, ৫ কেজি চাল', amount: 600 }, shop);
  });
  it('Google’s digits come back as Bangla; number words stay as said', () => {
    ok('সাজু বাকি 2 কেজি আটা 300 টাকা', { kind: 'baki', customer: 'সাজু', goods: '২ কেজি আটা', amount: 300 }, shop);
    ok('নগদ বিক্রি দুই কেজি আটা আর এক প্যাকেট চিপস 300 টাকা', { kind: 'cash_sale', goods: 'দুই কেজি আটা, এক প্যাকেট চিপস', amount: 300 });
  });
  it('known product names do not split the text', () => {
    ok('সাজু বাকি নিয়েছে আদা চাল আটা ১০০ টাকা', { kind: 'baki', customer: 'সাজু', goods: 'আদা চাল আটা', amount: 100 }, shop);
  });
  it('goods with a quantity said before নগদ are goods, not a buyer', () => {
    ok('২ কেজি আটা নগদ বিক্রি ১২০ টাকা', { kind: 'cash_sale', goods: '২ কেজি আটা', amount: 120 });
  });
  it('কেনা still takes one product: "পোলাওর চাল" stays one', () => {
    ok('১০০০ টাকার পোলাওর চাল কেনা হয়েছে', { kind: 'purchase', goods: 'পোলাওর চাল', amount: 1000 }, { knownProducts: ['চাল'] });
  });
});

describe('the four formats', () => {
  it('বাকি sale', () => {
    ok('সাজু বাকি নিয়েছে আদা, চাল, আটা ১০০ টাকা', { kind: 'baki', customer: 'সাজু', goods: 'আদা, চাল, আটা', amount: 100 });
  });
  it('নগদ sale', () => {
    ok('নগদ বিক্রি আদা, চাল ১০০ টাকা', { kind: 'cash_sale', goods: 'আদা, চাল', amount: 100 });
  });
  it('stock bought', () => {
    ok('১০০০ টাকার আলু কেনা হয়েছে', { kind: 'purchase', goods: 'আলু', amount: 1000 });
  });
  it('জমা', () => {
    ok('সাজু ৫০ টাকা জমা দিয়েছে', { kind: 'joma', customer: 'সাজু', amount: 50 });
  });
  it('নগদ with only the amount', () => {
    ok('নগদ বিক্রি ১০০ টাকা', { kind: 'cash_sale', amount: 100 });
    ok('নগদ ১০০ টাকা', { kind: 'cash_sale', amount: 100 });
    ok('১০০ টাকা নগদ বিক্রি হলো', { kind: 'cash_sale', amount: 100 });
  });
  it('বাকি with only the name and the amount', () => {
    ok('সাজু বাকি ১০০ টাকা', { kind: 'baki', customer: 'সাজু', amount: 100 });
    ok('সাজু ১০০ টাকা বাকি নিয়েছে', { kind: 'baki', customer: 'সাজু', amount: 100 });
    ok('সাজু বাকি নিয়েছে ১০০ টাকা', { kind: 'baki', customer: 'সাজু', amount: 100 });
    ok('আব্দুল করিম ভাই বাকি নিলো পাঁচশ টাকা', { kind: 'baki', customer: 'আব্দুল করিম', amount: 500 }, shop);
  });
});

describe('how speech-to-text writes it', () => {
  it('no commas: the goods stay one run of words, as said (names and aliases are not split out)', () => {
    ok('নগদ বিক্রি মসুর ডাল চাল ১০০ টাকা', { kind: 'cash_sale', goods: 'মসুর ডাল চাল', amount: 100 }, shop);
    ok('নগদ বিক্রি লাক্স সাবান চাউল তীর তেল ৩০০ টাকা', { kind: 'cash_sale', goods: 'লাক্স সাবান চাউল তীর তেল', amount: 300 }, shop);
  });
  it('আর / এবং separate goods', () => {
    ok('নগদ বিক্রি পেঁয়াজ আর রসুন এবং মরিচ ৮০ টাকা', { kind: 'cash_sale', goods: 'পেঁয়াজ, রসুন, মরিচ', amount: 80 });
  });
  it('বাকী, বাকিতে, নগদে', () => {
    ok('সাজু বাকী নিছে চাল ১০০ টাকা', { kind: 'baki', customer: 'সাজু', goods: 'চাল', amount: 100 });
    ok('সাজু বাকিতে চাল নিল ১০০ টাকা', { kind: 'baki', customer: 'সাজু', goods: 'চাল', amount: 100 });
    ok('নগদে চাল বিক্রি ১০০ টাকা', { kind: 'cash_sale', goods: 'চাল', amount: 100 });
  });
  it.each([
    ['100 টাকা', 100],
    ['১,৫০০ টাকা', 1500],
    ['একশ টাকা', 100],
    ['একশো টাকা', 100],
    ['এক হাজার পাঁচশ টাকা', 1500],
    ['দেড় হাজার টাকা', 1500],
    ['সাড়ে তিনশ টাকা', 350],
    ['১০০ টাকার', 100],
    ['১০০ টাকা।', 100],
    ['৳১০০', 100],
    ['১০০৳', 100],
    ['১২.৫০ টাকা', 12.5],
  ])('amount "%s"', (said, amount) => {
    ok(`নগদ বিক্রি চাল ${said}`, { kind: 'cash_sale', goods: 'চাল', amount });
  });
  it('মোট before the amount is not a goods name', () => {
    ok('সাজু বাকি নিয়েছে চাল ডাল মোট ৫০০ টাকা', { kind: 'baki', customer: 'সাজু', goods: 'চাল ডাল', amount: 500 });
  });
  it('a quantity stays with the goods, only the number before টাকা is money', () => {
    ok('নগদ বিক্রি চাল ২ কেজি, ডাল ১২০ টাকা', { kind: 'cash_sale', goods: 'চাল ২ কেজি, ডাল', amount: 120 });
  });
});

describe('customer names', () => {
  it('honorifics are dropped', () => {
    ok('সাজু ভাই বাকি নিয়েছে চাল ১০০ টাকা', { kind: 'baki', customer: 'সাজু', goods: 'চাল', amount: 100 });
    ok('সুমি আপা ৫০ টাকা জমা দিয়েছে', { kind: 'joma', customer: 'সুমি', amount: 50 });
  });
  it('several words', () => {
    ok('আব্দুল করিম বাকি নিয়েছে চাল ১০০ টাকা', { kind: 'baki', customer: 'আব্দুল করিম', goods: 'চাল', amount: 100 }, shop);
  });
  it('কে / র / ের endings', () => {
    ok('সাজুকে বাকি চাল ১০০ টাকা', { kind: 'baki', customer: 'সাজু', goods: 'চাল', amount: 100 });
    ok('সাজুর বাকি চাল ১০০ টাকা', { kind: 'baki', customer: 'সাজু', goods: 'চাল', amount: 100 }, shop);
    ok('করিমের ৫০ টাকা জমা', { kind: 'joma', customer: 'করিম', amount: 50 });
  });
  it('a known name ending in র is not cut', () => {
    ok('সাগর ৫০ টাকা জমা দিয়েছে', { kind: 'joma', customer: 'সাগর', amount: 50 }, shop);
    ok('সাগর ৫০ টাকা জমা দিয়েছে', { kind: 'joma', customer: 'সাগর', amount: 50 });
  });
  it('নগদ with a buyer', () => {
    ok('সাজু নগদ নিয়েছে চাল ১০০ টাকা', { kind: 'cash_sale', customer: 'সাজু', goods: 'চাল', amount: 100 });
  });
  it('known goods said before নগদ are goods, not a buyer', () => {
    ok('চাল ডাল নগদ বিক্রি ১০০ টাকা', { kind: 'cash_sale', goods: 'চাল ডাল', amount: 100 }, { knownProducts: ['চাল', 'ডাল'] });
  });
  it('আজ is not part of a name or the goods', () => {
    ok('আজ সাজু ৫০ টাকা জমা দিয়েছে', { kind: 'joma', customer: 'সাজু', amount: 50 });
    ok('আজকে ১০০০ টাকার আলু কিনলাম', { kind: 'purchase', goods: 'আলু', amount: 1000 });
  });
});

describe('ask again', () => {
  it('missing customer', () => {
    bad('বাকি নিয়েছে চাল ১০০ টাকা', { kind: 'baki', problems: ['no_customer'] });
    bad('৫০ টাকা জমা দিয়েছে', { kind: 'joma', problems: ['no_customer'] });
  });
  it('missing goods', () => {
    bad('১০০০ টাকার কেনা হয়েছে', { kind: 'purchase', problems: ['no_goods'] });
  });
  it('missing amount: a number without টাকা is not money', () => {
    bad('সাজু বাকি নিয়েছে চাল', { kind: 'baki', customer: 'সাজু', goods: 'চাল', problems: ['no_amount'] });
    bad('নগদ বিক্রি চাল ১০০', { kind: 'cash_sale', problems: ['no_amount'] });
    bad('সাজু ০ টাকা জমা দিয়েছে', { kind: 'joma', problems: ['no_amount'] });
  });
  it('two amounts', () => {
    const r = parseFixed('নগদ বিক্রি চাল ১০০ টাকা ডাল ৫০ টাকা');
    expect(r.problems).toEqual(['two_amounts']);
    expect(r.amount).toBeUndefined();
  });
  it('কেনা: several goods with quantities in one text, like বাকি / নগদ', () => {
    ok('১০০০ টাকার আলু আর চাল কেনা হয়েছে', { kind: 'purchase', goods: 'আলু, চাল', amount: 1000 });
    ok('২ কেজি আটা, ৫ কেজি চাল কেনা ৬০০ টাকা', { kind: 'purchase', goods: '২ কেজি আটা, ৫ কেজি চাল', amount: 600 }, shop);
    ok('আজকে 10 কেজি চাউল কিনলাম 650 টাকা', { kind: 'purchase', goods: '১০ কেজি চাউল', amount: 650 }, shop);
  });
  it.each(['সাজু বাকি ৫০ টাকা জমা দিয়েছে', 'নগদ ১০০০ টাকার আলু কেনা', 'সাজু নগদ বাকি চাল ১০০ টাকা'])('two types: %s', (text) => {
    bad(text, { kind: null, problems: ['two_types'] });
  });
  it.each(['', 'সাজুর কত', 'চাল ১০০ টাকা', 'আজকের হিসাব'])('no format: "%s"', (text) => {
    bad(text, { kind: null, goods: '', problems: ['no_match'] });
  });
  it('questions are not entries', () => {
    bad('সাজুর বাকি কত', { kind: null, problems: ['no_match'] });
    bad('মোট কত বাকি', { kind: null, problems: ['no_match'] });
  });
});

it('keeps what was said', () => {
  expect(parseFixed('নগদ বিক্রি চাল ১০০ টাকা।')).toMatchObject({ raw: 'নগদ বিক্রি চাল ১০০ টাকা।', normalized: 'নগদ বিক্রি চাল 100 টাকা'.normalize('NFC') });
});

describe('real recognizer output (A5, Mac Bangla voice on the Pixel 7, Nov 27)', () => {
  it('সাড়ে তিনশো written as "সাড়ে 300"', () => {
    ok('হোসাইন বাকি সাড়ে 300 টাকা', { kind: 'baki', customer: 'হোসাইন', amount: 350 });
  });
  it('এক হাজার দুইশো written as "১০০০ ২০০"', () => {
    ok('কাউসার স্টোর বাকি ১০০০ ২০০ টাকা', { kind: 'baki', customer: 'কাউসার স্টোর', amount: 1200 });
  });
  it('"বিক্রিতে" is not goods', () => {
    ok('নগদ বিক্রিতে সাবান ১২০ টাকা', { kind: 'cash_sale', goods: 'সাবান', amount: 120 });
  });
  it('digits for numbers', () => {
    ok('সাজু 50 টাকা জমা দিয়েছে', { kind: 'joma', customer: 'সাজু', amount: 50 });
    ok('১০০০ টাকার আলু কেনা হয়েছে', { kind: 'purchase', goods: 'আলু', amount: 1000 });
  });
});

describe('কেনা heard as "কেন" / "কিনা" (debug log, Pixel 7, Nov 28)', () => {
  it('at the end of a "… টাকার …" sentence it is কেনা', () => {
    expect(parseFixed('১০০০ টাকার আলু কেন')).toMatchObject({ kind: 'purchase', goods: 'আলু', amount: 1000, problems: [] });
    expect(parseFixed('১০০ টাকার আলু কিনা হয়েছে')).toMatchObject({ kind: 'purchase', goods: 'আলু', amount: 100, problems: [] });
    expect(parseFixed('৫০০ টাকার চাল কেনো হইছে।')).toMatchObject({ kind: 'purchase', goods: 'চাল', amount: 500, problems: [] });
    // the goods misheard too ("আলু" → "হল", a filler word): still a purchase; the card asks which goods
    expect(parseFixed('১০০০ টাকার হল কেন')).toMatchObject({ kind: 'purchase', amount: 1000, problems: ['no_goods'] });
  });

  it('elsewhere "কেন" / "কিনা" stay what they are', () => {
    // no "টাকার"
    expect(parseFixed('চাল আছে কিনা').kind).toBeNull();
    // not at the end
    expect(parseFixed('কিনা ১০০ টাকার আলু').kind).toBeNull();
    // another type word: not turned into a second one
    expect(parseFixed('সাজু ১০০ টাকার চাল বাকি নিল কেন').kind).toBe('baki');
  });
});

describe('more mishearings from the debug log (Pixel 7, Nov 27–28)', () => {
  const ctx: FixedContext = { knownCustomers: ['সাজু'], knownProducts: ['আলু', 'চাল', 'আটা', 'ময়দা', 'সুজি', 'টুথপেস্ট'] };

  it('বাকি heard as বাঁকে / পাখি / মাকে / ভাগে (an amount, no other type word)', () => {
    expect(parseFixed('সাজুর বাঁকে ৫০ টাকা', ctx)).toMatchObject({ kind: 'baki', customer: 'সাজু', amount: 50, problems: [] });
    expect(parseFixed('সাজু পাখি ৫০ টাকা', ctx)).toMatchObject({ kind: 'baki', customer: 'সাজু', amount: 50, problems: [] });
    expect(parseFixed('সাজুর পাখি ৫০ টাকা', ctx)).toMatchObject({ kind: 'baki', customer: 'সাজু', amount: 50, problems: [] });
    expect(parseFixed('সাজু মাকে নিয়েছে ৫০ টাকা', ctx)).toMatchObject({ kind: 'baki', customer: 'সাজু', amount: 50, problems: [] });
    expect(parseFixed('সাজু মাকে নিয়েছে আধা চাল ১০০ টাকা', ctx)).toMatchObject({ kind: 'baki', customer: 'সাজু', amount: 100 });
    expect(parseFixed('সাজুর ভাগে ৫০ টাকা', ctx)).toMatchObject({ kind: 'baki', customer: 'সাজু', amount: 50, problems: [] });
    expect(parseFixed('সাজু বাঁকে নিয়েছে কাল আটা ময়দা সুজি ১০০ টাকা', ctx)).toMatchObject({ kind: 'baki', customer: 'সাজু', amount: 100 });
  });

  it('...but not without an amount, or with another type word', () => {
    expect(parseFixed('পাখি', ctx).kind).toBeNull();
    expect(parseFixed('মাকে নিয়েছে', ctx).kind).toBeNull();
    expect(parseFixed('সাজু ৫০ টাকা জমা দিয়েছে মাকে', ctx).kind).toBe('joma');
  });

  it('name and বাকি written as one word', () => {
    expect(parseFixed('সাজুবাকে ১০০ টাকা', ctx)).toMatchObject({ kind: 'baki', customer: 'সাজু', amount: 100, problems: [] });
    expect(parseFixed('সাজুরবাকি ৫০ টাকা', ctx)).toMatchObject({ kind: 'baki', customer: 'সাজু', amount: 50, problems: [] });
    // বাকি alone is untouched
    expect(parseFixed('সাজু বাকি ৫০ টাকা', ctx)).toMatchObject({ kind: 'baki', customer: 'সাজু', amount: 50 });
  });

  it('নগদ heard as a place name', () => {
    expect(parseFixed('নবদ্বীপে ৪০০ টাকা', ctx)).toMatchObject({ kind: 'cash_sale', amount: 400, problems: [] });
    expect(parseFixed('নবদ্বীপে চাঁদ একশ টাকা', ctx)).toMatchObject({ kind: 'cash_sale', amount: 100 });
    expect(parseFixed('সাজু নগরদীপি ৫০ টাকা', ctx)).toMatchObject({ kind: 'cash_sale', amount: 50 });
    expect(parseFixed('নগর বিক্রি চাল ১০০ টাকা', ctx)).toMatchObject({ kind: 'cash_sale', goods: 'চাল', amount: 100, problems: [] });
    // নগর alone stays a word
    expect(parseFixed('নগর ১০০ টাকা', ctx).kind).toBeNull();
  });

  it('কেনা heard as "কেন" right before হয়েছে, anywhere in a sentence with টাকা', () => {
    expect(parseFixed('আলু কেন হয়েছে এক হাজার টাকা', ctx)).toMatchObject({ kind: 'purchase', goods: 'আলু', amount: 1000, problems: [] });
    expect(parseFixed('২০০ টাকা টুথপেস্ট কেন হয়েছে', ctx)).toMatchObject({ kind: 'purchase', goods: 'টুথপেস্ট', amount: 200, problems: [] });
    // no money: "কেন হয়েছে" (why did it happen) stays
    expect(parseFixed('চাল শেষ কেন হয়েছে', ctx).kind).toBeNull();
  });
});



describe('খরচ (Dec 14: said into the home 🎤 like a sale)', () => {
  it('what it was for + টাকা, খরচ anywhere', () => {
    ok('চা নাস্তা খরচ ৫০ টাকা', { kind: 'expense', goods: 'চা নাস্তা', amount: 50 }, shop);
    ok('খরচ রিকশা ভাড়া ৮০ টাকা', { kind: 'expense', goods: 'রিকশা ভাড়া', amount: 80 }, shop);
    ok('বিদ্যুৎ বিল ১২০০ টাকা খরচ হয়েছে', { kind: 'expense', goods: 'বিদ্যুৎ বিল', amount: 1200 }, shop);
    ok('দোকানের ভাড়া বাবদ 5000 টাকা খরচা করলাম', { kind: 'expense', goods: 'দোকানের ভাড়া', amount: 5000 }, shop);
  });
  it('ভাড়া / বিল / বেতন name a খরচ without the word খরচ', () => {
    ok('দোকান ভাড়া দিলাম ৩০০০ টাকা', { kind: 'expense', goods: 'দোকান ভাড়া', amount: 3000 }, shop);
    ok('কর্মচারীর বেতন ৮০০০ টাকা', { kind: 'expense', goods: 'কর্মচারীর বেতন', amount: 8000 }, shop);
    ok('ঘরভাড়া ২০০০ টাকা', { kind: 'expense', goods: 'ঘরভাড়া', amount: 2000 }, shop);
  });
  it('a hint word never turns another type into খরচ', () => {
    ok('সাজু বাকি নিয়েছে বিল ১০০ টাকা', { kind: 'baki', customer: 'সাজু', goods: 'বিল', amount: 100 }, shop);
    bad('ভাড়া কত', { kind: null, problems: ['no_match'] }, shop);
  });
  it('asks what it was for, and how much', () => {
    bad('খরচ ২০০ টাকা', { kind: 'expense', problems: ['no_goods'] }, shop);
    bad('চা খরচ', { kind: 'expense', problems: ['no_amount'] }, shop);
    bad('আজ খরচ কত', { kind: null, problems: ['no_match'] }, shop);
    bad('চাল কেনা খরচ ৫০০ টাকা', { kind: null, problems: ['two_types'] }, shop);
  });
});

describe('price each: the amount said is kept (Dec 20; replaces Dec 17 count × price)', () => {
  const ctx: FixedContext = { knownCustomers: ['মাইদুল', 'সাজু'], knownProducts: ['আচার', 'আটা'] };
  it('"<count> <goods> ১০ টাকা" is the total', () => {
    ok('মাইদুল দুইটা আচার ১০ টাকা বাকি', { kind: 'baki', customer: 'মাইদুল', goods: 'দুইটা আচার', amount: 10 }, ctx);
    ok('মাইদুল বাকি দুইটা আচার ১০ টাকা', { kind: 'baki', customer: 'মাইদুল', goods: 'দুইটা আচার', amount: 10 }, ctx);
  });
  it('"১০ টাকা করে" keeps ১০: never count × price', () => {
    ok('মাইদুল দুইটা আচার ১০ টাকা করে বাকি', { kind: 'baki', customer: 'মাইদুল', goods: 'দুইটা আচার', amount: 10 }, ctx);
    ok('মাইদুল ১০ টাকা করে দুইটা আচার বাকি', { kind: 'baki', customer: 'মাইদুল', goods: 'দুইটা আচার', amount: 10 }, ctx);
    ok('মাইদুল বাকি নিয়েছে ৩ টা আচার ১০ টাকা করে', { kind: 'baki', customer: 'মাইদুল', goods: '৩ টা আচার', amount: 10 }, ctx);
    ok('সাজু বাকি ২ কেজি আটা ৫৫ টাকা করে', { kind: 'baki', customer: 'সাজু', goods: '২ কেজি আটা', amount: 55 }, ctx);
    ok('নগদ বিক্রি দুইটা আচার ১০ টাকা করে', { kind: 'cash_sale', goods: 'দুইটা আচার', amount: 10 }, ctx);
    ok('দুইটা আচার ১০ টাকা করে কেনা', { kind: 'purchase', goods: 'দুইটা আচার', amount: 10 }, ctx);
  });
  it('"১০ টাকার দুইটা আচার" keeps ১০', () => {
    ok('মাইদুল ১০ টাকার দুইটা আচার বাকি', { kind: 'baki', customer: 'মাইদুল', goods: 'দুইটা আচার', amount: 10 }, ctx);
    ok('মাইদুল বাকি ১০ টাকার ২ টা আচার', { kind: 'baki', customer: 'মাইদুল', goods: '২ টা আচার', amount: 10 }, ctx);
  });
  it('the one count said with a price each is noted (eachCount), the amount is not changed', () => {
    expect(parseFixed('মাইদুল দুইটা আচার ১০ টাকা করে বাকি', ctx)).toMatchObject({ amount: 10, eachCount: 2 });
    expect(parseFixed('সাজু বাকি ২ কেজি আটা ৫৫ টাকা করে', ctx)).toMatchObject({ amount: 55, eachCount: 2 });
    expect(parseFixed('মাইদুল দুইটা আচার ১০ টাকা বাকি', ctx).eachCount).toBeUndefined();
    expect(parseFixed('মাইদুল বাকি আচার ১০ টাকা করে', ctx).eachCount).toBeUndefined();
    expect(parseFixed('সাজু বাকি ২ কেজি আটা, ৩ টা আচার ১০ টাকা করে', ctx).eachCount).toBeUndefined();
  });
  it('"১০০ টাকার আলু" and "১০০০ টাকার ২ কেজি" stay totals', () => {
    ok('১০০০ টাকার আলু কেনা হয়েছে', { kind: 'purchase', goods: 'আলু', amount: 1000 });
    ok('৫০০ টাকার ৫ কেজি চাল কেনা হয়েছে', { kind: 'purchase', goods: '৫ কেজি চাল', amount: 500 });
  });
  it('a price each with no count, or two counts, keeps the amount said', () => {
    ok('মাইদুল বাকি আচার ১০ টাকা করে', { kind: 'baki', customer: 'মাইদুল', goods: 'আচার', amount: 10 }, ctx);
    ok('সাজু বাকি ২ কেজি আটা, ৩ টা আচার ১০ টাকা করে', { kind: 'baki', customer: 'সাজু', goods: '২ কেজি আটা, ৩ টা আচার', amount: 10 }, ctx);
  });
});

describe('goods said before বাকি stay goods (Dec 17)', () => {
  const ctx: FixedContext = { knownCustomers: ['মাইদুল', 'কামরান', 'আব্দুল করিম'], knownProducts: ['আচার', 'ডিম'] };
  it('a count starts the goods', () => {
    ok('কামরান এক ডজন ডিম বাকি নিয়েছে ১৩০ টাকা', { kind: 'baki', customer: 'কামরান', goods: 'এক ডজন ডিম', amount: 130 }, ctx);
    ok('রহিম দুইটা আচার বাকি ২০ টাকা', { kind: 'baki', customer: 'রহিম', goods: 'দুইটা আচার', amount: 20 }, ctx);
  });
  it('a known product starts the goods', () => {
    ok('মাইদুল আচার বাকি ২০ টাকা', { kind: 'baki', customer: 'মাইদুল', goods: 'আচার', amount: 20 }, ctx);
  });
  it('a known customer is cut off the front', () => {
    ok('মাইদুল চানাচুর বাকি ২০ টাকা', { kind: 'baki', customer: 'মাইদুল', goods: 'চানাচুর', amount: 20 }, ctx);
    ok('আব্দুল করিম চানাচুর বাকি ২০ টাকা', { kind: 'baki', customer: 'আব্দুল করিম', goods: 'চানাচুর', amount: 20 }, ctx);
  });
  it('the goods before বাকি come first, then those after', () => {
    ok('মাইদুল দুইটা আচার বাকি আর ডিম ৫০ টাকা', { kind: 'baki', customer: 'মাইদুল', goods: 'দুইটা আচার, ডিম', amount: 50 }, ctx);
  });
  it('an amount or comma after the name ends it', () => {
    ok('সাজু ১০০ টাকার চাল বাকি নিল', { kind: 'baki', customer: 'সাজু', goods: 'চাল', amount: 100 });
    ok('বাবু, ৪ কেজি আটা বাকি ২০০ টাকা', { kind: 'baki', customer: 'বাবু', goods: '৪ কেজি আটা', amount: 200 });
  });
  it('unknown two-word names stay whole', () => {
    ok('কাউসার স্টোর বাকি ১০০০ ২০০ টাকা', { kind: 'baki', customer: 'কাউসার স্টোর', amount: 1200 });
  });
});

describe('more from the 30 real বাকি sentences (Dec 17)', () => {
  const ctx: FixedContext = { knownCustomers: ['ইকবাল', 'বাবু', 'মাইদুল', 'সাজু', 'তিন তলার মহিলা'], knownProducts: ['আটা', 'লবণ', 'সাবান'] };
  it('"নিয়ে আসছে / আসে / এসে", "নি আছে", "টাকা তে" are not goods', () => {
    ok('ইকবাল বাকি নিয়ে আসছে একটা আইসক্রিম ৫০ টাকা', { kind: 'baki', customer: 'ইকবাল', goods: 'একটা আইসক্রিম', amount: 50 }, ctx);
    ok('বাবু বাঁকে নিয়ে আসে, ৪ কেজি আটা, এক প্যাকেট নুডুলস ৮১০ টাকা', { kind: 'baki', customer: 'বাবু', goods: '৪ কেজি আটা, এক প্যাকেট নুডুলস', amount: 810 }, ctx);
    ok('মাইদুল বাকি নি আছে একটা চকলেট ১০ টাকা', { kind: 'baki', customer: 'মাইদুল', goods: 'একটা চকলেট', amount: 10 }, ctx);
    ok('সাজু মাকে নিয়ে আসছে হাফ কেজি লবণ ২০ টাকা', { kind: 'baki', customer: 'সাজু', goods: 'হাফ কেজি লবণ', amount: 20 }, ctx);
    ok('সাজু, মাকে নিয়ে এসে, ১৭৫ টাকা তে সাবান', { kind: 'baki', customer: 'সাজু', goods: 'সাবান', amount: 175 }, ctx);
    ok('সাজু বাকি নিয়ে গেছে চাল ১০০ টাকা', { kind: 'baki', customer: 'সাজু', goods: 'চাল', amount: 100 }, ctx);
  });
  it('"বাকিনি" is বাকি নি', () => {
    ok('সাজু বাকিনি আছে এক প্যাকেট মরিচ 35 টাকা', { kind: 'baki', customer: 'সাজু', goods: 'এক প্যাকেট মরিচ', amount: 35 }, ctx);
    ok('সাজু বাকিনিছে চাল ১০০ টাকা', { kind: 'baki', customer: 'সাজু', goods: 'চাল', amount: 100 }, ctx);
  });
  it('a known name said after বাকি', () => {
    ok('১৫ টাকা বাকি সাজু একটা বিস্কুট', { kind: 'baki', customer: 'সাজু', goods: 'একটা বিস্কুট', amount: 15 }, ctx);
    ok('বাকি তিন তলার মহিলা চাল ১০০ টাকা', { kind: 'baki', customer: 'তিন তলার মহিলা', goods: 'চাল', amount: 100 }, ctx);
    ok('বাকি সাজুর চাল ১০০ টাকা', { kind: 'baki', customer: 'সাজু', goods: 'চাল', amount: 100 }, ctx);
  });
  it('an unknown word after বাকি is not taken as the name', () => {
    bad('বাকি নিয়েছে চাল ১০০ টাকা', { kind: 'baki', goods: 'চাল', problems: ['no_customer'] }, ctx);
    bad('বাকি রহিম চাল ১০০ টাকা', { kind: 'baki', problems: ['no_customer'] }, ctx);
  });
  it('item prices then their sum: the sum is the total', () => {
    ok('তিনতলা মহিলা, বাকি নিয়েছে, এক কেজি ময়দা ৯০ টাকা একটা কুক ৯০ টাকা, ১৮০ টাকা, মোট বাকি', {
      kind: 'baki', customer: 'তিনতলা মহিলা', goods: 'এক কেজি ময়দা, একটা কুক', amount: 180 }, ctx); // the app's matchCustomer makes it তিন তলার মহিলা
    ok('সাজু বাকি চাল ৬০ টাকা ডাল ৪০ টাকা ১০০ টাকা', { kind: 'baki', customer: 'সাজু', goods: 'চাল, ডাল', amount: 100 }, ctx);
  });
  it('"মোট" before one amount makes it the total', () => {
    ok('সাজু বাকি চাল ৬০ টাকা ডাল ৫০ টাকা মোট ১০০ টাকা', { kind: 'baki', customer: 'সাজু', goods: 'চাল, ডাল', amount: 100 }, ctx);
    ok('নগদ বিক্রি চাল ৬০ টাকা ডাল ৪০ টাকা টোটাল ১০০ টাকা', { kind: 'cash_sale', goods: 'চাল, ডাল', amount: 100 }, ctx);
  });
  it('two amounts that don’t add up still ask', () => {
    bad('সাজু বাকি চাল ৬০ টাকা ডাল ৪০ টাকা', { kind: 'baki', problems: ['two_amounts'] }, ctx);
    bad('সাজু বাকি চাল ৬০ টাকা ডাল ৪০ টাকা ১২০ টাকা', { kind: 'baki', problems: ['two_amounts'] }, ctx);
    bad('সাজু বাকি মোট ৬০ টাকা মোট ৪০ টাকা', { kind: 'baki', problems: ['two_amounts'] }, ctx);
  });
});
