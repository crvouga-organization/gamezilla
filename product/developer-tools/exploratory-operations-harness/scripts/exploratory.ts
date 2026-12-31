#!/usr/bin/env bun
// @io-wall-ok filesystem process environment
import { appendFileSync } from 'node:fs';
import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import {
  GitHubRateLimited,
  ghAccess,
  workflowRunUrl,
} from '@product/exploratory-findings-server/gh-command';
import { originRepository } from '@product/scenario-player-harness/checkout';
import type { Command, CommandSurroundings } from '../src/command';

const USAGE = `Exploratory testing: looks for defects nobody knows about yet.

  bun run --silent exploratory run        explore on this machine; exits with 1 when it finds a failure
      [--target <id or prefix>]...          only these targets (default: all)
      [--changed]                           only targets whose packages changed since origin/main
      [--minutes 1] [--lanes 2] [--profile quick|standard|deep] [--seed <text>]
  bun run --silent exploratory sweep --replay <file> [--limit 500] [--fault <action|network>] [--phase <before-commit|after-commit|before-ack|retry|recovery>] [--pairs] [--then-fault <action|network>] [--then-phase <phase>] [--races] [--deadlines] [--require-fired]
                                            sweep fault placements and print JSON with replays
  bun run --silent exploratory replay --issue <n>
      [--fidelity in-process|localhost]     play it where it was found, or closer to production
      [--original]                          play it on the commit where it was found
  bun run on-stack bun run --silent exploratory compare (--issue <n> | --replay <file>)
                                            play one recording in the simulation and in a real browser
                                            on a real local stack; exits with 0 when both behave alike
  bun run --silent exploratory classify --issue <n> --finding <kind> --reason "<evidence>"
      [--basis <file>] [--intended]         record what the finding turned out to be
  bun run --silent exploratory report     what exploratory testing found, fixed and costs
      [--out <file>]                        the same figures as JSON
  bun run --silent exploratory detection  how many defects planted in real modules it finds; nothing is
                                            changed on disk; exits with 1 when a result is missing or
                                            cannot be trusted
      [--mutant <id or prefix>]...          only these planted defects (default: all)
      [--target <id or prefix>]...          only with these targets (default: every target of the module)
      [--seconds 20] [--lanes 2]            for each planted defect and group of targets: the scenarios that
                                            usually fit in these seconds; a slow machine only takes longer
      [--shard <n>/<of>]                    only this part of them, to share the work between machines
      [--out <file>] [--findings <file>]    the result, saved after every planted defect, and the findings
                                            as synthetic findings
  bun run --silent exploratory detection --merge <folder> [--out <file>]
                                            one result from the result files of all shards

The workflow exploratory-testing.yml uses: plan, shard, compare, merge, next. The health workflow uses: health.
`;

const COMMANDS: Readonly<Record<string, () => Promise<Command>>> = {
  run: async () => (await import('../src/run-command')).runCommand,
  sweep: async () => (await import('../src/replay-command')).sweepCommand,
  replay: async () => (await import('../src/replay-command')).replayCommand,
  classify: async () =>
    (await import('../src/classify-command')).classifyCommand,
  report: async () => (await import('../src/health-command')).reportCommand,
  detection: async () =>
    (await import('@product/exploratory-self-test-harness/detection-command'))
      .detectionCommand,
  health: async () => (await import('../src/health-command')).healthCommand,
  plan: async () => (await import('../src/plan-command')).planCommand,
  shard: async () => (await import('../src/shard-command')).shardCommand,
  compare: async () => (await import('../src/compare-command')).compareCommand,
  merge: async () => (await import('../src/merge-command')).mergeCommand,
  next: async () => (await import('../src/next-command')).nextCommand,
};

const WAIT_FOR_GITHUB = ['plan', 'next'];

function print(text: string): void {
  process.stdout.write(`${text}\n`);
}

function appendTo(variable: string, text: string): void {
  const path = process.env[variable];
  if (path !== undefined && path !== '') appendFileSync(path, text);
}

function surroundings(): CommandSurroundings {
  const { env } = process;
  const stop = { requested: false };
  for (const signal of ['SIGINT', 'SIGTERM'] as const)
    process.on(signal, () => {
      stop.requested = true;
    });
  const repository = env['GITHUB_REPOSITORY'];
  const run = env['GITHUB_RUN_ID'] ?? `local-${String(wallClock.now())}`;
  return {
    clock: wallClock,
    timers: wallTimers,
    stopRequested: () => stop.requested,
    github: () => ghAccess(repository ?? originRepository()),
    workflow: {
      campaign: `${run}-${env['GITHUB_RUN_ATTEMPT'] ?? '1'}`,
      branch: env['GITHUB_REF_NAME'] ?? '',
      url: workflowRunUrl(env),
    },
    print,
    summarize: (markdown) => {
      print(markdown);
      appendTo('GITHUB_STEP_SUMMARY', `${markdown}\n`);
    },
    output: (values) => {
      for (const [name, value] of Object.entries(values)) {
        print(`${name}=${value}`);
        appendTo('GITHUB_OUTPUT', `${name}=${value}\n`);
      }
    },
  };
}

async function run(): Promise<number> {
  const [name = '', ...args] = process.argv.slice(2);
  const load = COMMANDS[name];
  if (load === undefined) {
    print(USAGE);
    return name === '' || name === 'help' || name === '--help' ? 0 : 2;
  }
  const command = await load();
  try {
    return await command(args, surroundings());
  } catch (error) {
    if (!(error instanceof GitHubRateLimited)) throw error;
    print(`::warning title=Exploratory Testing::${error.message}`);
    return WAIT_FOR_GITHUB.includes(name) ? 0 : 1;
  }
}

process.exitCode = await run();
