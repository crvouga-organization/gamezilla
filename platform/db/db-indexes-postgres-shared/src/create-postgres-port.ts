import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import { sortByName } from '@pkgs/db-indexes-root-shared-ts/compare';
import type { Config } from '@pkgs/db-indexes-root-shared-ts/config';
import { DEFAULT_CONFIG } from '@pkgs/db-indexes-root-shared-ts/config';
import {
  isOwnedName,
  ownedIndexName,
} from '@pkgs/db-indexes-root-shared-ts/naming';
import { parseWithNodeSqlParser } from '@pkgs/db-indexes-root-shared-ts/parse-node-sql';
import type {
  ActionResult,
  Candidate,
  DbPort,
  Eval,
  IndexInfo,
  ParsedStatement,
  PlanAction,
  Stmt,
  TableInfo,
} from '@pkgs/db-indexes-root-shared-ts/types';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import type { PostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import {
  createPostgresDbScope,
  quotePgIdent,
} from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import { unsafe } from '@pkgs/sql-root-shared-ts/sql';
import { IndexTimeoutResetError, withIndexTimeout } from './index-timeout';
import { readIndexUsage, repairBlockReason } from './index-usage';
import { readOwnedMeta, writeOwnedMeta } from './owned-meta';
import { createLeaseStore } from './reconcile-lease';
import {
  isConcurrentlyUnsupportedError,
  renderCreateIndexSql,
  renderDropIndexSql,
} from './render-ddl';

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function readPlanTotalCost(root: unknown): number | undefined {
  if (root == null) throw new TypeError('EXPLAIN plan root is missing');
  if (typeof root !== 'object' || !('Plan' in root)) return undefined;
  const plan = root.Plan;
  if (typeof plan !== 'object' || plan === null || !('Total Cost' in plan)) {
    return undefined;
  }
  const cost = plan['Total Cost'];
  return typeof cost === 'number' ? cost : undefined;
}

function extractTotalCost(rows: readonly Record<string, unknown>[]): number {
  if (rows.length !== 1) throw new Error('EXPLAIN needs exactly one result');
  const plan = present(rows[0], 'rows[0]')['QUERY PLAN'];
  const json: unknown = typeof plan === 'string' ? JSON.parse(plan) : plan;
  if (!Array.isArray(json) || json.length !== 1)
    throw new Error('EXPLAIN needs exactly one plan');
  const cost = readPlanTotalCost(json[0]);
  if (cost === undefined || !Number.isFinite(cost) || cost <= 0)
    throw new Error('invalid EXPLAIN cost');
  return cost;
}

function hypopgFn(
  schema: string,
  fn: 'hypopg_create_index' | 'hypopg_reset'
): string {
  return `${quotePgIdent(schema)}.${fn}`;
}

async function findHypopgSchema(client: SqlClient): Promise<string | null> {
  const rows = await client.query(
    unsafe<{ nspname: string }>(`
      SELECT n.nspname
      FROM pg_extension e
      JOIN pg_namespace n ON n.oid = e.extnamespace
      WHERE e.extname = 'hypopg'
    `)
  );
  const first = rows[0];
  return first !== undefined && first.nspname.length > 0 ? first.nspname : null;
}

async function resolveHypopgSchema(client: SqlClient): Promise<string | null> {
  try {
    let schema = await findHypopgSchema(client);
    if (schema === null) {
      const available = await client.query(
        unsafe<{ default_version: string | null }>(
          `SELECT default_version FROM pg_available_extensions WHERE name = 'hypopg'`
        )
      );
      if (available.length === 0) return null;
      await client.run(unsafe('CREATE EXTENSION IF NOT EXISTS hypopg'));
      schema = await findHypopgSchema(client);
      if (schema === null) return null;
    }
    await client.run(unsafe(`SELECT ${hypopgFn(schema, 'hypopg_reset')}()`));
    return schema;
  } catch {
    return null;
  }
}

async function resetHypopg(
  client: SqlClient,
  hypopgSchema: string
): Promise<void> {
  try {
    await client.run(
      unsafe(`SELECT ${hypopgFn(hypopgSchema, 'hypopg_reset')}()`)
    );
  } catch (err) {
    throw new Error(`hypopg_reset failed: ${errorMessage(err)}`);
  }
}

function extractParenGroup(
  text: string,
  fromIndex: number
): { readonly content: string; readonly end: number } | null {
  const open = text.indexOf('(', fromIndex);
  if (open < 0) return null;
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0) {
        return { content: text.slice(open + 1, i), end: i };
      }
    }
  }
  return null;
}

