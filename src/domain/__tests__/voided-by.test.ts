import { buildHistory, voidedByText, type RawEntry } from '../history';
import { clock12, dayLabel } from '../../lib/bn';

const T0 = new Date(2026, 11, 11, 9, 0).getTime();
const CANCEL = new Date(2026, 11, 11, 22, 26).getTime();

const row = (o: Partial<RawEntry>): RawEntry => ({
  table: 'ledger',
  id: 'x',
  corrects_id: null,
  voided: 0,
  at: T0,
  created_at: T0,
  kind: 'baki',
  basket_id: null,
  line_no: null,
  sale_id: null,
  title: 'সাজু',
  quantity: null,
  unit: null,
  amount_poisha: 45000,
  credit: 0,
  customer: null,
  audio_path: null,
  device_id: 'pixel',
  ...o,
});

describe('who cancelled an entry', () => {
  it('a cancelled entry keeps the phone and time of the cancel', () => {
    const items = buildHistory([
      row({ id: 'b1' }),
      row({ id: 'b2', corrects_id: 'b1', voided: 1, created_at: CANCEL, device_id: 'tecno' }),
    ]);
    expect(items[0]).toMatchObject({ voided: true, voidedBy: { deviceId: 'tecno', at: CANCEL } });
  });
  it('a live or fixed entry has no canceller', () => {
    const items = buildHistory([row({ id: 'b1' }), row({ id: 'b2', corrects_id: 'b1', amount_poisha: 50000, created_at: CANCEL, device_id: 'tecno' })]);
    expect(items[0]!.voidedBy).toBeNull();
  });
  it('a cancelled sale basket takes the latest cancel among its lines', () => {
    const s = (o: Partial<RawEntry>) => row({ table: 'sales', kind: null, basket_id: 'k', title: 'চাল', ...o });
    const items = buildHistory([
      s({ id: 'l1', line_no: 1 }),
      s({ id: 'l2', line_no: 2 }),
      s({ id: 'l1v', corrects_id: 'l1', line_no: 1, voided: 1, created_at: CANCEL - 5000, device_id: 'pixel' }),
      s({ id: 'l2v', corrects_id: 'l2', line_no: 2, voided: 1, created_at: CANCEL, device_id: 'tecno' }),
    ]);
    expect(items[0]).toMatchObject({ voided: true, voidedBy: { deviceId: 'tecno', at: CANCEL } });
  });
});

describe('voidedByText', () => {
  const phones = new Map([
    ['tecno', { name: 'মো: ইকবাল', model: 'TECNO CM6' }],
    ['pixel', { name: 'Jomman', model: 'Pixel 7' }],
    ['old', { name: 'মিরাজ', model: null }],
  ]);
  it('names the other phone with its model, and the time', () => {
    expect(voidedByText({ deviceId: 'tecno', at: CANCEL }, phones, 'pixel')).toBe(`বাতিল: মো: ইকবাল (TECNO CM6) · ${clock12(CANCEL)}`);
  });
  it('this phone is "এই ফোন"', () => {
    expect(voidedByText({ deviceId: 'pixel', at: CANCEL }, phones, 'pixel')).toBe(`বাতিল: এই ফোন · ${clock12(CANCEL)}`);
  });
  it('no model: name only; an unknown phone: অন্য ফোন', () => {
    expect(voidedByText({ deviceId: 'old', at: CANCEL }, phones, 'pixel')).toBe(`বাতিল: মিরাজ · ${clock12(CANCEL)}`);
    expect(voidedByText({ deviceId: 'gone', at: CANCEL }, phones, 'pixel')).toBe(`বাতিল: অন্য ফোন · ${clock12(CANCEL)}`);
  });
  it('cancelled on another day than the entry: the day is named too', () => {
    const later = CANCEL + 86_400_000;
    expect(voidedByText({ deviceId: 'tecno', at: later }, phones, 'pixel', T0)).toBe(
      `বাতিল: মো: ইকবাল (TECNO CM6) · ${dayLabel(later)} ${clock12(later)}`,
    );
    expect(voidedByText({ deviceId: 'tecno', at: CANCEL }, phones, 'pixel', T0)).toBe(`বাতিল: মো: ইকবাল (TECNO CM6) · ${clock12(CANCEL)}`);
  });
  it('nothing known: the old words', () => {
    expect(voidedByText(null, phones, 'pixel')).toBe('বাতিল করা');
  });
});
