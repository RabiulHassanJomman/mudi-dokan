import { leftAfter, leftAfterLabel, leftAfterWords } from '../customers';

// newest first, as the customer screen lists them
const rows = [
  { id: 'j2', kind: 'joma' as const, amount_poisha: 100000 },
  { id: 'b3', kind: 'baki' as const, amount_poisha: 32500 },
  { id: 'b2', kind: 'baki' as const, amount_poisha: 4000 },
  { id: 'j1', kind: 'joma' as const, amount_poisha: 50000 },
  { id: 'b1', kind: 'baki' as const, amount_poisha: 90000 },
];

describe('leftAfter: what was still owed right after each row', () => {
  it('walks back from the balance now', () => {
    const m = leftAfter(rows, 39000);
    expect(m.get('j2')).toBe(39000);
    expect(m.get('b3')).toBe(139000);
    expect(m.get('b2')).toBe(106500);
    expect(m.get('j1')).toBe(102500);
    expect(m.get('b1')).toBe(152500); // an older hand-set total is part of the balance
  });

  it('empty list', () => {
    expect(leftAfter([], 500).size).toBe(0);
  });
});

describe('the জমা row line', () => {
  it('still owed / all paid / paid ahead', () => {
    expect(leftAfterLabel(39000)).toBe('বাকি রইল ৳ ৩৯০');
    expect(leftAfterLabel(0)).toBe('সব শোধ');
    expect(leftAfterLabel(-5000)).toBe('অগ্রিম ৳ ৫০');
  });

  it('read aloud', () => {
    expect(leftAfterWords(39000)).toBe('বাকি রইল ৩৯০ টাকা।');
    expect(leftAfterWords(0)).toBe('সব শোধ।');
    expect(leftAfterWords(-5000)).toBe('অগ্রিম ৫০ টাকা।');
  });
});
