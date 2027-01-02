import { expect, test } from 'bun:test';
import {
  createRoomApp,
  ROOM_ACTOR_ID_HEADER,
  ROOM_EMPTY_HEADER,
  ROOM_MATCH_GRANT_HEADER,
  ROOM_MATCH_GRANT_QUERY_PARAM,
} from '@product/app-root-server/room-route';
import { apiRequestAsyncLocalStorage } from '@product/app-root-shared/request-scope';
import {
  MATCH_GRANT_HEADER,
  signMatchGrantToken,
  verifyAndSeedMatchRoomGrant,
} from '@product/game-matchmaking-shared/match-grant';
import {
  MATCH_ROOM_MODULE,
  type MatchRoomGame,
  matchRoomTopic,
} from '@product/game-matchmaking-shared/match-room';
import {
  ACCOUNT_ID,
  INSTALL_ID,
  SESSION_BEARER,
  withTicketFixture,
} from './room-gateway.fixture';

const AUTH_SECRET = 'a'.repeat(48);
const GAME_ID = 'gateway-match-1';
const MATCH_TOPIC = matchRoomTopic(GAME_ID);
const MATCH_GRANTS = ['chess:multiplayer-watch', 'chess:multiplayer-play'];

const OPENING_GAME: MatchRoomGame = {
  id: GAME_ID,
  white_id: ACCOUNT_ID,
  black_id: 'bob-opponent',
  red_id: null,
  blue_id: null,
  fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  pgn: '',
  revision: 0,
  turn: ACCOUNT_ID,
  outcome: 'ongoing',
  reason: null,
  time_control: '5+0',
  white_ms: 300_000,
  black_ms: 300_000,
  red_ms: null,
  blue_ms: null,
  clock_at_ms: 1_000,
  paused_at_ms: null,
  draw_offer_by: '',
  rematch_offer_by: '',
  draw_votes: null,
  rematch_votes: null,
  rematch_of: null,
  white_rating: '1500',
  black_rating: '1500',
  red_rating: null,
  blue_rating: null,
  white_rating_diff: null,
  black_rating_diff: null,
  red_rating_diff: null,
  blue_rating_diff: null,
  setup_ready: null,
  stakes: 'rated',
};

function createFakeMatchDo(nowMs: number) {
  let lastSeq = 0;
  let seededGameId: string | null = null;
  const forwarded: Request[] = [];
  const ROOM = {
    idFromName: (name: string) => ({ name }),
    get: () => ({
      fetch: async (request: Request) => {
        forwarded.push(request);
        const token = request.headers.get(ROOM_MATCH_GRANT_HEADER);
        const actorId = request.headers.get(ROOM_ACTOR_ID_HEADER) ?? '';
        const topic = new URL(request.url).searchParams.get('topic') ?? '';
        if (token !== null) {
          const result = await verifyAndSeedMatchRoomGrant({
            token,
            secret: AUTH_SECRET,
            topic,
            actorId,
            nowMs,
            server: {
              get lastSeq() {
                return lastSeq;
              },
              injectServiceCommand: async ({ payload }) => {
                if (lastSeq === 0) {
                  lastSeq = 1;
                  seededGameId =
                    'game' in payload.payload
                      ? payload.payload.game.id
                      : payload.payload.id;
                  return { ok: true, state: {}, isFirst: true };
                }
                return { ok: true, state: {} };
              },
            },
          });
          if (!result.ok) {
            return Response.json(
              { error: 'invalid match grant' },
              { status: 403 }
            );
          }
        }
        return new Response(null, {
          status: 200,
          ...(lastSeq === 0 ? { headers: { [ROOM_EMPTY_HEADER]: '1' } } : {}),
        });
      },
    }),
  };
  return {
    ROOM,
    forwarded,
    seededGameId: () => seededGameId,
  };
}

