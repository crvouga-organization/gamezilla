import { join } from 'node:path';
import { parseArgs } from 'node:util';
import type { GitHubAccess } from '@platform/exploratory-findings-server/gh-command';
import type { TrackedFinding } from '@platform/exploratory-findings-server/tracked-finding';
import { alreadyTracked } from '@platform/exploratory-findings-server/tracked-finding';
import { knownTargets } from '@product/exploratory-testing-harness/catalog-targets';
import type { ExplorationInput } from '@product/exploratory-testing-harness/exploration-input';
import { explorationInput } from '@product/exploratory-testing-harness/exploration-input';
import type { ProfileName } from '@product/exploratory-testing-harness/exploration-profiles';
import type { PlannedComparison } from '@product/exploratory-testing-harness/fidelity-comparisons';
import { writeJsonFile } from '@product/exploratory-testing-harness/json-files';
import type { KeptScenario } from '@product/exploratory-testing-harness/planned-comparisons';
import { plannedComparisons } from '@product/exploratory-testing-harness/planned-comparisons';
import { regressionsHome } from '@product/scenario-catalog-harness/catalog-files';
import { SCENARIO_GROUPS } from '@product/scenario-catalog-harness/scenario-groups';
import {
  changedBetween,
  currentCommit,
} from '@product/scenario-player-harness/checkout';
import { assert } from '@platform/assert-shared/singleton';
import { SEVERITIES } from '@platform/deterministic-scenario-shared/taxonomy';
import { readRegressionCorpus } from '@platform/regression-testing-harness/regression-corpus-files';
import { activeRegressions } from '@platform/regression-testing-harness/regression-replay';
import { emphasisFor } from './changed-emphasis';
import type { Command, CommandSurroundings } from './command';
import { required, wholeNumber } from './command';
import {
  AUTOMATIC,
  comparesFidelities,
  MINUTES,
  plannedProfile,
} from './planned-profile';
import type { Capacity } from './runner-capacity';
import { capacityFor } from './runner-capacity';
import type { SavedState } from './saved-state';
import { downloadState } from './saved-state';
import { readFindings } from './tracked-findings';
import { runsWithStatus } from './workflow-runs';

const INPUT_FILE = 'input.json';
const MAX_SHARDS = 40;
const DAY_MS = 24 * 3_600_000;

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

type Situation = {
  readonly saved: SavedState;
  readonly capacity: Capacity;
  readonly findings: readonly TrackedFinding[];
  readonly changed: readonly string[];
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
  const findings = await unlessItFails(
    'which failures are already known',
    print,
    () => readFindings(access),
    []
  );
  const changed = await unlessItFails(
    'what changed since the last generation',
    print,
    async () => (state === null ? [] : changedBetween(state.sha)),
    []
  );
  return { saved, capacity, findings, changed };
}

function uncompared(
  findings: readonly TrackedFinding[]
): readonly KeptScenario[] {
  return findings
    .toSorted(
      (one, other) =>
        SEVERITIES.indexOf(one.record.severity) -
        SEVERITIES.indexOf(other.record.severity)
    )
    .flatMap(({ issue, record: { replay, comparison, synthetic } }) =>
      issue.state !== 'open' ||
      synthetic ||
      replay?.scenario.fidelity !== 'in-process' ||
      (comparison !== null && comparison.verdict !== 'inconclusive')
        ? []
        : [{ key: `issue ${String(issue.number)}`, replay }]
    );
}

function comparisonsFor(
  profile: ProfileName,
  { saved: { state }, findings, changed }: Situation,
  now: number
): readonly PlannedComparison[] {
  if (!comparesFidelities(profile, state, { changed, now })) return [];
  return plannedComparisons({
    targets: knownTargets(),
    findings: uncompared(findings),
    cases: SCENARIO_GROUPS.flatMap((group) =>
      activeRegressions(readRegressionCorpus(regressionsHome(group))).map(
        ({ id, replay }) => ({ key: id, replay })
      )
    ),
    corpus: state?.corpus ?? [],
    turn: Math.floor(now / DAY_MS),
  });
}

function planSummary(
  {
    profile,
    campaign,
    sha,
    minutes,
    known,
    emphasis,
    comparisons,
  }: ExplorationInput,
  { saved, capacity }: Situation
): string {
  return [
    '### Exploratory Testing plan',
    '',
    `- ${String(capacity.shards)} runners for ${String(minutes)} minutes (${profile}): ${capacity.why}`,
    `- Seed \`${campaign}\` on \`${sha}\`; ${saved.note}`,
    `- ${String(known.length)} known failures are only counted; targets that changed get more time: ${Object.keys(emphasis).join(', ') || 'none'}`,
    `- ${String(comparisons.length)} scenarios are compared with a real local stack`,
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
      known: [...alreadyTracked(now.findings)],
      emphasis: { ...emphasisFor(knownTargets(), now.changed) },
      comparisons: [...comparisonsFor(profile, now, startedAt)],
    },
    now.saved.state
  );
  writeJsonFile(join(folder, INPUT_FILE), input);
  assert.inRange(shards, 0, MAX_SHARDS, 'a plan never asks for more runners');
  surroundings.output({
    shards: JSON.stringify(
      Array.from({ length: shards }, (_, index) => index + 1)
    ),
    compare: String(shards > 0 && input.comparisons.length > 0),
  });
  surroundings.summarize(planSummary(input, now));
  return 0;
};
