#!/usr/bin/env bun
// @io-wall-ok filesystem environment platform
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { ENV_FILES } from '@libs/infra-shared-ts/envs';
import { command } from '@pkgs/os-server-ts/setup-command';
import { escape, field, SetupError } from '@pkgs/os-server-ts/tool-form';
import type {
  EnvBundle,
  PgVars,
  SecretsEnvName,
  WiredS3,
} from './inspect-sql.ts';
import {
  envIdent,
  INSPECT_ENV_PREFIX,
  loadEnvs,
  parseDatabaseUrl,
  pgChildEnv,
  renderInitSql,
  s3ChildEnv,
  wireS3,
} from './inspect-sql.ts';
import { writeLine } from './stdout-line';

const SECRET_KEY_RE = /secret|password|token|key/i;

function printDryRun(sql: string, envNames: readonly string[]): void {
  writeLine('-- init.sql');
  writeLine(sql);
  writeLine('-- env var names passed to duckdb (values redacted)');
  for (const name of envNames) {
    const note = SECRET_KEY_RE.test(name) ? ' (secret)' : '';
    writeLine(`  ${name}${note}`);
  }
}

function buildChildEnv(input: {
  readonly s3Stores: readonly WiredS3[];
  readonly postgresEnvs: readonly {
    readonly envName: SecretsEnvName;
    readonly vars: PgVars;
  }[];
}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const wired of input.s3Stores) {
    Object.assign(env, s3ChildEnv(wired));
  }
  for (const pg of input.postgresEnvs) {
    Object.assign(env, pgChildEnv(pg.envName, pg.vars));
  }
  return env;
}

function collectEnvNames(childEnv: NodeJS.ProcessEnv): readonly string[] {
  const names: string[] = [];
  for (const key of Object.keys(childEnv)) {
    if (key.startsWith(INSPECT_ENV_PREFIX)) names.push(key);
  }
  return names.sort();
}

function planResources(bundles: readonly EnvBundle[]): {
  readonly s3Stores: readonly WiredS3[];
  readonly postgresEnvs: readonly {
    readonly envName: SecretsEnvName;
    readonly vars: PgVars;
  }[];
} {
  const s3Stores: WiredS3[] = [];
  for (const bundle of bundles) {
    if (bundle.s3 !== null) s3Stores.push(wireS3(bundle.envName, bundle.s3));
  }
  const postgresEnvs: {
    readonly envName: SecretsEnvName;
    readonly vars: PgVars;
  }[] = [];
  for (const bundle of bundles) {
    if (bundle.databaseUrl === undefined) continue;
    postgresEnvs.push({
      envName: bundle.envName,
      vars: parseDatabaseUrl(bundle.databaseUrl),
    });
  }
  return { s3Stores, postgresEnvs };
}

function printAttachSummary(input: {
  readonly s3Stores: readonly WiredS3[];
  readonly postgresEnvs: readonly { readonly envName: SecretsEnvName }[];
}): void {
  for (const pg of input.postgresEnvs) {
    writeLine(`Postgres: pg_${envIdent(pg.envName)} (READ_ONLY)`);
  }
  if (input.postgresEnvs.length === 0) {
    writeLine('Postgres: none (no DATABASE_URL in any env)');
  }
  for (const s3 of input.s3Stores) {
    const ident = envIdent(s3.envName);
    writeLine(
      `S3: s3_${ident} bucket=${s3.s3.bucket ?? '<none>'} — FROM s3_${ident}_objects();`
    );
  }
  if (input.s3Stores.length === 0) {
    writeLine('S3: none (missing S3 credentials in every env)');
  }
}

function resources() {
  const active = process.env['SECRETS_ENV']?.trim();
  const names = active ? [active] : Object.keys(ENV_FILES);
  const plan = planResources(loadEnvs(names, process.env));
  const init = renderInitSql({
    postgresEnvs: plan.postgresEnvs.map((p) => p.envName),
    s3Stores: plan.s3Stores,
  });
  return { plan, init };
}

function reports() {
  return resources().init.queries.filter((q) =>
    /^(pg_.*_(schemas_tables_sizes|top10_largest)|s3_.*_prefix_bytes)$/.test(
      q.name
    )
  );
}

export async function inspectReport(name: string, db = ':memory:') {
  const query = reports().find((q) => q.name === name);
  if (!query)
    throw new SetupError(
      'Select an available report. Check the host database and S3 configuration.'
    );
  const { plan, init } = resources();
  if (db !== ':memory:') mkdirSync(dirname(resolve(db)), { recursive: true });
  return command(
    [
      'duckdb',
      '-batch',
      '-bail',
      '-csv',
      '-init',
      process.platform === 'win32' ? 'NUL' : '/dev/null',
      db === ':memory:' ? db : resolve(db),
    ],
    {
      env: Object.fromEntries(
        Object.entries(buildChildEnv(plan)).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string'
        )
      ),
      input: init.sql + '\n' + query.sql + ';\n',
      failure:
        'Check DuckDB, extension access and read permissions for the selected source.',
    }
  );
}

export function inspectionTool() {
  return {
    agent: {
      inputs: { report: reports().map((r) => r.name) },
      required: ['report'],
      notes: 'Available reports depend on host storage credentials.',
    } as const,
    title: 'Inspect storage',
    view() {
      const rows = reports();
      if (!rows.length)
        return '<p>No connections available. Configure DATABASE_URL or S3 credentials on the host.</p>';
      return (
        '<label>Read-only report<select name="report">' +
        rows
          .map(
            (q) =>
              '<option value="' +
              escape(q.name) +
              '">' +
              escape(q.description) +
              '</option>'
          )
          .join('') +
        '</select></label><button>Run report</button>'
      );
    },
    async submit(data: FormData) {
      const report = await inspectReport(field(data, 'report'));
      return {
        done: true,
        data: report,
        html: '<pre>' + escape(report) + '</pre>',
      };
    },
  };
}
if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      'dry-run': { type: 'boolean' },
      headless: { type: 'boolean' },
      db: { type: 'string' },
      report: { type: 'string' },
    },
  });
  if (values['dry-run']) {
    const { plan, init } = resources();
    printDryRun(init.sql, collectEnvNames(buildChildEnv(plan)));
    printAttachSummary(plan);
  } else if (values.report)
    writeLine(await inspectReport(values.report, values.db));
  else writeLine(JSON.stringify(reports().map((q) => q.name)));
}
