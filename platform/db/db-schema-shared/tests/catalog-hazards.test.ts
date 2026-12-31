import { describe, expect, test } from 'bun:test';
import { catalogHazardTables } from '@platform/db-schema-shared/catalog-hazards';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { indexFingerprintName } from '@platform/db-schema-shared/index-fingerprint';
import { planClient } from '@platform/db-schema-shared/plan-client';
import { planServer } from '@platform/db-schema-shared/plan-server';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import type {
  CatalogHazard,
  CatalogHazardKind,
  IntrospectedCatalog,
  IntrospectedColumn,
  IntrospectedIndex,
} from '@platform/db-schema-shared/types';

const DECLARED = registerTables([
  defineTable({
    domain: 'notes',
    name: 'notes',
    columns: { body: 'text', title: 'text' },
    indexes: ['body'],
    partialIndexes: [{ columns: ['title'], whereNull: ['deleted_at'] }],
  }),
])._declared;

const BODY_INDEX = indexFingerprintName('notes', ['body'], false);
const LIVE_TITLE_INDEX = indexFingerprintName('notes', ['title'], false, [
  'deleted_at',
]);

const RECONCILED: readonly IntrospectedIndex[] = [
  { name: BODY_INDEX, table: 'notes', columns: ['body'] },
  {
    name: LIVE_TITLE_INDEX,
    table: 'notes',
    columns: ['title'],
    partial: true,
  },
];

type Engine = 'postgres' | 'sqlite';

function column(engine: Engine, name: string): IntrospectedColumn {
  const stamp = name.endsWith('_at');
  const physical =
    engine === 'sqlite' ? 'TEXT' : stamp ? 'timestamptz' : 'text';
  return {
    name,
    type: engine === 'sqlite' ? 'TEXT' : stamp ? 'timestamp' : 'text',
    physical,
    nullable: name !== 'id',
    isPrimaryKey: name === 'id',
  };
}

const NAMES = ['id', 'created_at', 'updated_at', 'deleted_at', 'body', 'title'];

function current(
  engine: Engine,
  change: {
    readonly hazards?: readonly CatalogHazard[];
    readonly indexes?: readonly IntrospectedIndex[];
    readonly columns?: readonly IntrospectedColumn[];
  } = {}
): IntrospectedCatalog {
  return {
    tables: new Map([
      [
        'notes',
        {
          name: 'notes',
          columns: [
            ...NAMES.map((name) => column(engine, name)),
            ...(change.columns ?? []),
          ],
          ...(change.hazards === undefined ? {} : { hazards: change.hazards }),
        },
      ],
    ]),
    indexes: change.indexes ?? RECONCILED,
    allTableNames: new Set(['notes']),
  };
}

function refusal(engine: Engine, catalog: IntrospectedCatalog): string {
  const plan =
    engine === 'sqlite'
      ? planClient(DECLARED, catalog)
      : planServer(DECLARED, catalog);
  if (plan.ok)
    return `accepted with ${String(plan.operations.length)} operations`;
  return plan.drift.map((d) => `${d.path}: ${d.message}`).join('\n');
}

const KINDS: readonly CatalogHazardKind[] = [
  'not_strict',
  'trigger',
  'check',
  'foreign_key',
  'default',
  'generated',
  'collation',
  'conflict_clause',
  'exclusion',
  'identity',
  'row_security',
  'rule',
];

function withIndex(engine: Engine, index: IntrospectedIndex): string {
  return refusal(
    engine,
    current(engine, {
      indexes: [...RECONCILED.filter((ix) => ix.name !== index.name), index],
    })
  );
}

function registerHazardKindTests(engine: Engine): void {
  test('a reconciled catalog with nothing foreign needs no operation', () => {
    expect(refusal(engine, current(engine))).toBe('accepted with 0 operations');
  });

  for (const kind of KINDS) {
    test(`${kind} on a declared table`, () => {
      const named = refusal(
        engine,
        current(engine, { hazards: [{ kind, name: 'thing' }] })
      );
      expect(named).toStartWith('notes.thing: ');
      expect(named).toContain('reconcile never creates this');
      expect(
        refusal(engine, current(engine, { hazards: [{ kind }] }))
      ).toStartWith('notes: ');
    });
  }
}

const WRONG_DEFINITIONS: readonly (readonly [string, IntrospectedIndex])[] = [
  ['other columns', { name: BODY_INDEX, table: 'notes', columns: ['title'] }],
  ['another table', { name: BODY_INDEX, table: 'drafts', columns: ['body'] }],
  [
    'a predicate it should not have',
    { name: BODY_INDEX, table: 'notes', columns: ['body'], partial: true },
  ],
  [
    'no predicate where one is declared',
    { name: LIVE_TITLE_INDEX, table: 'notes', columns: ['title'] },
  ],
];

function registerIndexNameTests(engine: Engine): void {
  test('a plain index name that enforces uniqueness', () => {
    expect(
      withIndex(engine, {
        name: BODY_INDEX,
        table: 'notes',
        columns: ['body'],
        unique: true,
      })
    ).toContain('carries a plain index name but enforces uniqueness');
  });

  test('a unique index under the plain name of an index this build does not declare', () => {
    const other = indexFingerprintName('notes', ['id'], false);
    expect(
      withIndex(engine, {
        name: other,
        table: 'notes',
        columns: ['id'],
        unique: true,
      })
    ).toContain(`notes.${other}: index carries a plain index name`);
  });

  for (const [what, index] of WRONG_DEFINITIONS) {
    test(`an index under a declared name with ${what}`, () => {
      expect(withIndex(engine, index)).toContain(
        'does not have the definition its name stands for'
      );
    });
  }

  test('the plain index of another build is left alone', () => {
    expect(
      withIndex(engine, {
        name: indexFingerprintName('notes', ['body', 'title'], false),
        table: 'notes',
        columns: ['body', 'title'],
      })
    ).toBe('accepted with 0 operations');
  });
}

for (const engine of ['postgres', 'sqlite'] as const) {
  describe(`the ${engine} planner refuses what reconcile never creates`, () => {
    registerHazardKindTests(engine);
    registerIndexNameTests(engine);
  });
}

describe('a required column this build never writes', () => {
  const required: IntrospectedColumn = {
    ...column('sqlite', 'required'),
    nullable: false,
  };

  test('sqlite refuses it instead of preserving a column every insert would trip over', () => {
    expect(refusal('sqlite', current('sqlite', { columns: [required] }))).toBe(
      'notes.required: column is NOT NULL but this build never writes it, so every insert would fail — reconcile only creates nullable columns and cannot relax this one in place'
    );
  });

  test('sqlite still preserves a nullable column a newer build added', () => {
    expect(
      refusal(
        'sqlite',
        current('sqlite', { columns: [column('sqlite', 'newer')] })
      )
    ).toBe('accepted with 0 operations');
  });
});

describe('the tables a client may rebuild because of a foreign shape', () => {
  test('a declared table with a foreign shape is named, a clean one is not', () => {
    expect(catalogHazardTables(DECLARED, current('sqlite'))).toEqual([]);
    expect(
      catalogHazardTables(
        DECLARED,
        current('sqlite', { hazards: [{ kind: 'trigger', name: 'audit' }] })
      )
    ).toEqual(['notes']);
  });
});
