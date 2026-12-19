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
import {
  type BattleshipPosition,
  readBattleshipPosition,
} from '@libs/battleship-shared-ts/battleship-position';
import { t } from '@lingui/core/macro';
import type { Water } from '@pkgs/battleship-board-client-ts/waters';
import type { GameCompanionTip } from '@pkgs/turn-game-shared-ts/game-presentation';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { createMemo, createSignal, Show } from 'solid-js';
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
    return t`Check the open lanes against the sizes of the remaining ships.`;
  return t`${at} sits across ${best} possible ship placements.`;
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
    quiet: true,
    message: search(intel),
  };
}

export function densityGrid(
  battle: BattleshipPosition,
  cells: readonly Water[]
) {
  const scores = shotDensity(shotIntel(battle));
  const peak = Math.max(1, ...scores.values());
  return cells.map((cell) => {
    if (
      !cell.enabled ||
      cell.report !== 'water' ||
      cell.proposal ||
      cell.salvoOrder !== undefined
    )
      return cell;
    const score = scores.get(cell.id) ?? 0;
    const level = Math.ceil(4 * (score / peak) ** 2);
    const label = cell.label;
    return {
      ...cell,
      density: level,
      label: t`${label}, relative ship density ${level} of 4`,
    };
  });
}

export function useDensityGuide(
  battle: () => BattleshipPosition,
  interactive: () => boolean
) {
  const [shown, setShown] = createSignal(false);
  const active = createMemo(() => interactive() && shown());
  const hint = createMemo(() =>
    active() && shotIntel(battle()).unresolved.length > 0
      ? t`Follow the line of hits. Larger dots favor placements that cover unresolved hits.`
      : t`Search alternating squares. Each ship spans both colors. Larger dots fit more possible placements.`
  );
  const controls = () => (
    <Show when={interactive()}>
      <Action
        purpose="alternative"
        label={shown() ? t`Hide density` : t`Show density`}
        run={() => {
          setShown(!shown());
        }}
      />

      <Show when={active()}>
        <Narrative purpose="guidance" update="event">
          {hint()}
        </Narrative>
      </Show>
    </Show>
  );
  return {
    controls,
    decorate: (cells: readonly Water[]) =>
      active() ? densityGrid(battle(), cells) : cells,
  };
}
