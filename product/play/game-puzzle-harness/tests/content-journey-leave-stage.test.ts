import { expect, test } from 'bun:test';
import {
  leaveContentStage,
  openContentPlace,
  openContentSection,
} from '@product/game-puzzle-harness/content-journey-device';
import { Handles } from '@product/test-ids-shared/handles';
import { journeyScreensDriver } from './journey-screens-driver';

const BUILD = Handles.spaceMode('puzzle-build');

const SCREENS = {
  attempt: ['content-attempt', 'content-open-progress'],
  tapped: ['content-attempt', 'content-open-progress'],
  confirm: ['content-attempt', 'game-back-confirm'],
  author: ['content-author', 'content-author-stage'],
  packPuzzleTapped: ['content-author', 'content-author-stage'],
  pack: ['content-author', 'content-author-stage', 'content-pack-order'],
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

const DEFERRED_BUILDER_SCREENS = {
  library: ['content-library', 'content-library-mine'],
  play: ['content-library', 'content-play-packs'],
  playTapped: ['content-library', 'content-play-packs'],
  choices: [Handles.spaceModes, BUILD],
  board: [
    'content-author',
    'content-author-stage',
    'content-open-publish',
    'content-draft-save-status',
  ],
  preview: [
    'content-author',
    'content-author-preview',
    'content-step-done',
    'content-draft-save-status',
  ],
  previewTapped: [
    'content-author',
    'content-author-preview',
    'content-step-done',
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
  publish: [
    'content-author',
    'content-author-publish',
    'content-draft-save-status',
  ],
} as const;

// regression: content-journey-tapped-back-before-deferred-back-landed
test('returning from a builder sub-screen waits for a deferred Back instead of exiting the builder', async () => {
  const device = journeyScreensDriver({
    start: 'preview',
    screens: DEFERRED_BUILDER_SCREENS,
    leads: {
      'preview:nav-back': 'previewTapped',
      'board:nav-back': 'library',
      'board:content-open-publish': 'publish',
    },
    arrives: { previewTapped: 'board' },
    textArrives: { 'previewTapped:content-draft-save-status': 'board' },
  });

  await openContentPlace({ ui: device.ui, timeoutMs: 100 }, 'publish');

  expect(device.taps).toEqual(['nav-back', 'content-open-publish']);
  expect(device.screen()).toBe('publish');
});

// regression: content-journey-tapped-back-before-deferred-back-landed
test('returning from a nested pack puzzle preview waits for each deferred Back step', async () => {
  const device = journeyScreensDriver({
    start: 'packPuzzlePreview',
    screens: DEFERRED_BUILDER_SCREENS,
    leads: {
      'packPuzzlePreview:nav-back': 'packPuzzlePreviewTapped',
      'packPuzzlePreviewTapped:nav-back': 'packPuzzlePreviewTapped',
      'preview:nav-back': 'previewTapped',
      'previewTapped:nav-back': 'previewTapped',
      'board:content-open-publish': 'publish',
    },
    arrives: {
      packPuzzlePreviewTapped: 'preview',
      previewTapped: 'board',
    },
  });

  await openContentPlace({ ui: device.ui, timeoutMs: 100 }, 'publish');

  expect(device.taps).toEqual(['nav-back', 'nav-back', 'content-open-publish']);
  expect(device.screen()).toBe('publish');
});

// regression: content-journey-tapped-back-before-deferred-back-landed
test('switching library sections waits for a deferred Back to leave the current section', async () => {
  const device = journeyScreensDriver({
    start: 'play',
    screens: DEFERRED_BUILDER_SCREENS,
    leads: {
      'play:nav-back': 'playTapped',
      'playTapped:nav-back': 'playTapped',
      [`choices:${BUILD}`]: 'library',
    },
    arrives: { playTapped: 'choices' },
  });

  await openContentSection({ ui: device.ui, timeoutMs: 100 }, 'build');

  expect(device.taps).toEqual(['nav-back', BUILD]);
  expect(device.screen()).toBe('library');
});
