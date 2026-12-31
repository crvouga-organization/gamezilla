import { t } from '@lingui/core/macro';
import type { GameFrameSeat } from '@platform/turn-game-shared/game-frame';
import {
  type GameSide,
  requireTwoPlayerSide,
} from '@platform/turn-game-shared/game-rules';
import type { ShipId } from '@product/battleship-shared/battleship-board';
import type { Orientation } from '@product/battleship-shared/battleship-grid';
import type { Shot } from '@product/battleship-shared/battleship-position';
import type { Power } from '@product/battleship-shared/battleship-rounds';
import { otherSide } from '@product/battleship-shared/shot-codec';
import type { PlacementRefusal } from './battleship-draft';

export function shipName(ship: ShipId): string {
  const names: Readonly<Record<ShipId, string>> = {
    carrier: t`Carrier`,
    battleship: t`Battleship`,
    cruiser: t`Cruiser`,
    submarine: t`Submarine`,
    destroyer: t`Destroyer`,
    escort: t`Escort`,
    frigate: t`Frigate`,
    patrol: t`Patrol boat`,
    scout: t`Scout`,
    cutter: t`Cutter`,
    launch: t`Launch`,
  };
  return names[ship];
}
export function powerName(power: Power): string {
  return {
    row: t`Row`,
    column: t`Column`,
    pulse: t`Pulse`,
    radar: t`Radar 3×3`,
  }[power];
}
export function sideName(side: GameSide): string {
  return side === 'white' ? t`Blue fleet` : t`Red fleet`;
}
export function orientationName(orientation: Orientation): string {
  return orientation === 'h' ? t`across` : t`down`;
}
export function refusalText(ship: ShipId, refusal: PlacementRefusal): string {
  const name = shipName(ship);
  if (refusal.kind === 'off-board')
    return t`The ${name} does not fit there: it would run off the board.`;
  const other = shipName(refusal.other);
  if (refusal.kind === 'touching')
    return t`Leave one cell of water between the ${name} and the ${other}, including diagonals.`;
  return t`The ${name} cannot go there: it would overlap the ${other}.`;
}
export function shotSentence(shot: Shot, shooter: string | null): string {
  const cell = shot.cell.toUpperCase();
  const ship = shot.ship === undefined ? '' : shipName(shot.ship);
  if (shooter === null) {
    const yours: Readonly<Record<Shot['outcome'], string>> = {
      miss: t`You missed at ${cell}.`,
      hit: t`You hit ${cell}.`,
      sunk: t`You sank the ${ship} at ${cell}.`,
    };
    return yours[shot.outcome];
  }
  const theirs: Readonly<Record<Shot['outcome'], string>> = {
    miss: t`${shooter} missed at ${cell}.`,
    hit: t`${shooter} hit ${cell}.`,
    sunk: t`${shooter} sank the ${ship} at ${cell}.`,
  };
  return theirs[shot.outcome];
}
export function turnSentence(args: {
  readonly turn: GameSide;
  readonly winner: GameSide | null;
  readonly viewer: GameSide | null;
  readonly nameOf?: ((side: GameSide) => string) | undefined;
}): string {
  const nameOf = args.nameOf ?? sideName;
  const winner = args.winner;
  if (winner !== null) {
    const name = nameOf(winner);
    if (args.viewer === null) return t`${name} sank the whole fleet.`;
    return winner === args.viewer
      ? t`You sank the whole fleet. You win.`
      : t`${name} sank your whole fleet.`;
  }
  const turn = nameOf(args.turn);
  if (args.viewer === null) return t`${turn} to fire.`;
  return args.turn === args.viewer
    ? t`Your turn to fire.`
    : t`${turn} is firing.`;
}

export function panelLabels(
  viewer: GameSide | null,
  orientation: GameSide,
  seats: readonly GameFrameSeat[] | undefined
) {
  if (viewer !== null) return { own: t`Your fleet`, target: t`Targeting` };
  const owner = (side: GameSide) => {
    const name = seats?.find((seat) => seat.side === side)?.name?.trim();
    if (name) return { label: name, grid: t`${name}’s waters` };
    const fleet = sideName(side);
    return { label: fleet, grid: t`${fleet} waters` };
  };
  const own = owner(orientation);
  const target = owner(otherSide(requireTwoPlayerSide(orientation)));
  return {
    own: own.grid,
    target: target.grid,
    views: { own: own.label, target: target.label },
  };
}
