// @io-wall-ok environment
const PASSED_ON = ['PATH', 'HOME', 'TMPDIR', 'LANG'] as const;

export const REQUEST_VARIABLE = 'SCENARIO_PLAYER_REQUEST';

export function playerEnvironment(
  requestFile: string
): Readonly<Record<string, string>> {
  const kept = PASSED_ON.flatMap((name) => {
    const value = process.env[name];
    return value === undefined ? [] : [[name, value] as const];
  });
  return { ...Object.fromEntries(kept), [REQUEST_VARIABLE]: requestFile };
}

export function requestedPath(): string {
  const path = process.env[REQUEST_VARIABLE];
  if (path === undefined)
    throw new Error('a scenario player is started by its command, not by hand');
  return path;
}
