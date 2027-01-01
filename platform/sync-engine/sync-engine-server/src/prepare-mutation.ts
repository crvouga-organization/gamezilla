import { present } from '@platform/assert-shared/present';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { withScopedRequestCache } from '@platform/sql-client-shared/statement-cache';
import { forgetReads } from '@platform/sync-engine-shared/define-mutation';
import {
  type ContentRules,
  type Mutation,
  MutationError,
} from '@platform/sync-engine-shared/mutations-types';
import type { AuthErrorBody } from '@platform/sync-engine-shared/v2';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { CreateId } from '@platform/uuid-shared/create-id';
import type { MutationRow, PreparedMutationInput } from './replay-mutation';
import { buildReplayMutationEnv } from './replay-mutation-env';
import type { SyncAppAuth } from './sync-app-auth';
import { isAuthErrorBody } from './sync-app-auth';

export type PrepareSingleMutationDeps = {
  readonly resolveAuth: (
    request: Request,
    sql?: SqlClient,
    mutationNames?: readonly string[],
    options?: { readonly readOnly?: boolean }
  ) => Promise<SyncAppAuth | AuthErrorBody>;
  readonly resolveAuthHint?: (request: Request) => SyncAppAuth | undefined;
  readonly wrapQueryBatchDb?: (
    db: SqlClient,
    options?: { readonly lanes?: number }
  ) => SqlClient;
  readonly now: () => number;
  readonly createId: CreateId;
  readonly turnGames?: TurnGames;
  readonly rooms?: RoomServicePort;
  readonly contentRulesAt?: (atMs: number) => ContentRules;
};

type PrepareSingleMutationResult =
  | { readonly kind: 'none' }
  | { readonly kind: 'auth-error'; readonly body: AuthErrorBody }
  | { readonly kind: 'prepared'; readonly value: unknown };

function authMatchesHint(auth: SyncAppAuth, hint: SyncAppAuth): boolean {
  return (
    auth.actorId === hint.actorId &&
    auth.accountId === hint.accountId &&
    auth.deviceId === hint.deviceId &&
    auth.isAnon === hint.isAnon
  );
}

function clampedClientMs(createdAt: string, serverNowMs: number): number {
  const parsedCreatedMs = Date.parse(createdAt);
  if (!Number.isFinite(parsedCreatedMs)) return serverNowMs;
  return Math.min(parsedCreatedMs, serverNowMs + 5 * 60_000);
}

function buildPrepareEnv(input: {
  readonly deps: PrepareSingleMutationDeps;
  readonly auth: SyncAppAuth;
  readonly mutation: Mutation<unknown>;
  readonly createdAt: string;
}) {
  const { deps, auth, mutation, createdAt } = input;
  const serverNowMs = deps.now();
  return buildReplayMutationEnv({
    deps: {
      auth,
      createId: deps.createId,
      now: deps.now,
      ...(deps.turnGames === undefined ? {} : { turnGames: deps.turnGames }),
      ...(deps.rooms === undefined ? {} : { rooms: deps.rooms }),
      ...(deps.contentRulesAt === undefined
        ? {}
        : { contentRulesAt: deps.contentRulesAt }),
    },
    mutation,
    serverNowMs,
    clampedClientMs: clampedClientMs(createdAt, serverNowMs),
  });
}

function shouldPrepareMutation(
  preparsed: PreparedMutationInput,
  rooms: RoomServicePort | undefined
): preparsed is Extract<PreparedMutationInput, { readonly ok: true }> {
  if (!preparsed.ok || preparsed.mutation.prepare === undefined) return false;
  return !(
    preparsed.mutation.prepareRequiresRooms === true && rooms === undefined
  );
}

function leaveRefusalToSave(error: unknown): undefined {
  if (!(error instanceof MutationError)) throw error;
}

async function prepareSingleMutation(input: {
  readonly request: Request;
  readonly db: SqlClient;
  readonly deps: PrepareSingleMutationDeps;
  readonly row: MutationRow;
  readonly preparsed: PreparedMutationInput;
}): Promise<PrepareSingleMutationResult> {
  const { request, db, deps, row, preparsed } = input;
  if (!shouldPrepareMutation(preparsed, deps.rooms)) return { kind: 'none' };
  const prepare = preparsed.mutation.prepare;
  if (prepare === undefined) return { kind: 'none' };
  const scoped = withScopedRequestCache(db);
  const prepareDb = deps.wrapQueryBatchDb?.(scoped, { lanes: 1 }) ?? scoped;
  const authHint = deps.resolveAuthHint?.(request);
  const authP = deps.resolveAuth(request, prepareDb, [row.name], {
    readOnly: true,
  });
  void authP.catch(() => undefined);
  preparsed.mutation.readAhead?.(
    prepareDb,
    preparsed.parsedValue,
    authHint,
    deps.now
  );
  const auth = await authP;
  if (isAuthErrorBody(auth)) return { kind: 'auth-error', body: auth };
  if (authHint !== undefined && !authMatchesHint(auth, authHint)) {
    forgetReads(prepareDb);
  }
  const env = buildPrepareEnv({
    deps,
    auth,
    mutation: preparsed.mutation,
    createdAt: row.createdAt,
  });
  const value = await prepare(
    { tx: prepareDb, env },
    preparsed.parsedValue
  ).catch(leaveRefusalToSave);
  return value === undefined ? { kind: 'none' } : { kind: 'prepared', value };
}

export async function prepareSingleBatchValue(input: {
  readonly request: Request;
  readonly db: SqlClient;
  readonly deps: PrepareSingleMutationDeps;
  readonly rows: readonly MutationRow[];
  readonly preparsedInputs: ReadonlyMap<MutationRow, PreparedMutationInput>;
}): Promise<
  | { readonly kind: 'auth-error'; readonly body: AuthErrorBody }
  | {
      readonly kind: 'ok';
      readonly values: ReadonlyMap<MutationRow, unknown> | undefined;
    }
> {
  if (input.rows.length !== 1) return { kind: 'ok', values: undefined };
  const first = present(input.rows[0], 'single mutation row');
  const preparsed = present(
    input.preparsedInputs.get(first),
    'single preparsed mutation'
  );
  const prepared = await prepareSingleMutation({
    request: input.request,
    db: input.db,
    deps: input.deps,
    row: first,
    preparsed,
  });
  if (prepared.kind === 'auth-error') return prepared;
  return {
    kind: 'ok',
    values:
      prepared.kind === 'prepared'
        ? new Map([[first, prepared.value]])
        : undefined,
  };
}
