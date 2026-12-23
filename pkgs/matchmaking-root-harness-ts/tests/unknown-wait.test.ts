import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { registerTestCrashHandler } from '@pkgs/matchmaking-root-harness-ts/crash-handler';
import {
  changeRange,
  stop,
} from '@pkgs/matchmaking-root-harness-ts/matchmaking-actions';
import {
  lastLeave,
  lastUpdate,
  statusById,
} from '@pkgs/matchmaking-root-harness-ts/observations';
import {
  expectLeave,
  expectUpdate,
} from '@pkgs/matchmaking-root-harness-ts/result-guards';
import {
  MATCHMAKING_TARGET,
  matchmakingSetup,
} from '@pkgs/matchmaking-root-harness-ts/system';

const NOBODY = '00000000-0000-0000-0000-000000000000';

describe('a participant id nobody joined with', () => {
  let dispose: () => void;
  beforeAll(() => {
    dispose = registerTestCrashHandler();
  });
  afterAll(() => {
    dispose();
  });

  test('status finds nothing', async () => {
    await using s = await MATCHMAKING_TARGET.open(
      matchmakingSetup('unknown-status', { servers: 1 })
    );
    expect(await s.read(statusById, NOBODY)).toBeNull();
  });

  test('leaving removes nothing', async () => {
    await using s = await MATCHMAKING_TARGET.open(
      matchmakingSetup('unknown-leave', { servers: 1 })
    );
    await s.apply(stop, {
      person: 'alice',
      via: 'server',
      participantId: NOBODY,
    });
    expect(expectLeave(await s.read(lastLeave, 'alice')).removed).toBe(false);
  });

  test('updating formulas updates nothing', async () => {
    await using s = await MATCHMAKING_TARGET.open(
      matchmakingSetup('unknown-update', { servers: 1 })
    );
    await s.apply(changeRange, {
      person: 'alice',
      via: 'server',
      participantId: NOBODY,
      range: 200,
    });
    expect(expectUpdate(await s.read(lastUpdate, 'alice')).updated).toBe(false);
  });
});
