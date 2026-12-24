import { expect, test } from 'bun:test';
import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import {
  type CommandDecision,
  resolvePreparedDecision,
} from '@libs/game-matchmaking-shared-ts/prepare-game-command';
import {
  mutationEnvFor,
  openConformanceDb,
} from '@libs/permissions-shared-ts/world';

const game: MultiplayerGame = {
  id: 'match-1',
  white_id: 'ann',
  black_id: 'bob',
  fen: 'reference:1',
  pgn: '',
  revision: 1,
  turn: 'bob',
  outcome: 'ongoing',
  reason: null,
  time_control: null,
  white_ms: null,
  black_ms: null,
  clock_at_ms: null,
  paused_at_ms: null,
  draw_offer_by: 'bob',
  rematch_offer_by: null,
  rematch_of: null,
  white_rating: null,
  black_rating: null,
  white_rating_diff: null,
  black_rating_diff: null,
  setup_ready: null,
  draw_votes: JSON.stringify(['bob']),
};

async function resolved(
  decided: MultiplayerGame,
  stored: MultiplayerGame
): Promise<CommandDecision | undefined> {
  const decision: CommandDecision = { game: decided, decidedInRoom: true };
  return resolvePreparedDecision({
    prepared: {
      deviceControl: undefined,
      roomDecision: { kind: 'decided', decision },
    },
    ctx: {
      tx: await openConformanceDb([]),
      env: mutationEnvFor('free account', 0),
    },
    stored,
    nowMs: 0,
    decide: () => stored,
  });
}

test('a prepared decision older than the record asks the room again', async () => {
  const stored = { ...game, draw_votes: JSON.stringify(['bob', 'ann']) };
  expect(await resolved(game, stored)).toBeUndefined();
});

test('a prepared decision with a later revision is kept', async () => {
  const decided = { ...game, revision: 2 };
  expect((await resolved(decided, game))?.game).toBe(decided);
});

test('a prepared decision that changes nothing is kept', async () => {
  expect((await resolved({ ...game }, game))?.game.draw_votes).toBe(
    game.draw_votes
  );
});

test('a prepared decision of another game is dropped', async () => {
  expect(await resolved({ ...game, id: 'match-2' }, game)).toBeUndefined();
});

test('a prepared decision that ends the game is kept', async () => {
  const decided = { ...game, outcome: 'draw' as const, draw_votes: null };
  expect((await resolved(decided, game))?.game).toBe(decided);
});
