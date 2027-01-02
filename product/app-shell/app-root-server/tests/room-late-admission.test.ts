import { expect, test } from 'bun:test';
import { isPlainRecord } from '@platform/message-shared/message';
import { withScopedRequestCache } from '@platform/sql-client-shared/statement-cache';
import { rememberRead } from '@platform/sync-engine-shared/define-mutation';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import {
  createRoomApp,
  ROOM_ACTOR_GRANTS_HEADER,
  ROOM_ACTOR_ID_HEADER,
  ROOM_EMPTY_HEADER,
} from '@product/app-root-server/room-route';
import { apiRequestAsyncLocalStorage } from '@product/app-root-shared/request-scope';
import { SessionAuth } from '@product/auth-shared/session-middleware';
import {
  INSTALL_ID,
  knowsNobody,
  NO_BEARER_AUTH_SERVER,
  requestStore,
} from './room-gateway.fixture';

const SPACE = 'space:the-space';
const MATCH = 'chess-match:the-match';
const PARTICIPATE = 'spaces:participate';
const MEMBER = ['spaces:join', PARTICIPATE];
const VISITOR = ['spaces:join'];

type Rights = readonly string[];

function isRights(value: unknown): value is Rights {
  return Array.isArray(value);
}

function slowRoom(responseHeaders?: Record<string, string>) {
  const connected = new Map<string, Rights>();
  const asked = Promise.withResolvers<void>();
  const arrival = Promise.withResolvers<void>();
  const serve = async (request: Request): Promise<Response> => {
    const body: unknown = await request.json();
    if (isPlainRecord(body) && body['operation'] === 'disconnect')
      connected.delete(String(body['identity']));
    return Response.json({});
  };
  const connect = async (request: Request): Promise<Response> => {
    asked.resolve();
    await arrival.promise;
    connected.set(
      request.headers.get(ROOM_ACTOR_ID_HEADER) ?? '',
      (request.headers.get(ROOM_ACTOR_GRANTS_HEADER) ?? '').split(',')
    );
    return new Response(null, {
      status: 200,
      ...(responseHeaders === undefined ? {} : { headers: responseHeaders }),
    });
  };
  return {
    asked: asked.promise,
    arrive: arrival.resolve,
    rightsOf: (identity: string) => connected.get(identity) ?? null,
    ROOM: {
      idFromName: (name: string) => ({ name }),
      get: () => ({
        fetch: (request: Request) =>
          request.method === 'POST' ? serve(request) : connect(request),
      }),
    },
  };
}

function connection(args: {
  readonly topic?: string;
  readonly rights: () => Promise<Rights>;
  readonly afterResponse?: (work: () => Promise<void>) => void;
  readonly admitted?: Parameters<typeof createRoomApp>[1];
  readonly responseHeaders?: Record<string, string>;
}) {
  const time = createHarnessAdapters({ seed: 1, startMs: 1_000 });
  const store = {
    ...requestStore(
      time,
      withScopedRequestCache(knowsNobody),
      new SessionAuth(NO_BEARER_AUTH_SERVER, time)
    ),
    afterResponse: args.afterResponse,
  };
  const room = slowRoom(args.responseHeaders);
  const app = createRoomApp(
    ({ db }) => rememberRead(db, 'rights', args.rights, isRights),
    args.admitted
  );
  const topic = encodeURIComponent(args.topic ?? SPACE);
  const answer = apiRequestAsyncLocalStorage.run(store, async () =>
    app.request(
      `/room?topic=${topic}&anonId=${INSTALL_ID}`,
      { headers: { upgrade: 'websocket' } },
      { ROOM: room.ROOM }
    )
  );
  return { room, answer };
}

function rightsInTurn(...answers: readonly (() => Promise<Rights>)[]) {
  const looks: number[] = [];
  return {
    looks,
    read: (): Promise<Rights> => {
      looks.push(looks.length + 1);
      const answer = answers[Math.min(looks.length, answers.length) - 1];
      return answer === undefined ? Promise.resolve([]) : answer();
    },
  };
}

