import { plural, t } from '@lingui/core/macro';
import { deferredComponent } from '@platform/async-client/deferred-component';
import {
  boardOnly,
  fixedPlayers,
  type GameFrame,
  type GameOptionGroup,
  type GamePlayerName,
  standingsFromWinner,
} from '@platform/turn-game-shared/game-frame';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { quoridorPlayerName } from '@product/quoridor-board-client/position';
import {
  decodeQuoridor,
  quoridorMustPass,
} from '@product/quoridor-shared/quoridor';
import {
  type QuoridorMode,
  quoridorDefaultWalls,
  quoridorMaxWalls,
} from '@product/quoridor-shared/quoridor-config';
import { QUORIDOR_SIDES } from '@product/quoridor-shared/quoridor-rules';
import type { JSX } from '@solidjs/web';

export const DeferredQuoridorBoard = deferredComponent(
  () => import('./quoridor-board'),
  'QuoridorBoard'
);

const playerOf = (side: GameSide) => QUORIDOR_SIDES.indexOf(side);

function goalStatus(mode: QuoridorMode, turn: number, size: number): string {
  if (mode === 'hill') return t`Your turn. Reach the hill.`;
  const lastColumn = String.fromCharCode(96 + size);
  if (mode === 'four') {
    if (turn === 0) return t`Your turn. Reach row ${size}.`;
    if (turn === 1) return t`Your turn. Reach column ${lastColumn}.`;
    if (turn === 2) return t`Your turn. Reach row 1.`;
    return t`Your turn. Reach column a.`;
  }
  const row = turn === 0 ? String(size) : '1';
  return t`Your turn. Reach row ${row}.`;
}

function quoridorTurnStatus(
  position: string,
  viewer: GameSide | null,
  _committed: readonly GameSide[],
  nameOf: GamePlayerName
): string | null {
  const game = decodeQuoridor(position);
  if (game.winner !== null) return null;
  const yours = viewer !== null && playerOf(viewer) === game.turn;
  const side = QUORIDOR_SIDES[game.turn];
  const name =
    (side === undefined ? null : nameOf(side)) ??
    quoridorPlayerName(game, game.turn);
  if (quoridorMustPass(game))
    return yours
      ? t`No pawn move or wall is legal. Pass your turn.`
      : t`${name} must pass: no pawn move or wall is legal.`;
  if (!yours) return t`${name} to move.`;
  return goalStatus(game.mode, game.turn, game.size);
}

function quoridorOptions(mode: QuoridorMode): readonly GameOptionGroup[] {
  return [
    {
      kind: 'choice',
      id: 'size',
      label: () => t`Board size`,
      default: '9',
      options: [
        { value: '9', label: () => t`9×9 Standard` },
        { value: '7', label: () => t`7×7 Quick` },
        { value: '5', label: () => t`5×5 Mini` },
      ],
      read: (position) => String(decodeQuoridor(position).size),
      encode: (value) => `size:${value}`,
    },
    {
      kind: 'count',
      id: 'walls',
      label: () => t`Walls each`,
      min: 0,
      max: quoridorMaxWalls(mode),
      default: quoridorDefaultWalls(mode),
      read: (position) => decodeQuoridor(position).startingWalls,
      encode: (value) => `walls:${value}`,
    },
  ];
}

function quoridorTarget(position: string): string {
  const game = decodeQuoridor(position);
  const board = `${game.size}×${game.size}`;
  const walls = plural(game.startingWalls, {
    one: '# wall each',
    other: '# walls each',
  });
  if (game.mode === 'hill') return t`${board} · ${walls} · Reach the hill`;
  if (game.mode === 'four')
    return t`${board} · ${walls} · Reach the opposite edge`;
  return t`${board} · ${walls} · Reach the opposite row`;
}

function resolveMode(mode: QuoridorMode | boolean): QuoridorMode {
  if (typeof mode === 'boolean') return mode ? 'hill' : 'classic';
  return mode;
}

export function quoridorFrame(
  modeOrHill: QuoridorMode | boolean
): GameFrame<JSX.Element> {
  const mode = resolveMode(modeOrHill);
  const fourPlayer = mode !== 'classic';
  const sides = fourPlayer ? QUORIDOR_SIDES : QUORIDOR_SIDES.slice(0, 2);
  return {
    drawOffers: true,
    playfield: 'board-and-reserves',
    players: fixedPlayers(fourPlayer ? 4 : 2),
    presets: [
      { id: 'standard', label: () => t`Standard · 9×9` },
      {
        id: 'quick',
        label: () => t`Quick · 7×7`,
        option: { group: 'size', value: '7' },
      },
      {
        id: 'mini',
        label: () => t`Mini · 5×5`,
        option: { group: 'size', value: '5' },
      },
    ],
    options: quoridorOptions(mode),
    target: quoridorTarget,
    seats: {
      stat: (position, side) => ({
        label: t`Walls`,
        value: String(decodeQuoridor(position).remaining[playerOf(side)] ?? 0),
      }),
      facts: () => [],
      out: () => false,
    },
    createBoard: boardOnly(DeferredQuoridorBoard),
    turnStatus: quoridorTurnStatus,
    result: (_position, winner) => ({
      scoreLabel: null,
      standings: standingsFromWinner(winner, sides),
    }),
  };
}
