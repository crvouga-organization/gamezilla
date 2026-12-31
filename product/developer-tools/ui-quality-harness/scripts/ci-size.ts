// @io-wall-ok filesystem clock process
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  parseUiQualityManifest,
  type UiQualityManifest,
} from '@product/experience-coverage-harness/manifest';
import type { ScreenScenarioSpec } from '@product/experience-coverage-harness/scoring';

import {
  type ExperienceRun,
  experiencePlan,
  experienceRun,
} from './experience-ci';

const HARD_MAX_SHARDS = 18;
const MIN_SCENARIOS_PER_SHARD = 120;
export function checkedOutCommit() {
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], {
    encoding: 'utf8',
  }).trim();
  if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error('Invalid UI checkout');
  return commit;
}

export function storybookDigest(directory: string) {
  if (!lstatSync(directory).isDirectory())
    throw new Error('Invalid Storybook directory');
  const digest = createHash('sha256');
  const files = readdirSync(directory, {
    recursive: true,
    encoding: 'utf8',
  }).sort();
  if (!files.includes('index.json') || !files.includes('iframe.html'))
    throw new Error('Missing Storybook bundle');
  for (const file of files) {
    const path = join(directory, file);
    const stat = lstatSync(path);
    if (stat.isDirectory()) continue;
    if (!stat.isFile()) throw new Error('Invalid Storybook entry ' + file);
    const data = readFileSync(path);
    digest
      .update(JSON.stringify([file.replaceAll('\\', '/'), data.length]))
      .update(data);
  }
  return digest.digest('hex');
}

export function readPrepared(path: string) {
  const bytes = readFileSync(path);
  const manifest = parseUiQualityManifest(bytes.toString('utf8'));
  const manifestDigest = createHash('sha256').update(bytes).digest('hex');
  return { ...manifest, manifestDigest };
}

export function verifyCapture(
  manifest: Pick<UiQualityManifest, 'commit' | 'bundleDigest'>,
  directory: string
) {
  if (
    manifest.commit !== checkedOutCommit() ||
    manifest.bundleDigest !== storybookDigest(directory)
  )
    throw new Error('UI capture inputs changed after preparation');
}

export function identifyBundle(directory: string) {
  return {
    commit: checkedOutCommit(),
    bundleDigest: storybookDigest(directory),
    generatedAt: new Date().toISOString(),
  };
}

type InventoryRow = Pick<
  ScreenScenarioSpec,
  'key' | 'storyId' | 'width' | 'height' | 'globals'
>;

function inventoryKeys(scenarios: readonly InventoryRow[]) {
  const rows = [...scenarios].sort((a, b) =>
    a.key < b.key ? -1 : a.key > b.key ? 1 : 0
  );
  if (
    !rows.length ||
    rows.some(
      ({ key, storyId }, i) =>
        !key.trim() || !storyId.trim() || key === rows[i - 1]?.key
    )
  )
    throw new Error('Invalid UI scenario inventory');
  return rows.map(({ key, storyId, width, height, globals }) => [
    key,
    storyId,
    width,
    height,
    Object.keys(globals)
      .sort()
      .map((name) => [name, globals[name]]),
  ]);
}

export function scenarioInventory(
  model: {
    readonly modelId: string;
    readonly revision: string;
    readonly commit: string;
    readonly manifestDigest: string;
  },
  scenarios: readonly InventoryRow[],
  experience?: ExperienceRun & {
    readonly bundle: string;
    readonly rows: readonly InventoryRow[];
    readonly all: readonly InventoryRow[];
  }
): string {
  if (
    !/^[a-f0-9]{40}$/.test(model.commit) ||
    !/^[a-f0-9]{64}$/.test(model.manifestDigest) ||
    !model.modelId.trim() ||
    !model.revision.trim()
  )
    throw new Error('Invalid UI scenario inventory');
  return createHash('sha256')
    .update(
      JSON.stringify([
        model.commit,
        model.manifestDigest,
        model.modelId,
        model.revision,
        inventoryKeys(scenarios),
        ...(experience
          ? [
              experience.policy,
              experience.seed,
              experience.bundle,
              inventoryKeys(experience.rows),
              inventoryKeys(experience.all),
            ]
          : []),
      ])
    )
    .digest('hex');
}

export function computeShardCount(options: {
  readonly scenarioCount: number;
  readonly requestedMax: number;
}): number {
  const byWork = Math.max(
    1,
    Math.ceil(options.scenarioCount / MIN_SCENARIOS_PER_SHARD)
  );
  return Math.min(
    byWork,
    HARD_MAX_SHARDS,
    Math.max(1, Math.floor(options.requestedMax))
  );
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      manifest: { type: 'string' },
      'max-shards': { type: 'string', default: '16' },
      'github-output': { type: 'string' },
    },
  });
  const manifestPath = values.manifest;
  if (!manifestPath) throw new Error('--manifest is required');
  const manifest = readPrepared(manifestPath);
  const requestedMax = Math.max(1, Number(values['max-shards']) || 16);
  const count = computeShardCount({
    scenarioCount: manifest.scenarios.length,
    requestedMax,
  });
  const shards = Array.from({ length: count }, (_, index) => index + 1);
  if (values['github-output']) {
    const run = experienceRun();
    const plan =
      run &&
      experiencePlan(
        run,
        resolve(
          import.meta.dir,
          '../../storybook-harness/.cache/storybook/index.json'
        )
      );
    const experience = run &&
      plan && {
        ...run,
        bundle: manifest.bundleDigest,
        rows: plan.selected,
        all: plan.all,
      };
    appendFileSync(
      values['github-output'],
      `shards=${JSON.stringify(shards)}\nscenarios=${String(manifest.scenarios.length)}\ninventory=${scenarioInventory(manifest, manifest.scenarios, experience)}\n`
    );
  }
  process.stdout.write(
    `UI quality shards: ${String(count)} for ${String(manifest.scenarios.length)} scenarios\n`
  );
}
