// @api-wall-ok
// @io-wall-ok process environment clock
import { wallClock } from '@platform/clock-shared/wall';
import { lintMigration } from '@platform/db-migrations-shared/lint';
import type { MigrationEngine } from '@platform/db-migrations-shared/types';
import { openPgClient } from '@platform/sql-client-postgres-server/connect';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { applyMigrations, baselineMigrations, migrationStatus } from './apply';
import { loadMigrationDirectory } from './read-dir';
import { createAndWriteMigration } from './write';

type Args = {
  readonly command: string;
  readonly dir: string;
  readonly engine: MigrationEngine;
  readonly schema: string;
  readonly dryRun: boolean;
  readonly json: boolean;
  readonly db?: string;
  readonly url?: string;
  readonly name?: string;
  readonly sql?: string;
  readonly upTo?: string;
  readonly description?: string;
};

const HELP = `db-migrations — versioned, lint-gated SQL migrations (TypeScript)

Usage:
  db-migrations new      --dir <dir> --engine postgres|sqlite --name <snake_case> --sql '<statement>' [--description <text>]
  db-migrations lint     --dir <dir> --engine postgres|sqlite
  db-migrations plan     --dir <dir> --engine postgres|sqlite (--db <sqlite-path> | --url <postgres-url>) [--schema public] [--json]
  db-migrations status   --dir <dir> (--db <sqlite-path> | --url <postgres-url>) [--schema public] [--json]
  db-migrations apply    --dir <dir> --engine postgres|sqlite (--db <sqlite-path> | --url <postgres-url>) [--schema public] [--dry-run] [--json]
  db-migrations baseline --dir <dir> --up-to <version> (--db <sqlite-path> | --url <postgres-url>) [--schema public]
`;

function parseFlags(rest: readonly string[]): {
  values: Map<string, string>;
  flags: Set<string>;
} {
  const values = new Map<string, string>();
  const flags = new Set<string>();
  let index = 0;
  for (const arg of rest) {
    if (arg === '--dry-run' || arg === '--json') {
      flags.add(arg);
    } else if (arg.startsWith('--')) {
      const value = rest[index + 1];
      if (value === undefined)
        throw new Error(`db-migrations: ${arg} requires a value`);
      values.set(arg.slice(2), value);
    } else {
      throw new Error(`db-migrations: unexpected argument '${arg}'`);
    }
    index += 1;
  }
  return { values, flags };
}

function parseEngine(values: Map<string, string>): MigrationEngine {
  const engine = values.get('engine') ?? 'sqlite';
  if (engine !== 'postgres' && engine !== 'sqlite') {
    throw new Error(
      `db-migrations: --engine must be postgres or sqlite, got '${engine}'`
    );
  }
  return engine;
}

function parseArgs(argv: readonly string[]): Args {
  const command = argv[0] ?? '';
  const { values, flags } = parseFlags(argv.slice(1));
  const dir = values.get('dir');
  if (dir === undefined || dir === '')
    throw new Error('db-migrations: --dir is required');
  const db = values.get('db');
  const url = values.get('url');
  const name = values.get('name');
  const sqlText = values.get('sql');
  const upTo = values.get('up-to');
  const description = values.get('description');
  return {
    command,
    dir,
    engine: parseEngine(values),
    schema: values.get('schema') ?? 'public',
    dryRun: flags.has('--dry-run'),
    json: flags.has('--json'),
    ...(db !== undefined ? { db } : {}),
    ...(url !== undefined ? { url } : {}),
    ...(name !== undefined ? { name } : {}),
    ...(sqlText !== undefined ? { sql: sqlText } : {}),
    ...(upTo !== undefined ? { upTo } : {}),
    ...(description !== undefined ? { description } : {}),
  };
}

async function openClient(
  args: Args
): Promise<{ client: SqlClient; close: () => Promise<void> }> {
  if (args.engine === 'sqlite') {
    const client = SqlClientImplBunSqlite.open(args.db ?? ':memory:');
    return { client, close: () => client.disconnect() };
  }
  if (args.url === undefined || args.url === '')
    throw new Error('db-migrations: postgres requires --url');
  const { sqlClient } = await openPgClient({
    connectionString: args.url,
    dbScope: createPostgresDbScope(args.schema),
  });
  return { client: sqlClient, close: () => sqlClient.disconnect() };
}

