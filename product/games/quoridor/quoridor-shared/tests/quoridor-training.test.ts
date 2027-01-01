import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  decodeQuoridor,
  encodeQuoridor,
  legalQuoridorActions,
  newQuoridor,
  playQuoridor,
} from '../src/quoridor';
import { evaluateQuoridor } from '../src/quoridor-bot';
import { quoridorCellName, quoridorDistance } from '../src/quoridor-geometry';
import { pawnMoves } from '../src/quoridor-movement';
import {
  routeMargins,
  routePreview,
  routeSquares,
  solvesQuoridorRetry,
  trialAction,
  trialExample,
  trialRounds,
  trialStart,
} from '../src/quoridor-training';

test('retry accepts both best wall defenses, but no weaker tie, missing action or illegal wall', () => {
  const ranked = evaluateQuoridor(trialStart('hill', 'defense'));
  expect(solvesQuoridorRetry(ranked, 'd4v', 'd5v')).toBe(true);
  expect(solvesQuoridorRetry(ranked, 'd5v', 'd4v')).toBe(true);
  expect(solvesQuoridorRetry(ranked, 'd5v', 'e4')).toBe(false);
  expect(solvesQuoridorRetry(ranked, 'e4', 'd3')).toBe(false);
  const losses = ranked.filter((choice) => choice.winningReply);
  expect(solvesQuoridorRetry(losses, 'e4', 'd3')).toBe(false);
  expect(solvesQuoridorRetry(ranked, undefined, 'd4v')).toBe(false);
  expect(solvesQuoridorRetry(ranked, 'z9h', 'z9h')).toBe(false);
  expect(solvesQuoridorRetry([], 'd4v', 'd4v')).toBe(false);
});

test('route overlays include equal alternatives, reject crossings and leave saves unchanged', () => {
  const start = newQuoridor('classic');
  const preview = routePreview(start, 'e1h');
  expect(routeSquares(start, 0).size).toBe(9);
  expect(routePreview(preview, 'e1v')).toBe(preview);
  expect(start.walls).toEqual([]);
  const tied = routePreview(start, 'e4h');
  expect(routeSquares(tied, 0).has(3)).toBe(true);
  expect(routeSquares(tied, 0).has(13)).toBe(true);
  expect(routeSquares(tied, 0).has(5)).toBe(false);
  expect(quoridorDistance(tied, 0)).toBe(9);
});

for (const mode of ['classic', 'four', 'hill'] as const) {
  test(mode + ' requires a winning jump in one turn', () => {
    const start = trialStart(mode, 'finish');
    const play = (move: string) =>
      trialAction(start, 'finish', encodeQuoridor(start), move);
    expect(play(mode === 'hill' ? 'd3' : 'e6')).toBeNull();
    const final = present(play(mode === 'hill' ? 'e5' : 'e9'), 'winning jump');
    expect(decodeQuoridor(final).winner).toBe(0);
  });
  test(
    mode +
      ' detour accepts multiple solutions only if other distances stay fixed',
    () => {
      const start = trialStart(mode, 'detour');
      const play = (action: string) =>
        trialAction(start, 'detour', encodeQuoridor(start), action);
      for (const action of ['e5h', 'e6h']) expect(play(action)).not.toBeNull();
      for (const action of ['undo', 'a2v', 'i9v', 'pass'])
        expect(play(action)).toBeNull();
      expect(playQuoridor(start, 'undo')).toBeNull();
    }
  );
  for (const trial of ['defense', 'race'] as const) {
    test(
      mode +
        ' ' +
        trial +
        ' can replay, undo and win against deterministic runners',
      () => {
        const start = trialStart(mode, trial);
        const initial = encodeQuoridor(start);
        const play = (pos: string, action: string) =>
          trialAction(start, trial, pos, action);
        expect(play(initial, 'undo')).toBeNull();
        const defense = mode === 'hill' ? 'd5v e4 e5' : 'e1h d8 d9';
        const race =
          mode === 'hill'
            ? 'e2 e3 d3 d4 e5'
            : mode === 'four'
              ? 'e2 e3 e4 e5 e7 e8 e9'
              : 'e2 e3 e4 d1h e6 e7 e8 e9';
        if (trial === 'defense')
          expect(play(initial, mode === 'hill' ? 'e4' : 'd8')).toBeNull();
        let pos = initial;
        for (const [i, move] of (trial === 'defense' ? defense : race)
          .split(' ')
          .entries()) {
          const next = present(play(pos, move), 'solution');
          expect(play(pos, move)).toBe(next);
          const current = decodeQuoridor(next);
          expect(trialRounds(current, start)).toBe(i + 1);
          if (current.winner === null) expect(play(next, 'undo')).toBe(pos);
          pos = next;
        }
        expect(decodeQuoridor(pos).winner).toBe(0);
        expect(play(pos, 'undo')).toBeNull();
      }
    );
  }
}

