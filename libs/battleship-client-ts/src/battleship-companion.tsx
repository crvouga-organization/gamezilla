import {
  boardFor,
  cellLabel,
  ORTHOGONAL,
  offsetCell,
} from '@libs/battleship-shared-ts/battleship-board';
import {
  densestSalvo,
  shotDensity,
} from '@libs/battleship-shared-ts/battleship-bot-density';
import {
  type ShotIntel,
  shotIntel,
} from '@libs/battleship-shared-ts/battleship-intel';
import {
  type BattleshipPosition,
  type BattleshipSide,
  parseRound,
  readBattleshipPosition,
} from '@libs/battleship-shared-ts/battleship-position';
import { shotStats } from '@libs/battleship-shared-ts/battleship-review';
import {
  salvoProposal,
  salvoShotCount,
} from '@libs/battleship-shared-ts/battleship-salvo';
import { t } from '@lingui/core/macro';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Water } from '@pkgs/battleship-board-client-ts/waters';
import type {
  CompanionRemark,
  GameCompanion,
  MoveVerdict,
} from '@pkgs/turn-game-shared-ts/game-companion';
import type { GameCompanionTip } from '@pkgs/turn-game-shared-ts/game-presentation';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Supplement } from '@pkgs/ui-semantic-client-ts/semantic-status';
import { createMemo, createSignal, Show } from 'solid-js';
import { shipName } from './battleship-copy';

