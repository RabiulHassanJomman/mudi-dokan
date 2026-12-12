import { TEXT_SIZES, scaledSize, textSizeOf, textSizeWords } from '../textSize';

describe('লেখার আকার', () => {
  it('five sizes, স্বাভাবিক = 1', () => {
    expect(TEXT_SIZES.map((t) => [t.key, t.label, t.scale])).toEqual([
      ['xsmall', 'অনেক ছোট', 0.8],
      ['small', 'ছোট', 0.9],
      ['normal', 'স্বাভাবিক', 1],
      ['large', 'বড়', 1.15],
      ['xlarge', 'অনেক বড়', 1.3],
    ]);
  });
  it('a stored value, or স্বাভাবিক when nothing (or something unknown) is stored', () => {
    expect(textSizeOf('large').scale).toBe(1.15);
    expect(textSizeOf(null).key).toBe('normal');
    expect(textSizeOf('huge').key).toBe('normal');
  });
  it('scaled font size is whole pixels', () => {
    expect(scaledSize(21, 1.15)).toBe(24);
    expect(scaledSize(17, 0.9)).toBe(15);
    expect(scaledSize(21, 1)).toBe(21);
    expect(scaledSize(15, 0.8)).toBe(12);
  });
  it('what is said when one is chosen', () => {
    expect(textSizeWords(textSizeOf('xlarge'))).toBe('লেখার আকার: অনেক বড়।');
  });
});
