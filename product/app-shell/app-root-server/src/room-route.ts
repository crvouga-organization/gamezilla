import { assert } from '@platform/assert-shared/singleton';
import { injectRequestHeaders } from '@platform/observability-server/worker-worker';
import { emitTamperRefusal } from '@platform/room-shared/types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { isUuid } from '@platform/uuid-shared/uuid';
import type { ComposedSubServers } from '@product/app-module-shared/compose-server';
import {
  isSpaceClientId,
  isSpaceSessionId,
  ROOM_ENDED,
  SPACE_ROOM_MODULE_NAME,
  SPACE_ROOM_SCHEMA_VERSION,
} from '@product/app-module-shared/room-schema';
import { requireRequestStore } from '@product/app-root-shared/request-scope';
import { ApiSecretName } from '@product/app-root-shared/secret-names';
import type { ApiHonoEnv } from '@product/auth-shared/api-hono-env';
import {
  ANON_ID_HEADER,
  type AppAuth,
  appAuth,
  sessionAccountId,
} from '@product/auth-shared/auth-context';
import {
  leftWhileConnecting,
  matchRoomAdmits,
  spaceRoomAdmits,
  takesPartInSpace,
} from '@product/permissions-shared/space-roles';
import { createRoomService } from '@product/room-app-shared/create-room-service';
import type { Context } from 'hono';
import { Hono } from 'hono';
import { admissionDb } from './admission-db';
import { settleAfterResponse } from './after-response';
import {
  allowEdgeRateLimit,
  EDGE_RATE_LIMIT_PERIOD_SECONDS,
  requestClientKey,
} from './doorbell-route';
import { mintRoomTicket, verifyRoomTicket } from './room-ticket';

export const ROOM_ACTOR_ID_HEADER = 'x-actor-id';

export const ROOM_ACTOR_CLIENT_ID_HEADER = 'x-actor-client-id';

export const ROOM_ACTOR_GRANTS_HEADER = 'x-actor-grants';

export const ROOM_EMPTY_HEADER = 'x-room-empty';

export const ROOM_MATCH_GRANT_HEADER = 'x-match-grant';

export const ROOM_MATCH_GRANT_QUERY_PARAM = 'matchGrant';

const SPACE_ROOM_PREFIX = 'space:';

const MATCH_ROOM_PREFIX = 'chess-match:';

const REMATCH_GAME_PREFIX = 'rematch:';

const MAX_REMATCH_DEPTH = 2;

const ROOM_TOPIC_MAX_LENGTH = 256;

type RoomActor = {
  readonly memberId: string;
  readonly deviceId: string;
  readonly accountId: string | null;
};

const UNDECIDED = { error: 'undecided' } as const;

type RoomAdmitted = ComposedSubServers['roomAdmitted'];

type RoomEnded = ComposedSubServers['roomEnded'];

type RoomSeedGrant = ComposedSubServers['roomSeedGrant'];

export function createRoomApp(
  roomGrants: ComposedSubServers['roomGrants'],
  roomAdmitted?: RoomAdmitted,
  roomEnded?: RoomEnded,
  roomSeedGrant?: RoomSeedGrant
) {
  return new Hono<ApiHonoEnv>()
    .post('/room/ticket', (c) => issueRoomTicket(c, roomSeedGrant))
    .get('/room', async (c) => {
      const request = c.req.raw;
      const params = new URL(request.url).searchParams;
      const topic = params.get('topic')?.trim() ?? '';
      if (topic.length === 0) {
        return c.json({ error: 'missing topic query parameter' }, 400);
      }
      const unknown = roomTopicRefusal(topic);
      if (unknown !== null) return c.json({ error: unknown }, 403);

      const ticket = params.get('ticket');
      const authorization = request.headers.get('Authorization') ?? '';
      if (ticket === null && /^Bearer(?:\s|$)/i.test(authorization)) {
        return c.json({ error: 'invalid room ticket' }, 401);
      }
      if (
        params.get('module')?.trim() === SPACE_ROOM_MODULE_NAME &&
        params.get('roomSchema') !== SPACE_ROOM_SCHEMA_VERSION
      )
        return c.json({ error: 'upgrade_required' }, 403);
      if (!isWebSocketUpgrade(request))
        return await answerAdmission(
          c,
          { roomGrants, roomEnded },
          topic,
          ticket
        );
      return await openRoom(c, { roomGrants, roomAdmitted }, topic, ticket);
    });
}

