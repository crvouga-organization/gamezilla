import { expect, test } from 'bun:test';
import { battleshipLesson } from '@libs/battleship-client-ts/battleship-lesson';
import { decodeBattleshipPosition } from '@libs/battleship-shared-ts/battleship-position';
import { battleshipRules } from '@libs/battleship-shared-ts/battleship-rules';

function lesson(id: string) {
  const step = battleshipLesson.find((entry) => entry.id === id);
  if (!step) throw new Error(id);
  return step;
}

function play(id: string, actions: string[], complete = true) {
  const step = lesson(id);
  let position = step.initial();
  for (const [index, action] of actions.entries()) {
    const next = step.play(position, action, index);
    if (!next) throw new Error(action);
    position = next;
    expect(step.reachedGoal?.(position, index + 1) ?? true).toBe(
      complete && index === actions.length - 1
    );
  }
  const battle = decodeBattleshipPosition(position);
  expect(battleshipRules.replay(battle.actions, battle.actions.length)).toBe(
    position
  );
  return battle;
}

test('classic accepts both probes and a miss gives a second decision', () => {
  const id = 'reverse-after-a-miss';
  const step = lesson(id);
  expect(step.play(step.initial(), 'g7', 0)).toBeNull();
  expect(step.nextPrompt?.(step.initial(), 0, true)).toContain('G6 or F7');
  const miss = play(id, ['f7'], false);
  expect(miss.shots.white.at(-1)?.outcome).toBe('miss');
  const afterMiss = battleshipRules.replay(miss.actions, miss.actions.length);
  expect(step.play(afterMiss, 'f7', 1)).toBeNull();
  expect(play(id, ['f7', 'g6']).shots.black.length).toBe(
    miss.shots.black.length + 1
  );
  expect(play(id, ['g6']).shots.white.at(-1)?.outcome).toBe('hit');
});

test('a streak keeps the same player through both forced shots', () => {
  const id = 'sink-the-cruiser';
  const before = play(id, [], false);
  expect(before.mode).toBe('streak');
  const step = lesson(id);
  expect(step.play(step.initial(), 'h6', 0)).toBeNull();
  expect(play(id, ['g6'], false).turn).toBe('white');
  const after = play(id, ['g6', 'h6']);
  expect(after.shots.black).toEqual(before.shots.black);
  expect(after.shots.white.at(-1)?.outcome).toBe('sunk');
});

test('aligned hits alone do not prove a continuation even when the practice fleet would be hit', () => {
  const step = lesson('finish-the-battleship');
  const aligned = [
    'f4:hit',
    'a2:miss',
    'g4:hit',
    'b2:miss',
    'h4:hit',
    'c2:miss',
  ];
  expect(
    step.play(battleshipRules.replay(aligned, aligned.length), 'i4', 0)
  ).toBeNull();
  expect(play(step.id, ['i4']).shots.white.at(-1)?.outcome).toBe('sunk');
});

test('arcade accepts either pattern reaching both targets and explains partial coverage', () => {
  const id = 'cover-two-hits';
  const step = lesson(id);
  const position = step.initial();
  expect(step.mistakePrompt?.('g4', position, 0)).toContain('one sure hit');
  expect(step.mistakePrompt?.('row/g5', position, 0)).toContain('misses both');
  for (const choice of ['g4', 'row/g5', 'column/g4', 'pulse/f5']) {
    expect(step.play(step.initial(), choice, 0)).toBeNull();
  }
  for (const power of ['column', 'pulse'] as const) {
    const after = play(id, [power + '/g5']);
    expect(after.mode).toBe('arcade');
    expect(after.spent?.white).toEqual([power]);
    expect(after.shots.black).toHaveLength(8);
    expect(
      new Set(
        after.shots.white.filter((s) => s.outcome === 'hit').map((s) => s.cell)
      )
    ).toEqual(new Set(['f4', 'f6', 'g4', 'g6']));
  }
});

test('combo rules out spent Pulse and a missed center still earns another turn', () => {
  const id = 'save-the-streak';
  const step = lesson(id);
  expect(battleshipRules.legal(step.initial())).not.toContain('pulse/e2');
  expect(step.play(step.initial(), 'pulse/e2', 0)).toBeNull();
  expect(step.play(step.initial(), 'column/e2', 0)).toBeNull();
  const after = play(id, ['row/e2']);
  expect(after.mode).toBe('combo');
  expect(after.spent?.white).toEqual(['pulse', 'row']);
  expect(after.actions.at(-1)).toBe('combo/row/e2:miss+d2:hit+f2:hit');
  expect(after.turn).toBe('white');
});
