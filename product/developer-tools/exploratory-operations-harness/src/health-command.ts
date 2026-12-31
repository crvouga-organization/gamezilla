import { parseArgs } from 'node:util';
import { readRegressionCorpus } from '@platform/regression-testing-harness/regression-corpus-files';
import type { GitHubAccess } from '@product/exploratory-findings-server/gh-command';
import { knownTargets } from '@product/exploratory-testing-harness/catalog-targets';
import { writeJsonFile } from '@product/exploratory-testing-harness/json-files';
import { regressionsHome } from '@product/scenario-catalog-harness/catalog-files';
import { SCENARIO_GROUPS } from '@product/scenario-catalog-harness/scenario-groups';
import { withScratchFolder } from '@product/scenario-player-harness/scratch-folder';
import type { Command, CommandSurroundings } from './command';
import {
  effectivenessReport,
  measureEffectiveness,
} from './effectiveness-report';
import type { Signal } from './health-signals';
import { healthSignals, shouldRestart } from './health-signals';
import { downloadState } from './saved-state';
import { readFindings } from './tracked-findings';
import {
  CONTRACTS_WORKFLOW,
  EXPLORATORY_WORKFLOW,
  HEALTH_WORKFLOW,
  REGRESSION_WORKFLOW,
  runsOnMain,
  workflowState,
} from './workflow-runs';

async function switchedOff(access: GitHubAccess): Promise<readonly string[]> {
  const states = await Promise.all(
    [
      EXPLORATORY_WORKFLOW,
      'ops-exploratory-findings.yml',
      REGRESSION_WORKFLOW,
      'ops-regression-findings.yml',
      CONTRACTS_WORKFLOW,
    ].map(async (workflow) => ({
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
  const [{ state }, exploration, regression, contracts, health, off, findings] =
    await Promise.all([
      withScratchFolder((folder) => downloadState(access, folder)),
      runsOnMain(access, EXPLORATORY_WORKFLOW),
      runsOnMain(access, REGRESSION_WORKFLOW),
      runsOnMain(access, CONTRACTS_WORKFLOW),
      runsOnMain(access, HEALTH_WORKFLOW),
      switchedOff(access),
      readFindings(access),
    ]);
  const now = clock.now();
  const targets = knownTargets();
  const effectiveness = measureEffectiveness({
    now,
    findings,
    state,
    targets,
    regressions: SCENARIO_GROUPS.flatMap((group) =>
      readRegressionCorpus(regressionsHome(group))
    ),
  });
  return {
    signals: healthSignals({
      now,
      state,
      targets,
      exploration,
      regression,
      contracts,
      healthRuns: health.length,
      switchedOff: off,
      findings,
    }),
    restart: shouldRestart(exploration, now),
    effectiveness,
    report: effectivenessReport(access.repository, effectiveness),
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
  const { values } = parseArgs({
    args,
    options: { out: { type: 'string', default: '' } },
  });
  const { report, effectiveness } = await measured(surroundings);
  if (values.out !== '') writeJsonFile(values.out, effectiveness);
  surroundings.print(report);
  return 0;
};
