/**
 * Remote app update, the Android side (AppUpdateModule.kt). Paths may be file:// URIs.
 * Missing native module (Jest, old dev build) → canUpdate() false; the update screen says so.
 */
import { requireOptionalNativeModule } from 'expo';

export interface NativeApkInfo {
  packageName: string;
  versionCode: number;
  sameSigner: boolean;
}

interface Native {
  versionCode(): number;
  copySelf(output: string): Promise<{ bytes: number }>;
  apkInfo(path: string): Promise<NativeApkInfo | null>;
  canInstall(): boolean;
  openInstallSettings(): void;
  install(path: string): Promise<void>;
}

const native = requireOptionalNativeModule<Native>('AppUpdate');

export const canUpdate = () => native !== null;

const need = (): Native => {
  if (!native) throw new Error('AppUpdate native module missing');
  return native;
};

/** Installed versionCode (0 without the native module). */
export const installedVersionCode = (): number => native?.versionCode() ?? 0;
export const copySelf = (output: string) => need().copySelf(output);
export const apkInfo = (path: string) => need().apkInfo(path);
export const canInstallApps = () => need().canInstall();
export const openInstallSettings = () => need().openInstallSettings();
export const installApk = (path: string) => need().install(path);
