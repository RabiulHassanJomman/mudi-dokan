import { DAY_FIX_TARGETS, dayFixDraft, dayFixLine, dayFixReadback, dayFixRows, dayFixSame, dayFixSaved, dayFixTitle, dayFixAt } from '../dayFix';
import { dayStart } from '../cash';

describe('which totals, in the খাতা tile order', () => {
  it('বিক্রি, বাকি, জমা, খরচ', () => {
    expect(DAY_FIX_TARGETS).toEqual(['sales', 'baki', 'joma', 'expense']);
  });
  it('rows show the day summary numbers', () => {
    expect(dayFixRows({ salesPoisha: 500000, bakiPoisha: 120000, jomaPoisha: 30000, outPoisha: 9000 }).map((r) => [r.target, r.label, r.poisha])).toEqual([
      ['sales', 'বিক্রি', 500000],
      ['baki', 'বাকি দিল', 120000],
      ['joma', 'জমা পেল', 30000],
      ['expense', 'খরচ', 9000],
      ['savings', 'সঞ্চয়', 0],
    ]);
  });
  it('সঞ্চয় is the last row, with the day\'s সঞ্চয়', () => {
    const rows = dayFixRows({ salesPoisha: 0, bakiPoisha: 0, jomaPoisha: 0, outPoisha: 0 }, 20000);
    expect(rows.map((r) => r.target)).toEqual(['sales', 'baki', 'joma', 'expense', 'savings']);
    expect(rows[4]).toEqual({ target: 'savings', label: 'সঞ্চয়', poisha: 20000 });
  });
});

describe('সঞ্চয় in the মোট হিসাব sheet', () => {
  it('draft: set, change or take away; same number = nothing', () => {
    expect(dayFixDraft('savings', 0, 50000)).toEqual({ target: 'savings', fromPoisha: 0, toPoisha: 50000, amountPoisha: 50000 });
    expect(dayFixDraft('savings', 50000, 0)).toEqual({ target: 'savings', fromPoisha: 50000, toPoisha: 0, amountPoisha: -50000 });
    expect(dayFixDraft('savings', 50000, 50000)).toBeNull();
  });
  it('pad title, readback, saved and same', () => {
    expect(dayFixTitle('savings', '১০ ডিসে')).toBe('১০ ডিসে: সঞ্চয় কত হবে?');
    expect(dayFixReadback('savings', '১০ ডিসে', 0, 50000)).toBe('১০ ডিসে ৫০০ টাকা সঞ্চয় রাখবো? হাতে ক্যাশ থেকে বাদ যাবে।');
    expect(dayFixReadback('savings', '১০ ডিসে', 50000, 0)).toBe('১০ ডিসে এর সঞ্চয় বাদ দেবো?');
    expect(dayFixSaved('savings', '১০ ডিসে', 50000)).toBe('১০ ডিসে: সঞ্চয় এখন ৫০০ টাকা। খাতায় লেখা হলো।');
    expect(dayFixSame('savings')).toBe('সঞ্চয় একই আছে, কিছু বদলায়নি।');
  });
});

describe('dayFixDraft', () => {
  it('from, to and the difference', () => {
    expect(dayFixDraft('baki', 120000, 150000)).toEqual({ target: 'baki', fromPoisha: 120000, toPoisha: 150000, amountPoisha: 30000 });
    expect(dayFixDraft('expense', 9000, 0)).toEqual({ target: 'expense', fromPoisha: 9000, toPoisha: 0, amountPoisha: -9000 });
  });
  it('nothing to save: same, nothing typed, below zero', () => {
    expect(dayFixDraft('sales', 500000, 500000)).toBeNull();
    expect(dayFixDraft('sales', 500000, null)).toBeNull();
    expect(dayFixDraft('joma', 500000, -100)).toBeNull();
  });
});

describe('words', () => {
  it('title names the day and the total', () => {
    expect(dayFixTitle('baki', '১০ ডিসে')).toBe('১০ ডিসে: বাকি দিল কত হবে?');
    expect(dayFixTitle('sales', 'আজ')).toBe('আজ: বিক্রি কত হবে?');
  });
  it('readback: from, to, up or down; cash stays; জমা also moves বিক্রি', () => {
    expect(dayFixReadback('baki', '১০ ডিসে', 120000, 150000)).toBe(
      '১০ ডিসে: বাকি দিল ১২০০ টাকা থেকে ১৫০০ টাকা করবো? ৩০০ টাকা বাড়বে। হাতে ক্যাশ আর ক্রেতার বাকি বদলাবে না। খাতায় লেখা থাকবে।',
    );
    expect(dayFixReadback('expense', 'গতকাল', 9000, 5000)).toBe(
      'গতকাল: খরচ ৯০ টাকা থেকে ৫০ টাকা করবো? ৪০ টাকা কমবে। হাতে ক্যাশ বদলাবে না। খাতায় লেখা থাকবে।',
    );
    expect(dayFixReadback('joma', '১০ ডিসে', 30000, 50000)).toBe(
      '১০ ডিসে: জমা পেল ৩০০ টাকা থেকে ৫০০ টাকা করবো? ২০০ টাকা বাড়বে। জমা বিক্রিতেও ধরা হয়, তাই বিক্রিও ২০০ টাকা বাড়বে। হাতে ক্যাশ আর ক্রেতার বাকি বদলাবে না। খাতায় লেখা থাকবে।',
    );
    expect(dayFixReadback('sales', '১০ ডিসে', 500000, 450000)).toBe(
      '১০ ডিসে: বিক্রি ৫০০০ টাকা থেকে ৪৫০০ টাকা করবো? ৫০০ টাকা কমবে। হাতে ক্যাশ বদলাবে না। খাতায় লেখা থাকবে।',
    );
  });
  it('saved and same', () => {
    expect(dayFixSaved('baki', '১০ ডিসে', 150000)).toBe('১০ ডিসে: বাকি দিল এখন ১৫০০ টাকা। খাতায় লেখা হলো।');
    expect(dayFixSame('joma')).toBe('জমা পেল একই আছে, কিছু বদলায়নি।');
  });
  it('the খাতা row: "বাকি ঠিক করা", old → new', () => {
    expect(dayFixLine('baki', 120000, 30000)).toEqual({
      title: 'বাকি ঠিক করা',
      old: '৳ ১,২০০',
      now: '৳ ১,৫০০',
      words: 'বাকি ঠিক করা: ১২০০ টাকা থেকে ১৫০০ টাকা।',
    });
    expect(dayFixLine('expense', 9000, -4000).title).toBe('খরচ ঠিক করা');
  });
});

describe('dayFixAt: when the row counts', () => {
  const now = new Date(2026, 11, 14, 15, 30).getTime();
  it('today: now', () => {
    expect(dayFixAt('2026-12-14', now)).toBe(now);
  });
  it('an earlier day: noon of that day', () => {
    expect(dayFixAt('2026-11-02', now)).toBe(dayStart('2026-11-02') + 12 * 3_600_000);
  });
});
