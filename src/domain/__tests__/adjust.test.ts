import { adjustDraft, adjustLine, adjustReadback, adjustSavedWords, adjustSameWords, adjustTitle, signedTaka } from '../adjust';

describe('adjustDraft', () => {
  it('keeps from, to and the difference', () => {
    expect(adjustDraft('cash', 500000, 480000)).toEqual({ target: 'cash', fromPoisha: 500000, toPoisha: 480000, amountPoisha: -20000 });
    expect(adjustDraft('sales', 500000, 550000)).toEqual({ target: 'sales', fromPoisha: 500000, toPoisha: 550000, amountPoisha: 50000 });
  });
  it('a negative cash today can be set to zero', () => {
    expect(adjustDraft('cash', -30000, 0)?.amountPoisha).toBe(30000);
  });
  it('nothing to save: same number, nothing typed, below zero', () => {
    expect(adjustDraft('cash', 500000, 500000)).toBeNull();
    expect(adjustDraft('cash', 500000, null)).toBeNull();
    expect(adjustDraft('sales', 500000, -1)).toBeNull();
  });
});

describe('words', () => {
  it('readback says from, to, and how much it goes down or up', () => {
    expect(adjustReadback('cash', 500000, 480000)).toBe('হাতে ক্যাশ ৫০০০ টাকা থেকে ৪৮০০ টাকা করবো? ২০০ টাকা কমবে। খাতায় লেখা থাকবে।');
    expect(adjustReadback('sales', 500000, 550000)).toBe('আজ বিক্রি ৫০০০ টাকা থেকে ৫৫০০ টাকা করবো? ৫০০ টাকা বাড়বে। খাতায় লেখা থাকবে।');
  });
  it('saved, same, title', () => {
    expect(adjustSavedWords('cash', 480000)).toBe('হাতে ক্যাশ এখন ৪৮০০ টাকা। খাতায় লেখা হলো।');
    expect(adjustSameWords('sales')).toBe('আজ বিক্রি একই আছে, কিছু বদলায়নি।');
    expect(adjustTitle('cash')).toBe('হাতে ক্যাশ কত হবে?');
  });
  it('signedTaka', () => {
    expect(signedTaka(50000)).toBe('+ ৳ ৫০০');
    expect(signedTaka(-20000)).toBe('− ৳ ২০০');
  });
  it('history line: old → new and what TTS says', () => {
    expect(adjustLine('cash', 500000, -20000)).toEqual({
      title: 'হাতে ক্যাশ ঠিক করা',
      old: '৳ ৫,০০০',
      now: '৳ ৪,৮০০',
      words: 'হাতে ক্যাশ ঠিক করা: ৫০০০ টাকা থেকে ৪৮০০ টাকা।',
    });
  });
});
