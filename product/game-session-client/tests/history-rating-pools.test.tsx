import { expect, test } from 'bun:test';
import { matchChoiceOf } from '@product/game-matchmaking-shared/match-choice';
import {
  formatMultiplayerRating,
  NEW_MULTIPLAYER_RATING,
} from '@product/game-matchmaking-shared/multiplayer-rating';
import { MULTIPLAYER_SIDES } from '@product/game-matchmaking-shared/multiplayer-roster';
import { TIME_CONTROLS } from '@product/game-matchmaking-shared/time-control';
import type { GameHistoryRow } from '@product/game-session-client/game-history-screen-view';
import { performanceGroups } from '@product/game-session-client/history-performance';
import { ratingSample } from '@product/game-session-client/history-ratings';
import { games } from '@platform/game-ui-client/fixtures/game-ids';

const startedAt = '2026-01-04T01:20:00+02:00';
const seat = {
  rating: formatMultiplayerRating(NEW_MULTIPLAYER_RATING),
  ratingChange: 0,
};

function record(control: string) {
  return {
    matched: true,
    startedAt,
    result: 'draw' as const,
    ratingPool: matchChoiceOf(control)?.ratingPool,
  };
}

function row(control: string): GameHistoryRow {
  return {
    id: control,
    label: 'Agreement',
    players: [],
    outcome: 'draw',
    endedAt: null,
    ratingSample: ratingSample(record(control), seat),
  };
}

const clocks = {
  Bullet: ['1+0', '2+1'],
  Blitz: ['3+0', '3+2', '5+0', '5+3'],
  Rapid: ['10+0', '10+5', '15+10'],
  Classical: ['30+0', '30+20'],
  Daily: ['1d', '3d', '7d'],
};

test.each(['', games.connectFour + '/'])(
  'all registered clocks group by rating speed and preserve their pool for namespace "%s"',
  (namespace) => {
    const rows = TIME_CONTROLS.map((clock) => row(namespace + clock.id));
    const { games: grouped } = performanceGroups(rows, 'rating');
    expect(grouped.size).toBe(Object.keys(clocks).length);
    for (const [label, ids] of Object.entries(clocks)) {
      const group = grouped.get(label) ?? [];
      expect(group.map((game) => game.id)).toEqual(
        ids.map((id) => namespace + id)
      );
      for (const game of group) {
        expect(game.ratingSample?.pool).toBe(
          namespace.replace('/', ':') + label.toLowerCase()
        );
      }
    }
  }
);

test('an untimed four-seat match keeps one provisional sample for the fourth player even with zero change', () => {
  const control = games.lightCycles + '-4/play';
  const players = MULTIPLAYER_SIDES.map((side) => ({
    person: side,
    plainName: side,
    local: false,
    bot: false,
    ...(side === 'blue' ? seat : { rating: '1710', ratingChange: -5 }),
  }));
  const owner = players.find((player) => player.person === 'blue');
  const sample = ratingSample(record(control), owner);
  expect(sample).toEqual({
    pool: games.lightCycles + '-4:game',
    start: NEW_MULTIPLAYER_RATING.rating,
    time: Date.UTC(2026, 0, 3, 23, 20),
    text: String(NEW_MULTIPLAYER_RATING.rating) + '?',
    delta: 0,
  });
  const match = {
    ...row(control),
    players: players.filter((player) => player !== owner),
    ratingSample: sample,
  };
  const grouped = performanceGroups([match], 'rating');
  expect(grouped.choices).toEqual([
    { label: 'Untimed', count: 1, won: 0, lost: 0, draw: 1 },
  ]);
  expect(grouped.games.get('Untimed')).toEqual([match]);
});

test('rating history skips incomplete, unplayed and unknown-pool records', () => {
  const valid = record('5+0');
  expect(ratingSample(valid, undefined)).toBeUndefined();
  for (const invalid of [
    record('8+8'),
    { ...valid, matched: false },
    { ...valid, result: 'aborted' as const },
    { ...valid, startedAt: null },
    { ...valid, startedAt: 'not a date' },
    { ...valid, ratingPool: '' },
    { ...valid, ratingPool: 'unknown' },
    { ...valid, ratingPool: games.wordTiles + ':other' },
  ]) {
    expect(ratingSample(invalid, seat)).toBeUndefined();
  }
  expect(performanceGroups([row('8+8')], 'rating').choices).toEqual([]);
});

test('malformed ratings and deltas never appear as rated games', () => {
  const valid = record('3d');
  for (const rating of [
    undefined,
    null,
    '',
    '1500??',
    '1500x',
    '1.5',
    '-800',
    '399?',
    '3201',
    '99999',
  ]) {
    expect(ratingSample(valid, { ...seat, rating })).toBeUndefined();
  }
  for (const ratingChange of [
    undefined,
    null,
    0.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    -2801,
    2801,
  ]) {
    expect(ratingSample(valid, { ...seat, ratingChange })).toBeUndefined();
  }
});

test('daily starts and finish-time changes are bounded independently even for overlapping games', () => {
  for (const [rating, ratingChange] of [
    ['400', -2800],
    ['3200?', 2800],
  ] as const) {
    const sample = ratingSample(record('7d'), { rating, ratingChange });
    expect(sample?.text).toBe(rating);
    expect(sample?.delta).toBe(ratingChange);
  }
});
