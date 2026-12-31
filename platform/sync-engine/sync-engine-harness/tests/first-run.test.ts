import { expect, test } from 'bun:test';

test('a scenario takes the same path on its first run in a process as on the next', async () => {
  // regression: sync-scenario-first-run-differs
  const child = Bun.spawn(
    [
      process.execPath,
      '--conditions=browser',
      '--conditions=development',
      `${import.meta.dir}/first-run-fixture.ts`,
    ],
    { stdout: 'pipe', stderr: 'inherit' }
  );
  const said = await new Response(child.stdout).text();
  expect(await child.exited).toBe(0);
  expect(said).toBe('the same');
}, 30_000);
