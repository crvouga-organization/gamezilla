import { present } from '@platform/assert-shared/present';
import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import { defineProperty } from '@platform/test-runtime-shared/define-property';
import {
  simulationRoomGame,
  simulationRoomResult,
} from '@product/game-session-harness/simulation-room-fixture';
import {
  type ArenaSample,
  type ArenaViolation,
  arenaViolations,
  transitionViolations,
} from './light-cycles-arena-invariants';
import {
  FORGED_SEQUENCE_BASE,
  type LightCyclesAbsence,
  type LightCyclesWorld,
} from './light-cycles-network-world';
import {
  decodeArena,
  LIGHT_CYCLES_RIDERS,
  LIGHT_CYCLES_TIMING,
} from './light-cycles-quad';
import type { Emission } from './light-cycles-wire-tap';

const GRACE_TICKS = 90;
const ALL_AWAY_CANCEL_MS = 30_000;
const RIDER_COUNT = Object.keys(LIGHT_CYCLES_RIDERS).length;
const ticksIn = (ms: number) =>
  Math.floor((ms * LIGHT_CYCLES_TIMING.tickRate) / 1000);

function fail(problems: readonly ArenaViolation[]): void {
  const first = problems[0];
  if (first === undefined) return;
  throw new BrokenContract(
    first.claim,
    problems
      .slice(0, 5)
      .map((problem) => problem.detail)
      .join('\n')
  );
}

const samples = new WeakMap<Emission, ArenaSample>();

export function sampleOf(emission: Emission): ArenaSample {
  const known = samples.get(emission);
  if (known !== undefined) return known;
  const state = decodeArena(emission.state);
  if (state === null)
    throw new BrokenContract(
      'a publication is not a valid Quad arena',
      `revision ${emission.revision} is not a Quad arena`
    );
  const sample = {
    revision: emission.revision,
    tick: emission.tick,
    state,
    encoded: emission.state,
    acknowledged: emission.acknowledged,
  };
  samples.set(emission, sample);
  return sample;
}

function forgedAcknowledged(emission: Emission): ArenaViolation[] {
  return Object.entries(emission.acknowledged)
    .filter(([, sequence]) => sequence >= FORGED_SEQUENCE_BASE)
    .map(([seat, sequence]) => ({
      claim: 'the arena acknowledged a forged command',
      detail: `revision ${emission.revision}: ${seat} acknowledged forged command ${sequence}`,
    }));
}

type ArenaModel = { seen: number; readonly last: Map<string, ArenaSample> };

export const authoritativeArena = defineProperty({
  name: 'authoritative-arena',
  setup: (): ArenaModel => ({ seen: 0, last: new Map() }),
  check: (world: LightCyclesWorld, model: ArenaModel) => {
    const problems: ArenaViolation[] = [];
    for (const emission of world.tap.emissions.slice(model.seen)) {
      const sample = sampleOf(emission);
      if (emission.paused)
        problems.push({
          claim: 'the arena paused',
          detail: `revision ${emission.revision} paused the arena`,
        });
      problems.push(
        ...forgedAcknowledged(emission),
        ...arenaViolations(sample)
      );
      const previous = model.last.get(emission.epoch);
      if (previous !== undefined && sample.revision < previous.revision)
        continue;
      if (previous !== undefined)
        problems.push(...transitionViolations(previous, sample));
      model.last.set(emission.epoch, sample);
    }
    model.seen = world.tap.emissions.length;
    fail(problems);
    return model;
  },
});

function stalledMs(world: LightCyclesWorld, from: number, to: number) {
  return world.stalls.reduce(
    (total, stall) =>
      total +
      Math.max(0, Math.min(to, stall.toMs) - Math.max(from, stall.fromMs)),
    0
  );
}

function absenceTickBound(absence: LightCyclesAbsence): number {
  return (
    absence.tickBefore + ticksIn(absence.leftAtMs - absence.tickBeforeAtMs) + 2
  );
}

function emissionsWhileAway(
  world: LightCyclesWorld,
  absence: LightCyclesAbsence,
  end: number
): Emission[] {
  return world.tap.emissions.filter(
    (emission) => emission.atMs >= absence.leftAtMs && emission.atMs < end
  );
}

function ridingPastGraceViolations(
  absence: LightCyclesAbsence,
  emissions: readonly Emission[],
  retireBy: number
): ArenaViolation[] {
  return emissions.flatMap((emission) => {
    const state = sampleOf(emission).state;
    const rider = present(
      state.riders.find((item) => item.seat === absence.seat),
      'state.riders.find((item) => item.seat === absence.seat)'
    );
    const playing = state.phase === 'countdown' || state.phase === 'running';
    return emission.tick >= retireBy && playing && rider.alive
      ? [
          {
            claim: 'an absent rider kept riding past its grace period',
            detail: `${absence.seat} still rides at tick ${emission.tick} after its grace (by ${retireBy})`,
          },
        ]
      : [];
  });
}

function gameIsOver(world: LightCyclesWorld): boolean {
  const latest = world.tap.latest();
  return (
    (latest !== null && sampleOf(latest).state.phase === 'completed') ||
    simulationRoomResult(world.kit.server.getCommittedState()) !== null
  );
}

