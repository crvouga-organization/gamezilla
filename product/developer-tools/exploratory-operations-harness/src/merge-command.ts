// @io-wall-ok filesystem
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  FINDINGS_SCHEMA,
  FINDINGS_VERSION,
} from '@platform/exploratory-findings-server/findings-file';
import { readExplorationInput } from '@product/exploratory-testing-harness/exploration-input';
import type { ShardReport } from '@product/exploratory-testing-harness/exploration-report';
import { readShardReport } from '@product/exploratory-testing-harness/exploration-report';
import type { Sightings } from '@product/exploratory-testing-harness/exploration-state';
import { mergeGeneration } from '@product/exploratory-testing-harness/exploration-state';
import type { ComparisonReport } from '@product/exploratory-testing-harness/fidelity-comparisons';
import {
  readComparisonReport,
  verdictCounts,
} from '@product/exploratory-testing-harness/fidelity-comparisons';
import { generationSummary } from '@product/exploratory-testing-harness/generation-summary';
import {
  readJsonFile,
  readJsonIfPresent,
  writeJsonFile,
} from '@product/exploratory-testing-harness/json-files';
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
    readonly url: string | null;
  },
  {
    sightings,
    findings,
    compared,
  }: {
    readonly sightings: Sightings;
    readonly findings: readonly unknown[];
    readonly compared: ComparisonReport | null;
  }
): unknown {
  return {
    schema: FINDINGS_SCHEMA,
    version: FINDINGS_VERSION,
    run: { sha: run.sha, startedAt: run.startedAt, url: run.url },
    sightings: Object.fromEntries(
      Object.entries(sightings).slice(0, MAX_SIGHTINGS)
    ),
    findings: findings.slice(0, MAX_FINDINGS),
    comparisons: (compared?.comparisons ?? []).flatMap(
      ({ fingerprint, verdict, reason, attempts, reproduced, judgement }) =>
        fingerprint === null
          ? []
          : [
              {
                fingerprint,
                fidelity: compared?.fidelity,
                sha: compared?.sha,
                at: compared?.endedAt,
                verdict,
                reason,
                attempts,
                reproduced,
                judgement,
              },
            ]
    ),
  };
}

const COMPARISON_FILE = 'comparison.json';

function comparisonWhereverDownloaded(path: string): string {
  if (path === '' || !existsSync(path) || !statSync(path).isDirectory())
    return path;
  const found = readdirSync(path, { recursive: true, encoding: 'utf8' })
    .toSorted()
    .find((name) => name.split('/').at(-1) === COMPARISON_FILE);
  return found === undefined ? '' : join(path, found);
}

function comparisonIn(path: string): ComparisonReport | null {
  const file = comparisonWhereverDownloaded(path);
  const report = file === '' ? null : readJsonIfPresent(file);
  return report === null ? null : readComparisonReport(report);
}

export const mergeCommand: Command = async (args, surroundings) => {
  const { values } = parseArgs({
    args,
    options: {
      input: { type: 'string' },
      state: { type: 'string', default: '' },
      comparison: { type: 'string', default: '' },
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
  const compared = comparisonIn(values.comparison);
  const run = {
    campaign: input.campaign,
    profile: input.profile,
    sha: input.sha,
    startedAt: input.startedAt,
    endedAt: new Date(surroundings.clock.now()).toISOString(),
    url: surroundings.workflow.url,
    lostRunners: Math.max(0, input.shards - shards.length),
    comparisons: verdictCounts(compared?.comparisons ?? []),
  };
  const { state, generation, findings } = mergeGeneration(
    previous,
    shards,
    run
  );
  const differences = (compared?.comparisons ?? []).flatMap(({ finding }) =>
    finding === null || finding === undefined ? [] : [finding]
  );
  const found = [...findings, ...differences];
  writeJsonFile(join(out, STATE_FILE), state);
  writeJsonFile(join(out, GENERATION_FILE), generation);
  writeJsonFile(
    join(out, FINDINGS_FILE),
    findingsFile(run, {
      sightings: state.sightings,
      findings: found,
      compared,
    })
  );
  surroundings.summarize(generationSummary(generation, shards));
  for (const problem of unreadable) surroundings.print(problem);
  surroundings.output({ findings: String(found.length) });
  return 0;
};
