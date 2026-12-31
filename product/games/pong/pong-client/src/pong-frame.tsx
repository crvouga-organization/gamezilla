import { t } from '@lingui/core/macro';
import { deferredComponent } from '@platform/async-client/deferred-component';
import {
  fixedPlayers,
  type GameFrame,
  type GameFrameBoardProps,
  type GameFrameBoardSession,
  standingsByScore,
  standingsFromWinner,
} from '@platform/turn-game-shared/game-frame';
import type { GameSimulationControls } from '@platform/turn-game-shared/game-presentation';
import {
  type GameSide,
  TWO_PLAYER_SIDES,
} from '@platform/turn-game-shared/game-rules';
import { CourtPreview } from '@product/game-board-ui-client/rally';
import { usePaddleGuidance } from '@product/game-board-ui-client/rally/instructions';
import {
  type PongArena,
  pongArenaGeometry,
} from '@product/pong-shared/pong-arena';
import { PONG_CONFIG } from '@product/pong-shared/pong-config';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import { readPosition } from './pong-position';
import { pongStatus } from './pong-status';
import { matchGoal } from './pong-variant';

export { readPosition };

const PongBoard = deferredComponent(() => import('./pong-board'), 'PongBoard');

const paddle = (side: GameSide) => (side === 'white' ? 'left' : 'right');

function points(position: string, side: GameSide): number {
  return readPosition(position)?.score[paddle(side)] ?? 0;
}

function target(position: string): number {
  return readPosition(position)?.targetScore ?? PONG_CONFIG.targetScore;
}

export function pongHeldLine(
  position: string,
  controls: GameSimulationControls | undefined
): string | null {
  if (controls === undefined || (!controls.stale && !controls.paused))
    return null;
  if (readPosition(position)?.phase === 'completed') return null;
  if (!controls.stale) return t`Paused while a player returns.`;
  return controls.sides.length > 1
    ? t`Reconnecting. The paddles move again when the game returns.`
    : t`Reconnecting. Your paddle moves again when the game returns.`;
}

export function pongBoardOf(
  View: (props: GameFrameBoardProps) => JSX.Element
): (props: GameFrameBoardProps) => GameFrameBoardSession<JSX.Element> {
  return (props) => {
    const advice = usePaddleGuidance(
      () =>
        (props.simulation?.sides.length ?? 0) > 1 &&
        readPosition(props.position)?.phase !== 'completed'
    );
    const line = createMemo(
      () => pongHeldLine(props.position, props.simulation) ?? advice()
    );
    return { Board: () => View(props), actions: () => [], line };
  };
}

