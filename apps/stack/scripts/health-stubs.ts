// @io-wall-ok filesystem process
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { specKey } from '@platform/conformance-shared/spec-paths';
import { removeTree } from '@platform/fs-server/remove-tree';
import { stubFileName, stubSource } from '@platform/gherkin-shared/extract';
import { sloStubFileName, sloStubSource } from '@platform/openslo-shared/check';
import { slashPath } from '@platform/os-shared/slash-path';
import { liveJourneyVideosDir } from '../src/live-journey-video';
import type { Environment } from './health-hosts';
import { hostSkips } from './health-hosts';
import {
  PACKAGE_DIR,
  REPO_ROOT,
  type RunDirs,
  SLO_ENTRY,
  STEPS_ENTRY,
} from './health-paths';

export function freshDirs(dirs: RunDirs): void {
  for (const dir of [dirs.stubDir, dirs.reportDir]) {
    removeTree(dir);
    mkdirSync(dir, { recursive: true });
  }
}

export function resetLiveJourneyVideosDir(): void {
  const videosDir = liveJourneyVideosDir();
  removeTree(videosDir);
  mkdirSync(videosDir, { recursive: true });
}

export function writeFeatureStubs(
  env: Environment,
  features: readonly string[],
  dirs: RunDirs,
  stepsEntry = STEPS_ENTRY
): readonly string[] {
  const { stubDir, reportDir } = dirs;
  const bridge = Bun.resolveSync(
    '@platform/gherkin-server/bun-test',
    import.meta.dir
  );
  return features.flatMap((featurePath) => {
    const featureUri = slashPath(relative(REPO_ROOT, featurePath));
    const skips = hostSkips(env, featureUri);
    if (skips.wholeFeature) return [];
    const file = join(stubDir, stubFileName(specKey(featureUri)));
    writeFileSync(
      file,
      stubSource({
        packageName: '@apps/stack',
        featurePath,
        featureUri,
        stepsEntry,
        bridge,
        skip: skips.scenarios,
        reportDir,
        layer: 'release',
      })
    );
    return [`./${slashPath(relative(PACKAGE_DIR, file))}`];
  });
}

export function writeSloStubs(
  objectives: readonly string[],
  dirs: RunDirs,
  environment?: string
): readonly string[] {
  if (objectives.length === 0) return [];
  if (!existsSync(SLO_ENTRY)) {
    console.error(
      `health: ${slashPath(relative(PACKAGE_DIR, SLO_ENTRY))} is missing — liveDomains hold OpenSLO objectives, so an entry must import one tests/openslo/<stem>.binding.ts per objective file (each with spec: '<stem>')`
    );
    process.exit(1);
  }
  const { stubDir, reportDir } = dirs;
  const bridge = Bun.resolveSync(
    '@platform/openslo-server/bun-test',
    import.meta.dir
  );
  return objectives.map((specPath) => {
    const specUri = slashPath(relative(REPO_ROOT, specPath));
    const file = join(stubDir, sloStubFileName(specKey(specUri)));
    writeFileSync(
      file,
      sloStubSource({
        packageName: '@apps/stack',
        specPath,
        specUri,
        entry: SLO_ENTRY,
        bridge,
        reportDir,
        ...(environment === undefined ? {} : { environment }),
      })
    );
    return `./${slashPath(relative(PACKAGE_DIR, file))}`;
  });
}
