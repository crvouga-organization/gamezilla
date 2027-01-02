import { expect, test } from 'bun:test';
import {
  contentPlaceOf,
  contentSectionOf,
  contentTap,
  leaveContentStage,
  openContentSection,
} from '@product/game-puzzle-harness/content-journey-device';
import { Handles } from '@product/test-ids-shared/handles';
import { journeyScreensDriver } from './journey-screens-driver';

const DRAFT = 'content-draft-ffcf8f02-68a8-421c-a9b8-f92873bbaa61';

const PLAY = Handles.spaceMode('puzzle-library');
const BUILD = Handles.spaceMode('puzzle-build');

const SCREENS = {
  choices: [Handles.spaceModes, PLAY, BUILD],
  packs: ['content-library', 'content-play-packs', 'content-bundled-b1'],
  creations: [
    'content-library',
    'content-library-mine',
    'content-create-puzzle',
    DRAFT,
  ],
  board: [
    'content-author',
    'content-author-stage',
    'content-pack-order',
    'content-open-publish',
    'content-draft-save-status',
  ],
  publish: [
    'content-author',
    'content-author-publish',
    'content-validate',
    'content-draft-save-status',
  ],
} as const;

const LEADS = {
  [`choices:${PLAY}`]: 'packs',
  [`choices:${BUILD}`]: 'creations',
  'packs:nav-back': 'choices',
  'creations:nav-back': 'choices',
  [`creations:${DRAFT}`]: 'board',
  'board:content-open-publish': 'publish',
  'board:nav-back': 'creations',
  'publish:nav-back': 'board',
  'board:content-pack-order': 'board',
};

// regression: numberlink-draft-hidden-library-tab
test('opens Build puzzles from the game choices before the draft listed there', async () => {
  const device = journeyScreensDriver({
    start: 'choices',
    screens: SCREENS,
    leads: LEADS,
  });
  await contentTap({ ui: device.ui, timeoutMs: 100 }, DRAFT);
  expect(device.taps).toEqual([BUILD, DRAFT]);
  expect(device.screen()).toBe('board');
});

test('past puzzles are reached through the history of the chosen game', async () => {
  const history = Handles.spaceMode('history');
  const puzzles = Handles.gameChoice('puzzle-history');
  const device = journeyScreensDriver({
    start: 'modes',
    screens: {
      modes: [Handles.spaceModes, history],
      games: ['game-history-home', puzzles],
      puzzles: ['content-library', 'content-library-history'],
    },
    leads: {
      [`modes:${history}`]: 'games',
      [`games:${puzzles}`]: 'puzzles',
    },
  });
  const chosen: string[] = [];
  await openContentSection(
    { ui: device.ui, timeoutMs: 100 },
    'history',
    async () => {
      chosen.push(device.screen());
    }
  );
  expect(chosen).toEqual(['games']);
  expect(device.taps).toEqual([history, puzzles]);
});

test('from Puzzle Packs, the journey goes Back to the choices before opening Build', async () => {
  const device = journeyScreensDriver({
    start: 'packs',
    screens: SCREENS,
    leads: LEADS,
  });
  await contentTap({ ui: device.ui, timeoutMs: 100 }, DRAFT);
  expect(device.taps).toEqual(['nav-back', BUILD, DRAFT]);
});

test('a builder control on another screen is reached by Back to the board, and leaving returns to Build', async () => {
  const device = journeyScreensDriver({
    start: 'publish',
    screens: SCREENS,
    leads: LEADS,
  });
  await contentTap({ ui: device.ui, timeoutMs: 100 }, 'content-pack-order');
  expect(device.taps).toEqual(['nav-back', 'content-pack-order']);
  await leaveContentStage({ ui: device.ui, timeoutMs: 100 });
  expect(device.taps.slice(2)).toEqual(['nav-back']);
  expect(device.screen()).toBe('creations');
});

test('leaving an attempt from progress waits for progress to hide instead of double-tapping Back into the builder', async () => {
  const device = journeyScreensDriver({
    start: 'progress',
    screens: {
      progress: [
        'content-attempt',
        'content-attempt-progress',
        'content-position-save-status',
      ],
      leavingProgress: [
        'content-attempt',
        'content-attempt-progress',
        'content-position-save-status',
      ],
      attempt: [
        'content-attempt',
        'content-open-progress',
        'content-position-save-status',
      ],
      builder: ['content-author', 'content-author-stage'],
    },
    leads: {
      'progress:nav-back': 'leavingProgress',
      'leavingProgress:nav-back': 'builder',
      'attempt:nav-back': 'builder',
    },
    arrives: {
      leavingProgress: 'attempt',
    },
  });
  await leaveContentStage({ ui: device.ui, timeoutMs: 100 });
  expect(device.taps).toEqual(['nav-back', 'nav-back']);
  expect(device.screen()).toBe('builder');
});

