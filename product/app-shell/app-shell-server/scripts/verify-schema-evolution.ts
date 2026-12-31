// @io-wall-ok process

import { assertEvolvable } from '@platform/db-schema-shared/schema-evolution';
import { appSchema } from '@product/app-shell-shared/app-schema';
import {
  readSnapshotFile,
  type SchemaSnapshotFile,
  schemaHistory,
} from './schema-snapshot-file';

function main(): void {
  const committed = readSnapshotFile();
  if (committed === null) {
    throw new Error(
      'schema-snapshot.json is missing — run: bun run --filter @product/app-shell-server schema:snapshot'
    );
  }
  const current = appSchema.snapshot();
  if (JSON.stringify(committed.snapshot) !== JSON.stringify(current)) {
    throw new Error(
      'appSchema changed but schema-snapshot.json was not regenerated — run: bun run --filter @product/app-shell-server schema:snapshot'
    );
  }
  verifySchemaHistory([...schemaHistory(), committed]);
  process.stdout.write(
    `schema contract release ${String(committed.release)} is valid\n`
  );
}

export function verifySchemaHistory(
  versions: readonly SchemaSnapshotFile[]
): void {
  let baseline: SchemaSnapshotFile | undefined;
  for (const version of versions) {
    if (baseline) {
      if (
        version.release < baseline.release ||
        (version.release === baseline.release &&
          JSON.stringify(baseline.snapshot) !==
            JSON.stringify(version.snapshot))
      )
        throw new Error(
          'Changed schema snapshots must advance the schema release'
        );
      for (const warning of assertEvolvable(
        baseline.snapshot,
        version.snapshot
      ))
        console.warn(`warning ${warning.path}: ${warning.message}`);
    }
    baseline = version;
  }
}

if (import.meta.main) main();
