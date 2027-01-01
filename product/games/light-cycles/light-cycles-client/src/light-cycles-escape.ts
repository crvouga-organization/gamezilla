import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import {
  initialDrive,
  prepareDrive,
} from '@product/light-cycles-shared/light-cycles-arcade';
import {
  LIGHT_CYCLES_CONFIG,
  type LightCyclesSeat,
  lightCyclesConfig,
  movementTicksFor,
} from '@product/light-cycles-shared/light-cycles-config';
import {
  type LightCyclesHeading,
  legalHeadings,
} from '@product/light-cycles-shared/light-cycles-heading';
import type { LightCyclesInput } from '@product/light-cycles-shared/light-cycles-input';
import {
  lightCyclesMode,
  lightCyclesPositionCodec,
} from '@product/light-cycles-shared/light-cycles-position';
import {
  type LightCyclesRider,
  type LightCyclesState,
  lightCyclesRider,
} from '@product/light-cycles-shared/light-cycles-state';
import { createLightCyclesStep } from '@product/light-cycles-shared/light-cycles-step';
import { isValidLightCyclesState } from '@product/light-cycles-shared/light-cycles-validate';

type Move = {
  readonly seat: LightCyclesSeat;
  readonly heading: LightCyclesHeading;
  readonly drive?: LightCyclesInput['drive'];
};

export type LightCyclesEscape = NonNullable<
  ReturnType<typeof lightCyclesEscape>
>;

const step = createLightCyclesStep(LIGHT_CYCLES_CONFIG);

function advance(state: LightCyclesState, commands: readonly Move[] = []) {
  const tick = state.phaseTick + 1;
  assert.positiveInteger(LIGHT_CYCLES_CONFIG.tickRate, 'simulation tick rate');
  const deltaMs = 1000 / LIGHT_CYCLES_CONFIG.tickRate;
  const inputs = commands.map(({ seat, ...value }, i) => ({
    playerId: seat,
    value: { ...value, round: state.round },
    tick,
    sequence: i + 1,
  }));
  return step(state, inputs, {
    tick,
    deltaMs,
    elapsedMs: tick * deltaMs,
    random: () => 0,
  });
}

// A crash can erase the attempted heading. A rider that actually moved
// retains it, including on the second cell of a boost.
function possibleHeadings(rider: LightCyclesRider, end: LightCyclesRider) {
  const locked = rider.turns[0];
  const headings = locked ? [locked] : legalHeadings(rider.heading);
  return end.x === rider.x && end.y === rider.y
    ? headings
    : headings.filter((heading) => heading === end.heading);
}

function possibleMoves(
  state: LightCyclesState,
  rider: LightCyclesRider,
  end: LightCyclesRider
) {
  const moves: Move[] = [];
  for (const heading of possibleHeadings(rider, end)) {
    const seat = rider.seat;
    if (!state.powers) {
      moves.push({ seat, heading });
      continue;
    }
    // Only drive preparation spends or recharges energy. Consider both
    // overrides and the previously queued command, even for a bot.
    const prior = rider.drive ?? initialDrive;
    const applied = new Set<typeof prior.command>();
    for (const command of [prior.command, 'boost', 'brake'] as const) {
      const prepared = prepareDrive(state, {
        ...rider,
        heading,
        drive: { ...prior, command },
      });
      const drive = present(prepared.drive, 'active drive');
      if (drive.energy !== end.drive?.energy || applied.has(drive.command))
        continue;
      applied.add(drive.command);
      moves.push(
        command === 'idle'
          ? { seat, heading }
          : { seat, heading, drive: command }
      );
    }
  }
  return moves;
}

function combinations(state: LightCyclesState, observed: LightCyclesState) {
  let sets: Move[][] = [[]];
  for (const [index, rider] of state.riders.entries()) {
    if (!rider.alive) continue;
    const end = present(observed.riders[index], 'matching seat');
    const moves = possibleMoves(state, rider, end);
    sets = sets.flatMap((set) => moves.map((move) => [...set, move]));
  }
  return sets;
}

function movement(
  state: LightCyclesState,
  moves: readonly Move[],
  atStep?: LightCyclesState
) {
  const commands: Move[] = [];
  for (const move of moves) {
    const { seat, heading } = move;
    const rider = present(lightCyclesRider(state, seat), 'moving rider');
    if (move.drive) commands.push(move);
    if (!rider.turns.length && heading !== rider.heading)
      commands.push({ seat, heading });
    // The second queued turn can remain visible after a turn is consumed.
    if (atStep && heading !== rider.heading && !rider.turns[1]) {
      const queued = lightCyclesRider(atStep, seat)?.turns[0];
      if (queued) commands.push({ seat, heading: queued });
    }
  }
  return advance(state, commands);
}

