import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { killAllEsbuildServices } from '@platform/dev-owner-server/kill-orphan-esbuild';

function withoutPath(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).filter(([key]) => key.toUpperCase() !== 'PATH')
  );
}

function cleanupWithoutPs(platform: NodeJS.Platform) {
  const script = `
    import { killAllEsbuildServices, killOrphanEsbuildServices } from '@platform/dev-owner-server/kill-orphan-esbuild';
    const options = { commandIncludes: ${JSON.stringify(import.meta.dir)}, platform: ${JSON.stringify(platform)} };
    killOrphanEsbuildServices(options);
    killAllEsbuildServices(options);
  `;
  return Bun.spawnSync([process.execPath, '-e', script], {
    cwd: import.meta.dir,
    env: {
      ...withoutPath(process.env),
      PATH: join(import.meta.dir, 'no-such-bin'),
    },
    stdout: 'pipe',
    stderr: 'pipe',
  });
}

test('esbuild cleanup is a no-op on Windows, where there is no ps to snapshot', () => {
  // regression: windows-ci-esbuild-cleanup-ps
  expect(cleanupWithoutPs('win32').exitCode).toBe(0);
  const posix = cleanupWithoutPs('linux');
  expect(posix.exitCode).not.toBe(0);
  expect(posix.stderr.toString()).toContain(
    'Ownership process snapshot failed'
  );
});

test.skipIf(process.platform === 'win32')(
  'esbuild cleanup ends the services of a checkout and leaves its other builds alone',
  async () => {
    const checkout = mkdtempSync(join(tmpdir(), 'esbuild-cleanup-'));
    const start = (...args: readonly string[]) =>
      Bun.spawn(
        [
          process.execPath,
          '-e',
          'console.log("up"); setInterval(() => undefined, 1_000)',
          join(checkout, 'esbuild'),
          ...args,
        ],
        { stdout: 'pipe' }
      );
    const running = [start('--service=0.28.0'), start('--watch')] as const;
    const [service, build] = running;
    try {
      for (const { stdout } of running) await stdout.getReader().read();
      killAllEsbuildServices({ commandIncludes: checkout });
      await service.exited;
      expect(service.signalCode).toBe('SIGKILL');
      expect(build.exitCode).toBeNull();
    } finally {
      for (const child of running) child.kill();
      rmSync(checkout, { recursive: true });
    }
  }
);
