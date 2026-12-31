// @io-wall-ok clock environment
import {
  describeStatus,
  pauseFactory,
  readStatus,
  resumeFactory,
} from '@platform/factory-shared/control';
import { assemble } from './assembly';
import { serveConsole } from './console-server';
import type { FactoryConfig } from './factory-config';
import { printLine, processHost, warn } from './process-host';
import type { Wiring } from './wiring';

function usage(config: FactoryConfig): string {
  return `The software factory turns ready work items into pull requests, merges the ones with auto-merge enabled
and starts overdue pipelines. Its rules know no provider: each outside system sits behind a port,
and configuration decides which provider answers each port.

Usage: ${config.command} <command> [options]

  status                      Is the factory paused, and which pull requests could still land?
  pause --reason "<why>"      Stop new work and the merge queue,
                              and disable auto-merge on open pull requests.
        [--keep-auto-merge]   Leave auto-merge enabled everywhere (stops new work only).
        [--except 12,34]      Keep auto-merge enabled on these pull requests.
  resume                      Lift the pause; the next run restarts work.
  console                     Serve the console API on 127.0.0.1:4173
                              (CONSOLE_TOKEN requires a bearer token).

Options for every command: --repo owner/name (default: this checkout's repository).
A run in progress stops before its next write.

Packages (platform/factory):
  factory-shared                 rules, ports and use cases. It names no provider.
  factory-adapter-github-shared  issues, labels, pull requests, the merge queue, Actions and variables
  factory-adapter-memory-shared  everything in memory or in one JSON file
  factory-adapter-agent-shared   a worker that asks a model for edits
  factory-adapter-docker-server  a sandbox without network for the worker's checks
  factory-server                 these programs: process access and wiring from configuration
  A repository supplies one configuration (FactoryConfig in factory-server/src/factory-config.ts):
  the paths the factory may edit, its pipelines, labels, branch names and checks.
Providers:
  FACTORY_PROVIDERS picks a provider per port group, for example "tracker=local,pause=github"
  or "all=local". Groups: tracker, pause, host, pipelines, settings.
  github (default)  through the gh CLI or, with FACTORY_GITHUB_TRANSPORT=fetch, a token.
  local             everything in one JSON file (FACTORY_STATE, default
                    .cache/factory/local-state.json). No network, no account.
  To add one: implement the Provider port in a new adapter package and name it in
  factory-server/src/assembly.ts. No rule changes.
Model:
  INFERENCE_PROTOCOL (chat-completions or ollama), INFERENCE_ENDPOINT (HTTPS) and
  INFERENCE_MODEL, plus the optional INFERENCE_TOKEN.
Work waits in the tracker during an outage. Factory pull requests merge on their own once the required checks pass.
One whose checks fail, or that conflicts with the trunk, is closed and its work item is tried again.
Work that fails before it has a pull request is tried again too. Each new try is told why the earlier ones
failed. The third failure moves the work item to triage. A try gives up after FACTORY_WORK_MINUTES (default 25).
${config.notes}`;
}

function flag(argv: readonly string[], name: string): string | undefined {
  const at = argv.indexOf(name);
  return at >= 0 ? argv[at + 1] : undefined;
}

function repository(argv: readonly string[]): string | undefined {
  const given =
    flag(argv, '--repo') ??
    process.env['FACTORY_REPOSITORY'] ??
    process.env['GITHUB_REPOSITORY'];
  if (given) return given;
  const host = processHost();
  const done = host.spawn('gh', [
    'repo',
    'view',
    '--json',
    'nameWithOwner',
    '--jq',
    '.nameWithOwner',
  ]);
  return done.status === 0 ? done.stdout.trim() : undefined;
}

function parseExcept(argv: readonly string[]): readonly string[] {
  const raw = flag(argv, '--except');
  if (!raw) return [];
  const ids = raw.split(',').map((part) => part.trim().replace(/^#/, ''));
  if (ids.some((id) => !/^[1-9]\d*$/.test(id)))
    throw new Error('--except takes a comma-separated list of numbers');
  return ids;
}

async function pause(wiring: Wiring, argv: readonly string[]): Promise<number> {
  const reason = flag(argv, '--reason');
  if (!reason) throw new Error('pause needs --reason "<why>"');
  const result = await pauseFactory(wiring, {
    reason,
    disableAutoMerge: !argv.includes('--keep-auto-merge'),
    except: parseExcept(argv),
    at: new Date().toISOString(),
  });
  printLine(
    `${result.alreadyPaused ? 'Already paused by' : 'Paused:'} #${result.pause.id} ${result.pause.url}`
  );
  if (result.disabled.length > 0)
    printLine(
      `Auto-merge disabled on ${result.disabled.map((id) => `#${id}`).join(', ')}.`
    );
  for (const line of result.failed)
    printLine(`Could not disable auto-merge on ${line}`);
  return result.failed.length > 0 ? 1 : 0;
}

async function resume(wiring: Wiring): Promise<number> {
  const result = await resumeFactory(wiring, new Date().toISOString());
  printLine(
    result.wasPaused
      ? `Resumed: lifted ${result.lifted.map((id) => `#${id}`).join(', ')}. The next run restarts work.`
      : 'The factory was not paused.'
  );
  return 0;
}

const COMMANDS = ['status', 'pause', 'resume', 'console'];

async function run(
  config: FactoryConfig,
  argv: readonly string[]
): Promise<number | undefined> {
  const command = argv[0] ?? '--help';
  if (!COMMANDS.includes(command)) {
    printLine(usage(config));
    return command === '--help' ? 0 : 2;
  }
  const local = processHost();
  const host = {
    ...local,
    env: { ...local.env, FACTORY_REPOSITORY: repository(argv) },
  };
  if (command === 'console') {
    printLine(serveConsole(host, config));
    return undefined;
  }
  const wiring = assemble(host, config);
  if (command === 'pause') return pause(wiring, argv);
  if (command === 'resume') return resume(wiring);
  printLine(describeStatus(await readStatus(wiring)));
  return 0;
}

export async function controlProgram(
  config: FactoryConfig,
  argv: readonly string[]
): Promise<number | undefined> {
  try {
    return await run(config, argv);
  } catch (error) {
    warn(error instanceof Error ? error.message : String(error));
    return 1;
  }
}
