import { syncCommands } from '@platform/sync-engine-harness/device-actions';
import { setSpaceNote } from '@platform/sync-engine-harness/membership-mutations';
import {
  deleteNote,
  requiresOnlineNote,
  setNote,
} from '@platform/sync-engine-harness/mutations';
import { liveNote } from '@platform/sync-engine-harness/reads';
import type { Device, SyncWorld } from './world';
import { ensureDevice } from './world';

export const SETTLE_MS = 15_000;

export async function writeNote(
  w: SyncWorld,
  device: Device,
  note: { readonly title: string; readonly body: string }
): Promise<void> {
  const id = await ensureDevice(w, device);
  const { title, body } = note;
  const spaceId = w.spaceOf.get(device.actor);
  await (spaceId === undefined
    ? w.s.apply(syncCommands.domain, {
        clientId: id,
        mutation: setNote.name,
        args: { id: title, title, body },
      })
    : w.s.apply(syncCommands.domain, {
        clientId: id,
        mutation: setSpaceNote.name,
        args: { id: title, spaceId, title, body },
      }));
}

export async function removeNote(
  w: SyncWorld,
  device: Device,
  title: string
): Promise<void> {
  const id = await ensureDevice(w, device);
  await w.s.apply(syncCommands.domain, {
    clientId: id,
    mutation: deleteNote.name,
    args: { id: title },
  });
}

export async function writeAnnouncement(
  w: SyncWorld,
  device: Device,
  note: { readonly title: string; readonly body: string }
): Promise<void> {
  const id = await ensureDevice(w, device);
  const spaceId = w.spaceOf.get(device.actor);
  await w.s.apply(syncCommands.domain, {
    clientId: id,
    mutation: requiresOnlineNote.name,
    args: {
      id: note.title,
      title: note.title,
      body: note.body,
      ...(spaceId === undefined ? {} : { spaceId }),
    },
  });
}

export async function writeAndSettleNote(
  w: SyncWorld,
  device: Device,
  note:
    | { readonly title: string; readonly body: string }
    | { readonly title: string; readonly deleted: true }
): Promise<void> {
  if ('deleted' in note) await removeNote(w, device, note.title);
  else await writeNote(w, device, note);
  if (w.offline.has(device)) return;
  await w.s.until((s) => liveNote(s, 'server', note.title), {
    maxMs: SETTLE_MS,
    pred: (row) =>
      row !== null &&
      ('deleted' in note
        ? row.deletedAt !== null
        : row.deletedAt === null && row.body === note.body),
  });
}
