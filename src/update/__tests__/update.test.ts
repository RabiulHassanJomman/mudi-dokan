import { FakeDrive } from '../../drive/__tests__/fakeDrive';
import {
  APP_PACKAGE,
  canPublish,
  checkApk,
  installUpdate,
  parseNotice,
  publishUpdate,
  updateAvailable,
  updatePath,
  type ApkInfo,
  type InstallSteps,
  type PublishSteps,
  type UpdateNotice,
} from '../notice';

const APK = 'APK-BYTES-v120';
const notice = (over: Partial<UpdateNotice> = {}): UpdateNotice => ({
  id: 'app_update',
  version_code: 120,
  version_name: '0.1.120',
  drive_file_id: 'file-x',
  size: APK.length,
  published_at: 1,
  by: 'pixel',
  ...over,
});

describe('parseNotice', () => {
  it('reads a full doc', () => {
    expect(parseNotice({ id: 'app_update', version_code: 120, version_name: '0.1.120', drive_file_id: 'f', size: 10, published_at: 5, by: 'p' })).toEqual({
      id: 'app_update',
      version_code: 120,
      version_name: '0.1.120',
      drive_file_id: 'f',
      size: 10,
      published_at: 5,
      by: 'p',
    });
  });
  it.each([null, undefined, 'x', {}, { version_code: '120', version_name: 'a', drive_file_id: 'f', size: 1 }, { version_code: 120, version_name: '', drive_file_id: 'f', size: 1 }, { version_code: 120, version_name: 'a', drive_file_id: 'f', size: 0 }, { version_code: 1.5, version_name: 'a', drive_file_id: 'f', size: 1 }])(
    'rejects a broken doc %#',
    (d) => expect(parseNotice(d)).toBeNull(),
  );
});

describe('updateAvailable / canPublish', () => {
  it('only a newer version is an update', () => {
    expect(updateAvailable(null, 100)).toBe(false);
    expect(updateAvailable(notice(), 119)).toBe(true);
    expect(updateAvailable(notice(), 120)).toBe(false);
    expect(updateAvailable(notice(), 121)).toBe(false);
  });
  it('only a signed-in admin with a newer build may send', () => {
    const base = { isAdmin: true, signedIn: true, myCode: 121, notice: notice() };
    expect(canPublish(base)).toBe('ok');
    expect(canPublish({ ...base, notice: null })).toBe('ok');
    expect(canPublish({ ...base, isAdmin: false })).toBe('not_admin');
    expect(canPublish({ ...base, signedIn: false })).toBe('not_signed_in');
    expect(canPublish({ ...base, myCode: 120 })).toBe('not_newer');
    expect(canPublish({ ...base, myCode: 119 })).toBe('not_newer');
  });
});

function publishSetup() {
  const disk = new Map<string, string>([['file:///self.apk', APK]]);
  const drive = new FakeDrive(disk);
  const written: UpdateNotice[] = [];
  const order: string[] = [];
  const steps: PublishSteps = {
    drive,
    copySelf: async () => {
      order.push('copy');
      return { uri: 'file:///self.apk', bytes: APK.length };
    },
    removeLocal: async (uri) => {
      order.push('removeLocal');
      disk.delete(uri);
    },
    writeNotice: async (n) => {
      order.push(`notice ${n.drive_file_id}`);
      written.push(n);
    },
    now: () => 777,
  };
  return { disk, drive, written, order, steps };
}

describe('publishUpdate', () => {
  it('uploads the APK, then writes the notice, then removes older APKs', async () => {
    const t = publishSetup();
    const folder = await t.drive.folder(updatePath);
    await t.drive.uploadText('OLD', 'mudi-dokan-0.1.100-100.apk', 'x', folder);
    const n = await publishUpdate(t.steps, { code: 120, name: '0.1.120', deviceId: 'pixel' });
    expect(n).toEqual({ id: 'app_update', version_code: 120, version_name: '0.1.120', drive_file_id: n.drive_file_id, size: APK.length, published_at: 777, by: 'pixel' });
    const left = await t.drive.list(folder);
    expect(left.map((f) => [f.id, f.name, f.content])).toEqual([[n.drive_file_id, 'mudi-dokan-0.1.120-120.apk', APK]]);
    expect(t.order).toEqual(['copy', `notice ${n.drive_file_id}`, 'removeLocal']);
    expect(t.disk.has('file:///self.apk')).toBe(false);
  });

  it('writes no notice when the upload fails, and still removes the local copy', async () => {
    const t = publishSetup();
    t.drive.failNext = 2; // folder + upload
    await expect(publishUpdate(t.steps, { code: 120, name: '0.1.120', deviceId: 'pixel' })).rejects.toThrow();
    expect(t.written).toEqual([]);
    expect(t.disk.has('file:///self.apk')).toBe(false);
  });

  it('keeps the new APK on Drive if writing the notice fails (nothing points at it, the next send cleans up)', async () => {
    const t = publishSetup();
    t.steps.writeNotice = async () => {
      throw new Error('offline');
    };
    await expect(publishUpdate(t.steps, { code: 120, name: '0.1.120', deviceId: 'pixel' })).rejects.toThrow('offline');
    const again = publishSetup();
    again.drive.files = t.drive.files;
    again.drive.folders = t.drive.folders;
    again.disk.set('file:///self.apk', APK);
    const n = await publishUpdate(again.steps, { code: 121, name: '0.1.121', deviceId: 'pixel' });
    expect((await again.drive.list(await again.drive.folder(updatePath))).map((f) => f.id)).toEqual([n.drive_file_id]);
  });
});

