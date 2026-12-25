import { expect } from 'bun:test';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { Run } from '@pkgs/harness-root-shared-ts/run-types';
import type { RoomState } from '@pkgs/room-root-shared-ts/types';
import type { RoomHarness } from './harness';
import {
  clientHash,
  clientState,
  lastRejection,
  serverHash,
  serverState,
} from './observations';
import type { RejectionView } from './room-state-guard';
import { isRejectionView, requireRoomState } from './room-state-guard';

export async function readServer(
  s: Pick<Run<RoomHarness>, 'read'>
): Promise<RoomState> {
  return requireRoomState(await s.read(serverState), 'server state');
}

export async function readClient(
  s: Pick<Run<RoomHarness>, 'read'>,
  id: string
): Promise<RoomState> {
  const all = await s.read(clientState);
  return requireRoomState(present(all[id], 'all[id]'), `client ${id} state`);
}

async function readClientHash(
  s: Pick<Run<RoomHarness>, 'read'>,
  id: string
): Promise<string> {
  const all = await s.read(clientHash);
  return present(all[id], 'all[id]');
}

export async function expectHashMatch(
  s: Pick<Run<RoomHarness>, 'read'>,
  id: string
): Promise<void> {
  expect(await readClientHash(s, id)).toBe(await s.read(serverHash));
}

export async function readRejection(
  s: Pick<Run<RoomHarness>, 'read'>,
  id: string
): Promise<RejectionView | null> {
  const all = await s.read(lastRejection);
  const raw = all[id];
  if (raw === undefined || raw === null) return null;
  if (!isRejectionView(raw)) {
    throw new TypeError(`client ${id} rejection is not an error view`);
  }
  return raw;
}
