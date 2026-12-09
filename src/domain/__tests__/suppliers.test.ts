import {
  callAsk,
  cleanPhone,
  phoneShown,
  phoneWords,
  supplierCheck,
  supplierFromSaid,
  supplierSaveAsk,
  suppliersWords,
  notFoundWords,
} from '../suppliers';

describe('cleanPhone', () => {
  it('Bangla or English digits, spaces and dashes → plain digits', () => {
    expect(cleanPhone('০১৭১২-৩৪৫ ৬৭৮')).toBe('01712345678');
    expect(cleanPhone('01712 345678')).toBe('01712345678');
  });
  it('+880 / 880 in front → the local 0', () => {
    expect(cleanPhone('+8801712345678')).toBe('01712345678');
    expect(cleanPhone('8801712345678')).toBe('01712345678');
  });
  it('a landline or short code is kept as typed (5–15 digits)', () => {
    expect(cleanPhone('02-9123456')).toBe('029123456');
    expect(cleanPhone('16216')).toBe('16216');
  });
  it('too short, too long, or letters: not a number', () => {
    expect(cleanPhone('1234')).toBeNull();
    expect(cleanPhone('0171234567890123')).toBeNull();
    expect(cleanPhone('০১৭ক১২')).toBeNull();
    expect(cleanPhone('')).toBeNull();
  });
});

describe('showing and saying a number', () => {
  it('a mobile number in two groups, Bangla digits', () => {
    expect(phoneShown('01712345678')).toBe('০১৭১২-৩৪৫৬৭৮');
    expect(phoneShown('029123456')).toBe('০২৯১২৩৪৫৬');
  });
  it('TTS says each digit', () => {
    expect(phoneWords('01712345678')).toBe('০ ১ ৭ ১ ২, ৩ ৪ ৫ ৬ ৭ ৮');
  });
});

describe('supplierFromSaid: a name said to call', () => {
  const known = ['রহিম ট্রেডার্স', 'করিম ভাই', 'মেঘনা ডিলার'];
  it('the name alone, or with call words', () => {
    expect(supplierFromSaid(['রহিম ট্রেডার্স'], known)).toBe('রহিম ট্রেডার্স');
    expect(supplierFromSaid(['করিম ভাইকে ফোন দাও'], known)).toBe('করিম ভাই');
    expect(supplierFromSaid(['মেঘনা ডিলারকে কল করো'], known)).toBe('মেঘনা ডিলার');
  });
  it('a near spelling when only one name is close', () => {
    expect(supplierFromSaid(['মেঘনা ডিলারে ফোন করুন'], known)).toBe('মেঘনা ডিলার');
  });
  it('tries every alternative the recognizer gave', () => {
    expect(supplierFromSaid(['হাবিজাবি', 'রহিম ট্রেডার্স'], known)).toBe('রহিম ট্রেডার্স');
  });
  it('nobody known, or nothing said: null', () => {
    expect(supplierFromSaid(['জামাল'], known)).toBeNull();
    expect(supplierFromSaid([], known)).toBeNull();
    expect(supplierFromSaid(['রহিম'], [])).toBeNull();
  });
});

describe('supplierCheck (before saving)', () => {
  const names = ['রহিম ট্রেডার্স'];
  it('ok: the cleaned name and number', () => {
    expect(supplierCheck({ name: '  করিম  ভাই ', phone: '০১৭১২৩৪৫৬৭৮' }, names)).toEqual({ ok: true, name: 'করিম ভাই', phone: '01712345678' });
  });
  it('says what is missing or wrong', () => {
    expect(supplierCheck({ name: ' ', phone: '01712345678' }, names)).toEqual({ ok: false, problem: 'নাম লিখুন।' });
    expect(supplierCheck({ name: 'করিম', phone: '12' }, names)).toEqual({ ok: false, problem: 'ঠিক ফোন নম্বর লিখুন।' });
    expect(supplierCheck({ name: 'রহিম ট্রেডার্স', phone: '01712345678' }, names)).toEqual({ ok: false, problem: 'এই নামে আগেই একজন আছে। অন্য নাম দিন।' });
  });
  it('editing: its own name is not a duplicate', () => {
    expect(supplierCheck({ name: 'রহিম ট্রেডার্স', phone: '01812345678' }, names, 'রহিম ট্রেডার্স')).toMatchObject({ ok: true });
  });
});

describe('words', () => {
  it('call question', () => {
    expect(callAsk('রহিম ট্রেডার্স', '01712345678')).toBe('রহিম ট্রেডার্স। নম্বর ০ ১ ৭ ১ ২, ৩ ৪ ৫ ৬ ৭ ৮। ফোন করবো?');
  });
  it('save question, new and changed', () => {
    expect(supplierSaveAsk('করিম ভাই', '01712345678', false)).toBe('নতুন সাপ্লায়ার করিম ভাই, নম্বর ০ ১ ৭ ১ ২, ৩ ৪ ৫ ৬ ৭ ৮। রাখবো?');
    expect(supplierSaveAsk('করিম ভাই', '01712345678', true)).toBe('করিম ভাই, নম্বর ০ ১ ৭ ১ ২, ৩ ৪ ৫ ৬ ৭ ৮। বদলে রাখবো?');
  });
  it('the list read aloud', () => {
    expect(suppliersWords([])).toBe('সাপ্লায়ার। এখনো কেউ নেই। নতুন সাপ্লায়ার চেপে নাম আর নম্বর লিখুন।');
    expect(suppliersWords([{ name: 'রহিম ট্রেডার্স' }, { name: 'করিম ভাই' }])).toBe(
      'সাপ্লায়ার। ২ জন: রহিম ট্রেডার্স, করিম ভাই। ফোন করতে নাম বলুন চাপুন, বা সারির সবুজ ফোন বোতাম চাপুন।',
    );
  });
  it('not found', () => {
    expect(notFoundWords('জামাল')).toBe('জামাল নামে কোনো সাপ্লায়ার পাইনি। আবার বলুন।');
    expect(notFoundWords(null)).toBe('কিছু শুনতে পাইনি। আবার বলুন।');
  });
});
