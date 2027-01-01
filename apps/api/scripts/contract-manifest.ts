// @io-wall-ok filesystem process
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { APP } from '@product/app-shell-shared/app-subs';
import published from '../contract-manifest.json';
import {
  assertRetainedContracts,
  type ContractManifest,
  publishedContracts,
  readerInventory,
  requireEditions,
} from '../src/published-contracts';

type ReleaseManifest = ContractManifest & {
  readonly editions: readonly string[];
};

export async function buildContractManifest(): Promise<ReleaseManifest> {
  const editions = readerInventory(APP.turnGames);
  return {
    ...publishedContracts(await APP.mutations(), APP.queries),
    editions,
  };
}

export function readCommittedContractManifest(): ReleaseManifest {
  return published;
}

export async function assertWorkerContracts(
  manifest: ReleaseManifest = published
): Promise<void> {
  const { productServerApp } = await import(
    '@product/app-shell-server/app-sub-servers-core'
  );
  const { APP: boot } = await import('@product/app-shell-shared/app-subs-boot');
  const app = productServerApp(boot);
  assertRetainedContracts(
    manifest,
    publishedContracts(await app.mutations(), app.queries)
  );
  const { TURN_GAMES } = await import(
    '@product/app-shell-server/app-sub-servers'
  );
  requireEditions(manifest.editions, readerInventory(TURN_GAMES));
}

export function missingNames(
  from: ContractManifest,
  to: ContractManifest
): readonly string[] {
  return (['mutations', 'queries'] as const).flatMap((field) => {
    const present = new Set(to[field]);
    return from[field]
      .filter((name) => !present.has(name))
      .map((name) => `${field}:${name}`);
  });
}

if (import.meta.main) {
  const manifest = await buildContractManifest();
  assertRetainedContracts(published, manifest, 'publish');
  requireEditions(published.editions, manifest.editions, 'publish');
  writeFileSync(
    resolve(import.meta.dir, '..', 'contract-manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`
  );
  process.stdout.write('contract manifest written\n');
}
