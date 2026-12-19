import {
  LIGHT_CYCLES_RIDERS,
  lightCyclesConfig,
} from '@libs/light-cycles-shared-ts/light-cycles-config';
import {
  type CourseLayoutName,
  courseLayout,
  stepDestination,
  stormSnapshot,
} from '@libs/light-cycles-shared-ts/light-cycles-course';
import type { LightCyclesHeading } from '@libs/light-cycles-shared-ts/light-cycles-heading';
import { openCellIndex } from '@libs/light-cycles-shared-ts/light-cycles-space';
import { arenaGates } from '@libs/light-cycles-shared-ts/light-cycles-spawns';
import type { LightCyclesState } from '@libs/light-cycles-shared-ts/light-cycles-state';
import { t } from '@lingui/core/macro';

type RoundReport = {
  readonly title: string;
  readonly detail?: string | undefined;
};

import type { GameSimulationControls } from '@pkgs/turn-game-shared-ts/game-presentation';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';

const config = lightCyclesConfig();

export type LightCyclesSteering =
  | 'watching'
  | 'elsewhere'
  | 'away'
  | 'finished'
  | 'round-over'
  | 'crashed'
  | 'countdown'
  | 'riding';

export function riderName(seat: GameSide): string {
  return LIGHT_CYCLES_RIDERS[seat].name;
}

function directionText(heading: LightCyclesHeading): string {
  return { up: t`up`, right: t`right`, down: t`down`, left: t`left` }[heading];
}

const LEFT_OF: Readonly<Record<LightCyclesHeading, LightCyclesHeading>> = {
  up: 'left',
  right: 'up',
  down: 'right',
  left: 'down',
};
const RIGHT_OF: Readonly<Record<LightCyclesHeading, LightCyclesHeading>> = {
  up: 'right',
  right: 'down',
  down: 'left',
  left: 'up',
};

const LAYOUT_LABEL: Readonly<Record<CourseLayoutName, () => string>> = {
  islands: () => t`Islands`,
  switchbacks: () => t`Switchbacks`,
  vault: () => t`Vault`,
  labyrinth: () => t`Labyrinth`,
  portals: () => t`Warp Portals`,
  speedway: () => t`Speedway`,
  storm: () => t`Storm Zone`,
};

export function roundLabel(state: LightCyclesState) {
  const parts = [t`Round ${state.round}`];
  const name = courseLayout(state)?.name;
  if (name !== undefined) parts.push(LAYOUT_LABEL[name]());
  if (
    state.overtime &&
    state.scores.some((score) => score >= state.targetScore)
  )
    parts.push(t`Overtime`);
  if (state.torus) parts.push(t`Torus`);
  else if (state.gates) parts.push(t`Gates`);
  if (state.speed === 'hyper') parts.push(t`Hyper`);
  else if (state.speed === 'chill') parts.push(t`Chill`);
  if (state.trailLimit !== undefined) parts.push(t`Decaying`);
  return withElimination(state, parts);
}
function withElimination(state: LightCyclesState, parts: string[]) {
  const last = state.crashes.at(-1);
  if (last && state.phase === 'running')
    parts.push(t`${riderName(last.seat)} out`);
  return parts.join(' · ');
}

export function clearCells(
  state: LightCyclesState,
  x: number,
  y: number,
  heading: LightCyclesHeading
): number {
  const longest = Math.max(state.width, state.height);
  let cell = { x, y };
  for (let count = 0; count < longest; count++) {
    cell = stepDestination(state, cell, heading);
    if (openCellIndex(state, cell) === null) return count;
  }
  return longest;
}

function roomText(
  state: LightCyclesState,
  x: number,
  y: number,
  heading: LightCyclesHeading
) {
  const ahead = clearCells(state, x, y, heading);
  const left = clearCells(state, x, y, LEFT_OF[heading]);
  const right = clearCells(state, x, y, RIGHT_OF[heading]);
  return t`Free cells: ${ahead} ahead, ${left} to the left, ${right} to the right.`;
}

