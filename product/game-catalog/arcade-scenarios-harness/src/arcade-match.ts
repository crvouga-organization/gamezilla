import { present } from '@platform/assert-shared/present';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { gameSides } from '@platform/turn-game-shared/game-rules';
import type { RegisteredSimulation } from '@platform/turn-game-shared/game-simulation';
import type {
  SimulationInput,
  SimulationSnapshot,
} from '@platform/turn-game-shared/simulation';
import { drawsFrom } from '@product/game-scenarios-harness/draws';
import type { SimulationHarnessGame } from '@product/game-session-harness/harness-game';
import type { RollbackTimeline } from '@product/game-simulation-shared/rollback-timeline';
import { FixedStepSimulation } from '@product/game-simulation-shared/simulation-engine';
import { replicaTimeline } from '@product/game-simulation-shared/simulation-replica-origin';
import type { MatchChoice } from './arcade-words';
import { passCountdown, startingPosition } from './arcade-words';

export type ArcadeFault = {
  readonly simulation?: (
    simulation: RegisteredSimulation
  ) => RegisteredSimulation;
  readonly resume?: (
    saved: SimulationSnapshot<unknown>
  ) => SimulationSnapshot<unknown>;
};

type Relayed = {
  readonly input: SimulationInput<unknown>;
  readonly at: number;
};

export type ArcadeDevice = {
  readonly side: GameSide;
  timeline: RollbackTimeline<unknown, unknown>;
  waiting: Relayed[];
};

type Outcome = { readonly tick: number; readonly text: string };

export type Problem = {
  readonly invariant: string;
  readonly evidence: string;
  readonly claim?: string;
};

export type Moment = {
  readonly tick: number;
  readonly before: unknown;
  readonly after: unknown;
  readonly inputs: readonly SimulationInput<unknown>[];
};

export type Broken = { readonly claim: string; readonly evidence: string };

export type TickRule = {
  readonly id: string;
  readonly holds: (
    moment: Moment,
    simulation: RegisteredSimulation
  ) => Broken | null;
};

export type ArcadeMatch = {
  readonly game: SimulationHarnessGame;
  readonly fault: ArcadeFault;
  readonly simulation: RegisteredSimulation;
  readonly seed: string;
  readonly start: string;
  readonly sides: readonly GameSide[];
  readonly authority: FixedStepSimulation<unknown, unknown>;
  twin: FixedStepSimulation<unknown, unknown>;
  readonly devices: readonly ArcadeDevice[];
  readonly kept: Map<number, string>;
  readonly pending: SimulationInput<unknown>[];
  readonly stamps: Map<
    GameSide,
    { readonly sequence: number; readonly tick: number }
  >;
  readonly taken: Map<string, number>;
  readonly random: () => number;
  readonly problems: Problem[];
  readonly rules: readonly TickRule[];
  applied: readonly SimulationInput<unknown>[];
  outcome: Outcome | null;
  duplicateInputs: number;
  note: string;
};

export const LONGEST_LEAD = 9;
const REMEMBERED_TICKS = 40;
const DEVICE_TICKS = 4;

function engine(
  simulation: RegisteredSimulation,
  state: unknown,
  seed: string
): FixedStepSimulation<unknown, unknown> {
  return new FixedStepSimulation(state, simulation.step, {
    ...simulation.timing,
    seed,
  });
}

export function decoded(
  simulation: RegisteredSimulation,
  text: string
): unknown {
  return present(
    simulation.codec.decode(text) ?? undefined,
    'an encoded state can be read back'
  );
}

export function openMatch(
  game: SimulationHarnessGame,
  fault: ArcadeFault,
  choice: MatchChoice,
  rules: readonly TickRule[]
): ArcadeMatch {
  const { registration } = game.shared;
  const registered = present(
    registration.simulation,
    'an arcade game registers its simulation'
  );
  const simulation = fault.simulation?.(registered) ?? registered;
  const seed = `match-${String(choice.seed)}`;
  const start = startingPosition(game, simulation, choice, seed);
  const sides = gameSides(registration.rules);
  const base = { tick: 0, state: decoded(simulation, start), acknowledged: {} };
  const match: ArcadeMatch = {
    game,
    fault,
    simulation,
    seed,
    start,
    sides,
    authority: engine(simulation, base.state, seed),
    twin: engine(simulation, decoded(simulation, start), seed),
    devices: sides.map((side) => ({
      side,
      timeline: replicaTimeline(simulation, { seed, bots: [] }, base),
      waiting: [],
    })),
    kept: new Map([[0, start]]),
    pending: [],
    stamps: new Map(),
    taken: new Map(),
    random: drawsFrom(choice.seed),
    problems: [],
    rules,
    applied: [],
    outcome: null,
    note: 'open',
    duplicateInputs: 0,
  };
  match.authority.subscribeTicks((_tick, inputs) => {
    match.applied = inputs;
  });
  if (choice.underway)
    passCountdown(simulation, {
      current: () => match.authority.current(),
      tick: () => runTicks(match, 1),
    });
  return match;
}

