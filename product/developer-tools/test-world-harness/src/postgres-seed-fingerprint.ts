import { join } from 'node:path';
import type { Snapshot } from '@platform/db-schema-shared/types';
import { createNodeFsObjectStore } from '@platform/object-store-node-fs-server/impl-node-fs';
import { wallNodeFs } from '@platform/object-store-node-fs-server/wall-node-fs';
import { readUtf8 } from '@platform/object-store-shared/helpers';
import { HARNESS_AUTH_SECRET } from '@product/app-module-shared/harness-constants';

import type { HarnessComposition } from './composition';
import { harnessPostgresSchemas } from './postgres-schemas';

const HARNESS_MIGRATE = {
  dir: 'product/developer-tools/test-world-harness/src',
  key: 'migrate-composition.ts',
} as const;
const AUTH_SCHEMA = {
  dir: 'platform/sign-in/sign-in-inhouse-shared/src',
  key: 'tables.ts',
} as const;

async function readSource(
  repoRoot: string,
  source: { readonly dir: string; readonly key: string }
): Promise<string> {
  const store = createNodeFsObjectStore({
    rootDir: join(repoRoot, source.dir),
    fs: wallNodeFs(),
    layout: 'tree',
  });
  const text = await readUtf8(store, source.key);
  if (text === null) {
    throw new Error(`missing seed source: ${source.dir}/${source.key}`);
  }
  return text;
}

export async function harnessPostgresSeedFingerprintSource(
  repoRoot: string,
  composition: HarnessComposition
): Promise<Buffer> {
  const migrate =
    composition.migratePostgres === undefined
      ? await readSource(repoRoot, HARNESS_MIGRATE)
      : (composition.migrateFingerprint ?? '');
  return harnessPostgresSeedSource({
    name: composition.name,
    schemas: harnessPostgresSchemas(composition.app).map((entry) =>
      entry.schema.snapshot()
    ),
    migrate,
    authSecret: HARNESS_AUTH_SECRET,
    authSource: await readSource(repoRoot, AUTH_SCHEMA),
  });
}

export function harnessPostgresSeedSource(args: {
  readonly name: string;
  readonly schemas: readonly Snapshot[];
  readonly migrate: string;
  readonly authSecret: string;
  readonly authSource: string;
}): Buffer {
  return Buffer.from(
    [
      args.name,
      JSON.stringify(args.schemas),
      args.migrate,
      args.authSecret,
      args.authSource,
    ].join('\n---\n')
  );
}
