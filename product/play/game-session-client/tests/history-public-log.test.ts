import { expect, test } from 'bun:test';
import {
  historyPublicLog,
  playedThrough,
} from '@libs/game-session-client-ts/history-public-log';

const moves = [
  { before: 'A', after: 'B', label: '1', action: 'move 1' },
  { before: 'B', after: 'C', label: '2', action: 'move 2' },
];

test('matched replays require connected public moves and a matching final position', () => {
  const record = { moves, matched: true, position: 'C' };
  expect(historyPublicLog(record)).toBe(moves);
  expect(historyPublicLog({ ...record, position: 'A' })).toEqual([]);
  expect(
    historyPublicLog({
      ...record,
      moves: [{ label: '1', before: 'A', after: 'C' }],
    })
  ).toEqual([]);
  expect(
    historyPublicLog({
      ...record,
      moves: moves.map((move) => ({ ...move, before: 'A' })),
    })
  ).toEqual([]);
});

test('room history must agree with every resolved action', () => {
  const record = { moves, matched: false, position: 'C' };
  expect(historyPublicLog({ ...record, actions: ['move 1', 'move 2'] })).toBe(
    moves
  );
  for (const actions of [
    undefined,
    ['move 1'],
    ['move 1', 'other'],
    ['move 1', 'move 2', 'extra'],
  ]) {
    expect(historyPublicLog(actions ? { ...record, actions } : record)).toEqual(
      []
    );
  }
});

test('seeking back never exposes a future public move, even when rules reconstruct the whole game from its final position', () => {
  for (const ply of [0, 1, 2, 1, 0])
    expect(playedThrough(moves, ply)).toEqual(moves.slice(0, ply));
  for (const ply of [-1, 0.5, NaN, Infinity, 3])
    expect(playedThrough(moves, ply)).toEqual([]);
});