function investigate(intel: ShotIntel): GameCompanionTip | null {
  let isolated: string | undefined;
  let lone: string | undefined;
  for (const hit of intel.unresolved) {
    for (const delta of ORTHOGONAL) {
      const beyond = offsetCell(hit, delta);
      if (!beyond || !intel.legal.includes(beyond)) continue;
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
  if (intel.afloat.some((s) => s.length === 1))
    return t`One-cell boats can fit between alternating squares. Check both colors.`;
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

function densityGrid(
  scores: ReadonlyMap<string, number>,
  cells: readonly Water[]
) {
  const peak = Math.max(1, ...scores.values());
  return cells.map((cell) => {
    assert.positive(peak, 'density peak must be positive');
    if (
      cell.report !== 'water' ||
      cell.cleared ||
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
      label: t`${label}, likely ship spot, level ${level} of 4`,
    };
  });
}

export function densityGuide(
  battle: BattleshipPosition,
  side?: BattleshipSide
) {
  const intel = shotIntel(side ? { ...battle, turn: side } : battle);
  const scores = shotDensity(intel);
  const hint = intel.unresolved.length
    ? t`Follow the line of hits. Larger dots favor placements that cover unresolved hits.`
    : intel.afloat.some((s) => s.length === 1)
      ? t`One-cell boats can hide on either color. Check small gaps too.`
      : t`Search alternating squares. Each ship spans both colors. Larger dots fit more possible placements.`;
  return {
    hint,
    decorate: (cells: readonly Water[]) => densityGrid(scores, cells),
  };
}

export function useDensityGuide(
  battle: () => BattleshipPosition,
  active: () => boolean,
  side?: () => BattleshipSide
) {
  const [shown, setShown] = createSignal(false);
  const guide = createMemo(() =>
    active() && shown() ? densityGuide(battle(), side?.()) : null
  );
  const controls = (onShow?: () => void) => (
    <Show when={active()}>
      <Action
        purpose="alternative"
        label={shown() ? t`Hide likely spots` : t`Show likely spots`}
        run={() => {
          const next = !shown();
          setShown(next);
          if (next) onShow?.();
        }}
      />

      <Show when={guide()}>
        <Supplement purpose="announcement">{guide()?.hint}</Supplement>
      </Show>
    </Show>
  );
  return {
    controls,
    decorate: (cells: readonly Water[]) => guide()?.decorate(cells) ?? cells,
  };
}

function guidance(tip: GameCompanionTip | null): CompanionRemark {
  return {
    topic: tip?.topic ?? 'fleetPlan',
    mood: tip?.mood ?? 'curious',
    tone: 'guide',
    minimumTurns: 1,
    lines: [
      tip?.message ??
        t`Search open lanes, then check beside a hit before moving on.`,
    ],
    ...(tip?.cells ? { cells: tip.cells } : {}),
  };
}

function coverage(intel: ShotIntel, targets: readonly string[]) {
  const density = shotDensity(intel);
  const ranked = [...density.entries()].sort((a, b) => b[1] - a[1]);
  const possible = ranked
    .slice(0, targets.length)
    .reduce((n, [, score]) => n + score, 0);
  const chosen = targets.reduce((n, cell) => n + (density.get(cell) ?? 0), 0);
  const accuracy = possible > 0 ? Math.round((100 * chosen) / possible) : 100;
  const alternative = ranked.find(([cell]) => !targets.includes(cell))?.[0];
  return { accuracy, alternative };
}

export function assessTargets(
  battle: BattleshipPosition,
  targets: readonly string[]
) {
  const intel = shotIntel(battle);
  const { accuracy, alternative } = coverage(intel, targets);
  const tracking = intel.unresolved.length > 0;
  const at = alternative ? cellLabel(alternative) : '';
  if (accuracy < 60 && alternative) {
    const message = tracking
      ? t`Try ${at}. It scores higher when you favor placements that cover existing hits.`
      : t`Consider ${at}. More placements fit through its open lanes.`;
    return { accuracy, grade: 'inaccuracy', mood: 'curious', message } as const;
  }
  const message = tracking
    ? t`You covered likely extensions of a hit. Check both ends before switching lanes.`
    : t`You covered a strong lane for the remaining fleet.`;
  return {
    accuracy,
    grade: accuracy === 100 ? 'best' : 'good',
    mood: 'pleased',
    message,
  } as const;
}

function reviewTurn(
  before: BattleshipPosition,
  after: BattleshipPosition,
  ply: number,
  label: string
): MoveVerdict | null {
  const round = parseRound(after.actions.at(-1) ?? '');
  if (!round) return null;
  const targets = round.shots.map((shot) => shot.cell);
  const review = assessTargets(before, targets);
  const blue = shotStats(after.shots.white).hits;
  const red = shotStats(after.shots.black).hits;
  const totalCells = 2 * boardFor(before.mode).total;
  assert.positive(totalCells, 'battleship board cell count must be positive');
  const share = 0.5 + (blue - red) / totalCells;
  const tactical = round.round !== 'single' && round.round !== 'salvo';
  const message = tactical
    ? t`Check the area you covered against the open cells before this turn.`
    : review.message;
  const grade = review.grade;
  return {
    ply,
    label,
    side: before.turn,
    grade,
    accuracy: review.accuracy,
    firstSeatShare: after.winner ? (after.winner === 'white' ? 1 : 0) : share,
    score: t`Hits ${blue}–${red}`,
    better: null,
    message,
    mood: review.mood,
    remarks:
      grade === 'inaccuracy'
        ? [
            {
              topic: 'fleetCoverage',
              tone: 'critique',
              minimumTurns: 2,
              mood: 'curious',
              lines: [message],
            },
          ]
        : [],
  };
}

const review: GameCompanion['review'] = ({ moves, from = 0 }) => {
  let i = from;
  return {
    total: moves.length,
    think: () => true,
    next: () => {
      const move = moves[i++];
      if (!move) return null;
      const before = readBattleshipPosition(move.before);
      const after = readBattleshipPosition(move.after);
      return before && after ? reviewTurn(before, after, i, move.label) : null;
    },
  };
};

export const battleshipCompanion: GameCompanion = {
  review,
  suggest(position) {
    const battle = readBattleshipPosition(position);
    if (!battle || battle.winner) return null;
    const intel = shotIntel(battle);
    const count = salvoShotCount(battle, intel.legal.length);
    const cells = densestSalvo(intel, count, () => 0);
    if (!cells.length) return null;
    const label = cells.map(cellLabel).join(', ');
    const plan = intel.unresolved.length
      ? t`Check the ends of each line of hits.`
      : t`Look for crossing lanes that fit several hulls.`;
    return {
      action: salvoProposal(cells),
      label,
      steps: [plan, t`Try ${label} based on the shots so far.`],
    };
  },
  greet: () => guidance(null),
  watch(position) {
    const battle = readBattleshipPosition(position);
    const tip = battle && battleshipCompanionTip(position, battle.turn);
    return tip && !tip.quiet ? [guidance(tip)] : [];
  },
  outlook: (position, viewer) =>
    guidance(battleshipCompanionTip(position, viewer)),
  reading: () => ({
    mood: 'thinking',
    message: t`Checking the open lanes before each shot…`,
  }),
  recap({ viewer, verdicts }) {
    const key = verdicts.find(
      (v) => (viewer === null || v.side === viewer) && v.grade === 'inaccuracy'
    );
    if (key)
      return {
        mood: 'curious',
        message: t`Revisit turn ${key.ply}. ${key.message}`,
      };
    return {
      mood: 'pleased',
      message: t`Compare your first hits with the shots that finished each ship.`,
    };
  },
};
