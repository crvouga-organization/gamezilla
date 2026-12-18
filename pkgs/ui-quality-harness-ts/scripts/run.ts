// @io-wall-ok filesystem process
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { UiClipScope } from '../src/scoring';
import { prepareManifest } from './prepare';
import { generateUiQualityReport } from './report-cli';
import { runUiQualityShard } from './shard';

const repoRoot = resolve(import.meta.dirname, '../../..');
const pkgRoot = resolve(import.meta.dirname, '..');

const { values } = parseArgs({
  options: {
    'storybook-dir': {
      type: 'string',
      default: resolve(repoRoot, 'pkgs/ui-root-harness-ts/.cache/storybook'),
    },
    'model-dir': {
      type: 'string',
      default: resolve(pkgRoot, '.cache/uiclip/models'),
    },
    'out-dir': {
      type: 'string',
      default: resolve(pkgRoot, '.cache/uiclip'),
    },
    scope: { type: 'string', default: 'screens' },
    pattern: { type: 'string' },
    limit: { type: 'string' },
    concurrency: { type: 'string', default: '4' },
    'batch-size': { type: 'string', default: '24' },
    thumbnails: { type: 'string', default: '16' },
    'ort-threads': { type: 'string' },
    'save-screenshots': { type: 'string' },
    baseline: { type: 'string' },
    'pr-comment-out': { type: 'string' },
  },
});

const storybookDir = resolve(values['storybook-dir']);
if (!existsSync(resolve(storybookDir, 'index.json'))) {
  throw new Error(
    `Storybook build missing at ${storybookDir}. Run bun run storybook:build first.`
  );
}

const outDir = resolve(values['out-dir']);
const modelDir = resolve(values['model-dir']);
const manifestPath = resolve(outDir, 'manifest.json');
const shardsDir = resolve(outDir, 'shards');
const reportDir = resolve(outDir, 'report');
const scope: UiClipScope = values.scope === 'all' ? 'all' : 'screens';
const limit = values.limit ? Number(values.limit) : undefined;

const manifest = await prepareManifest({
  storybookDir,
  modelDir,
  outPath: manifestPath,
  scope,
  ...(values.pattern ? { pattern: new RegExp(values.pattern) } : {}),
  ...(limit !== undefined && Number.isFinite(limit) ? { limit } : {}),
});
process.stdout.write(
  `Prepared ${String(manifest.scenarios.length)} scenarios\n`
);

const ortThreads = values['ort-threads']
  ? Number(values['ort-threads'])
  : undefined;

const shard = await runUiQualityShard({
  manifestPath,
  storybookDir,
  modelDir,
  outDir: shardsDir,
  shard: '1/1',
  concurrency: Number(values.concurrency),
  batchSize: Number(values['batch-size']),
  thumbnails: Number(values.thumbnails),
  ...(ortThreads !== undefined && Number.isFinite(ortThreads)
    ? { ortThreads }
    : {}),
  ...(values['save-screenshots']
    ? { saveScreenshotsDir: resolve(values['save-screenshots']) }
    : {}),
});
process.stdout.write(
  `Scored ${String(shard.results.length)} screens (${String(shard.errors.length)} errors) in ${(shard.durationMs / 1000).toFixed(1)}s (inference ${(shard.inferenceMs / 1000).toFixed(1)}s, ${shard.profile.screensPerSec.toFixed(1)} screens/s, ${String(shard.profile.peakRssMb)} MB RSS)\n`
);

const summary = generateUiQualityReport({
  shardsDir,
  outDir: reportDir,
  ...(values.baseline ? { baselinePath: resolve(values.baseline) } : {}),
  ...(values['pr-comment-out']
    ? { prCommentOut: resolve(values['pr-comment-out']) }
    : {}),
});
process.stdout.write(
  `Report: ${resolve(reportDir, 'report.md')} | Passing: ${String(summary.passingScreens)}/${String(summary.totalScreens)} (${String(summary.failingScoreScreens)} <50%, ${String(summary.screensWithLayoutViolations)} layout issues) — worst ${(summary.minScore * 100).toFixed(1)}%, mean ${(summary.meanScore * 100).toFixed(1)}%, best ${(summary.maxScore * 100).toFixed(1)}%\n`
);
