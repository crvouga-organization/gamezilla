#!/usr/bin/env bun
// @io-wall-ok clock process
import { spawnSync } from 'node:child_process';
import {
  describeStatus,
  type Gh,
  pauseFactory,
  readStatus,
  resumeFactory,
} from './factory-pause';

const USAGE = `The software factory runs in .github/workflows/factory.yml. It turns agent-ready issues
into pull requests, merges armed ones and wakes overdue monitors.

Usage: bun run factory <command> [options]

  status                      Is the factory paused, and which PRs could still land?
  pause --reason "<why>"      Stop dispatch, the merge lane, releases and infra applies,
                              and disable auto-merge on open PRs.
        [--keep-armed]        Leave auto-merge armed everywhere (stops new work only).
        [--except 12,34]      Keep auto-merge armed on these PRs (e.g. the refactor PR).
  resume                      Close the pause issue(s); the next sweep (<= 5 min) restarts work.

Options for every command: --repo owner/name (default: this checkout's repository).
A sweep that is running stops before its next write.

Setup:
  Secret FACTORY_GITHUB_TOKEN in the "factory" environment: a fine-grained token with write
  access to Contents, Issues, Pull requests and Workflows. Then set the repository variable
  FACTORY_ENABLED=true. Until then only the clock runs.
  The "factory-clock" environment needs a wait timer of 5 minutes: it paces the sweeps.
Model:
  Variables INFERENCE_PROTOCOL (chat-completions or ollama), INFERENCE_ENDPOINT (HTTPS) and
  INFERENCE_MODEL, plus the optional secret INFERENCE_TOKEN in "factory".
Work waits in GitHub during an outage. Factory pull requests wait for a person to arm them.`;

const gh: Gh = (args) => {
  const run = spawnSync('gh', [...args], {
    encoding: 'utf8',
    timeout: 60_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  return {
    ok: run.status === 0,
    text:
      (run.status === 0 ? run.stdout : run.stderr) || String(run.error ?? ''),
  };
};

function flag(argv: readonly string[], name: string): string | undefined {
  const at = argv.indexOf(name);
  return at >= 0 ? argv[at + 1] : undefined;
}

function resolveRepo(argv: readonly string[]): string {
  const given = flag(argv, '--repo');
  if (given) return given;
  const done = gh([
    'repo',
    'view',
    '--json',
    'nameWithOwner',
    '--jq',
    '.nameWithOwner',
  ]);
  if (!done.ok)
    throw new Error(`Cannot resolve repository: ${done.text.trim()}`);
  return done.text.trim();
}

function parseExcept(argv: readonly string[]): readonly number[] {
  const raw = flag(argv, '--except');
  if (!raw) return [];
  const numbers = raw
    .split(',')
    .map((part) => Number(part.trim().replace(/^#/, '')));
  if (numbers.some((n) => !Number.isSafeInteger(n) || n < 1))
    throw new Error('--except takes a comma-separated list of PR numbers');
  return numbers;
}

function printLine(text: string): void {
  process.stdout.write(`${text}\n`);
}

function pause(repo: string, argv: readonly string[]): number {
  const reason = flag(argv, '--reason');
  if (!reason) throw new Error('pause needs --reason "<why>"');
  const result = pauseFactory(repo, gh, {
    reason,
    disarm: !argv.includes('--keep-armed'),
    except: parseExcept(argv),
    nowIso: new Date().toISOString(),
  });
  printLine(
    `${result.alreadyPaused ? 'Already paused by' : 'Paused:'} #${result.issue.number} ${result.issue.url}`
  );
  if (result.disarmed.length > 0)
    printLine(
      `Auto-merge disabled on ${result.disarmed.map((n) => `#${n}`).join(', ')}.`
    );
  for (const line of result.failed) printLine(`Could not disarm ${line}`);
  return result.failed.length > 0 ? 1 : 0;
}

function resume(repo: string): number {
  const result = resumeFactory(repo, gh, new Date().toISOString());
  printLine(
    result.wasPaused
      ? `Resumed: closed ${result.closed.map((n) => `#${n}`).join(', ')}. The next sweep restarts work.`
      : 'The factory was not paused.'
  );
  return 0;
}

function main(argv: readonly string[]): number {
  const command = argv[0];
  if (command !== 'status' && command !== 'pause' && command !== 'resume') {
    printLine(USAGE);
    return command === undefined || command === '--help' ? 0 : 2;
  }
  const repo = resolveRepo(argv);
  if (command === 'pause') return pause(repo, argv);
  if (command === 'resume') return resume(repo);
  printLine(describeStatus(readStatus(repo, gh)));
  return 0;
}

if (import.meta.main) {
  try {
    process.exit(main(process.argv.slice(2)));
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n`
    );
    process.exit(1);
  }
}
