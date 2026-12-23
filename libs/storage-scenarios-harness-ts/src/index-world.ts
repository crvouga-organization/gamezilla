import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { createPostgresPort } from '@pkgs/db-indexes-postgres-shared-ts/create-postgres-port';
import { MIGRATE_RECONCILE_CONFIG } from '@pkgs/db-indexes-root-shared-ts/config';
import { fingerprintSql } from '@pkgs/db-indexes-root-shared-ts/fingerprint';
import { reconcileIndexes } from '@pkgs/db-indexes-root-shared-ts/reconcile';
import type {
  DbPort,
  ParsedStatement,
  ReconcileReport,
  WorkloadManifest,
} from '@pkgs/db-indexes-root-shared-ts/types';
import type { StoredIndex } from '@pkgs/db-schema-root-harness-ts/probe-statements';
import type {
  Ports,
  Session,
} from '@pkgs/harness-root-shared-ts/runtime-types';
import { SqlClientImplEmulatesPostgres } from '@pkgs/sql-client-postgres-server-ts/impl-emulates-postgres';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { NOTES_TABLES, PROTECTED_INDEXES } from './fixture-tables';
import type { Findings } from './kept-contracts';
import { breakRule, noFindings } from './kept-contracts';
import type { PostgresCluster, Schedule } from './postgres-cluster';
import { createPostgresCluster, scheduleOn } from './postgres-cluster';

export const LOOKUPS = ['author', 'owner', 'folder'] as const;
export type Lookup = (typeof LOOKUPS)[number];
const HOUR_MS = 60 * 60 * 1000;
const WINDOW_MS = 24 * HOUR_MS;
const RUN_MS = 30 * 60 * 1000;

export type IndexArgs = {
  readonly mostBuilds: number;
  readonly isBuilt: boolean;
};

export type IndexParts = {
  readonly portOf?: (port: DbPort) => DbPort;
  readonly reconcileWith?: typeof reconcileIndexes;
};

type IndexRule =
  | 'protected-stay'
  | 'report-is-true'
  | 'declared-are-served'
  | 'only-unused-are-removed'
  | 'build-limit'
  | 'known-reason'
  | 'can-be-finished'
  | 'second-run-changes-nothing';

type Run = {
  readonly wanted: ReadonlySet<Lookup>;
  readonly startedAt: number;
  readonly startedTurn: number;
  finishedTurn: number | null;
  isClean: boolean;
};

export type IndexWorld = {
  readonly args: IndexArgs;
  readonly parts: IndexParts;
  readonly cluster: PostgresCluster;
  readonly clock: Ports['clock'];
  readonly schedule: Schedule;
  readonly crashes: Map<number, number>;
  readonly parsed: Map<string, ParsedStatement>;
  readonly scans: Map<string, number>;
  readonly uses: { lookup: Lookup; at: number; turn: number }[];
  readonly runs: Run[];
  readonly findings: Findings<IndexRule>;
  readonly tally: {
    running: number;
    failed: number;
    faults: number;
    turn: number;
    judged: number;
    hours: number;
    epoch: number;
  };
  wanted: ReadonlySet<Lookup>;
  served: ReadonlyMap<Lookup, string>;
};

function reconcileOnce(
  client: SqlClient,
  clock: Ports['clock'],
  run: {
    readonly owner: string;
    readonly wanted: ReadonlySet<Lookup>;
    readonly mostBuilds: number;
  },
  {
    portOf,
    reconcileWith,
  }: IndexParts & {
    readonly portOf: (port: DbPort) => DbPort;
  }
): Promise<ReconcileReport> {
  return (reconcileWith ?? reconcileIndexes)({
    leaseOwner: run.owner,
    manifest: manifestOf(run.wanted),
    db: portOf(createPostgresPort(client, { clock })),
    clock,
    deadlineMs: RUN_MS,
    config: {
      ...MIGRATE_RECONCILE_CONFIG,
      deprecationWindowDays: 1,
      maxBuildsPerRun: run.mostBuilds,
    },
  });
}

