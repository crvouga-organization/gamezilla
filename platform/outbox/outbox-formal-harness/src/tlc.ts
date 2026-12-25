// @io-wall-ok filesystem

import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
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

export function runTlc(
  module: string,
  config: string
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
  mkdirSync(TLC_WORK_DIR, { recursive: true });
  const metadir = mkdtempSync(
    join(TLC_WORK_DIR, `${config.replace(/\.cfg$/, '')}-`)
  );
  try {
    return tlcIn(java, jar, { module, config }, metadir);
  } finally {
    removeTree(metadir, { whenLocked: 'leave' });
  }
}

function tlcIn(
  java: string | null,
  jar: string,
  check: { readonly module: string; readonly config: string },
  metadir: string
): TlcRun {
  const { module, config } = check;
  const result = runTool(
    java === null ? 'java' : join(java, 'bin', 'java'),
    [
      '-Xmx1024m',
      '-XX:+UseParallelGC',
      `-Djava.io.tmpdir=${metadir}`,
      '-cp',
      jar,
      'tlc2.TLC',
      '-deadlock',
      '-lncheck',
      'final',
      '-workers',
      'auto',
      '-config',
      config,
      '-metadir',
      metadir,
      module,
    ],
    { cwd: TLA_DIR }
  );
  return {
    config,
    status: result.status,
    output: result.output,
    distinctStates: parseDistinctStates(result.output),
  };
}