async function openRoom(
  c: Context<ApiHonoEnv>,
  {
    roomGrants,
    roomAdmitted,
  }: {
    readonly roomGrants: ComposedSubServers['roomGrants'];
    readonly roomAdmitted: RoomAdmitted | undefined;
  },
  topic: string,
  ticket: string | null
): Promise<Response> {
  const edgeAllowed = await allowEdgeRateLimit(
    c.env?.ROOM_LIMITER,
    'room:upgrade',
    requestClientKey(c)
  );
  if (!edgeAllowed) {
    c.header('retry-after', String(EDGE_RATE_LIMIT_PERIOD_SECONDS));
    return c.json({ error: 'rate_limited' }, 429);
  }
  const ns = c.env?.ROOM;
  if (ns === undefined || ns === null) {
    return c.json({ error: 'ROOM binding not configured' }, 503);
  }

  const actor = await resolveRoomActor(c.req.raw, topic, ticket);
  if (actor === null) return c.json({ error: 'invalid room ticket' }, 401);
  const grants = await decideRoomGrants(roomGrants, {
    topic,
    actor,
    db: freshRights(),
  });
  if (grants === null) return c.json(UNDECIDED, 503);
  const refusal = roomRefusal(topic, grants);
  if (refusal !== null) return c.json({ error: refusal }, 403);
  const stub = ns.get(ns.idFromName(topic), { locationHint: 'enam' });
  const response = await stub.fetch(
    buildUpgradeRequest(c.req.raw, topic, actor, grants)
  );
  await settleOpenedRoom({
    ns,
    roomGrants,
    roomAdmitted,
    topic,
    actor,
    grants,
    response,
  });
  return response;
}

function buildUpgradeRequest(
  raw: Request,
  topic: string,
  actor: RoomActor,
  grants: readonly string[]
): Request {
  const clientId = parseClientId(raw, topic);
  const headers = new Headers(raw.headers);
  injectRequestHeaders(headers);
  headers.delete('Authorization');
  headers.delete(ROOM_ACTOR_ID_HEADER);
  headers.delete(ROOM_ACTOR_GRANTS_HEADER);
  headers.delete(ROOM_ACTOR_CLIENT_ID_HEADER);
  headers.delete(ROOM_MATCH_GRANT_HEADER);
  headers.set(ROOM_ACTOR_ID_HEADER, actor.memberId);
  headers.set(ROOM_ACTOR_GRANTS_HEADER, grants.join(','));
  if (clientId !== null) headers.set(ROOM_ACTOR_CLIENT_ID_HEADER, clientId);
  const url = new URL(raw.url);
  const rawMatchGrant = url.searchParams.get(ROOM_MATCH_GRANT_QUERY_PARAM);
  url.searchParams.delete('ticket');
  url.searchParams.delete('token');
  url.searchParams.delete(ROOM_MATCH_GRANT_QUERY_PARAM);
  if (rawMatchGrant !== null) {
    headers.set(ROOM_MATCH_GRANT_HEADER, rawMatchGrant);
  }
  return new Request(url, { headers });
}

async function settleOpenedRoom(args: {
  readonly ns: Parameters<typeof createRoomService>[0];
  readonly roomGrants: ComposedSubServers['roomGrants'];
  readonly roomAdmitted: RoomAdmitted | undefined;
  readonly topic: string;
  readonly actor: RoomActor;
  readonly grants: readonly string[];
  readonly response: Response;
}): Promise<void> {
  const { ns, roomGrants, roomAdmitted, topic, actor, grants, response } = args;
  if (topic.startsWith(SPACE_ROOM_PREFIX) && takesPartInSpace(grants)) {
    await settleAfterResponse(async () => {
      const opened = { topic, actor, grants, db: freshRights() };
      const left = await disconnectDeparted(ns, roomGrants, opened);
      if (!left) await tellRoomOfAdmission(roomAdmitted, opened);
    });
    return;
  }
  if (
    topic.startsWith(MATCH_ROOM_PREFIX) &&
    response.headers.get(ROOM_EMPTY_HEADER) === '1'
  ) {
    await settleAfterResponse(() =>
      tellRoomOfAdmission(roomAdmitted, {
        topic,
        actor,
        grants,
        db: freshRights(),
      })
    );
  }
}

type OpenedRoom = {
  readonly topic: string;
  readonly actor: RoomActor;
  readonly grants: readonly string[];
  readonly db: SqlClient;
};

async function tellRoomOfAdmission(
  roomAdmitted: RoomAdmitted | undefined,
  args: OpenedRoom
): Promise<void> {
  if (roomAdmitted === undefined) return;
  await roomAdmitted({ ...args, nowMs: requireRequestStore().clock.now() });
}

