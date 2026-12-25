import { expect, test } from 'bun:test';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { flush } from 'solid-js';
import { createAnalysisLine } from '../src/companion-analysis';
import { createRehearsal, rehearsalSides } from '../src/companion-rehearsal';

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
  expect(rehearsalSides(original.variation(), 'white')).toEqual([]);
  const results: string[] = [];
  const rehearsal = createRehearsal(original, 'white', 'white', (kind) =>
    results.push(kind)
  );
  rehearsal.reveal();
  expect(rehearsal.play('e2')).toBe(false);
  flush();
  expect(rehearsal.complete()).toBe(true);
  expect(rehearsal.expected()).toBeUndefined();
  expect(rehearsal.wrong()).toBe(false);
  expect(rehearsal.revealed()).toBe(false);
  expect(rehearsal.assisted()).toBe(false);
  expect(results).toEqual([]);
});

test('a mistake or hint immediately records help only once until retry', () => {
  const { original, add } = analysis({ a: 'black', b: 'white', c: 'black' });
  add('a', 'b', 'c');
  const results: string[] = [];
  const round = createRehearsal(original, 'white', 'black', (kind) =>
    results.push(kind)
  );
  expect(round.play('a')).toBe(false);
  expect(results).toEqual(['help']);
  round.reveal();
  expect(round.play('b')).toBe(true);
  expect(results).toEqual(['help']);
  round.retry();
  round.reveal();
  expect(results).toEqual(['help', 'help']);
  round.reveal();
  expect(round.play('a')).toBe(false);
  expect(round.play('b')).toBe(true);
  expect(results).toEqual(['help', 'help']);
  round.retry();
  expect(round.play('b')).toBe(true);
  expect(results).toEqual(['help', 'help', 'clean']);
  flush();
  expect(round.assisted()).toBe(false);
});

test('only finishing a clean round earns credit, including after retry', () => {
  const { original, add } = analysis({ a: 'black', b: 'white', c: 'black' });
  add('a', 'b', 'c');
  const results: string[] = [];
  const round = createRehearsal(original, 'white', 'white', (kind) =>
    results.push(kind)
  );
  expect(round.play('a')).toBe(true);
  round.retry();
  expect(round.play('a')).toBe(true);
  expect(results).toEqual([]);
  expect(round.play('c')).toBe(true);
  expect(results).toEqual(['clean']);
  expect(round.play('c')).toBe(false);
  round.reveal();
  expect(results).toEqual(['clean']);
  round.retry();
  expect(round.play('a')).toBe(true);
  expect(round.play('c')).toBe(true);
  expect(results).toEqual(['clean', 'clean']);
  flush();
});

test('the selected line offers each mover once, excluding the next unplayed turn', () => {
  const { original, add } = analysis({
    a: 'black',
    b: 'red',
    c: 'blue',
    d: 'white',
    other: 'white',
  });
  const sides = () => rehearsalSides(original.variation(), 'black');
  add('a', 'b');
  expect(sides()).toEqual(['black']);
  add('c', 'd');
  expect(sides()).toEqual(['black', 'red', 'blue']);
  original.seek(1);
  flush();
  expect(sides()).toEqual(['black', 'red', 'blue']);
  add('other');
  expect(sides()).toEqual(['black']);
});

test('retry as the fourth player rewinds to the first decision and keeps the original line intact', () => {
  const { original, add } = analysis({
    e2: 'black',
    a4: 'red',
    e8: 'blue',
    i4: 'white',
    e3: 'black',
    a3: 'red',
    e7: 'blue',
    i3: 'white',
    e4: 'black',
  });
  add('e2', 'a4', 'e8', 'i4', 'e3', 'a3', 'e7', 'i3', 'e4');
  original.seek(1);
  flush();
  const selected = original.variation();
  expect(rehearsalSides(selected, 'white')).toEqual([
    'white',
    'black',
    'red',
    'blue',
  ]);
  const round = createRehearsal(original, 'white', 'blue');
  expect(round.step()).toBe(3);
  expect(round.lastAction()).toBe('e8');
  expect(round.position()).toBe('quoridor:1:hill:e2,a4,e8');
  expect(round.play('i3')).toBe(false);
  flush();
  expect(round.wrong()).toBe(true);
  expect(round.step()).toBe(3);
  round.reveal();
  flush();
  expect(round.expected()?.action).toBe('i4');
  expect(round.play('i4')).toBe(true);
  flush();
  expect(round.step()).toBe(7);
  expect(round.lastAction()).toBe('e7');
  expect(round.play('i3')).toBe(true);
  flush();
  expect(round.complete()).toBe(true);
  expect(round.assisted()).toBe(true);
  expect(round.lastAction()).toBe('e4');
  round.retry();
  flush();
  expect(round.position()).toBe('quoridor:1:hill:e2,a4,e8');
  expect(round.assisted()).toBe(false);
  expect(round.play('i4')).toBe(true);
  expect(round.play('i3')).toBe(true);
  flush();
  expect(round.complete()).toBe(true);
  expect(round.assisted()).toBe(false);
  expect(original.position()).toBe('quoridor:1:hill:e2');
  expect(original.variation()).toBe(selected);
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
  expect(rehearsal.summary()).toBe('E2 · A6');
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

test('analysis cancels a pending suggestion on navigation and ignores a late result', () => {
  const { original } = analysis({ a: 'black' });
  const callbacks: Array<(result: null) => void> = [];
  let cancelled = 0;
  const line = createAnalysisLine(
    {
      ...original.source,
      tasks: {
        review: () => null,
        reply: () => null,
        suggest: (_, done) => {
          callbacks.push(done);
          return () => {
            cancelled++;
          };
        },
      },
    },
    0,
    () => null
  );
  if (!line) throw new Error('Missing analysis line');
  line.suggest();
  line.suggest();
  expect(callbacks).toHaveLength(1);
  expect(line.play('a')).toBe(true);
  flush();
  expect(cancelled).toBe(1);
  line.suggest();
  callbacks[0]?.(null);
  expect(line.suggestion()).toBeUndefined();
  line.cancelSuggestion();
  expect(cancelled).toBe(2);
});
