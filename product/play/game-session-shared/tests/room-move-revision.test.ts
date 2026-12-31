import { expect, test } from 'bun:test';
import { isStaleRoomRevision } from '@product/game-session-shared/room-move-revision';

test('a room move carrying a stale revision is refused as a changed board', () => {
  expect(isStaleRoomRevision(2, 0)).toBe(true);
  expect(isStaleRoomRevision(2, 1)).toBe(true);
  expect(isStaleRoomRevision(2, 2)).toBe(false);
});
