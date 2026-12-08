/**
 * Remote app update in the app (RN side of src/update/notice.ts).
 * - listens to shops/{uid}/meta/app_update while signed in
 * - home card + ⚙ › অ্যাপ আপডেট when the notice is newer than this phone's versionCode
 * - "আপডেট করুন": Drive download → check → Android's install screen (one tap)
 * - admin: "সব ফোনে আপডেট পাঠান" uploads this phone's own APK and writes the notice
 */
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';

import { apkInfo, canInstallApps, canUpdate, copySelf, installApk, installedVersionCode, openInstallSettings } from '../../modules/app-update';
import { getDevice } from '../device';
import { driveForUpdate } from '../drive/app';
import { BUILD } from '../lib/buildInfo';
import { watchAccount, type Account } from '../sync/auth';
import { listenAppUpdate, writeAppUpdate } from '../sync/firestore';
import { installUpdate, publishUpdate, updateAvailable, type InstallResult, type UpdateNotice } from './notice';

export type UpdatePhase = 'idle' | 'downloading' | 'needs_permission' | 'installer' | 'sending';

export interface UpdateState {
  /** The native module is in this build (an older build can't update itself). */
  supported: boolean;
  myCode: number;
  notice: UpdateNotice | null;
  /** notice is newer than this phone */
  available: boolean;
  phase: UpdatePhase;
  account: Account | null;
}

let state: UpdateState = { supported: canUpdate(), myCode: installedVersionCode(), notice: null, available: false, phase: 'idle', account: null };
const subs = new Set<(s: UpdateState) => void>();

function set(patch: Partial<UpdateState>): void {
  state = { ...state, ...patch };
  state.available = state.supported && updateAvailable(state.notice, state.myCode);
  for (const fn of subs) fn(state);
}

export function useAppUpdate(): UpdateState {
  const [s, setS] = useState(state);
  useEffect(() => {
    subs.add(setS);
    setS(state);
    return () => {
      subs.delete(setS);
    };
  }, []);
  return s;
}

const updateDir = () => new Directory(Paths.cache, 'update');
const fileFor = (code: number) => new File(updateDir(), `${code}.apk`);

/** Downloaded APKs this phone has already installed (or something older) are removed. */
function cleanOld(): void {
  try {
    const dir = updateDir();
    if (!dir.exists) return;
    for (const f of dir.list()) {
      const code = Number(f.name.replace(/\.apk$/, ''));
      if (!(code > state.myCode)) f.delete();
    }
  } catch (e) {
    console.warn('update clean', e);
  }
}

let started = false;
/** Starts once (root layout). */
export function startUpdates(): void {
  if (started || !state.supported) return;
  started = true;
  cleanOld();
  let stop: (() => void) | null = null;
  watchAccount((a) => {
    stop?.();
    stop = null;
    set({ account: a, notice: a ? state.notice : null });
    if (a) {
      stop = listenAppUpdate(
        a.uid,
        (n) => set({ notice: n }),
        (e) => console.warn('app_update listen', e),
      );
    }
  });
  // back from Android's "install unknown apps" page: go on by itself if it was allowed
  AppState.addEventListener('change', (s) => {
    if (s === 'active' && state.phase === 'needs_permission' && canInstallApps()) void installNow();
    if (s === 'active' && state.phase === 'installer') set({ phase: 'idle' }); // install screen closed (পরে / cancelled)
  });
}

export type InstallNow = InstallResult | { ok: false; reason: 'offline' | 'no_access' | 'none' };

/** "আপডেট করুন" */
export async function installNow(): Promise<InstallNow> {
  const n = state.notice;
  if (!state.available || !n) return { ok: false, reason: 'none' };
  set({ phase: 'downloading' });
  const drive = await driveForUpdate();
  if (!drive.ok) {
    set({ phase: 'idle' });
    return drive;
  }
  const dir = updateDir();
  if (!dir.exists) dir.create({ intermediates: true });
  const r = await installUpdate(
    {
      drive: drive.api,
      localUri: (code) => fileFor(code).uri,
      localSize: async (uri) => {
        const f = new File(uri);
        return f.exists ? f.size : null;
      },
      removeLocal: async (uri) => {
        const f = new File(uri);
        if (f.exists) f.delete();
      },
      apkInfo: (uri) => apkInfo(uri),
      canInstall: async () => canInstallApps(),
      openInstaller: (uri) => installApk(uri),
    },
    n,
  );
  if (r.ok) set({ phase: 'installer' });
  else if (r.reason === 'needs_permission') {
    set({ phase: 'needs_permission' });
    openInstallSettings();
  } else {
    console.warn('app update', r);
    set({ phase: 'idle' });
  }
  return r;
}

/** The user said না on the "allow installs" page and came back: stop waiting. */
export const cancelInstall = () => set({ phase: 'idle' });

export type PublishNow = { ok: true; notice: UpdateNotice } | { ok: false; reason: 'offline' | 'no_access' | 'error'; message?: string };

/** Admin: "সব ফোনে আপডেট পাঠান" (the screen checks canPublish first). */
export async function publishNow(): Promise<PublishNow> {
  const a = state.account;
  if (!a) return { ok: false, reason: 'no_access' };
  set({ phase: 'sending' });
  try {
    const drive = await driveForUpdate();
    if (!drive.ok) return drive;
    const dir = updateDir();
    if (!dir.exists) dir.create({ intermediates: true });
    const self = new File(dir, 'self.apk');
    const notice = await publishUpdate(
      {
        drive: drive.api,
        copySelf: async () => ({ uri: self.uri, bytes: (await copySelf(self.uri)).bytes }),
        removeLocal: async (uri) => {
          const f = new File(uri);
          if (f.exists) f.delete();
        },
        writeNotice: (n) => writeAppUpdate(a.uid, n),
        now: () => Date.now(),
      },
      { code: state.myCode, name: BUILD.version, deviceId: getDevice().id },
    );
    set({ notice });
    return { ok: true, notice };
  } catch (e) {
    console.warn('publish update', e);
    return { ok: false, reason: 'error', message: e instanceof Error ? e.message : String(e) };
  } finally {
    set({ phase: 'idle' });
  }
}
