import { expect } from 'bun:test';
import { syncCommands } from '@platform/sync-engine-harness/device-actions';
import { rejections } from '@platform/sync-engine-harness/sync-observations';
import { acknowledgeWriteRejectionMutation } from '@platform/sync-engine-shared/acknowledge-write-rejection';
import { removeNote, SETTLE_MS, writeAndSettleNote } from './note-writes';
import { app, ensureDevice, Given, Then, When } from './world';

Given(
  '{actor} has been refused deleting the note {string}',
  async (w, actor: string, title: string) => {
    const other = [...w.spaceOf.keys()].find((person) => person !== actor);
    if (other === undefined) throw new Error(`${actor} shares no space`);
    const id = await ensureDevice(w, app(actor));
    await writeAndSettleNote(w, app(actor), { title, body: 'mine' });
    await w.s.apply(syncCommands.disconnect, id);
    await removeNote(w, app(actor), title);
    await writeAndSettleNote(w, app(other), { title, body: 'theirs' });
    await w.s.apply(syncCommands.connect, id);
    await w.s.until((s) => rejections(s, actor), {
      maxMs: SETTLE_MS,
      pred: (list) => list.length > 0,
    });
  }
);

When(
  '{actor} acknowledges the notice about the note "Groceries"',
  async (w, actor: string) => {
    const [notice] = await w.s.read(rejections, actor);
    if (notice === undefined) throw new Error(`${actor} has no notice`);
    await w.s.apply(syncCommands.domain, {
      clientId: actor,
      mutation: acknowledgeWriteRejectionMutation.name,
      args: {
        mutationId: notice.mutationId,
      },
    });
  }
);

Then(
  '{actor} has a notice that deleting the note "Groceries" was refused',
  async (w, actor: string) => {
    const list = await w.s.until((s) => rejections(s, actor), {
      maxMs: SETTLE_MS,
      pred: (found) => found.length > 0,
    });
    expect(list.map((notice) => notice.code)).toEqual(['FORBIDDEN']);
  }
);

Then('{actor} has no notices', async (w, actor: string) => {
  const list = await w.s.until((s) => rejections(s, actor), {
    maxMs: SETTLE_MS,
    pred: (found) => found.length === 0,
  });
  expect(list).toEqual([]);
});
