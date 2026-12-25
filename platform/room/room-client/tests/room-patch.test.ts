import { expect, test } from 'bun:test';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { isPlainRecord } from '@platform/message-shared/message';
import {
  patchRoom,
  roomPatch,
  validRoomPatch,
} from '../src/room-client-protocol';

const game = asKeyword('match/game');
const removed = asKeyword('match/deleted');
const extra = asKeyword('match/added');

test('patches preserve untouched branches, deletions, undefined and long history prefixes across clones', () => {
  const history = '1. e4 e5 '.repeat(1000);
  const player = { id: 'alice' };
  const before = {
    [game]: { player, history, moves: [player], flag: true },
    [removed]: 1,
  };
  const after = {
    [game]: { player, history: history + '2. d4', moves: [player, 2] },
    [extra]: undefined,
  };
  const edits = structuredClone(roomPatch(before, after));
  expect(validRoomPatch(edits)).toBe(true);
  expect(JSON.stringify(edits).length).toBeLessThan(256);
  const next = patchRoom(before, edits);
  expect(next).toStrictEqual(after);
  const value = next[game];
  if (!isPlainRecord(value) || !Array.isArray(value['moves']))
    throw new Error('missing game');
  expect(value['player']).toBe(player);
  expect(value['moves'][0]).toBe(player);
  expect(before[game]).toHaveProperty('flag');
  expect(patchRoom(next, [])).toBe(next);
});

test('patches reject stale paths, keep arbitrary map keys local and never mutate inherited objects', () => {
  const before = { [game]: { ['__proto__']: { value: 1 } } };
  const after = { [game]: { ['__proto__']: { value: 2 } } };
  const edits = roomPatch(before, after);
  expect(patchRoom(before, edits)).toStrictEqual(after);
  expect(() => patchRoom({ [game]: {} }, edits)).toThrow();
  expect(() => patchRoom(before, [[[game, 'missing'], 'text', 4]])).toThrow();
  expect(validRoomPatch([[['__proto__', 'value'], 1]])).toBe(false);
  expect(validRoomPatch([[[game], 'bad', -1]])).toBe(false);
  expect(validRoomPatch([[[game, 1], {}]])).toBe(false);
});
