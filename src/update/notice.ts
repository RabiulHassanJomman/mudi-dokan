/**
 * Remote app update (docs/PLAN.md › Remote app update). Pure TS: no RN imports.
 *
 * The admin phone uploads its own installed APK to the shop's Drive (Mudi Dokan/App) and
 * writes one Firestore doc, shops/{uid}/meta/app_update. Every phone listens to it; a phone
 * whose versionCode is lower shows "নতুন আপডেট আছে", downloads the APK, checks it and opens
 * Android's install screen (one tap; Android never installs a sideloaded app silently).
 */
import type { DriveApi } from '../drive/api';
import { ROOT_FOLDER } from '../drive/api';

export const APP_PACKAGE = 'com.mudidokan.app';
export const APK_MIME = 'application/vnd.android.package-archive';
export const UPDATE_FOLDER = 'App';
export const updatePath = [ROOT_FOLDER, UPDATE_FOLDER] as const;
export const UPDATE_DOC_ID = 'app_update';

/** shops/{uid}/meta/app_update */
export interface UpdateNotice {
  id: typeof UPDATE_DOC_ID;
  version_code: number;
  version_name: string;
  drive_file_id: string;
  /** APK bytes, checked after the download. */
  size: number;
  published_at: number;
  /** device_id of the admin phone that sent it */
  by: string;
}

const isPosInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0;
const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/** A Firestore doc → notice, or null if anything is missing or odd (never trust the shape). */
export function parseNotice(data: unknown): UpdateNotice | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  if (!isPosInt(d.version_code) || !isText(d.version_name) || !isText(d.drive_file_id) || !isPosInt(d.size)) return null;
  return {
    id: UPDATE_DOC_ID,
    version_code: d.version_code,
    version_name: d.version_name,
    drive_file_id: d.drive_file_id,
    size: d.size,
    published_at: typeof d.published_at === 'number' ? d.published_at : 0,
    by: typeof d.by === 'string' ? d.by : '',
  };
}

/** This phone should update: the shop's notice is newer than what is installed. */
export const updateAvailable = (notice: UpdateNotice | null, myCode: number): notice is UpdateNotice =>
  !!notice && notice.version_code > myCode;

export type PublishCheck = 'ok' | 'not_admin' | 'not_signed_in' | 'not_newer';

/** Only an admin, signed in, and only a build newer than the one the shop already has. */
export function canPublish(o: { isAdmin: boolean; signedIn: boolean; myCode: number; notice: UpdateNotice | null }): PublishCheck {
  if (!o.signedIn) return 'not_signed_in';
  if (!o.isAdmin) return 'not_admin';
  if (o.notice && o.notice.version_code >= o.myCode) return 'not_newer';
  return 'ok';
}

export const apkName = (code: number, name: string) => `mudi-dokan-${name}-${code}.apk`;

// ── admin: send this phone's version to every phone ──────────────────

export interface PublishSteps {
  drive: DriveApi;
  /** Copies this phone's installed APK to a local file; returns its file:// uri and bytes. */
  copySelf(): Promise<{ uri: string; bytes: number }>;
  removeLocal(uri: string): Promise<void>;
  writeNotice(n: UpdateNotice): Promise<void>;
  now(): number;
}

/**
 * Upload first, notice second: a phone never sees a notice whose file isn't there yet.
 * Older APKs in Mudi Dokan/App go only after the new notice is written (a phone in the middle
 * of downloading the old one just fails and tries the new one).
 */
export async function publishUpdate(s: PublishSteps, me: { code: number; name: string; deviceId: string }): Promise<UpdateNotice> {
  const local = await s.copySelf();
  try {
    const folder = await s.drive.folder(updatePath);
    const up = await s.drive.uploadFile(local.uri, apkName(me.code, me.name), APK_MIME, folder);
    if (up.size && up.size !== local.bytes) throw new Error(`upload size ${up.size} ≠ ${local.bytes}`);
    const notice: UpdateNotice = {
      id: UPDATE_DOC_ID,
      version_code: me.code,
      version_name: me.name,
      drive_file_id: up.id,
      size: local.bytes,
      published_at: s.now(),
      by: me.deviceId,
    };
    await s.writeNotice(notice);
    for (const f of await s.drive.list(folder)) {
      if (f.id !== up.id) await s.drive.remove(f.id).catch(() => undefined);
    }
    return notice;
  } finally {
    await s.removeLocal(local.uri).catch(() => undefined);
  }
}

// ── every phone: download, check, install ───────────────────────────

export interface ApkInfo {
  packageName: string;
  versionCode: number;
  /** Signed with the same key as the installed app (else Android refuses the update). */
  sameSigner: boolean;
}

