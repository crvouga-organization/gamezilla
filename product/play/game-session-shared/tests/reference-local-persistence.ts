import { expect } from 'bun:test';
import type { LocalSimulationSession } from '@product/game-session-shared/simulation-local-session';
import {
  RequestSimulationSnapshot,
  type SimulationSnapshotPayload,
  SimulationStateChanged,
} from '@product/game-simulation-shared/simulation-messages';
import { WebClientStorage } from '@platform/room-adapter-web-shared/client-storage';

export function localByteStorage(bytes: Map<string, string>) {
  return new WebClientStorage('local-race', {
    getItem: (key) => bytes.get(key) ?? null,
    setItem: (key, value) => {
      bytes.set(key, value);
    },
    removeItem: (key) => {
      bytes.delete(key);
    },
  });
}

export async function requestLocalState(local: LocalSimulationSession) {
  const frames: SimulationSnapshotPayload[] = [];
  const unsubscribe = local.subscribe((message) => {
    if (SimulationStateChanged.is(message)) frames.push(message.payload);
  });
  expect(local.send(RequestSimulationSnapshot({ version: 1 }))).not.toBeNull();
  await local.flush();
  unsubscribe();
  const frame = frames.at(-1);
  if (frame === undefined) throw new Error('no published local court');
  return frame;
}
