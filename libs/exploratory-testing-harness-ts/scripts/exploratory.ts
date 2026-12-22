#!/usr/bin/env bun
// @io-wall-ok filesystem process
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { wallClock, wallTimers } from '@pkgs/clock-shared-ts/wall';
import { groupsOf, knownTargets } from '../src/catalog-targets';
import { emphasisFor } from '../src/changed-emphasis';
import { changedSince, currentCommit } from '../src/checkout';
import type { ProfileName } from '../src/exploration-profiles';
import { PROFILES } from '../src/exploration-profiles';
import { laneGroups } from '../src/exploration-shard';
import { writeJsonFile } from '../src/json-files';
import { exploreLocally } from '../src/local-exploration';

const USAGE = `Exploratory testing: looks for defects nobody knows about yet.

  bun run --silent exploratory run        explore on this machine
      [--target <id or prefix>]...        only these targets (default: all)
      [--changed]                         only targets whose packages changed since origin/main
      [--minutes 1] [--lanes 2] [--profile ${PROFILES.join('|')}] [--seed <text>]

run exits with 1 when it found a failure.
`;

function print(text: string): void {
  process.stdout.write(`${text}\n`);
}

function profileOf(name: string): ProfileName {
  const profile = PROFILES.find((known) => known === name);
  if (profile === undefined) throw new Error(USAGE);
  return profile;
}

type RunOptions = {
  readonly target: readonly string[];
  readonly changed: boolean;
  readonly minutes: string;
  readonly lanes: string;
  readonly profile: string;
  readonly seed: string;
};

async function explore(options: RunOptions): Promise<number> {
  const targets = knownTargets();
  const only = options.changed
    ? Object.keys(emphasisFor(targets, changedSince('origin/main')))
    : options.target;
  const groups =
    options.changed && only.length === 0 ? [] : groupsOf(targets, only);
  if (groups.length === 0) {
    print('no target matches, so there is nothing to explore');
    return 0;
  }
  const stop = { requested: false };
  process.on('SIGINT', () => {
    stop.requested = true;
  });
  const folder = mkdtempSync(join(tmpdir(), 'exploratory-'));
  const { summary, findings } = await exploreLocally(
    {
      groups: laneGroups(
        groups,
        1,
        Math.max(groups.length, Number(options.lanes))
      ),
      only,
      emphasis: {},
      minutes: Number(options.minutes),
      profile: profileOf(options.profile),
      seed: options.seed,
      sha: currentCommit(),
      folder,
    },
    {
      clock: wallClock,
      timers: wallTimers,
      stopRequested: () => stop.requested,
    }
  );
  print(summary);
  for (const [index, finding] of findings.entries()) {
    const path = join(folder, `finding-${String(index + 1)}.json`);
    writeJsonFile(path, finding);
    print(`failure: bun run --silent scenario replay ${path}`);
  }
  print(`seed ${options.seed}; logs and reports are in ${folder}`);
  return findings.length === 0 ? 0 : 1;
}

async function run(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      target: { type: 'string', multiple: true, default: [] },
      changed: { type: 'boolean', default: false },
      minutes: { type: 'string', default: '1' },
      lanes: { type: 'string', default: '2' },
      profile: { type: 'string', default: 'quick' },
      seed: { type: 'string', default: `local-${String(wallClock.now())}` },
    },
  });
  if (positionals[0] === 'run') return explore(values);
  print(USAGE);
  return 0;
}

process.exitCode = await run();
