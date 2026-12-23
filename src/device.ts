/**
 * This phone's identity. Kept in expo-sqlite's kv-store (a separate local
 * file), not in the synced tables: every phone has its own.
 * Setup sets the name and role; until then: "এই ফোন", role unset.
 */
import { Platform } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { Storage } from 'expo-sqlite/kv-store';

import type { Writer } from './db/repo';
import { readSeen, seenNow, type Seen } from './domain/whatsNew';

const KEY_ID = 'device_id';
const KEY_NAME = 'device_name';
const KEY_ROLE = 'device_role';
const KEY_SETUP = 'setup_done';

export type DeviceRole = 'owner' | 'staff';

export interface DeviceInfo {
  id: string;
  name: string;
  role: DeviceRole | null;
}

export function getDevice(): DeviceInfo {
  let id = Storage.getItemSync(KEY_ID);
  if (!id) {
    id = randomUUID();
    Storage.setItemSync(KEY_ID, id);
  }
  const role = Storage.getItemSync(KEY_ROLE);
  return {
    id,
    name: Storage.getItemSync(KEY_NAME) ?? 'এই ফোন',
    role: role === 'owner' || role === 'staff' ? role : null,
  };
}

export function writer(device: DeviceInfo = getDevice()): Writer {
  return { deviceId: device.id, deviceName: device.name, newId: randomUUID, now: Date.now };
}

/** After Setup is saved (the devices row has the same values; this copy is read synchronously). */
export function setDevice(name: string, role: DeviceRole): void {
  Storage.setItemSync(KEY_NAME, name);
  Storage.setItemSync(KEY_ROLE, role);
}

/** প্রথমবার চালু runs until this phone has saved Setup once. */
export const isSetupDone = () => Storage.getItemSync(KEY_SETUP) === '1';
export const markSetupDone = () => Storage.setItemSync(KEY_SETUP, '1');

/** After a wipe: প্রথমবার চালু runs again (the name and role stay filled in). */
export const clearSetupDone = () => Storage.removeItemSync(KEY_SETUP);

/**
 * অ্যাপ শেখা (first-time tutorial): shown once after the first Setup on a new phone. Not cleared
 * by a wipe (it's about this phone's user, not the shop's data).
 */
const KEY_TUTORIAL = 'tutorial_seen';
export const isTutorialSeen = () => Storage.getItemSync(KEY_TUTORIAL) === '1';
export const markTutorialSeen = () => Storage.setItemSync(KEY_TUTORIAL, '1');

/** "নতুন কী এসেছে" (domain/whatsNew): what this phone was last told; null = never. */
const KEY_WHATS_NEW = 'whats_new_seen';
export const getWhatsNewSeen = (): Seen | null => readSeen(Storage.getItemSync(KEY_WHATS_NEW));
export const markWhatsNewSeen = (code: number) => Storage.setItemSync(KEY_WHATS_NEW, JSON.stringify(seenNow(code)));

/** Old বাকি lines read again for their goods, and names learned from saved goods (once per phone). */
const KEY_BAKI_GOODS = 'baki_goods_reparsed';
export const isBakiGoodsDone = () => Storage.getItemSync(KEY_BAKI_GOODS) === '1';
export const markBakiGoodsDone = () => Storage.setItemSync(KEY_BAKI_GOODS, '1');

/**
 * বাকি, নগদ বিক্রি and মাল কেনা saved as count × price (Dec 17–20) get the amount said back
 * (once per phone). A new key: the first build (Dec 20) fixed only বাকি; running again is safe.
 */
const KEY_BAKI_EACH = 'each_amounts_fixed';
export const isBakiEachDone = () => Storage.getItemSync(KEY_BAKI_EACH) === '1';
export const markBakiEachDone = () => Storage.setItemSync(KEY_BAKI_EACH, '1');

/**
 * বাকি goods → products by Gemini (v21): only বাকি saved from the first start of that build on
 * (older ones are not sent). Set once per phone.
 */
const KEY_SPLIT_SINCE = 'goods_split_since';
export function goodsSplitSince(now: number): number {
  const v = Number(Storage.getItemSync(KEY_SPLIT_SINCE));
  if (Number.isFinite(v) && v > 0) return v;
  Storage.setItemSync(KEY_SPLIT_SINCE, String(now));
  return now;
}

/**
 * When this phone started sending নগদ বিক্রি / মাল কেনা / খরচ to Gemini (Dec 18): the start of the
 * day it was first on, so that day's entries are sent too (user asked). Set once per phone.
 */
const KEY_ENTRY_SPLIT_SINCE = 'entry_split_since';
export function entrySplitSince(startOfToday: number): number {
  const v = Number(Storage.getItemSync(KEY_ENTRY_SPLIT_SINCE));
  if (Number.isFinite(v) && v > 0) return v;
  Storage.setItemSync(KEY_ENTRY_SPLIT_SINCE, String(startOfToday));
  return startOfToday;
}

/** goodsSplitSince without setting it: null until this phone has started sending. */
export function goodsSplitSinceIfSet(): number | null {
  const v = Number(Storage.getItemSync(KEY_SPLIT_SINCE));
  return Number.isFinite(v) && v > 0 ? v : null;
}

/**
 * ফোনগুলো: this phone's sign-in session. A new one on each Google sign-in (kept across
 * restarts, cleared at লগ আউট), so an admin's remote logout ends only the session it saw.
 */
const KEY_SESSION = 'sign_in_session';
export const getSession = () => Storage.getItemSync(KEY_SESSION);
export function startSession(): string {
  const s = randomUUID();
  Storage.setItemSync(KEY_SESSION, s);
  return s;
}
export const clearSession = () => Storage.removeItemSync(KEY_SESSION);

/** "Pixel 7" etc. for the list (Android's Build.MODEL); null if unknown. */
export function deviceModel(): string | null {
  const c = Platform.constants as { Model?: string };
  return c.Model?.trim() || null;
}
