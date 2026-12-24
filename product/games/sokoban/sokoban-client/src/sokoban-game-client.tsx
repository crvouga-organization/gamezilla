import { defineGameClient } from '@product/game-menu-client/game-client';
import type { PuzzleContentFrame } from '@product/game-puzzle-client/puzzle-content-client';
import { initialSokobanDefinition } from '@product/sokoban-shared/sokoban-board-edits';
import { sokobanCues } from '@product/sokoban-shared/sokoban-cues';
import { sokobanGameShared } from '@product/sokoban-shared/sokoban-game';
import { t } from '@lingui/core/macro';
import { deferredComponent } from '@platform/async-client/deferred-component';
import { Trans } from '@platform/lingui-solid-client/macro';
import { sokobanLesson } from './sokoban-lesson';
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
  lesson: sokobanLesson,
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
