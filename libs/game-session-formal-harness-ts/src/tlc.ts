// @io-wall-ok filesystem

import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { TLA_DIR, TLC_WORK_DIR } from './paths';
import { runTool, toolHome } from './tool-run';

export type TlcRun = {
  readonly config: string;
  readonly status: number | null;
  readonly output: string;
  readonly distinctStates: number | null;
};

export function parseDistinctStates(output: string): number | null {
  const states = [...output.matchAll(/(\d[\d,]*) distinct states found/g)].at(
    -1
  );
  return states?.[1] === undefined
    ? null
    : Number(states[1].replaceAll(',', ''));
}

// The hostile model explores 21 million states, about six minutes on a two-core
// runner. This only stops a hung checker.
export const TLC_TIMEOUT_MS = 900_000;

export function runTlc(
  config: string,
  workers: '1' | 'auto' = '1'
): TlcRun | { readonly error: string } {
  const apalache = toolHome('http:apalache', 'APALACHE_HOME');
  const jar = apalache === null ? '' : join(apalache, 'lib', 'apalache.jar');
  if (!existsSync(jar)) {
    return {
      error:
        'Apalache is not installed: run `mise install` at the repo root (mise.toml pins http:apalache and java)',
    };
  }
  const java = toolHome('java', 'JAVA_HOME');
  const metadir = join(TLC_WORK_DIR, config.replace(/\.cfg$/, ''));
  mkdirSync(metadir, { recursive: true });
  const result = runTool(
    java === null ? 'java' : join(java, 'bin', 'java'),
    [
      '-Xmx1024m',
      '-XX:+UseParallelGC',
      '-cp',
      jar,
      'tlc2.TLC',
      '-deadlock',
      '-lncheck',
      'final',
      '-workers',
      workers,
      '-config',
      config,
      '-metadir',
      metadir,
      'session.tla',
    ],
    { cwd: TLA_DIR, timeoutMs: TLC_TIMEOUT_MS }
  );
  return {
    config,
    status: result.status,
    output: result.output,
    distinctStates: parseDistinctStates(result.output),
  };
}
