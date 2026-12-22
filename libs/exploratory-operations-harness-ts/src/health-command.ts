import { parseArgs } from 'node:util';
import { measureFindings } from '@libs/exploratory-findings-server-ts/effectiveness';
import type { GitHubAccess } from '@libs/exploratory-findings-server-ts/gh-command';
import { knownTargets } from '@libs/exploratory-testing-harness-ts/catalog-targets';
import { withScratchFolder } from '@libs/scenario-player-harness-ts/scratch-folder';
import type { Command, CommandSurroundings } from './command';
import { effectivenessReport } from './effectiveness-report';
import type { Signal } from './health-signals';
import { healthSignals, shouldRestart } from './health-signals';
import { downloadState } from './saved-state';
import { readFindings } from './tracked-findings';
import {
  EXPLORATORY_WORKFLOW,
  HEALTH_WORKFLOW,
  REGRESSION_WORKFLOW,
  runsOnMain,
  workflowState,
} from './workflow-runs';

async function switchedOff(access: GitHubAccess): Promise<readonly string[]> {
  const states = await Promise.all(
    [EXPLORATORY_WORKFLOW, REGRESSION_WORKFLOW].map(async (workflow) => ({
      workflow,
      state: await workflowState(access, workflow),
    }))
  );
  return states.flatMap(({ workflow, state }) =>
    state === 'active' ? [] : [`${workflow} (${state})`]
  );
}

async function measured({ github, clock }: CommandSurroundings) {
  const access = github();
  const [{ state }, exploration, regression, health, off, findings] =
    await Promise.all([
      withScratchFolder((folder) => downloadState(access, folder)),
      runsOnMain(access, EXPLORATORY_WORKFLOW),
      runsOnMain(access, REGRESSION_WORKFLOW),
      runsOnMain(access, HEALTH_WORKFLOW),
      switchedOff(access),
      readFindings(access),
    ]);
  const now = clock.now();
  return {
    signals: healthSignals({
      now,
      state,
      targets: knownTargets(),
      exploration,
      regression,
      healthRuns: health.length,
      switchedOff: off,
      findings,
    }),
    restart: shouldRestart(exploration, now),
    report: effectivenessReport(
      access.repository,
      measureFindings(findings),
      state?.history ?? null
    ),
  };
}

function signalLine({ name, healthy, detail }: Signal): string {
  return `- ${healthy ? 'OK' : '**NOT OK**'} ${name}: ${detail}`;
}

export const healthCommand: Command = async (args, surroundings) => {
  parseArgs({ args, options: {} });
  const { signals, restart, report } = await measured(surroundings);
  surroundings.summarize(
    [
      '### Exploratory Testing health',
      '',
      ...signals.map(signalLine),
      ...(restart ? ['- No exploration is active, so one is started'] : []),
      '',
      report,
    ].join('\n')
  );
  surroundings.output({ restart: String(restart) });
  return signals.every(({ healthy }) => healthy) ? 0 : 1;
};

export const reportCommand: Command = async (args, surroundings) => {
  parseArgs({ args, options: {} });
  const { report } = await measured(surroundings);
  surroundings.print(report);
  return 0;
};
