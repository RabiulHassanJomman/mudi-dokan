import { clock12, dayLabel, entryWhen, spokenClock12, formatNumber, formatTaka, parseTakaInput, toBnDigits } from '../bn';

describe('formatNumber', () => {
  it('Bangla digits, thousands comma, trailing zeros of the fraction dropped', () => {
    expect(formatNumber(8230)).toBe('৮,২৩০');
    expect(formatNumber(2.5)).toBe('২.৫');
    expect(formatNumber(2.5, 3)).toBe('২.৫');
    expect(formatNumber(66.666)).toBe('৬৬.৬৭');
    expect(formatNumber(-1500)).toBe('−১,৫০০');
  });
  it('with no decimals keeps the whole number (৫০০০ is not ৫)', () => {
    expect(formatNumber(5000, 0)).toBe('৫,০০০');
    expect(formatNumber(100, 0)).toBe('১০০');
    expect(formatNumber(0, 0)).toBe('০');
    expect(formatNumber(10)).toBe('১০');
  });
  it('taka and input', () => {
    expect(formatTaka(500000)).toBe('৳ ৫,০০০');
    expect(parseTakaInput('৫,০০০')).toBe(500000);
    expect(toBnDigits('2.5')).toBe('২.৫');
  });
});

describe('dayLabel (customer history)', () => {
  const now = new Date(2026, 10, 14, 10, 0).getTime();
  it('today, yesterday, then day + short month', () => {
    expect(dayLabel(new Date(2026, 10, 14, 0, 5).getTime(), now)).toBe('আজ');
    expect(dayLabel(new Date(2026, 10, 13, 23, 59).getTime(), now)).toBe('গতকাল');
    expect(dayLabel(new Date(2026, 10, 11, 9, 0).getTime(), now)).toBe('১১ নভে');
    expect(dayLabel(new Date(2026, 0, 2, 9, 0).getTime(), now)).toBe('২ জানু');
  });
});

describe('12-hour clock', () => {
  const t = (h: number, m: number) => new Date(2026, 11, 8, h, m).getTime();
  it('shows the part of day and 12-hour time', () => {
    expect(clock12(t(0, 5))).toBe('রাত ১২:০৫');
    expect(clock12(t(9, 5))).toBe('সকাল ৯:০৫');
    expect(clock12(t(12, 0))).toBe('দুপুর ১২:০০');
    expect(clock12(t(16, 40))).toBe('বিকাল ৪:৪০');
    expect(clock12(t(18, 15))).toBe('সন্ধ্যা ৬:১৫');
    expect(clock12(t(22, 35))).toBe('রাত ১০:৩৫');
  });
  it('says it the way people say it', () => {
    expect(spokenClock12(t(11, 0))).toBe('সকাল ১১টায়');
    expect(spokenClock12(t(22, 35))).toBe('রাত ১০টা ৩৫ মিনিটে');
    expect(spokenClock12(t(9, 5))).toBe('সকাল ৯টা ৫ মিনিটে');
  });
});

describe('entryWhen (time on every entry card)', () => {
  const now = new Date(2026, 11, 20, 13, 0).getTime();
  const todayAt = new Date(2026, 11, 20, 12, 50).getTime();
  const yesterday = new Date(2026, 11, 19, 21, 5).getTime();
  const older = new Date(2026, 11, 18, 9, 10).getTime();
  it('auto: time only today, day + time on other days', () => {
    expect(entryWhen(todayAt, 'auto', now)).toEqual({ text: 'দুপুর ১২:৫০', spoken: 'দুপুর ১২টা ৫০ মিনিটে' });
    expect(entryWhen(yesterday, 'auto', now)).toEqual({ text: 'গতকাল রাত ৯:০৫', spoken: 'গতকাল রাত ৯টা ৫ মিনিটে' });
    expect(entryWhen(older, 'auto', now)).toEqual({ text: '১৮ ডিসে সকাল ৯:১০', spoken: '১৮ ডিসে সকাল ৯টা ১০ মিনিটে' });
  });
  it('always names the day (customer page); never does on a page that already shows it (খাতা)', () => {
    expect(entryWhen(todayAt, 'always', now).text).toBe('আজ দুপুর ১২:৫০');
    expect(entryWhen(older, 'never', now)).toEqual({ text: 'সকাল ৯:১০', spoken: 'সকাল ৯টা ১০ মিনিটে' });
  });
});
