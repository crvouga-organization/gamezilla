import { expect, test } from 'bun:test';
import { DecideMultiplayerGame } from '@libs/game-matchmaking-shared-ts/match-intent';
import { expireMatchSimulation } from '@libs/game-session-shared-ts/simulation-match-checkpoint';
import {
  CheckpointSimulation,
  ExpireSimulation,
} from '@libs/game-session-shared-ts/simulation-session-state';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { ROOM_SCHEDULER_IDENTITY } from '@pkgs/room-root-shared-ts/builtin';
import { ROOM_SERVICE_IDENTITY } from '@pkgs/room-root-shared-ts/service-identity';
import { continuousRaceGame } from './reference-continuous-game';
import { liveSessionRoom } from './reference-live-session-room';

test('a checkpoint that arrives after the end of a matched game leaves the result as it is', async () => {
  const rig = await liveSessionRoom(false, continuousRaceGame, true);
  try {
    await rig.connect('alice');
    await rig.connect('bob');
    await rig.advance(3);
    const { id: gameId, fen: position, execution } = rig.match();
    const running = present(execution, 'the execution of a running game');
    await rig.server.injectServiceCommand({
      id: 'alice-resigns',
      identity: ROOM_SERVICE_IDENTITY,
      payload: DecideMultiplayerGame({
        gameId,
        actorId: 'alice',
        kind: 'resign',
      }),
    });
    const ended = rig.match();
    expect(ended.outcome).toBe('black');
    const late = await rig.server.injectServiceCommand({
      id: 'late-checkpoint',
      identity: ROOM_SERVICE_IDENTITY,
      payload: CheckpointSimulation({
        gameId,
        position,
        previousEpoch: running.epoch,
        execution: running,
      }),
    });
    expect(late.ok).toBe(true);
    expect(rig.match()).toEqual(ended);
    expect(rig.errors).toEqual([]);
  } finally {
    rig.dispose();
  }
});

test('the deadline of an absence that is over leaves a matched game as it is', async () => {
  const rig = await liveSessionRoom(false, continuousRaceGame, true);
  try {
    await rig.connect('alice');
    const bob = await rig.connect('bob');
    const line = present(rig.transports.get('bob'), 'the connection of Bob');
    line.closeFromServer();
    await rig.settle();
    const { id: gameId, execution } = rig.match();
    const waiting = present(execution, 'the execution of a waiting game');
    const deadline = ExpireSimulation({
      gameId,
      epoch: waiting.epoch,
      expiresAt: present(waiting.expiresAt, 'the deadline of the absence'),
    });
    await line.connect();
    await bob.whenReady();
    await rig.settle();
    const resumed = rig.match();
    expect(resumed.execution?.phase).toBe('running');
    await rig.server.injectCommand({
      id: 'late-deadline',
      identity: ROOM_SCHEDULER_IDENTITY,
      payload: deadline,
    });
    expect(rig.match()).toEqual(resumed);
    expect(rig.errors).toEqual([]);
    expect(
      expireMatchSimulation({}, ROOM_SCHEDULER_IDENTITY, deadline.payload, 0)
    ).toMatchObject({
      ok: false,
      error: { reason: 'this game is unavailable' },
    });
  } finally {
    rig.dispose();
  }
});
