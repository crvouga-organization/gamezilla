import {
  backfillColumnReferences,
  resolveBackfill,
} from '@platform/db-schema-shared/backfill-expression';
import type { ServerOperation } from '@platform/db-schema-shared/operations';
import {
  normalizePgPhysical,
  PG_TYPE_SQL,
} from '@platform/db-schema-shared/type-map';
import type {
  ReadonlyDeclaredSchema,
  Schema,
} from '@platform/db-schema-shared/types';
import sql, { ident, raw } from '@platform/sql-shared/sql';

function assertLiveSources(declared: ReadonlyDeclaredSchema) {
  for (const [table, columns] of Object.entries(declared.tables)) {
    for (const [name, column] of Object.entries(columns)) {
      const expression = resolveBackfill(column);
      if (!expression) continue;
      for (const source of backfillColumnReferences(expression)) {
        if (declared.retiredColumns.has(table + '.' + source))
          throw new Error(
            table +
              '.' +
              name +
              ' requires a live source during expansion: ' +
              source
          );
      }
    }
  }
}

export function atSchemaRelease(schema: Schema, release: number): Schema {
  if (!Number.isSafeInteger(release) || release < 1)
    throw new Error('Expected a positive schema release');
  assertLiveSources(schema._declared);
  return Object.freeze({
    snapshot: schema.snapshot,
    _declared: Object.freeze({ ...schema._declared, release }),
  });
}

function expansionTag(
  location: { table: string; column: string; physical: string },
  release: number,
  source?: string
) {
  return `db-schema:expand:${location.table}:${location.column}:${normalizePgPhysical(location.physical)}:${String(release)}:${source ?? ''}`;
}

function expansionComment(
  op: Pick<
    Extract<ServerOperation, { kind: 'add_column' }>,
    'table' | 'column' | 'type' | 'physicalPostgres'
  >,
  release: number,
  source?: string
) {
  const tag = expansionTag(
    {
      table: op.table,
      column: op.column,
      physical: op.physicalPostgres ?? PG_TYPE_SQL[op.type],
    },
    release,
    source
  );
  if (!/^[a-z_0-9: -]+$/.test(tag)) throw new Error('Invalid expansion marker');
  return sql`COMMENT ON COLUMN ${ident(op.table)}.${ident(op.column)} IS ${raw("'" + tag + "'")}`;
}

export function expansionMetadata(row: {
  table_name: string;
  column_name: string;
  udt_name: string;
  expansion_tag?: string | null;
}) {
  const tag = row.expansion_tag;
  if (!tag) return {};
  const parts = tag.split(':');
  const release = Number(parts[5]);
  const source = parts[6];
  if (source && !/^[a-z][a-z0-9_]*$/.test(source)) return {};
  if (
    !Number.isSafeInteger(release) ||
    release < 1 ||
    tag !==
      expansionTag(
        {
          table: row.table_name,
          column: row.column_name,
          physical: row.udt_name,
        },
        release,
        source
      )
  )
    return {};
  return { addedInRelease: release, ...(source ? { copySource: source } : {}) };
}

export function expansionComments(
  operations: readonly ServerOperation[],
  declared: ReadonlyDeclaredSchema
) {
  const release = declared.release;
  if (release === undefined) return [];
  const comments = [];
  for (const op of operations) {
    if (op.kind === 'add_column') {
      const source = declared.tables[op.table]?.[op.column]?.onlineFrom;
      comments.push(expansionComment(op, release, source));
      continue;
    }
    if (op.kind !== 'create_table') continue;
    for (const col of op.columns) {
      const source = declared.tables[op.table]?.[col.name]?.onlineFrom;
      if (source)
        comments.push(
          expansionComment(
            { ...col, table: op.table, column: col.name },
            release,
            source
          )
        );
    }
  }
  return comments;
}