export async function startIndexes(
  session: Session,
  args: IndexArgs,
  parts: IndexParts
): Promise<IndexWorld> {
  assert.positive(args.mostBuilds, 'a run may build at least one index');
  const schedule = scheduleOn(session);
  const setup = SqlClientImplEmulatesPostgres.open({
    installSqliteCompat: false,
  });
  for (const statement of NOTES_TABLES) setup.rawDb.exec(statement);
  if (args.isBuilt)
    await reconcileOnce(
      setup,
      session.ports.clock,
      {
        owner: 'the first run',
        wanted: new Set(LOOKUPS),
        mostBuilds: LOOKUPS.length,
      },
      { portOf: (port) => port }
    );
  const cluster = createPostgresCluster(setup.rawDb, schedule);
  session.onDispose(() => cluster.close());
  const tally = {
    running: 0,
    failed: 0,
    faults: 0,
    turn: 0,
    judged: 0,
    hours: 0,
    epoch: 1,
  };
  const clock = {
    now: () => session.ports.clock.now() + tally.hours * HOUR_MS,
  };
  const firstRun: Run = {
    wanted: new Set(LOOKUPS),
    startedAt: clock.now(),
    startedTurn: 0,
    finishedTurn: 0,
    isClean: true,
  };
  return {
    args,
    parts,
    cluster,
    clock,
    schedule,
    crashes: new Map(),
    parsed: new Map(),
    scans: new Map(),
    uses: [],
    runs: args.isBuilt ? [firstRun] : [],
    findings: noFindings(),
    tally,
    wanted: new Set(LOOKUPS),
    served: servedBy(cluster.indexes()),
  };
}

function nextTurn({ tally }: IndexWorld): number {
  tally.turn += 1;
  return tally.turn;
}

const storedIndexes = ({ cluster }: IndexWorld): readonly StoredIndex[] =>
  cluster.indexes();

function servedBy(indexes: readonly StoredIndex[]): Map<Lookup, string> {
  const served = new Map<Lookup, string>();
  for (const lookup of LOOKUPS)
    for (const { name, valid, definition } of indexes)
      if (valid && definition.includes(`(${lookup})`)) served.set(lookup, name);
  return served;
}

function manifestOf(wanted: ReadonlySet<Lookup>): WorkloadManifest {
  return {
    version: 1,
    queries: [...wanted].map((lookup) => {
      const sql = `SELECT id FROM notes WHERE ${lookup} = ?`;
      return {
        name: `notes-by-${lookup}`,
        hydrates: ['notes'],
        statements: [
          { index: 0, sql, fingerprint: fingerprintSql(sql), weight: 1 },
        ],
      };
    }),
  };
}

function countedPort(world: IndexWorld, port: DbPort): DbPort {
  const { scans, tally, parsed } = world;
  return {
    ...port,
    parseStatement: (text) => {
      const statement = parsed.get(text) ?? port.parseStatement(text);
      parsed.set(text, statement);
      return statement;
    },
    readIndexUsage: async () =>
      (await port.readIndexUsage()).map(({ name }) => ({
        name,
        scans: scans.get(name) ?? 0,
        epoch: `statistics-${String(tally.epoch)}`,
      })),
  };
}

function judgeReport(
  world: IndexWorld,
  run: Run,
  report: ReconcileReport
): void {
  const { completed, failed, deferred, remaining } = report;
  const stored = storedIndexes(world);
  const served = servedBy(stored);
  const isValid = (name: string): boolean =>
    stored.some((index) => index.name === name && index.valid);
  const builds = completed.filter(({ kind }) => kind === 'create').length;
  run.isClean =
    !report.leaseHeldElsewhere &&
    failed.length + deferred.length + remaining.length === 0;
  for (const { kind, name } of completed)
    if (kind === 'create' ? !isValid(name) : kind === 'drop' && isValid(name))
      breakRule(
        world.findings,
        'report-is-true',
        `the run reported ${kind} ${name} as completed`
      );
  if (builds > world.args.mostBuilds)
    breakRule(
      world.findings,
      'build-limit',
      `${String(builds)} builds in one run, the limit is ${String(world.args.mostBuilds)}`
    );
  if (!run.isClean) return;
  for (const lookup of run.wanted)
    if (!served.has(lookup))
      breakRule(
        world.findings,
        'declared-are-served',
        `the run finished everything and ${lookup} has no working index`
      );
}

