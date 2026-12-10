import type { SyncPhase, SyncStatus } from '../controller';
import { syncBadge, unsentWords } from '../words';

const status = (phase: SyncPhase, pending = 0): SyncStatus => ({
  phase,
  email: null,
  lastError: null,
  stats: { lastSyncAt: null, pending, waiting: 0, writesToday: 0, readsToday: 0, cloudShop: false },
  notice: null,
  wipePending: null,
});

describe('header sync badge', () => {
  it('shows sending while it syncs', () => {
    expect(syncBadge(status('syncing', 2))).toEqual({ kind: 'sending' });
  });

  it('shows the unsent count while offline', () => {
    expect(syncBadge(status('offline', 3))).toEqual({ kind: 'unsent', count: 3 });
    expect(syncBadge(status('idle', 1))).toEqual({ kind: 'unsent', count: 1 });
  });

  it('shows a problem on failure or the daily limit', () => {
    expect(syncBadge(status('error', 0))).toEqual({ kind: 'problem' });
    expect(syncBadge(status('budget', 5))).toEqual({ kind: 'problem' });
  });

  it('shows nothing when all is sent, signed out, wiped or not known yet', () => {
    expect(syncBadge(status('idle'))).toBeNull();
    expect(syncBadge(status('offline'))).toBeNull();
    expect(syncBadge(status('signed_out', 4))).toBeNull();
    expect(syncBadge(status('wiped', 4))).toBeNull();
    expect(syncBadge(null)).toBeNull();
  });

  it('adds to 🔊 only when something is unsent', () => {
    expect(unsentWords(status('offline', 3))).toBe('৩টা হিসাব পাঠানো বাকি।');
    expect(unsentWords(status('idle'))).toBe('');
    expect(unsentWords(status('signed_out', 3))).toBe('');
    expect(unsentWords(null)).toBe('');
  });
});
