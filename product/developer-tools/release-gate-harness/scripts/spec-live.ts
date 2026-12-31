// @io-wall-ok filesystem
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  contextSpecPaths,
  specFolders,
} from '@platform/conformance-server/spec-locations';
import type { SpecFeature } from '@platform/gherkin-shared/parse';
import { parseFeature } from '@platform/gherkin-shared/parse';
import { SYNTHETIC_TAG } from '@platform/gherkin-shared/tags';
import { isLiveObjectiveSource } from '@platform/openslo-shared/parse';

const REPO_ROOT = resolve(import.meta.dir, '../../../..');

function filesEnding(suffix: string): readonly string[] {
  return specFolders(REPO_ROOT).flatMap(({ context }) =>
    contextSpecPaths(REPO_ROOT, context, suffix)
  );
}

export function syntheticFeatures(): readonly SpecFeature[] {
  return filesEnding('.feature').flatMap((uri) => {
    const feature = parseFeature(
      readFileSync(join(REPO_ROOT, uri), 'utf8'),
      uri
    );
    return feature.tags.includes(SYNTHETIC_TAG) ? [feature] : [];
  });
}

export function liveObjectivePaths(): readonly string[] {
  return filesEnding('.openslo.yaml').filter((uri) =>
    isLiveObjectiveSource(readFileSync(join(REPO_ROOT, uri), 'utf8'))
  );
}

export function featuresFor(
  domainFeatures: readonly SpecFeature[],
  synthetic: readonly SpecFeature[],
  live: boolean
): readonly SpecFeature[] {
  const base = domainFeatures.filter(
    (feature) => !feature.tags.includes(SYNTHETIC_TAG)
  );
  if (!live) return base;
  const seen = new Set(base.map((feature) => feature.uri));
  return [...base, ...synthetic.filter((feature) => !seen.has(feature.uri))];
}

export function objectivesFor(
  domainObjectives: readonly string[],
  liveObjectives: readonly string[],
  live: boolean
): readonly string[] {
  const dropped = new Set(liveObjectives);
  const base = domainObjectives.filter((path) => !dropped.has(path));
  if (!live) return base;
  const seen = new Set(base);
  return [...base, ...liveObjectives.filter((path) => !seen.has(path))];
}
