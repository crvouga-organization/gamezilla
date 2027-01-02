#!/usr/bin/env bun
// @io-wall-ok environment filesystem process
import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import { GAME_RULE_ENTRIES } from '@product/app-shell-client/game-chunks';
import {
  actorBootReference,
  actorBundleViolations,
  BUNDLE_BUDGETS,
  budgetsWithoutReleaseConfiguration,
  bundleBudgetViolations,
  dynamicChunkPreloads,
  startupCodeBudgetBytes,
  startupCodePaths,
  staticChunkImports,
} from './bundle-budget';
import {
  builtChunkNames,
  missingChunks,
  withBuiltNames,
} from './bundle-closure';
import { chunkImportCycles } from './chunk-import-cycles';
import { gameRuleViolations } from './game-rule-chunks';
import { startupGrowth, startupModules } from './startup-modules';
import {
  droppedRuleViolations,
  stylesheetViolations,
} from './stylesheet-budget';

const dist = join(import.meta.dirname, '..', 'dist');
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const chunkNames = builtChunkNames(html);
const files = readdirSync(dist, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => {
    const absolute = join(entry.parentPath, entry.name);
    const path = absolute.slice(dist.length + 1).replaceAll('\\', '/');
    if (!path.endsWith('.js')) {
      return { path, bytes: statSync(absolute).size };
    }
    const source = readFileSync(absolute, 'utf8');
    return withBuiltNames(
      {
        path,
        bytes: statSync(absolute).size,
        imports: path.startsWith('assets/') ? staticChunkImports(source) : [],
        actorBoot: actorBootReference(source),
        preloads: dynamicChunkPreloads(source),
      },
      chunkNames
    );
  });
const stylesheets = files
  .filter((file) => file.path.endsWith('.css'))
  .map((file) => ({
    path: file.path,
    source: readFileSync(join(dist, file.path), 'utf8'),
  }));
const budgets = process.argv.includes('--release')
  ? BUNDLE_BUDGETS
  : budgetsWithoutReleaseConfiguration();
const violations = [
  ...missingChunks(files),
  ...bundleBudgetViolations(files, html, budgets),
  ...actorBundleViolations(files, html),
  ...chunkImportCycles(files),
  ...gameRuleViolations(
    files,
    html,
    GAME_RULE_ENTRIES.map((entry) => basename(entry, '.ts'))
  ),
  ...stylesheetViolations(stylesheets),
  ...droppedRuleViolations(stylesheets),
];
const startupBytes = startupCodeBudgetBytes(files, html);
const mapsDir =
  process.env['CRASH_MAPS_DIR'] ??
  join(import.meta.dirname, '../../../.cache/crash-maps');
const recordFile = join(import.meta.dirname, 'startup-modules.json');
const maps = [...startupCodePaths(files, html)]
  .map((path) => join(mapsDir, `${basename(path)}.json`))
  .filter((path) => existsSync(path))
  .map((path): unknown => JSON.parse(readFileSync(path, 'utf8')));
const modules = startupModules(maps);
const measured = Object.keys(modules).length > 0;

if (process.argv.includes('--record')) {
  if (!measured)
    throw new Error('Build with CRASH_MAPS_DIR set before recording');
  writeFileSync(recordFile, `${JSON.stringify(modules, null, 2)}\n`);
}

function recordedModules(): Readonly<Record<string, number>> {
  const recorded: unknown = JSON.parse(readFileSync(recordFile, 'utf8'));
  return startupModules([{ modules: recorded }]);
}

function growthReport(): readonly string[] {
  if (!measured)
    return [
      'Build with CRASH_MAPS_DIR=<repo>/.cache/crash-maps to see which source files grew startup code',
    ];
  return [
    'Startup code that grew since startup-modules.json was recorded (bytes before minifying):',
    ...startupGrowth(recordedModules(), modules),
  ];
}

if (violations.length > 0) {
  const report = violations.some((line) => line.startsWith('startup code:'))
    ? growthReport()
    : [];
  process.stderr.write(`${[...violations, ...report].join('\n')}\n`);
  process.exit(1);
}
process.stdout.write(
  `[bundle-budget] web dist within budget, startup code is ${startupBytes} bytes\n`
);
