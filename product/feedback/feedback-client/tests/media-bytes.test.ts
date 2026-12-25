import { expect, test } from 'bun:test';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { addToDraft } from '../src/draft-files';
import { readMediaBatch } from '../src/media-bytes';
import { BugReportStorage } from '../src/storage';
import { chosen, PNG, settle } from './support';

test('media reads overlap in pairs without reordering or shifting missing files', async () => {
  let active = 0;
  let peak = 0;
  const files = await readMediaBatch(
    ['a', 'b', 'c', 'd'],
    async (name, index) => {
      active++;
      peak = Math.max(peak, active);
      if (index % 2 === 0) await settle();
      active--;
      return name === 'c' ? null : name + index;
    }
  );
  expect(peak).toBe(2);
  expect(files).toEqual(['a0', 'b1', 'd3']);
});

test('cancelling during a file read prevents a decoded screenshot from being saved', async () => {
  const controller = new AbortController();
  const storage = new BugReportStorage(
    new ObjectStoreImplInMemory(),
    () => 'draft'
  );
  const draft = await storage.loadDraft();
  const file = chosen(PNG, async () => {
    controller.abort();
    return PNG;
  });
  const outcome = await addToDraft(
    {
      storage,
      signal: controller.signal,
      capturing: false,
      createId: () => 'file',
    },
    draft,
    file
  );
  expect(outcome).toEqual({ cancelled: true });
  expect(draft.screenshots).toEqual([]);
});
