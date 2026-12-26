// @io-wall-ok process environment
import { join } from 'node:path';

export function startDevTools() {
  if (!process.env['WORKSPACE_LAUNCH_LOG']) return;
  const child = Bun.spawn(
    [process.execPath, '--hot', join(import.meta.dir, '../../tools.ts')],
    {
      stdin: 'ignore',
      stdout: 'inherit',
      stderr: 'inherit',
    }
  );
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
  let stopping = false;
  const stop = () => {
    stopping = true;
    child.kill();
  };
  for (const signal of signals) process.once(signal, stop);
  process.once('exit', stop);
  void child.exited.then((code) => {
    process.off('exit', stop);
    for (const signal of signals) process.off(signal, stop);
    if (code === 1 && !stopping)
      process.stdout.write(
        'Tools unavailable. Relaunch Localhost for a fresh link.\n'
      );
  });
  return child;
}
