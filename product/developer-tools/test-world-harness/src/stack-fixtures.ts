// @io-wall-ok filesystem
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { findWorkspaceRoot } from '@platform/fs-server/workspaces';
import { SqlClientImplBunPostgres } from '@platform/sql-client-postgres-server/impl-bun-postgres';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';
import { Glob } from 'bun';

export type LocalFixtureStack = { web: string; api: string; billing: string };
const root = resolve(
  findWorkspaceRoot(import.meta.dir),
  '.cache/localhost-stack'
);
function localEndpoint(origin: string) {
  const u = new URL(origin);
  return (
    u.protocol === 'http:' &&
    u.hostname === '127.0.0.1' &&
    !!u.port &&
    u.origin === origin
  );
}
function fromStack(data: object, stack: LocalFixtureStack) {
  return (
    'apiOrigin' in data &&
    data.apiOrigin === stack.api &&
    'webOrigin' in data &&
    data.webOrigin === stack.web &&
    'billingOrigin' in data &&
    data.billingOrigin === stack.billing
  );
}
function postgresOnLoopback(url: string) {
  const u = new URL(url);
  return u.hostname === '127.0.0.1' && !!u.port && u.protocol === 'postgres:';
}
function matchingDatabase(file: string, stack: LocalFixtureStack) {
  const data: unknown = JSON.parse(readFileSync(resolve(root, file), 'utf8'));
  if (!data || typeof data !== 'object' || !fromStack(data, stack)) return;
  if (!('dataDir' in data) || data.dataDir !== resolve(root, file.slice(0, -5)))
    return;
  if (!('databaseUrl' in data) || typeof data.databaseUrl !== 'string') return;
  return postgresOnLoopback(data.databaseUrl) ? data.databaseUrl : undefined;
}
function fixtureConnection(stack: LocalFixtureStack) {
  if (![stack.api, stack.web, stack.billing].every(localEndpoint))
    throw Error('Requires disposable local services');
  for (const file of new Glob('stack-*.json').scanSync(root)) {
    try {
      const url = matchingDatabase(file, stack);
      if (url) return url;
    } catch {
      continue;
    }
  }
  throw Error('No matching isolated database for this run');
}
export async function withFixtureDatabase<T>(
  stack: LocalFixtureStack,
  apply: (db: SqlClient) => Promise<T>
) {
  const db = SqlClientImplBunPostgres.connect(
    fixtureConnection(stack),
    appPostgresDbScope()
  );
  try {
    await db.connect();
    return await apply(db);
  } finally {
    await db.disconnect();
  }
}