async function disconnectDeparted(
  ns: Parameters<typeof createRoomService>[0],
  roomGrants: ComposedSubServers['roomGrants'],
  args: OpenedRoom
): Promise<boolean> {
  const left = await leftWhileConnecting(args.grants, () =>
    decideRoomGrants(roomGrants, args)
  );
  if (left)
    await createRoomService(ns).disconnect(args.topic, args.actor.memberId);
  return left;
}

async function readTicketTopic(request: Request): Promise<string | null> {
  const body: unknown = await request.json().catch(() => null);
  if (typeof body !== 'object' || body === null || !('topic' in body)) {
    return null;
  }
  return typeof body.topic === 'string' ? body.topic.trim() : null;
}

async function mintMatchGrant(
  roomSeedGrant: RoomSeedGrant | undefined,
  args: { readonly topic: string; readonly actor: RoomActor }
): Promise<string | null> {
  if (roomSeedGrant === undefined || !args.topic.startsWith(MATCH_ROOM_PREFIX))
    return null;
  try {
    const { clock, secretStore } = requireRequestStore();
    const secret = (
      await secretStore.getRequired(ApiSecretName.authSecret)
    ).readSecretValue();
    return await roomSeedGrant({
      db: freshRights(),
      topic: args.topic,
      actor: args.actor,
      nowMs: clock.now(),
      secret,
    });
  } catch {
    return null;
  }
}

async function issueRoomTicket(
  c: Context<ApiHonoEnv>,
  roomSeedGrant: RoomSeedGrant | undefined
): Promise<Response> {
  const request = c.req.raw;
  const bearer = parseBearer(request);
  const deviceId = parseAnonId(request);
  if (bearer === null || deviceId === null || !isUuid(deviceId)) {
    return c.json({ error: 'session not recognised' }, 401);
  }
  const topic = await readTicketTopic(request);
  if (topic === null) return c.json({ error: 'missing room topic' }, 400);
  const unknown = roomTopicRefusal(topic);
  if (unknown !== null) return c.json({ error: unknown }, 403);

  const accountId = sessionAccountId(
    await resolveAuth(request, bearer, deviceId)
  );
  if (accountId === null) {
    return c.json({ error: 'session not recognised' }, 401);
  }
  const [ticket, matchGrant] = await Promise.all([
    mintRoomTicket({ accountId, deviceId, topic }),
    mintMatchGrant(roomSeedGrant, {
      topic,
      actor: { memberId: accountId, deviceId, accountId },
    }),
  ]);
  return c.json(
    { ticket, ...(matchGrant === null ? {} : { matchGrant }) },
    200,
    { 'Cache-Control': 'no-store' }
  );
}

async function answerAdmission(
  c: Context<ApiHonoEnv>,
  {
    roomGrants,
    roomEnded,
  }: {
    readonly roomGrants: ComposedSubServers['roomGrants'];
    readonly roomEnded: RoomEnded | undefined;
  },
  topic: string,
  ticket: string | null
): Promise<Response> {
  const actor = await resolveRoomActor(c.req.raw, topic, ticket);
  if (actor === null) return c.json({ error: 'invalid room ticket' }, 401);
  const grants = await decideRoomGrants(roomGrants, {
    topic,
    actor,
    db: freshRights(),
  });
  if (grants === null) return c.json(UNDECIDED, 503);
  const refusal = roomRefusal(topic, grants);
  if (refusal === null) return c.body(null, 204);
  const ended = await findRoomEnded(roomEnded, { topic, actor });
  return c.json({ error: ended ? ROOM_ENDED : refusal }, 403);
}

async function findRoomEnded(
  roomEnded: RoomEnded | undefined,
  args: { readonly topic: string; readonly actor: RoomActor }
): Promise<boolean> {
  if (roomEnded === undefined) return false;
  const { clock, sqlClient } = requireRequestStore();
  try {
    return await roomEnded({ ...args, db: sqlClient, nowMs: clock.now() });
  } catch {
    return false;
  }
}

function isWebSocketUpgrade(request: Request): boolean {
  return request.headers.get('upgrade')?.toLowerCase() === 'websocket';
}

function roomTopicRefusal(topic: string): string | null {
  return admittedRoomTopic(topic) ? null : 'unknown room';
}

function admittedRoomTopic(topic: string): boolean {
  if (topic.length === 0 || topic.length > ROOM_TOPIC_MAX_LENGTH) return false;
  if (topic.startsWith(SPACE_ROOM_PREFIX))
    return singleRoomId(topic.slice(SPACE_ROOM_PREFIX.length));
  if (topic.startsWith(MATCH_ROOM_PREFIX))
    return matchGameId(topic.slice(MATCH_ROOM_PREFIX.length));
  return false;
}