for (const mode of ['classic', 'four', 'hill'] as const) {
  test(mode + ' accepts both straight and diagonal jump finishes', () => {
    const start = trialStart(mode, 'jump');
    const initial = encodeQuoridor(start);
    const solutions: string[] = [];
    for (const action of legalQuoridorActions(start)) {
      const round = present(
        trialAction(start, 'jump', initial, action),
        'first turn'
      );
      const next = decodeQuoridor(round);
      expect(next.winner).toBeNull();
      expect(trialAction(start, 'jump', round, 'undo')).toBe(initial);
      for (const landing of pawnMoves(next).map((cell) =>
        quoridorCellName(cell, next.size)
      )) {
        const after = present(playQuoridor(next, landing), 'legal landing');
        const result = trialAction(start, 'jump', round, landing);
        if (after.winner === 0) {
          expect(result).toBe(encodeQuoridor(after));
          solutions.push(action + ' ' + landing);
        } else expect(result).toBeNull();
      }
    }
    expect(solutions.sort()).toEqual(
      mode === 'hill' ? ['d4 e5', 'e3 e5'] : ['d8 e9', 'e7 e9']
    );
  });

  for (const trial of [
    'race',
    'defense',
    'detour',
    'jump',
    'finish',
    'parity',
    'trap',
  ] as const) {
    if (trial === 'trap' && mode === 'hill') continue;
    test(
      mode + ' ' + trial + ' example shows each legal ply through the goal',
      () => {
        const start = trialStart(mode, trial);
        const frames = trialExample(start, trial);
        expect(frames[0]).toEqual(start);
        for (const [i, before] of frames.slice(0, -1).entries()) {
          const next = present(frames[i + 1], 'next frame');
          expect(
            playQuoridor(before, present(next.actions.at(-1), 'action'))
          ).toEqual(next);
        }
        const end = present(frames.at(-1), 'last frame');
        if (trial === 'detour' || trial === 'trap') {
          expect(end.walls).toHaveLength(start.walls.length + 1);
          const delays = start.pawns.map(
            (_, seat) =>
              quoridorDistance(end, seat) - quoridorDistance(start, seat)
          );
          const target = trial === 'trap' ? 3 : 2;
          expect(delays).toEqual(
            mode === 'hill'
              ? [0, 0, 4, 0]
              : mode === 'classic'
                ? [0, target]
                : [0, 0, target, 0]
          );
        } else expect(end.winner).toBe(0);
      }
    );
  }
}
for (const mode of ['classic', 'four', 'hill'] as const) {
  test(mode + ' wins the tied race only by finishing within two turns', () => {
    const start = trialStart(mode, 'parity');
    expect(quoridorDistance(start, 0)).toBe(2);
    expect(quoridorDistance(start, mode === 'classic' ? 1 : 2)).toBe(2);
    const second = present(
      trialAction(
        start,
        'parity',
        encodeQuoridor(start),
        mode === 'hill' ? 'e4' : 'd8'
      ),
      'advance'
    );
    expect(
      trialAction(start, 'parity', second, mode === 'hill' ? 'e3' : 'd7')
    ).toBeNull();
    const end = present(
      trialAction(start, 'parity', second, mode === 'hill' ? 'e5' : 'd9'),
      'finish'
    );
    expect(decodeQuoridor(end).winner).toBe(0);
  });
  if (mode !== 'hill')
    test(mode + ' corridor forces North back three steps', () => {
      const start = trialStart(mode, 'trap');
      const solve = (move: string) =>
        trialAction(start, 'trap', encodeQuoridor(start), move);
      expect(solve('a1h')).toBeNull();
      expect(solve('e5h')).not.toBeNull();
    });
}

test('route history measures each pawn against the closest rival after every move', () => {
  for (const mode of ['classic', 'four', 'hill'] as const) {
    const start = newQuoridor(mode, { size: 5, walls: 2 });
    const south = present(playQuoridor(start, 'c2'), 'South');
    const rival = present(
      playQuoridor(south, mode === 'classic' ? 'c4' : 'b3'),
      'rival'
    );
    expect(routeMargins(rival)).toEqual([0, 1, 0]);
    expect(routeMargins(rival, 1)).toEqual([0, -1, 0]);
    if (mode !== 'classic') {
      expect(routeMargins(rival, 2)).toEqual([0, -1, -1]);
      expect(routeMargins(rival, 3)).toEqual([0, -1, -1]);
    }
    expect(() => routeMargins(rival, rival.pawns.length)).toThrow();
  }
});
