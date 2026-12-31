import { expect, test } from 'bun:test';
import { realpathSync } from 'node:fs';
import { capture, run } from '../src/command';
import { hostRuntime } from '../src/host';

test('synchronous commands use the requested environment and working directory', () => {
  const context = { cwd: import.meta.dir, env: { COMMAND_MARKER: 'child' } };
  const result = capture(
    hostRuntime.execPath,
    [
      '-e',
      'console.log(process.env.COMMAND_MARKER);console.log(process.cwd())',
    ],
    context
  );
  expect(result.status).toBe(0);
  expect(result.stdout.trim().split(/\r?\n/)).toEqual([
    'child',
    realpathSync(context.cwd),
  ]);
  expect(result.stderr).toBe('');
});

test('capture reports a nonzero exit and run propagates it', () => {
  const args = ['-e', 'process.exit(23)'];
  expect(capture(hostRuntime.execPath, args).status).toBe(23);
  expect(() => run(hostRuntime.execPath, args)).toThrow('exited 23');
});