function layoutDetails(state: LightCyclesState): string[] {
  const details: string[] = [];
  const layout = courseLayout(state);
  if (state.circuit)
    details.push(
      t`Avoid the striped barriers. Their layout changes each round.`
    );
  else if (layout && layout.blocks.length > 0)
    details.push(t`Avoid the striped barriers.`);
  if (layout && layout.portals.length > 0)
    details.push(
      t`Paired warp portals A and B teleport riders across the arena.`
    );
  if (layout && layout.speedPads.length > 0)
    details.push(t`Boost strips accelerate riders forward along their arrows.`);
  return details;
}

function boundaryDetails(state: LightCyclesState): string[] {
  const details: string[] = [];
  const storm = stormSnapshot(state);
  if (storm.active)
    details.push(
      storm.inset > 0
        ? t`Storm perimeter has closed ${storm.inset} rings inward. Stay inside the safe zone.`
        : t`Storm perimeter walls close inward during the round.`
    );
  if (state.torus)
    details.push(t`Every edge wraps straight around to the opposite side.`);
  else if (state.gates) {
    const gates = arenaGates(state);
    details.push(
      t`Gates connect opposite edges in rows ${gates.row + 1} to ${gates.row + gates.length} and columns ${gates.column + 1} to ${gates.column + gates.length}.`
    );
  }
  if (state.trailLimit !== undefined)
    details.push(
      t`Trails decay after ${state.trailLimit} cells, opening space behind moving riders. The perimeter starts closing within one minute.`
    );
  return details;
}

function courseDetails(state: LightCyclesState): string[] {
  const overtime = state.overtime
    ? [
        t`Reach ${state.targetScore} wins and lead every rival by two. After ${state.maxRounds} rounds the highest score wins.`,
      ]
    : [];
  return [...overtime, ...layoutDetails(state), ...boundaryDetails(state)];
}

export function arenaDescription(
  state: LightCyclesState,
  controlled: readonly GameSide[] = []
): string {
  const size = t`Arena ${state.width} columns by ${state.height} rows.`;
  const riders = state.riders.map((rider) => {
    const name = riderName(rider.seat);
    const column = rider.x + 1;
    const row = rider.y + 1;
    if (!rider.alive)
      return t`${name} has crashed at column ${column}, row ${row}.`;
    const heading = directionText(rider.heading);
    const parts = [
      t`${name}: column ${column}, row ${row}, heading ${heading}.`,
    ];
    const next = rider.turns[0] ?? rider.heading;
    if (next !== rider.heading)
      parts.push(t`Next turn: ${directionText(next)}.`);
    if (controlled.includes(rider.seat))
      parts.push(roomText(state, rider.x, rider.y, rider.heading));
    return parts.join(' ');
  });
  return [size, ...courseDetails(state), ...riders].join(' ');
}

function winnerText(winner: GameSide | 'draw'): string {
  return winner === 'draw'
    ? t`The round is drawn.`
    : t`${riderName(winner)} wins the round.`;
}

export function nextRoundSeconds(state: LightCyclesState): number {
  const ticks = config.roundOverTicks - state.phaseTick + config.countdownTicks;
  return Math.max(1, Math.ceil(ticks / config.tickRate));
}

export function awayReport(): RoundReport {
  return {
    title: t`Reconnecting`,
    detail: t`Steering is unavailable until the arena syncs.`,
  };
}

export function roundReport(state: LightCyclesState): RoundReport | undefined {
  if (state.phase === 'countdown')
    return {
      title: String(
        Math.max(
          1,
          Math.ceil((config.countdownTicks - state.phaseTick) / config.tickRate)
        )
      ),
      detail: roundLabel(state),
    };
  if (state.phase === 'round-over' && state.roundWinner !== null)
    return {
      title: winnerText(state.roundWinner),
      detail: t`Next round starts in ${nextRoundSeconds(state)} s.`,
    };
  if (state.phase === 'completed' && state.result !== null)
    return {
      title:
        state.result.winner === 'draw'
          ? t`The game is drawn.`
          : t`${riderName(state.result.winner)} wins the game.`,
    };
  return undefined;
}

