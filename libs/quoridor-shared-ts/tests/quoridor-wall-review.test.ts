import { expect, test } from 'bun:test';
import { replayQuoridor } from '../src/quoridor';
import { collectReview } from '../src/quoridor-review';

function recorded(action: string) {
  return { action };
}

const classic =
  'd4h e6h f1 d9 g1 c9 g2 b9 g3 a9 g4 b9 g5 a9 g6 b9 g7 a9 g8 b9 g9'.split(' ');
const hill = 'd5v e5h e8 h5 e2 b5 e7 g5 e3 c5 e6 f5 e4 c6 e7 g5 e5'.split(' ');

test('Classic measures both opposite rows and includes the wall builder’s detour', () => {
  const game = replayQuoridor('classic', classic);
  const changes = collectReview(game, classic.map(recorded)).changes;
  expect(changes.map(({ action, routes }) => [action, routes])).toEqual([
    [
      'd4h',
      [
        { seat: 0, from: 8, to: 9 },
        { seat: 1, from: 8, to: 9 },
      ],
    ],
    [
      'e6h',
      [
        { seat: 0, from: 9, to: 10 },
        { seat: 1, from: 9, to: 10 },
      ],
    ],
  ]);
  expect(changes[1]?.before.walls).toEqual(['d4h']);
  expect(changes[1]?.after.walls).toEqual(['d4h', 'e6h']);
});

test('Hill detours use e5 for all four pawns and retain the earlier wall', () => {
  const changes = collectReview(
    replayQuoridor('hill', hill),
    hill.map(recorded)
  ).changes;
  expect(
    changes.map(({ routes }) => routes.map(({ from, to }) => [from, to]))
  ).toEqual([
    [
      [4, 4],
      [4, 6],
      [4, 4],
      [4, 4],
    ],
    [
      [4, 4],
      [6, 6],
      [4, 8],
      [4, 4],
    ],
  ]);
});

test('missing, mismatched and unfinished records cannot reveal detours', () => {
  const game = replayQuoridor('hill', hill);
  const prefix = hill.slice(0, -1);
  for (const actions of [
    undefined,
    [],
    prefix,
    ['a1h', ...hill.slice(1)],
    [...hill, 'e6'],
  ])
    expect(collectReview(game, actions?.map(recorded)).changes).toEqual([]);
  expect(
    collectReview(replayQuoridor('hill', prefix), prefix.map(recorded)).changes
  ).toEqual([]);
});

test('walls that leave all route lengths unchanged do not create a review', () => {
  const line = 'a1h b5 e8 h5 e2 c5 e7 g5 e3 d5 e6 f5 e4 e5'.split(' ');
  const game = replayQuoridor('hill', line);
  expect(game.winner).toBe(1);
  expect(collectReview(game, line.map(recorded)).changes).toEqual([]);
});

for (const [mode, line] of [
  ['classic', classic],
  ['hill', hill],
] as const) {
  test(
    mode +
      ' allows a recorded ending outside board play only with a complete legal log',
    () => {
      const actions = line.slice(0, 4);
      const position = replayQuoridor(mode, actions);
      expect(position.winner).toBeNull();
      expect(collectReview(position, actions.map(recorded)).changes).toEqual(
        []
      );
      expect(
        collectReview(position, actions.map(recorded), {
          completedReplay: true,
        }).changes
      ).toEqual(
        collectReview(replayQuoridor(mode, line), line.map(recorded)).changes
      );
      for (const log of [
        undefined,
        [],
        line,
        actions.slice(1),
        [...actions].reverse(),
      ]) {
        expect(
          collectReview(position, log?.map(recorded), { completedReplay: true })
            .changes
        ).toEqual([]);
      }
      const illegal = [actions[0] ?? '', 'z9'];
      expect(
        collectReview(
          { ...position, actions: illegal },
          illegal.map(recorded),
          {
            completedReplay: true,
          }
        ).changes
      ).toEqual([]);
    }
  );
}
