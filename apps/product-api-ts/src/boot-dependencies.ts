import { openRequestDb } from '@libs/app-root-server-ts/open-request-db-postgres';
import type { ApiWorkerEnv } from '@libs/app-root-shared-ts/env';
import { postgresConnectionString } from '@libs/app-root-shared-ts/env';
import { ApiSecretName } from '@libs/app-root-shared-ts/secret-names';
import type { createApiSecretStore } from '@libs/app-root-shared-ts/secret-store';
import type { appPostgresDbScope } from '@libs/db-shared-ts/scope';

const REQUEST_DATABASE_CONNECTIONS = 5;

function createBootFatalLatch() {
  let fatal = false;
  let logged = false;
  return {
    isFatal: () => fatal,
    markFatal(): boolean {
      fatal = true;
      const shouldLog = !logged;
      logged = true;
      return shouldLog;
    },
  };
}

export const bootFatal = createBootFatalLatch();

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
    }
  );
  return opened.sqlClient;
}
