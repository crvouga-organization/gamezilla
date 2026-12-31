import { expect, test } from 'bun:test';
import { unreadTurnOnScreen } from '@product/notifications-client/visible-turn';
import type { Notification } from '@product/notifications-shared/notification';

const item: Notification = {
  id: 'game-session:multiplayer-turn:one:bob',
  sourceNamespace: 'game-session',
  sourceType: 'multiplayer-turn',
  sourceId: 'one',
  category: 'action_required',
  title: 'Your turn',
  createdAt: '2026-12-30T00:00:00.000Z',
  priority: 10,
  actions: [],
  payload: { revision: 3 },
  isActive: true,
  isUnread: true,
  isArchived: false,
  isDismissed: false,
};

test('only acknowledge the unread turn shown on the current board', () => {
  const board = { gameId: 'one', revision: 3 };
  expect(unreadTurnOnScreen(board, [])).toBeUndefined();
  expect(unreadTurnOnScreen(board, [item])).toBe(item);
  for (const change of [
    { sourceId: 'two' },
    { payload: { revision: 5 } },
    { isUnread: false },
    { pushMuted: true },
    { payload: { revision: 3, reminder: true } },
  ])
    expect(unreadTurnOnScreen(board, [{ ...item, ...change }])).toBeUndefined();
});
