import { assert } from '@platform/assert-shared/singleton';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import type { SimulationInput } from '@platform/turn-game-shared/simulation';
import {
  anyPick,
  chosen,
  nextPick,
} from '@product/game-scenarios-harness/draws';
import type { ArcadeMatch } from './arcade-match';
import {
  hear,
  LONGEST_LEAD,
  report,
  resumeTwin,
  runTicks,
  submit,
  synchronize,
} from './arcade-match';
import { arcadeInputs } from './arcade-words';

const AFTER_THE_END_TICKS = 90;
const LONG_RALLY_TICKS = 1_500;
const LONG_RALLIES = 0.1;
const LEVELS = ['easy', 'medium', 'hard'] as const;
const JUNK: readonly unknown[] = [
  null,
  '',
  'up',
  0,
  [],
  {},
  { kind: 'direction' },
  { kind: 'direction', direction: 2 },
  { kind: 'direction', direction: Number.NaN },
  { kind: 'target', target: 1.01 },
  { kind: 'target', target: -0.01 },
  { round: 0, heading: 'up' },
  { round: 1, heading: 'sideways' },
  { round: 1.5, heading: 'up' },
];

type Stamped = Pick<SimulationInput<unknown>, 'playerId' | 'sequence' | 'tick'>;

export function going(match: ArcadeMatch): boolean {
  return (
    match.problems.length === 0 &&
    (match.outcome === null ||
      match.authority.committedTick() - match.outcome.tick <
        AFTER_THE_END_TICKS)
  );
}

function stamped(match: ArcadeMatch, side: GameSide, lead: number): Stamped {
  const last = match.stamps.get(side) ?? { sequence: 0, tick: 0 };
  const sequence = last.sequence + 1;
  const tick = Math.max(match.authority.committedTick() + lead, last.tick);
  match.stamps.set(side, { sequence, tick });
  return { playerId: side, sequence, tick };
}

const run = defineAction<ArcadeMatch, [number]>({
  name: 'run',
  enabled: going,
  weight: 3,
  sample: () => (rng) => [1 + (anyPick(rng) % 60)],
  act: (match, ticks) => {
    runTicks(match, ticks);
    match.note = 'ran';
  },
});

const steer = defineAction<ArcadeMatch, [number, number, number, number]>({
  name: 'steer',
  enabled: going,
  weight: 4,
  sample: () => (rng) => [
    anyPick(rng) % 4,
    anyPick(rng),
    1 + (anyPick(rng) % LONGEST_LEAD),
    anyPick(rng) % 14,
  ],
  act: (match, ...[seat, pick, lead, delay]) => {
    const side = chosen(match.sides, seat);
    const { simulation, authority } = match;
    const value = chosen(
      arcadeInputs(match.game, simulation, authority.current()),
      pick
    );
    match.note = submit(
      match,
      { ...stamped(match, side, lead), value: simulation.parseInput(value) },
      delay
    );
  },
});

function mash(match: ArcadeMatch, pick: number): void {
  const side = chosen(match.sides, pick);
  const { simulation, authority } = match;
  submit(
    match,
    {
      ...stamped(match, side, 1 + (pick % 5)),
      value: simulation.parseInput(
        chosen(
          arcadeInputs(match.game, simulation, authority.current()),
          nextPick(pick)
        )
      ),
    },
    pick % 11
  );
}

const everyoneSteers = defineAction<ArcadeMatch, [number, number]>({
  name: 'everyoneSteers',
  enabled: going,
  weight: 2,
  sample: () => (rng) => [4 + (anyPick(rng) % 20), anyPick(rng)],
  act: (match, turns, pick) => {
    let next = pick;
    for (let turn = 0; turn < turns && going(match); turn += 1) {
      next = nextPick(next);
      mash(match, next);
      runTicks(match, 1 + (next % 9));
    }
    match.note = 'steered';
  },
});

function botInput(match: ArcadeMatch, side: GameSide, level: number): void {
  const { simulation, authority } = match;
  const { bots, timing } = simulation;
  if (bots === undefined) return;
  const tick = authority.committedTick() + 1;
  const { tickRate } = timing;
  assert.positive(tickRate, 'a match runs at a tick rate');
  const deltaMs = 1000 / tickRate;
  const value = bots.input(authority.current(), side, chosen(LEVELS, level), {
    tick,
    deltaMs,
    elapsedMs: tick * deltaMs,
    random: match.random,
  });
  if (value === null) return;
  const parsed = simulation.parseInput(value);
  if (parsed === null)
    return report(match, {
      invariant: 'arcade.bots-steer-like-players',
      evidence: `${side} chose ${JSON.stringify(value)}`,
    });
  submit(match, { ...stamped(match, side, 1), value: parsed }, tick % 7);
}

