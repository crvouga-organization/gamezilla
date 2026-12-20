import { expect, test } from 'bun:test';
import type { GameHistoryRow } from '@libs/game-session-client-ts/game-history-screen-view';
import { continuations } from '@libs/game-session-client-ts/history-explorer';

function record(
  id: string,
  side: string,
  outcome: GameHistoryRow['outcome'],
  notation: readonly string[]
): GameHistoryRow {
  return {
    id,
    side,
    outcome,
    notation,
    label: '',
    players: [],
    endedAt: null,
  };
}

test('matching an opening respects complete action boundaries and includes games ending at the chosen move', () => {
  const move = 'WONTS f8 36';
  const games = [
    record('ended', 'First', 'lost', [move]),
    record('longer', 'First', 'won', [move, 'pass', 'pass']),
    record('same text', 'First', 'draw', ['WONTS', 'f8 36', 'pass']),
    record('later', 'First', 'lost', ['pass', move]),
  ];
  const result = continuations(games, ['First', move]);
  expect(result.games.map((row) => [row.id, row.matchingPly])).toEqual([
    ['ended', 1],
    ['longer', 1],
  ]);
  expect(result.choices).toEqual([
    { label: 'pass', count: 1, won: 1, lost: 0, draw: 0 },
  ]);
  const end = continuations(games, ['First', move, 'pass', 'pass']);
  expect(end.choices).toEqual([]);
  expect(end.games.map((row) => row.matchingPly)).toEqual([3]);
  expect(continuations(games, ['First', 'WONTS f8']).games).toEqual([]);
});

test('only personal results for the selected seat and variant count toward each continuation', () => {
  const seat = 'Red · Classic · 7×6 · Connect 4 · Single game';
  const games = [
    record('win', seat, 'won', ['4', '3']),
    record('draw', seat, 'draw', ['4', '3']),
    record('loss', seat, 'lost', ['4', '5']),
    record(
      'other seat',
      'Yellow · Classic · 7×6 · Connect 4 · Single game',
      'lost',
      ['4', '3']
    ),
    record(
      'other rules',
      'Red · Pop Out · 7×6 · Connect 4 · Single game',
      'lost',
      ['4', '3']
    ),
    record('watched', seat, null, ['4', '3']),
    record('aborted', seat, 'cancelled', ['4', '3']),
    record('no moves', seat, 'lost', []),
  ];
  const root = continuations(games, []);
  expect(root.choices).toHaveLength(3);
  expect(root.games).toHaveLength(5);
  expect(
    continuations(games, [seat]).games.map((row) => row.matchingPly)
  ).toEqual([0, 0, 0]);
  expect(continuations(games, [seat, '4']).choices).toEqual([
    { label: '3', count: 2, won: 1, lost: 0, draw: 1 },
    { label: '5', count: 1, won: 0, lost: 1, draw: 0 },
  ]);
});

test('identical openings on the same side remain distinct by format', () => {
  const rows = ['Classic', 'Pop Out'].map((variant) => ({
    ...record(variant, 'First', 'won', ['4']),
    variant,
  }));
  expect(
    continuations(rows, ['First · Classic', '4']).games.map((row) => row.id)
  ).toEqual(['Classic']);
});
