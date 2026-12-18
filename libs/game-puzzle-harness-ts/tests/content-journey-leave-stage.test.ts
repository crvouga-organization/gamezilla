import { expect, test } from 'bun:test';
import { leaveContentStage } from '@libs/game-puzzle-harness-ts/content-journey-device';
import { journeyScreensDriver } from './journey-screens-driver';

const SCREENS = {
  attempt: ['content-attempt', 'content-open-progress'],
  tapped: ['content-attempt', 'content-open-progress'],
  confirm: ['content-attempt', 'game-back-confirm'],
  author: ['content-author', 'content-author-stage'],
} as const;

// regression: leave-stage-checked-for-exit-confirm-before-it-showed
test('leaving an attempt confirms the exit dialog that shows a frame after Back', async () => {
  const device = journeyScreensDriver({
    start: 'attempt',
    screens: SCREENS,
    leads: {
      'attempt:nav-back': 'tapped',
      'confirm:game-back-confirm': 'author',
    },
    arrives: { tapped: 'confirm' },
  });

  await leaveContentStage({ ui: device.ui, timeoutMs: 100 });

  expect(device.taps).toEqual(['nav-back', 'game-back-confirm']);
  expect(device.screen()).toBe('author');
});

test('leaving an attempt that asks nothing goes back once', async () => {
  const device = journeyScreensDriver({
    start: 'attempt',
    screens: SCREENS,
    leads: { 'attempt:nav-back': 'author' },
  });

  await leaveContentStage({ ui: device.ui, timeoutMs: 100 });

  expect(device.taps).toEqual(['nav-back']);
  expect(device.screen()).toBe('author');
});
