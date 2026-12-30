#!/usr/bin/env bun
// @io-wall-ok process
import { tmpdir } from 'node:os';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import {
  PROD_SQL_HELP,
  parseProdSqlOptions,
} from '@platform/sql-cli-prod-shared/cli-options';
import {
  type ClientPorts,
  queryProduction,
  rotateRunnerKey,
} from '@platform/sql-cli-prod-shared/client';
import { renderProdSqlResult } from '@platform/sql-cli-prod-shared/render';
import { artifactDownloader } from './artifact-io';
import { gh } from './gh-io';

const ports: ClientPorts = {
  gh,
  webCrypto: globalThis.crypto,
  sleep: (ms) =>
    new Promise((resolve) => {
      wallTimers.setTimeout(resolve, ms);
    }),
  downloadArtifact: artifactDownloader(gh, tmpdir()),
  progress: (line) => process.stderr.write(`${line}\n`),
};

async function main(): Promise<number> {
  const options = parseProdSqlOptions(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(`${PROD_SQL_HELP}\n`);
    return 0;
  }
  if (options.rotate) {
    const publicKey = await rotateRunnerKey(ports);
    process.stdout.write(
      `Stored the runner private key. Commit this public key in platform/sql/sql-cli-prod-shared/src/runner-key.ts:\n${publicKey}\n`
    );
    return 0;
  }
  const sql = options.sql;
  if (sql === undefined || sql.trim() === '') {
    process.stderr.write(`${PROD_SQL_HELP}\n`);
    return 2;
  }
  const result = await queryProduction(ports, {
    sql,
    maxRows: options.maxRows,
  });
  const rendered = renderProdSqlResult(result, options.json ? 'json' : 'table');
  if (!result.ok && result.refused) {
    process.stderr.write(`${rendered}\n`);
    return 3;
  }
  process.stdout.write(`${rendered}\n`);
  return result.ok ? 0 : 1;
}

try {
  process.exitCode = await main();
} catch (error) {
  process.stderr.write(
    `prod-sql: ${error instanceof Error ? error.message : String(error)}\n`
  );
  process.exitCode = 1;
}
