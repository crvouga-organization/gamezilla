import type { Clock, Timers } from '@platform/clock-shared/types';
import type { LaneReport, ShardReport } from './exploration-report';
import { SHARD_SCHEMA, SHARD_VERSION } from './exploration-report';
import type { LanePlan, LaneStint } from './stint-plan';

export type LaneStart = {
  readonly lane: string;
  readonly group: string;
  readonly minutes: number;
  readonly rechecks: boolean;
};

export type RunningLane = {
  readonly exited: Promise<number>;
  readonly stop: () => void;
  readonly kill: () => void;
  readonly silentMs: () => number;
  readonly report: () => LaneReport | null;
  readonly doing: () => string;
};

export type ShardPlan = {
  readonly sha: string;
  readonly shard: number;
  readonly lanes: readonly LanePlan[];
  readonly minutes: number;
};

export type ShardSurroundings = {
  readonly clock: Clock;
  readonly timers: Timers;
  readonly start: (lane: LaneStart) => RunningLane;
  readonly stopRequested: () => boolean;
  readonly shouldYield: () => Promise<boolean>;
  readonly save: (soFar: ShardReport) => void;
};

const MINUTE_MS = 60_000;
const WATCH_EVERY_MS = 1_000;
const SAVE_EVERY_MS = 30_000;
const YIELD_CHECK_MS = 4 * MINUTE_MS;
const SILENT_LIMIT_MS = 3 * MINUTE_MS;
const STOP_GRACE_MS = 2 * MINUTE_MS;
const LAST_ROUND_MS = 2 * MINUTE_MS;
const MAX_ROUNDS = 6;
const ENDED_BY_REQUEST = 143;

type Watch = {
  readonly startedAt: number;
  readonly running: Map<string, RunningLane>;
  readonly ended: LaneReport[];
  readonly hung: Set<string>;
  stoppedAt: number | null;
  yielded: boolean;
  checkedAt: number;
  savedAt: number;
  checking: boolean;
};

function stopAll(watch: Watch, now: number): void {
  if (watch.stoppedAt !== null) return;
  watch.stoppedAt = now;
  for (const lane of watch.running.values()) lane.stop();
}

function endSilentLanes(watch: Watch, now: number): void {
  const overdue =
    watch.stoppedAt !== null && now - watch.stoppedAt > STOP_GRACE_MS;
  for (const [name, lane] of watch.running) {
    if (watch.hung.has(name)) continue;
    if (!overdue && lane.silentMs() < SILENT_LIMIT_MS) continue;
    watch.hung.add(name);
    lane.kill();
  }
}

async function considerYielding(
  watch: Watch,
  { clock, shouldYield }: ShardSurroundings
): Promise<void> {
  if (watch.checking || clock.now() - watch.checkedAt < YIELD_CHECK_MS) return;
  watch.checking = true;
  watch.checkedAt = clock.now();
  try {
    if (await shouldYield()) {
      watch.yielded = true;
      stopAll(watch, clock.now());
    }
  } finally {
    watch.checking = false;
  }
}

function shardReport(
  plan: ShardPlan,
  { startedAt, yielded }: Watch,
  now: number,
  lanes: readonly LaneReport[]
): ShardReport {
  return {
    schema: SHARD_SCHEMA,
    version: SHARD_VERSION,
    sha: plan.sha,
    shard: String(plan.shard),
    startedAt: new Date(startedAt).toISOString(),
    endedAt: new Date(now).toISOString(),
    yielded,
    lanes: lanes.toSorted((left, right) => (left.lane < right.lane ? -1 : 1)),
  };
}

function saveSoFar(
  plan: ShardPlan,
  watch: Watch,
  { clock, save }: ShardSurroundings
): void {
  const now = clock.now();
  if (now - watch.savedAt < SAVE_EVERY_MS) return;
  watch.savedAt = now;
  const unfinished = [...watch.running.values()].flatMap((lane) => {
    const last = lane.report();
    return last === null ? [] : [{ ...last, end: 'interrupted' as const }];
  });
  save(shardReport(plan, watch, now, [...watch.ended, ...unfinished]));
}

