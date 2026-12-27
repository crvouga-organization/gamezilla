// @io-wall-ok filesystem

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Scenario } from '@platform/deterministic-scenario-shared/scenario';
import { findWorkspaceRoot } from '@platform/fs-server/workspaces';
import {
  CATALOG_FILE,
  recordedCatalog,
} from '@platform/regression-testing-harness/catalog-file';
import { readRegressionCorpus } from '@platform/regression-testing-harness/regression-corpus-files';
import { activeRegressions } from '@platform/regression-testing-harness/regression-replay';
import type { ScenarioCatalog } from '@platform/regression-testing-harness/scenario-catalog';
import { readCatalog } from './catalog-format';
import type { ScenarioGroup } from './scenario-groups';
import { SCENARIO_GROUPS } from './scenario-groups';

export const REPOSITORY = findWorkspaceRoot(import.meta.dir);

export function catalogPath({ home }: ScenarioGroup): string {
  return `${home}/${CATALOG_FILE}`;
}

export function regressionsHome({ home }: ScenarioGroup): string {
  return join(REPOSITORY, home, 'regressions');
}

export function regressionStarts(group: ScenarioGroup): readonly Scenario[] {
  const corpus = readRegressionCorpus(regressionsHome(group));
  return activeRegressions(corpus)
    .map(({ replay }) => replay.scenario)
    .filter(
      ({ fidelity, steps }) => fidelity === 'in-process' && steps.length > 0
    );
}

export function committedCatalog({
  home,
}: ScenarioGroup): ScenarioCatalog | null {
  const recorded = recordedCatalog(join(REPOSITORY, home));
  return recorded === null ? null : readCatalog(recorded);
}

export function committedCatalogs(): readonly ScenarioCatalog[] {
  return SCENARIO_GROUPS.flatMap((group) => committedCatalog(group) ?? []);
}

export function committedGroupOf(targetId: string): ScenarioGroup | null {
  return (
    SCENARIO_GROUPS.find(
      (group) => committedCatalog(group)?.targets[targetId] !== undefined
    ) ?? null
  );
}

export function writeCatalog(
  group: ScenarioGroup,
  catalog: ScenarioCatalog
): void {
  writeFileSync(
    join(REPOSITORY, catalogPath(group)),
    `${JSON.stringify(catalog, null, 2)}\n`
  );
}