export function resumeTwin(match: ArcadeMatch): void {
  const { simulation, seed, pending } = match;
  const saved = match.twin.snapshot();
  const { tick, state, acknowledged } = match.fault.resume?.(saved) ?? saved;
  const text = simulation.codec.encode(state);
  simulation.codec.encode(decoded(simulation, match.start));
  const twin = engine(simulation, decoded(simulation, text), seed);
  twin.restore({ tick, state: decoded(simulation, text), acknowledged });
  for (const input of pending) if (input.tick > tick) twin.enqueue(input);
  match.twin = twin;
}

function insert(
  match: ArcadeMatch,
  device: ArcadeDevice,
  input: SimulationInput<unknown>
): void {
  if (device.timeline.insert(input) !== 'full') return;
  synchronize(match, device);
  device.timeline.insert(input);
}

export function submit(
  match: ArcadeMatch,
  input: SimulationInput<unknown>,
  delay: number
): string {
  const result = match.authority.enqueue(input);
  if (!result.accepted) return result.reason;
  match.taken.set(input.playerId, input.sequence);
  match.twin.enqueue(input);
  match.pending.push(input);
  for (const device of match.devices) {
    if (device.side === input.playerId) insert(match, device, input);
    else
      device.waiting.push({
        input,
        at: match.authority.committedTick() + delay,
      });
  }
  return 'accepted';
}

export function hear(
  match: ArcadeMatch,
  device: ArcadeDevice,
  tick: number
): void {
  const due = device.waiting.filter(({ at }) => at <= tick);
  if (due.length === 0) return;
  device.waiting = device.waiting.filter(({ at }) => at > tick);
  for (const { input } of due) insert(match, device, input);
}

export function synchronize(match: ArcadeMatch, device: ArcadeDevice): void {
  const { simulation, authority } = match;
  const { tick, state, acknowledged } = authority.snapshot();
  const text = simulation.codec.encode(state);
  device.timeline.rebase({
    tick,
    state: decoded(simulation, text),
    acknowledged,
  });
  device.timeline.advanceTo(tick);
}

export function report(match: ArcadeMatch, problem: Problem): void {
  if (match.problems.every(({ invariant }) => invariant !== problem.invariant))
    match.problems.push(problem);
}

function storedText(match: ArcadeMatch, tick: number): string {
  try {
    return match.simulation.codec.encode(match.authority.current());
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    report(match, {
      invariant: 'arcade.every-moment-can-be-stored',
      evidence: `${reason} at tick ${String(tick)}: ${JSON.stringify(match.authority.current())}`,
    });
    return '';
  }
}

function remember(match: ArcadeMatch, tick: number, text: string): void {
  match.kept.set(tick, text);
  match.kept.delete(tick - REMEMBERED_TICKS);
  const result = match.simulation.result(match.authority.current());
  if (result === null || match.outcome !== null) return;
  match.outcome = { tick, text: JSON.stringify(result) };
}

function follow(match: ArcadeMatch, device: ArcadeDevice, tick: number): void {
  const window = match.simulation.timing.maxInputLeadTicks;
  const behind = tick - device.timeline.confirmedTick();
  if (behind >= window - LONGEST_LEAD - DEVICE_TICKS) {
    hear(match, device, Number.POSITIVE_INFINITY);
    synchronize(match, device);
  }
  device.timeline.advanceTo(tick);
  hear(match, device, tick);
}

function forgetPast({ pending, authority }: ArcadeMatch): void {
  const now = authority.committedTick();
  const ahead = pending.filter((input) => input.tick > now);
  pending.length = 0;
  pending.push(...ahead);
}

function keepRules(match: ArcadeMatch, moment: Moment): void {
  for (const { id, holds } of match.rules) {
    const broken = holds(moment, match.simulation);
    if (broken !== null)
      report(match, {
        invariant: id,
        claim: broken.claim,
        evidence: `${broken.evidence} (tick ${String(moment.tick)})`,
      });
  }
}

function runOneTick(match: ArcadeMatch): void {
  const { authority, simulation, twin } = match;
  const before = authority.current();
  match.applied = [];
  authority.advanceTicks(1);
  twin.advanceTicks(1);
  const tick = authority.committedTick();
  keepRules(match, {
    tick,
    before,
    after: authority.current(),
    inputs: match.applied,
  });
  const text = storedText(match, tick);
  if (text === '') return;
  const other = simulation.codec.encode(twin.current());
  if (other !== text)
    report(match, {
      invariant: 'arcade.same-inputs-give-the-same-game',
      evidence: `at tick ${String(tick)} one server has ${text} and the other ${other}`,
    });
  remember(match, tick, text);
  if (tick % DEVICE_TICKS === 0)
    for (const device of match.devices) follow(match, device, tick);
}

export function runTicks(match: ArcadeMatch, ticks: number): void {
  for (let count = 0; count < ticks; count += 1) {
    if (match.problems.length > 0) return;
    runOneTick(match);
  }
  forgetPast(match);
}

export function settleMatch(match: ArcadeMatch): void {
  const now = match.authority.committedTick();
  const through = Math.max(now, ...match.pending.map(({ tick }) => tick));
  runTicks(match, through - now);
  if (match.problems.length > 0) return;
  for (const device of match.devices) {
    hear(match, device, Number.POSITIVE_INFINITY);
    device.timeline.confirm(through);
  }
}
