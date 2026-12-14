// @io-wall-ok process environment
export function startDevTools() {
  if (!process.env['WORKSPACE_LAUNCH_LOG']) return;
  const child = Bun.spawn([process.execPath, '--hot', 'tools.ts'], {
    stdin: 'ignore',
    stdout: 'inherit',
    stderr: 'inherit',
  });
  const stop = () => child.kill();
  process.once('exit', stop);
  void child.exited.then((code) => {
    process.off('exit', stop);
    if (code === 1)
      process.stdout.write(
        'Tools unavailable or expired. Relaunch Localhost for a fresh link.\n'
      );
  });
  return child;
}
