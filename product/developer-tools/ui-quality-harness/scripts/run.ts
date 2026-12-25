// @io-wall-ok filesystem process environment
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  resolveVlmConfigFromEnv,
  runSelectiveVlmCritique,
} from '@product/experience-coverage-harness/vlm-critique';
import { resolvePresetConfig } from '@product/ui-quality-shared/presets';
import type { PresetMode } from '@product/ui-quality-shared/types';
import { readPrepared, scenarioInventory } from './ci-size';
import { prepareManifest, storyScope } from './prepare';
import { generateUiQualityReport } from './report-cli';
import { runUiQualityShard } from './shard';

const repoRoot = resolve(import.meta.dirname, '../../../..');
const pkgRoot = resolve(import.meta.dirname, '..');

function parsePreset(value: string | undefined): PresetMode {
  if (value === 'pr' || value === 'targeted') return value;
  return 'full';
}

function readGitChangedFiles(baseRef: string): string[] {
  const diff = spawnSync('git', ['diff', '--name-only', `${baseRef}...HEAD`], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
  const tracked =
    diff.status === 0 ? diff.stdout.split('\n').filter(Boolean) : [];
  const status = spawnSync('git', ['status', '--porcelain'], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
  const dirty =
    status.status === 0
      ? status.stdout
          .split('\n')
          .map((line) => line.slice(3).trim())
          .filter(Boolean)
      : [];
  return [...new Set([...tracked, ...dirty])];
}

const { values } = parseArgs({
  options: {
    'storybook-dir': {
      type: 'string',
      default: resolve(
        repoRoot,
        'product/developer-tools/storybook-harness/.cache/storybook'
      ),
    },
    'model-dir': {
      type: 'string',
      default: resolve(pkgRoot, '.cache/uiclip/models'),
    },
    'out-dir': {
      type: 'string',
      default: resolve(pkgRoot, '.cache/uiclip'),
    },
    preset: { type: 'string', default: 'full' },
    scope: { type: 'string' },
    pattern: { type: 'string' },
    'changed-base': { type: 'string', default: 'origin/main' },
    'changed-files': { type: 'string' },
    limit: { type: 'string' },
    concurrency: { type: 'string', default: '4' },
    'batch-size': { type: 'string', default: '24' },
    thumbnails: { type: 'string' },
    'ort-threads': { type: 'string' },
    'save-screenshots': { type: 'string' },
    baseline: { type: 'string' },
    'pr-comment-out': { type: 'string' },
    'vlm-critique': { type: 'boolean', default: false },
    'vlm-top-k': { type: 'string' },
  },
});

const presetConfig = resolvePresetConfig(parsePreset(values.preset));
const storybookDir = resolve(values['storybook-dir']);
if (!existsSync(resolve(storybookDir, 'index.json'))) {
  throw new Error(
    `Storybook build missing at ${storybookDir}. Run bun run storybook:build first.`
  );
}

const outDir = resolve(values['out-dir']);
const modelDir = resolve(values['model-dir']);
const manifestPath = resolve(outDir, 'manifest.json');
const shardsDir = resolve(outDir, 'local-shards');
const reportDir = resolve(outDir, 'report');
const scope = storyScope(values.scope ?? presetConfig.scope);
const limit = values.limit ? Number(values.limit) : undefined;
const thumbnails = values.thumbnails
  ? Number(values.thumbnails)
  : presetConfig.thumbnails;
const explicitChanged = values['changed-files']
  ? values['changed-files']
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  : undefined;
const changedFiles =
  explicitChanged ??
  (presetConfig.useChangedFiles
    ? readGitChangedFiles(values['changed-base'])
    : undefined);

const manifest = await prepareManifest({
  storybookDir,
  modelDir,
  outPath: manifestPath,
  scope,
  ...(values.pattern ? { pattern: new RegExp(values.pattern) } : {}),
  ...(changedFiles && changedFiles.length > 0 ? { changedFiles } : {}),
  ...(limit !== undefined && Number.isFinite(limit) ? { limit } : {}),
});
process.stdout.write(
  `Prepared ${String(manifest.scenarios.length)} scenarios (preset: ${presetConfig.preset})\n`
);

const ortThreads = values['ort-threads']
  ? Number(values['ort-threads'])
  : undefined;
const saveScreenshotsDir = values['save-screenshots']
  ? resolve(values['save-screenshots'])
  : undefined;

const expectedInventory = scenarioInventory(
  readPrepared(manifestPath),
  manifest.scenarios
);
const shard = await runUiQualityShard({
  manifestPath,
  storybookDir,
  modelDir,
  outDir: shardsDir,
  shard: '1/1',
  concurrency: Number(values.concurrency),
  batchSize: Number(values['batch-size']),
  thumbnails,
  ...(ortThreads !== undefined && Number.isFinite(ortThreads)
    ? { ortThreads }
    : {}),
  ...(saveScreenshotsDir ? { saveScreenshotsDir } : {}),
});
process.stdout.write(
  `Scored ${String(shard.results.length)} screens (${String(shard.errors.length)} errors) in ${(shard.durationMs / 1000).toFixed(1)}s (inference ${(shard.inferenceMs / 1000).toFixed(1)}s, ${shard.profile.screensPerSec.toFixed(1)} screens/s, ${String(shard.profile.peakRssMb)} MB RSS)\n`
);

const baseSummary = generateUiQualityReport({
  expectedInventory,
  shardsDir,
  outDir: reportDir,
  regressionThreshold: presetConfig.regressionThreshold,
  ...(values.baseline ? { baselinePath: resolve(values.baseline) } : {}),
  ...(values['pr-comment-out']
    ? { prCommentOut: resolve(values['pr-comment-out']) }
    : {}),
});

async function attachOptionalVlmCritiques() {
  if (!values['vlm-critique']) return baseSummary;
  const vlmTopK = values['vlm-top-k']
    ? Number(values['vlm-top-k'])
    : presetConfig.vlmTopK;
  const vlm = await runSelectiveVlmCritique(
    baseSummary.results,
    resolveVlmConfigFromEnv({
      enabled: true,
      topK: vlmTopK,
      env: process.env,
      ...(saveScreenshotsDir ? { screenshotsDir: saveScreenshotsDir } : {}),
    })
  );
  if (vlm.skippedReason) {
    process.stdout.write(
      `Stage 3 VLM critique skipped: ${vlm.skippedReason}\n`
    );
    return baseSummary;
  }
  if (vlm.critiques.size === 0) return baseSummary;
  process.stdout.write(
    `Stage 3 VLM critique completed for ${String(vlm.critiques.size)} screens\n`
  );
  return generateUiQualityReport({
    expectedInventory,
    shardsDir,
    outDir: reportDir,
    regressionThreshold: presetConfig.regressionThreshold,
    ...(values.baseline ? { baselinePath: resolve(values.baseline) } : {}),
    ...(values['pr-comment-out']
      ? { prCommentOut: resolve(values['pr-comment-out']) }
      : {}),
    critiques: vlm.critiques,
  });
}

const summary = await attachOptionalVlmCritiques();

process.stdout.write(
  `Report: ${resolve(reportDir, 'report.md')} | Passing: ${String(summary.passingScreens)}/${String(summary.totalScreens)} | Hard violations: ${String(summary.totalViolations)} (${String(summary.screensWithViolations)} screens) | Fixture warnings: ${String(summary.screensWithFixtureWarnings)} | Score worst ${(summary.minScore * 100).toFixed(1)}%, mean ${(summary.meanScore * 100).toFixed(1)}%, best ${(summary.maxScore * 100).toFixed(1)}%\n`
);

if (
  summary.errorCount > 0 ||
  summary.totalViolations > 0 ||
  summary.totalScreens !== manifest.scenarios.length
) {
  process.exitCode = 1;
}
