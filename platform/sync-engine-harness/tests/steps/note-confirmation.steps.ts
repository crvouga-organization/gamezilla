import { syncCommands } from '@platform/sync-engine-harness/device-actions';
import {
  lastMutationId,
  outcome,
} from '@platform/sync-engine-harness/sync-observations';
import { writeAndSettleNote } from './note-writes';
import type { Device } from './world';
import { app, ensureDevice, Given, When } from './world';

const CONFIRM_MS = 120_000;

Given(
  '{actor} is waiting to hear back about the note {string} saying {string}',
  async (w, actor: string, title: string, body: string) => {
    const device = app(actor);
    const person = await ensureDevice(w, device);
    await w.s.apply(syncCommands.armHttpFault, person, {
      kind: 'dropMutationsResponse',
    });
    await writeAndSettleNote(w, device, { title, body });
    await w.s.apply(syncCommands.partition, person, 'sync');
  }
);

When('{device} hears back about its last save', async (w, device: Device) => {
  const person = await ensureDevice(w, device);
  const id = await w.s.read(lastMutationId, person);
  if (id === null) throw new Error(`${person} made no save`);
  await w.s.apply(syncCommands.resumeNetwork, person, 'sync');
  await w.s.until((s) => outcome(s, person, id), {
    maxMs: CONFIRM_MS,
    pred: (value) => value === 'confirmed',
  });
});

Given('{device} has been signed out elsewhere', async (w, device: Device) => {
  await w.s.apply(syncCommands.auth, await ensureDevice(w, device), 'revoked');
});

When('{device} signs back in', async (w, device: Device) => {
  const person = await ensureDevice(w, device);
  await w.s.apply(syncCommands.signBackIn, person);
  w.offline.set(device, false);
});
