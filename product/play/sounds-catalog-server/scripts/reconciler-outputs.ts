import path from 'node:path';
import { serializeCatalogJsonSchema } from './catalog-json-schema';
import type { SoundCatalog } from './catalog-schema';
import { generateClientSource } from './codegen';
import { type SoundLockfile, serializeLockfile } from './lockfile';
import { readOptionalText, writeIfChanged } from './reconciler-fs';
import type { ReconcileIssue } from './reconciler-slot';

export async function checkGeneratedFiles(
  rootDir: string,
  catalog: SoundCatalog,
  lockfile: SoundLockfile,
  issues: ReconcileIssue[]
): Promise<void> {
  const checks = [
    {
      rel: 'sounds.lock.json',
      display: 'platform/sounds/sounds-shared/sounds.lock.json',
      expected: serializeLockfile(lockfile),
      code: 'STALE_LOCKFILE',
      reason: 'sounds.lock.json does not match the canonical lockfile.',
    },
    {
      rel: 'sounds.schema.json',
      display: 'platform/sounds/sounds-shared/sounds.schema.json',
      expected: serializeCatalogJsonSchema(),
      code: 'STALE_SCHEMA',
      reason: 'sounds.schema.json is missing or out of date.',
    },
    {
      rel: path.join('src', 'sounds.generated.ts'),
      display: 'platform/sounds/sounds-shared/src/sounds.generated.ts',
      expected: generateClientSource(catalog, lockfile),
      code: 'STALE_GENERATED_CLIENT',
      reason: 'sounds.generated.ts is missing, stale, or manually modified.',
    },
  ];
  for (const item of checks) {
    const actual = await readOptionalText(path.join(rootDir, item.rel));
    if (actual !== item.expected) {
      issues.push({
        code: item.code,
        path: item.display,
        outcome: 'error',
        reason: item.reason,
        next: 'bun run sounds:warm',
      });
    }
  }
}

export async function persistWarmOutputs(
  rootDir: string,
  catalog: SoundCatalog,
  nextLock: SoundLockfile,
  canGenerateClient: boolean
): Promise<readonly string[]> {
  const outputs = [
    {
      abs: path.join(rootDir, 'sounds.lock.json'),
      display: 'platform/sounds/sounds-shared/sounds.lock.json',
      content: serializeLockfile(nextLock),
    },
    {
      abs: path.join(rootDir, 'sounds.schema.json'),
      display: 'platform/sounds/sounds-shared/sounds.schema.json',
      content: serializeCatalogJsonSchema(),
    },
    ...(canGenerateClient
      ? [
          {
            abs: path.join(rootDir, 'src', 'sounds.generated.ts'),
            display: 'platform/sounds/sounds-shared/src/sounds.generated.ts',
            content: generateClientSource(catalog, nextLock),
          },
        ]
      : []),
  ];
  const wrote: string[] = [];
  for (const out of outputs) {
    if (await writeIfChanged(out.abs, out.content)) wrote.push(out.display);
  }
  return wrote;
}
