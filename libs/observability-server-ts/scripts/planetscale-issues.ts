#!/usr/bin/env bun
// @io-wall-ok process environment

import { spawnSync } from 'node:child_process';
import { wallClock, wallTimers } from '@pkgs/clock-shared-ts/wall';
import { createDeadlineFetch } from '@pkgs/http-client-shared-ts/deadline-fetch';
import { createGlobalHttpClient } from '@pkgs/http-client-shared-ts/global';
import { indexHygieneQuery } from '@pkgs/observability-cli-shared-ts/db-hygiene';
import { isRetiringIndex } from '@pkgs/observability-cli-shared-ts/db-physical-hygiene';
import { openPgClient } from '@pkgs/sql-client-postgres-server-ts/connect';
import { createPostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import {
  type Env,
  required,
  syncPlanetscaleIssues,
} from '../src/planetscale-issue-sync';
import type { LiveIndex } from '../src/planetscale-issues';

const REQUEST_TIMEOUT_MS = 15_000;

function printLine(text: string): void {
  process.stdout.write(`${text}\n`);
}

function runGh(args: readonly string[], input?: string): string {
  const run = spawnSync('gh', args, {
    encoding: 'utf8',
    input,
    maxBuffer: 20_000_000,
  });
  if (run.error !== undefined || run.status !== 0)
    throw new Error(
      `gh ${args[0] ?? ''} ${args[1] ?? ''} failed: ${(run.stderr || run.error?.message || '').slice(0, 200)}`
    );
  return run.stdout.trim();
}

async function readLiveIndexes(env: Env): Promise<readonly LiveIndex[]> {
  const opened = await openPgClient({
    connectionString: required(env, 'OBS_READONLY_DATABASE_URL'),
    dbScope: createPostgresDbScope('public'),
    clientOptions: {
      application_name: 'planetscale-issues',
      connectionTimeoutMillis: 8_000,
      query_timeout: 8_000,
    },
  });
  try {
    const rows = await opened.sqlClient.query(indexHygieneQuery());
    return rows.map((row) => ({
      name: row.index_name,
      retiring: isRetiringIndex(row),
    }));
  } finally {
    await opened.sqlClient.disconnect();
  }
}

if (import.meta.main) {
  try {
    await syncPlanetscaleIssues(process.env, {
      gh: runGh,
      http: {
        fetch: createDeadlineFetch({
          fetch: createGlobalHttpClient().fetch,
          timers: wallTimers,
          timeoutMs: REQUEST_TIMEOUT_MS,
        }),
      },
      readLiveIndexes,
      nowMs: () => wallClock.now(),
      print: printLine,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    printLine(`::error title=PlanetScale::${message}`);
    process.exitCode = 1;
  }
}