function cleanColName(raw: string): string {
  const stripped = raw.trim().replace(/"/g, '').split(' ')[0];
  return present(stripped, 'stripped column name');
}

function stripOuterParens(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith('(') || !trimmed.endsWith(')')) return trimmed;
  const grp = extractParenGroup(trimmed, 0);
  if (grp !== null && grp.end === trimmed.length - 1) {
    return grp.content.trim();
  }
  return trimmed;
}

function parseColumnArray(
  value: readonly string[] | string | null | undefined
): string[] {
  const items: unknown = typeof value === 'string' ? JSON.parse(value) : value;
  return Array.isArray(items)
    ? items
        .filter((item): item is string => typeof item === 'string')
        .map(cleanColName)
        .filter(Boolean)
    : [];
}

const INTROSPECT_INDEXES_SQL = `
  SELECT
    i.relname AS indexname,
    t.relname AS tablename,
    pg_get_expr(ix.indpred, ix.indrelid) AS predicate,
    COALESCE(
      jsonb_agg(
        CASE
          WHEN k.attnum > 0 THEN a.attname
          ELSE pg_get_indexdef(ix.indexrelid, k.ord::int, true)
        END ORDER BY k.ord
      ) FILTER (WHERE k.ord <= ix.indnkeyatts),
      '[]'::jsonb
    ) AS key_columns,
    COALESCE(
      jsonb_agg(
        CASE
          WHEN k.attnum > 0 THEN a.attname
          ELSE pg_get_indexdef(ix.indexrelid, k.ord::int, true)
        END ORDER BY k.ord
      ) FILTER (WHERE k.ord > ix.indnkeyatts),
      '[]'::jsonb
    ) AS include_columns,
    ix.indisunique,
    ix.indisprimary,
    ix.indisvalid,
    am.amname AS method
  FROM pg_index ix
  JOIN pg_class i ON i.oid = ix.indexrelid
  JOIN pg_am am ON am.oid = i.relam
  JOIN pg_class t ON t.oid = ix.indrelid
  JOIN pg_namespace n ON n.oid = t.relnamespace
  CROSS JOIN LATERAL unnest(ix.indkey) WITH ORDINALITY AS k(attnum, ord)
  LEFT JOIN pg_attribute a ON a.attrelid = ix.indrelid AND a.attnum = k.attnum
  WHERE n.nspname = current_schema()
    AND t.relkind = 'r'
  GROUP BY ix.indexrelid, i.relname, t.relname, ix.indisunique, ix.indisprimary, ix.indisvalid, ix.indpred, ix.indrelid, am.amname
  ORDER BY i.relname
`;

type IntrospectedIndexRow = {
  indexname: string;
  tablename: string;
  predicate: string | null;
  key_columns: readonly string[] | string | null;
  include_columns: readonly string[] | string | null;
  indisunique: boolean;
  indisprimary: boolean;
  indisvalid: boolean;
  method: string;
};

function keyColumns(row: IntrospectedIndexRow): string[] {
  const columns = parseColumnArray(row.key_columns);
  return row.method === 'btree'
    ? columns
    : columns.map((column) => `${row.method}:${column}`);
}

