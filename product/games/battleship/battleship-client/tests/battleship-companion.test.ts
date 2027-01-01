import { expect, test } from 'bun:test';
import { installActorHost } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import type {
  CompanionSuggestion,
  MoveVerdict,
} from '@platform/turn-game-shared/game-companion';
import entry from '@product/battleship-shared/battleship-analysis.actor';
import { encodeBattleshipPosition } from '@product/battleship-shared/battleship-position';
import {
  battleshipRules,
  canProposeBattleshipShot,
} from '@product/battleship-shared/battleship-rules';
import {
  battleshipCompanion,
  battleshipCompanionTip,
} from '../src/battleship-companion';

function study(...actions: string[]) {
  return battleshipCompanionTip(encodeBattleshipPosition(actions), 'white');
}

test('use only our public hits and stop following a sunk ship', () => {
  expect(study('a1:miss', 'a1:hit')?.topic).toBe('fleetSearch');
  const one = ['a1:hit', 'd1:miss'];
  expect(study(...one)?.topic).toBe('fleetHit');
  expect(study(...one, 'b1:hit', 'd2:miss')?.message).toContain('C1');
  const sunk = [...one, 'b1:sunk:destroyer:a1+b1', 'd2:miss'];
  expect(study(...sunk)?.topic).toBe('fleetSunk');
  expect(study(...sunk, 'j9:miss', 'e3:miss')?.message).toContain(
    'possible ship placements'
  );
  expect(
    study(...sunk, 'j9:miss', 'e3:miss', 'a3:miss', 'e4:miss')?.message
  ).toContain('3 squares');
});

test('a lucky hit and an unlucky miss receive the same targeting assessment', () => {
  const first = (action: string) =>
    battleshipCompanion
      .review({
        viewer: 'white',
        moves: battleshipRules.moves(
          encodeBattleshipPosition([action]),
          '',
          []
        ),
      })
      .next();
  expect(first('a1:hit')?.accuracy).toBe(first('a1:miss')?.accuracy);
  expect(first('a1:hit')?.grade).toBe('inaccuracy');
  expect(first('e5:miss')?.grade).toBe('best');
  expect(first('e5:miss')?.accuracy).toBe(100);
});
test('a hint is a legal proposal, including a complete simultaneous volley', () => {
  for (const position of [
    'bs:1:',
    'bs:3:salvo:',
    'bs:2:combo:combo/radar/a1:miss@0',
  ]) {
    const hint = battleshipCompanion.suggest(position);
    expect(canProposeBattleshipShot(position, hint?.action ?? '')).toBe(true);
  }
});

test('a hint narrows from part of the waters to a few squares to the shot', () => {
  const hint = battleshipCompanion.suggest('bs:1:');
  const [area, few, shot] = hint?.steps ?? [];
  expect(area?.cells.length).toBeGreaterThan(few?.cells.length ?? 0);
  expect(few?.cells).toHaveLength(3);
  expect(shot?.cells).toHaveLength(1);
  for (const cell of few?.cells ?? []) expect(area?.cells).toContain(cell);
  expect(few?.cells).toContain(shot?.cells[0] ?? '');
  for (const early of [area, few])
    expect(early?.message).not.toBe(shot?.message);
  expect(hint?.label).toBe('E5');
  expect(area?.message).not.toContain('E5');
  expect(area?.message).toContain('columns A to E, rows 1 to 5');
  expect(shot?.message).toContain('34 possible ship placements');
});

test('aligned hits narrow to both open ends and explain the suggested extension', () => {
  for (const [second, ends, hit] of [
    ['e5', ['c5', 'f5'], 'E5'],
    ['d6', ['d4', 'd7'], 'D5'],
  ] as const) {
    const position = encodeBattleshipPosition([
      'd5:hit',
      'j10:miss',
      `${second}:hit`,
      'j9:miss',
    ]);
    const [area, few, shot] =
      battleshipCompanion.suggest(position)?.steps ?? [];
    for (const end of ends) expect(area?.cells).toContain(end);
    expect(few?.cells).toEqual(ends);
    expect(few?.cells).toContain(shot?.cells[0] ?? '');
    expect(shot?.message).toContain(`extends past ${hit}`);
    expect(shot?.message).not.toContain('placements');
  }
});

test('one hit suggests only its open neighbors, and a sinking ends that search', () => {
  const position = 'bs:1:e5:hit,j10:miss,e4:miss,j9:miss';
  const [area, few, shot] = battleshipCompanion.suggest(position)?.steps ?? [];
  expect(few?.cells).toEqual(['d5', 'f5', 'e6']);
  for (const cell of few?.cells ?? []) expect(area?.cells).toContain(cell);
  expect(shot?.message).toContain('extends past E5');
  const sunk = `${position},e6:sunk:destroyer:e5+e6,j8:miss`;
  const [, next, final] = battleshipCompanion.suggest(sunk)?.steps ?? [];
  expect(next?.cells).not.toContain('e5');
  expect(next?.cells).not.toContain('e6');
  expect(final?.message).toContain('possible ship placements');
});

test('actor review and hint match local results from a resumed position', async () => {
  const moves = battleshipRules.moves(
    encodeBattleshipPosition(['d5:hit', 'd1:miss', 'e5:hit', 'e1:miss']),
    '',
    []
  );
  const tasks = battleshipCompanion.tasks;
  const position = moves.at(-1)?.after;
  if (!tasks || !position) throw new Error('Missing analysis fixture');
  const release = installActorHost((name) => {
    if (name !== 'battleship-analysis') return null;
    const [client, worker] = localPorts();
    entry(worker);
    return client;
  });
  try {
    for (const quick of [false, true]) {
      const input = { moves, from: moves.length - 2, viewer: null, quick };
      const expected = battleshipCompanion.review(input);
      const actual: MoveVerdict[] = [];
      const complete = await new Promise<boolean>((resolve) => {
        expect(
          tasks.review(input, (v) => actual.push(v), resolve)
        ).toBeFunction();
      });
      expect(complete).toBe(true);
      expect([expected.next(), expected.next()]).toEqual(actual);
    }
    const hint = await new Promise<CompanionSuggestion | null>((resolve) => {
      expect(tasks.suggest(position, resolve)).toBeFunction();
    });
    expect(hint).toEqual(battleshipCompanion.suggest(position));
  } finally {
    release();
  }
});
