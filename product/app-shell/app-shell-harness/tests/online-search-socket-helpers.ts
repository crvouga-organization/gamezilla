import { expect } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { MuxClientController } from '@platform/pubsub-websocket-shared/mux-client';
import { parseClientFrame } from '@platform/pubsub-websocket-shared/wire';
import { parseMutationsBatchBody } from '@platform/sync-engine-server/parse-batch-body';
import type { DirectMessages } from '@product/app-module-shared/direct-messages';
import { createAppMuxHandler } from '@product/app-root-server/mux-dispatch';
import { RESERVE_OPPONENT_SEARCH } from '@product/app-root-shared/live-requests';
import { playerIdentityOf } from '@product/test-world-harness/identity';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { HARNESS_PRIMARY_SERVER_ID } from '@product/test-world-harness/server-nodes';

type Step = 'prepare' | 'activate' | 'stop' | 'renew';
type Call = {
  step: Step;
  id: string;
  requestId: unknown;
  pendingFind?: unknown;
  searchId?: unknown;
  reply?: unknown;
};

function searchCall(row: { id: string; name: string; args: string }): Call[] {
  const args: unknown = JSON.parse(row.args);
  assert.record(args, 'socket mutation arguments');
  const phase = args['phase'];
  let step: Step;
  if (row.name === 'stopFindingChessOpponent') step = 'stop';
  else if (row.name === 'renewOpponentSearch') step = 'renew';
  else if (
    row.name === 'preparedOpponentSearch@v1' &&
    (phase === 'prepare' || phase === 'activate')
  )
    step = phase;
  else return [];
  return [
    {
      step,
      id: row.id,
      requestId: args['requestId'],
      pendingFind: args['pendingFind'],
      searchId: args['searchId'],
    },
  ];
}

function searchCalls(batch: Readonly<Record<string, unknown>>): Call[] {
  const request = batch[RESERVE_OPPONENT_SEARCH];
  if (request === undefined)
    return present(
      parseMutationsBatchBody(batch),
      'sync.m batch'
    ).mutations.flatMap(searchCall);
  assert.record(request, 'live preparation');
  expect(request['phase']).toBe('prepare');
  const id = request['requestId'];
  assert.nonEmptyString(id, 'preparation request ID');
  return [{ step: 'prepare', id, requestId: id }];
}

function trackSearchCalls(
  s: OpenHarness,
  held: Step,
  forward: (request: Request) => Promise<Response>
) {
  const gate = Promise.withResolvers<void>();
  const calls: Call[] = [];
  const sent = async (step: Step, maxMs = 4000) =>
    present(
      await s.until(() => calls.find((call) => call.step === step), { maxMs }),
      step
    );
  return {
    sent,
    steps: () => calls.map((call) => call.step),
    release: gate.resolve,
    capture(batch: Readonly<Record<string, unknown>>) {
      const received = searchCalls(batch);
      return {
        async dispatch(request: Request) {
          calls.push(...received);
          if (received.some((call) => call.step === held)) await gate.promise;
          return forward(request);
        },
        settle(reply: unknown) {
          for (const call of received) call.reply = reply;
        },
      };
    },
    async verdict(step: Step, rejection?: string) {
      const call = await sent(step);
      const reply = await s.until(() => call.reply, { maxMs: 4000 });
      if (step === 'prepare') {
        expect(reply).toEqual({
          kind: 'ok',
          status: 200,
          results: { ok: true, requestId: call.requestId },
        });
        return call;
      }
      const expected =
        rejection === undefined
          ? { status: 'applied' }
          : { status: 'rejected', code: rejection };
      expect(reply).toMatchObject({
        kind: 'ok',
        status: 200,
        results: {
          ok: true,
          verdicts: expect.arrayContaining([
            expect.objectContaining({ mutationId: call.id, ...expected }),
          ]),
        },
      });
      return call;
    },
  };
}

async function socketSession(s: OpenHarness, held: Step, actor: string) {
  const h = await s.read((world) => world.harness);
  const device = present(await s.read((w) => w.actors.get(actor)), actor);
  const player = present(await s.read(playerIdentityOf, actor), 'player');
  const deviceId = present(await device.deviceId(), 'device');
  const token = await device.sessionToken();
  const server = await h.spawnServer(HARNESS_PRIMARY_SERVER_ID);
  const { capture, ...trace } = trackSearchCalls(s, held, async (request) =>
    server.fetch(request)
  );
  const session = {
    tokenFor: () => token ?? undefined,
    setToken: () => {},
    deleteToken: () => {},
    verifySession: async () => {
      throw new Error('Unexpected sign in');
    },
    ingestTelemetry: async () => 200,
  };
  return { h, player, deviceId, token, capture, trace, session };
}

function exposeSocket(
  messages: DirectMessages,
  controller: MuxClientController
) {
  const before = Object.getOwnPropertyDescriptors(messages);
  const send = present(controller.client.syncHttp, 'mux sync');
  const mux: typeof controller.client = {
    ...controller.client,
    syncHttp: (req) =>
      req.path === req.mutationsPath ? send(req) : Promise.resolve(null),
  };
  Object.defineProperties(messages, {
    mux: { configurable: true, value: mux },
    liveRequest: { configurable: true, get: () => controller.liveRequest },
  });
  return () => {
    for (const name of ['mux', 'liveRequest'] as const) {
      const previous = before[name];
      if (previous) Object.defineProperty(messages, name, previous);
      else Reflect.deleteProperty(messages, name);
    }
  };
}

export async function holdSearchSocket(
  s: OpenHarness,
  held: Step,
  actor = 'alice',
  version: 'current' | 'legacy' = 'current'
) {
  const { h, player, deviceId, token, capture, trace, session } =
    await socketSession(s, held, actor);
  let connected = true;
  const live = {
    send(raw: string) {
      const frame = parseClientFrame(raw);
      if (frame?.op === 'auth.rebind' && frame.token === token) return;
      if (frame?.op !== 'sync.m') throw new Error('Expected sync.m');
      const { dispatch, settle } = capture(frame.batch);
      const handler = createAppMuxHandler({
        ...session,
        dispatch,
        reserveOpponentSearch: version === 'current',
      });
      void handler
        .syncMutate({ ...player, deviceId }, frame, actor)
        .then((reply) => {
          if (connected) controller.settleSync(frame.id, reply);
          settle(reply);
        });
    },
  };
  const controller = new MuxClientController({
    timers: h.server.timers,
    logger: createNoopLogger(),
    isClosed: () => !connected,
    activeLive: () => (connected ? live : null),
  });
  const credentials: Record<string, string> = token ? { token } : {};
  controller.opened(live, new URLSearchParams(credentials));
  if (version === 'current')
    controller.grantRequests(
      live,
      [RESERVE_OPPONENT_SEARCH],
      async () => credentials
    );
  const { directMessages } = (await h.spawnClient(actor)).env;
  const restore = exposeSocket(directMessages, controller);
  const disconnect = () => {
    connected = false;
    controller.clear();
  };
  return {
    ...trace,
    ownerId: player.actorId,
    disconnect,
    [Symbol.dispose]() {
      disconnect();
      trace.release();
      restore();
    },
  };
}
