/** Home recent rows: which ones get ✏️ (same as আজকের খাতা: not the hand-set totals). */
import { canFixRecent, type RecentKind } from '../recent';

describe('canFixRecent', () => {
  it('entries the confirm card can fix → ✏️', () => {
    for (const k of ['sale', 'baki', 'joma', 'expense', 'owner_withdrawal', 'purchase'] as RecentKind[]) expect(canFixRecent(k)).toBe(true);
  });
  it('totals set by hand (হাতে ক্যাশ / আজ বিক্রি / মোট হিসাব ঠিক করা) → no ✏️', () => {
    for (const k of ['cash_adjust', 'sales_adjust', 'sales_fix', 'baki_fix', 'joma_fix', 'expense_fix'] as RecentKind[]) expect(canFixRecent(k)).toBe(false);
  });
});
