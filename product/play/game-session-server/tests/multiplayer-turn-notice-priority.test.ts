import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { sendTurnNotice } from '@product/game-session-server/multiplayer-turn-notice';
import { TIME_CRITICAL_PRIORITY } from '@product/notifications-shared/notifications-sections';
import type { PublishNotificationInput } from '@product/notifications-shared/publish-types';

import { DAILY_GAME_ROW } from './match-room-fixture';

async function published(
  kind: 'turn' | 'reminder'
): Promise<PublishNotificationInput> {
  const sent: PublishNotificationInput[] = [];
  await sendTurnNotice(
    {
      tx: {
        query: () => Promise.resolve([]),
        run: () => Promise.resolve({ changes: 0, lastInsertRowid: 0 }),
      },
      notifications: {
        send: (input) => {
          sent.push(input);
          return Promise.resolve();
        },
      },
      game: {
        ...DAILY_GAME_ROW,
        outcome: 'ongoing',
        turn: 'sam',
        white_id: 'sam',
        black_id: 'avery',
      },
      gameType: 'a-turn-game',
      person: { userId: 'sam', opponentId: 'avery', turn: true, result: null },
      opponent: { userId: 'avery', username: 'avery', avatarConfig: null },
    },
    kind
  );
  expect(sent).toHaveLength(1);
  return present(sent[0], 'the published turn notice');
}

// regression: inbox-low-on-time-turn-ranks-late
test('a turn reminder outranks a plain turn notice', async () => {
  const reminder = await published('reminder');
  const turn = await published('turn');
  expect(reminder.priority).toBe(TIME_CRITICAL_PRIORITY);
  expect(turn.priority ?? 0).toBeLessThan(TIME_CRITICAL_PRIORITY);
  expect(turn.priority ?? 0).toBeGreaterThan(0);
});
