import { expect } from 'bun:test';
import { syncCommands } from '@platform/sync-engine-harness/device-actions';
import { liveNotes } from '@platform/sync-engine-harness/reads';
import { connection } from '@platform/sync-engine-harness/sync-observations';
import { writeAndSettleNote } from './note-writes';
import type { Device, SyncWorld } from './world';
import { ensureDevice, Given, Then, When } from './world';

const SETTLE_MS = 15_000;

Given(
  '{actor} uses the app on a phone and a tablet',
  async (w, actor: string) => {
    await ensureDevice(w, { actor, kind: 'phone' });
    await ensureDevice(w, { actor, kind: 'tablet' });
  }
);

Given('{device} is offline', async (w, device: Device) => {
  const id = await ensureDevice(w, device);
  await w.s.apply(syncCommands.offline, id);
  await w.s.apply(syncCommands.disconnect, id);
  w.offline.set(device, true);
});

Given('{device} cannot send', async (w, device: Device) => {
  const id = await ensureDevice(w, device);
  await w.s.apply(syncCommands.pauseNetwork, id, 'sync');
});

async function backOnline(w: SyncWorld, device: Device) {
  const id = await ensureDevice(w, device);
  if ((await w.s.read(connection, id)) === 'disconnected')
    await w.s.apply(syncCommands.connect, id);
  if (
    await w.s.read(
      (s) => s.clients.get(id)?.lifecycle.lifecycle.isOnline() === false
    )
  )
    await w.s.apply(syncCommands.online, id);
  w.offline.set(device, false);
}

When('{device} comes back online', backOnline);
Given('{device} has come back online', backOnline);

When('{device} closes and reopens', async (w, device: Device) => {
  const id = await ensureDevice(w, device);
  await w.s.apply(syncCommands.reopen, id);
});

When('{device} has its data cleared', async (w, device: Device) => {
  const id = await ensureDevice(w, device);
  await w.s.apply(syncCommands.clearLocalData, id);
});

When('{device} crashes and reopens', async (w, device: Device) => {
  const id = await ensureDevice(w, device);
  await w.s.apply(syncCommands.crash, id);
  await w.s.apply(syncCommands.reopen, id);
});

Given('{device} has crashed and reopened', async (w, device: Device) => {
  const id = await ensureDevice(w, device);
  await w.s.apply(syncCommands.crash, id);
  await w.s.apply(syncCommands.reopen, id);
});

Given(
  '{actor} has written the note {string} on their {deviceKind}',
  async (w, actor: string, title: string, kind: string) => {
    await writeAndSettleNote(w, { actor, kind }, { title, body: '' });
  }
);

Then(
  '{device} shows the notes {string} and {string}',
  async (w, device: Device, first: string, second: string) => {
    const id = await ensureDevice(w, device);
    const ids = await w.s.until(
      async (s) => (await liveNotes(s, id)).map((row) => row.id),
      {
        maxMs: SETTLE_MS,
        pred: (seen) => seen.includes(first) && seen.includes(second),
      }
    );
    expect(ids).toEqual(expect.arrayContaining([first, second]));
  }
);
