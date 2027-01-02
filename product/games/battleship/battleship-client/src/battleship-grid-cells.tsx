import { t } from '@lingui/core/macro';
import { useOptionalTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { BotDifficulty } from '@platform/turn-game-shared/game-rules';
import type { Water } from '@product/battleship-board-client/waters';
import {
  boardFor,
  type ShipId,
} from '@product/battleship-shared/battleship-board';
import { battleshipBotScanCandidates } from '@product/battleship-shared/battleship-bot';
import {
  type Fleet,
  type PlacedShip,
  shipAt,
} from '@product/battleship-shared/battleship-fleet';
import { cellLabel } from '@product/battleship-shared/battleship-grid';
import { sunkShipCells } from '@product/battleship-shared/battleship-intel';
import type {
  BattleshipPosition,
  Shot,
} from '@product/battleship-shared/battleship-position';
import { otherSide } from '@product/battleship-shared/shot-codec';
import { type Accessor, createMemo, createSignal, onCleanup } from 'solid-js';
import { shipName } from './battleship-copy';

import { hullEdges } from './battleship-fleet-art';

export type ShotGrid = {
  readonly mode?: string | undefined;
  readonly cleared?: ReadonlySet<string>;
  readonly drop?: string | null | undefined;
  readonly shots: readonly Shot[];
  readonly interactive: boolean;
  readonly aiming: string | null;
  readonly queueing?: boolean | undefined;
};

function latest(shots: readonly Shot[]): ReadonlySet<string> {
  return new Set(
    shots.slice(-(shots.at(-1)?.roundSize ?? 1)).map((shot) => shot.cell)
  );
}
function withRecent(cell: Water, recent: boolean): Water {
  return recent
    ? { ...cell, recent: true, label: t`${cell.label}, latest shot` }
    : cell;
}
function firedCell(shot: Shot, sunk: ShipId | undefined, label: string): Water {
  const id = shot.cell;
  if (sunk !== undefined) {
    const name = shipName(sunk);
    return {
      id,
      report: 'sunk',
      enabled: false,
      label: t`${label}: hit, sunk ${name}`,
    };
  }
  return shot.outcome === 'miss'
    ? {
        id,
        report: 'miss',
        enabled: false,
        label: t`${label}: miss`,
      }
    : {
        id,
        report: 'hit',
        enabled: false,
        label: t`${label}: hit`,
      };
}
function openCellLabel(label: string, grid: ShotGrid, drop: boolean): string {
  if (!grid.interactive)
    return drop ? t`${label}: power-up drop` : t`${label}: not fired at`;
  if (grid.queueing === true)
    return drop
      ? t`Queue a shot at ${label}, power-up drop`
      : t`Queue a shot at ${label}`;
  return drop ? t`Fire at ${label}, power-up drop` : t`Fire at ${label}`;
}
function openCell(cell: string, grid: ShotGrid): Water {
  const label = cellLabel(cell);
  if (grid.cleared?.has(cell))
    return {
      id: cell,
      report: 'miss',
      cleared: true,
      enabled: false,
      label: grid.shots.some((shot) => shot.contacts === 0)
        ? t`${label}: confirmed clear water`
        : t`${label}: clear water beside a sunk ship`,
    };
  if (grid.aiming === cell)
    return {
      id: cell,
      report: 'pending',
      enabled: false,
      label: t`${label}: fired, waiting for the result`,
    };
  const drop = grid.drop === cell;
  return {
    id: cell,
    report: 'water',
    enabled: grid.interactive,
    ...(drop ? { powerDrop: true } : {}),
    label: openCellLabel(label, grid, drop),
  };
}
export function shotGridCells(grid: ShotGrid): readonly Water[] {
  const shots = new Map(grid.shots.map((shot) => [shot.cell, shot]));
  const sunk = sunkShipCells(grid.shots);
  const wrecks = new Map(
    [...sunk].flatMap(([ship, cells]) =>
      cells.map(
        (cell) => [cell, { ship, edges: hullEdges(cells, cell) }] as const
      )
    )
  );
  const recent = latest(grid.shots);
  return boardFor(grid.mode).cells.map((cell) => {
    const shot = shots.get(cell);
    if (shot === undefined) return openCell(cell, grid);
    const wreck = wrecks.get(cell);
    return withRecent(
      { ...firedCell(shot, wreck?.ship, cellLabel(cell)), edges: wreck?.edges },
      recent.has(cell)
    );
  });
}
function ownShipCell(
  cell: string,
  ship: PlacedShip,
  hits: ReadonlySet<string>
): Water {
  const label = cellLabel(cell);
  const name = shipName(ship.ship);
  if (ship.cells.every((part) => hits.has(part)))
    return {
      id: cell,
      report: 'sunk',
      enabled: false,
      label: t`${label}: your ${name}, sunk`,
    };
  if (hits.has(cell))
    return {
      id: cell,
      report: 'hit',
      enabled: false,
      label: t`${label}: your ${name}, hit`,
    };
  return {
    id: cell,
    report: 'ship',
    enabled: false,
    label: t`${label}: your ${name}`,
  };
}
function ownWaterCell(cell: string, missed: boolean): Water {
  const label = cellLabel(cell);
  return missed
    ? {
        id: cell,
        report: 'miss',
        enabled: false,
        label: t`${label}: open water, missed`,
      }
    : {
        id: cell,
        report: 'water',
        enabled: false,
        label: t`${label}: open water`,
      };
}
export function fleetGridCells(
  fleet: Fleet,
  shots: readonly Shot[],
  mode?: string,
  drop?: string | null
): readonly Water[] {
  const hits = new Set(
    shots.filter((shot) => shot.outcome !== 'miss').map((shot) => shot.cell)
  );
  const fired = new Set(shots.map((shot) => shot.cell));
  const recent = latest(shots);
  return boardFor(mode).cells.map((cell) => {
    const ship = shipAt(fleet, cell);
    const view =
      ship === null
        ? ownWaterCell(cell, fired.has(cell))
        : {
            ...ownShipCell(cell, ship, hits),
            edges: hullEdges(ship.cells, cell),
          };
    const withDrop =
      drop === cell && !fired.has(cell)
        ? {
            ...view,
            powerDrop: true,
            label: t`${view.label}, power-up drop`,
          }
        : view;
    return withRecent(withDrop, recent.has(cell));
  });
}

export function reviewFleetCells(
  fleet: Fleet,
  shots: readonly Shot[],
  mode?: string
): readonly Water[] {
  return fleetGridCells(fleet, shots, mode).map((cell) => {
    const ship = shipAt(fleet, cell.id);
    if (!ship) return cell;
    const name = shipName(ship.ship);
    const at = cellLabel(cell.id);
    const label =
      cell.report === 'sunk'
        ? t`${at}: hit, sunk ${name}`
        : cell.report === 'hit'
          ? t`${at}: ${name} hit`
          : t`${at}: ${name} afloat`;
    return withRecent({ ...cell, label }, cell.recent === true);
  });
}

const SCAN_START_MS = 380;
const SCAN_STEP_MS = 560;

function positionHash(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function createMulberry(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

export function createBotAimPreview(options: {
  readonly active: Accessor<boolean>;
  readonly position: Accessor<string>;
  readonly difficulty: Accessor<BotDifficulty | undefined>;
}): Accessor<string | null> {
  const timers = useOptionalTimers();
  const [aim, setAim] = createSignal<string | null>(null);
  createSteadyEffect(
    () => {
      const difficulty = options.difficulty();
      if (!options.active() || difficulty === undefined || !timers) return null;
      return { position: options.position(), difficulty };
    },
    (turn) => {
      setAim(null);
      if (turn === null || !timers) return undefined;
      const random = createMulberry(
        positionHash(`${turn.position}:${turn.difficulty}`)
      );
      const candidates = battleshipBotScanCandidates(
        turn.position,
        turn.difficulty,
        random,
        4
      );
      if (candidates.length === 0) return undefined;
      let step = 0;
      let interval: ReturnType<typeof timers.setInterval> | null = null;
      const first = timers.setTimeout(() => {
        setAim(candidates[0] ?? null);
        step = 1;
        if (candidates.length <= 1) return;
        interval = timers.setInterval(() => {
          const next = candidates[step];
          if (next === undefined) {
            if (interval !== null) timers.clearInterval(interval);
            interval = null;
            return;
          }
          setAim(next);
          step += 1;
        }, SCAN_STEP_MS);
      }, SCAN_START_MS);
      return () => {
        timers.clearTimeout(first);
        if (interval !== null) timers.clearInterval(interval);
      };
    }
  );
  onCleanup(() => setAim(null));
  return aim;
}

export function createOpponentTarget(options: {
  readonly active: Accessor<boolean>;
  readonly position: Accessor<string>;
  readonly battle: Accessor<BattleshipPosition>;
  readonly side: Accessor<'white' | 'black'>;
  readonly opponentAim: Accessor<string | null | undefined>;
  readonly botDifficulty: Accessor<BotDifficulty | undefined>;
}): Accessor<string | null> {
  const rival = () => otherSide(options.side());
  const rivalTurn = () => options.active() && options.battle().turn === rival();
  const botAim = createBotAimPreview({
    active: () => rivalTurn() && options.opponentAim() == null,
    position: options.position,
    difficulty: options.botDifficulty,
  });
  return createMemo((): string | null => {
    if (!rivalTurn()) return null;
    const candidate = options.opponentAim() ?? botAim();
    if (candidate === null) return null;
    return options.battle().shots[rival()].some((s) => s.cell === candidate)
      ? null
      : candidate;
  });
}
