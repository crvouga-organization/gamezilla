import { defineGameClient } from '@libs/game-menu-client-ts/game-client';
import type { PuzzleContentFrame } from '@libs/game-puzzle-client-ts/puzzle-content-client';
import { defineCourse } from '@libs/how-to-play-client-ts/course';
import { initialSokobanDefinition } from '@libs/sokoban-shared-ts/sokoban-board-edits';
import { sokobanCues } from '@libs/sokoban-shared-ts/sokoban-cues';
import { sokobanGameShared } from '@libs/sokoban-shared-ts/sokoban-game';
import { t } from '@lingui/core/macro';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { preloadRoomPuzzles, useRoomPack } from './sokoban-room-puzzles';
import { sokobanSettings } from './sokoban-settings';

export const sokobanPuzzleFrame: PuzzleContentFrame = {
  stats: { moves: () => t`Moves`, pushes: () => t`Pushes` },
  turnStatus: () => null,
};

const SokobanEditor = deferredComponent(
  () => import('./sokoban-editor'),
  'SokobanEditor'
);
const SokobanPlayer = deferredComponent(
  () => import('./sokoban-player'),
  'SokobanPlayer'
);
const SokobanReview = deferredComponent(
  () => import('./sokoban-player'),
  'SokobanReview'
);
const SokobanPreview = deferredComponent(
  () => import('./sokoban-player'),
  'SokobanPreview'
);

export const sokobanGameClient = defineGameClient({
  shared: sokobanGameShared,
  title: 'Sokoban',
  caption: 'Push every crate onto a goal',
  subtitle: () => <Trans>Push every crate onto a goal, one at a time.</Trans>,
  lesson: defineCourse(
    [
      'line-up-the-push',
      'push-onto-the-goal',
      'walk-by-tapping',
      'push-around-a-corner',
      'free-a-stuck-crate',
      'push-two-crates',
      'plan-the-order',
    ],
    async () => (await import('./sokoban-lesson')).sokobanLesson
  ),
  quickActions: ['puzzle-packs'],
  settings: sokobanSettings,
  loadBoardAssets: () =>
    Promise.all([
      SokobanEditor.preload(),
      SokobanPlayer.preload(),
      SokobanReview.preload(),
      SokobanPreview.preload(),
      preloadRoomPuzzles(),
    ]),
  puzzleContent: {
    useRoomPack,
    cues: sokobanCues,
    Player: SokobanPlayer,
    Support: SokobanReview,
    Preview: SokobanPreview,
    frame: sokobanPuzzleFrame,
    authoring: {
      Editor: SokobanEditor,
      initialDefinition: initialSokobanDefinition,
      readable: (definition) =>
        sokobanGameShared.puzzleContent.rules.validateDefinition(definition)
          .valid,
    },
  },
});
