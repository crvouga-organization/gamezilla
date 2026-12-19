import { expect, test } from 'bun:test';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { flush } from 'solid-js';
import { createAnalysisLine } from '../src/companion-analysis';
import { createRehearsal } from '../src/companion-rehearsal';

function analysis(turns: Record<string, GameSide>) {
  const initial = 'quoridor:1:hill:';
  const original = createAnalysisLine(
    {
      viewer: null,
      suggest: () => null,
      game: {
        Board: () => null,
        canFlip: false,
        sideLabel: (side) => side,
        endingDescription: (reason) => reason,
      },
      moves: [{ before: initial, after: initial + 'd1', label: 'd1' }],
      rules: {
        initial: () => initial,
        legal: () => Object.keys(turns),
        play: (before, action) => {
          const turn = turns[action];
          if (!turn) return null;
          return {
            position: before + (before === initial ? '' : ',') + action,
            history: '',
            label: action.toUpperCase(),
            turn,
            winner: null,
            reason: null,
          };
        },
      },
    },
    0,
    () => null
  );
  if (!original) throw new Error('Expected a recorded move');
  const add = (...actions: string[]) => {
    for (const action of actions) {
      expect(original.play(action)).toBe(true);
      flush();
    }
  };
  return { original, add };
}

test('an empty variation has no move to reveal or attempt', () => {
  const { original } = analysis({});
  const rehearsal = createRehearsal(original, 'white');
  rehearsal.reveal();
  expect(rehearsal.play('e2')).toBe(false);
  flush();
  expect(rehearsal.complete()).toBe(true);
  expect(rehearsal.expected()).toBeUndefined();
  expect(rehearsal.wrong()).toBe(false);
  expect(rehearsal.revealed()).toBe(false);
  expect(rehearsal.assisted()).toBe(false);
});

test('Hill plays all three replies and stops at the next player turn or the end', () => {
  const { original, add } = analysis({
    e2: 'black',
    a4: 'red',
    e8: 'blue',
    i4: 'white',
    e3: 'black',
    a3: 'red',
  });
  add('e2', 'a4', 'e8', 'i4', 'e3', 'a3');
  original.seek(2);
  flush();
  const rehearsal = createRehearsal(original, 'white');
  expect(rehearsal.total).toBe(6);
  expect(rehearsal.position()).toBe(original.recorded.before);
  expect(rehearsal.lastAction()).toBeNull();
  expect(rehearsal.expected()?.action).toBe('e2');
  expect(rehearsal.play('e2')).toBe(true);
  flush();
  expect(rehearsal.position()).toBe('quoridor:1:hill:e2,a4,e8,i4');
  expect(rehearsal.step()).toBe(4);
  expect(rehearsal.lastAction()).toBe('i4');
  expect(rehearsal.expected()?.action).toBe('e3');
  expect(rehearsal.play('e3')).toBe(true);
  flush();
  expect(rehearsal.position()).toBe('quoridor:1:hill:e2,a4,e8,i4,e3,a3');
  expect(rehearsal.complete()).toBe(true);
  expect(rehearsal.expected()).toBeUndefined();
  expect(rehearsal.play('e3')).toBe(false);
  rehearsal.reveal();
  flush();
  expect(rehearsal.assisted()).toBe(false);
  expect(original.path()).toHaveLength(2);
  expect(original.position()).toBe('quoridor:1:hill:e2,a4');
});

test('a repeated turn requires another exact action and wrong moves preserve the board', () => {
  const { original, add } = analysis({ a: 'red', b: 'black', c: 'red' });
  add('a', 'b', 'c');
  const rehearsal = createRehearsal(original, 'red');
  expect(rehearsal.play('a')).toBe(true);
  flush();
  expect(rehearsal.expected()?.played.label).toBe('B');
  const board = rehearsal.position();
  expect(rehearsal.play('B')).toBe(false);
  flush();
  expect(rehearsal.position()).toBe(board);
  expect(rehearsal.step()).toBe(1);
  expect(rehearsal.wrong()).toBe(true);
  expect(rehearsal.assisted()).toBe(true);
  expect(rehearsal.revealed()).toBe(false);
  expect(rehearsal.play('b')).toBe(true);
  flush();
  expect(rehearsal.complete()).toBe(true);
  expect(rehearsal.wrong()).toBe(false);
  expect(rehearsal.assisted()).toBe(true);
  rehearsal.retry();
  flush();
  expect(rehearsal.assisted()).toBe(false);
  expect(rehearsal.position()).toBe(original.recorded.before);
  rehearsal.reveal();
  flush();
  expect(rehearsal.assisted()).toBe(true);
  expect(rehearsal.revealed()).toBe(true);
  expect(rehearsal.step()).toBe(0);
  rehearsal.retry();
  flush();
  expect(rehearsal.revealed()).toBe(false);
  expect(rehearsal.play('a')).toBe(true);
  expect(rehearsal.play('b')).toBe(true);
  flush();
  expect(rehearsal.complete()).toBe(true);
  expect(rehearsal.assisted()).toBe(false);
});