function laterCommands(state: LightCyclesState, observed: LightCyclesState) {
  const commands: Move[] = [];
  for (const rider of observed.riders) {
    const { seat, heading } = rider;
    const prior = present(lightCyclesRider(state, seat), 'observed rider');
    for (const next of rider.turns.slice(prior.turns.length))
      commands.push({ seat, heading: next });
    const drive = rider.drive?.command;
    if (drive && drive !== 'idle') commands.push({ seat, heading, drive });
  }
  return commands;
}

function elapsedAfterMove(
  before: LightCyclesState,
  after: LightCyclesState,
  ticks: number
) {
  const cadence = movementTicksFor(before.speed);
  assert.positiveInteger(cadence, 'ticks per movement');
  const extra = ticks - (cadence - (before.phaseTick % cadence));
  if (!Number.isSafeInteger(ticks) || extra < 0) return null;
  // The result clock starts at zero. It can establish the exact step even
  // when the first received round result is several ticks late.
  if (after.phase === 'round-over')
    return extra === after.phaseTick ? extra : null;
  return extra < cadence ? extra : null;
}

function verifiedMoves(
  ready: LightCyclesState,
  after: LightCyclesState,
  extra: number,
  matches: (result: LightCyclesState) => boolean
) {
  let match: Move[] | undefined;
  for (const moves of combinations(ready, after)) {
    let result = movement(ready, moves, extra ? undefined : after);
    if (result.phase !== after.phase) continue;
    for (let i = 0; i < extra; i++)
      result = advance(result, i === 0 ? laterCommands(result, after) : []);
    if (!matches(result)) continue;
    if (match) return null;
    match = moves;
  }
  return match;
}

function readPositions(from: string, to: string) {
  const count = ([2, 3, 4] as const).find((size) =>
    from.startsWith(`${lightCyclesMode(size).id}:`)
  );
  if (!count) return null;
  const codec = lightCyclesPositionCodec(count);
  const before = codec.decode(from);
  const after = codec.decode(to);
  if (
    !before ||
    !after ||
    before.phase !== 'running' ||
    before.round !== after.round ||
    before.glide !== undefined ||
    after.glide !== undefined
  )
    return null;
  return { before, after, codec };
}

function otherDirections(
  ready: LightCyclesState,
  rider: LightCyclesRider,
  moves: Move[],
  own: Move
) {
  const config = lightCyclesConfig(ready);
  const alternatives = [];
  for (const heading of legalHeadings(rider.heading)) {
    if (heading === own.heading) continue;
    const trial = moves.map((move) =>
      move === own ? { ...own, heading } : move
    );
    const next = movement(ready, trial);
    if (!isValidLightCyclesState(next, config)) return null;
    const { x, y } = present(
      lightCyclesRider(next, rider.seat),
      'rider after a turn'
    );
    const crash =
      next.crashes.find((event) => event.seat === rider.seat)?.cause ?? null;
    if (crash === 'retired') return null;
    alternatives.push({ heading, x, y, crash });
  }
  return alternatives;
}

/**
 * Compare two confirmed positions from the same rider and session. Only a
 * unique replay of the complete public position can justify trying a turn.
 */
export function lightCyclesEscape(
  seat: LightCyclesSeat,
  from: string,
  to: string,
  ticks: number
) {
  const positions = readPositions(from, to);
  if (!positions) return null;
  const { before, after, codec } = positions;
  const rider = lightCyclesRider(before, seat);
  const crash = after.crashes.find((event) => event.seat === seat);
  if (
    !rider?.alive ||
    rider.turns.length ||
    !crash ||
    crash.cause === 'retired'
  )
    return null;
  const extra = elapsedAfterMove(before, after, ticks);
  if (extra === null) return null;
  const config = lightCyclesConfig(before);
  let ready = before;
  for (let i = 1; i < ticks - extra; i++) ready = advance(ready);
  const match = verifiedMoves(
    ready,
    after,
    extra,
    (result) =>
      isValidLightCyclesState(result, config) && codec.encode(result) === to
  );
  if (!match) return null;
  const own = present(
    match.find((move) => move.seat === seat),
    'verified move'
  );
  const alternatives = otherDirections(ready, rider, match, own);
  if (!alternatives) return null;
  return {
    round: before.round,
    seat,
    from: { x: rider.x, y: rider.y, heading: rider.heading },
    attempted: own.heading,
    alternatives,
  };
}
