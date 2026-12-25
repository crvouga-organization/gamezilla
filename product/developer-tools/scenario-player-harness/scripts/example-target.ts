// @io-wall-ok dynamic filesystem
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { readReplay } from '@platform/deterministic-scenario-shared/replay';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { readWorkspaces } from '@platform/fs-server/workspaces';
import { featureExamples } from '@platform/gherkin-server/bun-test';
import { slashPath } from '@platform/os-shared/slash-path';
import { REPOSITORY } from '@product/scenario-catalog-harness/catalog-files';
import { registeredFeatureTarget } from '@product/test-world-harness/feature-targets';
import { packageSpecs } from '@product/test-world-harness/spec-sources';
import { ENTRY, exampleGroupOf } from '../src/example-group';
import type { RequestedReplay } from '../src/replay-request';

function isFeature(target: string, packageName: string, uri: string) {
  return (
    uri.endsWith('.feature') &&
    target.startsWith(`examples/${packageName}/${uri}/`)
  );
}

export async function exampleTargets(
  home: string,
  { replay, fidelity }: RequestedReplay
): Promise<readonly ScenarioTarget[]> {
  const { scenario, fingerprint } = readReplay(replay);
  if (
    (fidelity ?? scenario.fidelity) !== 'in-process' ||
    exampleGroupOf(scenario.target)?.home !== home
  )
    return [];
  const dir = join(REPOSITORY, home);
  const packageName = present(
    readWorkspaces(REPOSITORY).find(({ path }) => path === home),
    `the workspace at ${home}`
  ).name;
  for (const file of packageSpecs(dir, REPOSITORY)) {
    const featureUri = slashPath(relative(REPOSITORY, file));
    if (!isFeature(scenario.target, packageName, featureUri)) continue;
    await import(join(dir, ENTRY));
    const examples = featureExamples(readFileSync(file, 'utf8'), {
      packageName,
      featureUri,
    });
    for (const example of examples) {
      if (
        fingerprint === null &&
        example.steps.length !== scenario.steps.length
      )
        continue;
      const target = registeredFeatureTarget(example, scenario);
      if (target !== null) return [target];
    }
  }
  return [];
}
