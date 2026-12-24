import { defineAction } from '@platform/test-runtime-shared/define-action';
import { setNote } from './mutations';
import { pumpInSync } from './pump';
import { requireClient } from './regression-support';
import type { SyncHarness } from './scenario-system';

export const prepareExistingCheckedNote = defineAction({
  name: 'prepareExistingCheckedNote',
  act: async (
    s: SyncHarness,
    note: { readonly body: string; readonly owner: string }
  ) => {
    if (note.owner === '') return;
    const result = await requireClient(s, note.owner).mutate(setNote, {
      id: 'Groceries',
      title: 'Groceries',
      body: note.body,
    });
    if (!result.ok) throw new Error('Earlier note writing was refused');
    await pumpInSync(s);
  },
});
