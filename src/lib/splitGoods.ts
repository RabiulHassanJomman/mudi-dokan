/**
 * বাকি goods → products by Gemini, in the background (v21, Dec 18, user asked). While the app is
 * open and online, each বাকি with goods that this phone saved is sent to Gemini (gemini/split) and
 * the product list is kept next to it (repo.saveGoodsSplit), then synced. Saving never waits for
 * it, and with no internet the goods simply stay as one text until it is back. Display only:
 * stock is not touched. No key in the build (EXPO_PUBLIC_GEMINI_KEY in .env) = off.
 */
import NetInfo from '@react-native-community/netinfo';
import { File } from 'expo-file-system';

import { approvePendingSplits, bakiToSplit, knownNames, saveGoodsSplit, type Db } from '../db/repo';
import { useCallback, useSyncExternalStore } from 'react';
import { goodsSplitSince, goodsSplitSinceIfSet, writer } from '../device';
import { splitStage, type SplitStage, type SplitState } from '../domain/goodsSplit';
import { DEFAULT_MODEL, type ClientDeps } from '../gemini/client';
import { clipMime, retryAfterMs, splitGoods } from '../gemini/split';
import { dataChanged, syncAfterSave } from '../sync/app';

const TICK_MS = 30_000;
/** Gemini answered, but not with products, this many times: kept as "no list" (goods stay as said). */
const MAX_BAD = 2;

export const geminiKey = (): string | null => process.env.EXPO_PUBLIC_GEMINI_KEY?.trim() || null;

let db: Db | null = null;
let started = false;
let busy = false;
let online = true;
const tries = new Map<string, { failed: number; bad: number; nextAt: number }>();

/** বাকি (ledger ids) being sent to Gemini right now: the ring spins on them. */
let sending: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
function setSending(id: string, on: boolean) {
  const next = new Set(sending);
  if (on) next.add(id);
  else next.delete(id);
  sending = next;
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** For a list of entries: each বাকি's ring stage (null = no ring). */
export function useSplitStage(): (e: { id: string; kind: string; note?: string | null; split_state?: SplitState | string; at: number }) => SplitStage | null {
  const now = useSyncExternalStore(subscribe, () => sending);
  return useCallback((e) => splitStage(e, { since: goodsSplitSinceIfSet(), sending: now }), [now]);
}

/**
 * A বাকি's goods are done with Gemini: its products (approved at once), or none (Gemini could
 * not make a list; the goods stay as said). The WhatsApp popup listens (components/SplitTell).
 */
export interface SplitDone {
  ledgerId: string;
  goods: string;
  amountPoisha: number;
  items: readonly unknown[];
}
const doneListeners = new Set<(d: SplitDone) => void>();
export function onSplitDone(l: (d: SplitDone) => void): () => void {
  doneListeners.add(l);
  return () => doneListeners.delete(l);
}
const splitDone = (d: SplitDone) => doneListeners.forEach((l) => l(d));

/** Called once the DB is ready (root layout). */
export function startGoodsSplit(d: Db) {
  db = d;
  if (started || !geminiKey()) return;
  started = true;
  goodsSplitSince(Date.now());
  // lists left from when an admin had to approve them (যাচাই, removed Dec 18)
  void approvePendingSplits(d, writer())
    .then((n) => n && (dataChanged(), syncAfterSave()))
    .catch((e) => console.warn('approve pending splits failed', e));
  NetInfo.addEventListener((s) => {
    const was = online;
    online = !!s.isConnected && s.isInternetReachable !== false;
    if (online && !was) void kickGoodsSplit();
  });
  setInterval(() => void kickGoodsSplit(), TICK_MS);
  void kickGoodsSplit();
}

/** The বাকি's WAV clip as base64; null when it is not on this phone. */
async function clipOf(path: string | null): Promise<{ mimeType: string; base64: string } | null> {
  if (!path) return null;
  try {
    const f = new File(path);
    return f.exists ? { mimeType: clipMime(path), base64: await f.base64() } : null;
  } catch (e) {
    console.warn('goods split: clip not read', e);
    return null;
  }
}

/** A বাকি was just saved: try it now. */
export function kickGoodsSplit(): Promise<void> {
  return run().catch((e) => console.warn('goods split failed', e));
}

async function run() {
  const apiKey = geminiKey();
  if (!db || !apiKey || busy || !online) return;
  busy = true;
  try {
    const w = writer();
    const due = (await bakiToSplit(db, w.deviceId, goodsSplitSince(Date.now()))).filter((r) => (tries.get(r.id)?.nextAt ?? 0) <= Date.now());
    if (!due.length) return;
    const names = await knownNames(db, { learned: true });
    const deps: ClientDeps & { model: string } = { apiKey, model: DEFAULT_MODEL, fetch: fetch as unknown as ClientDeps['fetch'] };
    let saved = 0;
    for (const r of due) {
      const t = tries.get(r.id) ?? { failed: 0, bad: 0, nextAt: 0 };
      setSending(r.id, true);
      let res: Awaited<ReturnType<typeof splitGoods>>;
      let audio: Awaited<ReturnType<typeof clipOf>> = null;
      try {
        audio = r.fixed ? null : await clipOf(r.audio_path);
        res = await splitGoods(deps, { goods: r.goods, said: r.said, totalTaka: r.amount_poisha / 100, knownProducts: names.products, audio });
      } finally {
        setSending(r.id, false);
      }
      if (res.ok) {
        await saveGoodsSplit(db, w, { ledgerId: r.id, goods: r.goods, items: res.items, model: res.model });
        tries.delete(r.id);
        saved++;
        splitDone({ ledgerId: r.id, goods: r.goods, amountPoisha: r.amount_poisha, items: res.items });
        console.log(`MUDI_SPLIT ${r.id} (${audio ? 'audio' : 'text'}) → ${res.items.length} products`);
        continue;
      }
      console.log(`MUDI_SPLIT ${r.id} failed (${res.retry ? 'retry' : 'bad'}): ${res.error}`);
      if (!res.retry && t.bad + 1 >= MAX_BAD) {
        await saveGoodsSplit(db, w, { ledgerId: r.id, goods: r.goods, items: [], model: null });
        tries.delete(r.id);
        saved++;
        splitDone({ ledgerId: r.id, goods: r.goods, amountPoisha: r.amount_poisha, items: [] });
        continue;
      }
      const failed = res.retry ? t.failed + 1 : t.failed;
      tries.set(r.id, { failed, bad: res.retry ? t.bad : t.bad + 1, nextAt: Date.now() + retryAfterMs(failed) });
      // network or quota: the rest would fail the same way; next tick
      if (res.retry) break;
    }
    if (saved) {
      dataChanged();
      syncAfterSave();
    }
  } finally {
    busy = false;
  }
}