function stalledWhileAwayViolations(
  world: LightCyclesWorld,
  absence: LightCyclesAbsence,
  end: number,
  newest: number
): ArenaViolation[] {
  const riding =
    end - absence.leftAtMs - stalledMs(world, absence.leftAtMs, end);
  if (
    !gameIsOver(world) &&
    riding >= 300 &&
    newest < absence.tickBefore + ticksIn(riding) - 8
  ) {
    const latest = world.tap.latest();
    console.log(
      'STALLCHECK',
      JSON.stringify({
        seat: absence.seat,
        now: world.session.ports.clock.now(),
        leftAtMs: absence.leftAtMs,
        tickBefore: absence.tickBefore,
        newest,
        riding,
        latestTick: latest?.tick ?? null,
        latestAt: latest?.atMs ?? null,
        pubs: world.tap.emissions.length,
        last: world.tap.emissions.slice(-5).map((e) => ({
          tick: e.tick,
          at: e.atMs,
          rec: e.recipients,
        })),
      })
    );
    return [
      {
        claim: 'the arena stalled while a rider was away',
        detail: `the arena stalled while ${absence.seat} was away (${newest - absence.tickBefore} ticks in ${riding} ms)`,
      },
    ];
  }
  return [];
}

function allAwayCancelAtMs(world: LightCyclesWorld): number | null {
  const now = world.session.ports.clock.now();
  const events: { readonly at: number; readonly delta: number }[] = [];
  for (const absence of world.absences) {
    events.push({ at: absence.leftAtMs, delta: 1 });
    events.push({ at: absence.returnedAtMs ?? now, delta: -1 });
  }
  events.sort((a, b) => a.at - b.at || a.delta - b.delta);
  let away = 0;
  let allSince: number | null = null;
  for (const event of events) {
    if (away === RIDER_COUNT && allSince !== null) {
      const deadline = Math.floor(allSince) + ALL_AWAY_CANCEL_MS;
      if (event.at >= deadline) return deadline;
      allSince = null;
    }
    away += event.delta;
    if (away === RIDER_COUNT) allSince = event.at;
  }
  return null;
}

function cancelledAtMs(world: LightCyclesWorld): number | null {
  return simulationRoomGame(world.kit.server.getCommittedState())?.status ===
    'cancelled'
    ? allAwayCancelAtMs(world)
    : null;
}

type AbsenceCheck = {
  readonly ridingPastGrace: readonly ArenaViolation[];
  readonly stalledWhileAway: readonly ArenaViolation[];
};

function absenceViolations(
  world: LightCyclesWorld,
  absence: LightCyclesAbsence,
  cancelledAt: number | null
): AbsenceCheck {
  const end = absence.returnedAtMs ?? world.session.ports.clock.now();
  const retireBy = absenceTickBound(absence) + GRACE_TICKS;
  const away = emissionsWhileAway(world, absence, end);
  const newest = away.reduce(
    (latest, emission) => Math.max(latest, emission.tick),
    absence.tickBefore
  );
  const stallEnd = cancelledAt === null ? end : Math.min(end, cancelledAt);
  return {
    ridingPastGrace: ridingPastGraceViolations(absence, away, retireBy),
    stalledWhileAway: stalledWhileAwayViolations(
      world,
      absence,
      stallEnd,
      newest
    ),
  };
}

function retirementViolations(world: LightCyclesWorld): ArenaViolation[] {
  const problems: ArenaViolation[] = [];
  const reported = new Set<string>();
  for (const emission of world.tap.emissions) {
    const state = sampleOf(emission).state;
    for (const crash of state.crashes) {
      const key = `${emission.epoch}:${state.round}:${crash.seat}`;
      if (crash.cause !== 'retired' || reported.has(key)) continue;
      reported.add(key);
      const excused = world.absences.some(
        (absence) =>
          absence.seat === crash.seat &&
          absence.leftAtMs <= emission.atMs &&
          emission.tick >= absence.tickBefore + 1 + GRACE_TICKS
      );
      if (!excused)
        problems.push({
          claim: 'a rider was retired without being away for its grace period',
          detail: `${crash.seat} was retired at tick ${emission.tick} without being away for its grace`,
        });
    }
  }
  return problems;
}

function controllerViolations(world: LightCyclesWorld): ArenaViolation[] {
  return Object.values(LIGHT_CYCLES_RIDERS).flatMap((person) => {
    const live = world.kit.server.connectionIdsForActor(person, person);
    return live.length > 1
      ? [
          {
            claim: 'a rider held more than one live connection to the arena',
            detail: `${person} has ${live.length} live connections to the arena`,
          },
        ]
      : [];
  });
}

export const absentRiders = defineProperty({
  name: 'absent-riders',
  check: (world: LightCyclesWorld) => {
    const cancelledAt = cancelledAtMs(world);
    const absences = world.absences.map((absence) =>
      absenceViolations(world, absence, cancelledAt)
    );
    fail([
      ...absences.flatMap(({ ridingPastGrace }) => ridingPastGrace),
      ...absences.flatMap(({ stalledWhileAway }) => stalledWhileAway),
      ...retirementViolations(world),
      ...controllerViolations(world),
    ]);
  },
});

function deviceErrorClaim(detail: string): string {
  if (detail.includes('presented an invalid arena'))
    return 'a device presented an invalid arena';
  if (detail.includes('presentation rewound'))
    return 'a device presentation rewound';
  return 'a device presentation failed';
}

export const devicesStayValid = defineProperty({
  name: 'devices-stay-valid',
  check: (world: LightCyclesWorld) =>
    fail(
      world.errors.map((detail) => ({
        claim: deviceErrorClaim(detail),
        detail,
      }))
    ),
});