function singleRoomId(id: string): boolean {
  return id.length > 0 && !id.includes(':');
}

function matchGameId(id: string): boolean {
  assert.positiveInteger(
    REMATCH_GAME_PREFIX.length,
    'rematch game prefix must be non-empty'
  );
  let rest = id;
  for (let step = 0; step < MAX_REMATCH_DEPTH; step += 1) {
    if (!rest.startsWith(REMATCH_GAME_PREFIX)) break;
    rest = rest.slice(REMATCH_GAME_PREFIX.length);
  }
  if (rest.startsWith(REMATCH_GAME_PREFIX)) {
    emitTamperRefusal({
      code: 'rematch_depth_exceeded',
      layer: 'gateway',
      reason: 'rematch prefix nesting exceeded allowed depth',
    });
    return false;
  }
  return singleRoomId(rest);
}

function roomRefusal(topic: string, grants: readonly string[]): string | null {
  const unknown = roomTopicRefusal(topic);
  if (unknown !== null) return unknown;
  if (topic.startsWith(SPACE_ROOM_PREFIX) && !spaceRoomAdmits(grants))
    return 'not in the space';
  if (topic.startsWith(MATCH_ROOM_PREFIX) && !matchRoomAdmits(grants))
    return 'not in a match space';
  return null;
}

async function resolveRoomActor(
  request: Request,
  topic: string,
  ticket: string | null
): Promise<RoomActor | null> {
  if (ticket !== null) {
    const claims = await verifyRoomTicket(ticket, topic, parseAnonId(request));
    if (claims === null) return null;
    return {
      memberId: claims.accountId,
      accountId: claims.accountId,
      deviceId: claims.deviceId,
    };
  }
  const anonId = parseAnonId(request);

  if (anonId !== null && isUuid(anonId)) {
    const auth = await resolveAuth(request, null, anonId);
    const accountId = auth?.accountId ?? null;
    if (accountId !== null) {
      return {
        memberId: accountId,
        deviceId: anonId,
        accountId,
      };
    }
  }
  const deviceId = anonId ?? requireRequestStore().createId();
  return {
    memberId: deviceId,
    deviceId,
    accountId: null,
  };
}

function freshRights(): SqlClient {
  return admissionDb(requireRequestStore().sqlClient);
}

async function decideRoomGrants(
  roomGrants: ComposedSubServers['roomGrants'],
  args: Pick<OpenedRoom, 'topic' | 'actor' | 'db'>
): Promise<readonly string[] | null> {
  const { clock } = requireRequestStore();
  try {
    return await roomGrants({
      db: args.db,
      topic: args.topic,
      actor: args.actor,
      nowMs: clock.now(),
    });
  } catch {
    return null;
  }
}

async function resolveAuth(
  request: Request,
  bearerToken: string | null,
  deviceId: string
): Promise<AppAuth | null> {
  const { sqlClient, sessionAuth } = requireRequestStore();
  const headers = new Headers({ [ANON_ID_HEADER]: deviceId });
  if (bearerToken !== null)
    headers.set('Authorization', `Bearer ${bearerToken}`);
  const url = new URL(request.url);
  url.search = '';
  const claims = await sessionAuth.resolveAuthContext(
    sqlClient,
    new Request(url, { headers })
  );
  return appAuth(claims);
}

function parseBearer(request: Request): string | null {
  const header = request.headers.get('Authorization');
  if (header === null || !header.startsWith('Bearer ')) return null;
  const t = header.slice('Bearer '.length).trim();
  return t.length > 0 ? t : null;
}

function parseAnonId(request: Request): string | null {
  const url = new URL(request.url);
  const q = url.searchParams.get('anonId')?.trim() ?? '';
  if (q.length > 0) return q;
  const h = request.headers.get(ANON_ID_HEADER)?.trim() ?? '';
  return h.length > 0 ? h : null;
}

function isValidClientId(value: string, topic: string): boolean {
  return topic.startsWith(SPACE_ROOM_PREFIX)
    ? isSpaceClientId(value)
    : isSpaceSessionId(value);
}

function parseClientId(request: Request, topic: string): string | null {
  const url = new URL(request.url);
  const q = url.searchParams.get('clientId')?.trim() ?? '';
  if (isValidClientId(q, topic)) return q;
  const h = request.headers.get(ROOM_ACTOR_CLIENT_ID_HEADER)?.trim() ?? '';
  return isValidClientId(h, topic) ? h : null;
}
