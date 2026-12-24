import { basename } from 'node:path';
import {
  contextSpecPaths,
  specFolders,
} from '@platform/conformance-server/spec-locations';
import {
  claimsSpecFile,
  contextSpecAt,
  specKey,
} from '@platform/conformance-shared/spec-paths';
import type {
  Feedback,
  Manifest,
  Scenario,
  SpecFeature,
  Version,
} from '@product/experience-harness/contracts';
import * as experience from '@product/experience-harness/coverage';
import {
  journeysOf,
  select as selectScenarios,
} from '@product/experience-harness/select';
import { readWorkspaces } from '@platform/fs-server/workspaces';

import { repository } from './repository';

const REPO_ROOT = repository.root;
const FEATURE = '.feature';

function strings(value: unknown): readonly string[] | undefined {
  return Array.isArray(value)
    ? value.filter((entry) => typeof entry === 'string')
    : undefined;
}

function runsSpecs(manifest: Readonly<Record<string, unknown>>): boolean {
  const scripts = manifest['scripts'];
  return (
    typeof scripts === 'object' && scripts !== null && 'test:spec' in scripts
  );
}

function featureKeyOf(path: string): string {
  return specKey(path).slice(0, -FEATURE.length);
}

function specFeatures(): readonly SpecFeature[] {
  const runners = readWorkspaces(REPO_ROOT)
    .filter(({ manifest }) => runsSpecs(manifest))
    .map(({ manifest, name }) => ({
      name,
      contexts: strings(manifest['specDomains']) ?? [],
      files: strings(manifest['specFiles']),
    }));
  return specFolders(REPO_ROOT).flatMap(({ context }) =>
    contextSpecPaths(REPO_ROOT, context, FEATURE).map((path) => {
      const owner = runners.find(
        ({ contexts, files }) =>
          contexts.includes(context) && claimsSpecFile(files, basename(path))
      )?.name;
      return {
        context,
        path,
        key: featureKeyOf(path),
        ...(owner === undefined ? {} : { owner }),
      };
    })
  );
}

function featureKey(id: string): string | null {
  const path = id.replace(/^\.\//, '');
  return path.endsWith(FEATURE) && contextSpecAt(path) !== null
    ? featureKeyOf(path)
    : null;
}

export function discover(specs: Scenario[]) {
  return experience.discover(repository, specs, specFeatures());
}

export function coverage(
  specs: Scenario[],
  runs: Manifest[],
  version: Version,
  notes: Feedback[] = []
) {
  return experience.coverage(repository, specs, runs, {
    version,
    features: specFeatures(),
    notes,
  });
}

export function select(
  specs: Scenario[],
  command: string,
  ids: string[],
  paths: string[]
) {
  const journeys = ids.flatMap((id) => {
    const key = featureKey(id);
    return key === null ? [id] : journeysOf(specs, id, key);
  });
  return selectScenarios(repository, specs, command, { ids: journeys, paths });
}
