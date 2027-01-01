import { expect } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { MuxClientController } from '@platform/pubsub-websocket-shared/mux-client';
import { parseClientFrame } from '@platform/pubsub-websocket-shared/wire';
import { parseMutationsBatchBody } from '@platform/sync-engine-server/parse-batch-body';
import { createAppMuxHandler } from '@product/app-root-server/mux-dispatch';
import { playerIdentityOf } from '@product/test-world-harness/identity';
import type { OpenHarness } from '@product/test-world-harness/open-harness';

type Step = 'prepare' | 'activate' | 'stop' | 'renew';
type Call = {
  step: Step;
  id: string;
  requestId: unknown;
  pendingFind: unknown;
  searchId: unknown;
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
    capture(value: unknown) {
      const batch = present(parseMutationsBatchBody(value), 'sync.m batch');
      const received = batch.mutations.flatMap(searchCall);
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
  const { capture, ...trace } = trackSearchCalls(
    s,
    held,
    h.loadBalancer.fetchFrom('mux-backend')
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

export async function holdSearchSocket(
  s: OpenHarness,
  held: Step,
  actor = 'alice'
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
      const handler = createAppMuxHandler({ ...session, dispatch });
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
  const { directMessages } = (await h.spawnClient(actor)).env;
  const previous = Object.getOwnPropertyDescriptor(directMessages, 'mux');
  const send = present(controller.client.syncHttp, 'mux sync');
  const mux: typeof controller.client = {
    ...controller.client,
    syncHttp: (req) =>
      req.path === req.mutationsPath ? send(req) : Promise.resolve(null),
  };
  Object.defineProperty(directMessages, 'mux', {
    configurable: true,
    value: mux,
  });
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
      if (previous) Object.defineProperty(directMessages, 'mux', previous);
      else Reflect.deleteProperty(directMessages, 'mux');
    },
  };
}