async function introspectIndexes(client: SqlClient): Promise<IndexInfo[]> {
  const rows = await client.query(
    unsafe<IntrospectedIndexRow>(INTROSPECT_INDEXES_SQL)
  );
  return sortByName(
    rows.map((r) => ({
      name: r.indexname,
      table: r.tablename,
      columns: keyColumns(r),
      include: parseColumnArray(r.include_columns),
      predicate: r.predicate === null ? null : stripOuterParens(r.predicate),
      isUnique: r.indisunique,
      isPrimary: r.indisprimary,
      isValid: r.indisvalid,
      isOwned: isOwnedName(r.indexname),
    }))
  );
}

async function introspectTables(client: SqlClient): Promise<TableInfo[]> {
  const rows = await client.query(
    unsafe<{ relname: string; n_live_tup: number }>(`
      SELECT c.relname, COALESCE(s.n_live_tup, 0)::bigint AS n_live_tup
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      LEFT JOIN pg_stat_user_tables s ON s.relid = c.oid
      WHERE n.nspname = current_schema() AND c.relkind = 'r'
      ORDER BY c.relname
    `)
  );
  return sortByName(
    rows.map((r) => ({
      name: r.relname,
      estimatedRows: Number(r.n_live_tup),
    }))
  );
}

function lowConfidenceEval(cand: Candidate): Eval {
  return {
    candidateName: cand.name,
    improvement: 1,
    baselineCost: 1,
    withIndexCost: 1,
    lowConfidence: true,
  };
}

function matchStatementForCandidate(
  cand: Candidate,
  stmts: readonly Stmt[]
): Stmt | undefined {
  return (
    stmts.find(
      (s) =>
        s.queryName === cand.sourceQuery &&
        s.index === cand.sourceStatementIndex
    ) ??
    stmts.find((s) => s.queryName === cand.sourceQuery) ??
    stmts.find((s) => (s.text ?? s.sql).includes(cand.definition.table)) ??
    stmts[0]
  );
}

