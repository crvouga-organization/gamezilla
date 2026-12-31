import { present } from '@platform/assert-shared/present';
import { stepCell } from '@product/light-cycles-shared/light-cycles-heading';
import {
  EMPTY_CELL,
  type LightCyclesRider,
  type LightCyclesState,
  trailMark,
} from '@product/light-cycles-shared/light-cycles-state';

export type ArenaSample = {
  readonly revision: number;
  readonly tick: number;
  readonly state: LightCyclesState;
  readonly encoded: string;
  readonly acknowledged: Readonly<Record<string, number>>;
};

export type ArenaViolation = {
  readonly claim: string;
  readonly detail: string;
};

const MOVEMENT_TICKS = 3;
const playing = (state: LightCyclesState) =>
  state.phase === 'countdown' || state.phase === 'running';

function violation(claim: string, detail: string): ArenaViolation {
  return { claim, detail };
}

function placementViolations(
  state: LightCyclesState,
  rider: LightCyclesRider
): ArenaViolation[] {
  const at = `${rider.x},${rider.y}`;
  if (
    rider.x < 0 ||
    rider.y < 0 ||
    rider.x >= state.width ||
    rider.y >= state.height
  )
    return [
      violation(
        'a rider is outside the arena',
        `${rider.seat} is outside the arena at ${at}`
      ),
    ];
  if (state.trails[rider.y * state.width + rider.x] !== trailMark(rider.seat))
    return [
      violation(
        'a rider is not on its own trail',
        `${rider.seat} is not on its own trail at ${at}`
      ),
    ];
  return [];
}

export function arenaViolations(sample: ArenaSample): ArenaViolation[] {
  const { state } = sample;
  const problems: ArenaViolation[] = [];
  const cells = new Set<string>();
  for (const rider of state.riders) {
    if (!rider.alive) continue;
    const at = `${rider.x},${rider.y}`;
    problems.push(...placementViolations(state, rider));
    if (cells.has(at))
      problems.push(
        violation(
          'two alive riders share a cell',
          `two alive riders share ${at}`
        )
      );
    cells.add(at);
  }
  const finished = state.round - (playing(state) ? 1 : 0);
  const scored = state.scores.reduce((sum, score) => sum + score, 0);
  if (scored > finished)
    problems.push(
      violation(
        'round wins exceed finished rounds',
        `${scored} round wins after ${finished} finished rounds`
      )
    );
  return problems.map(({ claim, detail }) =>
    violation(claim, `revision ${sample.revision}: ${detail}`)
  );
}

type Steps = { readonly count: number; readonly exact: boolean };

function movementSteps(a: ArenaSample, b: ArenaSample): Steps {
  if (a.state.phase === 'running' && b.state.phase === 'running')
    return {
      count:
        Math.floor(b.state.phaseTick / MOVEMENT_TICKS) -
        Math.floor(a.state.phaseTick / MOVEMENT_TICKS),
      exact: true,
    };
  if (!playing(a.state)) return { count: 0, exact: false };
  return { count: Math.ceil((b.tick - a.tick) / MOVEMENT_TICKS), exact: false };
}

function newCells(a: LightCyclesState, b: LightCyclesState, mark: string) {
  let count = 0;
  for (let index = 0; index < b.trails.length; index++)
    if (b.trails[index] === mark && a.trails[index] !== mark) count++;
  return count;
}

function trailViolations(
  a: LightCyclesState,
  b: LightCyclesState
): ArenaViolation[] {
  for (let index = 0; index < a.trails.length; index++)
    if (a.trails[index] !== EMPTY_CELL && b.trails[index] !== a.trails[index])
      return [
        violation(
          'a trail cell changed within a round',
          `the trail cell ${index} changed within round ${a.round}`
        ),
      ];
  return [];
}

function courseViolations(
  before: LightCyclesRider,
  after: LightCyclesRider,
  steps: number
): ArenaViolation[] {
  if (steps === 0 && after.heading !== before.heading)
    return [
      violation(
        'a rider turned without a movement step',
        `${after.seat} turned without a movement step`
      ),
    ];
  if (steps !== 1) return [];
  const ahead = stepCell(before, after.heading);
  return ahead.x !== after.x || ahead.y !== after.y
    ? [
        violation(
          'a rider left its heading next cell',
          `${after.seat} left its heading's next cell`
        ),
      ]
    : [];
}

