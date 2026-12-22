import { fingerprintSql } from '@pkgs/db-indexes-root-shared-ts/fingerprint';
import type {
  WorkloadManifest,
  WorkloadQuery,
} from '@pkgs/db-indexes-root-shared-ts/types';
import fc from 'fast-check';
import type { GenSchema } from './schema';
import { genSchema } from './schema';
import { genStatement } from './statement-ast';

export function genSmallManifest(
  schema: GenSchema
): fc.Arbitrary<WorkloadManifest> {
  return fc
    .integer({ min: 1, max: 8 })
    .chain((n) =>
      fc.array(genStatement(schema), { minLength: n, maxLength: n })
    )
    .map((stmts) => {
      const queries: WorkloadQuery[] = stmts.map((s, i) => ({
        name: `q${String(i)}`,
        hydrates: [s.ast.table],
        statements: [
          {
            index: 0,
            sql: s.sql,
            fingerprint: fingerprintSql(s.sql),
            weight: 1,
          },
        ],
      }));
      return { version: 1 as const, queries };
    });
}

export const genSchemaWithManifest: fc.Arbitrary<{
  readonly schema: GenSchema;
  readonly manifest: WorkloadManifest;
}> = genSchema.chain((schema) =>
  genSmallManifest(schema).map((manifest) => ({ schema, manifest }))
);
