import { expect, test } from 'bun:test';
import {
  leaveContentStage,
  showContentHome,
} from '@libs/game-puzzle-harness-ts/content-journey-device';
import { journeyScreensDriver } from './journey-screens-driver';

const SCREENS = {
  attempt: ['content-attempt', 'content-open-progress'],
  tapped: ['content-attempt', 'content-open-progress'],
  confirm: ['content-attempt', 'game-back-confirm'],
  author: ['content-author', 'content-author-stage'],
  packPuzzleTapped: ['content-author', 'content-author-stage'],
  pack: ['content-author', 'content-author-stage', 'content-pack-order'],
  details: [
    'content-author',
    'content-author-details',
    'content-draft-save-status',
  ],
  detailsTapped: [
    'content-author',
    'content-author-details',
    'content-draft-save-status',
  ],
  packPuzzlePreview: [
    'content-author',
    'content-author-preview',
    'content-draft-save-status',
  ],
  packPuzzlePreviewTapped: [
    'content-author',
    'content-author-preview',
    'content-draft-save-status',
  ],
  packPreview: [
    'content-author',
    'content-author-preview',
    'content-step-done',
    'content-draft-save-status',
  ],
  packPreviewTapped: [
    'content-author',
    'content-author-preview',
    'content-step-done',
    'content-draft-save-status',
  ],
  edition: ['content-edition'],
  editionTapped: ['content-edition'],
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

// regression: leave-pack-puzzle-waited-for-author-root-to-hide
test('leaving a pack puzzle finishes when the parent pack order arrives on the same author root', async () => {
  const device = journeyScreensDriver({
    start: 'author',
    screens: SCREENS,
    leads: { 'author:nav-back': 'packPuzzleTapped' },
    arrives: { packPuzzleTapped: 'pack' },
  });

  await leaveContentStage({ ui: device.ui, timeoutMs: 100 });

  expect(device.taps).toEqual(['nav-back']);
  expect(device.screen()).toBe('pack');
});

// regression: content-journey-hub-double-tapped-deferred-back
test('returning to the author stage waits for deferred Back from subpages and pack puzzle preview', async () => {
  const details = journeyScreensDriver({
    start: 'details',
    screens: SCREENS,
    leads: { 'details:nav-back': 'detailsTapped' },
    arrives: { detailsTapped: 'author' },
  });

  await showContentHome({ ui: details.ui, timeoutMs: 100 });

  expect(details.taps).toEqual(['nav-back']);
  expect(details.screen()).toBe('author');

  const preview = journeyScreensDriver({
    start: 'packPuzzlePreview',
    screens: SCREENS,
    leads: {
      'packPuzzlePreview:nav-back': 'packPuzzlePreviewTapped',
      'packPreview:nav-back': 'packPreviewTapped',
    },
    arrives: {
      packPuzzlePreviewTapped: 'packPreview',
      packPreviewTapped: 'pack',
    },
  });

  await showContentHome({ ui: preview.ui, timeoutMs: 100 });

  expect(preview.taps).toEqual(['nav-back', 'nav-back']);
  expect(preview.screen()).toBe('pack');
});
