// @io-wall-ok filesystem process
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  groupsOf,
  knownTargets,
} from '@libs/exploratory-testing-harness-ts/catalog-targets';
import { profileNamed } from '@libs/exploratory-testing-harness-ts/exploration-profiles';
import { writeJsonFile } from '@libs/exploratory-testing-harness-ts/json-files';
import { exploreLocally } from '@libs/exploratory-testing-harness-ts/local-exploration';
import type { TargetGroup } from '@libs/exploratory-testing-harness-ts/stint-plan';
import {
  changedSince,
  currentCommit,
} from '@libs/scenario-player-harness-ts/checkout';
import { emphasisFor } from './changed-emphasis';
import type { Command } from './command';
import { wholeNumber } from './command';

function chosen(
  changed: boolean,
  named: readonly string[]
): {
  readonly groups: readonly TargetGroup[];
  readonly only: readonly string[];
} {
  const targets = knownTargets();
  const only = changed
    ? Object.keys(emphasisFor(targets, changedSince('origin/main')))
    : named;
  return {
    only,
    groups: changed && only.length === 0 ? [] : groupsOf(targets, only),
  };
}

export const runCommand: Command = async (args, surroundings) => {
  const { values } = parseArgs({
    args,
    options: {
      target: { type: 'string', multiple: true, default: [] },
      changed: { type: 'boolean', default: false },
      minutes: { type: 'string', default: '1' },
      lanes: { type: 'string', default: '2' },
      profile: { type: 'string', default: 'quick' },
      seed: { type: 'string', default: '' },
    },
  });
  const { print, clock } = surroundings;
  const { groups, only } = chosen(values.changed, values.target);
  if (groups.length === 0) {
    print('no target matches, so there is nothing to explore');
    return 0;
  }
  const seed =
    values.seed === '' ? `local-${String(clock.now())}` : values.seed;
  const folder = mkdtempSync(join(tmpdir(), 'exploratory-'));
  const { summary, findings } = await exploreLocally(
    {
      groups,
      lanes: wholeNumber('lanes', values.lanes, { min: 1, max: 16 }),
      only,
      emphasis: {},
      minutes: Number(values.minutes),
      profile: profileNamed(values.profile),
      seed,
      sha: currentCommit(),
      folder,
    },
    surroundings
  );
  print(summary);
  for (const [index, finding] of findings.entries()) {
    const path = join(folder, `finding-${String(index + 1)}.json`);
    writeJsonFile(path, finding);
    print(`failure: bun run --silent scenario replay ${path}`);
  }
  print(`seed ${seed}; logs and reports are in ${folder}`);
  return findings.length === 0 ? 0 : 1;
};