async function evaluateOne(
  client: SqlClient,
  hypopgSchema: string,
  cand: Candidate,
  stmts: readonly Stmt[]
): Promise<Eval> {
  const matched = matchStatementForCandidate(cand, stmts);
  const explainSql =
    matched?.text ??
    matched?.sql ??
    `SELECT 1 FROM "${cand.definition.table}" WHERE false`;
  let createdHypo = false;
  let baselineCost: number;
  let withCost: number;
  try {
    const baselineRows = await client.query(
      unsafe<{ ['QUERY PLAN']: unknown }>(`EXPLAIN (FORMAT JSON) ${explainSql}`)
    );
    const hypoDdl = renderCreateIndexSql(
      cand.definition,
      cand.name,
      false
    ).replace(/'/g, "''");
    await client.run(
      unsafe(
        `SELECT ${hypopgFn(hypopgSchema, 'hypopg_create_index')}('${hypoDdl}')`
      )
    );
    createdHypo = true;
    const withRows = await client.query(
      unsafe<{ ['QUERY PLAN']: unknown }>(`EXPLAIN (FORMAT JSON) ${explainSql}`)
    );
    await client.run(
      unsafe(`SELECT ${hypopgFn(hypopgSchema, 'hypopg_reset')}()`)
    );
    createdHypo = false;
    baselineCost = extractTotalCost(baselineRows);
    withCost = extractTotalCost(withRows);
  } catch {
    if (createdHypo) {
      await resetHypopg(client, hypopgSchema);
    }
    return lowConfidenceEval(cand);
  }
  assert.positive(withCost, 'EXPLAIN hypothetical index cost must be positive');
  const improvement = baselineCost / withCost;
  if (!Number.isFinite(improvement)) return lowConfidenceEval(cand);
  return {
    candidateName: cand.name,
    improvement,
    baselineCost,
    withIndexCost: withCost,
    lowConfidence: false,
  };
}

async function evaluateCandidates(
  client: SqlClient,
  ensureHypopg: () => Promise<string | null>,
  stmts: readonly Stmt[],
  cands: readonly Candidate[]
): Promise<Eval[]> {
  if (cands.length === 0) return [];
  const hypopgSchema = await ensureHypopg();
  const out: Eval[] = [];
  if (hypopgSchema === null) {
    for (let i = 0; i < cands.length; i++) {
      out.push(lowConfidenceEval(present(cands[i], 'cands[i]')));
    }
    return out;
  }
  for (let i = 0; i < cands.length; i++) {
    out.push(
      await evaluateOne(
        client,
        hypopgSchema,
        present(cands[i], 'cands[i]'),
        stmts
      )
    );
  }
  return out;
}

async function runCreateOrDrop(
  client: SqlClient,
  action: PlanAction
): Promise<void> {
  switch (action.kind) {
    case 'create': {
      const def = present(action.definition, 'action.definition');
      const name = ownedIndexName(def);
      assert.ok(name === action.name, 'name matches definition');
      await client.run(unsafe(renderCreateIndexSql(def, name, true)));
      return;
    }
    case 'drop':
    case 'repair_invalid': {
      await client.run(unsafe(renderDropIndexSql(action.name, true)));
      return;
    }
    case 'deprecate':
    case 'clear_deprecation':
      return;
  }
}

async function executeAction(
  client: SqlClient,
  clock: Clock,
  action: PlanAction,
  deadline: number
): Promise<ActionResult> {
  assert.ok(isOwnedName(action.name), 'execute: owned name only');
  assert.ok(
    !(action.kind === 'create' && action.definition == null),
    'create needs definition'
  );
  try {
    if (action.kind === 'repair_invalid') {
      if (!(deadline > clock.now()))
        return {
          status: 'deferred',
          reason: 'index timeout: deadline expired',
        };
      const reason = await repairBlockReason(client, action.name, action.table);
      if (reason !== null) return { status: 'deferred', reason };
    }
    await withIndexTimeout(client, clock, deadline, () =>
      runCreateOrDrop(client, action)
    );
    return { status: 'ok' };
  } catch (err) {
    const msg = errorMessage(err);
    if (err instanceof IndexTimeoutResetError)
      return { status: 'crashed', reason: msg };
    if (isConcurrentlyUnsupportedError(err)) {
      return {
        status: 'failed',
        reason: `concurrent index operation failed: ${msg}`,
      };
    }
    if (
      /^(?:index timeout:|lock_timeout$)|canceling statement|statement timeout|lock timeout/i.test(
        msg
      )
    ) {
      return { status: 'deferred', reason: msg };
    }
    return { status: 'failed', reason: msg };
  }
}

export function createPostgresPort(
  client: SqlClient,
  options: {
    readonly clock: Clock;
    readonly config?: Partial<Config>;
    readonly dbScope?: PostgresDbScope;
  }
): DbPort {
  assert.ok(client !== undefined, 'sql client required');
  assert.ok(options.clock !== undefined, 'clock required');
  const clock = options.clock;
  const _config = { ...DEFAULT_CONFIG, ...options.config };
  void _config;
  let hypopgSchema: Promise<string | null> | null = null;
  const lease = createLeaseStore(
    client,
    options.dbScope ?? createPostgresDbScope('public'),
    clock
  );

  function ensureHypopg(): Promise<string | null> {
    if (hypopgSchema === null) {
      hypopgSchema = resolveHypopgSchema(client);
    }
    return hypopgSchema;
  }

  return {
    parseStatement(sqlText: string): ParsedStatement {
      const pg = parseWithNodeSqlParser(sqlText, 'PostgreSQL');
      if (pg.ok) return pg;
      return parseWithNodeSqlParser(sqlText, 'Sqlite');
    },
    introspectIndexes: () => introspectIndexes(client),
    introspectTables: () => introspectTables(client),
    readIndexUsage: () => readIndexUsage(client),
    readOwnedMeta: () => readOwnedMeta(client),
    writeOwnedMeta: (m) => writeOwnedMeta(client, m),
    evaluateCandidates: (stmts, cands) =>
      evaluateCandidates(client, ensureHypopg, stmts, cands),
    execute: (action, deadline) =>
      executeAction(client, clock, action, deadline),
    holdReconcileLease: lease.hold,
    releaseReconcileLease: lease.release,
  };
}
