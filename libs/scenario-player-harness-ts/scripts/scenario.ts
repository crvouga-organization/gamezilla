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
import { FIDELITIES } from '@pkgs/deterministic-scenario-shared-ts/taxonomy';
import { formatFiles } from '../src/format-files';
import { playReplays } from '../src/play-replays';
import { startPlayer } from '../src/player-process';
import type { ReplayVerdict } from '../src/replay-request';
import { withScratchFolder } from '../src/scratch-folder';

const USAGE = `Scenario targets, shared by exploratory and regression testing.

  bun run --silent scenario list                 every target, its commands and invariants
  bun run --silent scenario show <target>        one target: commands, faults, invariants
  bun run --silent scenario replay <file|->      play one recorded scenario
      [--fidelity ${FIDELITIES.join('|')}]
  bun run --silent scenario record               write down what the targets cover now

replay exits with 0 when it passes, 1 when it fails and 2 when it cannot run here.
`;

const EXIT: Readonly<Record<ReplayVerdict, number>> = {
  passes: 0,
  'fails-as-recorded': 1,
  'fails-differently': 1,
  incompatible: 2,
  unsupported: 2,
};

function print(text: string): void {
  process.stdout.write(`${text}\n`);
}

function isFidelity(value: string): value is Fidelity {
  return FIDELITIES.some((known) => known === value);
}

function list(): void {
  for (const group of SCENARIO_GROUPS) {
    print(`${group.name} (${group.home})`);
    const { targets = {} } = committedCatalog(group) ?? {};
    for (const [id, { title, actions, invariants }] of Object.entries(targets))
      print(
        `  ${id}  ${title}: ${String(actions.length)} commands, ${String(invariants.length)} invariants`
      );
  }
}

function show(id: string): void {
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
    return;
  }
  throw new Error(`no target is named ${id}`);
}

async function replay(path: string, fidelity: string | null): Promise<number> {
  if (fidelity !== null && !isFidelity(fidelity)) throw new Error(USAGE);
  const recorded: unknown = JSON.parse(
    readFileSync(path === '-' ? 0 : path, 'utf8')
  );
  const [result] = await withScratchFolder((folder) =>
    playReplays([{ key: path, replay: recorded, fidelity }], folder)
  );
  if (result === undefined) throw new Error('the replay gave no result');
  print(result.text);
  return EXIT[result.verdict];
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

async function run(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { fidelity: { type: 'string' } },
  });
  const [command, subject] = positionals;
  if (command === 'record') return record();
  if (command === 'replay' && subject !== undefined)
    return replay(subject, values.fidelity ?? null);
  if (command === 'list') list();
  else if (command === 'show' && subject !== undefined) show(subject);
  else print(USAGE);
  return 0;
}

process.exitCode = await run();
