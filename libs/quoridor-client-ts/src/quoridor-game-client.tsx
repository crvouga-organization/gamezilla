import {
  defineGameClient,
  type GameClientPresentation,
} from '@libs/game-menu-client-ts/game-client';
import { defineCourse } from '@libs/how-to-play-client-ts/course';
import {
  decodeQuoridor,
  type QuoridorMode,
} from '@libs/quoridor-shared-ts/quoridor';
import { quoridorCues } from '@libs/quoridor-shared-ts/quoridor-cues';
import {
  quoridorFourGameShared,
  quoridorGameShared,
  quoridorHillGameShared,
} from '@libs/quoridor-shared-ts/quoridor-game';
import { t } from '@lingui/core/macro';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { quoridorCompanionTip } from './quoridor-companion';
import { quoridorFrame } from './quoridor-frame';
import { quoridorSettings } from './quoridor-preferences';
import { QuoridorStudy } from './quoridor-trials';

const QuoridorBoard = deferredComponent(
  () => import('./quoridor-board'),
  'QuoridorBoard'
);

function course(mode: QuoridorMode) {
  return defineCourse(
    [
      'advance-your-pawn',
      'block-a-crossing',
      'reach-your-goal',
      'jump-an-opponent',
      'diagonal-sidestep',
      'place-a-vertical-wall',
      'route-detour',
      'route-defense',
      'route-race',
      'route-finish',
      'route-parity',
      ...(mode === 'hill' ? [] : ['route-trap']),
      'route-jump',
    ],
    async () => (await import('./quoridor-lesson')).quoridorLesson(mode)
  );
}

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

function historyPositionKey(position: string) {
  const game = decodeQuoridor(position);
  return JSON.stringify([
    game.mode,
    game.size,
    game.startingWalls,
    game.turn,
    game.pawns,
    game.remaining,
    [...game.walls].sort(),
    game.winner,
  ]);
}

function presentation(mode: QuoridorMode): GameClientPresentation {
  const fourPlayer = mode !== 'classic';
  return {
    historyPositionKey,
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
    companion: async () =>
      (await import('./quoridor-review')).quoridorCompanion,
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
    Board: QuoridorBoard,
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
  mode: { game: 'Quoridor', name: 'Classic' },
  caption: 'Two players. Reach the opposite home row.',
  subtitle: () => (
    <Trans>Race your pawn across the board. Shape the path with walls.</Trans>
  ),
  lesson: course('classic'),
  presentation: presentation('classic'),
  settings: quoridorSettings,
});

export const quoridorFourGameClient = defineGameClient({
  shared: quoridorFourGameShared,
  title: 'Four-Player Quoridor',
  mode: { game: 'Quoridor', name: 'Four-Player' },
  caption: 'Four players. Reach the opposite home edge.',
  subtitle: () => (
    <Trans>Four pawns race to their opposite edges with five walls each.</Trans>
  ),
  lesson: course('four'),
  presentation: presentation('four'),
  settings: quoridorSettings,
});

export const quoridorHillGameClient = defineGameClient({
  shared: quoridorHillGameShared,
  title: 'Quoridor: King of the Hill',
  mode: { game: 'Quoridor', name: 'King of the Hill' },
  caption: 'Four players. First to the center hill (e5) wins.',
  subtitle: () => (
    <Trans>Move your pawn to the center hill (e5) first to win.</Trans>
  ),
  lesson: course('hill'),
  presentation: presentation('hill'),
  settings: quoridorSettings,
});