type LaneEnd = {
  readonly start: LaneStart;
  readonly lane: RunningLane;
  readonly code: number;
  readonly hung: boolean;
  readonly stopRequested: boolean;
  readonly startedAt: number;
  readonly now: number;
};

function endedReport(args: LaneEnd): LaneReport {
  const { start, lane, code, hung } = args;
  const last = lane.report();
  const complete = last !== null && last.end !== 'running' && code === 0;
  if (complete && !hung) return last;
  const common = {
    lane: start.lane,
    group: start.group,
    seed: '',
    startedAt: new Date(args.startedAt).toISOString(),
    batches: 0,
    targets: {},
    corpus: [],
    findings: [],
    recurrences: {},
    ...last,
    endedAt: new Date(args.now).toISOString(),
  };
  if (args.stopRequested && !hung && code === ENDED_BY_REQUEST)
    return { ...common, end: 'stopped', problem: null };
  const what = hung ? 'stopped responding' : `exited with code ${String(code)}`;
  return {
    ...common,
    end: hung ? 'hung' : 'crashed',
    problem: `the lane ${what} while running ${lane.doing()}`,
  };
}

type Stint = {
  readonly lane: number;
  readonly firstRound: number;
  readonly stint: LaneStint;
};

async function runStint(
  plan: ShardPlan,
  { lane: at, firstRound, stint }: Stint,
  watch: Watch,
  surroundings: ShardSurroundings
): Promise<number> {
  const { clock } = surroundings;
  const deadline = clock.now() + stint.share * plan.minutes * MINUTE_MS;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const left = deadline - clock.now();
    if (watch.stoppedAt !== null || (round > 0 && left < LAST_ROUND_MS))
      return firstRound + round;
    const start: LaneStart = {
      lane: `s${String(plan.shard)}l${String(at + 1)}r${String(firstRound + round)}`,
      group: stint.group,
      minutes: left / MINUTE_MS,
      rechecks: stint.rechecks && round === 0,
    };
    const startedAt = clock.now();
    const lane = surroundings.start(start);
    watch.running.set(start.lane, lane);
    const code = await lane.exited;
    watch.running.delete(start.lane);
    const hung = watch.hung.has(start.lane);
    watch.ended.push(
      endedReport({
        start,
        lane,
        code,
        hung,
        stopRequested: watch.stoppedAt !== null,
        startedAt,
        now: clock.now(),
      })
    );
  }
  return firstRound + MAX_ROUNDS;
}

async function runLane(
  plan: ShardPlan,
  lane: number,
  watch: Watch,
  surroundings: ShardSurroundings
): Promise<void> {
  let firstRound = 1;
  for (const stint of plan.lanes[lane] ?? [])
    firstRound = await runStint(
      plan,
      { lane, firstRound, stint },
      watch,
      surroundings
    );
}

export async function runShard(
  plan: ShardPlan,
  surroundings: ShardSurroundings
): Promise<ShardReport> {
  const { clock, timers } = surroundings;
  const startedAt = clock.now();
  const watch: Watch = {
    startedAt,
    running: new Map(),
    ended: [],
    hung: new Set(),
    stoppedAt: null,
    yielded: false,
    checkedAt: startedAt,
    savedAt: startedAt,
    checking: false,
  };
  const failed: { reason: unknown } = { reason: null };
  const guard = timers.setInterval(() => {
    const now = clock.now();
    if (surroundings.stopRequested()) stopAll(watch, now);
    endSilentLanes(watch, now);
    saveSoFar(plan, watch, surroundings);
    considerYielding(watch, surroundings).catch((error: unknown) => {
      failed.reason = error;
    });
  }, WATCH_EVERY_MS);
  try {
    await Promise.all(
      plan.lanes.map((_, lane) => runLane(plan, lane, watch, surroundings))
    );
    return shardReport(plan, watch, clock.now(), watch.ended);
  } finally {
    timers.clearInterval(guard);
  }
}
