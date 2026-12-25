import { padDisplay, padPress, padValue, type PadKey } from '../numpad';

const press = (keys: PadKey[], opts?: Parameters<typeof padPress>[2]) => keys.reduce((s, k) => padPress(s, k, opts), '');

describe('number pad', () => {
  it('digits append; leading zero is replaced', () => {
    expect(press(['2'])).toBe('2');
    expect(press(['1', '2', '0'])).toBe('120');
    expect(press(['0', '0', '5'])).toBe('5');
  });

  it('the point starts the decimals; alone = 0.', () => {
    expect(press(['2', 'dot', '5'])).toBe('2.5');
    expect(press(['1', 'dot', '2', '5'])).toBe('1.25');
    expect(press(['dot', '5'])).toBe('0.5');
    expect(press(['0', 'dot', '0', '5'])).toBe('0.05');
    expect(padValue('2.5')).toBe(2.5);
    expect(padValue('2.')).toBe(2);
  });

  it('only one point, at most three decimals, also after a full whole number', () => {
    expect(press(['2', 'dot', 'dot', '5', 'dot'])).toBe('2.5');
    expect(press(['1', 'dot', '1', '2', '5', '9'])).toBe('1.125');
    expect(press(['1', '2', '3', 'dot', '5'], { maxDigits: 2 })).toBe('12.5');
  });

  it('the point is off where it makes no sense (গ্রাম, টাকার, cash)', () => {
    expect(press(['5', 'dot'], { allowDecimal: false })).toBe('5');
  });

  it('⌫ removes one key at a time', () => {
    expect(padPress('2.5', 'back')).toBe('2.');
    expect(padPress('2.', 'back')).toBe('2');
    expect(padPress('0.', 'back')).toBe('');
    expect(padPress('120', 'back')).toBe('12');
    expect(padPress('', 'back')).toBe('');
  });

  it('caps the length', () => {
    expect(press(['9', '9', '9', '9', '9', '9', '9'])).toBe('999999');
    expect(press(['1', '0', '0', '0', '0', '0', '0', '0'], { maxDigits: 7 })).toBe('1000000');
  });

  it('value: empty = null', () => {
    expect(padValue('')).toBeNull();
    expect(padValue('0')).toBe(0);
    expect(padValue('1500')).toBe(1500);
  });

  it('display: Bangla digits, thousands comma, decimals as typed', () => {
    expect(padDisplay('')).toBe('');
    expect(padDisplay('2')).toBe('২');
    expect(padDisplay('2.5')).toBe('২.৫');
    expect(padDisplay('0.5')).toBe('০.৫');
    expect(padDisplay('2.')).toBe('২.');
    expect(padDisplay('2.50')).toBe('২.৫০');
    expect(padDisplay('5000')).toBe('৫,০০০');
  });

  it('from a number back to pad text (editing an existing value)', () => {
    expect(padPress(String(2.5), 'back')).toBe('2.');
  });
});
