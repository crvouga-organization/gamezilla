// @io-wall-ok environment process timers
import { setTimeout as sleep } from 'node:timers/promises';
import { openLocalVerifyLease } from './local-verify-lease';
import {
  type LocalVerifyQueuePorts,
  localVerifyEnv,
  withLocalVerifySlot,
} from './local-verify-queue';

const OWNER = 'TURBO_LOCAL_VERIFY_PID';

export function admittedEnv(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return {
    ...source,
    [OWNER]: String(process.pid),
    GOMAXPROCS: source['GOMAXPROCS']?.trim() || '1',
    RAYON_NUM_THREADS: source['RAYON_NUM_THREADS']?.trim() || '1',
    VERIFY_LINT_THREADS: source['VERIFY_LINT_THREADS']?.trim() || '1',
  };
}

export function needsAdmission(env: NodeJS.ProcessEnv): boolean {
  if (env['CI'] === 'true' || env['GITHUB_ACTIONS'] === 'true') return false;
  const pid = Number(env[OWNER]);
  if (!Number.isSafeInteger(pid) || pid < 1) return true;
  try {
    process.kill(pid, 0);
    return false;
  } catch {
    return true;
  }
}

export function localCommandTimeLimits(source: NodeJS.ProcessEnv): string {
  const explicit = source['VERIFY_TIME_LIMITS']?.trim();
  if (explicit) return explicit;
  return source['VERIFY_DEADLINE_SECONDS']?.trim() ||
    source['VERIFY_CI_STAGE']?.trim()
    ? 'on'
    : 'off';
}

export function localQueuePorts(
  path: string,
  intervalMs: number,
  signal: AbortSignal,
  queued: () => void
): LocalVerifyQueuePorts {
  return {
    openLease: () => openLocalVerifyLease(path),
    sleep: (cancel) => sleep(intervalMs, undefined, { signal: cancel }),
    signal,
    queued,
  };
}

export async function runLocalCommand<T>(work: () => Promise<T>): Promise<T> {
  if (!needsAdmission(process.env)) return work();
  const { localVerifyLeasePath } = await import('./local-verify-path');
  const path = localVerifyLeasePath();
  return withLocalVerifySlot(
    async () => {
      const previous = process.env['VERIFY_TIME_LIMITS'];
      const env = localVerifyEnv(process.env);
      env['VERIFY_TIME_LIMITS'] = localCommandTimeLimits(process.env);
      Object.assign(process.env, admittedEnv(env));
      try {
        return await work();
      } finally {
        delete process.env[OWNER];
        if (previous === undefined) delete process.env['VERIFY_TIME_LIMITS'];
        else process.env['VERIFY_TIME_LIMITS'] = previous;
      }
    },
    localQueuePorts(path, 500, new AbortController().signal, () =>
      process.stderr.write('Queued behind another local verification\n')
    )
  );
}

if (import.meta.main) {
  process.exitCode = await runLocalCommand(async () => {
    const [exe, ...args] = process.argv.slice(2);
    if (!exe) throw new Error('Expected a verification executable');
    return Bun.spawn([exe, ...args], {
      env: process.env,
      stdio: ['inherit', 'inherit', 'inherit'],
    }).exited;
  });
}