function riderMoveViolations(
  before: LightCyclesRider,
  after: LightCyclesRider,
  { count: steps, exact }: Steps
): ArenaViolation[] {
  const problems: ArenaViolation[] = [];
  if (after.alive && !before.alive)
    problems.push(
      violation(
        'a rider came back to life within a round',
        `${after.seat} came back to life within a round`
      )
    );
  if (!before.alive || !after.alive) return problems;
  const distance = Math.abs(after.x - before.x) + Math.abs(after.y - before.y);
  if (distance > steps)
    problems.push(
      violation(
        'a rider moved too far in one step',
        `${after.seat} moved ${distance} cells in ${steps} steps`
      )
    );
  if (!exact) return problems;
  return [...problems, ...courseViolations(before, after, steps)];
}

function queuedViolations(
  before: LightCyclesRider,
  after: LightCyclesRider,
  applied: number
): ArenaViolation[] {
  return after.turns.length > before.turns.length + applied
    ? [
        violation(
          'a rider queued more turns than it sent',
          `${after.seat} queued more turns than it sent`
        ),
      ]
    : [];
}

function unsentCourseViolations(
  before: LightCyclesRider,
  after: LightCyclesRider
): ArenaViolation[] {
  const drained = before.turns.slice(before.turns.length - after.turns.length);
  const known = [before.heading, ...before.turns];
  return drained.join() === after.turns.join() && known.includes(after.heading)
    ? []
    : [
        violation(
          'a rider changed course with no command of its own',
          `${after.seat} changed course with no command of its own`
        ),
      ];
}

function commandViolations(
  a: ArenaSample,
  b: ArenaSample,
  before: LightCyclesRider,
  after: LightCyclesRider
): ArenaViolation[] {
  if (!before.alive || !after.alive || !playing(a.state) || !playing(b.state))
    return [];
  const applied =
    (b.acknowledged[after.seat] ?? 0) - (a.acknowledged[after.seat] ?? 0);
  if (applied < 0)
    return [
      violation(
        'a rider acknowledgment went back',
        `${after.seat}'s acknowledgment went back`
      ),
    ];
  if (applied > 0) return queuedViolations(before, after, applied);
  return unsentCourseViolations(before, after);
}

function scoreViolations(
  a: LightCyclesState,
  b: LightCyclesState
): ArenaViolation[] {
  const problems: ArenaViolation[] = [];
  b.scores.forEach((score, index) => {
    if (score < (a.scores[index] ?? 0))
      problems.push(
        violation(
          'round wins went down',
          `${b.seats[index]}'s round wins went down`
        )
      );
  });
  const sum = (state: LightCyclesState) =>
    state.scores.reduce((total, score) => total + score, 0);
  const finished = (state: LightCyclesState) =>
    state.round - (playing(state) ? 1 : 0);
  if (sum(b) - sum(a) > finished(b) - finished(a))
    problems.push(
      violation(
        'a round was scored more than once',
        'a round was scored more than once'
      )
    );
  return problems;
}

function timeViolations(a: ArenaSample, b: ArenaSample): ArenaViolation[] {
  const { round, phase, phaseTick } = a.state;
  if (b.state.round !== round || b.state.phase !== phase) return [];
  if (phase === 'completed') return [];
  const passed = b.tick - a.tick;
  const played = b.state.phaseTick - phaseTick;
  return passed === played
    ? []
    : [
        violation(
          'the arena and its clock disagree',
          `the arena played ${played} ticks of the ${phase} phase while ${passed} passed`
        ),
      ];
}

export function transitionViolations(
  a: ArenaSample,
  b: ArenaSample
): ArenaViolation[] {
  const problems: ArenaViolation[] = [];
  if (b.tick < a.tick)
    problems.push(
      violation('the published tick went back', 'the published tick went back')
    );
  if (b.state.round < a.state.round)
    problems.push(violation('the round went back', 'the round went back'));
  if (a.state.phase === 'completed' && b.encoded !== a.encoded)
    problems.push(
      violation('a completed game changed', 'a completed game changed')
    );
  problems.push(...timeViolations(a, b), ...scoreViolations(a.state, b.state));
  if (b.state.round === a.state.round) {
    problems.push(...trailViolations(a.state, b.state));
    const steps = movementSteps(a, b);
    b.state.riders.forEach((after, index) => {
      const before = present(a.state.riders[index], 'a.state.riders[index]');
      problems.push(...riderMoveViolations(before, after, steps));
      problems.push(...commandViolations(a, b, before, after));
      const added = newCells(a.state, b.state, trailMark(after.seat));
      if (added > Math.max(0, steps.count))
        problems.push(
          violation(
            'a rider laid too many trail cells',
            `${after.seat} laid ${added} cells in ${steps.count} steps`
          )
        );
    });
  }
  return problems.map(({ claim, detail }) =>
    violation(claim, `revisions ${a.revision}→${b.revision}: ${detail}`)
  );
}
