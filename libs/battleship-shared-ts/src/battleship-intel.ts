import {
  boardFor,
  offsetCell,
  type Ship,
  type ShipId,
  shipLength,
} from './battleship-board';
import { ORIENTATIONS, placementCells } from './battleship-fleet';
import type { BattleshipPosition, Shot } from './battleship-position';
import { clearedHaloForShots } from './position-helpers';

export type ShotIntel = {
  readonly size?: number;
  readonly legal: readonly string[];
  readonly targeted: ReadonlySet<string>;
  readonly cleared: ReadonlySet<string>;
  readonly misses: ReadonlySet<string>;
  readonly attributed: ReadonlySet<string>;
  readonly unresolved: readonly string[];
  readonly afloat: readonly Ship[];
};

function sunkRun(
  shot: Shot & { readonly ship: ShipId },
  hits: ReadonlySet<string>,
  attributed: ReadonlySet<string>
): readonly string[] {
  const length = shipLength(shot.ship);
  for (const orientation of ORIENTATIONS) {
    const delta = orientation === 'h' ? { dc: 1, dr: 0 } : { dc: 0, dr: 1 };
    for (let before = 0; before < length; before++) {
      const bow = offsetCell(shot.cell, delta, -before);
      const cells =
        bow === null ? null : placementCells({ bow, orientation }, length);
      if (
        cells !== null &&
        cells.every((cell) => hits.has(cell) && !attributed.has(cell))
      )
        return cells;
    }
  }
  return [shot.cell];
}
export function sunkShipCells(
  shots: readonly Shot[]
): ReadonlyMap<ShipId, readonly string[]> {
  const hits = new Set<string>();
  const attributed = new Set<string>();
  const sunk = new Map<ShipId, readonly string[]>();
  for (const shot of shots) {
    if (shot.outcome === 'miss') continue;
    hits.add(shot.cell);
    const ship = shot.ship;
    if (ship === undefined) continue;
    const cells = shot.cells ?? sunkRun({ ...shot, ship }, hits, attributed);
    for (const cell of cells) attributed.add(cell);
    sunk.set(ship, cells);
  }
  return sunk;
}
export function shotIntel(battle: BattleshipPosition): ShotIntel {
  const shots = battle.shots[battle.turn];
  const sunk = sunkShipCells(shots);
  const attributed = new Set([...sunk.values()].flat());
  const targeted = new Set(shots.map((shot) => shot.cell));
  const cleared = clearedHaloForShots(shots, battle.mode);
  return {
    size: boardFor(battle.mode).size,
    legal: battle.winner
      ? []
      : boardFor(battle.mode).cells.filter(
          (cell) => !targeted.has(cell) && !cleared.has(cell)
        ),
    targeted,
    cleared,
    misses: new Set(
      shots.filter((shot) => shot.outcome === 'miss').map((shot) => shot.cell)
    ),
    attributed,
    unresolved: shots
      .filter((shot) => shot.outcome !== 'miss' && !attributed.has(shot.cell))
      .map((shot) => shot.cell),
    afloat: boardFor(battle.mode).ships.filter((ship) => !sunk.has(ship.id)),
  };
}