test('leaving a solved attempt dismisses the result dialog even when progress controls stay visible behind its scrim', async () => {
  const device = journeyScreensDriver({
    start: 'solved',
    screens: {
      solved: [
        'content-attempt',
        'content-open-progress',
        'content-position-save-status',
        'game-result-close',
      ],
      attempt: [
        'content-attempt',
        'content-open-progress',
        'content-position-save-status',
      ],
      builder: ['content-author', 'content-author-stage'],
    },
    leads: {
      'solved:game-result-close': 'attempt',
      'attempt:nav-back': 'builder',
    },
  });
  await leaveContentStage({ ui: device.ui, timeoutMs: 100 });
  expect(device.taps).toEqual(['game-result-close', 'nav-back']);
  expect(device.screen()).toBe('builder');
});

function delayedResultDialogDriver() {
  const device = journeyScreensDriver({
    start: 'attempt',
    screens: {
      attempt: [
        'content-attempt',
        'content-open-progress',
        'content-position-save-status',
      ],
    },
    leads: {},
  });
  const baseGet = device.ui.get.bind(device.ui);
  let blockedOnce = false;
  let dialogOpen = false;
  const ui: typeof device.ui = {
    ...device.ui,
    get: (id) => {
      const node = baseGet(id);
      if (id === 'game-result-close') {
        return {
          ...node,
          isVisible: async () => dialogOpen,
          tap: async () => {
            dialogOpen = false;
            device.taps.push('game-result-close');
          },
          expect: { ...node.expect, hidden: async () => undefined },
        };
      }
      if (id === 'nav-back') {
        return {
          ...node,
          tap: async () => {
            if (!blockedOnce) {
              blockedOnce = true;
              dialogOpen = true;
              throw new Error(
                'timeout waiting for nav-back: centre hits ModalScrim < GameResultDialog'
              );
            }
            if (dialogOpen) throw new Error('GameResultDialog still open');
            device.taps.push('nav-back');
          },
        };
      }
      return id === 'content-attempt'
        ? { ...node, wait: async () => undefined }
        : node;
    },
  };
  return { ui, taps: device.taps };
}

test('leaving a solved attempt dismisses a delayed result dialog that covers Back during the tap', async () => {
  const device = delayedResultDialogDriver();
  await leaveContentStage({ ui: device.ui, timeoutMs: 100 });
  expect(device.taps).toEqual(['game-result-close', 'nav-back']);
});

test('each control is held by one small screen or section; shell and home controls by none', () => {
  const held = (id: string) => contentPlaceOf(id);
  const section = (id: string) => contentSectionOf(id);
  expect(section('content-published-r1')).toBe('play');
  expect(section('content-more-published')).toBe('play');
  expect(section('content-bundled-b1')).toBe('play');
  expect(section('content-draft-d1')).toBe('build');
  expect(section('content-create-pack')).toBe('build');
  expect(section('content-attempt-a1')).toBe('history');
  expect(section('content-draft-save-status')).toBeNull();
  expect(held('content-title')).toBe('details');
  expect(held('content-pack-item-p1')).toBe('board');
  expect(held('content-undo-draft-edit')).toBe('board');
  expect(held('content-preview-puzzle-p1')).toBe('preview');
  expect(held('content-validate')).toBe('publish');
  expect(held('content-start-playtest')).toBe('publish');
  expect(held('content-use-copy-c1')).toBe('copies');
  expect(held('content-attempt-complete')).toBe('progress');
  expect(held('content-next-puzzle')).toBe('progress');
  expect(held('content-position-p1')).toBe('progress');
  for (const everywhere of [
    'content-draft-save-status',
    'content-position-save-status',
    'content-attempt-rules-changed',
    'content-withdraw-confirm',
    'content-author',
    'content-attempt',
    'content-preview',
    'content-restart',
    'content-pack-next',
    'content-pack-puzzle-r1',
    'content-published-r1',
    'content-draft-d1',
    'numberlink-board-cell-1',
  ])
    expect(held(everywhere)).toBeNull();
});
