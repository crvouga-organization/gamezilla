// @io-wall-ok filesystem environment process
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { memoryBudget } from '@platform/os-server/memory-budget';
import { memoryWorkerCeiling } from '@platform/os-server/test-concurrency';
import { slashPath } from '@platform/os-shared/slash-path';
import { parseJunit } from '@platform/test-runtime-shared/junit-cases';

type Request = {
  root: string;
  dir: string;
  packages: readonly string[];
  digest: string;
  width: number;
};

const CRITICAL_WORKER_BYTES = 2 * 1024 * 1024 * 1024;
const MAX_CAMPAIGN_WORKERS = 4;

function criticalCapacity(
  cpus = availableParallelism(),
  memory = memoryBudget()
): number {
  if (!Number.isSafeInteger(cpus) || cpus < 1)
    throw new Error('Invalid critical worker budget');
  return Math.max(
    1,
    Math.min(cpus, Math.max(1, Math.floor(memory / CRITICAL_WORKER_BYTES)))
  );
}

export function campaignWorkers(
  cpus = availableParallelism(),
  memory = memoryBudget()
): number {
  return Math.min(MAX_CAMPAIGN_WORKERS, criticalCapacity(cpus, memory));
}

export function workerBudget(
  cpus = availableParallelism(),
  memory = memoryBudget()
) {
  if (!Number.isSafeInteger(cpus) || cpus < 1)
    throw new Error('Invalid critical worker budget');
  return Math.min(cpus, memoryWorkerCeiling(memory));
}

function resolveSchedule(
  jobs: number,
  hasInstrument: boolean,
  capacity?: number
): { readonly width: number; readonly resolved: number } {
  const resolved =
    capacity ?? (hasInstrument ? criticalCapacity() : workerBudget());
  if (
    ![jobs, resolved].every((value) => Number.isSafeInteger(value) && value > 0)
  )
    throw new Error('Invalid critical worker budget');
  const baselineJobs =
    capacity === undefined && hasInstrument && jobs === 1 && resolved >= 4
      ? 2
      : jobs;
  const width = Math.min(
    baselineJobs,
    hasInstrument ? Math.max(1, resolved - 1) : resolved
  );
  return { width, resolved };
}

export function scheduleCoverage<T, U>(
  jobs: number,
  baseline: (width: number) => Promise<T>,
  instrument: ((width: number) => Promise<U>) | undefined,
  capacity?: number
) {
  const { width, resolved } = resolveSchedule(
    jobs,
    instrument !== undefined,
    capacity
  );
  const normal = baseline(width);
  const measured =
    instrument &&
    (resolved === 1
      ? normal.then(() => instrument(1))
      : instrument(Math.min(2, resolved - width)));
  return Promise.allSettled([normal, measured] as const);
}

export function distribute(
  packages: readonly string[],
  width: number,
  weight: (pkg: string) => number
): string[][] {
  if (
    !packages.length ||
    new Set(packages).size !== packages.length ||
    !Number.isSafeInteger(width) ||
    width < 1 ||
    width > MAX_CAMPAIGN_WORKERS
  )
    throw new Error('Invalid critical shard inventory');
  if (width === 1) return [[...packages]];
  const bins = Array.from({ length: Math.min(packages.length, width) }, () => ({
    tasks: new Array<string>(),
    cost: 0,
  }));
  const sorted = packages
    .map((pkg) => ({ pkg, cost: weight(pkg) }))
    .sort((a, b) => b.cost - a.cost);
  for (const { pkg, cost } of sorted) {
    if (!Number.isSafeInteger(cost) || cost < 1)
      throw new Error('Invalid critical package cost');
    const bin = bins.reduce((best, next) =>
      next.cost < best.cost ? next : best
    );
    bin.tasks.push(pkg);
    bin.cost += cost;
  }
  return bins.map((bin) => bin.tasks);
}

export function verifyShard(packages: readonly string[], xml: string) {
  const remaining = new Set(packages);
  const expected = new Set(packages);
  for (const row of parseJunit(xml)) {
    const path = slashPath(row.file).replace(/^\.\//, '');
    const owner = path.split('/tests/')[0];
    if (
      !owner ||
      !expected.has(owner) ||
      !path.startsWith(owner + '/tests/') ||
      path.split('/').includes('..') ||
      row.status !== 'passed'
    )
      throw new Error(
        'Unexpected instrumented result ' + path + ' ' + row.name
      );
    remaining.delete(owner);
  }
  if (remaining.size)
    throw new Error(
      'Missing instrumented results for ' + [...remaining].join(', ')
    );
}

async function runShard(
  request: Request,
  packages: readonly string[],
  index: number
) {
  const { dir, root, digest } = request;
  const output = join(dir, `instrumented-${index}.jsonl`);
  const report = join(dir, `instrumented-${index}.xml`);
  writeFileSync(output, '', { flag: 'wx' });
  const proc = Bun.spawn(
    [
      process.execPath,
      'test',
      ...(request.packages.length <= 2 ? ['--isolate'] : []),
      '--reporter=junit',
      '--reporter-outfile=' + report,
      '--preload',
      './product/developer-tools/test-world-harness/scripts/critical-preload.ts',
      ...packages.map((name) => './' + name + '/tests/'),
    ],
    {
      cwd: root,
      stdout: 'ignore',
      stderr: 'pipe',
      env: {
        ...process.env,
        CRITICAL_ROOT: root,
        CRITICAL_MANIFEST: digest,
        CRITICAL_OUTPUT: output,
        CRITICAL_PACKAGES: request.packages.join(','),
      },
    }
  );
  const [status, errors] = await Promise.all([
    proc.exited,
    new Response(proc.stderr).text(),
  ]);
  if (status !== 0)
    throw new Error(
      'Instrumented tests failed ' +
        packages.join(', ') +
        ' ' +
        errors.slice(-3000)
    );
  const xml = readFileSync(report, 'utf8');
  verifyShard(packages, xml);
  return { output, xml };
}

const CRITICAL_WEIGHTS: Readonly<Record<string, number>> = {
  'product/games/connect-four/connect-four-shared': 180,
  'product/games/chess/chess-match-shared': 170,
  'product/games/numberlink/numberlink-shared': 155,
  'product/play/game-puzzle-shared': 140,
  'product/games/quoridor/quoridor-shared': 100,
  'product/games/sokoban/sokoban-shared': 80,
  'product/play/game-session-shared': 80,
  'product/games/battleship/battleship-shared': 55,
  'product/games/light-cycles/light-cycles-shared': 50,
  'product/play/game-matchmaking-shared': 50,
  'product/games/hearts/hearts-shared': 45,
  'product/permissions/permissions-shared': 45,
  'product/games/word-tiles/word-tiles-shared': 45,
  'product/games/pong/pong-shared': 40,
};

export async function measureShards(request: Request) {
  const groups = distribute(request.packages, request.width, (pkg) => {
    const tests = join(request.root, pkg, 'tests');
    const script = join(tests, 'scripted-mutants.ts');
    const files = [
      ...new Bun.Glob(
        '**/*.{test,spec}.{ts,tsx,js,jsx,mjs,cjs,mts,cts}'
      ).scanSync({ cwd: tests }),
    ];
    const mutants = existsSync(script)
      ? Math.ceil(statSync(script).size / 256)
      : 0;
    return Math.max(
      CRITICAL_WEIGHTS[pkg] ?? 0,
      Math.max(1, files.length) + mutants
    );
  });
  const results = await Promise.allSettled(
    groups.map((group, i) => runShard(request, group, i))
  );
  return results.map((result) => {
    if (result.status === 'rejected') throw result.reason;
    return result.value;
  });
}
