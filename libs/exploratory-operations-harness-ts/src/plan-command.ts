import { join } from 'node:path';
import { parseArgs } from 'node:util';
import type { GitHubAccess } from '@libs/exploratory-findings-server-ts/gh-command';
import { githubIssueTracker } from '@libs/exploratory-findings-server-ts/github-issue-tracker';
import {
  alreadyTracked,
  trackedFindings,
} from '@libs/exploratory-findings-server-ts/tracked-finding';
import { knownTargets } from '@libs/exploratory-testing-harness-ts/catalog-targets';
import type { ExplorationInput } from '@libs/exploratory-testing-harness-ts/exploration-input';
import { explorationInput } from '@libs/exploratory-testing-harness-ts/exploration-input';
import { writeJsonFile } from '@libs/exploratory-testing-harness-ts/json-files';
import {
  changedBetween,
  currentCommit,
} from '@libs/scenario-player-harness-ts/checkout';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { emphasisFor } from './changed-emphasis';
import type { Command, CommandSurroundings } from './command';
import { required, wholeNumber } from './command';
import { AUTOMATIC, MINUTES, plannedProfile } from './planned-profile';
import type { Capacity } from './runner-capacity';
import { capacityFor } from './runner-capacity';
import type { SavedState } from './saved-state';
import { downloadState } from './saved-state';
import { runsWithStatus } from './workflow-runs';

const INPUT_FILE = 'input.json';
const MAX_SHARDS = 40;

async function unlessItFails<T>(
  what: string,
  print: (text: string) => void,
  read: () => Promise<T>,
  otherwise: T
): Promise<T> {
  try {
    return await read();
  } catch (error) {
    print(
      `${what} is unknown: ${error instanceof Error ? error.message : String(error)}`
    );
    return otherwise;
  }
}

async function capacityNow(
  access: GitHubAccess,
  now: number,
  shards: number
): Promise<Capacity> {
  const [queued, active] = await Promise.all([
    runsWithStatus(access, 'queued'),
    runsWithStatus(access, 'in_progress'),
  ]);
  return capacityFor([...queued, ...active], now, shards);
}

async function knownFingerprints(
  access: GitHubAccess
): Promise<readonly string[]> {
  const issues = await githubIssueTracker(access).list();
  return alreadyTracked(trackedFindings(issues).findings);
}

type Situation = {
  readonly saved: SavedState;
  readonly capacity: Capacity;
  readonly known: readonly string[];
  readonly emphasis: Readonly<Record<string, number>>;
};

async function situation(
  { clock, print, github }: CommandSurroundings,
  folder: string,
  wanted: number
): Promise<Situation> {
  const access = github();
  const saved = await downloadState(access, folder);
  const { state } = saved;
  const capacity = await unlessItFails(
    'whether other work is waiting',
    print,
    () => capacityNow(access, clock.now(), wanted),
    { shards: wanted, why: 'the runs could not be read' }
  );
  const known = await unlessItFails(
    'which failures are already known',
    print,
    () => knownFingerprints(access),
    []
  );
  const changed = await unlessItFails(
    'what changed since the last generation',
    print,
    async () => (state === null ? [] : changedBetween(state.sha)),
    []
  );
  return {
    saved,
    capacity,
    known,
    emphasis: emphasisFor(knownTargets(), changed),
  };
}

function planSummary(
  { profile, campaign, sha, minutes }: ExplorationInput,
  { saved, capacity, known, emphasis }: Situation
): string {
  return [
    '### Exploratory Testing plan',
    '',
    `- ${String(capacity.shards)} runners for ${String(minutes)} minutes (${profile}): ${capacity.why}`,
    `- Seed \`${campaign}\` on \`${sha}\`; ${saved.note}`,
    `- ${String(known.length)} known failures are only counted; targets that changed get more time: ${Object.keys(emphasis).join(', ') || 'none'}`,
    '',
  ].join('\n');
}

export const planCommand: Command = async (args, surroundings) => {
  const { values } = parseArgs({
    args,
    options: {
      out: { type: 'string' },
      shards: { type: 'string', default: '8' },
      minutes: { type: 'string', default: '' },
      profile: { type: 'string', default: AUTOMATIC },
      seed: { type: 'string', default: '' },
    },
  });
  const folder = required('out', values.out);
  const now = await situation(
    surroundings,
    folder,
    wholeNumber('shards', values.shards, { min: 1, max: MAX_SHARDS })
  );
  const { shards } = now.capacity;
  const startedAt = surroundings.clock.now();
  const profile = plannedProfile(values.profile, now.saved.state, startedAt);
  const input = explorationInput(
    {
      campaign:
        values.seed === '' ? surroundings.workflow.campaign : values.seed,
      profile,
      sha: currentCommit(),
      startedAt: new Date(startedAt).toISOString(),
      minutes:
        values.minutes === ''
          ? MINUTES[profile]
          : wholeNumber('minutes', values.minutes, { min: 1, max: 300 }),
      shards,
      known: [...now.known],
      emphasis: { ...now.emphasis },
    },
    now.saved.state
  );
  writeJsonFile(join(folder, INPUT_FILE), input);
  assert.inRange(shards, 0, MAX_SHARDS, 'a plan never asks for more runners');
  surroundings.output({
    shards: JSON.stringify(
      Array.from({ length: shards }, (_, index) => index + 1)
    ),
  });
  surroundings.summarize(planSummary(input, now));
  return 0;
};
