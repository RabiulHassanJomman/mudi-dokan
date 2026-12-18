import { reminderList, reminderText, waNumber, whatsappLinks } from '../reminder';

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
  it('names the customer, the shop and the amount in Bangla digits', () => {
    expect(reminderText('সাজু', 125000, 'রহিম স্টোর')).toBe(
      'সাজু, রহিম স্টোর থেকে বলছি। আপনার বাকি আছে ১,২৫০ টাকা। সুবিধামতো পরিশোধ করার অনুরোধ রইল। ধন্যবাদ।',
    );
  });

  it('works without a shop name and keeps poisha', () => {
    expect(reminderText(' করিম ', 4550, null)).toBe(
      'করিম, দোকান থেকে বলছি। আপনার বাকি আছে ৪৫.৫ টাকা। সুবিধামতো পরিশোধ করার অনুরোধ রইল। ধন্যবাদ।',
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
