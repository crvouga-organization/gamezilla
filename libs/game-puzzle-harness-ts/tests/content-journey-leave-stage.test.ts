import { expect, test } from 'bun:test';
import {
  leaveContentStage,
  openContentSection,
} from '@libs/game-puzzle-harness-ts/content-journey-device';
import { journeyScreensDriver } from './journey-screens-driver';

const SCREENS = {
  attempt: ['content-attempt', 'content-open-progress'],
  tapped: ['content-attempt', 'content-open-progress'],
  confirm: ['content-attempt', 'game-back-confirm'],
  author: ['content-author', 'content-author-stage'],
  pack: ['content-author', 'content-author-stage', 'content-pack-order'],
  edition: ['content-edition'],
  editionTapped: ['content-edition'],
  playLibrary: ['content-library', 'content-play-packs'],
  playLibraryTapped: ['content-library', 'content-play-packs'],
  gameChoices: ['game-choice-puzzle-history'],
  historyLibrary: ['content-library', 'content-library-history'],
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

// regression: leave-stage-returned-before-a-deferred-back-left-the-publication
test('leaving a publication waits for the Back that runs a frame after the tap', async () => {
  const device = journeyScreensDriver({
    start: 'edition',
    screens: SCREENS,
    leads: { 'edition:nav-back': 'editionTapped' },
    arrives: { editionTapped: 'author' },
  });

  await leaveContentStage({ ui: device.ui, timeoutMs: 100 });

  expect(device.taps).toEqual(['nav-back']);
  expect(device.screen()).toBe('author');
});

test('leaving a pack puzzle returns when its parent pack shows under content-author', async () => {
  const device = journeyScreensDriver({
    start: 'author',
    screens: SCREENS,
    leads: { 'author:nav-back': 'pack' },
  });

  await leaveContentStage({ ui: device.ui, timeoutMs: 100 });

  expect(device.taps).toEqual(['nav-back']);
  expect(device.screen()).toBe('pack');
});

test('opening another content section waits for a deferred Back from the library', async () => {
  const device = journeyScreensDriver({
    start: 'playLibrary',
    screens: SCREENS,
    leads: {
      'playLibrary:nav-back': 'playLibraryTapped',
      'gameChoices:game-choice-puzzle-history': 'historyLibrary',
    },
    arrives: { playLibraryTapped: 'gameChoices' },
  });

  await openContentSection({ ui: device.ui, timeoutMs: 100 }, 'history');

  expect(device.taps).toEqual(['nav-back', 'game-choice-puzzle-history']);
  expect(device.screen()).toBe('historyLibrary');
});
