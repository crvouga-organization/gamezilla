// @io-wall-ok filesystem process environment
import { createHash } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { installedLane } from '@apps/client/native-lane';
import { COMMIT_HASH_HEX_REGEX } from '@platform/git-shared/git';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import { runCapture } from '@product/infra-secrets-server/subprocess';
import {
  apiHost,
  webOrigin,
} from '@product/product-identity-shared/brand-hosts';
import { retainedAssetStore } from '../src/retained-asset-store';
import {
  buildMobileBundle,
  type PreparedMobileUpdate,
  prepareMobileUpdate,
} from './mobile-update';

const version = installedLane();

export async function publishMobileUpdate(
  store: Pick<ObjectStore, 'put' | 'get'>,
  update: PreparedMobileUpdate
): Promise<void> {
  if (
    update.lane !== version ||
    !COMMIT_HASH_HEX_REGEX.test(update.commit) ||
    createHash('sha256').update(update.bytes).digest('hex') !== update.checksum
  )
    throw new Error('Invalid mobile bundle identity');
  const descriptor = 'mobile-update/' + version + '.json';
  const previous = await store.get(descriptor);
  if (previous && !previous.etag)
    throw new Error('Missing native descriptor validator');
  if (previous)
    requireCompatibleUpdate(await new Response(previous.body).json(), update);
  const archive = 'assets/mobile-' + update.checksum + '.zip';
  const description = JSON.stringify({
    version: version + '+' + update.commit,
    url: webOrigin() + '/' + archive,
    checksum: update.checksum,
  });
  await store.put(archive, update.bytes, 'application/zip');
  await store.put(
    descriptor,
    new TextEncoder().encode(description),
    'application/json',
    previous?.etag ?? null
  );
}

function requireCompatibleUpdate(
  current: unknown,
  update: PreparedMobileUpdate
): void {
  if (
    !current ||
    typeof current !== 'object' ||
    !('version' in current) ||
    typeof current.version !== 'string' ||
    !current.version.startsWith(version + '+')
  )
    throw new Error('Unexpected mobile update descriptor');
  const prior = current.version.slice(version.length + 1);
  if (!COMMIT_HASH_HEX_REGEX.test(prior))
    throw new Error('Invalid previous mobile commit');
  if (prior !== update.commit) {
    runCapture('git', ['merge-base', '--is-ancestor', prior, update.commit]);
    return;
  }
  if (!('checksum' in current) || current.checksum !== update.checksum)
    throw new Error(
      'Cannot replace a published mobile version with different bytes'
    );
}

if (import.meta.main) {
  const commit = process.env['GITHUB_SHA'];
  if (
    !commit ||
    !COMMIT_HASH_HEX_REGEX.test(commit) ||
    process.env['GITHUB_REF'] !== 'refs/heads/main' ||
    runCapture('git', ['rev-parse', 'HEAD']) !== commit
  )
    throw new Error('Expected the main checkout for this mobile release');
  const root = join(import.meta.dirname, '..');
  if (process.argv[2] === 'build') {
    await buildMobileBundle(root, commit, 'https://' + apiHost());
  } else if (process.argv[2] === 'upload') {
    const store = await retainedAssetStore(
      process.env,
      createGlobalHttpClient(),
      5,
      { lane: version }
    );
    if (!store) throw new Error('Mobile updates require S3 credentials');
    const update = await prepareMobileUpdate(
      join(root, '../client/dist-mobile'),
      commit
    );
    await publishMobileUpdate(store, update);
    const output = process.env['GITHUB_OUTPUT'];
    if (output) appendFileSync(output, 'checksum=' + update.checksum + '\n');
  } else {
    throw new Error('Expected build or upload');
  }
}
