import { t } from '@lingui/core/macro';
import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type {
  CompanionRemark,
  CompanionSuggestion,
  GameCompanion,
  MoveVerdict,
} from '@platform/turn-game-shared/game-companion';
import type { GameCompanionTip } from '@platform/turn-game-shared/game-presentation';
import type {
  GameSide,
  RecordedMove,
} from '@platform/turn-game-shared/game-rules';
import {
  type HintStep,
  hintArea,
  hintSpan,
} from '@platform/turn-game-shared/hint-area';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import type { Water } from '@product/battleship-board-client/waters';
import {
  analyzeBattle,
  battleshipSearch,
} from '@product/battleship-shared/battleship-analysis.actor';
import { boardFor } from '@product/battleship-shared/battleship-board';
import { targetCells } from '@product/battleship-shared/battleship-bot';
import { shotDensity } from '@product/battleship-shared/battleship-bot-density';
import {
  type CellCoordinates,
  cellCoordinates,
  cellLabel,
  ORTHOGONAL,
  offsetCell,
  orthogonalNeighbours,
} from '@product/battleship-shared/battleship-grid';
import {
  type ShotIntel,
  shotIntel,
} from '@product/battleship-shared/battleship-intel';
import {
  type BattleshipPosition,
  type BattleshipSide,
  readBattleshipPosition,
} from '@product/battleship-shared/battleship-position';
import { shotStats } from '@product/battleship-shared/battleship-review';
import { salvoProposal } from '@product/battleship-shared/battleship-salvo';
import { parseRound } from '@product/battleship-shared/shot-codec';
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
    const score = scores.get(cell.id);
    const label = cell.label;
    if (score === undefined)
      return { ...cell, label: t`${label}, no remaining ship fits here` };
    const level = Math.ceil(4 * (score / peak) ** 2);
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

function coverage(
  density: ReadonlyMap<string, number>,
  targets: readonly string[]
) {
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
  targets: readonly string[],
  density?: ReadonlyMap<string, number>
) {
  const intel = shotIntel(battle);
  const { accuracy, alternative } = coverage(
    density ?? shotDensity(intel),
    targets
  );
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

export function assessShot(
  battle: BattleshipPosition,
  cell: string,
  action: string
) {
  const round = parseRound(action);
  if (round?.round !== 'salvo') return assessTargets(battle, [cell]);
  const remaining = new Map(shotDensity(shotIntel(battle)));
  for (const target of round.shots) {
    if (target.cell !== cell) remaining.delete(target.cell);
  }
  return assessTargets(battle, [cell], remaining);
}

function reviewTurn(
  move: RecordedMove,
  ply: number,
  density?: ReadonlyMap<string, number>
): MoveVerdict | null {
  const before = readBattleshipPosition(move.before);
  const after = readBattleshipPosition(move.after);
  if (!before || !after) return null;
  const round = parseRound(after.actions.at(-1) ?? '');
  if (!round) return null;
  const targets = round.shots.map((shot) => shot.cell);
  const review = assessTargets(before, targets, density);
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
    label: move.label,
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
      return reviewTurn(move, i);
    },
  };
};

const NARROWED = 3;

function placeOf(cell: string): CellCoordinates {
  return present(cellCoordinates(cell), `the place of ${cell}`);
}

function hintedArea(
  mode: string | undefined,
  open: ReadonlyMap<string, number>,
  focus: readonly string[]
): readonly string[] {
  const { size, cells } = boardFor(mode);
  const place = ({ column, row }: CellCoordinates) =>
    present(cells[row * size + column], 'a square in the hinted area');
  return hintArea({
    around: focus.map(placeOf),
    columns: size,
    rows: size,
    open: (inside) =>
      open.size < 2 ||
      inside.filter((square) => open.has(place(square))).length > 1,
  }).map(place);
}

function promising(
  cells: readonly string[],
  scores: ReadonlyMap<string, number>
): readonly string[] {
  const available = new Set(cells);
  return [...scores]
    .filter(([cell]) => available.has(cell))
    .sort((a, b) => b[1] - a[1])
    .slice(0, NARROWED)
    .map(([cell]) => cell);
}

function areaStep(intel: ShotIntel, cells: readonly string[]): HintStep {
  const { left, right, low, high } = hintSpan(cells.map(cellLabel));
  const idea = intel.unresolved.length
    ? t`One of your hits has not sunk a ship yet.`
    : t`The ships left still have room to hide.`;
  return {
    message: `${idea} ${t`Look in the marked area: columns ${left} to ${right}, rows ${low} to ${high}.`}`,
    cells,
  };
}

function narrowStep(cells: readonly string[], shots: number): HintStep {
  const squares = cells.map(cellLabel).join(', ');
  return {
    message:
      shots > 1
        ? t`Aim one of your shots at ${squares}.`
        : t`Narrow it down to ${squares}.`,
    cells,
  };
}

function explainShot(
  intel: ShotIntel,
  shot: string,
  label: string,
  score: number
) {
  const hit = orthogonalNeighbours(shot).find((cell) =>
    intel.unresolved.includes(cell)
  );
  const first = cellLabel(shot);
  if (hit) {
    const neighbor = cellLabel(hit);
    if (first === label)
      return t`Try ${first} to see if the ship extends past ${neighbor}.`;
    return t`Try ${label}. ${first} tests whether the ship extends past ${neighbor}.`;
  }
  if (!intel.unresolved.length && score > 1)
    return t`Try ${label}. ${score} possible ship placements cross ${first}.`;
  return t`Try ${label} based on the shots so far.`;
}

function battleshipHint(
  mode: string | undefined,
  intel: ShotIntel,
  shots: readonly string[],
  scores: ReadonlyMap<string, number>
): CompanionSuggestion {
  const strongest = present(shots[0], 'a hinted turn has a shot');
  const targets = promising(targetCells(intel), scores);
  const tracking = targets.includes(strongest) && targets.length > 1;
  const cells = hintedArea(mode, scores, tracking ? targets : [strongest]);
  const choices = tracking ? targets : promising(cells, scores);
  const few = cells.filter((cell) => choices.includes(cell));
  const label = shots.map(cellLabel).join(', ');
  return {
    action: salvoProposal(shots),
    label,
    steps: [
      areaStep(intel, cells),
      narrowStep(few.length ? few : [strongest], shots.length),
      {
        message: explainShot(
          intel,
          strongest,
          label,
          scores.get(strongest) ?? 0
        ),
        cells: shots,
      },
    ],
  };
}

function suggest(position: string, analysis: ReturnType<typeof analyzeBattle>) {
  if (analysis.kind !== 'shots' || !analysis.cells.length) return null;
  const battle = readBattleshipPosition(position);
  return battle
    ? battleshipHint(
        battle.mode,
        shotIntel(battle),
        analysis.cells,
        new Map(analysis.scores)
      )
    : null;
}

export const battleshipCompanion: GameCompanion = {
  tasks: battleshipSearch.tasks({
    verdict(move, ply, analysis) {
      return analysis.kind === 'density'
        ? reviewTurn(move, ply, new Map(analysis.scores))
        : null;
    },
    hint: suggest,
  }),
  review,
  suggest: (position) => suggest(position, analyzeBattle(position, 'hint')),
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
