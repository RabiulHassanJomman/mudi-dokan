import { entryText, goodsText, reminderList, reminderText, waNumber, whatsappLinks } from '../reminder';

const c = (id: string, balance_poisha: number, phone: string | null) => ({ id, name: id, phone, balance_poisha });

describe('reminderList', () => {
  it('keeps only customers who owe, split by a usable number, order kept', () => {
    const all = [
      c('a', 50000, '01711223344'),
      c('b', 20000, null),
      c('c', 10000, '+880 1811-223344'),
      c('d', 5000, '12345'),
      c('e', 0, '01911223344'),
      c('f', -3000, '01911223345'),
    ];
    const r = reminderList(all);
    expect(r.ready.map((x) => x.id)).toEqual(['a', 'c']);
    expect(r.noPhone.map((x) => x.id)).toEqual(['b', 'd']);
  });

  it('empty when nobody owes', () => {
    expect(reminderList([c('a', 0, '01711223344')])).toEqual({ ready: [], noPhone: [] });
  });
});

describe('waNumber', () => {
  it.each([
    ['01711223344', '8801711223344'],
    ['+8801711223344', '8801711223344'],
    ['০১৭১১-২২৩৩৪৪', '8801711223344'],
    ['1711223344', '8801711223344'],
  ])('%s → %s', (raw, want) => expect(waNumber(raw)).toBe(want));

  it('rejects numbers that are not BD mobiles', () => {
    expect(waNumber('0211223344')).toBeNull();
    expect(waNumber('')).toBeNull();
  });
});

describe('reminderText', () => {
  it('names the shop and the amount in Bangla digits, not the customer', () => {
    expect(reminderText(125000, 'রহিম স্টোর')).toBe(
      'রহিম স্টোর থেকে বলছি। আপনার বাকি আছে ১,২৫০ টাকা। সুবিধামতো পরিশোধ করার অনুরোধ রইল। ধন্যবাদ।',
    );
  });

  it('works without a shop name and keeps poisha', () => {
    expect(reminderText(4550, '  ')).toBe(
      'দোকান থেকে বলছি। আপনার বাকি আছে ৪৫.৫ টাকা। সুবিধামতো পরিশোধ করার অনুরোধ রইল। ধন্যবাদ।',
    );
  });
});

describe('whatsappLinks', () => {
  it('app scheme first, wa.me second, text encoded', () => {
    const links = whatsappLinks('01711223344', 'বাকি ১০০ টাকা & ধন্যবাদ');
    expect(links).not.toBeNull();
    const [app, web] = links!;
    expect(app.startsWith('whatsapp://send?phone=8801711223344&text=')).toBe(true);
    expect(web.startsWith('https://wa.me/8801711223344?text=')).toBe(true);
    expect(decodeURIComponent(app.split('text=')[1]!)).toBe('বাকি ১০০ টাকা & ধন্যবাদ');
  });

  it('null for a bad number', () => {
    expect(whatsappLinks('123', 'x')).toBeNull();
  });
});

describe('entryText', () => {
  it('বাকি with goods and the new total', () => {
    expect(entryText('baki', 20000, 120000, 'রহিম স্টোর', 'চাল, ডাল')).toBe(
      'রহিম স্টোর থেকে বলছি। আপনি ২০০ টাকা বাকি নিলেন (চাল, ডাল)। মোট বাকি ১,২০০ টাকা। ধন্যবাদ।',
    );
  });

  it('বাকি without goods or shop name', () => {
    expect(entryText('baki', 5000, 5000, null, '  ')).toBe('দোকান থেকে বলছি। আপনি ৫০ টাকা বাকি নিলেন। মোট বাকি ৫০ টাকা। ধন্যবাদ।');
  });

  it('জমা: what is left, nothing left, or paid ahead', () => {
    expect(entryText('joma', 30000, 90000, 'রহিম স্টোর')).toBe(
      'রহিম স্টোর থেকে বলছি। আপনি ৩০০ টাকা জমা দিলেন, ধন্যবাদ। মোট বাকি ৯০০ টাকা।',
    );
    expect(entryText('joma', 30000, 0, 'রহিম স্টোর')).toBe('রহিম স্টোর থেকে বলছি। আপনি ৩০০ টাকা জমা দিলেন, ধন্যবাদ। এখন কোনো বাকি নেই।');
    expect(entryText('joma', 30000, -5000, 'রহিম স্টোর')).toBe(
      'রহিম স্টোর থেকে বলছি। আপনি ৩০০ টাকা জমা দিলেন, ধন্যবাদ। অগ্রিম আছে ৫০ টাকা।',
    );
  });
});

describe('goodsText', () => {
  it('day, amount, one product per line, balance', () => {
    expect(goodsText('গতকাল', 18000, ['ময়দা · ১ কেজি · ৳ ৯০', 'কোক · ১ পিস · ৳ ৯০'], 120000, 'রহিম স্টোর')).toBe(
      'রহিম স্টোর থেকে বলছি। গতকাল ১৮০ টাকা বাকির জিনিস:\n\n• ময়দা · ১ কেজি · ৳ ৯০\n• কোক · ১ পিস · ৳ ৯০\n\nমোট বাকি ১,২০০ টাকা। ধন্যবাদ।',
    );
  });

  it('paid off since: says so', () => {
    expect(goodsText('আজ', 5000, ['নুডুলস'], 0, null)).toBe('দোকান থেকে বলছি। আজ ৫০ টাকা বাকির জিনিস:\n\n• নুডুলস\n\nএখন কোনো বাকি নেই। ধন্যবাদ।');
  });
});
