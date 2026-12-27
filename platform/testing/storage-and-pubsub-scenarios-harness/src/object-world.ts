import { assert } from '@platform/assert-shared/singleton';
import { createS3ObjectStore } from '@platform/object-store-s3-server/impl-s3';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { createLayeredObjectStore } from '@platform/object-store-shared/impl-layered';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import type { Findings } from '@platform/storage-scenarios-harness/kept-contracts';
import {
  breakRule,
  noFindings,
} from '@platform/storage-scenarios-harness/kept-contracts';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import type { Registers } from './register-history';
import { openRegisters } from './register-history';
import type { Call, ObjectNetwork, ObjectTrouble } from './s3-network';
import { BUCKET, CREDENTIAL, createObjectNetwork } from './s3-network';

export const NAMES = ['amber', 'birch', 'cedar'] as const;

export const USERS = [
  { name: 'server', folder: 'photos', isCached: false },
  { name: 'cached server', folder: 'photos', isCached: true },
  { name: 'neighbour', folder: 'sounds', isCached: false },
] as const;

export type ObjectRule =
  | 'whole'
  | 'current'
  | 'listed'
  | 'apart'
  | 'cached'
  | 'accepted'
  | 'answered';

export const LIFETIMES_MS = [500, 2_000] as const;

export type ObjectArgs = { readonly lifetimeMs: number };

export type ObjectParts = {
  readonly storeOf?: (
    store: ObjectStore,
    user: number,
    all: readonly ObjectStore[]
  ) => ObjectStore;
};

export type Version = {
  readonly user: number;
  readonly name: number;
  readonly text: string;
};

export type ObjectWorld = {
  readonly args: ObjectArgs;
  readonly stores: readonly ObjectStore[];
  readonly network: ObjectNetwork;
  readonly registers: Registers;
  readonly findings: Findings<ObjectRule>;
  readonly unclear: Version[];
  readonly tally: {
    running: number;
    versions: number;
    done: number;
    failed: number;
    troubles: number;
    isCacheExpired: boolean;
    latest: string;
  };
};

const ORIGIN = 'http://s3.memory';

function openStores(
  { fetch }: ObjectNetwork,
  session: Session,
  { lifetimeMs }: ObjectArgs
): readonly ObjectStore[] {
  const bucket = createS3ObjectStore({
    accessKeyId: CREDENTIAL,
    secretAccessKey: CREDENTIAL,
    bucket: BUCKET,
    endpoint: ORIGIN,
    region: 'us-east-1',
    rootPrefix: 'shop/',
    http: { fetch },
  });
  return USERS.map(({ folder, isCached }) => {
    const primary = bucket.withPrefix(folder);
    if (!isCached) return primary;
    return createLayeredObjectStore({
      primary,
      caches: [new ObjectStoreImplInMemory()],
      now: session.ports.clock.now,
      cacheTtlMs: lifetimeMs,
    });
  });
}

export async function startObjects(
  session: Session,
  args: ObjectArgs,
  { storeOf = (store) => store }: ObjectParts
): Promise<ObjectWorld> {
  assert.ok(
    LIFETIMES_MS.some((lifetime) => lifetime === args.lifetimeMs),
    'the cache keeps an answer for one of two times'
  );
  const network = createObjectNetwork(session);
  return {
    args,
    network,
    stores: openStores(network, session, args).map(storeOf),
    registers: openRegisters(),
    findings: noFindings(),
    unclear: [],
    tally: {
      running: 0,
      versions: 0,
      done: 0,
      failed: 0,
      troubles: 0,
      isCacheExpired: false,
      latest: 'nothing yet',
    },
  };
}

export function userAt(user: number): (typeof USERS)[number] {
  const found = USERS[user];
  assert.defined(found, `there is no user ${String(user)}`);
  return found;
}

export function nameAt(name: number): string {
  const found = NAMES[name];
  assert.defined(found, `there is no object ${String(name)}`);
  return found;
}

export function placeOf(user: number, name: string): string {
  return `${userAt(user).folder}/${name}`;
}

export function use<T>(
  world: ObjectWorld,
  user: number,
  work: {
    readonly verb: string;
    readonly ask: (store: ObjectStore) => Promise<T>;
    readonly then: (value: T) => void;
    readonly otherwise?: () => void;
  }
): void {
  const { network, tally, stores, findings } = world;
  const call: Call = { user, troubles: 0 };
  const store = stores[user];
  assert.defined(store, `user ${String(user)} has no store`);
  tally.running += 1;
  network.perform(call, async () => {
    try {
      const value = await work.ask(store);
      tally.done += 1;
      tally.latest = `${userAt(user).name} ${work.verb}`;
      work.then(value);
    } catch (error) {
      tally.failed += 1;
      tally.latest = `${work.verb} failed`;
      if (call.troubles === 0)
        breakRule(
          findings,
          'accepted',
          `${userAt(user).name} got: ${String(error)}`
        );
      work.otherwise?.();
    } finally {
      tally.running -= 1;
    }
  });
}

export function trouble(
  world: ObjectWorld,
  user: number,
  kind: ObjectTrouble,
  at?: number
): void {
  world.tally.troubles += 1;
  world.network.arm(user, kind, at);
}
