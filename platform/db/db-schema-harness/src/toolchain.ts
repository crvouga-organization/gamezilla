// @io-wall-ok filesystem environment
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { capture } from '@platform/os-server/command';

export const PACKAGE_ROOT = join(import.meta.dir, '..');
export const FORMAL_ROOT = join(PACKAGE_ROOT, 'formal');
export const REPO_ROOT = join(import.meta.dir, '../../../..');
export const WORK_ROOT = join(PACKAGE_ROOT, '.cache', 'formal');

export const LEAN_VERSION = '4.36.0';

export type ModelChecker = {
  readonly java: string;
  readonly apalacheJar: string;
};

export type Toolchain = ModelChecker & {
  readonly leanHome: string;
};

type Env = Readonly<Record<string, string | undefined>>;

function miseWhere(tool: string): string | null {
  const result = capture('mise', ['where', tool], { cwd: PACKAGE_ROOT });
  if (result.status !== 0) return null;
  const path = result.stdout.trim();
  return path.length > 0 && existsSync(path) ? path : null;
}

function resolveHome(
  env: Env,
  variable: string,
  tool: string,
  probe: string
): string {
  const fromEnv = env[variable];
  const home =
    fromEnv !== undefined && fromEnv.length > 0 ? fromEnv : miseWhere(tool);
  if (home === null || !existsSync(join(home, probe))) {
    throw new Error(
      `formal verification toolchain: ${tool} is not installed (looked for ${probe}) — run \`mise install\` in platform/db/db-schema-harness, or set ${variable}`
    );
  }
  return home;
}

export function resolveModelChecker(env: Env = process.env): ModelChecker {
  const apalacheHome = resolveHome(
    env,
    'APALACHE_HOME',
    'http:apalache',
    'lib/apalache.jar'
  );
  const javaHome = resolveHome(env, 'JAVA_HOME', 'java', 'bin/java');
  return {
    java: join(javaHome, 'bin', 'java'),
    apalacheJar: join(apalacheHome, 'lib', 'apalache.jar'),
  };
}

export function resolveToolchain(env: Env = process.env): Toolchain {
  const leanHome = resolveHome(env, 'LEAN_HOME', 'http:lean', 'bin/lean');
  return { leanHome, ...resolveModelChecker(env) };
}
