// @io-wall-ok filesystem
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  FINDINGS_SCHEMA,
  FINDINGS_VERSION,
} from '@libs/exploratory-findings-server-ts/findings-file';
import { readExplorationInput } from '@libs/exploratory-testing-harness-ts/exploration-input';
import type { ShardReport } from '@libs/exploratory-testing-harness-ts/exploration-report';
import { readShardReport } from '@libs/exploratory-testing-harness-ts/exploration-report';
import type { Sightings } from '@libs/exploratory-testing-harness-ts/exploration-state';
import { mergeGeneration } from '@libs/exploratory-testing-harness-ts/exploration-state';
import { generationSummary } from '@libs/exploratory-testing-harness-ts/generation-summary';
import {
  readJsonFile,
  writeJsonFile,
} from '@libs/exploratory-testing-harness-ts/json-files';
import type { Command } from './command';
import { required } from './command';
import { STATE_FILE, stateFrom } from './saved-state';

export const FINDINGS_FILE = 'findings.json';
export const GENERATION_FILE = 'generation.json';
const SHARD_FILE = /^shard-\d+\.json$/;
const MAX_FINDINGS = 500;
const MAX_SIGHTINGS = 400;

type ShardFiles = {
  readonly shards: readonly ShardReport[];
  readonly unreadable: readonly string[];
};

function shardsIn(folder: string): ShardFiles {
  const shards: ShardReport[] = [];
  const unreadable: string[] = [];
  const names = existsSync(folder)
    ? readdirSync(folder, { recursive: true, encoding: 'utf8' })
    : [];
  for (const name of names.toSorted()) {
    if (!SHARD_FILE.test(name.split('/').at(-1) ?? '')) continue;
    try {
      shards.push(readShardReport(readJsonFile(join(folder, name))));
    } catch (error) {
      unreadable.push(
        `${name}: ${error instanceof Error ? error.message.slice(0, 300) : String(error)}`
      );
    }
  }
  return { shards, unreadable };
}

export function findingsFile(
  run: {
    readonly sha: string;
    readonly startedAt: string;
    readonly url: string;
  },
  sightings: Sightings,
  findings: readonly unknown[]
): unknown {
  return {
    schema: FINDINGS_SCHEMA,
    version: FINDINGS_VERSION,
    run: { sha: run.sha, startedAt: run.startedAt, url: run.url },
    sightings: Object.fromEntries(
      Object.entries(sightings).slice(0, MAX_SIGHTINGS)
    ),
    findings: findings.slice(0, MAX_FINDINGS),
  };
}

export const mergeCommand: Command = async (args, surroundings) => {
  const { values } = parseArgs({
    args,
    options: {
      input: { type: 'string' },
      state: { type: 'string', default: '' },
      shards: { type: 'string' },
      out: { type: 'string' },
    },
  });
  const out = required('out', values.out);
  const input = readExplorationInput(
    readJsonFile(required('input', values.input))
  );
  const { shards, unreadable } = shardsIn(required('shards', values.shards));
  const previous =
    values.state !== '' && existsSync(values.state)
      ? stateFrom(values.state).state
      : null;
  const run = {
    campaign: input.campaign,
    profile: input.profile,
    sha: input.sha,
    startedAt: input.startedAt,
    endedAt: new Date(surroundings.clock.now()).toISOString(),
    url: surroundings.workflow.url,
    lostRunners: Math.max(0, input.shards - shards.length),
  };
  const { state, generation, findings } = mergeGeneration(
    previous,
    shards,
    run
  );
  writeJsonFile(join(out, STATE_FILE), state);
  writeJsonFile(join(out, GENERATION_FILE), generation);
  writeJsonFile(
    join(out, FINDINGS_FILE),
    findingsFile(run, state.sightings, findings)
  );
  surroundings.summarize(generationSummary(generation, shards));
  for (const problem of unreadable) surroundings.print(problem);
  surroundings.output({ findings: String(findings.length) });
  return 0;
};