export interface InstallSteps {
  drive: DriveApi;
  /** Local file for this version (cache); same uri every time for the same code. */
  localUri(code: number): string;
  /** Bytes of a local file, null if it isn't there. */
  localSize(uri: string): Promise<number | null>;
  removeLocal(uri: string): Promise<void>;
  apkInfo(uri: string): Promise<ApkInfo | null>;
  /** "Install unknown apps" allowed for this app. */
  canInstall(): Promise<boolean>;
  /** Opens Android's install screen for the file. */
  openInstaller(uri: string): Promise<void>;
}

export type InstallResult =
  | { ok: true }
  | { ok: false; reason: 'download' | 'bad_file' | 'needs_permission' | 'installer'; message?: string };

/** The downloaded file is this app, this version, the same signing key and the full size. */
export function checkApk(info: ApkInfo | null, bytes: number | null, n: UpdateNotice): string | null {
  if (bytes === null) return 'missing';
  if (bytes !== n.size) return `size ${bytes} ≠ ${n.size}`;
  if (!info) return 'not an apk';
  if (info.packageName !== APP_PACKAGE) return `package ${info.packageName}`;
  if (info.versionCode !== n.version_code) return `version ${info.versionCode} ≠ ${n.version_code}`;
  if (!info.sameSigner) return 'other signing key';
  return null;
}

/**
 * Reuses a good file already downloaded (the user said "পরে" or went to allow installs);
 * a bad or partial one is removed and downloaded again once.
 */
export async function installUpdate(s: InstallSteps, n: UpdateNotice): Promise<InstallResult> {
  const uri = s.localUri(n.version_code);
  let problem = checkApk(await s.apkInfo(uri).catch(() => null), await s.localSize(uri), n);
  if (problem) {
    await s.removeLocal(uri).catch(() => undefined);
    try {
      await s.drive.download(n.drive_file_id, uri);
    } catch (e) {
      await s.removeLocal(uri).catch(() => undefined);
      return { ok: false, reason: 'download', message: e instanceof Error ? e.message : String(e) };
    }
    problem = checkApk(await s.apkInfo(uri).catch(() => null), await s.localSize(uri), n);
    if (problem) {
      await s.removeLocal(uri).catch(() => undefined);
      return { ok: false, reason: 'bad_file', message: problem };
    }
  }
  if (!(await s.canInstall())) return { ok: false, reason: 'needs_permission' };
  try {
    await s.openInstaller(uri);
  } catch (e) {
    return { ok: false, reason: 'installer', message: e instanceof Error ? e.message : String(e) };
  }
  return { ok: true };
}

// ── words (read aloud) ──────────────────────────────────────────────

export const UPDATE_WORDS = {
  available: 'নতুন আপডেট আছে। আপডেট করুন চাপুন। হিসাব সব থাকবে।',
  downloading: 'আপডেট নামানো হচ্ছে, একটু অপেক্ষা করুন।',
  installTap: 'এখন ইনস্টল চাপুন। হিসাব সব থাকবে।',
  needsPermission: 'একবার অনুমতি দিতে হবে। পরের পাতায় "এই উৎস থেকে অনুমতি দিন" চালু করে ফিরে আসুন।',
  download: 'আপডেট নামানো গেল না। ইন্টারনেট দেখে আবার চেষ্টা করুন।',
  badFile: 'আপডেট ফাইলটা ঠিক নেই। অ্যাডমিনকে আবার পাঠাতে বলুন।',
  installer: 'ইনস্টল খোলা গেল না। আবার চেষ্টা করুন।',
  noDrive: 'আপডেট নামাতে Google Drive-এর অনুমতি লাগবে।',
  upToDate: 'এই ফোনে সবচেয়ে নতুন অ্যাপ আছে।',
  published: 'সব ফোনে আপডেট পাঠানো হয়েছে।',
  publishFailed: 'আপডেট পাঠানো গেল না। ইন্টারনেট দেখে আবার চেষ্টা করুন।',
  sending: 'আপডেট পাঠানো হচ্ছে, একটু অপেক্ষা করুন।',
} as const;

export const PUBLISH_BLOCKED_BN: Record<Exclude<PublishCheck, 'ok'>, string> = {
  not_admin: 'শুধু অ্যাডমিন আপডেট পাঠাতে পারেন।',
  not_signed_in: 'Google অ্যাকাউন্টে ঢুকলে আপডেট পাঠানো যাবে।',
  not_newer: 'সব ফোনে এই ভার্সন বা নতুনটা আগেই পাঠানো আছে।',
};
