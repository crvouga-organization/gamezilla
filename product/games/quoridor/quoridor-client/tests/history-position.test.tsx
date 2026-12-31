import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  encodeQuoridor,
  replayQuoridor,
} from '@product/quoridor-shared/quoridor';
import type { QuoridorMode } from '@product/quoridor-shared/quoridor-config';
import {
  quoridorGameClient,
  quoridorHillGameClient,
} from '../src/quoridor-game-client';

function key(mode: QuoridorMode, ...actions: string[]) {
  const client = mode === 'hill' ? quoridorHillGameClient : quoridorGameClient;
  const position = encodeQuoridor(replayQuoridor(mode, actions));
  return present(client.presentation.historyPositionKey?.(position), 'key');
}

test('both modes ignore wall placement order but retain wall locations', () => {
  for (const mode of ['classic', 'hill'] as const) {
    const position = key(mode, 'a1h', 'h8v');
    expect(key(mode, 'h8v', 'a1h')).toBe(position);
    expect(key(mode, 'a1h', 'h7v')).not.toBe(position);
  }
  expect(key('classic', 'a1h', 'h8v')).not.toBe(key('hill', 'a1h', 'h8v'));
});

test('identical walls and pawns still depend on who spent the walls', () => {
  expect(key('classic', 'a1h', 'e8', 'h8v', 'e9')).not.toBe(
    key('classic', 'e2', 'a1h', 'e1', 'h8v')
  );
});

test('the same pawns with the opposite player to move are distinct', () => {
  const adjacent = ['e2', 'e8', 'e3', 'e7', 'e4', 'e6', 'e5'];
  const loop = ['e4', 'f5', 'd4', 'e5', 'd5', 'f5', 'd6', 'e5', 'e6'];
  expect(key('classic', ...adjacent, ...loop)).not.toBe(
    key('classic', ...adjacent)
  );
});

test('Hill history merges pawn detours only when the pawns return', () => {
  const out = ['e2', 'b5', 'e8', 'h5'];
  expect(key('hill', ...out, 'e1', 'a5', 'e9', 'i5')).toBe(key('hill'));
  expect(key('hill', ...out, 'e3', 'a5', 'e9', 'i5')).not.toBe(key('hill'));
});
