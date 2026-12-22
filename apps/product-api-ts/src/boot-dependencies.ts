import { openRequestDb } from '@libs/app-root-server-ts/open-request-db-postgres';
import type { ApiWorkerEnv } from '@libs/app-root-shared-ts/env';
import { postgresConnectionString } from '@libs/app-root-shared-ts/env';
import { ApiSecretName } from '@libs/app-root-shared-ts/secret-names';
import type { createApiSecretStore } from '@libs/app-root-shared-ts/secret-store';
import type { appPostgresDbScope } from '@libs/db-shared-ts/scope';
import { createRoomAuthorityIndex } from '@libs/room-app-server-ts/room-authority-hub';
import { createRoomService } from '@libs/room-app-shared-ts/create-room-service';
import type { OpenSqlClient } from '@libs/sub-shared-ts/sync';
import type { Timers } from '@pkgs/clock-shared-ts/types';
import type { ObjectStore } from '@pkgs/object-store-root-shared-ts/interface';

const REQUEST_DATABASE_CONNECTIONS = 1;
const ROOM_AUTHORITY_TIMEOUT_MS = 200;
const ROOM_AUTHORITY_CACHE_TTL_MS = 2_500;

class LazyObjectStore implements ObjectStore {
  constructor(
    private readonly resolveRoot: () => Promise<ObjectStore>,
    private readonly prefixes: readonly string[] = []
  ) {}

  private async target(): Promise<ObjectStore> {
    let store = await this.resolveRoot();
    for (const prefix of this.prefixes) store = store.withPrefix(prefix);
    return store;
  }

  async get(key: string) {
    return (await this.target()).get(key);
  }

  async put(key: string, bytes: Uint8Array, contentType: string) {
    return (await this.target()).put(key, bytes, contentType);
  }

  async head(key: string) {
    return (await this.target()).head(key);
  }

  async delete(key: string) {
    return (await this.target()).delete(key);
  }

  async deleteMany(keys: readonly string[]) {
    return (await this.target()).deleteMany(keys);
  }

  async getUri(key: string) {
    return (await this.target()).getUri(key);
  }

  async listKeys(prefix?: string) {
    return (await this.target()).listKeys(prefix);
  }

  withPrefix(prefix: string): ObjectStore {
    return new LazyObjectStore(this.resolveRoot, [...this.prefixes, prefix]);
  }
}

export function createLazyObjectStore(
  load: () => Promise<ObjectStore>
): ObjectStore {
  let promise: Promise<ObjectStore> | undefined;
  const resolveRoot = (): Promise<ObjectStore> => {
    promise ??= load().catch((error: unknown) => {
      promise = undefined;
      throw error;
    });
    return promise;
  };
  return new LazyObjectStore(resolveRoot);
}

type BootState<TBooted> =
  | { readonly kind: 'pending' }
  | { readonly kind: 'ready'; readonly booted: TBooted }
  | { readonly kind: 'fatal' };

export function createBootStore<TBooted>(mintWallSeed: () => bigint) {
  let wallSeed: bigint | undefined;
  let state: BootState<TBooted> = { kind: 'pending' };
  let fatalLogged = false;
  let inFlight: Promise<TBooted | null> | null = null;
  return {
    getWallSeed: () => (wallSeed ??= mintWallSeed()),
    getState: () => state,
    markFatal(): boolean {
      state = { kind: 'fatal' };
      const shouldLog = !fatalLogged;
      fatalLogged = true;
      return shouldLog;
    },
    ensure(load: () => Promise<TBooted | null>): Promise<TBooted | null> {
      if (state.kind === 'ready') return Promise.resolve(state.booted);
      if (state.kind === 'fatal') return Promise.resolve(null);
      if (inFlight !== null) return inFlight;
      const pending = load()
        .then((booted) => {
          if (booted !== null) state = { kind: 'ready', booted };
          return booted;
        })
        .finally(() => {
          if (inFlight === pending) inFlight = null;
        });
      inFlight = pending;
      return pending;
    },
  };
}

export async function openSqlClientForBoot(args: {
  readonly env: ApiWorkerEnv;
  readonly secretStore: ReturnType<typeof createApiSecretStore>;
  readonly databaseUrlOverride: string | null | undefined;
  readonly dbScope: ReturnType<typeof appPostgresDbScope>;
  readonly connections?: number | undefined;
  readonly expectedReads?: number | undefined;
  readonly hedgeOpenAfterMs?: number | undefined;
  readonly timers?: Pick<Timers, 'setTimeout' | 'clearTimeout'> | undefined;
  readonly now: () => number;
}) {
  const override = args.databaseUrlOverride?.trim();
  const url =
    override !== undefined && override.length > 0
      ? override
      : (
          await args.secretStore.getRequired(ApiSecretName.dbUrl)
        ).readSecretValue();
  const opened = await openRequestDb(
    postgresConnectionString(args.env, url),
    args.dbScope,
    {
      now: args.now,
      connections: args.connections ?? REQUEST_DATABASE_CONNECTIONS,
      expectedReads: args.expectedReads,
      ...(args.hedgeOpenAfterMs === undefined
        ? {}
        : { hedgeOpenAfterMs: args.hedgeOpenAfterMs }),
      ...(args.timers === undefined ? {} : { timers: args.timers }),
    }
  );
  return opened.sqlClient;
}

export function createRequestSqlOpener(args: {
  readonly env: ApiWorkerEnv;
  readonly secretStore: ReturnType<typeof createApiSecretStore>;
  readonly databaseUrlOverride: string | null | undefined;
  readonly dbScope: ReturnType<typeof appPostgresDbScope>;
  readonly timers: Pick<Timers, 'setTimeout' | 'clearTimeout'>;
  readonly now: () => number;
}): OpenSqlClient {
  return (sqlArgs) =>
    openSqlClientForBoot({
      env: args.env,
      secretStore: args.secretStore,
      databaseUrlOverride: args.databaseUrlOverride,
      dbScope: args.dbScope,
      connections: sqlArgs?.connections,
      expectedReads: sqlArgs?.expectedReads,
      hedgeOpenAfterMs: sqlArgs?.hedgeOpenAfterMs,
      timers: args.timers,
      now: args.now,
    });
}

export function createWorkerRoomService(args: {
  readonly env: ApiWorkerEnv;
  readonly now: () => number;
  readonly timers: Pick<Timers, 'setTimeout' | 'clearTimeout'>;
  readonly observeAuthority?: (
    work: () => Promise<boolean>
  ) => Promise<boolean>;
}): ReturnType<typeof createRoomService> {
  return createRoomService(args.env.ROOM, {
    authorityIndex: createRoomAuthorityIndex(args.env.PUBSUB_HUB),
    authorityTimeoutMs: ROOM_AUTHORITY_TIMEOUT_MS,
    authorityCacheTtlMs: ROOM_AUTHORITY_CACHE_TTL_MS,
    now: args.now,
    timers: args.timers,
    observeAuthority: args.observeAuthority,
  });
}
