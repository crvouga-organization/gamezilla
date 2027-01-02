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

/**
 * Installed apps that still run today's web code. Each native change starts a
 * new lane, and every lane left out here stops getting updates, so add the one
 * it replaces unless the web code now needs the new native code.
 */
export function previousLanes(runtime: string): readonly string[] {
  return runtime ===
    '1.0.0-8eae439568b3dd9085aaafe4f2dc58963108374a78c4d0a16d91fbcc60d1d77a'
    ? [
        '1.0.0-22c326352023e4d94af8e6bc5e626a71ef1e818f201e2f0f2f624615c14b52e6',
        '1.0.0-ebff345a7d647bdace02aa2a716fe47d19b8813527c37775a57bc216d2d16725',
        '1.0.0-0a79ccc9a9c731de19e6125d04ef2c766d075be6d7a5fd90aa28590664661b9f',
        '1.0.0-480616ea72c72bce3027fcb7600f0ea5da89fb0b1bd7e576f7fbcc046f442bb5',
        '1.0.0-9f33da3e442f1c19ad1272c66743eb2db36b2d2ae961d43f3433655ed6c3dca5',
        '1.0.0-377758c1cd7eb3176f282061e8437ddecea856bcb0734fd8fbc6ece0b9330534',
        '1.0.0-29545ba8add7aeae9f3ab419cffe446b09de7a076a035d5a6ab39f7f1b15c146',
        '1.0.0-4c4c280a29faaca41d19e2562ad29552f529ce95ac40fe47e12b604d223d7a29',
        '1.0.0-2d5e9049aaeb4507b50545b2f8af7e7ab51f107d66edcc23f1d3df93c08c481b',
        '1.0.0-3f9229fd41e1b1d6d6f2b026e820a5dbd69a4675f8f601f5b216fab513b44074',
        '1.0.0',
        '1.0.0-071b4985c73df7ac6a9ec001b038d45f40bb55b9e6499e58a25c4a3b452e739a',
        '1.0.0-ca5c95a7e39e8d05a85bc9fef624f04a061f30f936cbb01fc0cbee3a0404a624',
        '1.0.0-c9617f11b02992d1ad1f58b1193f22df01e92871e78fc85089880d7749a3b023',
      ]
    : [];
}

type PublicationStore = Pick<ObjectStore, 'put' | 'get'>;

type SharedCommit = (first: string, second: string) => string;

/** Reads main's history from `history`, a repository of its own beside the checkout. */
export function sharedCommitIn(history: string | undefined): SharedCommit {
  const where = history ? ['--git-dir', history] : [];
  return (first, second) =>
    runCapture('git', [...where, 'merge-base', first, second]).trim();
}

const sharedCommit = sharedCommitIn(process.env['MAIN_HISTORY_DIR']);

function archivePath(update: PreparedMobileUpdate) {
  return 'assets/mobile-' + update.checksum + '.zip';
}

export async function publishMobileUpdate(
  store: PublicationStore,
  update: PreparedMobileUpdate,
  sharedCommitOf: SharedCommit = sharedCommit,
  storeForLane?: (lane: string) => Promise<PublicationStore>
): Promise<'published' | 'overtaken'> {
  if (
    update.lane !== version ||
    !COMMIT_HASH_HEX_REGEX.test(update.commit) ||
    createHash('sha256').update(update.bytes).digest('hex') !== update.checksum
  )
    throw new Error('Invalid mobile bundle identity');
  const prepare = async (lane: string) => {
    const target =
      lane === version || !storeForLane ? store : await storeForLane(lane);
    return prepareAdvertisement(target, lane, update, sharedCommitOf);
  };
  const shared = await prepare(version);
  const additional = storeForLane
    ? await Promise.all(
        [
          installedLane('ios'),
          installedLane('android'),
          ...previousLanes(version),
        ].map(prepare)
      )
    : [];
  await store.put(archivePath(update), update.bytes, 'application/zip');
  if (!shared) return 'overtaken';
  await Promise.all(additional.map((write) => write?.()));
  await shared();
  return 'published';
}

const PUBLISH_ATTEMPTS = 4;

export async function publishBesideOthers<T>(
  publish: () => Promise<T>
): Promise<T> {
  for (let attempt = 1; attempt < PUBLISH_ATTEMPTS; attempt += 1) {
    try {
      return await publish();
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !/changed before publication|already exists/.test(error.message)
      )
        throw error;
    }
  }
  return publish();
}

async function prepareAdvertisement(
  store: PublicationStore,
  lane: string,
  update: PreparedMobileUpdate,
  sharedCommitOf: SharedCommit
) {
  const descriptor = 'mobile-update/' + lane + '.json';
  const previous = await store.get(descriptor);
  if (previous && !previous.etag)
    throw new Error('Missing native descriptor validator');
  const overtaken =
    previous !== null &&
    isOvertaken(
      await new Response(previous.body).json(),
      lane,
      update,
      sharedCommitOf
    );
  const description = JSON.stringify({
    version: lane + '+' + update.commit,
    url: webOrigin() + '/' + archivePath(update),
    checksum: update.checksum,
  });
  if (overtaken) return null;
  return () =>
    store.put(
      descriptor,
      new TextEncoder().encode(description),
      'application/json',
      previous?.etag ?? null
    );
}

function hasMobileVersion(
  current: unknown,
  lane: string
): current is { version: string } {
  return (
    !!current &&
    typeof current === 'object' &&
    'version' in current &&
    typeof current.version === 'string' &&
    current.version.startsWith(lane + '+')
  );
}

function isOvertaken(
  current: unknown,
  lane: string,
  update: PreparedMobileUpdate,
  sharedCommitOf: SharedCommit
): boolean {
  if (!hasMobileVersion(current, lane))
    throw new Error('Unexpected mobile update descriptor');
  const prior = current.version.slice(lane.length + 1);
  if (!COMMIT_HASH_HEX_REGEX.test(prior))
    throw new Error('Invalid previous mobile commit');
  if (prior !== update.commit) {
    const shared = sharedCommitOf(prior, update.commit);
    if (shared !== prior && shared !== update.commit)
      throw new Error('Mobile update does not share the published history');
    return shared === update.commit;
  }
  if (!('checksum' in current) || current.checksum !== update.checksum)
    throw new Error(
      'Cannot replace a published mobile version with different bytes'
    );
  return false;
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
    const http = createGlobalHttpClient();
    const storeForLane = async (lane: string) => {
      const store = await retainedAssetStore(process.env, http, 5, { lane });
      if (!store) throw new Error('Mobile updates require S3 credentials');
      return store;
    };
    const update = await prepareMobileUpdate(
      join(root, '../client/dist-mobile'),
      commit
    );
    const store = await storeForLane(version);
    const outcome = await publishBesideOthers(() =>
      publishMobileUpdate(store, update, sharedCommit, storeForLane)
    );
    process.stdout.write(`mobile update ${update.commit}: ${outcome}\n`);
    const output = process.env['GITHUB_OUTPUT'];
    if (output) appendFileSync(output, 'checksum=' + update.checksum + '\n');
  } else {
    throw new Error('Expected build or upload');
  }
}
