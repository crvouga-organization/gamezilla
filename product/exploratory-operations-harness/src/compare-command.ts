import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { comparisonStarter } from '@product/exploratory-testing-harness/comparison-process';
import { readExplorationInput } from '@product/exploratory-testing-harness/exploration-input';
import type {
  ComparisonPlan,
  ComparisonReport,
  PlannedComparison,
} from '@product/exploratory-testing-harness/fidelity-comparisons';
import {
  compareScenarios,
  comparisonSummary,
} from '@product/exploratory-testing-harness/fidelity-comparisons';
import {
  readJsonFile,
  writeJsonFile,
} from '@product/exploratory-testing-harness/json-files';
import { currentCommit } from '@product/scenario-player-harness/checkout';
import { whyNoStack } from '@product/scenario-player-harness/plain-environment';
import { playReplays } from '@product/scenario-player-harness/play-replays';
import { withScratchFolder } from '@product/scenario-player-harness/scratch-folder';
import type { ScenarioReplay } from '@platform/deterministic-scenario-shared/replay';
import { readReplay } from '@platform/deterministic-scenario-shared/replay';
import type { Command, CommandSurroundings } from './command';
import { required } from './command';
import { readFinding } from './tracked-findings';

const OPTIONS = {
  input: { type: 'string' },
  out: { type: 'string' },
  issue: { type: 'string' },
  replay: { type: 'string' },
} as const;
type Values = ReturnType<
  typeof parseArgs<{ options: typeof OPTIONS }>
>['values'];

const BY_HAND_MINUTES = 60;
const LONGEST_PLANNED_MINUTES = 40;
const CANNOT_SAY = 2;
const EXIT_CODES: Readonly<Record<string, number>> = {
  agrees: 0,
  reproduced: 1,
  differs: 1,
};

type Job = ComparisonPlan & {
  readonly campaign: string;
  readonly at: string;
};

function onlyComparison(
  key: string,
  replay: ScenarioReplay | null
): PlannedComparison {
  if (replay === null)
    throw new Error(
      `${key} holds no recording; it was too large, its run keeps it as an artifact`
    );
  return { key, source: 'finding', target: replay.scenario.target, replay };
}

async function jobFor(
  { input, issue, replay }: Values,
  { clock, github, workflow }: CommandSurroundings
): Promise<Job> {
  if (input !== undefined) {
    const { comparisons, startedAt, ...plan } = readExplorationInput(
      readJsonFile(input)
    );
    return {
      ...plan,
      minutes: Math.min(plan.minutes, LONGEST_PLANNED_MINUTES),
      at: startedAt,
      planned: comparisons,
    };
  }
  const chosen =
    issue === undefined
      ? onlyComparison(
          'recording',
          readReplay(readJsonFile(required('replay', replay)))
        )
      : onlyComparison(
          `issue ${issue}`,
          (await readFinding(github(), Number(issue))).record.replay
        );
  return {
    sha: currentCommit(),
    minutes: BY_HAND_MINUTES,
    campaign: workflow.campaign,
    at: new Date(clock.now()).toISOString(),
    planned: [chosen],
  };
}

function compareIn(
  folder: string,
  job: Job,
  { clock, timers, stopRequested }: CommandSurroundings,
  save: (soFar: ComparisonReport) => void
): Promise<ComparisonReport> {
  const { sha, at, campaign } = job;
  return compareScenarios(job, {
    clock,
    stopRequested,
    simulate: (planned) =>
      playReplays(
        planned.map(({ key, replay }) => ({
          key,
          replay,
          fidelity: 'in-process',
        })),
        folder
      ),
    compare: comparisonStarter({ folder, timers, sha, at, campaign }),
    save,
  });
}

export const compareCommand: Command = async (args, surroundings) => {
  const { values } = parseArgs({ args, options: OPTIONS });
  const obstacle = whyNoStack();
  if (obstacle !== null) {
    surroundings.print(obstacle);
    return CANNOT_SAY;
  }
  const job = await jobFor(values, surroundings);
  if (values.out === undefined) {
    const report = await withScratchFolder((folder) =>
      compareIn(folder, job, surroundings, () => undefined)
    );
    surroundings.summarize(comparisonSummary(report));
    return EXIT_CODES[report.comparisons[0]?.verdict ?? ''] ?? CANNOT_SAY;
  }
  const out = resolve(values.out);
  const save = (soFar: ComparisonReport): void => writeJsonFile(out, soFar);
  const report = await compareIn(
    join(dirname(out), 'players'),
    job,
    surroundings,
    save
  );
  save(report);
  surroundings.summarize(comparisonSummary(report));
  return 0;
};
