#!/usr/bin/env bun
// @io-wall-ok filesystem process
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  CATALOG_HOME,
  committedCatalog,
} from '@libs/scenario-catalog-harness-ts/catalog-files';
import { SCENARIO_GROUPS } from '@libs/scenario-catalog-harness-ts/scenario-groups';
import type { Fidelity } from '@pkgs/deterministic-scenario-shared-ts/taxonomy';
import {
  FIDELITIES,
  fidelityNamed,
} from '@pkgs/deterministic-scenario-shared-ts/taxonomy';
import { filesBefore } from '../src/checkout';
import { formatFiles } from '../src/format-files';
import {
  committedCoverage,
  lostCoverage,
  lostCoverageReport,
} from '../src/lost-coverage';
import { playAtRevision } from '../src/play-at-revision';
import { playReplays } from '../src/play-replays';
import { startPlayer } from '../src/player-process';
import { exitCodeOf } from '../src/replay-request';
import { withScratchFolder } from '../src/scratch-folder';

const USAGE = `Scenario targets, shared by exploratory and regression testing.

  bun run --silent scenario list                 every target, its commands and invariants
  bun run --silent scenario show <target>        one target: commands, faults, invariants
  bun run --silent scenario replay <file|->      play a recorded scenario, a finding or a regression case
      [--fidelity ${FIDELITIES.join('|')}] [--revision <commit>]
  bun run --silent scenario record               write down what the targets cover now
  bun run --silent scenario losses --since <rev>  what was covered there and is not any more

replay exits with 0 when it passes, 1 when it fails and 2 when it cannot run here.
losses exits with 1 when coverage was lost without a recorded reason.
`;

const CANNOT_RUN = 2;

function print(text: string): void {
  process.stdout.write(`${text}\n`);
}

function list(): number {
  for (const group of SCENARIO_GROUPS) {
    print(`${group.name} (${group.home})`);
    const { targets = {} } = committedCatalog(group) ?? {};
    for (const [id, { title, actions, invariants }] of Object.entries(targets))
      print(
        `  ${id}  ${title}: ${String(actions.length)} commands, ${String(invariants.length)} invariants`
      );
  }
  return 0;
}

function show(id: string): number {
  for (const group of SCENARIO_GROUPS) {
    const catalog = committedCatalog(group);
    const target = catalog?.targets[id];
    if (catalog === null || target === undefined) continue;
    const { invariants, faults, ...rest } = target;
    print(
      JSON.stringify(
        {
          id,
          group: group.name,
          ...rest,
          faults: catalog.faults.filter(({ action }) =>
            faults.includes(action)
          ),
          invariants: Object.fromEntries(
            invariants.map((name) => [name, catalog.invariants[name]])
          ),
        },
        null,
        2
      )
    );
    return 0;
  }
  throw new Error(`no target is named ${id}`);
}

function recordingIn(file: unknown): unknown {
  return typeof file === 'object' && file !== null && 'replay' in file
    ? file.replay
    : file;
}

async function replay(
  path: string,
  { fidelity, revision }: { fidelity: Fidelity | null; revision: string | null }
): Promise<number> {
  const requested = {
    key: path,
    replay: recordingIn(
      JSON.parse(readFileSync(path === '-' ? 0 : path, 'utf8'))
    ),
    fidelity,
  };
  return withScratchFolder(async (folder) => {
    if (revision !== null) return playAtRevision(revision, requested, folder);
    const [result] = await playReplays([requested], folder);
    if (result === undefined) throw new Error('the replay gave no result');
    print(result.text);
    return exitCodeOf(result);
  });
}

async function record(): Promise<number> {
  const codes = await withScratchFolder((folder) =>
    Promise.all(
      SCENARIO_GROUPS.map(
        (group) =>
          startPlayer({
            group,
            entry: join(import.meta.dir, '../src/record-player.ts'),
            folder,
            name: group.name,
            request: group.name,
          }).exited
      )
    )
  );
  const failed = SCENARIO_GROUPS.filter((_, at) => codes[at] !== 0);
  for (const { name } of failed) print(`${name} could not be loaded`);
  formatFiles([CATALOG_HOME]);
  return failed.length === 0 ? 0 : 1;
}

function losses(since: string): number {
  const lost = lostCoverage(
    filesBefore(since, CATALOG_HOME),
    committedCoverage()
  );
  print(lostCoverageReport(lost));
  return lost.length === 0 ? 0 : 1;
}

type Options = {
  readonly fidelity?: string | undefined;
  readonly revision?: string | undefined;
  readonly since?: string | undefined;
};
type Command = (
  subject: string | undefined,
  options: Options
) => number | Promise<number>;

function usage(): number {
  print(USAGE);
  return CANNOT_RUN;
}

const COMMANDS: Readonly<Record<string, Command>> = {
  list,
  record,
  show: (subject) => (subject === undefined ? usage() : show(subject)),
  replay: (subject, { fidelity, revision }) =>
    subject === undefined
      ? usage()
      : replay(subject, {
          fidelity: fidelity === undefined ? null : fidelityNamed(fidelity),
          revision: revision ?? null,
        }),
  losses: (_, { since }) => (since === undefined ? usage() : losses(since)),
};

async function run(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      fidelity: { type: 'string' },
      revision: { type: 'string' },
      since: { type: 'string' },
    },
  });
  const [name = 'help', subject] = positionals;
  const command = COMMANDS[name];
  if (command !== undefined) return command(subject, values);
  print(USAGE);
  return name === 'help' ? 0 : CANNOT_RUN;
}

process.exitCode = await run().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? error.message : String(error)}\n`
  );
  return CANNOT_RUN;
});
