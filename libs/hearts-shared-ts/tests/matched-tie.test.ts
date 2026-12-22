import { expect, test } from 'bun:test';
import {
  decodeHearts,
  encodeHearts,
  type HeartsPosition,
} from '@libs/hearts-shared-ts/hearts-position';
import { heartsRules } from '@libs/hearts-shared-ts/hearts-rules';
import {
  type HeartsRulesConfig,
  MATCHED_HEARTS_RULES,
} from '@libs/hearts-shared-ts/hearts-variants';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { createSeededRng } from '@pkgs/uuid-shared-ts/seeded-rng';
import { newTable, play, playBots } from './hearts-table';

const hands = present(heartsRules.hands, 'hands');

function lastCardOfADeal() {
  const start = present(heartsRules.matchedInitial, 'queue')();
  const rng = createSeededRng(27);
  const table = newTable(hands.deal(start, rng.random), start);
  playBots(table, rng.random, { limit: 51 });
  const before = present(decodeHearts(table.position), 'one card to play');
  const hidden = table.hidden;
  const card = hands.hand(hidden, present(table.steps.at(-1), 'turn').turn);
  expect(play(table, card)).toBe(true);
  const points = present(decodeHearts(table.position)?.last, 'deal points');
  return { before, hidden, card, points };
}

function endOfMatch(rules: HeartsRulesConfig, lowest: readonly number[]) {
  const { before, hidden, card, points } = lastCardOfADeal();
  const most = points.indexOf(Math.max(...points));
  const others = [0, 1, 2, 3].filter((seat) => seat !== most);
  const scores = points.map((taken, seat) =>
    seat === most ? 99 : present(lowest[others.indexOf(seat)], 'total') - taken
  );
  const position: HeartsPosition = { ...before, rules, deal: 5, scores };
  const table = newTable(hidden, encodeHearts(position));
  expect(play(table, card)).toBe(true);
  return {
    table,
    played: present(table.steps.at(-1), 'the last card'),
    after: present(decodeHearts(table.position), 'the scored deal'),
  };
}

// regression: rated-hearts-tie-never-finishes
test('a public game with a tie for the lowest score plays another deal', () => {
  const { table, played, after } = endOfMatch(
    MATCHED_HEARTS_RULES,
    [60, 60, 80]
  );
  expect(played.winner).toBeNull();
  expect(Math.max(...after.scores)).toBeGreaterThanOrEqual(100);
  expect([after.phase, after.deal, after.plays.length]).toEqual(['play', 6, 0]);
  expect(hands.hand(table.hidden, played.turn)).toHaveLength(26);

  playBots(table, createSeededRng(5).random);
  const scores = present(decodeHearts(table.position), 'final').scores;
  const best = Math.min(...scores);
  expect(scores.filter((score) => score === best)).toHaveLength(1);
  expect(typeof table.steps.at(-1)?.winner).toBe('string');
});

test('a public game with one lowest score ends as before', () => {
  const { played, after } = endOfMatch(MATCHED_HEARTS_RULES, [60, 61, 61]);
  expect(after.phase).toBe('done');
  expect(typeof played.winner).toBe('string');
});

test('players tied in a private game still share the victory', () => {
  const { played, after } = endOfMatch(
    { ...MATCHED_HEARTS_RULES, passing: 'cycle' },
    [60, 60, 80]
  );
  expect(after.phase).toBe('done');
  expect(played.winner).toHaveLength(2);
});
