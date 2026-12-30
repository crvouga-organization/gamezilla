// @io-wall-ok process environment

import { type ChildProcess, spawn } from 'node:child_process';
import { monotonicClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { hostRuntime } from '@platform/os-server/host';
import { killProcessTree } from './kill-process-tree';
import { describeRunningTasks } from './running-tasks';
import { DEADLINE_FLUSH_MS, gateExitCode } from './verify-budget';

export function inGithubActions(): boolean {
  return process.env['GITHUB_ACTIONS'] === 'true';
}

const HEARTBEAT_MS = 120_000;

export function startHeartbeat(): () => void {
  if (!inGithubActions()) return () => undefined;
  const started = monotonicClock.now();
  const timer = wallTimers.setInterval(() => {
    const seconds = Math.floor((monotonicClock.now() - started) / 1000);
    process.stdout.write(`turbo-ci-run: still running (${String(seconds)}s)\n`);
  }, HEARTBEAT_MS);
  return () => wallTimers.clearInterval(timer);
}

export type RunTurboOptions = {
  readonly deadlineSeconds: number;
  readonly root: string;
};

export function runTurbo(
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  options: RunTurboOptions
): Promise<number> {
  const child = spawn('turbo', args, {
    stdio: 'inherit',
    env,
    detached: hostRuntime.platform !== 'win32',
    windowsHide: true,
  });
  const deadline = armDeadline(child, options);
  return new Promise<number>((resolve) => {
    child.on('error', () => {
      deadline.disarm();
      resolve(1);
    });
    child.on('close', (code, signal) => {
      deadline.disarm();
      resolve(
        gateExitCode({
          deadlineHit: deadline.deadlineHit(),
          signal,
          code,
        })
      );
    });
  });
}

function killTree(child: ChildProcess, signal: NodeJS.Signals): void {
  const pid = child.pid;
  if (pid !== undefined) killProcessTree(pid, signal);
}

function armDeadline(
  child: ChildProcess,
  options: RunTurboOptions
): { readonly disarm: () => void; readonly deadlineHit: () => boolean } {
  const { deadlineSeconds, root } = options;
  let deadlineHit = false;
  const forward = (signal: NodeJS.Signals) => () => killTree(child, signal);
  const onInt = forward('SIGINT');
  const onTerm = forward('SIGTERM');
  process.on('SIGINT', onInt);
  process.on('SIGTERM', onTerm);
  const termAt = Number.isFinite(deadlineSeconds)
    ? wallTimers.setTimeout(() => {
        deadlineHit = true;
        console.error(
          `turbo-ci-run: hard deadline of ${String(deadlineSeconds)}s reached; asking turbo to flush finished cache uploads.`
        );
        if (child.pid !== undefined) {
          console.error(describeRunningTasks(child.pid, root));
        }
        killTree(child, 'SIGTERM');
      }, deadlineSeconds * 1000)
    : undefined;
  const killAt = Number.isFinite(deadlineSeconds)
    ? wallTimers.setTimeout(
        () => {
          deadlineHit = true;
          console.error(
            `turbo-ci-run: cache flush window of ${String(DEADLINE_FLUSH_MS)}ms elapsed; killing the run.`
          );
          console.error(
            'turbo-ci-run: tasks that finished before the kill are cached, so a ' +
              'rerun resumes from here. Fix a wedged task, or raise the deadline in ' +
              'platform/build/workspace-cli-harness/scripts/verify-budget.ts with the measurement.'
          );
          killTree(child, 'SIGKILL');
        },
        deadlineSeconds * 1000 + DEADLINE_FLUSH_MS
      )
    : undefined;
  return {
    deadlineHit: () => deadlineHit,
    disarm: () => {
      wallTimers.clearTimeout(termAt);
      wallTimers.clearTimeout(killAt);
      process.off('SIGINT', onInt);
      process.off('SIGTERM', onTerm);
    },
  };
}
