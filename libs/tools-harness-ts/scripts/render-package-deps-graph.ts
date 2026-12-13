#!/usr/bin/env bun

// @io-wall-ok filesystem process platform

import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { renderPackageGraph } from '@pkgs/ui-evidence-server-ts/graph';
import {
  type PackageEdges,
  packageEdges,
  packageReport,
  REPO_ROOT,
} from './workspace-package-import-graph';

const OUT_DIR = join(REPO_ROOT, 'tmp');
const OUT_HTML = join(OUT_DIR, 'package-deps-graph.html');

function tryOpen(path: string): void {
  if (process.platform === 'darwin') {
    spawnSync('open', [path], { stdio: 'inherit' });
  } else if (process.platform === 'linux') {
    spawnSync('xdg-open', [path], { stdio: 'ignore' });
  } else {
    process.stdout.write(`Wrote ${path}\n`);
  }
}

type CliValues = {
  readonly json?: boolean;
  readonly all?: boolean;
  readonly output?: string;
  readonly summary?: boolean;
  readonly declared?: boolean;
  readonly package?: string;
};

function isDataReport(values: CliValues): boolean {
  return Boolean(
    values.package !== undefined ||
      values.all ||
      values.output ||
      values.summary ||
      values.json ||
      values.declared
  );
}

function writeDataReport(values: CliValues, graph: PackageEdges): void {
  const data =
    values.json && !values.package && !values.summary
      ? Object.fromEntries(graph)
      : packageReport(graph, values.package);
  const json = JSON.stringify(data, null, 2);
  if (values.output) {
    mkdirSync(dirname(values.output), { recursive: true });
    writeFileSync(values.output, json + '\n');
  } else process.stdout.write(`${json}\n`);
}

function writeHtmlGraph(graph: PackageEdges): void {
  mkdirSync(OUT_DIR, { recursive: true });
  const { html, omitted } = renderPackageGraph(graph);
  writeFileSync(OUT_HTML, html, 'utf8');
  const omittedNote =
    omitted > 0
      ? ` (${omitted} isolated package${omitted === 1 ? '' : 's'} omitted)`
      : '';
  process.stdout.write(`Wrote ${OUT_HTML}${omittedNote}\n`);
  tryOpen(OUT_HTML);
}

function main(): void {
  const { values } = parseArgs({
    options: {
      json: { type: 'boolean' },
      all: { type: 'boolean' },
      output: { type: 'string' },
      summary: { type: 'boolean' },
      declared: { type: 'boolean' },
      package: { type: 'string' },
    },
  });
  if (values.all && values.declared)
    throw new Error('Select either --all or --declared');
  const graph = packageEdges(
    REPO_ROOT,
    values.declared ? 'declared' : values.all ? 'all' : 'src'
  );
  if (isDataReport(values)) writeDataReport(values, graph);
  else writeHtmlGraph(graph);
}

main();
