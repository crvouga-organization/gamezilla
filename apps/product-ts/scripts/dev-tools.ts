// @io-wall-ok process environment
export function startDevTools() {
  if (!process.env['WORKSPACE_LAUNCH_LOG']) return;
  const child = Bun.spawn([process.execPath, '--hot', 'tools.ts'], {
    stdin: 'ignore',
    stdout: 'inherit',
    stderr: 'inherit',
  });
  const stop = () => child.kill();
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
  let stopping = false;
  const markStopping = () => { stopping = true; };
  for (const signal of signals) process.once(signal, markStopping);
  process.once('exit', stop);
  void child.exited.then((code) => {
    process.off('exit', stop);
    for (const signal of signals) process.off(signal, markStopping);
    if (code === 1 && !stopping)
      process.stdout.write(
        'Tools unavailable. Relaunch Localhost for a fresh link.\n'
      );
  });
  return child;
}
