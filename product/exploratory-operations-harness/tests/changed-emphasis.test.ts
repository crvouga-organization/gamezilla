import { expect, test } from 'bun:test';
import { emphasisFor } from '../src/changed-emphasis';

test('targets whose packages changed get more time', () => {
  const targets = [
    { id: 'services/room', sources: ['platform/room-client'] },
    { id: 'games/pong', sources: ['product/pong-shared'] },
  ];
  expect(
    emphasisFor(targets, ['product/pong-shared/src/pong.ts', 'docs/AGENT.md'])
  ).toEqual({ 'games/pong': 3 });
  expect(emphasisFor(targets, [])).toEqual({});
});

test('a target may name single files, and only those count', () => {
  const targets = [
    { id: 'games/queue', sources: ['product/pong-shared/src/queue.ts'] },
  ];
  const changed = (path: string) =>
    Object.keys(emphasisFor(targets, [path])).length;
  expect(changed('product/pong-shared/src/queue.ts')).toBe(1);
  expect(changed('product/pong-shared/src/queue.tsx')).toBe(0);
  expect(changed('product/pong-shared/src/pong.ts')).toBe(0);
});