async function reconcileOn(
  world: IndexWorld,
  server: number,
  run: Run
): Promise<ReconcileReport | null> {
  const { cluster, crashes, parts, clock, args, tally } = world;
  const { client, isOpen, cutAfter } = cluster.connect({
    name: `server-${String(server)}`,
    pooled: false,
    connections: 1,
    connectionOf: (connection) => connection,
  });
  const after = crashes.get(server);
  crashes.delete(server);
  if (after !== undefined) cutAfter(after);
  try {
    const connected = await client;
    const report = await reconcileOnce(
      connected,
      clock,
      {
        owner: `run-${String(run.startedTurn)}`,
        wanted: run.wanted,
        mostBuilds: args.mostBuilds,
      },
      {
        ...parts,
        portOf: (port) => {
          const counted = countedPort(world, port);
          return parts.portOf?.(counted) ?? counted;
        },
      }
    );
    if (isOpen()) await connected.disconnect();
    return report;
  } catch (error) {
    tally.failed += 1;
    if (isOpen())
      breakRule(
        world.findings,
        'known-reason',
        `a run failed: ${String(error)}`
      );
    return null;
  }
}

export function tune(world: IndexWorld, server: number): void {
  const { tally, runs, clock, wanted, schedule } = world;
  const run: Run = {
    wanted,
    startedAt: clock.now(),
    startedTurn: nextTurn(world),
    finishedTurn: null,
    isClean: false,
  };
  runs.push(run);
  tally.running += 1;
  schedule(() => {
    void reconcileOn(world, server, run).then((report) => {
      run.finishedTurn = nextTurn(world);
      tally.running -= 1;
      if (report !== null) judgeReport(world, run, report);
    });
  });
}

export function useLookup(world: IndexWorld, lookup: Lookup): void {
  const { scans, uses, clock } = world;
  const name = servedBy(storedIndexes(world)).get(lookup);
  if (name === undefined) return;
  scans.set(name, (scans.get(name) ?? 0) + 1);
  uses.push({ lookup, at: clock.now(), turn: nextTurn(world) });
}

function mayRemove(world: IndexWorld, lookup: Lookup, by: Run): boolean {
  const { runs, uses, clock } = world;
  const lastWanted = runs.findLast(
    (run) => run.isClean && run.wanted.has(lookup)
  );
  const retiring = runs.filter(
    (run) =>
      !run.wanted.has(lookup) &&
      (run.finishedTurn ?? Number.POSITIVE_INFINITY) >
        (lastWanted?.startedTurn ?? 0)
  );
  const lastUse = uses.findLast(
    (use) => use.lookup === lookup && use.turn < by.startedTurn
  );
  const unwantedSince = Math.min(...retiring.map(({ startedAt }) => startedAt));
  return (
    clock.now() - unwantedSince >= WINDOW_MS &&
    (lastUse === undefined || clock.now() - lastUse.at >= WINDOW_MS)
  );
}

export function judgeIndexes(world: IndexWorld): void {
  const { tally, runs } = world;
  const stored = storedIndexes(world);
  const recent = runs.filter(
    ({ finishedTurn }) => finishedTurn === null || finishedTurn > tally.judged
  );
  tally.judged = tally.turn;
  for (const [name, created] of Object.entries(PROTECTED_INDEXES)) {
    const index = stored.find((found) => found.name === name);
    const columns = created.slice(created.indexOf('('));
    if (!index?.valid || !index.definition.endsWith(columns))
      breakRule(world.findings, 'protected-stay', `${name} is gone or changed`);
  }
  const served = servedBy(stored);
  for (const lookup of world.served.keys())
    if (
      !served.has(lookup) &&
      !recent.some(
        (run) => !run.wanted.has(lookup) && mayRemove(world, lookup, run)
      )
    )
      breakRule(
        world.findings,
        'only-unused-are-removed',
        `the index for ${lookup} was removed although it was declared or used less than a day before`
      );
  world.served = served;
}

export async function finishIndexes(
  world: IndexWorld,
  untilIdle: () => Promise<void>
): Promise<void> {
  const { tally, runs } = world;
  tally.hours += 1;
  for (let round = 0; round <= LOOKUPS.length; round += 1) {
    tune(world, 0);
    await untilIdle();
    judgeIndexes(world);
    if (runs.at(-1)?.isClean === true) break;
  }
  if (runs.at(-1)?.isClean !== true)
    breakRule(
      world.findings,
      'can-be-finished',
      'work is left after the last fault although nothing stands in the way'
    );
  const before = JSON.stringify(storedIndexes(world));
  tune(world, 1);
  await untilIdle();
  if (JSON.stringify(storedIndexes(world)) !== before)
    breakRule(
      world.findings,
      'second-run-changes-nothing',
      'another run changed the indexes again'
    );
  judgeIndexes(world);
}
