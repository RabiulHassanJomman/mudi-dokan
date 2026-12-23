/**
 * বাকি goods → products by Gemini, in the background (v21, Dec 18, user asked). While the app is
 * open and online, each বাকি with goods that this phone saved is sent to Gemini (gemini/split) and
 * the product list is kept next to it (repo.saveGoodsSplit), then synced. Saving never waits for
 * it, and with no internet the goods simply stay as one text until it is back. Display only:
 * stock is not touched. No key in the build (EXPO_PUBLIC_GEMINI_KEY in .env) = off.
 */
import NetInfo from '@react-native-community/netinfo';
import { File } from 'expo-file-system';

import { bakiToResplit, bakiToSplit, entriesToSplit, knownNames, resaveGoodsSplit, saveGoodsSplit, type Db } from '../db/repo';
import { useCallback, useSyncExternalStore } from 'react';
import { entrySplitSince, goodsSplitSince, goodsSplitSinceIfSet, writer } from '../device';
import { dayStart, today } from '../domain/cash';
import { splitStage, type SplitStage, type SplitState } from '../domain/goodsSplit';
import { goodsWithSaidPrices } from '../domain/reparse';
import { resolveClip } from '../drive/app';
import { hasDriveAccess } from '../drive/google';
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
/**
 * Once (Dec 23, user asked): the বাকি of Dec 22 and 23 are sent again, with their clips, so their
 * lists get the prices said. A list made since `before` is done; tried for three days, then never.
 */
const RERUN = {
  from: Date.parse('2026-12-22T00:00:00+06:00'),
  to: Date.parse('2026-12-24T00:00:00+06:00'),
  before: Date.parse('2026-12-23T19:59:00+06:00'),
  until: Date.parse('2026-12-26T00:00:00+06:00'),
};
/** Re-run বাকি Gemini gave nothing usable for: the old list stays, not tried again until the app restarts. */
const rerunGivenUp = new Set<string>();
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

/** Called once the DB is ready (root layout). */
export function startGoodsSplit(d: Db) {
  db = d;
  if (started || !geminiKey()) return;
  started = true;
  goodsSplitSince(Date.now());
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
    await rerun(db, w, apiKey);
    // বাকি first, then (Dec 18) spoken নগদ বিক্রি / মাল কেনা / খরচ from the day this was first on
    const all = [
      ...(await bakiToSplit(db, w.deviceId, goodsSplitSince(Date.now()))).map((r) => ({ ...r, kind: 'baki' as const })),
      ...(await entriesToSplit(db, w.deviceId, entrySplitSince(dayStart(today())))),
    ];
    const due = all.filter((r) => (tries.get(r.id)?.nextAt ?? 0) <= Date.now());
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
        res = await splitGoods(deps, { goods: r.goods, said: r.said, totalTaka: r.amount_poisha / 100, knownProducts: names.products, audio, kind: r.kind });
      } finally {
        setSending(r.id, false);
      }
      if (res.ok) {
        await saveGoodsSplit(db, w, { ledgerId: r.id, goods: r.goods, items: res.items, model: res.model });
        tries.delete(r.id);
        saved++;
        console.log(`MUDI_SPLIT ${r.kind} ${r.id} (${audio ? 'audio' : 'text'}) → ${res.items.length} products`);
        continue;
      }
      console.log(`MUDI_SPLIT ${r.id} failed (${res.retry ? 'retry' : 'bad'}): ${res.error}`);
      if (!res.retry && t.bad + 1 >= MAX_BAD) {
        await saveGoodsSplit(db, w, { ledgerId: r.id, goods: r.goods, items: [], model: null });
        tries.delete(r.id);
        saved++;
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

/** The clip on this phone, else its Drive copy; never opens Google's "allow Drive" screen by itself. */
async function rerunClip(d: Db, ref: string | null) {
  if (!ref) return null;
  const here = ref.startsWith('drive:') ? null : await clipOf(ref);
  if (here || !(await hasDriveAccess().catch(() => false))) return here;
  const found = await resolveClip(d, ref);
  return found.ok ? clipOf(found.uri) : null;
}

async function rerun(d: Db, w: ReturnType<typeof writer>, apiKey: string) {
  if (Date.now() < RERUN.before || Date.now() >= RERUN.until) return;
  const rows = (await bakiToResplit(d, RERUN.from, RERUN.to, RERUN.before)).filter(
    (r) => !rerunGivenUp.has(r.id) && (tries.get(r.id)?.nextAt ?? 0) <= Date.now(),
  );
  if (!rows.length) return;
  console.log(`MUDI_RERUN ${rows.length} to do`);
  const { products } = await knownNames(d, { learned: true });
  const deps: ClientDeps & { model: string } = { apiKey, model: DEFAULT_MODEL, fetch: fetch as unknown as ClientDeps['fetch'] };
  for (const r of rows) {
    const { goods, sameGoods } = goodsWithSaidPrices(r);
    setSending(r.id, true);
    try {
      const audio = sameGoods ? await rerunClip(d, r.audio_path) : null;
      const res = await splitGoods(deps, { goods, said: r.said, totalTaka: r.amount_poisha / 100, knownProducts: products, audio, kind: 'baki' });
      if (!res.ok && res.retry) {
        const failed = (tries.get(r.id)?.failed ?? 0) + 1;
        tries.set(r.id, { failed, bad: 0, nextAt: Date.now() + retryAfterMs(failed) });
        console.log(`MUDI_RERUN ${r.id} later: ${res.error}`);
        break; // network or quota: the rest would fail the same way
      }
      if (!res.ok || !res.items.length) {
        rerunGivenUp.add(r.id);
        console.log(`MUDI_RERUN ${r.id} nothing usable, the old list stays`);
        continue;
      }
      tries.delete(r.id);
      const ok = await resaveGoodsSplit(d, w, { ledgerId: r.id, goods, items: res.items, model: res.model, before: RERUN.before });
      const priced = res.items.filter((i) => i.price).length;
      console.log(`MUDI_RERUN ${r.id} (${audio ? 'audio' : 'text'}) ${ok ? 'saved' : 'newer list kept'}: ${res.items.length} products, ${priced} priced`);
      if (ok) dataChanged();
    } finally {
      setSending(r.id, false);
    }
  }
  syncAfterSave();
}
