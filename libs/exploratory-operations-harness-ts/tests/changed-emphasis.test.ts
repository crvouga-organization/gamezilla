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
