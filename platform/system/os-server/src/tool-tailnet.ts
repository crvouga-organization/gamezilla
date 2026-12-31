// @io-wall-ok process environment
import { findExecutable } from './command';
import { command } from './setup-command';
import { SetupError } from './tool-form';

export type Tailnet = { host: string; login: string };

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object')
    throw new SetupError('Check Tailscale status and device ownership.');
  return Object.fromEntries(Object.entries(value));
}

export function tailnetIdentity(status: string): Tailnet {
  const info = record(JSON.parse(status));
  const self = record(info['Self']);
  const host = String(self['DNSName']).replace(/\.$/, '');
  const user = record(record(info['User'])[String(self['UserID'])]);
  const login = user['LoginName'];
  if (
    info['BackendState'] !== 'Running' ||
    !/^[-a-z0-9]+\.[-a-z0-9]+\.ts\.net$/i.test(host) ||
    typeof login !== 'string' ||
    !login
  )
    throw new SetupError(
      'Check the Tailscale connection, MagicDNS and device owner.'
    );
  return { host, login };
}

export function servesHost(status: string, host: string) {
  try {
    const web = record(record(JSON.parse(status))['Web']);
    return Object.hasOwn(web, host + ':443');
  } catch {
    return false;
  }
}

export async function toolRemote() {
  const mode = process.env['TOOLS_REMOTE'];
  if (mode === 'local') return;
  if (mode && mode !== 'tailscale')
    throw new SetupError('TOOLS_REMOTE must be local or tailscale.');
  let status: string | undefined;
  if (!mode) {
    if (!autoRemote()) return;
    status = await command(['tailscale', 'serve', 'status', '--json']).catch(
      () => ''
    );
    if (!status) return;
  }
  const identity = tailnetIdentity(
    await command(['tailscale', 'status', '--json'], {
      failure: 'Connect to Tailscale first or use TOOLS_REMOTE=local.',
    })
  );
  if (status !== undefined && !servesHost(status, identity.host)) return;
  return identity;
}

async function publish(program: string[], port: string) {
  const child = Bun.spawn(
    [...program, 'serve', '--https=' + port, 'http://127.0.0.1:' + port],
    { stdin: 'ignore', stdout: 'pipe', stderr: 'ignore' }
  );
  const reader = child.stdout.getReader();
  try {
    const first = await reader.read();
    if (
      !first.done &&
      new TextDecoder()
        .decode(first.value)
        .includes('Available within your tailnet')
    )
      return child;
    child.kill();
    await child.exited;
    return;
  } finally {
    reader.releaseLock();
  }
}
export async function serveTailnet(port: string) {
  const child =
    (await publish(['tailscale'], port)) ??
    (findExecutable('/usr/bin/tailscale') && findExecutable('/usr/bin/sudo')
      ? await publish(['/usr/bin/sudo', '-n', '/usr/bin/tailscale'], port)
      : undefined);
  if (!child)
    throw new SetupError(
      'Private HTTPS unavailable. Check Tailscale Serve permissions or use TOOLS_REMOTE=local with SSH forwarding.'
    );
  const stop = () => child.kill();
  const events = ['exit', 'SIGINT', 'SIGTERM', 'SIGHUP'] as const;
  for (const event of events) process.once(event, stop);
  return {
    exited: child.exited,
    async stop() {
      for (const event of events) process.off(event, stop);
      stop();
      await child.exited;
    },
  };
}

function autoRemote() {
  if (
    process.env['SETUP_PORT'] ||
    (!process.env['T3CODE_HOME'] &&
      !process.cwd().replaceAll('\\', '/').includes('/.t3/worktrees/'))
  )
    return false;
  return Boolean(findExecutable('tailscale'));
}
