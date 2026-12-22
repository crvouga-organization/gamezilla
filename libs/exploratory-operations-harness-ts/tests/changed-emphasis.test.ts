import { expect, test } from 'bun:test';
import { emphasisFor } from '../src/changed-emphasis';

test('targets whose packages changed get more time', () => {
  const targets = [
    { id: 'services/room', sources: ['pkgs/room-root-client-ts'] },
    { id: 'games/pong', sources: ['libs/pong-shared-ts'] },
  ];
  expect(
    emphasisFor(targets, ['libs/pong-shared-ts/src/pong.ts', 'docs/AGENT.md'])
  ).toEqual({ 'games/pong': 3 });
  expect(emphasisFor(targets, [])).toEqual({});
});

test('a target may name single files, and only those count', () => {
  const targets = [
    { id: 'games/queue', sources: ['libs/pong-shared-ts/src/queue.ts'] },
  ];
  const changed = (path: string) =>
    Object.keys(emphasisFor(targets, [path])).length;
  expect(changed('libs/pong-shared-ts/src/queue.ts')).toBe(1);
  expect(changed('libs/pong-shared-ts/src/queue.tsx')).toBe(0);
  expect(changed('libs/pong-shared-ts/src/pong.ts')).toBe(0);
});
