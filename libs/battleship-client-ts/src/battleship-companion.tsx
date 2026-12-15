import {
  cellLabel,
  ORTHOGONAL,
  offsetCell,
} from '@libs/battleship-shared-ts/battleship-board';
import { shotDensity } from '@libs/battleship-shared-ts/battleship-bot-density';
import {
  type ShotIntel,
  shotIntel,
} from '@libs/battleship-shared-ts/battleship-intel';
import { readBattleshipPosition } from '@libs/battleship-shared-ts/battleship-position';
import { t } from '@lingui/core/macro';
import type { GameCompanionTip } from '@pkgs/turn-game-shared-ts/game-presentation';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { shipName } from './battleship-copy';

function investigate(intel: ShotIntel): GameCompanionTip | null {
  let isolated: string | undefined;
  let lone: string | undefined;
  for (const hit of intel.unresolved) {
    for (const delta of ORTHOGONAL) {
      const beyond = offsetCell(hit, delta);
      if (!beyond || intel.targeted.has(beyond)) continue;
      isolated ??= cellLabel(hit);
      lone ??= hit;
      const behind = offsetCell(hit, delta, -1);
      if (!behind || !intel.unresolved.includes(behind)) continue;
      const end = cellLabel(beyond);
      return {
        topic: 'fleetLine',
        mood: 'curious',
        message: t`Two hits line up. Could the ship extend to ${end}?`,
        cells: [behind, hit],
      };
    }
  }
  return isolated === undefined
    ? null
    : {
        topic: 'fleetHit',
        mood: 'curious',
        message: t`A hit at ${isolated}. Check its neighbors across and down.`,
        ...(lone === undefined ? {} : { cells: [lone] }),
      };
}

function search(intel: ShotIntel): string {
  if (intel.targeted.size === 0)
    return t`Try a checkerboard search. Every ship crosses both colors.`;
  if (intel.unresolved.length || intel.targeted.size % 3 === 1) {
    const shortest = Math.min(...intel.afloat.map((ship) => ship.length));
    return t`The shortest ship left needs ${shortest} squares in a row. Skip smaller gaps.`;
  }
  if (intel.targeted.size % 3 === 2) {
    const longest = Math.max(...intel.afloat.map((ship) => ship.length));
    return t`Look for a stretch of ${longest} open squares. Could the longest ship still fit there?`;
  }
  let best = 0;
  let at = '';
  for (const [cell, possibilities] of shotDensity(intel)) {
    if (possibilities <= best) continue;
    at = cellLabel(cell);
    best = possibilities;
  }
  if (best < 2)
    return t`Check the open lanes against the lengths of the ships left.`;
  return t`I count ${best} possible ship placements through ${at}. How many do you see?`;
}

export function battleshipCompanionTip(
  position: string,
  viewer: GameSide
): GameCompanionTip | null {
  const game = readBattleshipPosition(position);
  if (!game || game.winner || game.turn !== viewer) return null;
  const intel = shotIntel(game);
  const lead = investigate(intel);
  if (lead) return lead;
  const shots = game.shots[game.turn];
  const sunk = shots
    .slice(-(shots.at(-1)?.roundSize ?? 1))
    .find((shot) => shot.ship);
  if (sunk?.ship) {
    const ship = shipName(sunk.ship);
    return {
      topic: 'fleetSunk',
      mood: 'pleased',
      message: t`${ship} sunk. Which open lanes fit the ships left?`,
    };
  }
  return {
    topic: 'fleetSearch',
    mood: 'thinking',
    message: search(intel),
  };
}
