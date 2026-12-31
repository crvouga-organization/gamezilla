import { present } from '@platform/assert-shared/present';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { titleText } from '@product/game-puzzle-harness/title-text';
import type { SokobanDirection } from '@product/sokoban-shared/sokoban-types';
import {
  completeOnScreen,
  moveOnScreen,
  restartOnScreen,
  travelOnScreen,
} from './play-controls';
import {
  arrangePublishedPack,
  createSokobanDraft,
  PLAIN_BOARD,
  playtestByMutation,
  startAttemptByMutation,
} from './sokoban-fixtures';
import { type LayoutTable, layoutDefinition } from './sokoban-layout';
import {
  activeOpenProgress,
  deviceLibrary,
  openAttemptOnScreen,
  playView,
  screensOf,
} from './sokoban-screen';
import type { SokobanHarness } from './sokoban-system';

export const playOwnSokobanBoard = defineAction<
  SokobanHarness,
  [string, LayoutTable]
>({
  name: 'playOwnSokobanBoard',
  weight: (s) =>
    s.builders.size === 0 && screensOf(s, 'bob:phone').play === null ? 6 : 0,
  sample: () => (rng) => [
    'bob:phone',
    [
      ['', 'A', 'B', 'C', 'D', 'E'],
      rng.next() < 0.5
        ? ['1', 'worker', 'floor', 'floor', 'crate', 'goal']
        : ['1', 'goal', 'crate', 'floor', 'worker', 'floor'],
    ],
  ],
  act: async (s: SokobanHarness, clientId: string, table: LayoutTable) => {
    const draft = await createSokobanDraft(s, clientId, {
      title: 'Practice',
      definition: layoutDefinition(table),
    });
    const attemptId = await playtestByMutation(s, clientId, draft, []);
    await openAttemptOnScreen(s, clientId, attemptId);
  },
});

export const playSokobanPackPuzzle = defineAction({
  pool: false,
  name: 'playSokobanPackPuzzle',
  act: async (
    s: SokobanHarness,
    args: {
      readonly title: string;
      readonly pack: string;
      readonly titles: string;
      readonly table: LayoutTable;
    }
  ) => {
    const puzzles = args.titles.split(', ').map((title) => ({
      title,
      definition:
        title === args.title ? layoutDefinition(args.table) : PLAIN_BOARD,
    }));
    const packRevisionId = await arrangePublishedPack(s, {
      title: args.pack,
      puzzles,
    });
    const library = await deviceLibrary(s, 'alice:phone');
    const revisionId = library.revisions.find(
      (edition) =>
        edition.kind === 'puzzle' &&
        titleText(edition.title) === titleText(args.title)
    )?.id;
    if (revisionId === undefined) throw new Error(`No edition ${args.title}`);
    const attemptId = await startAttemptByMutation(s, 'bob:phone', {
      revisionId,
      packRevisionId,
    });
    await openAttemptOnScreen(s, 'bob:phone', attemptId);
  },
});

export const moveSokobanWorker = defineAction<
  SokobanHarness,
  [string, SokobanDirection]
>({
  name: 'moveSokobanWorker',
  weight: (s) => (screensOf(s, 'bob:phone').play === null ? 0 : 6),
  sample: () => (rng) => ['bob:phone', rng.next() < 0.5 ? 'right' : 'left'],
  act: (s: SokobanHarness, clientId: string, direction: SokobanDirection) =>
    moveOnScreen(s, clientId, direction),
});
export const undoSokobanMove = defineAction<SokobanHarness, [string]>({
  name: 'undoSokobanMove',
  weight: (s) => (screensOf(s, 'bob:phone').play === null ? 0 : 2),
  args: ['bob:phone'],
  act: (s: SokobanHarness, clientId: string) =>
    travelOnScreen(s, clientId, 'undo'),
});
export const redoSokobanMove = defineAction<SokobanHarness, [string]>({
  name: 'redoSokobanMove',
  weight: (s) => (screensOf(s, 'bob:phone').play === null ? 0 : 1),
  args: ['bob:phone'],
  act: (s: SokobanHarness, clientId: string) =>
    travelOnScreen(s, clientId, 'redo'),
});
export const restartSokobanPuzzle = defineAction<SokobanHarness, [string]>({
  name: 'restartSokobanPuzzle',
  weight: (s) => (screensOf(s, 'bob:phone').play === null ? 0 : 1),
  args: ['bob:phone'],
  act: restartOnScreen,
});
export const completeSokobanPuzzle = defineAction({
  pool: false,
  name: 'completeSokobanPuzzle',
  act: completeOnScreen,
});

export function shownPlay(s: SokobanHarness, clientId: string) {
  const view = playView(s, clientId);
  const counts = view.getByTestId('sokoban-counts');
  const progress = present(
    activeOpenProgress(view),
    'active content-open-progress control'
  );
  return {
    moves: Number(counts.getAttribute('data-moves')),
    pushes: Number(counts.getAttribute('data-pushes')),
    complete: progress.getAttribute('data-complete') === 'true',
  };
}

export function toldOnScreen(
  s: SokobanHarness,
  clientId: string
): string | null {
  return screensOf(s, clientId).told;
}

export const SOKOBAN_PLAY_ACTIONS = [
  playOwnSokobanBoard,
  playSokobanPackPuzzle,
  moveSokobanWorker,
  undoSokobanMove,
  redoSokobanMove,
  restartSokobanPuzzle,
  completeSokobanPuzzle,
] as const;
