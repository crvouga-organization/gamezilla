// @io-wall-ok process environment
import { SetupError } from './tool-form';
export function setupPort() {
  const port = Number(process.env['SETUP_PORT'] ?? 0);
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw new SetupError('Invalid SETUP_PORT');
  return port;
}
export async function reportSetup(url: string, finished: Promise<number>) {
  process.stdout.write(
    (process.env['WORKSPACE_LAUNCH_LOG'] ? 'Tools: ' : '') + url + '\n'
  );
  process.exitCode = await finished;
}

export type CommandOptions = {
  cwd?: string;
  env?: Record<string, string>;
  input?: string | Uint8Array;
  failure?: string;
  reportExit?: boolean;
};
export async function command(args: string[], opts: CommandOptions = {}) {
  return (await commandResult(args, opts)).output;
}
export async function commandResult(args: string[], opts: CommandOptions = {}) {
  const child = Bun.spawn(args, {
    ...(opts.cwd ? { cwd: opts.cwd } : {}),
    env: {
      ...process.env,
      GH_PROMPT_DISABLED: '1',
      GIT_TERMINAL_PROMPT: '0',
      ...opts.env,
    },
    stdin:
      opts.input === undefined
        ? 'ignore'
        : new Blob([
            typeof opts.input === 'string'
              ? opts.input
              : Uint8Array.from(opts.input),
          ]),
    stdout: 'pipe',
    stderr: 'ignore',
  });
  const [status, output] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
  ]);
  if (status !== 0 && !(opts.reportExit && status === 1 && output.trim()))
    throw new SetupError(
      opts.failure ??
        'Command failed. Check the tool installation and account permissions.'
    );
  return { output: output.trim(), status };
}
