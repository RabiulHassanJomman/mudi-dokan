import { useEffect, useRef } from 'react';
import { Stack, useRootNavigationState, useRouter } from 'expo-router';
import { SQLiteProvider, useSQLiteContext } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';

import { DATABASE_NAME, initDatabase } from '../db/client';
import { addMissingBakiGoods, fixMultipliedAmounts, learnFromSaved, moveToSavings } from '../db/repo';
import { isBakiEachDone, isBakiGoodsDone, markBakiEachDone, markBakiGoodsDone, writer } from '../device';
import { nav } from '../lib/nav';
import { dataChanged, mergePairs, onFirstSync, startSync, syncAfterSave, useDataVersion } from '../sync/app';
import { startDrive } from '../drive/app';
import { WipeNotice } from '../components/WipeNotice';
import { RemoteLogoutNotice } from '../components/RemoteLogoutNotice';
import { registerDriveTask } from '../drive/background';
import { startGoodsSplit } from '../lib/splitGoods';
import { startUnderstand } from '../lib/understand';
import { startUpdates } from '../update/app';
import { colors } from '../theme/tokens';

/**
 * Must be one constant object: SQLiteProvider reopens the DB (and re-runs onInit, i.e. the
 * migration) whenever `options` changes identity — an inline {} did that on every render.
 */
const DB_OPTIONS = { enableChangeListener: true } as const;

export default function RootLayout() {
  return (
    <SQLiteProvider databaseName={DATABASE_NAME} onInit={initDatabase} options={DB_OPTIONS}>
      <StatusBar style="dark" />
      <NavReady />
      <SyncBoot />
      <SavingsRule />
      <WipeNotice />
      <RemoteLogoutNotice />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="say" options={{ animation: 'fade' }} />
        <Stack.Screen name="confirm" options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="debug-log" />
        <Stack.Screen name="wipe" />
        <Stack.Screen name="setup" options={{ animation: 'fade' }} />
        <Stack.Screen name="tutorial" options={{ animation: 'fade' }} />
        <Stack.Screen name="pick" options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="customer/[id]" />
        <Stack.Screen name="remind" />
        <Stack.Screen name="import" />
        <Stack.Screen name="cash" />
        <Stack.Screen name="day-review" />
        <Stack.Screen name="cash-count" />
        <Stack.Screen name="history" />
        <Stack.Screen name="settings" />
        <Stack.Screen name="devices" />
        <Stack.Screen name="sync" />
        <Stack.Screen name="drive" />
        <Stack.Screen name="backup" />
        <Stack.Screen name="update" />
        <Stack.Screen name="merge" options={{ animation: 'slide_from_bottom' }} />
      </Stack>
    </SQLiteProvider>
  );
}

/**
 * Tells the nav queue when the root navigator is mounted (taps made before that run then) and
 * hands it this root's own router: when Android starts a second activity (after an app update),
 * the old root's unmount unbinds expo-router's global router, but this one keeps working.
 */
function NavReady() {
  const key = useRootNavigationState()?.key;
  const own = useRouter();
  useEffect(() => (key ? nav.attach(own) : undefined), [key, own]);
  return null;
}

/**
 * Starts sync once the DB is migrated (SQLiteProvider renders children after onInit).
 * After the first pull from the shop account: "এই দুইটা কি একই?" if the two phones made the
 * same product/customer.
 */
function SyncBoot() {
  const db = useSQLiteContext();
  useEffect(() => {
    void startSync().catch((e) => console.warn('sync start failed', e));
    // step 8: voice clips to Drive, nightly backup, 30-day audio retention
    startDrive();
    void registerDriveTask();
    // offline 🎤: clips recorded with no internet are read when it is back
    startUnderstand(db);
    // বাকি goods → products by Gemini, in the background (needs internet and a key in the build)
    startGoodsSplit(db);
    // remote app update: listen for the admin's "everyone, install this version"
    startUpdates();
    // once: old বাকি lines that show only "বাকি" get the goods their sentence had; saved goods teach their names
    if (!isBakiGoodsDone()) {
      void (async () => {
        const n = await addMissingBakiGoods(db, writer());
        await learnFromSaved(db);
        markBakiGoodsDone();
        console.log(`MUDI_REPARSE baki goods added: ${n}`);
      })().catch((e) => console.warn('baki goods reparse failed', e));
    }
    // once: বাকি / নগদ বিক্রি / মাল কেনা saved as count × price ("দুইটা আচার ১০ টাকা করে" → ৳২০) get the amount said back
    if (!isBakiEachDone()) {
      void (async () => {
        const n = await fixMultipliedAmounts(db, writer());
        markBakiEachDone();
        console.log(`MUDI_REPARSE amounts fixed: baki ${n.baki}, sale ${n.sale}, purchase ${n.purchase}`);
      })().catch((e) => console.warn('amount fix failed', e));
    }
    return onFirstSync(() => {
      void mergePairs(db).then((p) => {
        if (p.length) nav.push('/merge');
      });
    });
  }, [db]);
  return null;
}

/** At start and whenever rows come in: a bill, rent or বেতন another phone's older app saved as cash moves to সঞ্চয়. */
function SavingsRule() {
  const db = useSQLiteContext();
  const version = useDataVersion();
  /** One at a time: a sync brings many changes in a burst; those meanwhile = one more run after. */
  const run = useRef({ busy: false, again: false });
  useEffect(() => {
    const r = run.current;
    if (r.busy) {
      r.again = true;
      return;
    }
    r.busy = true;
    void (async () => {
      try {
        do {
          r.again = false;
          const moved = await moveToSavings(db, writer());
          for (const m of moved) console.log(`MUDI_SAVINGS moved ${m.id} (${m.mine ? 'saved on this phone' : 'saved on another phone'})`);
          if (moved.length) {
            dataChanged();
            syncAfterSave();
          }
        } while (r.again);
      } catch (e) {
        console.warn('savings rule', e);
      } finally {
        r.busy = false;
      }
    })();
  }, [db, version]);
  return null;
}
