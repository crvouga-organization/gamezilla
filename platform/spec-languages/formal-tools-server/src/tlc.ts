// @io-wall-ok process
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { assert } from '@platform/assert-shared/singleton';
import { spawnCapture } from './spawn-capture';
import { parseDistinctStates, parseTlcOutput, type TlcRun } from './tlc-output';
import { RUN_TIMEOUT_MS, runTool, toolHome } from './tool-run';
import {
  allocateTlcDirectory,
  apalacheJar,
  readSimulationTraces,
} from './wall-node-fs';

type Project = {
  readonly formalDir: string;
  readonly tlaDir: string;
  readonly workDir: string;
};
export type TlcLimits = {
  readonly heapMb: number;
  readonly jvm?: readonly string[];
  readonly lanes?: number;
  readonly timeoutMs: number;
};
type Check = Project & {
  readonly config: string;
  readonly module: string;
  readonly workers: 'auto' | '1';
  readonly liveness: 'final' | 'default';
  readonly limits: TlcLimits;
};

type Failure = { readonly error: string };

type Invocation = {
  readonly binary: string;
  readonly metadir: string;
  readonly args: readonly string[];
  readonly dispose: () => void;
};

function prepare(check: Check): Invocation | Failure {
  const home = toolHome(check.formalDir, 'http:apalache', 'APALACHE_HOME');
  const jar = apalacheJar(home);
  if (jar === null)
    return {
      error:
        'Apalache is not installed: run `mise install` at the repo root (mise.toml pins http:apalache and java)',
    };
  const java = toolHome(check.formalDir, 'java', 'JAVA_HOME');
  const { path: metadir, dispose } = allocateTlcDirectory(check.workDir);
  const binary = java === null ? 'java' : join(java, 'bin', 'java');
  const args = [
    `-Xmx${String(check.limits.heapMb)}m`,
    ...(check.limits.jvm ?? ['-XX:+UseParallelGC']),
    `-Djava.io.tmpdir=${metadir}`,
    '-cp',
    jar,
    'tlc2.TLC',
    '-deadlock',
    ...(check.liveness === 'final' ? ['-lncheck', 'final'] : []),
    '-workers',
    check.workers,
    '-config',
    check.config,
    '-metadir',
    metadir,
  ];
  return { binary, args, dispose, metadir };
}

export type ModelCheck = {
  readonly config: string;
  readonly status: number | null;
  readonly output: string;
  readonly distinctStates: number | null;
};

export function checkModel(
  options: Project & {
    readonly module: string;
    readonly config: string;
    readonly workers: 'auto' | '1';
    readonly timeoutMs?: number;
  }
): ModelCheck | Failure {
  const timeoutMs = options.timeoutMs ?? RUN_TIMEOUT_MS;
  const job = prepare({
    ...options,
    liveness: 'final',
    limits: { heapMb: 1024, timeoutMs },
  });
  if ('error' in job) return job;
  try {
    const result = runTool(job.binary, [...job.args, options.module], {
      cwd: options.tlaDir,
      timeoutMs,
    });
    return {
      config: options.config,
      ...result,
      distinctStates: parseDistinctStates(result.output),
    };
  } finally {
    job.dispose();
  }
}

async function runTlc(check: Check): Promise<TlcRun | Failure> {
  const job = prepare(check);
  if ('error' in job) return job;
  try {
    const result = await spawnCapture(job.binary, [...job.args, check.module], {
      cwd: check.tlaDir,
      timeoutMs: check.limits.timeoutMs,
    });
    return parseTlcOutput(check.config, result.code, result.output);
  } finally {
    job.dispose();
  }
}

export const NIGHTLY_LIMITS: TlcLimits = {
  heapMb: 3072,
  timeoutMs: 25 * 60_000,
};

export function createTlcPool(
  project: Project &
    Pick<Check, 'liveness'> & {
      readonly module: string | ((config: string) => string);
    }
) {
  return async function runTlcPool(
    configs: readonly string[],
    limits: TlcLimits = { heapMb: 1024, timeoutMs: 240_000 }
  ): Promise<readonly (TlcRun | Failure)[]> {
    if (configs.length === 0) return [];
    const results: (TlcRun | Failure)[] = [];
    const queue = configs.entries();
    const lanes = Math.min(
      limits.lanes ?? configs.length,
      configs.length,
      Math.max(1, availableParallelism() - 1)
    );
    assert.inRange(lanes, 1, 256, 'tlc pool lane count out of bounds');
    await Promise.all(
      Array.from({ length: lanes }, async () => {
        for (const [index, config] of queue) {
          results[index] = await runTlc({
            ...project,
            module:
              typeof project.module === 'string'
                ? project.module
                : project.module(config),
            config,
            limits,
            workers: '1',
          });
        }
      })
    );
    return results;
  };
}

export type Simulation = {
  readonly config: string;
  readonly traces: number;
  readonly depth: number;
  readonly seed: number;
};

export async function simulateModel(
  project: Project & Pick<Check, 'module' | 'limits'>,
  simulation: Simulation
): Promise<readonly string[] | Failure> {
  const job = prepare({
    ...project,
    config: simulation.config,
    workers: '1',
    liveness: 'default',
  });
  if ('error' in job) return job;
  try {
    const result = await spawnCapture(
      job.binary,
      [
        ...job.args,
        '-simulate',
        `file=${join(job.metadir, 'trace')},num=${String(simulation.traces)}`,
        '-depth',
        String(simulation.depth),
        '-seed',
        String(simulation.seed),
        project.module,
      ],
      { cwd: project.tlaDir, timeoutMs: project.limits.timeoutMs }
    );
    if (result.code !== 0) return { error: result.output.slice(-2000) };
    const traces = readSimulationTraces(job.metadir);
    if (traces.length !== simulation.traces)
      return {
        error: `TLC produced ${String(traces.length)} of ${String(simulation.traces)} requested traces`,
      };
    return traces;
  } finally {
    job.dispose();
  }
}
