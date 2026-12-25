import { expect, test } from 'bun:test';
import type { FilesThread } from '@platform/browser-model-harness/origin-files';
import { createOriginFiles } from '@platform/browser-model-harness/origin-files';

const PAGE: FilesThread = {
  later: (run: () => void) => queueMicrotask(run),
  onEnd: () => undefined,
};

async function pageWithOneFile() {
  const files = createOriginFiles((release) => release());
  const root = await files.storageFor(PAGE).getDirectory();
  const folder = await root.getDirectoryHandle('data', { create: true });
  const file = await folder.getFileHandle('rows', { create: true });
  return { root, folder, file };
}

test('a file somebody still points at cannot be opened once its folder is gone', async () => {
  const { root, folder, file } = await pageWithOneFile();
  (await file.createSyncAccessHandle()).close();

  await root.removeEntry('data', { recursive: true });

  const gone = { name: 'NotFoundError' };
  await expect(file.createSyncAccessHandle()).rejects.toMatchObject(gone);
  await expect(folder.getFileHandle('rows')).rejects.toMatchObject(gone);
  await expect(
    folder.getFileHandle('rows', { create: true })
  ).rejects.toMatchObject(gone);
});

test('an earlier pointer finds the file that was made again in its place', async () => {
  const { root, file } = await pageWithOneFile();
  await root.removeEntry('data', { recursive: true });
  const again = await root.getDirectoryHandle('data', { create: true });
  await again.getFileHandle('rows', { create: true });

  const access = await file.createSyncAccessHandle();
  access.close();
});
