import { present } from '@platform/assert-shared/present';
import type { HubMuxIdentity } from '@platform/pubsub-websocket-server/hub-listen-only';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { withScopedRequestCache } from '@platform/sql-client-shared/statement-cache';
import type { CreateSyncAppDeps } from '@platform/sync-engine-server/create-sync-app';
import { buildReplayMutationEnv } from '@platform/sync-engine-server/replay-mutation-env';
import {
  type PreparedMutationInput,
  preparseMutationInput,
} from '@platform/sync-engine-server/replay-mutation-input';
import { retryMutationTransaction } from '@platform/sync-engine-server/save-wave';
import { isAuthErrorBody } from '@platform/sync-engine-server/sync-app-auth';
import { assertSyncProtocol } from '@platform/sync-engine-server/sync-protocol-gate';
import { isMutationError } from '@platform/sync-engine-shared/failures';
import type { AuthErrorBody } from '@platform/sync-engine-shared/v2';
import {
  accountSyncActor,
  localSyncActor,
  sessionAccountId,
} from '@product/auth-shared/auth-context';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import { readActiveGameSpaces } from '@product/game-matchmaking-shared/multiplayer-space-access';
import { preparedOpponentSearchMutation } from '@product/game-matchmaking-shared/prepared-opponent-search';
import { utcDayStartMs } from '@product/game-matchmaking-shared/reconcile-live-games';
import { permissionDenial } from '@product/permissions-shared/permission-denial';

export type ReserveOpponentSearchSettings = Pick<
  CreateSyncAppDeps,
  | 'resolveAuth'
  | 'getSql'
  | 'mutations'
  | 'wrapMutationBatchDb'
  | 'authorizeMutation'
  | 'now'
  | 'createId'
  | 'turnGames'
  | 'rooms'
  | 'contentRulesAt'
>;

const name = preparedOpponentSearchMutation.name;
type Parsed = Extract<PreparedMutationInput, { ok: true }>;

class ReservationAuthRejected extends Error {
  constructor(readonly body: AuthErrorBody) {
    super('Reservation session rejected');
  }
}

function preparationId(value: unknown): string | undefined {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('phase' in value) ||
    value.phase !== 'prepare' ||
    !('requestId' in value) ||
    typeof value.requestId !== 'string'
  )
    return undefined;
  return value.requestId;
}

type ReservationRequest = {
  readonly request: Request;
  readonly identity: HubMuxIdentity;
  readonly input: Parsed;
};

function readAheadActor({ accountId, actorId, deviceId }: HubMuxIdentity) {
  return accountId === null
    ? localSyncActor({
        userId: actorId,
        accountId,
        deviceId,
        sessionToken: null,
      })
    : { ...accountSyncActor({ accountId, deviceId }), actorId };
}

async function verifiedSession(
  settings: ReserveOpponentSearchSettings,
  { request, identity, input }: ReservationRequest,
  tx: SqlClient
) {
  const auth = settings.resolveAuth(request, tx, [name]);
  input.mutation.readAhead?.(
    tx,
    input.parsedValue,
    readAheadActor(identity),
    settings.now
  );
  const spaces = readActiveGameSpaces(tx, identity.actorId);
  const limits = new MultiplayerGameRepository(tx).preparedSearchLimits(
    identity.actorId,
    utcDayStartMs(settings.now())
  );
  await Promise.allSettled([auth, spaces, limits]);
  const current = await auth;
  if (isAuthErrorBody(current)) throw new ReservationAuthRejected(current);
  if (
    current.actorId !== identity.actorId ||
    current.deviceId !== identity.deviceId ||
    sessionAccountId(current) !== identity.accountId
  ) {
    throw new ReservationAuthRejected({ error: 'auth', reason: 'revoked' });
  }
  await spaces;
  await limits;
  return current;
}

async function reserve(
  settings: ReserveOpponentSearchSettings,
  reservation: ReservationRequest
): Promise<void> {
  const { mutation, parsedValue: args } = reservation.input;
  if (mutation.execution === 'server' || mutation.name !== name)
    throw new Error('Invalid reservation registration');
  const authorize = present(
    settings.authorizeMutation,
    'a reservation requires the app mutation guard'
  );
  await retryMutationTransaction(settings.getSql(), async (raw) => {
    const scoped = withScopedRequestCache(raw);
    const tx = settings.wrapMutationBatchDb?.(scoped) ?? scoped;
    const auth = await verifiedSession(settings, reservation, tx);
    const at = settings.now();
    const env = buildReplayMutationEnv({
      deps: { ...settings, auth },
      mutation,
      serverNowMs: at,
      clampedClientMs: at,
    });
    await authorize({
      name,
      args,
      tx,
      env,
      serverNow: present(env.serverNow, 'a reservation requires server time'),
    });
    await mutation.run({ tx, env }, args);
  });
}

export async function reserveOpponentSearch(
  settings: ReserveOpponentSearchSettings,
  request: Request,
  identity: HubMuxIdentity
): Promise<Response> {
  if (
    request.method !== 'POST' ||
    !new URL(request.url).pathname.endsWith('/mutations')
  )
    return new Response(null, { status: 400 });
  const protocol = assertSyncProtocol(request);
  if (protocol !== null) return Response.json(protocol, { status: 401 });
  let requestId: string | undefined;
  try {
    const input = await preparseMutationInput(settings.mutations, {
      name,
      args: await request.text(),
    });
    if (!input.ok)
      return new Response(null, {
        status: input.failure.code === 'UNKNOWN_MUTATION' ? 500 : 400,
      });
    requestId = preparationId(input.parsedValue);
    if (requestId === undefined) return new Response(null, { status: 400 });
    await reserve(settings, { request, identity, input });
    return Response.json({ requestId, ok: true });
  } catch (error) {
    return failureResponse(error, requestId);
  }
}

function failureResponse(error: unknown, requestId: string | undefined) {
  if (error instanceof ReservationAuthRejected)
    return Response.json(error.body, { status: 401 });
  if (requestId !== undefined && isMutationError(error)) {
    const decision = permissionDenial(error.code, error.meta?.['decision']);
    return Response.json({
      requestId,
      ok: false,
      code: error.code,
      message: error.message,
      ...(decision === undefined ? {} : { meta: { decision } }),
    });
  }
  return new Response(null, { status: 500 });
}