async function connectWhile(...answers: readonly (() => Promise<Rights>)[]) {
  const rights = rightsInTurn(...answers);
  const { room, answer } = connection({ rights: rights.read });
  await room.asked;
  room.arrive();
  expect((await answer).status).toBe(200);
  return { rights: room.rightsOf(INSTALL_ID), looks: rights.looks.length };
}

const member = () => Promise.resolve(MEMBER);
const visitor = () => Promise.resolve(VISITOR);

test('somebody removed while their connection was being opened does not stay connected', async () => {
  expect((await connectWhile(member, visitor)).rights).toBeNull();
});

test('a member whose connection is slow stays connected as a member', async () => {
  expect((await connectWhile(member, member)).rights).toEqual(MEMBER);
});

test('a second look that fails leaves the connection as it is', async () => {
  const failing = () => Promise.reject(new Error('the database is away'));
  expect(await connectWhile(member, failing)).toEqual({
    rights: MEMBER,
    looks: 2,
  });
});

test('somebody who only visits the space is looked at once', async () => {
  expect(await connectWhile(visitor)).toEqual({ rights: VISITOR, looks: 1 });
});

test('the rights in a match are looked at once', async () => {
  const rights = rightsInTurn(() =>
    Promise.resolve(['chess:multiplayer-watch', PARTICIPATE])
  );
  const { room, answer } = connection({ topic: MATCH, rights: rights.read });
  room.arrive();
  expect((await answer).status).toBe(200);
  expect(rights.looks).toEqual([1]);
});

test('the connection is answered without waiting for the second look', async () => {
  const removal = Promise.withResolvers<Rights>();
  const later: Promise<void>[] = [];
  const { room, answer } = connection({
    rights: rightsInTurn(member, () => removal.promise).read,
    afterResponse: (work) => later.push(work()),
  });
  room.arrive();
  expect((await answer).status).toBe(200);
  expect(room.rightsOf(INSTALL_ID)).toEqual(MEMBER);
  removal.resolve(VISITOR);
  await Promise.all(later);
  expect(room.rightsOf(INSTALL_ID)).toBeNull();
});

async function admissionsOf(...answers: readonly (() => Promise<Rights>)[]) {
  const told: { readonly grants: Rights; readonly topic: string }[] = [];
  const later: Promise<void>[] = [];
  const { room, answer } = connection({
    rights: rightsInTurn(...answers).read,
    afterResponse: (work) => later.push(work()),
    admitted: ({ grants, topic }) => {
      told.push({ grants, topic });
      return Promise.resolve();
    },
  });
  room.arrive();
  expect((await answer).status).toBe(200);
  await Promise.all(later);
  return told;
}

test('the space is told about a member who is let in', async () => {
  expect(await admissionsOf(member, member)).toEqual([
    { grants: MEMBER, topic: SPACE },
  ]);
});

test('the space is not told about somebody who only visits it', async () => {
  expect(await admissionsOf(visitor)).toEqual([]);
});

test('the space is not told about somebody removed while connecting', async () => {
  expect(await admissionsOf(member, visitor)).toEqual([]);
});

test('an empty match room triggers roomAdmitted to re-seed from Postgres while a seeded match room skips it', async () => {
  const matchGrants = ['chess:multiplayer-watch', 'chess:multiplayer-play'];
  const told: string[] = [];
  const later: Promise<void>[] = [];

  const seeded = connection({
    topic: MATCH,
    rights: () => Promise.resolve(matchGrants),
    afterResponse: (work) => later.push(work()),
    admitted: ({ topic }) => {
      told.push(topic);
      return Promise.resolve();
    },
  });
  seeded.room.arrive();
  expect((await seeded.answer).status).toBe(200);
  await Promise.all(later);
  expect(told).toEqual([]);

  const empty = connection({
    topic: MATCH,
    rights: () => Promise.resolve(matchGrants),
    afterResponse: (work) => later.push(work()),
    responseHeaders: { [ROOM_EMPTY_HEADER]: '1' },
    admitted: ({ topic }) => {
      told.push(topic);
      return Promise.resolve();
    },
  });
  empty.room.arrive();
  expect((await empty.answer).status).toBe(200);
  await Promise.all(later);
  expect(told).toEqual([MATCH]);
});
