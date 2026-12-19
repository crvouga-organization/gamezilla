import { expect, test } from 'bun:test';
import { gameSessionRefusal } from '@libs/game-session-shared-ts/game-session-refusal';
import {
  type GameSession,
  newGameSession,
} from '@libs/game-session-shared-ts/game-session-state';

const start = 70_000;
const game: GameSession = {
  ...newGameSession({ id: 'pair', creator: 'alice', position: 'race:0' }),
  black: { kind: 'person', person: 'bob' },
  ready: ['white', 'black'],
  status: 'active',
  startedAt: start,
  turnStartedAt: start,
};

function claim(
  now: number,
  since: number | null,
  current = game,
  actor = 'alice'
) {
  return gameSessionRefusal(
    current,
    { operation: 'claimWin', gameId: current.id, revision: current.revision },
    actor,
    {
      members: ['alice', 'bob', 'carol'],
      restricted: () => false,
      awaySince: (person) => (person === 'bob' ? since : null),
      now,
    }
  );
}

test('a ready opponent already away for 65 seconds gets a full minute after kickoff', () => {
  const since = start - 65_000;
  expect(claim(start + 1, since)).toBe('may still return');
  expect(claim(start + 59_999, since)).toBe('may still return');
  expect(claim(start + 60_000, since)).toBe('');
});

test('a later departure starts its own minute, independent of turns', () => {
  const since = start + 10_000;
  const next = { ...game, turnStartedAt: since + 5_000 };
  expect(claim(since + 59_999, since, next)).toBe('may still return');
  expect(claim(since + 60_000, since, next)).toBe('');
  expect(claim(since + 60_000, null, next)).toBe('may still return');
});

test('a legacy game without a start time counts from the departure', () => {
  const legacy = { ...game, startedAt: null, turnStartedAt: 10_000 };
  expect(claim(59_999, 0, legacy)).toBe('may still return');
  expect(claim(60_000, 0, legacy)).toBe('');
});

test('claims still require a participant with an absent opponent in an active two-seat game', () => {
  const now = start + 60_000;
  expect(claim(now, start, game, 'carol')).toBe('not a participant');
  expect(claim(now, start, game, 'bob')).toBe('may still return');
  expect(claim(now, start, { ...game, status: 'completed' })).toBe('finished');
  expect(claim(now, start, { ...game, sides: ['white', 'black', 'red'] })).toBe(
    'may still return'
  );
});