function courtPreview(arena: PongArena) {
  return () => [
    <CourtPreview
      rules={PONG_CONFIG}
      obstacles={pongArenaGeometry(arena, PONG_CONFIG)}
    />,
  ];
}
export const pongFrame: GameFrame<JSX.Element> = {
  drawOffers: false,
  players: fixedPlayers(2),
  presets: [
    { id: 'classic', label: () => t`Classic` },
    {
      id: 'chill',
      label: () => t`Chill`,
      option: { group: 'pace', value: 'chill' },
    },
    {
      id: 'turbo',
      label: () => t`Turbo`,
      option: { group: 'pace', value: 'turbo' },
    },
  ],
  options: [
    {
      kind: 'count',
      id: 'points-to-win',
      label: () => t`Points to win`,
      min: 1,
      max: 99,
      default: PONG_CONFIG.targetScore,
      read: target,
      encode: String,
    },
    {
      kind: 'choice',
      id: 'arena',
      label: () => t`Court`,
      default: 'classic',
      options: [
        {
          value: 'classic',
          preview: courtPreview('classic'),
          label: () => t`Open`,
        },
        {
          value: 'bumpers',
          preview: courtPreview('bumpers'),
          label: () => t`Pinball`,
        },
        {
          value: 'portals',
          preview: courtPreview('portals'),
          label: () => t`Portals`,
        },
        {
          value: 'barriers',
          preview: courtPreview('barriers'),
          label: () => t`Moving walls`,
        },
        {
          value: 'vortex',
          preview: courtPreview('vortex'),
          label: () => t`Spin arena`,
        },
      ],
      read: (position) => readPosition(position)?.variant?.arena ?? 'classic',
      encode: (value) => `arena=${value}`,
    },
    {
      kind: 'choice',
      id: 'returns',
      label: () => t`Returns`,
      default: 'classic',
      options: [
        { value: 'classic', label: () => t`Classic` },
        { value: 'spin', label: () => t`Spin` },
        { value: 'hyper', label: () => t`Super spin` },
      ],
      read: (position) => {
        const variant = readPosition(position)?.variant;
        if (variant?.superSpin) return 'hyper';
        return variant?.spin ? 'spin' : 'classic';
      },
      encode: (value) => `returns=${value}`,
    },
    {
      kind: 'choice',
      id: 'scoring',
      label: () => t`Scoring`,
      default: 'classic',
      options: [
        { value: 'classic', label: () => t`Straight` },
        { value: 'deuce', label: () => t`Win by two` },
        { value: 'rally', label: () => t`Rally bonus` },
        { value: 'survival', label: () => t`Endless rally` },
      ],
      read: (position) => readPosition(position)?.variant?.scoring ?? 'classic',
      encode: (value) => `scoring=${value}`,
    },
    {
      kind: 'choice',
      id: 'pace',
      label: () => t`Speed`,
      default: 'classic',
      options: [
        { value: 'classic', label: () => t`Standard` },
        { value: 'chill', label: () => t`Chill` },
        { value: 'turbo', label: () => t`Turbo` },
      ],
      read: (position) => readPosition(position)?.variant?.pace ?? 'classic',
      encode: (value) => `pace=${value}`,
    },
    {
      kind: 'choice',
      id: 'paddle',
      label: () => t`Paddles`,
      default: 'classic',
      options: [
        { value: 'classic', label: () => t`Standard` },
        { value: 'large', label: () => t`Large` },
        { value: 'small', label: () => t`Pro` },
      ],
      read: (position) => readPosition(position)?.variant?.paddle ?? 'classic',
      encode: (value) => `paddle=${value}`,
    },
    {
      kind: 'choice',
      id: 'powers',
      label: () => t`Power-ups`,
      default: 'off',
      options: [
        { value: 'off', label: () => t`Off` },
        { value: 'standard', label: () => t`Standard` },
        { value: 'mayhem', label: () => t`Mayhem` },
      ],
      read: (position) =>
        readPosition(position)?.variant?.arcade?.frequency ?? 'off',
      encode: (value) => `powers=${value}`,
    },
    {
      kind: 'choice',
      id: 'acceleration',
      label: () => t`Acceleration`,
      default: 'normal',
      options: [
        { value: 'flat', label: () => t`Constant speed` },
        { value: 'normal', label: () => t`Standard` },
        { value: 'fast', label: () => t`Double` },
      ],
      read: (position) =>
        readPosition(position)?.variant?.acceleration ?? 'normal',
      encode: (value) => `acceleration=${value}`,
    },
    {
      kind: 'choice',
      id: 'training',
      label: () => t`Bot practice`,
      default: 'auto',
      options: [
        { value: 'auto', label: () => t`Use bot difficulty` },
        { value: 'casual', label: () => t`Casual` },
        { value: 'unbeatable', label: () => t`Unbeatable` },
      ],
      read: (position) => readPosition(position)?.variant?.training ?? 'auto',
      encode: (value) => `training=${value}`,
    },
  ],
  target: (position) => {
    const state = readPosition(position);
    return state ? matchGoal(state) : t`First to ${target(position)}`;
  },
  seats: {
    stat: (position, side) =>
      readPosition(position)?.variant?.scoring === 'survival'
        ? null
        : { label: t`Points`, value: String(points(position, side)) },
    facts: () => [],
    out: () => false,
  },
  createBoard: pongBoardOf(PongBoard),
  turnStatus: (position, viewer) => {
    const state = readPosition(position);
    if (state === null) return t`This game can't be shown on this device.`;
    if (state.phase === 'completed')
      return pongStatus(state, undefined).split('\n', 1)[0] ?? '';
    if (viewer === null) return t`Watching the rally.`;
    return viewer === 'white'
      ? t`You play the left paddle.`
      : t`You play the right paddle.`;
  },
  result: (position, winner) => {
    if (readPosition(position)?.variant?.scoring === 'survival')
      return {
        scoreLabel: null,
        standings: standingsFromWinner(winner, TWO_PLAYER_SIDES),
      };
    return {
      scoreLabel: t`Points`,
      standings: standingsByScore({
        winner,
        sides: TWO_PLAYER_SIDES,
        score: (side) => points(position, side),
        best: 'highest',
      }),
    };
  },
};
