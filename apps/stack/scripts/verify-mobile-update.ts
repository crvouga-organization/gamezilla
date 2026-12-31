// @io-wall-ok filesystem process environment
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import { artifactDigest } from '@product/app-shell-vite-server/artifact-protection';
import { retainedAssetStore } from '../src/retained-asset-store';
import { assertDistBuiltFor } from './dist-commit';

export async function verifyMobileUpdate(
  store: Pick<ObjectStore, 'get'>,
  commit: string,
  checksum: string
) {
  if (!/^[a-f0-9]{64}$/.test(checksum))
    throw new Error('Expected mobile checksum');
  const upload = await store.get('assets/mobile-' + checksum + '.zip');
  if (!upload) throw new Error('Missing published mobile archive');
  const bytes = await new Response(upload.body).bytes();
  if (artifactDigest(bytes) !== checksum)
    throw new Error('Mobile archive checksum mismatch');
  const stage = mkdtempSync(join(tmpdir(), 'verify-mobile-'));
  try {
    await new Bun.Archive(bytes).extract(stage);
    assertDistBuiltFor(stage, commit);
  } finally {
    removeTree(stage);
  }
}

if (import.meta.main) {
  const commit = process.env['MOBILE_COMMIT'];
  const checksum = process.env['MOBILE_CHECKSUM'];
  if (!commit || !checksum) throw new Error('Missing mobile release evidence');
  const store = await retainedAssetStore(
    process.env,
    createGlobalHttpClient(),
    5,
    'mobile-updates'
  );
  if (!store) throw new Error('Mobile updates require S3 credentials');
  await verifyMobileUpdate(store, commit, checksum);
}