async function withClient<T>(
  args: Args,
  fn: (client: SqlClient) => Promise<T>
): Promise<T> {
  const { client, close } = await openClient(args);
  try {
    return await fn(client);
  } finally {
    await close();
  }
}

function print(args: Args, payload: unknown, human: string): void {
  if (args.json) {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  } else {
    process.stdout.write(`${human}\n`);
  }
}

function runNew(args: Args): void {
  if (args.name === undefined)
    throw new Error('db-migrations new: --name is required');
  if (args.sql === undefined || args.sql === '')
    throw new Error('db-migrations new: --sql is required');
  const migration = createAndWriteMigration(args.dir, {
    name: args.name,
    engine: args.engine,
    statements: [args.sql],
    now: () => wallClock.now(),
    ...(args.description !== undefined
      ? { description: args.description }
      : {}),
  });
  print(args, migration, `created ${migration.filename}`);
}

function runLint(args: Args): void {
  const { migrations } = loadMigrationDirectory(args.dir);
  const diagnostics = migrations.flatMap((m) =>
    lintMigration(m, { engine: args.engine })
  );
  const errors = diagnostics.filter((d) => d.severity === 'error');
  print(
    args,
    { diagnostics, errors: errors.length },
    diagnostics.length === 0
      ? `lint clean: ${String(migrations.length)} migration(s)`
      : diagnostics
          .map(
            (d) => `${d.migration ?? ''} ${d.severity} ${d.code}: ${d.message}`
          )
          .join('\n')
  );
  if (errors.length > 0) process.exitCode = 1;
}

async function runPlan(args: Args): Promise<void> {
  const result = await withClient(args, (client) =>
    applyMigrations(client, args.dir, {
      engine: args.engine,
      now: () => wallClock.now(),
      dryRun: true,
    })
  );
  print(
    args,
    result,
    result.pending.length === 0
      ? 'no pending migrations'
      : `pending: ${result.pending.map((m) => m.filename).join(', ')}`
  );
}

async function runStatus(args: Args): Promise<void> {
  const status = await withClient(args, (client) =>
    migrationStatus(client, args.dir)
  );
  print(
    args,
    status,
    status.entries.map((e) => `${e.state} ${e.version} ${e.name}`).join('\n') ||
      'no migrations'
  );
  if (status.problems.length > 0) process.exitCode = 1;
}

async function runApply(args: Args): Promise<void> {
  const result = await withClient(args, (client) =>
    applyMigrations(client, args.dir, {
      engine: args.engine,
      now: () => wallClock.now(),
      dryRun: args.dryRun,
    })
  );
  print(
    args,
    result,
    result.dryRun
      ? 'dry run: no changes applied'
      : `applied ${String(result.applied.length)} migration(s): ${result.applied.join(', ')}`
  );
}

async function runBaseline(args: Args): Promise<void> {
  const upTo = args.upTo;
  if (upTo === undefined)
    throw new Error('db-migrations baseline: --up-to is required');
  const done = await withClient(args, (client) =>
    baselineMigrations(client, args.dir, upTo, {
      engine: args.engine,
      now: () => wallClock.now(),
    })
  );
  print(
    args,
    { baselined: done },
    `baselined ${String(done.length)} migration(s) up to ${upTo}`
  );
}

const HANDLERS: Readonly<Record<string, (args: Args) => Promise<void> | void>> =
  {
    new: runNew,
    lint: runLint,
    plan: runPlan,
    status: runStatus,
    apply: runApply,
    baseline: runBaseline,
  };

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const handler = HANDLERS[args.command];
  if (handler === undefined) {
    process.stdout.write(HELP);
    if (args.command !== '' && args.command !== 'help') process.exitCode = 1;
    return;
  }
  await handler(args);
}

await main();