export function steeringOf(
  state: LightCyclesState,
  controls: GameSimulationControls | undefined,
  side: GameSide | undefined
): LightCyclesSteering {
  if (controls?.stale || controls?.paused) return 'away';
  if (state.phase === 'completed') return 'finished';
  if (controls === undefined || side === undefined) return 'watching';
  if (controls.elsewhere?.includes(side) === true) return 'elsewhere';
  if (state.phase === 'round-over') return 'round-over';
  if (state.riders.find((rider) => rider.seat === side)?.alive !== true)
    return 'crashed';
  return state.phase === 'countdown' ? 'countdown' : 'riding';
}

export function steeringText(
  steering: LightCyclesSteering,
  side: GameSide | undefined
): string {
  const name = side === undefined ? '' : riderName(side);
  switch (steering) {
    case 'watching':
      return t`Watching. Only a rider's own person steers it.`;
    case 'elsewhere':
      return t`You ride ${name} from another of your devices.`;
    case 'away':
      return t`Reconnecting. Steering is unavailable until the arena syncs.`;
    case 'finished':
      return t`The Light Cycles game is finished.`;
    case 'round-over':
      return t`The round result is showing. The next round starts soon.`;
    case 'crashed':
      return t`${name} has crashed in this round. Watch until the next round.`;
    case 'countdown':
      return t`Get ready: a turn chosen now takes effect on ${name}'s first step.`;
    case 'riding':
      return t`You ride ${name}.`;
  }
}

function steeringBrief(steering: LightCyclesSteering, name: string): string {
  switch (steering) {
    case 'watching':
      return t`You're watching.`;
    case 'elsewhere':
      return t`You ride ${name} on another device.`;
    case 'away':
      return t`Reconnecting…`;
    case 'finished':
      return t`The game is finished.`;
    case 'round-over':
      return t`The next round starts soon.`;
    case 'crashed':
      return t`${name} is out until the next round.`;
    case 'countdown':
      return t`Get ready to ride ${name}.`;
    case 'riding':
      return t`You ride ${name}.`;
  }
}

function riderList(sides: readonly GameSide[]): string {
  const [first, second, ...rest] = sides.map(riderName);
  if (first === undefined || second === undefined) return first ?? '';
  if (rest.length > 0) return [first, second, ...rest].join(', ');
  return t`${first} and ${second}`;
}

function steeringPhrase(
  state: LightCyclesState,
  controls: GameSimulationControls | undefined
): string {
  const sides = controls?.sides ?? [];
  if (sides.length <= 1) {
    const own = sides[0] ?? controls?.elsewhere?.[0];
    const name = own === undefined ? '' : riderName(own);
    return steeringBrief(steeringOf(state, controls, own), name);
  }
  const kinds = sides.map((side) => steeringOf(state, controls, side));
  const [kind] = kinds;
  if (kind !== undefined && kinds.every((each) => each === kind))
    return steeringBrief(kind, riderList(sides));
  return sides
    .map((side, index) => {
      const name = riderName(side);
      const each = kinds[index] ?? 'riding';
      return each === 'crashed'
        ? t`${name} is out.`
        : steeringBrief(each, name);
    })
    .join(' ');
}

export function steeringLine(
  state: LightCyclesState,
  controls: GameSimulationControls | undefined
): string | null {
  if (state.phase === 'completed') return null;
  if (state.phase === 'round-over') {
    const result = roundReport(state);
    return result === undefined
      ? null
      : [result.title, result.detail].filter(Boolean).join(' ');
  }
  return `${roundLabel(state)} · ${steeringPhrase(state, controls)}`;
}
