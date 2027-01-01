import { expect, test } from 'bun:test';
import {
  turnNoticeTitle,
  turnReminderTitle,
} from '@product/game-session-server/multiplayer-notice-text';

// regression: inbox-turn-reminder-urgency-twice
test('the saved reminder identifies the daily game without claiming time is still left', () => {
  expect(turnReminderTitle('@sam')).toBe(
    'Turn reminder for your daily game against @sam'
  );
  expect(turnNoticeTitle('@sam')).toBe(
    "It's your turn in your daily game against @sam"
  );
});
