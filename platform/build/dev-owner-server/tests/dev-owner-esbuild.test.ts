import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { killAllEsbuildServices } from '@platform/dev-owner-server/kill-orphan-esbuild';
import { removeTree } from '@platform/fs-server/remove-tree';

const checkout = mkdtempSync(join(tmpdir(), 'dev-owner-esbuild-'));

const start = (argument: string) =>
  Bun.spawn(
    [
      process.execPath,
      '-e',
      'console.log("up"); setInterval(() => undefined, 1_000)',
      join(checkout, 'esbuild'),
      argument,
    ],
    { stdout: 'pipe' }
  );
const service = start('--service=0.28.0');
const build = start('--watch');

afterEach(() => {
  service.kill();
  build.kill();
  removeTree(checkout, { whenLocked: 'leave' });
});

test('esbuild cleanup ends the services of a checkout and leaves its other builds alone', async () => {
  for (const { stdout } of [service, build]) await stdout.getReader().read();
  killAllEsbuildServices({ commandIncludes: checkout });
  await service.exited;
  expect(service.signalCode).toBe('SIGKILL');
  expect(build.exitCode).toBeNull();
});