test('POST /api/room/ticket mints matchGrant and WebSocket upgrade seeds DO directly with zero roomAdmitted reseed RPCs', async () => {
  await withTicketFixture(async ({ store, time }) => {
    const admitted: string[] = [];
    const later: Promise<void>[] = [];
    const doHost = createFakeMatchDo(time.clock.now());
    const app = createRoomApp(
      async () => MATCH_GRANTS,
      async ({ topic }) => {
        admitted.push(topic);
      },
      undefined,
      async ({ topic, actor, nowMs, secret }) =>
        topic === MATCH_TOPIC
          ? signMatchGrantToken({
              secret,
              actorId: actor.memberId,
              game: OPENING_GAME,
              controls: [],
              nowMs,
            })
          : null
    );

    const ticketRes = await apiRequestAsyncLocalStorage.run(
      { ...store, afterResponse: (w) => later.push(w()) },
      () =>
        app.request('/room/ticket', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${SESSION_BEARER}`,
            'x-anon-id': INSTALL_ID,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ topic: MATCH_TOPIC }),
        })
    );
    expect(ticketRes.status).toBe(200);
    const body = (await ticketRes.json()) as {
      ticket: string;
      matchGrant?: string;
    };
    expect(body.ticket).toBeTruthy();
    expect(body.matchGrant).toBeTruthy();

    const upgradeRes = await apiRequestAsyncLocalStorage.run(
      { ...store, afterResponse: (w) => later.push(w()) },
      () =>
        app.request(
          `/room?topic=${encodeURIComponent(MATCH_TOPIC)}&module=${MATCH_ROOM_MODULE}&ticket=${encodeURIComponent(body.ticket)}&${ROOM_MATCH_GRANT_QUERY_PARAM}=${encodeURIComponent(body.matchGrant ?? '')}&anonId=${INSTALL_ID}`,
          { headers: { upgrade: 'websocket' } },
          { ROOM: doHost.ROOM }
        )
    );
    await Promise.all(later);

    expect(upgradeRes.status).toBe(200);
    expect(upgradeRes.headers.get(ROOM_EMPTY_HEADER)).toBeNull();
    expect(admitted).toEqual([]);
    expect(doHost.forwarded).toHaveLength(1);
    const forwardedUrl = new URL(doHost.forwarded[0]?.url ?? '');
    expect(
      forwardedUrl.searchParams.get(ROOM_MATCH_GRANT_QUERY_PARAM)
    ).toBeNull();
    expect(doHost.forwarded[0]?.headers.get(ROOM_MATCH_GRANT_HEADER)).toBe(
      body.matchGrant ?? null
    );
    expect(doHost.seededGameId()).toBe(GAME_ID);
  });
});

test('two-release compatibility: old client connecting without matchGrant triggers x-room-empty and roomAdmitted fallback, and smuggled header is stripped', async () => {
  await withTicketFixture(async ({ store, time }) => {
    const admitted: string[] = [];
    const later: Promise<void>[] = [];
    const doHost = createFakeMatchDo(time.clock.now());
    const app = createRoomApp(
      async () => MATCH_GRANTS,
      async ({ topic }) => {
        admitted.push(topic);
      }
    );

    const ticketRes = await apiRequestAsyncLocalStorage.run(store, () =>
      app.request('/room/ticket', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${SESSION_BEARER}`,
          'x-anon-id': INSTALL_ID,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ topic: MATCH_TOPIC }),
      })
    );
    const { ticket } = (await ticketRes.json()) as { ticket: string };

    const upgradeRes = await apiRequestAsyncLocalStorage.run(
      { ...store, afterResponse: (w) => later.push(w()) },
      () =>
        app.request(
          `/room?topic=${encodeURIComponent(MATCH_TOPIC)}&module=${MATCH_ROOM_MODULE}&ticket=${encodeURIComponent(ticket)}&anonId=${INSTALL_ID}`,
          {
            headers: {
              upgrade: 'websocket',
              [MATCH_GRANT_HEADER]: 'smuggled.forged',
            },
          },
          { ROOM: doHost.ROOM }
        )
    );
    await Promise.all(later);

    expect(upgradeRes.status).toBe(200);
    expect(upgradeRes.headers.get(ROOM_EMPTY_HEADER)).toBe('1');
    expect(
      doHost.forwarded[0]?.headers.get(ROOM_MATCH_GRANT_HEADER)
    ).toBeNull();
    expect(admitted).toEqual([MATCH_TOPIC]);
    expect(doHost.seededGameId()).toBeNull();
  });
});

test('hostile client presenting forged or empty matchGrant through gateway is rejected with 403 and does not seed DO', async () => {
  await withTicketFixture(async ({ store, time }) => {
    for (const badGrant of [
      'forged.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      '',
    ]) {
      const admitted: string[] = [];
      const later: Promise<void>[] = [];
      const doHost = createFakeMatchDo(time.clock.now());
      const app = createRoomApp(
        async () => MATCH_GRANTS,
        async ({ topic }) => {
          admitted.push(topic);
        }
      );

      const ticketRes = await apiRequestAsyncLocalStorage.run(store, () =>
        app.request('/room/ticket', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${SESSION_BEARER}`,
            'x-anon-id': INSTALL_ID,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ topic: MATCH_TOPIC }),
        })
      );
      const { ticket } = (await ticketRes.json()) as { ticket: string };

      const upgradeRes = await apiRequestAsyncLocalStorage.run(
        { ...store, afterResponse: (w) => later.push(w()) },
        () =>
          app.request(
            `/room?topic=${encodeURIComponent(MATCH_TOPIC)}&module=${MATCH_ROOM_MODULE}&ticket=${encodeURIComponent(ticket)}&${ROOM_MATCH_GRANT_QUERY_PARAM}=${encodeURIComponent(badGrant)}&anonId=${INSTALL_ID}`,
            { headers: { upgrade: 'websocket' } },
            { ROOM: doHost.ROOM }
          )
      );
      await Promise.all(later);

      expect(upgradeRes.status).toBe(403);
      expect(admitted).toEqual([]);
      expect(doHost.seededGameId()).toBeNull();
    }
  });
});
