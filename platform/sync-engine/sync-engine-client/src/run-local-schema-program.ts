import { assert } from '@platform/assert-shared/singleton';
import type {
  ProgramResult,
  SqlClient,
} from '@platform/sql-client-shared/interface';
import {
  clearLocalCache,
  getLocalSchemaTargetVersion,
  type LocalDomainSchema,
  migrateLocalSchema,
} from './local-schema-migrate';
import type { MergeProgramInput } from './merge-preparation';
import { transactionView } from './run-merge-program';

/** The broker owns BEGIN and COMMIT. Nested reconciliation and replay use its
 * transaction, so a failed repair leaves the previous epoch and queue intact. */
export async function runLocalSchemaProgram(
  tx: SqlClient,
  input: MergeProgramInput,
  schema: LocalDomainSchema,
  replay: (
    tx: SqlClient,
    input: MergeProgramInput
  ) => Promise<ProgramResult | null>
) {
  const { work } = input;
  assert.ok(
    work.kind === 'schema' &&
      (work.action === 'migrate' || work.action === 'clear') &&
      work.targetVersion === getLocalSchemaTargetVersion(),
    'Invalid local schema program request'
  );
  assert.nonEmptyString(input.clientId, 'Local schema requires a client id');
  const db = transactionView(tx);
  if (work.action === 'clear') await clearLocalCache(db, schema);
  const needsReplay =
    work.action === 'clear' || (await migrateLocalSchema(db, schema));
  const result = needsReplay
    ? await replay(tx, { ...input, work: { kind: 'wipe', replay: 'marked' } })
    : { outcome: 'applied', rebased: false, peerEmpty: false, changed: [] };
  assert.defined(result, 'Local schema replay must complete before commit');
  return { ...result, action: work.action, targetVersion: work.targetVersion };
}
