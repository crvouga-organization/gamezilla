import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { admittedEnv, needsAdmission } from './local-verify-command';
import { openLocalVerifyLease } from './local-verify-lease';
import { localVerifyLeasePath } from './local-verify-path';

test('CI and nested jobs keep their admission, dead owners do not', () => {
  expect(needsAdmission({})).toBe(true);
  expect(needsAdmission({ CI: 'true' })).toBe(false);
  expect(needsAdmission({ GITHUB_ACTIONS: 'true' })).toBe(false);
  expect(needsAdmission(admittedEnv({}))).toBe(false);
  expect(needsAdmission({ TURBO_LOCAL_VERIFY_PID: '2147483647' })).toBe(true);
  expect(admittedEnv({})).toMatchObject({
    GOMAXPROCS: '1',
    RAYON_NUM_THREADS: '1',
    VERIFY_LINT_THREADS: '1',
  });
  expect(admittedEnv({ GOMAXPROCS: '2' })['GOMAXPROCS']).toBe('2');
});

const root = join(import.meta.dirname, '../../../..');
const gate = join(import.meta.dirname, 'local-verify-command.ts');

function localEnv(home: string) {
  return {
    ...process.env,
    HOME: home,
    CI: 'false',
    GITHUB_ACTIONS: 'false',
    TURBO_LOCAL_VERIFY_PID: undefined,
  };
}

test('nested commands share the outer slot and preserve the child verdict', async () => {
  const home = mkdtempSync(join(tmpdir(), 'nested-lease-'));
  const command = [process.execPath, gate];
  try {
    const child = Bun.spawn(
      [...command, ...command, process.execPath, '-e', 'process.exit(17)'],
      { env: localEnv(home), stderr: 'pipe' }
    );
    expect(await child.exited).toBe(17);
    expect(await new Response(child.stderr).text()).toBe('');
    const next = openLocalVerifyLease(localVerifyLeasePath(home));
    try {
      expect(next.tryAcquire()).toBe(true);
    } finally {
      next.close();
    }
  } finally {
    removeTree(home, { whenLocked: 'leave' });
  }
});

test.each([
  ['tsc', [join(root, 'node_modules/.bin/tsc')]],
  ['biome', [join(root, 'node_modules/.bin/biome'), 'check']],
  ['bun lint', [process.execPath, 'lint', '--no-script']],
] as const)(
  'the workspace queues %s and propagates failure',
  async (_tool, command) => {
    const home = mkdtempSync(join(tmpdir(), 'command-lease-'));
    const lease = openLocalVerifyLease(localVerifyLeasePath(home));
    try {
      expect(lease.tryAcquire()).toBe(true);
      const child = Bun.spawn(
        [process.execPath, gate, ...command, '--invalid-verification-flag'],
        {
          cwd: root,
          env: localEnv(home),
          stderr: 'pipe',
          stdout: 'ignore',
        }
      );
      try {
        const line = await child.stderr.getReader().read();
        expect(new TextDecoder().decode(line.value)).toContain(
          'Queued behind another local verification'
        );
        expect(child.exitCode).toBeNull();
      } finally {
        lease.close();
      }
      expect(await child.exited).toBe(1);
    } finally {
      lease.close();
      removeTree(home, { whenLocked: 'leave' });
    }
  }
);

test.each([
  [undefined, undefined, 'off'],
  ['on', undefined, 'on'],
  [undefined, '90', 'on'],
  ['off', '90', 'off'],
] as const)(
  'local admission propagates %s with a deadline of %s as %s',
  async (mode, deadline, expected) => {
    const home = mkdtempSync(join(tmpdir(), 'verify-limits-'));
    try {
      const child = Bun.spawn(
        [
          process.execPath,
          gate,
          process.execPath,
          '-e',
          'console.log(process.env.VERIFY_TIME_LIMITS)',
        ],
        {
          env: {
            ...localEnv(home),
            VERIFY_CI_STAGE: undefined,
            VERIFY_TIME_LIMITS: mode,
            VERIFY_DEADLINE_SECONDS: deadline,
          },
          stdout: 'pipe',
        }
      );
      expect(await child.exited).toBe(0);
      expect((await new Response(child.stdout).text()).trim()).toBe(expected);
    } finally {
      removeTree(home, { whenLocked: 'leave' });
    }
  }
);
