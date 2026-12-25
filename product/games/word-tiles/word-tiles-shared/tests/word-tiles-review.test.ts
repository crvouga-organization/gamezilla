import { expect, test } from 'bun:test';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { decodePosition, encodePosition } from '../src/word-tiles-position';
import { scoringPlays } from '../src/word-tiles-review';
import { WORD_TILES_RULES } from '../src/word-tiles-rules';

const finish = ['pass', 'pass', 'pass', 'pass', 'pass', 'pass;end:9,11'];

function position(actions: string[]) {
  return present(
    decodePosition(WORD_TILES_RULES[2].replay(actions, actions.length)),
    'replay'
  );
}

test('rank placement points only, keeping both plays on a tie and blanks at zero', () => {
  const actions = [
    'play:g8A.h8T',
    'swap:2',
    'play:i8E',
    'play:i9A.i10T',
    ...finish,
  ];
  const final = position(actions);
  const plays = scoringPlays(final, actions);
  expect(
    plays.map((play) => [play.ply, play.before.turn, play.score.total])
  ).toEqual([
    [1, 0, 4],
    [4, 1, 4],
    [3, 0, 3],
  ]);
  const seven = ['play:d8R.e8E.f8T.g8A.h8i.i8N.j8S', ...finish];
  expect(scoringPlays(position(seven), seven)[0]?.score).toMatchObject({
    words: [{ word: 'RETAINS', letters: 10, multiplier: 2, points: 20 }],
    bonus: 50,
    total: 70,
  });
});

test('no review for a live board, incomplete, private, invalid or mismatched log, or passes alone', () => {
  const actions = ['play:g8C.h8A.i8T', ...finish];
  const final = position(actions);
  expect(scoringPlays(position(actions.slice(0, 1)), actions)).toEqual([]);
  expect(scoringPlays(position(finish), finish)).toEqual([]);
  for (const bad of [
    [],
    actions.slice(0, -1),
    [...actions, 'pass'],
    ['play:g8=11.h8=0.i8=82', ...finish],
    ['play:a1C.b1A.c1T', ...finish],
    ['play:g8C.h8a.i8T', ...finish],
    [...actions.slice(0, -1), 'pass;end:8,11'],
  ]) {
    expect(scoringPlays(final, bad)).toEqual([]);
    expect(
      WORD_TILES_RULES[2].moves(encodePosition(final), bad.join(' '), [])
    ).toEqual([]);
  }
});

test('a completed replay without rack settlement requires every public action to match', () => {
  const actions = ['play:g8C.h8A.i8T', 'play:h9X.i9I'];
  const final = position(actions);
  expect(final.ended).toBeNull();
  expect(scoringPlays(final, actions)).toEqual([]);
  expect(
    scoringPlays(final, actions, true).map(({ ply, score }) => [
      ply,
      score.total,
    ])
  ).toEqual([
    [2, 22],
    [1, 10],
  ]);
  for (const log of [
    [],
    actions.slice(0, 1),
    [...actions, 'pass'],
    ['play:g8=11.h8=0.i8=82', 'play:h9X.i9I'],
  ]) {
    expect(scoringPlays(final, log, true)).toEqual([]);
  }
});

test('review honors layout, dictionary and decision, crediting the placement only', () => {
  for (const [settings, placement] of [
    ['mini.short.five', 'play:e6C.f6A.g6T'],
    ['super.five', 'play:j11C.k11A.l11T'],
  ] as const) {
    const offer = settings + '~' + placement;
    const actions = [offer, settings + '~overruled'];
    const final = position(actions);
    expect(final.scores).toEqual([15, 0]);
    expect(scoringPlays(final, actions, true)).toMatchObject([
      {
        ply: 1,
        action: offer,
        before: { turn: 0, ruleset: settings },
        score: { total: 10 },
      },
    ]);
    for (const rejected of [[offer], [offer, settings + '~upheld']])
      expect(scoringPlays(position(rejected), rejected, true)).toEqual([]);
    expect(scoringPlays(final, [offer, 'overruled'], true)).toEqual([]);
  }
});
