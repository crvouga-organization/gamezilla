import { expect, test } from 'bun:test';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  drawsFromIds,
  saveMultiplayerHands,
} from '@product/game-matchmaking-shared/multiplayer-hands';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import {
  mutationEnvFor,
  openConformanceDb,
} from '@product/permissions-shared/world';

function countingIds(): () => string {
  let next = 0;
  return () => {
    const hex = (next++ * 2654435761 + 0x9e3779b9)
      .toString(16)
      .padStart(8, '0')
      .slice(-8);
    return `${hex}-0000-4000-8000-000000000000`;
  };
}

// regression: matched-deal-four-draws
test('a matched deal draws every number from a fresh id, never four repeated', () => {
  const draw = drawsFromIds(countingIds());
  const draws = Array.from({ length: 55 }, () => draw());
  expect(new Set(draws).size).toBe(55);
  expect(draws.every((value) => value >= 0 && value < 1)).toBe(true);
});

test('an id with no randomness to give is refused, not read as zero', () => {
  expect(() => drawsFromIds(() => 'room')()).toThrow('an id gives no draw');
});

const heldCards: GameRules = {
  id: 'held-cards',
  recognizes: (position) => position === 'cards',
  initial: () => 'cards',
  play: () => null,
  replay: () => 'cards',
  legal: () => [],
  canWin: () => true,
  moves: () => [],
  hands: {
    deal: () => '',
    hand: (hidden, side) => (side === 'white' ? hidden : 'held'),
    resolve: () => ({ refusal: 'not played here' }),
    proposals: () => [],
  },
};

const TABLE: MultiplayerGame = {
  id: 'game-1',
  white_id: 'mover',
  black_id: 'opponent',
  fen: 'cards',
  pgn: '',
  revision: 0,
  turn: 'white',
  outcome: 'ongoing',
  reason: null,
  time_control: null,
  white_ms: null,
  black_ms: null,
  clock_at_ms: null,
  paused_at_ms: null,
  draw_offer_by: null,
  rematch_offer_by: null,
  rematch_of: null,
  white_rating: null,
  black_rating: null,
  white_rating_diff: null,
  black_rating_diff: null,
  setup_ready: null,
};

// regression: opponents-move-reloads-instead-of-applying
test('a move writes only the hands it changed, so nobody else is sent a private row', async () => {
  const db = await openConformanceDb(MULTIPLAYER_TABLES);
  const rules = createTurnGames([{ rules: heldCards, capabilities: {} }]);
  const env = mutationEnvFor('account without a subscription', CASE_NOW_MS);
  const save = async (hidden: string) => {
    const wrapped = wrapMutationDb(db, env);
    await saveMultiplayerHands(wrapped.tx, TABLE, {
      hidden,
      rules,
      nowMs: CASE_NOW_MS,
    });
    const written = wrapped.getCapture().images['chess_multiplayer_hands'];
    return (written ?? []).map((row) => row['owner_id']).sort();
  };

  expect(await save('ace,king')).toEqual(['mover', 'opponent']);
  expect(await save('king')).toEqual(['mover']);
  expect(await save('king')).toEqual([]);
});
