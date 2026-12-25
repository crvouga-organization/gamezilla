import { serialize } from 'bun:jsc';
import { expect, test } from 'bun:test';
import { openActor } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import { roomDefinition } from '@platform/room-client/room-actor';
import {
  MATCH_GAME_KEY,
  MatchMoveApplied,
  matchRoomModule,
} from '@product/game-matchmaking-shared/match-room';
import entry from '../src/match-room.actor';

const game = {
  id: 'game',
  white_id: 'alice',
  black_id: 'bob',
  revision: 1,
  fen: 'start',
  pgn: '1. e4 e5 '.repeat(1000),
  turn: 'alice',
  outcome: 'ongoing',
  paused_at_ms: null,
  reason: null,
};

test('the production match actor returns only the new move of a long history', async () => {
  const actor = openActor(roomDefinition('match-room', matchRoomModule), {
    host() {
      const [caller, worker] = localPorts();
      entry(worker);
      return caller;
    },
  });
  try {
    const event = MatchMoveApplied({
      id: game.id,
      revision: 2,
      fen: 'after',
      pgnDelta: 'Nf3',
      turn: 'bob',
      outcome: 'ongoing',
      reason: null,
    });
    const result = await actor.ask({
      identity: 'alice',
      seed: { [MATCH_GAME_KEY]: game },
      registry: null,
      seat: null,
      lastSeq: 1,
      synced: true,
      hasSyncedState: true,
      at: 100,
      queue: [],
      frame: { v: 1, kind: 'committed', entries: [{ seq: 2, event }] },
    });
    expect(result.committed).toContainEqual([
      [MATCH_GAME_KEY, 'pgn'],
      ' Nf3',
      game.pgn.length,
    ]);
    expect(serialize(result).byteLength).toBeLessThan(
      serialize(game).byteLength / 10
    );
  } finally {
    actor.stop();
  }
});
