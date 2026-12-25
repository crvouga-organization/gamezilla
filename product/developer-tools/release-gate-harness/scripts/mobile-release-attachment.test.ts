import { expect, test } from 'bun:test';
import { mkdtempSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import {
  attachmentInfo,
  clearUploads,
  updateAttachment,
} from './mobile-setup/attachment';

const sign = {
  step: 'sign',
  team: 'AB12345678',
  bundle: 'app.example.mobile',
  owner: '',
  id: '1',
  backup: false,
  sign: 'upload',
  group: '',
  settings: [],
} as const;
test('certificate drafts are encrypted, scoped, replaceable and removable', async () => {
  const vault = mkdtempSync(join(tmpdir(), 'signing-upload-'));
  const p = { vault, repo: 'example/repo', prepareVault() {} };
  const view = { ...sign, settings: [] };
  try {
    const data = new FormData();
    data.set('sign', 'upload');
    for (const bad of [
      new File(['invalid'], 'wrong.p8'),
      new File([], 'empty.p12'),
      new File([new Uint8Array(262145)], 'large.p12'),
    ]) {
      data.set('cert', bad);
      await expect(updateAttachment(p, view, data)).rejects.toThrow('256 KiB');
    }
    data.set('cert', new File(['certificate'], 'one.p12'));
    await updateAttachment(p, view, data);
    const path = join(vault, 'uploads.key');
    if (process.platform !== 'win32')
      expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(attachmentInfo({ ...p, repo: 'other/repo' }, view)).toEqual({});
    expect(attachmentInfo(p, { ...view, team: 'OTHER12345' })).toEqual({});
    expect(attachmentInfo(p, { ...view, bundle: 'app.other' })).toEqual({});
    const restore = new FormData();
    restore.set(
      '_attachment',
      String(attachmentInfo(p, view).attachment?.revision)
    );
    await updateAttachment(p, view, restore);
    const file = restore.get('cert');
    expect(file instanceof File && (await file.text())).toBe('certificate');
    restore.delete('cert');
    data.set('cert', new File(['changed'], 'two.p12'));
    await updateAttachment(p, view, data);
    await expect(updateAttachment(p, view, restore)).rejects.toThrow(
      'attachment changed'
    );
    data.set('sign', 'generate');
    await updateAttachment(p, view, data);
    expect(attachmentInfo(p, view)).toEqual({});
    data.set('sign', 'upload');
    await updateAttachment(p, view, data);
    writeFileSync(path, new Uint8Array(32));
    expect(attachmentInfo(p, view).uploadError).toContain('Cannot unlock');
    clearUploads(p, view);
    expect(attachmentInfo(p, view)).toEqual({});
  } finally {
    await removeTree(vault);
  }
});
