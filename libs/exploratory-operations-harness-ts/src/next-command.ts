import { parseArgs } from 'node:util';
import { GENERATION } from '@libs/exploratory-testing-harness-ts/generation';
import { readJsonIfPresent } from '@libs/exploratory-testing-harness-ts/json-files';
import type { Command } from './command';
import { required } from './command';
import { continuation } from './continuation';
import { waitingRuns } from './runner-capacity';
import {
  EXPLORATORY_WORKFLOW,
  isActive,
  runsOnMain,
  runsWithStatus,
} from './workflow-runs';

export const nextCommand: Command = async (args, surroundings) => {
  const { values } = parseArgs({
    args,
    options: { generation: { type: 'string' } },
  });
  const saved = readJsonIfPresent(required('generation', values.generation));
  const access = surroundings.github();
  const [own, queued] = await Promise.all([
    runsOnMain(access, EXPLORATORY_WORKFLOW),
    runsWithStatus(access, 'queued'),
  ]);
  const { go, why } = continuation({
    branch: surroundings.workflow.branch,
    generation: saved === null ? null : GENERATION.parse(saved),
    waitingHere: own.filter(
      (run) => isActive(run) && run.status !== 'in_progress'
    ).length,
    waitingElsewhere: waitingRuns(queued, surroundings.clock.now()).length,
  });
  surroundings.output({ continue: String(go) });
  surroundings.summarize(`- ${go ? 'Continues' : 'Stops here'}: ${why}\n`);
  return 0;
};