const botsPlay = defineAction<ArcadeMatch, [number, number]>({
  name: 'botsPlay',
  enabled: (match) => going(match) && match.simulation.bots !== undefined,
  weight: 1.5,
  sample:
    ({ simulation: { rounds } }) =>
    (rng) => [
      anyPick(rng) % 3,
      rounds === undefined && rng.next() < LONG_RALLIES
        ? LONG_RALLY_TICKS
        : 60 + (anyPick(rng) % 240),
    ],
  act: (match, level, ticks) => {
    for (let tick = 0; tick < ticks && going(match); tick += 1) {
      for (const side of match.sides) botInput(match, side, level);
      runTicks(match, 1);
    }
    match.note = 'bots played';
  },
});

const badInput = defineAction<ArcadeMatch, [number, number]>({
  name: 'badInput',
  enabled: going,
  weight: 1,
  sample: () => (rng) => [anyPick(rng) % 4, anyPick(rng)],
  act: (match, seat, pick) => {
    const side = chosen(match.sides, seat);
    const { simulation, authority } = match;
    const now = authority.committedTick();
    const [value] = arcadeInputs(match.game, simulation, authority.current());
    const used = match.taken.get(side);
    const input = {
      playerId: side,
      sequence: (match.stamps.get(side)?.sequence ?? 0) + 1,
      tick: now + 1,
      value: simulation.parseInput(value),
    };
    const refused = [
      { ...input, tick: now },
      { ...input, tick: now + simulation.timing.maxInputLeadTicks + 1 },
      { ...input, tick: now + 0.5 },
      { ...input, sequence: 0 },
      ...(used === undefined ? [] : [{ ...input, sequence: used }]),
    ];
    const tried = chosen(refused, pick);
    match.note = submit(match, tried, 0);
    if (match.note === 'accepted')
      report(match, {
        invariant: 'arcade.impossible-inputs-are-refused',
        evidence: `${JSON.stringify(tried)} at tick ${String(now)}`,
      });
    const { junk } = chosen(
      [...JUNK, ...match.game.simulationFixtures.refusedInputs].map(
        (value) => ({ junk: value })
      ),
      pick
    );
    if (simulation.parseInput(junk) !== null)
      report(match, {
        invariant: 'arcade.impossible-inputs-are-refused',
        evidence: `${JSON.stringify(junk)} was read as an input`,
      });
  },
});

const duplicateInput = defineAction<ArcadeMatch, [number]>({
  name: 'duplicateInput',
  enabled: (match) => going(match) && match.pending.length > 0,
  sample: () => (rng) => [anyPick(rng)],
  act: (match, pick) => {
    const sent = chosen(match.pending, pick);
    const result = match.authority.enqueue({ ...sent });
    match.duplicateInputs++;
    match.note = result.accepted ? 'accepted twice' : result.reason;
    if (result.accepted)
      report(match, {
        invariant: 'arcade.impossible-inputs-are-refused',
        evidence: `accepted twice: ${JSON.stringify(sent)}`,
      });
  },
});

const resume = defineAction<ArcadeMatch>({
  name: 'resume',
  enabled: going,
  weight: 0.7,
  act: (match) => {
    resumeTwin(match);
    match.note = 'resumed';
  },
});

const catchUp = defineAction<ArcadeMatch, [number]>({
  name: 'catchUp',
  enabled: going,
  weight: 0.7,
  sample: () => (rng) => [anyPick(rng) % 4],
  act: (match, index) => {
    const device = chosen(match.devices, index);
    hear(match, device, Number.POSITIVE_INFINITY);
    synchronize(match, device);
    match.note = 'caught up';
  },
});

const leave = defineAction<ArcadeMatch, [number]>({
  name: 'leave',
  enabled: (match) =>
    going(match) &&
    match.outcome === null &&
    match.simulation.disconnection?.policy === 'continue',
  weight: 0.15,
  sample: () => (rng) => [anyPick(rng) % 4],
  act: (match, seat) => {
    const { disconnection } = match.simulation;
    if (disconnection?.policy !== 'continue') return;
    const side = chosen(match.sides, seat);
    match.authority.rebase(
      disconnection.retire(match.authority.current(), side)
    );
    match.twin.rebase(disconnection.retire(match.twin.current(), side));
    match.kept.clear();
    for (const device of match.devices) synchronize(match, device);
    match.note = 'left';
  },
});

export const ARCADE_ACTIONS = [
  run,
  steer,
  everyoneSteers,
  botsPlay,
  badInput,
  duplicateInput,
  resume,
  catchUp,
  leave,
] as const;
