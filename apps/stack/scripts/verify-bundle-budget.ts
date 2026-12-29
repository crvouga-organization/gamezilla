#!/usr/bin/env bun
// @io-wall-ok filesystem process
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { GAME_RULE_ENTRIES } from '@product/app-shell-client/game-chunks';
import {
  actorBootReference,
  actorBundleViolations,
  BUNDLE_BUDGETS,
  budgetsWithoutReleaseConfiguration,
  bundleBudgetViolations,
  chunkImportCycles,
  dynamicChunkPreloads,
  staticChunkImports,
} from './bundle-budget';
import {
  builtChunkNames,
  missingChunks,
  withBuiltNames,
} from './bundle-closure';
import { gameRuleViolations } from './game-rule-chunks';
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
if (violations.length > 0) {
  process.stderr.write(`${violations.join('\n')}\n`);
  process.exit(1);
}
process.stdout.write('[bundle-budget] web dist within budget\n');