function installSetup(over: Partial<{ info: (content: string) => ApkInfo | null; canInstall: boolean }> = {}) {
  const disk = new Map<string, string>();
  const drive = new FakeDrive(disk);
  const opened: string[] = [];
  const info =
    over.info ??
    ((c: string): ApkInfo | null => (c === APK ? { packageName: APP_PACKAGE, versionCode: 120, sameSigner: true } : c.startsWith('APK') ? { packageName: APP_PACKAGE, versionCode: 1, sameSigner: true } : null));
  const steps: InstallSteps = {
    drive,
    localUri: (code) => `file:///cache/update/${code}.apk`,
    localSize: async (uri) => (disk.has(uri) ? disk.get(uri)!.length : null),
    removeLocal: async (uri) => {
      disk.delete(uri);
    },
    apkInfo: async (uri) => (disk.has(uri) ? info(disk.get(uri)!) : null),
    canInstall: async () => over.canInstall ?? true,
    openInstaller: async (uri) => {
      opened.push(uri);
    },
  };
  return { disk, drive, opened, steps };
}

async function onDrive(drive: FakeDrive, content: string) {
  const up = await drive.uploadText(content, 'a.apk', 'x', await drive.folder(updatePath));
  return up.id;
}

describe('checkApk', () => {
  const ok: ApkInfo = { packageName: APP_PACKAGE, versionCode: 120, sameSigner: true };
  it('passes only this app, this version, same key, full size', () => {
    expect(checkApk(ok, APK.length, notice())).toBeNull();
    expect(checkApk(ok, null, notice())).toBe('missing');
    expect(checkApk(ok, 3, notice())).toMatch(/size/);
    expect(checkApk(null, APK.length, notice())).toBe('not an apk');
    expect(checkApk({ ...ok, packageName: 'com.evil' }, APK.length, notice())).toMatch(/package/);
    expect(checkApk({ ...ok, versionCode: 119 }, APK.length, notice())).toMatch(/version/);
    expect(checkApk({ ...ok, sameSigner: false }, APK.length, notice())).toBe('other signing key');
  });
});

describe('installUpdate', () => {
  it('downloads, checks and opens the installer', async () => {
    const t = installSetup();
    const n = notice({ drive_file_id: await onDrive(t.drive, APK) });
    expect(await installUpdate(t.steps, n)).toEqual({ ok: true });
    expect(t.opened).toEqual(['file:///cache/update/120.apk']);
    expect(t.drive.calls.filter((c) => c.startsWith('download'))).toHaveLength(1);
  });

  it('reuses a good file already downloaded', async () => {
    const t = installSetup();
    const n = notice({ drive_file_id: await onDrive(t.drive, APK) });
    t.disk.set('file:///cache/update/120.apk', APK);
    expect(await installUpdate(t.steps, n)).toEqual({ ok: true });
    expect(t.drive.calls.filter((c) => c.startsWith('download'))).toHaveLength(0);
  });

  it('replaces a partial file', async () => {
    const t = installSetup();
    const n = notice({ drive_file_id: await onDrive(t.drive, APK) });
    t.disk.set('file:///cache/update/120.apk', 'APK-BY');
    expect(await installUpdate(t.steps, n)).toEqual({ ok: true });
    expect(t.disk.get('file:///cache/update/120.apk')).toBe(APK);
  });

  it('download fails → nothing left on the phone, no installer', async () => {
    const t = installSetup();
    const n = notice({ drive_file_id: 'gone' });
    const r = await installUpdate(t.steps, n);
    expect(r).toMatchObject({ ok: false, reason: 'download' });
    expect(t.disk.size).toBe(0);
    expect(t.opened).toEqual([]);
  });

  const cases: [string, string, ((c: string) => ApkInfo | null) | undefined][] = [
    ['wrong version', 'APK-OTHER-VER-', undefined],
    ['other signing key', APK, () => ({ packageName: APP_PACKAGE, versionCode: 120, sameSigner: false })],
    ['other app', APK, () => ({ packageName: 'com.other', versionCode: 120, sameSigner: true })],
    ['not an apk', 'garbage-bytes-', () => null],
  ];
  it.each(cases)('%s → bad_file, removed, no installer', async (_why, content, info) => {
    const t = installSetup(info ? { info } : {});
    const n = notice({ drive_file_id: await onDrive(t.drive, content), size: content.length });
    const r = await installUpdate(t.steps, n);
    expect(r).toMatchObject({ ok: false, reason: 'bad_file' });
    expect(t.disk.size).toBe(0);
    expect(t.opened).toEqual([]);
  });

  it('no install permission yet → keeps the file for after the user allows it', async () => {
    const t = installSetup({ canInstall: false });
    const n = notice({ drive_file_id: await onDrive(t.drive, APK) });
    expect(await installUpdate(t.steps, n)).toEqual({ ok: false, reason: 'needs_permission' });
    expect(t.disk.get('file:///cache/update/120.apk')).toBe(APK);
    t.steps.canInstall = async () => true;
    expect(await installUpdate(t.steps, n)).toEqual({ ok: true });
    expect(t.drive.calls.filter((c) => c.startsWith('download'))).toHaveLength(1);
  });

  it('installer error is reported', async () => {
    const t = installSetup();
    t.steps.openInstaller = async () => {
      throw new Error('no activity');
    };
    const n = notice({ drive_file_id: await onDrive(t.drive, APK) });
    expect(await installUpdate(t.steps, n)).toEqual({ ok: false, reason: 'installer', message: 'no activity' });
  });
});
