#!/usr/bin/env bun
// @io-wall-ok clock environment process
import {
  describeStatus,
  pauseFactory,
  readStatus,
  resumeFactory,
} from '../app/control';
import { type Wiring, wire } from '../composition/wiring';
import { serveConsole } from './console-server';
import { printLine, processHost, warn } from './host';

const USAGE = `The software factory turns ready work items into pull requests, merges the ones with auto-merge enabled
and wakes overdue monitors. Its rules know no provider: each outside system sits behind a port,
and configuration decides which provider answers each port.

Usage: bun run factory <command> [options]

  status                      Is the factory paused, and which pull requests could still land?
  pause --reason "<why>"      Stop dispatch, the merge queue, releases and infra applies,
                              and disable auto-merge on open pull requests.
        [--keep-auto-merge]   Leave auto-merge enabled everywhere (stops new work only).
        [--except 12,34]      Keep auto-merge enabled on these pull requests.
  resume                      Lift the pause; the next run (<= 5 min) restarts work.
  console                     Serve the console API on 127.0.0.1:4173 for apps/factory-console
                              (CONSOLE_TOKEN requires a bearer token).

Options for every command: --repo owner/name (default: this checkout's repository).
A run in progress stops before its next write.

Design (platform/build/workspace-cli-harness/scripts/factory):
  domain/ rules, ports/ interfaces, app/ use cases, adapters/<provider>/ implementations,
  composition/ wiring from configuration, entry/ programs. Imports point inward only;
  tests/architecture.test.ts fails when a rule names a provider or an adapter leaks inward.
Providers:
  FACTORY_PROVIDERS picks a provider per port group, for example "tracker=local,pause=github"
  or "all=local". Groups: tracker, pause, host, pipelines, settings.
  github (default)  issues, labels, pull requests, the merge queue, Actions and variables,
                    through the gh CLI or, with FACTORY_GITHUB_TRANSPORT=fetch, a token.
  local             everything in one JSON file (FACTORY_STATE, default
                    .cache/factory/local-state.json). No network, no account.
  To add one: implement the ports in adapters/<name>/, add the name to
  composition/selection.ts and build it in composition/wiring.ts. No rule changes.
  Release, infra and monitor workflows read the GitHub pause label themselves: a pause kept
  on another provider stops the factory but not those workflows.
Setup with GitHub:
  Secret FACTORY_GITHUB_TOKEN in the "factory" environment: a fine-grained token with write
  access to Contents, Issues, Pull requests and Workflows. Then set the repository variable
  FACTORY_ENABLED=true. Until then only the clock runs.
  The "factory-clock" environment needs a wait timer of 5 minutes: it paces the runs.
Model:
  Variables INFERENCE_PROTOCOL (chat-completions or ollama), INFERENCE_ENDPOINT (HTTPS) and
  INFERENCE_MODEL, plus the optional secret INFERENCE_TOKEN in "factory".
Work waits in the tracker during an outage. Factory pull requests wait for a person to enable auto-merge.
On GitHub a pause is an open issue labelled factory-paused.`;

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
  const host = processHost(false);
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

async function main(argv: readonly string[]): Promise<number | undefined> {
  const command = argv[0] ?? '--help';
  if (!COMMANDS.includes(command)) {
    printLine(USAGE);
    return command === '--help' ? 0 : 2;
  }
  const local = processHost(false);
  const host = {
    ...local,
    env: { ...local.env, FACTORY_REPOSITORY: repository(argv) },
  };
  if (command === 'console') {
    printLine(serveConsole(host));
    return undefined;
  }
  const wiring = wire(host);
  if (command === 'pause') return pause(wiring, argv);
  if (command === 'resume') return resume(wiring);
  printLine(describeStatus(await readStatus(wiring)));
  return 0;
}

if (import.meta.main) {
  try {
    const code = await main(process.argv.slice(2));
    if (code !== undefined) process.exit(code);
  } catch (error) {
    warn(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
