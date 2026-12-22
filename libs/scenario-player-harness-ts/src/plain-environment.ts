// @io-wall-ok environment
import type { Fidelity } from '@pkgs/deterministic-scenario-shared-ts/taxonomy';

const PASSED_ON = ['PATH', 'HOME', 'TMPDIR', 'LANG'] as const;
const STACK_MANIFEST = 'LOCALHOST_STACK_MANIFEST';
const STACK = [
  STACK_MANIFEST,
  'HARNESS_MODE',
  'HARNESS_WITH_DOM',
  'BUN_CHROME_PATH',
] as const;

const PAGE_PROBLEMS = { HARNESS_PAGE_PROBLEMS: 'reported' } as const;

export const REQUEST_VARIABLE = 'SCENARIO_PLAYER_REQUEST';

function passedOn(names: readonly string[]): Readonly<Record<string, string>> {
  return Object.fromEntries(
    names.flatMap((name) => {
      const value = process.env[name];
      return value === undefined ? [] : [[name, value] as const];
    })
  );
}

export function plainEnvironment(): Readonly<Record<string, string>> {
  return passedOn(PASSED_ON);
}

export function whyNoStack(): string | null {
  return process.env[STACK_MANIFEST] === undefined
    ? 'no local stack is running; put `bun run on-stack` before the command'
    : null;
}

export function playerEnvironment(
  requestFile: string,
  fidelity: Fidelity
): Readonly<Record<string, string>> {
  return {
    ...plainEnvironment(),
    ...(fidelity === 'localhost'
      ? { ...passedOn(STACK), ...PAGE_PROBLEMS }
      : {}),
    [REQUEST_VARIABLE]: requestFile,
  };
}

export function requestedPath(): string {
  const path = process.env[REQUEST_VARIABLE];
  if (path === undefined)
    throw new Error('a scenario player is started by its command, not by hand');
  return path;
}
