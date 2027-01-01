import { t } from '@lingui/core/macro';
import { deferredComponent } from '@platform/async-client/deferred-component';
import { Trans } from '@platform/lingui-solid-client/macro';
import { defineGameClient } from '@product/game-menu-client/game-client';
import type { PuzzlePacksFrame } from '@product/game-puzzle-client/puzzle-packs-client';
import { initialSokobanDefinition } from '@product/sokoban-shared/sokoban-board-edits';
import { sokobanCues } from '@product/sokoban-shared/sokoban-cues';
import { decodeSokobanBoard } from '@product/sokoban-shared/sokoban-definition';
import { sokobanGameShared } from '@product/sokoban-shared/sokoban-game';
import { squareName } from '@product/sokoban-shared/sokoban-notation';
import type { SokobanHint } from '@product/sokoban-shared/sokoban-position';
import {
  sokobanHint,
  sokobanPuzzlePacks,
} from '@product/sokoban-shared/sokoban-puzzle-packs';
import { sokobanLesson } from './sokoban-lesson';
import { preloadRoomPuzzles, useRoomPack } from './sokoban-room-puzzles';
import { sokobanSettings } from './sokoban-settings';

function pushDirection({ from, to }: SokobanHint): string {
  if (from.x !== to.x) return to.x > from.x ? t`right` : t`left`;
  return to.y > from.y ? t`down` : t`up`;
}

function pushLesson(hint: SokobanHint): string {
  const from = squareName(hint.from);
  const to = squareName(hint.to);
  if (hint.walk === 0)
    return hint.onGoal
      ? t`The crate is on the goal at ${to}.`
      : t`Crate pushed to ${to}. You’re now at ${from}.`;
  const direction = pushDirection(hint);
  if (hint.walk === 1)
    return hint.onGoal
      ? t`Push ${direction} onto the goal at ${to}.`
      : t`You’re in position. Push ${direction} from ${from} to ${to}.`;
  const stand = squareName(hint.stand);
  return t`Move to ${stand}, then push ${direction} from ${from}.`;
}

export const sokobanPuzzleFrame: PuzzlePacksFrame = {
  explainHint: ({ definition, before, after, action }) => {
    const step = sokobanPuzzlePacks.rules.apply(definition, before, action);
    if (!step.accepted || step.state !== after) return null;
    const hint = sokobanHint(definition, before);
    return hint?.action === action ? pushLesson(hint) : null;
  },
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
  puzzlePacks: {
    useRoomPack,
    cues: sokobanCues,
    Player: SokobanPlayer,
    Support: SokobanReview,
    Preview: SokobanPreview,
    frame: sokobanPuzzleFrame,
    authoring: {
      Editor: SokobanEditor,
      initialDefinition: initialSokobanDefinition,
      editable: (definition) => decodeSokobanBoard(definition).valid,
      readable: (definition) =>
        sokobanGameShared.puzzlePacks.rules.validateDefinition(definition)
          .valid,
    },
  },
});
