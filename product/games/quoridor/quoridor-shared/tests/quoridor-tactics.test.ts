import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  legalQuoridorActions,
  playQuoridor,
  replayQuoridor,
} from '../src/quoridor';
import { quoridorCellName } from '../src/quoridor-geometry';
import { pawnMoves } from '../src/quoridor-movement';
import { collectReview } from '../src/quoridor-review';
import { tryTactic } from '../src/quoridor-tactics';

function recorded(action: string) {
  return { action };
}

const classic =
  'e2 e8 e3 e9 e4 d9 e5 e9 e6 d9 e7 e9 e8 a1h e7 c1h e8 e1h d9'.split(' ');
const hill = 'e2 b5 e8 h5 e3 c5 e7 g5 d3 b5 e6 f5 d4 c5 e7 g5 d5 e5'.split(' ');

test('both diagonal goals and either wall across the jump are valid retries', () => {
  const tactics = collectReview(
    replayQuoridor('classic', classic),
    classic.map(recorded)
  ).tactics;
  expect(tactics.map((t) => [t.before.actions.length + 1, t.kind])).toEqual([
    [14, 'defend'],
    [15, 'win'],
    [18, 'defend'],
  ]);
  const defense = present(tactics[0], 'defense');
  const win = present(tactics[1], 'missed finish');
  expect(tryTactic(defense, 'd8h')?.solved).toBe(true);
  expect(tryTactic(defense, 'e8h')?.solved).toBe(true);
  expect(tryTactic(defense, 'd8v')).toMatchObject({
    solved: false,
    reply: 'f9',
  });
  expect(tryTactic(win, 'd9')?.solved).toBe(true);
  expect(tryTactic(win, 'f9')?.solved).toBe(true);
  expect(tryTactic(win, 'e9')).toBeNull();
});

test('Hill detects a newly offered jump and never projects a later seat’s turn', () => {
  const tactics = collectReview(
    replayQuoridor('hill', hill),
    hill.map(recorded)
  ).tactics;
  expect(tactics.map((t) => [t.before.actions.length + 1, t.kind])).toEqual([
    [14, 'defend'],
    [15, 'win'],
    [16, 'win'],
    [17, 'defend'],
  ]);
  const jump = present(tactics.at(-1), 'offered jump');
  expect(jump).toMatchObject({ played: 'd5', opponent: 1, reply: 'e5' });
  expect(tryTactic(jump, 'd3')?.solved).toBe(true);
  expect(tryTactic(jump, 'a1h')?.solved).toBe(true);
  expect(tryTactic(jump, 'd5')).toMatchObject({ solved: false, reply: 'e5' });
});

for (const [mode, actions] of [
  ['classic', classic],
  ['hill', hill],
] as const) {
  test(
    mode + ' grades every legal alternative against actual winning replies',
    () => {
      const final = replayQuoridor(mode, actions);
      for (const tactic of collectReview(final, actions.map(recorded))
        .tactics) {
        expect(tryTactic(tactic, tactic.example)?.solved).toBe(true);
        expect(tryTactic(tactic, tactic.played)?.solved).toBe(false);
        for (const action of legalQuoridorActions(tactic.before)) {
          const after = present(
            playQuoridor(tactic.before, action),
            'legal action'
          );
          const loses = pawnMoves(after).some(
            (cell) =>
              playQuoridor(after, quoridorCellName(cell))?.winner === after.turn
          );
          expect(tryTactic(tactic, action)?.solved).toBe(
            tactic.kind === 'win' ? after.winner === tactic.before.turn : !loses
          );
        }
      }
    }
  );
}

test('no defense puzzle when the last wall is spent and every move loses', () => {
  const moves =
    'a1v e8 b1v e7 c1v e6 f1v e5 g1v e4 h1v e3 a4v e4 b4v e3 c4v e4 f4v e3 d1 e2 d2 e1'.split(
      ' '
    );
  const game = replayQuoridor('classic', moves);
  expect(game.winner).toBe(1);
  expect(collectReview(game, moves.map(recorded)).tactics).toEqual([]);
});

test('requires a verified public finish and discards all tactics on a corrupt suffix', () => {
  const final = replayQuoridor('hill', hill);
  const moves = hill.slice(0, -1);
  const before = replayQuoridor('hill', moves);
  expect(collectReview(before, moves.map(recorded)).tactics).toEqual([]);
  expect(
    collectReview(before, moves.map(recorded), { completedReplay: true })
      .tactics
  ).toHaveLength(4);
  expect(
    collectReview(final, hill.map(recorded), { completedReplay: false }).tactics
  ).toEqual([]);
  for (const log of [undefined, [], moves, [...moves, 'd4'], [...hill, 'e5']])
    expect(
      collectReview(final, log?.map(recorded), { completedReplay: true })
        .tactics
    ).toEqual([]);
  const illegal = [...moves, 'a9'];
  expect(
    collectReview({ ...final, actions: illegal }, illegal.map(recorded), {
      completedReplay: true,
    }).tactics
  ).toEqual([]);
  expect(
    collectReview({ ...final, turn: 0 }, hill.map(recorded)).tactics
  ).toEqual([]);
});

test('custom board reviews publish both results only after the entire replay matches', () => {
  const actions = 'b2h d5 d1 d4 d2 e4 d3 e5 d4 e4 c4'.split(' ');
  const final = replayQuoridor('classic', actions, undefined, {
    size: 5,
    walls: 2,
  });
  const review = collectReview(final, actions.map(recorded), {
    completedReplay: true,
  });
  expect(review.changes.map((change) => change.action)).toEqual(['b2h']);
  expect(review.tactics.at(-1)).toMatchObject({ kind: 'win', example: 'd5' });
  const empty = { tactics: [], changes: [] };
  const illegal = [...actions, 'z9'];
  expect(
    collectReview({ ...final, actions: illegal }, illegal.map(recorded), {
      completedReplay: true,
    })
  ).toEqual(empty);
  expect(
    collectReview({ ...final, remaining: [2, 2] }, actions.map(recorded), {
      completedReplay: true,
    })
  ).toEqual(empty);
  expect(
    collectReview(final, actions.slice(1).map(recorded), {
      completedReplay: true,
    })
  ).toEqual(empty);
});
