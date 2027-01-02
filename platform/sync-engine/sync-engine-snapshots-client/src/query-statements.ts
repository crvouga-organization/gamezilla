import { bookmarkSamples } from '@platform/sync-engine-shared/bookmark';
import {
  canonicalJson,
  sha256Hex,
} from '@platform/sync-engine-shared/canonical';
import {
  resolveQueryStubParams,
  STUB_QUERY_ENV,
} from '@platform/sync-engine-shared/define-query';
import type {
  QueryContract,
  QueryCtx,
  QueryDef,
  QueryRegistry,
} from '@platform/sync-engine-shared/queries-types';
import { isResultQuery } from '@platform/sync-engine-shared/queries-types';

type Description = {
  readonly statements: readonly string[];
  readonly runs: readonly (readonly string[])[];
  readonly isPermissionKnown: boolean;
  code?: string;
};

const described = new WeakMap<QueryContract, Description>();

async function permissionIsKnown(
  query: QueryDef<unknown>,
  ctx: QueryCtx,
  params: unknown
): Promise<boolean> {
  try {
    await query.authorize?.(ctx, params);
    return true;
  } catch {
    return false;
  }
}

async function descriptionOf(query: QueryDef<unknown>): Promise<Description> {
  const statements: string[] = [];
  const db = {
    query: async (statement: { readonly sql: string }) => {
      statements.push(statement.sql);
      return [];
    },
  };
  const ctx = { db, env: STUB_QUERY_ENV };
  try {
    const params = await resolveQueryStubParams(query);
    const runs: (readonly string[])[] = [];
    for (const held of bookmarkSamples(query)) {
      const start = statements.length;
      await query.run({ ...ctx, ...held }, params);
      runs.push(statements.slice(start));
    }
    const answering = [...statements];
    const isPermissionKnown = await permissionIsKnown(query, ctx, params);
    return { statements: answering, runs, isPermissionKnown };
  } catch {
    return { statements: [], runs: [], isPermissionKnown: false };
  }
}

export async function describeQueryStatements(
  query: QueryDef<unknown>
): Promise<void> {
  if (!described.has(query)) described.set(query, await descriptionOf(query));
}

export async function describeQueries(registry: QueryRegistry): Promise<void> {
  await Promise.all(
    Object.values(registry).map((query) =>
      isResultQuery(query) ? undefined : describeQueryStatements(query)
    )
  );
}

export function queryCodeOf(query: QueryDef<unknown>): string | null {
  const known = described.get(query);
  if (known === undefined || known.statements.length === 0) return null;
  known.code ??= sha256Hex(canonicalJson([known.statements, query.limit]));
  return known.code;
}

function mentions(statement: string, table: string): boolean {
  return new RegExp(`\\b${table}\\b`).test(statement);
}

function tablesNamed(statement: string): readonly string[] {
  return [...statement.matchAll(/\b(?:from|join)\s+"?([a-z_]\w*)"?/gi)].map(
    ([, table]) => String(table).toLowerCase()
  );
}

export function standsAlone(query: QueryDef<unknown>): boolean {
  const known = described.get(query);
  if (known?.isPermissionKnown !== true || known.runs.length === 0)
    return false;
  if (query.hydrates.length !== 1) return false;
  return known.runs.every((run) => {
    const [statement, ...others] = run;
    if (statement === undefined || others.length > 0) return false;
    if (/\blimit\b/i.test(statement)) return false;
    const tables = new Set(tablesNamed(statement));
    return (
      tables.size === 1 && query.hydrates.every((table) => tables.has(table))
    );
  });
}

export function mayRead(
  query: QueryContract,
  tables: ReadonlySet<string>,
  sources: readonly string[] | null
): boolean {
  if (isResultQuery(query)) {
    const known = sources ?? query.sources;
    return known.length === 0 || known.some((table) => tables.has(table));
  }
  if (query.hydrates.some((table) => tables.has(table))) return true;
  const known = described.get(query);
  if (known === undefined || known.statements.length === 0) return true;
  if (!known.isPermissionKnown) return true;
  return [...tables].some((table) =>
    known.statements.some((statement) => mentions(statement, table))
  );
}
