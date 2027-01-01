import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import {
  defineGameClient,
  type GameClientPresentation,
} from '@product/game-menu-client/game-client';
import type { QuoridorMode } from '@product/quoridor-shared/quoridor-config';
import { quoridorCues } from '@product/quoridor-shared/quoridor-cues';
import {
  quoridorFourGameShared,
  quoridorGameShared,
  quoridorHillGameShared,
} from '@product/quoridor-shared/quoridor-game';
import { quoridorCompanionTip } from './quoridor-companion';
import { DeferredQuoridorBoard, quoridorFrame } from './quoridor-frame';
import { quoridorLesson } from './quoridor-lesson';
import { quoridorSettings } from './quoridor-preferences';
import { quoridorCompanion } from './quoridor-review';
import { QuoridorStudy } from './quoridor-trials';

function sideLabel(side: GameSide, fourPlayer: boolean): string {
  if (side === 'white') return t`South red circle`;
  if (side === 'black')
    return fourPlayer ? t`West gold diamond` : t`North gold diamond`;
  return side === 'red' ? t`North green triangle` : t`East black square`;
}

function modeName(mode: QuoridorMode): string {
  if (mode === 'hill') return t`Quoridor: King of the Hill`;
  if (mode === 'four') return t`Four-Player Quoridor`;
  return t`Classic Quoridor`;
}

function presentation(mode: QuoridorMode): GameClientPresentation {
  const fourPlayer = mode !== 'classic';
  return {
    historyPositionKey: quoridorGameShared.capabilities.history.positionKey,
    canFlip: false,
    Study: (props) => (
      <QuoridorStudy
        position={props.position}
        exercises={props.exercises}
        onExit={props.onExit}
        mode={mode}
      />
    ),
    companionTip: quoridorCompanionTip,
    companion: () => Promise.resolve(quoridorCompanion),
    cues: quoridorCues,
    name: () => modeName(mode),
    ruleReminder: () =>
      mode === 'hill'
        ? t`Every player needs a path to the hill, even after a wall goes up.`
        : t`Walls can lengthen a route, but every player needs a path across.`,
    goal: () =>
      mode === 'hill'
        ? t`Reach the central hill first. Walls slow the others down.`
        : mode === 'four'
          ? t`Reach the edge opposite your start first. Walls slow the others down.`
          : t`Reach the opposite home row first. Walls slow the others down.`,
    Board: DeferredQuoridorBoard,
    sideLabel: (side) => sideLabel(side, fourPlayer),
    frame: quoridorFrame(mode),
    endingDescription: (reason) =>
      reason === 'hill reached'
        ? t`The central hill was reached.`
        : reason === 'opposite edge reached'
          ? t`The opposite home edge was reached.`
          : reason === 'opposite row reached'
            ? t`The opposite home row was reached.`
            : undefined,
    timeoutDrawDescription: (side) => {
      const name = sideLabel(side, fourPlayer);
      return t`${name} ran out of time. Game drawn.`;
    },
    endingLabel: (reason) =>
      reason === 'hill reached'
        ? t`hill reached`
        : reason === 'opposite edge reached'
          ? t`opposite edge reached`
          : t`opposite row reached`,
  };
}

export const quoridorGameClient = defineGameClient({
  shared: quoridorGameShared,
  title: 'Classic Quoridor',
  mode: { game: 'Quoridor', name: 'Classic', emblem: 'duel' },
  caption: 'Two players. Reach the opposite home row.',
  subtitle: () => (
    <Trans>Race your pawn across the board. Shape the path with walls.</Trans>
  ),
  loadBoardAssets: DeferredQuoridorBoard.preload,
  lesson: quoridorLesson('classic'),
  presentation: presentation('classic'),
  settings: quoridorSettings,
});

export const quoridorFourGameClient = defineGameClient({
  shared: quoridorFourGameShared,
  title: 'Four-Player Quoridor',
  mode: { game: 'Quoridor', name: 'Four-Player', emblem: 'four-way' },
  caption: 'Four players. Reach the opposite home edge.',
  subtitle: () => (
    <Trans>Four pawns race to their opposite edges with five walls each.</Trans>
  ),
  loadBoardAssets: DeferredQuoridorBoard.preload,
  lesson: quoridorLesson('four'),
  presentation: presentation('four'),
  settings: quoridorSettings,
});

export const quoridorHillGameClient = defineGameClient({
  shared: quoridorHillGameShared,
  title: 'Quoridor: King of the Hill',
  mode: { game: 'Quoridor', name: 'King of the Hill', emblem: 'hill' },
  caption: 'Four players. First to the center hill (e5) wins.',
  subtitle: () => (
    <Trans>Move your pawn to the center hill (e5) first to win.</Trans>
  ),
  loadBoardAssets: DeferredQuoridorBoard.preload,
  lesson: quoridorLesson('hill'),
  presentation: presentation('hill'),
  settings: quoridorSettings,
});