test('rehearsal snapshots the restored branch without changing the selected variation', () => {
  const { original, add } = analysis({
    e2: 'black',
    a4: 'red',
    a6: 'red',
    e8: 'blue',
  });
  add('e2', 'a4', 'e8');
  original.seek(1);
  flush();
  add('a6');
  original.reset();
  flush();
  add('e2');
  const rehearsal = createRehearsal(original, 'white');
  expect(rehearsal.total).toBe(2);
  add('a4');
  expect(original.variation()).toHaveLength(3);
  expect(rehearsal.play('e2')).toBe(true);
  flush();
  expect(rehearsal.lastAction()).toBe('a6');
  rehearsal.retry();
  flush();
  expect(original.position()).toBe('quoridor:1:hill:e2,a4');
  expect(original.variation().map((move) => move.action)).toEqual([
    'e2',
    'a4',
    'e8',
  ]);
});

test('a saved selection preserves tried continuations and an invalid suffix never adds a branch', () => {
  const { original, add } = analysis({
    e2: 'black',
    a4: 'red',
    e8: 'blue',
    i4: 'white',
    a3: 'red',
  });
  add('e2', 'a4', 'e8', 'i4');
  const before = original.position();
  expect(original.restore(['e2', 'a3', 'invalid'])).toBe(false);
  flush();
  expect(original.position()).toBe(before);
  original.seek(1);
  flush();
  expect(original.replies().map((item) => item.action)).toEqual(['a4']);
  expect(original.restore(['e2', 'a3'])).toBe(true);
  flush();
  expect(original.variation().map((item) => item.action)).toEqual(['e2', 'a3']);
  original.seek(1);
  flush();
  expect(original.replies().map((item) => item.action)).toEqual(['a4', 'a3']);
  add('a4');
  expect(original.variation().map((item) => item.action)).toEqual([
    'e2',
    'a4',
    'e8',
    'i4',
  ]);
  expect(original.restore(['e2'])).toBe(true);
  flush();
  expect(original.variation().map((item) => item.action)).toEqual(['e2']);
  expect(original.replies()).toHaveLength(2);
});

test('saved analysis validates history from the correct starting move before applying any decision', () => {
  const { original } = analysis({});
  const source = original.source;
  const history: string[] = [];
  const recorded = [
    { before: 'start', action: 'a', after: 'A', label: 'a' },
    { before: 'A', action: 'b', after: 'AB', label: 'b' },
  ];
  const line = createAnalysisLine(
    {
      ...source,
      moves: recorded,
      rules: {
        ...source.rules,
        initial: () => 'start',
        play: (position, action, record, prefix) => {
          if (action === 'throws') throw new Error('Bad move');
          history.push([position, action, record, prefix.join('')].join('|'));
          return {
            position: action === 'a' ? 'A' : position + action,
            history: record + action,
            label: action,
            turn: 'black',
            winner: action === 'end' ? 'draw' : null,
            reason: null,
          };
        },
      },
    },
    1,
    () => null
  );
  if (!line) throw new Error('Expected second recorded move');
  history.length = 0;
  expect(line.restore(['b', 'end', 'c'])).toBe(false);
  expect(history).toEqual(['A|b||a', 'Ab|end|b|ab']);
  expect(line.restore(['b', 'throws'])).toBe(false);
  expect(line.restore(Array.from({ length: 129 }, () => 'b'))).toBe(false);
  flush();
  expect(line.replies()).toHaveLength(0);
  expect(line.position()).toBe('A');
  expect(line.restore(['b', 'end'])).toBe(true);
  flush();
  expect(line.canPlay()).toBe(false);
  expect(line.position()).toBe('Abend');
});
