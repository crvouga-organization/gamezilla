#!/usr/bin/env bun
// @io-wall-ok filesystem process

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import type { Fidelity } from '@platform/deterministic-scenario-shared/taxonomy';
import {
  FIDELITIES,
  fidelityNamed,
} from '@platform/deterministic-scenario-shared/taxonomy';
import { faultsFor } from '@platform/regression-testing-harness/scenario-catalog';
import { catalogGaps } from '@product/scenario-catalog-harness/catalog-check';
import { committedParticipation } from '@product/scenario-catalog-harness/catalog-decisions';
import {
  catalogPath,
  committedCatalog,
  committedCatalogs,
} from '@product/scenario-catalog-harness/catalog-files';
import type { ScenarioGroup } from '@product/scenario-catalog-harness/scenario-groups';
import {
  SCENARIO_GROUPS,
  scenarioGroup,
} from '@product/scenario-catalog-harness/scenario-groups';
import { scenarioInventory } from '@product/scenario-catalog-harness/scenario-inventory';
import { formatFiles } from '../src/format-files';
import {
  catalogsBefore,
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
  bun run --silent scenario inventory            JSON of all rules, evidence, faults, gaps and exclusions
  bun run --silent scenario show <target>        one target: commands, faults, invariants
  bun run --silent scenario replay <file|->      play a recorded scenario, a finding or a regression case
      [--fidelity ${FIDELITIES.join('|')}] [--revision <commit>]
  bun run --silent scenario record [group]       write down what the targets cover now
  bun run --silent scenario losses --since <rev>  what was covered there and is not any more

replay exits with 0 when it passes, 1 when it fails and 2 when it cannot run here.
losses exits with 1 when coverage was lost without a recorded reason.
`;

const CANNOT_RUN = 2;
const LAST_LINES = 12;
const RECORDERS = [0, 1, 2] as const;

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

function inventory(): number {
  const gaps = catalogGaps();
  print(
    JSON.stringify(
      {
        ...scenarioInventory(committedCatalogs()),
        participation: committedParticipation(),
        gaps,
      },
      null,
      2
    )
  );
  return gaps.length === 0 ? 0 : 1;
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
          faults: faultsFor(id, faults, catalog.faults),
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

function endOfLog(folder: string, name: string): string {
  return readFileSync(join(folder, `${name}.log`), 'utf8')
    .trimEnd()
    .split('\n')
    .slice(-LAST_LINES)
    .join('\n');
}

async function record(name: string | undefined): Promise<number> {
  const groups = name === undefined ? SCENARIO_GROUPS : [scenarioGroup(name)];
  const recorded: ScenarioGroup[] = [];
  await withScratchFolder((folder) =>
    Promise.all(
      RECORDERS.map(async (recorder) => {
        for (const group of groups.filter(
          (_, at) => at % RECORDERS.length === recorder
        )) {
          const { exited } = startPlayer({
            group,
            entry: join(import.meta.dir, '../src/record-player.ts'),
            folder,
            name: group.name,
            request: group,
          });
          if ((await exited) === 0) recorded.push(group);
          else
            print(
              `${group.name} could not be recorded:\n${endOfLog(folder, group.name)}`
            );
        }
      })
    )
  );
  formatFiles(recorded.map(catalogPath));
  return recorded.length === groups.length ? 0 : 1;
}

function losses(since: string): number {
  const lost = lostCoverage(catalogsBefore(since), committedCoverage());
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
  inventory,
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
