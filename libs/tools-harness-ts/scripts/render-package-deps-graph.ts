#!/usr/bin/env bun

// @io-wall-ok filesystem process

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { serveSetup } from '@pkgs/os-server-ts/setup-web';
import { reports } from './tool-reports';
import {
  type PackageEdges,
  packageEdges,
  packageReport,
  REPO_ROOT,
} from './workspace-package-import-graph';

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

async function main() {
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
  if (!isDataReport(values)) return serveSetup(reports.dependencies());
  const graph = packageEdges(
    REPO_ROOT,
    values.declared ? 'declared' : values.all ? 'all' : 'src'
  );
  writeDataReport(values, graph);
}

await main();
