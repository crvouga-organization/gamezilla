import { expect, test } from 'bun:test';
import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  decodeQuoridor,
  encodeQuoridor,
  legalQuoridorActions,
  newQuoridor,
  pawnMoves,
  playQuoridor,
  quoridorCellName,
  quoridorDistance,
} from '../src/quoridor';
import {
  detourSolved,
  routePreview,
  routeSquares,
  trialAction,
  trialExample,
  trialRounds,
  trialStart,
} from '../src/quoridor-training';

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

for (const mode of ['classic', 'hill'] as const) {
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
          mode === 'hill' ? 'e2 e3 d3 d4 e5' : 'e2 e3 e4 d1h e6 e7 e8 e9';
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

for (const mode of ['classic', 'hill'] as const) {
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
      for (const landing of pawnMoves(next).map(quoridorCellName)) {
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

  for (const trial of ['race', 'defense', 'detour', 'jump'] as const) {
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
        if (trial === 'detour') expect(detourSolved(start, end)).toBe(true);
        else expect(end.winner).toBe(0);
      }
    );
  }
}
