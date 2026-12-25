// @io-wall-ok dynamic filesystem
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { registeredFeatureTarget } from '@libs/harness-ts/feature-targets';
import { packageSpecs } from '@libs/harness-ts/spec-sources';
import { REPOSITORY } from '@libs/scenario-catalog-harness-ts/catalog-files';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { readReplay } from '@pkgs/deterministic-scenario-shared-ts/replay';
import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';
import { readWorkspaces } from '@pkgs/fs-server-ts/workspaces';
import { featureExamples } from '@pkgs/gherkin-server-ts/bun-test';
import { slashPath } from '@pkgs/os-shared-ts/slash-path';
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
