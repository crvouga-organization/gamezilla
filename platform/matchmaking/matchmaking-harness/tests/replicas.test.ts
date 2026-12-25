import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { SystemScript } from '@pkgs/deterministic-scenario-shared-ts/system-script';
import { registerTestCrashHandler } from '@pkgs/matchmaking-root-harness-ts/crash-handler';
import {
  changeRange,
  pairUp,
  ready,
  stop,
  wait,
} from '@pkgs/matchmaking-root-harness-ts/matchmaking-actions';
import type { MatchmakingWorld } from '@pkgs/matchmaking-root-harness-ts/matchmaking-world';
import {
  lastLeave,
  lastUpdate,
  participantIds,
  replicaIds,
  statusAcrossReplicas,
} from '@pkgs/matchmaking-root-harness-ts/observations';
import {
  expectLeave,
  expectStatusRecord,
  expectUpdate,
} from '@pkgs/matchmaking-root-harness-ts/result-guards';
import {
  MATCHMAKING_TARGET,
  matchmakingSetup,
} from '@pkgs/matchmaking-root-harness-ts/system';
import type { StatusResult } from '@pkgs/matchmaking-root-shared-ts/types';

type Harness = SystemScript<MatchmakingWorld>;

async function open(seed: string): Promise<Harness> {
  return await MATCHMAKING_TARGET.open(matchmakingSetup(seed));
}

async function waitAt(
  s: Harness,
  ref: string,
  at: {
    readonly server: number;
    readonly rating: number;
    readonly points: number;
  }
): Promise<void> {
  const { server, rating, points } = at;
  await s.apply(wait, {
    person: ref,
    via: 'server',
    server,
    rating,
    range: points,
  });
}

async function idOf(s: Harness, ref: string): Promise<string> {
  const id = (await s.read(participantIds))[ref];
  if (id === undefined) throw new Error(`${ref} never joined`);
  return id;
}

async function everywhere(
  s: Harness,
  ref: string
): Promise<Record<string, StatusResult | null>> {
  return expectStatusRecord(
    await s.read(statusAcrossReplicas, await idOf(s, ref))
  );
}

async function statusesEverywhere(
  s: Harness,
  ref: string
): Promise<(string | null)[]> {
  return Object.values(await everywhere(s, ref)).map(
    (one) => one?.status ?? null
  );
}

function handleCrashes() {
  let dispose: () => void;
  beforeAll(() => {
    dispose = registerTestCrashHandler();
  });
  afterAll(() => dispose());
}

describe('matchmaking replicas sharing one store', () => {
  handleCrashes();
  test('a wait joined at one replica is waiting at every replica', async () => {
    await using s = await open('replicas-join');
    await waitAt(s, 'alice', { server: 0, rating: 1500, points: 50 });
    expect(await statusesEverywhere(s, 'alice')).toEqual([
      'waiting',
      'waiting',
      'waiting',
    ]);
  });

  test('a wait joined at one replica is left at another', async () => {
    await using s = await open('replicas-leave');
    await waitAt(s, 'alice', { server: 0, rating: 1500, points: 50 });
    await s.apply(stop, {
      person: 'alice',
      via: 'server',
      server: 2,
      participantId: await idOf(s, 'alice'),
    });
    expect(expectLeave(await s.read(lastLeave, 'alice')).removed).toBe(true);
    expect(await statusesEverywhere(s, 'alice')).toEqual([null, null, null]);
  });

  test('formulas updated at one replica count for a tick at another', async () => {
    await using s = await open('replicas-update');
    await waitAt(s, 'alice', { server: 0, rating: 1000, points: 5 });
    await waitAt(s, 'bob', { server: 1, rating: 1050, points: 200 });
    await s.apply(changeRange, {
      person: 'alice',
      via: 'server',
      server: 1,
      participantId: await idOf(s, 'alice'),
      range: 200,
    });
    expect(expectUpdate(await s.read(lastUpdate, 'alice')).updated).toBe(true);
    await s.apply(pairUp, 0);
    const bob = await idOf(s, 'bob');
    for (const one of Object.values(await everywhere(s, 'alice'))) {
      expect(one?.status).toBe('matched');
      if (one?.status !== 'matched') continue;
      expect(one.peers.map((p) => p.participantId)).toEqual([bob]);
    }
  });

  test('every replica booting again keeps every wait', async () => {
    await using s = await open('replicas-ready');
    await waitAt(s, 'alice', { server: 1, rating: 1500, points: 50 });
    for (const replicaId of await s.read(replicaIds)) {
      await s.apply(ready, replicaId);
    }
    expect(await statusesEverywhere(s, 'alice')).toEqual([
      'waiting',
      'waiting',
      'waiting',
    ]);
  });
});
