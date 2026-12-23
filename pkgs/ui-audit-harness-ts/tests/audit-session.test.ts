import { expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmdirSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ensureBundle } from '../scripts/audit-build';
import {
  auditSession,
  auditWorkers,
  runBrowsers,
} from '../scripts/audit-session';

function fixture(prefix: string) {
  const path = mkdtempSync(prefix);
  return {
    path,
    [Symbol.dispose]() {
      for (const file of [
        'bundle.inputs',
        'bundle/index.json',
        'bundle/iframe.html',
      ])
        rmSync(join(path, file), { force: true });
      if (existsSync(join(path, 'bundle'))) rmdirSync(join(path, 'bundle'));
      rmdirSync(path);
    },
  };
}

test('overlapping builds cannot replace a live audit and exit releases the slot', () => {
  using scratch = fixture(join(tmpdir(), 'audit-test-'));
  const dir = scratch.path;
  {
    using _active = auditSession(dir);
    expect(() => auditSession(dir)).toThrow('audit session');
  }
  using _next = auditSession(dir);
});
test('an abandoned audit can be reclaimed without replacing the next active owner', () => {
  using scratch = fixture(join(tmpdir(), 'audit-recover-'));
  const active = join(scratch.path, 'active');
  mkdirSync(active);
  mkdirSync(join(active, 'owner-99999999-abc123'));
  using _owner = auditSession(scratch.path);
  expect(() => auditSession(scratch.path)).toThrow('audit session');
});

test('bounded browsers close before failure propagates, including page startup failures', async () => {
  expect(auditWorkers(undefined, 64)).toBe(2);
  expect(auditWorkers('100', 1)).toBe(1);
  expect(() => auditWorkers('NaN', 8)).toThrow();
  const closed: number[] = [];
  const firstClosed = Promise.withResolvers<void>();
  let next = 0;
  await expect(
    runBrowsers(
      2,
      () => {
        const id = next++;
        return Promise.resolve({
          id,
          close: () => {
            closed.push(id);
            if (id === 0) firstClosed.resolve();
            return Promise.resolve();
          },
        });
      },
      async (browser) => {
        if (browser.id === 0) throw new Error('page failed');
        await firstClosed.promise;
      }
    )
  ).rejects.toThrow('page failed');
  expect(closed).toEqual([0, 1]);
});

test('two unchanged audits build once and interrupted builds cannot publish a hit', async () => {
  using scratch = fixture(join(tmpdir(), 'audit-bundle-'));
  const dir = scratch.path;
  const bundle = join(dir, 'bundle');
  let calls = 0;
  let key = 'first';
  const run = () =>
    ensureBundle(
      bundle,
      () => key,
      () => {
        calls++;
        mkdirSync(bundle, { recursive: true });
        writeFileSync(join(bundle, 'index.json'), '{}');
        writeFileSync(join(bundle, 'iframe.html'), 'ready');
        if (key === 'fail') throw new Error('build failed');
        return Promise.resolve();
      }
    );
  await run();
  await run();
  expect(calls).toBe(1);
  unlinkSync(join(bundle, 'iframe.html'));
  await run();
  expect(calls).toBe(2);
  key = 'second';
  await run();
  expect(calls).toBe(3);
  key = 'fail';
  await expect(run()).rejects.toThrow('build failed');
  key = 'second';
  await run();
  expect(calls).toBe(5);
});
